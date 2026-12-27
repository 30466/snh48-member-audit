"""Archive public member portraits and uniform photos, never write to MySQL."""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from hashlib import sha256
from http.client import HTTPSConnection, HTTPException
import json
import os
from pathlib import Path
import tempfile
from time import sleep

from .sources import fetch, snapshot

GROUPS = ('SNH', 'BEJ', 'GNZ', 'CKG', 'CGT')
LIMIT = 10 * 1024 * 1024
PREFIX = '/images/member/'
IDFT = 'idft.snh48.com'


def host_for(group):
    if group == 'IDFT':
        return IDFT
    # The group-wide SNH page is also used for legacy groups with no live site.
    return 'www.' + (group if group in GROUPS else 'SNH').lower() + '48.com'


def slots(sid, host=None):
    prefix = '/image/member/' if host == IDFT else PREFIX
    yield 'portrait', 1, prefix + f'zp_{sid}.jpg'
    for pos in range(1, 5):
        yield 'uniform', pos, prefix + f'gs4_{sid}_{pos}.jpg'


def image_ext(data):
    # Several real .jpg URLs serve PNGs. Never keep an HTML error as a photo.
    if data.startswith(b'\xff\xd8\xff') and b'\xff\xd9' in data[-64:]:
        return 'jpg'
    if data.startswith(b'\x89PNG\r\n\x1a\n') and data.endswith(b'IEND\xaeB`\x82'):
        return 'png'
    if data.startswith(b'RIFF') and data[8:12] == b'WEBP' and int.from_bytes(data[4:8], 'little') + 8 == len(data):
        return 'webp'
    return None


def store(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(data)
    os.replace(tmp.name, path)


def retrieve(host, path):
    for attempt in range(2):
        sleep(0.20 if not attempt else 2)
        conn = HTTPSConnection(host, timeout=12)
        try:
            conn.request('GET', path, headers={'User-Agent': 'snh48-member-audit/1.1'})
            response = conn.getresponse()
            if response.status != 200:
                if response.status in (429, 403, 503):
                    raise RuntimeError(f'{host} HTTP {response.status}，停止该站采集')
                if response.status >= 500 and not attempt:
                    continue
                return {'status': str(response.status)}, None
            data = response.read(LIMIT + 1)
            ext = image_ext(data)
            if not ext or len(data) > LIMIT or len(data) < 512:
                return {'status': 'invalid'}, None
            return {'status': 'ok', 'sha256': sha256(data).hexdigest(), 'ext': ext,
                    'bytes': len(data), 'modified': response.getheader('Last-Modified', '')}, data
        except (OSError, HTTPException):
            if attempt:
                return {'status': 'network'}, None
        finally:
            conn.close()


def collect(host, members, folder, request=retrieve):
    # IDFT does not publish zp_def. Cross-member duplicate checks still apply.
    default = {'status': 'ok', 'sha256': None}
    if host != IDFT:
        default, _ = request(host, PREFIX + 'zp_def.jpg')
    if default['status'] != 'ok':
        raise RuntimeError(f'{host} 无法核对默认图')
    result = []
    for i, member in enumerate(members, 1):
        sid = member['sid']
        for kind, pos, path in slots(sid, host):
            info, data = request(host, path)
            if info['status'] == 'ok' and info['sha256'] == default['sha256']:
                info = {'status': 'placeholder'}
            if info['status'] == 'ok':
                digest = info['sha256']
                rel = f"images/{digest[:2]}/{digest}.{info['ext']}"
                if not (folder / rel).exists():
                    store(folder / rel, data)
                info['file'] = rel
            result.append(dict(sid=sid, name=member['sname'], group=member['gname'],
                               kind=kind, position=pos, url='https://' + host + path, **info))
        if i % 25 == 0 or i == len(members):
            print(f'{host} {i}/{len(members)}', flush=True)
            store(folder / (host + '.partial'), json.dumps(result, ensure_ascii=False).encode())
    return result


def flag_shared(rows):
    owners = defaultdict(set)
    for row in rows:
        if row['status'] == 'ok':
            owners[row['sha256']].add(row['sid'])
    for row in rows:
        if row['status'] == 'ok' and len(owners[row['sha256']]) > 1:
            row['status'] = 'shared'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--snapshot', type=Path)
    parser.add_argument('--sid', action='append', help='只取指定官网 SID，可重复')
    parser.add_argument('-o', '--output', type=Path, required=True)
    args = parser.parse_args()
    roster = snapshot(args.snapshot) if args.snapshot else fetch()
    by_host = defaultdict(list)
    for member in roster['rows']:
        if not args.sid or member['sid'] in args.sid:
            by_host[host_for(member['gname'])].append(member)
    if not by_host or (args.sid and sum(map(len, by_host.values())) != len(set(args.sid))):
        parser.error('未在官网快照找到指定 SID')
    folder = args.output
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    store(folder/'roster.json', json.dumps(roster, ensure_ascii=False).encode())
    when = datetime.now(timezone.utc).isoformat(timespec='seconds')
    with ThreadPoolExecutor(max_workers=5) as pool:
        jobs = [pool.submit(collect, host, members, folder) for host, members in by_host.items()]
        rows = [row for job in jobs for row in job.result()]
    flag_shared(rows)
    obj = dict(fetched=when, roster_fetched=roster['fetched'], rows=rows)
    store(folder / 'photos.json', json.dumps(obj, ensure_ascii=False, indent=2).encode())
    for host in by_host:
        (folder / (host + '.partial')).unlink()
    from .gallery import generate
    generate(folder)
    print(folder / 'photos.json', sum(r['status'] == 'ok' for r in rows), '/', len(rows))


if __name__ == '__main__':
    main()
