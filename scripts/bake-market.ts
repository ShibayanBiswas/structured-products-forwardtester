/**
 * Rebuild lib/data/nifty.json and sensex.json from Yahoo Finance daily closes.
 * Yahoo has Nifty (^NSEI) only from 17-Sep-2007, so earlier Nifty closes are kept from the
 * existing bundled file; Sensex (^BSESN) comes from Yahoo for the whole window.
 *   npm run bake:market
 */
import fs from "node:fs";
import path from "node:path";

import { fetchYahooDaily } from "@/lib/market/yahoo";
import type { IndexBar, Underlying } from "@/lib/types";

const DIR = path.join(process.cwd(), "lib", "data");

function readExisting(u: Underlying): IndexBar[] {
  const file = path.join(DIR, `${u}.json`);
  if (!fs.existsSync(file)) return [];
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  if (Array.isArray(raw)) return (raw as IndexBar[]).map((b) => ({ date: b.date, close: Math.round(b.close * 100) / 100 }));
  const p = raw as { dates: string[]; closes: number[] };
  return p.dates.map((date, i) => ({ date, close: p.closes[i]! }));
}

async function bake(u: Underlying) {
  const existing = readExisting(u);
  const yahoo = await fetchYahooDaily(u, "2001-01-01", 60000);
  if (yahoo.length < 1000) throw new Error(`${u}: Yahoo returned only ${yahoo.length} bars`);
  const firstYahoo = yahoo[0]!.date;
  const pre = existing.filter((b) => b.date >= "2001-01-01" && b.date < firstYahoo);
  const bars = [...pre, ...yahoo];
  for (let i = 1; i < bars.length; i++) {
    if (bars[i]!.date <= bars[i - 1]!.date) throw new Error(`${u}: dates not ascending at ${bars[i]!.date}`);
  }
  const out = { source: `Yahoo Finance ${u === "nifty" ? "^NSEI" : "^BSESN"} daily close${pre.length ? `, bundled NSE closes before ${firstYahoo}` : ""}`, dates: bars.map((b) => b.date), closes: bars.map((b) => b.close) };
  fs.writeFileSync(path.join(DIR, `${u}.json`), JSON.stringify(out));
  console.log(`${u}: ${bars.length} closes ${bars[0]!.date} to ${bars.at(-1)!.date} (${pre.length} pre-Yahoo), last ${bars.at(-1)!.close}`);
}

async function main() {
  await bake("nifty");
  await bake("sensex");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
