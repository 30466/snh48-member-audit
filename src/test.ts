import { unionCatalog } from "./union.ts";
import { pending, signatures } from "./checkpoint.ts";
import { profiles } from "./profiles.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { norm, resolve, apply, build } from "./identity.ts";
import { roots, type Entry, type State } from "./shared.ts";
import { reviewApp } from "./api.ts";
import { compare } from "./compare.ts";
import { address, ext } from "./photos.ts";
import { parse } from "./fans.ts";
import { check, fields, extract } from "./partner.ts";
import { socket, run } from "./db.ts";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
function row(name: string, id: string): Entry {
  return {
    name,
    norm: norm(name),
    ids: [id],
    auto: "",
    tags: [],
    info: "",
    img: "",
    reason: "",
    sig: "",
    prev: 0,
    candidates: [],
  };
}
function sample(): State {
  return {
    nodes: {
      R1: row("吴亚", "1"),
      F1: row("呉 亜", "1"),
      O2: row("吴亚", "2"),
      F3: row("李沐謠", "3"),
    },
    batch: [1, 1, 1, 4],
    saved: {},
  };
}
test("保留同名记录和三源并集", () => {
  const s = sample();
  resolve(s.nodes);
  assert.equal(s.nodes.F1.auto, "R1");
  assert.equal(s.nodes.O2.auto, "R1");
  assert.deepEqual(s.nodes.R1.tags, []);
  assert.equal(roots(s).F3, "F3");
  assert.equal(norm("譚 思慧"), "谭思慧");
  s.saved.R1 = { target: "F1", prev: 0, note: "", at: "" };
  assert.throws(() => roots(s));
});
test("异名同号不自动确认", () => {
  const s = sample();
  s.nodes.O1 = row("其他", "1");
  resolve(s.nodes);
  assert.equal(s.nodes.F1.auto, "");
});
test("保留外部站点边界与图片格式验证", () => {
  assert.equal(address("https://source.48.cn.evil.org/a.jpg"), "");
  assert.equal(
    address("/mediasource/a.png?x=1"),
    "https://source.48.cn/mediasource/a.png",
  );
  assert.equal(ext(Buffer.from("<html>")), undefined);
  assert.equal(ext(Buffer.from("ffd8ff00ffd9", "hex")), "jpg");
  assert.throws(() => check("USE unknown;"));
  assert.throws(() => parse(["", "", ""]));
});
test("名册对比不显示出生年", () => {
  const r = compare(
    [{ sid: "1", sname: "甲", birth_day: "2000-02-01" }],
    [{ sid: "1", sname: "甲", birth_day: "02-02" }],
  );
  assert.equal(r.stats.matched, 1);
  assert.equal(r.items[0].before, "02-01");
});
const host = "127.0.0.1:18809",
  url = "http://" + host;
