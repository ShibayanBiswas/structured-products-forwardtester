import niftyRaw from "@/lib/data/nifty.json";
import sensexRaw from "@/lib/data/sensex.json";
import { addCalendarDays } from "@/lib/dates";
import { fetchYahooDaily } from "@/lib/yahoo";
import type { IndexBar, IndexKind, MarketMeta } from "@/lib/types";

const CACHE: Record<IndexKind, IndexBar[]> = {
  nifty: (niftyRaw as IndexBar[]).filter((b) => b.date && b.close > 0),
  sensex: (sensexRaw as IndexBar[]).filter((b) => b.date && b.close > 0),
};

let lastSyncAt = 0;
let syncInFlight: Promise<SyncReport> | null = null;
const SYNC_TTL_MS = 15 * 60 * 1000; // refresh at most every 15 minutes per isolate

export type SyncReport = {
  ok: boolean;
  syncedAt: string;
  nifty: { added: number; lastDate: string; spot0: number };
  sensex: { added: number; lastDate: string; spot0: number };
  errors: string[];
};

export function loadIndex(index: IndexKind): IndexBar[] {
  return CACHE[index];
}

export function marketMeta(index: IndexKind): MarketMeta {
  const bars = loadIndex(index);
  if (!bars.length) throw new Error(`No closes for ${index}`);
  return {
    index,
    firstDate: bars[0]!.date,
    lastDate: bars.at(-1)!.date,
    spot0: bars.at(-1)!.close,
    nCloses: bars.length,
  };
}

/** Closes in [start, end] inclusive. */
export function sliceBars(index: IndexKind, start: string, end: string): IndexBar[] {
  return loadIndex(index).filter((b) => b.date >= start && b.date <= end);
}

export function latestSpot(index: IndexKind): { date: string; close: number } {
  const bars = loadIndex(index);
  const last = bars.at(-1);
  if (!last) throw new Error(`No closes for ${index}`);
  return { date: last.date, close: last.close };
}

/** Merge newer Yahoo bars into the in-memory series (sorted, deduped). */
export function mergeLiveBars(index: IndexKind, fresh: IndexBar[]): number {
  if (!fresh.length) return 0;
  const map = new Map(CACHE[index].map((b) => [b.date, b.close]));
  let added = 0;
  for (const row of fresh) {
    if (!(row.close > 0) || !row.date) continue;
    const prev = map.get(row.date);
    if (prev == null) {
      map.set(row.date, row.close);
      added += 1;
    } else if (prev !== row.close) {
      map.set(row.date, row.close); // revise same-day print
    }
  }
  CACHE[index] = [...map.entries()]
    .map(([date, close]) => ({ date, close }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return added;
}

async function syncOne(index: IndexKind): Promise<{ added: number; error?: string }> {
  const tip = CACHE[index].at(-1)?.date ?? "2001-01-01";
  // Look back a few days so holidays / gaps heal, then forward past today.
  const startIso = addCalendarDays(tip, -7);
  const period1 = Math.floor(new Date(`${startIso}T00:00:00+05:30`).getTime() / 1000);
  const period2 = Math.floor(Date.now() / 1000) + 86400;
  const rows = await fetchYahooDaily(index, period1, period2);
  if (!rows.length) {
    return { added: 0, error: `Yahoo returned no rows for ${index}` };
  }
  const added = mergeLiveBars(
    index,
    rows.filter((r) => r.date >= tip),
  );
  return { added };
}

/** Pull latest Nifty/Sensex closes from Yahoo; TTL-cached per serverless isolate. */
export async function ensureMarketSynced(force = false): Promise<SyncReport> {
  const now = Date.now();
  if (!force && now - lastSyncAt < SYNC_TTL_MS && lastSyncAt > 0) {
    const n = marketMeta("nifty");
    const s = marketMeta("sensex");
    return {
      ok: true,
      syncedAt: new Date(lastSyncAt).toISOString(),
      nifty: { added: 0, lastDate: n.lastDate, spot0: n.spot0 },
      sensex: { added: 0, lastDate: s.lastDate, spot0: s.spot0 },
      errors: [],
    };
  }
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const errors: string[] = [];
    const nifty = await syncOne("nifty").catch((e: Error) => {
      errors.push(`nifty: ${e.message}`);
      return { added: 0 };
    });
    const sensex = await syncOne("sensex").catch((e: Error) => {
      errors.push(`sensex: ${e.message}`);
      return { added: 0 };
    });
    lastSyncAt = Date.now();
    const n = marketMeta("nifty");
    const s = marketMeta("sensex");
    return {
      ok: errors.length === 0,
      syncedAt: new Date(lastSyncAt).toISOString(),
      nifty: { added: nifty.added, lastDate: n.lastDate, spot0: n.spot0 },
      sensex: { added: sensex.added, lastDate: s.lastDate, spot0: s.spot0 },
      errors,
    };
  })();

  try {
    return await syncInFlight;
  } finally {
    syncInFlight = null;
  }
}
