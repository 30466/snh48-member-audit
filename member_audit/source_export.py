"""Read only member details, never account or CP tables. Write immutable UTC exports."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import subprocess

from . import photo_db as db
from .originals import split_links, capture
from .photos import store


def read_source(config, database):
    if config.stat().st_mode & 0o077:
        raise ValueError('数据库配置文件需 chmod 600')
    fields = ','.join("'"+key+"',`"+key+"`" for key in db.KEYS)
    sql = 'START TRANSACTION READ ONLY; SELECT JSON_OBJECT('+fields+') FROM member_details_zh ORDER BY 唯一ID; COMMIT;'
    result = subprocess.check_output(['mysql','--defaults-file='+str(config.resolve()),
        '--default-character-set=utf8mb4','--batch','--raw','-N','--database='+database],
        input=sql,text=True)
    if not result.strip():
        raise ValueError('源成员表为空')
    return result.encode()


def archive(payload, label, stamp):
    folder = db.LOCAL/'source-exports'/stamp.strftime('%Y%m%dT%H%M%S.%fZ')
    folder.mkdir(mode=0o700,parents=True,exist_ok=False)
    store(folder/'members.jsonl',payload)
    digest = sha256(payload).hexdigest()
    rows = [json.loads(line) for line in payload.splitlines()]
    profiles, links = [], []
    for row in rows:
        mid = int(row['唯一ID'])
        profiles.append((0,mid,json.dumps(row,ensure_ascii=False)))
        for kind,pos,url in split_links(row):
            links.append((0,mid,kind,pos,url))
    meta = dict(source=label,captured_at=stamp.isoformat(),sha256=digest,members=len(profiles),slots=len(links))
    store(folder/'manifest.json',json.dumps(meta,ensure_ascii=False,indent=2).encode())
    sql = 'START TRANSACTION;'+db.insert('source_exports',['source_label','captured_at','manifest_sha'],
        [(label,stamp.strftime('%Y-%m-%d %H:%M:%S.%f'),digest)])+'SET @export=LAST_INSERT_ID();'
    for table,cols,values in [('source_export_members','export_id source_member_id profile',profiles),
        ('source_export_images','export_id source_member_id kind position_no source_url',links)]:
        sql += db.insert(table,cols.split(),values).replace('(0,','(@export,')
    db.sql(sql+'COMMIT;')
    print(folder, len(profiles),'成员',len(links),'图片位置')
    return folder


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config',type=Path,default=db.CREDS/'source.cnf')
    parser.add_argument('--database',required=True)
    parser.add_argument('--label',default='partner')
    parser.add_argument('--images',action='store_true',help='按本次清单另存原图与逐条下载时间')
    args = parser.parse_args()
    stamp = datetime.now(timezone.utc)
    folder = archive(read_source(args.config,args.database),args.label,stamp)
    if args.images:
        capture(folder)


if __name__ == '__main__':
    main()
