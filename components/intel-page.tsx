"use client";

import { useEffect, useState } from "react";
import { Database } from "lucide-react";
import { clsx } from "clsx";

import { AppShell } from "@/components/app-shell";
import { DeskCard, ErrorNote, Loading } from "@/components/ui";
import { fetchMarketMeta } from "@/lib/client-api";
import { formatDeskDate, formatNumber } from "@/lib/format";
import type { IndexKind, MarketMeta } from "@/lib/types";

export function IntelPage() {
  const [index, setIndex] = useState<IndexKind>("nifty");
  const [meta, setMeta] = useState<MarketMeta | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMeta(null);
    fetchMarketMeta(index)
      .then(setMeta)
      .catch((e: Error) => setError(e.message));
  }, [index]);

  return (
    <AppShell>
      {error ? <ErrorNote message={error} /> : null}

      <section className="page-hero fade-up">
        <p className="desk-card-kicker">Market data</p>
        <h2 className="page-hero-title">Index History</h2>
        <p className="page-hero-sub">
          Settled close history used for live spot and for estimating average return and volatility.
        </p>
      </section>

      <DeskCard
        kicker="Coverage"
        title={index === "sensex" ? "Sensex" : "Nifty"}
        icon={Database}
        actions={
          <div className="inline-flex gap-1 rounded-xl border border-[color:var(--ar-border)] bg-[color:var(--ar-panel)] p-1 font-ui text-xs">
            {(["nifty", "sensex"] as const).map((k) => (
              <button
                key={k}
                type="button"
                className={clsx(
                  "rounded-lg px-3 py-1.5 transition",
                  index === k
                    ? "bg-[color:var(--ar-maroon)] text-white dark:bg-gold dark:text-ink"
                    : "text-muted hover:text-ink",
                )}
                onClick={() => setIndex(k)}
              >
                {k === "sensex" ? "Sensex" : "Nifty"}
              </button>
            ))}
          </div>
        }
      >
        {meta ? (
          <table className="desk-table">
            <tbody>
              <tr>
                <td>Index</td>
                <td>{meta.index === "sensex" ? "Sensex" : "Nifty"}</td>
              </tr>
              <tr>
                <td>First close</td>
                <td>{formatDeskDate(meta.firstDate)}</td>
              </tr>
              <tr>
                <td>Last close</td>
                <td>{formatDeskDate(meta.lastDate)}</td>
              </tr>
              <tr>
                <td>Current spot</td>
                <td className="tabular-nums">{formatNumber(meta.spot0, 2)}</td>
              </tr>
              <tr>
                <td>Sessions</td>
                <td className="tabular-nums">{formatNumber(meta.nCloses, 0)}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <Loading label="Loading index data" />
        )}
      </DeskCard>
    </AppShell>
  );
}
