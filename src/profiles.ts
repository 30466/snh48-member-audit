import { sql, now, insert, hash, store } from "./db.ts";
export const source = "https://h5.48.cn/resource/json/allmembers_0.jsonp";
export function profiles(data: Record<string, string>[], execute = sql) {
  const captured = now(),
    body = JSON.stringify(data),
    sha = hash(body);
  if (
    !data.length ||
    new Set(data.map((r) => String(r.sid))).size !== data.length ||
    data.some((r) => !/^\d+$/.test(String(r.sid)) || !r.sname)
  )
    throw Error("资料不完整");
  const id = execute(
    "START TRANSACTION;" +
      insert(
        "official_profile_runs",
        "captured_at source_url manifest_sha member_count",
        [[captured, source, sha, data.length]],
      ) +
      "SET @run=LAST_INSERT_ID();" +
      insert(
        "official_profiles",
        "run_id sid profile",
        data.map((r) => [String(r.sid), JSON.stringify(r)]),
        "@run,",
      ) +
      "COMMIT;SELECT @run;",
  );
  console.log(
    "官网资料批次",
    id,
    data.length,
    "条",
    new Set(data.flatMap((r) => Object.keys(r))).size,
    "字段",
  );
}