async function post(app: ReturnType<typeof reviewApp>, origin: string) {
  return app.request(url + "/decision", {
    method: "POST",
    headers: { host, origin, "content-type": "application/json" },
    body: JSON.stringify({
      key: "F3",
      target: "R1",
      note: "样本",
      prev: 0,
      batch: [1, 1, 1, 4],
    }),
  });
}
test("阻止跨站写入", async () => {
  assert.equal(
    (await post(reviewApp(sample()), "https://example.org")).status,
    403,
  );
});
test(
  "MySQL 临时库迁移及实际审核接口保存",
  { skip: !process.env.RUN_PHOTO_DB_TEST },
  async () => {
    const db = "photo_test_" + randomBytes(8).toString("hex");
    const root = (s: string) =>
      run("mysql", ["--no-defaults", "-uroot", ...socket], s);
    const q = (s: string) =>
      run("mysql", ["--no-defaults", "-uroot", ...socket, db], s);
    root(
      "CREATE DATABASE " + db + " CHARACTER SET utf8mb4 COLLATE utf8mb4_bin",
    );
    const original = process.cwd();
    try {
      const dir = "db/migration/";
      for (const f of fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".sql"))
        .sort((a, b) => a.localeCompare(b, "en", { numeric: true })))
        q(fs.readFileSync(dir + f, "utf8"));
      q(
        "INSERT INTO photo_batches(manifest_sha,fetched_at) VALUES(REPEAT('a',64),NOW());INSERT INTO batch_members VALUES(1,'2','甲','SNH',NULL,'missing_sid');INSERT INTO source_exports(source_label,captured_at,manifest_sha) VALUES('sample',NOW(),REPEAT('b',64));INSERT INTO source_export_members VALUES(1,1,JSON_OBJECT('姓名','甲','SID','1'));INSERT INTO fan_catalogs(manifest,source_url) VALUES(REPEAT('c',64),'test');INSERT INTO fan_members VALUES(1,3,'甲','Jia',NULL);",
      );
      const folder = fs.mkdtempSync("/tmp/ts-test-");
      try {
        process.chdir(folder);
        profiles(
          [{ sid: "2", sname: "甲", ranking: "第1名", extra: "新字段" }],
          q,
        );
        assert.equal(
          q("SELECT JSON_LENGTH(profile) FROM official_profiles"),
          "4",
        );
        const state = build(true, q);
        const app = reviewApp(state, (s, d) => apply(s, d, q));
        assert.equal((await post(app, url)).status, 200);
        assert.equal(build(false, q).saved.F3.target, "R1");
        assert.equal((await post(app, url)).status, 409);
        assert.equal(q("SELECT COUNT(*) FROM identity_decisions"), "1");
        fs.writeFileSync("mapping-baseline.json", '{"mapping":{}}');
        q(`
 INSERT INTO photo_files VALUES (REPEAT('a',64),'jpg',123,DEFAULT),(REPEAT('b',64),'jpg',123,DEFAULT),(REPEAT('c',64),'jpg',123,DEFAULT);
 INSERT INTO source_export_images VALUES(1,1,'avatar',1,'https://source.48.cn/a.jpg');
 INSERT INTO archive_observations(export_id,source_url,observed_at,fetch_status,file_sha) VALUES(1,'https://source.48.cn/a.jpg',NOW(),'ok',REPEAT('a',64));
 INSERT INTO captured_photos VALUES(1,'2','avatar',1,'https://source.48.cn/b.jpg','ok',NOW(),REPEAT('b',64));
 INSERT INTO photo_batches(manifest_sha,fetched_at) VALUES(REPEAT('d',64),NOW());
 INSERT INTO batch_members VALUES(2,'2','甲','SNH',NULL,'missing_sid');
 INSERT INTO fan_versions VALUES(1,'v',2022);
 INSERT INTO fan_editions VALUES(1,3,'v','T',NULL);
 INSERT INTO fan_slots VALUES(1,3,'v','T','DTM','image/a.jpg'),(1,3,'v','T','DFA','image/c.jpg');
 INSERT INTO fan_downloads(source_path,observed_at,fetch_status,file_sha) VALUES('image/a.jpg',NOW(),'ok',REPEAT('a',64)),('image/c.jpg',NOW(),'ok',REPEAT('c',64));
 INSERT INTO fan_catalogs(manifest,source_url) VALUES(REPEAT('f',64),'test');
 INSERT INTO fan_members VALUES(2,3,'甲','Jia',NULL);
 INSERT INTO source_exports(source_label,captured_at,manifest_sha) VALUES('next',NOW(),REPEAT('e',64));
 INSERT INTO source_export_members VALUES(2,1,JSON_OBJECT('姓名','甲','SID','1'));`);
        const photos = (await unionCatalog(q)).flatMap((m) => m.photos);
        assert.equal(photos.length, 3);
        assert.equal(
          photos.find((p) => p.sha === "a".repeat(64)).variants[0].source,
          "粉丝站",
        );
        q(`INSERT INTO fan_slots VALUES(1,3,'v','T','DFB','image/pending.jpg'),(1,3,'v','T','DFC','image/dead.jpg');
        INSERT INTO fan_downloads(source_path,observed_at,fetch_status) VALUES('image/dead.jpg',NOW(),'404');
        INSERT INTO source_export_images VALUES(2,1,'avatar',1,'https://source.48.cn/pending.jpg');`);
        const before = (await unionCatalog(q)).flatMap((m) => m.photos);
        assert.equal(before.length, 5);
        assert.equal(
          before.filter(
            (p) =>
              p.pending && p.state === "live" && p.url.endsWith("/pending.jpg"),
          ).length,
          2,
        );
        q(
          "INSERT INTO fan_downloads(source_path,observed_at,fetch_status,file_sha) VALUES('image/pending.jpg',NOW(),'ok',REPEAT('a',64))",
        );
        assert.equal(
          (await unionCatalog(q)).flatMap((m) => m.photos).length,
          4,
        );
      } finally {
        process.chdir(original);
        fs.rmSync(folder, { recursive: true, force: true });
      }
    } finally {
      root("DROP DATABASE " + db);
    }
  },
);

