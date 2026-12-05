/**
 * Path grid workbooks, built in a Web Worker from the same engine the server runs:
 *   expiries: every path on every global expiry date (the exact numbers forward tests use)
 *   daily:    every path on every simulated session, 1,000 paths per sheet
 * Both start with a Parameters sheet holding everything needed to regenerate the paths.
 */
import { formatDeskDate } from "@/lib/dates";
import { generateAt, generatePath, type PathSet } from "@/lib/engine/pathset";
import { excelSerial, numCell, ST, textCell, WorkbookStream } from "@/lib/export/xlsx-stream";
import type { ExpiryStat } from "@/lib/server/paths";
import { UNDERLYING_LABEL } from "@/lib/types";

export type GridKind = "expiries" | "daily";

export type GridJob = {
  kind: GridKind;
  set: PathSet;
  /** Global expiry columns with their stats (expiries kind). */
  expiries: ExpiryStat[];
  sessionsPerYear: number;
};

export type Progress = (done: number, total: number, label: string) => void;

const PATHS_PER_SHEET = 1000;

function parameters(wb: WorkbookStream, job: GridJob) {
  const s = job.set;
  const u = UNDERLYING_LABEL[s.underlying];
  const sh = wb.sheet("Parameters", { widths: [34, 46] });
  sh.masthead(`${u} Monte Carlo Path Set ${s.id}`, `${s.nPaths.toLocaleString("en-IN")} GBM paths from ${formatDeskDate(s.asof)} to ${formatDeskDate(s.endDate)}, ${s.nSteps.toLocaleString("en-IN")} sessions`);
  const A = job.sessionsPerYear;
  sh.facts([
    ["Path Set ID", s.id],
    ["Underlying", u],
    ["Mode", s.mode === "historical" ? `Historical window ${formatDeskDate(s.windowStart)} to ${formatDeskDate(s.windowEnd)}` : "Custom μ and σ"],
    ["Daily Returns In Window", s.nReturns || "-"],
    ["As-of (Path Start)", formatDeskDate(s.asof)],
    ["Spot S0 (As-of Close)", s.spot0, ST.num2],
    ["Daily μ (Mean Simple Return)", s.mu, ST.num6],
    ["Daily σ (Stdev Of Simple Returns)", s.sigma, ST.num6],
    ["Daily Drift ν = μ − σ²/2", s.drift, ST.num6],
    ["Sessions Per Year (Simulation Calendar)", A, ST.num2],
    ["Annual μ (μ × A)", s.mu * A, ST.pct],
    ["Annual σ (σ × √A)", s.sigma * Math.sqrt(A), ST.pct],
    ["Model Forward Growth e^(μA) − 1", Math.expm1(s.mu * A), ST.pct],
    ["Median Growth e^(νA) − 1", Math.expm1(s.drift * A), ST.pct],
    ["Paths", s.nPaths, ST.int],
    ["Tenor Days", s.tenorDays, ST.int],
    ["Simulation End (As-of + Tenor)", formatDeskDate(s.endDate)],
    ["Simulated Sessions", s.nSteps, ST.int],
    ["Projected Holidays Skipped", s.projectedHolidays, ST.int],
    ["Random Seed", s.seed, ST.int],
    ["Generator", "xoshiro128** per path, seeded by splitmix32(seed, path); Marsaglia polar normals"],
    ["Recurrence", "ln S_k = ln S_0 + Σ (ν + σ Z_j),  S_k = exp(ln S_k)"],
  ]);
  sh.end();
}

