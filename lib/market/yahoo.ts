import { lastSettledDay } from "@/lib/dates";
import type { IndexBar, Underlying } from "@/lib/types";

export const YAHOO_SYMBOL: Record<Underlying, string> = { nifty: "^NSEI", sensex: "^BSESN" };

function istDate(seconds: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(seconds * 1000));
}

/**
 * Yahoo Finance daily closes keyed by IST calendar day, rounded to the two decimals an index
 * prints. A bar for a session that has not settled (before 16:00 IST) is dropped.
 */
export async function fetchYahooDaily(underlying: Underlying, fromIso: string, timeoutMs = 9000): Promise<IndexBar[]> {
  const period1 = Math.floor(Date.parse(`${fromIso}T00:00:00+05:30`) / 1000);
  const period2 = Math.floor(Date.now() / 1000) + 86400;
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(YAHOO_SYMBOL[underlying])}` +
    `?interval=1d&period1=${period1}&period2=${period2}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; SP-Forwardtester/2.0)" },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Yahoo ${YAHOO_SYMBOL[underlying]} answered ${res.status}`);
  const body = (await res.json()) as {
    chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> };
  };
  const r = body.chart?.result?.[0];
  const stamps = r?.timestamp ?? [];
  const closes = r?.indicators?.quote?.[0]?.close ?? [];
  const settled = lastSettledDay();
  const byDate = new Map<string, number>();
  for (let i = 0; i < stamps.length; i++) {
    const c = closes[i];
    if (c == null || !Number.isFinite(c) || c <= 0) continue;
    const d = istDate(stamps[i]!);
    if (d > settled) continue;
    byDate.set(d, Math.round(c * 100) / 100);
  }
  return [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, close]) => ({ date, close }));
}
