import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
export const cfg = homedir() + "/.config/snh48-member-audit/",
  socket = [
    "--protocol=SOCKET",
    "--host=localhost",
    "--socket=" + (process.env.PHOTO_MYSQL_SOCKET || "/tmp/mysql.sock"),
    "-BN",
    "--raw",
    "--default-character-set=utf8mb4",
  ];
export const hash = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");
export const now = () =>
  new Date().toISOString().slice(0, 23).replace("T", " ");
export function store(file: string, data: Buffer | string) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 448 });
  const tmp = file + randomUUID();
  fs.writeFileSync(tmp, data, { mode: 384 });
  fs.renameSync(tmp, file);
}
export function secure(file: string) {
  if (fs.statSync(file).mode & 63) throw Error("配置文件需要 600");
  return file;
}
export function run(
  cmd: string,
  args: string[],
  input = "",
  env = process.env,
  stdio?: any,
) {
  const r = spawnSync(cmd, args, {
    input: stdio ? undefined : input,
    encoding: "utf8",
    env,
    stdio,
    maxBuffer: 128 * 1024 * 1024,
  });
  if (r.status !== 0)
    throw Error(
      cmd +
        " 执行失败 " +
        (r.stderr?.match(/ERROR \d+/)?.[0] || r.error?.message || ""),
    );
  return r.stdout?.trim() || "";
}
function galleryDatabase() {
  const file = cfg + "gallery.database";
  if (!fs.existsSync(file)) return "snh48_photos";
  const name = fs.readFileSync(secure(file), "utf8").trim();
  if (!/^[a-zA-Z0-9_]{1,64}$/.test(name)) throw Error("图库数据库名称无效");
  return name;
}
export const sql = (s: string) =>
  run(
    "mysql",
    [
      "--defaults-file=" + secure(cfg + "writer.cnf"),
      ...socket,
      galleryDatabase(),
    ],
    "SET time_zone='+00:00';" + s,
  );
export function read(query: string): any[][] {
  return sql(query)
    .split("\n")
    .filter(Boolean)
    .map((x) => JSON.parse(x));
}
export const lit = (x: unknown) =>
  x == null
    ? "NULL"
    : typeof x === "number" && Number.isSafeInteger(x)
      ? String(x)
      : "CONVERT(X'" +
        Buffer.from(String(x)).toString("hex") +
        "' USING utf8mb4)";
export function insert(
  table: string,
  cols: string,
  rows: unknown[][],
  prefix = "",
) {
  let out = "";
  for (let i = 0; i < rows.length; i += 100)
    out +=
      "INSERT INTO " +
      table +
      "(" +
      cols.replaceAll(" ", ",") +
      ") VALUES " +
      rows
        .slice(i, i + 100)
        .map((row) => "(" + prefix + row.map(lit).join(",") + ")")
        .join(",") +
      ";\n";
  return out;
}
export function fly(
  name: string,
  user: string,
  password: string,
  locations: string,
  actions: string[],
  port = 3306,
) {
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !k.startsWith("FLYWAY_")),
    ),
    FLYWAY_USER: user,
    FLYWAY_PASSWORD: password,
  };
  for (const action of actions)
    run(
      "flyway",
      [
        "-url=jdbc:mariadb://127.0.0.1:" + port + "/" + name,
        "-schemas=" + name,
        "-createSchemas=false",
        "-cleanDisabled=true",
        "-baselineVersion=0",
        "-locations=" + locations,
        action,
      ],
      "",
      env,
      "inherit",
    );
}
export function validate(action = "validate") {
  if (!["validate", "migrate", "info"].includes(action))
    throw Error("未知操作");
  fly(
    galleryDatabase(),
    "snh48_photos_ddl",
    fs.readFileSync(secure(cfg + "ddl.secret"), "utf8").trim(),
    "filesystem:" + path.resolve("db/migration"),
    [action],
  );
}
