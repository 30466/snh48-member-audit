import { read, sql, insert, hash, store } from "./db.ts";
import { address, files, observe, base } from "./photos.ts";
import fs from "node:fs";
import sharp from "sharp";

export async function capture(
  dir: string,
  urls: string[],
  exportId: number | null,
) {
  const rows = await observe(dir, urls);
  sql(
    "START TRANSACTION;" +
      files(rows) +
      insert(
        "archive_observations",
        "export_id source_url observed_at fetch_status file_sha",
        rows.map((r) => [
          exportId,
          r.url,
          r.observed.slice(0, 23).replace("T", " "),
          r.status,
          r.sha256,
        ]),
      ) +
      "COMMIT;",
  );
}

export type Observation = {
  original?: string;
  url: string;
  time: string;
  status: string;
  sha?: string;
  path?: string;
};
export function latest(rows: Observation[]) {
  const last = new Map<string, Observation>();
  for (const r of rows)
    if (r.url && (!last.has(r.url) || last.get(r.url)!.time <= r.time))
      last.set(r.url, r);
  return last;
}
export function observations(query = read): Observation[] {
  return query(`SELECT JSON_ARRAY(u,MAX(t),s,h,storage_path) FROM (
 SELECT source_url u,observed_at t,fetch_status s,file_sha h FROM photo_link_history
 UNION ALL SELECT source_url,observed_at,fetch_status,file_sha FROM archive_observations
 ) a LEFT JOIN photo_files ON sha256=h GROUP BY u,s,h,storage_path`).map(
    ([u, t, status, sha, path]) => ({
      url: address(u),
      original: u,
      time: t || "",
      status,
      sha,
      path,
    }),
  );
}
export async function retired() {
  const urls = [...latest(observations()).values()]
    .filter(
      (r) =>
        Date.parse(r.time.replace(" ", "T") + "Z") < Date.now() - 6 * 86400000,
    )
    .map((r) => r.original || r.url);
  console.log("历史地址待复查", urls.length);
  if (urls.length) await capture("local/checks/" + Date.now(), urls, null);
}

export function choose(
  sha: string,
  urls: string[],
  last: Map<string, Observation>,
) {
  const matched = urls.map((u) => last.get(u));
  const live = matched.find((r) => r?.status === "ok" && r.sha === sha);
  if (live) return { state: "live", url: live.url };
  if (
    !matched.length ||
    matched.some(
      (r) => !r || !["404", "410", "placeholder", "ok"].includes(r.status),
    )
  )
    return;
  return {
    state: matched.some((r) => r?.status === "ok") ? "changed" : "missing",
    url: null,
  };
}
export async function preview(root: string, sha: string, path: string) {
  if (
    !/^[0-9a-f]{64}$/.test(sha) ||
    !["jpg", "png", "webp"].some(
      (ext) => path === "images/" + sha.slice(0, 2) + "/" + sha + "." + ext,
    )
  )
    return false;
  try {
    const file = fs.readFileSync(root + "/" + path);
    if (hash(file) !== sha) return false;
    const out = root + "/previews/" + sha + ".webp";
    if (!fs.existsSync(out))
      store(
        out,
        await sharp(file)
          .resize({
            width: 240,
            height: 320,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: 65 })
          .toBuffer(),
      );
    return true;
  } catch (e: any) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
}
export function fanURL(path: string) {
  return /^image\/[\w./-]+$/.test(path) && !path.includes("..")
    ? base + path
    : "";
}
