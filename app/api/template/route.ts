import fs from "node:fs";
import path from "node:path";

import { handle } from "@/lib/api";
import { getMaster } from "@/lib/data/products";
import { buildUploadTemplate, SAMPLE_PRODUCTS } from "@/lib/export/template";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Upload template: the live product master, or ?sample=1 for three worked examples. */
export async function GET(req: Request) {
  return handle(async () => {
    const sample = new URL(req.url).searchParams.get("sample") === "1";
    const master = await getMaster({ fresh: true });
    let logo: string | null = null;
    try {
      logo = fs.readFileSync(path.join(process.cwd(), "public", "brand", "arwl-logo.png")).toString("base64");
    } catch {
      logo = null;
    }
    const products = sample ? SAMPLE_PRODUCTS : master.products;
    const subtitle = sample
      ? "Three worked examples: a Nifty product, a Sensex product and a split Debt Component"
      : `Live product master version ${master.version}, ${master.products.length.toLocaleString("en-IN")} products. Edit and upload back.`;
    const wb = await buildUploadTemplate(products, logo, subtitle);
    const buf = await wb.xlsx.writeBuffer();
    const name = sample ? "SP-Forwardtester-Sample-Template" : `SP-Forwardtester-Product-Master-${master.version}`;
    return new Response(buf as ArrayBuffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
