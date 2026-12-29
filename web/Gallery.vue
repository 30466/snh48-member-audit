<script setup lang="ts">
import { lookup } from "./client";
import { ref, computed, watch, toRef } from "vue";
import { dimensions, type Dimension } from "../src/photoFilters.ts";
import {
  albumLink,
  modes,
  type Mode,
  type DownloadEvent,
  type Member,
  type Photo,
} from "./model";
const props = defineProps<{ mode: Mode }>();
const emit = defineEmits<DownloadEvent>();
const mode = toRef(props, "mode");
const expanded = ref(false),
  jump = ref("1");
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
const panel = ref(false),
  facet = ref<Dimension>("era"),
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
const filters = ref<Record<string, string>>({}),
  term = ref(""),
  page = ref(1);
type Entry = Pick<Member, "id" | "name" | "group">;
type Results = {
  total: number;
  pages: number;
  page: number;
  items: (Entry & ({ photo: Photo } | Pick<Member, "cover" | "count">))[];
  options: Record<string, string[]>;
  photoOptions: Partial<Record<Dimension, string[]>>;
};
const data = ref<Results>({
    total: 0,
    pages: 0,
    page: 1,
    items: [],
    options: {},
    photoOptions: {},
  }),
  error = ref("");
const cards = computed(() =>
  data.value.items.filter((item) => "cover" in item),
);
const square = computed(() =>
  data.value.items.filter((item) => "photo" in item),
);
const loading = ref(true);
let seq = 0,
  previous = "";
