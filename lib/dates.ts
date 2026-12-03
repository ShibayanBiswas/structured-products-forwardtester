/** Parse YYYY-MM-DD as a UTC calendar date (no TZ shift). */
export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) throw new Error(`Bad date: ${iso}`);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addCalendarDays(iso: string, days: number): string {
  const d = parseIsoDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIsoDate(d);
}

/** Weekday sessions (Mon–Fri) from start through end inclusive. */
export function businessDaysBetween(startIso: string, endIso: string): string[] {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  if (end < start) return [];
  const out: string[] = [];
  const cur = new Date(start);
  while (cur <= end) {
    const dow = cur.getUTCDay();
    if (dow !== 0 && dow !== 6) out.push(toIsoDate(cur));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

/** Product End = as-of + tenure calendar days (Gift AIF path_end_calendar). */
export function pathEndCalendar(asof: string, tenureDays: number): string {
  return addCalendarDays(asof, tenureDays);
}

export function todayIsoIST(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** IST wall-clock parts for settlement checks. */
export function nowISTParts(now = new Date()): { dateKey: string; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return {
    dateKey: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")),
    minute: Number(get("minute")),
  };
}

/**
 * Latest IST calendar day whose cash close is final.
 * NSE closes 15:30 IST; treat settled only after 16:00 IST (Gift AIF parity).
 */
export function lastSettledSessionDay(now = new Date()): string {
  const { dateKey, hour, minute } = nowISTParts(now);
  if (hour > 16 || (hour === 16 && minute >= 0)) return dateKey;
  return addCalendarDays(dateKey, -1);
}

/** Round to fixed decimal places (half-up via numeric string). */
export function roundTo(n: number, digits: number): number {
  if (!Number.isFinite(n)) return n;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
