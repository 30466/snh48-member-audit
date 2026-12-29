import { pack } from "./pack.ts";
import { search } from "../web/staticQuery.ts";
import { index } from "../server.ts";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
const raw = readFileSync("local/catalog.json");
const version = createHash("sha256")
  .update("gallery2")
  .update(raw)
  .digest("hex")
  .slice(0, 16);
const dir = "local/public-test/data/" + version;
mkdirSync(dir, { recursive: true });
const catalog = JSON.parse(raw.toString());
const { details, ...meta } = pack(catalog);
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
writeFileSync("local/allow.tmp", JSON.stringify([...index(catalog).files]), {
  mode: 0o600,
});
renameSync("local/allow.tmp", "local/allow.json");
writeFileSync(dir + "/../home.tmp", JSON.stringify({ version, home, square }));
renameSync(dir + "/../home.tmp", dir + "/../home.json");
