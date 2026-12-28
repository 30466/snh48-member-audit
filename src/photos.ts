import { profiles } from "./profiles.ts";
import fs from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { hash, store, insert, sql, read } from "./db.ts";
export const base =
  "https://snh48-group-member-girls-gsz-1301155593.cos.ap-shanghai.myqcloud.com/SNH48_GROUP_MEMBER_GIRLS_GSZ/";
export const opt = (k: string) =>
  process.argv.includes(k)
    ? process.argv[process.argv.indexOf(k) + 1]
    : undefined;
export async function get(url: string, headers: Record<string, string> = {}) {
  const r = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
    headers,
  });
  if ([403, 429, 503].includes(r.status)) throw Error("暂停 HTTP " + r.status);
  const parts = [];
  let size = 0;
  if (r.status === 200 && r.body)
    for await (const part of r.body) {
      size += part.length;
      if (size > 10485760) throw Error("文件过大");
      parts.push(part);
    }
  else await r.body?.cancel();
  return { r, data: Buffer.concat(parts) };
}
export function address(url: string) {
  if (/^\/(mediasource|\d{8})\//.test(url)) url = "https://source.48.cn" + url;
  const m = url.match(
    /^https?:\/\/(source\.48\.cn|idft\.snh48\.com|www\.(?:snh|gnz|bej|shy|ckg|cgt)48\.com|pic1\.imgdb\.cn|tuchuang\.org\.cn|default-u1dlkoc3\.cdn\.7caiyun\.com)(\/[\w/().%+-]+\.(?:jpe?g|png|webp))(?:\?.*)?$/i,
  );
  return m && !m[2].includes("..") ? "https://" + m[1] + m[2] : "";
}
export function ext(d: Buffer) {
  if (
    d.subarray(0, 3).toString("hex") === "ffd8ff" &&
    d.subarray(-64).includes(Buffer.from("ffd9", "hex"))
  )
    return "jpg";
  if (
    d.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
    d.subarray(-8).toString("hex") === "49454e44ae426082"
  )
    return "png";
  if (
    d.subarray(0, 4).toString() === "RIFF" &&
    d.subarray(8, 12).toString() === "WEBP" &&
    d.readUInt32LE(4) + 8 === d.length
  )
    return "webp";
}
// Some image hosts append padding after the JPEG end marker.
export async function imageExtension(data: Buffer) {
  const known = ext(data);
  if (known || data.subarray(0, 3).toString("hex") !== "ffd8ff") return known;
  if (data.lastIndexOf(Buffer.from("ffd9", "hex")) < 0) return;
  const { default: sharp } = await import("sharp");
  try {
    await sharp(data, { limitInputPixels: 40000000 }).resize(1, 1).toBuffer();
    return "jpg";
  } catch {
    return;
  }
}
export function index() {
  const map = new Map<string, any>();
  for (const root of [
    "local/original",
    "local/official",
    "local/official-runs",
    "local/source-exports",
    "local/checks",
  ]) {
    if (!fs.existsSync(root)) continue;
    for (const dir of [
      root,
      ...fs
        .readdirSync(root)
        .sort()
        .map((x) => root + "/" + x),
    ]) {
      for (const file of ["photos.json", "observations.jsonl"]) {
        if (!fs.existsSync(dir + "/" + file)) continue;
        const src = fs.readFileSync(dir + "/" + file, "utf8");
        for (const r of file === "photos.json"
          ? JSON.parse(src).rows
          : src
              .split("\n")
              .filter(Boolean)
              .map((x) => JSON.parse(x))) {
          if (
            r.sha256 &&
            (r.modified || r.etag) &&
            (!map.has(r.url) || r.observed >= map.get(r.url).observed)
          )
            map.set(r.url, { ...r, dir });
        }
      }
    }
  }
  return map;
}
// Only an explicitly HTTP legacy SHY48 address may fall back to plaintext.
// Do not downgrade HTTPS URLs, TLS verification errors or access restrictions.
export async function fetchPhoto(
  url: string,
  headers: Record<string, string>,
  request = get,
  delay = 1500,
) {
  const target = url.startsWith(base + "image/") ? url : address(url);
  if (!target) throw Error("不支持的图片地址");
  const legacy =
    /^http:\/\/www\.shy48\.com\/images\/member\/[\w.-]+\.jpg(?:\?ram=\d+)?$/i.test(
      url,
    );
  async function retry(u: string, h: Record<string, string>) {
    for (let i = 0; ; i++) {
      try {
        const result = await request(u, h);
        if (i || ![500, 502, 504].includes(result.r.status)) return result;
      } catch (e) {
        if (i || String(e).includes("暂停")) throw e;
      }
      await wait(delay);
    }
  }
  try {
    return await retry(target, headers);
  } catch (e: any) {
    if (
      !legacy ||
      !["ECONNREFUSED", "ETIMEDOUT", "ENETUNREACH"].includes(e.cause?.code)
    )
      throw e;
    return retry(url, {});
  }
}
export async function photo(url: string, old?: any): Promise<any> {
  const observed = new Date().toISOString(),
    headers: Record<string, string> = {};
  const fail = (status: string) => ({ url, observed, status });
  const target = url.startsWith(base + "image/") ? url : address(url);
  if (!target) return fail("unsupported");
  let cached: Buffer | undefined;
  if (
    old &&
    !process.argv.includes("--full") &&
    /^[a-f0-9]{64}$/.test(old.sha256)
  ) {
    const rel =
      "/images/" + old.sha256.slice(0, 2) + "/" + old.sha256 + "." + old.ext;
    for (const root of ["local", old.dir])
      if (fs.existsSync(root + rel)) {
        const d = fs.readFileSync(root + rel);
        if (hash(d) === old.sha256) {
          cached = d;
          break;
        }
      }
    if (cached) {
      if (old.etag) headers["If-None-Match"] = old.etag;
      if (old.modified) headers["If-Modified-Since"] = old.modified;
    }
  }
  const disk = fs.statfsSync("local");
  if (disk.bavail * disk.bsize < 5 * 1024 ** 3)
    throw Error("可用空间低于 5 GiB");
  let result;
  try {
    result = await fetchPhoto(url, headers);
    const loc = result.r.headers.get("location") || "";
    if (
      target.startsWith("https://pic1.imgdb.cn/") &&
      result.r.status === 302 &&
      /^https:\/\/files\.superbed\.cc\/proxy\/[0-9a-f]{32,1024}$/.test(loc)
    )
      result = await get(loc);
  } catch (e) {
    if (String(e).includes("暂停")) throw e;
    return fail("network");
  }
  const { r } = result,
    reused = r.status === 304 && !!cached;
  if (!reused && r.status !== 200) return fail(String(r.status));
  const d = reused ? cached! : result.data,
    extension = await imageExtension(d);
  if (!extension) return fail("invalid");
  const sha = hash(d),
    file = "local/images/" + sha.slice(0, 2) + "/" + sha + "." + extension;
  if (!fs.existsSync(file)) store(file, d);
  else if (hash(fs.readFileSync(file)) !== sha) throw Error("文件校验失败");
  return {
    ...fail("ok"),
    sha256: sha,
    ext: extension,
    bytes: d.length,
    reused,
    modified: r.headers.get("last-modified") || (reused ? old.modified : ""),
    etag: r.headers.get("etag") || (reused ? old.etag : ""),
  };
}
export function files(rows: any[]) {
  const unique = new Map(
    rows
      .filter((r) => r.sha256)
      .map((r) => [r.sha256, [r.sha256, r.ext, r.bytes]]),
  );
  return insert("photo_files", "sha256 extension byte_length", [
    ...unique.values(),
  ]).replaceAll("INSERT INTO", "INSERT IGNORE INTO");
}
export async function observe(dir: string, urls: string[]) {
  const prev = index(),
    rows = [];
  fs.mkdirSync(dir, { recursive: true });
  for (const u of new Set(urls)) {
    const r = await photo(u, prev.get(u));
    rows.push(r);
    fs.appendFileSync(dir + "/observations.jsonl", JSON.stringify(r) + "\n");
    await wait(160);
  }
  console.log(
    "链接检查",
    rows.length,
    "成功",
    rows.filter((r) => r.status === "ok").length,
  );
  return rows;
}
export async function roster() {
  const { data } = await get(
    "https://h5.48.cn/resource/json/allmembers_0.jsonp",
  );
  const obj = JSON.parse(
    data.toString().match(/^\s*get_members_success\((.*)\);?\s*$/s)?.[1] ||
      "{}",
  );
  if (
    !obj.rows?.length ||
    obj.rows.length !== Number(obj.total) ||
    new Set(obj.rows.map((r: any) => String(r.sid))).size !== obj.rows.length
  )
    throw Error("官网名册异常");
  return obj.rows as Record<string, string>[];
}
export async function official() {
  const ids = process.argv.flatMap((v, i) =>
    v === "--sid" ? [process.argv[i + 1]] : [],
  );
  const people = (await roster()).filter(
    (r) => !ids.length || ids.includes(String(r.sid)),
  );
  if (!people.length) throw Error("无成员");
  if (!ids.length) profiles(people);
  const prev = index(),
    rows: any[] = [],
    dir = opt("-o") || "local/official-runs/" + Date.now(),
    fetched = new Date().toISOString();
  for (const group of new Set(people.map((p) => p.gname))) {
    const host =
      group === "IDFT"
        ? "idft.snh48.com/image"
        : "www." +
          (/^(SNH|GNZ|BEJ|CKG|CGT)$/.test(group)
            ? group.toLowerCase()
            : "snh") +
          "48.com/images";
    const placeholder =
      group === "IDFT"
        ? null
        : await photo("https://" + host + "/member/zp_def.jpg");
    if (placeholder && !placeholder.sha256)
      throw Error("官网默认图校验失败 " + group);
    for (const p of people.filter((p) => p.gname === group)) {
      const sid = String(p.sid);
      if (!/^\d+$/.test(sid) || !p.sname) throw Error("成员数据异常");
      for (let i = 0; i <= 4; i++) {
        const u =
          "https://" +
          host +
          "/member/" +
          (i ? "gs4_" + sid + "_" + i : "zp_" + sid) +
          ".jpg";
        const result = await photo(u, prev.get(u));
        const image =
          placeholder && result.sha256 === placeholder.sha256
            ? { url: u, observed: result.observed, status: "placeholder" }
            : result;
        rows.push({
          ...image,
          sid,
          group,
          name: p.sname,
          position: i || 1,
          kind: i ? "uniform" : "portrait",
        });
        await wait(150);
      }
    }
  }
  const doc = JSON.stringify({ fetched, rows });
  store(dir + "/photos.json", doc);
  console.log(dir, rows.length, "复用", rows.filter((r) => r.reused).length);
  if (ids.length) return;
  if (rows.filter((r) => r.sha256).length < rows.length / 2)
    throw Error("异常批次不入库");
  const local = read("SELECT JSON_ARRAY(唯一ID,姓名,SID) FROM member_snapshot");
  const members = people.map((p) => {
    const s = String(p.sid),
      hit = local.filter((r) => String(r[2]) === s),
      n = p.sname;
    const why =
      people.filter((a) => a.sname === n).length > 1
        ? "multiple_official"
        : !hit.length
          ? "missing_sid"
          : hit.length > 1 || local.filter((a) => a[1] === n).length > 1
            ? "multiple_local"
            : hit[0][1] !== n
              ? "name_conflict"
              : "matched";
    return [s, n, p.gname, why === "matched" ? hit[0][0] : null, why];
  });
  const owners = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!owners.has(r.sha256)) owners.set(r.sha256, new Set());
    owners.get(r.sha256)!.add(r.sid);
  }
  const pics = rows.map((r) => [
    r.sid,
    r.kind === "portrait" ? "avatar" : "full_body",
    r.position,
    r.url,
    r.sha256 && owners.get(r.sha256)!.size > 1 ? "shared" : r.status,
    r.observed.slice(0, 19).replace("T", " "),
    r.sha256,
  ]);
  store("local/manifests/" + hash(doc) + ".json", doc);
  return Number(
    sql(
      "START TRANSACTION;" +
        files(rows) +
        insert("photo_batches", "manifest_sha fetched_at", [
          [hash(doc), fetched.slice(0, 19).replace("T", " ")],
        ]) +
        "SET @b=LAST_INSERT_ID();" +
        insert(
          "batch_members",
          "batch_id sid official_name group_code member_id match_status",
          members,
          "@b,",
        ) +
        insert(
          "captured_photos",
          "batch_id sid kind position_no source_url fetch_status observed_at file_sha",
          pics,
          "@b,",
        ) +
        "COMMIT;SELECT @b;",
    ),
  );
}
