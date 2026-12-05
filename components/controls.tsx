import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Shuffle } from "lucide-react";
import { clsx } from "clsx";

/** Pill toggle, the desk's two or three way switch. */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={clsx("seg-btn", o.value === value && "seg-btn--active")}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Path number picker: type a number, step with the arrows, jump to a marked path or a random one. */
export function PathPicker({
  value,
  max,
  onChange,
  marks,
}: {
  value: number;
  max: number;
  onChange: (p: number) => void;
  marks?: ReadonlyArray<{ label: string; path: number }>;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const clamp = (n: number) => Math.min(max, Math.max(1, Math.round(n)));
  const commit = () => {
    const n = Number(text);
    if (Number.isFinite(n) && text.trim()) onChange(clamp(n));
    else setText(String(value));
  };
  return (
    <div className="path-picker">
      <button type="button" className="combo-icon" aria-label="Previous path" disabled={value <= 1} onClick={() => onChange(clamp(value - 1))}>
        <ChevronLeft className="h-4 w-4" aria-hidden />
      </button>
      <label className="path-picker-field">
        <span>Path</span>
        <input
          aria-label="Path number"
          className="desk-input path-picker-input"
          inputMode="numeric"
          value={text}
          onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ""))}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
        />
        <span className="text-muted">of {max.toLocaleString("en-IN")}</span>
      </label>
      <button type="button" className="combo-icon" aria-label="Next path" disabled={value >= max} onClick={() => onChange(clamp(value + 1))}>
        <ChevronRight className="h-4 w-4" aria-hidden />
      </button>
      <button type="button" className="combo-icon" aria-label="Random path" title="Random path" onClick={() => onChange(1 + Math.floor(Math.random() * max))}>
        <Shuffle className="h-3.5 w-3.5" aria-hidden />
      </button>
      {marks?.map((m) => (
        <button key={m.label} type="button" className={clsx("desk-chip path-mark", m.path === value && "path-mark--on")} onClick={() => onChange(m.path)}>
          {m.label} #{m.path.toLocaleString("en-IN")}
        </button>
      ))}
    </div>
  );
}

export function SelectBox<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <select aria-label={label} className="desk-input desk-select" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
