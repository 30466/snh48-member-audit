"""Build a minimal, offline web index. The gallery process never needs SQL credentials."""
from collections import defaultdict
from hashlib import sha256
import json
import os
import secrets
from pathlib import Path
import sys

from . import photo_db as db
from .originals import observe, target
from .photos import store, IDFT


def public_url(url):
    pair = target(url)
    if not pair and url.startswith('https://'+IDFT+'/image/member/'):
        # This URL is accepted only after stage() has validated its exact SID and position.
        return url
    if not pair:
        return None
    return 'https://'+pair[0]+pair[1]


def recheck(folder):
    # Do not double-fetch slots just checked in this batch. Include URLs dropped from the roster.
    key = sha256((folder/'photos.json').read_bytes()).hexdigest()
    batch = int(db.sql('SELECT id FROM photo_batches WHERE manifest_sha='+db.literal(key)))
    urls = db.sql(f"""SELECT DISTINCT JSON_QUOTE(h.source_url) FROM photo_link_history h
        WHERE h.batch_id < {batch} AND h.origin <> 'check'
        AND NOT EXISTS (SELECT 1 FROM photo_link_history t WHERE t.batch_id={batch}
                        AND CAST(h.source_url AS BINARY)=CAST(t.source_url AS BINARY));""")
    todo = set(map(json.loads,urls.splitlines()))
    if not todo:
        return
    checks = db.LOCAL/'checks'/key
    observe(checks,sorted(todo))
    files,rows = {},[]
    for line in (checks/'observations.jsonl').read_bytes().splitlines():
        item = json.loads(line)
        if item['url'] not in todo:
            continue
        digest = db.verify_file(checks,item,files,db.LOCAL)
        rows.append((batch,item['url'],db.stamp(item['observed']),item['status'],digest))
        todo.remove(item['url'])
    if todo:
        raise ValueError('复查记录不完整')
    db.sql('START TRANSACTION;'+db.add_files(files)+db.insert('link_checks',
           ('batch_id','source_url','observed_at','fetch_status','file_sha'),rows)+'COMMIT;')


def catalog(members, observations):
    # A later file at a reused URL cannot be used as a download for an older version.
    last, groups = {}, defaultdict(lambda: defaultdict(list))
    for r in observations:
        address = public_url(r['url'])
        if address and (address not in last or r['time'] >= last[address]['time']):
            last[address] = r
        if r['id'] and r['sha'] and r['status']=='ok':
            groups[r['id']][r['kind'],r['sha']].append(r)
    result = []
    for person in members:
        images = []
        for (kind,digest), rows in groups[person['id']].items():
            rows.sort(key=lambda r:(r['batch']>0,r['time'],-r['pos']),reverse=True)
            newest = rows[0]
            url, states = None, set()
            for r in rows:
                addr = public_url(r['url'])
                if not addr:
                    continue
                state = last[addr]
                if state['status']=='ok' and state['sha']==digest:
                    url = addr
                    break
                states.add('changed' if state['status']=='ok' else state['status'])
            reason = ('live' if url else 'changed' if 'changed' in states else
                      'missing' if states and states <= {'404','410'} else 'unavailable')
            images.append(dict(kind=kind,sha=digest,url=url,state=reason,day=newest['time'][:10],
                official=newest['batch']>0,position=newest['pos'],path=newest['file']))
        images.sort(key=lambda r:(r['kind']=='avatar',r['official'],r['day'],-r['position']),reverse=True)
        if images:
            result.append(dict(**person,photos=images))
    return result


def share_files(folder):
    # Only generated monthly runs and checks. Never modify a user-provided external snapshot.
    if folder.resolve().parent not in (db.LOCAL/'runs', db.LOCAL/'checks'):
        return
    for src in (folder/'images').glob('*/*'):
        dst = db.LOCAL/src.relative_to(folder)
        if src.is_symlink() or not dst.is_file() or src.samefile(dst):
            continue
        digest = src.stem
        if sha256(src.read_bytes()).hexdigest() != digest or sha256(dst.read_bytes()).hexdigest() != digest:
            raise ValueError('归档校验失败')
        tmp = src.with_name('.'+secrets.token_hex(12))
        try:
            os.link(dst,tmp)
            os.replace(tmp,src)
        finally:
            tmp.unlink(missing_ok=True)


def build():
    members = db.sql("""SELECT JSON_OBJECT('id',唯一ID,'name',姓名,'group',所属团体,
       'team',所属队伍,'gen',期数,'joined',入团时间,'birth',出生日期,'birthday',生日,'blood',血型,
       'origin',出生地,'zodiac',星座,'code',状态码,'visible',官网,'height',身高,'abbr',缩写,'pinyin',拼音)
                         FROM member_snapshot ORDER BY 唯一ID;""")
    observations = db.sql("""SELECT JSON_OBJECT('batch',batch_id,'id',member_id,'kind',kind,
        'pos',position_no,'url',source_url,'sha',file_sha,'status',fetch_status,
        'time',observed_at,'file',storage_path)
        FROM photo_link_history LEFT JOIN photo_files ON sha256=file_sha;""")
    result = catalog(map(json.loads,members.splitlines()),map(json.loads,observations.splitlines()))
    store(db.LOCAL/'catalog.json',json.dumps(result,ensure_ascii=False).encode())
    print('已更新图库索引',len(result),'位成员',sum(len(x['photos']) for x in result),'张照片')


if __name__ == '__main__':
    if len(sys.argv)>1:
        snapshot = Path(sys.argv[1])
        db.stage(snapshot)
        recheck(snapshot)
        share_files(snapshot)
        share_files(db.LOCAL/'checks'/sha256((snapshot/'photos.json').read_bytes()).hexdigest())
    build()
