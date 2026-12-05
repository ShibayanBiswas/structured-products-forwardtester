import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { clsx } from "clsx";

import { dayNumber, formatDeskDate } from "@/lib/dates";
import { histogram } from "@/lib/engine/stats";
import { formatCell, formatNumber, formatPercent, type ColumnKind } from "@/lib/format";

/** Validated categorical palette (dataviz validator, light on #fffdf8, dark on #1c1916). */
const PALETTE = {
  light: { a: "#a3324a", b: "#c08a12", c: "#1f6fa8", grid: "rgba(120,110,95,0.16)", axis: "#78716c" },
  dark: { a: "#e0607a", b: "#c29230", c: "#4f9fe0", grid: "rgba(224,217,212,0.12)", axis: "#a8a29e" },
};

function useWidth(min = 320) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(300);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((e) => setW(Math.max(min, Math.floor(e[0]!.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [min]);
  return { ref, w };
}

function niceTicks(min: number, max: number, count = 5): number[] {
  const span = max - min || Math.abs(max) || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

function dateTicks(x0: number, x1: number, width: number): number[] {
  const n = Math.max(2, Math.min(8, Math.floor(width / 120)));
  return Array.from({ length: n }, (_, i) => Math.round(x0 + ((x1 - x0) * i) / (n - 1)));
}

function shortDate(dn: number): string {
  const d = new Date(dn * 86400000);
  return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
}

function linePath(pts: Array<[number, number]>): string {
  let s = "";
  for (let i = 0; i < pts.length; i++) s += `${i ? "L" : "M"}${pts[i]![0].toFixed(1)},${pts[i]![1].toFixed(1)}`;
  return s;
}

function Legend({ items, hidden, toggle }: { items: Array<{ key: string; label: string; color: string; dashed?: boolean; fill?: boolean }>; hidden?: Record<string, boolean>; toggle?: (k: string) => void }) {
  return (
    <div className="chart-legend">
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          className={clsx("inline-flex items-center", hidden?.[it.key] && "opacity-40")}
          onClick={toggle ? () => toggle(it.key) : undefined}
          aria-pressed={toggle ? !hidden?.[it.key] : undefined}
        >
          <i style={{ background: it.fill ? it.color : "transparent", borderTop: it.fill ? undefined : `2px ${it.dashed ? "dashed" : "solid"} ${it.color}`, height: it.fill ? undefined : 0 }} />
          {it.label}
        </button>
      ))}
    </div>
  );
}

function Tip({ x, y, w, children }: { x: number; y: number; w: number; children: ReactNode }) {
  const left = x + 14 + 190 > w ? x - 14 - 190 : x + 14;
  return (
    <div className="chart-tip" style={{ left: Math.max(4, left), top: Math.max(4, y - 10) }}>
      {children}
    </div>
  );
}

// ---------------- Fan chart ----------------

export type FanBand = { date: string; p5: number; p25: number; p50: number; p75: number; p95: number; mean: number };
export type FanMarker = { date: string; label: string; historical: boolean; value?: number | null };

/**
 * Index history, the 5–95% and 25–75% bands of every simulated path, the median and mean
 * paths, one chosen path and the Final Expiries dates. One level axis.
 */
