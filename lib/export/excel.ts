/**
 * Anand Rathi desk Excel format, the same language as the Unwinding Calculator exports:
 * logo wash, gold rule, maroon title band, gold subtitle, ink eyebrow, optional fact
 * block, maroon header row with gold borders, ivory banding, frozen header, filter,
 * native numbers and dates, and the desk disclaimer.
 *
 * buildWorkbook is Node safe. downloadWorkbook is the browser wrapper.
 */
import type ExcelJS from "exceljs";

import { isoToExcelDate } from "@/lib/dates";
import type { Column, ColumnKind } from "@/lib/format";
import { anchorLogo } from "@/lib/export/logo";
import { computeMergeGroups } from "@/lib/merge";

export const THEME = {
  maroon: "FF7A1E2C",
  maroonDeep: "FF5C1622",
  gold: "FFD4B24C",
  goldSoft: "FFF6EDCF",
  goldPale: "FFFCF8EE",
  ivory: "FFFAF7EF",
  parchment: "FFF8F4EA",
  white: "FFFFFFFF",
  ink: "FF1C1917",
  inkSoft: "FF44403C",
  muted: "FF78716C",
  label: "FFF3EFE6",
  border: "FFE7E1CF",
  rule: "FFC9B88A",
} as const;

const FONT = "Calibri";
const EYEBROW = "Anand Rathi Wealth  Structured Products Forwardtester";
export const DISCLAIMER =
  "The information provided in this communication is a reproduction of factual details and a model forward test on simulated index paths. No part of the information provided herein should be construed as investment advice by ARWL and or its employees. Investors and clients must make their own investment decisions based on their own specific investment objectives and financial position. This communication does not constitute an offer or solicitation for the purchase or sale of any financial instrument or security.";

export type FactValue = string | number | null | undefined;
export type Fact = { label: string; value: FactValue; kind: ColumnKind };

export type AnySheet = SheetSpec<any>;

export type SheetSpec<T = unknown> = {
  name: string;
  title: string;
  subtitle: string;
  facts?: Fact[];
  columns: Column<T>[];
  rows: T[];
};

const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin = (argb: string = THEME.border): Partial<ExcelJS.Border> => ({ style: "thin", color: { argb } });
const box = (argb: string = THEME.border): Partial<ExcelJS.Borders> => ({
  top: thin(argb),
  left: thin(argb),
  bottom: thin(argb),
  right: thin(argb),
});

export function numFmt(kind: ColumnKind): string | undefined {
  switch (kind) {
    case "rupee":
      return '"₹"#,##0.00;-"₹"#,##0.00';
    case "pct":
      return "0.00%";
    case "pct4":
      return "0.0000%";
    case "int":
      return "#,##0";
    case "num2":
      return "#,##0.00";
    case "num4":
      return "#,##0.0000";
    case "num6":
      return "#,##0.000000";
    case "date":
      return "dd-mmm-yyyy";
    default:
      return undefined;
  }
}

function writeValue(cell: ExcelJS.Cell, kind: ColumnKind, v: FactValue) {
  if (v == null || v === "" || (typeof v === "number" && !Number.isFinite(v))) {
    cell.value = "-";
    return;
  }
  if (kind === "date" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    cell.value = isoToExcelDate(v);
    cell.numFmt = "dd-mmm-yyyy";
    return;
  }
  if (typeof v === "number") {
    cell.value = Object.is(v, -0) ? 0 : v;
    const fmt = numFmt(kind);
    if (fmt) cell.numFmt = fmt;
    return;
  }
  cell.value = v;
}

function displayLength(kind: ColumnKind, v: FactValue): number {
  if (v == null || v === "") return 1;
  if (kind === "date") return 12;
  if (typeof v === "number") {
    const abs = Math.abs(v);
    const digits = abs >= 1 ? Math.floor(Math.log10(abs)) + 1 : 1;
    const groups = Math.floor((digits - 1) / 2);
    const dp = kind === "int" ? 0 : kind === "num4" || kind === "pct4" ? 4 : kind === "num6" ? 6 : 2;
    return digits + groups + dp + 3;
  }
  return String(v).length;
}

