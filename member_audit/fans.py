"""Independent public fan index. Never execute remote JavaScript."""
import argparse
import fcntl
import shutil
from collections import defaultdict
from datetime import datetime, timezone
from hashlib import sha256
from http.client import HTTPSConnection
import json
import re
from time import sleep

from . import photo_db as db
from .photos import store, retrieve

HOST = 'snh48-group-member-girls-gsz-1301155593.cos.ap-shanghai.myqcloud.com'
BASE = '/SNH48_GROUP_MEMBER_GIRLS_GSZ/'
ROOT = db.LOCAL / 'fans'
SOURCES = ('MemberLinkData', 'MemberLinkDataZXTT', 'GSZData')


def fetch():
    parts = []
    for suffix in SOURCES:
        conn = HTTPSConnection(HOST, timeout=20)
        try:
            conn.request('GET', BASE+'js/SNH48GroupMemberListPage'+suffix+'.js')
            r = conn.getresponse()
            data = r.read(4000001)
            if r.status != 200 or len(data) > 4000000:
                raise ValueError(f'{suffix}: HTTP {r.status}')
            parts.append(data)
        finally:
            conn.close()
        sleep(.5)
    key = sha256(b'\0'.join(parts)).hexdigest()
    for suffix, data in zip(SOURCES, parts):
        store(ROOT/key/(suffix+'.txt'), data)
    return key, [part.decode(errors='replace') for part in parts]


def parse(parts):
    versions = {}
    for block in re.split(r"memberListPageGSZVersion\s*:\s*'", parts[2])[1:]:
        code = block.split("'")[0]
        if not re.fullmatch('[A-Za-z0-9_]+', code) or code in versions:
            raise ValueError(code)
        versions[code] = dict(re.findall(r"memberGirlGSZ(DTM|DF[A-D])ImageFilePathName\s*:\s*'([^']+)'", block))
    members, links = {}, {}
    for section in re.split(r'var snh48GroupMemberListPageMemberLinkInfoArray_', '\n'.join(parts[:2]))[1:]:
        team = section.split()[0]
        for block in re.findall(r'\{([^{}]+)\}', section):
            hit = re.search(r"relativeMemberId\s*:\s*(\d+),\s*absoluteMemberId\s*:\s*(\d+),\s*memberName\s*:\s*'([^']+)'",block)
            if not hit:
                continue
            rel, sid, roman = hit.groups()
            ref = re.search(r"extend\s*:\s*'([^']+)'",block)
            root = ref[1] if ref else team+'_'+sid
            links[team+'_'+sid] = (root, sid, rel)
            if ref:
                continue
            name = re.search(r"memberNameCn\s*:\s*'([^']+)'",block)
            if not name or 'gszVersionList' not in block:
                raise ValueError(root)
            members[root] = (sid,json.loads('"'+name[1]+'"'),roman,re.findall(r"'([\w-]+)#([\w-]+)'",block))
    if not members or not versions:
        raise ValueError('索引结构变化')
    aliases = defaultdict(set)
    for key, (root,sid,rel) in links.items():
        visited = set()
        while root not in members and root in links and root not in visited:
            visited.add(root)
            root = links[root][0]
        if root in members:
            aliases[root].add((key.rsplit('_',1)[0],sid,rel))
    return members, aliases, versions


def paths(code, team, ids, templates):
    exact = {(sid,rel) for t,sid,rel in ids if t == team}
    group = team.split('_TEAM_')[0]
    choices = exact or {(sid,rel) for t,sid,rel in ids if t.startswith(group+'_')}
    if len(choices) != 1:
        return {}
    sid, rel = choices.pop()
    result = {}
    for slot, path in templates.items():
        for token, value in [('absoluteMemberId',sid),('relativeMemberId',rel),
                             ('teamCode',team.split('_')[-1].lower()),('extendName','png' if team.endswith('_HIII') else 'jpg')]:
            path = path.replace('$'+'{'+token+'}',value)
        if re.fullmatch(r'image/[a-zA-Z0-9_./-]+',path) and '..' not in path and path not in result.values():
            result[slot] = path
    return result


