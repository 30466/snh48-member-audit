import { createApp, ref, computed, watch, nextTick } from "vue";
import type { State, Decision } from "./shared.ts";
async function start() {
  const {
    batch,
    pending,
    nodes,
    saved: initial,
  }: State = await (await fetch("/state")).json();
  const saved = ref(initial),
    scopes = [
      "新增与变化",
      "需核对",
      "尚未判断",
      "同名",
      "编号冲突",
      "原库未关联",
      "外站待定",
      "旧映射变化",
      "已判断",
      "所有来源",
    ];
  const current = ref(""),
    scope = ref(scopes[0]),
    search = ref(""),
    extra = ref(""),
    lookup = ref(""),
    note = ref(""),
    msg = ref(""),
    busy = ref(false),
    zoom = ref("");
  const keys = Object.keys(nodes),
    queue = keys
      .filter((k) => nodes[k].tags.length)
      .sort((a, b) => nodes[a].norm.localeCompare(nodes[b].norm, "zh"));
  const label = (k: string) =>
    nodes[k].name +
    " · " +
    { O: "官网", R: "原库", F: "粉丝站" }[k[0]] +
    " " +
    k.slice(1);
  const match = (k: string, q: string) =>
    [k, label(k), nodes[k].norm, nodes[k].info, ...nodes[k].ids]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase());
  const list = computed(() => {
    const s = scope.value;
    if (s === "新增与变化")
      return (pending ?? queue).filter(
        (k) => !saved.value[k] && match(k, search.value),
      );
    return (s === "所有来源" || s === "已判断" ? keys : queue).filter(
      (k) =>
        match(k, search.value) &&
        (s === "所有来源" ||
          s === "需核对" ||
          (s === "尚未判断"
            ? !saved.value[k]
            : s === "已判断"
              ? saved.value[k]
              : nodes[k].tags.includes(s))),
    );
  });
  const done = computed(() => queue.filter((k) => saved.value[k]).length),
    a = computed(() => nodes[current.value]);
  const cards = computed(() => [
    ...new Set(
      [
        current.value,
        saved.value[current.value]?.target,
        a.value.auto,
        extra.value,
        ...a.value.candidates,
      ].filter(Boolean),
    ),
  ]);
  const hits = computed(() =>
    lookup.value.trim()
      ? keys.filter((k) => match(k, lookup.value)).slice(0, 15)
      : [],
  );
  function pick(k: string) {
    current.value = k;
    lookup.value = extra.value = "";
    note.value = saved.value[k]?.note || "";
    nextTick(() => {
      document.querySelector(".active")?.scrollIntoView({ block: "nearest" });
      document.querySelector("section")?.scrollTo(0, 0);
    });
  }
  function step(d: number) {
    const l = list.value;
    pick(l[(l.indexOf(current.value) + d + l.length) % l.length]);
  }
  watch(
    list,
    (l) => {
      if (!l.includes(current.value)) pick(l[0] || "");
    },
    { immediate: true },
  );
  async function choose(target: string) {
    const key = current.value;
    busy.value = true;
    msg.value = "保存中";
    try {
      const res = await fetch("/decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key,
          target,
          batch,
          note: note.value,
          prev: saved.value[key]?.prev || nodes[key].prev,
        }),
      });
      if (!res.ok) throw Error();
      saved.value[key] = (await res.json()) as Decision;
      msg.value = "已写入数据库";
    } catch {
      msg.value = "保存失败，请检查是否循环关联或刷新重试";
    } finally {
      busy.value = false;
    }
  }
  const details = ref<Record<string, Record<string, string>>>({});
  async function load(k: string) {
    if (details.value[k]) return;
    const res = await fetch("/profile/" + k.slice(1));
    if (!res.ok) return;
    const [at, p] = await res.json();
    const labels: Record<string, string> = {
      nickname: "昵称",
      company: "公司",
      birth_day: "生日",
      join_day: "入团时间",
      height: "身高",
      blood_type: "血型",
      birth_place: "出生地",
      star_sign_12: "星座",
      speciality: "特长",
      hobby: "爱好",
      experience: "经历",
      catch_phrase: "口号",
      ranking: "排名",
      pname: "期数",
      tname: "队伍",
      pocket_id: "口袋 ID",
      status: "状态码",
    };
    details.value[k] = {
      采集时间: at + " UTC",
      ...Object.fromEntries(
        Object.keys(labels)
          .filter((x) => p[x])
          .map((x) => [labels[x], String(p[x]).replace(/<br\s*\/?>/gi, "\n")]),
      ),
    };
  }
  function download() {
    const el = document.createElement("a");
    el.href = URL.createObjectURL(
      new Blob([JSON.stringify({ batch, saved: saved.value }, null, 2)]),
    );
    el.download = "确认记录.json";
    el.click();
    setTimeout(() => URL.revokeObjectURL(el.href), 5000);
  }
  createApp({
    setup: () => ({
      details,
      load,
      saved,
      scopes,
      current,
      scope,
      search,
      lookup,
      note,
      msg,
      busy,
      zoom,
      queue,
      label,
      list,
      done,
      a,
      cards,
      hits,
      pick,
      step,
      choose,
      download,
      nodes,
      extra,
    }),
  }).mount("#app");
}
start().catch(() => (document.body.textContent = "核对数据加载失败"));