export function FanChart({
  history,
  bands,
  path,
  markers,
  dark,
  height = 360,
  unit = "Index",
}: {
  history: Array<{ date: string; close: number }>;
  bands: FanBand[];
  path?: { label: string; dates: string[]; values: number[] } | null;
  markers?: FanMarker[];
  dark: boolean;
  height?: number;
  unit?: string;
}) {
  const { ref, w } = useWidth(260);
  const pal = dark ? PALETTE.dark : PALETTE.light;
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [hover, setHover] = useState<{ x: number; y: number; dn: number } | null>(null);
  const PAD = { top: 16, right: 18, bottom: 34, left: 72 };

  const g = useMemo(() => {
    const xs = [...history.map((h) => dayNumber(h.date)), ...bands.map((b) => dayNumber(b.date)), ...(path?.dates ?? []).map(dayNumber)];
    if (!xs.length) return null;
    const x0 = Math.min(...xs);
    const x1 = Math.max(x0 + 1, ...xs);
    const ys: number[] = [];
    if (!hidden.history) for (const h of history) ys.push(h.close);
    for (const b of bands) {
      if (!hidden.band90) ys.push(b.p5, b.p95);
      else if (!hidden.band50) ys.push(b.p25, b.p75);
      if (!hidden.median) ys.push(b.p50);
    }
    if (path && !hidden.path) for (const v of path.values) ys.push(v);
    if (!ys.length) ys.push(...bands.map((b) => b.p50));
    let lo = Math.min(...ys);
    let hi = Math.max(...ys);
    const pad = (hi - lo) * 0.06 || hi * 0.05 || 1;
    lo -= pad;
    hi += pad;
    const iw = w - PAD.left - PAD.right;
    const ih = height - PAD.top - PAD.bottom;
    const sx = (d: number) => PAD.left + ((d - x0) / (x1 - x0)) * iw;
    const sy = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * ih;
    const area = (a: (b: FanBand) => number, b: (b: FanBand) => number) =>
      linePath(bands.map((x) => [sx(dayNumber(x.date)), sy(a(x))])) +
      bands
        .slice()
        .reverse()
        .map((x) => `L${sx(dayNumber(x.date)).toFixed(1)},${sy(b(x)).toFixed(1)}`)
        .join("") +
      "Z";
    return {
      x0,
      x1,
      lo,
      hi,
      sx,
      sy,
      iw,
      ih,
      band90: area((b) => b.p95, (b) => b.p5),
      band50: area((b) => b.p75, (b) => b.p25),
      median: linePath(bands.map((b) => [sx(dayNumber(b.date)), sy(b.p50)])),
      mean: linePath(bands.map((b) => [sx(dayNumber(b.date)), sy(b.mean)])),
      hist: linePath(history.map((h) => [sx(dayNumber(h.date)), sy(h.close)])),
      path: path ? linePath(path.dates.map((d, i) => [sx(dayNumber(d)), sy(path.values[i]!)])) : "",
      asof: bands.length ? sx(dayNumber(bands[0]!.date)) : null,
    };
  }, [history, bands, path, hidden, w, height, PAD.left, PAD.right, PAD.top, PAD.bottom]);

  if (!g) return null;
  const yTicks = niceTicks(g.lo, g.hi, 5);
  const xTicks = dateTicks(g.x0, g.x1, w);

  const nearest = <T,>(arr: T[], dn: number, key: (t: T) => string): T | null => {
    let best: T | null = null;
    let bd = Infinity;
    for (const t of arr) {
      const d = Math.abs(dayNumber(key(t)) - dn);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return bd <= 10 ? best : null;
  };
  const hb = hover ? nearest(bands, hover.dn, (b) => b.date) : null;
  const hh = hover ? nearest(history, hover.dn, (h) => h.date) : null;
  const hpIdx = hover && path ? path.dates.findIndex((d) => dayNumber(d) >= hover.dn) : -1;

  const legend = [
    { key: "history", label: `${unit} History`, color: pal.c },
    { key: "band90", label: "5% to 95% Of Paths", color: dark ? "rgba(224,96,122,0.18)" : "rgba(163,50,74,0.13)", fill: true },
    { key: "band50", label: "25% to 75% Of Paths", color: dark ? "rgba(224,96,122,0.34)" : "rgba(163,50,74,0.26)", fill: true },
    { key: "median", label: "Median Path", color: pal.a },
    { key: "mean", label: "Mean Path", color: pal.b, dashed: true },
    ...(path ? [{ key: "path", label: path.label, color: pal.b }] : []),
  ];

  return (
    <div className="chart-box" ref={ref}>
      <Legend items={legend} hidden={hidden} toggle={(k) => setHidden((h) => ({ ...h, [k]: !h[k] }))} />
      <svg
        width={w}
        height={height}
        role="img"
        aria-label="Simulated index paths with percentile bands"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - r.left;
          if (x < PAD.left || x > w - PAD.right) return setHover(null);
          setHover({ x, y: e.clientY - r.top, dn: g.x0 + ((x - PAD.left) / g.iw) * (g.x1 - g.x0) });
        }}
        onMouseLeave={() => setHover(null)}
      >
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={w - PAD.right} y1={g.sy(t)} y2={g.sy(t)} stroke={pal.grid} />
            <text x={PAD.left - 8} y={g.sy(t) + 4} textAnchor="end" fontSize={11} fill={pal.axis}>
              {formatNumber(t, 0)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={g.sx(t)} y={height - 10} textAnchor="middle" fontSize={11} fill={pal.axis}>
            {shortDate(t)}
          </text>
        ))}
        {!hidden.band90 ? <path d={g.band90} fill={dark ? "rgba(224,96,122,0.16)" : "rgba(163,50,74,0.11)"} /> : null}
        {!hidden.band50 ? <path d={g.band50} fill={dark ? "rgba(224,96,122,0.3)" : "rgba(163,50,74,0.22)"} /> : null}
        {!hidden.history ? <path d={g.hist} fill="none" stroke={pal.c} strokeWidth={1.6} /> : null}
        {!hidden.median ? <path d={g.median} fill="none" stroke={pal.a} strokeWidth={2} /> : null}
        {!hidden.mean ? <path d={g.mean} fill="none" stroke={pal.b} strokeWidth={1.6} strokeDasharray="5 4" /> : null}
        {path && !hidden.path ? <path d={g.path} fill="none" stroke={pal.b} strokeWidth={1.4} strokeLinejoin="round" /> : null}
        {g.asof != null ? (
          <g>
            <line x1={g.asof} x2={g.asof} y1={PAD.top} y2={height - PAD.bottom} stroke={pal.axis} strokeDasharray="2 3" />
            <text x={g.asof + 4} y={PAD.top + 10} fontSize={10.5} fill={pal.axis}>
              As-of
            </text>
          </g>
        ) : null}
        {markers?.map((m) => {
          const x = g.sx(dayNumber(m.date));
          return (
            <g key={m.date}>
              <line x1={x} x2={x} y1={height - PAD.bottom - 7} y2={height - PAD.bottom} stroke={m.historical ? pal.c : pal.a} strokeWidth={2} />
              {m.value != null ? <circle cx={x} cy={g.sy(m.value)} r={4} fill={m.historical ? pal.c : pal.b} stroke={dark ? "#1c1916" : "#fffdf8"} strokeWidth={2} /> : null}
            </g>
          );
        })}
        {hover ? <line x1={hover.x} x2={hover.x} y1={PAD.top} y2={height - PAD.bottom} stroke={pal.axis} strokeOpacity={0.6} /> : null}
      </svg>
      {hover && (hb || hh || hpIdx >= 0) ? (
        <Tip x={hover.x} y={hover.y} w={w}>
          <p className="mb-1 font-bold">{formatDeskDate((hb ?? hh)?.date ?? path?.dates[hpIdx] ?? "")}</p>
          {hh && !hidden.history ? (
            <p>
              Close <b>{formatNumber(hh.close)}</b>
            </p>
          ) : null}
          {hb ? (
            <>
              <p>
                Median <b>{formatNumber(hb.p50)}</b> Mean <b>{formatNumber(hb.mean)}</b>
              </p>
              <p>
                25% to 75% <b>{formatNumber(hb.p25, 0)}</b> to <b>{formatNumber(hb.p75, 0)}</b>
              </p>
              <p>
                5% to 95% <b>{formatNumber(hb.p5, 0)}</b> to <b>{formatNumber(hb.p95, 0)}</b>
              </p>
            </>
          ) : null}
          {path && hpIdx >= 0 && !hidden.path ? (
            <p>
              {path.label} <b>{formatNumber(path.values[hpIdx])}</b>
            </p>
          ) : null}
        </Tip>
      ) : null}
    </div>
  );
}

