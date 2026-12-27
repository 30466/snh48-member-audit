import { sql } from "./db.ts";
import { address } from "./photos.ts";
import { build } from "./identity.ts";
import { roots } from "./shared.ts";
import {
  choose,
  latest,
  observations,
  preview,
  fanURL,
  type Observation,
} from "./history.ts";
import fs from "node:fs";

export async function unionCatalog(run = sql) {
  const read = (query: string): any[][] =>
    run(query)
      .split("\n")
      .filter(Boolean)
      .map((x) => JSON.parse(x));
  const state = build(false, run),
    mapping = roots(state);
  const prior = JSON.parse(
    fs.readFileSync("mapping-baseline.json", "utf8"),
  ).mapping;
  const members = new Map<string, any>();
  function ensure(key: string, name?: string) {
    const root = mapping[key] || mapping[prior[key]] || prior[key] || key;
    if (!members.has(root))
      members.set(root, {
        id: root.startsWith("R") ? Number(root.slice(1)) : root,
        name: state.nodes[root]?.name || name,
        photos: [],
      });
    return members.get(root);
  }
  for (const k in mapping) ensure(k);
  const props =
    "name group team gen joined birth birthday blood origin zodiac code visible height abbr pinyin".split(
      " ",
    );
  const fields =
    "姓名 所属团体 所属队伍 期数 入团时间 出生日期 生日 血型 出生地 星座 状态码 官网 身高 缩写 拼音".split(
      " ",
    );
  for (const [id, ...values] of read(
    "SELECT JSON_ARRAY(source_member_id," +
      fields.map((f) => "profile->'$.\"" + f + "\"'").join(",") +
      ") FROM source_export_members m JOIN (SELECT source_member_id,MAX(export_id) export_id FROM source_export_members GROUP BY source_member_id) l USING(source_member_id,export_id)",
  )) {
    const m = ensure("R" + id, values[0]);
    if (m.id === id || typeof m.id === "string") {
      m.id = id;
      props.forEach((k, i) => (m[k] = values[i]));
    }
  }
  for (const [sid, name] of read(
    "SELECT JSON_ARRAY(sid,MAX(official_name)) FROM batch_members GROUP BY sid",
  ))
    ensure("O" + sid, name);
  const logs = observations(read);
  const links = new Map<string, Set<string>>();
  function attach(
    key: string,
    url: string,
    kind: string,
    r: Observation,
    extra: object = {},
  ) {
    if (!url || !["ok", "pending"].includes(r.status) || !r.sha) return;
    if (!links.has(r.sha)) links.set(r.sha, new Set());
    links.get(r.sha)!.add(url);
    ensure(key).photos.push({
      kind,
      url,
      sha: r.sha,
      pending: r.status === "pending" || undefined,
      path: r.path,
      time: r.time,
      day: r.time.slice(0, 10),
      source: key.startsWith("O")
        ? "官网"
        : key.startsWith("F")
          ? "粉丝站"
          : "塞纳河档案",
      official: key.startsWith("O"),
      ...extra,
    });
  }
  for (const [
    key,
    kind,
    pos,
    u,
    time,
    sha,
    path,
  ] of read(`SELECT JSON_ARRAY(k,kind,pos,u,MAX(t),h,storage_path) FROM (
 SELECT CONCAT('R',member_id) k,kind,position_no pos,original_path u,observed_at t,file_sha h FROM original_photos WHERE fetch_status='ok'
 UNION ALL SELECT CONCAT('O',sid),kind,position_no,source_url,observed_at,file_sha FROM captured_photos WHERE fetch_status='ok'
 UNION ALL SELECT CONCAT('R',i.source_member_id),i.kind,i.position_no,i.source_url,a.observed_at,a.file_sha FROM source_export_images i JOIN archive_observations a ON a.export_id=i.export_id AND BINARY a.source_url=BINARY i.source_url WHERE a.fetch_status='ok'
 ) x JOIN photo_files ON sha256=h GROUP BY k,kind,pos,u,h,storage_path`)) {
    const url = address(u);
    attach(
      key,
      url,
      kind,
      { url, time: time || "", sha, path, status: "ok" },
      kind === "full_body" && pos <= 4 ? { slot: "DF" + "ABCD"[pos - 1] } : {},
    );
  }
  // Use a URL as the temporary identity only until the first observation.
  // A failed download is an observation too; never resurrect it as pending.
  function pending(url: string): Observation {
    return { url, time: "", status: "pending", sha: url };
  }
  const checked = latest(logs);
  for (const [id, kind, pos, raw] of read(
    "SELECT DISTINCT JSON_ARRAY(source_member_id,kind,position_no,source_url) FROM source_export_images",
  )) {
    const url = address(raw);
    if (url && !checked.has(url))
      attach(
        "R" + id,
        url,
        kind,
        pending(url),
        kind === "full_body" && pos <= 4
          ? { slot: "DF" + "ABCD"[pos - 1] }
          : {},
      );
  }
  const fans = new Map<string, Map<string, Observation>>();
  for (const [u, time, status, sha, path] of read(
    "SELECT JSON_ARRAY(source_path,observed_at,fetch_status,file_sha,storage_path) FROM fan_downloads JOIN (SELECT MAX(id) id FROM fan_downloads GROUP BY source_path,file_sha) latest USING(id) LEFT JOIN photo_files ON sha256=file_sha ORDER BY id",
  )) {
    const url = fanURL(u),
      r = { url, time, status, sha, path };
    logs.push(r);
    if (!fans.has(url)) fans.set(url, new Map());
    if (sha) fans.get(url)!.set(sha, r);
  }
  for (const [sid, slot, year, u, team, version, name] of read(
    `SELECT DISTINCT JSON_ARRAY(s.fan_sid,s.slot,v.version_year,s.source_path,s.team,s.version_code,m.display_name) FROM fan_slots s JOIN fan_versions v USING(catalog_id,version_code) JOIN fan_members m USING(catalog_id,fan_sid)`,
  )) {
    const url = fanURL(u),
      key = "F" + sid;
    if (!url) continue;
    ensure(key, name);
    for (const r of fans.get(url)?.values() ?? [pending(url)])
      attach(
        key,
        url,
        slot === "DTM" ? "portrait_history" : "uniform_history",
        r,
        { year, team, version, slot },
      );
  }
  const last = latest(logs);
  const rank = (p: any) =>
    p.kind === "avatar"
      ? p.official
        ? 0
        : 1
      : p.official
        ? 2
        : p.source === "粉丝站"
          ? 3
          : 4;
  for (const m of members.values()) {
    const seen = new Map<string, any>();
    for (const p of m.photos.sort(
      (a: any, b: any) =>
        rank(a) - rank(b) ||
        (b.year || 0) - (a.year || 0) ||
        b.time.localeCompare(a.time),
    )) {
      const version = last.get(p.url);
      if (!p.pending && (version?.sha !== p.sha || version?.status !== "ok"))
        p.url = null;
      const first = seen.get(p.sha);
      if (first) {
        if (!first.variants) first.variants = [];
        if (
          ![first, ...first.variants].some(
            (v) =>
              v.source === p.source &&
              v.kind === p.kind &&
              v.url === p.url &&
              v.version === p.version &&
              v.team === p.team &&
              v.slot === p.slot,
          )
        )
          first.variants.push(p);
        continue;
      }
      const picked = p.pending
        ? { state: "live", url: p.url }
        : choose(p.sha, [...links.get(p.sha)!], last);
      if (!picked || (!picked.url && !(await preview("local", p.sha, p.path))))
        continue;
      seen.set(p.sha, { ...p, state: picked.state, url: p.url || picked.url });
    }
    m.photos = [...seen.values()];
  }
  return [...members.values()].filter((m) => m.name);
}
