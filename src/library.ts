import { sql, read, store, insert, hash } from "./db.ts";
import { address, observe, files } from "./photos.ts";
import { fields } from "./partner.ts";
import fs from "node:fs";
export async function recheck(b: number) {
  const urls = read(
    "SELECT DISTINCT JSON_ARRAY(source_url) FROM photo_link_history h WHERE origin<>'check' AND batch_id<" +
      b +
      " AND NOT EXISTS(SELECT 1 FROM photo_link_history p WHERE p.batch_id=" +
      b +
      " AND BINARY p.source_url=BINARY h.source_url)",
  ).map((r) => r[0]);
  const rows = await observe("local/checks/" + b, urls);
  sql(
    "START TRANSACTION;" +
      files(rows) +
      insert(
        "link_checks",
        "batch_id source_url observed_at fetch_status file_sha",
        rows.map((r) => [
          b,
          r.url,
          r.observed.slice(0, 19).replace("T", " "),
          r.status,
          r.sha256,
        ]),
      ) +
      "COMMIT;",
  );
}
export function seed(dir: string) {
  if (sql("SELECT COUNT(*) FROM member_snapshot") !== "0")
    throw Error("原库已存在");
  const load = (file: string) =>
    fs
      .readFileSync(dir + "/" + file, "utf8")
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x));
  const rows = load("observations.jsonl"),
    byUrl = new Map(rows.map((r) => [r.url, r]));
  for (const r of rows)
    if (r.sha256) {
      if (
        !/^[0-9a-f]{64}$/.test(r.sha256) ||
        !["png", "jpg", "webp"].includes(r.ext)
      )
        throw Error("无效图片记录");
      const path =
        "/images/" + r.sha256.slice(0, 2) + "/" + r.sha256 + "." + r.ext;
      const data = fs.readFileSync(
        fs.existsSync("local" + path) ? "local" + path : dir + path,
      );
      if (hash(data) !== r.sha256 || data.length !== r.bytes)
        throw Error("校验失败");
      if (!fs.existsSync("local" + path)) store("local" + path, data);
    }
  const members = load("members.jsonl"),
    links = [];
  for (const p of members)
    for (const [k, kind] of Object.entries({
      头像: "avatar",
      全身照: "full_body",
      历史队服照: "uniform_history",
      历史公式照: "portrait_history",
    })) {
      for (const [i, u] of (p[k] || "").split(";").entries())
        if (u.trim()) {
          const r = byUrl.get(u.trim());
          if (!r) throw Error("缺少下载记录");
          links.push([
            p.唯一ID,
            kind,
            i + 1,
            u.trim(),
            r.status,
            r.observed.slice(0, 19).replace("T", " "),
            r.sha256,
          ]);
        }
    }
  sql(
    "START TRANSACTION;" +
      insert(
        "member_snapshot",
        fields.join(" "),
        members.map((r) => fields.map((k) => r[k])),
      ) +
      files(rows) +
      insert(
        "original_photos",
        "member_id kind position_no original_path fetch_status observed_at file_sha",
        links,
      ) +
      "COMMIT;",
  );
}
export function catalog() {
  const people = read(
    "SELECT JSON_ARRAY(唯一ID,姓名,所属团体,所属队伍,期数,入团时间,出生日期,生日,血型,出生地,星座,状态码,官网,身高,缩写,拼音) FROM member_snapshot ORDER BY 唯一ID",
  );
  const keys =
    "id name group team gen joined birth birthday blood origin zodiac code visible height abbr pinyin".split(
      " ",
    );
  const last = new Map(),
    groups = new Map<number, Map<string, any[]>>();
  for (const [batch, id, kind, pos, u, sha, status, time, path] of read(
    "SELECT JSON_ARRAY(batch_id,member_id,kind,position_no,source_url,file_sha,fetch_status,observed_at,storage_path) FROM photo_link_history LEFT JOIN photo_files ON sha256=file_sha ORDER BY observed_at",
  )) {
    const url = address(u);
    if (url) last.set(url, { sha, status });
    if (!id || !sha || status !== "ok") continue;
    if (!groups.has(id)) groups.set(id, new Map());
    const m = groups.get(id)!,
      k = kind + sha;
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push({
      kind,
      sha,
      path,
      position: pos,
      day: time.slice(0, 10),
      official: batch > 0,
      url,
    });
  }
  const result = people
    .filter((p) => groups.has(p[0]))
    .map((p) => {
      const photos = Array.from(groups.get(p[0])!.values(), (rows) => {
        const a = rows
          .reverse()
          .sort((x, y) => Number(y.official) - Number(x.official))[0];
        const url =
          rows.find(
            (x) =>
              last.get(x.url)?.sha === a.sha &&
              last.get(x.url)?.status === "ok",
          )?.url || null;
        const statuses = rows.map((r) => last.get(r.url)?.status);
        return {
          ...a,
          url,
          state: url
            ? "live"
            : statuses.includes("ok")
              ? "changed"
              : statuses.every((s) => s === "404" || s === "410")
                ? "missing"
                : "unavailable",
        };
      }).sort(
        (a, b) =>
          Number(b.kind === "avatar") - Number(a.kind === "avatar") ||
          Number(b.official) - Number(a.official) ||
          b.day.localeCompare(a.day) ||
          a.position - b.position,
      );
      return { id:p[0], ...Object.fromEntries(keys.map((k, i) => [k, p[i]])), photos };
    });
  return result;
}
