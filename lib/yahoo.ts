import { lastSettledSessionDay } from "@/lib/dates";
import type { IndexBar, IndexKind } from "@/lib/types";

const SYMBOL: Record<IndexKind, string> = {
  nifty: "^NSEI",
  sensex: "^BSESN",
};

function istDateKeyFromUnix(seconds: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(seconds * 1000));
}

/** Yahoo Finance daily closes for an index (IST date keys). */
export async function fetchYahooDaily(
  index: IndexKind,
  period1Unix: number,
  period2Unix: number,
): Promise<IndexBar[]> {
  const symbol = SYMBOL[index];
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?interval=1d&period1=${period1Unix}&period2=${period2Unix}`;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 ARWL-Forwardtester/1.0" },
      cache: "no-store",
      signal: AbortSignal.timeout(process.env.VERCEL ? 8_000 : 20_000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          timestamp?: number[];
          indicators?: { quote?: Array<{ close?: Array<number | null> }> };
        }>;
      };
    };
    const stamps = json.chart?.result?.[0]?.timestamp ?? [];
    const closes = json.chart?.result?.[0]?.indicators?.quote?.[0]?.close ?? [];
    const settled = lastSettledSessionDay();
    const out: IndexBar[] = [];
    for (let i = 0; i < stamps.length; i++) {
      const close = closes[i];
      if (close == null || !Number.isFinite(close) || !(close > 0)) continue;
      const date = istDateKeyFromUnix(stamps[i]!);
      if (date > settled) continue; // drop unfinished session bar
      out.push({ date, close: Number(close) });
    }
    return out;
  } catch {
    return [];
  }
}
