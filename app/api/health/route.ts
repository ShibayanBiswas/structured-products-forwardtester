import { handle, json } from "@/lib/api";
import { getMaster } from "@/lib/data/products";
import { mongoConfigured } from "@/lib/db/mongo";
import { getBars, syncStatus, tipOf } from "@/lib/market/series";
import type { DatasetInfo } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Product master version and live index tips. Read uncached by every page load. */
export async function GET() {
  return handle(async () => {
    const [master, nifty, sensex] = await Promise.all([getMaster(), getBars("nifty"), getBars("sensex")]);
    const n = tipOf("nifty", nifty);
    const s = tipOf("sensex", sensex);
    const info: DatasetInfo & { sync: ReturnType<typeof syncStatus> } = {
      source: master.source,
      version: master.version,
      updatedAt: master.updatedAt,
      sources: master.sources,
      counts: {
        products: master.products.length,
        nifty: master.products.filter((p) => p.underlying === "nifty").length,
        sensex: master.products.filter((p) => p.underlying === "sensex").length,
      },
      market: {
        nifty: { lastDate: n.lastDate, spot: n.spot, nCloses: n.nCloses },
        sensex: { lastDate: s.lastDate, spot: s.spot, nCloses: s.nCloses },
      },
      uploadsEnabled: mongoConfigured() && Boolean(process.env.DESK_WRITE_KEY),
      sync: syncStatus(),
    };
    return json(info);
  });
}
