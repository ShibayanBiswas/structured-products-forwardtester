/**
 * Global expiry calendar: every unique date of the Final Expiries column for one
 * underlying. A date on or before the path set as-of is history (the Yahoo close on that
 * session, or the session before when the date was a holiday); a later date is read from a
 * simulated path at the last forward session on or before it.
 */
import { indexOnOrBefore } from "@/lib/engine/calendar";
import { stepForDate, type PathSet } from "@/lib/engine/pathset";
import type { GlobalExpiry, IndexBar, Product, Underlying } from "@/lib/types";

/** Last Final Expiry of an underlying across the master: where its simulation ends. */
export function lastGlobalExpiry(products: readonly Product[], underlying: Underlying): string {
  let last = "";
  for (const p of products) if (p.underlying === underlying && p.finalExpiries[p.finalExpiries.length - 1]! > last) last = p.finalExpiries[p.finalExpiries.length - 1]!;
  return last;
}

export function globalExpiryDates(products: readonly Product[], underlying: Underlying): Map<string, number> {
  const counts = new Map<string, number>();
  for (const p of products) {
    if (p.underlying !== underlying) continue;
    for (const d of p.finalExpiries) counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return new Map([...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])));
}

export type ExpiryColumn = GlobalExpiry & {
  /** Path step of a simulated date, −1 for history or out of range. */
  step: number;
  /** True when the date lies after the end of the simulation. */
  beyond: boolean;
};

export function expiryColumns(dates: Map<string, number>, bars: readonly IndexBar[], set: PathSet): ExpiryColumn[] {
  const sessions = bars.map((b) => b.date);
  return [...dates.entries()].map(([date, products]) => {
    if (date <= set.asof) {
      const i = indexOnOrBefore(sessions, date);
      const bar = i >= 0 ? bars[i]! : null;
      return { date, session: bar?.date ?? date, historical: true, close: bar?.close ?? null, products, step: -1, beyond: false };
    }
    const step = stepForDate(set, date);
    const session = step > 0 ? set.dates[step - 1]! : step === 0 ? set.asof : date;
    return { date, session, historical: false, close: null, products, step, beyond: step < 0 };
  });
}
