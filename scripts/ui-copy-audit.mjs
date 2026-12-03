/**
 * Production UI copy audit — fail if math symbols / slash-heavy jargon appear on screen.
 */
import { chromium } from "playwright";

const BASE = process.env.FT_BASE_URL ?? "https://structured-products-forwardtester.vercel.app";
const FORBIDDEN = /[μσ½√≈₀×·]|Ann\.|GBM|Monte Carlo|Spot₀|μ\s*\/\s*σ|S_t\s*=|katex|LaTeX|P5\s*[–-]\s*P95|\(μ|\(σ/i;

const pages = ["/", "/forwardtester", "/intel"];
const browser = await chromium.launch({ headless: true });
const failures = [];

for (const path of pages) {
  const page = await browser.newPage();
  page.setDefaultTimeout(120_000);
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);

  if (path === "/forwardtester") {
    await page.getByRole("button", { name: "5,000", exact: true }).click().catch(() => {});
    await page.waitForTimeout(800);
  }

  const text = await page.evaluate(() => document.body?.innerText || "");
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (FORBIDDEN.test(line)) {
      failures.push({ path, line });
    }
  }

  // Spot-check key clean labels exist on forwardtester
  if (path === "/forwardtester") {
    const need = [
      "Daily average return",
      "Daily volatility",
      "Daily drift",
      "Annual average return",
      "Annual volatility",
      "Annual drift",
      "Current Nifty spot",
      "Parameter source",
      "Tenor",
    ];
    for (const n of need) {
      if (!text.includes(n)) failures.push({ path, line: `MISSING: ${n}` });
    }
  }

  await page.close();
}

await browser.close();

if (failures.length) {
  console.log(JSON.stringify({ ok: false, failures }, null, 2));
  process.exit(1);
}

console.log("UI_COPY_AUDIT: PASS");
