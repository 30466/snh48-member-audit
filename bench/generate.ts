import { index, render } from "../server.ts";
import { readFileSync } from "node:fs";

export const catalog = index(JSON.parse(readFileSync("catalog.json", "utf8")));
export function* pages() {
  const { people, files } = catalog;
  for (const mode of ["live", "archive", "square"]) {
    const all = render(catalog, { mode }, Number.MAX_SAFE_INTEGER);
    const n = Math.ceil(all.total / 20);
    for (let i = 0; i < Math.max(1, n); i++) {
      yield [
        mode + "/" + (i + 1),
        JSON.stringify({
          ...all,
          items: all.items.slice(i * 20, i * 20 + 20),
          pages: n,
          page: i + 1,
        }),
      ] as const;
    }
    if (mode === "square") continue;
    for (const m of people) {
      const data = render({ people: [m], files }, { mode, id: String(m.id) });
      if (data.total)
        yield [
          (mode === "live" ? "member" : "retired") + "/" + m.id,
          JSON.stringify({ ...data, options: all.options }),
        ] as const;
    }
  }
}
