"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Database, Download, FileSpreadsheet, ListChecks, Upload } from "lucide-react";
import { clsx } from "clsx";

import { AppShell } from "@/components/app-shell";
import { useToast } from "@/components/toast";
import { DeskCard, ErrorNote, KpiCard, Loading } from "@/components/ui";
import { fetchHealth, resetClientCache, uploadMaster, type Health, type UploadReport } from "@/lib/client-api";
import { formatDeskDate } from "@/lib/dates";
import { formatNumber } from "@/lib/format";

function FilePick({ file, onFile }: { file: File | null; onFile: (f: File | null) => void }) {
  const [over, setOver] = useState(false);
  return (
    <label
      htmlFor="master-file"
      className={clsx("drop-zone", over && "drop-zone--over", file && "drop-zone--set")}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFile(e.dataTransfer.files[0] ?? null);
      }}
    >
      <FileSpreadsheet className="h-6 w-6 text-gold" aria-hidden />
      <span className="font-ui text-sm font-bold text-ink">Product Master Workbook</span>
      <span className="font-ui text-xs text-muted">{file ? `${file.name}  ${(file.size / 1024).toFixed(0)} KB` : "Drop or choose the product master or the sample template (.xlsx)"}</span>
      <input id="master-file" type="file" accept=".xlsx,.xlsm" className="sr-only" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
    </label>
  );
}

function when(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  return `${formatDeskDate(d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }))} ${d.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} IST`;
}

