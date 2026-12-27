"""Loopback-only preview. No directory routes, database access or remote image proxy."""
from collections import Counter
from hashlib import sha256
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
from time import time

from flask import Flask, abort, jsonify, request, send_file

from .photo_db import CREDS, LOCAL


def address(ip):
    addr = ipaddress.ip_address(ip)
    return str(getattr(addr,'ipv4_mapped',None) or addr)


def reserve(path, ip, success, now):
    # A rolling window shared across restarts and threads. Untrusted forwarding headers are ignored.
    conn = sqlite3.connect(path,timeout=5)
    try:
        conn.execute('CREATE TABLE IF NOT EXISTS access(ip TEXT, at INTEGER, success INTEGER)')
        conn.execute('BEGIN IMMEDIATE')
        conn.execute('DELETE FROM access WHERE at<=?',(now-3600,))
        counts = dict(conn.execute('SELECT success,count(*) FROM access WHERE ip=? GROUP BY success',(ip,)))
        if counts.get(0,0)>=5 or counts.get(1,0)>=50:
            return False
        conn.execute('INSERT INTO access VALUES(?,?,?)',(ip,now,int(success)))
        conn.commit()
        return True
    finally:
        conn.close()


def create_app(root=LOCAL, password=None, contact='请联系站点管理员获取口令'):
    app = Flask(__name__,static_folder=None)
    app.config.update(MAX_CONTENT_LENGTH=1024)
    people = json.loads((root/'catalog.json').read_bytes())
    html = Path(__file__).with_name('site.html').read_text(encoding='utf8')
    archived, public, gallery = {}, set(), []
    for m in people:
        # Every member has at most one active portrait. All prior versions stay in the archive.
        visible = []
        for p in m['photos']:
            if p['state']=='live':
                public.add(p['sha'])
            if p['kind']=='avatar' and any(x['kind']=='avatar' for x in visible):
                continue
            visible.append({k:p[k] for k in ('kind','state','day','official','url')}
                           | {'key':p['sha'] if p['state']!='live' else None})
        gallery.append(dict(id=m['id'],name=m['name'],group=m['group'],photos=visible))
    for m in people:
        for p in m['photos']:
            if p['state']!='live' and p['sha'] not in public:
                archived[p['sha']] = p['path']
    # A digest that still has a live address can be downloaded there without using local traffic.
    live = {p['sha']:p['url'] for m in people for p in m['photos'] if p['state']=='live'}
    for m in gallery:
        for p in m['photos']:
            if p['key'] in live:
                p.update(url=live[p['key']],key=None,state='live')
    stats = Counter(p['state'] for m in gallery for p in m['photos'])

    @app.after_request
    def security(response):
        response.headers['X-Content-Type-Options']='nosniff'
        response.headers['Referrer-Policy']='no-referrer'
        response.headers['Cache-Control']='no-store'
        response.headers['Content-Security-Policy']=("default-src 'none'; img-src https:; connect-src 'self'; "
            "script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        return response

    @app.get('/')
    def home():
        return html

    @app.get('/api/gallery')
    def page():
        term=request.args.get('q','')[:80].strip().casefold()
        group=request.args.get('group','')
        mode=request.args.get('mode','live')
        n=max(1,request.args.get('page',1,type=int))
        member=request.args.get('id',type=int)
        items=[]
        for m in gallery:
            if member is not None and m['id']!=member:
                continue
            if group and m['group']!=group:
                continue
            if term and term not in (m['name'] or '').casefold() and term!=str(m['id']):
                continue
            photos=[p for p in m['photos'] if (p['state']=='live') == (mode=='live')]
            if not photos:
                continue
            item=dict(id=m['id'],name=m['name'],group=m['group'],count=len(photos))
            if member is not None:
                item['photos']=photos
            else:
                item['cover']=photos[0]['url']
            items.append(item)
        return jsonify(items=items[(n-1)*20:n*20],total=len(items),pages=(len(items)+19)//20,
                       members=len(gallery),live=stats['live'],archive=sum(stats.values())-stats['live'],
                       groups=list(dict.fromkeys(m['group'] for m in gallery if m['group'])),contact=contact)

    @app.post('/api/archive/<key>')
    def download(key):
        if not request.is_json or request.headers.get('Sec-Fetch-Site','same-origin') not in ('same-origin','none'):
            abort(403)
        body=request.get_json(silent=True)
        value=body.get('password') if isinstance(body,dict) else None
        if not password or not isinstance(value,str) or key not in archived:
            abort(404)
        ok=secrets.compare_digest(value.encode(),password.encode())
        if not reserve(root/'quota.sqlite',address(request.remote_addr),ok,int(time())):
            abort(429)
        if not ok:
            abort(403)
        rel=archived[key]
        if not re.fullmatch(r'images/[0-9a-f]{2}/[0-9a-f]{64}\.(jpg|png|webp)',rel):
            abort(404)
        path=root/rel
        if (not path.resolve().is_relative_to((root/'images').resolve()) or not path.is_file()
                or sha256(path.read_bytes()).hexdigest()!=key):
            abort(404)
        return send_file(path,as_attachment=True,conditional=False,etag=False)

    return app


if __name__ == '__main__':
    from waitress import serve
    os.umask(0o077)
    CREDS.mkdir(mode=0o700,parents=True,exist_ok=True)
    token=CREDS/'download.key'
    if not token.exists():
        with token.open('x') as f:
            f.write(secrets.token_urlsafe(24))
    if token.stat().st_mode & 0o077:
        raise SystemExit('下载口令文件必须只有本人能读')
    contact=os.environ.get('PHOTO_CONTACT','请联系站点管理员获取口令')
    print('本机图库 http://127.0.0.1:18808/　口令文件',token,flush=True)
    serve(create_app(password=token.read_text().strip(),contact=contact),
          host='127.0.0.1',port=18808,threads=4,max_request_body_size=1024)
