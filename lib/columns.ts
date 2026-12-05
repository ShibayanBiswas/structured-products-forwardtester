import { formatShortDeskDate } from "@/lib/dates";
import { METRICS, type ForwardStats } from "@/lib/engine/forwardtest";
import type { Column } from "@/lib/format";
import type { Product } from "@/lib/types";

/** Product master columns. Derivatives Component at issue = Issue Price − Debt Component. */
export const PRODUCT_COLUMNS: Column<Product>[] = [
  { key: "productCode", label: "Product Code", kind: "text", value: (p) => p.productCode, pinned: true },
  { key: "finalExpiries", label: "Final Expiries", kind: "text", value: (p) => p.finalExpiries.map(formatShortDeskDate).join(", "), clip: true },
  { key: "initialLevel", label: "Initial Level", kind: "num2", value: (p) => p.initialLevel },
  { key: "issuePrice", label: "Issue Price", kind: "rupee", value: (p) => p.issuePrice },
  { key: "payoffFormula", label: "Payoff Formula", kind: "text", value: (p) => p.payoffFormula, clip: true },
  { key: "debtComponent", label: "Debt Component", kind: "rupee", value: (p) => p.debtComponent },
  { key: "derivativesComponent", label: "Derivatives Component", kind: "rupee", value: (p) => p.issuePrice - p.debtComponent },
  { key: "maturityDate", label: "Maturity Date", kind: "date", value: (p) => p.maturityDate },
];

export type ExpiryPriceRow = { date: string; session: string; price: number | null; historical: boolean; products: number };

/** Global expiry dates: the two desk columns. History rows carry a History tag, simulated rows a Simulated tag. */
export const EXPIRY_PRICE_COLUMNS: Column<ExpiryPriceRow>[] = [
  { key: "date", label: "Expiry Date", kind: "date", value: (r) => r.date, pinned: true },
  { key: "price", label: "Price", kind: "num2", value: (r) => r.price },
];

/** Excel version of the same table, with the source spelled out. */
export const EXPIRY_PRICE_EXPORT_COLUMNS: Column<ExpiryPriceRow>[] = [
  ...EXPIRY_PRICE_COLUMNS,
  { key: "source", label: "Source", kind: "text", value: (r) => (r.historical ? "History (Yahoo close)" : "Simulated path") },
  { key: "session", label: "Session Used", kind: "date", value: (r) => r.session },
  { key: "products", label: "Products Observing", kind: "int", value: (r) => r.products },
];

export type ObservationRow = { n: number; date: string; session: string; historical: boolean; level: number; running: number };

export const OBSERVATION_COLUMNS: Column<ObservationRow>[] = [
  { key: "n", label: "Observation", kind: "int", value: (r) => r.n, pinned: true },
  { key: "date", label: "Expiry Date", kind: "date", value: (r) => r.date },
  { key: "session", label: "Session Used", kind: "date", value: (r) => r.session },
  { key: "source", label: "Source", kind: "text", value: (r) => (r.historical ? "History" : "Simulated") },
  { key: "level", label: "Index Level", kind: "num2", value: (r) => r.level },
  { key: "running", label: "Running Average", kind: "num2", value: (r) => r.running },
];

export type LedgerRow = {
  path: number;
  fixing: number;
  ret: number;
  coupon: number;
  finalValue: number;
  derivative: number;
  debtDisc: number;
  derivDisc: number;
  value: number;
};

/** One valuation row per path. */
export const LEDGER_COLUMNS: Column<LedgerRow>[] = [
  { key: "path", label: "Path", kind: "int", value: (r) => r.path, pinned: true },
  { key: "fixing", label: "Final Fixing Level", kind: "num2", value: (r) => r.fixing },
  { key: "ret", label: "Underlying Return", kind: "pct", value: (r) => r.ret },
  { key: "coupon", label: "Coupon", kind: "pct", value: (r) => r.coupon },
  { key: "finalValue", label: "Final Value", kind: "rupee", value: (r) => r.finalValue },
  { key: "derivative", label: "Derivative Component", kind: "rupee", value: (r) => r.derivative },
  { key: "debtDisc", label: "Debt Disc Value", kind: "rupee", value: (r) => r.debtDisc },
  { key: "derivDisc", label: "Deriv Disc Value", kind: "rupee", value: (r) => r.derivDisc },
  { key: "value", label: "Curr Prd Value/deb", kind: "rupee", value: (r) => r.value },
];

export type StatName = "mean" | "median" | "min" | "max" | "stdev" | "p5" | "p25" | "p75" | "p95";

export const STAT_NAMES: ReadonlyArray<{ key: StatName; label: string }> = [
  { key: "mean", label: "Mean" },
  { key: "median", label: "Median" },
  { key: "min", label: "Min" },
  { key: "max", label: "Max" },
  { key: "stdev", label: "Std Dev" },
  { key: "p5", label: "5th Percentile" },
  { key: "p25", label: "25th Percentile" },
  { key: "p75", label: "75th Percentile" },
  { key: "p95", label: "95th Percentile" },
];

export type StatRow = { stat: StatName; label: string; stats: ForwardStats };

/** Rows are statistics over every path, columns the valuation metrics, each in its own format. */
export const STAT_COLUMNS: Column<StatRow>[] = [
  { key: "label", label: "Statistic", kind: "text", value: (r) => r.label, pinned: true },
  ...METRICS.map((m) => ({ key: m.key, label: m.label, kind: m.kind === "pct" ? ("pct4" as const) : m.kind, value: (r: StatRow) => r.stats[m.key][r.stat] })),
];

export type HistoryRow = { date: string; close: number; ret: number | null };

export const HISTORY_COLUMNS: Column<HistoryRow>[] = [
  { key: "date", label: "Date", kind: "date", value: (r) => r.date, pinned: true },
  { key: "close", label: "Close", kind: "num2", value: (r) => r.close },
  { key: "ret", label: "Daily Return", kind: "pct4", value: (r) => r.ret },
];
