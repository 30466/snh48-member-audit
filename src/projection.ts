import { metadata, type Variant } from "./photoFilters.ts";
type Photo = {
  variants?: Variant[];
  team?: string;
  version?: string;
  slot?: string;
  source?: string;
  year?: number;
  sha: string;
  path: string;
  kind: string;
  state: string;
  url: string | null;
  day: string;
  official: boolean;
};
type Person = { id: number; photos: Photo[] } & Record<string, any>;
export const norm = (v: string) => v.toLowerCase().replaceAll(/\s/g, "");
export function facets(m: Person) {
  const cm = Math.floor(Number.parseFloat(m.height) / 5) * 5;
  return {
    group: m.group,
    team: m.team?.replace(/^team\s*/i, "").trim(),
    gen: m.gen,
    year: m.joined?.match(/(?:19|20)\d{2}/)?.[0],
    birthYear: (m.birth || m.birthday)?.match(/^(?:19|20)\d{2}/)?.[0],
    month: String(
      Number(m.birthday?.match(/^(?:\d{4}[-.年/])?(\d{1,2})[-.月/]/)?.[1]) ||
        "",
    ),
    zodiac: m.zodiac,
    blood: m.blood,
    origin: m.origin,
    heightBand: cm >= 130 && cm < 200 ? cm + "–" + (cm + 4) + " cm" : "",
    status:
      m.visible === "NO"
        ? "官网资料已移除"
        : m.code === "44"
          ? "暂休"
          : m.code === "99"
            ? "在籍"
            : "状态未知",
  };
}
export function index(raw: Person[]) {
  const live = new Map(
    raw.flatMap((m) =>
      m.photos
        .filter((p) => p.state === "live")
        .map((p) => [p.sha, p.url] as const),
    ),
  );
  const files = new Map<string, string>();
  const people = raw.map((m) => {
    const photos = m.photos
      .filter(
        (p) =>
          p.kind === "avatar" ||
          p.kind === "portrait_history" ||
          p.kind === "full_body" ||
          p.kind === "uniform_history",
      )
      .map((p) => {
        const kind = p.kind;
        const url = p.state === "live" ? p.url : live.get(p.sha);
        if (
          !url &&
          ["missing", "changed"].includes(p.state) &&
          /^[a-f0-9]{64}$/.test(p.sha) &&
          p.path
        )
          files.set(p.sha, p.path);
        return {
          variants: [p, ...(p.variants || [])].map((v) => ({
            ...metadata({
              ...v,
              url: v.url || "",
              source: v.source || "塞纳河档案",
            }),
            url: v.url,
            kind: v.kind,
          })),
          kind,
          state: url ? "live" : p.state,
          url,
          key: url ? null : p.sha,
          preview: url || "/api/preview/" + p.sha,
          day: p.day,
          source: p.source,
          year: p.year,
          official: p.official,
        };
      });
    return {
      id: m.id,
      name: m.name,
      values: facets(m) as Record<string, string>,
      search: norm([m.id, m.name, m.abbr, m.pinyin, m.gen].join(" ")),
      photos,
    };
  });
  return { people, files };
}
