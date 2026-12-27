import argparse
import json
from http.client import HTTPException
from pathlib import Path
import subprocess
import sys

from .compare import compare
from .sources import fetch, mysql, snapshot, rows, SOURCE


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def render(data):
    template = Path(__file__).with_name("report.html").read_text(encoding="utf-8")
    return template.replace("{{DATA}}", encode(data).replace("<", r"\u003c"))


def run(args):
    if args.command == "fetch":
        return encode(fetch())
    if args.demo:
        from .demo import example
        base, current = example()
    else:
        current = snapshot(args.snapshot) if args.snapshot else fetch()
        if args.previous:
            old = snapshot(args.previous)
            base = rows([dict(r, id=r["sid"], visible="YES") for r in old["rows"]], local=True)
        elif args.database:
            if not args.user:
                raise ValueError("指定数据库时请加 --user")
            base = mysql(args.database, args.user, args.socket, args.defaults_file)
        else:
            base = rows(json.loads(args.baseline.read_text(encoding="utf-8")), local=True)
    result = compare(base, current["rows"])
    label = "合成示例" if args.demo else "本地基线"
    if args.previous:
        label = "历史快照 " + old["fetched"]
    result.update(label=label, fetched=current["fetched"], modified=current["modified"], source=SOURCE)
    print(f"基线 {len(base)} 条，官网 {result['online']} 条，同号同名 {result['stats']['matched']} 条")
    return encode(result) if args.json else render(result)


def main():
    parser = argparse.ArgumentParser(description="官网成员名册只读比对")
    commands = parser.add_subparsers(dest="command", required=True)
    collect = commands.add_parser("fetch", help="保存官网名册快照")
    audit = commands.add_parser("compare", help="生成离线差异报告")
    for sub in (collect, audit):
        sub.add_argument("-o", "--output", type=Path, required=True, help="新文件，不覆盖已有结果")
    source = audit.add_mutually_exclusive_group(required=True)
    source.add_argument("--database", help="本机 MySQL 库名")
    source.add_argument("--previous", type=Path, help="旧版官网快照")
    source.add_argument("--baseline", type=Path, help="本地成员 JSON 数组")
    source.add_argument("--demo", action="store_true", help="完全离线的合成示例")
    audit.add_argument("--snapshot", type=Path, help="使用已保存的官网快照，跳过联网")
    audit.add_argument("--user", help="本机 MySQL 只读用户")
    audit.add_argument("--socket", default="/tmp/mysql.sock")
    audit.add_argument("--defaults-file", type=Path, help="受限的 MySQL 客户端配置，默认提示输入密码")
    audit.add_argument("--json", action="store_true", help="输出结构化差异，默认生成 HTML")
    args = parser.parse_args()
    try:
        if args.output.exists():
            raise ValueError("输出路径已存在，请换一个文件名")
        body = run(args)
        args.output.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with args.output.open("x", encoding="utf-8") as file:
            args.output.chmod(0o600)
            file.write(body + "\n")
        print(f"已生成 {args.output}")
    except (OSError, HTTPException, ValueError, subprocess.TimeoutExpired) as e:
        sys.exit(f"无法完成比对：{e}")


if __name__ == "__main__":
    main()
