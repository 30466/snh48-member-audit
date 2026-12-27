"""Copy a partner dump into fresh local schemas. Never migrate the source."""
import argparse
from datetime import datetime, timezone
import fcntl
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile

from . import photo_db as db
from .source_export import archive, read_source
from .originals import capture
from .photos import store

BACKUPS = Path.home()/'.local/share/snh48-member-audit/partner'
LEGACY = set('comment_likes_log cp_comments cp_creation_records cp_delete_logs cp_edit_logs cp_favorites cp_likes_log cp_votes_log login_attempts member_details_zh notifications user_cps username_changes_log users'.split())


def digest(path):
    h = sha256()
    with path.open('rb') as f:
        for part in iter(lambda:f.read(1024*1024),b''):
            h.update(part)
    return h.hexdigest()


def export(folder, database, existing):
    dump = folder/'original.sql'
    if existing:
        import shutil
        shutil.copyfile(existing,dump)
        if digest(existing) != digest(dump):
            raise ValueError('备份校验失败')
    else:
        config = db.CREDS/'source.cnf'
        if not config.is_file() or config.stat().st_mode & 0o077:
            raise ValueError('需要权限 600 的 source.cnf，未访问远端')
        if not re.fullmatch('[A-Za-z0-9_]+',database):
            raise ValueError('源库名称无效')
        prompt = []
        if not (db.CREDS/'unattended').exists():
            if not sys.stdin.isatty():
                raise ValueError('请在终端手动输入密码或先配置无人值守的只读账号')
            prompt = ['--password']
        part = folder/'partial.sql'
        with part.open('xb') as out:
            subprocess.run(['mysqldump','--defaults-file='+str(config),'--protocol=TCP',
                '--ssl-mode=REQUIRED',*prompt,'--single-transaction','--quick','--skip-lock-tables',
                '--no-tablespaces','--set-gtid-purged=OFF','--column-statistics=0',
                '--routines','--events','--triggers','--hex-blob','--default-character-set=utf8mb4',
                database],stdout=out,check=True)
        part.rename(dump)
    dump.chmod(0o400)
    return dump


def check_legacy(names):
    if set(names) != LEGACY:
        raise ValueError('表结构与原版 14 表不符，保留备份，暂停自动迁移')


def run(args, folder, now):
    dump = export(folder,args.database,args.from_dump)
    info = dict(captured_at=now.isoformat(),source='offline' if args.from_dump else args.database,
                sha256=digest(dump),status='backup')
    def save():
        store(folder/'manifest.json',json.dumps(info,ensure_ascii=False,indent=2).encode())
    save()
    with dump.open('rb') as f:
        tables = []
        for line in f:
            if re.search(rb'^(USE |CREATE DATABASE |/\*!.*?DEFINER=)',line,re.I):
                raise ValueError('发现额外对象或跨库指令，备份已保留，需单独审核')
            m = re.match(rb'^CREATE TABLE `(\w+)`',line)
            if m:
                tables.append(m[1].decode())
    check_legacy(tables)
    admin = db.CREDS/'restore-admin.cnf'
    if admin.exists() and admin.stat().st_mode & 0o077:
        raise ValueError('本地管理配置权限应为 600')
    login = ['--defaults-file='+str(admin)] if admin.exists() else ['--no-defaults','-uroot']
    socket = ['--protocol=SOCKET','--socket='+db.SOCKET,'--host=localhost','-BN','--default-character-set=utf8mb4']
    def local(sql):
        return subprocess.check_output(['mysql',*login,*socket],input=sql,text=True).strip()
    port = int(local('SELECT @@port'))
    tag = now.strftime('%Y%m%d%H%M%S')+secrets.token_hex(3)
    raw, work = 'auditraw'+tag,'auditwork'+tag
    user, password = 'archive'+secrets.token_hex(8),secrets.token_hex(32)
    account = "'"+user+"'@'localhost'"
    local(f"CREATE USER {account} IDENTIFIED BY '{password}'")
    try:
        with tempfile.TemporaryDirectory() as tmp:
            config = Path(tmp)/'local.cnf'
            store(config,f'[client]\nuser={user}\npassword={password}\nsocket={db.SOCKET}\nhost=localhost\n'.encode())
            def restore(schema):
                local(f'CREATE DATABASE {schema} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON {schema}.* TO {account}')
                with dump.open('rb') as data:
                    subprocess.run(['mysql','--defaults-file='+str(config),*socket,'--binary-mode',
                                    '--local-infile=0',schema],stdin=data,check=True)
                check_legacy(local(f'SHOW TABLES FROM {schema}').splitlines())
                return {t:int(local(f'SELECT COUNT(*) FROM {schema}.{t}')) for t in sorted(LEGACY)}
            info.update(original_schema=raw,counts=restore(raw),status='restored')
            save()
            payload = read_source(config,raw)
            local(f'REVOKE ALL PRIVILEGES ON {raw}.* FROM {account}')
            if args.upgrade:
                if restore(work)!=info['counts']:
                    raise ValueError('两份恢复结果不同')
                upgrade(work,user,password,port,args.migrations)
                info.update(work_schema=work,version=local(f'SELECT version FROM {work}.flyway_schema_history ORDER BY installed_rank DESC LIMIT 1'))
                save()
            dest = archive(payload,'partner-offline' if args.from_dump else 'partner',now)
            info.update(member_export=dest.name,status='exported')
            save()
    finally:
        # Keep a locked definer for SQL views in the isolated copy.
        local(f'ALTER USER {account} ACCOUNT LOCK')
    if args.images:
        capture(dest)
        from collections import Counter
        log = dest/'observations.jsonl'
        info['images'] = dict(Counter(json.loads(row)['status'] for row in log.read_bytes().splitlines())) if log.exists() else {}
    info.update(status='complete')
    save()
    print('已完成',folder,raw,info.get('work_schema',''),info.get('version',''))


def upgrade(schema,user,password,port,migrations):
    private = Path.home()/'.config/cp-atlas/private-migrations'
    if not migrations.is_dir() or not (private/'V1_1__seed_and_verify_election_ranks.sql').is_file():
        raise ValueError('缺少独立工作副本迁移目录或私有 V1.1')
    env = {k:v for k,v in os.environ.items() if not k.startswith('FLYWAY_')}
    env.update(FLYWAY_USER=user,FLYWAY_PASSWORD=password)
    cmd = ['flyway',f'-url=jdbc:mariadb://127.0.0.1:{port}/{schema}','-schemas='+schema,
           '-createSchemas=false','-cleanDisabled=true','-baselineVersion=0',
           '-locations=filesystem:'+str(migrations.resolve())+',filesystem:'+str(private)]
    for action in ('baseline','migrate','validate'):
        subprocess.run(cmd+[action],cwd=db.ROOT,env=env,check=True)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument('--database')
    group.add_argument('--from-dump',type=Path)
    p.add_argument('--upgrade',action='store_true')
    p.add_argument('--images',action='store_true')
    p.add_argument('--migrations',type=Path,default=db.ROOT.parent/'CP-H5/db/migration')
    args = p.parse_args()
    os.umask(0o077)
    BACKUPS.mkdir(mode=0o700,parents=True,exist_ok=True)
    now = datetime.now(timezone.utc)
    with (BACKUPS/'refresh.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        folder = BACKUPS/now.strftime('%Y%m%dT%H%M%S.%fZ')
        folder.mkdir()
        run(args,folder,now)


if __name__ == '__main__':
    main()
