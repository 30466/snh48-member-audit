"""Only the public roster is fetched. The baseline stays on this machine."""
import json
from datetime import datetime, timezone
from http.client import HTTPSConnection
from pathlib import Path
import re
import subprocess

HOST = "h5.48.cn"
PATH = "/resource/json/allmembers_0.jsonp"
SOURCE = f"https://{HOST}{PATH}"
LIMIT = 16 * 1024 * 1024

# Explicit projection: no account, social, credential, or unrelated fields.
FIELDS = {
    "sname": "姓名", "gname": "所属团体", "tname": "所属队伍",
    "pname": "期数", "status": "状态码", "join_day": "入团时间",
    "birth_day": "生日", "height": "身高", "blood_type": "血型",
    "star_sign_12": "星座", "birth_place": "出生地", "nickname": "昵称",
    "speciality": "特长", "hobby": "爱好", "experience": "经历",
    "catch_phrase": "口号", "abbr": "缩写", "pinyin": "拼音",
}
COLUMNS = {"id": "唯一ID", "sid": "SID", "visible": "官网", **FIELDS}
PROJECTION = ", ".join(f"'{k}', `{v}`" for k, v in COLUMNS.items())
SQL = ("START TRANSACTION READ ONLY; "
       f"SELECT JSON_OBJECT({PROJECTION}) FROM `member_details_zh` ORDER BY `唯一ID`; "
       "ROLLBACK;")


def rows(items, *, local=False):
    if not isinstance(items, list) or not items:
        raise ValueError("名册为空或格式错误")
    output = []
    seen = set()
    columns = COLUMNS if local else ("sid", *FIELDS)
    for i, item in enumerate(items, 1):
        if not isinstance(item, dict) or not set(columns).issubset(item):
            raise ValueError(f"第 {i} 行缺字段，停止比对以免将缺列误报为空值")
        record = {}
        for k in columns:
            v = item[k]
            if v is not None and type(v) not in (int, str):
                raise ValueError(f"第 {i} 行的 {k} 类型异常")
            record[k] = "" if v is None else str(v).strip()
        key = record["id" if local else "sid"]
        if not re.fullmatch("[0-9]+", key) or key in seen or not record["sname"]:
            raise ValueError(f"第 {i} 行编号无效、重复或缺姓名")
        seen.add(key)
        output.append(record)
    return output


def parse_roster(payload):
    wrapper = re.fullmatch(r"\s*get_members_success\((.*)\);?\s*", payload, re.S)
    if not wrapper:
        raise ValueError("官网响应格式变化，未执行返回内容")
    obj = json.loads(wrapper[1])
    if not isinstance(obj, dict) or not isinstance(obj.get("rows"), list):
        raise ValueError("官网缺少名册")
    if str(len(obj["rows"])) != str(obj.get("total")):
        raise ValueError("总数不符，停止比对")
    return rows(obj["rows"])


def fetch():
    conn = HTTPSConnection(HOST, timeout=20)
    try:
        conn.request("GET", PATH, headers={"User-Agent": "snh48-member-audit/1.0"})
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError(f"官网返回 HTTP {response.status}，请稍后重试")
        payload = response.read(LIMIT + 1)
        if len(payload) > LIMIT:
            raise ValueError("响应过大")
        records = parse_roster(payload.decode("utf-8-sig"))
        return {"source": SOURCE, "fetched": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "modified": response.getheader("Last-Modified", ""), "count": len(records), "rows": records}
    finally:
        conn.close()


def snapshot(path):
    obj = json.loads(Path(path).read_text(encoding="utf-8"))
    if (not isinstance(obj, dict) or obj.get("source") != SOURCE
            or not isinstance(obj.get("rows"), list) or obj.get("count") != len(obj["rows"])
            or not all(isinstance(obj.get(k), str) for k in ("fetched", "modified"))):
        raise ValueError("快照来源、元数据或行数不符")
    obj["rows"] = rows(obj["rows"])
    return obj


def mysql(database, user, socket, defaults_file=None):
    if not Path(socket).is_absolute() or not database or not user:
        raise ValueError("请指定本机 socket 绝对路径、数据库名和只读用户")
    if defaults_file:
        cfg = Path(defaults_file).resolve(strict=True)
        if not cfg.is_file() or cfg.stat().st_mode & 0o077:
            raise ValueError("请使用仅本人可读的 MySQL 配置文件（权限 600）")
        auth = [f"--defaults-file={cfg}"]
    else:
        auth = ["--no-defaults", "--password"]
    cmd = ["mysql", *auth, "--protocol=SOCKET", "--host=localhost", f"--socket={socket}",
           f"--user={user}", f"--database={database}", "--default-character-set=utf8mb4",
           "--batch", "--raw", "--skip-column-names", "--execute", SQL]
    result = subprocess.run(cmd, stdout=subprocess.PIPE, timeout=90)
    if result.returncode:
        raise ValueError("本机 MySQL 查询失败，请检查只读权限、连接和表结构")
    return rows([json.loads(line) for line in result.stdout.split(b"\n") if line], local=True)
