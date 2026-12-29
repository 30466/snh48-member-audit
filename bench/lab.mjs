// Loopback-only transport for the two production bundles. Both receive gzip.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const cached = new Map();
for (const [port, staticUI] of [
  [18831, true],
  [18832, false],
]) {
  let until = 0;
  createServer(async (req, res) => {
    try {
      const path = req.url.split("?")[0];
      let body,
        mime = "application/json";
      if (path === "/api/gallery" && !staticUI) {
        const r = await fetch("http://127.0.0.1:18828" + req.url);
        if (!r.ok) throw Error();
        body = gzipSync(Buffer.from(await r.arrayBuffer()));
      } else {
        let file;
        if (/^\/(web\.js|web\.css|lookup\.js)$/.test(path)) {
          file = (staticUI ? "dist" : "local/baseui") + path;
          mime = path.endsWith("css") ? "text/css" : "text/javascript";
        } else if (
          staticUI &&
          /^\/data\/(home|[a-f0-9]{16}\/(index|\d+|member\/[FO]?\d+))\.json$/.test(
            path,
          )
        ) {
          file = "local/public-test" + path;
        } else if (/^\/(about|member\/[FO]?\d+)?$/.test(path)) {
          file = "gallery.html";
          mime = "text/html";
        } else throw Error();
        if (!cached.has(file)) cached.set(file, gzipSync(readFileSync(file)));
        body = cached.get(file);
      }
      if (process.env.TIMING) {
        const now = Date.now();
        until = Math.max(until, now + 80) + body.length / 500;
        console.log(port, path, body.length);
        await new Promise((resolve) => setTimeout(resolve, until - now));
      }
      res.writeHead(200, {
        "content-type": mime,
        "content-encoding": "gzip",
        "content-length": body.length,
        "cache-control": "no-store",
      });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  }).listen(port, "127.0.0.1");
}
