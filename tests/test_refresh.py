import tempfile
import unittest
from pathlib import Path
from hashlib import sha256
from unittest.mock import patch
from member_audit import partner, photos


class RefreshTests(unittest.TestCase):
    def test_source_guard(self):
        partner.check_legacy(partner.LEGACY)
        for names in [partner.LEGACY-{'users'},partner.LEGACY|{'flyway_schema_history'}]:
            with self.assertRaises(ValueError):
                partner.check_legacy(names)

    @patch('member_audit.photos.sleep')
    @patch('member_audit.photos.HTTPSConnection')
    def test_incremental(self, connection, sleep):
        old = b'\xff\xd8\xff'+b'x'*600+b'\xff\xd9'
        row = dict(sha256=sha256(old).hexdigest(),ext='jpg',bytes=len(old),etag='"abc"',modified='yesterday')
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp)/'old.jpg'
            src.write_bytes(old)
            fetch = photos.incremental({'https://example.org/id.jpg':(row,src)})
            response = connection.return_value.getresponse.return_value
            response.status = 304
            info, path = fetch('example.org','/id.jpg')
            self.assertTrue(info['reused'])
            self.assertEqual(path,src)
            headers = connection.return_value.request.call_args.kwargs['headers']
            self.assertEqual(headers['If-None-Match'],'"abc"')
            self.assertEqual(headers['If-Modified-Since'],'yesterday')
            response.status = 200
            response.read.return_value = old.replace(b'x',b'y')
            info, _ = fetch('example.org','/id.jpg')
            self.assertNotEqual(info['sha256'],row['sha256'])
            self.assertEqual(src.read_bytes(),old)
            src.write_bytes(b'broken')
            fetch('example.org','/id.jpg')
            self.assertNotIn('If-None-Match',connection.return_value.request.call_args.kwargs['headers'])