export function UploadPage() {
  const toast = useToast();
  const [info, setInfo] = useState<Health | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<UploadReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchHealth()
      .then(setInfo)
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    setReport(null);
    setError(null);
    if (!file) return;
    let live = true;
    setChecking(true);
    uploadMaster(file, { commit: false })
      .then((r) => live && setReport(r))
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setChecking(false));
    return () => {
      live = false;
    };
  }, [file]);

  const publish = async () => {
    if (!file || !report || report.errors) return;
    setPublishing(true);
    setError(null);
    try {
      const r = await uploadMaster(file, { commit: true, key });
      setReport(r);
      resetClientCache();
      setInfo(await fetchHealth());
      toast("success", "Product master published", `Version ${r.version}  ${r.products.toLocaleString("en-IN")} products`);
      setKey("");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      toast("error", "Publish rejected", msg);
    } finally {
      setPublishing(false);
    }
  };

  return (
    <AppShell>
      <DeskCard kicker="Live" title="Product Master" icon={Database}>
        {info ? (
          <div className="table-scroll fact-scroll">
            <table className="data-table fact-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Value</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["Source", info.source === "mongodb" ? "MongoDB, uploaded master" : "Bundled product master"],
                  ["Version", info.version],
                  ["Updated", when(info.updatedAt)],
                  ["Uploaded From", info.sources.join(", ") || "-"],
                  ["Products", formatNumber(info.counts.products, 0)],
                  ["Nifty Products", formatNumber(info.counts.nifty, 0)],
                  ["Sensex Products", formatNumber(info.counts.sensex, 0)],
                  ["Nifty History", `${formatNumber(info.market.nifty.nCloses, 0)} closes to ${formatDeskDate(info.market.nifty.lastDate)}`],
                  ["Sensex History", `${formatNumber(info.market.sensex.nCloses, 0)} closes to ${formatDeskDate(info.market.sensex.lastDate)}`],
                  ["Publishing", info.uploadsEnabled ? "Enabled with the Desk Key" : "Disabled on this server"],
                ].map(([k, v], i) => (
                  <tr key={k} className={clsx("data-row", i % 2 === 1 && "data-row--alt")}>
                    <td className="fact-label">{k}</td>
                    <td className="num">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Loading label="Reading the product master" />
        )}
      </DeskCard>

      <DeskCard
        kicker="Step 1, validate"
        title="Upload Workbook"
        icon={Upload}
        actions={
          <>
            <a className="btn-ghost" href="/api/template?sample=1" download>
              <Download className="h-3.5 w-3.5" aria-hidden />
              Sample Template
            </a>
            <a className="btn-ghost" href="/api/template" download>
              <Download className="h-3.5 w-3.5" aria-hidden />
              Live Master As Template
            </a>
          </>
        }
      >
        <div className="space-y-4">
          <FilePick file={file} onFile={setFile} />
          <p className="font-ui text-xs text-muted">
            The file is read by header: Product Code, Final Expiries, Initial Level, Issue Price, Payoff Formula (or a live Coupon formula), Debt Component (optional, defaults to the Issue Price), Maturity Date and an optional Underlying. Every row is validated and every product dry run before anything is written.
          </p>
          {checking ? <Loading label="Validating every row and dry running every product" /> : null}
          {error ? <ErrorNote message={error} /> : null}
        </div>
      </DeskCard>

      {report ? (
        <DeskCard kicker={report.committed ? "Published" : "Step 2, review and publish"} title="Validation Report" icon={report.committed ? CheckCircle2 : ListChecks}>
          <div className="space-y-4">
            <div className="kpi-grid">
              <KpiCard label="Products Read" value={formatNumber(report.products, 0)} note={`${report.nifty} Nifty, ${report.sensex} Sensex`} />
              <KpiCard label="Errors" value={formatNumber(report.errors, 0)} note={report.errors ? "Fix these, nothing can be published" : "None"} />
              <KpiCard label="Warnings" value={formatNumber(report.warnings, 0)} note="Published as they are" />
              <KpiCard label="Added" value={formatNumber(report.diff.added, 0)} note={`Removed ${report.diff.removed}`} />
              <KpiCard label="Changed" value={formatNumber(report.diff.changed, 0)} note={`Unchanged ${report.diff.unchanged}`} />
              <KpiCard label="Layout" value={report.layout === "master" ? "Desk Master" : "Template"} note={`Sheet ${report.sheet}, header row ${report.headerRow}`} />
            </div>
            {report.diff.sample.changed.length || report.diff.sample.added.length || report.diff.sample.removed.length ? (
              <div className="grid gap-3 font-ui text-xs md:grid-cols-3">
                {(["added", "changed", "removed"] as const).map((k) => (
                  <div key={k} className="rounded-xl border border-[color:var(--ar-border)] p-3">
                    <p className="toolbar-label mb-1">{k}</p>
                    <p className="text-muted">{report.diff.sample[k].length ? report.diff.sample[k].join(", ") : "None"}{report.diff[k] > report.diff.sample[k].length ? ` and ${report.diff[k] - report.diff.sample[k].length} more` : ""}</p>
                  </div>
                ))}
              </div>
            ) : null}
            {report.issues.length ? (
              <div className="table-scroll" style={{ maxHeight: "22rem" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Level</th>
                      <th className="num">Row</th>
                      <th>Product Code</th>
                      <th>Message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.issues.map((i, n) => (
                      <tr key={n} className={clsx("data-row", n % 2 === 1 && "data-row--alt")}>
                        <td className={i.level === "error" ? "issue-error font-bold" : "issue-warning font-bold"}>{i.level === "error" ? "Error" : "Warning"}</td>
                        <td className="num">{i.row || "-"}</td>
                        <td>{i.productCode ?? "-"}</td>
                        <td>{i.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {report.committed ? (
              <div className="note-band">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden />
                <span>
                  Version <b>{report.version}</b> is live: Home, the Forwardtester and every path grid now use it on every server instance.
                </span>
              </div>
            ) : (
              <div className="field-stack">
                <div className="field-row">
                  <span className="field-row-label">Desk Key</span>
                  <div className="flex flex-wrap gap-2">
                    <input type="password" autoComplete="off" aria-label="Desk Key" className="desk-input max-w-sm" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === "Enter" && publish()} />
                    <button type="button" className="btn-primary" disabled={publishing || !key || report.errors > 0 || !info?.uploadsEnabled} onClick={publish}>
                      {publishing ? <span className="spinner" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
                      {publishing ? "Publishing" : `Publish ${report.products.toLocaleString("en-IN")} Products`}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </DeskCard>
      ) : null}
    </AppShell>
  );
}
