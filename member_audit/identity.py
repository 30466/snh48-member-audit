"""Offline reconciliation of three immutable catalogue snapshots."""
from collections import Counter, defaultdict
from html import escape
import json
import unicodedata
from .photo_db import LOCAL, sql, insert


RULE = 2
GLYPHS = str.maketrans('呉亜単霊娯', '吴亚单灵娱')


def key(name, convert):
    name = name.translate(GLYPHS)
    return convert(''.join(unicodedata.normalize('NFKC', name).split())).casefold()


def resolve(raw, records, convert):
    names, ids, peers = defaultdict(set), defaultdict(set), defaultdict(set)
    for mid, (name, sid, *_) in raw.items():
        names[key(name, convert)].add(mid)
        if sid:
            ids[sid].add(mid)
    for kind, ext, name, aliases in records:
        for sid in aliases:
            peers[sid].add((kind, ext, key(name, convert)))
    for kind, ext, name, aliases in records:
        norm = key(name, convert)
        by_name = names[norm]
        by_id = set().union(*(ids[s] for s in aliases))
        same = by_name & by_id
        other = set().union(*(peers[s] for s in aliases)) - {(kind, ext, norm)}
        conflict = any(k == kind or n != norm for k, _, n in other)
        if conflict or by_id - by_name:
            reason = '编号冲突'
        elif len(same) == 1:
            reason = '编号与姓名吻合'
        elif len(by_name) > 1:
            reason = '同名多条'
        elif by_name:
            reason = '仅姓名吻合'
        else:
            reason = '原库无候选'
        mid = next(iter(same)) if reason == '编号与姓名吻合' else None
        candidates = sorted(by_id | by_name)
        state = 'linked' if mid is not None else ('review' if candidates or conflict else 'missing')
        yield kind, ext, mid, state, dict(reason=reason, candidates=candidates,
            aliases=sorted(aliases), peers=sorted(other), normalized=norm)


def read(query):
    return [json.loads(line) for line in sql(query).splitlines()]


