import { search, type Sheet, type Detail } from "./staticQuery";
async function get(path: string) {
  const r = await fetch("/data/" + path + ".json");
  if (!r.ok) throw Error();
  return r.json();
}
let init:
    Promise<{ version: string; home: unknown; square: unknown }> | undefined,
  index: Promise<Sheet> | undefined;
type Chunk = {
  prefixes: string[];
  rows: [string, string, boolean, string | null, string, ...string[]][];
};
const cache = new Map<number, Promise<Chunk>>();
function getIndex(version: string) {
  return (index ??= get(version + "/index").catch((e) => {
    index = undefined;
    throw e;
  }));
}
async function load(query: string) {
  const { version, home, square } = await (init ??= get("home").catch((e) => {
    init = undefined;
    throw e;
  }));
  const params = new URLSearchParams(query);
  const mode = params.get("mode") || "live";
  const extra = [...params].some(
    ([k, v]) => v && k !== "mode" && k !== "id" && !(k === "page" && v === "1"),
  );
  if (!extra && mode !== "archive") {
    const id = params.get("id");
    if (!id) {
      const network = (
        navigator as Navigator & { connection?: { saveData?: boolean } }
      ).connection;
      if (!index && !network?.saveData)
        setTimeout(() => void getIndex(version).catch(() => {}), 250);
      return mode === "square" ? square : home;
    }
    if (/^[FO]?\d+$/.test(id)) {
      const r = await fetch("/data/" + version + "/member/" + id + ".json");
      if (r.ok) return r.json();
      if (r.status === 404) return { items: [] };
      throw Error();
    }
  }
  const sheet = await getIndex(version);
  return search(sheet, query, async (id): Promise<Detail> => {
    const key = Math.floor(id / sheet.size);
    let pending = cache.get(key);
    if (!pending) {
      pending = get(version + "/" + key).catch((e) => {
        cache.delete(key);
        throw e;
      });
      cache.set(key, pending);
      // Keep at most one current gallery's worth of small blocks.
      if (cache.size > 12) cache.delete(cache.keys().next().value!);
    }
    const { prefixes, rows } = await pending;
    const decode = (x: string) => {
      const n = x.indexOf(":");
      return x ? prefixes[Number(x.slice(0, n))] + x.slice(n + 1) : "";
    };
    const [url, day, official, k, state, ...urls] = rows[id % sheet.size];
    return {
      preview: decode(url),
      day,
      official,
      key: k,
      state,
      urls: urls.map(decode),
    };
  });
}
self.onmessage = async ({ data: { query, id } }) => {
  try {
    self.postMessage({ id, result: await load(query) });
  } catch {
    self.postMessage({ id, error: true });
  }
};
