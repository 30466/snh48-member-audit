import {unionCatalog} from "./union.ts"
import { checkpoint } from "./checkpoint.ts";
import { profiles } from "./profiles.ts";
import { roster } from "./photos.ts";
import { report } from "./compare.ts";
import fs from "node:fs";
import { homedir } from "node:os";
import { store, sql, insert, validate } from "./db.ts";
import { archive, partner } from "./partner.ts";
import { fans } from "./fans.ts";
import { official, observe, opt } from "./photos.ts";
import { apply, build } from "./identity.ts";
import { recheck, seed } from "./library.ts";
process.umask(0o077);
const job = process.argv[2];
async function main() {
  switch (job) {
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
      const { dir, urls } = archive(
        opt("--config") || homedir() + "/.config/cp-atlas/local.cnf",
        opt("--database") || "cp_local",
        opt("--label") || "cp_local",
      );
      if (process.argv.includes("--images")) await observe(dir, urls);
      break;
    }
    case "seed":
      return seed(process.argv[3] || "local/original");
    case "mapping":
      build();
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
      const people = unionCatalog();
      if (!people.length) throw Error("空目录");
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
