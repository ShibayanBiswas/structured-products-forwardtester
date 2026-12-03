/**
 * Monte Carlo path builder — Gift AIF Forwardtester windowing.
 * All paths share as-of → Product End; path identity is the GBM seed (path_id 1…N).
 */

import { businessDaysBetween, pathEndCalendar } from "@/lib/dates";
import { estimateGbmParams, gbmSpots, GBM_BASE_SEED, manualGbmParams } from "@/lib/engine/gbm";
import { latestSpot, sliceBars } from "@/lib/market";
import type {
  GbmParams,
  PathGenerateRequest,
  PathGenerateResult,
  PercentileBand,
  SamplePath,
  TerminalStats,
} from "@/lib/types";

const BAND_POINTS = 96;
const SAMPLE_PATH_COUNT = 24;
const SAMPLE_PATH_POINTS = 120;

export function resolveGbmParams(req: PathGenerateRequest): GbmParams {
  const tip = latestSpot(req.index);
  const spot0 = req.spot0 != null && req.spot0 > 0 ? req.spot0 : tip.close;
  const asof = (req.asof?.trim() || tip.date).slice(0, 10);

  if (req.mode === "manual") {
    if (req.mu == null || req.sigma == null) {
      throw new Error("Manual mode requires mu and sigma (daily)");
    }
    return manualGbmParams(spot0, asof, Number(req.mu), Number(req.sigma));
  }

  const start = req.startDate?.trim() || "2001-01-01";
  const end = req.endDate?.trim() || tip.date;
  if (start < "2001-01-01") throw new Error("Start date cannot be before 2001-01-01");
  if (end < start) throw new Error("End date must be on or after start date");

  const bars = sliceBars(req.index, start, end);
  if (bars.length < 3) {
    throw new Error(`Need at least 3 ${req.index.toUpperCase()} closes between ${start} and ${end}`);
  }
  return estimateGbmParams(bars, spot0, asof, "historical");
}

export type SimulationWindow = {
  index: PathGenerateRequest["index"];
  nPaths: number;
  tenorDays: number;
  params: GbmParams;
  dates: string[];
  simulationStart: string;
  simulationEnd: string;
};

/** Resolve GBM params + weekday horizon (shared by generate + Excel export). */
export function prepareSimulation(req: PathGenerateRequest): SimulationWindow {
  const nPaths = req.nPaths === 10000 ? 10000 : 5000;
  const tenorDays = Math.max(1, Math.floor(req.tenorDays || 1940));
  const params = resolveGbmParams(req);
  const simulationStart = params.asof;
  const simulationEnd = pathEndCalendar(simulationStart, tenorDays);
  const dates = businessDaysBetween(simulationStart, simulationEnd);
  if (dates.length < 2) {
    throw new Error("Tenor window produced fewer than 2 weekday sessions");
  }
  return {
    index: req.index,
    nPaths,
    tenorDays,
    params,
    dates,
    simulationStart,
    simulationEnd,
  };
}

export function generatePaths(req: PathGenerateRequest): PathGenerateResult {
  const t0 = Date.now();
  const sim = prepareSimulation(req);
  const { nPaths, tenorDays, params, dates, simulationStart, simulationEnd } = sim;
  const nSessions = dates.length;
  const bandIdx = evenlySpacedIndices(nSessions, Math.min(BAND_POINTS, nSessions));
  const sampleIdx = evenlySpacedIndices(nSessions, Math.min(SAMPLE_PATH_POINTS, nSessions));

  const terminals = new Float64Array(nPaths);
  const bandCols: Float64Array[] = bandIdx.map(() => new Float64Array(nPaths));
  const samplePaths: SamplePath[] = [];
  const scratch = new Float64Array(nSessions);

  for (let p = 0; p < nPaths; p++) {
    const pathId = p + 1;
    const spots = gbmSpots(
      params.spot0,
      nSessions,
      params.drift,
      params.stdDev,
      pathId,
      GBM_BASE_SEED,
      scratch,
    );
    terminals[p] = spots[nSessions - 1]!;
    for (let j = 0; j < bandIdx.length; j++) {
      bandCols[j]![p] = spots[bandIdx[j]!]!;
    }
    if (p < SAMPLE_PATH_COUNT) {
      samplePaths.push({
        pathId,
        spots: sampleIdx.map((i) => spots[i]!),
      });
    }
  }

  const bands: PercentileBand[] = bandIdx.map((dayIndex, j) => {
    const col = bandCols[j]!;
    const sorted = sortCopy(col);
    return {
      dayIndex,
      date: dates[dayIndex]!,
      p5: percentileSorted(sorted, 0.05),
      p25: percentileSorted(sorted, 0.25),
      p50: percentileSorted(sorted, 0.5),
      p75: percentileSorted(sorted, 0.75),
      p95: percentileSorted(sorted, 0.95),
    };
  });

  return {
    index: req.index,
    nPaths,
    tenorDays,
    nSessions,
    simulationStart,
    simulationEnd,
    params,
    terminals: terminalStats(terminals),
    bands,
    samplePaths,
    sampleDates: sampleIdx.map((i) => dates[i]!),
    elapsedMs: Date.now() - t0,
  };
}

function terminalStats(terminals: Float64Array): TerminalStats {
  const sorted = sortCopy(terminals);
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < terminals.length; i++) {
    const v = terminals[i]!;
    sum += v;
    sumSq += v * v;
  }
  const n = terminals.length;
  const mean = sum / n;
  const variance = n > 1 ? (sumSq - (sum * sum) / n) / (n - 1) : 0;
  return {
    mean,
    stdev: Math.sqrt(Math.max(0, variance)),
    min: sorted[0]!,
    max: sorted[n - 1]!,
    p5: percentileSorted(sorted, 0.05),
    p25: percentileSorted(sorted, 0.25),
    p50: percentileSorted(sorted, 0.5),
    p75: percentileSorted(sorted, 0.75),
    p95: percentileSorted(sorted, 0.95),
  };
}

function sortCopy(xs: Float64Array): Float64Array {
  const out = new Float64Array(xs);
  out.sort();
  return out;
}

/** Linear interpolation percentile on a sorted ascending array. */
function percentileSorted(sorted: Float64Array, q: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  if (n === 1) return sorted[0]!;
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  const w = pos - lo;
  return sorted[lo]! * (1 - w) + sorted[hi]! * w;
}

function evenlySpacedIndices(n: number, k: number): number[] {
  if (n <= 0) return [];
  if (k >= n) return Array.from({ length: n }, (_, i) => i);
  if (k <= 1) return [0];
  const out: number[] = [];
  for (let i = 0; i < k; i++) {
    out.push(Math.round((i * (n - 1)) / (k - 1)));
  }
  return out;
}
