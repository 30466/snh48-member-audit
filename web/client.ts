let worker: Worker | undefined,
  next = 0;
export function lookup(query: string, signal: AbortSignal) {
  const w = (worker ??= new Worker("/lookup.js", { type: "module" }));
  return new Promise<any>((resolve, reject) => {
    const id = ++next;
    function cleanup() {
      w.removeEventListener("message", receive);
      w.removeEventListener("error", failed);
      signal.removeEventListener("abort", cancel);
    }
    function cancel() {
      cleanup();
      reject(signal.reason);
    }
    function failed() {
      cleanup();
      if (worker === w) {
        worker = undefined;
        w.terminate();
      }
      reject(Error("worker"));
    }
    function receive(event: MessageEvent) {
      if (event.data.id !== id) return;
      cleanup();
      if (event.data.error) reject(Error("index"));
      else resolve(event.data.result);
    }
    if (signal.aborted) return cancel();
    signal.addEventListener("abort", cancel);
    w.addEventListener("message", receive);
    w.addEventListener("error", failed);
    w.postMessage({ query, id });
  });
}
