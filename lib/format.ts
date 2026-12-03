export function formatNumber(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatPct(x: number, digits = 4): string {
  if (!Number.isFinite(x)) return "—";
  return `${(x * 100).toLocaleString("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}%`;
}

export function formatDeskDate(iso: string): string {
  if (!iso || iso.length < 10) return iso;
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}-${m}-${y}`;
}

/** Daily → rough annualised (252 sessions). */
export function annualiseMu(daily: number): number {
  return daily * 252;
}

export function annualiseSigma(daily: number): number {
  return daily * Math.sqrt(252);
}
