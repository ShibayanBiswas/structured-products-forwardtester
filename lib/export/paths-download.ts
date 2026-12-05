/**
 * Browser side of the path grid downloads. The browser rebuilds the paths with the server's
 * engine and path set meta, first proving parity: paths 1, 2 and the last are generated
 * locally and compared with the server's own slice to 1e−9. Only then does the worker
 * stream the workbook.
 */
import { fetchHistory, fetchSlice, type PathSummary } from "@/lib/client-api";
import { attachDates, generateAt } from "@/lib/engine/pathset";
import type { GridKind } from "@/lib/export/paths-book";
import type { PathConfig } from "@/lib/types";

export type DownloadProgress = { done: number; total: number; label: string };

async function parityCheck(config: PathConfig, summary: PathSummary, set: ReturnType<typeof attachDates>): Promise<void> {
  const probe = [1, 2, set.nPaths];
  const slices = await Promise.all(probe.map((p) => fetchSlice(config, { mode: "daily", pathFrom: p, pathTo: p, dateFrom: set.dates[0], dateTo: set.dates[Math.min(set.dates.length - 1, 59)] })));
  for (let i = 0; i < probe.length; i++) {
    const sl = slices[i]!;
    const cols = sl.columns.filter((c) => !c.historical);
    const steps = Int32Array.from(cols.map((c) => c.step));
    const local = new Float64Array(steps.length);
    generateAt(set, probe[i]!, steps, local);
    const server = sl.values.slice(sl.columns.length - cols.length);
    for (let j = 0; j < steps.length; j++) {
      const a = local[j]!;
      const b = server[j]!;
      if (!(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)))) {
        throw new Error(`Browser and server paths differ at path ${probe[i]} session ${cols[j]!.date}; download stopped`);
      }
    }
  }
  if (summary.meta.id !== set.id) throw new Error("Path set changed while preparing, try again");
}

export async function downloadPathGrid(kind: GridKind, config: PathConfig, summary: PathSummary, onProgress: (p: DownloadProgress) => void): Promise<{ fileName: string; bytes: number }> {
  onProgress({ done: 0, total: 1, label: "Checking the browser engine against the server" });
  const hist = await fetchHistory(config.underlying);
  const bars = hist.dates.map((date, i) => ({ date, close: hist.closes[i]! }));
  const set = attachDates(summary.meta, bars);
  await parityCheck(config, summary, set);

  const worker = new Worker(new URL("./paths.worker.ts", import.meta.url));
  const blob = await new Promise<Blob>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<{ type: string; done?: number; total?: number; label?: string; blob?: Blob; message?: string }>) => {
      const m = e.data;
      if (m.type === "progress") onProgress({ done: m.done!, total: m.total!, label: m.label! });
      else if (m.type === "done") resolve(m.blob!);
      else reject(new Error(m.message ?? "Workbook build failed"));
    };
    worker.onerror = (e) => reject(new Error(e.message || "Workbook worker failed"));
    worker.postMessage({ kind, set, expiries: summary.expiries, sessionsPerYear: summary.sessionsPerYear });
  }).finally(() => worker.terminate());

  const u = config.underlying === "nifty" ? "Nifty" : "Sensex";
  const fileName = `SP-Forwardtester-${u}-${kind === "expiries" ? "Expiry-Grid" : "Daily-Paths"}-${set.nPaths}-Paths-${set.asof}.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { fileName, bytes: blob.size };
}
