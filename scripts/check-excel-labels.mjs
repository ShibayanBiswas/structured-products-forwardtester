import JSZip from "jszip";
import fs from "fs";

const buf = fs.readFileSync("scripts/_browser-download-5000.xlsx");
const z = await JSZip.loadAsync(buf);
const p = await z.file("xl/worksheets/sheet1.xml").async("string");
const texts = [...p.matchAll(/<t>([^<]*)<\/t>/g)].map((m) => m[1]);
console.log(texts.join("\n"));
const bad = texts.filter((t) => /[μσ½√≈₀×]|Ann\.|GBM|μ \/|σ/.test(t));
console.log(bad.length ? "BAD " + JSON.stringify(bad) : "EXCEL_LABELS_CLEAN");
process.exit(bad.length ? 1 : 0);
