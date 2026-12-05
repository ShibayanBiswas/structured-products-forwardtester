/**
 * Engine checks: determinism and path independence, GBM moments, Excel formula semantics,
 * forward calendar, valuation floor, expiry mapping, and the upload template round trip.
 *   npm run verify:engine
 */
import bundled from "@/lib/data/products.json";
import niftyJson from "@/lib/data/nifty.json";
import sensexJson from "@/lib/data/sensex.json";
import { addDays, isWeekday } from "@/lib/dates";
import { indexOnOrBefore, projectedHolidayKeys } from "@/lib/engine/calendar";
import { expiryColumns, globalExpiryDates, lastGlobalExpiry } from "@/lib/engine/expiries";
import { compilePayoff, FormulaError, normalizeFormula, payoffTex } from "@/lib/engine/formula";
import { valuationOf, valueAllPaths, valuePath } from "@/lib/engine/forwardtest";
import { theoreticalMean } from "@/lib/engine/gbm";
import { defaultConfig, generateAt, generatePath, levelGrid, resolvePathSet, uniqueSortedSteps } from "@/lib/engine/pathset";
import { describe as stats } from "@/lib/engine/stats";
import { buildUploadTemplate, SAMPLE_PRODUCTS } from "@/lib/export/template";
import type { IndexBar, Product } from "@/lib/types";
import { parseProductWorkbook } from "@/lib/workbook/parse";

type Packed = { dates: string[]; closes: number[] };
const bars = (p: Packed): IndexBar[] => p.dates.map((date, i) => ({ date, close: p.closes[i]! }));
const NIFTY = bars(niftyJson as Packed);
const SENSEX = bars(sensexJson as Packed);
const PRODUCTS = (bundled as { products: Product[] }).products;

let failures = 0;
let checks = 0;
function ok(cond: boolean, msg: string) {
  checks++;
  if (!cond) {
    failures++;
    console.log(`FAIL ${msg}`);
  }
}
function section(name: string) {
  console.log(`\n== ${name}`);
}

