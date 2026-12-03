/**
 * Simulated Paths workbook — Parameters, path sheets, Terminals, Percentile Bands.
 * Browser-safe OOXML via JSZip with light desk styling.
 */
import JSZip from "jszip";

import { gbmSpots, GBM_BASE_SEED } from "@/lib/engine/gbm";
import { prepareSimulation } from "@/lib/engine/paths";
import type { PathGenerateRequest } from "@/lib/types";

const PATHS_PER_SHEET = 1000;

const NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_PKG = "http://schemas.openxmlformats.org/package/2006/content-types";
const NS_PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";

/** Style indexes in styles.xml */
const S = {
  default: 0,
  title: 1,
  subtitle: 2,
  header: 3,
  label: 4,
  labelAlt: 5,
  text: 6,
  textAlt: 7,
  pct: 8,
  pctAlt: 9,
  spot: 10,
  spotAlt: 11,
  int: 12,
  intAlt: 13,
  pathHeader: 14,
  level: 15,
  footer: 16,
} as const;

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

function strCell(ref: string, text: string, style: number = S.default): string {
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t>${xmlEsc(text)}</t></is></c>`;
}

function numCell(ref: string, value: number, style: number = S.default): string {
  if (!Number.isFinite(value)) return strCell(ref, "", style);
  return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
}

function stylesXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="${NS_MAIN}">` +
    `<numFmts count="3">` +
    `<numFmt numFmtId="164" formatCode="0.000%"/>` +
    `<numFmt numFmtId="165" formatCode="#,##0.000"/>` +
    `<numFmt numFmtId="166" formatCode="#,##0.00"/>` +
    `</numFmts>` +
    `<fonts count="5">` +
    `<font><sz val="11"/><color theme="1"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="14"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>` +
    `<font><sz val="10"/><color rgb="FF1C1917"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>` +
    `<font><i/><sz val="9"/><color rgb="FF78716C"/><name val="Calibri"/></font>` +
    `</fonts>` +
    `<fills count="6">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FF7A1E2C"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFD4B24C"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFFAF7EF"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFF8F4EA"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="17">` +
    /* 0 default */ `<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
    /* 1 title */ `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    /* 2 subtitle */ `<xf numFmtId="0" fontId="2" fillId="3" borderId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    /* 3 header */ `<xf numFmtId="0" fontId="3" fillId="2" borderId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    /* 4 label */ `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" applyFont="1"/>` +
    /* 5 labelAlt */ `<xf numFmtId="0" fontId="0" fillId="4" borderId="0" applyFont="1" applyFill="1"/>` +
    /* 6 text */ `<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
    /* 7 textAlt */ `<xf numFmtId="0" fontId="0" fillId="4" borderId="0" applyFill="1"/>` +
    /* 8 pct */ `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>` +
    /* 9 pctAlt */ `<xf numFmtId="164" fontId="0" fillId="4" borderId="0" applyNumberFormat="1" applyFill="1"/>` +
    /* 10 spot */ `<xf numFmtId="165" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>` +
    /* 11 spotAlt */ `<xf numFmtId="165" fontId="0" fillId="4" borderId="0" applyNumberFormat="1" applyFill="1"/>` +
    /* 12 int */ `<xf numFmtId="3" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>` +
    /* 13 intAlt */ `<xf numFmtId="3" fontId="0" fillId="4" borderId="0" applyNumberFormat="1" applyFill="1"/>` +
    /* 14 pathHeader */ `<xf numFmtId="0" fontId="3" fillId="2" borderId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` +
    /* 15 level */ `<xf numFmtId="166" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>` +
    /* 16 footer */ `<xf numFmtId="0" fontId="4" fillId="5" borderId="0" applyFont="1" applyFill="1"/>` +
    `</cellXfs>` +
    `</styleSheet>`
  );
}

function sheetXml(
  rows: string[],
  opts?: {
    freeze?: { xSplit?: number; ySplit?: number };
    cols?: Array<{ min: number; max: number; width: number }>;
    merges?: string[];
    tabColor?: string;
  },
): string {
  const colsXml = opts?.cols?.length
    ? `<cols>${opts.cols
        .map((c) => `<col min="${c.min}" max="${c.max}" width="${c.width}" customWidth="1"/>`)
        .join("")}</cols>`
    : "";
  const freeze = opts?.freeze;
  const views = freeze
    ? `<sheetViews><sheetView workbookViewId="0"><pane xSplit="${freeze.xSplit ?? 0}" ySplit="${freeze.ySplit ?? 0}" topLeftCell="${colName(freeze.xSplit ?? 0)}${(freeze.ySplit ?? 0) + 1}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>`
    : "";
  const merges = opts?.merges?.length
    ? `<mergeCells count="${opts.merges.length}">${opts.merges
        .map((ref) => `<mergeCell ref="${ref}"/>`)
        .join("")}</mergeCells>`
    : "";
  const tab =
    opts?.tabColor != null
      ? `<sheetPr><tabColor rgb="${opts.tabColor}"/></sheetPr>`
      : "";
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    tab +
    views +
    colsXml +
    `<sheetData>${rows.join("")}</sheetData>` +
    merges +
    `</worksheet>`
  );
}

