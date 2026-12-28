// Optional client-side companion for public links only. No website account or database.
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { address, base, get, imageExtension } from "./photos.ts";
import { fanURL } from "./history.ts";

export function albumUrls(text: string) {
  const urls = [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  if (!urls.length) throw Error("链接清单为空");
  for (const url of urls) {
    const valid = url.startsWith(base)
      ? fanURL(url.slice(base.length))
      : address(url);
    if (!valid || url !== valid)
      throw Error(
        "请使用相册导出的 HTTPS 原图清单，不能包含本站存档、未知地址或额外参数",
      );
  }
  return urls;
}
async function run() {
  if (!process.argv[2]) throw Error("请传入从相册保存的 .txt 链接清单");
  const input = resolve(process.argv[2]);
  const urls = albumUrls(readFileSync(input, "utf8"));
  const dir = mkdtempSync(input.replace(/\.txt$/i, "") + "-照片-");
  const missed: string[] = [];
  for (const [i, url] of urls.entries()) {
    if (i) await wait(450);
    try {
      const { r, data } = await get(url);
      const ext = r.ok && (await imageExtension(data));
      if (!ext) throw Error("未收到图片");
      writeFileSync(
        join(dir, String(i + 1).padStart(3, "0") + "." + ext),
        data,
        { flag: "wx", mode: 0o600 },
      );
      console.log("已保存", i + 1, "/", urls.length);
    } catch (error) {
      missed.push(url);
      if (
        String(error).includes("暂停 HTTP") ||
        (error as NodeJS.ErrnoException).code === "ENOSPC"
      ) {
        missed.push(...urls.slice(i + 1));
        console.warn("下载暂停", String(error));
        break;
      }
    }
  }
  if (missed.length) {
    writeFileSync(join(dir, "未下载.txt"), missed.join("\n") + "\n", {
      mode: 0o600,
    });
    process.exitCode = 1;
  }
  console.log(
    "已保存",
    urls.length - missed.length,
    "张，未下载",
    missed.length,
    "张",
    dir,
  );
}
if (import.meta.main) await run();
