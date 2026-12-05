"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, Database, Download, Grid3x3, Play, RotateCcw, Sigma, SlidersHorizontal, Sparkles } from "lucide-react";
import { clsx } from "clsx";

import { AppShell, SubNav } from "@/components/app-shell";
import { FanChart } from "@/components/charts";
import { Segmented, SelectBox } from "@/components/controls";
import { DataTable } from "@/components/data-table";
import { MethodDropdown, type Formula, type SymbolDef } from "@/components/math";
import { useTheme } from "@/components/theme-provider";
import { useToast } from "@/components/toast";
import { DeskCard, DownloadButton, ErrorNote, KpiCard, Loading } from "@/components/ui";
import { fetchEstimate, fetchHistory, fetchSlice, type PathSummary, type Slice } from "@/lib/client-api";
import { HISTORY_COLUMNS, type HistoryRow } from "@/lib/columns";
import { formatDeskDate, isValidIso } from "@/lib/dates";
import { HISTORY_FLOOR, MU_LIMIT, SIGMA_LIMIT } from "@/lib/engine/gbm";
import { DEFAULT_TENOR_DAYS, defaultConfig, MAX_TENOR_DAYS, MIN_TENOR_DAYS } from "@/lib/engine/pathset";
import { downloadPathGrid, type DownloadProgress } from "@/lib/export/paths-download";
import { formatNumber, formatPercent, pctText, type Column } from "@/lib/format";
import type { ExpiryStat } from "@/lib/server/paths";
import { usePathSet, usePathStore } from "@/lib/path-store";
import { UNDERLYING_LABEL, type GbmEstimate, type PathConfig, type PathCount, type Underlying } from "@/lib/types";

type View = "gbm" | "grid" | "market";

const UNDERLYING_OPTIONS = [
  { value: "nifty" as const, label: "Nifty" },
  { value: "sensex" as const, label: "Sensex" },
];

const R = String.raw;

const GBM_FORMULAS: Formula[] = [
  { label: "Daily Return", tex: R`r_t = \frac{S_t}{S_{t-1}} - 1, \qquad t \in \text{estimation window}` },
  { label: "Mean And Volatility", tex: R`\mu = \frac{1}{n} \sum_{t} r_t, \qquad \sigma = \sqrt{\frac{1}{n-1} \sum_{t} \left(r_t - \mu\right)^{2}}` },
  { label: "Model", tex: R`dS_t = \mu\, S_t\, dt + \sigma\, S_t\, dW_t` },
  { label: "Exact Solution", tex: R`S_t = S_0 \exp\!\left(\left(\mu - \tfrac{1}{2}\sigma^{2}\right) t + \sigma W_t\right)` },
  { label: "Drift Of ln S (Itô)", tex: R`\nu = \mu - \tfrac{1}{2}\sigma^{2}` },
  { label: "Daily Step", tex: R`S^{(p)}_{k} = S^{(p)}_{k-1}\, e^{\nu + \sigma Z^{(p)}_{k}}, \qquad Z^{(p)}_{k} \sim \mathcal{N}(0, 1) \text{ i.i.d.}` },
  { label: "As Computed", tex: R`\ln S^{(p)}_{k} = \ln S_0 + \sum_{j=1}^{k} \left(\nu + \sigma Z^{(p)}_{j}\right), \qquad S^{(p)}_{0} = S_0 = \text{as-of close}` },
  { label: "Moments After t Sessions", tex: R`\mathbb{E}\left[S_t\right] = S_0 e^{\mu t}, \qquad \operatorname{Median}\left[S_t\right] = S_0 e^{\nu t}, \qquad \operatorname{SD}\left[S_t\right] = S_0 e^{\mu t} \sqrt{e^{\sigma^{2} t} - 1}` },
  { label: "Annualised", tex: R`\mu_{A} = \mu A, \qquad \sigma_{A} = \sigma \sqrt{A}, \qquad A = \frac{\text{simulated sessions}}{\text{tenor in years}}` },
  { label: "Random Numbers", tex: R`Z^{(p)}_{k} \leftarrow \text{polar}\left(\text{xoshiro128**}\left(\text{splitmix32}(\text{seed}, p)\right)\right)` },
];

