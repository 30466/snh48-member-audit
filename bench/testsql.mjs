import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { cases as queries } from "./cases.mjs";
const ports = [18827, 18828];
async function get(port, q) {
  const r = await fetch("http://127.0.0.1:" + port + "/api/gallery?" + q);
  assert.equal(r.status, 200);
  return r.json();
}
for (const q of queries) {
  const [a, b] = await Promise.all(ports.map((p) => get(p, q)));
  try {
    assert.deepEqual(a, b);
  } catch (e) {
    console.log(q, e.message.slice(0, 550));
    process.exit(1);
  }
}
console.log("matched", queries.length);
for (const port of ports) {
  const pid = execFileSync("lsof", ["-tiTCP:" + port, "-sTCP:LISTEN"])
    .toString()
    .trim();
  const rss = () =>
    +execFileSync("ps", ["-o", "rss=", "-p", pid]).toString() / 1024;
  console.log(port, "warm", rss());
  for (const concurrency of [1, 8]) {
    let i = 0;
    const times = [];
    const begin = performance.now();
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (i < 128) {
          const start = performance.now();
          await get(port, queries[i++ % queries.length]);
          times.push(performance.now() - start);
        }
      }),
    );
    console.log({
      concurrency,
      rps: 128000 / (performance.now() - begin),
      p95: times.sort((a, b) => a - b)[121],
      rss: rss(),
    });
  }
}
