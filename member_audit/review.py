"""Local three-source review. A self link means a distinct identity."""
from collections import defaultdict, Counter
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import sys
from .photo_db import LOCAL, sql, insert
from .identity import key, read, RULE
from .fans import HOST, BASE


def roots(nodes, choices):
    result = {}
    for start in nodes:
        path = set()
        k = start
        while k not in result:
            if k in path:
                raise ValueError('循环关联，请选定一个主记录 '+k)
            path.add(k)
            t = choices[k]['target'] if k in choices else nodes[k]['auto']
            if not t or t == k:
                break
            k = t
        for p in path:
            result[p] = result.get(k,k)
    return result


def build():
    from opencc import OpenCC
    convert = OpenCC('t2s').convert
    e,b,c = read(f"""SELECT JSON_ARRAY(export_id,batch_id,catalog_id) FROM identity_links
      WHERE rule_version={RULE} ORDER BY export_id DESC,batch_id DESC,catalog_id DESC LIMIT 1""")[0]
    nodes = {}
    def add(k,n,info,ids,img,anchor=''):
        norm = key(n,convert)
        sig = sha256(json.dumps([k,norm,anchor]).encode()).hexdigest()
        nodes[k] = dict(name=n,norm=norm,info=info,ids=ids,img=img,sig=sig,auto='',reason='',tags=[],prev=0)
    for i,n,s,p,g,t,period,d,img in read(f"""SELECT JSON_ARRAY(m.source_member_id,
      profile->'$."姓名"',profile->'$."SID"',profile->'$."口袋ID"',profile->'$."所属团体"',
      profile->'$."所属队伍"',profile->'$."期数"',profile->'$."入团时间"',f.storage_path)
      FROM source_export_members m LEFT JOIN original_photos o ON o.member_id=m.source_member_id
      AND o.kind='avatar' AND o.position_no=1 AND o.original_path=profile->>'$."头像"'
      LEFT JOIN photo_files f ON f.sha256=o.file_sha WHERE export_id={e}"""):
        add('R'+str(i),n,' · '.join(str(x) for x in [g,t,period,d,'口袋 '+str(p) if p else ''] if x),
            [str(s)] if s else [],img,str(p or ''))
    for s,n,g,img in read(f"""SELECT JSON_ARRAY(m.sid,official_name,group_code,f.storage_path)
      FROM batch_members m LEFT JOIN captured_photos p ON p.batch_id=m.batch_id AND p.sid=m.sid AND p.kind='avatar'
      LEFT JOIN photo_files f ON f.sha256=p.file_sha WHERE m.batch_id={b}"""):
        add('O'+s,n,g,[s],img)
    pics = {}
    for sid,path,img in read(f"""SELECT JSON_ARRAY(s.fan_sid,s.source_path,f.storage_path)
      FROM fan_slots s JOIN fan_versions v USING(catalog_id,version_code)
      LEFT JOIN fan_downloads d ON d.source_path=s.source_path AND d.file_sha IS NOT NULL
      LEFT JOIN photo_files f ON f.sha256=d.file_sha WHERE s.catalog_id={c} AND s.slot='DTM'
      ORDER BY f.storage_path IS NULL,v.version_year DESC,s.source_path"""):
        pics.setdefault(sid,img or 'https://'+HOST+BASE+path)
    for sid,n,teams,ids in read(f"""SELECT JSON_ARRAY(m.fan_sid,display_name,
      GROUP_CONCAT(DISTINCT team ORDER BY team SEPARATOR ' / '),GROUP_CONCAT(DISTINCT historical_sid))
      FROM fan_members m LEFT JOIN fan_identities i USING(catalog_id,fan_sid)
      WHERE m.catalog_id={c} GROUP BY m.fan_sid,display_name"""):
        add('F'+str(sid),n,teams or '',sorted(set((ids or str(sid)).split(','))|{str(sid)}),pics.get(sid))
    for kind,s,i,ev in read(f"""SELECT JSON_ARRAY(source_kind,external_id,source_member_id,evidence)
      FROM identity_links WHERE export_id={e} AND batch_id={b} AND catalog_id={c} AND rule_version={RULE}"""):
        a = nodes[('O' if kind=='official' else 'F')+s]
        a.update(auto='R'+str(i) if i is not None else '',reason=ev['reason'])
    names,ids = defaultdict(list),defaultdict(list)
    linked = {a['auto'] for a in nodes.values()}
    for k,a in nodes.items():
        names[a['norm']].append(k)
        for s in a['ids']:
            ids[s].append(k)
    for k,a in nodes.items():
        same = names[a['norm']]
        candidates = set(same)
        for s in a['ids']:
            candidates.update(ids[s])
        if any(nodes[t]['norm']!=a['norm'] for t in candidates):
            a['tags'].append('编号冲突')
        if max(Counter(t[0] for t in same).values())>1:
            a['tags'].append('同名')
        if k.startswith('R') and k not in linked:
            a['tags'].append('原库未关联')
        elif not k.startswith('R') and not a['auto']:
            a['tags'].append('外站待定')
        candidates.discard(k)
        a['candidates']=sorted(candidates,key=lambda t:(t!=a['auto'],t[0]!='R',t))
        if not candidates:
            n=a['norm']
            a['similar']=sorted(t for t,r in nodes.items() if t!=k and len(n)>=3 and
                len(n)==len(r['norm']) and n[0]==r['norm'][0] and sum(x!=y for x,y in zip(n,r['norm']))==1)
    choices={}
    for j,k,t,x,y,note,at in read("""SELECT JSON_ARRAY(id,record_key,target_key,record_signature,
        target_signature,note,DATE_FORMAT(confirmed_at,'%Y-%m-%dT%H:%i:%s.%fZ')) FROM identity_decisions
        WHERE id IN (SELECT MAX(id) FROM identity_decisions GROUP BY record_key)"""):
        if k not in nodes:
            continue
        nodes[k]['prev']=j
        if nodes[k]['sig']==x and t in nodes and nodes[t]['sig']==y:
            choices[k]=dict(target=t,note=note,at=at)
        else:
            nodes[k]['tags'].append('旧映射变化')
            nodes[k]['auto']=''
    return [e,b,c,RULE],nodes,choices


