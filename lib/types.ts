export type IndexKind = "nifty" | "sensex";

export type PathCount = 5000 | 10000;

export type GbmMode = "historical" | "manual";

export type IndexBar = { date: string; close: number };

export type MarketMeta = {
  index: IndexKind;
  firstDate: string;
  lastDate: string;
  spot0: number;
  nCloses: number;
};

export type GbmParams = {
  spot0: number;
  asof: string;
  meanReturn: number;
  stdDev: number;
  drift: number;
  nReturns: number;
  firstDate: string;
  lastDate: string;
  mode: GbmMode;
};

export type PercentileBand = {
  dayIndex: number;
  date: string;
  p5: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
};

export type SamplePath = {
  pathId: number;
  spots: number[];
};

export type TerminalStats = {
  mean: number;
  stdev: number;
  min: number;
  max: number;
  p5: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
};

export type PathGenerateRequest = {
  index: IndexKind;
  nPaths: PathCount;
  tenorDays: number;
  mode: GbmMode;
  /** Historical estimation window start (YYYY-MM-DD). Default 2001-01-01. */
  startDate?: string;
  /** Historical estimation window end (YYYY-MM-DD). Default = last close. */
  endDate?: string;
  /** Manual daily μ (simple return mean). */
  mu?: number;
  /** Manual daily σ. */
  sigma?: number;
  /** Optional override for starting spot. Default = latest index close. */
  spot0?: number;
  /** Optional as-of date for path start (locks download parity with a prior run). */
  asof?: string;
};

export type PathGenerateResult = {
  index: IndexKind;
  nPaths: number;
  tenorDays: number;
  nSessions: number;
  simulationStart: string;
  simulationEnd: string;
  params: GbmParams;
  terminals: TerminalStats;
  bands: PercentileBand[];
  samplePaths: SamplePath[];
  sampleDates: string[];
  elapsedMs: number;
};
