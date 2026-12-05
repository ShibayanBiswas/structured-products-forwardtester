import type { Column } from "@/lib/format";

/** Group bounds for one merge column: every row knows where its run starts and ends. */
export type MergeGroups = { start: Int32Array; end: Int32Array };

/**
 * Nested vertical merge. Walk the merge columns left to right; a row breaks a column's run
 * when its value differs from the row above or when any merge column to its left broke
 * there. Returns one entry per column, null for columns that do not merge.
 */
export function computeMergeGroups<T>(rows: T[], columns: Column<T>[]): Array<MergeGroups | null> {
  const n = rows.length;
  const parentBreak = new Uint8Array(n);
  if (n) parentBreak[0] = 1;
  return columns.map((c) => {
    if (!c.merge || n === 0) return null;
    const brk = new Uint8Array(n);
    let prev: unknown = undefined;
    for (let i = 0; i < n; i++) {
      const v = c.value(rows[i]!);
      brk[i] = i === 0 || parentBreak[i] || v !== prev || v == null || v === "" ? 1 : 0;
      prev = v;
    }
    const start = new Int32Array(n);
    const end = new Int32Array(n);
    let s = 0;
    for (let i = 0; i < n; i++) {
      if (brk[i]) s = i;
      start[i] = s;
    }
    let e = n;
    for (let i = n - 1; i >= 0; i--) {
      end[i] = e;
      if (brk[i]) e = i;
    }
    for (let i = 0; i < n; i++) if (brk[i]) parentBreak[i] = 1;
    return { start, end };
  });
}
