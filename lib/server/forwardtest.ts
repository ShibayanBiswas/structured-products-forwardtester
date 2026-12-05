import { getMaster } from "@/lib/data/products";
import { isValidIso, todayIst } from "@/lib/dates";
import { meanFixingRow, METRICS, probabilitiesOf, statsOf, valuationOf, valueAllPaths, type ForwardStats, type PathRow, type Probabilities, type Valuation } from "@/lib/engine/forwardtest";
import { closeOnOrBefore, getBars } from "@/lib/market/series";
import { BadRequest, expiryGrid, metaOf } from "@/lib/server/paths";
import type { IndexBar, PathConfig, PathSetMeta, Product } from "@/lib/types";

export class NotFound extends Error {}

export type Observation = { date: string; session: string; historical: boolean; close: number | null; step: number };

export type ForwardTestPayload = {
  product: Product;
  pathSet: PathSetMeta;
  valuation: Valuation & { nifty: IndexBar | null; sensex: IndexBar | null; minDate: string; maxDate: string };
  observations: Observation[];
  /** Path-major levels on the Final Expiries dates, nPaths × observations. */
  levels: number[];
  metrics: Record<(typeof METRICS)[number]["key"], number[]>;
  stats: ForwardStats;
  probabilities: Probabilities;
  /** Mean fixing method: one valuation on the average Final Fixing Level across paths. */
  meanFixing: PathRow;
  elapsedMs: number;
};

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const r10 = (x: number) => Math.round(x * 1e10) / 1e10;

/** Valuation date window: the oldest global expiry through today. */
export function valuationWindow(products: readonly Product[]): { minDate: string; maxDate: string } {
  let min = "9999-12-31";
  for (const p of products) if (p.finalExpiries[0]! < min) min = p.finalExpiries[0]!;
  return { minDate: min, maxDate: todayIst() };
}

export type ForwardInputs = { productCode: string; valuationDate: string; debtRate: number; derivRate: number };

export function parseInputs(raw: Record<string, unknown>): ForwardInputs {
  const productCode = typeof raw.productCode === "string" ? raw.productCode.trim() : "";
  if (!productCode) throw new BadRequest("productCode is required");
  const valuationDate = typeof raw.valuationDate === "string" ? raw.valuationDate.trim() : "";
  if (!isValidIso(valuationDate)) throw new BadRequest("valuationDate must be a date as YYYY-MM-DD");
  const debtRate = Number(raw.debtRate);
  const derivRate = Number(raw.derivRate);
  if (!Number.isFinite(debtRate) || debtRate < 0 || debtRate > 1) throw new BadRequest("Debt Discount Rate must be between 0% and 100%");
  if (!Number.isFinite(derivRate) || derivRate < 0 || derivRate > 1) throw new BadRequest("Derivative Discount Rate must be between 0% and 100%");
  return { productCode, valuationDate, debtRate, derivRate };
}

export async function runForwardTest(config: PathConfig, inputs: ForwardInputs): Promise<ForwardTestPayload> {
  const t0 = Date.now();
  const master = await getMaster();
  const product = master.byCode.get(inputs.productCode.toUpperCase());
  if (!product) throw new NotFound(`Product ${inputs.productCode} is not in the product master`);
  if (product.underlying !== config.underlying) throw new BadRequest(`${product.productCode} is a ${product.underlying} product; send the ${product.underlying} path set`);
  const window = valuationWindow(master.products);
  if (inputs.valuationDate < window.minDate || inputs.valuationDate > window.maxDate) {
    throw new BadRequest(`Valuation Date must lie between ${window.minDate} and ${window.maxDate}`);
  }

  const eg = await expiryGrid(config);
  const idx = product.finalExpiries.map((d) => eg.byDate.get(d));
  if (idx.some((i) => i == null)) throw new BadRequest("The product's Final Expiries are missing from the expiry calendar, reload the page");
  const beyond = product.finalExpiries.filter((_, j) => eg.columns[idx[j]!]!.beyond);
  if (beyond.length) {
    throw new BadRequest(`Final Expiry ${beyond[0]} is after the simulation end ${eg.set.endDate}; reload the page to pick up the latest product master`);
  }
  const noClose = product.finalExpiries.filter((_, j) => eg.columns[idx[j]!]!.historical && eg.columns[idx[j]!]!.close == null);
  if (noClose.length) throw new BadRequest(`No index close on or before the Final Expiry ${noClose[0]}`);
  const k = idx.length;
  const n = eg.set.nPaths;
  const grid = new Float64Array(n * k);
  for (let p = 0; p < n; p++) for (let j = 0; j < k; j++) grid[p * k + j] = eg.grid[p * eg.k + idx[j]!]!;

  const valuation = valuationOf(product, inputs);
  const metrics = valueAllPaths(product, grid, k, valuation);
  const stats = statsOf(metrics);
  const [nifty, sensex] = await Promise.all([getBars("nifty"), getBars("sensex")]);

  return {
    product,
    pathSet: metaOf(eg.set),
    valuation: {
      ...valuation,
      nifty: closeOnOrBefore(nifty, inputs.valuationDate),
      sensex: closeOnOrBefore(sensex, inputs.valuationDate),
      ...window,
    },
    observations: idx.map((i) => {
      const c = eg.columns[i!]!;
      return { date: c.date, session: c.session, historical: c.historical, close: c.close, step: c.step };
    }),
    levels: Array.from(grid, r6),
    metrics: Object.fromEntries(METRICS.map((m) => [m.key, Array.from(metrics[m.key], m.key === "ret" || m.key === "coupon" ? r10 : r6)])) as ForwardTestPayload["metrics"],
    stats,
    probabilities: probabilitiesOf(metrics),
    meanFixing: meanFixingRow(product, stats.fixing.mean, valuation),
    elapsedMs: Date.now() - t0,
  };
}
