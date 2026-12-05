import { useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, Download } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useToast } from "@/components/toast";
import { downloadWorkbook, type AnySheet } from "@/lib/export/excel";

export function DeskCard({
  title,
  kicker,
  icon: Icon,
  actions,
  children,
  bodyClassName,
}: {
  title: ReactNode;
  kicker?: string;
  icon?: LucideIcon;
  actions?: ReactNode;
  children: ReactNode;
  bodyClassName?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.section
      className="desk-card"
      initial={reduce ? false : { opacity: 0, y: 10 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-30px" }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="desk-card-head">
        <div className="min-w-0">
          {kicker ? <p className="desk-card-kicker">{kicker}</p> : null}
          <h2 className="desk-card-title">
            {Icon ? <Icon className="h-5 w-5 shrink-0 text-gold" aria-hidden /> : null}
            <span className="min-w-0">{title}</span>
          </h2>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      <div className={bodyClassName ?? "desk-card-body"}>{children}</div>
    </motion.section>
  );
}

export function KpiCard({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="kpi-card">
      <p className="kpi-label">{label}</p>
      <p className="kpi-value">{value}</p>
      {note ? <p className="kpi-note">{note}</p> : null}
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 px-2 py-8 font-ui text-sm text-muted">
      <span className="spinner" aria-hidden />
      {label}
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-red-300/60 bg-red-50 px-4 py-3 font-ui text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      {message}
    </div>
  );
}

/** Branded Excel download for one or more sheets. */
export function DownloadButton({
  fileName,
  sheets,
  label = "Download Excel",
  disabled,
}: {
  fileName: string;
  sheets: () => AnySheet[];
  label?: string;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        className="btn-ghost"
        disabled={disabled || busy}
        onClick={async () => {
          setBusy(true);
          try {
            const list = sheets();
            const rows = list.reduce((n, sh) => n + sh.rows.length, 0);
            await downloadWorkbook(fileName, list);
            toast("success", "Excel downloaded", `${fileName}.xlsx  ${rows.toLocaleString("en-IN")} rows`);
          } catch (e) {
            toast("error", "Download failed", e instanceof Error ? e.message : undefined);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <span className="spinner" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
        {busy ? "Preparing" : label}
      </button>
    </span>
  );
}
