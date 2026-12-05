"use client";

/**
 * The active path set of each underlying, shared by every page. The desk sets it on the
 * Intel page; Home and the Forwardtester read it, so a new mode, window, μ, σ or
 * path count flows through every table and chart automatically. The configs persist in this
 * browser. The first summary pins the as-of for the session, so a mid session Yahoo update
 * never mixes two different path sets on one screen.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { fetchSummary, type PathSummary } from "@/lib/client-api";
import { defaultConfig } from "@/lib/engine/pathset";
import type { PathConfig, Underlying } from "@/lib/types";

const KEY = "rbi-ft-paths-v3";

type Configs = Record<Underlying, PathConfig>;

type Store = {
  configs: Configs;
  /** Config with the session as-of pinned, ready to send to the server. */
  effective: (u: Underlying) => PathConfig | null;
  summaries: Partial<Record<Underlying, PathSummary>>;
  errors: Partial<Record<Underlying, string>>;
  loading: Partial<Record<Underlying, boolean>>;
  ensure: (u: Underlying) => void;
  retry: (u: Underlying) => void;
  apply: (u: Underlying, config: PathConfig) => Promise<PathSummary>;
  reset: (u: Underlying) => Promise<PathSummary>;
};

const Ctx = createContext<Store | null>(null);

function load(): Configs {
  const base: Configs = { nifty: defaultConfig("nifty"), sensex: defaultConfig("sensex") };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Configs> | null;
    for (const u of ["nifty", "sensex"] as const) {
      const c = raw?.[u];
      if (c && typeof c === "object") base[u] = { ...base[u], ...c, underlying: u, asof: undefined };
    }
  } catch {
    /* private mode or bad JSON: defaults */
  }
  return base;
}

export function PathStoreProvider({ children }: { children: ReactNode }) {
  const [configs, setConfigs] = useState<Configs>(() => ({ nifty: defaultConfig("nifty"), sensex: defaultConfig("sensex") }));
  const [ready, setReady] = useState(false);
  const [summaries, setSummaries] = useState<Partial<Record<Underlying, PathSummary>>>({});
  const [errors, setErrors] = useState<Partial<Record<Underlying, string>>>({});
  const [loading, setLoading] = useState<Partial<Record<Underlying, boolean>>>({});
  const asofs = useRef<Partial<Record<Underlying, string>>>({});
  const configsRef = useRef(configs);
  configsRef.current = configs;
  const [wanted, setWanted] = useState<Underlying[]>([]);
  const inflight = useRef(new Set<Underlying>());

  useEffect(() => {
    setConfigs(load());
    setReady(true);
  }, []);

  const run = useCallback(async (u: Underlying, config: PathConfig): Promise<PathSummary> => {
    setLoading((l) => ({ ...l, [u]: true }));
    setErrors((e) => ({ ...e, [u]: undefined }));
    try {
      const s = await fetchSummary({ ...config, asof: asofs.current[u] });
      asofs.current[u] = s.meta.asof;
      if (configsRef.current[u] === config) setSummaries((m) => ({ ...m, [u]: s }));
      return s;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErrors((x) => ({ ...x, [u]: msg }));
      throw e;
    } finally {
      setLoading((l) => ({ ...l, [u]: false }));
    }
  }, []);

  const ensure = useCallback((u: Underlying) => setWanted((w) => (w.includes(u) ? w : [...w, u])), []);
  const retry = useCallback((u: Underlying) => setErrors((e) => ({ ...e, [u]: undefined })), []);

  // Fetch the summary of every underlying a page asked for, once the saved configs are loaded.
  useEffect(() => {
    if (!ready) return;
    for (const u of wanted) {
      if (summaries[u] || errors[u] || inflight.current.has(u)) continue;
      inflight.current.add(u);
      void run(u, configsRef.current[u])
        .catch(() => undefined)
        .finally(() => inflight.current.delete(u));
    }
  }, [ready, wanted, summaries, errors, run]);

  const apply = useCallback(
    async (u: Underlying, config: PathConfig) => {
      const next = { ...config, underlying: u, asof: undefined };
      const all = { ...configsRef.current, [u]: next };
      configsRef.current = all;
      setConfigs(all);
      setSummaries((m) => ({ ...m, [u]: undefined }));
      try {
        localStorage.setItem(KEY, JSON.stringify(all));
      } catch {
        /* private mode */
      }
      return run(u, next);
    },
    [run],
  );

  const reset = useCallback((u: Underlying) => apply(u, defaultConfig(u)), [apply]);

  // One stable object per underlying, so effects keyed on the config run only when it changes.
  const niftyAsof = summaries.nifty?.meta.asof;
  const sensexAsof = summaries.sensex?.meta.asof;
  const niftyEff = useMemo(() => (niftyAsof ? { ...configs.nifty, asof: niftyAsof } : null), [configs.nifty, niftyAsof]);
  const sensexEff = useMemo(() => (sensexAsof ? { ...configs.sensex, asof: sensexAsof } : null), [configs.sensex, sensexAsof]);
  const effectiveMap = useMemo(() => ({ nifty: niftyEff, sensex: sensexEff }), [niftyEff, sensexEff]);
  const effective = useCallback((u: Underlying) => effectiveMap[u], [effectiveMap]);

  const value = useMemo<Store>(
    () => ({ configs, effective, summaries, errors, loading, ensure, retry, apply, reset }),
    [configs, effective, summaries, errors, loading, ensure, retry, apply, reset],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePathStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("usePathStore outside PathStoreProvider");
  return s;
}

/** Ask for an underlying's path summary and read it. */
export function usePathSet(u: Underlying) {
  const store = usePathStore();
  useEffect(() => store.ensure(u), [store, u]);
  return { summary: store.summaries[u] ?? null, config: store.effective(u), error: store.errors[u] ?? null, loading: Boolean(store.loading[u]) };
}
