import { sqlite } from "./sqlite.ts";
import { serve } from "@hono/node-server";
import { createApp } from "../server.ts";
const server = serve(
  {
    fetch: createApp(
      ".",
      ".",
      process.env.ENGINE === "json" ? undefined : sqlite(),
    ).fetch,
    hostname: "127.0.0.1",
    port: Number(process.env.PORT),
  },
  () => process.send!("ready"),
);
process.on("message", () => process.send!(process.memoryUsage()));
process.on("disconnect", () => server.close(() => process.exit()));
