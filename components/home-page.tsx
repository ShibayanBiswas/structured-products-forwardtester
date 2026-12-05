"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, CalendarClock, Settings2 } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { FanChart } from "@/components/charts";
import { PathPicker, SelectBox } from "@/components/controls";
import { DataTable } from "@/components/data-table";
import { useTheme } from "@/components/theme-provider";
import { useToast } from "@/components/toast";
import { DeskCard, DownloadButton, ErrorNote, KpiCard, Loading } from "@/components/ui";
import { fetchFullPath, fetchHealth, fetchMaster, fetchSlice, type Health, type MasterPayload } from "@/lib/client-api";
import { EXPIRY_PRICE_COLUMNS, EXPIRY_PRICE_EXPORT_COLUMNS, PRODUCT_COLUMNS, type ExpiryPriceRow } from "@/lib/columns";
import { formatDeskDate } from "@/lib/dates";
import { formatNumber, formatPercent } from "@/lib/format";
import { usePathSet } from "@/lib/path-store";
import { UNDERLYING_LABEL, type Underlying } from "@/lib/types";

const UNDERLYING_OPTIONS = [
  { value: "nifty" as const, label: "Nifty" },
  { value: "sensex" as const, label: "Sensex" },
];

export function HomePage() {
  const router = useRouter();
  const toast = useToast();
  const { theme } = useTheme();
  const [health, setHealth] = useState<Health | null>(null);
  const [master, setMaster] = useState<MasterPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [masterU, setMasterU] = useState<Underlying>("nifty");
  const [expiryU, setExpiryU] = useState<Underlying>("nifty");
  const [path, setPath] = useState(1);

  useEffect(() => {
    fetchHealth().then(setHealth).catch((e: Error) => setError(e.message));
    fetchMaster().then(setMaster).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    if (error) toast("error", "Request failed", error);
  }, [error, toast]);

  const products = useMemo(() => (master ? master.products.filter((p) => p.underlying === masterU) : []), [master, masterU]);

  const { summary, config, error: pathError, loading } = usePathSet(expiryU);
  const [prices, setPrices] = useState<ExpiryPriceRow[] | null>(null);
  const [fullPath, setFullPath] = useState<{ dates: string[]; values: number[] } | null>(null);

  useEffect(() => {
    if (summary && path > summary.meta.nPaths) setPath(summary.meta.nPaths);
  }, [summary, path]);

  useEffect(() => {
    setPrices(null);
    setFullPath(null);
    if (!config || !summary || path > summary.meta.nPaths) return;
    let live = true;
    Promise.all([fetchSlice(config, { mode: "expiries", pathFrom: path, pathTo: path }), fetchFullPath(config, path)])
      .then(([sl, fp]) => {
        if (!live) return;
        setPrices(
          sl.columns.map((c, i) => ({
            date: c.date,
            session: c.session,
            historical: c.historical,
            price: Number.isFinite(sl.values[i]) ? sl.values[i]! : null,
            products: summary.expiries[i]?.products ?? 0,
          })),
        );
        setFullPath({ dates: fp.dates, values: fp.values });
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [config, summary, path]);

  const hist = prices?.filter((p) => p.historical).length ?? 0;
  const sim = prices ? prices.length - hist : 0;
  const meta = summary?.meta;

  return (
    <AppShell>
      {error ? <ErrorNote message={error} /> : null}

      <div className="kpi-grid">
        <KpiCard label="Products" value={health ? formatNumber(health.counts.products, 0) : "-"} note={health ? (health.source === "mongodb" ? `Uploaded master ${health.version}` : "Bundled product master") : undefined} />
        <KpiCard label="Nifty Products" value={health ? formatNumber(health.counts.nifty, 0) : "-"} />
        <KpiCard label="Sensex Products" value={health ? formatNumber(health.counts.sensex, 0) : "-"} />
        <KpiCard label="Nifty Close" value={health ? formatNumber(health.market.nifty.spot) : "-"} note={health ? formatDeskDate(health.market.nifty.lastDate) : undefined} />
        <KpiCard label="Sensex Close" value={health ? formatNumber(health.market.sensex.spot) : "-"} note={health ? formatDeskDate(health.market.sensex.lastDate) : undefined} />
      </div>

      <DeskCard
        kicker="Double click a product to forward test it"
        title="Product Master"
        icon={BookOpen}
        actions={
          <>
            <div className="w-36">
              <SelectBox label="Underlying" value={masterU} options={UNDERLYING_OPTIONS} onChange={setMasterU} />
            </div>
            <DownloadButton
              fileName={`SP-Forwardtester-Product-Master-${UNDERLYING_LABEL[masterU]}`}
              disabled={!master}
              sheets={() => [
                {
                  name: `${UNDERLYING_LABEL[masterU]} Products`,
                  title: `${UNDERLYING_LABEL[masterU]} Product Master`,
                  subtitle: `${products.length} products. Derivatives Component = Issue Price − Debt Component. Payoff Formula in Excel syntax, Z = Underlying Return.`,
                  columns: PRODUCT_COLUMNS,
                  rows: products,
                },
              ]}
            />
          </>
        }
      >
        {master ? (
          <DataTable
            columns={PRODUCT_COLUMNS}
            rows={products}
            rowKey={(r) => r.productCode}
            onRowDoubleClick={(r) => router.push(`/forwardtester?code=${encodeURIComponent(r.productCode)}`)}
            searchable
            searchPlaceholder="Search Product Code, Final Expiries or Payoff Formula"
            maxHeight="min(56vh, 34rem)"
          />
        ) : (
          <Loading label="Loading product master" />
        )}
      </DeskCard>

      <DeskCard
        kicker="Every unique Final Expiries date; history from Yahoo, later dates from the chosen path"
        title="Global Expiry Dates"
        icon={CalendarClock}
        actions={
          <>
            <div className="w-36">
              <SelectBox label="Underlying" value={expiryU} options={UNDERLYING_OPTIONS} onChange={setExpiryU} />
            </div>
            {meta ? <PathPicker value={path} max={meta.nPaths} onChange={setPath} /> : null}
            <DownloadButton
              fileName={`SP-Forwardtester-Global-Expiries-${UNDERLYING_LABEL[expiryU]}-Path-${path}`}
              disabled={!prices || !meta}
              sheets={() => [
                {
                  name: `${UNDERLYING_LABEL[expiryU]} Path ${path}`,
                  title: `${UNDERLYING_LABEL[expiryU]} Global Expiry Dates, Path ${path}`,
                  subtitle: meta ? `${meta.nPaths.toLocaleString("en-IN")} paths from ${formatDeskDate(meta.asof)} at ${formatNumber(meta.spot0)}, daily μ ${formatPercent(meta.mu, 4)}, σ ${formatPercent(meta.sigma, 4)}` : "",
                  columns: EXPIRY_PRICE_EXPORT_COLUMNS,
                  rows: prices ?? [],
                },
              ]}
            />
          </>
        }
      >
        {pathError ? <ErrorNote message={pathError} /> : null}
        {meta ? (
          <div className="space-y-4">
            <div className="note-band">
              <Settings2 className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
              <span>
                {meta.nPaths.toLocaleString("en-IN")} {UNDERLYING_LABEL[expiryU]} paths to the last global expiry {formatDeskDate(meta.endDate)},{" "}
                {meta.mode === "historical" ? `μ and σ from ${formatDeskDate(meta.windowStart)} to ${formatDeskDate(meta.windowEnd)}` : "custom μ and σ"}, starting {formatDeskDate(meta.asof)} at {formatNumber(meta.spot0)}.
                {" "}
                <Link href="/intel" className="font-bold text-maroon underline decoration-gold underline-offset-2 dark:text-gold">
                  Change it on Intel
                </Link>
              </span>
            </div>
            <div className="kpi-grid">
              <KpiCard label="Expiry Dates" value={prices ? formatNumber(prices.length, 0) : "-"} />
              <KpiCard label="History" value={prices ? formatNumber(hist, 0) : "-"} note="On or before the as-of" />
              <KpiCard label="Simulated" value={prices ? formatNumber(sim, 0) : "-"} note={`Read from path ${path.toLocaleString("en-IN")}`} />
              <KpiCard label="Path Terminal" value={fullPath ? formatNumber(fullPath.values.at(-1)) : "-"} note={meta ? formatDeskDate(meta.lastSimDate) : undefined} />
            </div>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
              {prices ? (
                <DataTable
                  columns={EXPIRY_PRICE_COLUMNS}
                  rows={prices}
                  rowKey={(r) => r.date}
                  rowClassName={(r) => (r.historical ? "row--hist" : "row--sim")}
                  sortable={false}
                  maxHeight="min(60vh, 36rem)"
                />
              ) : (
                <Loading label="Reading the path" />
              )}
              {summary ? (
                <FanChart
                  history={summary.history}
                  bands={summary.bands}
                  path={fullPath ? { label: `Path ${path.toLocaleString("en-IN")}`, ...fullPath } : null}
                  markers={prices?.map((p) => ({ date: p.date, label: formatDeskDate(p.date), historical: p.historical, value: p.price }))}
                  dark={theme === "dark"}
                  unit={UNDERLYING_LABEL[expiryU]}
                />
              ) : null}
            </div>
          </div>
        ) : loading || !pathError ? (
          <Loading label={`Simulating ${UNDERLYING_LABEL[expiryU]} paths`} />
        ) : null}
      </DeskCard>
    </AppShell>
  );
}
