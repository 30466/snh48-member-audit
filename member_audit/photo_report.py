"""Render a local comparison of the current selection and the untouched baseline."""
import json
from pathlib import Path

from .photo_db import LOCAL, sql
from .photos import store


def generate():
    data = sql("""SELECT JSON_OBJECT('id',m.唯一ID,'name',m.姓名,'sid',m.SID,
        'kind',p.kind,'pos',p.position_no,'origin',p.origin,'file',p.storage_path,
        'old',f.storage_path,'status',o.fetch_status)
        FROM member_snapshot m JOIN current_member_photos p ON p.member_id=m.唯一ID
        LEFT JOIN original_photos o ON o.member_id=p.member_id AND o.kind=p.kind AND o.position_no=p.position_no
        LEFT JOIN photo_files f ON f.sha256=o.file_sha
        ORDER BY m.唯一ID,FIELD(p.kind,'avatar','full_body','uniform_history','portrait_history'),p.position_no;""")
    records = {}
    for line in data.splitlines():
        r = json.loads(line)
        item = records.setdefault(r['id'],dict(id=r['id'],name=r['name'],sid=r['sid'],rows=[]))
        item['rows'].append({k:r[k] for k in ('kind','pos','origin','file','old','status')})
    markup = Path(__file__).with_name('photo_report.html').read_text(encoding='utf8')
    payload = json.dumps(list(records.values()),ensure_ascii=False).replace('<',r'\u003c')
    store(LOCAL/'新旧照片对照.html',markup.replace('/*DATA*/',payload).encode())


if __name__ == '__main__':
    generate()
