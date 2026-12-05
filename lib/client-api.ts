/**
 * Browser API client. The server computes every path and every forward test; the browser
 * only asks. Product master responses carry the master version so the CDN can keep them.
 */
import type { ForwardTestPayload } from "@/lib/server/forwardtest";
import type { PathSummary, Slice, SliceRequest } from "@/lib/server/paths";
import type { DatasetInfo, GbmEstimate, IndexBar, MarketTip, PathConfig, PathSetMeta, Product, Underlying } from "@/lib/types";

export type { ForwardTestPayload, PathSummary, Slice, SliceRequest };

export type Health = DatasetInfo & { sync: { syncedAt: string | null; error: string | null } };

async function readBody<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Request failed ${res.status}`);
  return body as T;
}

const post = <T>(url: string, body: unknown, signal?: AbortSignal) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal }).then((r) => readBody<T>(r));

let healthTask: Promise<Health> | null = null;

export function fetchHealth(): Promise<Health> {
  if (!healthTask) {
    healthTask = fetch("/api/health", { cache: "no-store" }).then((r) => readBody<Health>(r));
    healthTask.catch(() => (healthTask = null));
  }
  return healthTask;
}

const memo = new Map<string, Promise<unknown>>();

function cached<T>(key: string, make: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit) return hit as Promise<T>;
  const task = make();
  memo.set(key, task);
  task.catch(() => memo.delete(key));
  if (memo.size > 60) memo.delete(memo.keys().next().value!);
  return task;
}

/** After an upload: forget the version and every cached response. */
export function resetClientCache(): void {
  healthTask = null;
  memo.clear();
}

export type MasterPayload = { version: string; source: string; updatedAt: string | null; sources: string[]; products: Product[] };

export async function fetchMaster(): Promise<MasterPayload> {
  const { version } = await fetchHealth();
  return cached(`master|${version}`, () => fetch(`/api/products?v=${encodeURIComponent(version)}`).then((r) => readBody<MasterPayload>(r)));
}

export function fetchAtDate(date: string): Promise<{ date: string; nifty: IndexBar | null; sensex: IndexBar | null }> {
  return cached(`at|${date}`, () => fetch(`/api/market/at-date?date=${date}`).then((r) => readBody(r)));
}

export function fetchHistory(u: Underlying): Promise<{ tip: MarketTip; dates: string[]; closes: number[] }> {
  return cached(`hist|${u}`, () => fetch(`/api/market/history?underlying=${u}`).then((r) => readBody(r)));
}

export function fetchEstimate(u: Underlying, windowStart: string, windowEnd: string): Promise<GbmEstimate & { tip: MarketTip }> {
  return cached(`est|${u}|${windowStart}|${windowEnd}`, () => post("/api/gbm/estimate", { underlying: u, windowStart, windowEnd }));
}

const cfgKey = (c: PathConfig) => JSON.stringify([c.underlying, c.nPaths, c.tenorDays, c.mode, c.windowStart, c.windowEnd, c.mu, c.sigma, c.asof ?? ""]);

export function fetchSummary(config: PathConfig): Promise<PathSummary> {
  return cached(`sum|${cfgKey(config)}`, () => post("/api/paths/summary", { config }));
}

export function fetchSlice(config: PathConfig, req: SliceRequest): Promise<Slice> {
  return cached(`slice|${cfgKey(config)}|${JSON.stringify(req)}`, () => post("/api/paths/slice", { config, ...req }));
}

export function fetchFullPath(config: PathConfig, path: number): Promise<{ meta: PathSetMeta; dates: string[]; values: number[] }> {
  return cached(`path|${cfgKey(config)}|${path}`, () => post("/api/paths/path", { config, path }));
}

export type ForwardInputs = { productCode: string; valuationDate: string; debtRate: number; derivRate: number };

export function fetchForwardTest(config: PathConfig, inputs: ForwardInputs): Promise<ForwardTestPayload> {
  return cached(`ft|${cfgKey(config)}|${JSON.stringify(inputs)}`, () => post("/api/forwardtest", { config, ...inputs }));
}

export type UploadReport = {
  file: string;
  sheet: string;
  headerRow: number;
  layout: "book2" | "template";
  products: number;
  nifty: number;
  sensex: number;
  errors: number;
  warnings: number;
  issues: Array<{ row: number; productCode?: string; level: "error" | "warning"; message: string }>;
  diff: { added: number; removed: number; changed: number; unchanged: number; sample: { added: string[]; removed: string[]; changed: string[] } };
  live: { version: string; source: string; products: number };
  dryRunMs: number;
  committed: boolean;
  version: string | null;
};

export async function uploadMaster(file: File, opts: { commit: boolean; key?: string }): Promise<UploadReport> {
  const form = new FormData();
  form.set("file", file);
  form.set("commit", opts.commit ? "1" : "0");
  if (opts.key) form.set("key", opts.key);
  return readBody<UploadReport>(await fetch("/api/upload", { method: "POST", body: form }));
}