// ---------------- Histogram ----------------

export function HistogramChart({
  values,
  kind,
  title,
  refs,
  dark,
  height = 280,
  bins = 40,
}: {
  values: ArrayLike<number>;
  kind: ColumnKind;
  title: string;
  refs: Array<{ label: string; value: number }>;
  dark: boolean;
  height?: number;
  bins?: number;
}) {
  const { ref, w } = useWidth(260);
  const pal = dark ? PALETTE.dark : PALETTE.light;
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const h = useMemo(() => histogram(values, bins), [values, bins]);
  const PAD = { top: 14, right: 16, bottom: 34, left: 54 };
  const n = values.length;
  if (!h.counts.length) return null;
  const constant = h.width === 0;
  const lo = constant ? h.lo - Math.max(1e-9, Math.abs(h.lo) * 0.05) : h.lo;
  const hi = constant ? h.hi + Math.max(1e-9, Math.abs(h.hi) * 0.05) : h.hi;
  const maxC = Math.max(...h.counts);
  const iw = w - PAD.left - PAD.right;
  const ih = height - PAD.top - PAD.bottom;
  const sx = (v: number) => PAD.left + ((v - lo) / (hi - lo || 1)) * iw;
  const sy = (c: number) => PAD.top + (1 - c / maxC) * ih;
  const bw = constant ? Math.max(6, iw * 0.06) : Math.max(1, iw / h.counts.length - 2);
  const xt = niceTicks(lo, hi, Math.max(3, Math.floor(w / 140)));
  const yt = niceTicks(0, maxC, 4).filter((t) => Number.isInteger(t));
  const refColors = [pal.b, pal.c];
  const fmt = (v: number) => formatCell(kind, v);
  return (
    <div className="chart-box" ref={ref}>
      <p className="chart-title">{title}</p>
      <Legend
        items={[{ key: "bars", label: "Paths", color: pal.a, fill: true }, ...refs.map((r, i) => ({ key: r.label, label: `${r.label} ${fmt(r.value)}`, color: refColors[i % 2]!, dashed: true }))]}
      />
      <svg width={w} height={height} role="img" aria-label={`${title} distribution`} onMouseLeave={() => setHover(null)}>
        {yt.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={w - PAD.right} y1={sy(t)} y2={sy(t)} stroke={pal.grid} />
            <text x={PAD.left - 8} y={sy(t) + 4} textAnchor="end" fontSize={11} fill={pal.axis}>
              {formatNumber(t, 0)}
            </text>
          </g>
        ))}
        {xt.map((t) => (
          <text key={t} x={sx(t)} y={height - 10} textAnchor="middle" fontSize={11} fill={pal.axis}>
            {kind === "pct" || kind === "pct4" ? formatPercent(t, 0) : formatNumber(t, Math.abs(hi - lo) < 50 ? 2 : 0)}
          </text>
        ))}
        {h.counts.map((c, i) => {
          const x = constant ? sx(h.lo) - bw / 2 : sx(h.lo + i * h.width) + 1;
          const y = sy(c);
          return (
            <g key={i} onMouseEnter={(e) => setHover({ i, x: x + bw / 2, y: e.nativeEvent.offsetY })}>
              <rect x={x - 1} y={PAD.top} width={bw + 2} height={ih} fill="transparent" />
              {c > 0 ? <path d={`M${x},${PAD.top + ih}V${y + 3}q0,-3 3,-3h${Math.max(0, bw - 6)}q3,0 3,3V${PAD.top + ih}Z`} fill={pal.a} opacity={hover && hover.i !== i ? 0.55 : 1} /> : null}
            </g>
          );
        })}
        {refs.map((r, i) => (
          <line key={r.label} x1={sx(r.value)} x2={sx(r.value)} y1={PAD.top} y2={PAD.top + ih} stroke={refColors[i % 2]} strokeWidth={2} strokeDasharray="5 4" />
        ))}
        <line x1={PAD.left} x2={w - PAD.right} y1={PAD.top + ih} y2={PAD.top + ih} stroke={pal.axis} strokeOpacity={0.5} />
      </svg>
      {hover ? (
        <Tip x={hover.x} y={hover.y} w={w}>
          <p className="mb-1 font-bold">
            {constant ? fmt(h.lo) : `${fmt(h.lo + hover.i * h.width)} to ${fmt(h.lo + (hover.i + 1) * h.width)}`}
          </p>
          <p>
            Paths <b>{formatNumber(h.counts[hover.i], 0)}</b> of {formatNumber(n, 0)}
          </p>
          <p>
            Share <b>{formatPercent(h.counts[hover.i]! / n)}</b>
          </p>
        </Tip>
      ) : null}
    </div>
  );
}

