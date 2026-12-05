import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { clsx } from "clsx";

import { formatDeskDate } from "@/lib/dates";
import { UNDERLYING_LABEL, type Product } from "@/lib/types";

const LIST_CAP = 300;

/**
 * Searchable product picker, Unwinding Calculator style. Type any part of the Product
 * Code, move with the arrow keys, Enter picks, Escape closes.
 */
export function ProductCombobox({
  products,
  value,
  onChange,
}: {
  products: Product[] | null;
  value: string | null;
  onChange: (code: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s+/g, " ");
    const list = products ?? [];
    return q ? list.filter((p) => p.productCode.toLowerCase().includes(q)) : list;
  }, [products, query]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (code: string) => {
    onChange(code);
    setQuery("");
    setOpen(false);
  };

  return (
    <div ref={boxRef} className="combo">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          ref={inputRef}
          id="product-select"
          role="combobox"
          aria-expanded={open}
          aria-controls="product-options"
          aria-label="Product"
          className="desk-input pl-9 pr-16"
          placeholder={value ?? "Search Product Code"}
          value={open ? query : value ?? ""}
          onFocus={() => {
            setOpen(true);
            setQuery("");
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            // A fully typed Product Code selects itself, no list pick needed.
            const typed = e.target.value.trim().toLowerCase();
            const exact = (products ?? []).find((p) => p.productCode.toLowerCase() === typed);
            if (exact && exact.productCode !== value) onChange(exact.productCode);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((a) => Math.min(a + 1, Math.max(0, Math.min(matches.length, LIST_CAP) - 1)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && open) {
              e.preventDefault();
              e.stopPropagation();
              const exact = matches.find((p) => p.productCode.toLowerCase() === query.trim().toLowerCase());
              const m = exact ?? matches[active];
              if (m) pick(m.productCode);
            } else if (e.key === "Escape") {
              setOpen(false);
              inputRef.current?.blur();
            }
          }}
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {value ? (
            <button
              type="button"
              className="combo-icon"
              aria-label="Clear product"
              onClick={() => {
                onChange(null);
                setQuery("");
              }}
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : null}
          <button type="button" className="combo-icon" aria-label="Show all products" onClick={() => (open ? setOpen(false) : inputRef.current?.focus())}>
            <ChevronDown className={clsx("h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden />
          </button>
        </div>
      </div>
      {open ? (
        <ul ref={listRef} id="product-options" role="listbox" className="combo-list">
          {matches.length === 0 ? <li className="combo-empty">No product matches</li> : null}
          {matches.slice(0, LIST_CAP).map((p, i) => (
            <li
              key={p.productCode}
              role="option"
              aria-selected={p.productCode === value}
              className={clsx("combo-option", i === active && "combo-option--active", p.productCode === value && "combo-option--chosen")}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p.productCode);
              }}
              onMouseMove={() => setActive(i)}
            >
              <span className="font-semibold">{p.productCode}</span>
              <span className="combo-meta">
                {UNDERLYING_LABEL[p.underlying]}  Matures {formatDeskDate(p.maturityDate)}
              </span>
            </li>
          ))}
          {matches.length > LIST_CAP ? <li className="combo-empty">{matches.length.toLocaleString("en-IN")} products, showing the first 300, type to narrow</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
