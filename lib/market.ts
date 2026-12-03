import niftyRaw from "@/lib/data/nifty.json";
import sensexRaw from "@/lib/data/sensex.json";
import type { IndexBar, IndexKind, MarketMeta } from "@/lib/types";

const CACHE: Record<IndexKind, IndexBar[]> = {
  nifty: (niftyRaw as IndexBar[]).filter((b) => b.date && b.close > 0),
  sensex: (sensexRaw as IndexBar[]).filter((b) => b.date && b.close > 0),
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
