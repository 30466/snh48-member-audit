import type { Photo } from "./model";

export function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[^\p{L}\p{N} _.-]/gu, "_");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export function links(urls: string[], name: string) {
  save(
    new Blob([urls.join("\n") + "\n"], { type: "text/plain" }),
    name + ".txt",
  );
}

export function originals(photos: Pick<Photo, "url">[]) {
  return [...new Set(photos.flatMap((p) => (p.url ? [p.url] : [])))];
}
export async function archive(key: string, name: string, signal: AbortSignal) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error();
  const res = await fetch("/api/archive/" + key, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
  });
  if (res.status === 429) return false;
  if (!res.ok) throw Error();
  const bytes = new Uint8Array(await res.arrayBuffer());
  const ext =
    bytes[0] === 255 && bytes[1] === 216
      ? "jpg"
      : bytes[0] === 137 && bytes[1] === 80
        ? "png"
        : bytes[0] === 82 && bytes[8] === 87
          ? "webp"
          : bytes[0] === 71 && bytes[1] === 73
            ? "gif"
            : "";
  if (!ext) throw Error();

  save(new Blob([bytes]), name + "-" + key.slice(0, 8) + "." + ext);
  return true;
}
