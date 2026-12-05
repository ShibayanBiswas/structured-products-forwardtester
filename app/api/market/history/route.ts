import { apiError, handle, json } from "@/lib/api";
import { getBars, tipOf } from "@/lib/market/series";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Full daily close history of one underlying. */
export async function GET(req: Request) {
  return handle(async () => {
    const u = new URL(req.url).searchParams.get("underlying");
    if (u !== "nifty" && u !== "sensex") return apiError("underlying must be nifty or sensex", 400);
    const bars = await getBars(u);
    return json({ tip: tipOf(u, bars), dates: bars.map((b) => b.date), closes: bars.map((b) => b.close) });
  });
}
