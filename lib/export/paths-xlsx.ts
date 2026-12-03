/**
 * Gift AIF–style Simulated Paths workbook:
 *   Parameters | Simulated Paths (Path × trading dates) | Terminals | Percentile Bands
 *
 * Uses ExcelJS streaming writer so 5k/10k × ~1.4k sessions stays under heap limits.
 * Runs in the browser (dynamic import) to avoid Vercel’s ~4.5MB response cap.
 */
import { Buffer } from "buffer";
import { Writable } from "readable-stream";
import ExcelJS from "exceljs";

import { gbmSpots, GBM_BASE_SEED } from "@/lib/engine/gbm";
import { prepareSimulation } from "@/lib/engine/paths";
import type { PathGenerateRequest } from "@/lib/types";

const THEME = {
  maroon: "FF7A1E2C",
  gold: "FFD4B24C",
  ivory: "FFFAF7EF",
  white: "FFFFFFFF",
  ink: "FF1C1917",
  muted: "FF78716C",
  parchment: "FFF8F4EA",
} as const;

const FONT = "Calibri";

function fill(argb: string): ExcelJS.Fill {
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

function deskDate(iso: string): string {
  if (!iso || iso.length < 10) return iso;
  const [y, m, d] = iso.slice(0, 10).split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mi = Number(m) - 1;
  return `${d}-${months[mi] ?? m}-${y}`;
}

function createCollectStream(): {
  stream: Writable;
  result: () => Promise<Buffer>;
} {
  const chunks: Buffer[] = [];
  let resolveEnd!: () => void;
  const ended = new Promise<void>((r) => {
    resolveEnd = r;
  });
  const stream = new Writable({
    write(chunk: Buffer | string, _enc: string, cb: (err?: Error | null) => void) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      cb();
    },
    final(cb: (err?: Error | null) => void) {
      resolveEnd();
      cb();
    },
  });
  return {
    stream,
    result: async () => {
      await ended;
      return Buffer.concat(chunks);
    },
  };
}

export function exportFileName(req: PathGenerateRequest): string {
  const index = req.index === "sensex" ? "Sensex" : "Nifty";
  const n = req.nPaths === 10000 ? 10000 : 5000;
  return `Simulated-${index}-Paths-${n}.xlsx`;
}

