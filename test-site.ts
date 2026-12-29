import test from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createApp } from "./server.ts";

test("联动、历史头像、失效文件、预览和限额", async (t) => {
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
  const app = createApp(root);
  const r = (await (
    await app.request("/api/gallery?group=CGT48&id=1")
  ).json()) as any;
  assert.deepEqual(r.options.team, ["CII"]);
  assert.deepEqual(
    r.items[0].photos.map((p: any) => p.kind),
    ["avatar", "avatar", "portrait_history", "full_body", "full_body"],
  );
  assert.equal(r.items[0].cover, "https://example.org/a");
  writeFileSync(join(root, "allow.json"), JSON.stringify([[key, path]]));
  const limited = createApp(root, root, true);
  assert.equal((await limited.request("/api/gallery")).status, 404);
  const post = () =>
    limited.request("/api/archive/" + key, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
  for (const mode of ["square", "archive"]) {
    const result: any = await (
      await app.request("/api/gallery?mode=" + mode)
    ).json();
    assert.equal(result.total, mode === "square" ? 15 : 3);
  }
  for (let i = 0; i < 100; i++) assert.equal((await post()).status, 200);
  assert.equal((await post()).status, 429);
  assert.equal((await app.request("/api/gallery")).status, 200);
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
  const app = createApp(root);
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

test("照片广场多选、跨源版本复用和历史队伍联动", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "square-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const official = "https://example.org/current";
  const variants = [2022, 2023].map((year) => ({
    year,
    kind: "portrait_history",
    source: "粉丝站",
    team: year === 2023 ? "GNZ48_TEAM_G" : "BEJ48_TEAM_E",
    version: "GNZ48_" + year + "_NEW_YEAR",
    url: "https://example.org/" + year,
  }));
  writeFileSync(
    join(root, "catalog.json"),
    JSON.stringify([
      {
        id: 1,
        name: "甲",
        group: "SNH48",
        photos: [
          {
            sha: "x",
            url: official,
            state: "live",
            source: "官网",
            kind: "avatar",
            variants,
          },
          {
            sha: "y",
            url: "https://example.org/other",
            state: "live",
            kind: "full_body",
            source: "官网",
          },
        ],
      },
    ]),
  );
  const app = createApp(root);
  const query = async (args: Record<string, string>) =>
    (await (
      await app.request(
        "/api/gallery?" + new URLSearchParams({ mode: "square", ...args }),
      )
    ).json()) as any;
  assert.equal((await query({})).total, 2);
  assert.equal((await query({ era: "2022", unit: "Team G" })).total, 0);
  const result = await query({
    group: "SNH48",
    era: "2022|2023",
    brand: "GNZ48",
    type: "公式照",
    source: "官网",
  });
  assert.equal(result.total, 1);
  assert.equal(result.items[0].photo.url, official);
  assert.equal(result.items[0].photo.edition, "新年");
  assert.equal(result.items[0].photo.unit, "Team G");
  assert.equal(
    (await query({ era: "2023", source: "粉丝站" })).items[0].photo.url,
    "https://example.org/2023",
  );
});

import { choose, latest, preview } from "./src/history.ts";
import sharp from "sharp";
test("同址换图、跨站可用、暂时失败、恢复与删除", () => {
  const logs = [
    { url: "a", time: "1", sha: "old", status: "ok" },
    { url: "a", time: "2", sha: "new", status: "ok" },
    { url: "b", time: "2", sha: "old", status: "ok" },
  ];
  assert.equal(choose("old", ["a"], latest(logs))?.state, "changed");
  assert.equal(choose("old", ["a", "b"], latest(logs))?.url, "b");
  for (const status of ["network", "invalid", "500"])
    assert.equal(
      choose("old", ["b"], latest([...logs, { url: "b", time: "3", status }])),
      undefined,
    );
  for (const status of ["404", "410"])
    assert.equal(
      choose("old", ["b"], latest([...logs, { url: "b", time: "3", status }]))
        ?.state,
      "missing",
    );
  assert.equal(
    choose(
      "old",
      ["a"],
      latest([...logs, { url: "a", time: "3", sha: "old", status: "ok" }]),
    )?.url,
    "a",
  );
});
test("仅存档生成缩略图，缺文件不展示，预览不扣限额", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "thumb-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = await sharp({
    create: { width: 500, height: 600, channels: 3, background: "white" },
  })
    .webp()
    .toBuffer();
  const sha = createHash("sha256").update(file).digest("hex");
  const path = "images/" + sha.slice(0, 2) + "/" + sha + ".webp";
  assert.equal(await preview(root, sha, path), false);
  mkdirSync(join(root, "images", sha.slice(0, 2)), { recursive: true });
  writeFileSync(join(root, path), file);
  assert.equal(await preview(root, sha, path), true);
  writeFileSync(
    join(root, "catalog.json"),
    JSON.stringify([
      {
        id: 1,
        name: "甲",
        photos: [{ sha, path, state: "changed", kind: "avatar", url: null }],
      },
    ]),
  );
  const app = createApp(root);
  for (let i = 0; i < 101; i++) {
    const r = await app.request("/api/preview/" + sha);
    assert.equal(r.status, 200);
    assert.ok((await r.arrayBuffer()).byteLength < file.length);
  }
  const r = await app.request("/api/archive/" + sha, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), file);
});

