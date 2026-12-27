import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { DatabaseSync } from "node:sqlite";
import {
  readFileSync,
  statSync,
  existsSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { timingSafeEqual, createHash, randomBytes } from "node:crypto";

type Photo = {
  source?: string;
  year?: number;
  sha: string;
  path: string;
  kind: string;
  state: string;
  url: string | null;
  day: string;
  official: boolean;
};
type Person = { id: number; photos: Photo[] } & Record<string, any>;
const norm = (v: string) => v.toLowerCase().replaceAll(/\s/g, "");
export function facets(m: Person) {
  const cm = Math.floor(Number.parseFloat(m.height) / 5) * 5;
  return {
    group: m.group,
    team: m.team?.replace(/^team\s*/i, "").trim(),
    gen: m.gen,
    year: m.joined?.match(/(?:19|20)\d{2}/)?.[0],
    birthYear: (m.birth || m.birthday)?.match(/^(?:19|20)\d{2}/)?.[0],
    month: String(
      Number(m.birthday?.match(/^(?:\d{4}[-.年/])?(\d{1,2})[-.月/]/)?.[1]) ||
        "",
    ),
    zodiac: m.zodiac,
    blood: m.blood,
    origin: m.origin,
    heightBand: cm >= 130 && cm < 200 ? cm + "–" + (cm + 4) + " cm" : "",
    status:
      m.visible === "NO"
        ? "官网资料已移除"
        : m.code === "44"
          ? "暂休"
          : m.code === "99"
            ? "在籍"
            : "状态未知",
  };
}
function index(raw: Person[]) {
  const live = new Map(
    raw.flatMap((m) =>
      m.photos
        .filter((p) => p.state === "live")
        .map((p) => [p.sha, p.url] as const),
    ),
  );
  const files = new Map<string, string>();
  const people = raw.map((m) => {
    const avatar =
      m.photos.find((p) => p.kind === "avatar" && live.has(p.sha)) ??
      m.photos.find((p) => p.kind === "avatar");
    const photos = m.photos
      .filter(
        (p) =>
          p === avatar ||
          p.kind === "portrait_history" ||
          p.kind === "full_body" ||
          p.kind === "uniform_history",
      )
      .map((p) => {
        const kind = p.kind;
        const url = p.state === "live" ? p.url : live.get(p.sha);
        if (!url) files.set(p.sha, p.path);
        return {
          kind,
          state: url ? "live" : p.state,
          url,
          key: url ? null : p.sha,
          day: p.day,
          source: p.source,
          year: p.year,
          official: p.official,
        };
      });
    return {
      id: m.id,
      name: m.name,
      values: facets(m) as Record<string, string>,
      search: norm([m.id, m.name, m.abbr, m.pinyin, m.gen].join(" ")),
      photos,
    };
  });
  return { people, files };
}
export function createApp(root: string, password: string) {
  const app = new Hono();
  const db = new DatabaseSync(join(root, "quota.sqlite"));
  db.exec(
    "CREATE TABLE IF NOT EXISTS access(ip TEXT, at INTEGER, success INTEGER)",
  );
  const manifest = join(root, "catalog.json");
  let stamp = -1,
    cache: ReturnType<typeof index>;
  function current() {
    const t = statSync(manifest).mtimeMs;
    if (t !== stamp) {
      cache = index(JSON.parse(readFileSync(manifest, "utf8")));
      stamp = t;
    }
    return cache;
  }
  app.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Content-Type-Options", "nosniff");
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'unsafe-inline'; img-src https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    );
  });
  app.get("/", (c) => c.html(readFileSync("gallery.html", "utf8")));
  app.get("/web.js", (c) =>
    c.body(readFileSync("dist/web.js"), 200, {
      "Content-Type": "text/javascript",
    }),
  );
  app.get("/api/gallery", (c) => {
    const { people } = current(),
      q = c.req.query(),
      live = q.mode !== "archive";
    const list = people
      .map((m) => ({
        ...m,
        photos: m.photos.filter((p) => (p.state === "live") === live),
      }))
      .filter((m) => m.photos.length);
    const keys = Object.keys(people[0]?.values || {});
    const match = (m: (typeof list)[number], skip = "") =>
      keys.every((k) => k === skip || !q[k] || m.values[k] === q[k]);
    const options = Object.fromEntries(
      keys.map((k) => [
        k,
        [
          ...new Set(
            list
              .filter((m) => k === "group" || match(m, k))
              .map((m) => m.values[k])
              .filter(Boolean),
          ),
        ].sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true })),
      ]),
    );
    const rows = list.filter(
      (m) =>
        match(m) &&
        m.search.includes(norm(q.q || "")) &&
        (!q.id || String(m.id) === q.id),
    );
    const pages = Math.ceil(rows.length / 20),
      page = Math.max(1, Math.min(pages, Math.trunc(Number(q.page) || 1)));
    const start = (page - 1) * 20;
    const items = rows.slice(start, start + 20).map((m) => ({
      id: m.id,
      name: m.name,
      group: m.values.group,
      count: m.photos.length,
      cover: m.photos[0].url,
      photos: q.id ? m.photos : undefined,
    }));
    return c.json({
      items,
      total: rows.length,
      pages,
      page,
      options,
      contact: process.env.PHOTO_CONTACT || "请联系站点管理员获取口令",
    });
  });
  app.post("/api/archive/:key", bodyLimit({ maxSize: 1024 }), async (c) => {
    const key = c.req.param("key"),
      path = current().files.get(key);
    if (
      !path ||
      !password ||
      path !==
        "images/" + key.slice(0, 2) + "/" + key + "." + path.split(".").pop() ||
      !/^images\/[0-9a-f]{2}\/[0-9a-f]{64}\.(png|jpg|webp)$/.test(path)
    )
      return c.notFound();
    if (
      !["none", "same-origin"].includes(
        c.req.header("sec-fetch-site") || "none",
      ) ||
      !c.req.header("content-type")?.startsWith("application/json")
    )
      return c.body(null, 403);
    const value = (await c.req.json<{ password?: string }>().catch(() => null))
      ?.password;
    const ip = c.env ? getConnInfo(c).remote.address : "test";
    const digest = (s: string) => createHash("sha256").update(s).digest();
    const ok =
      typeof value === "string" &&
      timingSafeEqual(digest(value), digest(password));
    const now = Math.floor(Date.now() / 1000);
    db.prepare("DELETE FROM access WHERE at<=?").run(now - 3600);
    const counts = db
      .prepare(
        "SELECT success,count(*) n FROM access WHERE ip=? GROUP BY success",
      )
      .all(ip || "unknown");
    if (counts.some((r) => Number(r.n) >= (r.success ? 50 : 5)))
      return c.body(null, 429);
    db.prepare("INSERT INTO access VALUES(?,?,?)").run(
      ip || "unknown",
      now,
      Number(ok),
    );
    if (!ok) return c.body(null, 403);
    const file = readFileSync(join(root, path));
    if (createHash("sha256").update(file).digest("hex") !== key)
      return c.notFound();
    return c.body(file, 200, {
      "Content-Type": "application/octet-stream",
      "Content-Disposition":
        'attachment; filename="' + path.split("/").pop() + '"',
    });
  });
  return app;
}
if (import.meta.main) {
  const cfg = join(homedir(), ".config/snh48-member-audit"),
    file = join(cfg, "download.key");
  mkdirSync(cfg, { recursive: true, mode: 0o700 });
  if (!existsSync(file))
    writeFileSync(file, randomBytes(24).toString("base64url"), {
      mode: 0o600,
      flag: "wx",
    });
  if (statSync(file).mode & 63) throw Error("口令文件权限需为 600");
  serve({
    fetch: createApp("local", readFileSync(file, "utf8").trim()).fetch,
    hostname: "127.0.0.1",
    port: Number(process.env.PORT || 18808),
  });
}
