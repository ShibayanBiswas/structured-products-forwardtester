/**
 * Server path service: resolves a desk PathConfig on the live closes, and computes summaries,
 * slices and expiry grids with small per instance caches keyed by the path set id. The id
 * hashes as-of, spot, μ, σ, path count, horizon and seed, so a cached grid can never be served
 * for different inputs.
 */
import { getMaster } from "@/lib/data/products";
import { expiryColumns, globalExpiryDates, lastGlobalExpiry, type ExpiryColumn } from "@/lib/engine/expiries";
import { theoreticalMean, theoreticalMedian, theoreticalStdev } from "@/lib/engine/gbm";
import { generateAt, generatePath, levelGrid, resolvePathSet, stepForDate, uniqueSortedSteps, type PathSet } from "@/lib/engine/pathset";
import { describe, percentileSorted, type Distribution } from "@/lib/engine/stats";
import { getBars } from "@/lib/market/series";
import { UNDERLYINGS, type IndexBar, type PathConfig, type PathSetMeta, type Underlying } from "@/lib/types";

class Lru<V> {
  private map = new Map<string, V>();
  constructor(private max: number) {}
  get(k: string): V | undefined {
    const v = this.map.get(k);
    if (v !== undefined) {
      this.map.delete(k);
      this.map.set(k, v);
    }
    return v;
  }
  set(k: string, v: V) {
    this.map.delete(k);
    this.map.set(k, v);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }
}

type Caches = { summary: Lru<PathSummary>; grid: Lru<ExpiryGrid> };
const g = globalThis as unknown as { __ftPathCache?: Caches };
const caches: Caches = g.__ftPathCache ?? (g.__ftPathCache = { summary: new Lru(12), grid: new Lru(6) });

export function parseConfig(raw: unknown): PathConfig {
  const o = (raw ?? {}) as Record<string, unknown>;
  const underlying = o.underlying === "sensex" ? "sensex" : o.underlying === "nifty" ? "nifty" : null;
  if (!underlying) throw new BadRequest("underlying must be nifty or sensex");
  const nPaths = Number(o.nPaths) === 5000 ? 5000 : Number(o.nPaths) === 10000 ? 10000 : null;
  if (!nPaths) throw new BadRequest("nPaths must be 5000 or 10000");
  const mode = o.mode === "custom" ? "custom" : "historical";
  const str = (k: string) => (typeof o[k] === "string" ? (o[k] as string).trim() : "");
  return {
    underlying,
    nPaths,
    mode,
    windowStart: str("windowStart") || "2001-01-01",
    windowEnd: str("windowEnd"),
    mu: Number(o.mu ?? 0),
    sigma: Number(o.sigma ?? 0),
    asof: str("asof") || undefined,
  };
}

export class BadRequest extends Error {}

export async function resolve(config: PathConfig): Promise<{ set: PathSet; bars: IndexBar[] }> {
  const [bars, master] = await Promise.all([getBars(config.underlying), getMaster()]);
  try {
    return { set: resolvePathSet(config, bars, lastGlobalExpiry(master.products, config.underlying)), bars };
  } catch (e) {
    throw new BadRequest(e instanceof Error ? e.message : String(e));
  }
}

export function metaOf(set: PathSet): PathSetMeta {
  const { dates: _dates, ...meta } = set;
  void _dates;
  return meta;
}

// ---------- Summary ----------

export type Band = { date: string; step: number; p5: number; p25: number; p50: number; p75: number; p95: number; mean: number };

export type ExpiryStat = ExpiryColumn & {
  dist: Distribution | null;
  theoMean: number | null;
  theoMedian: number | null;
  theoStdev: number | null;
  /** (MC mean − model mean) / standard error. */
  zScore: number | null;
};

export type PathSummary = {
  meta: PathSetMeta;
  sessionsPerYear: number;
  bands: Band[];
  terminal: Distribution;
  expiries: ExpiryStat[];
  samplePaths: Array<{ path: number; values: number[] }>;
  history: IndexBar[];
  elapsedMs: number;
};

const BAND_POINTS = 140;

/** Sessions per year of the history μ and σ were measured on, A in μA and σ√A. */
function historicalSessionsPerYear(bars: readonly IndexBar[], from: string, to: string): number {
  let first = "";
  let last = "";
  let n = 0;
  for (const b of bars) {
    if (b.date < from || b.date > to) continue;
    if (!first) first = b.date;
    last = b.date;
    n++;
  }
  const years = (Date.parse(last) - Date.parse(first)) / (365.25 * 86400000);
  return n > 30 && years > 0.1 ? (n - 1) / years : 248;
}
const SAMPLE_PATHS = 40;

