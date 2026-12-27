"""Intentionally fictitious records for offline use and CI."""
from .sources import FIELDS, rows


def member(sid, name, **extra):
    return {**dict.fromkeys(FIELDS, ""), "sid": str(sid), "sname": name, "gname": "示例团",
            "tname": "B", "status": "99", **extra}


def example():
    people = [member(901001, "样例甲", tname="A", height="170"),
              member(901002, "样例乙"), member(901003, "样例乙"),
              member(901004, "样例丙", join_day="2024-01-01", experience="2024.02.01 加入示例团")]
    local = [member(901001, "样例甲", height="170cm"), member(901002, "样例丁"),
             member(901005, "样例戊"), people[-1]]
    return (rows([dict(r, id=i, visible="YES") for i, r in enumerate(local, 1)], local=True),
            {"rows": rows(people), "fetched": "离线示例", "modified": ""})
