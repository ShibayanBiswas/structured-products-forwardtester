import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

import { generatePaths } from "../lib/engine/paths";
import { buildPathsWorkbook } from "../lib/export/paths-xlsx";
import { ensureMarketSynced } from "../lib/market";

async function main() {
  await ensureMarketSynced(true);

  const r = generatePaths({
    index: "nifty",
    nPaths: 10000,
    tenorDays: 1940,
    mode: "historical",
    startDate: "2001-01-01",
  });
  console.log("gen10k", r.elapsedMs, "ms p50", r.terminals.p50.toFixed(3));

  const t0 = Date.now();
  const buf = await buildPathsWorkbook({
    index: "nifty",
    nPaths: 10000,
    tenorDays: 1940,
    mode: "manual",
    mu: r.params.meanReturn,
    sigma: r.params.stdDev,
    spot0: r.params.spot0,
    asof: r.params.asof,
  });
  const path = "scripts/_stress-nifty-10k-1940.xlsx";
  writeFileSync(path, Buffer.from(buf));
  const head = Buffer.from(buf).subarray(0, 2);
  console.log(
    "xlsx10k",
    (buf.byteLength / 1024 / 1024).toFixed(2) + "MB",
    Date.now() - t0 + "ms",
    "PK",
    head[0] === 0x50 && head[1] === 0x4b,
  );

  const listing = execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      "Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::OpenRead((Resolve-Path 'scripts/_stress-nifty-10k-1940.xlsx')).Entries | ForEach-Object { $_.FullName }",
    ],
    { encoding: "utf8" },
  );
  console.log(listing);

  const sx = generatePaths({
    index: "sensex",
    nPaths: 5000,
    tenorDays: 1940,
    mode: "historical",
    startDate: "2001-01-01",
  });
  const buf2 = await buildPathsWorkbook({
    index: "sensex",
    nPaths: 5000,
    tenorDays: 1940,
    mode: "manual",
    mu: sx.params.meanReturn,
    sigma: sx.params.stdDev,
    spot0: sx.params.spot0,
    asof: sx.params.asof,
  });
  writeFileSync("scripts/_stress-sensex-5k-1940.xlsx", Buffer.from(buf2));
  console.log("sensex5k", (buf2.byteLength / 1024 / 1024).toFixed(2) + "MB", "spot", sx.params.spot0);
  console.log("OK");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
