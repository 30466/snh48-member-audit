import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { cases } from "./cases.mjs";
const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_PATH || "playwright-core",
);
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-precise-memory-info"],
});
const origin = "http://127.0.0.1:";
try {
  if (!process.env.TIMING) {
    const p = await browser.newPage();
    await p.goto(origin + 18831);
    await p.evaluate(() => {
      window.w = new Worker("/lookup.js", { type: "module" });
    });
    for (const query of cases) {
      const out = await p.evaluate(
        (query) =>
          new Promise((resolve) => {
            w.onmessage = (e) => resolve(e.data.result);
            w.postMessage({ id: 1, query });
          }),
        query,
      );
      const [ref, go] = await Promise.all(
        [18827, 18828].map((port) =>
          fetch(origin + port + "/api/gallery?" + query).then((r) => r.json()),
        ),
      );
      assert.deepEqual(JSON.parse(JSON.stringify(out)), ref, query);
      assert.deepEqual(go, ref, query);
    }
    console.log("matched", cases.length);
    await p.close();
  }
  if (process.env.TIMING)
    for (const port of [18831, 18832, 18832, 18831, 18831, 18832]) {
      const p = await browser.newPage({
        viewport: { width: 390, height: 850 },
        isMobile: true,
        hasTouch: true,
      });
      const session = await p.context().newCDPSession(p);
      await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await p.route(/^https:/, (r) => r.abort());
      await p.addInitScript(() => {
        window.long = [];
        new PerformanceObserver((l) =>
          long.push(...l.getEntries().map((e) => e.duration)),
        ).observe({ type: "longtask" });
      });
      await p.goto(origin + port);
      const timing = await p.evaluate(async () => {
        const wait = (selector) =>
          new Promise((resolve, reject) => {
            const limit = performance.now() + 8000;
            function step() {
              if (selector()) return resolve(Math.round(performance.now()));
              if (performance.now() > limit)
                return reject(
                  Error(document.querySelector("#summary")?.textContent),
                );
              requestAnimationFrame(step);
            }
            step();
          });
        const home = await wait(() => document.querySelector("#cards a"));
        const t = performance.now();
        document.querySelectorAll("nav button")[1].click();
        const square = await wait(() => document.querySelector("#square a"));
        const filter = [];
        for (const year of [
          "2023",
          "2024",
          "2023",
          "2024",
          "2022",
          "2025",
          "2022",
          "2025",
          "2024",
          "2024",
        ]) {
          const prev = document.querySelector("#summary").textContent;
          const at = performance.now();
          Array.from(document.querySelectorAll(".choices button"))
            .find((x) => x.textContent.trim() === year)
            .click();
          filter.push(
            Math.round(
              (await wait(
                () => document.querySelector("#summary").textContent !== prev,
              )) - at,
            ),
          );
        }
        return { home, square: Math.round(square - t), filter, long };
      });
      await session.send("HeapProfiler.collectGarbage");
      const heap = await session.send("Runtime.getHeapUsage");
      const mem = [Math.round(heap.usedSize / 1024)];
      const targets = await session.send("Target.getTargets");
      for (const target of targets.targetInfos.filter(
        (t) => t.type === "worker" && t.url.endsWith("/lookup.js"),
      )) {
        const { sessionId } = await session.send("Target.attachToTarget", {
          targetId: target.targetId,
        });
        const send = (method, id) =>
          new Promise((resolve) => {
            const listener = (e) => {
              let msg = JSON.parse(e.message);
              if (msg.id === id) {
                session.off("Target.receivedMessageFromTarget", listener);
                resolve(msg.result);
              }
            };
            session.on("Target.receivedMessageFromTarget", listener);
            session.send("Target.sendMessageToTarget", {
              sessionId,
              message: JSON.stringify({ method, id }),
            });
          });
        await send("HeapProfiler.collectGarbage", 1);
        mem.push(
          Math.round((await send("Runtime.getHeapUsage", 2)).usedSize / 1024),
        );
      }
      console.log(port, JSON.stringify({ ...timing, heapKiB: mem }));
      await p.close();
    }
} finally {
  await browser.close();
}