function contentTypesXml(sheetCount: number): string {
  const overrides = Array.from({ length: sheetCount }, (_, i) => {
    return `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`;
  }).join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="${NS_PKG}">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    overrides +
    `</Types>`
  );
}

function rootRelsXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="${NS_PKG_REL}">` +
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
    `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    `<sheets>${sheets}</sheets></workbook>`
  );
}

function workbookRelsXml(sheetCount: number): string {
  const sheetRels = Array.from({ length: sheetCount }, (_, i) => {
    return `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`;
  }).join("");
  const stylesRel = `<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="${NS_PKG_REL}">` +
    sheetRels +
    stylesRel +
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
    rows.push(
      `<row r="1" ht="24" customHeight="1">${strCell("A1", `Simulated ${indexLabel} Paths — Parameters`, S.title)}${strCell("B1", "", S.title)}</row>`,
    );
    rows.push(
      `<row r="2" ht="18" customHeight="1">${strCell(
        "A2",
        `${nPaths.toLocaleString("en-IN")} Paths, ${nSessions.toLocaleString("en-IN")} Trading Dates, Tenor ${tenorDays} Days`,
        S.subtitle,
      )}${strCell("B2", "", S.subtitle)}</row>`,
    );
    rows.push(
      `<row r="3" ht="18" customHeight="1">${strCell("A3", "Parameter", S.header)}${strCell("B3", "Value", S.header)}</row>`,
    );

    type ParamKind = "pct" | "spot" | "int" | "text";
    const paramRows: Array<[string, string | number, ParamKind]> = [
      [`Current ${indexLabel} Spot`, params.spot0, "spot"],
      ["Daily Average Return", params.meanReturn, "pct"],
      ["Daily Volatility", params.stdDev, "pct"],
      ["Daily Drift", params.drift, "pct"],
      ["Annual Average Return", params.meanReturn * 252, "pct"],
      ["Annual Volatility", params.stdDev * Math.sqrt(252), "pct"],
      ["Annual Drift", params.drift * 252, "pct"],
      ["Parameter Source", params.mode === "manual" ? "Manual Entry" : "From History", "text"],
      ["Estimation Start", deskDate(params.firstDate), "text"],
      ["Estimation End", deskDate(params.lastDate), "text"],
      ["Horizon Start", deskDate(simulationStart), "text"],
      ["Horizon End", deskDate(simulationEnd), "text"],
      ["Number Of Paths", nPaths, "int"],
      ["Number Of Trading Dates", nSessions, "int"],
      ["Tenor Calendar Days", tenorDays, "int"],
      ["Underlying", indexLabel, "text"],
    ];

    paramRows.forEach(([label, value, kind], i) => {
      const r = i + 4;
      const alt = i % 2 === 1;
      const labelStyle: number = alt ? S.labelAlt : S.label;
      let valueStyle: number = alt ? S.textAlt : S.text;
      if (kind === "pct") valueStyle = alt ? S.pctAlt : S.pct;
      else if (kind === "spot") valueStyle = alt ? S.spotAlt : S.spot;
      else if (kind === "int") valueStyle = alt ? S.intAlt : S.int;

      const a = strCell(`A${r}`, label, labelStyle);
      const b =
        typeof value === "number"
          ? numCell(`B${r}`, value, valueStyle)
          : strCell(`B${r}`, String(value), valueStyle);
      rows.push(`<row r="${r}" ht="17" customHeight="1">${a}${b}</row>`);
    });

    sheetXmlParts.push(
      sheetXml(rows, {
        tabColor: "FF7A1E2C",
        merges: ["A1:B1", "A2:B2"],
        cols: [
          { min: 1, max: 1, width: 28 },
          { min: 2, max: 2, width: 22 },
        ],
      }),
    );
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
    {
      const cells: string[] = [
        strCell("A1", "Path", S.pathHeader),
        strCell("B1", "Start Date", S.pathHeader),
        strCell("C1", "End Date", S.pathHeader),
      ];
      for (let t = 0; t < nSessions; t++) {
        cells.push(strCell(`${colName(t + 3)}1`, dateHeaders[t]!, S.pathHeader));
      }
      rows.push(`<row r="1" ht="22" customHeight="1">${cells.join("")}</row>`);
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
        numCell(`A${excelRow}`, pathId, S.int),
        strCell(`B${excelRow}`, startLabel, S.text),
        strCell(`C${excelRow}`, endLabel, S.text),
      ];
      for (let t = 0; t < nSessions; t++) {
        cells.push(
          numCell(`${colName(t + 3)}${excelRow}`, Math.round(spots[t]! * 100) / 100, S.level),
        );
      }
      rows.push(`<row r="${excelRow}">${cells.join("")}</row>`);

      if (typeof window !== "undefined" && pathId % yieldEvery === 0) {
        await new Promise<void>((r) => setTimeout(r, 0));
      }
    }

    sheetXmlParts.push(
      sheetXml(rows, {
        tabColor: "FFD4B24C",
        freeze: { xSplit: 3, ySplit: 1 },
        cols: [
          { min: 1, max: 1, width: 8 },
          { min: 2, max: 3, width: 12 },
          { min: 4, max: Math.min(3 + nSessions, 200), width: 11 },
        ],
      }),
    );
    sheetFrom = sheetTo + 1;
  }

  // ── Terminals ───────────────────────────────────────────────────────────
  sheetNames.push("Terminals");
  {
    const rows: string[] = [];
    rows.push(
      `<row r="1" ht="20" customHeight="1">${strCell("A1", "Path", S.header)}${strCell("B1", `Terminal ${indexLabel}`, S.header)}</row>`,
    );
    for (let p = 0; p < nPaths; p++) {
      const r = p + 2;
      const alt = p % 2 === 1;
      rows.push(
        `<row r="${r}">${numCell(`A${r}`, p + 1, alt ? S.intAlt : S.int)}${numCell(
          `B${r}`,
          terminals[p]!,
          alt ? S.spotAlt : S.spot,
        )}</row>`,
      );
    }
    sheetXmlParts.push(
      sheetXml(rows, {
        tabColor: "FF7A1E2C",
        freeze: { ySplit: 1 },
        cols: [
          { min: 1, max: 1, width: 10 },
          { min: 2, max: 2, width: 18 },
        ],
      }),
    );
  }

  // ── Percentile Bands ────────────────────────────────────────────────────
  sheetNames.push("Percentile Bands");
  {
    const rows: string[] = [];
    rows.push(
      `<row r="1" ht="20" customHeight="1">${[
        strCell("A1", "Day", S.header),
        strCell("B1", "Date", S.header),
        strCell("C1", "5th Percentile", S.header),
        strCell("D1", "25th Percentile", S.header),
        strCell("E1", "Median", S.header),
        strCell("F1", "75th Percentile", S.header),
        strCell("G1", "95th Percentile", S.header),
      ].join("")}</row>`,
    );
    for (let j = 0; j < bandIdx.length; j++) {
      const sorted = Float64Array.from(bandCols[j]!);
      sorted.sort();
      const dayIndex = bandIdx[j]!;
      const r = j + 2;
      const alt = j % 2 === 1;
      const iStyle = alt ? S.intAlt : S.int;
      const tStyle = alt ? S.textAlt : S.text;
      const nStyle = alt ? S.spotAlt : S.spot;
      rows.push(
        `<row r="${r}">${[
          numCell(`A${r}`, dayIndex + 1, iStyle),
          strCell(`B${r}`, deskDate(dates[dayIndex]!), tStyle),
          numCell(`C${r}`, percentileSorted(sorted, 0.05), nStyle),
          numCell(`D${r}`, percentileSorted(sorted, 0.25), nStyle),
          numCell(`E${r}`, percentileSorted(sorted, 0.5), nStyle),
          numCell(`F${r}`, percentileSorted(sorted, 0.75), nStyle),
          numCell(`G${r}`, percentileSorted(sorted, 0.95), nStyle),
        ].join("")}</row>`,
      );
    }
    const foot = bandIdx.length + 2;
    rows.push(
      `<row r="${foot}" ht="18" customHeight="1">${strCell(
        `A${foot}`,
        "Anand Rathi Wealth — Structured Products Forwardtester — Not Investment Advice",
        S.footer,
      )}${strCell(`B${foot}`, "", S.footer)}${strCell(`C${foot}`, "", S.footer)}${strCell(`D${foot}`, "", S.footer)}${strCell(`E${foot}`, "", S.footer)}${strCell(`F${foot}`, "", S.footer)}${strCell(`G${foot}`, "", S.footer)}</row>`,
    );
    sheetXmlParts.push(
      sheetXml(rows, {
        tabColor: "FFD4B24C",
        freeze: { ySplit: 1 },
        merges: [`A${foot}:G${foot}`],
        cols: [
          { min: 1, max: 1, width: 8 },
          { min: 2, max: 2, width: 14 },
          { min: 3, max: 7, width: 15 },
        ],
      }),
    );
  }

  const zip = new JSZip();
  zip.file("[Content_Types].xml", contentTypesXml(sheetNames.length));
  zip.folder("_rels")!.file(".rels", rootRelsXml());
  const xl = zip.folder("xl")!;
  xl.file("workbook.xml", workbookXml(sheetNames));
  xl.file("styles.xml", stylesXml());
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
