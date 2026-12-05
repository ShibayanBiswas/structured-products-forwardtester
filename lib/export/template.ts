/**
 * Upload template: desk masthead above a plain table, dark bold headers, thin borders. It
 * carries the current product master (or three worked examples), so the desk edits it and
 * uploads it straight back. The headers are the ones lib/workbook/parse.ts reads; a Read Me
 * sheet documents every column and the formula syntax.
 */
import type ExcelJS from "exceljs";

import { isoToExcelDate } from "@/lib/dates";
import { anchorLogo } from "@/lib/export/logo";
import { UNDERLYING_LABEL, type Product } from "@/lib/types";

const FONT = "Calibri";
const GOLD_PALE = "FFFCF8EE";
const MAROON_DEEP = "FF5C1622";
const GOLD = "FFD4B24C";
const INK = "FF1C1917";
const MUTED = "FF78716C";
const GRAY = "FFBFBFBF";

export const SAMPLE_PRODUCTS: Product[] = [
  {
    productCode: "SAMPLE-NIFTY-Series I",
    underlying: "nifty",
    finalExpiries: ["2029-06-26", "2029-07-31", "2029-08-28"],
    initialLevel: 25700,
    issuePrice: 125000,
    payoffFormula: "IF(Z>=-15%,MIN(100%,MAX(0%,(Z-8%))+MAX(0%,(Z-30%)*2500%)),MAX(-100%,MAX((-30%*1.1),Z*1.1)+MIN(0%,(Z+30%)*0.1)))",
    debtComponent: 125000,
    maturityDate: "2030-01-15",
  },
  {
    productCode: "SAMPLE-SPSX-Series I",
    underlying: "sensex",
    finalExpiries: ["2030-01-29", "2030-04-30", "2030-07-30"],
    initialLevel: 83800,
    issuePrice: 100000,
    payoffFormula: "IF(Z>=39%,108%,IF(Z>=32%,47%,IF(Z>=-20%,0%,IF(Z>=-30%,Z*1.6,(-48%+(Z+30%)*0.6)))))",
    debtComponent: 100000,
    maturityDate: "2030-12-20",
  },
  {
    productCode: "SAMPLE-NIFTY-Debt Split",
    underlying: "nifty",
    finalExpiries: ["2028-09-26", "2028-10-31", "2028-11-28", "2028-12-26"],
    initialLevel: 25700,
    issuePrice: 125000,
    payoffFormula: "IF(Z>=0%,MIN(60%,Z*1.5),MAX(-100%,Z))",
    debtComponent: 98000,
    maturityDate: "2029-04-10",
  },
];

type Col = { header: string; width: number; value: (p: Product, row: number) => ExcelJS.CellValue; fmt?: string };

