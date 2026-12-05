/**
 * Product master reader. Accepts either
 *   - the desk master in the Book2 layout, where Coupon is a live Excel formula of the
 *     underlying return column (F3), or
 *   - the sample template from /api/template, where Payoff Formula is text in Z.
 * Columns are found by header text on any of the first 30 rows of the first sheet that has
 * a Product Code header, so extra columns, title rows and column order never matter.
 */
import type ExcelJS from "exceljs";

import { parseDeskDate } from "@/lib/dates";
import { checkPayoff, FormulaError, normalizeFormula } from "@/lib/engine/formula";
import type { Product, Underlying } from "@/lib/types";

export type ParseIssue = { row: number; productCode?: string; level: "error" | "warning"; message: string };

export type ParsedMaster = {
  products: Product[];
  issues: ParseIssue[];
  sheet: string;
  headerRow: number;
  layout: "book2" | "template";
};

type Field = "productCode" | "finalExpiries" | "initialLevel" | "issuePrice" | "payoff" | "debtComponent" | "maturityDate" | "underlying" | "underlyingReturn";

const HEADERS: Record<Field, (h: string) => boolean> = {
  productCode: (h) => h === "productcode" || h === "productcodeseries",
  finalExpiries: (h) => ["finalexpiries", "finalexpiry", "finalexpirydates", "observationdates", "averagingdates", "finalobservationdates"].includes(h),
  initialLevel: (h) => h === "initiallevel" || h.startsWith("initiallevel"),
  issuePrice: (h) => h.startsWith("issueprice"),
  payoff: (h) => ["payoffformula", "payoff", "coupon", "couponformula", "formula", "formulae"].includes(h),
  debtComponent: (h) => h === "debtcomponent",
  maturityDate: (h) => h === "maturitydate" || h === "maturity",
  underlying: (h) => h === "underlying" || h === "underlyingindex" || h === "index",
  underlyingReturn: (h) => h === "underlyingreturn" || h === "underlyingperformance",
};

const REQUIRED: Field[] = ["productCode", "finalExpiries", "initialLevel", "issuePrice", "payoff", "maturityDate"];

const LABEL: Record<Field, string> = {
  productCode: "Product Code",
  finalExpiries: "Final Expiries",
  initialLevel: "Initial Level",
  issuePrice: "Issue Price",
  payoff: "Payoff Formula",
  debtComponent: "Debt Component",
  maturityDate: "Maturity Date",
  underlying: "Underlying",
  underlyingReturn: "Underlying Return",
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

type CellV = ExcelJS.CellValue;

/** Plain value of a cell: formula result, rich text joined, hyperlink text. */
function plain(v: CellV): unknown {
  if (v == null) return null;
  if (typeof v !== "object" || v instanceof Date) return v;
  const o = v as unknown as Record<string, unknown>;
  if ("result" in o) return plain(o.result as CellV);
  if ("richText" in o && Array.isArray(o.richText)) return (o.richText as Array<{ text: string }>).map((r) => r.text).join("");
  if ("text" in o) return o.text;
  if ("error" in o) return null;
  return null;
}

function formulaOf(cell: ExcelJS.Cell): string | null {
  const v = cell.value as unknown;
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const f = (cell as unknown as { formula?: string }).formula;
    if (typeof f === "string" && f.trim()) return f;
    const o = v as Record<string, unknown>;
    if (typeof o.formula === "string") return o.formula;
  }
  return null;
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[,₹\s]/g, ""));
    return v.trim() && Number.isFinite(n) ? n : null;
  }
  return null;
}

function text(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
}

function parseUnderlying(raw: string): Underlying | null {
  const s = raw.toLowerCase();
  if (!s) return null;
  if (s.includes("sensex") || s.includes("bse")) return "sensex";
  if (s.includes("nifty") || s.includes("nse")) return "nifty";
  return null;
}

/** Sensex series carry SX in the code, the desk naming convention. */
export function inferUnderlying(code: string, initialLevel: number): Underlying {
  if (/SX/i.test(code)) return "sensex";
  return initialLevel > 50000 ? "sensex" : "nifty";
}