async function main() {
  section("Path set resolution");
  const H = { nifty: lastGlobalExpiry(PRODUCTS, "nifty"), sensex: lastGlobalExpiry(PRODUCTS, "sensex") };
  const set = resolvePathSet(defaultConfig("nifty"), NIFTY, H.nifty);
  console.log(`  ${set.id}: as-of ${set.asof} S0 ${set.spot0} μ ${set.mu.toExponential(4)} σ ${set.sigma.toExponential(4)} ν ${set.drift.toExponential(4)} steps ${set.nSteps} end ${set.endDate}`);
  ok(set.asof === NIFTY.at(-1)!.date && set.spot0 === NIFTY.at(-1)!.close, "as-of is the last close");
  ok(set.dates.every(isWeekday), "forward sessions are weekdays");
  ok(set.dates.every((d, i) => i === 0 || d > set.dates[i - 1]!), "forward sessions ascend");
  ok(set.dates[0]! > set.asof && set.lastSimDate <= set.endDate, "sessions lie in (as-of, end]");
  ok(set.endDate === H.nifty, `paths end on the last global expiry ${H.nifty}`);
  const keys = projectedHolidayKeys(NIFTY.map((b) => b.date), set.asof);
  ok(["01-26", "08-15", "10-02", "12-25", "05-01"].every((k) => keys.has(k)), "fixed national holidays projected");
  ok(!set.dates.some((d) => keys.has(d.slice(5))), "no projected holiday is a session");
  const fwdYears = (Date.parse(set.lastSimDate) - Date.parse(set.asof)) / (365.25 * 86400000);
  const fwdPerYear = set.nSteps / fwdYears;
  const histPerYear = NIFTY.filter((b) => b.date >= "2019-01-01" && b.date <= "2025-12-31").length / 7;
  console.log(`  forward sessions a year ${fwdPerYear.toFixed(1)}, history 2019 to 2025 ${histPerYear.toFixed(1)}`);
  ok(Math.abs(fwdPerYear - histPerYear) < 4, "forward calendar carries as many sessions a year as history");
  const again = resolvePathSet(defaultConfig("nifty"), NIFTY, H.nifty);
  ok(again.id === set.id, "same inputs give the same path set id");
  const other = resolvePathSet({ ...defaultConfig("nifty"), nPaths: 5000 }, NIFTY, H.nifty);
  ok(other.id !== set.id, "different path count changes the id");
  const past = resolvePathSet(defaultConfig("nifty"), NIFTY, "2020-01-01");
  ok(past.endDate > past.asof && past.nSteps > 10, "an all-history horizon still simulates a minimal window");
  let threw = false;
  try {
    resolvePathSet({ ...defaultConfig("nifty"), mode: "custom", mu: 0.5, sigma: 0.01 }, NIFTY, H.nifty);
  } catch {
    threw = true;
  }
  ok(threw, "custom μ out of range is rejected");
  const custom = resolvePathSet({ ...defaultConfig("sensex"), mode: "custom", mu: 0.0005, sigma: 0.012 }, SENSEX, H.sensex);
  ok(custom.mu === 0.0005 && custom.sigma === 0.012 && Math.abs(custom.drift - (0.0005 - 0.5 * 0.012 ** 2)) < 1e-15, "custom μ, σ and drift");
  const window = resolvePathSet({ ...defaultConfig("nifty"), windowStart: "2015-01-01", windowEnd: "2020-12-31" }, NIFTY, H.nifty);
  ok(window.windowStart >= "2015-01-01" && window.windowEnd <= "2020-12-31" && window.mu !== set.mu, "historical window bounds the estimate");
  const pinned = resolvePathSet({ ...defaultConfig("nifty"), asof: "2026-06-30" }, NIFTY, H.nifty);
  ok(pinned.asof === "2026-06-30" && pinned.spot0 === NIFTY[indexOnOrBefore(NIFTY.map((b) => b.date), "2026-06-30")]!.close, "pinned as-of uses that close");

  section("Determinism and independence");
  const p7a = generatePath(set, 7);
  const p7b = generatePath(set, 7);
  ok(p7a.every((v, i) => v === p7b[i]), "a path regenerates bit for bit");
  ok(p7a[0] === set.spot0, "step 0 is the spot");
  const steps = uniqueSortedSteps([0, 1, 2, 50, 51, 300, set.nSteps]);
  const sparse = new Float64Array(steps.length);
  generateAt(set, 7, steps, sparse);
  ok(Array.from(steps).every((s, i) => sparse[i] === p7a[s]), "sparse generation equals the full path exactly");
  const grid = levelGrid(set, steps, 5, 9);
  ok(Array.from(steps).every((s, i) => grid[2 * steps.length + i] === p7a[s]), "path 7 inside a 5 to 9 grid equals path 7 alone");
  const p8 = generatePath(set, 8);
  ok(p8[1] !== p7a[1], "paths differ");

  section("GBM moments over 10,000 paths");
  const n = set.nPaths;
  const incs: number[] = [];
  const terminal = new Float64Array(n);
  const t = Math.min(set.nSteps, 500);
  const at = Int32Array.from([1, t]);
  const buf = new Float64Array(2);
  for (let p = 1; p <= n; p++) {
    generateAt(set, p, at, buf);
    incs.push(Math.log(buf[0]! / set.spot0));
    terminal[p - 1] = buf[1]!;
  }
  const inc = stats(incs);
  const zMean = (inc.mean - set.drift) / (set.sigma / Math.sqrt(n));
  console.log(`  first step log return mean ${inc.mean.toExponential(4)} (ν ${set.drift.toExponential(4)}, z ${zMean.toFixed(2)}), sd ${inc.stdev.toExponential(4)} (σ ${set.sigma.toExponential(4)})`);
  ok(Math.abs(zMean) < 4, "first step mean log return matches ν");
  ok(Math.abs(inc.stdev / set.sigma - 1) < 0.03, "first step stdev matches σ within 3%");
  const term = stats(terminal);
  const theo = theoreticalMean(set.spot0, set.mu, t);
  const zT = (term.mean - theo) / term.stderr;
  console.log(`  step ${t} mean ${term.mean.toFixed(2)} vs model forward ${theo.toFixed(2)}, z ${zT.toFixed(2)}`);
  ok(Math.abs(zT) < 4, "Monte Carlo mean matches S0 e^(μt)");

  section("Formula engine, Excel semantics");
  const ev = (f: string, z = 0) => compilePayoff(f).evaluate(z);
  ok(ev("-2^2") === 4, "Excel: negation binds tighter than ^ (−2^2 = 4)");
  ok(ev("2^3^2") === 64, "Excel: ^ is left associative");
  ok(Math.abs(ev("50%^2") - 0.25) < 1e-15, "percent before power");
  ok(ev("IF(Z>1,5)", 0) === 0, "IF without else gives 0 (FALSE)");
  ok(ev("IF(Z>=-15%,1,2)", -0.15) === 1, "boundary >= inclusive");
  ok(ev("MIN(100%,MAX(0%,(Z-8%))+MAX(0%,(Z-30%)*2500%))", 0.5) === 1, "cap applies");
  ok(Math.abs(ev("MAX(-100%,MAX((-30%*1.1),Z*1.1)+MIN(0%,(Z+30%)*0.1))", -0.5) - (-0.33 - 0.02)) < 1e-12, "downside decay");
  ok(ev("AND(Z>0,Z<1)", 0.5) === 1 && ev("OR(Z<0,Z>1)", 0.5) === 0 && ev("NOT(Z)", 0) === 1, "logical functions");
  ok(ev("ABS(Z)", -0.2) === 0.2 && ev("ROUND(Z,2)", 0.12345) === 0.12, "ABS and ROUND");
  ok(normalizeFormula("=IF($F$12>=5%,1,0)", "F") === "IF(Z>=5%,1,0)", "cell references to the return column become Z");
  let bad = "";
  try {
    normalizeFormula("=C3*2", "F");
  } catch (e) {
    bad = e instanceof FormulaError ? e.message : "";
  }
  ok(bad.includes("C3"), "a reference to another column is rejected");
  for (const f of ["IF(Z>", "FOO(Z)", "MIN()", "Z+", "(Z", "Q*2"]) {
    let threw2 = false;
    try {
      compilePayoff(f);
    } catch {
      threw2 = true;
    }
    ok(threw2, `bad formula rejected: ${f}`);
  }
  let texOk = 0;
  for (const p of PRODUCTS) if (payoffTex(p.payoffFormula)) texOk++;
  ok(texOk === PRODUCTS.length, `every payoff renders as LaTeX (${texOk}/${PRODUCTS.length})`);

  section("Valuation");
  const prod = PRODUCTS.find((p) => p.maturityDate > "2027-06-01")!;
  const v = valuationOf(prod, { valuationDate: "2026-12-04", debtRate: 0.07, derivRate: 0.12 });
  ok(v.residualDays > 0 && !v.matured, "future maturity has positive residual time");
  const matured = valuationOf(prod, { valuationDate: addDays(prod.maturityDate, 10), debtRate: 0.07, derivRate: 0.12 });
  ok(matured.residualDays === 0 && matured.matured && matured.debtFactor === 1, "matured product floors residual time to 0");
  const row = valuePath(prod, [prod.initialLevel, prod.initialLevel], v);
  ok(row.ret === 0 && Math.abs(row.value - (row.debtDisc + row.derivDisc)) < 1e-9, "flat fixing gives 0% return and O = M + N");
  const g2 = new Float64Array([prod.initialLevel, prod.initialLevel * 1.2, prod.initialLevel * 0.8, prod.initialLevel * 0.8]);
  const all = valueAllPaths(prod, g2, 2, v);
  ok(Math.abs(all.fixing[0]! - prod.initialLevel * 1.1) < 1e-9 && Math.abs(all.ret[1]! + 0.2) < 1e-12, "valueAllPaths averages per path");

  section("Global expiries");
  for (const [u, b] of [["nifty", NIFTY], ["sensex", SENSEX]] as const) {
    const s = resolvePathSet(defaultConfig(u), b, H[u]);
    const cols = expiryColumns(globalExpiryDates(PRODUCTS, u), b, s);
    const hist = cols.filter((c) => c.historical);
    const beyond = cols.filter((c) => c.beyond);
    console.log(`  ${u}: ${cols.length} dates, ${hist.length} history, ${cols.length - hist.length - beyond.length} simulated, ${beyond.length} beyond horizon`);
    ok(beyond.length === 0, `${u}: the horizon covers every Final Expiry`);
    ok(hist.every((c) => c.close != null && c.session <= c.date), `${u}: history uses the close on or before`);
    ok(cols.filter((c) => !c.historical).every((c) => c.step >= 1 && s.dates[c.step - 1]! <= c.date && (s.dates[c.step] ?? "9999") > c.date), `${u}: simulated dates read the last session on or before`);
    const moved = cols.filter((c) => !c.historical && c.session !== c.date);
    if (moved.length) console.log(`  ${u}: ${moved.length} simulated expiries fall on a non session and read the session before: ${moved.slice(0, 4).map((c) => `${c.date}→${c.session}`).join(", ")}`);
  }

  section("Upload template round trip");
  const wb = await buildUploadTemplate(PRODUCTS, null, "round trip");
  const parsed = await parseProductWorkbook(new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer));
  ok(parsed.issues.filter((i) => i.level === "error").length === 0, "template parses without errors");
  ok(parsed.products.length === PRODUCTS.length, "template keeps every product");
  const same = parsed.products.every((p, i) => JSON.stringify(p) === JSON.stringify(PRODUCTS[i]));
  ok(same, "template round trip is identical");
  if (!same) {
    const i = parsed.products.findIndex((p, j) => JSON.stringify(p) !== JSON.stringify(PRODUCTS[j]));
    console.log("  first difference", JSON.stringify(parsed.products[i]), JSON.stringify(PRODUCTS[i]));
  }
  const swb = await buildUploadTemplate(SAMPLE_PRODUCTS, null, "sample");
  const sp = await parseProductWorkbook(new Uint8Array((await swb.xlsx.writeBuffer()) as ArrayBuffer));
  ok(sp.products.length === 3 && sp.products[2]!.debtComponent === 98000 && sp.products[1]!.underlying === "sensex", "sample template parses");

  console.log(`\n${checks - failures}/${checks} checks passed`);
  if (failures) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