const COLS: Col[] = [
  { header: "Product Code", width: 30, value: (p) => p.productCode },
  { header: "Underlying", width: 12, value: (p) => UNDERLYING_LABEL[p.underlying] },
  { header: "Final Expiries", width: 46, value: (p) => p.finalExpiries.map(shortDate).join(",") },
  { header: "Initial Level", width: 14, value: (p) => p.initialLevel, fmt: "#,##0.00" },
  { header: "Issue Price", width: 16, value: (p) => p.issuePrice, fmt: '"₹"#,##0.00' },
  { header: "Payoff Formula", width: 90, value: (p) => p.payoffFormula },
  { header: "Debt Component", width: 16, value: (p) => p.debtComponent, fmt: '"₹"#,##0.00' },
  { header: "Derivatives Component", width: 20, value: (p, r) => ({ formula: `E${r}-G${r}`, result: p.issuePrice - p.debtComponent }), fmt: '"₹"#,##0.00' },
  { header: "Maturity Date", width: 15, value: (p) => isoToExcelDate(p.maturityDate), fmt: "dd-mmm-yyyy" },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}-${MONTHS[Number(m) - 1]}-${y!.slice(2)}`;
}

const README: Array<[string, string]> = [
  ["Product Code", "Required and unique. Sensex products carry SX in the code; the Underlying column overrides that rule when filled."],
  ["Underlying", "Nifty or Sensex. Blank means: Sensex when the code has SX, Nifty otherwise."],
  ["Final Expiries", "Required. The averaging dates of the Final Fixing Level, comma separated, as 24-Feb-26 or 2026-02-24. The Final Fixing Level is the average of the index on these dates."],
  ["Initial Level", "Required. Index level the Underlying Return is measured from: Underlying Return = Final Fixing Level / Initial Level − 1."],
  ["Issue Price", "Required. Issue Price per debenture (FV × Upcapture). Final Value = Issue Price × (1 + Coupon)."],
  ["Payoff Formula", "Required. The coupon as an Excel formula of Z, the Underlying Return. IF, MIN, MAX, AND, OR, NOT, ABS, ROUND, + − * / ^, comparisons and percent literals such as 15% are supported. A live Excel formula that refers to an Underlying Return column (the desk master layout) is also read."],
  ["Debt Component", "Optional. Debt redeemed per debenture at maturity, discounted at the Debt Discount Rate. Blank means the Issue Price (the current dummy value)."],
  ["Derivatives Component", "Not read. Shown as Issue Price − Debt Component at issue. In a forward test the Derivative Component is Final Value − Debt Component, discounted at the Derivative Discount Rate."],
  ["Maturity Date", "Required. Residual Time = max(0, Maturity Date − Valuation Date) in days."],
  ["Upload", "Upload page: drop the workbook, read the validation and the changes against the live master, then enter the Desk Key to publish. Nothing is written when any row has an error."],
];

function masthead(ws: ExcelJS.Worksheet, width: number, title: string, subtitle: string, logo: string | null): number {
  let r = 1;
  if (logo) {
    for (let rr = 1; rr <= 3; rr++) for (let c = 1; c <= width; c++) ws.getCell(rr, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: GOLD_PALE } };
    ws.getRow(1).height = 30;
    ws.getRow(2).height = 18;
    ws.getRow(3).height = 6;
    r = 4;
  }
  ws.mergeCells(r, 1, r, width);
  ws.getCell(r, 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: GOLD } };
  ws.getRow(r).height = 5;
  ws.mergeCells(r + 1, 1, r + 1, width);
  const banner = ws.getCell(r + 1, 1);
  banner.value = title;
  banner.fill = { type: "pattern", pattern: "solid", fgColor: { argb: MAROON_DEEP } };
  banner.font = { bold: true, size: 16, color: { argb: "FFFFFFFF" }, name: FONT };
  banner.alignment = { vertical: "middle" };
  ws.getRow(r + 1).height = 30;
  ws.mergeCells(r + 2, 1, r + 2, width);
  const sub = ws.getCell(r + 2, 1);
  sub.value = subtitle;
  sub.font = { italic: true, size: 9, color: { argb: MUTED }, name: FONT };
  ws.getRow(r + 2).height = 18;
  return r + 4;
}

const border: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: GRAY } },
  left: { style: "thin", color: { argb: GRAY } },
  bottom: { style: "thin", color: { argb: GRAY } },
  right: { style: "thin", color: { argb: GRAY } },
};

export async function buildUploadTemplate(products: Product[], logo: string | null, subtitle: string): Promise<ExcelJS.Workbook> {
  const mod = await import("exceljs");
  const Excel = (mod as unknown as { default?: typeof ExcelJS }).default ?? (mod as unknown as typeof ExcelJS);
  const wb = new Excel.Workbook();
  wb.creator = "Anand Rathi Wealth";
  wb.created = new Date();

  const ws = wb.addWorksheet("Product Master", { views: [{ showGridLines: false }] });
  const head = masthead(ws, COLS.length, "Product Master Upload Template", subtitle, logo);
  COLS.forEach((c, i) => {
    const cell = ws.getCell(head, i + 1);
    cell.value = c.header;
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" }, name: FONT };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: MAROON_DEEP } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = border;
    ws.getColumn(i + 1).width = c.width;
  });
  ws.getRow(head).height = 30;
  products.forEach((p, ri) => {
    const r = head + 1 + ri;
    COLS.forEach((c, ci) => {
      const cell = ws.getCell(r, ci + 1);
      cell.value = c.value(p, r);
      cell.font = { size: 10, color: { argb: INK }, name: FONT, bold: ci === 0 };
      cell.border = border;
      if (c.fmt) cell.numFmt = c.fmt;
      cell.alignment = { vertical: "top", horizontal: typeof cell.value === "number" ? "right" : "left" };
    });
  });
  ws.views = [{ state: "frozen", ySplit: head, xSplit: 1, showGridLines: false }];
  ws.autoFilter = { from: { row: head, column: 1 }, to: { row: head + Math.max(1, products.length), column: COLS.length } };
  if (logo) anchorLogo(wb, ws, logo);

  const rm = wb.addWorksheet("Read Me", { views: [{ showGridLines: false }] });
  const rh = masthead(rm, 2, "How To Fill The Product Master", "One row per product. Column order and extra columns do not matter; headers do.", logo);
  rm.getColumn(1).width = 26;
  rm.getColumn(2).width = 120;
  ["Column", "Rule"].forEach((h, i) => {
    const cell = rm.getCell(rh, i + 1);
    cell.value = h;
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" }, name: FONT };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: MAROON_DEEP } };
    cell.border = border;
  });
  README.forEach(([k, v], i) => {
    const a = rm.getCell(rh + 1 + i, 1);
    const b = rm.getCell(rh + 1 + i, 2);
    a.value = k;
    b.value = v;
    a.font = { bold: true, size: 10, color: { argb: INK }, name: FONT };
    b.font = { size: 10, color: { argb: INK }, name: FONT };
    b.alignment = { wrapText: true, vertical: "top" };
    a.alignment = { vertical: "top" };
    a.border = border;
    b.border = border;
  });
  if (logo) anchorLogo(wb, rm, logo);
  return wb;
}
