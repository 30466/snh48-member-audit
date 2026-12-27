"""Save files currently available at the original photo addresses, without replacing links."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.client import HTTPSConnection, HTTPException
import json
import os
from pathlib import Path
import re
from threading import Lock
from urllib.parse import urlsplit

from .photos import GROUPS, retrieve, store, image_index, incremental

KINDS = {'头像': 'avatar', '全身照': 'full_body', '历史队服照': 'uniform_history', '历史公式照': 'portrait_history'}
HOSTS = {'source.48.cn', 'idft.snh48.com', 'www.shy48.com', 'pic1.imgdb.cn', 'tuchuang.org.cn',
         'default-u1dlkoc3.cdn.7caiyun.com'} | {f'www.{g.lower()}48.com' for g in GROUPS}


def split_links(member):
    for key, kind in KINDS.items():
        for pos, value in enumerate((member[key] or '').split(';'), 1):
            if value.strip():
                yield kind, pos, value.strip()


def target(link):
    # Only fixed image hosts. Drop cache-busting parameters, never forward a query.
    if re.match(r'^/(mediasource|[0-9]{8})/', link):
        link = 'https://source.48.cn' + link
    p = urlsplit(link)
    if (p.scheme not in ('http', 'https') or p.netloc not in HOSTS or '..' in p.path
            or not re.fullmatch(r'/[a-zA-Z0-9/_().%+-]+\.(?:jpe?g|png|webp)', p.path, re.I)):
        return None
    return p.netloc, p.path


def get_original(pair):
    # This image host moved its existing files. Permit only its specific HTTPS image CDN.
    if pair[0] != 'pic1.imgdb.cn':
        return retrieve(*pair)
    info, data = retrieve(*pair)
    if info['status'] != '302':
        return info, data
    conn = HTTPSConnection(pair[0], timeout=10)
    try:
        conn.request('GET', pair[1], headers={'User-Agent':'snh48-member-audit/1.1'})
        resp = conn.getresponse()
        if resp.status in (429, 403, 503):
            raise RuntimeError('站点暂停服务')
        dest = urlsplit(resp.getheader('Location', ''))
        if (resp.status == 302 and dest.netloc == 'files.superbed.cc' and dest.scheme == 'https'
                and not dest.query and re.fullmatch(r'/proxy/[0-9a-f]{32,1024}', dest.path)):
            return retrieve(dest.netloc, dest.path)
    except (OSError, HTTPException, ValueError):
        return {'status': 'network'}, None
    finally:
        conn.close()
    return info, data


def capture(folder):
    members = (folder/'members.jsonl').read_bytes().splitlines()
    links = sorted({link for m in map(json.loads, members) for _, _, link in split_links(m)})
    base = Path(__file__).resolve().parents[1]/'local'
    manifests = [base/'original/observations.jsonl', *(base/'source-exports').glob('*/observations.jsonl')]
    index = image_index(base, [p for p in manifests if p.parent != folder])
    observe(folder,links,incremental(index))


def observe(folder,links,request=None):
    folder.mkdir(parents=True,exist_ok=True,mode=0o700)
    output = folder/'observations.jsonl'
    done = set()
    if output.exists():
        done = {json.loads(line)['url'] for line in output.read_bytes().splitlines()}
    stopped, lock = set(), Lock()

    def save(link):
        pair = target(link)
        if not pair:
            info = {'status': 'unsupported'}
        elif pair[0] in stopped:
            info = {'status': 'skipped'}
        else:
            try:
                if request and pair[0] != 'pic1.imgdb.cn':
                    info, data = request(*pair)
                else:
                    info, data = get_original(pair)
                if info['status'] == 'ok':
                    digest = info['sha256']
                    rel = f"images/{digest[:2]}/{digest}.{info['ext']}"
                    if isinstance(data,Path):
                        dest = folder/rel
                        dest.parent.mkdir(parents=True,exist_ok=True)
                        try:
                            os.link(data,dest)
                        except FileExistsError:
                            pass
                        except OSError:
                            store(dest,data.read_bytes())
                    else:
                        store(folder/rel, data)
                    info['file'] = rel
            except RuntimeError:
                with lock:
                    stopped.add(pair[0])
                info = {'status': 'blocked'}
        info['url'] = link
        info['observed'] = datetime.now(timezone.utc).isoformat(timespec='seconds')
        with lock:
            with output.open('a', encoding='utf8') as file:
                file.write(json.dumps(info, ensure_ascii=False) + '\n')
        return info['status']

    stats = Counter()
    with ThreadPoolExecutor(max_workers=4) as pool:
        for i, status in enumerate(pool.map(save, [u for u in links if u not in done]), 1):
            stats[status] += 1
            if i % 500 == 0:
                print(i, dict(stats), flush=True)
    print(len(links), 'links, already recorded', len(done), dict(stats))


if __name__ == '__main__':
    capture(Path('local/original'))
