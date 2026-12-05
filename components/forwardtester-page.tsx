"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { BarChart3, BookOpen, Calculator, LayoutGrid, ListChecks, Play, RotateCcw, Settings2, Table2 } from "lucide-react";
import { clsx } from "clsx";

import { AppShell } from "@/components/app-shell";
import { FanChart, HistogramChart, PayoffChart } from "@/components/charts";
import { PathPicker, SelectBox } from "@/components/controls";
import { DataTable } from "@/components/data-table";
import { MethodDropdown, Tex, type Formula, type SymbolDef } from "@/components/math";
import { ProductCombobox } from "@/components/product-combobox";
import { useTheme } from "@/components/theme-provider";
import { useToast } from "@/components/toast";
import { DeskCard, DownloadButton, ErrorNote, KpiCard, Loading } from "@/components/ui";
import { fetchAtDate, fetchFullPath, fetchMaster, fetchForwardTest, type ForwardTestPayload, type MasterPayload } from "@/lib/client-api";
import { LEDGER_COLUMNS, OBSERVATION_COLUMNS, STAT_COLUMNS, STAT_NAMES, type LedgerRow, type ObservationRow, type StatRow } from "@/lib/columns";
import { formatDeskDate, isValidIso, todayIst } from "@/lib/dates";
import { DEFAULT_DEBT_RATE, DEFAULT_DERIV_RATE, METRICS, valuationOf, type MetricKey } from "@/lib/engine/forwardtest";
import { compilePayoff, payoffTex } from "@/lib/engine/formula";
import type { AnySheet, Fact } from "@/lib/export/excel";
import { formatCell, formatNumber, formatPercent, formatRupee, pctText, type Column } from "@/lib/format";
import { usePathSet } from "@/lib/path-store";
import { UNDERLYING_LABEL, type IndexBar, type Product, type Underlying } from "@/lib/types";

type TabId = "table" | "cards" | "stats";

const TABS: Array<{ id: TabId; label: string; icon: typeof Table2 }> = [
  { id: "table", label: "Path Table", icon: Table2 },
  { id: "cards", label: "Path Cards", icon: LayoutGrid },
  { id: "stats", label: "Statistics", icon: BarChart3 },
];

const UNDERLYING_OPTIONS = [
  { value: "nifty" as const, label: "Nifty" },
  { value: "sensex" as const, label: "Sensex" },
];

const R = String.raw;
const num = (v: number, dp = 2) => R`\text{${formatNumber(v, dp)}}`;
const pct = (v: number, dp = 4) => R`\text{${formatPercent(v, dp)}}`;
const rup = (v: number) => R`\text{${formatRupee(v)}}`;

const METHOD: Record<TabId, { formulas: Formula[]; symbols: SymbolDef[] }> = {
  table: {
    formulas: [
      { label: "Level On An Expiry", tex: R`S^{(p)}_{t_i} = \begin{cases} \text{Yahoo close on the session on or before } t_i & t_i \le T_0 \\ S^{(p)}_{k(t_i)},\ k(t_i) = \text{last simulated session} \le t_i & t_i > T_0 \end{cases}` },
      { label: "Final Fixing Level", tex: R`D^{(p)} = \frac{1}{k} \sum_{i=1}^{k} S^{(p)}_{t_i}` },
      { label: "Running Average", tex: R`A^{(p)}_{j} = \frac{1}{j} \sum_{i=1}^{j} S^{(p)}_{t_i}, \qquad A^{(p)}_{k} = D^{(p)}` },
    ],
    symbols: [
      { tex: R`t_1, \dots, t_k`, meaning: "Final Expiries of the product, the averaging dates of the Final Fixing Level" },
      { tex: R`T_0`, meaning: "As-of of the path set, the last settled close when the paths were generated" },
      { tex: R`S^{(p)}_{k}`, meaning: "Level of path p after k simulated sessions" },
      { tex: R`p`, meaning: "Path number, 1 to N" },
    ],
  },
  cards: {
    formulas: [
      { label: "Underlying Return", tex: R`F = \frac{D}{C} - 1` },
      { label: "Coupon", tex: R`G = \operatorname{payoff}(F)` },
      { label: "Final Value", tex: R`H = E\,(1 + G)` },
      { label: "Derivative Component", tex: R`K = H - J` },
      { label: "Residual Time", tex: R`L = \max\left(0,\ I - V\right)\ \text{days}` },
      { label: "Discounted Values", tex: R`M = \frac{J}{(1 + r_d)^{L/365}}, \qquad N = \frac{K}{(1 + r_v)^{L/365}}, \qquad O = M + N` },
    ],
    symbols: [
      { tex: R`C,\ E,\ I,\ J`, meaning: "Initial Level, Issue Price, Maturity Date and Debt Component from the product master" },
      { tex: R`D`, meaning: "Final Fixing Level of the path" },
      { tex: R`V`, meaning: "Valuation Date" },
      { tex: R`r_d,\ r_v`, meaning: "Debt Discount Rate and Derivative Discount Rate" },
      { tex: R`A \dots O`, meaning: "Product master column letters" },
    ],
  },
  stats: {
    formulas: [
      { label: "Mean And Std Dev", tex: R`\bar{X} = \frac{1}{N} \sum_{p=1}^{N} X^{(p)}, \qquad s = \sqrt{\frac{1}{N-1} \sum_{p=1}^{N} \left(X^{(p)} - \bar{X}\right)^{2}}` },
      { label: "Standard Error", tex: R`\text{SE}(\bar{X}) = s / \sqrt{N}` },
      { label: "Percentile", tex: R`Q(q) = X_{(\lfloor h \rfloor)} + (h - \lfloor h \rfloor)\left(X_{(\lceil h \rceil)} - X_{(\lfloor h \rfloor)}\right), \quad h = (N - 1)\,q` },
      { label: "Mean Fixing Method", tex: R`O^{\text{mean fixing}} = O\left(\bar{D}\right), \qquad \bar{D} = \frac{1}{N} \sum_{p} D^{(p)}` },
      { label: "Jensen Gap", tex: R`\bar{O} - O\left(\bar{D}\right) \ne 0 \text{ whenever the payoff is not linear in } D` },
    ],
    symbols: [
      { tex: R`X^{(p)}`, meaning: "The chosen parameter on path p: fixing, return, coupon or a value" },
      { tex: R`X_{(j)}`, meaning: "j-th smallest value, counted from 0, as Excel PERCENTILE.INC" },
      { tex: R`N`, meaning: "Number of paths in the path set" },
    ],
  },
};

