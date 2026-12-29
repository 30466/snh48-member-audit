import { DatabaseSync } from "node:sqlite";
import { renameSync } from "node:fs";
import { pack } from "./pack.ts";
const { members, details, ...meta } = pack();
const target = "local/gallery-bench.sqlite",
  file = target + "." + process.pid;
const db = new DatabaseSync(file);
const columns = meta.keys.map((_, i) => "f" + i);
db.exec(`BEGIN;
CREATE TABLE metadata(body TEXT);
CREATE TABLE members(mid INTEGER PRIMARY KEY, public_id TEXT, search TEXT, archived INTEGER, codes BLOB,${columns.map((c) => c + " TEXT").join(",")});
CREATE UNIQUE INDEX by_id ON members(public_id);
CREATE INDEX by_group ON members(f0);
CREATE TABLE details(pid INTEGER PRIMARY KEY,body TEXT);`);
db.prepare("INSERT INTO metadata VALUES(?)").run(
  JSON.stringify({
    ...meta,
    members: members.map(({ id, name, values, first, codes }) => ({
      id,
      name,
      values,
      first,
      visible: codes.length > 0,
      archived: codes.some((c) => c < 0),
    })),
  }),
);
const row = db.prepare(
  "INSERT INTO members VALUES(" +
    Array(columns.length + 5)
      .fill("?")
      .join(",") +
    ")",
);
members.forEach((m, i) => {
  const buf = Buffer.alloc(4 * m.codes.length);
  m.codes.forEach((c, j) => buf.writeInt32LE(c, j * 4));
  row.run(
    i,
    String(m.id),
    m.search,
    Number(m.codes.some((c) => c < 0)),
    buf,
    ...m.values,
  );
});
const insert = db.prepare("INSERT INTO details VALUES(?,?)");
details.forEach((d, i) => insert.run(i, JSON.stringify(d)));
db.exec("COMMIT");
db.close();
renameSync(file, target);
