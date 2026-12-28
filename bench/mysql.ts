import { resolve } from "node:path";
import { reader } from "./query.ts";
import { createPool, type RowDataPacket } from "mysql2/promise";
export const config = {
  socketPath: resolve("lab.sock"),
  user: "root",
  connectionLimit: 2,
  charset: "utf8mb4",
};
export function mysql() {
  const db = createPool({ ...config, database: "gallery_lab" });
  return {
    query: reader(
      async (sql, params = []) =>
        (await db.query<RowDataPacket[]>(sql, params))[0],
    ),
    path: async (key: string) =>
      (
        await db.execute<RowDataPacket[]>(
          "SELECT location FROM assets WHERE digest=?",
          [key],
        )
      )[0][0]?.location as string | undefined,
  };
}
