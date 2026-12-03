/**
 * Production end-to-end stress harness.
 * Hits live Vercel APIs, rebuilds Excel with locked production params, validates ZIP/xlsx.
 *
 *   npx tsx scripts/stress-production.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";

import { buildPathsWorkbook, exportFileName } from "../lib/export/paths-xlsx";
import { generatePaths } from "../lib/engine/paths";
import { annualiseDrift, annualiseMu, annualiseSigma, formatPct } from "../lib/format";
import type { PathGenerateRequest, PathGenerateResult } from "../lib/types";

const BASE = process.env.FT_BASE_URL ?? "https://structured-products-forwardtester.vercel.app";

type CaseResult = { name: string; ok: boolean; detail: string; ms: number };

const results: CaseResult[] = [];

function record(name: string, ok: boolean, detail: string, ms: number) {
  results.push({ name, ok, detail, ms });
  const mark = ok ? "PASS" : "FAIL";
  console.log(`[${mark}] ${name} (${ms}ms) — ${detail}`);
}

async function api<T>(path: string, init?: RequestInit): Promise<{ status: number; body: T; ms: number }> {
  const t0 = Date.now();
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const ms = Date.now() - t0;
  const body = (await res.json()) as T;
  if (!res.ok) {
    throw new Error(`${path} → HTTP ${res.status}: ${JSON.stringify(body)}`);
  }
  return { status: res.status, body, ms };
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function validateXlsxBuffer(buf: ArrayBuffer, expectPaths: number, expectIndex: string) {
  const head = new Uint8Array(buf.slice(0, 2));
  assert(head[0] === 0x50 && head[1] === 0x4b, "not a ZIP/xlsx (missing PK header)");
  assert(buf.byteLength > 50_000, `xlsx too small: ${buf.byteLength} bytes`);

  const zip = await JSZip.loadAsync(Buffer.from(buf));
  const names = Object.keys(zip.files);
  assert(names.some((n) => n.includes("worksheets/sheet")), "no worksheet parts in zip");
  assert(names.some((n) => n.includes("workbook.xml")), "missing workbook.xml");

  const wbXml = await zip.file("xl/workbook.xml")!.async("string");
  const sheetNames = [...wbXml.matchAll(/name="([^"]+)"/g)].map((m) => m[1]!);
  assert(sheetNames.includes("Parameters"), `missing Parameters: ${sheetNames.join(",")}`);
  assert(sheetNames.includes("Terminals"), `missing Terminals: ${sheetNames.join(",")}`);
  assert(sheetNames.includes("Percentile Bands"), `missing Bands: ${sheetNames.join(",")}`);
  const simSheets = sheetNames.filter((n) => n.startsWith("Simulated") || n.startsWith("Sim "));
  assert(simSheets.length >= 1, `missing Simulated sheet: ${sheetNames.join(",")}`);

  const paramsXml = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
  assert(
    paramsXml.toLowerCase().includes(expectIndex.toLowerCase()),
    `Parameters XML missing index ${expectIndex}`,
  );

  // Terminals is always last-but-one sheet (before Percentile Bands)
  const terminalSheetIdx = sheetNames.indexOf("Terminals") + 1;
  const termXml = await zip.file(`xl/worksheets/sheet${terminalSheetIdx}.xml`)!.async("string");
  const termRows = (termXml.match(/<row /g) || []).length;
  assert(termRows >= expectPaths + 1, `Terminals rows ${termRows} < ${expectPaths + 1}`);

  let simRows = 0;
  let simCols = 0;
  for (let i = 0; i < sheetNames.length; i++) {
    const name = sheetNames[i]!;
    if (!(name.startsWith("Simulated") || name.startsWith("Sim "))) continue;
    const xml = await zip.file(`xl/worksheets/sheet${i + 1}.xml`)!.async("string");
    const rows = (xml.match(/<row /g) || []).length;
    simRows += Math.max(0, rows - 1);
    const headerRow = xml.match(/<row r="1"[^>]*>([\s\S]*?)<\/row>/);
    if (headerRow) {
      const cols = (headerRow[1]!.match(/<c[\s>]/g) || []).length;
      if (cols > simCols) simCols = cols;
    }
  }
  assert(simRows >= expectPaths, `Simulated path rows ${simRows} < ${expectPaths}`);
  assert(simCols >= 10, `Simulated cols too few: ${simCols}`);

  return {
    bytes: buf.byteLength,
    sheets: sheetNames,
    terminalRows: termRows - 1,
    simRows,
    simCols,
    simSheetCount: simSheets.length,
  };
}

async function runCase(label: string, req: PathGenerateRequest) {
  const t0 = Date.now();
  try {
    const { body: gen, ms: genMs } = await api<PathGenerateResult>("/api/paths/generate", {
      method: "POST",
      body: JSON.stringify(req),
    });
    assert(gen.nPaths === req.nPaths, `nPaths ${gen.nPaths} != ${req.nPaths}`);
    assert(gen.nSessions > 1, "nSessions");
    assert(gen.terminals.p50 > 0, "p50");
    assert(gen.params.spot0 > 0, "spot0");
    assert(gen.bands.length > 0, "bands");

    // Lock exact production params (same as UI download)
    const locked: PathGenerateRequest = {
      index: gen.index,
      nPaths: gen.nPaths === 10000 ? 10000 : 5000,
      tenorDays: gen.tenorDays,
      mode: "manual",
      mu: gen.params.meanReturn,
      sigma: gen.params.stdDev,
      spot0: gen.params.spot0,
      asof: gen.params.asof,
    };

    // Local engine parity with production generate
    const local = generatePaths(locked);
    assert(Math.abs(local.terminals.p50 - gen.terminals.p50) < 1e-6, "local vs prod p50 mismatch");
    assert(Math.abs(local.terminals.mean - gen.terminals.mean) < 1e-6, "local vs prod mean mismatch");

    const tX = Date.now();
    const buf = await buildPathsWorkbook(locked);
    const xlsxMs = Date.now() - tX;
    const meta = await validateXlsxBuffer(buf, locked.nPaths, locked.index);
    const file = exportFileName(locked);
    const out = resolve(process.cwd(), "scripts", `_stress-${label}.xlsx`);
    writeFileSync(out, Buffer.from(buf));

    record(
      label,
      true,
      `gen ${genMs}ms xlsx ${xlsxMs}ms ${(meta.bytes / 1024 / 1024).toFixed(2)}MB rows=${meta.simRows} cols=${meta.simCols} p50=${gen.terminals.p50.toFixed(3)} spot=${gen.params.spot0} asof=${gen.params.asof} ann=${formatPct(annualiseMu(gen.params.meanReturn), 3)}/${formatPct(annualiseSigma(gen.params.stdDev), 3)}/${formatPct(annualiseDrift(gen.params.drift), 3)} file=${file}`,
      Date.now() - t0,
    );
  } catch (e) {
    record(label, false, e instanceof Error ? e.message : String(e), Date.now() - t0);
  }
}

async function main() {
  console.log(`BASE ${BASE}\n`);

  // 1) Sync
  {
    const t0 = Date.now();
    try {
      const { body, ms } = await api<{
        ok: boolean;
        nifty: { lastDate: string; spot0: number; added: number };
        sensex: { lastDate: string; spot0: number; added: number };
        errors: string[];
      }>("/api/sync");
      assert(body.nifty.spot0 > 0 && body.sensex.spot0 > 0, "spots");
      assert(body.nifty.lastDate >= "2026-01-01", "nifty tip stale?");
      record(
        "prod.sync",
        true,
        `nifty ${body.nifty.lastDate}@${body.nifty.spot0} (+${body.nifty.added}) sensex ${body.sensex.lastDate}@${body.sensex.spot0} (+${body.sensex.added}) errors=${body.errors.length}`,
        ms,
      );
    } catch (e) {
      record("prod.sync", false, e instanceof Error ? e.message : String(e), Date.now() - t0);
    }
  }

  // 2) Market meta both indices
  for (const index of ["nifty", "sensex"] as const) {
    const t0 = Date.now();
    try {
      const { body, ms } = await api<{ lastDate: string; spot0: number; nCloses: number }>(
        `/api/market?index=${index}`,
      );
      assert(body.nCloses > 6000, "history short");
      record(`prod.market.${index}`, true, `${body.lastDate} spot=${body.spot0} n=${body.nCloses}`, ms);
    } catch (e) {
      record(`prod.market.${index}`, false, e instanceof Error ? e.message : String(e), Date.now() - t0);
    }
  }

  // 3) GBM estimate
  {
    const t0 = Date.now();
    try {
      const { body, ms } = await api<{
        meanReturn: number;
        stdDev: number;
        drift: number;
        spot0: number;
        asof: string;
      }>("/api/gbm/estimate", {
        method: "POST",
        body: JSON.stringify({ index: "nifty", startDate: "2001-01-01" }),
      });
      const identity = body.meanReturn - 0.5 * body.stdDev * body.stdDev;
      assert(Math.abs(identity - body.drift) < 1e-15, "drift identity");
      record(
        "prod.gbm.estimate",
        true,
        `μ=${formatPct(body.meanReturn, 3)} σ=${formatPct(body.stdDev, 3)} drift=${formatPct(body.drift, 3)} ann=${formatPct(annualiseMu(body.meanReturn), 3)}/${formatPct(annualiseSigma(body.stdDev), 3)}/${formatPct(annualiseDrift(body.drift), 3)} spot=${body.spot0} asof=${body.asof}`,
        ms,
      );
    } catch (e) {
      record("prod.gbm.estimate", false, e instanceof Error ? e.message : String(e), Date.now() - t0);
    }
  }

  // 4) Generate + Excel cases (production generate → locked Excel)
  await runCase("nifty-5k-1940", {
    index: "nifty",
    nPaths: 5000,
    tenorDays: 1940,
    mode: "historical",
    startDate: "2001-01-01",
  });

  await runCase("sensex-5k-1940", {
    index: "sensex",
    nPaths: 5000,
    tenorDays: 1940,
    mode: "historical",
    startDate: "2001-01-01",
  });

  await runCase("nifty-10k-1940", {
    index: "nifty",
    nPaths: 10000,
    tenorDays: 1940,
    mode: "historical",
    startDate: "2001-01-01",
  });

  await runCase("nifty-5k-manual", {
    index: "nifty",
    nPaths: 5000,
    tenorDays: 500,
    mode: "manual",
    mu: 0.0005,
    sigma: 0.012,
  });

  // Concurrent generate stress
  {
    const t0 = Date.now();
    try {
      const jobs = await Promise.all(
        [1, 2, 3].map(() =>
          api<PathGenerateResult>("/api/paths/generate", {
            method: "POST",
            body: JSON.stringify({
              index: "nifty",
              nPaths: 5000,
              tenorDays: 365,
              mode: "historical",
              startDate: "2001-01-01",
            }),
          }),
        ),
      );
      const p50s = jobs.map((j) => j.body.terminals.p50);
      assert(p50s.every((p) => Math.abs(p - p50s[0]!) < 1e-9), "concurrent runs not deterministic");
      record("prod.concurrent.3x5k", true, `p50=${p50s[0]!.toFixed(3)} maxGenMs=${Math.max(...jobs.map((j) => j.ms))}`, Date.now() - t0);
    } catch (e) {
      record("prod.concurrent.3x5k", false, e instanceof Error ? e.message : String(e), Date.now() - t0);
    }
  }

  console.log("\n======== SUMMARY ========");
  const failed = results.filter((r) => !r.ok);
  const passed = results.filter((r) => r.ok);
  for (const r of results) {
    console.log(`${r.ok ? "✓" : "✗"} ${r.name}`);
  }
  console.log(`\n${passed.length}/${results.length} passed, ${failed.length} failed`);
  if (failed.length) {
    console.error("FAILURES:\n" + failed.map((f) => `- ${f.name}: ${f.detail}`).join("\n"));
    process.exit(1);
  }
  console.log("\nPRODUCTION STRESS: ALL GREEN");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