watch(mode, (k, old) => {
  previous = "";
  data.value.items = [];
  if (k === "archive" || old === "archive") clear();
  expanded.value = false;
  panel.value = false;
  page.value = 1;
});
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
function resetPage() {
  jump.value = String(page.value);
}
function go(event: FocusEvent) {
  const value = jump.value.trim();
  resetPage();
  if (event.relatedTarget instanceof HTMLButtonElement || !/^\d+$/.test(value))
    return;
  const target = Math.min(data.value.pages, Math.max(1, Number(value)));
  if (target !== page.value) turn(target - page.value);
}
function turn(n: number) {
  page.value = Math.min(data.value.pages, Math.max(1, page.value + n));
  resetPage();
  window.scrollTo(0, 0);
}
watch(term, () => (page.value = 1));
watch(
  [term, filters, page, mode, chosen],
  ([input], [oldInput], cancel) => {
    const query = new URLSearchParams({
      ...filters.value,
      ...params.value,
      q: term.value,
      page: String(page.value),
      mode: mode.value,
    }).toString();
    if (query === previous) {
      loading.value = false;
      error.value = "";
      return;
    }
    loading.value = true;
    const ctrl = new AbortController();
    const id = ++seq,
      timer = setTimeout(
        async () => {
          try {
            const body: Results = await lookup(query, ctrl.signal);
            if (!ctrl.signal.aborted && seq === id) {
              previous = query;
              data.value = body;
              page.value = body.page;
              resetPage();
              error.value = "";
            }
          } catch {
            if (!ctrl.signal.aborted && seq === id)
              error.value = "加载失败，请刷新";
          } finally {
            if (!ctrl.signal.aborted && seq === id) loading.value = false;
          }
        },
        input && input !== oldInput ? 120 : 0,
      );
    cancel(() => {
      clearTimeout(timer);
      ctrl.abort();
    });
  },
  { immediate: true },
);
</script>
<template>
  <main>
    <div class="intro spread">
      <div>
        <div class="kicker">SNH48 GROUP　/　PHOTO ARCHIVE</div>
        <h1>{{ modes[mode] }}</h1>
        <p id="summary">
          {{ data.total }} {{ mode === "square" ? "张照片" : "位成员" }} ·
          {{
            mode !== "archive"
              ? "头像、历年公式照与队服照"
              : "本地存档原图 · 每个 IP 每小时可下载 500 张"
          }}
        </p>
      </div>
      <button v-if="filtered" class="pill" @click="clear">清空筛选</button>
    </div>
    <form id="filters" @submit.prevent>
      <input
        type="search"
        placeholder="姓名、拼音、缩写或成员 ID"
        v-model="term"
      />
      <button
        type="button"
        class="pill"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        {{
          expanded
            ? "收起成员筛选 −"
            : "成员筛选" + (filters.group ? " · " + filters.group : "") + " +"
        }}
      </button>

      <button
        type="button"
        class="pill"
        :aria-expanded="panel"
        @click="panel = !panel"
      >
        照片筛选 {{ panel ? "−" : "+" }}
      </button>
      <select
        v-show="expanded"
        v-for="(label, k) in fields"
        :aria-label="label"
        :value="filters[k] || ''"
        @change="change(k, ($event.target as HTMLInputElement).value)"
      >
        <option value="">全部{{ label }}</option>
        <option v-for="v in data.options[k]" :value="v">
          {{ v }}{{ k === "month" ? " 月" : "" }}
        </option>
      </select>
    </form>
    <div class="criteria" v-if="panel || picks.length">
      <template v-if="panel">
        <div class="facetbar">
          <button
            v-for="(label, k) in dimensions"
            @click="facet = k"
            :aria-pressed="facet === k"
          >
            {{ label }}<b v-if="chosen[k]?.length"> · {{ chosen[k].length }}</b>
          </button>
        </div>
        <div class="choices">
          <button
            v-for="v in data.photoOptions?.[facet]"
            :aria-pressed="chosen[facet]?.includes(v) || false"
            @click="toggle(facet, v)"
          >
            {{ v }}
          </button>
          <small v-if="!data.photoOptions?.[facet]?.length"
            >{{ mode === "archive" && !filtered && !data.total
              ? "暂时没有可筛选的存档照片。"
              : "当前范围没有这项资料，请移除部分条件。" }}</small
          >
        </div>
        <p>
          可多选。同类任选其一，不同类同时满足。历史团体和队伍按照片版本记录，未标注的照片仅在不限该项时显示。
        </p>
      </template>
      <div v-if="picks.length" class="selection">
        <button v-for="p in picks" @click="toggle(p.k, p.v)">
          {{ dimensions[p.k as Dimension] }} · {{ p.v }} ×</button
        ><button
          @click="
            chosen = {};
            page = 1;
          "
        >
          清空照片条件
        </button>
      </div>
    </div>
    <div v-if="error || !data.total" id="notice">
      <h2>
        {{
          (loading ? "正在加载…" : "") ||
          error ||
          (!filtered && mode === "archive"
            ? "暂无失效存档"
            : mode === "square"
              ? "没有匹配的照片"
              : "没有匹配的成员")
        }}
      </h2>
      <p v-if="mode === 'archive'">
        已留存但来源失效或换图的照片可在失效存档中查看。
      </p>
    </div>
    <div v-if="mode === 'square'" class="grid" id="square">
      <component
        :is="m.photo.url ? 'a' : 'button'"
        @click="!m.photo.url && emit('download', m.name, [m.photo])"
        v-for="m in square"
        :key="m.id + m.photo.preview"
        class="card"
        :href="m.photo.url"
        target="_blank"
        rel="noreferrer"
      >
        <div class="tile">
          <span>{{ m.name[0] }}</span><img
            :src="m.photo.url || m.photo.preview"
            loading="lazy"
            @error="($event.target as HTMLImageElement).hidden = true"
            :alt="m.name"
          /><em>{{ m.photo.url ? m.photo.source : "失效存档 · 下载" }}</em>
        </div>
        <div class="spread">
          <b>{{ m.name }}</b><small
            >{{ m.photo.type }} {{ m.photo.pose }}</small
          >
        </div>
        <p>{{ m.photo.year }} {{ m.photo.brand }} {{ m.photo.unit }}</p>
        <p v-if="m.photo.edition">{{ m.photo.edition }}</p>
      </component>
    </div>
    <div v-else id="cards" class="grid">
      <RouterLink
        v-for="m in cards"
        :key="m.id"
        class="card"
        :to="albumLink(m.id, mode, params)"
      >
        <div class="tile">
          <span>{{ m.name[0] }}</span><img
            v-if="m.cover"
            :key="m.cover"
            :src="m.cover"
            loading="lazy"
            @error="($event.target as HTMLImageElement).hidden = true"
          /><em>{{ m.count }} 张</em>
        </div>
        <div class="spread">
          <b>{{ m.name }}</b><small>{{ m.group }}</small>
        </div>
      </RouterLink>
    </div>
    <footer v-if="data.pages > 1" aria-label="分页">
      <button :disabled="page <= 1" @pointerdown="resetPage" @click="turn(-1)">
        上一页
      </button>
      <div class="jump">
        <input
          type="text"
          inputmode="numeric"
          enterkeyhint="go"
          autocomplete="off"
          aria-label="当前页码，修改后按回车跳转"
          title="输入页码，按回车跳转"
          v-model="jump"
          @focus="($event.target as HTMLInputElement).select()"
          @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
          @keydown.esc.prevent="
            resetPage();
            ($event.target as HTMLInputElement).blur();
          "
          @blur="go"
        />
        <span>/ {{ data.pages }}</span>
      </div>
      <button
        id="next"
        :disabled="page >= data.pages"
        @pointerdown="resetPage"
        @click="turn(1)"
      >
        下一页
      </button>
    </footer>
  </main>
</template>