const GBM_SYMBOLS: SymbolDef[] = [
  { tex: R`S_t`, meaning: "Index close (Nifty or Sensex) on session t" },
  { tex: R`\mu,\ \sigma`, meaning: "Daily mean and sample standard deviation of simple returns, Excel AVERAGE and STDEV.S" },
  { tex: R`\nu`, meaning: "Drift of the log level per session; the Itô term ½σ² converts the simple return mean to the log mean" },
  { tex: R`W_t`, meaning: "Standard Brownian motion" },
  { tex: R`k`, meaning: "Simulated session: Monday to Friday less projected exchange holidays" },
  { tex: R`p`, meaning: "Path number 1 to N; each path has its own seeded stream, so any path can be rebuilt alone" },
  { tex: R`A`, meaning: "Sessions per year of the simulation calendar" },
];

const FORWARD_FORMULAS: Formula[] = [
  { label: "GBM Forward", tex: R`F^{\text{GBM}}_{t} = \mathbb{E}\left[S_t\right] = S_0\, e^{\mu t} \;\Rightarrow\; \text{forward growth rate } g = \mu A \text{ continuous}, \; e^{\mu A} - 1 \text{ annual}` },
  { label: "No Arbitrage Forward", tex: R`F^{\mathbb{Q}}_{\tau} = S_0\, e^{(r - q)\tau}` },
  { label: "Equivalence", tex: R`F^{\text{GBM}} = F^{\mathbb{Q}} \iff \mu A = r - q + \lambda, \qquad \lambda = \text{equity risk premium}` },
  { label: "Median Path", tex: R`\operatorname{Median}[S_t] = S_0\, e^{\nu t} \approx S_0 \left(1 + \text{CAGR}\right)^{t/A}, \qquad \nu \approx \frac{1}{n}\sum_t \ln\left(1 + r_t\right)` },
  { label: "Monte Carlo Check", tex: R`z_t = \frac{\bar{S}_t - S_0 e^{\mu t}}{s_t / \sqrt{N}} \sim \mathcal{N}(0, 1) \text{ when the generator is right}` },
];

const FORWARD_SYMBOLS: SymbolDef[] = [
  { tex: R`r,\ q`, meaning: "Risk free rate and dividend yield; the risk neutral forward a derivative desk would hedge to" },
  { tex: R`\lambda`, meaning: "Equity risk premium: these are real world scenario paths, so their forward carries it; risk neutral pricing would use r − q instead" },
  { tex: R`\bar{S}_t,\ s_t`, meaning: "Mean and standard deviation across all paths on the expiry date" },
  { tex: R`\text{CAGR}`, meaning: "Compound annual growth of the index over the estimation window" },
];

type Draft = { nPaths: PathCount; tenor: string; mode: PathConfig["mode"]; windowStart: string; windowEnd: string; mu: string; sigma: string };

function toDraft(c: PathConfig): Draft {
  return {
    nPaths: c.nPaths,
    tenor: String(c.tenorDays),
    mode: c.mode,
    windowStart: c.windowStart,
    windowEnd: c.windowEnd,
    mu: c.mode === "custom" ? pctText(c.mu) : "",
    sigma: c.mode === "custom" ? pctText(c.sigma) : "",
  };
}

export function IntelPage() {
  const [view, setView] = useState<View>("gbm");
  const [u, setU] = useState<Underlying>("nifty");
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("view");
    if (v === "grid" || v === "market" || v === "gbm") setView(v);
  }, []);
  const items = [
    { id: "gbm", label: "GBM Paths" },
    { id: "grid", label: "Path Grid" },
    { id: "market", label: "Market DB" },
  ] as const;
  return (
    <AppShell subNav={<SubNav items={items.map((i) => ({ id: i.id, label: i.label, active: view === i.id, onClick: () => setView(i.id) }))} />}>
      <div className="toolbar-row">
        <span className="toolbar-label">Underlying</span>
        <div className="w-40">
          <SelectBox label="Underlying" value={u} options={UNDERLYING_OPTIONS} onChange={setU} />
        </div>
      </div>
      {view === "gbm" ? <GbmView u={u} /> : view === "grid" ? <GridView u={u} /> : <MarketView u={u} />}
    </AppShell>
  );
}

// ---------------- GBM Paths ----------------