function parseExpiries(v: unknown): { dates: string[]; bad: string[] } {
  if (v instanceof Date || typeof v === "number") {
    const d = parseDeskDate(v);
    return d ? { dates: [d], bad: [] } : { dates: [], bad: [String(v)] };
  }
  const parts = text(v)
    .split(/[,;\n|]+|\band\b/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const dates: string[] = [];
  const bad: string[] = [];
  for (const p of parts) {
    const d = parseDeskDate(p);
    if (d) dates.push(d);
    else bad.push(p);
  }
  return { dates: [...new Set(dates)].sort(), bad };
}

function colLetter(col: number): string {
  let n = col;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export async function parseProductWorkbook(data: ArrayBuffer | Uint8Array): Promise<ParsedMaster> {
  const mod = await import("exceljs");
  const Excel = (mod as unknown as { default?: typeof ExcelJS }).default ?? (mod as unknown as typeof ExcelJS);
  const wb = new Excel.Workbook();
  const buf = data instanceof Uint8Array ? data : new Uint8Array(data);
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new Error("The file is not a readable .xlsx workbook");
  }

  let ws: ExcelJS.Worksheet | null = null;
  let headerRow = 0;
  let cols: Partial<Record<Field, number>> = {};
  for (const sheet of wb.worksheets) {
    const last = Math.min(sheet.rowCount, 30);
    for (let r = 1; r <= last; r++) {
      const found: Partial<Record<Field, number>> = {};
      sheet.getRow(r).eachCell({ includeEmpty: false }, (cell, c) => {
        const h = norm(text(plain(cell.value)));
        for (const f of Object.keys(HEADERS) as Field[]) if (found[f] == null && HEADERS[f](h)) found[f] = c;
      });
      if (found.productCode != null && found.finalExpiries != null) {
        ws = sheet;
        headerRow = r;
        cols = found;
        break;
      }
    }
    if (ws) break;
  }
  if (!ws) throw new Error("No sheet has both a Product Code and a Final Expiries header in its first 30 rows");
  const missing = REQUIRED.filter((f) => cols[f] == null);
  if (missing.length) throw new Error(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.map((f) => LABEL[f]).join(", ")}`);

  const returnColumn = cols.underlyingReturn != null ? colLetter(cols.underlyingReturn) : undefined;
  const issues: ParseIssue[] = [];
  const products: Product[] = [];
  const seen = new Map<string, number>();
  let layout: ParsedMaster["layout"] = "template";

  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const cell = (f: Field) => row.getCell(cols[f]!);
    const code = text(plain(cell("productCode").value));
    if (!code) continue;
    const err = (message: string) => issues.push({ row: r, productCode: code, level: "error", message });
    const warn = (message: string) => issues.push({ row: r, productCode: code, level: "warning", message });

    const key = code.toUpperCase();
    if (seen.has(key)) {
      err(`Duplicate Product Code, first seen on row ${seen.get(key)}`);
      continue;
    }
    seen.set(key, r);

    const { dates, bad } = parseExpiries(plain(cell("finalExpiries").value));
    if (bad.length) err(`Final Expiries has dates that cannot be read: ${bad.slice(0, 3).join(", ")}`);
    if (!dates.length) err("Final Expiries is empty");

    const initialLevel = num(plain(cell("initialLevel").value));
    if (initialLevel == null || initialLevel <= 0) err("Initial Level must be a positive number");
    const issuePrice = num(plain(cell("issuePrice").value));
    if (issuePrice == null || issuePrice <= 0) err("Issue Price must be a positive number");

    let debtComponent = issuePrice ?? 0;
    if (cols.debtComponent != null) {
      const raw = plain(cell("debtComponent").value);
      if (raw != null && text(raw) !== "") {
        const d = num(raw);
        if (d == null || d < 0) err("Debt Component must be zero or a positive number");
        else debtComponent = d;
      }
    }

    const maturityDate = parseDeskDate(plain(cell("maturityDate").value));
    if (!maturityDate) err("Maturity Date cannot be read");

    let payoff = "";
    const pc = cell("payoff");
    const live = formulaOf(pc);
    try {
      if (live) {
        layout = "book2";
        payoff = normalizeFormula(live, returnColumn);
      } else {
        const t = text(plain(pc.value));
        if (!t) throw new FormulaError("Payoff Formula is empty");
        if (num(t) != null) throw new FormulaError("Payoff Formula is a number; write the coupon as a formula of Z");
        payoff = normalizeFormula(t, returnColumn);
      }
      const bad2 = checkPayoff(payoff);
      if (bad2) err(`Payoff Formula: ${bad2}`);
    } catch (e) {
      err(`Payoff Formula: ${e instanceof Error ? e.message : String(e)}`);
    }

    let underlying: Underlying | null = null;
    if (cols.underlying != null) {
      const raw = text(plain(cell("underlying").value));
      underlying = parseUnderlying(raw);
      if (raw && !underlying) err(`Underlying "${raw}" is neither Nifty nor Sensex`);
    }
    if (!underlying && initialLevel) underlying = inferUnderlying(code, initialLevel);

    if (initialLevel && underlying === "nifty" && initialLevel > 50000) warn("Initial Level looks like a Sensex level for a Nifty product");
    if (initialLevel && underlying === "sensex" && initialLevel < 40000) warn("Initial Level looks like a Nifty level for a Sensex product");
    if (maturityDate && dates.length && dates[dates.length - 1]! > maturityDate) warn("The last Final Expiry is after the Maturity Date");

    if (issues.some((i) => i.row === r && i.level === "error")) continue;
    products.push({
      productCode: code,
      underlying: underlying!,
      finalExpiries: dates,
      initialLevel: initialLevel!,
      issuePrice: issuePrice!,
      payoffFormula: payoff,
      debtComponent,
      maturityDate: maturityDate!,
    });
  }
  if (!products.length && !issues.length) throw new Error("The sheet has a header row but no product rows");
  return { products, issues, sheet: ws.name, headerRow, layout };
}
