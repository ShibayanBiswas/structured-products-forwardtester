/// <reference lib="webworker" />
import { buildGridWorkbook, type GridJob } from "@/lib/export/paths-book";

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = async (e: MessageEvent<GridJob>) => {
  try {
    const blob = await buildGridWorkbook(e.data, (done, total, label) => self.postMessage({ type: "progress", done, total, label }));
    self.postMessage({ type: "done", blob });
  } catch (err) {
    self.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
