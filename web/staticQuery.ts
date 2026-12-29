import type { pack } from "../bench/pack.ts";
type Packed = ReturnType<typeof pack>;
export type Sheet = Omit<Packed, "details"> & { size: number };
export type Detail = Packed["details"][number];
type Selection = {
  src: number;
  kind: string;
  year: string;
  meta: number;
  type: string;
};
type Person = Sheet["members"][number];
type Hit = { m: Person; pid: number; choice: Selection };

// One scan over the members. Evaluate a version combination once per query.
export async function search(
  data: Sheet,
  query: string,
  read: (id: number) => Promise<Detail>,
) {
  const q = new URLSearchParams(query);
  const { keys, order, dims, groups, dict } = data;
  const id = q.get("id"),
    archive = q.get("mode") === "archive",
    square = q.get("mode") === "square" && !id;
  const text = (q.get("q") || "").toLowerCase().replaceAll(/\s/g, "");
  const n = keys.length;
  const seen = order.map(() => new Set<string>());
  const requested = keys.map((k) => q.get(k));
  const filters = dims.map(
    (k) => new Set((q.get(k) || "").split("|").filter(Boolean)),
  );
  const detail = filters.slice(1).some((s) => s.size);
  const cache: Array<Selection | null | undefined> = [];
  function evaluate(code: number) {
    const g = groups[code];
    const src = g.findIndex(
      (x) => !filters[0].size || filters[0].has(dict[x][0]),
    );
    let picked = -1,
      dated = -1;
    for (let i = 0; i < g.length; i++) {
      const v = dict[g[i]];
      if (dated < 0 && v[2]) dated = i;
      let miss = src < 0 ? 0 : -1;
      for (let j = 1; j < dims.length; j++) {
        if (filters[j].size && !filters[j].has(v[j])) {
          if (miss !== -1) {
            miss = -2;
            break;
          }
          miss = j;
        }
      }
      if (miss === -2) continue;
      if (miss === -1 && picked < 0) picked = i;
      if (miss <= 0) for (const x of g) seen[n].add(dict[x][0]);
      for (let j = 1; j < dims.length; j++)
        if ((miss === -1 || miss === j) && v[j]) seen[n + j].add(v[j]);
    }
    if (picked < 0) return null;
    const meta = detail || dated < 0 ? picked : dated;
    const type = dict[g[filters[1].size ? picked : src]];
    return { src, meta, year: dict[g[meta]][2], kind: type[7], type: type[1] };
  }
  const cards: { m: Person; count: number; cover: number; photos?: Hit[] }[] =
    [];
  const buckets = new Map<string, Hit[]>();
  for (const m of data.members) {
    if (!m.codes.length || (archive && !m.codes.some((c) => c < 0))) continue;
    const misses = requested.flatMap((v, i) =>
      v && m.values[i] !== v ? [i] : [],
    );
    m.values.forEach((x, i) => {
      if (
        x &&
        (i === 0 || !misses.length || (misses.length === 1 && misses[0] === i))
      )
        seen[i].add(x);
    });
    if (
      misses.length ||
      (id && id !== String(m.id)) ||
      !m.search.includes(text)
    )
      continue;
    let count = 0,
      cover = -1,
      avatar = false;
    const photos: Hit[] | undefined = id ? [] : undefined;
    for (let i = 0; i < m.codes.length; i++) {
      const c = m.codes[i];
      if (archive && c >= 0) continue;
      const code = c < 0 ? ~c : c;
      if (cache[code] === undefined) cache[code] = evaluate(code);
      const choice = cache[code];
      if (!choice) continue;
      const pid = m.first + i;
      if (square) {
        let bucket = buckets.get(choice.year);
        if (!bucket) buckets.set(choice.year, (bucket = []));
        bucket.push({ m, pid, choice });
        continue;
      }
      if (cover < 0 || (!avatar && choice.kind === "avatar")) {
        cover = pid;
        avatar = choice.kind === "avatar";
      }
      count++;
      photos?.push({ m, pid, choice });
    }
    if (count) cards.push({ m, count, cover, photos });
  }
  const total = square
    ? [...buckets.values()].reduce((a, b) => a + b.length, 0)
    : cards.length;
  const pages = Math.ceil(total / 20),
    page = Math.max(1, Math.min(pages, Math.trunc(Number(q.get("page")) || 1)));
  const start = (page - 1) * 20;
  const entry = (m: Person) => ({ id: m.id, name: m.name, group: m.values[0] });
  async function render({ m, pid, choice }: Hit) {
    const d = await read(pid);
    const c = m.codes[pid - m.first],
      g = groups[c < 0 ? ~c : c];
    const s = dict[g[choice.src]],
      v = dict[g[choice.meta]];
    const { urls, ...rest } = d;
    const url = d.key
      ? undefined
      : urls[s[0] === v[0] ? choice.meta : choice.src] || d.preview;
    return {
      ...rest,
      url,
      source: s[0],
      kind: choice.kind,
      type: choice.type,
      year: choice.year,
      brand: v[3],
      unit: v[4],
      edition: v[5],
      pose: v[6],
    };
  }
  const slice: Hit[] = [];
  if (square) {
    let skip = start;
    for (const y of [...buckets.keys()].sort((a, b) => +b - +a)) {
      const a = buckets.get(y)!;
      if (skip < a.length)
        slice.push(...a.slice(skip, skip + 20 - slice.length));
      skip = Math.max(0, skip - a.length);
      if (slice.length === 20) break;
    }
  }
  const items = square
    ? await Promise.all(
        slice.map(async (h) => ({ ...entry(h.m), photo: await render(h) })),
      )
    : await Promise.all(
        cards
          .slice(start, start + 20)
          .map(async (c) => ({
            ...entry(c.m),
            count: c.count,
            cover: (await read(c.cover)).preview,
            photos: c.photos
              ? await Promise.all(c.photos.map(render))
              : undefined,
          })),
      );
  const options = (fields: string[], offset: number) =>
    Object.fromEntries(
      fields.map((k, i) => [
        k,
        order[offset + i].filter((x) => seen[offset + i].has(x)),
      ]),
    );
  return {
    items,
    total,
    pages,
    page,
    options: options(keys, 0),
    photoOptions: options(dims, n),
  };
}
