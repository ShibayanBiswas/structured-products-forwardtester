/**
 * Geometric Brownian Motion calibration, Gift AIF Forwardtester parity.
 *
 *   r_t   = S_t / S_{t−1} − 1          daily simple return between consecutive sessions
 *   μ     = mean(r_t)
 *   σ     = sample standard deviation of r_t (ddof 1, Excel STDEV.S)
 *   ν     = μ − ½σ²                    drift of ln S per session (Itô correction)
 *   S_t   = S_{t−1} · exp(ν + σ Z_t),   Z_t ~ N(0, 1)
 */
import type { GbmEstimate, IndexBar } from "@/lib/types";

export const HISTORY_FLOOR = "2001-01-01";
export const MIN_RETURNS = 20;
export const MU_LIMIT = 0.01;
export const SIGMA_LIMIT = 0.1;

export function estimateGbm(bars: readonly IndexBar[], windowStart: string, windowEnd: string): GbmEstimate {
  const start = windowStart < HISTORY_FLOOR ? HISTORY_FLOOR : windowStart;
  if (windowEnd < start) throw new Error("Estimation window end must be on or after its start");
  let n = 0;
  let sum = 0;
  let prev: number | null = null;
  let first = "";
  let last = "";
  const rets: number[] = [];
  for (const b of bars) {
    if (b.date < start) continue;
    if (b.date > windowEnd) break;
    if (prev != null && prev > 0 && b.close > 0) {
      const r = b.close / prev - 1;
      if (Number.isFinite(r)) {
        rets.push(r);
        sum += r;
        n++;
      }
    }
    if (!first) first = b.date;
    last = b.date;
    prev = b.close;
  }
  if (n < MIN_RETURNS) throw new Error(`Need at least ${MIN_RETURNS} daily returns in the window, found ${n}`);
  const mu = sum / n;
  let ss = 0;
  for (const r of rets) ss += (r - mu) * (r - mu);
  const sigma = Math.sqrt(ss / (n - 1));
  return { mu, sigma, drift: mu - 0.5 * sigma * sigma, nReturns: n, windowStart: first, windowEnd: last };
}

export function validateCustom(mu: number, sigma: number): string | null {
  if (!Number.isFinite(mu) || Math.abs(mu) > MU_LIMIT) return `Daily μ must be between −${MU_LIMIT * 100}% and ${MU_LIMIT * 100}%`;
  if (!Number.isFinite(sigma) || sigma < 0 || sigma > SIGMA_LIMIT) return `Daily σ must be between 0% and ${SIGMA_LIMIT * 100}%`;
  return null;
}

/** Model moments over t sessions: E[S_t] = S_0 e^{μt}, median S_0 e^{νt}. */
export function theoreticalMean(spot0: number, mu: number, steps: number): number {
  return spot0 * Math.exp(mu * steps);
}

export function theoreticalMedian(spot0: number, drift: number, steps: number): number {
  return spot0 * Math.exp(drift * steps);
}

/** Standard deviation of S_t under the model: S_0 e^{μt} √(e^{σ²t} − 1). */
export function theoreticalStdev(spot0: number, mu: number, sigma: number, steps: number): number {
  return spot0 * Math.exp(mu * steps) * Math.sqrt(Math.expm1(sigma * sigma * steps));
}
