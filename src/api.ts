import { read } from "./db.ts";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { bodyLimit } from "hono/body-limit";
import fs from "node:fs";
import { apply, build } from "./identity.ts";
import type { State, Changes } from "./shared.ts";
export function reviewApp(initial: State, save = apply, port = 18809) {
  let state = initial;
  const app = new Hono();
  app.use("*", async (c, next) => {
    const host = "127.0.0.1:" + port;
    if (
      c.req.header("host") !== host ||
      (c.req.method !== "GET" &&
        (c.req.header("origin") !== "http://" + host ||
          c.req.header("content-type") !== "application/json"))
    )
      return c.body(null, 403);
    c.header("Cache-Control", "no-store");
    c.header("X-Frame-Options", "DENY");
    await next();
  });
  app.get("/", (c) => c.html(fs.readFileSync("src/review.html", "utf8")));
  app.get("/review.js", (c) =>
    c.body(fs.readFileSync("dist/review.js"), 200, {
      "Content-Type": "application/javascript",
    }),
  );
  app.get("/images/:dir/:file", (c) => {
    const path = "images/" + c.req.param("dir") + "/" + c.req.param("file");
    if (
      !/^images\/[a-f0-9]{2}\/[a-f0-9]{64}\.(jpg|png|webp)$/.test(path) ||
      !fs.existsSync("local/" + path)
    )
      return c.notFound();
    return c.body(fs.readFileSync("local/" + path), 200, {
      "Content-Type": "image/" + path.split(".")[1].replace("jpg", "jpeg"),
    });
  });
  app.get("/profile/:sid", (c) => {
    const sid = c.req.param("sid");
    if (!/^\d+$/.test(sid)) return c.notFound();
    const row = read(
      "SELECT JSON_ARRAY(captured_at,profile) FROM official_profiles p JOIN official_profile_runs r ON p.run_id=r.id WHERE sid='" +
        sid +
        "' ORDER BY run_id DESC LIMIT 1",
    )[0];
    return row ? c.json(row) : c.notFound();
  });
  app.get("/state", (c) =>
    c.json(save === apply ? (state = build(false)) : state),
  );
  app.post("/decision", bodyLimit({ maxSize: 4096 }), async (c) => {
    try {
      const { key, target, note, prev, batch } = (await c.req.json()) as {
        key: string;
        target: string;
        note: string;
        prev: number;
        batch: number[];
      };
      if (typeof key !== "string") return c.body(null, 400);
      const d: Changes = {
        batch,
        changes: {
          [key]: { target, note, prev, at: new Date().toISOString() },
        },
      };
      state = save(state, d);
      return c.json(state.saved[key]);
    } catch {
      return c.text("未能保存，请检查批次、循环关联或刷新重试", 409);
    }
  });
  return app;
}
if (import.meta.main)
  serve({
    hostname: "127.0.0.1",
    port: 18809,
    fetch: reviewApp(build()).fetch,
  });
