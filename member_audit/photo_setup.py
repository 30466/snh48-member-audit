"""One-time provisioning for a new, local snh48_photos database on a Mac."""
import argparse
import os
from pathlib import Path
import secrets
import subprocess

from .photo_db import DATABASE, SOCKET, CREDS, LOCAL, KEYS, flyway

CLIENT = ['--protocol=socket', '--socket='+SOCKET, '--host=localhost']
ROOT_CMD = ['mysql','--no-defaults',*CLIENT,'-uroot','-BN']


def setup():
    checks = """SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='snh48_photos';
        SELECT COUNT(*) FROM mysql.user WHERE user IN
        ('snh48_photos_ddl','snh48_photos_writer','snh48_photos_reader');"""
    if subprocess.check_output(ROOT_CMD+['-e',checks],text=True).split() != ['0','0']:
        raise ValueError('已存在同名数据库或账号，停止创建')
    CREDS.mkdir(parents=True,mode=0o700,exist_ok=False)
    ddl = 'CREATE DATABASE snh48_photos CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;\n'
    for role in ('ddl','writer','reader'):
        user = DATABASE+'_'+role
        token = secrets.token_hex(32)
        filename = role+'.cnf' if role!='ddl' else 'ddl.secret'
        value = f'[client]\nuser={user}\npassword={token}\n' if role!='ddl' else token
        with os.fdopen(os.open(CREDS/filename,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as f:
            f.write(value)
        ddl += f"CREATE USER '{user}'@'localhost' IDENTIFIED BY '{token}';\n"
    ddl += r"GRANT ALL ON `snh48\_photos`.* TO 'snh48_photos_ddl'@'localhost';"
    subprocess.run(ROOT_CMD,input=ddl,text=True,check=True)
    flyway('migrate')
    flyway('validate')
    grants = ''
    for table in ('member_snapshot','original_photos','photo_files','photo_batches','batch_members',
                  'identity_decisions','identity_links','captured_photos','photo_releases','link_checks','photo_link_history','photo_library',
                  'photo_candidates','current_member_photos'):
        rights = 'SELECT' if table in ('photo_candidates','current_member_photos','photo_link_history','photo_library') else 'SELECT,INSERT'
        grants += f"GRANT {rights} ON {DATABASE}.{table} TO 'snh48_photos_writer'@'localhost';\n"
    grants += "GRANT SELECT ON snh48_photos.current_member_photos TO 'snh48_photos_reader'@'localhost';"
    subprocess.run(ROOT_CMD,input=grants,text=True,check=True)


def export(config):
    if config.stat().st_mode & 0o077:
        raise ValueError('只读配置文件必须仅本人可读')
    args = ['--defaults-file='+str(config.resolve()),*CLIENT]
    fields = ','.join(f"'{k}',`{k}`" for k in KEYS)
    query = f"""START TRANSACTION READ ONLY;
        SELECT JSON_OBJECT({fields}) FROM member_details_zh ORDER BY 唯一ID; ROLLBACK;"""
    rows = subprocess.check_output(['mysql', *args,'--default-character-set=utf8mb4','--raw','-BN',
                                    'cp_local','-e',query])
    if not rows:
        raise ValueError('成员表为空')
    folder = LOCAL/'original'
    folder.mkdir(mode=0o700,parents=True,exist_ok=False)
    with (folder/'members.sql').open('xb') as out:
        subprocess.run(['mysqldump',*args,'--skip-lock-tables','--no-tablespaces','--single-transaction',
                        '--skip-triggers','--set-gtid-purged=OFF','--no-create-db','--skip-add-drop-table',
                        'cp_local','member_details_zh','snh48_election_ranks'],stdout=out,check=True)
    (folder/'members.jsonl').write_bytes(rows)


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['create','export'])
    parser.add_argument('--source',type=Path)
    args = parser.parse_args()
    if args.action == 'create':
        setup()
    elif args.source:
        export(args.source)
    else:
        parser.error('导出需要 --source 本机只读配置文件')
