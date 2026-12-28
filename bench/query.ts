import { render, type index } from "../server.ts";
import { dims } from "../src/photoFilters.ts";
import { staticPath } from "./static.ts";
type Catalog = ReturnType<typeof index>;
type Header = Omit<Catalog["people"][number], "photos"> & {
  visible: boolean;
  archived: boolean;
};
type Meta = { members: Header[]; dict: string[][]; tuples: number[][] };
export type Select = (
  sql: string,
  params?: (number | string)[],
) => Promise<Record<string, any>[]>;
const collator = new Intl.Collator("zh-CN", { numeric: true });
export function reader(select: Select) {
  let meta: Promise<Meta> | undefined;
  const get = async (key: string) =>
    (await select("SELECT body FROM snapshots WHERE slug=?", [key]))[0]?.body;
  return async function query(q: Record<string, string>): Promise<string> {
    const file = staticPath(new URLSearchParams(q));
    if (file) {
      const body = await get(file.slice(6, -5));
      if (body) return body;
    }
    meta ??= get("_meta").then((body) => JSON.parse(body));
    const { members, dict, tuples } = await meta;
    const archive = q.mode === "archive";
    const keys = Object.keys(members[0]?.values || {});
    const valid = keys.filter((k) => q[k]);
    const term = (q.q || "").toLowerCase().replaceAll(/\s/g, "");
    const mids: number[] = [];
    const values = keys.map(() => new Set<string>());
    members.forEach((m, i) => {
      if (!m.visible || (archive && !m.archived)) return;
      const missed = valid.filter((k) => q[k] !== m.values[k]);
      keys.forEach((k, n) => {
        if (
          m.values[k] &&
          (k === "group" ||
            !missed.length ||
            (missed.length === 1 && missed[0] === k))
        )
          values[n].add(m.values[k]);
      });
      if (
        !missed.length &&
        m.search.includes(term) &&
        (!q.id || String(m.id) === q.id)
      )
        mids.push(i);
    });
    const options = Object.fromEntries(
      keys.map((k, i) => [k, [...values[i]].sort(collator.compare)]),
    );
    const selected = dims.map(
      (k, i) =>
        new Set(
          (q[k] || "")
            .split("|")
            .filter(Boolean)
            .map((v) => dict[i].indexOf(v)),
        ),
    );
    const base =
      mids.length === members.length
        ? "1=1"
        : mids.length
          ? "mid IN (" + mids.join(",") + ")"
          : "1=0";
    const scope = base + (archive ? " AND archived=1" : "");
    const seen = dims.map(() => new Set<string>());
    const sourceMask = [...selected[0]].reduce(
      (n, i) => (i > 0 ? n | (1 << i) : n),
      0,
    );
    function include(tuple: number[]) {
      const mask = tuple[0];
      let missed = selected[0].size && !(mask & sourceMask) ? 0 : -1;
      for (let i = 1; i < dims.length; i++)
        if (selected[i].size && !selected[i].has(tuple[i + 1])) {
          if (missed >= 0) return;
          missed = i;
        }
      if (missed <= 0)
        for (let i = 1; i < dict[0].length; i++)
          if (mask & (1 << i)) seen[0].add(dict[0][i]);
      for (let i = 1; i < dims.length; i++)
        if ((missed < 0 || missed === i) && tuple[i + 1])
          seen[i].add(dict[i][tuple[i + 1]]);
    }
    if (scope === "1=1") tuples.forEach(include);
    else
      for (const row of await select(
        "SELECT DISTINCT code FROM facts WHERE " + scope,
      ))
        include(tuples[row.code]);
    const photoOptions = Object.fromEntries(
      dims.map((k, i) => [
        k,
        [...seen[i]].sort(k === "era" ? (a, b) => +b - +a : collator.compare),
      ]),
    );
    // Only internal dictionary positions and integer offsets are interpolated.
    const conditions = [scope];
    selected.forEach((codes, i) => {
      if (codes.size)
        conditions.push(
          i === 0
            ? "(mask & " + sourceMask + ")<>0"
            : "d_" + dims[i] + " IN (" + [...codes].join(",") + ")",
        );
    });
    const where = conditions.join(" AND ");
    const square = q.mode === "square" && !q.id;
    const total = Number(
      (
        await select(
          "SELECT COUNT(DISTINCT " +
            (square ? "pid" : "mid") +
            ") AS n FROM facts WHERE " +
            where,
        )
      )[0].n,
    );
    const pages = Math.ceil(total / 20),
      page = Math.max(1, Math.min(pages, Math.trunc(Number(q.page) || 1)));
    const limit = " LIMIT 20 OFFSET " + (page - 1) * 20;
    let items: any[] = [];
    if (total) {
      const filtered = selected.slice(1).some((s) => s.size);
      const order = filtered ? "MIN(pos*10000 + yr) % 10000" : "MAX(year0)";
      const ranked = square
        ? "SELECT pid,mid FROM facts WHERE " +
          where +
          " GROUP BY pid,mid ORDER BY " +
          order +
          " DESC,pid" +
          limit
        : q.id
          ? "SELECT DISTINCT pid,mid FROM facts WHERE " +
            where +
            " ORDER BY pid"
          : "SELECT mid,COUNT(DISTINCT pid) AS n, COALESCE(MIN(CASE WHEN av=1 THEN pid END),MIN(pid)) AS pid FROM facts WHERE " +
            where +
            " GROUP BY mid ORDER BY mid" +
            limit;
      const records = await select(ranked);
      const ids = records.map((r) => Number(r.pid));
      const photos = new Map(
        (
          await select(
            "SELECT pid,body FROM photos WHERE pid IN (" + ids.join(",") + ")",
          )
        ).map((r) => [r.pid, JSON.parse(r.body)]),
      );
      const grouped = new Map<number, any>(),
        files = new Map<string, string>();
      for (const row of records) {
        const p = photos.get(row.pid);
        if (p.key) files.set(p.key, "");
        if (!grouped.has(row.mid))
          grouped.set(row.mid, { ...members[row.mid], photos: [] });
        grouped.get(row.mid).photos.push(p);
      }
      items = render(
        { people: [...grouped.values()], files },
        { ...q, page: "1" },
      ).items;
      if (!square && !q.id)
        items.forEach((item, i) => (item.count = Number(records[i].n)));
    }
    return JSON.stringify({ items, total, photoOptions, pages, page, options });
  };
}
