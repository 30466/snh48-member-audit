import { insert, now, sql, store } from "./db.ts";
import { roots, type State } from "./shared.ts";
export function signatures(s: State) {
  const r = roots(s);
  return Object.fromEntries(
    Object.entries(s.nodes).map(([k, a]) => [
      k,
      [
        a.sig,
        a.auto,
        [...a.ids].sort().join(","),
        r[k],
        s.nodes[r[k]].sig,
      ].join("|"),
    ]),
  );
}
export function pending(s: State, prior: Record<string, string>) {
  const current = signatures(s);
  return Object.keys(current).filter(
    (k) => !s.saved[k] && current[k] !== prior[k],
  );
}
export function checkpoint(s: State) {
  const at = now(),
    mapping = roots(s);
  sql(
    insert("identity_checkpoints", "completed_at batches records", [
      [at, JSON.stringify(s.batch), JSON.stringify(signatures(s))],
    ]),
  );
  const decisions = Object.fromEntries(
    Object.entries(s.saved).map(([k, v]) => [k, v.at]),
  );
  store(
    "mapping-baseline.json",
    JSON.stringify(
      { completedUTC: at, batches: s.batch, mapping, decisions },
      null,
      2,
    ) + "\n",
  );
}
