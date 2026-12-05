/**
 * End to end stress suite over HTTP. Runs against local dev, a local production server or
 * Vercel production:
 *   npm run stress -- http://localhost:3011
 *   npm run stress -- https://structured-products-forwardtester.vercel.app
 * Every API, every mode, both underlyings and path counts, forward test invariants
 * recomputed independently on the client, error paths, concurrency, template round trip,
 * upload validation and every page.
 */
import fs from "node:fs";
import path from "node:path";

import { compilePayoff } from "@/lib/engine/formula";
import type { Product } from "@/lib/types";
import { parseProductWorkbook } from "@/lib/workbook/parse";

const BASE = (process.argv[2] ?? "http://localhost:3011").replace(/\/$/, "");
const FULL = !process.argv.includes("--quick");

let pass = 0;
let fail = 0;
let networkRetries = 0;
const failures: string[] = [];
const timings: Record<string, number[]> = {};

function check(cond: unknown, msg: string) {
  if (cond) pass++;
  else {
    fail++;
    failures.push(msg);
    console.log(`  FAIL ${msg}`);
  }
}

async function call(method: "GET" | "POST", url: string, body?: unknown, label = url.split("?")[0]!): Promise<{ status: number; json: any; ms: number; headers: Headers; buf?: ArrayBuffer }> {
  for (let attempt = 1; ; attempt++) {
    const t0 = performance.now();
    try {
      const res = await fetch(`${BASE}${url}`, {
        method,
        headers: body instanceof FormData ? undefined : body !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: body instanceof FormData ? body : body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
      });
      const ms = performance.now() - t0;
      const ct = res.headers.get("content-type") ?? "";
      const out = ct.includes("json")
        ? { status: res.status, json: await res.json(), ms, headers: res.headers }
        : ct.includes("spreadsheet")
          ? { status: res.status, json: null, ms, headers: res.headers, buf: await res.arrayBuffer() }
          : { status: res.status, json: await res.text(), ms, headers: res.headers };
      (timings[label] ??= []).push(ms);
      return out;
    } catch (e) {
      // A connection dropped while sending or reading the body is the network, not the app;
      // the whole request is retried twice before it counts as a failure.
      if (attempt >= 3) throw e;
      networkRetries++;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

const cfg = (underlying: string, extra: Record<string, unknown> = {}) => ({ underlying, nPaths: 10000, mode: "historical", windowStart: "2001-01-01", windowEnd: "", mu: 0, sigma: 0, ...extra });

function close(a: number, b: number, tol = 1e-6) {
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
}

async function main() {
  console.log(`Stress suite against ${BASE}${FULL ? "" : " (quick)"}`);

  console.log("\n== Pages");
  for (const p of ["/", "/forwardtester", "/intel", "/upload"]) {
    const r = await call("GET", p, undefined, `page ${p}`);
    check(r.status === 200 && String(r.json).includes("Structured Products Forwardtester"), `page ${p} renders (${r.status})`);
  }

  console.log("\n== Health, master, market");
  const h = await call("GET", "/api/health");
  check(h.status === 200 && h.json.counts.products > 0, "health answers with products");
  console.log(`  master ${h.json.source} ${h.json.version}: ${h.json.counts.products} products (${h.json.counts.nifty} Nifty, ${h.json.counts.sensex} Sensex); Nifty ${h.json.market.nifty.spot} on ${h.json.market.nifty.lastDate}, Sensex ${h.json.market.sensex.spot} on ${h.json.market.sensex.lastDate}; uploads ${h.json.uploadsEnabled}`);
  const m = await call("GET", `/api/products?v=${h.json.version}`);
  check(m.status === 200 && m.json.products.length === h.json.counts.products, "products match the health count");
  check((m.headers.get("cache-control") ?? "").includes("immutable"), "versioned products response is CDN cacheable");
  const products: Product[] = m.json.products;
  for (const [d, expect] of [["2026-02-24", 200], ["2025-12-27", 200], ["2026-13-01", 400], ["x", 400]] as const) {
    const r = await call("GET", `/api/market/at-date?date=${d}`);
    check(r.status === expect, `at-date ${d} → ${expect} (got ${r.status})`);
    if (r.status === 200) check(r.json.nifty.date <= d && r.json.sensex.date <= d, `at-date ${d} reads the close on or before`);
  }
  for (const u of ["nifty", "sensex"]) {
    const r = await call("GET", `/api/market/history?underlying=${u}`);
    check(r.status === 200 && r.json.dates.length > 6000 && r.json.dates[0] <= "2001-01-02", `${u} history from 2001`);
  }
  check((await call("GET", "/api/market/history?underlying=dow")).status === 400, "bad underlying → 400");

  console.log("\n== GBM estimate");
  const e1 = await call("POST", "/api/gbm/estimate", { underlying: "nifty" });
  check(e1.status === 200 && e1.json.mu > 0 && e1.json.sigma > 0 && close(e1.json.drift, e1.json.mu - 0.5 * e1.json.sigma ** 2, 1e-12), "nifty estimate and drift");
  const e2 = await call("POST", "/api/gbm/estimate", { underlying: "sensex", windowStart: "2020-01-01", windowEnd: "2024-12-31" });
  check(e2.status === 200 && e2.json.windowStart >= "2020-01-01" && e2.json.windowEnd <= "2024-12-31", "sensex windowed estimate");
  check((await call("POST", "/api/gbm/estimate", { underlying: "nifty", windowStart: "2026-11-25", windowEnd: "2026-11-30" })).status === 400, "too short a window → 400");

  console.log("\n== Path summaries");
  const matrix: Array<[string, Record<string, unknown>]> = [
    ["nifty", {}],
    ["sensex", {}],
    ...(FULL
      ? ([
          ["nifty", { nPaths: 5000 }],
          ["sensex", { nPaths: 5000 }],
          ["nifty", { windowStart: "2015-01-01", windowEnd: "2020-12-31" }],
          ["sensex", { mode: "custom", mu: 0.0004, sigma: 0.011 }],
          ["nifty", { mode: "custom", mu: 0, sigma: 0 }],
          ["sensex", { windowStart: "2008-01-01", windowEnd: "2009-12-31" }],
        ] as Array<[string, Record<string, unknown>]>)
      : []),
  ];
  const summaries: Record<string, any> = {};
  for (const [u, extra] of matrix) {
    const r = await call("POST", "/api/paths/summary", { config: cfg(u, extra) }, "summary");
    const ok = r.status === 200;
    check(ok, `summary ${u} ${JSON.stringify(extra)} (${r.status} ${ok ? "" : JSON.stringify(r.json)})`);
    if (!ok) continue;
    const s = r.json;
    const label = `${u} ${JSON.stringify(extra)}`;
    const sim = s.expiries.filter((x: any) => !x.historical && !x.beyond);
    const maxZ = Math.max(0, ...sim.map((x: any) => Math.abs(x.zScore ?? 0)));
    console.log(`  ${label}: ${s.meta.id} ${s.meta.nPaths}×${s.meta.nSteps} μ ${s.meta.mu.toExponential(3)} σ ${s.meta.sigma.toExponential(3)}, ${s.expiries.length} expiries (${sim.length} simulated, ${s.expiries.filter((x: any) => x.beyond).length} beyond), max |z| ${maxZ.toFixed(2)}, ${Math.round(r.ms)} ms (server ${s.elapsedMs} ms)`);
    check(s.bands.length > 100 && s.bands[0].p50 === s.meta.spot0, `${label}: bands start at the spot`);
    check(s.meta.sigma === 0 || maxZ < 4.5, `${label}: Monte Carlo means match the GBM forward`);
    if (s.meta.sigma === 0) check(sim.every((x: any) => close(x.dist.mean, x.theoMedian, 1e-9) && x.dist.stdev < 1e-6), `${label}: zero σ paths are deterministic`);
    const last = products.filter((p) => p.underlying === u).reduce((a, p) => (p.finalExpiries.at(-1)! > a ? p.finalExpiries.at(-1)! : a), "");
    check(s.meta.endDate === last && s.meta.lastSimDate <= last, `${label}: paths run to the last global expiry ${last}`);
    check(s.expiries.every((x: any) => !x.beyond), `${label}: the horizon covers every expiry`);
    summaries[label] = s;
  }
  check((await call("POST", "/api/paths/summary", { config: cfg("nifty", { nPaths: 7 }) })).status === 400, "bad path count → 400");
  check((await call("POST", "/api/paths/summary", { config: cfg("nifty", { mode: "custom", mu: 0.2, sigma: 0.01 }) })).status === 400, "custom μ out of range → 400");
  check((await call("POST", "/api/paths/summary", "{not json")).status === 400, "malformed JSON → 400");

  console.log("\n== Slices and determinism");
  const nifty = cfg("nifty", { asof: summaries[`nifty {}`]?.meta.asof });
  const g1 = await call("POST", "/api/paths/slice", { config: nifty, mode: "expiries", pathFrom: 1, pathTo: 1000 }, "slice");
  check(g1.status === 200 && g1.json.values.length === 1000 * g1.json.columns.length, "expiry slice 1 to 1000");
  const one = await call("POST", "/api/paths/slice", { config: nifty, mode: "expiries", pathFrom: 500, pathTo: 500 }, "slice");
  const k = g1.json.columns.length;
  check(one.json.values.every((v: number | null, j: number) => v === g1.json.values[499 * k + j]), "path 500 alone equals path 500 inside the 1 to 1000 slice");
  const d1 = await call("POST", "/api/paths/slice", { config: nifty, mode: "daily", pathFrom: 1, pathTo: 25 }, "slice");
  check(d1.status === 200 && d1.json.columns.length === summaries[`nifty {}`].meta.nSteps + 1, "daily slice covers every session");
  const fp = await call("POST", "/api/paths/path", { config: nifty, path: 3 });
  const dk = d1.json.columns.length;
  check(fp.status === 200 && fp.json.values.every((v: number, j: number) => v === d1.json.values[2 * dk + j]), "full path 3 equals daily slice row 3");
  check((await call("POST", "/api/paths/slice", { config: nifty, mode: "daily", pathFrom: 1, pathTo: 10000 })).status === 400, "oversized slice → 400");
  check((await call("POST", "/api/paths/slice", { config: nifty, mode: "expiries", pathFrom: 20000, pathTo: 20001 })).status === 400, "path out of range → 400");
  check((await call("POST", "/api/paths/path", { config: nifty, path: 0 })).status === 400, "path 0 → 400");

  console.log("\n== Forward tests");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const minDate = products.reduce((a, p) => (p.finalExpiries[0]! < a ? p.finalExpiries[0]! : a), "9999");
  const pick = (f: (p: Product) => boolean, nPick: number) => products.filter(f).sort(() => 0.5 - Math.random()).slice(0, nPick);
  const sample = [
    ...pick((p) => p.underlying === "nifty", FULL ? 18 : 4),
    ...pick((p) => p.underlying === "sensex", FULL ? 14 : 3),
    ...pick((p) => p.maturityDate < today, 3),
    ...pick((p) => p.finalExpiries.at(-1)! <= today, 3),
    ...pick((p) => p.finalExpiries.at(-1)! > p.maturityDate, 2),
  ];
  const vDates = [today, minDate, "2026-06-30"];
  let ftCount = 0;
  for (const [i, p] of sample.entries()) {
    const vd = vDates[i % vDates.length]!;
    const rates = i % 4 === 3 ? { debtRate: 0.065, derivRate: 0.15 } : { debtRate: 0.07, derivRate: 0.12 };
    const summary = summaries[`${p.underlying} {}`];
    const config = cfg(p.underlying, { asof: summary?.meta.asof });
    const r = await call("POST", "/api/forwardtest", { config, productCode: p.productCode, valuationDate: vd, ...rates }, "forwardtest");
    if (r.status !== 200) {
      check(false, `forwardtest ${p.productCode} ${vd} → ${r.status} ${JSON.stringify(r.json)}`);
      continue;
    }
    ftCount++;
    const f = r.json;
    const n = f.pathSet.nPaths;
    const kk = f.observations.length;
    const pay = compilePayoff(p.payoffFormula).evaluate;
    const resid = Math.max(0, Math.round((Date.parse(p.maturityDate) - Date.parse(vd)) / 86400000));
    let bad = 0;
    let sum = 0;
    for (let q = 0; q < n; q++) {
      let s = 0;
      for (let j = 0; j < kk; j++) s += f.levels[q * kk + j];
      const fix = s / kk;
      const ret = fix / p.initialLevel - 1;
      const coupon = pay(ret);
      const fv = p.issuePrice * (1 + coupon);
      const deriv = fv - p.debtComponent;
      const val = p.debtComponent / (1 + rates.debtRate) ** (resid / 365) + deriv / (1 + rates.derivRate) ** (resid / 365);
      if (!close(fix, f.metrics.fixing[q], 1e-7) || !close(coupon, f.metrics.coupon[q], 1e-7) || !close(val, f.metrics.value[q], 1e-7)) bad++;
      sum += f.metrics.value[q];
    }
    check(bad === 0, `${p.productCode}: every path recomputes (${bad} mismatches)`);
    check(close(sum / n, f.stats.value.mean, 1e-9), `${p.productCode}: mean value matches the server statistic`);
    check(f.valuation.residualDays === resid, `${p.productCode}: residual ${f.valuation.residualDays} = ${resid}`);
    check(f.observations.every((o: any) => (o.historical ? o.date <= f.pathSet.asof : o.date > f.pathSet.asof)), `${p.productCode}: history only on or before the as-of`);
    if (f.observations.every((o: any) => o.historical)) check(f.stats.value.stdev < 1e-9, `${p.productCode}: fully historical product is the same on every path`);
    if (p.maturityDate <= vd) check(f.valuation.matured && close(f.metrics.value[0], f.metrics.finalValue[0], 1e-9), `${p.productCode}: matured value = final value`);
    // cross check levels against the expiry grid slice for path 1
    const sl = await call("POST", "/api/paths/slice", { config, mode: "expiries", pathFrom: 1, pathTo: 1 }, "slice");
    const byDate = new Map(sl.json.columns.map((c: any, j: number) => [c.date, sl.json.values[j]]));
    check(f.observations.every((o: any, j: number) => close(byDate.get(o.date) as number, f.levels[j], 1e-9)), `${p.productCode}: forward test levels equal the path grid`);
  }
  console.log(`  ${ftCount} forward tests verified path by path`);
  const anyN = products.find((p) => p.underlying === "nifty")!;
  const ncfg = cfg("nifty");
  check((await call("POST", "/api/forwardtest", { config: ncfg, productCode: "NOPE-1", valuationDate: today, debtRate: 0.07, derivRate: 0.12 })).status === 404, "unknown product → 404");
  check((await call("POST", "/api/forwardtest", { config: cfg("sensex"), productCode: anyN.productCode, valuationDate: today, debtRate: 0.07, derivRate: 0.12 })).status === 400, "wrong underlying → 400");
  check((await call("POST", "/api/forwardtest", { config: ncfg, productCode: anyN.productCode, valuationDate: "2020-01-01", debtRate: 0.07, derivRate: 0.12 })).status === 400, "valuation date before the window → 400");
  check((await call("POST", "/api/forwardtest", { config: ncfg, productCode: anyN.productCode, valuationDate: today, debtRate: -1, derivRate: 0.12 })).status === 400, "negative rate → 400");
  const far = products.filter((p) => p.underlying === "sensex").sort((a, b) => b.finalExpiries.at(-1)!.localeCompare(a.finalExpiries.at(-1)!))[0]!;
  const farRun = await call("POST", "/api/forwardtest", { config: cfg("sensex"), productCode: far.productCode, valuationDate: today, debtRate: 0.07, derivRate: 0.12 }, "forwardtest");
  check(farRun.status === 200 && farRun.json.observations.every((o: any) => !o.historical), `the latest expiring product ${far.productCode} is covered by the horizon`);

  console.log("\n== Concurrency");
  const burst = sample.slice(0, FULL ? 24 : 8);
  const t0 = performance.now();
  const results = await Promise.all([
    ...burst.map((p) => call("POST", "/api/forwardtest", { config: cfg(p.underlying), productCode: p.productCode, valuationDate: today, debtRate: 0.07, derivRate: 0.12 }, "burst forwardtest")),
    ...["nifty", "sensex", "nifty", "sensex"].map((u, i) => call("POST", "/api/paths/summary", { config: cfg(u, i > 1 ? { nPaths: 5000 } : {}) }, "burst summary")),
    ...Array.from({ length: 8 }, (_, i) => call("POST", "/api/paths/slice", { config: cfg(i % 2 ? "sensex" : "nifty"), mode: "expiries", pathFrom: i * 1000 + 1, pathTo: i * 1000 + 1000 }, "burst slice")),
  ]);
  const errs = results.filter((r) => r.status !== 200);
  check(errs.length === 0, `burst of ${results.length} parallel requests, ${errs.length} failed ${errs.map((e) => e.status).join(",")}`);
  console.log(`  ${results.length} parallel requests in ${Math.round(performance.now() - t0)} ms`);

  console.log("\n== Template and upload validation");
  const tpl = await call("GET", "/api/template?sample=1", undefined, "template");
  check(tpl.status === 200 && tpl.buf, "sample template downloads");
  const parsed = await parseProductWorkbook(new Uint8Array(tpl.buf!));
  check(parsed.products.length === 3 && parsed.issues.every((i) => i.level !== "error"), "sample template parses back");
  if (FULL) {
    const live = await call("GET", "/api/template", undefined, "template");
    const lp = await parseProductWorkbook(new Uint8Array(live.buf!));
    check(lp.products.length === products.length, `live master template round trips ${lp.products.length}/${products.length}`);
  }
  const form = (buf: ArrayBuffer | Buffer, name: string, extra: Record<string, string> = {}) => {
    const fd = new FormData();
    fd.set("file", new Blob([buf as ArrayBuffer]), name);
    for (const [kx, v] of Object.entries(extra)) fd.set(kx, v);
    return fd;
  };
  const v1 = await call("POST", "/api/upload", form(tpl.buf!, "sample.xlsx", { commit: "0" }), "upload");
  check(v1.status === 200 && v1.json.products === 3 && v1.json.errors === 0 && v1.json.committed === false, "upload validates the sample without writing");
  const masterFile = path.join("reference", "Product Master.xlsx");
  if (fs.existsSync(masterFile)) {
    const v2 = await call("POST", "/api/upload", form(fs.readFileSync(masterFile), "master.xlsx", { commit: "0" }), "upload");
    check(v2.status === 200 && v2.json.products === 2087 && v2.json.errors === 0 && v2.json.layout === "master", `upload validates master (${v2.json.products} products, ${v2.json.warnings} warnings, ${v2.json.dryRunMs} ms dry run)`);
  }
  const wrong = await call("POST", "/api/upload", form(tpl.buf!, "sample.xlsx", { commit: "1", key: "definitely-wrong" }), "upload");
  check(wrong.status === 401 || wrong.status === 503, `publish with a wrong key is refused (${wrong.status})`);
  check((await call("POST", "/api/upload", form(Buffer.from("not a workbook"), "x.xlsx"), "upload")).status === 422, "garbage workbook → 422");
  check((await call("POST", "/api/upload", form(Buffer.from("a,b"), "x.csv"), "upload")).status === 400, "non xlsx → 400");

  console.log("\n== Sync");
  const sy = await call("GET", "/api/sync");
  check(sy.status === 200 && sy.json.nifty.lastDate, `sync answers (${sy.json.error ?? "no error"})`);

  console.log("\n== Latency (ms)");
  for (const [kx, v] of Object.entries(timings)) {
    const s = [...v].sort((a, b) => a - b);
    console.log(`  ${kx.padEnd(26)} n ${String(s.length).padStart(3)}  p50 ${Math.round(s[Math.floor(s.length / 2)]!)}  p95 ${Math.round(s[Math.floor(s.length * 0.95)] ?? s.at(-1)!)}  max ${Math.round(s.at(-1)!)}`);
  }
  console.log(`\n${pass} passed, ${fail} failed${networkRetries ? `, ${networkRetries} network retries` : ""}`);
  if (fail) {
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
