import {
  metadata,
  dims,
  type Variant,
  type Dimension,
} from "./src/photoFilters.ts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { isIP } from "node:net";
import { createHash } from "node:crypto";

type Photo = {
  variants?: Variant[];
  team?: string;
  version?: string;
  slot?: string;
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
export function index(raw: Person[]) {
  const live = new Map(
    raw.flatMap((m) =>
      m.photos
        .filter((p) => p.state === "live")
        .map((p) => [p.sha, p.url] as const),
    ),
  );
  const files = new Map<string, string>();
  const people = raw.map((m) => {
    const photos = m.photos
      .filter(
        (p) =>
          p.kind === "avatar" ||
          p.kind === "portrait_history" ||
          p.kind === "full_body" ||
          p.kind === "uniform_history",
      )
      .map((p) => {
        const kind = p.kind;
        const url = p.state === "live" ? p.url : live.get(p.sha);
        if (
          !url &&
          ["missing", "changed"].includes(p.state) &&
          /^[a-f0-9]{64}$/.test(p.sha) &&
          p.path
        )
          files.set(p.sha, p.path);
        return {
          variants: [p, ...(p.variants || [])].map((v) => ({
            ...metadata({
              ...v,
              url: v.url || "",
              source: v.source || "塞纳河档案",
            }),
            url: v.url,
            kind: v.kind,
          })),
          kind,
          state: url ? "live" : p.state,
          url,
          key: url ? null : p.sha,
          preview: url || "/api/preview/" + p.sha,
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
export function createApp(root: string, stateDir = root, archiveOnly = false) {
  const app = new Hono();
  const db = new DatabaseSync(join(stateDir, "quota.sqlite"));
  db.exec(
    "CREATE TABLE IF NOT EXISTS access(ip TEXT, at INTEGER, success INTEGER)",
  );
  const manifest = join(root, archiveOnly ? "allow.json" : "catalog.json");
  let stamp = -1,
    cache: ReturnType<typeof index>;
  function current() {
    const t = statSync(manifest).mtimeMs;
    if (t !== stamp) {
      const payload = JSON.parse(readFileSync(manifest, "utf8"));
      cache = archiveOnly
        ? { people: [], files: new Map<string, string>(payload) }
        : index(payload);
      stamp = t;
    }
    return cache;
  }
  app.use("*", async (c, next) => {
    await next();
    if (!c.res.headers.has("Cache-Control"))
      c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Content-Type-Options", "nosniff");
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https:; connect-src 'self' https:; frame-ancestors 'none'; base-uri 'none'",
    );
  });
  if (!archiveOnly) {
    app.get("/lookup.js", (c) =>
      c.body(readFileSync("dist/lookup.js"), 200, {
        "Content-Type": "text/javascript",
      }),
    );
    app.get("/data/*", (c) => {
      const file = c.req.path.slice(6);
      if (
        !/^(?:home|[a-f0-9]{16}\/(?:index|[0-9]+|member\/[FO]?\d+))\.json$/.test(
          file,
        )
      )
        return c.notFound();
      const path = join(root, "public-test/data", file);
      if (!existsSync(path)) return c.notFound();
      return c.body(readFileSync(path), 200, {
        "Content-Type": "application/json",
      });
    });
    for (const path of ["/", "/about", "/member/:id"]) {
      app.get(path, (c) => c.html(readFileSync("gallery.html", "utf8")));
    }
    app.get("/contact-qq.jpg", (c) =>
      c.body(readFileSync("contact-qq.jpg"), 200, {
        "Content-Type": "image/jpeg",
      }),
    );
    app.get("/web.css", (c) =>
      c.body(readFileSync("dist/web.css"), 200, { "Content-Type": "text/css" }),
    );
    app.get("/web.js", (c) =>
      c.body(readFileSync("dist/web.js"), 200, {
        "Content-Type": "text/javascript",
      }),
    );
    app.get("/api/gallery", (c) => {
      const { people, files: currentFiles } = current(),
        q = c.req.query(),
        live = q.mode !== "archive";
      const list = people
        .map((m) => ({
          ...m,
          photos: m.photos.filter(
            (p) =>
              (live && p.state === "live") ||
              (p.key && currentFiles.has(p.key)),
          ),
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
      const matched = list.filter(
        (m) =>
          match(m) &&
          m.search.includes(norm(q.q || "")) &&
          (!q.id || String(m.id) === q.id),
      );

      const gallery = q.mode === "square" && !q.id;
      const values = Object.fromEntries(
        dims.map((k) => [k, new Set<string>()]),
      ) as Record<Dimension, Set<string>>;
      const selected = Object.fromEntries(
        dims.map((k) => [k, new Set((q[k] || "").split("|").filter(Boolean))]),
      ) as Record<Dimension, Set<string>>;
      const active = dims.filter((k) => selected[k].size);
      const rows = matched
        .map((m) => {
          const photos = m.photos.flatMap((p) => {
            const { variants, ...rest } = p;
            const sources = variants.map((v) => v.source);
            const src = variants.find(
              (v) => !selected.source.size || selected.source.has(v.source),
            );
            let choice: (typeof variants)[number] | undefined;
            for (const v of variants) {
              let missed: Dimension | undefined,
                skip = false;
              for (const k of active)
                if (k === "source" ? !src : !selected[k].has(v[k])) {
                  if (missed) {
                    skip = true;
                    break;
                  }
                  missed = k;
                }
              if (skip) continue;
              if (!missed) choice ??= v;
              if (!missed || missed === "source")
                for (const source of sources) values.source.add(source);
              for (const k of dims)
                if (k !== "source" && (!missed || missed === k) && v[k])
                  values[k].add(v[k]);
            }
            if (!choice || !src) return [];
            const meta = active.some((k) => k !== "source")
              ? choice
              : variants.find((v) => v.era) || choice;
            return [
              {
                ...rest,
                kind: selected.type.size
                  ? choice.kind
                  : selected.source.size
                    ? src.kind
                    : p.kind,
                url:
                  (meta.source === src.source ? meta.url : src.url) || rest.url,
                source: src.source,
                year: meta.era,
                unit: meta.unit,
                brand: meta.brand,
                edition: meta.edition,
                pose: meta.pose,
                type: selected.type.size ? choice.type : src.type,
              },
            ];
          });
          return { ...m, photos };
        })
        .filter((m) => m.photos.length);
      const photoOptions = Object.fromEntries(
        dims.map((k) => [
          k,
          [...values[k]].sort((a, b) =>
            k === "era"
              ? Number(b) - Number(a)
              : a.localeCompare(b, "zh-CN", { numeric: true }),
          ),
        ]),
      );
      const flat = gallery
        ? rows
            .flatMap((m) =>
              m.photos.map((p) => ({
                id: m.id,
                name: m.name,
                group: m.values.group,
                photo: p,
              })),
            )
            .sort((a, b) => Number(b.photo.year) - Number(a.photo.year))
        : [];
      const total = gallery ? flat.length : rows.length;
      const pages = Math.ceil(total / 20),
        page = Math.max(1, Math.min(pages, Math.trunc(Number(q.page) || 1)));
      const start = (page - 1) * 20;
      const items = gallery
        ? flat.slice(start, start + 20)
        : rows.slice(start, start + 20).map((m) => ({
            id: m.id,
            name: m.name,
            group: m.values.group,
            count: m.photos.length,
            cover:
              m.photos.find((p) => p.kind === "avatar")?.preview ??
              m.photos[0].preview,
            photos: q.id ? m.photos : undefined,
          }));
      return c.json({
        items,
        total,
        photoOptions,
        pages,
        page,
        options,
      });
    });
  }
  app.get("/api/preview/:key", (c) => {
    const key = c.req.param("key");
    if (!current().files.has(key)) return c.notFound();
    const path = join(root, "previews", key + ".webp");
    if (!existsSync(path)) return c.notFound();
    return c.body(readFileSync(path), 200, {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=86400",
    });
  });
  app.post("/api/archive/:key", bodyLimit({ maxSize: 1024 }), async (c) => {
    const key = c.req.param("key"),
      path = current().files.get(key);
    if (
      !path ||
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
    const peer = c.env ? getConnInfo(c).remote.address : "test";
    const client = c.req.header("x-real-ip");
    const ip =
      process.env.PHOTO_TRUST_PROXY === "1" &&
      ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peer || "") &&
      client &&
      isIP(client)
        ? client
        : peer || "unknown";
    const now = Math.floor(Date.now() / 1000);
    const target = join(root, path);
    if (!existsSync(target)) return c.notFound();
    db.exec("BEGIN IMMEDIATE");
    let file: Buffer<ArrayBuffer>;
    try {
      db.prepare("DELETE FROM access WHERE at<=?").run(now - 3600);
      const count = db
        .prepare(
          "SELECT COUNT(*) n, MIN(at) oldest FROM access WHERE ip=? AND success=1",
        )
        .get(ip)!;
      if (Number(count.n) >= 100) {
        c.header("Retry-After", String(Number(count.oldest) + 3600 - now));
        return c.body(null, 429);
      }
      file = readFileSync(target);
      if (createHash("sha256").update(file).digest("hex") !== key)
        return c.notFound();
      db.prepare("INSERT INTO access VALUES(?,?,1)").run(ip, now);
    } finally {
      db.exec("COMMIT");
    }
    return c.body(file, 200, {
      "Content-Type": "application/octet-stream",
      "Content-Disposition":
        'attachment; filename="' + path.split("/").pop() + '"',
    });
  });
  return app;
}
if (import.meta.main) {
  serve({
    fetch: createApp(
      process.env.PHOTO_DATA_DIR || "local",
      process.env.PHOTO_STATE_DIR,
      process.env.ARCHIVE_ONLY === "1",
    ).fetch,
    hostname: "127.0.0.1",
    port: Number(process.env.PORT || 18808),
  });
}