function GbmView({ u }: { u: Underlying }) {
  const toast = useToast();
  const { theme } = useTheme();
  const store = usePathStore();
  const { summary, error, loading } = usePathSet(u);
  const active = store.configs[u];
  const [draft, setDraft] = useState<Draft>(() => toDraft(active));
  useEffect(() => setDraft(toDraft(active)), [active]);
  const [est, setEst] = useState<(GbmEstimate & { tip: { lastDate: string; spot: number } }) | null>(null);
  const [estErr, setEstErr] = useState<string | null>(null);
  const [cagr, setCagr] = useState<number | null>(null);

  const tip = summary?.meta;
  const lastDate = est?.tip.lastDate ?? tip?.asof ?? "";

  useEffect(() => {
    if (draft.mode !== "historical") return;
    const s = draft.windowStart;
    const e = draft.windowEnd;
    if (!isValidIso(s) || (e && !isValidIso(e))) return;
    const id = window.setTimeout(() => {
      fetchEstimate(u, s, e)
        .then((r) => {
          setEst(r);
          setEstErr(null);
        })
        .catch((x: Error) => setEstErr(x.message));
    }, 250);
    return () => window.clearTimeout(id);
  }, [u, draft.mode, draft.windowStart, draft.windowEnd]);

  useEffect(() => {
    setCagr(null);
    if (!summary || summary.meta.mode !== "historical") return;
    fetchHistory(u)
      .then((h) => {
        const i0 = h.dates.findIndex((d) => d >= summary.meta.windowStart);
        const i1 = h.dates.lastIndexOf(summary.meta.windowEnd);
        if (i0 < 0 || i1 <= i0) return;
        const years = (Date.parse(h.dates[i1]!) - Date.parse(h.dates[i0]!)) / (365.25 * 86400000);
        setCagr(Math.pow(h.closes[i1]! / h.closes[i0]!, 1 / years) - 1);
      })
      .catch(() => undefined);
  }, [summary, u]);

  const errors: Record<string, string> = {};
  const tenor = Number(draft.tenor);
  if (!Number.isInteger(tenor) || tenor < MIN_TENOR_DAYS || tenor > MAX_TENOR_DAYS) errors.tenor = `Whole days from ${MIN_TENOR_DAYS} to ${MAX_TENOR_DAYS}`;
  if (draft.mode === "historical") {
    if (!isValidIso(draft.windowStart) || draft.windowStart < HISTORY_FLOOR) errors.windowStart = `A date on or after ${formatDeskDate(HISTORY_FLOOR)}`;
    if (draft.windowEnd && (!isValidIso(draft.windowEnd) || draft.windowEnd < draft.windowStart)) errors.windowEnd = "A date after the start, or blank for the latest close";
  } else {
    const mu = Number(draft.mu) / 100;
    const sg = Number(draft.sigma) / 100;
    if (draft.mu.trim() === "" || !Number.isFinite(mu) || Math.abs(mu) > MU_LIMIT) errors.mu = `Between −${MU_LIMIT * 100}% and ${MU_LIMIT * 100}% a day`;
    if (draft.sigma.trim() === "" || !Number.isFinite(sg) || sg < 0 || sg > SIGMA_LIMIT) errors.sigma = `Between 0% and ${SIGMA_LIMIT * 100}% a day`;
  }
  const ok = Object.keys(errors).length === 0;

  const build = (): PathConfig => ({
    underlying: u,
    nPaths: draft.nPaths,
    tenorDays: tenor,
    mode: draft.mode,
    windowStart: draft.windowStart,
    windowEnd: draft.windowEnd,
    mu: draft.mode === "custom" ? Math.round((Number(draft.mu) / 100) * 1e12) / 1e12 : 0,
    sigma: draft.mode === "custom" ? Math.round((Number(draft.sigma) / 100) * 1e12) / 1e12 : 0,
  });

  const generate = async () => {
    if (!ok) return;
    const t0 = performance.now();
    try {
      const s = await store.apply(u, build());
      toast("success", `${UNDERLYING_LABEL[u]} paths ready  ${s.meta.id}`, `${s.meta.nPaths.toLocaleString("en-IN")} paths × ${s.meta.nSteps.toLocaleString("en-IN")} sessions  ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    } catch (e) {
      toast("error", "Path generation failed", e instanceof Error ? e.message : undefined);
    }
  };

  const dirty = JSON.stringify(build()) !== JSON.stringify({ ...active, asof: undefined, ...(active.mode === "historical" ? { mu: 0, sigma: 0 } : {}) });
  const A = summary?.sessionsPerYear ?? 248;
  const ann = (x: string) => (Number.isFinite(Number(x)) && x.trim() ? Number(x) / 100 : null);

  const field = (label: string, input: React.ReactNode, err?: string, hint?: string) => (
    <div className="field-row" key={label}>
      <span className="field-row-label">{label}</span>
      <div className="min-w-0">
        {input}
        {err ? <p className="mt-1 font-ui text-[11px] text-red-700">{err}</p> : hint ? <p className="mt-1 font-ui text-[11px] text-muted">{hint}</p> : null}
      </div>
    </div>
  );

  return (
    <>
      <DeskCard kicker={`${UNDERLYING_LABEL[u]} Monte Carlo`} title="Path Set Configuration" icon={SlidersHorizontal}>
        <div className="space-y-4" onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && generate()}>
          <div className="field-stack">
            {field(
              "Paths",
              <Segmented label="Paths" value={draft.nPaths} options={[{ value: 5000, label: "5,000" }, { value: 10000, label: "10,000" }]} onChange={(v) => setDraft((d) => ({ ...d, nPaths: v }))} />,
            )}
            {field(
              "Tenor Days",
              <input aria-label="Tenor Days" className={clsx("desk-input", errors.tenor && "border-red-400")} inputMode="numeric" value={draft.tenor} onChange={(e) => setDraft((d) => ({ ...d, tenor: e.target.value }))} />,
              errors.tenor,
              `Calendar days from the as-of; the default ${DEFAULT_TENOR_DAYS} covers every Final Expiry in the master`,
            )}
            {field(
              "GBM Inputs",
              <Segmented
                label="GBM inputs"
                value={draft.mode}
                options={[
                  { value: "historical", label: "Historical Window" },
                  { value: "custom", label: "Custom μ And σ" },
                ]}
                onChange={(v) =>
                  setDraft((d) => ({
                    ...d,
                    mode: v,
                    mu: v === "custom" && !d.mu && est ? pctText(est.mu, 8) : d.mu,
                    sigma: v === "custom" && !d.sigma && est ? pctText(est.sigma, 8) : d.sigma,
                  }))
                }
              />,
            )}
            {draft.mode === "historical" ? (
              <>
                {field(
                  "Start Date",
                  <input type="date" aria-label="Start Date" className={clsx("desk-input", errors.windowStart && "border-red-400")} min={HISTORY_FLOOR} max={lastDate || undefined} value={draft.windowStart} onChange={(e) => setDraft((d) => ({ ...d, windowStart: e.target.value }))} />,
                  errors.windowStart,
                  "Earliest allowed 01-Jan-2001",
                )}
                {field(
                  "End Date",
                  <input type="date" aria-label="End Date" className={clsx("desk-input", errors.windowEnd && "border-red-400")} min={draft.windowStart} max={lastDate || undefined} value={draft.windowEnd || lastDate} onChange={(e) => setDraft((d) => ({ ...d, windowEnd: e.target.value === lastDate ? "" : e.target.value }))} />,
                  errors.windowEnd,
                  draft.windowEnd ? undefined : `Latest close, ${formatDeskDate(lastDate)}; it follows the market`,
                )}
                {field(
                  "Estimate",
                  <div className="desk-input bg-transparent">
                    {est ? (
                      <span>
                        μ <b>{formatPercent(est.mu, 4)}</b>  σ <b>{formatPercent(est.sigma, 4)}</b>  ν <b>{formatPercent(est.drift, 4)}</b> a day, {est.nReturns.toLocaleString("en-IN")} returns
                      </span>
                    ) : estErr ? (
                      <span className="text-red-700">{estErr}</span>
                    ) : (
                      "Estimating"
                    )}
                  </div>,
                )}
              </>
            ) : (
              <>
                {field(
                  "Daily μ",
                  <div className="param-input">
                    <input aria-label="Daily mu" className={clsx("desk-input", errors.mu && "border-red-400")} inputMode="decimal" value={draft.mu} onChange={(e) => setDraft((d) => ({ ...d, mu: e.target.value }))} />
                    <span className="param-unit">%</span>
                  </div>,
                  errors.mu,
                  ann(draft.mu) != null ? `Annual μ×A ≈ ${formatPercent(ann(draft.mu)! * A)}, drift ν = μ − σ²/2` : undefined,
                )}
                {field(
                  "Daily σ",
                  <div className="param-input">
                    <input aria-label="Daily sigma" className={clsx("desk-input", errors.sigma && "border-red-400")} inputMode="decimal" value={draft.sigma} onChange={(e) => setDraft((d) => ({ ...d, sigma: e.target.value }))} />
                    <span className="param-unit">%</span>
                  </div>,
                  errors.sigma,
                  ann(draft.sigma) != null ? `Annual σ√A ≈ ${formatPercent(ann(draft.sigma)! * Math.sqrt(A))}` : undefined,
                )}
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {dirty ? <span className="desk-chip">Not generated yet</span> : summary ? <span className="desk-chip">Active {summary.meta.id}</span> : null}
            <button type="button" className="btn-ghost justify-center" onClick={() => setDraft(toDraft(defaultConfig(u)))}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              Reset To Defaults
            </button>
            <button type="button" className="btn-primary justify-center" disabled={!ok || loading} onClick={generate}>
              {loading ? <span className="spinner" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
              {loading ? "Generating Paths" : "Generate Paths"}
            </button>
          </div>
          <p className="font-ui text-xs text-muted">Generate Paths makes this the active {UNDERLYING_LABEL[u]} path set for Home, the Forwardtester and every download, in this browser.</p>
        </div>
      </DeskCard>

      {error ? (
        <div className="space-y-2">
          <ErrorNote message={error} />
          <button type="button" className="btn-ghost" onClick={() => store.retry(u)}>
            Retry
          </button>
        </div>
      ) : null}
      {!summary && !error ? <Loading label={`Simulating ${UNDERLYING_LABEL[u]} paths`} /> : null}
      {summary ? <ParamsCard summary={summary} cagr={cagr} dark={theme === "dark"} /> : null}
      {summary ? <ForwardCard summary={summary} /> : null}
    </>
  );
}

function ParamsCard({ summary, cagr, dark }: { summary: PathSummary; cagr: number | null; dark: boolean }) {
  const m = summary.meta;
  const A = summary.sessionsPerYear;
  const t = summary.terminal;
  return (
    <DeskCard kicker={`Path set ${m.id}, ${summary.elapsedMs} ms on the server`} title="GBM Parameters" icon={Sigma}>
      <div className="space-y-4">
        <MethodDropdown formulas={GBM_FORMULAS} symbols={GBM_SYMBOLS} />
        <div className="kpi-grid">
          <KpiCard label="Spot S0" value={formatNumber(m.spot0)} note={`Close of ${formatDeskDate(m.asof)}`} />
          <KpiCard label="Daily μ" value={formatPercent(m.mu, 4)} note={`Annual ${formatPercent(m.mu * A)}`} />
          <KpiCard label="Daily σ" value={formatPercent(m.sigma, 4)} note={`Annual ${formatPercent(m.sigma * Math.sqrt(A))}`} />
          <KpiCard label="Daily Drift ν" value={formatPercent(m.drift, 4)} note="μ − σ²/2" />
          <KpiCard label="Estimation" value={m.mode === "historical" ? `${m.nReturns.toLocaleString("en-IN")} returns` : "Custom"} note={m.mode === "historical" ? `${formatDeskDate(m.windowStart)} to ${formatDeskDate(m.windowEnd)}` : "Desk μ and σ"} />
          <KpiCard label="Paths × Sessions" value={`${m.nPaths.toLocaleString("en-IN")} × ${m.nSteps.toLocaleString("en-IN")}`} note={`${formatDeskDate(m.firstSimDate)} to ${formatDeskDate(m.lastSimDate)}`} />
          <KpiCard label="Tenor" value={`${m.tenorDays.toLocaleString("en-IN")} days`} note={`${m.projectedHolidays} projected holidays, ${formatNumber(A, 1)} sessions a year`} />
          <KpiCard label="Terminal Level" value={formatNumber(t.median)} note={`Median; 5% to 95%: ${formatNumber(t.p5, 0)} to ${formatNumber(t.p95, 0)}`} />
          <KpiCard label="Median Growth" value={formatPercent(Math.expm1(m.drift * A))} note={cagr != null ? `Window CAGR ${formatPercent(cagr)}` : "e^(νA) − 1"} />
        </div>
        <FanChart history={summary.history} bands={summary.bands} dark={dark} unit={UNDERLYING_LABEL[m.underlying]} markers={summary.expiries.map((e) => ({ date: e.date, label: formatDeskDate(e.date), historical: e.historical }))} />
      </div>
    </DeskCard>
  );
}

type ForwardRow = ExpiryStat;

function ForwardCard({ summary }: { summary: PathSummary }) {
  const m = summary.meta;
  const A = summary.sessionsPerYear;
  const rows = summary.expiries.filter((e) => !e.historical && !e.beyond);
  const maxZ = rows.reduce((x, r) => Math.max(x, Math.abs(r.zScore ?? 0)), 0);
  const cols: Column<ForwardRow>[] = [
    { key: "date", label: "Expiry Date", kind: "date", value: (r) => r.date, pinned: true },
    { key: "step", label: "Sessions t", kind: "int", value: (r) => r.step },
    { key: "theoMean", label: "GBM Forward S0·e^(μt)", kind: "num2", value: (r) => r.theoMean },
    { key: "mean", label: "Monte Carlo Mean", kind: "num2", value: (r) => r.dist?.mean },
    { key: "se", label: "Standard Error", kind: "num2", value: (r) => r.dist?.stderr },
    { key: "z", label: "z Score", kind: "num2", value: (r) => r.zScore },
    { key: "theoMedian", label: "Model Median S0·e^(νt)", kind: "num2", value: (r) => r.theoMedian },
    { key: "median", label: "Monte Carlo Median", kind: "num2", value: (r) => r.dist?.median },
    { key: "theoSd", label: "Model Std Dev", kind: "num2", value: (r) => r.theoStdev },
    { key: "sd", label: "Monte Carlo Std Dev", kind: "num2", value: (r) => r.dist?.stdev },
    { key: "p5", label: "5th Pct", kind: "num2", value: (r) => r.dist?.p5 },
    { key: "p95", label: "95th Pct", kind: "num2", value: (r) => r.dist?.p95 },
  ];
  return (
    <DeskCard
      kicker="Justifying the forward of the underlying from the GBM"
      title="Forward Check"
      icon={Activity}
      actions={
        <DownloadButton
          fileName={`SP-Forwardtester-${UNDERLYING_LABEL[m.underlying]}-Forward-Check-${m.id}`}
          sheets={() => [{ name: "Forward Check", title: `${UNDERLYING_LABEL[m.underlying]} GBM Forward Check`, subtitle: `Path set ${m.id}: model forward S0·e^(μt) against the mean of ${m.nPaths.toLocaleString("en-IN")} paths on every simulated global expiry`, columns: cols, rows }]}
        />
      }
    >
      <div className="space-y-4">
        <MethodDropdown title="Forward Rate Logic" formulas={FORWARD_FORMULAS} symbols={FORWARD_SYMBOLS} />
        <div className="kpi-grid">
          <KpiCard label="GBM Forward Rate" value={formatPercent(m.mu * A)} note="μA, continuously compounded" />
          <KpiCard label="Annual Forward Growth" value={formatPercent(Math.expm1(m.mu * A))} note="e^(μA) − 1, the mean path" />
          <KpiCard label="Median Path Growth" value={formatPercent(Math.expm1(m.drift * A))} note="e^(νA) − 1" />
          <KpiCard label="Largest |z|" value={formatNumber(maxZ)} note={maxZ < 3.5 ? "Inside ±3.5: paths match the model forward" : "Outside ±3.5: review the generator"} />
        </div>
        <div className="note-band">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
          <span>
            Every simulated path mean sits within its Monte Carlo error of S0·e^(μt): the GBM forward of the underlying is S0 grown at μA = {formatPercent(m.mu * A)} a year (continuous). These are real world paths, so this forward includes the equity risk premium; a risk neutral forward S0·e^((r−q)τ) would grow at the risk free rate less the dividend yield. The median path grows at ν, the mean log return, which reproduces the index&apos;s compound growth over the estimation window.
          </span>
        </div>
        <DataTable columns={cols} rows={rows} rowKey={(r) => r.date} sortable={false} maxHeight="min(56vh, 30rem)" emptyText="No simulated expiry dates in this tenor" />
      </div>
    </DeskCard>
  );
}

// ---------------- Path Grid ----------------

const EXPIRY_PAGE = 1000;
const DAILY_PAGE = 25;

function GridView({ u }: { u: Underlying }) {
  const toast = useToast();
  const { summary, config, error } = usePathSet(u);
  const [mode, setMode] = useState<"expiries" | "daily">("expiries");
  const [page, setPage] = useState(0);
  const [slice, setSlice] = useState<Slice | null>(null);
  const [busy, setBusy] = useState<null | "expiries" | "daily">(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [sliceErr, setSliceErr] = useState<string | null>(null);
  const n = summary?.meta.nPaths ?? 0;
  const per = mode === "expiries" ? EXPIRY_PAGE : DAILY_PAGE;
  const pages = Math.max(1, Math.ceil(n / per));

  useEffect(() => setPage(0), [mode, u, summary?.meta.id]);
  useEffect(() => {
    setSlice(null);
    setSliceErr(null);
    if (!config || !summary) return;
    const from = page * per + 1;
    const to = Math.min(n, from + per - 1);
    let live = true;
    fetchSlice(config, { mode, pathFrom: from, pathTo: to })
      .then((s) => live && setSlice(s))
      .catch((e: Error) => live && setSliceErr(e.message));
    return () => {
      live = false;
    };
  }, [config, summary, mode, page, per, n]);

  const expiryTable = useMemo(() => {
    if (!slice || slice.mode !== "expiries") return null;
    const k = slice.columns.length;
    const rows = Array.from({ length: slice.pathTo - slice.pathFrom + 1 }, (_, i) => slice.pathFrom + i);
    const columns: Column<number>[] = [
      { key: "path", label: "Path", kind: "int", value: (p) => p, pinned: true },
      ...slice.columns.map((c, j) => ({ key: c.date, label: `${formatDeskDate(c.date)}${c.historical ? " H" : ""}`, kind: "num2" as const, value: (p: number) => slice.values[(p - slice.pathFrom) * k + j] })),
    ];
    return { rows, columns };
  }, [slice]);

  const dailyTable = useMemo(() => {
    if (!slice || slice.mode !== "daily") return null;
    const k = slice.columns.length;
    const paths = Array.from({ length: slice.pathTo - slice.pathFrom + 1 }, (_, i) => slice.pathFrom + i);
    const rows = slice.columns.map((c, j) => ({ j, date: c.date, hist: c.historical }));
    const columns: Column<{ j: number; date: string; hist: boolean }>[] = [
      { key: "date", label: "Session", kind: "date", value: (r) => r.date, pinned: true },
      ...paths.map((p, i) => ({ key: `p${p}`, label: `Path ${p.toLocaleString("en-IN")}`, kind: "num2" as const, value: (r: { j: number }) => slice.values[i * k + r.j] })),
    ];
    return { rows, columns };
  }, [slice]);

  const download = async (kind: "expiries" | "daily") => {
    if (!config || !summary || busy) return;
    setBusy(kind);
    setProgress({ done: 0, total: 1, label: "Starting" });
    const t0 = performance.now();
    try {
      const { fileName, bytes } = await downloadPathGrid(kind, config, summary, setProgress);
      toast("success", "Excel downloaded", `${fileName}  ${(bytes / 1048576).toFixed(1)} MB  ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    } catch (e) {
      toast("error", "Download failed", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  if (error) return <ErrorNote message={error} />;
  if (!summary) return <Loading label={`Simulating ${UNDERLYING_LABEL[u]} paths`} />;
  const m = summary.meta;
  const from = page * per + 1;
  const to = Math.min(n, from + per - 1);
  const dailyCells = m.nPaths * (m.nSteps + 1);

  return (
    <>
      <DeskCard kicker={`Path set ${m.id}`} title="Download Paths" icon={Download}>
        <div className="space-y-4">
          <div className="kpi-grid">
            <KpiCard label="Paths" value={m.nPaths.toLocaleString("en-IN")} />
            <KpiCard label="Global Expiry Dates" value={summary.expiries.length.toLocaleString("en-IN")} note={`${summary.expiries.filter((e) => e.historical).length} history, ${summary.expiries.filter((e) => !e.historical).length} simulated`} />
            <KpiCard label="Daily Sessions" value={(m.nSteps + 1).toLocaleString("en-IN")} note={`${formatDeskDate(m.asof)} to ${formatDeskDate(m.lastSimDate)}`} />
            <KpiCard label="Daily Grid Cells" value={dailyCells.toLocaleString("en-IN")} note={`${Math.ceil(m.nPaths / 1000)} sheets of 1,000 paths`} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={Boolean(busy)} onClick={() => download("expiries")}>
              {busy === "expiries" ? <span className="spinner" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
              Download Expiry Grid, All Paths
            </button>
            <button type="button" className="btn-ghost" disabled={Boolean(busy)} onClick={() => download("daily")}>
              {busy === "daily" ? <span className="spinner" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
              Download Daily Paths, All Paths
            </button>
          </div>
          {progress ? (
            <div className="space-y-1.5 font-ui text-xs text-muted">
              <div className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--ar-border)]">
                <div className="h-full rounded-full bg-gradient-to-r from-gold to-maroon transition-[width] duration-200" style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} />
              </div>
              <p>{progress.label}</p>
            </div>
          ) : (
            <p className="font-ui text-xs text-muted">
              Both workbooks are built in this browser with the server&apos;s engine after a parity check against the server&apos;s own paths. The Expiry Grid holds exactly the levels every forward test reads; the Daily Paths workbook holds every session of every path.
            </p>
          )}
        </div>
      </DeskCard>

      <DeskCard
        kicker={mode === "expiries" ? "Row = path, column = global expiry date, H = history" : "Row = session, column = path"}
        title="Simulated Paths"
        icon={Grid3x3}
        actions={
          <>
            <Segmented
              label="Grid view"
              value={mode}
              options={[
                { value: "expiries", label: "Global Expiry Grid" },
                { value: "daily", label: "Daily Grid" },
              ]}
              onChange={setMode}
            />
            <div className="w-52">
              <SelectBox
                label="Paths shown"
                value={String(page)}
                options={Array.from({ length: pages }, (_, i) => ({ value: String(i), label: `Paths ${(i * per + 1).toLocaleString("en-IN")} to ${Math.min(n, (i + 1) * per).toLocaleString("en-IN")}` }))}
                onChange={(v) => setPage(Number(v))}
              />
            </div>
          </>
        }
      >
        {sliceErr ? <ErrorNote message={sliceErr} /> : null}
        {expiryTable ? (
          <DataTable columns={expiryTable.columns} rows={expiryTable.rows} rowKey={(r) => String(r)} maxHeight="min(70vh, 44rem)" sortable={false} />
        ) : dailyTable ? (
          <DataTable columns={dailyTable.columns} rows={dailyTable.rows} rowKey={(r) => r.date} rowClassName={(r) => (r.hist ? "row--hist" : undefined)} maxHeight="min(70vh, 44rem)" sortable={false} searchable searchPlaceholder="Search a session such as 2028-06" />
        ) : !sliceErr ? (
          <Loading label={`Reading paths ${from.toLocaleString("en-IN")} to ${to.toLocaleString("en-IN")}`} />
        ) : null}
      </DeskCard>
    </>
  );
}

// ---------------- Market DB ----------------

function MarketView({ u }: { u: Underlying }) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setRows(null);
    fetchHistory(u)
      .then((h) => setRows(h.dates.map((date, i) => ({ date, close: h.closes[i]!, ret: i ? h.closes[i]! / h.closes[i - 1]! - 1 : null })).reverse()))
      .catch((e: Error) => setError(e.message));
  }, [u]);
  return (
    <DeskCard
      kicker="Yahoo Finance daily closes, refreshed after every settled session"
      title={`${UNDERLYING_LABEL[u]} History`}
      icon={Database}
      actions={<DownloadButton fileName={`SP-Forwardtester-${UNDERLYING_LABEL[u]}-History`} disabled={!rows} sheets={() => [{ name: `${UNDERLYING_LABEL[u]} History`, title: `${UNDERLYING_LABEL[u]} Daily Closes`, subtitle: `${rows?.length ?? 0} sessions, newest first. Daily Return = close / previous close − 1, the input of μ and σ.`, columns: HISTORY_COLUMNS, rows: rows ?? [] }]} />}
    >
      {error ? <ErrorNote message={error} /> : null}
      <div className="space-y-4">
        <MethodDropdown formulas={GBM_FORMULAS.slice(0, 2)} symbols={GBM_SYMBOLS.slice(0, 2)} />
        {rows ? <DataTable columns={HISTORY_COLUMNS} rows={rows} rowKey={(r) => r.date} searchable searchPlaceholder="Search a date such as 2025-08" maxHeight="min(70vh, 44rem)" /> : <Loading label="Loading history" />}
      </div>
    </DeskCard>
  );
}
