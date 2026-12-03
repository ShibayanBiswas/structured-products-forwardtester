"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Database, Route } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { DeskCard, ErrorNote, KpiCard, Loading } from "@/components/ui";
import { fetchMarketMeta } from "@/lib/client-api";
import { formatDeskDate, formatNumber } from "@/lib/format";
import type { MarketMeta } from "@/lib/types";

export function HomePage() {
  const [nifty, setNifty] = useState<MarketMeta | null>(null);
  const [sensex, setSensex] = useState<MarketMeta | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetchMarketMeta("nifty"), fetchMarketMeta("sensex")])
      .then(([n, s]) => {
        setNifty(n);
        setSensex(s);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  return (
    <AppShell>
      {error ? <ErrorNote message={error} /> : null}

      <section className="page-hero fade-up">
        <p className="desk-card-kicker">Anand Rathi Wealth</p>
        <h2 className="page-hero-title">Structured Products Forwardtester</h2>
        <p className="page-hero-sub">
          Simulate Forward Nifty And Sensex Paths From Live Spot Levels. Average Return And Volatility
          Refresh From Market History After Each Settled Session.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/forwardtester" className="btn-primary inline-flex items-center gap-2">
            <Route className="h-4 w-4" />
            Open Forwardtester
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link href="/intel" className="btn-ghost inline-flex items-center gap-2">
            <Database className="h-4 w-4" />
            Market Intel
          </Link>
        </div>
      </section>

      <DeskCard kicker="Live Market" title="Index Snapshot">
        <div className="kpi-grid">
          <KpiCard
            label="Nifty Spot"
            value={nifty ? formatNumber(nifty.spot0, 2) : "—"}
            note={nifty ? `As Of ${formatDeskDate(nifty.lastDate)}` : undefined}
          />
          <KpiCard
            label="Sensex Spot"
            value={sensex ? formatNumber(sensex.spot0, 2) : "—"}
            note={sensex ? `As Of ${formatDeskDate(sensex.lastDate)}` : undefined}
          />
          <KpiCard
            label="Nifty History"
            value={nifty ? formatNumber(nifty.nCloses, 0) : "—"}
            note="Sessions Since 2001"
          />
          <KpiCard
            label="Sensex History"
            value={sensex ? formatNumber(sensex.nCloses, 0) : "—"}
            note="Sessions Since 2001"
          />
          <KpiCard label="Path Counts" value="5,000 Or 10,000" />
          <KpiCard label="Default Tenor" value="1,940" note="Calendar Days" />
        </div>
        {!nifty || !sensex ? <Loading label="Loading Market Tips" /> : null}
      </DeskCard>
    </AppShell>
  );
}
