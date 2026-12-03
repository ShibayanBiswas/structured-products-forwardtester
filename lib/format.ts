import { roundTo } from "@/lib/dates";

export function formatNumber(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return "—";
  return roundTo(n, digits).toLocaleString("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Format a decimal rate as percent with fixed decimals (default 3). */
export function formatPct(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return "—";
  return `${roundTo(x * 100, digits).toLocaleString("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}%`;
}

/** Compact percent number for inputs (no % sign), 3dp. */
export function formatPctInput(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return "";
  return roundTo(x * 100, digits).toFixed(digits);
}

export function parsePctInput(text: string): number {
  const n = Number(String(text).trim().replace(/%/g, ""));
  if (!Number.isFinite(n)) return NaN;
  return n / 100;
}

export function formatDeskDate(iso: string): string {
  if (!iso || iso.length < 10) return iso;
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}-${m}-${y}`;
}

/** Daily → annualised mean (252 sessions). */
export function annualiseMu(daily: number): number {
  return daily * 252;
}

/** Daily → annualised vol (σ · √252). */
export function annualiseSigma(daily: number): number {
  return daily * Math.sqrt(252);
}

/** Daily drift → annualised (drift · 252). */
export function annualiseDrift(daily: number): number {
  return daily * 252;
}
