// Only the sender can read the collector's output. Never extract arbitrary archive paths as root.
import {
  readdirSync,
  readFileSync,
  writeFileSync,
  chmodSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
const [mode, dir] = process.argv.slice(2);
const allowed = /^(?:index|\d+|member\/[FO]?\d+)\.json$/;
if (mode === "send") {
  for (const path of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    if (path === "member") continue;
    if (!allowed.test(path)) throw Error("文件名异常");
    console.log(
      JSON.stringify([path, JSON.parse(readFileSync(join(dir, path), "utf8"))]),
    );
  }
} else if (mode === "receive") {
  mkdirSync(join(dir, "member"));
  const files = new Set<string>();
  for await (const line of createInterface({ input: process.stdin })) {
    const [path, body] = JSON.parse(line);
    if (typeof path !== "string" || !allowed.test(path))
      throw Error("拒绝发布非图库文件");
    const dest = join(dir, path);
    writeFileSync(dest, JSON.stringify(body), { flag: "wx" });
    chmodSync(dest, 0o644);
    files.add(path);
  }
  const sheet = JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
  let count = 0;
  for (const m of sheet.members) {
    if (!files.has("member/" + m.id + ".json")) throw Error("缺少相册");
    count += m.codes.length;
  }
  if (!count || sheet.size !== 4096) throw Error("无效索引");
  for (let i = 0; i < Math.ceil(count / sheet.size); i++) {
    const chunk = JSON.parse(readFileSync(join(dir, i + ".json"), "utf8"));
    if (chunk.rows.length !== Math.min(sheet.size, count - i * sheet.size))
      throw Error("分片不完整");
  }
  chmodSync(join(dir, "member"), 0o755);
  chmodSync(dir, 0o755);
} else throw Error("expected send or receive");
