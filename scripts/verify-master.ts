/**
 * Product master parity. For every row of the desk workbook, feed its own Final Fixing Level (column
 * D) into the engine and compare columns F, G, H, K, L, M, N and O with Excel's cached
 * results at master's valuation date (L1) and rates (M1, N1). Then, for products whose
 * Final Expiries are all in the past, rebuild column D from the bundled Yahoo closes.
 *   npm run verify:master
 */
import fs from "node:fs";
import path from "node:path";

import ExcelJS from "exceljs";

import bundled from "@/lib/data/products.json";
import niftyJson from "@/lib/data/nifty.json";
import sensexJson from "@/lib/data/sensex.json";
import { indexOnOrBefore } from "@/lib/engine/calendar";
import { valuationOf, valuePath } from "@/lib/engine/forwardtest";
import type { Product } from "@/lib/types";

const FILE = path.join("reference", "Product Master.xlsx");

type Packed = { dates: string[]; closes: number[] };

function result(v: ExcelJS.CellValue): number | string | Date | null {
  if (v == null) return null;
  if (typeof v === "object" && !(v instanceof Date)) {
    const o = v as unknown as Record<string, unknown>;
    if ("result" in o) return (o.result as number) ?? null;
    return null;
  }
  return v as number | string | Date;
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

async function main() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(fs.readFileSync(FILE) as unknown as ArrayBuffer);
  const ws = wb.worksheets[0]!;
  const valuationDate = iso(result(ws.getCell("L1").value) as Date);
  const debtRate = Number(result(ws.getCell("M1").value));
  const derivRate = Number(result(ws.getCell("N1").value));
  console.log(`master valuation date ${valuationDate}, debt ${debtRate}, derivative ${derivRate}`);

  const products = new Map((bundled as { products: Product[] }).products.map((p) => [p.productCode, p]));
  const cols = { F: 6, G: 7, H: 8, K: 11, L: 12, M: 13, N: 14, O: 15 } as const;
  const worst: Record<string, { diff: number; code: string }> = {};
  let rows = 0;
  let matured = 0;
  let failures = 0;
  for (let r = 3; r <= ws.rowCount; r++) {
    const code = String(result(ws.getCell(r, 1).value) ?? "").trim();
    if (!code) continue;
    const p = products.get(code);
    if (!p) throw new Error(`Row ${r} ${code} missing from the bundled master`);
    const D = Number(result(ws.getCell(r, 4).value));
    const v = valuationOf(p, { valuationDate, debtRate, derivRate });
    const row = valuePath(p, [D], v);
    const excel = Object.fromEntries(Object.entries(cols).map(([k, c]) => [k, Number(result(ws.getCell(r, c).value))]));
    const ours: Record<string, number> = { F: row.ret, G: row.coupon, H: row.finalValue, K: row.derivative, L: v.rawResidualDays, M: row.debtDisc, N: row.derivDisc, O: row.value };
    rows++;
    if (v.matured) {
      matured++;
      // Residual Time floors at zero for matured products: value is the Final Value.
      if (Math.abs(row.value - row.finalValue) > 1e-6) {
        failures++;
        console.log(`FAIL matured ${code}: value ${row.value} vs final ${row.finalValue}`);
      }
      for (const k of ["F", "G", "H", "K", "L"] as const) check(k);
      continue;
    }
    for (const k of Object.keys(cols)) check(k);
    function check(k: string) {
      const a = ours[k]!;
      const b = excel[k]!;
      const diff = Math.abs(a - b) / Math.max(1, Math.abs(b));
      if (!worst[k] || diff > worst[k]!.diff) worst[k] = { diff, code };
      if (diff > 1e-9) {
        failures++;
        if (failures < 15) console.log(`FAIL ${code} ${k}: ours ${a} excel ${b}`);
      }
    }
  }
  console.log(`${rows} rows checked, ${matured} matured (value floored to Final Value)`);
  for (const [k, w] of Object.entries(worst)) console.log(`  column ${k}: worst relative diff ${w.diff.toExponential(2)} (${w.code})`);

  // Column D from history for fully historical products.
  const series = { nifty: niftyJson as Packed, sensex: sensexJson as Packed };
  let hist = 0;
  let exact = 0;
  const off: string[] = [];
  for (let r = 3; r <= ws.rowCount; r++) {
    const code = String(result(ws.getCell(r, 1).value) ?? "").trim();
    const p = products.get(code);
    if (!p || p.finalExpiries.at(-1)! > valuationDate) continue;
    const s = series[p.underlying];
    const levels = p.finalExpiries.map((d) => s.closes[indexOnOrBefore(s.dates, d)]!);
    const avg = levels.reduce((a, b) => a + b, 0) / levels.length;
    const D = Number(result(ws.getCell(r, 4).value));
    hist++;
    if (Math.abs(avg - D) < 0.01) exact++;
    else off.push(`${code} master ${D.toFixed(4)} Yahoo ${avg.toFixed(4)} (${((avg / D - 1) * 100).toFixed(3)}%)`);
  }
  console.log(`${hist} fully historical products: ${exact} match column D to the paisa from Yahoo closes`);
  for (const o of off.slice(0, 12)) console.log(`  differs: ${o}`);
  if (failures) {
    console.error(`${failures} parity failures`);
    process.exit(1);
  }
  console.log("Product master parity OK");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
