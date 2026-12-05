/**
 * Server side index history. The bundled closes (Yahoo, refreshed by npm run bake:market)
 * are merged with fresh Yahoo bars at most every 15 minutes per server instance, so spot,
 * μ, σ and the historical expiry closes follow the market without a redeploy.
 */
import niftySeed from "@/lib/data/nifty.json";
import sensexSeed from "@/lib/data/sensex.json";
import { addDays } from "@/lib/dates";
import { indexOnOrBefore } from "@/lib/engine/calendar";
import { fetchYahooDaily } from "@/lib/market/yahoo";
import type { IndexBar, MarketTip, Underlying } from "@/lib/types";

type Packed = { dates: string[]; closes: number[] };

function unpack(p: Packed): IndexBar[] {
  return p.dates.map((date, i) => ({ date, close: p.closes[i]! }));
}

type State = { bars: Record<Underlying, IndexBar[]>; syncedAt: number; task: Promise<void> | null; lastError: string | null };
const g = globalThis as unknown as { __ftMarket?: State };
const state: State =
  g.__ftMarket ??
  (g.__ftMarket = {
    bars: { nifty: unpack(niftySeed as Packed), sensex: unpack(sensexSeed as Packed) },
    syncedAt: 0,
    task: null,
    lastError: null,
  });

const TTL_MS = 15 * 60 * 1000;
const FORCE_MIN_MS = 60 * 1000;

function merge(base: IndexBar[], fresh: IndexBar[]): IndexBar[] {
  if (!fresh.length) return base;
  const from = fresh[0]!.date;
  const keep = base.filter((b) => b.date < from);
  return [...keep, ...fresh];
}

async function syncAll(): Promise<void> {
  const errors: string[] = [];
  await Promise.all(
    (["nifty", "sensex"] as const).map(async (u) => {
      const bars = state.bars[u];
      const from = addDays(bars[bars.length - 1]!.date, -10);
      try {
        const fresh = await fetchYahooDaily(u, from, process.env.VERCEL ? 6000 : 12000);
        state.bars[u] = merge(bars, fresh);
      } catch (e) {
        errors.push(`${u}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }),
  );
  state.lastError = errors.length ? errors.join("; ") : null;
  state.syncedAt = Date.now();
}

/** Bring the series up to date; cheap when synced in the last 15 minutes. */
export async function ensureFresh(force = false): Promise<void> {
  const age = Date.now() - state.syncedAt;
  if (age < (force ? FORCE_MIN_MS : TTL_MS)) return;
  if (!state.task) state.task = syncAll().finally(() => (state.task = null));
  await state.task;
}

export async function getBars(u: Underlying): Promise<IndexBar[]> {
  await ensureFresh();
  return state.bars[u];
}

export function tipOf(u: Underlying, bars: IndexBar[]): MarketTip {
  const last = bars[bars.length - 1]!;
  return {
    underlying: u,
    firstDate: bars[0]!.date,
    lastDate: last.date,
    spot: last.close,
    previousClose: bars[bars.length - 2]?.close ?? last.close,
    nCloses: bars.length,
  };
}

export function syncStatus(): { syncedAt: string | null; error: string | null } {
  return { syncedAt: state.syncedAt ? new Date(state.syncedAt).toISOString() : null, error: state.lastError };
}

/** Close on the session on or before the date, with the session used. */
export function closeOnOrBefore(bars: readonly IndexBar[], date: string): IndexBar | null {
  const dates = bars.map((b) => b.date);
  const i = indexOnOrBefore(dates, date);
  return i >= 0 ? bars[i]! : null;
}
