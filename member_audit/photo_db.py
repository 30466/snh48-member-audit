"""Local, append-only photo archive. No connection to the CP service or any remote database."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess

from .originals import split_links
from .photos import host_for, slots, image_ext, store, LIMIT

ROOT = Path(__file__).resolve().parents[1]
LOCAL = ROOT/'local'
DATABASE = 'snh48_photos'
CREDS = Path.home()/'.config'/'snh48-member-audit'
SOCKET = os.environ.get('PHOTO_MYSQL_SOCKET','/tmp/mysql.sock')
KEYS = ('唯一ID','姓名','口袋ID','期数','昵称','缩写','身高','出生地','爱好','星座','入团时间',
        '所属团体','所属队伍','生日','创建时间','更新时间','状态','官网','状态码','经历','口号','SID',
        '头像','全身照','历史队服照','历史公式照','出生日期','退团时间','拼音','特长','血型')


def stamp(value):
    t = datetime.fromisoformat(value)
    if t.tzinfo is None:
        raise ValueError('缺少时区')
    return t.astimezone(timezone.utc).strftime('%Y-%m-%d %H:%M:%S')


def literal(value):
    if value is None:
        return 'NULL'
    if type(value) is int:
        return str(value)
    if not isinstance(value, str):
        raise ValueError('字段格式无效')
    return "CONVERT(X'" + value.encode().hex() + "' USING utf8mb4)"


def insert(table, columns, rows):
    # Table and column names are fixed in code. Only values come from the import files.
    prefix = 'INSERT INTO ' + table + '(' + ','.join(columns) + ') VALUES '
    return ''.join(prefix + ','.join('(' + ','.join(map(literal, row)) + ')' for row in rows[i:i+150])
                   + ';\n' for i in range(0, len(rows), 150))


def sql(statement):
    cfg = CREDS/'writer.cnf'
    if cfg.stat().st_mode & 0o077:
        raise ValueError('配置文件必须只允许本人读取')
    cmd = ['mysql', '--defaults-file='+str(cfg), '--protocol=SOCKET', '--socket='+SOCKET,
           '--host=localhost', '--default-character-set=utf8mb4', '--batch', '--raw', '-N', DATABASE]
    return subprocess.check_output(cmd, input="SET time_zone='+00:00';\n"+statement, text=True).strip()


def flyway(action):
    if action not in ('migrate', 'validate', 'info'):
        raise ValueError('不支持的操作')
    secret = CREDS/'ddl.secret'
    if secret.stat().st_mode & 0o077:
        raise ValueError('配置文件必须只允许本人读取')
    env = {k:v for k,v in os.environ.items() if not k.startswith('FLYWAY_')}
    env.update(FLYWAY_USER='snh48_photos_ddl', FLYWAY_PASSWORD=secret.read_text().strip())
    # Verify the local account over the Unix socket before JDBC, as in the CP migrations.
    subprocess.run(['mysql','--no-defaults','--protocol=SOCKET','--socket='+SOCKET,
                    '--user='+env['FLYWAY_USER'],DATABASE,'-e','DO 1'],
                   env={**env,'MYSQL_PWD':env['FLYWAY_PASSWORD']},check=True)
    subprocess.run(['flyway','-url=jdbc:mariadb://127.0.0.1:3306/'+DATABASE,
                    '-schemas='+DATABASE, '-createSchemas=false', '-cleanDisabled=true',
                    '-locations=filesystem:'+str(ROOT/'db/migration'),action], cwd=ROOT, env=env, check=True)


def verify_file(folder, row, files, storage):
    if row['status'] not in ('ok','shared'):
        return None
    digest, ext = row['sha256'], row['ext']
    if not re.fullmatch('[0-9a-f]{64}',digest) or ext not in ('jpg','png','webp'):
        raise ValueError('图片标识异常')
    rel = f'images/{digest[:2]}/{digest}.{ext}'
    path = folder/rel
    if row['file'] != rel or not path.resolve().is_relative_to(folder.resolve()) or path.stat().st_size > LIMIT:
        raise ValueError('文件不在预定路径或体积过大')
    data = path.read_bytes()
    if sha256(data).hexdigest() != digest or image_ext(data) != ext or row['bytes'] != len(data):
        raise ValueError('图片校验失败')
    dest = storage/rel
    if not dest.exists():
        store(dest, data)
    elif sha256(dest.read_bytes()).hexdigest() != digest:
        raise ValueError('归档文件已损坏')
    files[digest] = (digest,ext,len(data))
    return digest


def original(folder, storage):
    members = [json.loads(line) for line in (folder/'members.jsonl').read_bytes().splitlines()]
    if not members or any(set(m) != set(KEYS) for m in members):
        raise ValueError('原始成员字段不完整或字段已变更')
    observations = {}
    for line in (folder/'observations.jsonl').read_bytes().splitlines():
        r = json.loads(line)
        if r['url'] in observations:
            raise ValueError('原图清单有重复地址')
        observations[r['url']] = r
    files, links = {}, []
    for m in members:
        for kind,pos,url in split_links(m):
            r = observations[url]
            digest = verify_file(folder, r, files, storage)
            links.append((m['唯一ID'],kind,pos,url,r['status'],stamp(r['observed']),digest))
    if len({x[3] for x in links}) != len(observations):
        raise ValueError('原图清单与成员快照不一致')
    return members,files,links


def batch(folder, members, storage):
    payload = (folder/'photos.json').read_bytes()
    doc = json.loads(payload)
    rows = doc['rows']
    by_sid, known_names = defaultdict(list), Counter()
    for m in members:
        by_sid[m['SID']].append(m)
        known_names[m['姓名']] += 1
    people, seen, photos, files = {}, set(), [], {}
    owners = defaultdict(set)
    for r in rows:
        sid,group,name = r['sid'],r['group'],r['name']
        if not re.fullmatch('[1-9][0-9]{0,15}',sid) or not name or not group:
            raise ValueError('官网身份无效')
        if people.setdefault(sid,(group,name)) != (group,name):
            raise ValueError('同一 SID 资料不一致')
        key = r['kind'],r['position']
        host = host_for(group)
        paths = {(kind,pos): 'https://'+host+path for kind,pos,path in slots(sid,host)}
        if (sid,key) in seen or type(key[1]) is not int or key not in paths or r['url'] != paths[key]:
            raise ValueError('位置重复或非官网地址')
        seen.add((sid,key))
        digest = verify_file(folder,r,files,storage)
        if digest:
            owners[digest].add(sid)
        kind = 'avatar' if r['kind']=='portrait' else 'full_body'
        photos.append((sid,kind,key[1],r['url'],r['status'],stamp(r.get('observed',doc['fetched'])),digest))
    if not people or len(seen) != 5*len(people):
        raise ValueError('快照缺少应有位置，请保留未命中的记录')
    names = Counter(name for group,name in people.values())
    matches = []
    for sid,(group,name) in people.items():
        hit = by_sid[sid]
        if names[name] != 1:
            reason = 'multiple_official'
        elif not hit:
            reason = 'missing_sid'
        elif len(hit) != 1 or known_names[name]>1:
            reason = 'multiple_local'
        elif hit[0]['姓名'] != name:
            reason = 'name_conflict'
        else:
            reason = 'matched'
        matches.append((sid,name,group,hit[0]['唯一ID'] if reason=='matched' else None,reason))
    for i, item in enumerate(photos):
        if item[-1] and len(owners[item[-1]]) > 1:
            photos[i] = (*item[:4], 'shared', *item[5:])
    return sha256(payload).hexdigest(),stamp(doc['fetched']),files,matches,photos


def add_files(files):
    known = set(sql('SELECT sha256 FROM photo_files;').splitlines())
    return insert('photo_files', ('sha256','extension','byte_length'),
                  [record for digest,record in files.items() if digest not in known])


def seed():
    if sql('SELECT COUNT(*) FROM member_snapshot;') != '0':
        raise ValueError('已保存原始快照，禁止覆盖')
    members,files,links = original(LOCAL/'original',LOCAL)
    sql('START TRANSACTION;\n' +
        insert('member_snapshot', KEYS, [[m[k] for k in KEYS] for m in members]) +
        add_files(files) +
        insert('original_photos', ('member_id','kind','position_no','original_path','fetch_status','observed_at','file_sha'),links)
        + 'COMMIT;')
    print('原始快照', len(members), '成员', len(links), '照片位置', len(files), '不同文件')


def stage(folder):
    data = sql("SELECT JSON_OBJECT('唯一ID',唯一ID,'姓名',姓名,'SID',SID) FROM member_snapshot;")
    if not data:
        raise ValueError('先导入原始成员快照')
    members = [json.loads(line) for line in data.splitlines()]
    digest,when,files,people,photos = batch(folder,members,LOCAL)
    existing = sql('SELECT id FROM photo_batches WHERE manifest_sha='+literal(digest)+';')
    if existing:
        print('已存在批次', existing)
        return
    # Staging preserves the original manifest and leaves the selected batch unchanged.
    manifest = (folder/'photos.json').read_bytes()
    if sha256(manifest).hexdigest() != digest:
        raise ValueError('采集清单在导入时发生变化')
    store(LOCAL/'manifests'/(digest+'.json'), manifest)
    stmt = ('START TRANSACTION;\n' + add_files(files) +
            insert('photo_batches', ('manifest_sha','fetched_at'), [(digest,when)]) +
            'SET @batch=LAST_INSERT_ID();\n')
    for table,cols,entries in [
        ('batch_members',('sid','official_name','group_code','member_id','match_status'),people),
        ('captured_photos',('sid','kind','position_no','source_url','fetch_status','observed_at','file_sha'),photos)
    ]:
        for i in range(0,len(entries),150):
            stmt += 'INSERT INTO '+table+'(batch_id,'+','.join(cols)+') VALUES '
            stmt += ','.join('(@batch,'+','.join(map(literal,row))+')' for row in entries[i:i+150])+';\n'
    result = sql(stmt+'COMMIT; SELECT @batch;')
    print('已导入批次', result, '当前展示不变', dict(Counter(m[-1] for m in people)))


def select_batch(choice, reason):
    if not reason.strip() or len(reason)>255:
        raise ValueError('需要 1 至 255 字的切换原因')
    if choice == 'original':
        batch_id = None
    elif re.fullmatch('[1-9][0-9]{0,9}',choice):
        batch_id = int(choice)
        if sql('SELECT COUNT(*) FROM photo_candidates WHERE batch_id='+literal(batch_id)+';') == '0':
            raise ValueError('批次不存在或无可用照片')
    else:
        raise ValueError('使用批次号或 original')
    sql(insert('photo_releases', ('batch_id','reason'), [(batch_id,reason)]))


def status():
    print('切换记录 ID、批次、UTC、原因')
    print(sql('SELECT id,IFNULL(batch_id,"original"),selected_at,reason FROM photo_releases ORDER BY id DESC LIMIT 10;'))
    print('批次、SID 数、匹配数、采集位置、可用位置')
    print(sql("""SELECT m.batch_id,COUNT(DISTINCT m.sid),COUNT(DISTINCT m.member_id),
              COUNT(*),SUM(m.member_id IS NOT NULL AND p.fetch_status='ok')
              FROM batch_members m JOIN captured_photos p USING(batch_id,sid) GROUP BY m.batch_id;"""))
    print('当前来源、类型、数量、本地有文件')
    print(sql('SELECT origin,kind,COUNT(*),COUNT(file_sha) FROM current_member_photos GROUP BY origin,kind;'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='action',required=True)
    for cmd in ('migrate','validate','info','seed','status'):
        commands.add_parser(cmd)
    commands.add_parser('stage').add_argument('folder', type=Path)
    switch = commands.add_parser('select')
    switch.add_argument('batch')
    switch.add_argument('--reason',required=True)
    args = parser.parse_args()
    if args.action in ('migrate','validate','info'):
        flyway(args.action)
    elif args.action=='seed':
        seed()
    elif args.action=='stage':
        stage(args.folder)
    else:
        if args.action=='select':
            select_batch(args.batch,args.reason)
        status()


if __name__ == '__main__':
    main()
