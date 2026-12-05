export type Underlying = "nifty" | "sensex";

export const UNDERLYINGS: readonly Underlying[] = ["nifty", "sensex"] as const;

export const UNDERLYING_LABEL: Record<Underlying, string> = { nifty: "Nifty", sensex: "Sensex" };

export type IndexBar = { date: string; close: number };

/** One row of the product master (Book2 layout). */
export type Product = {
  productCode: string;
  underlying: Underlying;
  /** Averaging dates of the Final Fixing Level, ascending ISO. */
  finalExpiries: string[];
  initialLevel: number;
  /** Issue Price per debenture (FV × Upcapture). */
  issuePrice: number;
  /** Coupon formula in Excel syntax, Z is the underlying return. */
  payoffFormula: string;
  /** Debt Component per debenture redeemed at maturity. Defaults to the Issue Price. */
  debtComponent: number;
  maturityDate: string;
};

export type PathCount = 5000 | 10000;
export const PATH_COUNTS: readonly PathCount[] = [5000, 10000];

export type GbmMode = "historical" | "custom";

/** What the desk chooses on the Intel page, one per underlying. */
export type PathConfig = {
  underlying: Underlying;
  nPaths: PathCount;
  tenorDays: number;
  mode: GbmMode;
  /** Historical estimation window, ISO. */
  windowStart: string;
  /** Empty means the latest close. */
  windowEnd: string;
  /** Custom daily μ and σ as decimals. */
  mu: number;
  sigma: number;
  /** Pin the run to an as-of so every page sees the same paths; empty means the latest close. */
  asof?: string;
};

export type GbmEstimate = {
  mu: number;
  sigma: number;
  drift: number;
  nReturns: number;
  windowStart: string;
  windowEnd: string;
};

/** Fully resolved path set: every number needed to regenerate any path exactly. */
export type PathSetMeta = {
  id: string;
  underlying: Underlying;
  nPaths: number;
  tenorDays: number;
  mode: GbmMode;
  asof: string;
  spot0: number;
  mu: number;
  sigma: number;
  drift: number;
  nReturns: number;
  windowStart: string;
  windowEnd: string;
  seed: number;
  /** Simulated sessions after the as-of. */
  nSteps: number;
  firstSimDate: string;
  lastSimDate: string;
  /** As-of plus Tenor Days, the calendar end of the simulation. */
  endDate: string;
  projectedHolidays: number;
};

export type MarketTip = {
  underlying: Underlying;
  firstDate: string;
  lastDate: string;
  spot: number;
  previousClose: number;
  nCloses: number;
};

/** One unique date of the Final Expiries column for an underlying. */
export type GlobalExpiry = {
  date: string;
  /** Session the level is read on: the expiry itself or the session before when it is a holiday. */
  session: string;
  historical: boolean;
  /** Yahoo close when historical. */
  close: number | null;
  products: number;
};

export type DatasetInfo = {
  source: "mongodb" | "bundled";
  version: string;
  updatedAt: string | null;
  sources: string[];
  counts: { products: number; nifty: number; sensex: number };
  market: Record<Underlying, { lastDate: string; spot: number; nCloses: number }>;
  uploadsEnabled: boolean;
};
