import { DatabaseSync } from "node:sqlite";
import { schema, indices, rows } from "./prepare.ts";
import { renameSync } from "node:fs";
const tmp = "gallery-" + process.pid + ".sqlite";
const db = new DatabaseSync(tmp);
db.exec("BEGIN");
const inserts = new Map();
for (const [name, sql] of Object.entries(schema)) {
  db.exec("CREATE TABLE " + name + "(" + sql + ")");
}
for (const [table, row] of rows()) {
  if (!inserts.has(table))
    inserts.set(
      table,
      db.prepare(
        "INSERT INTO " +
          table +
          " VALUES(" +
          row.map(() => "?").join(",") +
          ")",
      ),
    );
  inserts.get(table).run(...row);
}
indices.forEach((cols, i) =>
  db.exec("CREATE INDEX idx" + i + " ON facts(" + cols + ")"),
);
db.exec("COMMIT; ANALYZE");
if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok")
  throw Error("bad snapshot");
db.close();
renameSync(tmp, "gallery.sqlite");
