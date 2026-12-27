export type Entry = {
  name: string;
  norm: string;
  info: string;
  ids: string[];
  img: string;
  sig: string;
  auto: string;
  reason: string;
  tags: string[];
  prev: number;
  candidates: string[];
};
export type Decision = {
  target: string;
  note: string;
  at: string;
  prev: number;
};
export type State = {
  pending?: string[];
  batch: number[];
  nodes: Record<string, Entry>;
  saved: Record<string, Decision>;
};
export type Changes = { batch: number[]; changes: Record<string, Decision> };
export function roots({ nodes, saved }: State) {
  const result: Record<string, string> = {};
  for (const start of Object.keys(nodes)) {
    let k = start;
    const path = new Set<string>();
    while (!result[k]) {
      if (path.has(k)) throw Error("不能循环关联，请选主记录");
      path.add(k);
      const t = saved[k]?.target || nodes[k].auto;
      if (!t || t === k) break;
      k = t;
    }
    for (const p of path) result[p] = result[k] || k;
  }
  return result;
}
