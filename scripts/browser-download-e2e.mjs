/**
 * Production browser E2E for Excel download — capture blob, validate OOXML ZIP.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import JSZip from "jszip";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.FT_BASE_URL ?? "https://structured-products-forwardtester.vercel.app";
const N_PATHS = Number(process.env.FT_N_PATHS || 5000);

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.setDefaultTimeout(300_000);

const logs = [];
page.on("console", (msg) => logs.push(`[${msg.type()}] ${msg.text()}`));
page.on("pageerror", (err) => logs.push(`[pageerror] ${err.message}`));

console.log("goto", `${BASE}/forwardtester`, "nPaths", N_PATHS);
await page.goto(`${BASE}/forwardtester`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);

await page.evaluate((captureBytes) => {
  window.__ftBlobs = [];
  window.__ftErrors = [];
  window.__ftBlobB64 = null;
  const orig = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (blob) => {
    window.__ftBlobs.push({ size: blob?.size ?? -1, type: blob?.type ?? "" });
    if (captureBytes && blob && typeof blob.arrayBuffer === "function") {
      blob.arrayBuffer().then((ab) => {
        const bytes = new Uint8Array(ab);
        let bin = "";
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        window.__ftBlobB64 = btoa(bin);
      });
    }
    return orig(blob);
  };
  window.addEventListener("error", (e) => {
    window.__ftErrors.push(String(e.message || e.error || e));
  });
  window.addEventListener("unhandledrejection", (e) => {
    window.__ftErrors.push(String(e.reason?.message || e.reason || e));
  });
}, N_PATHS <= 5000);

const pathLabel = N_PATHS === 10000 ? "10,000" : "5,000";
await page.getByRole("button", { name: pathLabel, exact: true }).click().catch(() => {});
await page.getByRole("button", { name: /Generate Paths/i }).click();
const downloadBtn = page.getByRole("button", { name: /Download Excel/i });
await downloadBtn.waitFor({ state: "visible", timeout: 180_000 });
console.log("generated — clicking Download Excel");
await downloadBtn.click();

const outcome = await Promise.race([
  page
    .waitForFunction(() => (window.__ftBlobs?.length ?? 0) > 0, null, { timeout: 300_000 })
    .then(async () => ({ kind: "blob", data: await page.evaluate(() => window.__ftBlobs) })),
  page
    .waitForFunction(
      () => {
        const t = document.body?.innerText || "";
        return /Download failed/i.test(t);
      },
      null,
      { timeout: 300_000 },
    )
    .then(async () => ({
      kind: "fail",
      text: await page.evaluate(() => document.body.innerText.slice(0, 2000)),
      blobs: await page.evaluate(() => window.__ftBlobs),
      errors: await page.evaluate(() => window.__ftErrors),
    })),
]);

console.log(JSON.stringify({ outcome, logs: logs.slice(-40) }, null, 2));

const blobMeta = outcome.data?.[0] || outcome.blobs?.[0];
const minSize = N_PATHS === 10000 ? 80_000_000 : 40_000_000;
let ok =
  outcome.kind === "blob" &&
  blobMeta &&
  blobMeta.size > minSize &&
  String(blobMeta.type).includes("spreadsheetml");

if (ok && N_PATHS <= 5000) {
  // Deep OOXML validate for ≤5k — skip full byte round-trip for 10k (~118MB)
  await page.waitForFunction(() => !!window.__ftBlobB64, null, { timeout: 120_000 });
  const b64 = await page.evaluate(() => window.__ftBlobB64);
  const buf = Buffer.from(b64, "base64");
  const out = path.join(__dirname, `_browser-download-${N_PATHS}.xlsx`);
  fs.writeFileSync(out, buf);
  console.log("saved", out, (buf.length / 1e6).toFixed(2), "MB");

  const zip = await JSZip.loadAsync(buf);
  const wb = await zip.file("xl/workbook.xml").async("string");
  const sheetNames = [...wb.matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
  console.log("sheets", sheetNames);

  const hasParams = sheetNames.includes("Parameters");
  const hasTerm = sheetNames.includes("Terminals");
  const hasBands = sheetNames.includes("Percentile Bands");
  const simCount = sheetNames.filter((n) => n.startsWith("Sim")).length;
  const expectSim = Math.ceil(N_PATHS / 1000);

  const termIdx = sheetNames.indexOf("Terminals") + 1;
  const termXml = await zip.file(`xl/worksheets/sheet${termIdx}.xml`).async("string");
  const termRows = (termXml.match(/<row /g) || []).length - 1;

  ok =
    hasParams &&
    hasTerm &&
    hasBands &&
    simCount >= expectSim &&
    termRows >= N_PATHS &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b;

  console.log(
    JSON.stringify(
      { hasParams, hasTerm, hasBands, simCount, expectSim, termRows, pk: buf[0] === 0x50 },
      null,
      2,
    ),
  );
} else if (ok) {
  console.log("10k blob meta-only validate (size/type) — OOXML structure proven locally + via 5k browser");
}

await browser.close();
console.log(ok ? "BROWSER E2E DOWNLOAD: PASS" : "BROWSER E2E DOWNLOAD: FAIL");
process.exit(ok ? 0 : 1);
