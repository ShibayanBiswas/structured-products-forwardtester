/**
 * Gift AIF–style Simulated Paths workbook:
 *   Parameters | Simulated Paths (chunked) | Terminals | Percentile Bands
 *
 * Browser-safe OOXML via JSZip (ExcelJS.stream is Node-only and undefined in the
 * client bundle — that was the production "Cannot read … 'xlsx'" failure).
 */
import JSZip from "jszip";

import { gbmSpots, GBM_BASE_SEED } from "@/lib/engine/gbm";
import { prepareSimulation } from "@/lib/engine/paths";
import type { PathGenerateRequest } from "@/lib/types";

/** Keep sheet XML under V8 string / Blob-part pressure (≈1.4k date columns). */
const PATHS_PER_SHEET = 1000;

function deskDate(iso: string): string {
  if (!iso || iso.length < 10) return iso;
  const [y, m, d] = iso.slice(0, 10).split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mi = Number(m) - 1;
  return `${d}-${months[mi] ?? m}-${y}`;
}

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A1-style column name (0 → A, 25 → Z, 26 → AA, …). */
function colName(index0: number): string {
  let n = index0 + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function inlineStrCell(ref: string, text: string): string {
  return `<c r="${ref}" t="inlineStr"><is><t>${xmlEsc(text)}</t></is></c>`;
}

function numCell(ref: string, value: number): string {
  // Finite numbers only — Excel rejects NaN/Infinity in <v>
  if (!Number.isFinite(value)) return `<c r="${ref}" t="inlineStr"><is><t></t></is></c>`;
  return `<c r="${ref}"><v>${value}</v></c>`;
}

function sheetXml(rows: string[]): string {
  // rows already contain full <row r="…">…</row> markup
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetData>${rows.join("")}</sheetData></worksheet>`
  );
}

function contentTypesXml(sheetCount: number): string {
  const overrides = Array.from({ length: sheetCount }, (_, i) => {
    return `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`;
  }).join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    overrides +
    `</Types>`
  );
}

function rootRelsXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`
  );
}

function workbookXml(sheetNames: string[]): string {
  const sheets = sheetNames
    .map(
      (name, i) =>
        `<sheet name="${xmlEsc(name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
    )
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>${sheets}</sheets></workbook>`
  );
}

function workbookRelsXml(sheetCount: number): string {
  const rels = Array.from({ length: sheetCount }, (_, i) => {
    return `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`;
  }).join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    rels +
    `</Relationships>`
  );
}

export function exportFileName(req: PathGenerateRequest): string {
  const index = req.index === "sensex" ? "Sensex" : "Nifty";
  const n = req.nPaths === 10000 ? 10000 : 5000;
  return `Simulated-${index}-Paths-${n}.xlsx`;
}

