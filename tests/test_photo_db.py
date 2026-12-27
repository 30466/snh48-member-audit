from contextlib import redirect_stdout
import hashlib
import io
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from member_audit import photo_db as db, library
from member_audit.originals import target, split_links
from member_audit.photos import slots

WHEN = '2026-01-01T10:00:00+08:00'


def member(number, name='合成甲'):
    row = dict.fromkeys(db.KEYS)
    row.update(唯一ID=number, SID=str(number), 姓名=name, 头像='https://source.48.cn/a.jpg',
               全身照='x;;x', 历史队服照='y', 口号="O'Neil\n第二行")
    return row


def synthetic_capture(folder, people, content=b'a'):
    entries = []
    for sid, name in people:
        for kind, pos, path in slots(sid):
            r = dict(sid=sid, name=name, group='SNH',kind=kind,position=pos,
                     url='https://www.snh48.com'+path,status='404')
            if kind=='portrait':
                data = b'\xff\xd8\xff' + content*600 + b'\xff\xd9'
                digest = hashlib.sha256(data).hexdigest()
                rel = f'images/{digest[:2]}/{digest}.jpg'
                db.store(folder/rel, data)
                r.update(file=rel, bytes=len(data), ext='jpg', sha256=digest, status='ok')
            entries.append(r)
    db.store(folder/'photos.json', json.dumps(dict(fetched=WHEN,rows=entries)).encode())
    return entries


