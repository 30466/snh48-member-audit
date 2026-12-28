import { staticPath } from "./static.ts";
// Run only on an isolated Linux host. Input is the private *catalog*, never images.
import {
  spawn,
  fork,
  execFileSync,
  type ChildProcess,
} from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import {
  readFileSync as read,
  writeFileSync as write,
  existsSync,
  mkdirSync,
  copyFileSync,
} from "node:fs";
import { get, Agent } from "node:http";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const modes = [
  "json",
  "sqlite",
  "static",
  "hybrid",
  "mysql",
  "hybrid-lean",
  "hybrid-raw",
];
const mode = process.argv[2],
  index = modes.indexOf(mode);
assert(index >= 0);
const port = 19500 + index * 2,
  dir = resolve("run-" + mode);
mkdirSync(dir, { recursive: true });
const ticks = Number(execFileSync("getconf", ["CLK_TCK"]));
const agent = new Agent({ keepAlive: true, maxSockets: 8 });
const fixed = [
  "mode=live&page=1",
  "mode=live&page=3",
  "mode=square&page=1",
  "mode=square&page=27",
  "mode=live&id=1000",
  "mode=live&id=1028",
];
const dynamic = [
  "mode=live&q=张",
  "mode=live&group=GNZ48&team=G",
  "mode=square&era=2023&brand=GNZ48&unit=Team G&type=公式照",
  "mode=square&source=粉丝站&era=2024|2025&page=2",
];
const varied = Array.from(
  { length: 120 },
  (_, i) =>
    "mode=square&era=" +
    (2015 + (i % 12)) +
    "&page=" +
    (1 + Math.floor(i / 12)),
);
const mixed = [...fixed, ...dynamic];
const staticOnly = mode === "static";
function path(q: string) {
  const p = new URLSearchParams(q);
  if (mode === "static" || mode.startsWith("hybrid")) {
    const file = staticPath(p);
    if (file) return file;
  }
  return "/api/gallery?" + p;
}
function request(q: string) {
  return new Promise<Buffer>((ok, fail) => {
    get({ hostname: "127.0.0.1", port, path: path(q), agent }, (res) => {
      const chunks: Buffer[] = [];
      res
        .on("error", fail)
        .on("data", (chunk) => chunks.push(chunk))
        .on("end", () =>
          res.statusCode === 200
            ? ok(Buffer.concat(chunks))
            : fail(Error(String(res.statusCode) + " " + q)),
        );
    }).on("error", fail);
  });
}
let node: ChildProcess | undefined;
let nginx: ChildProcess | undefined;
const conf = dir + "/nginx.conf";
write(
  conf,
  `daemon off; worker_processes 1; pid ${dir}/pid;
error_log stderr error;
events {worker_connections 128;}
http {
 access_log off; client_body_temp_path ${dir}/body; proxy_temp_path ${dir}/proxy;
 fastcgi_temp_path ${dir}/fcgi; uwsgi_temp_path ${dir}/uwsgi; scgi_temp_path ${dir}/scgi;
 server {listen 127.0.0.1:${port}; location /data/ { root ${process.cwd()}; }
 location /api/ {proxy_pass http://127.0.0.1:${port + 1};}
 location / {return 404;}
 }
}`,
);
function stats(pid: number) {
  const file = "/proc/" + pid + "/";
  const fields = read(file + "stat", "utf8").split(" ");
  const sm = read(file + "smaps_rollup", "utf8");
  const kb = (key: string) =>
    Number(sm.match(new RegExp("^" + key + ": +([0-9]+)", "m"))![1]);
  return {
    rss: kb("Rss") / 1024,
    pss: kb("Pss") / 1024,
    cpu: (Number(fields[13]) + Number(fields[14])) / ticks,
  };
}
const round = (n: number) => Math.round(n * 100) / 100;
const rows: any[] = [];
function snapshot() {
  const pid = nginx!.pid!;
  const children = read("/proc/" + pid + "/task/" + pid + "/children", "utf8")
    .trim()
    .split(/ +/)
    .filter(Boolean)
    .map(Number);
  assert(children.length === 1);
  const usage = [stats(pid), ...children.map(stats)];
  const app = node ? stats(node.pid!) : null;
  const db = mode === "mysql" ? stats(Number(read("mysql.pid", "utf8"))) : null;
  const all = [...usage, app, db];
  const sum = (key: "cpu" | "rss" | "pss") =>
    all.reduce((n, s) => n + (s?.[key] || 0), 0);
  return { sum, app, db, nginx: usage.reduce((n, p) => n + p.pss, 0) };
}
async function record(
  phase: string,
  start: number,
  lat: number[] = [],
  cpu = 0,
) {
  const sec = (performance.now() - start) / 1000;
  const { app, sum, db, nginx } = snapshot();
  let heap: Record<string, number> = {};
  if (node) {
    const answer = once(node, "message");
    node.send("mem");
    const [m] = await answer;
    for (const k of ["heapUsed", "heapTotal", "external", "arrayBuffers"])
      heap[k] = round(m[k] / 1048576);
  }
  lat.sort((a, b) => a - b);
  const p = (k: number) => round(lat[Math.ceil(lat.length * k) - 1] || 0);
  const row = {
    phase,
    n: lat.length,
    ms: round(sec * 1000),
    p50: p(0.5),
    p95: p(0.95),
    rps: round(lat.length / sec),
    cpu: round(((sum("cpu") - cpu) * 100) / sec),
    rss: round(app?.rss || 0),
    pss: round(app?.pss || 0),
    ...heap,
    nginx: round(nginx),
    db: round(db?.pss || 0),
    totalRSS: round(sum("rss")),
    totalPSS: round(sum("pss")),
  };
  rows.push(row);
  write(mode + ".json", JSON.stringify(rows, null, 2));
  console.log(mode, phase, row.rss, row.totalPSS, row.p95, row.rps);
}
async function load(
  phase: string,
  qs: string[],
  n: number,
  c: number,
  pace = 0,
) {
  const cpu = snapshot().sum("cpu"),
    start = performance.now(),
    lat: number[] = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: c }, async () => {
      while (i < n) {
        const q = qs[i++ % qs.length],
          t = performance.now();
        await request(q);
        lat.push(performance.now() - t);
        if (pace) await sleep(pace);
      }
    }),
  );
  await record(phase, start, lat, cpu);
}
try {
  if (!staticOnly) copyFileSync(process.execPath, dir + "/runtime");
  copyFileSync(process.env.BENCH_NGINX!, dir + "/proxy-bin");
  const t = performance.now();
  if (!staticOnly) {
    node = fork("./worker.mjs", [], {
      execPath: dir + "/runtime",
      execArgv: mode === "hybrid-lean" ? ["--optimize-for-size"] : [],
      env: { ...process.env, PORT: String(port + 1), ENGINE: mode },
    });
    await Promise.race([
      once(node, "message"),
      once(node, "exit").then(() => {
        throw Error("worker exited");
      }),
    ]);
  }
  nginx = spawn(dir + "/proxy-bin", ["-p", dir, "-c", conf], {
    stdio: "inherit",
  });
  for (let i = 0; i < 100; i++) {
    if (
      existsSync("/proc/" + nginx.pid + "/task/" + nginx.pid + "/children") &&
      read(
        "/proc/" + nginx.pid + "/task/" + nginx.pid + "/children",
        "utf8",
      ).trim()
    )
      break;
    await sleep(10);
  }
  await record("cold", t);
  await load("first", fixed, 1, 1);
  await load("normal", staticOnly ? fixed : mixed, 60, 1, 100);
  const checks: Record<string, string> = {};
  for (const q of staticOnly ? fixed : mixed) {
    const data = JSON.parse((await request(q)).toString());
    assert(data.total > 0 && data.items.length > 0, q);
    const canonical = (v: any): any =>
      Array.isArray(v)
        ? v.map(canonical)
        : v && typeof v === "object"
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map((k) => [k, canonical(v[k])]),
            )
          : v;
    checks[q] = createHash("sha256")
      .update(JSON.stringify(canonical(data)))
      .digest("hex");
    if (mode !== "json")
      assert.equal(checks[q], JSON.parse(read("reference.json", "utf8"))[q], q);
  }
  if (mode === "json") write("reference.json", JSON.stringify(checks));
  await load("fixed", fixed, 240, 1);
  if (!staticOnly) await load("mixed", mixed, 200, 1);
  await load("fixed8", fixed, 480, 8);
  if (!staticOnly) await load("mixed8", mixed, 400, 8);
  if (!staticOnly) {
    await load("varied8", varied, 120, 8);
    const signatures = [];
    for (const q of varied) {
      const value = JSON.parse((await request(q)).toString());
      signatures.push(
        createHash("sha256")
          .update(
            JSON.stringify([
              value.total,
              value.page,
              value.items.map((m: any) => [m.id, m.photo.url, m.photo.year]),
            ]),
          )
          .digest("hex"),
      );
    }
    if (mode === "json") write("varied.json", JSON.stringify(signatures));
    else assert.deepEqual(signatures, JSON.parse(read("varied.json", "utf8")));
  }
  agent.destroy();
  console.log("idle-start");
  const cpu = snapshot().sum("cpu"),
    start = performance.now();
  await sleep(Number(process.env.IDLE || 180) * 1000);
  await record("idle", start, [], cpu);
} finally {
  nginx?.kill("SIGQUIT");
  node?.kill();
  agent.destroy();
}