function masthead(sheet: ExcelJS.Worksheet, row: number, toCol: number, title: string, subtitle: string): number {
  sheet.mergeCells(row, 1, row, toCol);
  sheet.getCell(row, 1).fill = fill(THEME.gold);
  sheet.getRow(row).height = 5;

  sheet.mergeCells(row + 1, 1, row + 1, toCol);
  const banner = sheet.getCell(row + 1, 1);
  banner.value = title;
  banner.fill = fill(THEME.maroonDeep);
  banner.font = { bold: true, size: 18, color: { argb: THEME.white }, name: FONT };
  banner.alignment = { vertical: "middle", horizontal: "left" };
  sheet.getRow(row + 1).height = 36;

  sheet.mergeCells(row + 2, 1, row + 2, toCol);
  const sub = sheet.getCell(row + 2, 1);
  sub.value = subtitle;
  sub.fill = fill(THEME.gold);
  sub.font = { bold: true, size: 10, color: { argb: THEME.ink }, name: FONT };
  sub.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
  sheet.getRow(row + 2).height = 22;

  sheet.mergeCells(row + 3, 1, row + 3, toCol);
  const eye = sheet.getCell(row + 3, 1);
  eye.value = EYEBROW;
  eye.fill = fill(THEME.parchment);
  eye.font = { size: 8, italic: true, color: { argb: THEME.muted }, name: FONT };
  eye.border = { bottom: thin(THEME.rule) };
  sheet.getRow(row + 3).height = 16;
  return row + 5;
}

function factBlock(sheet: ExcelJS.Worksheet, row: number, facts: Fact[], toCol: number): number {
  let r = row;
  const valueTo = Math.max(2, Math.min(toCol, 4));
  facts.forEach((f, i) => {
    const label = sheet.getCell(r, 1);
    label.value = f.label;
    label.font = { bold: true, size: 10, color: { argb: THEME.inkSoft }, name: FONT };
    label.fill = fill(THEME.label);
    label.border = box();
    if (valueTo > 2) sheet.mergeCells(r, 2, r, valueTo);
    const cell = sheet.getCell(r, 2);
    writeValue(cell, f.kind, f.value);
    cell.font = { size: 10, color: { argb: THEME.ink }, name: FONT };
    cell.fill = fill(i % 2 === 0 ? THEME.white : THEME.ivory);
    cell.alignment = { horizontal: "left", vertical: "middle" };
    cell.border = box();
    sheet.getRow(r).height = 18;
    r += 1;
  });
  return r + 1;
}

