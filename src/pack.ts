import { readFileSync } from "node:fs";
import { index } from "./projection.ts";
import { dims } from "../src/photoFilters.ts";

export function pack(
  raw = JSON.parse(readFileSync("local/catalog.json", "utf8")),
) {
  const { people, files } = index(raw);
  const keys = Object.keys(people[0].values);
  const sets = [...keys, ...dims].map(() => new Set<string>());
  const dict: string[][] = [];
  const groups: number[][] = [];
  const metaIds = new Map<string, number>(),
    groupIds = new Map<string, number>();
  function intern<T>(row: T, table: T[], ids: Map<string, number>) {
    const k = JSON.stringify(row);
    if (!ids.has(k)) {
      ids.set(k, table.length);
      table.push(row);
    }
    return ids.get(k)!;
  }
  const details: {
    preview: string;
    urls: string[];
    state: string;
    key: string | null;
    day: string;
    official: boolean;
  }[] = [];
  const members = people.map((m) => {
    const values = keys.map((k, i) => {
      const x = m.values[k] || "";
      if (x) sets[i].add(x);
      return x;
    });
    const first = details.length;
    // Negative ones' complement marks a private original. Only preview URLs are public.
    const codes = m.photos
      .filter((p) => p.state === "live" || (p.key && files.has(p.key)))
      .map((p) => {
        const combo = p.variants.map((v) => {
          const fields = dims.map((k, i) => {
            if (v[k]) sets[keys.length + i].add(v[k]);
            return v[k];
          });
          return intern([...fields, v.kind], dict, metaIds);
        });
        const code = intern(combo, groups, groupIds);
        const urls = p.variants.map((v) =>
          p.url && v.url && v.url !== p.url ? v.url : "",
        );
        while (urls.length && !urls.at(-1)) urls.pop();
        details.push({
          preview: p.preview,
          urls,
          state: p.state,
          key: p.key,
          day: p.day,
          official: p.official,
        });
        return p.key ? ~code : code;
      });
    return { id: m.id, name: m.name, search: m.search, values, first, codes };
  });
  const order = sets.map((s, i) =>
    [...s].sort((a, b) =>
      dims[i - keys.length] === "era"
        ? Number(b) - Number(a)
        : a.localeCompare(b, "zh-CN", { numeric: true }),
    ),
  );
  return { keys, dims, order, dict, groups, members, details };
}