def main():
    from opencc import OpenCC
    e, b, c = read("""SELECT JSON_ARRAY(
      (SELECT id FROM source_exports ORDER BY captured_at DESC,id DESC LIMIT 1),
      (SELECT id FROM photo_batches ORDER BY fetched_at DESC,id DESC LIMIT 1),
      (SELECT MAX(id) FROM fan_catalogs))""")[0]
    if not all((e,b,c)):
        raise ValueError('缺少采集批次')
    raw = {i: (name,str(sid or ''),pocket,group) for i,name,sid,pocket,group in read(f"""
      SELECT JSON_ARRAY(source_member_id,profile->'$."姓名"',profile->'$."SID"',
      profile->'$."口袋ID"',profile->'$."所属团体"') FROM source_export_members WHERE export_id={e}""")}
    official = read(f"SELECT JSON_ARRAY(sid,official_name,group_code,match_status) FROM batch_members WHERE batch_id={b} ORDER BY sid")
    fan = read(f"SELECT JSON_ARRAY(fan_sid,display_name) FROM fan_members WHERE catalog_id={c} ORDER BY fan_sid")
    aliases = defaultdict(set)
    for sid, old in read(f"SELECT JSON_ARRAY(fan_sid,historical_sid) FROM fan_identities WHERE catalog_id={c}"):
        aliases[sid].add(str(old))
    records = [('official',s,n,{s}) for s,n,_,_ in official]
    records += [('fan',str(s),n,aliases[s] | {str(s)}) for s,n in fan]
    labels = {(k,s):n for k,s,n,_ in records}
    before = {s:(g,old) for s,_,g,old in official}
    rows, details, linked = [], [], defaultdict(lambda: defaultdict(list))
    for k,s,i,state,ev in resolve(raw,records,OpenCC('t2s').convert):
        rows.append((e,b,c,k,s,s if k=='official' else None,int(s) if k=='fan' else None,
                     i,state,json.dumps(ev,ensure_ascii=False),RULE))
        if i is not None:
            linked[i][k].append(s)
        def describe(j):
            name,sid,pocket,group = raw[j]
            return f"{name} {group} · #{j} / SID {sid or '—'} / 口袋 {pocket or '—'}"
        peers = '、'.join(f'{labels[a,t]} {t}' for a,t,_ in ev['peers'])
        group,old = before.get(s,('','')) if k=='official' else ('','')
        details.append((ev['reason'],('官网 '+group if k=='official' else '粉丝站'),
                        labels[k,s],s,'、'.join(ev['aliases']),peers,
                        describe(i) if i is not None else '；'.join(map(describe,ev['candidates'])),old))
    where = f'export_id={e} AND batch_id={b} AND catalog_id={c} AND rule_version={RULE}'
    if sql('SELECT COUNT(*) FROM identity_links WHERE '+where)=='0':
        cols = 'export_id batch_id catalog_id source_kind external_id official_sid fan_sid source_member_id decision evidence rule_version'
        sql('START TRANSACTION;'+insert('identity_links',cols.split(),rows)+'COMMIT;')
    saved = read('SELECT JSON_ARRAY(source_kind,external_id,source_member_id,decision,evidence) FROM identity_links WHERE '+where)
    if sorted(saved) != sorted([[r[3],r[4],r[7],r[8],json.loads(r[9])] for r in rows]):
        raise ValueError('同批次结果变化，请复核规则，不覆盖旧映射')
    stats = Counter((r[3],r[8]) for r in rows)
    counts = Counter(('官网' if 'official' in linked[j] else '')+('粉丝站' if 'fan' in linked[j] else '') or '均未关联' for j in raw)
    print(e,b,c,stats,counts)
    print(Counter((d[1][:2],d[0]) for d in details))
    print(Counter(d[0] for d in details if d[-1]=='multiple_official'))
    base = [(n,j,s or '—',p or '—',g,'、'.join(linked[j]['official']),'、'.join(linked[j]['fan']))
            for j,(n,s,p,g) in sorted(raw.items())]
    def table(title, headers, items):
        return f'<details><summary>{title} · {len(items)}</summary><table><thead><tr>'+''.join(
            f'<th>{h}</th>' for h in headers.split())+'</tr></thead><tbody>'+''.join(
            '<tr>'+''.join('<td>'+escape(str(x))+'</td>' for x in row)+'</tr>' for row in items)+'</tbody></table></details>'
    page = """<!doctype html><meta charset=utf-8><title>三源成员核对</title>
    <style>body{font:15px/1.6 system-ui;margin:4%;color:#282724;background:#faf9f6}
    summary{padding:14px;background:#eeeae2;margin-top:14px;cursor:pointer;font-weight:600}
    table{border-collapse:collapse;width:100%}td,th{padding:9px;border-bottom:1px solid #ddd;text-align:left}
    th{position:sticky;top:0;background:white}input{padding:10px;width:300px}tr:hover{background:#fff3df}</style>"""
    page += f'<h1>三源成员核对</h1>规则 {RULE} · 原库批次 {e} · 官网批次 {b} · 粉丝目录 {c}<p>原库 {len(raw)} 条，官网 {len(official)} 条，粉丝站 {len(fan)} 条。三方均已关联 {counts["官网粉丝站"]} 条。空白表示尚未关联。</p>'
    page += '<p>对站同号仅是线索。待核对行列出原库候选，不代表已认定。旧状态 multiple_official 表示官网重名。</p><input placeholder="输入姓名、编号或团体，展开下方分组查看" oninput="for(let r of document.querySelectorAll(\'tbody tr\')) r.hidden=!r.textContent.includes(this.value.trim())">'
    h = '判断 来源 姓名 编号 含历史号 对站同号 原库记录或候选 旧状态'
    page += table('待核对与缺失',h,[d for d in details if d[0]!='编号与姓名吻合'])
    page += table('原官网重名记录',h,[d for d in details if d[-1]=='multiple_official'])
    page += table('原库对应表','姓名 原库ID 原库SID 口袋ID 团体 官网SID 粉丝主号',base)
    page += table('全部外部记录',h,details)
    (LOCAL/'三源成员核对.html').write_text(page,encoding='utf8')


if __name__ == '__main__':
    main()
