/**
 * Local accuracy + stress harness for GBM, sync, path gen, and Excel download.
 * Run: npx tsx scripts/verify-gbm.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { annualiseDrift, annualiseMu, annualiseSigma, formatPct, formatPctInput, parsePctInput } from "../lib/format";
import { estimateGbmParams, gbmSpots, GBM_BASE_SEED, manualGbmParams } from "../lib/engine/gbm";
import { generatePaths, prepareSimulation, resolveGbmParams } from "../lib/engine/paths";
import { buildPathsWorkbook, exportFileName } from "../lib/export/paths-xlsx";
import { ensureMarketSynced, loadIndex, marketMeta, sliceBars } from "../lib/market";
import { roundTo } from "../lib/dates";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

function almostEqual(a: number, b: number, eps = 1e-12): boolean {
  return Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
}

async function main() {
  console.log("=== 1) Live Yahoo sync ===");
  const sync = await ensureMarketSynced(true);
  console.log(JSON.stringify(sync, null, 2));
  const nifty = marketMeta("nifty");
  const sensex = marketMeta("sensex");
  assert(nifty.nCloses > 6000, "Nifty history too short");
  assert(sensex.nCloses > 6000, "Sensex history too short");
  assert(nifty.spot0 > 0 && sensex.spot0 > 0, "Spot must be positive");
  console.log(`Nifty tip ${nifty.lastDate} @ ${nifty.spot0}`);
  console.log(`Sensex tip ${sensex.lastDate} @ ${sensex.spot0}`);

  console.log("\n=== 2) GBM μ / σ / drift accuracy ===");
  const bars = sliceBars("nifty", "2001-01-01", nifty.lastDate);
  const params = estimateGbmParams(bars, nifty.spot0, nifty.lastDate, "historical");

  // Independent recompute
  const rets: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    rets.push(bars[i]!.close / bars[i - 1]!.close - 1);
  }
  const mu = rets.reduce((s, x) => s + x, 0) / rets.length;
  const mean = mu;
  let ss = 0;
  for (const r of rets) ss += (r - mean) ** 2;
  const sigma = Math.sqrt(ss / (rets.length - 1));
  const drift = mu - 0.5 * sigma * sigma;

  assert(almostEqual(params.meanReturn, mu), `μ mismatch ${params.meanReturn} vs ${mu}`);
  assert(almostEqual(params.stdDev, sigma), `σ mismatch ${params.stdDev} vs ${sigma}`);
  assert(almostEqual(params.drift, drift), `drift mismatch ${params.drift} vs ${drift}`);
  assert(almostEqual(params.drift, params.meanReturn - 0.5 * params.stdDev ** 2), "drift identity");

  console.log(`μ daily      ${formatPct(params.meanReturn, 3)}  (raw ${params.meanReturn})`);
  console.log(`σ daily      ${formatPct(params.stdDev, 3)}`);
  console.log(`drift daily  ${formatPct(params.drift, 3)}`);
  console.log(
    `≈ Ann. μ / σ / Drift  ${formatPct(annualiseMu(params.meanReturn), 3)} / ${formatPct(annualiseSigma(params.stdDev), 3)} / ${formatPct(annualiseDrift(params.drift), 3)}`,
  );

  // 3dp input round-trip
  const muIn = formatPctInput(params.meanReturn, 3);
  const sigIn = formatPctInput(params.stdDev, 3);
  assert(muIn.split(".")[1]?.length === 3, "μ input must be 3dp");
  assert(sigIn.split(".")[1]?.length === 3, "σ input must be 3dp");
  assert(almostEqual(roundTo(parsePctInput(muIn) * 100, 3), Number(muIn)), "μ pct parse round-trip");

  console.log("\n=== 3) Path seed determinism ===");
  const a = gbmSpots(params.spot0, 50, params.drift, params.stdDev, 7, GBM_BASE_SEED);
  const b = gbmSpots(params.spot0, 50, params.drift, params.stdDev, 7, GBM_BASE_SEED);
  const c = gbmSpots(params.spot0, 50, params.drift, params.stdDev, 8, GBM_BASE_SEED);
  assert(a.every((v, i) => v === b[i]), "same seed must match");
  assert(a.some((v, i) => v !== c[i]), "different path_id must differ");
  assert(a[0] === params.spot0, "path starts at spot0");

  console.log("\n=== 4) resolveGbmParams + prepareSimulation ===");
  const resolved = resolveGbmParams({
    index: "nifty",
    nPaths: 5000,
    tenorDays: 1940,
    mode: "historical",
    startDate: "2001-01-01",
    endDate: nifty.lastDate,
  });
  assert(almostEqual(resolved.meanReturn, params.meanReturn), "resolve μ");
  const sim = prepareSimulation({
    index: "nifty",
    nPaths: 5000,
    tenorDays: 1940,
    mode: "historical",
    startDate: "2001-01-01",
  });
  assert(sim.dates.length > 1000, `expected ~1387 sessions, got ${sim.dates.length}`);
  assert(sim.dates[0] === sim.simulationStart, "first date = asof");
  console.log(`sessions=${sim.dates.length} end=${sim.simulationEnd}`);

  console.log("\n=== 5) Generate 5k paths stress ===");
  const t0 = Date.now();
  const result = generatePaths({
    index: "nifty",
    nPaths: 5000,
    tenorDays: 1940,
    mode: "historical",
    startDate: "2001-01-01",
  });
  console.log(`generated in ${Date.now() - t0}ms (engine ${result.elapsedMs}ms)`);
  assert(result.nPaths === 5000, "path count");
  assert(result.terminals.p50 > 0, "median terminal");
  assert(result.terminals.min <= result.terminals.p50 && result.terminals.p50 <= result.terminals.max, "order stats");
  assert(result.bands.length > 10, "bands present");
  assert(result.samplePaths.length > 0, "sample paths");

  // Locked manual download parity
  const locked = generatePaths({
    index: "nifty",
    nPaths: 5000,
    tenorDays: 1940,
    mode: "manual",
    mu: result.params.meanReturn,
    sigma: result.params.stdDev,
    spot0: result.params.spot0,
    asof: result.params.asof,
  });
  assert(almostEqual(locked.terminals.p50, result.terminals.p50, 1e-9), "locked run must match median");
  assert(almostEqual(locked.terminals.mean, result.terminals.mean, 1e-9), "locked run must match mean");

  console.log("\n=== 6) Sensex smoke ===");
  const sx = generatePaths({
    index: "sensex",
    nPaths: 5000,
    tenorDays: 500,
    mode: "historical",
    startDate: "2001-01-01",
  });
  assert(sx.params.spot0 === marketMeta("sensex").spot0, "sensex spot");
  assert(sx.nSessions > 100, "sensex sessions");

  console.log("\n=== 7) Excel download pipeline (1k paths smoke, then 5k) ===");
  const smallReq = {
    index: "nifty" as const,
    nPaths: 5000 as const,
    tenorDays: 120,
    mode: "manual" as const,
    mu: result.params.meanReturn,
    sigma: result.params.stdDev,
    spot0: result.params.spot0,
    asof: result.params.asof,
  };
  // Short tenor keeps CI/local fast while exercising the streaming writer.
  const tX = Date.now();
  const buf = await buildPathsWorkbook(smallReq);
  console.log(`xlsx ${exportFileName(smallReq)} ${(buf.byteLength / 1024 / 1024).toFixed(2)}MB in ${Date.now() - tX}ms`);
  assert(buf.byteLength > 10_000, "xlsx too small");
  // ZIP header PK
  const head = new Uint8Array(buf.slice(0, 2));
  assert(head[0] === 0x50 && head[1] === 0x4b, "xlsx must be a zip (PK)");

  const outPath = resolve(process.cwd(), "scripts", "_verify-paths.xlsx");
  writeFileSync(outPath, Buffer.from(buf));
  console.log(`wrote ${outPath}`);

  // Manual params helper
  const man = manualGbmParams(100, "2026-01-01", 0.0005, 0.01);
  assert(almostEqual(man.drift, 0.0005 - 0.5 * 0.01 * 0.01), "manual drift");

  console.log(`\nIndex closes loaded: nifty=${loadIndex("nifty").length} sensex=${loadIndex("sensex").length}`);
  console.log("\nALL CHECKS PASSED");
}

main().catch((e) => {
  console.error("\nFAILED:", e);
  process.exit(1);
});
