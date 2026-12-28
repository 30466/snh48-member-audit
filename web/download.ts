import { Zip, ZipPassThrough, strToU8 } from "fflate";
import type { Photo } from "./model";

export function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export function links(urls: string[], name: string) {
  save(
    new Blob([urls.join("\n") + "\n"], { type: "text/plain" }),
    name + ".txt",
  );
}
export async function collect(
  photos: Pick<Photo, "url" | "key">[],
  name: string,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const chunks: BlobPart[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    chunks.push(chunk as Uint8Array<ArrayBuffer>);
  });
  function add(file: string, bytes: Uint8Array) {
    const entry = new ZipPassThrough(file);
    zip.add(entry);
    entry.push(bytes, true);
  }
  let saved = 0,
    limited = false,
    localFailed = 0;
  const missed: string[] = [];
  for (const [i, p] of photos.entries()) {
    signal.throwIfAborted();
    progress(i + 1);
    if (!p.url && limited) {
      localFailed++;
      continue;
    }
    try {
      const timeout = AbortSignal.any([signal, AbortSignal.timeout(25000)]);
      const res = p.url
        ? await fetch(p.url, {
            credentials: "omit",
            referrerPolicy: "no-referrer",
            signal: timeout,
          })
        : await fetch("/api/archive/" + p.key, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
            signal: timeout,
          });
      if (!p.url && res.status === 429) limited = true;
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
      const file = name + "-" + String(i + 1).padStart(3, "0") + "." + ext;
      if (photos.length === 1) save(new Blob([bytes]), file);
      else add(file, bytes);
      saved++;
    } catch {
      signal.throwIfAborted();
      if (p.url) missed.push(p.url);
      else localFailed++;
    }
  }
  if (saved && photos.length > 1) {
    if (missed.length) add("未打包的原图链接.txt", strToU8(missed.join("\n")));
    zip.end();
    save(new Blob(chunks, { type: "application/zip" }), name + ".zip");
  }
  return { saved, missed, localFailed, limited };
}
