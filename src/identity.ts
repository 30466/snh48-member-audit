import { pending } from "./checkpoint.ts";
import { Converter } from "opencc-js";
import { hash, insert, sql, store } from "./db.ts";
import { queries } from "./queries.ts";
import { base } from "./photos.ts";
import { roots, type State, type Changes } from "./shared.ts";
const convert = Converter({ from: "tw", to: "cn" });
export const norm = (s: string) =>
  convert(
    s
      .replace(/[呉亜単霊娯]/g, (x) => "吴亚单灵娱"["呉亜単霊娯".indexOf(x)])
      .normalize("NFKC")
      .replace(/\s/g, ""),
  ).toLowerCase();
const rule = 4;
export function resolve(nodes: State["nodes"]) {
  const keys = Object.keys(nodes),
    linked = new Set<string>(),
    rows = [];
  for (const k of keys) {
    const a = nodes[k],
      same = keys.filter((t) => nodes[t].norm === a.norm),
      ids = keys.filter(
        (t) => t !== k && nodes[t].ids.some((id) => a.ids.includes(id)),
      );
    const matches = ids.filter((t) => t.startsWith("R") && same.includes(t));
    const candidates = [...new Set([...same, ...ids])].filter((t) => t !== k);
    if (ids.some((t) => !same.includes(t))) a.tags.push("编号冲突");
    const owners = same.filter((t) => t.startsWith("R"));
    const multi =
      owners.length === 1 &&
      new Set(same.filter((t) => !t.startsWith("R")).map((t) => t.slice(1)))
        .size >= 2 &&
      !same.some((t) =>
        keys.some(
          (u) =>
            nodes[u].norm !== a.norm &&
            nodes[t].ids.some((id) => nodes[u].ids.includes(id)),
        ),
      );
    if (!multi && same.some((t) => same.some((u) => u !== t && u[0] === t[0])))
      a.tags.push("同名");
    a.candidates = candidates.sort(
      (x, y) => Number(y.startsWith("R")) - Number(x.startsWith("R")),
    );
    if (!candidates.length && a.norm.length >= 3)
      a.candidates = keys.filter((t) => {
        const n = nodes[t].norm;
        return (
          n.length === a.norm.length &&
          n[0] === a.norm[0] &&
          [...n].filter((x, i) => x !== a.norm[i]).length === 1
        );
      });
    if (k.startsWith("R")) continue;
    const conflict = ids.some((t) => !same.includes(t) || t[0] === k[0]);
    const raw = candidates
      .filter((t) => t.startsWith("R"))
      .map((t) => Number(t.slice(1)));
    if (multi || (!conflict && matches.length === 1)) {
      a.auto = multi ? owners[0] : matches[0];
      linked.add(a.auto);
    } else a.tags.push("外站待定");
    a.reason = multi
      ? "原库唯一同名，外站多 SID"
      : conflict
        ? "编号冲突"
        : a.auto
          ? "编号与姓名吻合"
          : raw.length > 1
            ? "同名多条"
            : raw.length
              ? "仅姓名吻合"
              : "原库无候选";
    const s = k.slice(1),
      o = k.startsWith("O");
    rows.push([
      o ? "official" : "fan",
      s,
      o ? s : null,
      o ? null : Number(s),
      a.auto ? Number(a.auto.slice(1)) : null,
      a.auto ? "linked" : raw.length || conflict ? "review" : "missing",
      JSON.stringify({
        normalized: a.norm,
        candidates: raw,
        aliases: a.ids,
        reason: a.reason,
        peers: ids.filter((t) => !t.startsWith("R")),
      }),
      rule,
    ]);
  }
  for (const k of keys)
    if (k.startsWith("R") && !linked.has(k)) nodes[k].tags.push("原库未关联");
  return rows;
}
export function build(write = true, sqlRunner = sql): State {
  const sql = sqlRunner,
    read = (query: string): any[][] =>
      sql(query)
        .split("\n")
        .filter(Boolean)
        .map((x) => JSON.parse(x));
  const [e, b, c] = read(
    "SELECT JSON_ARRAY((SELECT id FROM source_exports ORDER BY captured_at DESC,id DESC LIMIT 1),(SELECT id FROM photo_batches ORDER BY fetched_at DESC,id DESC LIMIT 1),(SELECT MAX(id) FROM fan_catalogs))",
  )[0];
  if (!e || !b || !c) throw Error("三源批次不完整");
  const state: State = { batch: [e, b, c, rule], nodes: {}, saved: {} },
    { nodes, saved } = state;
  function add(
    k: string,
    name: string,
    info: string,
    ids: string[],
    img: string,
    anchor = "",
  ) {
    const n = norm(name);
    const sig = hash(
      JSON.stringify([k, n, anchor])
        .replaceAll('","', '", "')
        .replace(
          /[\u0080-\uffff]/g,
          (x) => "\\u" + x.charCodeAt(0).toString(16).padStart(4, "0"),
        ),
    );
    nodes[k] = {
      name,
      norm: n,
      info,
      ids,
      img,
      sig,
      auto: "",
      reason: "",
      tags: [],
      prev: 0,
      candidates: [],
    };
  }
  const [raw, official, pics, fan] = queries(e, b, c).map(read);
  for (const [i, n, s, p, g, t, period, d, img] of raw)
    add(
      "R" + i,
      n,
      [g, t, period, d, p ? "口袋 " + p : ""].filter(Boolean).join(" · "),
      s ? [String(s)] : [],
      img,
      String(p || ""),
    );
  for (const [s, n, g, img] of official) add("O" + s, n, g, [s], img);
  const photos = new Map();
  for (const [s, path, img] of pics)
    if (!photos.has(s)) photos.set(s, img || base + path);
  for (const [s, n, t, ids] of fan)
    add(
      "F" + s,
      n,
      t || "",
      [
        ...new Set<string>([
          ...(ids || "").split(",").filter(Boolean),
          String(s),
        ]),
      ],
      photos.get(s),
    );
  const rows = resolve(nodes),
    where = "export_id=" + e + " AND batch_id=" + b + " AND catalog_id=" + c;
  const prior = read(
    "SELECT JSON_ARRAY(source_kind,external_id,source_member_id) FROM identity_links WHERE " +
      where +
      " AND rule_version=" +
      rule,
  );
  if (!prior.length && write)
    sql(
      "START TRANSACTION;" +
        insert(
          "identity_links",
          "export_id batch_id catalog_id source_kind external_id official_sid fan_sid source_member_id decision evidence rule_version",
          rows,
          [e, b, c].join(",") + ",",
        ) +
        "COMMIT;",
    );
  if (
    prior.length &&
    (prior.length !== rows.length ||
      prior.some(
        ([kind, s, i]) =>
          nodes[(kind === "official" ? "O" : "F") + s]?.auto !==
          (i ? "R" + i : ""),
      ))
  )
    throw Error("规则结果变化，需新版本");
  for (const [j, k, t, x, y, note, at] of read(
    "SELECT JSON_ARRAY(id,record_key,target_key,record_signature,target_signature,note,DATE_FORMAT(confirmed_at,'%Y-%m-%dT%H:%i:%s.%fZ')) FROM identity_decisions WHERE id IN (SELECT MAX(id) FROM identity_decisions GROUP BY record_key)",
  )) {
    const a = nodes[k];
    if (!a) continue;
    a.prev = j;
    if (a.sig === x && nodes[t]?.sig === y)
      saved[k] = { target: t, note, at, prev: j };
    else {
      a.auto = "";
      a.tags.push("旧映射变化");
    }
  }
  const previous = read(
    "SELECT JSON_ARRAY(records) FROM identity_checkpoints ORDER BY id DESC LIMIT 1",
  )[0]?.[0];
  if (previous) state.pending = pending(state, previous);
  if (write) publish(state);
  return state;
}
function publish(state: State) {
  store(
    "local/identity-union.json",
    JSON.stringify({
      batch: state.batch,
      roots: roots(state),
      manual: state.saved,
    }),
  );
}
export function apply(state: State, data: Changes, sqlRunner = sql) {
  const sql = sqlRunner;
  const { nodes, batch } = state,
    saved = { ...state.saved },
    rows = [];
  if (
    !Array.isArray(data.batch) ||
    (JSON.stringify(batch) !== JSON.stringify(data.batch) &&
      !(
        [2, 3].includes(data.batch[3]) &&
        JSON.stringify(data.batch.slice(0, 3)) ===
          JSON.stringify(batch.slice(0, 3))
      ))
  )
    throw Error("批次已变化");
  for (const [k, d] of Object.entries(data.changes)) {
    const t = d.target;
    if (
      !Object.hasOwn(nodes, k) ||
      typeof t !== "string" ||
      !Object.hasOwn(nodes, t) ||
      typeof d.note !== "string" ||
      d.note.length > 500 ||
      !Number.isFinite(Date.parse(d.at)) ||
      Date.parse(d.at) > Date.now() + 1000
    )
      throw Error("判断格式异常");
    if (
      saved[k]?.target === t &&
      saved[k].note === d.note &&
      Date.parse(saved[k].at) === Date.parse(d.at)
    )
      continue;
    if (nodes[k].prev !== d.prev) throw Error("判断已更新，请刷新");
    saved[k] = d;
    rows.push([
      k,
      t,
      nodes[k].sig,
      nodes[t].sig,
      d.note,
      new Date(d.at).toISOString().slice(0, 23).replace("T", " "),
      ...batch,
      d.prev || null,
    ]);
  }
  roots({ ...state, saved });
  if (!rows.length) return state;
  sql(
    "START TRANSACTION;" +
      insert(
        "identity_decisions",
        "record_key target_key record_signature target_signature note confirmed_at export_id batch_id catalog_id rule_version previous_id",
        rows,
      ) +
      "COMMIT;",
  );
  return build(true, sqlRunner);
}
