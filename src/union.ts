import { read } from "./db.ts";
import { base } from "./photos.ts";
import { build } from "./identity.ts";
import { roots } from "./shared.ts";
import { catalog } from "./library.ts";

export function unionCatalog() {
  const state = build(false),
    mapping = roots(state),
    [, b, c] = state.batch;
  const members = new Map<string, any>();
  const ensure = (key: string) => {
    const root = mapping[key];
    if (!root) throw Error("未知来源 " + key);
    if (!members.has(root))
      members.set(root, { id: key, name: state.nodes[root].name, photos: [] });
    return members.get(root);
  };
  for (const key in mapping) ensure(key);
  for (const m of catalog()) {
    const k = "R" + m.id;
    if (!mapping[k]) continue;
    const target = ensure(k),
      photos = target.photos;
    if (typeof target.id === "string" || mapping[k] === k)
      Object.assign(target, m, { photos });
    for (const p of m.photos)
      if (!p.official || p.state !== "live")
        photos.push({ ...p, source: p.official ? "官网" : "塞纳河档案" });
  }
  for (const [sid, kind, url, sha, path, pos] of read(
    "SELECT JSON_ARRAY(sid,kind,source_url,file_sha,storage_path,position_no) FROM captured_photos JOIN photo_files ON sha256=file_sha WHERE batch_id=" +
      b +
      " AND fetch_status='ok' ORDER BY position_no",
  )) {
    ensure("O" + sid).photos.push({
      kind,
      sha,
      path,
      url,
      state: "live",
      slot: kind === "full_body" ? "DF" + "ABCD"[pos - 1] : undefined,
      official: true,
      source: "官网",
    });
  }
  for (const [sid, slot, year, path, sha, status, team, version] of read(
    "SELECT JSON_ARRAY(s.fan_sid,s.slot,v.version_year,s.source_path,d.file_sha,d.fetch_status,s.team,s.version_code) FROM fan_slots s JOIN fan_versions v USING(catalog_id,version_code) LEFT JOIN fan_downloads d ON d.id=(SELECT MAX(i.id) FROM fan_downloads i WHERE i.source_path=s.source_path) WHERE s.catalog_id=" +
      c +
      " ORDER BY v.version_year DESC,s.version_code,s.slot",
  )) {
    if (
      ["404", "410", "invalid"].includes(status) ||
      !/^image\/[\w./-]+$/.test(path) ||
      path.includes("..")
    )
      continue;
    const url = base + path;
    ensure("F" + sid).photos.push({
      kind: slot === "DTM" ? "portrait_history" : "uniform_history",
      sha: sha || url,
      url,
      year,
      team,
      version,
      slot,
      state: "live",
      source: "粉丝站",
    });
  }
  return [...members.values()].map((m) => {
    const seen = new Map();
    const rank = (p: any) =>
      p.state !== "live"
        ? 5
        : p.kind === "avatar"
          ? p.official
            ? 0
            : 1
          : p.official
            ? 2
            : p.source === "粉丝站"
              ? 3
              : 4;
    m.photos = m.photos
      .sort((a: any, b: any) => rank(a) - rank(b))
      .filter((p: any) => {
        const first = seen.get(p.sha);
        if (first) {
          if (p.state === "live") (first.variants ??= []).push(p);
          return false;
        }
        seen.set(p.sha, p);
        return true;
      });
    return m;
  });
}
