import { capture } from "./history.ts";
import { unionCatalog } from "./union.ts";
import { checkpoint } from "./checkpoint.ts";
import { profiles } from "./profiles.ts";
import { roster } from "./photos.ts";
import { report } from "./compare.ts";
import fs from "node:fs";
import { homedir } from "node:os";
import { store, sql, insert, validate } from "./db.ts";
import { archive, partner } from "./partner.ts";
import { fans } from "./fans.ts";
import { official, opt } from "./photos.ts";
import { apply, build } from "./identity.ts";
import { recheck, seed } from "./library.ts";
process.umask(0o077);
const job = process.argv[2];
async function main() {
  switch (job) {
    case "retired":
      return (await import("./history.ts")).retired();
    case "profiles":
      return profiles(await roster());
    case "checkpoint":
      if (!process.argv.includes("--confirmed"))
        throw Error("需确认本轮已核对");
      return checkpoint(build());
    case "compare":
      return report();
    case "validate":
    case "info":
    case "migrate":
      return validate(job);
    case "official":
      await official();
      break;
    case "fans":
      return fans();
    case "partner":
      return partner();
    case "source": {
      const { dir, urls, exportId } = archive(
        opt("--config") || homedir() + "/.config/cp-atlas/local.cnf",
        opt("--database") || "cp_local",
        opt("--label") || "cp_local",
      );
      if (process.argv.includes("--images")) await capture(dir, urls, exportId);
      break;
    }
    case "seed":
      return seed(process.argv[3] || "local/original");
    case "mapping":
      console.log("待复核", build().pending?.length);
      break;
    case "import":
      apply(build(), JSON.parse(fs.readFileSync(process.argv[3], "utf8")));
      break;
    case "select": {
      const id = process.argv[3],
        reason = process.argv[4];
      if (!reason || !(id === "original" || /^\d+$/.test(id)))
        throw Error("需要批次和切换原因");
      sql(
        insert("photo_releases", "batch_id reason", [
          [id === "original" ? null : Number(id), reason],
        ]),
      );
      break;
    }
    case "update":
    case "catalog": {
      if (job === "update") {
        const b = await official();
        if (!b) throw Error("不能发布部分批次");
        await recheck(b);
      }
      const people = await unionCatalog();
      const photos = people.flatMap((m) => m.photos);
      if (!photos.length) throw Error("空目录");
      const previous = fs.existsSync("local/catalog.json")
        ? JSON.parse(fs.readFileSync("local/catalog.json", "utf8")).flatMap(
            (m: any) => m.photos,
          )
        : [];
      const hashes = new Set(previous.map((p: any) => p.sha));
      console.log(
        "成员",
        people.length,
        "照片",
        photos.length,
        "新增文件",
        new Set(photos.filter((p) => !hashes.has(p.sha)).map((p) => p.sha))
          .size,
        "存档",
        photos.filter((p) => !p.url).length,
      );
      if (
        process.argv.includes("--weekly") &&
        photos.length < previous.length * 0.8
      )
        throw Error("数量骤降，保留上一版，请复核");
      store("local/catalog.json", JSON.stringify(people));
      break;
    }
    default:
      throw Error("未知任务");
  }
}
if (!/^[a-z]+$/.test(job)) throw Error("任务名无效");
fs.mkdirSync("local", { recursive: true });
const lock = "local/" + (job === "update" ? "official" : job) + ".pid";
if (fs.existsSync(lock)) {
  const pid = Number(fs.readFileSync(lock, "utf8"));
  try {
    process.kill(pid, 0);
    throw Error("任务运行中");
  } catch (e: any) {
    if (e.code !== "ESRCH") throw e;
  }
  fs.unlinkSync(lock);
}
fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
try {
  await main();
} finally {
  fs.unlinkSync(lock);
}
