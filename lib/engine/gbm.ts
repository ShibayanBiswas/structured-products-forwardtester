/**
 * Geometric Brownian Motion — Gift AIF Forwardtester parity.
 *
 *   daily_return_t = S_t / S_{t-1} - 1
 *   μ              = mean(daily returns)
 *   σ              = sample stdev (ddof=1, Excel STDEV)
 *   drift          = μ − ½ σ²
 *   S_t            = S_{t-1} · exp(drift + σ · Z),  Z ~ N(0,1)
 */

import type { GbmMode, GbmParams, IndexBar } from "@/lib/types";
import { fillStandardNormals, GBM_BASE_SEED, pathRng } from "@/lib/engine/rng";

export { GBM_BASE_SEED };

export function estimateGbmParams(
  bars: IndexBar[],
  spot0: number,
  asof: string,
  mode: GbmMode = "historical",
): GbmParams {
  if (bars.length < 3) throw new Error("Need at least 3 closes to estimate GBM parameters");
  const rets: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1]!.close;
    const cur = bars[i]!.close;
    if (!(prev > 0) || !(cur > 0) || !Number.isFinite(prev) || !Number.isFinite(cur)) continue;
    const r = cur / prev - 1;
    if (Number.isFinite(r)) rets.push(r);
  }
  if (rets.length < 2) throw new Error("Insufficient valid daily returns for GBM");

  const mu = mean(rets);
  const sigma = sampleStdev(rets);
  const drift = mu - 0.5 * sigma * sigma;

  return {
    spot0,
    asof,
    meanReturn: mu,
    stdDev: sigma,
    drift,
    nReturns: rets.length,
    firstDate: bars[0]!.date,
    lastDate: bars.at(-1)!.date,
    mode,
  };
}

export function manualGbmParams(
  spot0: number,
  asof: string,
  mu: number,
  sigma: number,
): GbmParams {
  if (!Number.isFinite(mu)) throw new Error("μ must be a finite number");
  if (!Number.isFinite(sigma) || sigma < 0) throw new Error("σ must be a non-negative finite number");
  return {
    spot0,
    asof,
    meanReturn: mu,
    stdDev: sigma,
    drift: mu - 0.5 * sigma * sigma,
    nReturns: 0,
    firstDate: asof,
    lastDate: asof,
    mode: "manual",
  };
}

/** One GBM path of length `nDates` (index 0 = spot0). */
export function gbmSpots(
  spot0: number,
  nDates: number,
  drift: number,
  sigma: number,
  pathId: number,
  baseSeed = GBM_BASE_SEED,
  out?: Float64Array,
): Float64Array {
  const spots = out && out.length === nDates ? out : new Float64Array(nDates);
  if (nDates <= 0) return spots;
  spots[0] = spot0;
  if (nDates === 1) return spots;

  const z = new Float64Array(nDates - 1);
  fillStandardNormals(z, pathRng(pathId, baseSeed));

  let logS = Math.log(spot0);
  for (let t = 1; t < nDates; t++) {
    logS += drift + sigma * z[t - 1]!;
    spots[t] = Math.exp(logS);
  }
  return spots;
}

function mean(xs: number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

/** Sample standard deviation (ddof=1), Excel STDEV. */
function sampleStdev(xs: number[]): number {
  const n = xs.length;
  if (n < 2) return 0;
  const m = mean(xs);
  let ss = 0;
  for (const x of xs) {
    const d = x - m;
    ss += d * d;
  }
  return Math.sqrt(ss / (n - 1));
}
