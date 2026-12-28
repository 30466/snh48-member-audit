import { createConnection } from "mysql2/promise";
import { config } from "./mysql.ts";
import { schema, indices, rows, type Row } from "./prepare.ts";
const db = await createConnection(config);
try {
  await db.query("CREATE DATABASE gallery_lab CHARACTER SET utf8mb4");
  await db.query("USE gallery_lab");
  for (const [name, sql] of Object.entries(schema))
    await db.query("CREATE TABLE " + name + "(" + sql + ")");
  let current = "",
    batch: Row[] = [];
  async function flush() {
    if (batch.length)
      await db.query("INSERT INTO " + current + " VALUES ?", [batch]);
    batch = [];
  }
  for (const [table, row] of rows()) {
    if (table !== current || batch.length >= 100) await flush();
    current = table;
    batch.push(row);
  }
  await flush();
  for (const [i, cols] of indices.entries())
    await db.query("CREATE INDEX idx" + i + " ON facts(" + cols + ")");
} finally {
  await db.end();
}