function expiryWorkbook(wb: WorkbookStream, job: GridJob, progress: Progress) {
  const s = job.set;
  const cols = job.expiries;
  const u = UNDERLYING_LABEL[s.underlying];
  const steps = Int32Array.from(cols.filter((c) => !c.historical && !c.beyond).map((c) => c.step));
  const pos = new Map<number, number>();
  steps.forEach((st, i) => pos.set(st, i));

  const stats = wb.sheet("Expiry Statistics", { widths: [14, 14, 12, 10, 14, 14, 14, 14, 14, 14, 14, 14, 10], freezeRow: 6, freezeCol: 1, mergeWidth: 13 });
  stats.masthead(`${u} Levels On Global Expiry Dates`, "History is the Yahoo close; later dates are statistics over every simulated path, with the GBM model mean and median for the forward check");
  stats.rawRow(
    ["Expiry Date", "Session", "Source", "Products", "Close / Mean", "Median", "5th Pct", "95th Pct", "Min", "Max", "Model Mean S0·e^(μt)", "Model Median S0·e^(νt)", "z Score"].map((h) => textCell(h, ST.header)).join(""),
    30,
  );
  for (const c of cols) {
    const d = c.dist;
    stats.rawRow(
      numCell(excelSerial(c.date), ST.date) +
        numCell(excelSerial(c.session), ST.date) +
        textCell(c.historical ? "History" : c.beyond ? "Beyond Tenor" : "Simulated") +
        numCell(c.products, ST.int) +
        numCell(c.historical ? c.close ?? NaN : d?.mean ?? NaN, ST.num2) +
        numCell(d?.median ?? NaN, ST.num2) +
        numCell(d?.p5 ?? NaN, ST.num2) +
        numCell(d?.p95 ?? NaN, ST.num2) +
        numCell(d?.min ?? NaN, ST.num2) +
        numCell(d?.max ?? NaN, ST.num2) +
        numCell(c.theoMean ?? NaN, ST.num2) +
        numCell(c.theoMedian ?? NaN, ST.num2) +
        numCell(c.zScore ?? NaN, ST.num2),
    );
  }
  stats.end();

  const grid = wb.sheet("Expiry Grid", { widths: [9, ...cols.map(() => 13)], freezeRow: 7, freezeCol: 1 });
  grid.masthead(`${u} Paths On Global Expiry Dates`, `Row = path, column = global expiry date. History columns repeat the Yahoo close; simulated columns are the path level on the last session on or before the date. Path set ${s.id}.`);
  grid.rawRow(textCell("Path", ST.header) + cols.map((c) => numCell(excelSerial(c.date), ST.headerDate)).join(""), 30);
  grid.rawRow(textCell("Source", ST.label) + cols.map((c) => textCell(c.historical ? "History" : c.beyond ? "Beyond Tenor" : "Simulated", ST.label)).join(""));
  const buf = new Float64Array(steps.length);
  const histCells = cols.map((c) => (c.historical ? numCell(c.close ?? NaN, ST.hist) : null));
  for (let p = 1; p <= s.nPaths; p++) {
    if (steps.length) generateAt(s, p, steps, buf);
    let row = numCell(p, ST.pathNo);
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i]!;
      row += histCells[i] ?? (c.beyond ? numCell(NaN) : numCell(Math.round(buf[pos.get(c.step)!]! * 1e4) / 1e4, ST.num2));
    }
    grid.rawRow(row);
    if (p % 250 === 0 || p === s.nPaths) progress(p, s.nPaths, `Path ${p.toLocaleString("en-IN")} of ${s.nPaths.toLocaleString("en-IN")}`);
  }
  grid.end();
}

function dailyWorkbook(wb: WorkbookStream, job: GridJob, progress: Progress) {
  const s = job.set;
  const u = UNDERLYING_LABEL[s.underlying];
  const dates = [s.asof, ...s.dates];
  const header = textCell("Path", ST.header) + dates.map((d) => numCell(excelSerial(d), ST.headerDate)).join("");
  const row = new Float64Array(s.nSteps + 1);
  const sheets = Math.ceil(s.nPaths / PATHS_PER_SHEET);
  for (let k = 0; k < sheets; k++) {
    const from = k * PATHS_PER_SHEET + 1;
    const to = Math.min(s.nPaths, from + PATHS_PER_SHEET - 1);
    const sh = wb.sheet(`Paths ${from}-${to}`, { widths: [9, ...dates.map(() => 11)], freezeRow: 6, freezeCol: 1, mergeWidth: 14 });
    sh.masthead(`${u} Daily Paths ${from.toLocaleString("en-IN")} To ${to.toLocaleString("en-IN")}`, `Row = path, column = session from the as-of ${formatDeskDate(s.asof)} (S0 = ${s.spot0.toFixed(2)}) to ${formatDeskDate(s.lastSimDate)}. Path set ${s.id}.`);
    sh.rawRow(header, 30);
    for (let p = from; p <= to; p++) {
      generatePath(s, p, row);
      let cells = numCell(p, ST.pathNo);
      for (let i = 0; i < row.length; i++) cells += `<c s="7"><v>${Math.round(row[i]! * 100) / 100}</v></c>`;
      sh.rawRow(cells);
      if (p % 100 === 0 || p === s.nPaths) progress(p, s.nPaths, `Path ${p.toLocaleString("en-IN")} of ${s.nPaths.toLocaleString("en-IN")}, sheet ${k + 1} of ${sheets}`);
    }
    sh.end();
  }
}

export async function buildGridWorkbook(job: GridJob, progress: Progress): Promise<Blob> {
  const wb = new WorkbookStream();
  parameters(wb, job);
  if (job.kind === "expiries") expiryWorkbook(wb, job, progress);
  else dailyWorkbook(wb, job, progress);
  progress(job.set.nPaths, job.set.nPaths, "Compressing");
  return wb.finish();
}

