import { pack } from "./pack.ts";
import { search } from "../web/staticQuery.ts";
import { index } from "./projection.ts";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
const raw = readFileSync("local/catalog.json");
const version = createHash("sha256")
  .update("static-gallery-v1")
  .update(raw)
  .digest("hex")
  .slice(0, 16);
const dir = "local/public/data/" + version;

mkdirSync(dir, { recursive: true });
const catalog = JSON.parse(raw.toString());
if (!Array.isArray(catalog) || !catalog.length) throw Error("空图库");
const { details, ...meta } = pack(catalog);
if (!details.length) throw Error("无可展示照片");
for (const d of details) {
  for (const u of [d.preview, ...d.urls]) {
    if (!u) continue;
    if (d.key && u === "/api/preview/" + d.key) continue;
    const url = new URL(u);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw Error("无效外链");
  }
}
const sheet = { ...meta, size: 4096 };
const write = (path: string, data: unknown) =>
  writeFileSync(dir + "/" + path + ".json", JSON.stringify(data));
write("index", sheet);
for (let i = 0; i < details.length; i += sheet.size) {
  const prefixes: string[] = [];
  const ids = new Map<string, number>();
  const encode = (url: string) => {
    if (!url) return "";
    const n = url.lastIndexOf("/") + 1,
      p = url.slice(0, n);
    if (!ids.has(p)) {
      ids.set(p, prefixes.length);
      prefixes.push(p);
    }
    return ids.get(p) + ":" + url.slice(n);
  };
  const rows = details
    .slice(i, i + sheet.size)
    .map((d) => [
      encode(d.preview),
      d.day,
      d.official,
      d.key,
      d.state,
      ...d.urls.map(encode),
    ]);
  write(String(i / sheet.size), { prefixes, rows });
}
const home = await search(sheet, "", async (i) => details[i]);
const square = await search(sheet, "mode=square", async (i) => details[i]);
mkdirSync(dir + "/member", { recursive: true });
for (const m of sheet.members) {
  if (!/^[FO]?\d+$/.test(String(m.id))) throw Error("invalid member");
  const result = await search(sheet, "id=" + m.id, async (i) => details[i]);
  write("member/" + m.id, result);
}
// No private paths in public files. Publish the pointer last.
writeFileSync(
  "local/allow.tmp",
  JSON.stringify(
    [...index(catalog).files].map(([k, p]) => {
      if (
        !/^images\/[0-9a-f]{2}\/[0-9a-f]{64}\.(jpg|png|webp)$/.test(p) ||
        !p.startsWith("images/" + k.slice(0, 2) + "/" + k + ".")
      )
        throw Error("存档路径异常");
      return [k, p];
    }),
  ),
  {
    mode: 0o600,
  },
);
renameSync("local/allow.tmp", "local/allow.json");
writeFileSync(dir + "/../home.tmp", JSON.stringify({ version, home, square }));
renameSync(dir + "/../home.tmp", dir + "/../home.json");