export async function buildPathsWorkbook(req: PathGenerateRequest): Promise<ArrayBuffer> {
  const sim = prepareSimulation(req);
  const { nPaths, params, dates, simulationStart, simulationEnd, tenorDays, index } = sim;
  const nSessions = dates.length;
  const indexLabel = index === "sensex" ? "Sensex" : "Nifty";

  const { stream, result } = createCollectStream();
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream,
    useStyles: true,
    useSharedStrings: false,
  });
  wb.creator = "Anand Rathi Wealth";
  wb.created = new Date();

  // ── Parameters ──────────────────────────────────────────────────────────
  const wsP = wb.addWorksheet("Parameters", {
    properties: { tabColor: { argb: THEME.maroon } },
    views: [{ showGridLines: false }],
  });
  wsP.getColumn(1).width = 34;
  wsP.getColumn(2).width = 22;

  const titleRow = wsP.addRow([`Simulated ${indexLabel} Paths · Parameters`, ""]);
  titleRow.getCell(1).font = { bold: true, size: 14, color: { argb: "FFFFFFFF" }, name: FONT };
  titleRow.getCell(1).fill = fill(THEME.maroon);
  titleRow.getCell(2).fill = fill(THEME.maroon);
  titleRow.commit();

  const sub = wsP.addRow([
    `${nPaths.toLocaleString("en-IN")} paths · ${nSessions.toLocaleString("en-IN")} trading dates · tenor ${tenorDays} days`,
    "",
  ]);
  sub.getCell(1).font = { size: 10, color: { argb: THEME.ink }, name: FONT };
  sub.getCell(1).fill = fill(THEME.gold);
  sub.getCell(2).fill = fill(THEME.gold);
  sub.commit();

  const hdr = wsP.addRow(["Parameter", "Value"]);
  hdr.eachCell((cell) => {
    cell.font = { bold: true, size: 9, color: { argb: "FFFFFFFF" }, name: FONT };
    cell.fill = fill(THEME.maroon);
  });
  hdr.commit();

  const paramRows: Array<[string, string | number, string | undefined]> = [
    [`Current ${indexLabel} Spot`, params.spot0, "#,##0.000"],
    ["Daily Average Return (μ)", params.meanReturn, "0.000%"],
    ["Daily Standard Deviation (σ)", params.stdDev, "0.000%"],
    ["Drift (μ − ½σ²)", params.drift, "0.000%"],
    ["Ann. μ (×252)", params.meanReturn * 252, "0.000%"],
    ["Ann. σ (×√252)", params.stdDev * Math.sqrt(252), "0.000%"],
    ["Ann. Drift (×252)", params.drift * 252, "0.000%"],
    ["μ / σ mode", params.mode, undefined],
    ["Estimation Start", deskDate(params.firstDate), undefined],
    ["Estimation End", deskDate(params.lastDate), undefined],
    ["Horizon Start", deskDate(simulationStart), undefined],
    ["Horizon End", deskDate(simulationEnd), undefined],
    ["Number Of Paths", nPaths, "#,##0"],
    ["Number Of Trading Dates", nSessions, "#,##0"],
    ["Tenor (calendar days)", tenorDays, "#,##0"],
    ["Underlying", indexLabel, undefined],
  ];

  paramRows.forEach(([label, value, fmt], i) => {
    const row = wsP.addRow([label, value]);
    const band = i % 2 === 0 ? THEME.white : THEME.ivory;
    row.getCell(1).font = { size: 9, color: { argb: THEME.ink }, name: FONT };
    row.getCell(2).font = { size: 9, color: { argb: THEME.ink }, name: FONT };
    row.getCell(1).fill = fill(band);
    row.getCell(2).fill = fill(band);
    if (typeof value === "number" && fmt) row.getCell(2).numFmt = fmt;
    row.commit();
  });
  await wsP.commit();

  // ── Simulated Paths ─────────────────────────────────────────────────────
  const ws = wb.addWorksheet(`Simulated ${indexLabel}`, {
    properties: { tabColor: { argb: THEME.gold } },
    views: [{ state: "frozen", xSplit: 3, ySplit: 1, showGridLines: false }],
  });
  ws.getColumn(1).width = 10;
  ws.getColumn(2).width = 14;
  ws.getColumn(3).width = 14;

  const header = ws.addRow(["Path", "Start Date", "End Date", ...dates.map(deskDate)]);
  header.eachCell((cell) => {
    cell.font = { bold: true, size: 8, color: { argb: "FFFFFFFF" }, name: FONT };
    cell.fill = fill(THEME.maroon);
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  });
  header.height = 28;
  header.commit();

  const scratch = new Float64Array(nSessions);
  const startLabel = deskDate(simulationStart);
  const endLabel = deskDate(simulationEnd);
  const terminals = new Float64Array(nPaths);

  const bandCount = Math.min(96, nSessions);
  const bandIdx: number[] = [];
  for (let i = 0; i < bandCount; i++) {
    bandIdx.push(Math.round((i * (nSessions - 1)) / Math.max(1, bandCount - 1)));
  }
  const bandCols: Float64Array[] = bandIdx.map(() => new Float64Array(nPaths));

  const yieldEvery = 200;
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

    const rowVals: Array<string | number> = [pathId, startLabel, endLabel];
    for (let t = 0; t < nSessions; t++) rowVals.push(Math.round(spots[t]! * 100) / 100);
    const row = ws.addRow(rowVals);
    row.getCell(1).numFmt = "0";
    for (let c = 4; c <= 3 + nSessions; c++) row.getCell(c).numFmt = "#,##0.00";
    row.commit();

    if (typeof window !== "undefined" && (p + 1) % yieldEvery === 0) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }
  await ws.commit();

  // ── Terminals ───────────────────────────────────────────────────────────
  const wsT = wb.addWorksheet("Terminals", {
    properties: { tabColor: { argb: THEME.maroon } },
    views: [{ state: "frozen", ySplit: 1, showGridLines: false }],
  });
  wsT.getColumn(1).width = 12;
  wsT.getColumn(2).width = 16;
  const tHdr = wsT.addRow(["Path", `Terminal ${indexLabel}`]);
  tHdr.eachCell((cell) => {
    cell.font = { bold: true, size: 9, color: { argb: "FFFFFFFF" }, name: FONT };
    cell.fill = fill(THEME.maroon);
  });
  tHdr.commit();
  for (let p = 0; p < nPaths; p++) {
    const row = wsT.addRow([p + 1, terminals[p]]);
    row.getCell(2).numFmt = "#,##0.00";
    row.commit();
  }
  await wsT.commit();

  // ── Bands ───────────────────────────────────────────────────────────────
  const wsB = wb.addWorksheet("Percentile Bands", {
    properties: { tabColor: { argb: THEME.gold } },
    views: [{ state: "frozen", ySplit: 1, showGridLines: false }],
  });
  wsB.getColumn(1).width = 8;
  wsB.getColumn(2).width = 14;
  for (let c = 3; c <= 7; c++) wsB.getColumn(c).width = 14;
  const bHdr = wsB.addRow(["Day", "Date", "P5", "P25", "P50", "P75", "P95"]);
  bHdr.eachCell((cell) => {
    cell.font = { bold: true, size: 9, color: { argb: "FFFFFFFF" }, name: FONT };
    cell.fill = fill(THEME.maroon);
  });
  bHdr.commit();

  for (let j = 0; j < bandIdx.length; j++) {
    const sorted = Float64Array.from(bandCols[j]!);
    sorted.sort();
    const dayIndex = bandIdx[j]!;
    const row = wsB.addRow([
      dayIndex + 1,
      deskDate(dates[dayIndex]!),
      percentileSorted(sorted, 0.05),
      percentileSorted(sorted, 0.25),
      percentileSorted(sorted, 0.5),
      percentileSorted(sorted, 0.75),
      percentileSorted(sorted, 0.95),
    ]);
    for (let c = 3; c <= 7; c++) row.getCell(c).numFmt = "#,##0.00";
    row.commit();
  }

  const foot = wsB.addRow([
    "Anand Rathi Wealth · Structured Products Forwardtester · GBM Monte Carlo. Not investment advice.",
    "",
    "",
    "",
    "",
    "",
    "",
  ]);
  foot.eachCell((cell) => {
    cell.font = { size: 8, italic: true, color: { argb: THEME.muted }, name: FONT };
    cell.fill = fill(THEME.parchment);
  });
  foot.commit();
  await wsB.commit();

  await wb.commit();
  const buf = await result();
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

export async function downloadPathsWorkbook(req: PathGenerateRequest): Promise<void> {
  const buffer = await buildPathsWorkbook(req);
  const fileName = exportFileName(req);
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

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
