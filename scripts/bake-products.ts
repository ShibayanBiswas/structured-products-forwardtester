/**
 * Bake the bundled product master from the desk workbook (Book2 layout) with the same
 * parser the Upload page uses.
 *   npm run bake:products -- "reference/Product Master Book2.xlsx"
 */
import fs from "node:fs";
import path from "node:path";

import { parseProductWorkbook } from "@/lib/workbook/parse";

async function main() {
  const file = process.argv[2] ?? path.join("reference", "Product Master Book2.xlsx");
  const parsed = await parseProductWorkbook(fs.readFileSync(file));
  const errors = parsed.issues.filter((i) => i.level === "error");
  for (const i of parsed.issues) console.log(`${i.level.toUpperCase()} row ${i.row} ${i.productCode ?? ""}: ${i.message}`);
  if (errors.length) throw new Error(`${errors.length} errors, nothing written`);
  const out = path.join(process.cwd(), "lib", "data", "products.json");
  fs.writeFileSync(out, JSON.stringify({ source: path.basename(file), products: parsed.products }));
  const by = (u: string) => parsed.products.filter((p) => p.underlying === u).length;
  console.log(`${parsed.products.length} products (${by("nifty")} Nifty, ${by("sensex")} Sensex) from sheet ${parsed.sheet}, header row ${parsed.headerRow}, layout ${parsed.layout} -> ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
