/**
 * Monte Carlo path set. A path set is fully described by its PathSetMeta: as-of, spot, μ, σ,
 * the forward session calendar and the seed. Path p is a pure function of that meta and p,
 * so nothing is stored: the server regenerates any path, slice or grid on demand, and the
 * browser can rebuild the identical numbers for a download.
 *
 *   ln S_k = ln S_0 + Σ_{j=1..k} (ν + σ Z_{p,j}),   S_k = exp(ln S_k),   S_0 = as-of close
 */
import { addDays } from "@/lib/dates";
import { forwardSessions, indexOnOrBefore } from "@/lib/engine/calendar";
import { estimateGbm, HISTORY_FLOOR, validateCustom } from "@/lib/engine/gbm";
import { BASE_SEED, normalStream } from "@/lib/engine/rng";
import type { IndexBar, PathConfig, PathSetMeta } from "@/lib/types";

export const DEFAULT_TENOR_DAYS = 1940;
export const MIN_TENOR_DAYS = 30;
export const MAX_TENOR_DAYS = 3650;

export type PathSet = PathSetMeta & {
  /** Simulated sessions; step k (k ≥ 1) is dates[k − 1], step 0 is the as-of. */
  dates: string[];
};

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36).toUpperCase().padStart(7, "0");
}

export function defaultConfig(underlying: PathConfig["underlying"]): PathConfig {
  return { underlying, nPaths: 10000, tenorDays: DEFAULT_TENOR_DAYS, mode: "historical", windowStart: HISTORY_FLOOR, windowEnd: "", mu: 0, sigma: 0 };
}

/** Validate a config against the closes and resolve every number of the path set. */
export function resolvePathSet(config: PathConfig, bars: readonly IndexBar[]): PathSet {
  if (bars.length < 2) throw new Error("No index history loaded");
  const nPaths = config.nPaths === 5000 ? 5000 : 10000;
  const tenorDays = Math.floor(Number(config.tenorDays));
  if (!Number.isFinite(tenorDays) || tenorDays < MIN_TENOR_DAYS || tenorDays > MAX_TENOR_DAYS) {
    throw new Error(`Tenor Days must be a whole number between ${MIN_TENOR_DAYS} and ${MAX_TENOR_DAYS}`);
  }
  const sessions = bars.map((b) => b.date);
  const last = sessions[sessions.length - 1]!;
  let asofIdx = sessions.length - 1;
  if (config.asof) {
    if (config.asof > last) throw new Error(`As-of ${config.asof} is after the last close ${last}`);
    asofIdx = indexOnOrBefore(sessions, config.asof);
    if (asofIdx < 1) throw new Error(`No close on or before ${config.asof}`);
  }
  const asof = sessions[asofIdx]!;
  const spot0 = bars[asofIdx]!.close;
  const history = bars.slice(0, asofIdx + 1);

  let mu: number;
  let sigma: number;
  let nReturns = 0;
  let windowStart = "";
  let windowEnd = "";
  if (config.mode === "custom") {
    const bad = validateCustom(Number(config.mu), Number(config.sigma));
    if (bad) throw new Error(bad);
    mu = Number(config.mu);
    sigma = Number(config.sigma);
  } else {
    const end = config.windowEnd && config.windowEnd < asof ? config.windowEnd : asof;
    const est = estimateGbm(history, config.windowStart || HISTORY_FLOOR, end);
    mu = est.mu;
    sigma = est.sigma;
    nReturns = est.nReturns;
    windowStart = est.windowStart;
    windowEnd = est.windowEnd;
  }
  const drift = mu - 0.5 * sigma * sigma;
  const endDate = addDays(asof, tenorDays);
  const { dates, holidays } = forwardSessions(history.map((b) => b.date), asof, endDate);
  if (dates.length < 2) throw new Error("The tenor gives fewer than two forward sessions");
  const seed = BASE_SEED;
  const id = fnv1a([config.underlying, asof, spot0, mu, sigma, nPaths, tenorDays, seed].join("|"));
  return {
    id,
    underlying: config.underlying,
    nPaths,
    tenorDays,
    mode: config.mode === "custom" ? "custom" : "historical",
    asof,
    spot0,
    mu,
    sigma,
    drift,
    nReturns,
    windowStart,
    windowEnd,
    seed,
    nSteps: dates.length,
    firstSimDate: dates[0]!,
    lastSimDate: dates[dates.length - 1]!,
    endDate,
    projectedHolidays: holidays,
    dates,
  };
}

/** Rebuild the session list of a meta received from the server (browser downloads). */
export function attachDates(meta: PathSetMeta, bars: readonly IndexBar[]): PathSet {
  const history = bars.filter((b) => b.date <= meta.asof).map((b) => b.date);
  const { dates } = forwardSessions(history, meta.asof, meta.endDate);
  if (dates.length !== meta.nSteps || dates[0] !== meta.firstSimDate || dates[dates.length - 1] !== meta.lastSimDate) {
    throw new Error("Session calendar does not match the server path set, reload the page");
  }
  return { ...meta, dates };
}

/** Step that holds the level of a calendar date: the last session on or before it. */
export function stepForDate(set: PathSet, date: string): number {
  if (date <= set.asof) return 0;
  if (date > set.endDate) return -1;
  return indexOnOrBefore(set.dates, date) + 1;
}

/** Full path p: Float64Array of nSteps + 1 levels, index 0 is the as-of close. */
export function generatePath(set: PathSetMeta, pathId: number, out?: Float64Array): Float64Array {
  const n = set.nSteps;
  const res = out && out.length === n + 1 ? out : new Float64Array(n + 1);
  const z = normalStream(set.seed, pathId);
  const nu = set.drift;
  const sig = set.sigma;
  let logS = Math.log(set.spot0);
  res[0] = set.spot0;
  for (let k = 1; k <= n; k++) {
    logS += nu + sig * z();
    res[k] = Math.exp(logS);
  }
  return res;
}

/**
 * Levels of path p at chosen ascending steps only. The log accumulation runs in the same
 * order as generatePath, so every value is bit for bit the full path's value.
 */
export function generateAt(set: PathSetMeta, pathId: number, steps: Int32Array, out: Float64Array, offset = 0): void {
  const z = normalStream(set.seed, pathId);
  const nu = set.drift;
  const sig = set.sigma;
  let logS = Math.log(set.spot0);
  let k = 0;
  for (let i = 0; i < steps.length; i++) {
    const target = steps[i]!;
    if (target === 0) {
      out[offset + i] = set.spot0;
      continue;
    }
    while (k < target) {
      logS += nu + sig * z();
      k++;
    }
    out[offset + i] = Math.exp(logS);
  }
}

/** Path-major grid: levels of every path at the given steps, row p − 1, column i. */
export function levelGrid(set: PathSetMeta, steps: Int32Array, pathFrom = 1, pathTo = set.nPaths): Float64Array {
  const k = steps.length;
  const rows = pathTo - pathFrom + 1;
  const out = new Float64Array(rows * k);
  for (let p = pathFrom; p <= pathTo; p++) generateAt(set, p, steps, out, (p - pathFrom) * k);
  return out;
}

export function uniqueSortedSteps(steps: Iterable<number>): Int32Array {
  return Int32Array.from(new Set(steps)).sort();
}
