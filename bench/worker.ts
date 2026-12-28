import { bounded } from "./bounded.ts";
import { sqlite } from "./sqlite.ts";
import { serve } from "@hono/node-server";
import { createApp } from "../server.ts";
const store =
  process.env.ENGINE === "mysql"
    ? await (await import("./mysql.ts")).mysql()
    : process.env.ENGINE === "json"
      ? undefined
      : sqlite();
if (store && ["hybrid", "hybrid-lean"].includes(process.env.ENGINE || ""))
  store.query = bounded(store.query);
const server = serve(
  {
    fetch: createApp(".", ".", store).fetch,
    hostname: "127.0.0.1",
    port: Number(process.env.PORT),
  },
  () => process.send!("ready"),
);
process.on("message", () => process.send!(process.memoryUsage()));
process.on("disconnect", () => server.close(() => process.exit()));
