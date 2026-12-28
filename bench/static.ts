export function staticPath(query: URLSearchParams) {
  if ([...query].some(([k, v]) => v && !["mode", "page", "id"].includes(k)))
    return;
  const mode = query.get("mode") || "live",
    id = query.get("id");
  if (!["archive", "square", "live"].includes(mode)) return;
  if (id && /^[FO]?\d+$/.test(id))
    return (
      "/data/" +
      (mode === "archive" ? "retired" : "member") +
      "/" +
      id +
      ".json"
    );
  const page = query.get("page") || "1";
  if (!id && /^[1-9]\d*$/.test(page))
    return "/data/" + mode + "/" + page + ".json";
}
