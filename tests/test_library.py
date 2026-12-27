import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from hashlib import sha256

from member_audit.library import catalog
from member_audit.photos import store

PERSON = dict(id=1,name='合成成员',group='SNH48')
URL = 'https://www.snh48.com/images/member/gs4_123_1.jpg'


def record(batch, digest, kind='full_body', status='ok', url=URL):
    return dict(id=1,batch=batch,kind=kind,pos=1,url=url,status=status,sha=digest,
                file=f'images/{digest[:2]}/{digest}.jpg' if digest else None,time=f'2026-01-0{batch+1} 10:00:00')


class LibraryTest(unittest.TestCase):
    def test_changed_bytes_missing_old_and_recovery(self):
        rows = [record(1,'a'),record(2,'b')]
        def result():
            return [x['state'] for x in catalog([PERSON],rows)[0]['photos']]
        self.assertEqual(result(),['live','changed'])
        rows.append(record(3,None,status='404'))
        self.assertEqual(result(),['missing','missing'])
        rows.append(record(4,'a'))
        self.assertEqual(result(),['live','changed'])
        rows.append(record(5,None,status='network'))
        self.assertEqual(result(),['unavailable','unavailable'])

    def test_repeated_links_and_never_downloaded(self):
        rows=[record(1,'a'),record(2,'a',url=URL+'?version=1'),record(3,None,status='404',url=URL+'other.jpg')]
        self.assertEqual(len(catalog([PERSON],rows)[0]['photos']),1)
        self.assertEqual(catalog([PERSON],rows[2:]),[])


@unittest.skipUnless(importlib.util.find_spec('flask'), '未安装可选网站依赖')
class SiteTest(unittest.TestCase):
    def setUp(self):
        from member_audit.site import create_app
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        data=b'archive sample'
        self.key=sha256(data).hexdigest()
        rows=[record(0,'c','avatar',url=URL+'old.jpg'),record(1,'d','avatar',url=URL+'new.jpg'),
              record(1,self.key),record(2,'e')]
        index=catalog([PERSON],rows)
        store(self.root/'catalog.json',json.dumps(index).encode())
        store(self.root/f'images/{self.key[:2]}/{self.key}.jpg',data)
        self.client=create_app(self.root,password='demo').test_client()
        self.endpoint='/api/archive/'+self.key

    def test_single_avatar_and_direct_link_only(self):
        images=self.client.get('/api/gallery?id=1').json['items'][0]['photos']
        self.assertEqual([p['url'] for p in images],[URL+'new.jpg',URL])
        lost=self.client.get('/api/gallery?mode=archive&id=1').json['items'][0]['photos']
        self.assertEqual(len(lost),1)
        self.assertEqual(lost[0]['key'],self.key)
        self.assertIsNone(lost[0]['url'])
        self.assertNotIn('path',lost[0])
        self.assertEqual(self.client.get('/catalog.json').status_code,404)
        self.assertEqual(self.client.get('/images/'+self.key+'.jpg').status_code,404)
        self.assertEqual(self.client.get(self.endpoint).status_code,405)
        self.assertEqual(self.client.post('/api/archive/e',json={'password':'demo'}).status_code,404)

    def test_password_attempts_and_forwarding_header(self):
        for i in range(5):
            res=self.client.post(self.endpoint,json={'password':'wrong'},headers={'X-Forwarded-For':f'192.0.2.{i}'})
            self.assertEqual(res.status_code,403)
        self.assertEqual(self.client.post(self.endpoint,json={'password':'demo'}).status_code,429)

    def test_rolling_limit(self):
        from member_audit.site import reserve
        path=self.root/'quota.sqlite'
        for _ in range(50):
            with self.client.post(self.endpoint,json={'password':'demo'}) as res:
                self.assertEqual(res.data,b'archive sample')
                self.assertIn('attachment',res.headers['Content-Disposition'])
        self.assertEqual(self.client.post(self.endpoint,json={'password':'demo'}).status_code,429)
        self.assertTrue(reserve(path,'192.0.2.2',True,100))
        self.assertTrue(reserve(path,'127.0.0.1',True,9999999999))
