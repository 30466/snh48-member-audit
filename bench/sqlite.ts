import { DatabaseSync } from "node:sqlite";
import { reader } from "./query.ts";
export function sqlite() {
  const db = new DatabaseSync("gallery.sqlite", { readOnly: true });
  db.exec("PRAGMA cache_size=-1024; PRAGMA query_only=ON");
  const fixed = db.prepare("SELECT body FROM snapshots WHERE slug=?");
  const path = db.prepare("SELECT location FROM assets WHERE digest=?");
  return {
    query: reader(async (sql, params = []) =>
      (params.length ? fixed : db.prepare(sql)).all(...params),
    ),
    path: async (key: string) => path.get(key)?.location as string | undefined,
  };
}
