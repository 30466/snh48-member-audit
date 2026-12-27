import fs from "node:fs";
import { read, store } from "./db.ts";
import { roster } from "./photos.ts";
const fields: Record<string, string> = {
  sname: "姓名",
  gname: "所属团体",
  tname: "所属队伍",
  pname: "期数",
  status: "状态码",
  join_day: "入团时间",
  birth_day: "生日",
  height: "身高",
  blood_type: "血型",
  star_sign_12: "星座",
  birth_place: "出生地",
  nickname: "昵称",
  speciality: "特长",
  hobby: "爱好",
  experience: "经历",
  catch_phrase: "口号",
  abbr: "缩写",
  pinyin: "拼音",
};
function norm(k: string, s: string) {
  const x = String(s || "")
    .normalize("NFKC")
    .replace(/<br\s*\/?>|\s/gi, "")
    .toUpperCase();
  if (k === "gname") return x.replace(/48$/, "");
  if (k === "tname")
    return x.replace(/^TEAM/, "").replace(/^[SBGC]预备生$/, "预备生");
  if (k === "height") return x.replace(/CM$/, "");
  if (k === "birth_day")
    return x
      .split(/[.\/-]/)
      .slice(-2)
      .map((x) => x.padStart(2, "0"))
      .join("-");
  return x;
}
type Profile = Record<string, string>;
export function compare(local: Profile[], online: Profile[]) {
  const items = [],
    stats = { matched: 0, conflict: 0, missing: 0, absent: 0, multiple: 0 };
  const same = new Set();
  for (const r of online) {
    const sid = String(r.sid),
      name = r.sname,
      group = norm("gname", r.gname),
      hits = local.filter((p) => String(p.sid) === sid);
    const record = {
      name,
      sid,
      group,
      id: hits.length === 1 ? hits[0].id : "",
      link: sid,
    };
    const add = (
      category: string,
      field: string,
      before: string,
      after: string,
    ) => items.push({ ...record, category, field, before, after });
    const peers = online.filter(
      (p) => p.sname === name && String(p.sid) !== sid,
    );
    if (peers.length) {
      same.add(name);
      add("同名多号", "其他 SID", peers.map((p) => p.sid).join("、"), sid);
    }
    const date = r.experience?.match(/^(\d{4}\.\d{2}\.\d{2})\s*加入/)?.[1];
    if (date && r.join_day && date.replaceAll(".", "-") !== r.join_day)
      add("官网自查", "入团日期与经历不同", r.join_day, date);
    if (!hits.length) {
      stats.missing++;
      add(
        "本地无此号",
        "同名候选",
        local
          .filter((x) => x.sname === name)
          .map((x) => x.id)
          .join("、"),
        name,
      );
      continue;
    }
    const p = hits[0];
    if (hits.length !== 1 || p.sname !== name) {
      stats.conflict++;
      add(
        "编号冲突",
        "同号异名或重复",
        hits.map((x) => x.sname).join("、"),
        name,
      );
      continue;
    }
    stats.matched++;
    if (p.visible === "NO") add("可见性", "官网标记", "NO", "官网名册中存在");
    for (const k in fields)
      if (norm(k, p[k]) !== norm(k, r[k]))
        add(
          "字段变化",
          fields[k],
          k === "birth_day" ? norm(k, p[k]) : p[k] || "",
          k === "birth_day" ? norm(k, r[k]) : r[k] || "",
        );
  }
  for (const p of local)
    if (
      p.visible === "YES" &&
      !online.some((r) => String(r.sid) === String(p.sid))
    ) {
      stats.absent++;
      items.push({
        id: p.id,
        sid: p.sid,
        name: p.sname,
        group: p.gname,
        category: "官网未见",
        field: "可见性",
        before: "YES",
        after: "本次名册未见",
        link: "",
      });
    }
  stats.multiple = same.size;
  return { items, stats, online: online.length, local: local.length };
}
export async function report() {
  const previous = process.argv[3],
    time = new Date().toISOString(),
    dir = "local/rosters/" + time.replaceAll(":", "-");
  const rows = (await roster()).map((r) =>
    Object.fromEntries(
      ["sid", ...Object.keys(fields)].map((k) => [k, String(r[k] ?? "")]),
    ),
  );
  store(dir + ".json", JSON.stringify({ fetched: time, rows }));
  const local = previous
    ? JSON.parse(fs.readFileSync(previous, "utf8")).rows.map((r: Profile) => ({
        ...r,
        id: r.sid,
        visible: "YES",
      }))
    : read(
        "SELECT JSON_ARRAY(source_member_id,profile) FROM source_export_members WHERE export_id=(SELECT MAX(id) FROM source_exports)",
      ).map(([id, p]) => ({
        ...Object.fromEntries(
          Object.entries(fields).map(([k, v]) => [k, p[v]]),
        ),
        id,
        sid: p.SID,
        visible: p.官网,
      }));
  const data = {
    ...compare(local, rows),
    label: previous ? "历史快照" : "原库副本",
    fetched: time,
    source: "https://h5.48.cn/resource/json/allmembers_0.jsonp",
  };
  store(
    dir + ".html",
    fs
      .readFileSync("src/report.html", "utf8")
      .replace("{{DATA}}", () =>
        JSON.stringify(data).replaceAll("<", "\\u003c"),
      ),
  );
  console.log(dir + ".html");
}
