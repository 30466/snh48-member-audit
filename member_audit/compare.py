"""Conservative comparison. A suggested match never becomes an automatic merge."""
from collections import defaultdict
import html
import re
import unicodedata

from .sources import FIELDS


def norm(key, raw):
    text = html.unescape(re.sub(r"<br\s*/?>", "", raw, flags=re.I))
    text = re.sub(r"\s+", "", unicodedata.normalize("NFKC", text)).upper()
    if key == "gname":
        return re.sub("48$", "", text)
    if key == "tname":
        return re.sub("^[SBGC]预备生$", "预备生", re.sub("^TEAM", "", text))
    if key == "birth_day":
        m = re.fullmatch(r"(?:\d{4}[./-])?(\d{1,2})[./-](\d{1,2})", text)
        if m:
            return f"{int(m[1]):02d}-{int(m[2]):02d}"
    if key == "height":
        return re.sub("CM$", "", text)
    return text


def index(records, key):
    result = defaultdict(list)
    for row in records:
        if row[key]:
            result[row[key]].append(row)
    return result


def describe(r):
    return f"#{r['id']} · {r['sname']} · {r['gname']} {r['tname']} · SID {r['sid'] or '未填'}"


def compare(local, public):
    by_sid = index(local, "sid")
    by_name = index(local, "sname")
    online_names = index(public, "sname")
    online_ids = {r["sid"] for r in public}
    changes = []
    stats = {"matched": 0, "conflict": 0, "missing": 0, "absent": 0,
             "multiple": sum(len(group) > 1 for group in online_names.values())}

    def add(r, category, field, before, after, member=None):
        changes.append({"category": category, "name": r["sname"], "sid": r["sid"],
                        "group": norm("gname", r["gname"]), "id": member["id"] if member else "",
                        "field": field, "before": before, "after": after,
                        "link": r["sid"] if r["sid"] in online_ids else ""})

    for r in public:
        sid, name = r["sid"], r["sname"]
        same_name = online_names[name]
        if len(same_name) > 1:
            add(r, "同名多号", "姓名相同，身份待确认",
                "其他 SID " + "、".join(x["sid"] for x in same_name if x["sid"] != sid),
                f"{r['gname']} {r['tname']} · {r['pname']} · {r['birth_day']}")
        first = re.match(r"(\d{4}\.\d{2}\.\d{2})\s*加入", r["experience"])
        if first and r["join_day"] and first[1].replace(".", "-") != r["join_day"]:
            add(r, "官网自查", "入团日期与经历首行不同", "日期字段 " + r["join_day"],
                "经历首行 " + first[1])
        candidates = by_sid[sid]
        if not candidates:
            stats["missing"] += 1
            add(r, "本地无此号", "同名候选，仅供排查",
                "\n".join(map(describe, by_name[name])) or "本地未见同名记录",
                f"{name} · {r['gname']} {r['tname']} · {r['pname']}")
            continue
        if len(candidates) != 1 or candidates[0]["sname"] != name:
            stats["conflict"] += 1
            add(r, "编号冲突", "本地 SID 重复" if len(candidates) > 1 else "同号异名",
                "\n".join(map(describe, candidates)), f"{name} · {r['gname']} · {r['pname']}")
            continue
        a = candidates[0]
        stats["matched"] += 1
        if a["visible"].upper() == "NO":
            add(r, "可见性", "官网标记", "NO", "公开文件中存在", a)
        for key, label in FIELDS.items():
            if key == "sname" or norm(key, a[key]) == norm(key, r[key]):
                continue
            # Compare month and day only. Never include a local birth year in the report.
            before, after = a[key], r[key]
            if key == "birth_day":
                before, after = norm(key, before), norm(key, after)
            add(r, "字段差异", label, before, after, a)
    for a in local:
        if a["visible"].upper() == "YES" and a["sid"] not in online_ids:
            stats["absent"] += 1
            other = "、".join(x["sid"] for x in online_names[a["sname"]])
            add(a, "官网未匹配", "本地标记 YES", describe(a),
                "同名 SID " + other if other else "本次未见，不判退团", a)
    return {"stats": stats, "items": changes, "local": len(local), "online": len(public)}