function pctInput(value: string, onChange: (v: string) => void, label: string, bad: boolean) {
  return (
    <div className="param-input">
      <input aria-label={label} className={clsx("desk-input", bad && "border-red-400")} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="param-unit">%</span>
    </div>
  );
}

function rateOf(s: string): number | null {
  const n = Number(s);
  return s.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 1e10) / 1e12 : null;
}

function productFacts(p: Product): Fact[] {
  return [
    { label: "Product Code", value: p.productCode, kind: "text" },
    { label: "Underlying", value: UNDERLYING_LABEL[p.underlying], kind: "text" },
    { label: "Final Expiries", value: p.finalExpiries.map(formatDeskDate).join(", "), kind: "text" },
    { label: "Initial Level", value: p.initialLevel, kind: "num2" },
    { label: "Issue Price", value: p.issuePrice, kind: "rupee" },
    { label: "Payoff Formula", value: p.payoffFormula, kind: "text" },
    { label: "Debt Component", value: p.debtComponent, kind: "rupee" },
    { label: "Derivatives Component At Issue", value: p.issuePrice - p.debtComponent, kind: "rupee" },
    { label: "Maturity Date", value: p.maturityDate, kind: "date" },
  ];
}

export function ForwardtesterPage() {
  const toast = useToast();
  const { theme } = useTheme();
  const reduce = useReducedMotion();
  const [master, setMaster] = useState<MasterPayload | null>(null);
  const [underlying, setUnderlying] = useState<Underlying>("nifty");
  const [code, setCode] = useState<string | null>(null);
  const [valuationDate, setValuationDate] = useState(todayIst());
  const [debt, setDebt] = useState(pctText(DEFAULT_DEBT_RATE));
  const [deriv, setDeriv] = useState(pctText(DEFAULT_DERIV_RATE));
  const [levels, setLevels] = useState<{ nifty: IndexBar | null; sensex: IndexBar | null } | null>(null);
  const [result, setResult] = useState<ForwardTestPayload | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("table");
  const [path, setPath] = useState(1);
  const resultRef = useRef<HTMLDivElement>(null);
  const autoRun = useRef(false);

  const { summary, config, error: pathError } = usePathSet(underlying);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const c = q.get("code");
    if (c) {
      setCode(c);
      autoRun.current = q.get("run") !== "0";
    }
    const vd = q.get("vd");
    if (vd && isValidIso(vd)) setValuationDate(vd);
    if (q.get("dr")) setDebt(q.get("dr")!);
    if (q.get("vr")) setDeriv(q.get("vr")!);
    fetchMaster().then(setMaster).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    if (error) toast("error", "Request failed", error);
  }, [error, toast]);

  const product = useMemo(() => (master && code ? master.products.find((p) => p.productCode.toLowerCase() === code.toLowerCase()) ?? null : null), [master, code]);
  useEffect(() => {
    if (product && product.underlying !== underlying) setUnderlying(product.underlying);
  }, [product, underlying]);

  const window_ = useMemo(() => {
    if (!master) return null;
    let min = "9999-12-31";
    for (const p of master.products) if (p.finalExpiries[0]! < min) min = p.finalExpiries[0]!;
    return { min, max: todayIst() };
  }, [master]);

  const vdOk = isValidIso(valuationDate) && (!window_ || (valuationDate >= window_.min && valuationDate <= window_.max));
  useEffect(() => {
    setLevels(null);
    if (!vdOk) return;
    fetchAtDate(valuationDate).then((r) => setLevels({ nifty: r.nifty, sensex: r.sensex })).catch(() => undefined);
  }, [valuationDate, vdOk]);

  const debtRate = rateOf(debt);
  const derivRate = rateOf(deriv);
  const canRun = Boolean(product && config && config.underlying === product.underlying && vdOk && debtRate != null && derivRate != null && !running);

  const run = useCallback(async () => {
    if (!product || !config || config.underlying !== product.underlying || debtRate == null || derivRate == null || !vdOk) return;
    setRunning(true);
    setError(null);
    const t0 = performance.now();
    try {
      const payload = await fetchForwardTest(config, { productCode: product.productCode, valuationDate, debtRate, derivRate });
      setResult(payload);
      setPath(1);
      setTab("table");
      const s = payload.stats.value;
      toast("success", `Forward test ready  ${product.productCode}`, `${payload.pathSet.nPaths.toLocaleString("en-IN")} paths  Mean value ${formatRupee(s.mean)}  ${((performance.now() - t0) / 1000).toFixed(1)} s`);
      const q = new URLSearchParams({ code: product.productCode, vd: valuationDate, dr: debt, vr: deriv });
      window.history.replaceState(null, "", `/forwardtester?${q}`);
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Forward test failed");
    } finally {
      setRunning(false);
    }
  }, [product, config, debtRate, derivRate, vdOk, valuationDate, debt, deriv, toast]);

  useEffect(() => {
    if (autoRun.current && canRun) {
      autoRun.current = false;
      void run();
    }
  }, [canRun, run]);

  // A result belongs to its inputs and path set; changing either clears it.
  useEffect(() => {
    setResult((r) => (r && product && r.product.productCode === product.productCode && config && r.pathSet.asof === summary?.meta.asof && r.pathSet.nPaths === summary?.meta.nPaths && r.pathSet.mu === summary?.meta.mu && r.pathSet.sigma === summary?.meta.sigma ? r : null));
  }, [product, config, summary]);

  const previewValuation = product && vdOk && debtRate != null && derivRate != null ? valuationOf(product, { valuationDate, debtRate, derivRate }) : null;
  const tex = product ? payoffTex(product.payoffFormula) : null;
  const evaluate = useMemo(() => (product ? compilePayoff(product.payoffFormula).evaluate : null), [product]);

  const field = (label: string, input: React.ReactNode, err?: string | null) => (
    <div className="field-row" key={label}>
      <span className="field-row-label">{label}</span>
      <div className="min-w-0">
        {input}
        {err ? <p className="mt-1 font-ui text-[11px] text-red-700">{err}</p> : null}
      </div>
    </div>
  );

  return (
    <AppShell>
      {error ? <ErrorNote message={error} /> : null}

      <DeskCard kicker="Inputs" title="Run Forward Test" icon={ListChecks}>
        <div className="space-y-4" onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && canRun && run()}>
          <div className="field-stack">
            {field(
              "Underlying",
              <SelectBox
                label="Underlying"
                value={underlying}
                options={UNDERLYING_OPTIONS}
                onChange={(u) => {
                  setUnderlying(u);
                  if (product && product.underlying !== u) setCode(null);
                }}
              />,
            )}
            {field("Product", <ProductCombobox products={master ? master.products.filter((p) => p.underlying === underlying) : null} value={product?.productCode ?? null} onChange={setCode} />)}
            {field(
              "Valuation Date",
              <input
                type="date"
                aria-label="Valuation Date"
                className={clsx("desk-input", !vdOk && "border-red-400")}
                value={valuationDate}
                min={window_?.min}
                max={window_?.max}
                onChange={(e) => setValuationDate(e.target.value)}
              />,
              vdOk ? null : window_ ? `Between ${formatDeskDate(window_.min)} (oldest global expiry) and ${formatDeskDate(window_.max)}` : null,
            )}
            {field("Valuation Date Nifty", <div className="desk-input bg-transparent">{levels?.nifty ? `${formatNumber(levels.nifty.close)}  close of ${formatDeskDate(levels.nifty.date)}` : "-"}</div>)}
            {field("Valuation Date Sensex", <div className="desk-input bg-transparent">{levels?.sensex ? `${formatNumber(levels.sensex.close)}  close of ${formatDeskDate(levels.sensex.date)}` : "-"}</div>)}
            {field("Debt Discount Rate", pctInput(debt, setDebt, "Debt Discount Rate", debtRate == null), debtRate == null ? "Between 0% and 100%" : null)}
            {field("Derivative Discount Rate", pctInput(deriv, setDeriv, "Derivative Discount Rate", derivRate == null), derivRate == null ? "Between 0% and 100%" : null)}
          </div>
          <div className="note-band">
            <Settings2 className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
            {summary ? (
              <span>
                Runs on {summary.meta.nPaths.toLocaleString("en-IN")} {UNDERLYING_LABEL[underlying]} paths from {formatDeskDate(summary.meta.asof)} at {formatNumber(summary.meta.spot0)} to the last global expiry {formatDeskDate(summary.meta.endDate)},{" "}
                {summary.meta.mode === "historical" ? `μ and σ from ${formatDeskDate(summary.meta.windowStart)}` : "custom μ and σ"}.{" "}
                <Link href="/intel" className="font-bold text-maroon underline decoration-gold underline-offset-2 dark:text-gold">
                  Change on Intel
                </Link>
              </span>
            ) : pathError ? (
              <span className="text-red-700">{pathError}</span>
            ) : (
              <span>Simulating {UNDERLYING_LABEL[underlying]} paths</span>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="btn-ghost justify-center"
              onClick={() => {
                setValuationDate(todayIst());
                setDebt(pctText(DEFAULT_DEBT_RATE));
                setDeriv(pctText(DEFAULT_DERIV_RATE));
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              Reset To Defaults
            </button>
            <button type="button" className="btn-primary justify-center" disabled={!canRun} onClick={run}>
              {running ? <span className="spinner" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
              {running ? "Running Forward Test" : "Run Forward Test"}
            </button>
          </div>
        </div>
      </DeskCard>

      {product ? (
        <DeskCard kicker="Selected product" title={product.productCode} icon={BookOpen}>
          <div className="space-y-4">
            <div className="kpi-grid">
              <KpiCard label="Initial Level" value={formatNumber(product.initialLevel)} note={UNDERLYING_LABEL[product.underlying]} />
              <KpiCard label="Issue Price" value={formatRupee(product.issuePrice)} />
              <KpiCard label="Debt Component" value={formatRupee(product.debtComponent)} note={`Derivatives at issue ${formatRupee(product.issuePrice - product.debtComponent)}`} />
              <KpiCard label="Final Expiries" value={formatNumber(product.finalExpiries.length, 0)} note={`${formatDeskDate(product.finalExpiries[0])} to ${formatDeskDate(product.finalExpiries.at(-1))}`} />
              <KpiCard label="Maturity Date" value={formatDeskDate(product.maturityDate)} note={previewValuation ? (previewValuation.matured ? "Matured, residual floored to 0" : `${previewValuation.residualDays} days residual`) : undefined} />
            </div>
            <div>
              <p className="desk-card-kicker mb-2">Payoff Formula, Z is the Underlying Return</p>
              <div className="payoff-tex">{tex ? <Tex block>{R`G(Z) = ${tex}`}</Tex> : <code>{product.payoffFormula}</code>}</div>
            </div>
            {evaluate ? (
              <PayoffChart
                evaluate={evaluate}
                returns={result ? result.metrics.ret : []}
                marker={result ? { ret: result.metrics.ret[path - 1]!, coupon: result.metrics.coupon[path - 1]!, label: `Path ${path.toLocaleString("en-IN")}` } : null}
                dark={theme === "dark"}
              />
            ) : null}
          </div>
        </DeskCard>
      ) : code && !master ? (
        <Loading label="Loading product" />
      ) : null}

      {result ? (
        <div ref={resultRef} className="scroll-mt-48 space-y-5">
          <ResultHeader result={result} tab={tab} setTab={setTab} path={path} setPath={setPath} />
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={tab}
              initial={reduce ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              {tab === "table" ? <PathTableTab result={result} path={path} setPath={setPath} dark={theme === "dark"} /> : null}
              {tab === "cards" ? <PathCardsTab result={result} path={path} /> : null}
              {tab === "stats" ? <StatsTab result={result} path={path} dark={theme === "dark"} /> : null}
            </motion.div>
          </AnimatePresence>
        </div>
      ) : null}
    </AppShell>
  );
}

// ---------------- helpers over a result ----------------

function ledgerRow(r: ForwardTestPayload, p: number): LedgerRow {
  const i = p - 1;
  return {
    path: p,
    fixing: r.metrics.fixing[i]!,
    ret: r.metrics.ret[i]!,
    coupon: r.metrics.coupon[i]!,
    finalValue: r.metrics.finalValue[i]!,
    derivative: r.metrics.derivative[i]!,
    debtDisc: r.valuation.debtDisc,
    derivDisc: r.metrics.derivDisc[i]!,
    value: r.metrics.value[i]!,
  };
}

function observationRows(r: ForwardTestPayload, p: number): ObservationRow[] {
  const k = r.observations.length;
  let sum = 0;
  return r.observations.map((o, j) => {
    const level = r.levels[(p - 1) * k + j]!;
    sum += level;
    return { n: j + 1, date: o.date, session: o.session, historical: o.historical, level, running: sum / (j + 1) };
  });
}

function nearestPath(values: number[], target: number): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) if (Math.abs(values[i]! - target) < Math.abs(values[best]! - target)) best = i;
  return best + 1;
}

function subtitleOf(r: ForwardTestPayload): string {
  const v = r.valuation;
  return `${r.product.productCode}  Valuation ${formatDeskDate(v.valuationDate)}  Debt ${formatPercent(v.debtRate)}  Derivative ${formatPercent(v.derivRate)}  ${r.pathSet.nPaths.toLocaleString("en-IN")} paths from ${formatDeskDate(r.pathSet.asof)}`;
}

function inputFacts(r: ForwardTestPayload): Fact[] {
  const v = r.valuation;
  const s = r.pathSet;
  return [
    ...productFacts(r.product),
    { label: "Valuation Date", value: v.valuationDate, kind: "date" },
    { label: "Valuation Date Nifty", value: v.nifty ? `${formatNumber(v.nifty.close)} (${formatDeskDate(v.nifty.date)})` : "-", kind: "text" },
    { label: "Valuation Date Sensex", value: v.sensex ? `${formatNumber(v.sensex.close)} (${formatDeskDate(v.sensex.date)})` : "-", kind: "text" },
    { label: "Debt Discount Rate", value: v.debtRate, kind: "pct" },
    { label: "Derivative Discount Rate", value: v.derivRate, kind: "pct" },
    { label: "Residual Time (Days)", value: v.residualDays, kind: "int" },
    { label: "Debt Disc Value", value: v.debtDisc, kind: "rupee" },
    { label: "Paths", value: s.nPaths, kind: "int" },
    { label: "As-of And Spot", value: `${formatDeskDate(s.asof)} at ${formatNumber(s.spot0)}`, kind: "text" },
    { label: "GBM Mode", value: s.mode === "historical" ? `Historical ${formatDeskDate(s.windowStart)} to ${formatDeskDate(s.windowEnd)}` : "Custom", kind: "text" },
    { label: "Daily μ", value: s.mu, kind: "pct4" },
    { label: "Daily σ", value: s.sigma, kind: "pct4" },
    { label: "Probability Coupon Above Zero", value: r.probabilities.couponPositive, kind: "pct" },
    { label: "Probability Of Capital Loss", value: r.probabilities.capitalLoss, kind: "pct" },
    { label: "Mean Fixing Method Curr Prd Value/deb", value: r.meanFixing.value, kind: "rupee" },
  ];
}

function sheetsFor(r: ForwardTestPayload, p: number): AnySheet[] {
  const sub = subtitleOf(r);
  const statRows: StatRow[] = STAT_NAMES.map((s) => ({ stat: s.key, label: s.label, stats: r.stats }));
  const k = r.observations.length;
  const levelCols: Column<number>[] = [
    { key: "path", label: "Path", kind: "int", value: (pp) => pp, pinned: true },
    ...r.observations.map((o, j) => ({ key: o.date, label: `${formatDeskDate(o.date)}${o.historical ? " (History)" : ""}`, kind: "num2" as const, value: (pp: number) => r.levels[(pp - 1) * k + j] })),
    { key: "fixing", label: "Final Fixing Level", kind: "num2", value: (pp) => r.metrics.fixing[pp - 1] },
  ];
  const paths = Array.from({ length: r.pathSet.nPaths }, (_, i) => i + 1);
  return [
    { name: "Summary", title: "Forward Test Summary", subtitle: sub, facts: inputFacts(r), columns: STAT_COLUMNS, rows: statRows },
    {
      name: `Path ${p}`,
      title: `Path ${p} Observations`,
      subtitle: sub,
      facts: METRICS.map((m) => ({ label: m.label, value: r.metrics[m.key][p - 1], kind: m.kind })),
      columns: OBSERVATION_COLUMNS,
      rows: observationRows(r, p),
    },
    { name: "Path Ledger", title: "Valuation Row For Every Path", subtitle: sub, columns: LEDGER_COLUMNS, rows: paths.map((pp) => ledgerRow(r, pp)) },
    { name: "Observation Levels", title: "Index Level On Every Final Expiry, Every Path", subtitle: sub, columns: levelCols, rows: paths },
  ];
}

function ResultHeader({ result, tab, setTab, path, setPath }: { result: ForwardTestPayload; tab: TabId; setTab: (t: TabId) => void; path: number; setPath: (p: number) => void }) {
  const s = result.stats;
  const pr = result.probabilities;
  const marks = useMemo(
    () => [
      { label: "Lowest Value", path: s.value.minPath },
      { label: "Median Value", path: nearestPath(result.metrics.value, s.value.median) },
      { label: "Highest Value", path: s.value.maxPath },
    ],
    [result, s.value],
  );
  return (
    <DeskCard
      kicker={`Forward test on ${result.pathSet.nPaths.toLocaleString("en-IN")} paths`}
      title={result.product.productCode}
      icon={Calculator}
      actions={<DownloadButton fileName={`SP-Forwardtester-${result.product.productCode}`} label="Download Full Forward Test" sheets={() => sheetsFor(result, path)} />}
    >
      <div className="kpi-grid">
        <KpiCard label="Mean Curr Prd Value/deb" value={formatRupee(s.value.mean)} note={`Median ${formatRupee(s.value.median)}`} />
        <KpiCard label="Mean Final Value" value={formatRupee(s.finalValue.mean)} note={`5% to 95%: ${formatRupee(s.finalValue.p5)} to ${formatRupee(s.finalValue.p95)}`} />
        <KpiCard label="Mean Coupon" value={formatPercent(s.coupon.mean)} note={`Max coupon on ${formatPercent(pr.maxCoupon)} of paths`} />
        <KpiCard label="Coupon Above Zero" value={formatPercent(pr.couponPositive)} note={`Zero ${formatPercent(pr.couponZero)}  Loss ${formatPercent(pr.capitalLoss)}`} />
        <KpiCard label="Mean Underlying Return" value={formatPercent(s.ret.mean)} note={`Index up on ${formatPercent(pr.indexUp)} of paths`} />
        <KpiCard label="Mean Fixing Method Value" value={formatRupee(result.meanFixing.value)} note={`On the mean fixing ${formatNumber(result.meanFixing.fixing)}`} />
      </div>
      {result.valuation.matured ? <p className="mt-3 font-ui text-xs text-muted">Matured on {formatDeskDate(result.product.maturityDate)}: Residual Time floors at 0, so the value is the Final Value.</p> : null}
      <div className="mt-4 toolbar-row">
        <span className="toolbar-label">Selected Path</span>
        <PathPicker value={path} max={result.pathSet.nPaths} onChange={setPath} marks={marks} />
      </div>
      <div className="mt-4 tab-track" role="tablist">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={clsx("tab-btn", tab === t.id && "tab-btn--active")} onClick={() => setTab(t.id)}>
              <Icon className="h-4 w-4" aria-hidden />
              {t.label}
            </button>
          );
        })}
      </div>
    </DeskCard>
  );
}

