import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_PATH || "playwright-core",
);
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const port of [18831, 18832, 18832, 18831, 18831, 18832]) {
    const p = await browser.newPage({
      viewport: { width: 390, height: 850 },
      isMobile: true,
      hasTouch: true,
    });
    const session = await p.context().newCDPSession(p);
    await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await p.route(/^https:/, (r) => r.abort());
    await p.goto("http://127.0.0.1:" + port + "/member/1028");
    await p.waitForSelector("#detail h1");
    console.log(
      port,
      await p.evaluate(() => ({
        time: Math.round(performance.now()),
        cards: document.querySelectorAll("#detail .card").length,
      })),
    );
    await p.close();
  }
} finally {
  await browser.close();
}
