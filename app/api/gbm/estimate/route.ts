import { apiError, handle, json, readJson } from "@/lib/api";
import { isValidIso } from "@/lib/dates";
import { estimateGbm, HISTORY_FLOOR } from "@/lib/engine/gbm";
import { getBars, tipOf } from "@/lib/market/series";

export const runtime = "nodejs";

/** Daily μ, σ and drift of an estimation window, for the live preview on the Intel page. */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson(req);
    const u = b.underlying;
    if (u !== "nifty" && u !== "sensex") return apiError("underlying must be nifty or sensex", 400);
    const bars = await getBars(u);
    const tip = tipOf(u, bars);
    const start = typeof b.windowStart === "string" && isValidIso(b.windowStart) ? b.windowStart : HISTORY_FLOOR;
    const end = typeof b.windowEnd === "string" && isValidIso(b.windowEnd) && b.windowEnd < tip.lastDate ? b.windowEnd : tip.lastDate;
    try {
      return json({ ...estimateGbm(bars, start, end), tip });
    } catch (e) {
      return apiError(e instanceof Error ? e.message : String(e), 400);
    }
  });
}
