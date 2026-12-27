import unittest
from member_audit.library import catalog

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
