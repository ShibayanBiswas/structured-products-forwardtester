"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { formatDeskDate, formatNumber } from "@/lib/format";
import type { PathGenerateResult } from "@/lib/types";
import { useTheme } from "@/components/theme-provider";

const H = 360;
const PAD = { top: 18, right: 16, bottom: 36, left: 72 };

const SAMPLE_COLORS_LIGHT = ["#a3324a33", "#c08a1233", "#2f6f4e33", "#3b5bdb33"];
const SAMPLE_COLORS_DARK = ["#e0607a44", "#e8c96a44", "#4ade8044", "#60a5fa44"];

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(900);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((e) => setW(Math.max(320, Math.floor(e[0]!.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, w };
}

function niceTicks(min: number, max: number, count = 5): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(v);
  return out;
}

function linePath(xs: number[], ys: number[]): string {
  if (!xs.length) return "";
  return xs.map((x, i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${ys[i]!.toFixed(1)}`).join(" ");
}

function areaPath(xs: number[], yTop: number[], yBot: number[]): string {
  if (!xs.length) return "";
  const up = xs.map((x, i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${yTop[i]!.toFixed(1)}`).join(" ");
  const down = [...xs]
    .reverse()
    .map((x, i) => {
      const yi = yBot[xs.length - 1 - i]!;
      return `L${x.toFixed(1)},${yi.toFixed(1)}`;
    })
    .join(" ");
  return `${up} ${down} Z`;
}

export function PathsChart({ result }: { result: PathGenerateResult }) {
  const { ref, w } = useWidth();
  const { theme } = useTheme();
  const dark = theme === "dark";
  const [hover, setHover] = useState<number | null>(null);

  const geom = useMemo(() => {
    const bands = result.bands;
    if (!bands.length) return null;
    const innerW = w - PAD.left - PAD.right;
    const innerH = H - PAD.top - PAD.bottom;
    const values = bands.flatMap((b) => [b.p5, b.p95]);
    for (const p of result.samplePaths) values.push(...p.spots);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const padY = (hi - lo) * 0.06 || 1;
    const yMin = lo - padY;
    const yMax = hi + padY;
    const xAt = (i: number) => PAD.left + (i / Math.max(1, bands.length - 1)) * innerW;
    const yAt = (v: number) => PAD.top + ((yMax - v) / (yMax - yMin || 1)) * innerH;
    const xs = bands.map((_, i) => xAt(i));
    return { innerW, innerH, yMin, yMax, xAt, yAt, xs, yTicks: niceTicks(yMin, yMax) };
  }, [result, w]);

  if (!geom) return null;

  const { xs, yAt, yTicks } = geom;
  const bands = result.bands;
  const p5 = bands.map((b) => yAt(b.p5));
  const p25 = bands.map((b) => yAt(b.p25));
  const p50 = bands.map((b) => yAt(b.p50));
  const p75 = bands.map((b) => yAt(b.p75));
  const p95 = bands.map((b) => yAt(b.p95));
  const sampleColors = dark ? SAMPLE_COLORS_DARK : SAMPLE_COLORS_LIGHT;
  const bandFill = dark ? "rgba(232,201,106,0.16)" : "rgba(192,138,18,0.14)";
  const bandFillInner = dark ? "rgba(232,201,106,0.28)" : "rgba(192,138,18,0.24)";
  const medianStroke = dark ? "#e8c96a" : "#a3324a";

  const hi = hover != null ? bands[hover] : null;

  return (
    <div ref={ref} className="relative w-full">
      <svg width={w} height={H} className="block w-full overflow-visible" role="img" aria-label="Forward path fan chart">
        {yTicks.map((t) => {
          const y = yAt(t);
          return (
            <g key={t}>
              <line x1={PAD.left} x2={w - PAD.right} y1={y} y2={y} stroke="var(--ar-border)" strokeDasharray="3 4" />
              <text x={PAD.left - 8} y={y + 3} textAnchor="end" className="fill-[color:var(--ar-muted)] font-ui text-[10px]">
                {formatNumber(t, 0)}
              </text>
            </g>
          );
        })}

        <path d={areaPath(xs, p95, p5)} fill={bandFill} />
        <path d={areaPath(xs, p75, p25)} fill={bandFillInner} />

        {result.samplePaths.map((p, i) => {
          const mapped = evenlyMap(p.spots, xs.length).map((v) => yAt(v));
          return (
            <path
              key={p.pathId}
              d={linePath(xs, mapped)}
              fill="none"
              stroke={sampleColors[i % sampleColors.length]}
              strokeWidth={1.2}
            />
          );
        })}

        <path d={linePath(xs, p50)} fill="none" stroke={medianStroke} strokeWidth={2.2} />

        {/* x labels */}
        {[0, Math.floor(bands.length / 2), bands.length - 1].map((i) => (
          <text
            key={i}
            x={xs[i]}
            y={H - 12}
            textAnchor="middle"
            className="fill-[color:var(--ar-muted)] font-ui text-[10px]"
          >
            {formatDeskDate(bands[i]!.date)}
          </text>
        ))}

        <rect
          x={PAD.left}
          y={PAD.top}
          width={w - PAD.left - PAD.right}
          height={H - PAD.top - PAD.bottom}
          fill="transparent"
          onMouseMove={(e) => {
            const rect = (e.target as SVGRectElement).getBoundingClientRect();
            const x = e.clientX - rect.left;
            const i = Math.round((x / Math.max(1, rect.width)) * (bands.length - 1));
            setHover(Math.max(0, Math.min(bands.length - 1, i)));
          }}
          onMouseLeave={() => setHover(null)}
        />

        {hover != null ? (
          <line
            x1={xs[hover]}
            x2={xs[hover]}
            y1={PAD.top}
            y2={H - PAD.bottom}
            stroke={medianStroke}
            strokeDasharray="4 3"
            strokeWidth={1}
          />
        ) : null}
      </svg>

      {hi ? (
        <div className="pointer-events-none absolute right-3 top-3 rounded-xl border border-[color:var(--ar-border)] bg-[color:var(--ar-surface)] px-3 py-2 font-ui text-[11px] shadow-sm">
          <p className="text-muted">{formatDeskDate(hi.date)}</p>
          <p className="tabular-nums">Median {formatNumber(hi.p50, 2)}</p>
          <p className="tabular-nums text-muted">
            5th To 95th {formatNumber(hi.p5, 0)} to {formatNumber(hi.p95, 0)}
          </p>
        </div>
      ) : null}

      <div className="mt-2 flex flex-wrap gap-3 font-ui text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2 w-5 rounded-sm" style={{ background: bandFill }} /> 5th To 95th
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2 w-5 rounded-sm" style={{ background: bandFillInner }} /> 25th To 75th
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-5" style={{ background: medianStroke }} /> Median Path
        </span>
        <span>Sample Paths {result.samplePaths.length}</span>
      </div>
    </div>
  );
}

function evenlyMap(spots: number[], n: number): number[] {
  if (spots.length === n) return spots;
  if (spots.length === 0) return Array.from({ length: n }, () => 0);
  if (n <= 1) return [spots[0]!];
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i * (spots.length - 1)) / (n - 1);
    const lo = Math.floor(t);
    const hi = Math.ceil(t);
    const w = t - lo;
    out.push(spots[lo]! * (1 - w) + spots[hi]! * w);
  }
  return out;
}
