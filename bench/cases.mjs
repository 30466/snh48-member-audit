export const cases = [
  "",
  "mode=square",
  "mode=archive",
  "id=1028",
  "id=1000",
  "q=李",
  "q= Z y G ",
  "q=1000",
  "q=zhang",
  "source=粉丝站",
  "source=官网&type=头像",
  "group=SNH48",
  "mode=square&era=2023|2024",
  "mode=square&source=塞纳河档案",
  "id=1028&source=粉丝站",
  "mode=square&page=9999",
  "q=不存在",
  "team=HII&group=SNH48",
  "era=2024&unit=Team G&brand=GNZ48&source=官网&mode=square",
  "mode=square&source=官网|粉丝站&type=公式照|头像&era=2024",
  "mode=square&type=队服照&pose=B&era=2024|2025",
  "group=BEJ48&month=8",
  "mode=square&unit=Team NII&edition=年度青春盛典",
  "id=1000&source=官网&era=2020",
  "id=1000&era=2099",
  "mode=square&source=错误",
  "mode=archive&id=1028",
  "group=CGT48&status=在籍",
  "year=2023&birthYear=2002",
  "blood=A&month=4&zodiac=白羊座",
  "heightBand=160–164 cm",
  "origin=中国 湖南",
  "gen=SNH48 一期生",
  ...Array.from(
    { length: 50 },
    (_, i) =>
      "mode=square&era=" +
      (2013 + (i % 14)) +
      "&page=" +
      (i + 1) +
      (i % 2 ? "&type=队服照" : ""),
  ),
];
