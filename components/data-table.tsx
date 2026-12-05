import { useEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from "lucide-react";
import { clsx } from "clsx";

import { formatCell, isNumericKind, type Column } from "@/lib/format";
import { computeMergeGroups } from "@/lib/merge";

const ROW_HEIGHT = 34;
const OVERSCAN = 14;

type Sort = { key: string; dir: 1 | -1 } | null;

/**
 * Desk table: full width search, sortable headers, sticky header, pinned first column,
 * Unwinding style vertical merges of repeated values, and row windowing so thousands of
 * rows scroll smoothly. Negative money and returns show in red.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  selectedKey,
  onRowClick,
  onRowDoubleClick,
  searchable,
  searchPlaceholder = "Search",
  maxHeight,
  toolbar,
  sortable = true,
  rowClassName,
  emptyText = "No rows",
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  selectedKey?: string | null;
  onRowClick?: (row: T) => void;
  onRowDoubleClick?: (row: T) => void;
  searchable?: boolean;
  searchPlaceholder?: string;
  maxHeight?: string;
  toolbar?: ReactNode;
  sortable?: boolean;
  rowClassName?: (row: T) => string | undefined;
  emptyText?: string;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(720);
  const ref = useRef<HTMLDivElement>(null);

  const view = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = rows;
    if (q) {
      const textCols = columns.filter((c) => c.kind === "text" || c.kind === "date");
      out = rows.filter((r) =>
        textCols.some((c) => {
          const v = c.value(r);
          return v != null && String(v).toLowerCase().includes(q);
        }),
      );
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col) {
        out = out
          .map((r, i) => ({ r, i, v: col.value(r) }))
          .sort((a, b) => {
            const av = a.v;
            const bv = b.v;
            if (av == null && bv == null) return a.i - b.i;
            if (av == null) return 1;
            if (bv == null) return -1;
            const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
            return cmp === 0 ? a.i - b.i : cmp * sort.dir;
          })
          .map((x) => x.r);
      }
    }
    return out;
  }, [rows, columns, query, sort]);

  const groups = useMemo(() => computeMergeGroups(view, columns), [view, columns]);

  // A new row set (filter, product, tab) starts at the top, so the window never points past the end.
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
    setScrollTop(0);
  }, [rows]);

  const total = view.length;
  const maxStart = Math.max(0, total - 1);
  const start = Math.min(maxStart, Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN));
  const end = Math.min(total, Math.ceil((scrollTop + viewport) / ROW_HEIGHT) + OVERSCAN);

  const resetScroll = () => {
    if (ref.current) ref.current.scrollTop = 0;
    setScrollTop(0);
  };

  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop);
    setViewport(e.currentTarget.clientHeight || 720);
  };

  const cycleSort = (key: string) => {
    if (!sortable) return;
    setSort((prev) => (!prev || prev.key !== key ? { key, dir: 1 } : prev.dir === 1 ? { key, dir: -1 } : null));
    resetScroll();
  };

  const body: ReactNode[] = [];
  for (let abs = start; abs < end; abs++) {
    const r = view[abs]!;
    const key = rowKey(r, abs);
    body.push(
      <tr
        key={key}
        className={clsx(
          "data-row",
          abs % 2 === 1 && "data-row--alt",
          selectedKey === key && "data-row--selected",
          (onRowClick || onRowDoubleClick) && "cursor-pointer",
          rowClassName?.(r),
        )}
        onClick={onRowClick ? () => onRowClick(r) : undefined}
        onDoubleClick={onRowDoubleClick ? () => onRowDoubleClick(r) : undefined}
      >
        {columns.map((c, ci) => {
          const g = groups[ci];
          let rowSpan = 1;
          if (g) {
            const first = Math.max(g.start[abs]!, start);
            if (abs !== first) return null;
            rowSpan = Math.min(g.end[abs]!, end) - abs;
          }
          const v = c.value(r);
          const negative = typeof v === "number" && v < -1e-9 && (c.kind === "rupee" || c.kind === "pct");
          return (
            <td
              key={c.key}
              rowSpan={rowSpan > 1 ? rowSpan : undefined}
              className={clsx(
                isNumericKind(c.kind) && "num",
                ci === 0 && c.pinned && "pin",
                negative && "neg",
                rowSpan > 1 && "merged",
                c.clip && "clip",
              )}
              title={c.clip && v != null ? String(v) : undefined}
            >
              {formatCell(c.kind, v)}
            </td>
          );
        })}
      </tr>,
    );
  }

  return (
    <div className="space-y-3">
      {searchable || toolbar ? (
        <div className="flex w-full flex-wrap items-center gap-3">
          {searchable ? (
            <label className="relative block min-w-[16rem] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                className="desk-input pl-9"
                placeholder={searchPlaceholder}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  resetScroll();
                }}
              />
            </label>
          ) : (
            <span className="flex-1" />
          )}
          {toolbar}
          <span className="desk-chip">
            {total.toLocaleString("en-IN")} {total === 1 ? "Row" : "Rows"}
          </span>
        </div>
      ) : null}
      <div ref={ref} className="table-scroll" style={maxHeight ? { maxHeight } : undefined} onScroll={onScroll}>
        <table className="data-table">
          <thead>
            <tr>
              {columns.map((c, i) => {
                const active = sort?.key === c.key;
                const Icon = !active ? ArrowUpDown : sort!.dir === 1 ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={c.key}
                    className={clsx(isNumericKind(c.kind) && "num", i === 0 && c.pinned && "pin", sortable && "sortable", active && "sorted")}
                    onClick={() => cycleSort(c.key)}
                    aria-sort={active ? (sort!.dir === 1 ? "ascending" : "descending") : undefined}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {c.label}
                      {sortable ? <Icon className="sort-icon h-3 w-3" aria-hidden /> : null}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {start > 0 ? (
              <tr className="spacer" aria-hidden>
                <td colSpan={columns.length} style={{ height: start * ROW_HEIGHT }} />
              </tr>
            ) : null}
            {body}
            {end < total ? (
              <tr className="spacer" aria-hidden>
                <td colSpan={columns.length} style={{ height: (total - end) * ROW_HEIGHT }} />
              </tr>
            ) : null}
            {total === 0 ? (
              <tr>
                <td colSpan={columns.length} className="py-6 text-center text-muted">
                  {emptyText}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
