import fs from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { store, hash, sql, now, insert, lit } from "./db.ts";
import { base, photo, files, opt, get } from "./photos.ts";
const sources = ["MemberLinkData", "MemberLinkDataZXTT", "GSZData"];
type Alias = [string, string, string];
export function parse(parts: string[]) {
  const versions = new Map<string, string[][]>(),
    members = new Map<
      string,
      { sid: string; name: string; roman: string; editions: string[][] }
    >(),
    links = new Map<string, { root: string; id: Alias }>();
  for (const block of parts[2]
    .split(/memberListPageGSZVersion\s*:\s*'/)
    .slice(1)) {
    const code = block.split("'")[0];
    if (!/^\w+$/.test(code) || versions.has(code)) throw Error("版本异常");
    versions.set(
      code,
      Array.from(
        block.matchAll(
          /memberGirlGSZ(DTM|DF[A-D])ImageFilePathName\s*:\s*'([^']+)'/g,
        ),
        (m) => m.slice(1),
      ),
    );
  }
  const text = parts.slice(0, 2).join("\n");
  for (const section of text
    .split("var snh48GroupMemberListPageMemberLinkInfoArray_")
    .slice(1)) {
    const team = section.split(/\s/)[0];
    for (const [block] of section.matchAll(/\{[^{}]+\}/g)) {
      const m = block.match(
        /relativeMemberId\s*:\s*(\d+),\s*absoluteMemberId\s*:\s*(\d+),\s*memberName\s*:\s*'([^']+)'/,
      );
      if (!m) continue;
      const [, rel, sid, roman] = m,
        ref = block.match(/extend\s*:\s*'([^']+)'/)?.[1],
        key = team + "_" + sid;
      links.set(key, { root: ref || key, id: [team, sid, rel] });
      if (ref) continue;
      const name = block.match(/memberNameCn\s*:\s*'([^']+)'/)?.[1];
      if (!name || !block.includes("gszVersionList"))
        throw Error("成员格式异常");
      members.set(key, {
        sid,
        roman,
        name: JSON.parse('"' + name + '"'),
        editions: Array.from(block.matchAll(/'([\w-]+)#([\w-]+)'/g), (m) =>
          m.slice(1),
        ),
      });
    }
  }
  if (
    !members.size ||
    !versions.size ||
    members.size !== text.split("gszVersionList :").length - 1
  )
    throw Error("索引不完整");
  const aliases = new Map<string, Alias[]>();
  for (const l of links.values()) {
    let k = l.root;
    const seen = new Set();
    while (!members.has(k) && links.has(k) && !seen.has(k)) {
      seen.add(k);
      k = links.get(k)!.root;
    }
    if (!aliases.has(k)) aliases.set(k, []);
    aliases.get(k)!.push(l.id);
  }
  const tables: Record<string, [string, string[][]]> = {
    fan_versions: [
      "version_code version_year",
      Array.from(versions.keys(), (v) => [v, v.match(/20\d\d/)![0]]),
    ],
    fan_members: ["fan_sid display_name roman", []],
    fan_identities: ["fan_sid team historical_sid relative_id", []],
    fan_editions: ["fan_sid version_code team", []],
    fan_slots: ["fan_sid version_code team slot source_path", []],
  };
  for (const [k, m] of members) {
    const ids = aliases.get(k) || [];
    tables.fan_members[1].push([m.sid, m.name, m.roman]);
    for (const a of ids) tables.fan_identities[1].push([m.sid, ...a]);
    for (const [code, t] of m.editions) {
      tables.fan_editions[1].push([m.sid, code, t]);
      let match = ids.filter((a) => a[0] === t);
      if (!match.length)
        match = ids.filter((a) => a[0].startsWith(t.split("_TEAM_")[0] + "_"));
      if (new Set(match.map((a) => a.slice(1).join(":"))).size !== 1) continue;
      const tokens: Record<string, string> = {
        absoluteMemberId: match[0][1],
        relativeMemberId: match[0][2],
        teamCode: t.split("_").at(-1)!.toLowerCase(),
        extendName: t.endsWith("_HIII") ? "png" : "jpg",
      };
      const paths = new Set();
      for (const [slot, pattern] of versions.get(code) || []) {
        const p = pattern.replace(/\$\{(\w+)\}/g, (x, n) => tokens[n] || x);
        if (/^image\/[\w./-]+$/.test(p) && !p.includes("..") && !paths.has(p)) {
          tables.fan_slots[1].push([m.sid, code, t, slot, p]);
          paths.add(p);
        }
      }
    }
  }
  return tables;
}
export async function fans() {
  let cid = Number(sql("SELECT MAX(id) FROM fan_catalogs"));
  const offline = opt("--verify");
  if (!process.argv.includes("--resume")) {
    const parts: Buffer[] = [];
    for (const code of sources) {
      if (offline) parts.push(fs.readFileSync(offline + "/" + code + ".txt"));
      else {
        const { r, data } = await get(
          base + "js/SNH48GroupMemberListPage" + code + ".js",
        );
        if (!r.ok || data.length > 4000000) throw Error("读取失败");
        parts.push(data);
        await wait(500);
      }
    }
    const key = hash(
      Buffer.concat([parts[0], Buffer.of(0), parts[1], Buffer.of(0), parts[2]]),
    );
    const tables = parse(parts.map((p) => p.toString()));
    cid = Number(sql("SELECT id FROM fan_catalogs WHERE manifest=" + lit(key)));
    if (offline) {
      for (const [t, [cols, rows]] of Object.entries(tables)) {
        const existing = sql(
          "SELECT " +
            cols.replaceAll(" ", ",") +
            " FROM " +
            t +
            " WHERE catalog_id=" +
            cid,
        )
          .split("\n")
          .sort();
        if (
          JSON.stringify(existing) !==
          JSON.stringify(rows.map((r) => r.join("\t")).sort())
        )
          throw Error(t + " 不一致");
        console.log(t, existing.length);
      }
      return;
    }
    parts.forEach((p, i) =>
      store("local/fans/" + key + "/" + sources[i] + ".txt", p),
    );
    if (!cid)
      cid = Number(
        sql(
          "START TRANSACTION;" +
            insert("fan_catalogs", "manifest source_url", [
              [key, base + "memberListSearch.html"],
            ]) +
            "SET @c=LAST_INSERT_ID();" +
            Object.entries(tables)
              .map(([t, [cols, rows]]) =>
                insert(t, "catalog_id " + cols, rows, "@c,"),
              )
              .join("") +
            "COMMIT;SELECT @c;",
        ),
      );
  }
  if (!cid) throw Error("缺少目录");
  if (process.argv.includes("--index-only")) return;
  const statuses = process.argv.includes("--retry")
    ? "'ok'"
    : "'ok','404','410','invalid'";
  const priority = sql(
    "SELECT source_path FROM (SELECT s.source_path,ROW_NUMBER() OVER(PARTITION BY s.fan_sid ORDER BY s.slot<>'DTM',v.version_year DESC,s.source_path) AS seq, s.slot FROM fan_slots s JOIN fan_versions v USING(catalog_id,version_code) WHERE s.catalog_id=" +
      cid +
      " AND NOT EXISTS (SELECT 1 FROM fan_downloads d WHERE s.source_path=d.source_path AND d.fetch_status IN (" +
      statuses +
      ")) AND NOT EXISTS (SELECT 1 FROM fan_slots p JOIN fan_downloads d ON d.source_path=p.source_path WHERE p.catalog_id=s.catalog_id AND p.fan_sid=s.fan_sid AND p.slot='DTM' AND d.file_sha IS NOT NULL) ) missing GROUP BY source_path ORDER BY MIN(seq),source_path",
  )
    .split("\n")
    .filter(Boolean);
  const rest = sql(
    "SELECT DISTINCT s.source_path FROM fan_slots s WHERE catalog_id=" +
      cid +
      " AND NOT EXISTS (SELECT 1 FROM fan_downloads d WHERE s.source_path=d.source_path AND d.fetch_status IN (" +
      statuses +
      ")) ORDER BY s.source_path",
  )
    .split("\n")
    .filter(Boolean);
  const due = process.argv.includes("--weekly")
    ? sql(
        "SELECT source_path FROM fan_slots GROUP BY source_path HAVING NOT EXISTS (SELECT 1 FROM fan_downloads d WHERE d.source_path=fan_slots.source_path AND observed_at>=UTC_TIMESTAMP()-INTERVAL 6 DAY) ORDER BY source_path",
      )
        .split("\n")
        .filter(Boolean)
    : [];
  const paths = [...new Set([...priority, ...rest, ...due])];
  const cacheFile = "local/fans/validators.json";
  const cache = JSON.parse(
    fs.existsSync(cacheFile) ? fs.readFileSync(cacheFile, "utf8") : "{}",
  );
  let good = 0;
  let i = 0;
  for (const path of paths.slice(0, Number(opt("--limit")) || paths.length)) {
    if (!/^image\/[\w./-]+$/.test(path) || path.includes(".."))
      throw Error("地址无效");
    const disk = fs.statfsSync("local");
    if (disk.bavail * disk.bsize < 5 * 1024 ** 3) throw Error("空间不足");
    const r = await photo(base + path, cache[path]);
    if (r.sha256) {
      good++;
      cache[path] = {
        sha256: r.sha256,
        ext: r.ext,
        etag: r.etag,
        modified: r.modified,
      };
    }
    if (i % 500 === 499) store(cacheFile, JSON.stringify(cache));
    sql(
      "START TRANSACTION;" +
        files([r]) +
        insert(
          "fan_downloads",
          "source_path observed_at fetch_status file_sha",
          [[path, now(), r.status, r.sha256]],
        ) +
        "COMMIT;",
    );
    if (++i % 100 === 0) console.log(i, paths.length);
    await wait(r.status === "network" ? 8000 : 1100);
  }
  store(cacheFile, JSON.stringify(cache));
  console.log("粉丝站检查", i, "成功", good);
}
