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

      <DeskCard kicker="Desk" title="Structured Products Forwardtester">
        <p className="max-w-3xl font-ui text-sm leading-relaxed text-muted">
          Monte Carlo GBM paths for Nifty and Sensex, with μ/σ estimated from history since 2001-01-01
          or entered manually. Same Anand Rathi desk UI language as the Structured Products Backtester;
          path math follows the Gift AIF Forwardtester.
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
      </DeskCard>

      <div className="kpi-grid">
        <KpiCard
          label="Nifty spot₀"
          value={nifty ? formatNumber(nifty.spot0, 2) : "—"}
          note={nifty ? `As of ${formatDeskDate(nifty.lastDate)}` : undefined}
        />
        <KpiCard
          label="Sensex spot₀"
          value={sensex ? formatNumber(sensex.spot0, 2) : "—"}
          note={sensex ? `As of ${formatDeskDate(sensex.lastDate)}` : undefined}
        />
        <KpiCard label="Nifty history" value={nifty ? formatNumber(nifty.nCloses, 0) : "—"} note="Sessions since 2001" />
        <KpiCard label="Sensex history" value={sensex ? formatNumber(sensex.nCloses, 0) : "—"} note="Sessions since 2001" />
        <KpiCard label="Path counts" value="5k / 10k" />
        <KpiCard label="Default tenor" value="1,940" note="Calendar days" />
      </div>

      {!nifty || !sensex ? <Loading label="Loading market tips" /> : null}
    </AppShell>
  );
}
