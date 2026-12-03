"use client";

import { useEffect, useState } from "react";
import { Database } from "lucide-react";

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
      <DeskCard
        kicker="Market DB"
        title="Index History"
        icon={Database}
        actions={
          <div className="inline-flex gap-1 rounded-xl border border-[color:var(--ar-border)] p-1 font-ui text-xs">
            {(["nifty", "sensex"] as const).map((k) => (
              <button
                key={k}
                type="button"
                className={
                  index === k
                    ? "rounded-lg bg-[color:var(--ar-maroon)] px-3 py-1.5 text-white dark:bg-gold dark:text-ink"
                    : "rounded-lg px-3 py-1.5 text-muted"
                }
                onClick={() => setIndex(k)}
              >
                {k.toUpperCase()}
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
                <td className="uppercase">{meta.index}</td>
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
                <td>Spot₀</td>
                <td className="tabular-nums">{formatNumber(meta.spot0, 2)}</td>
              </tr>
              <tr>
                <td>Sessions</td>
                <td className="tabular-nums">{formatNumber(meta.nCloses, 0)}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <Loading label="Loading index meta" />
        )}
      </DeskCard>
    </AppShell>
  );
}