test("图库目录和可写配额目录可分离", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "photo-data-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, "state");
  mkdirSync(state);
  writeFileSync(join(root, "catalog.json"), "[]");
  const app = createApp(root, state);
  assert.equal((await app.request("/api/gallery")).status, 200);
  for (const path of ["/member/1028", "/about"]) {
    assert.match(await (await app.request(path)).text(), /id="app"/);
  }
  assert.equal((await app.request("/api/missing")).status, 404);
  assert.ok(existsSync(join(state, "quota.sqlite")));
  assert.ok(!existsSync(join(root, "quota.sqlite")));
});

import { albumLink, albumQuery } from "./web/model.ts";
import { originals, archive } from "./web/download.ts";

test("相册链接保留来源和多选年份，不允许查询覆盖成员 ID", () => {
  const url = albumLink("F284", "archive", {
    era: "2023|2024",
    source: "官网",
    id: "1",
  });
  const query = albumQuery(url)!;
  assert.deepEqual(Object.fromEntries(query), {
    id: "F284",
    mode: "archive",
    source: "官网",
    era: "2023|2024",
  });
  assert.equal(albumQuery("/member/"), undefined);
  assert.equal(albumLink(1000, "live", {}), "/member/1000");
});

test("外链清单去重并排除存档，存档保留配额和图片校验", async (t) => {
  assert.deepEqual(
    originals([
      { url: "https://example.org/a" },
      { url: null },
      { url: "https://example.org/a" },
    ]),
    ["https://example.org/a"],
  );
  const signal = new AbortController().signal;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, "/api/archive/" + "a".repeat(64));
    return calls++
      ? new Response("<html>")
      : new Response(null, { status: 429 });
  });
  await assert.rejects(archive("../", "成员", signal));
  assert.equal(await archive("a".repeat(64), "成员", signal), false);
  await assert.rejects(archive("a".repeat(64), "成员", signal));
  assert.equal(calls, 2);
});

import { albumUrls } from "./src/saveAlbum.ts";
import { base } from "./src/photos.ts";
test("本机下载只接收已支持的来源链接，去重并排除站内存档", () => {
  const fan = base + "image/group/2024.jpg";
  const official = "https://www.snh48.com/images/member/gs.jpg";
  assert.deepEqual(albumUrls(fan + "\r\n" + official + "\n" + fan), [
    fan,
    official,
  ]);
  for (const value of [
    "/api/archive/abc",
    "https://example.com/a.jpg",
    base + "image/../outside.jpg",
    "http://127.0.0.1/test.jpg",
  ])
    assert.throws(() => albumUrls(value));
});

import { pack } from "./bench/pack.ts";
import { search } from "./web/staticQuery.ts";
test("静态查询允许同图跨来源，拒绝跨版本拼接年份和队伍，存档不泄漏路径", async () => {
  const raw = [
    {
      id: "F1",
      name: "甲",
      group: "SNH48",
      photos: [
        {
          kind: "avatar",
          source: "官网",
          state: "live",
          sha: "a",
          url: "https://example.org/a",
          variants: [
            {
              kind: "portrait_history",
              source: "粉丝站",
              url: "https://example.org/b",
              year: 2024,
              team: "GNZ48_TEAM_G",
            },
            {
              kind: "portrait_history",
              source: "粉丝站",
              url: "https://example.org/c",
              year: 2023,
              team: "SNH48_TEAM_X",
            },
          ],
        },
        {
          kind: "avatar",
          state: "changed",
          sha: "b".repeat(64),
          path: "private.jpg",
        },
      ],
    },
  ];
  const { details, ...sheet } = pack(raw);
  const run = (q: string) =>
    search({ ...sheet, size: 5 }, q, async (id) => details[id]);
  assert.equal((await run("source=官网&era=2024&unit=Team G")).total, 1);
  assert.equal((await run("source=官网&era=2024&unit=Team X")).total, 0);
  assert.equal((await run("mode=archive&id=F1")).total, 1);
  assert.ok(!JSON.stringify(details).includes("private.jpg"));
});
