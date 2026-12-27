import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from member_audit import photos
from member_audit.gallery import generate


class TestPhotos(unittest.TestCase):
    def test_group_sites_and_slots(self):
        host = photos.host_for('IDFT')
        self.assertEqual(host, 'idft.snh48.com')
        self.assertEqual(next(photos.slots('70001', host))[2], '/image/member/zp_70001.jpg')
        self.assertEqual(photos.host_for('CGT'), 'www.cgt48.com')
        self.assertEqual(photos.host_for('other.example'), 'www.snh48.com')
        self.assertEqual(list(photos.slots('123')), [('portrait', 1, '/images/member/zp_123.jpg')] +
                         [('uniform', i, f'/images/member/gs4_123_{i}.jpg') for i in range(1, 5)])

    def test_image_format(self):
        self.assertEqual(photos.image_ext(b'\xff\xd8\xffabc\xff\xd9'), 'jpg')
        self.assertEqual(photos.image_ext(b'\x89PNG\r\n\x1a\n...IEND\xaeB`\x82'), 'png')
        self.assertIsNone(photos.image_ext(b'<html>missing</html>'))
        self.assertIsNone(photos.image_ext(b'\xff\xd8\xfftruncated'))

    def test_offline_capture_and_shared_images(self):
        def request(host, path):
            if path.endswith('_4.jpg'):
                return {'status': '404'}, None
            key = 'a' if path.endswith(('def.jpg', '_3.jpg')) else 'b'
            return {'status': 'ok', 'sha256': key * 64, 'ext': 'jpg'}, b'x'
        with tempfile.TemporaryDirectory() as out:
            folder = Path(out)
            members = [{'sid': str(i), 'gname': 'BEJ', 'sname': '</script>合成'} for i in (1, 2)]
            rows = photos.collect('www.bej48.com', members, folder, request)
            self.assertEqual(len(rows), 10)
            self.assertEqual(len(list(folder.rglob('*.jpg'))), 1)
            self.assertEqual(rows[3]['status'], 'placeholder')
            self.assertEqual(rows[4]['status'], '404')
            photos.flag_shared(rows)
            self.assertEqual(rows[0]['status'], 'shared')
            photos.store(folder/'photos.json', json.dumps(dict(rows=rows, fetched='2026-01-01')).encode())
            generate(folder)
            html = (folder/'相册.html').read_text(encoding='utf8')
            self.assertNotIn('</script>合成', html)
            self.assertNotIn('/*INDEX*/', html)

    @patch('member_audit.photos.sleep')
    @patch('member_audit.photos.HTTPSConnection')
    def test_stop_on_rate_limit(self, connection, _sleep):
        connection.return_value.getresponse.return_value.status = 429
        with self.assertRaises(RuntimeError):
            photos.retrieve('www.snh48.com', '/images/member/zp_def.jpg')
        connection.assert_called_once()
