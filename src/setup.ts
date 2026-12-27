import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { run, socket, cfg, validate } from "./db.ts";
const admin = (s: string) =>
  run("mysql", ["--no-defaults", "-uroot", ...socket], s);
if (
  admin(
    "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='snh48_photos';SELECT COUNT(*) FROM mysql.user WHERE user IN ('snh48_photos_ddl','snh48_photos_writer','snh48_photos_reader')",
  ) !== "0\n0" ||
  fs.existsSync(cfg)
)
  throw Error("已有库、账号或配置，停止");
fs.mkdirSync(cfg, { mode: 448, recursive: true });
let ddl =
  "CREATE DATABASE snh48_photos CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;";
for (const name of ["writer", "reader", "ddl"]) {
  const pass = randomBytes(32).toString("hex"),
    user = "snh48_photos_" + name;
  fs.writeFileSync(
    cfg + (name === "ddl" ? "ddl.secret" : name + ".cnf"),
    name === "ddl"
      ? pass
      : "[client]\nuser=" + user + "\npassword=" + pass + "\n",
    { mode: 384, flag: "wx" },
  );
  ddl += "CREATE USER '" + user + "'@'localhost' IDENTIFIED BY '" + pass + "';";
}
admin(
  ddl + "GRANT ALL ON `snh48\\_photos`.* TO 'snh48_photos_ddl'@'localhost';",
);
validate("migrate");
for (const t of admin("SHOW FULL TABLES FROM snh48_photos").split("\n")) {
  const [name, type] = t.split("\t");
  if (name === "flyway_schema_history" || !/^\w+$/.test(name)) continue;
  admin(
    "GRANT " +
      (type === "VIEW" ? "SELECT" : "SELECT,INSERT") +
      " ON snh48_photos." +
      name +
      " TO 'snh48_photos_writer'@'localhost'",
  );
}
admin(
  "GRANT SELECT ON snh48_photos.current_member_photos TO 'snh48_photos_reader'@'localhost'",
);
