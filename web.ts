import { dimensions } from "./src/photoFilters.ts";
import { createApp, ref, computed, watch } from "vue";
createApp({
  setup() {
    const expanded = ref(false),
      jump = ref(""),
      category = ref("全部");
    const fields = {
      group: "团体",
      team: "队伍",
      gen: "期数",
      year: "入团年",
      birthYear: "出生年",
      zodiac: "星座",
      month: "生日月",
      blood: "血型",
      origin: "出生地",
      status: "成员状态",
      heightBand: "身高",
    };
    const labels = {
      avatar: "头像",
      portrait_history: "历年公式照",
      full_body: "队服照",
      uniform_history: "队服照",
    };
    const modes = { live: "成员相册", square: "照片广场", archive: "失效存档" },
      states = {
        missing: "链接失效",
        changed: "原址已换图",
        unavailable: "暂不可用",
      };

    const panel = ref(false),
      facet = ref("era"),
      chosen = ref<Record<string, string[]>>({});
    const params = computed(() =>
      Object.fromEntries(
        Object.entries(chosen.value).map(([k, a]) => [k, a.join("|")]),
      ),
    );
    const picks = computed(() =>
      Object.entries(chosen.value).flatMap(([k, arr]) =>
        arr.map((v) => ({ k, v })),
      ),
    );
    function toggle(k: string, v: string) {
      const arr = chosen.value[k] || [];
      chosen.value = {
        ...chosen.value,
        [k]: arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v],
      };
      page.value = 1;
    }
    function switchMode(k: string) {
      if (k === mode.value) return;
      data.value.items = [];
      if (k === "archive" || mode.value === "archive") clear();
      mode.value = k;
      panel.value = k === "square";
      page.value = 1;
    }
    const filters = ref<Record<string, string>>({}),
      term = ref(""),
      page = ref(1),
      mode = ref("live");
    const data = ref<any>({ options: {} }),
      member = ref<any>({}),
      error = ref(""),
      message = ref(""),
      password = ref("");
    const detail = ref<HTMLDialogElement>(),
      prompt = ref<HTMLDialogElement>();
    let seq = 0,
      key = "";
    const filtered = computed(
      () =>
        picks.value.length ||
        term.value ||
        Object.values(filters.value).some(Boolean),
    );
    function change(k: string, v: string) {
      filters.value = { ...(k === "group" ? {} : filters.value), [k]: v };
      page.value = 1;
    }
    function clear() {
      chosen.value = {};
      term.value = "";
      filters.value = {};
      page.value = 1;
    }
    function byTab(tab: string) {
      return (member.value.photos || []).filter(
        (p: { kind: keyof typeof labels }) =>
          tab === "全部" ||
          labels[p.kind] === tab ||
          (tab === "头像" && p.kind === "portrait_history"),
      );
    }
    function go() {
      const n = Number(jump.value);
      if (Number.isInteger(n) && jump.value !== "")
        turn(Math.min(data.value.pages, Math.max(1, n)) - page.value);
      jump.value = "";
    }
    function turn(n: number) {
      page.value += n;
      window.scrollTo(0, 0);
    }
    watch(term, () => (page.value = 1));
    watch(
      [term, filters, page, mode, chosen],
      (_, __, cancel) => {
        const id = ++seq,
          timer = setTimeout(async () => {
            try {
              const res = await fetch(
                "/api/gallery?" +
                  new URLSearchParams({
                    ...filters.value,
                    ...params.value,
                    q: term.value,
                    page: String(page.value),
                    mode: mode.value,
                  }),
              );
              const body = await res.json();
              if (seq === id) {
                data.value = body;
                page.value = body.page;
                jump.value = "";
                error.value = "";
              }
            } catch {
              if (seq === id) error.value = "加载失败，请刷新";
            }
          }, 120);
        cancel(() => clearTimeout(timer));
      },
      { immediate: true },
    );
    async function openMember(id: number) {
      const result = await (
        await fetch(
          "/api/gallery?" +
            new URLSearchParams({
              ...params.value,
              id: String(id),
              mode: mode.value,
            }),
        )
      ).json();
      if (!result.items.length) return;
      category.value = "全部";
      member.value = result.items[0];
      detail.value?.showModal();
    }
    function ask(k: string) {
      key = k;
      message.value = password.value = "";
      prompt.value?.showModal();
    }
    async function download() {
      const r = await fetch("/api/archive/" + key, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: password.value }),
      });
      password.value = "";
      if (!r.ok) {
        message.value =
          r.status === 403
            ? "口令不正确"
            : r.status === 429
              ? "已达限额，请稍后再试"
              : "文件不可用";
        return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await r.blob());
      a.download =
        r.headers.get("content-disposition")?.split('"')[1] || "photo";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      prompt.value?.close();
    }
    return {
      expanded,
      dimensions,
      picks,
      chosen,
      toggle,
      facet,
      panel,
      switchMode,
      byTab,
      jump,
      go,
      category,
      fields,
      labels,
      modes,
      states,
      filters,
      term,
      page,
      mode,
      data,
      member,
      error,
      message,
      password,
      detail,
      prompt,
      filtered,
      change,
      clear,
      turn,
      openMember,
      ask,
      download,
    };
  },
}).mount("#app");
