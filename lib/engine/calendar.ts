/**
 * Trading calendar of a simulation. History is the real session list. Forward sessions,
 * after the as-of, are Monday to Friday less projected exchange holidays:
 *   - fixed national dates (26 Jan, 1 May, 15 Aug, 2 Oct, 25 Dec);
 *   - every month and day that was a weekday holiday in at least three of the last six years
 *     (the Gift AIF Forwardtester rule);
 *   - the month and day of every weekday holiday in the twelve months to the as-of, so the
 *     movable festivals are counted too and each forward year carries about as many sessions
 *     as a real one (about 247). An expiry that lands on a projected holiday reads the session
 *     before it, as a real expiry does.
 */
import { addDays, dayNumber, isWeekday, isoFromDayNumber } from "@/lib/dates";

const FIXED_HOLIDAYS = new Set(["01-26", "05-01", "08-15", "10-02", "12-25"]);
const LOOKBACK_YEARS = 6;
const MIN_YEAR_HITS = 3;

/** Weekdays inside the history window with no close. */
export function historicalHolidays(sessions: readonly string[]): string[] {
  if (sessions.length < 2) return [];
  const present = new Set(sessions);
  const out: string[] = [];
  const end = dayNumber(sessions[sessions.length - 1]!);
  for (let n = dayNumber(sessions[0]!); n <= end; n++) {
    const d = isoFromDayNumber(n);
    if (isWeekday(d) && !present.has(d)) out.push(d);
  }
  return out;
}

/** Month and day keys (MM-DD) projected forward. */
export function projectedHolidayKeys(sessions: readonly string[], asof: string): Set<string> {
  const cutoff = `${Number(asof.slice(0, 4)) - LOOKBACK_YEARS}-01-01`;
  const lastYear = addDays(asof, -365);
  const hits = new Map<string, Set<string>>();
  const recent = new Set<string>();
  for (const h of historicalHolidays(sessions)) {
    if (h > lastYear && h <= asof) recent.add(h.slice(5));
    if (h < cutoff || h > asof) continue;
    const key = h.slice(5);
    if (!hits.has(key)) hits.set(key, new Set());
    hits.get(key)!.add(h.slice(0, 4));
  }
  const keys = new Set([...FIXED_HOLIDAYS, ...recent]);
  for (const [k, years] of hits) if (years.size >= MIN_YEAR_HITS) keys.add(k);
  return keys;
}

/** Sessions strictly after the as-of through the end date, and how many weekdays were closed. */
export function forwardSessions(
  sessions: readonly string[],
  asof: string,
  end: string,
): { dates: string[]; holidays: number } {
  const keys = projectedHolidayKeys(sessions, asof);
  const dates: string[] = [];
  let holidays = 0;
  const stop = dayNumber(end);
  for (let n = dayNumber(addDays(asof, 1)); n <= stop; n++) {
    const d = isoFromDayNumber(n);
    if (!isWeekday(d)) continue;
    if (keys.has(d.slice(5))) {
      holidays++;
      continue;
    }
    dates.push(d);
  }
  return { dates, holidays };
}

/** Index of the last element ≤ target in an ascending ISO list, or −1. */
export function indexOnOrBefore(sorted: readonly string[], target: string): number {
  let lo = 0;
  let hi = sorted.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! <= target) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
