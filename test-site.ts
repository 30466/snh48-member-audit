import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createApp } from "./server.ts";

test("联动、历史头像、失效文件、口令和限额", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "photo-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const key = createHash("sha256").update("test").digest("hex");
  const path = "images/" + key.slice(0, 2) + "/" + key + ".jpg";
  mkdirSync(join(root, "images", key.slice(0, 2)), { recursive: true });
  writeFileSync(join(root, path), "test");
  const photos = [
    { kind: "avatar", state: "live", sha: "a", url: "https://example.org/a" },
    { kind: "avatar", state: "live", sha: "b", url: "https://example.org/b" },
    {
      kind: "portrait_history",
      state: "live",
      sha: "c",
      url: "https://example.org/c",
    },
    {
      kind: "full_body",
      state: "live",
      sha: "d",
      url: "https://example.org/d",
    },
    { kind: "full_body", state: "missing", sha: key, path },
  ];
  writeFileSync(
    join(root, "catalog.json"),
    JSON.stringify([
      { id: 1, name: "甲", group: "CGT48", team: "TEAM CII", photos },
      { id: 2, name: "乙", group: "CGT48", team: "CII", photos },
      { id: 3, name: "丙", group: "SNH48", team: "X", photos },
    ]),
  );
  const app = createApp(root, "demo");
  const r = (await (
    await app.request("/api/gallery?group=CGT48&id=1")
  ).json()) as any;
  assert.deepEqual(r.options.team, ["CII"]);
  assert.deepEqual(
    r.items[0].photos.map((p: any) => p.kind),
    ["avatar", "avatar", "portrait_history", "full_body"],
  );
  assert.equal(r.items[0].cover, "https://example.org/a");
  const post = (password: string) =>
    app.request("/api/archive/" + key, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
  assert.equal((await post("bad")).status, 403);
  for (let i = 0; i < 50; i++) assert.equal((await post("demo")).status, 200);
  assert.equal((await post("demo")).status, 429);
});

test("分页跳转、边界和三源直链", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "jump-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const url = "https://example.org/photo.jpg";
  writeFileSync(
    join(root, "catalog.json"),
    JSON.stringify(
      Array.from({ length: 45 }, (_, id) => ({
        id,
        name: "成员" + id,
        photos: [
          {
            kind: "portrait_history",
            source: "粉丝站",
            url,
            sha: url,
            state: "live",
          },
        ],
      })),
    ),
  );
  const app = createApp(root, "demo");
  for (const [input, page, id] of [
    [2, 2, 20],
    [99, 3, 40],
    [-1, 1, 0],
  ]) {
    const data = (await (
      await app.request("/api/gallery?page=" + input)
    ).json()) as any;
    assert.equal(data.page, page);
    assert.equal(data.items[0].id, id);
    assert.equal(data.items[0].cover, url);
  }
});