export async function buildPathsWorkbook(req: PathGenerateRequest): Promise<ArrayBuffer> {
  const sim = prepareSimulation(req);
  const { nPaths, params, dates, simulationStart, simulationEnd, tenorDays, index } = sim;
  const nSessions = dates.length;
  const indexLabel = index === "sensex" ? "Sensex" : "Nifty";

  const dateHeaders = dates.map(deskDate);
  const scratch = new Float64Array(nSessions);
  const startLabel = deskDate(simulationStart);
  const endLabel = deskDate(simulationEnd);
  const terminals = new Float64Array(nPaths);

  const bandCount = Math.min(96, nSessions);
  const bandIdx: number[] = [];
  for (let i = 0; i < bandCount; i++) {
    bandIdx.push(Math.round((i * (nSessions - 1)) / Math.max(1, bandCount - 1)));
  }
  const bandCols: Float64Array[] = bandIdx.map(() => new Float64Array(nPaths));

  const sheetNames: string[] = [];
  const sheetXmlParts: string[] = [];

  // ── Parameters ──────────────────────────────────────────────────────────
  sheetNames.push("Parameters");
  {
    const rows: string[] = [];
    let r = 1;
    rows.push(
      `<row r="${r}">${inlineStrCell("A1", `Simulated ${indexLabel} Paths — Parameters`)}${inlineStrCell("B1", "")}</row>`,
    );
    r++;
    rows.push(
      `<row r="${r}">${inlineStrCell(
        "A2",
        `${nPaths.toLocaleString("en-IN")} paths, ${nSessions.toLocaleString("en-IN")} trading dates, tenor ${tenorDays} days`,
      )}${inlineStrCell("B2", "")}</row>`,
    );
    r++;
    rows.push(`<row r="${r}">${inlineStrCell("A3", "Parameter")}${inlineStrCell("B3", "Value")}</row>`);
    r++;

    const paramRows: Array<[string, string | number]> = [
      [`Current ${indexLabel} spot`, Math.round(params.spot0 * 1000) / 1000],
      ["Daily average return", params.meanReturn],
      ["Daily volatility", params.stdDev],
      ["Daily drift", params.drift],
      ["Annual average return", params.meanReturn * 252],
      ["Annual volatility", params.stdDev * Math.sqrt(252)],
      ["Annual drift", params.drift * 252],
      ["Parameter source", params.mode === "manual" ? "Manual entry" : "From history"],
      ["Estimation start", deskDate(params.firstDate)],
      ["Estimation end", deskDate(params.lastDate)],
      ["Horizon start", deskDate(simulationStart)],
      ["Horizon end", deskDate(simulationEnd)],
      ["Number of paths", nPaths],
      ["Number of trading dates", nSessions],
      ["Tenor calendar days", tenorDays],
      ["Underlying", indexLabel],
    ];
    for (const [label, value] of paramRows) {
      const a = inlineStrCell(`A${r}`, label);
      const b =
        typeof value === "number" ? numCell(`B${r}`, value) : inlineStrCell(`B${r}`, String(value));
      rows.push(`<row r="${r}">${a}${b}</row>`);
      r++;
    }
    sheetXmlParts.push(sheetXml(rows));
  }

  // ── Simulated Paths (chunked) ───────────────────────────────────────────
  const yieldEvery = 100;
  let sheetFrom = 1;
  while (sheetFrom <= nPaths) {
    const sheetTo = Math.min(sheetFrom + PATHS_PER_SHEET - 1, nPaths);
    const label =
      nPaths <= PATHS_PER_SHEET
        ? `Simulated ${indexLabel}`
        : `Sim ${indexLabel} ${sheetFrom}-${sheetTo}`;
    sheetNames.push(label.slice(0, 31));

    const rows: string[] = [];
    // Header
    {
      const cells: string[] = [
        inlineStrCell("A1", "Path"),
        inlineStrCell("B1", "Start Date"),
        inlineStrCell("C1", "End Date"),
      ];
      for (let t = 0; t < nSessions; t++) {
        cells.push(inlineStrCell(`${colName(t + 3)}1`, dateHeaders[t]!));
      }
      rows.push(`<row r="1">${cells.join("")}</row>`);
    }

    for (let p = sheetFrom - 1; p < sheetTo; p++) {
      const pathId = p + 1;
      const spots = gbmSpots(
        params.spot0,
        nSessions,
        params.drift,
        params.stdDev,
        pathId,
        GBM_BASE_SEED,
        scratch,
      );
      terminals[p] = spots[nSessions - 1]!;
      for (let j = 0; j < bandIdx.length; j++) {
        bandCols[j]![p] = spots[bandIdx[j]!]!;
      }

      const excelRow = pathId - sheetFrom + 2;
      const cells: string[] = [
        numCell(`A${excelRow}`, pathId),
        inlineStrCell(`B${excelRow}`, startLabel),
        inlineStrCell(`C${excelRow}`, endLabel),
      ];
      for (let t = 0; t < nSessions; t++) {
        cells.push(numCell(`${colName(t + 3)}${excelRow}`, Math.round(spots[t]! * 100) / 100));
      }
      rows.push(`<row r="${excelRow}">${cells.join("")}</row>`);

      if (typeof window !== "undefined" && pathId % yieldEvery === 0) {
        await new Promise<void>((r) => setTimeout(r, 0));
      }
    }

    sheetXmlParts.push(sheetXml(rows));
    sheetFrom = sheetTo + 1;
  }

  // ── Terminals ───────────────────────────────────────────────────────────
  sheetNames.push("Terminals");
  {
    const rows: string[] = [];
    rows.push(
      `<row r="1">${inlineStrCell("A1", "Path")}${inlineStrCell("B1", `Terminal ${indexLabel}`)}</row>`,
    );
    for (let p = 0; p < nPaths; p++) {
      const r = p + 2;
      rows.push(
        `<row r="${r}">${numCell(`A${r}`, p + 1)}${numCell(`B${r}`, Math.round(terminals[p]! * 100) / 100)}</row>`,
      );
    }
    sheetXmlParts.push(sheetXml(rows));
  }

  // ── Percentile Bands ────────────────────────────────────────────────────
  sheetNames.push("Percentile Bands");
  {
    const rows: string[] = [];
    rows.push(
      `<row r="1">${[
        inlineStrCell("A1", "Day"),
        inlineStrCell("B1", "Date"),
        inlineStrCell("C1", "5th percentile"),
        inlineStrCell("D1", "25th percentile"),
        inlineStrCell("E1", "Median"),
        inlineStrCell("F1", "75th percentile"),
        inlineStrCell("G1", "95th percentile"),
      ].join("")}</row>`,
    );
    for (let j = 0; j < bandIdx.length; j++) {
      const sorted = Float64Array.from(bandCols[j]!);
      sorted.sort();
      const dayIndex = bandIdx[j]!;
      const r = j + 2;
      rows.push(
        `<row r="${r}">${[
          numCell(`A${r}`, dayIndex + 1),
          inlineStrCell(`B${r}`, deskDate(dates[dayIndex]!)),
          numCell(`C${r}`, Math.round(percentileSorted(sorted, 0.05) * 100) / 100),
          numCell(`D${r}`, Math.round(percentileSorted(sorted, 0.25) * 100) / 100),
          numCell(`E${r}`, Math.round(percentileSorted(sorted, 0.5) * 100) / 100),
          numCell(`F${r}`, Math.round(percentileSorted(sorted, 0.75) * 100) / 100),
          numCell(`G${r}`, Math.round(percentileSorted(sorted, 0.95) * 100) / 100),
        ].join("")}</row>`,
      );
    }
    const foot = bandIdx.length + 2;
    rows.push(
      `<row r="${foot}">${inlineStrCell(
        `A${foot}`,
        "Anand Rathi Wealth Structured Products Forwardtester. Not investment advice.",
      )}</row>`,
    );
    sheetXmlParts.push(sheetXml(rows));
  }

  const zip = new JSZip();
  zip.file("[Content_Types].xml", contentTypesXml(sheetNames.length));
  zip.folder("_rels")!.file(".rels", rootRelsXml());
  const xl = zip.folder("xl")!;
  xl.file("workbook.xml", workbookXml(sheetNames));
  xl.folder("_rels")!.file("workbook.xml.rels", workbookRelsXml(sheetNames.length));
  const sheetsFolder = xl.folder("worksheets")!;
  for (let i = 0; i < sheetXmlParts.length; i++) {
    sheetsFolder.file(`sheet${i + 1}.xml`, sheetXmlParts[i]!);
  }

  return zip.generateAsync({
    type: "arraybuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 1 },
  });
}

export async function downloadPathsWorkbook(req: PathGenerateRequest): Promise<void> {
  const buffer = await buildPathsWorkbook(req);
  const fileName = exportFileName(req);
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function percentileSorted(sorted: Float64Array, q: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  if (n === 1) return sorted[0]!;
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  const w = pos - lo;
  return sorted[lo]! * (1 - w) + sorted[hi]! * w;
}
