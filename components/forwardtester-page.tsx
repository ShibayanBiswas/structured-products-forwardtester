"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { clsx } from "clsx";
import { Download, Play, RotateCcw, Route } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { PathsChart } from "@/components/paths-chart";
import { useToast } from "@/components/toast";
import { DeskCard, ErrorNote, KpiCard, Loading } from "@/components/ui";
import { downloadPathsExcel, estimateParams, fetchMarketMeta, generatePaths } from "@/lib/client-api";
import { todayIsoIST } from "@/lib/dates";
import {
  annualiseDrift,
  annualiseMu,
  annualiseSigma,
  formatDeskDate,
  formatNumber,
  formatPct,
  formatPctInput,
  parsePctInput,
} from "@/lib/format";
import type {
  GbmMode,
  IndexKind,
  MarketMeta,
  PathCount,
  PathGenerateRequest,
  PathGenerateResult,
} from "@/lib/types";

const DEFAULT_START = "2001-01-01";

export function ForwardtesterPage() {
  const toast = useToast();
  const [index, setIndex] = useState<IndexKind>("nifty");
  const [nPaths, setNPaths] = useState<PathCount>(5000);
  const [tenorDays, setTenorDays] = useState("1940");
  const [mode, setMode] = useState<GbmMode>("historical");
  const [startDate, setStartDate] = useState(DEFAULT_START);
  const [endDate, setEndDate] = useState(todayIsoIST());
  const [muPctText, setMuPctText] = useState("");
  const [sigmaPctText, setSigmaPctText] = useState("");
  const [meta, setMeta] = useState<MarketMeta | null>(null);
  const [preview, setPreview] = useState<{
    mu: number;
    sigma: number;
    drift: number;
    spot0: number;
    asof: string;
  } | null>(null);
  const [running, setRunning] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [estimating, setEstimating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PathGenerateResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchMarketMeta(index)
      .then((m) => {
        if (cancelled) return;
        setMeta(m);
        setEndDate(m.lastDate);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [index]);

  const refreshEstimate = useCallback(async () => {
    if (mode !== "historical") return;
    setEstimating(true);
    try {
      const p = await estimateParams({ index, startDate, endDate });
      setPreview({
        mu: p.meanReturn,
        sigma: p.stdDev,
        drift: p.drift,
        spot0: p.spot0,
        asof: p.asof,
      });
      setMuPctText(formatPctInput(p.meanReturn, 3));
      setSigmaPctText(formatPctInput(p.stdDev, 3));
      setError(null);
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : "Estimate failed");
    } finally {
      setEstimating(false);
    }
  }, [mode, index, startDate, endDate]);

  useEffect(() => {
    if (mode === "historical") {
      const id = window.setTimeout(() => {
        void refreshEstimate();
      }, 250);
      return () => window.clearTimeout(id);
    }
  }, [mode, refreshEstimate]);

  const reset = () => {
    setIndex("nifty");
    setNPaths(5000);
    setTenorDays("1940");
    setMode("historical");
    setStartDate(DEFAULT_START);
    setEndDate(meta?.lastDate ?? todayIsoIST());
    setMuPctText("");
    setSigmaPctText("");
    setResult(null);
    setError(null);
  };

  const buildRequest = (): PathGenerateRequest | null => {
    const tenor = Number(tenorDays);
    if (!Number.isFinite(tenor) || tenor < 1) return null;
    if (mode === "manual") {
      const mu = parsePctInput(muPctText);
      const sigma = parsePctInput(sigmaPctText);
      if (!Number.isFinite(mu) || !Number.isFinite(sigma) || sigma < 0) return null;
      return {
        index,
        nPaths,
        tenorDays: tenor,
        mode: "manual",
        mu,
        sigma,
        spot0: meta?.spot0,
        asof: meta?.lastDate,
      };
    }
    return {
      index,
      nPaths,
      tenorDays: tenor,
      mode: "historical",
      startDate,
      endDate,
    };
  };

  const onRun = async () => {
    const payload = buildRequest();
    if (!payload) {
      toast("error", "Invalid inputs", "Check tenor, average return, and volatility");
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const out = await generatePaths(payload);
      setResult(out);
      setMuPctText(formatPctInput(out.params.meanReturn, 3));
      setSigmaPctText(formatPctInput(out.params.stdDev, 3));
      toast(
        "success",
        "Paths generated",
        `${out.nPaths.toLocaleString("en-IN")} paths across ${out.nSessions.toLocaleString("en-IN")} trading days in ${out.elapsedMs} ms`,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Generation failed";
      setError(msg);
      toast("error", "Generation failed", msg);
    } finally {
      setRunning(false);
    }
  };

  const onDownload = async () => {
    if (!result) {
      toast("error", "Nothing to export", "Generate paths first");
      return;
    }
    const payload: PathGenerateRequest = {
      index: result.index,
      nPaths: result.nPaths === 10000 ? 10000 : 5000,
      tenorDays: result.tenorDays,
      mode: "manual",
      mu: result.params.meanReturn,
      sigma: result.params.stdDev,
      spot0: result.params.spot0,
      asof: result.params.asof,
    };
    setDownloading(true);
    try {
      await downloadPathsExcel(payload);
      toast(
        "success",
        "Excel downloaded",
        `${payload.nPaths.toLocaleString("en-IN")} paths with full trading day grid`,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Download failed";
      toast("error", "Download failed", msg);
    } finally {
      setDownloading(false);
    }
  };

  const activeParams = useMemo(() => {
    if (result) return result.params;
    if (mode === "historical" && preview) {
      return {
        meanReturn: preview.mu,
        stdDev: preview.sigma,
        drift: preview.drift,
        spot0: preview.spot0,
        asof: preview.asof,
      };
    }
    const mu = parsePctInput(muPctText);
    const sigma = parsePctInput(sigmaPctText);
    if (Number.isFinite(mu) && Number.isFinite(sigma) && sigma >= 0) {
      return {
        meanReturn: mu,
        stdDev: sigma,
        drift: mu - 0.5 * sigma * sigma,
        spot0: meta?.spot0 ?? 0,
        asof: meta?.lastDate ?? "",
      };
    }
    return null;
  }, [result, mode, preview, muPctText, sigmaPctText, meta]);

  const indexLabel = index === "sensex" ? "Sensex" : "Nifty";

  return (
    <AppShell>
      {error ? <ErrorNote message={error} /> : null}

      <section className="page-hero fade-up">
        <p className="desk-card-kicker">Structured Products Desk</p>
        <h2 className="page-hero-title">Forward Path Simulator</h2>
        <p className="page-hero-sub">
          Build forward paths for Nifty and Sensex from live spot, historical average return, and
          volatility. Export the full path grid to Excel when the run is ready.
        </p>
      </section>

      <DeskCard
        kicker="Setup"
        title="Generate Forward Paths"
        icon={Route}
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ghost" onClick={reset} disabled={running}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
            <button type="button" className="btn-primary" onClick={() => void onRun()} disabled={running}>
              {running ? <span className="spinner" aria-hidden /> : <Play className="h-3.5 w-3.5" />}
              {running ? "Generating…" : "Generate Paths"}
            </button>
          </div>
        }
      >
        <div className="field-stack">
          <Field label="Underlying">
            <Segmented
              value={index}
              options={[
                { value: "nifty", label: "Nifty" },
                { value: "sensex", label: "Sensex" },
              ]}
              onChange={setIndex}
            />
          </Field>

          <Field label="Number of paths">
            <Segmented
              value={String(nPaths)}
              options={[
                { value: "5000", label: "5,000" },
                { value: "10000", label: "10,000" },
              ]}
              onChange={(v) => setNPaths(Number(v) === 10000 ? 10000 : 5000)}
            />
          </Field>

          <Field label="Tenor">
            <div className="param-input max-w-xs">
              <input
                className="desk-input"
                inputMode="numeric"
                value={tenorDays}
                onChange={(e) => setTenorDays(e.target.value)}
                aria-label="Tenor in calendar days"
              />
              <span className="param-unit">days</span>
            </div>
            <p className="mt-1 font-ui text-[11px] text-muted">Default 1,940 calendar days from the as-of date</p>
          </Field>

          <Field label="Parameter source">
            <Segmented
              value={mode}
              options={[
                { value: "historical", label: "From history" },
                { value: "manual", label: "Manual entry" },
              ]}
              onChange={(v) => setMode(v as GbmMode)}
            />
          </Field>

          {mode === "historical" ? (
            <>
              <Field label="Estimation start">
                <input
                  type="date"
                  className="desk-input max-w-xs"
                  min="2001-01-01"
                  max={endDate}
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value || DEFAULT_START)}
                />
              </Field>
              <Field label="Estimation end">
                <input
                  type="date"
                  className="desk-input max-w-xs"
                  min={startDate}
                  max={meta?.lastDate ?? todayIsoIST()}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value || meta?.lastDate || todayIsoIST())}
                />
                <p className="mt-1 font-ui text-[11px] text-muted">
                  Follows the latest settled close. Spot, return, and volatility update with the market tip
                  {estimating ? ". Estimating…" : "."}
                </p>
              </Field>
            </>
          ) : (
            <>
              <Field label="Daily average return">
                <div className="param-input max-w-xs">
                  <input
                    className="desk-input"
                    inputMode="decimal"
                    value={muPctText}
                    onChange={(e) => setMuPctText(e.target.value)}
                    onBlur={() => {
                      const v = parsePctInput(muPctText);
                      if (Number.isFinite(v)) setMuPctText(formatPctInput(v, 3));
                    }}
                    placeholder="0.054"
                    aria-label="Daily average return percent"
                  />
                  <span className="param-unit">%</span>
                </div>
                <p className="mt-1 font-ui text-[11px] text-muted">Three decimal places, daily percent</p>
              </Field>
              <Field label="Daily volatility">
                <div className="param-input max-w-xs">
                  <input
                    className="desk-input"
                    inputMode="decimal"
                    value={sigmaPctText}
                    onChange={(e) => setSigmaPctText(e.target.value)}
                    onBlur={() => {
                      const v = parsePctInput(sigmaPctText);
                      if (Number.isFinite(v) && v >= 0) setSigmaPctText(formatPctInput(v, 3));
                    }}
                    placeholder="1.324"
                    aria-label="Daily volatility percent"
                  />
                  <span className="param-unit">%</span>
                </div>
                <p className="mt-1 font-ui text-[11px] text-muted">Three decimal places, daily percent</p>
              </Field>
            </>
          )}
        </div>

        <div className="param-panel mt-5">
          <p className="param-panel-title">Live parameters</p>
          {activeParams ? (
            <div className="param-metric-grid">
              <ParamMetric label="Daily average return" value={formatPct(activeParams.meanReturn, 3)} />
              <ParamMetric label="Daily volatility" value={formatPct(activeParams.stdDev, 3)} />
              <ParamMetric label="Daily drift" value={formatPct(activeParams.drift, 3)} />
              <ParamMetric
                label="Annual average return"
                value={formatPct(annualiseMu(activeParams.meanReturn), 3)}
              />
              <ParamMetric
                label="Annual volatility"
                value={formatPct(annualiseSigma(activeParams.stdDev), 3)}
              />
              <ParamMetric
                label="Annual drift"
                value={formatPct(annualiseDrift(activeParams.drift), 3)}
              />
              <ParamMetric
                label={`Current ${indexLabel} spot`}
                value={formatNumber(activeParams.spot0 || meta?.spot0 || 0, 3)}
                note={
                  activeParams.asof || meta?.lastDate
                    ? `As of ${formatDeskDate(activeParams.asof || meta!.lastDate)}`
                    : undefined
                }
                wide
              />
            </div>
          ) : (
            <p className="font-ui text-sm text-muted">
              {estimating ? "Estimating…" : "Set inputs to preview average return, volatility, and drift."}
            </p>
          )}
        </div>
      </DeskCard>

      {running && !result ? <Loading label="Simulating forward paths…" /> : null}

      {result ? (
        <>
          <div className="kpi-grid">
            <KpiCard label="Paths" value={formatNumber(result.nPaths, 0)} />
            <KpiCard
              label="Trading days"
              value={formatNumber(result.nSessions, 0)}
              note={`${result.tenorDays} calendar days`}
            />
            <KpiCard label="Median terminal" value={formatNumber(result.terminals.p50, 3)} />
            <KpiCard label="Mean terminal" value={formatNumber(result.terminals.mean, 3)} />
            <KpiCard
              label="5th to 95th percentile"
              value={`${formatNumber(result.terminals.p5, 3)} to ${formatNumber(result.terminals.p95, 3)}`}
            />
            <KpiCard label="Runtime" value={`${result.elapsedMs} ms`} />
          </div>

          <DeskCard
            kicker="Distribution"
            title="Path Fan Chart"
            icon={Route}
            actions={
              <button
                type="button"
                className="btn-ghost"
                disabled={downloading || running}
                onClick={() => void onDownload()}
              >
                {downloading ? <span className="spinner" aria-hidden /> : <Download className="h-3.5 w-3.5" />}
                {downloading ? "Building Excel…" : "Download Excel"}
              </button>
            }
          >
            <p className="mb-4 font-ui text-sm text-muted">
              {indexLabel} from {formatDeskDate(result.simulationStart)} to{" "}
              {formatDeskDate(result.simulationEnd)}. Download Excel for the full path grid with
              parameters, simulated paths, terminals, and percentile bands.
            </p>
            <PathsChart result={result} />
          </DeskCard>

          <DeskCard kicker="Outcomes" title={`${indexLabel} Terminal Levels`}>
            <div className="overflow-x-auto">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>Statistic</th>
                    <th>Index level</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ["Minimum", result.terminals.min],
                      ["5th percentile", result.terminals.p5],
                      ["25th percentile", result.terminals.p25],
                      ["Median", result.terminals.p50],
                      ["Mean", result.terminals.mean],
                      ["75th percentile", result.terminals.p75],
                      ["95th percentile", result.terminals.p95],
                      ["Maximum", result.terminals.max],
                      ["Standard deviation", result.terminals.stdev],
                    ] as const
                  ).map(([label, value]) => (
                    <tr key={label}>
                      <td>{label}</td>
                      <td className="tabular-nums">{formatNumber(value, 3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DeskCard>
        </>
      ) : null}
    </AppShell>
  );
}

function ParamMetric({
  label,
  value,
  note,
  wide,
}: {
  label: string;
  value: string;
  note?: string;
  wide?: boolean;
}) {
  return (
    <div className={clsx("param-metric", wide && "param-metric--wide")}>
      <p className="param-metric-label">{label}</p>
      <p className="param-metric-value tabular-nums">{value}</p>
      {note ? <p className="param-metric-note">{note}</p> : null}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field-row">
      <span className="field-row-label">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-xl border border-[color:var(--ar-border)] bg-[color:var(--ar-panel)] p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={clsx(
            "rounded-lg px-3 py-1.5 font-ui text-xs transition",
            value === o.value
              ? "bg-[color:var(--ar-maroon)] text-white shadow-sm dark:bg-gold dark:text-ink"
              : "text-muted hover:text-ink",
          )}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
