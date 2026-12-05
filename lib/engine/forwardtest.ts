/**
 * Forward test of one product on every path, column for column as the desk product master:
 *
 *   D  Final Fixing Level   = average of the index on the Final Expiries dates
 *   F  Underlying Return    = D / C − 1                       (C = Initial Level)
 *   G  Coupon               = payoff(F)                       (the product's formula)
 *   H  Final Value          = E × (1 + G)                     (E = Issue Price)
 *   K  Derivative Component = H − J                           (J = Debt Component)
 *   L  Residual Time        = max(0, Maturity − Valuation Date) in days
 *   M  Debt Disc Value      = J / (1 + r_d)^(L/365)
 *   N  Deriv Disc Value     = K / (1 + r_v)^(L/365)
 *   O  Curr Prd Value/deb   = M + N
 */
import { daysBetween } from "@/lib/dates";
import { compilePayoff } from "@/lib/engine/formula";
import { describe, share, type Distribution } from "@/lib/engine/stats";
import type { ColumnKind } from "@/lib/format";
import type { Product } from "@/lib/types";

export type MetricKey = "fixing" | "ret" | "coupon" | "finalValue" | "derivative" | "derivDisc" | "value";

export const METRICS: ReadonlyArray<{ key: MetricKey; label: string; kind: ColumnKind; column: string }> = [
  { key: "fixing", label: "Final Fixing Level", kind: "num2", column: "D" },
  { key: "ret", label: "Underlying Return", kind: "pct", column: "F" },
  { key: "coupon", label: "Coupon", kind: "pct", column: "G" },
  { key: "finalValue", label: "Final Value", kind: "rupee", column: "H" },
  { key: "derivative", label: "Derivative Component", kind: "rupee", column: "K" },
  { key: "derivDisc", label: "Deriv Disc Value", kind: "rupee", column: "N" },
  { key: "value", label: "Curr Prd Value/deb", kind: "rupee", column: "O" },
];

export const DEFAULT_DEBT_RATE = 0.07;
export const DEFAULT_DERIV_RATE = 0.12;

export type ValuationInputs = { valuationDate: string; debtRate: number; derivRate: number };

export type Valuation = ValuationInputs & {
  residualDays: number;
  rawResidualDays: number;
  matured: boolean;
  debtFactor: number;
  derivFactor: number;
  debtDisc: number;
};

export function valuationOf(product: Product, inputs: ValuationInputs): Valuation {
  const rawResidualDays = daysBetween(inputs.valuationDate, product.maturityDate);
  const residualDays = Math.max(0, rawResidualDays);
  const debtFactor = 1 / Math.pow(1 + inputs.debtRate, residualDays / 365);
  const derivFactor = 1 / Math.pow(1 + inputs.derivRate, residualDays / 365);
  return {
    ...inputs,
    residualDays,
    rawResidualDays,
    matured: rawResidualDays <= 0,
    debtFactor,
    derivFactor,
    debtDisc: product.debtComponent * debtFactor,
  };
}

export type PathRow = Record<MetricKey, number> & { path: number; debtComponent: number; debtDisc: number };

/** Valuation row for one path from its levels on the Final Expiries dates. */
export function valuePath(product: Product, levels: ArrayLike<number>, v: Valuation, path = 0): PathRow {
  const payoff = compilePayoff(product.payoffFormula).evaluate;
  let sum = 0;
  for (let i = 0; i < levels.length; i++) sum += levels[i]!;
  const fixing = sum / levels.length;
  const ret = fixing / product.initialLevel - 1;
  const coupon = payoff(ret);
  const finalValue = product.issuePrice * (1 + coupon);
  const derivative = finalValue - product.debtComponent;
  const derivDisc = derivative * v.derivFactor;
  return { path, fixing, ret, coupon, finalValue, debtComponent: product.debtComponent, derivative, debtDisc: v.debtDisc, derivDisc, value: v.debtDisc + derivDisc };
}

export type ForwardMetrics = Record<MetricKey, Float64Array>;

/** Every path at once from a path-major level grid (nPaths × k). */
export function valueAllPaths(product: Product, grid: Float64Array, k: number, v: Valuation): ForwardMetrics {
  const n = grid.length / k;
  const payoff = compilePayoff(product.payoffFormula).evaluate;
  const out: ForwardMetrics = {
    fixing: new Float64Array(n),
    ret: new Float64Array(n),
    coupon: new Float64Array(n),
    finalValue: new Float64Array(n),
    derivative: new Float64Array(n),
    derivDisc: new Float64Array(n),
    value: new Float64Array(n),
  };
  for (let p = 0; p < n; p++) {
    let sum = 0;
    for (let i = 0; i < k; i++) sum += grid[p * k + i]!;
    const fixing = sum / k;
    const ret = fixing / product.initialLevel - 1;
    const coupon = payoff(ret);
    const finalValue = product.issuePrice * (1 + coupon);
    const derivative = finalValue - product.debtComponent;
    const derivDisc = derivative * v.derivFactor;
    out.fixing[p] = fixing;
    out.ret[p] = ret;
    out.coupon[p] = coupon;
    out.finalValue[p] = finalValue;
    out.derivative[p] = derivative;
    out.derivDisc[p] = derivDisc;
    out.value[p] = v.debtDisc + derivDisc;
  }
  return out;
}

export type ForwardStats = Record<MetricKey, Distribution>;

export function statsOf(m: ForwardMetrics): ForwardStats {
  return Object.fromEntries(METRICS.map((x) => [x.key, describe(m[x.key])])) as ForwardStats;
}

export type Probabilities = {
  couponPositive: number;
  couponZero: number;
  capitalLoss: number;
  maxCoupon: number;
  maxCouponValue: number;
  indexUp: number;
};

export function probabilitiesOf(m: ForwardMetrics): Probabilities {
  let maxC = -Infinity;
  for (let i = 0; i < m.coupon.length; i++) if (m.coupon[i]! > maxC) maxC = m.coupon[i]!;
  return {
    couponPositive: share(m.coupon, (c) => c > 1e-12),
    couponZero: share(m.coupon, (c) => Math.abs(c) <= 1e-12),
    capitalLoss: share(m.coupon, (c) => c < -1e-12),
    maxCoupon: share(m.coupon, (c) => c >= maxC - 1e-12),
    maxCouponValue: maxC,
    indexUp: share(m.ret, (r) => r > 0),
  };
}

/** Mean fixing method: one valuation on the average Final Fixing Level across paths. */
export function meanFixingRow(product: Product, meanFixing: number, v: Valuation): PathRow {
  return valuePath(product, [meanFixing], v, 0);
}