function PathTableTab({ result, path, setPath, dark }: { result: ForwardTestPayload; path: number; setPath: (p: number) => void; dark: boolean }) {
  const rows = useMemo(() => observationRows(result, path), [result, path]);
  const ledger = useMemo(() => Array.from({ length: result.pathSet.nPaths }, (_, i) => ledgerRow(result, i + 1)), [result]);
  const [full, setFull] = useState<{ dates: string[]; values: number[] } | null>(null);
  const { summary, config } = usePathSet(result.product.underlying);
  useEffect(() => {
    setFull(null);
    if (!config || config.asof !== result.pathSet.asof) return;
    let live = true;
    fetchFullPath(config, path)
      .then((fp) => live && setFull({ dates: fp.dates, values: fp.values }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [config, path, result.pathSet.asof]);
  const row = ledgerRow(result, path);
  const sub = subtitleOf(result);
  return (
    <div className="space-y-5">
      <DeskCard
        kicker={`Path ${path.toLocaleString("en-IN")}`}
        title="Final Expiries And Levels"
        icon={Table2}
        actions={<DownloadButton fileName={`SP-Forwardtester-${result.product.productCode}-Path-${path}`} sheets={() => [sheetsFor(result, path)[1]!]} />}
      >
        <div className="space-y-4">
          <MethodDropdown formulas={METHOD.table.formulas} symbols={METHOD.table.symbols} />
          <DataTable columns={OBSERVATION_COLUMNS} rows={rows} rowKey={(r) => r.date} rowClassName={(r) => (r.historical ? "row--hist" : "row--sim")} sortable={false} maxHeight="22rem" />
          <div className="kpi-grid">
            <KpiCard label="Final Fixing Level" value={formatNumber(row.fixing)} note={`Average of ${rows.length} levels, last observation ${formatDeskDate(rows.at(-1)?.date)}`} />
            <KpiCard label="Underlying Return" value={formatPercent(row.ret)} />
            <KpiCard label="Coupon" value={formatPercent(row.coupon)} />
            <KpiCard label="Final Value" value={formatRupee(row.finalValue)} />
            <KpiCard label="Curr Prd Value/deb" value={formatRupee(row.value)} />
          </div>
          {summary && summary.meta.asof === result.pathSet.asof && summary.meta.mu === result.pathSet.mu && summary.meta.sigma === result.pathSet.sigma && summary.meta.nPaths === result.pathSet.nPaths ? (
            <FanChart
              history={summary.history}
              bands={summary.bands}
              path={full ? { label: `Path ${path.toLocaleString("en-IN")}`, ...full } : null}
              markers={rows.map((r) => ({ date: r.date, label: formatDeskDate(r.date), historical: r.historical, value: r.level }))}
              dark={dark}
              unit={UNDERLYING_LABEL[result.product.underlying]}
            />
          ) : null}
        </div>
      </DeskCard>
      <DeskCard
        kicker="Click a row to select the path"
        title="Path Ledger"
        icon={ListChecks}
        actions={<DownloadButton fileName={`SP-Forwardtester-${result.product.productCode}-Path-Ledger`} sheets={() => [{ name: "Path Ledger", title: "Valuation Row For Every Path", subtitle: sub, columns: LEDGER_COLUMNS, rows: ledger }]} />}
      >
        <DataTable columns={LEDGER_COLUMNS} rows={ledger} rowKey={(r) => String(r.path)} selectedKey={String(path)} onRowClick={(r) => setPath(r.path)} maxHeight="min(60vh, 34rem)" />
      </DeskCard>
    </div>
  );
}

function Card({ col, label, value, tex, sub, note }: { col: string; label: string; value: string; tex?: string; sub?: string; note?: string }) {
  return (
    <div className="formula-card">
      <p className="formula-card-label">
        <span className="formula-card-col">{col}</span>
        {label}
      </p>
      <p className="formula-card-value">{value}</p>
      {tex ? (
        <div className="formula-card-tex">
          <Tex block>{tex}</Tex>
        </div>
      ) : null}
      {sub ? (
        <div className="formula-card-sub">
          <Tex block>{sub}</Tex>
        </div>
      ) : null}
      {note ? <p className="formula-card-note">{note}</p> : null}
    </div>
  );
}

function PathCardsTab({ result, path }: { result: ForwardTestPayload; path: number }) {
  const p = result.product;
  const v = result.valuation;
  const r = ledgerRow(result, path);
  const obs = observationRows(result, path);
  const k = obs.length;
  const payoff = payoffTex(p.payoffFormula, "F");
  const levelsSum = obs.map((o) => num(o.level)).join(" + ");
  return (
    <DeskCard kicker={`Product master columns for path ${path.toLocaleString("en-IN")}`} title="Path Cards" icon={LayoutGrid} actions={<DownloadButton fileName={`SP-Forwardtester-${p.productCode}-Path-${path}`} sheets={() => [sheetsFor(result, path)[1]!]} />}>
      <div className="space-y-4">
        <MethodDropdown formulas={METHOD.cards.formulas} symbols={METHOD.cards.symbols} />
        <div className="formula-grid">
          <Card col="A" label="Product Code" value={p.productCode} note={`${UNDERLYING_LABEL[p.underlying]} product`} />
          <Card col="B" label="Final Expiries" value={`${k} dates`} note={obs.map((o) => `${formatDeskDate(o.date)} ${o.historical ? "history" : "simulated"}`).join(",  ")} />
          <Card col="C" label="Initial Level" value={formatNumber(p.initialLevel)} />
          <Card col="D" label="Final Fixing Level" value={formatNumber(r.fixing)} tex={R`D = \frac{1}{${k}} \sum_{i=1}^{${k}} S_{t_i}`} sub={k <= 7 ? R`= \frac{${levelsSum}}{${k}}` : undefined} note={`Last observation ${formatDeskDate(obs.at(-1)?.date)} at ${formatNumber(obs.at(-1)?.level)}`} />
          <Card col="E" label="Issue Price" value={formatRupee(p.issuePrice)} note="FV × Upcapture" />
          <Card col="F" label="Underlying Return" value={formatPercent(r.ret, 4)} tex={R`F = \frac{D}{C} - 1`} sub={R`= \frac{${num(r.fixing)}}{${num(p.initialLevel)}} - 1 = ${pct(r.ret)}`} />
          <Card col="G" label="Coupon" value={formatPercent(r.coupon, 4)} tex={payoff ? R`G = ${payoff}` : undefined} sub={R`F = ${pct(r.ret)} \Rightarrow G = ${pct(r.coupon)}`} />
          <Card col="H" label="Final Value" value={formatRupee(r.finalValue)} tex={R`H = E\,(1 + G)`} sub={R`= ${rup(p.issuePrice)} \times (1 + ${pct(r.coupon)})`} />
          <Card col="I" label="Maturity Date" value={formatDeskDate(p.maturityDate)} />
          <Card col="J" label="Debt Component" value={formatRupee(p.debtComponent)} note="From the product master; the default equals the Issue Price" />
          <Card col="K" label="Derivative Component" value={formatRupee(r.derivative)} tex={R`K = H - J`} sub={R`= ${rup(r.finalValue)} - ${rup(p.debtComponent)}`} />
          <Card col="L" label="Residual Time" value={`${v.residualDays.toLocaleString("en-IN")} days`} tex={R`L = \max\left(0,\ I - V\right)`} sub={R`= \max\left(0,\ ${v.rawResidualDays}\right)`} note={`Valuation Date ${formatDeskDate(v.valuationDate)}${v.matured ? ", matured" : ""}`} />
          <Card col="M" label="Debt Disc Value" value={formatRupee(v.debtDisc)} tex={R`M = \frac{J}{(1 + r_d)^{L/365}}`} sub={R`= \frac{${rup(p.debtComponent)}}{(1 + ${pct(v.debtRate, 2)})^{${v.residualDays}/365}}`} />
          <Card col="N" label="Deriv Disc Value" value={formatRupee(r.derivDisc)} tex={R`N = \frac{K}{(1 + r_v)^{L/365}}`} sub={R`= \frac{${rup(r.derivative)}}{(1 + ${pct(v.derivRate, 2)})^{${v.residualDays}/365}}`} />
          <Card col="O" label="Curr Prd Value/deb" value={formatRupee(r.value)} tex={R`O = M + N`} sub={R`= ${rup(v.debtDisc)} + ${rup(r.derivDisc)}`} />
        </div>
      </div>
    </DeskCard>
  );
}

const PARAM_OPTIONS = METRICS.map((m) => ({ value: m.key, label: m.label }));

function StatsTab({ result, path, dark }: { result: ForwardTestPayload; path: number; dark: boolean }) {
  const [metric, setMetric] = useState<MetricKey>("value");
  const meta = METRICS.find((m) => m.key === metric)!;
  const d = result.stats[metric];
  const statRows: StatRow[] = useMemo(() => STAT_NAMES.map((s) => ({ stat: s.key, label: s.label, stats: result.stats })), [result]);
  const fmt = (v: number) => formatCell(meta.kind === "pct" ? "pct4" : meta.kind, v);
  const evaluate = useMemo(() => compilePayoff(result.product.payoffFormula).evaluate, [result.product.payoffFormula]);
  const values = result.metrics[metric];
  const b2 = result.meanFixing[metric];
  return (
    <DeskCard
      kicker={`Over all ${result.pathSet.nPaths.toLocaleString("en-IN")} paths`}
      title="Statistics"
      icon={BarChart3}
      actions={<DownloadButton fileName={`SP-Forwardtester-${result.product.productCode}-Statistics`} sheets={() => [sheetsFor(result, path)[0]!]} />}
    >
      <div className="space-y-4">
        <MethodDropdown formulas={METHOD.stats.formulas} symbols={METHOD.stats.symbols} />
        <div className="toolbar-row">
          <span className="toolbar-label">Parameter</span>
          <div className="w-64">
            <SelectBox label="Parameter" value={metric} options={PARAM_OPTIONS} onChange={setMetric} />
          </div>
        </div>
        <div className="kpi-grid">
          <KpiCard label="Mean" value={fmt(d.mean)} note={`Standard error ${fmt(d.stderr)}`} />
          <KpiCard label="Median" value={fmt(d.median)} />
          <KpiCard label="Min" value={fmt(d.min)} note={`Path ${d.minPath.toLocaleString("en-IN")}`} />
          <KpiCard label="Max" value={fmt(d.max)} note={`Path ${d.maxPath.toLocaleString("en-IN")}`} />
          <KpiCard label="Std Dev" value={fmt(d.stdev)} note={`5% to 95%: ${fmt(d.p5)} to ${fmt(d.p95)}`} />
          <KpiCard label="Mean Fixing Method" value={fmt(b2)} note="Valued once on the mean Final Fixing Level" />
        </div>
        <div className="chart-grid">
          <HistogramChart
            values={values}
            kind={meta.kind}
            title={`${meta.label} Across Paths`}
            refs={[
              { label: "Mean", value: d.mean },
              { label: "Median", value: d.median },
            ]}
            dark={dark}
          />
          <PayoffChart evaluate={evaluate} returns={result.metrics.ret} marker={{ ret: result.metrics.ret[path - 1]!, coupon: result.metrics.coupon[path - 1]!, label: `Path ${path.toLocaleString("en-IN")}` }} dark={dark} height={318} />
        </div>
        <div>
          <p className="desk-card-kicker mb-2">Every Parameter</p>
          <DataTable columns={STAT_COLUMNS} rows={statRows} rowKey={(r) => r.stat} sortable={false} maxHeight="26rem" />
        </div>
      </div>
    </DeskCard>
  );
}
