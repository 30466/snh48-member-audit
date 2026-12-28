import { pages } from "./generate.ts";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

for (const [name, data] of pages()) {
  if (!/^[a-z]+\/[FO]?\d+$/.test(name)) throw Error("unexpected id");
  mkdirSync(join("data", name.split("/")[0]), { recursive: true });
  writeFileSync(join("data", name + ".json"), data);
}
