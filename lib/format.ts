import { formatDeskDate } from "@/lib/dates";

export type ColumnKind = "text" | "date" | "int" | "num2" | "num4" | "num6" | "rupee" | "pct" | "pct4";

/** One table column, shared by the web tables and the Excel exports. */
export type Column<T> = {
  key: string;
  label: string;
  kind: ColumnKind;
  value: (row: T) => string | number | null | undefined;
  /** Pin to the left edge while scrolling sideways. */
  pinned?: boolean;
  /**
   * Merge runs of equal values vertically, as the Unwinding Calculator tables do. Merge
   * columns nest in column order: a column only merges inside the groups of the merge
   * columns to its left.
   */
  merge?: boolean;
  /** Clip long text to one line with the full text on hover (Payoff Formula, Final Expiries). */
  clip?: boolean;
};

const nf = (min: number, max: number) =>
  new Intl.NumberFormat("en-IN", { minimumFractionDigits: min, maximumFractionDigits: max });
const NF0 = nf(0, 0);
const NF2 = nf(2, 2);
const NF3 = nf(3, 3);
const NF4 = nf(4, 4);
const NF6 = nf(6, 6);

function clean(n: number): number {
  return Object.is(n, -0) || Math.abs(n) < 1e-12 ? 0 : n;
}

export function formatRupee(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "-";
  const v = clean(n);
  return `${v < 0 ? "-" : ""}₹${NF2.format(Math.abs(v))}`;
}

export function formatNumber(n: number | null | undefined, dp = 2): string {
  if (n == null || !Number.isFinite(n)) return "-";
  const v = clean(n);
  return (dp === 0 ? NF0 : dp === 3 ? NF3 : dp === 4 ? NF4 : dp === 6 ? NF6 : NF2).format(v);
}

export function formatPercent(n: number | null | undefined, dp = 2): string {
  if (n == null || !Number.isFinite(n)) return "-";
  return `${(dp === 3 ? NF3 : dp === 4 ? NF4 : dp === 6 ? NF6 : NF2).format(clean(n) * 100)}%`;
}

export function formatCell(kind: ColumnKind, v: string | number | null | undefined): string {
  if (v == null || v === "") return "-";
  if (typeof v === "string") return kind === "date" ? formatDeskDate(v) : v;
  switch (kind) {
    case "rupee":
      return formatRupee(v);
    case "pct":
      return formatPercent(v, 2);
    case "pct4":
      return formatPercent(v, 4);
    case "int":
      return formatNumber(v, 0);
    case "num4":
      return formatNumber(v, 4);
    case "num6":
      return formatNumber(v, 6);
    case "num2":
      return formatNumber(v, 2);
    default:
      return String(v);
  }
}

export function isNumericKind(kind: ColumnKind): boolean {
  return kind !== "text" && kind !== "date";
}

/** Percent text without float noise for inputs: 0.07 shows as 7. */
export function pctText(v: number, digits = 10): string {
  return String(Number((v * 100).toPrecision(digits)));
}
