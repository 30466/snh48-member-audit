import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from member_audit.__main__ import render
from member_audit.compare import compare, norm
from member_audit.demo import example, member
from member_audit.sources import SOURCE, mysql, parse_roster, rows, snapshot


def callback(items, total=None):
    obj = {"total": str(len(items) if total is None else total), "rows": items}
    return "get_members_success(" + json.dumps(obj) + ");"


class Sources(unittest.TestCase):
    def test_filter(self):
        result = parse_roster(callback([member(1, "样例", ignored="unused")]))
        self.assertNotIn("ignored", result[0])

    def test_invalid(self):
        row = member(1, "样例")
        for bad in [callback([]), callback([row, row]), callback([row], 3), callback([{}]),
                    callback([dict(row, sid=" ")]), callback([row]) + "alert(0)"]:
            with self.subTest(bad=bad[:22]), self.assertRaises(ValueError):
                parse_roster(bad)

    def test_missing_local_sid_allowed(self):
        a = member("", "样例")
        self.assertEqual(rows([dict(a, id=2, visible="YES")], local=True)[0]["sid"], "")

    @patch("member_audit.sources.subprocess.run")
    def test_mysql_local_only(self, call):
        sample = example()[0][0]
        call.return_value = subprocess.CompletedProcess([], 0, json.dumps(sample).encode())
        self.assertEqual(mysql("sample", "reader", "/tmp/mysql.sock"), [sample])
        cmd = call.call_args.args[0]
        self.assertIn("--protocol=SOCKET", cmd)
        self.assertIn("--password", cmd)
        self.assertTrue(cmd[-1].startswith("START TRANSACTION READ ONLY; SELECT "))
        self.assertTrue(cmd[-1].endswith("ROLLBACK;"))
        self.assertNotIn("users", cmd[-1])

    def test_bad_archive(self):
        with TemporaryDirectory() as folder:
            file = Path(folder) / "example.json"
            file.write_text(json.dumps(dict(example()[1], source=SOURCE, count=99)))
            with self.assertRaises(ValueError):
                snapshot(file)


class Comparison(unittest.TestCase):
    def test_categories(self):
        local, current = example()
        result = compare(local, current["rows"])
        self.assertEqual(result["stats"], dict(matched=2, missing=1, conflict=1, absent=1, multiple=1))
        self.assertEqual(sum(i["category"] == "同名多号" for i in result["items"]), 2)
        self.assertTrue(any(i["category"] == "官网自查" for i in result["items"]))

    def test_no_name_merge(self):
        r = member(11, "样例")
        d = compare([dict(r, sid="12", visible="YES", id="2")], [r])
        self.assertEqual(d["stats"]["matched"], 0)
        self.assertIn("SID 12", d["items"][0]["before"])

    def test_duplicate_local_sid_quarantined(self):
        r = member(11, "样例")
        d = compare([dict(r, id=str(i), visible="YES") for i in (1, 2)], [r])
        self.assertEqual(d["stats"]["conflict"], 1)
        self.assertEqual(len(d["items"]), 1)

    def test_formatting(self):
        for k, a, b in [("tname", "TEAM NII", "NII"), ("gname", "XYZ48", "XYZ"),
                        ("birth_day", "2000-01-02", "1.2"), ("experience", "A<br/>B", "A\nB"),
                        ("height", "160cm", "160"), ("tname", "S预备生", "预备生")]:
            self.assertEqual(norm(k, a), norm(k, b))

    def test_hidden_and_blank(self):
        r = member(11, "样例")
        d = compare([dict(r, id="1", visible="NO", catch_phrase="保留原值")], [r])
        self.assertEqual([x["category"] for x in d["items"]], ["可见性", "字段差异"])
        self.assertEqual(d["items"][1]["before"], "保留原值")

    def test_report_escaping(self):
        text = "</script><script>alert(1)</script>"
        html = render({"unsafe": text})
        self.assertNotIn(text, html)
        self.assertIn(r"\u003c/script>", html)

    def test_offline_cli(self):
        with TemporaryDirectory() as folder:
            output = Path(folder) / "demo.html"
            command = [sys.executable, "-m", "member_audit", "compare", "--demo", "-o", str(output)]
            subprocess.run(command, capture_output=True, check=True)
            self.assertIn("样例甲", output.read_text(encoding="utf-8"))
            self.assertEqual(output.stat().st_mode & 0o077, 0)
            self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)

    def test_previous_snapshot(self):
        with TemporaryDirectory() as folder:
            old, new, result = [Path(folder) / key for key in ("old", "new", "report")]
            base = dict(example()[1], source=SOURCE, count=1, rows=[member(5, "样例")])
            old.write_text(json.dumps(base))
            new.write_text(json.dumps(dict(base, rows=[member(5, "样例", height="160")])))
            subprocess.run([sys.executable, "-m", "member_audit", "compare", "--previous", str(old),
                            "--snapshot", str(new), "--json", "-o", str(result)], check=True, capture_output=True)
            self.assertEqual(json.loads(result.read_text(encoding="utf-8"))["items"][0]["field"], "身高")