export async function buildWorkbook(sheets: AnySheet[], logoBase64?: string | null): Promise<ExcelJS.Workbook> {
  const mod = await import("exceljs");
  const Excel = (mod as unknown as { default?: typeof ExcelJS }).default ?? (mod as unknown as typeof ExcelJS);
  const wb = new Excel.Workbook();
  wb.creator = "Anand Rathi Wealth";
  wb.created = new Date();

  for (const spec of sheets) {
    const cols = spec.columns;
    const toCol = Math.max(cols.length, 6);
    const sheet = wb.addWorksheet(spec.name.slice(0, 31), {
      views: [{ showGridLines: false }],
      properties: { defaultRowHeight: 16 },
    });

    let row = 1;
    if (logoBase64) {
      for (let r = 1; r <= 3; r++) for (let c = 1; c <= toCol; c++) sheet.getCell(r, c).fill = fill(THEME.goldPale);
      sheet.getRow(1).height = 30;
      sheet.getRow(2).height = 18;
      sheet.getRow(3).height = 6;
      row = 4;
    }
    row = masthead(sheet, row, toCol, spec.title, spec.subtitle);
    if (spec.facts?.length) row = factBlock(sheet, row, spec.facts, toCol);

    const headerRow = row;
    const header = sheet.getRow(headerRow);
    cols.forEach((c, i) => {
      const cell = header.getCell(i + 1);
      cell.value = c.label;
      cell.fill = fill(THEME.maroonDeep);
      cell.font = { bold: true, size: 9, color: { argb: THEME.white }, name: FONT };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = box(THEME.gold);
    });
    header.height = 30;

    const widths = cols.map((c) => Math.min(28, Math.max(10, Math.ceil(c.label.length * 0.75))));
    spec.rows.forEach((item, ri) => {
      const wsRow = sheet.getRow(headerRow + 1 + ri);
      const band = ri % 2 === 0 ? THEME.white : THEME.ivory;
      cols.forEach((c, ci) => {
        const v = c.value(item);
        const cell = wsRow.getCell(ci + 1);
        writeValue(cell, c.kind, v);
        cell.font = { size: 9, color: { argb: THEME.ink }, name: FONT, bold: ci === 0 };
        cell.fill = fill(band);
        cell.alignment = { vertical: "top", horizontal: c.kind === "text" ? "left" : "right" };
        cell.border = box();
        widths[ci] = Math.max(widths[ci]!, Math.min(40, displayLength(c.kind, v) + 2));
      });
    });
    widths.forEach((w, i) => (sheet.getColumn(i + 1).width = w));

    // Vertical merges of repeated values, nested left to right, as on screen.
    // ExcelJS checks each new merge against every existing one, which is quadratic over
    // thousands of merges. These runs never overlap by construction, so each merge is
    // registered against an empty index and folded back: linear time, same workbook.
    const groups = computeMergeGroups(spec.rows, cols);
    const internal = sheet as unknown as { _merges: Record<string, unknown> };
    const allMerges = internal._merges;
    groups.forEach((g, ci) => {
      if (!g) return;
      for (let i = 0; i < spec.rows.length; i++) {
        if (g.start[i] !== i) continue;
        const last = g.end[i]! - 1;
        if (last > i) {
          internal._merges = {};
          sheet.mergeCells(headerRow + 1 + i, ci + 1, headerRow + 1 + last, ci + 1);
          Object.assign(allMerges, internal._merges);
          const cell = sheet.getCell(headerRow + 1 + i, ci + 1);
          cell.alignment = { ...(cell.alignment ?? {}), vertical: "top" };
        }
      }
    });
    internal._merges = allMerges;

    if (spec.rows.length) {
      sheet.autoFilter = {
        from: { row: headerRow, column: 1 },
        to: { row: headerRow + spec.rows.length, column: cols.length },
      };
    }
    sheet.views = [{ state: "frozen", ySplit: headerRow, xSplit: 1, showGridLines: false }];

    const discRow = headerRow + spec.rows.length + 2;
    sheet.mergeCells(discRow, 1, discRow, toCol);
    const disc = sheet.getCell(discRow, 1);
    disc.value = DISCLAIMER;
    disc.font = { size: 8, italic: true, color: { argb: THEME.muted }, name: FONT };
    disc.alignment = { wrapText: true, vertical: "top" };
    disc.fill = fill(THEME.parchment);
    sheet.getRow(discRow).height = 48;
    if (logoBase64) anchorLogo(wb, sheet, logoBase64);
  }
  return wb;
}

let logoCache: string | null = null;

async function fetchLogo(): Promise<string | null> {
  if (logoCache) return logoCache;
  try {
    const res = await fetch("/brand/arwl-logo.png");
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    logoCache = btoa(bin);
    return logoCache;
  } catch {
    return null;
  }
}

/** Browser download. File names use words and dashes only. */
export async function downloadWorkbook(fileName: string, sheets: AnySheet[]): Promise<void> {
  const wb = await buildWorkbook(sheets, await fetchLogo());
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "")}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