class Archive(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.out = self.folder/'out'

    def test_original_positions_and_url_filter(self):
        self.assertEqual(list(split_links(member(1)))[2], ('full_body',3,'x'))
        self.assertEqual(target('/mediasource/test.jpg'),('source.48.cn','/mediasource/test.jpg'))
        self.assertEqual(target('http://www.gnz48.com/a.jpg?v=1'),('www.gnz48.com','/a.jpg'))
        for value in ('https://127.0.0.1/a.jpg','https://source.48.cn.invalid/a.jpg',
                      'https://source.48.cn/../b.jpg','https://user@source.48.cn/a.jpg'):
            self.assertIsNone(target(value))

    def test_ambiguity_missing_and_shared(self):
        synthetic_capture(self.folder, [('1','甲'),('2','乙'),('3','乙'),('4','戊'),('5','同名'),('8','缺失')])
        base = [member(1,'甲'),member(2,'乙'),member(4,'丙'),member(5,'同名'),member(6,'同名')]
        _,when,files,people,photos = db.batch(self.folder,base,self.out)
        self.assertEqual(when,'2026-01-01 02:00:00')
        self.assertEqual([m[-1] for m in people], ['matched','multiple_official','multiple_official',
                                                  'name_conflict','multiple_local','missing_sid'])
        self.assertEqual(len(files),1)
        self.assertEqual(photos[0][4],'shared')
        self.assertTrue(all(p[3] is None for p in people[1:]))

    def test_bad_manifest_and_file(self):
        rows = synthetic_capture(self.folder, [('1','甲')])
        for subset in (rows[:-1],rows+[rows[0]],[dict(rows[0],url='https://example.org/x')]+rows[1:]):
            db.store(self.folder/'photos.json',json.dumps(dict(fetched=WHEN,rows=subset)).encode())
            with self.assertRaises(ValueError):
                db.batch(self.folder,[],self.out)
        synthetic_capture(self.folder,[('1','甲')])
        (self.folder/rows[0]['file']).write_bytes(b'changed')
        with self.assertRaises(ValueError):
            db.batch(self.folder,[],self.out)


@unittest.skipUnless(os.getenv('RUN_PHOTO_DB_TEST')=='1','需要可创建临时库的本机 MySQL')
class MySQL(unittest.TestCase):
    def test_migration_stage_publish_revert(self):
        name = 'snh48_photo_test_' + secrets.token_hex(6)
        cli = ['mysql','--no-defaults','--protocol=socket','-uroot','-BN','--raw','--default-character-set=utf8mb4']
        subprocess.run(cli+['-e','CREATE DATABASE '+name],check=True)
        self.addCleanup(subprocess.run, cli+['-e','DROP DATABASE '+name],check=True)
        def query(text):
            return subprocess.check_output(cli+[name],input=text,text=True).strip()
        for migration in sorted((db.ROOT/'db/migration').glob('V*.sql'), key=lambda f: int(f.name.split('__')[0][1:])):
            query(migration.read_text())
        with tempfile.TemporaryDirectory() as temp, patch.object(db,'sql',query), redirect_stdout(io.StringIO()):
            root = Path(temp)
            from member_audit import source_export, fans
            from test_fans import PARTS
            self.assertEqual(fans.stage('a'*64,PARTS),1)
            self.assertEqual(fans.stage('a'*64,PARTS),1)
            self.assertEqual(query('SELECT COUNT(*) FROM fan_slots'),'2')
            self.assertEqual(query('SELECT COUNT(member_id) FROM fan_members'),'0')
            from datetime import datetime, timezone
            with patch.object(db, 'LOCAL', root):
                source_export.archive(json.dumps(member(1)).encode(),'test',datetime.now(timezone.utc))
                self.assertEqual(query('SELECT COUNT(*) FROM source_export_images'),'4')
                self.assertEqual(query('SELECT COUNT(*) FROM member_snapshot'),'0')
            orig = root/'original'
            db.store(orig/'members.jsonl',json.dumps(member(1)).encode())
            observations = [dict(status='404',url=url,observed=WHEN) for url in {r[2] for r in split_links(member(1))}]
            db.store(orig/'observations.jsonl','\n'.join(map(json.dumps,observations)).encode())
            with patch.object(db,'LOCAL',root):
                db.seed()
                with self.assertRaises(ValueError):
                    db.seed()
                self.assertEqual(query('SELECT 口号 FROM member_snapshot'),"O'Neil\n第二行")
                view = 'SELECT kind,position_no,origin,source_url,file_sha FROM current_member_photos ORDER BY 1,2'
                before = query(view)
                synthetic_capture(root/'snap',[('1','合成甲')])
                db.stage(root/'snap')
                db.stage(root/'snap')
                self.assertEqual(query('SELECT COUNT(*) FROM photo_batches'),'1')
                self.assertEqual(query("SELECT COUNT(*) FROM cp_gallery WHERE member_id=1 AND kind='avatar'"),"1")
                def fake_observe(directory, urls):
                    self.assertEqual(len(urls),3)
                    checks = [dict(url=url,status='404',observed=WHEN) for url in urls]
                    db.store(directory/'observations.jsonl','\n'.join(map(json.dumps,checks)).encode())
                with patch.object(library,'observe',fake_observe):
                    library.recheck(root/'snap')
                    library.recheck(root/'snap')
                self.assertEqual(query('SELECT COUNT(*) FROM link_checks'),'3')
                library.build()
                catalog = json.loads((root/'catalog.json').read_text())
                self.assertEqual(catalog[0]['photos'][0]['state'],'live')
                self.assertEqual(query(view), before)
                db.select_batch('1','启用快照')
                published = query(view)
                self.assertEqual(published.count('official'),1)
                self.assertEqual(published.count('original'),3)
                synthetic_capture(root/'snap',[('1','合成甲')],b'b')
                db.stage(root/'snap')
                db.select_batch('2','图片内容更换')
                self.assertNotEqual(query(view),published)
                db.select_batch('1','恢复上一版')
                self.assertEqual(query(view),published)
                db.select_batch('original','回原始版')
                self.assertEqual(query(view),before)
                self.assertEqual(query('SELECT COUNT(*) FROM photo_releases'),'5')
                with self.assertRaises(ValueError):
                    db.select_batch('999','未知批次')