// ---------------- Payoff curve ----------------

/** Underlying returns where the payoff's slope changes: the strikes, caps and floors of the product. */
function kinks(evaluate: (z: number) => number, lo: number, hi: number): number[] {
  const out: number[] = [];
  const h = 0.0005;
  let prev = (evaluate(lo + h) - evaluate(lo)) / h;
  for (let z = lo + h; z < hi - h; z += h) {
    const slope = (evaluate(z + h) - evaluate(z)) / h;
    if (Math.abs(slope - prev) > 0.05 * Math.max(1, Math.abs(prev)) && (!out.length || z - out[out.length - 1]! > 0.004)) out.push(Math.round(z * 1000) / 1000);
    prev = slope;
  }
  return out;
}

/**
 * Coupon against Underlying Return from the product's formula, Primary SP style: shaded payoff,
 * kink dots at every strike, a live index move calculator and the chosen path marked.
 */
export function PayoffChart({
  evaluate,
  initialLevel,
  marker,
  dark,
  height = 360,
}: {
  evaluate: (z: number) => number;
  initialLevel: number;
  marker?: { ret: number; coupon: number; label: string } | null;
  dark: boolean;
  height?: number;
}) {
  const { ref, w } = useWidth(260);
  const pal = dark ? PALETTE.dark : PALETTE.light;
  const [moveText, setMoveText] = useState("0");
  const [hover, setHover] = useState<{ x: number; y: number; z: number } | null>(null);
  const move = Number.isFinite(Number(moveText)) && moveText.trim() !== "" && moveText !== "-" ? Number(moveText) / 100 : 0;
  const PAD = { top: 18, right: 22, bottom: 44, left: 66 };
  const g = useMemo(() => {
    const lo = -0.6;
    let hi = 0.8;
    const ks = kinks(evaluate, -0.99, 2);
    const lastKink = ks.filter((k) => k > 0).at(-1);
    if (lastKink != null && lastKink + 0.15 > hi) hi = Math.min(2, lastKink + 0.15);
    const N = 600;
    const curve: Array<[number, number]> = [];
    for (let i = 0; i <= N; i++) {
      const z = lo + ((hi - lo) * i) / N;
      curve.push([z, evaluate(z)]);
    }
    const cs = curve.map((c) => c[1]).filter(Number.isFinite);
    let cl = Math.min(0, ...cs);
    let ch = Math.max(0, ...cs);
    const pad = (ch - cl) * 0.1 || 0.1;
    cl -= pad;
    ch += pad;
    return { lo, hi, curve, cl, ch, kinks: ks.filter((k) => k >= lo && k <= hi) };
  }, [evaluate]);
  const iw = w - PAD.left - PAD.right;
  const ih = height - PAD.top - PAD.bottom;
  const sx = (z: number) => PAD.left + ((z - g.lo) / (g.hi - g.lo)) * iw;
  const sy = (c: number) => PAD.top + (1 - (c - g.cl) / (g.ch - g.cl)) * ih;
  const line = linePath(g.curve.map(([z, c]) => [sx(z), sy(c)]));
  const area = `${line}L${sx(g.hi).toFixed(1)},${sy(0).toFixed(1)}L${sx(g.lo).toFixed(1)},${sy(0).toFixed(1)}Z`;
  const yt = niceTicks(g.cl, g.ch, 6);
  const xt = niceTicks(g.lo, g.hi, Math.max(4, Math.floor(w / 100)));
  const gid = dark ? "payoff-fill-dark" : "payoff-fill-light";
  const moveIn = move >= g.lo && move <= g.hi;
  return (
    <div className="chart-box" ref={ref}>
      <div className="payoff-calc">
        <label className="payoff-calc-cell">
          <span className="toolbar-label">Index Move</span>
          <span className="param-input">
            <input aria-label="Index move" className="desk-input" inputMode="decimal" value={moveText} onChange={(e) => /^-?\d*\.?\d*$/.test(e.target.value) && setMoveText(e.target.value)} />
            <span className="param-unit">%</span>
          </span>
        </label>
        <div className="payoff-calc-cell">
          <span className="toolbar-label">Underlying Level</span>
          <span className="payoff-calc-out">{formatNumber(initialLevel * (1 + move))}</span>
        </div>
        <div className="payoff-calc-cell">
          <span className="toolbar-label">Coupon</span>
          <span className="payoff-calc-out">{formatPercent(evaluate(move))}</span>
        </div>
      </div>
      <Legend
        items={[
          { key: "curve", label: "Coupon", color: pal.a },
          { key: "kink", label: "Payoff Kinks", color: pal.c, fill: true },
          ...(marker ? [{ key: "m", label: marker.label, color: pal.b, fill: true }] : []),
        ]}
      />
      <svg
        width={w}
        height={height}
        role="img"
        aria-label="Payoff curve"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - r.left;
          if (x < PAD.left || x > w - PAD.right) return setHover(null);
          setHover({ x, y: e.clientY - r.top, z: g.lo + ((x - PAD.left) / iw) * (g.hi - g.lo) });
        }}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={pal.a} stopOpacity={0.42} />
            <stop offset="100%" stopColor={pal.a} stopOpacity={0.03} />
          </linearGradient>
        </defs>
        {yt.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={w - PAD.right} y1={sy(t)} y2={sy(t)} stroke={Math.abs(t) < 1e-12 ? pal.axis : pal.grid} strokeOpacity={Math.abs(t) < 1e-12 ? 0.7 : 1} strokeDasharray={Math.abs(t) < 1e-12 ? "4 4" : undefined} />
            <text x={PAD.left - 8} y={sy(t) + 4} textAnchor="end" fontSize={11} fill={pal.axis}>
              {formatPercent(t, 0)}
            </text>
          </g>
        ))}
        {xt.map((t) => (
          <text key={t} x={sx(t)} y={height - 24} textAnchor="middle" fontSize={11} fill={pal.axis}>
            {formatPercent(t, 0)}
          </text>
        ))}
        <text x={PAD.left + iw / 2} y={height - 6} textAnchor="middle" fontSize={11} fontWeight={700} fill={pal.axis}>
          Underlying Return
        </text>
        <text x={14} y={PAD.top + ih / 2} textAnchor="middle" fontSize={11} fontWeight={700} fill={pal.a} transform={`rotate(-90 14 ${PAD.top + ih / 2})`}>
          Coupon
        </text>
        <line x1={sx(0)} x2={sx(0)} y1={PAD.top} y2={PAD.top + ih} stroke={pal.axis} strokeOpacity={0.3} strokeDasharray="2 3" />
        <path d={area} fill={`url(#${gid})`} />
        <path d={line} fill="none" stroke={pal.a} strokeWidth={2.2} strokeLinejoin="round" />
        {g.kinks.map((k) => (
          <circle key={k} cx={sx(k)} cy={sy(evaluate(k))} r={4} fill={pal.c} stroke={dark ? "#1c1916" : "#fffdf8"} strokeWidth={2} />
        ))}
        {moveIn ? <line x1={sx(move)} x2={sx(move)} y1={PAD.top} y2={PAD.top + ih} stroke={pal.axis} strokeOpacity={0.55} strokeDasharray="4 4" /> : null}
        {moveIn ? <circle cx={sx(move)} cy={sy(evaluate(move))} r={4.5} fill={pal.a} stroke={dark ? "#1c1916" : "#fffdf8"} strokeWidth={2} /> : null}
        {marker && Number.isFinite(marker.ret) && marker.ret >= g.lo && marker.ret <= g.hi ? (
          <circle cx={sx(marker.ret)} cy={sy(marker.coupon)} r={6} fill={pal.b} stroke={dark ? "#1c1916" : "#fffdf8"} strokeWidth={2} />
        ) : null}
        {hover ? <line x1={hover.x} x2={hover.x} y1={PAD.top} y2={PAD.top + ih} stroke={pal.axis} strokeOpacity={0.5} /> : null}
      </svg>
      {hover ? (
        <Tip x={hover.x} y={hover.y} w={w}>
          <p>
            Underlying Return <b>{formatPercent(hover.z)}</b>
          </p>
          <p>
            Underlying Level <b>{formatNumber(initialLevel * (1 + hover.z))}</b>
          </p>
          <p>
            Coupon <b>{formatPercent(evaluate(hover.z))}</b>
          </p>
        </Tip>
      ) : null}
    </div>
  );
}