def apply(batch,nodes,choices,data):
    if data['batch']!=batch:
        raise ValueError('批次不同，请复核')
    rows=[]
    updated=choices.copy()
    for k,d in data['changes'].items():
        t,note = d['target'],d['note']
        if k not in nodes or t not in nodes or not isinstance(note,str) or len(note)>500:
            raise ValueError('无效记录')
        at=datetime.strptime(d['at'],'%Y-%m-%dT%H:%M:%S.%fZ')
        if at > datetime.now(timezone.utc).replace(tzinfo=None):
            raise ValueError('确认时间在未来')
        old=choices.get(k)
        if old and old['target']==t and old['note']==note and datetime.strptime(old['at'],'%Y-%m-%dT%H:%M:%S.%fZ')==at:
            continue
        if nodes[k]['prev']!=d['prev']:
            raise ValueError('已有较新判断 '+k)
        updated[k]=d
        rows.append((k,t,nodes[k]['sig'],nodes[t]['sig'],note,at.isoformat(' ',timespec='milliseconds'),*batch,d['prev'] or None))
    roots(nodes,updated)
    if rows:
        cols='record_key target_key record_signature target_signature note confirmed_at export_id batch_id catalog_id rule_version previous_id'
        sql('START TRANSACTION;'+insert('identity_decisions',cols.split(),rows)+'COMMIT;')
    return len(rows)


def main():
    batch,nodes,choices=build()
    if len(sys.argv)>1:
        print('写入确认',apply(batch,nodes,choices,json.loads(Path(sys.argv[1]).read_text())))
        batch,nodes,choices=build()
    mapping=roots(nodes,choices)
    (LOCAL/'identity-union.json').write_text(json.dumps(dict(batch=batch,roots=mapping,manual=choices),ensure_ascii=False))
    payload=json.dumps(dict(batch=batch,nodes=nodes,saved=choices),ensure_ascii=False).replace('<',r'\u003c')
    page=Path(__file__).with_suffix('.html').read_text().replace('/*PAYLOAD*/',payload)
    (LOCAL/'成员逐条确认.html').write_text(page)
    print(len(nodes),len(set(mapping.values())),sum(bool(a['tags']) for a in nodes.values()),
          Counter(t for a in nodes.values() for t in a['tags']),Counter(k[0] for k,a in nodes.items() if a['img']))


if __name__=='__main__':
    main()
