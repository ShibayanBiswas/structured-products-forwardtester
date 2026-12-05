/**
 * Calendar helpers. Every date is an IST calendar day held as YYYY-MM-DD, so no time zone
 * ever shifts a day. Day numbers count days since 1970-01-01.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / 86_400_000);
}

export function isoFromDayNumber(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return isoFromDayNumber(dayNumber(iso) + days);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return dayNumber(toIso) - dayNumber(fromIso);
}

/** 0 Sunday … 6 Saturday. */
export function weekday(iso: string): number {
  return (dayNumber(iso) + 4) % 7;
}

export function isWeekday(iso: string): boolean {
  const w = weekday(iso);
  return w >= 1 && w <= 5;
}

export function isValidIso(s: string | null | undefined): s is string {
  if (!s || !ISO_RE.test(s)) return false;
  return isoFromDayNumber(dayNumber(s)) === s;
}

/** Today in Asia/Kolkata as YYYY-MM-DD. */
export function todayIst(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Minutes past midnight in Asia/Kolkata. */
export function istMinutes(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return (h % 24) * 60 + m;
}

/**
 * Last calendar day whose close is final. Indian cash markets close at 15:30 IST; a bar for
 * today is kept only after 16:00 IST, so an intraday print never becomes a close.
 */
export function lastSettledDay(now: Date = new Date()): string {
  const today = todayIst(now);
  return istMinutes(now) >= 16 * 60 ? today : addDays(today, -1);
}

/** 30-Jul-2021 desk style. */
export function formatDeskDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return "-";
  return `${d}-${MONTHS[Number(m) - 1]}-${y}`;
}

/** 30-Jul-21, the Final Expiries spelling in the product master. */
export function formatShortDeskDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}-${MONTHS[Number(m) - 1]}-${y!.slice(2)}`;
}

/** Native Date at UTC midnight for Excel cells, so the sheet shows the same day. */
export function isoToExcelDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

/** Excel serial (1900 system) to ISO date. */
export function excelSerialToIso(serial: number): string {
  return isoFromDayNumber(Math.floor(serial + 1e-9) - 25569);
}

export function isoToExcelSerial(iso: string): number {
  return dayNumber(iso) + 25569;
}

const MONTH_INDEX: Record<string, number> = Object.fromEntries(
  ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].map((m, i) => [m, i + 1]),
);

function iso(y: number, m: number, d: number): string | null {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= 2200)) return null;
  const out = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isValidIso(out) ? out : null;
}

/**
 * Desk date text to ISO. Accepts 24-Feb-26, 24-Feb-2026, 24 Feb 2026, 29-Sept-22,
 * 2026-02-24, 24/02/2026 (day first) and Excel serial numbers.
 */
export function parseDeskDate(raw: unknown): string | null {
  if (raw == null) return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    return iso(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate());
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 20000 || raw > 80000) return null;
    return excelSerialToIso(raw);
  }
  const s = String(raw).trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-\s/.]([A-Za-z]{3,9})\.?[-\s/.,]*(\d{2}|\d{4})$/.exec(s);
  if (m) {
    const mon = MONTH_INDEX[m[2]!.slice(0, 3).toLowerCase()];
    if (!mon) return null;
    let y = Number(m[3]);
    if (m[3]!.length === 2) y += 2000;
    return iso(y, mon, Number(m[1]));
  }
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return iso(Number(m[3]), Number(m[2]), Number(m[1]));
  if (/^\d{5}(\.\d+)?$/.test(s)) return parseDeskDate(Number(s));
  return null;
}
