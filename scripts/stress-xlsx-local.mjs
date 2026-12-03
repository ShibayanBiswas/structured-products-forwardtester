import { createRequire } from "module";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import JSZip from "jszip";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

// Use tsx register via child — call compiled path through dynamic import of ts via tsx CLI wrapper
const require = createRequire(import.meta.url);

async function main() {
  // Spawn via dynamic import after registering tsx
  await import("tsx/esm");
  const mod = await import("../lib/export/paths-xlsx.ts");
  const { buildPathsWorkbook, exportFileName } = mod;

  const req = {
    index: "nifty",
    nPaths: 5000,
    tenorDays: 1940,
    mode: "historical",
    startDate: "2001-01-01",
  };

  console.log("building", exportFileName(req), "...");
  const t0 = Date.now();
  const buf = await buildPathsWorkbook(req);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log("built", (buf.byteLength / 1e6).toFixed(2), "MB in", secs, "s");

  const out = path.join(root, "tmp-nifty-5k.xlsx");
  fs.writeFileSync(out, Buffer.from(buf));

  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  console.log("zip entries", names.length);

  const wb = await zip.file("xl/workbook.xml").async("string");
  const sheetNames = [...wb.matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
  console.log("sheet names", sheetNames);

  const sheet2 = zip.file("xl/worksheets/sheet2.xml");
  if (!sheet2) throw new Error("missing sheet2");
  const s2 = await sheet2.async("string");
  const rowCount = (s2.match(/<row /g) || []).length;
  console.log(
    "sim sheet rows",
    rowCount,
    "has nums",
    s2.includes("<v>"),
    "sizeMB",
    (s2.length / 1e6).toFixed(2),
  );

  if (rowCount < 1000) throw new Error(`expected >=1000 rows, got ${rowCount}`);
  if (!s2.includes("<v>")) throw new Error("sim sheet missing numeric cells");
  if (sheetNames.length < 7) throw new Error(`expected >=7 sheets, got ${sheetNames.length}`);

  console.log("LOCAL_XLSX_OK");
}

main().catch((e) => {
  console.error("FAIL", e);
  process.exit(1);
});