test("原库同名多条时不执行多号自动关联", () => {
  const s = sample();
  s.nodes.R2 = row("吴亚", "9");
  resolve(s.nodes);
  assert.equal(s.nodes.O2.auto, "");
  assert.ok(s.nodes.R2.tags.includes("同名"));
});
test("复核基线忽略照片变动并提示新成员与换号", () => {
  const s = sample();
  resolve(s.nodes);
  const base = signatures(s);
  s.nodes.R1.img = "changed";
  assert.deepEqual(pending(s, base), []);
  s.nodes.R1.ids = ["7"];
  s.nodes.O9 = row("新成员", "9");
  assert.deepEqual(pending(s, base).sort(), ["O9", "R1"]);
});

test("独立采集只恢复白名单表，拒绝残缺结构", () => {
  const old = "CREATE TABLE `member_details_zh` (id INT);";
  const other =
    "CREATE TABLE `users` (id INT);\nINSERT INTO `users` VALUES (1);";
  assert.ok(!check(old + "\n" + other).includes("users"));
  assert.throws(() => check(other), /成员表/);
  assert.throws(
    () => check(old + "\nCREATE TABLE `photo_assets` (id INT);"),
    /不完整/,
  );
  assert.throws(
    () =>
      extract((q) => (q === "SHOW TABLES" ? "member_details_zh" : "唯一ID")),
    /字段缺失/,
  );
});

test("V0 和 V17 复用 31 列，新表补图、去重和重排", () => {
  const input = (modern: boolean) =>
    extract((q) => {
      if (q === "SHOW TABLES")
        return [
          "member_details_zh",
          "extra",
          ...(modern ? ["photo_assets", "member_photo_links"] : []),
        ].join("\n");
      if (q.startsWith("SHOW COLUMNS")) return [...fields, "新增列"].join("\n");
      if (q.includes("FROM member_details_zh"))
        return JSON.stringify({ 唯一ID: 123, 头像: "a", 全身照: "b;b;c" });
      if (q.includes("FROM member_photo_links"))
        return [
          [123, "avatar", "a"],
          [123, "avatar", "d"],
        ]
          .map((x) => JSON.stringify(x))
          .join("\n");
      throw Error(q);
    });
  assert.equal(fields.length, 31);
  const old = input(false),
    modern = input(true);
  assert.deepEqual(old.members, modern.members);
  assert.deepEqual(old.links, [
    [123, "avatar", 1, "a"],
    [123, "full_body", 1, "b"],
    [123, "full_body", 2, "c"],
  ]);
  assert.deepEqual(modern.links, [...old.links, [123, "avatar", 2, "d"]]);
});

test("JPEG 尾部填充不影响完整照片，拒绝损坏文件", async () => {
  const { imageExtension } = await import("./photos.ts");
  const { default: sharp } = await import("sharp");
  const jpg = await sharp({
    create: { width: 12, height: 12, channels: 3, background: "white" },
  })
    .jpeg()
    .toBuffer();
  const padding = Buffer.alloc(1100);
  assert.equal(await imageExtension(Buffer.concat([jpg, padding])), "jpg");
  assert.equal(
    await imageExtension(
      Buffer.concat([Buffer.from("ffd8ffffd9", "hex"), padding]),
    ),
    undefined,
  );
  assert.equal(await imageExtension(jpg.subarray(0, -2)), undefined);
});

test("旧 SHY48 原址只在连接失败时复查，502 重试，403 停止", async () => {
  const { fetchPhoto } = await import("./photos.ts");
  const legacy = "http://www.shy48.com/images/member/zp_40035.jpg?ram=123";
  const calls: string[] = [];
  const request = async (u: string) => {
    calls.push(u);
    if (u.startsWith("https:"))
      throw new Error("fetch failed", { cause: { code: "ECONNREFUSED" } });
    return {
      r: new Response(null, { status: calls.length === 3 ? 502 : 404 }),
      data: Buffer.alloc(0),
    };
  };
  assert.equal((await fetchPhoto(legacy, {}, request, 0)).r.status, 404);
  assert.deepEqual(calls, [address(legacy), address(legacy), legacy, legacy]);
  calls.length = 0;
  await assert.rejects(fetchPhoto(address(legacy), {}, request, 0));
  assert.ok(calls.every((x) => x.startsWith("https:")));
  await assert.rejects(
    fetchPhoto(
      legacy,
      {},
      async () => {
        throw Error("暂停 HTTP 403");
      },
      0,
    ),
    /暂停/,
  );
});
