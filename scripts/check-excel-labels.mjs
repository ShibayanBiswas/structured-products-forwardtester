import JSZip from "jszip";
import fs from "fs";

const file = process.argv[2] || "tmp-nifty-5000.xlsx";
const buf = fs.readFileSync(file);
const z = await JSZip.loadAsync(buf);
const names = Object.keys(z.files);
if (!names.includes("xl/styles.xml")) {
  console.error("MISSING styles.xml");
  process.exit(1);
}
const p = await z.file("xl/worksheets/sheet1.xml").async("string");
const texts = [...p.matchAll(/<t>([^<]*)<\/t>/g)].map((m) => m[1]);
console.log(texts.join("\n"));
const need = [
  "Daily Average Return",
  "Daily Volatility",
  "Daily Drift",
  "Annual Average Return",
  "Annual Volatility",
  "Annual Drift",
  "Current Nifty Spot",
  "Parameter Source",
  "Number Of Paths",
];
const missing = need.filter((n) => !texts.includes(n));
const bad = texts.filter((t) => /[μσ½√≈₀×]|Ann\.|GBM|μ \/|σ/.test(t));
if (missing.length || bad.length) {
  console.error(JSON.stringify({ missing, bad }, null, 2));
  process.exit(1);
}
console.log("EXCEL_LABELS_AND_STYLES_OK");
