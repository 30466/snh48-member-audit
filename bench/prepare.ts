import { catalog, pages } from "./generate.ts";
import { dims } from "../src/photoFilters.ts";

export type Row = (string | number)[];
export const columns = dims.map((k) => "d_" + k);
export const schema = {
  snapshots: "slug VARCHAR(96) PRIMARY KEY, body MEDIUMTEXT",
  assets: "digest VARCHAR(64) PRIMARY KEY, location TEXT",
  photos: "pid INTEGER PRIMARY KEY, body TEXT",
  facts:
    "pid INTEGER, mid INTEGER, pos INTEGER, av INTEGER, archived INTEGER,yr INTEGER, year0 INTEGER, mask INTEGER, code INTEGER," +
    columns.map((k) => k + " INTEGER").join(",") +
    ", PRIMARY KEY(pid,pos)",
};
export const indices = [
  "mid,pid",
  "d_era,d_brand,d_unit,pid",
  "d_type,mid",
  "year0,pid",
];
export type Table = keyof typeof schema;
export function* rows(): Generator<[Table, Row]> {
  for (const page of pages()) yield ["snapshots", [...page]];
  for (const file of catalog.files) yield ["assets", [...file]];
  const dict = dims.map(() => [""]);
  const tuples: number[][] = [];
  const ids = new Map<string, number>();
  const members = [];
  let pid = 0;
  for (const [mid, m] of catalog.people.entries()) {
    const { photos, ...head } = m;
    members.push({
      ...head,
      archived: photos.some((p) => p.key && catalog.files.has(p.key)),
      visible: photos.some((p) => p.url || (p.key && catalog.files.has(p.key))),
    });
    for (const p of photos) {
      if (!p.url && (!p.key || !catalog.files.has(p.key))) continue;
      pid++;
      yield ["photos", [pid, JSON.stringify(p)]];
      const encoded = p.variants.map((v) =>
        dims.map((k, i) => {
          const label = v[k] || "";
          const code = dict[i].indexOf(label);
          return code === -1 ? dict[i].push(label) - 1 : code;
        }),
      );
      const mask = encoded.reduce((n, row) => n | (1 << row[0]), 0);
      if (dict[0].length > 30) throw Error("too many sources");
      const year = Number(p.variants.find((v) => v.era)?.era || 0);
      for (const [pos, keys] of encoded.entries()) {
        const tuple = [mask, ...keys],
          key = tuple.join(",");
        if (!ids.has(key)) ids.set(key, tuples.push(tuple) - 1);
        yield [
          "facts",
          [
            pid,
            mid,
            pos,
            Number(p.kind === "avatar"),
            Number(!!p.key),
            Number(p.variants[pos].era || 0),
            year,
            mask,
            ids.get(key)!,
            ...keys,
          ],
        ];
      }
    }
  }
  yield ["snapshots", ["_meta", JSON.stringify({ dict, tuples, members })]];
}
