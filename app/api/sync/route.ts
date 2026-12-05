import { handle, json } from "@/lib/api";
import { ensureFresh, getBars, syncStatus, tipOf } from "@/lib/market/series";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Weekday cron after the close: pull the day's Nifty and Sensex closes from Yahoo. */
export async function GET() {
  return handle(async () => {
    await ensureFresh(true);
    const [n, s] = await Promise.all([getBars("nifty"), getBars("sensex")]);
    return json({ ...syncStatus(), nifty: tipOf("nifty", n), sensex: tipOf("sensex", s) });
  });
}