function evenSteps(n: number, k: number): number[] {
  if (k >= n) return Array.from({ length: n + 1 }, (_, i) => i);
  return Array.from({ length: k + 1 }, (_, i) => Math.round((i * n) / k));
}

export async function pathSummary(config: PathConfig): Promise<PathSummary> {
  const { set, bars } = await resolve(config);
  const master = await getMaster();
  const key = `${set.id}|${master.version}`;
  const hit = caches.summary.get(key);
  if (hit) return hit;
  const t0 = Date.now();
  const cols = expiryColumns(globalExpiryDates(master.products, set.underlying), bars, set);
  const bandSteps = evenSteps(set.nSteps, BAND_POINTS);
  const futureSteps = cols.filter((c) => !c.historical && !c.beyond).map((c) => c.step);
  const steps = uniqueSortedSteps([...bandSteps, ...futureSteps, set.nSteps]);
  const k = steps.length;
  const stepIndex = new Map<number, number>();
  steps.forEach((s, i) => stepIndex.set(s, i));

  const n = set.nPaths;
  const colMajor = new Float64Array(k * n);
  const row = new Float64Array(k);
  for (let p = 1; p <= n; p++) {
    generateAt(set, p, steps, row);
    for (let i = 0; i < k; i++) colMajor[i * n + (p - 1)] = row[i]!;
  }
  const column = (step: number) => colMajor.subarray(stepIndex.get(step)! * n, (stepIndex.get(step)! + 1) * n);

  const bands: Band[] = bandSteps.map((step) => {
    const col = Float64Array.from(column(step)).sort();
    let sum = 0;
    for (let i = 0; i < n; i++) sum += col[i]!;
    return {
      date: step === 0 ? set.asof : set.dates[step - 1]!,
      step,
      p5: percentileSorted(col, 0.05),
      p25: percentileSorted(col, 0.25),
      p50: percentileSorted(col, 0.5),
      p75: percentileSorted(col, 0.75),
      p95: percentileSorted(col, 0.95),
      mean: sum / n,
    };
  });

  const expiries: ExpiryStat[] = cols.map((c) => {
    if (c.historical || c.beyond) return { ...c, dist: null, theoMean: null, theoMedian: null, theoStdev: null, zScore: null };
    const dist = describe(column(c.step));
    const theoMean = theoreticalMean(set.spot0, set.mu, c.step);
    return {
      ...c,
      dist,
      theoMean,
      theoMedian: theoreticalMedian(set.spot0, set.drift, c.step),
      theoStdev: theoreticalStdev(set.spot0, set.mu, set.sigma, c.step),
      zScore: dist.stderr > 0 ? (dist.mean - theoMean) / dist.stderr : 0,
    };
  });

  const samplePaths = Array.from({ length: Math.min(SAMPLE_PATHS, n) }, (_, i) => ({
    path: i + 1,
    values: bandSteps.map((s) => colMajor[stepIndex.get(s)! * n + i]!),
  }));

  const summary: PathSummary = {
    meta: metaOf(set),
    sessionsPerYear: historicalSessionsPerYear(bars, set.mode === "historical" ? set.windowStart : bars[0]!.date, set.mode === "historical" ? set.windowEnd : set.asof),
    bands,
    terminal: describe(column(set.nSteps)),
    expiries,
    samplePaths,
    history: bars.filter((b) => b.date > `${Number(set.asof.slice(0, 4)) - 2}${set.asof.slice(4)}` && b.date <= set.asof),
    elapsedMs: Date.now() - t0,
  };
  caches.summary.set(key, summary);
  return summary;
}

// ---------- Slices ----------

export type SliceRequest = { mode: "expiries" | "daily"; pathFrom: number; pathTo: number; dateFrom?: string; dateTo?: string };

export type Slice = {
  meta: PathSetMeta;
  mode: SliceRequest["mode"];
  columns: Array<{ date: string; session: string; historical: boolean; close: number | null; step: number; beyond?: boolean }>;
  pathFrom: number;
  pathTo: number;
  /** Row-major (path, column); historical columns repeat the close on every row. */
  values: number[];
};

export const MAX_SLICE_CELLS = 400_000;