def stage(key, parts):
    members, aliases, versions = parse(parts)
    if sum(p.count('gszVersionList :') for p in parts[:2]) != len(members):
        raise ValueError('成员版本索引不完整')
    old = db.sql('SELECT id FROM fan_catalogs WHERE manifest='+db.literal(key))
    if old:
        return int(old)
    tables = {}
    def add(table, cols, *row):
        tables.setdefault(table,(cols.split(),[]))[1].append(row)
    for code in versions:
        add('fan_versions','version_code version_year',code,int(re.search('20[0-9]{2}',code)[0]))
    for root, person in members.items():
        sid,name,roman,editions = person
        add('fan_members','fan_sid display_name roman',sid,name,roman)
        for t, alias, rel in aliases[root]:
            add('fan_identities','fan_sid team historical_sid relative_id',sid,t,alias,rel)
        for code,t in editions:
            add('fan_editions','fan_sid version_code team',sid,code,t)
            for slot,path in paths(code,t,aliases[root],versions[code]).items():
                add('fan_slots','fan_sid version_code team slot source_path',sid,code,t,slot,path)
    statement = 'START TRANSACTION;'+db.insert('fan_catalogs',['manifest','source_url'],
        [(key,'https://'+HOST+BASE+'memberListSearch.html')])+'SET @catalog=LAST_INSERT_ID();'
    for table,(cols,rows) in tables.items():
        statement += db.insert(table,['catalog_id',*cols],[[0,*r] for r in rows]).replace('(0,','(@catalog,')
    return int(db.sql(statement+'COMMIT; SELECT @catalog;'))


def download(cid, limit, retry=False):
    pending = db.sql(f"""SELECT s.source_path FROM fan_slots s
      WHERE catalog_id={int(cid)} AND NOT EXISTS (
        SELECT 1 FROM fan_downloads d WHERE d.source_path=s.source_path
          AND d.fetch_status IN ('ok'{"" if retry else ",'404','410','invalid'"}))
      GROUP BY s.source_path
      ORDER BY MIN(fan_sid NOT IN (10341,30112)),MIN(slot<>'DTM'),MIN(fan_sid),s.source_path""").splitlines()
    print('待采集',len(pending),flush=True)
    if limit:
        pending = pending[:limit]
    for i,path in enumerate(pending,1):
        if not re.fullmatch(r'image/[a-zA-Z0-9_./-]+',path) or '..' in path:
            raise ValueError(path)
        if shutil.disk_usage(ROOT).free < 5 * 1024**3:
            raise RuntimeError('磁盘剩余不足 5 GiB，已暂停')
        result, data = retrieve(HOST, BASE+path)
        sha = result.get('sha256')
        sql = 'START TRANSACTION;'
        if sha:
            ext = result['ext']
            dest = db.LOCAL/f'images/{sha[:2]}/{sha}.{ext}'
            if not dest.exists():
                store(dest,data)
            elif sha256(dest.read_bytes()).hexdigest()!=sha:
                raise ValueError('本地文件校验异常')
            sql += f"""INSERT INTO photo_files(sha256,extension,byte_length)
              SELECT '{sha}','{ext}',{len(data)} WHERE NOT EXISTS
              (SELECT 1 FROM photo_files WHERE sha256='{sha}');"""
        now = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S')
        db.sql(sql+db.insert('fan_downloads',['source_path','observed_at','fetch_status','file_sha'],
                             [(path,now,result['status'],sha)])+'COMMIT;')
        if i%100==0:
            print(i,len(pending),flush=True)
        if result['status']=='network':
            sleep(15)
        sleep(.35)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--limit',type=int,default=0,help='最多下载多少个地址，0 为全部')
    parser.add_argument('--resume',action='store_true',help='继续最近一次索引')
    parser.add_argument('--retry',action='store_true',help='重试失效或非图片地址')
    parser.add_argument('--index-only',action='store_true')
    args = parser.parse_args()
    ROOT.mkdir(mode=0o700,parents=True,exist_ok=True)
    with (ROOT/'collect.lock').open('a') as lock:
        try:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit('已有粉丝站采集任务在运行')
        cid = int(db.sql('SELECT MAX(id) FROM fan_catalogs')) if args.resume else stage(*fetch())
        print('独立粉丝站索引',cid,flush=True)
        if not args.index_only:
            download(cid,args.limit,args.retry)


if __name__ == '__main__':
    main()
