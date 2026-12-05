/** Distribution statistics over Monte Carlo samples. */

export type Distribution = {
  n: number;
  mean: number;
  stdev: number;
  /** Standard error of the mean, σ / √n. */
  stderr: number;
  min: number;
  p5: number;
  p25: number;
  median: number;
  p75: number;
  p95: number;
  max: number;
  /** Path numbers (1 based) of the minimum and maximum. */
  minPath: number;
  maxPath: number;
};

/** Linear interpolation percentile on an ascending sorted array (Excel PERCENTILE.INC). */
export function percentileSorted(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  if (n === 1) return sorted[0]!;
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export function describe(values: ArrayLike<number>): Distribution {
  const n = values.length;
  if (n === 0) {
    return { n: 0, mean: NaN, stdev: NaN, stderr: NaN, min: NaN, p5: NaN, p25: NaN, median: NaN, p75: NaN, p95: NaN, max: NaN, minPath: 0, maxPath: 0 };
  }
  // Neumaier compensated sum, so 10,000 equal values average back to exactly that value.
  let sum = 0;
  let comp = 0;
  let minI = 0;
  let maxI = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i]!;
    const t = sum + v;
    comp += Math.abs(sum) >= Math.abs(v) ? sum - t + v : v - t + sum;
    sum = t;
    if (v < values[minI]!) minI = i;
    if (v > values[maxI]!) maxI = i;
  }
  const constant = values[minI] === values[maxI];
  const mean = constant ? values[0]! : (sum + comp) / n;
  let ss = 0;
  if (!constant) {
    for (let i = 0; i < n; i++) {
      const d = values[i]! - mean;
      ss += d * d;
    }
  }
  const stdev = n > 1 ? Math.sqrt(ss / (n - 1)) : 0;
  const sorted = Float64Array.from(values as ArrayLike<number>).sort();
  return {
    n,
    mean,
    stdev,
    stderr: stdev / Math.sqrt(n),
    min: sorted[0]!,
    p5: percentileSorted(sorted, 0.05),
    p25: percentileSorted(sorted, 0.25),
    median: percentileSorted(sorted, 0.5),
    p75: percentileSorted(sorted, 0.75),
    p95: percentileSorted(sorted, 0.95),
    max: sorted[n - 1]!,
    minPath: minI + 1,
    maxPath: maxI + 1,
  };
}

export type Histogram = { lo: number; hi: number; width: number; counts: number[] };

/** Equal width bins over [min, max]; a constant sample gets one bin. */
export function histogram(values: ArrayLike<number>, bins = 40): Histogram {
  const n = values.length;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = values[i]!;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!Number.isFinite(lo)) return { lo: 0, hi: 0, width: 0, counts: [] };
  if (hi - lo < 1e-12 * Math.max(1, Math.abs(hi))) return { lo, hi, width: 0, counts: [n] };
  const width = (hi - lo) / bins;
  const counts = new Array<number>(bins).fill(0);
  for (let i = 0; i < n; i++) {
    const b = Math.min(bins - 1, Math.floor((values[i]! - lo) / width));
    counts[b]! += 1;
  }
  return { lo, hi, width, counts };
}

export function share(values: ArrayLike<number>, test: (v: number) => boolean): number {
  let k = 0;
  for (let i = 0; i < values.length; i++) if (test(values[i]!)) k++;
  return values.length ? k / values.length : NaN;
}
