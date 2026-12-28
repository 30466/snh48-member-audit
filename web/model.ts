import { dims } from "../src/photoFilters.ts";
export type Id = number | string;
export type Photo = {
  kind: keyof typeof labels;
  year: string;
  state: string;
  key: string | null;
  url: string | null;
  preview: string;
  source: string;
  type: string;
  pose: string;
  brand: string;
  unit: string;
  edition: string;
};
export type Member = {
  id: Id;
  name: string;
  group: string;
  count: number;
  cover: string;
  photos: Photo[];
};
export type Mode = keyof typeof modes;
export type DownloadEvent = { download: [name: string, photos: Photo[]] };
export const labels = {
  avatar: "头像",
  portrait_history: "历年公式照",
  full_body: "队服照",
  uniform_history: "队服照",
};
export const modes = {
  live: "成员相册",
  square: "照片广场",
  archive: "失效存档",
};
export const states: Record<string, string> = {
  missing: "链接失效",
  changed: "原址已换图",
  unavailable: "暂不可用",
};

export function albumLink(id: Id, mode: Mode, params: Record<string, string>) {
  const query = new URLSearchParams();
  if (mode === "archive") query.set("mode", mode);
  for (const k of dims) if (params[k]) query.set(k, params[k]);
  return "/member/" + encodeURIComponent(id) + (query.size ? "?" + query : "");
}
export function albumQuery(route: string) {
  if (!route.startsWith("/member/")) return;
  const [id, query] = route.slice("/member/".length).split("?");
  if (!/^[FO]?\d+$/.test(id)) return;
  const src = new URLSearchParams(query);
  const args = new URLSearchParams({
    id,
    mode: src.get("mode") === "archive" ? "archive" : "live",
  });
  for (const k of dims) if (src.get(k)) args.set(k, src.get(k)!);
  return args;
}
