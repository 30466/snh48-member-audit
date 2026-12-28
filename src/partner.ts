import { capture } from "./history.ts";
import fs from "node:fs";
import { homedir, tmpdir } from "node:os";

import { randomBytes } from "node:crypto";
import {
  run,
  cfg,
  secure,
  socket,
  hash,
  insert,
  sql,
  now,
  store,
} from "./db.ts";
import { opt } from "./photos.ts";
export const fields =
  "唯一ID 姓名 口袋ID 期数 昵称 缩写 身高 出生地 爱好 星座 入团时间 所属团体 所属队伍 生日 创建时间 更新时间 状态 官网 状态码 经历 口号 SID 头像 全身照 历史队服照 历史公式照 出生日期 退团时间 拼音 特长 血型".split(
    " ",
  );
const tag = () => new Date().toISOString().replace(/[-:]/g, "");
const tables = ["member_details_zh", "photo_assets", "member_photo_links"];
function layout(names: Set<string>) {
  if (!names.has(tables[0])) throw Error("缺少成员表");
  if (names.has(tables[1]) !== names.has(tables[2]))
    throw Error("新版照片表不完整");
  return names.has(tables[1]);
}
// Trusted single-schema mysqldump only. Never replay views, routines or other tables.
export function check(dump: string) {
  const found = new Set<string>(),
    statements = [
      "SET FOREIGN_KEY_CHECKS=0, SQL_MODE='NO_AUTO_VALUE_ON_ZERO', TIME_ZONE='+00:00';",
    ];
  let ddl = false;
  for (const line of dump.split(/\r?\n/)) {
    if (ddl) {
      statements.push(line);
      if (/^\).*;\s*$/.test(line)) ddl = false;
      continue;
    }
    if (/^(USE |CREATE DATABASE )/i.test(line)) throw Error("仅支持单库备份");
    const match = line.match(/^(CREATE TABLE|INSERT INTO) `(\w+)`/);
    if (!match || !tables.includes(match[2])) continue;
    if (match[1] === "CREATE TABLE") {
      found.add(match[2]);
      ddl = !line.endsWith(";");
    } else if (!line.endsWith(";")) throw Error("不完整的 INSERT");
    statements.push(line);
  }
  if (ddl) throw Error("不完整的建表语句");
  layout(found);
  return statements.join("\n");
}
export function extract(query: (s: string) => string) {
  const modern = layout(new Set(query("SHOW TABLES").split("\n")));
  const columns = new Set(
    query("SHOW COLUMNS FROM member_details_zh")
      .split("\n")
      .map((l) => l.split("\t")[0]),
  );
  const missing = fields.filter((f) => !columns.has(f));
  if (missing.length) throw Error("成员字段缺失：" + missing.join("、"));
  const payload =
    query(
      "START TRANSACTION READ ONLY;SELECT JSON_OBJECT(" +
        fields.map((k) => "'" + k + "'," + k).join(",") +
        ") FROM member_details_zh ORDER BY 唯一ID;COMMIT;",
    ) + "\n";
  if (!payload.trim()) throw Error("空成员表");
  const members: [number, string][] = [],
    links: [number, string, number, string][] = [];
  const ids = new Set<number>(),
    seen = new Set<string>(),
    positions = new Map<string, number>();
  function add(id: number, kind: string, u: string) {
    const url = u.trim(),
      key = id + "-" + kind,
      signature = key + "|" + url;
    if (!url || seen.has(signature)) return;
    if (
      !ids.has(id) ||
      !["avatar", "full_body", "portrait_history", "uniform_history"].includes(
        kind,
      )
    )
      throw Error("照片关联异常");
    seen.add(signature);
    const pos = (positions.get(key) || 0) + 1;
    positions.set(key, pos);
    links.push([id, kind, pos, url]);
  }
  for (const line of payload.trim().split("\n")) {
    const p = JSON.parse(line),
      id = Number(p.唯一ID);
    if (!Number.isSafeInteger(id) || ids.has(id)) throw Error("成员编号异常");
    ids.add(id);
    members.push([id, line]);
    for (const [k, kind] of Object.entries({
      头像: "avatar",
      全身照: "full_body",
      历史队服照: "uniform_history",
      历史公式照: "portrait_history",
    })) {
      for (const url of (p[k] || "").split(";")) add(id, kind, url);
    }
  }

  if (modern) {
    const rows = query(
      "SELECT JSON_ARRAY(l.member_id,l.photo_kind,a.source_path) FROM member_photo_links l LEFT JOIN photo_assets a ON a.id=l.photo_id ORDER BY l.member_id,l.photo_kind,l.position_no,l.photo_id",
    );
    for (const row of rows.split("\n").filter(Boolean)) {
      const [id, kind, url] = JSON.parse(row);
      add(id, kind, url);
    }
  }
  return { modern, payload, members, links };
}
function reader(config: string, db: string) {
  if (!/^\w+$/.test(db)) throw Error("数据库名异常");
  return (s: string) =>
    run("mysql", ["--defaults-file=" + secure(config), ...socket, db], s);
}
export function archive(config: string, db: string, label: string) {
  return publish(extract(reader(config, db)), label);
}
function publish(
  { modern, payload, members, links }: ReturnType<typeof extract>,
  label: string,
) {
  const dir = "local/source-exports/" + tag(),
    at = now(),
    digest = hash(payload);
  store(dir + "/links.json", JSON.stringify(links));
  store(dir + "/members.jsonl", payload);
  store(
    dir + "/manifest.json",
    JSON.stringify({
      source: label,
      modern,
      captured_at: at,
      sha256: digest,
      members: members.length,
      slots: links.length,
    }),
  );
  const exportId = Number(
    sql(
      "START TRANSACTION;" +
        insert("source_exports", "source_label captured_at manifest_sha", [
          [label, at, digest],
        ]) +
        "SET @e=LAST_INSERT_ID();" +
        insert(
          "source_export_members",
          "export_id source_member_id profile",
          members,
          "@e,",
        ) +
        insert(
          "source_export_images",
          "export_id source_member_id kind position_no source_url",
          links,
          "@e,",
        ) +
        "COMMIT;SELECT @e;",
    ),
  );
  return { dir, exportId, urls: links.map((l) => l[3]) };
}
export async function partner() {
  if (process.argv.includes("--rehearse") && !opt("--from-dump"))
    throw Error("演练需要 --from-dump");
  const folder =
      homedir() + "/.local/share/snh48-member-audit/partner/" + tag(),
    dump = folder + "/original.sql",
    from = opt("--from-dump"),
    db = opt("--database");
  fs.mkdirSync(folder, { recursive: true, mode: 448 });
  if (from) {
    fs.copyFileSync(from, dump, fs.constants.COPYFILE_EXCL);
    if (hash(fs.readFileSync(from)) !== hash(fs.readFileSync(dump)))
      throw Error("校验失败");
  } else {
    const prompt = !fs.existsSync(cfg + "unattended");
    if (!db || !/^\w+$/.test(db) || (prompt && !process.stdin.isTTY))
      throw Error("检查源库和交互密码配置");
    const fd = fs.openSync(folder + "/partial.sql", "wx", 384);
    try {
      run(
        "mysqldump",
        [
          "--defaults-file=" + secure(cfg + "source.cnf"),
          "--protocol=TCP",
          "--ssl-mode=REQUIRED",
          ...(prompt ? ["--password"] : []),
          "--single-transaction",
          "--quick",
          "--skip-lock-tables",
          "--no-tablespaces",
          "--set-gtid-purged=OFF",
          "--column-statistics=0",
          "--routines",
          "--events",
          "--triggers",
          "--hex-blob",
          "--default-character-set=utf8mb4",
          db,
        ],
        "",
        process.env,
        ["inherit", fd, "inherit"],
      );
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(folder + "/partial.sql", dump);
  }
  fs.chmodSync(dump, 256);
  const bytes = fs.readFileSync(dump),
    meta: Record<string, unknown> = {
      source: from ? "offline" : db,
      captured_at: now(),
      sha256: hash(bytes),
    };
  function save(status: string) {
    store(
      folder + "/manifest.json",
      JSON.stringify({ ...meta, status }, null, 2),
    );
  }
  save("backup");
  const subset = check(bytes.toString());
  // A server may provision an account restricted to gallerytmp* schemas.
  const sandbox = cfg + "restore-sandbox.cnf",
    isolated = fs.existsSync(sandbox),
    admin = isolated ? sandbox : cfg + "restore-admin.cnf",
    login = fs.existsSync(admin)
      ? ["--defaults-file=" + secure(admin)]
      : ["--no-defaults", "-uroot"];
  const local = (s: string) => run("mysql", [...login, ...socket], s);
  const id = randomBytes(10).toString("hex"),
    raw = (isolated ? "gallerytmp" : "auditraw") + id,
    user = "archive" + id,
    pass = randomBytes(32).toString("hex"),
    account = "'" + user + "'@'localhost'";
  const tmp = fs.mkdtempSync(tmpdir() + "/audit-"),
    config = isolated ? sandbox : tmp + "/client.cnf";

  const query = reader(config, raw);
  let exportData;
  if (!isolated) local("CREATE USER " + account + " IDENTIFIED BY '" + pass + "'");
  try {
    if (!isolated) store(config, "[client]\nuser=" + user + "\npassword=" + pass + "\n");
    local(
      "CREATE DATABASE " +
        raw +
        " CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    );
    try {
      if (!isolated) local(
        "GRANT CREATE,INSERT,SELECT,REFERENCES ON " + raw + ".* TO " + account,
      );
      run(
        "mysql",
        [
          "--defaults-file=" + config,
          ...socket,
          "--binary-mode",
          "--local-infile=0",
          raw,
        ],
        subset,
      );
      const parsed = extract(query);
      meta.layout = parsed.modern ? "members+links" : "members";
      meta.members = parsed.members.length;
      meta.slots = parsed.links.length;
      console.log(meta.layout, "成员", meta.members, "照片链接", meta.slots);
      if (from && process.argv.includes("--rehearse")) {
        save("rehearsed");
        return;
      }
      exportData = publish(parsed, from ? "partner-offline" : "partner");
      meta.member_export = exportData.dir;
      save("exported");
    } finally {
      local("DROP DATABASE " + raw);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true });
    if (!isolated) local("DROP USER " + account);
  }
  if (process.argv.includes("--images"))
    await capture(exportData.dir, exportData.urls, exportData.exportId);
  save("complete");
  console.log(folder);
}
