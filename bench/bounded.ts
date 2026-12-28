// One cache per immutable snapshot. No quota or archive responses here.
export function bounded(query: (q: Record<string, string>) => Promise<string>) {
  const cache = new Map<string, { body: string; size: number }>();
  let bytes = 0;
  return async (q: Record<string, string>) => {
    const key = JSON.stringify(q);
    if (key.length > 512 || q.q || q.mode === "archive") return query(q);
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return hit.body;
    }
    const body = await query(q);
    const size = (key.length + body.length) * 2;
    if (size > 262144 || cache.has(key)) return body;
    while (cache.size >= 64 || bytes + size > 2 * 1024 * 1024) {
      const first = cache.keys().next().value!;
      bytes -= cache.get(first)!.size;
      cache.delete(first);
    }
    cache.set(key, { body, size });
    bytes += size;
    return body;
  };
}
