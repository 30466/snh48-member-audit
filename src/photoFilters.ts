export const dimensions = {
  source: "照片来源",
  type: "照片类型",
  era: "照片年份",
  brand: "历史团体",
  unit: "历史队伍",
  edition: "公式照版本",
  pose: "队服款式",
};
export type Dimension = keyof typeof dimensions;
export const dims = Object.keys(dimensions) as Dimension[];
export type Variant = {
  source: string;
  url: string;
  kind: string;
  year?: number;
  team?: string;
  version?: string;
  slot?: string;
};
const names: Record<string, string> = {
  CHRISTMAS: "圣诞",
  CHUDAOJINIAN: "出道纪念",
  NEW_YEAR: "新年",
  NIANDU_QINGCHUN_SHENGDIAN: "年度青春盛典",
  WHITE_DAY: "白色情人节",
  SPRING_SCHOOLYARD: "春季校园",
  SUMMER_SCHOOLYARD: "夏季校园",
  AUTUMN_SCHOOLYARD: "秋季校园",
  WINTER_SCHOOLYARD: "冬季校园",
  VALENTINES_DAY: "情人节",
  MOON_FESTIVAL: "中秋",
  KUNGHEIFATCHOY: "恭喜发财",
  WODEMAKALONG: "我的马卡龙",
  GLORY_AND_DREAM: "光荣与梦想",
  YIQIYIHUI_BIYEJINIAN: "一期一会毕业纪念",
  SANZHOUNIANJINIAN_HERO: "三周年纪念 HERO",
  XINDELVCHENG_GYXD: "新的旅程 GYXD",
  QIANSHUIWAN_SCHOOLYARD: "浅水湾校园",
};
export function edition(code: string) {
  const id = code.replace(/^.*?_20\d\d_/, "");
  const root = id.replace(/_(X|Y|PLUS|II|III)$/, "").replace(/_DUIFU$/, "");
  const rank = ["YI", "ER", "SAN", "SI", "WU", "LIU", "QI", "BA"].findIndex(
    (n) => root.startsWith("DI" + n + "JIE"),
  );
  const title = rank < 0 ? names[root] || root : "第" + (rank + 1) + "届总选";
  return (title + id.slice(root.length))
    .replace("_DUIFU", " 队服")
    .replaceAll("_", " ");
}
export function metadata(v: Variant) {
  const [brand, t] = v.team?.split("_TEAM_") || [];
  const labels: Record<string, string> = {
    YBS: "预备生",
    WRL: "未入列",
    RYBYS: "荣誉毕业生",
    HWLXS: "海外练习生",
  };
  return {
    source: v.source,
    type:
      v.kind === "avatar"
        ? "头像"
        : v.kind === "portrait_history"
          ? "公式照"
          : "队服照",
    era: v.year ? String(v.year) : "",
    brand: brand || "",
    unit: t ? labels[t] || "Team " + t : "",
    edition: v.version ? edition(v.version) : "",
    pose: v.slot?.startsWith("DF") ? v.slot.slice(2) : "",
  };
}
