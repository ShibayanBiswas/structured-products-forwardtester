import { apiError, handle, json } from "@/lib/api";
import { isValidIso } from "@/lib/dates";
import { closeOnOrBefore, getBars } from "@/lib/market/series";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Nifty and Sensex closes on the session on or before a date, as Primary SP auto fills them. */
export async function GET(req: Request) {
  return handle(async () => {
    const date = new URL(req.url).searchParams.get("date") ?? "";
    if (!isValidIso(date)) return apiError("date must be YYYY-MM-DD", 400);
    const [n, s] = await Promise.all([getBars("nifty"), getBars("sensex")]);
    return json({ date, nifty: closeOnOrBefore(n, date), sensex: closeOnOrBefore(s, date) });
  });
}
