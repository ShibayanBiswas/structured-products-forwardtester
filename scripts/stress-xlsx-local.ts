import fs from "fs";
import path from "path";
import JSZip from "jszip";

import { buildPathsWorkbook, exportFileName } from "../lib/export/paths-xlsx";

async function run(label: string, nPaths: 5000 | 10000) {
  const req = {
    index: "nifty" as const,
    nPaths,
    tenorDays: 1940,
    mode: "historical" as const,
    startDate: "2001-01-01",
  };
  console.log("\n===", label, exportFileName(req), "===");
  const t0 = Date.now();
  const buf = await buildPathsWorkbook(req);
  console.log("size_MB", (buf.byteLength / 1e6).toFixed(2), "secs", ((Date.now() - t0) / 1000).toFixed(1));

  const out = path.join(process.cwd(), `tmp-nifty-${nPaths}.xlsx`);
  fs.writeFileSync(out, Buffer.from(buf));

  const zip = await JSZip.loadAsync(buf);
  const wb = await zip.file("xl/workbook.xml")!.async("string");
  const sheetNames = [...wb.matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
  console.log("sheets", sheetNames);

  const sheet2 = await zip.file("xl/worksheets/sheet2.xml")!.async("string");
  const rows = (sheet2.match(/<row /g) || []).length;
  console.log("sheet2_rows", rows, "xml_MB", (sheet2.length / 1e6).toFixed(2));

  if (rows < 1000) throw new Error(`sheet2 rows ${rows}`);
  if (!sheet2.includes("<v>")) throw new Error("no numeric cells");
  if (sheetNames[0] !== "Parameters") throw new Error("first sheet not Parameters");
  if (!sheetNames.includes("Terminals")) throw new Error("missing Terminals");
  if (!sheetNames.includes("Percentile Bands")) throw new Error("missing Bands");
}

async function main() {
  await run("5k", 5000);
  await run("10k", 10000);
  console.log("\nLOCAL_XLSX_OK");
}

main().catch((e) => {
  console.error("FAIL", e);
  process.exit(1);
});