export async function pathSlice(config: PathConfig, req: SliceRequest): Promise<Slice> {
  const { set, bars } = await resolve(config);
  const pathFrom = Math.max(1, Math.floor(req.pathFrom));
  const pathTo = Math.min(set.nPaths, Math.floor(req.pathTo));
  if (!(pathTo >= pathFrom)) throw new BadRequest(`Paths must lie between 1 and ${set.nPaths}`);
  let columns: Slice["columns"];
  if (req.mode === "expiries") {
    const master = await getMaster();
    columns = expiryColumns(globalExpiryDates(master.products, set.underlying), bars, set);
  } else {
    const from = req.dateFrom && req.dateFrom > set.asof ? req.dateFrom : set.asof;
    const to = req.dateTo && req.dateTo < set.endDate ? req.dateTo : set.endDate;
    columns = [];
    if (from <= set.asof) columns.push({ date: set.asof, session: set.asof, historical: true, close: set.spot0, step: 0 });
    for (let i = 0; i < set.dates.length; i++) {
      const d = set.dates[i]!;
      if (d < from || d > to) continue;
      columns.push({ date: d, session: d, historical: false, close: null, step: i + 1 });
    }
  }
  const rows = pathTo - pathFrom + 1;
  if (rows * columns.length > MAX_SLICE_CELLS) throw new BadRequest(`Slice too large: ${rows} paths × ${columns.length} dates, ask for at most ${MAX_SLICE_CELLS.toLocaleString("en-IN")} cells`);
  const simCols = columns.map((c, i) => ({ c, i })).filter((x) => !x.c.historical && !x.c.beyond);
  const steps = Int32Array.from(simCols.map((x) => x.c.step));
  const sorted = steps.length > 1 && steps.some((s, i) => i > 0 && s < steps[i - 1]!) ? uniqueSortedSteps(steps) : steps;
  const values = new Array<number>(rows * columns.length).fill(NaN);
  const buf = new Float64Array(sorted.length);
  const pos = new Map<number, number>();
  sorted.forEach((s, i) => pos.set(s, i));
  for (let p = pathFrom; p <= pathTo; p++) {
    const r = (p - pathFrom) * columns.length;
    if (sorted.length) generateAt(set, p, sorted, buf);
    columns.forEach((c, i) => {
      if (c.historical) values[r + i] = c.close ?? NaN;
      else if (!c.beyond) values[r + i] = buf[pos.get(c.step)!]!;
    });
  }
  return { meta: metaOf(set), mode: req.mode, columns, pathFrom, pathTo, values };
}

/** One full path with its dates, for the path chart. */
export async function fullPath(config: PathConfig, path: number): Promise<{ meta: PathSetMeta; dates: string[]; values: number[] }> {
  const { set } = await resolve(config);
  if (!(path >= 1 && path <= set.nPaths)) throw new BadRequest(`Path must be between 1 and ${set.nPaths}`);
  const v = generatePath(set, Math.floor(path));
  return { meta: metaOf(set), dates: [set.asof, ...set.dates], values: Array.from(v) };
}

// ---------- Expiry grid for forward tests ----------

export type ExpiryGrid = { set: PathSet; bars: IndexBar[]; columns: ExpiryColumn[]; byDate: Map<string, number>; grid: Float64Array; k: number };

/** Levels of every path on every global expiry date of the underlying, cached per path set and master version. */
export async function expiryGrid(config: PathConfig): Promise<ExpiryGrid> {
  const { set, bars } = await resolve(config);
  const master = await getMaster();
  const key = `${set.id}|${master.version}`;
  const hit = caches.grid.get(key);
  if (hit) return hit;
  const columns = expiryColumns(globalExpiryDates(master.products, set.underlying), bars, set);
  const k = columns.length;
  const sim = columns.map((c, i) => ({ c, i })).filter((x) => !x.c.historical && !x.c.beyond);
  const steps = Int32Array.from(sim.map((x) => x.c.step));
  const simGrid = steps.length ? levelGrid(set, steps) : new Float64Array(0);
  const grid = new Float64Array(set.nPaths * k);
  const m = steps.length;
  for (let p = 0; p < set.nPaths; p++) {
    for (let i = 0; i < k; i++) grid[p * k + i] = columns[i]!.historical ? columns[i]!.close ?? NaN : NaN;
    for (let j = 0; j < m; j++) grid[p * k + sim[j]!.i] = simGrid[p * m + j]!;
  }
  const out = { set, bars, columns, byDate: new Map(columns.map((c, i) => [c.date, i])), grid, k };
  caches.grid.set(key, out);
  return out;
}

export function stepOf(set: PathSet, date: string): number {
  return stepForDate(set, date);
}

export function isUnderlying(x: unknown): x is Underlying {
  return UNDERLYINGS.includes(x as Underlying);
}
