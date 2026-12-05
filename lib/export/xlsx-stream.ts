/**
 * Streaming .xlsx writer for path grids too large for ExcelJS (up to 10,000 paths × 1,400
 * sessions). Rows go straight into a deflate stream, so memory holds only the compressed
 * file. Desk styling: gold rule, maroon title band, gold subtitle, maroon header row,
 * frozen panes and the desk disclaimer, matching lib/export/excel.ts.
 */
import { strToU8, Zip, ZipDeflate } from "fflate";

export const ST = {
  none: 0,
  title: 1,
  subtitle: 2,
  eyebrow: 3,
  header: 4,
  label: 5,
  text: 6,
  num2: 7,
  int: 8,
  date: 9,
  pct: 10,
  num6: 11,
  hist: 12,
  disclaimer: 13,
  pathNo: 14,
  rule: 15,
  headerDate: 16,
} as const;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="4"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="dd-mmm-yyyy"/><numFmt numFmtId="166" formatCode="0.0000%"/><numFmt numFmtId="167" formatCode="0.000000"/></numFmts>
<fonts count="8">
<font><sz val="9"/><color rgb="FF1C1917"/><name val="Calibri"/></font>
<font><b/><sz val="16"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="10"/><color rgb="FF1C1917"/><name val="Calibri"/></font>
<font><i/><sz val="8"/><color rgb="FF78716C"/><name val="Calibri"/></font>
<font><b/><sz val="9"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="10"/><color rgb="FF44403C"/><name val="Calibri"/></font>
<font><sz val="9"/><color rgb="FF78716C"/><name val="Calibri"/></font>
<font><b/><sz val="9"/><color rgb="FF1C1917"/><name val="Calibri"/></font>
</fonts>
<fills count="8">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF5C1622"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFD4B24C"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF8F4EA"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF3EFE6"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFAF7EF"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFCF8EE"/></patternFill></fill>
</fills>
<borders count="3">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFD4B24C"/></left><right style="thin"><color rgb="FFD4B24C"/></right><top style="thin"><color rgb="FFD4B24C"/></top><bottom style="thin"><color rgb="FFD4B24C"/></bottom><diagonal/></border>
<border><left style="thin"><color rgb="FFE7E1CF"/></left><right style="thin"><color rgb="FFE7E1CF"/></right><top style="thin"><color rgb="FFE7E1CF"/></top><bottom style="thin"><color rgb="FFE7E1CF"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="17">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="5" fillId="5" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyBorder="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="3" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyBorder="1"><alignment horizontal="left"/></xf>
<xf numFmtId="166" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="167" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="164" fontId="6" fillId="6" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="3" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment wrapText="1" vertical="top"/></xf>
<xf numFmtId="3" fontId="7" fillId="7" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/>
<xf numFmtId="165" fontId="4" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
</cellXfs>
</styleSheet>`;

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function colName(i0: number): string {
  let n = i0 + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export type Cell = { v: string | number | null; s?: number };

export function textCell(v: string, s: number = ST.text): string {
  return `<c s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

export function numCell(v: number, s: number = ST.num2): string {
  return Number.isFinite(v) ? `<c s="${s}"><v>${v}</v></c>` : `<c s="${s}"/>`;
}

export function excelSerial(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!) / 86400000 + 25569;
}

export const DISCLAIMER =
  "The information provided in this communication is a reproduction of factual details and a model forward test on simulated index paths. No part of the information provided herein should be construed as investment advice by ARWL and or its employees. Investors and clients must make their own investment decisions based on their own specific investment objectives and financial position. This communication does not constitute an offer or solicitation for the purchase or sale of any financial instrument or security.";

const EYEBROW = "Anand Rathi Wealth  Structured Products Forwardtester";

/** One worksheet streamed row by row. Call masthead, then rows, then end. */
export class SheetStream {
  private row = 0;
  private chunks: string[] = [];
  private bytes = 0;
  private merges: string[] = [];
  private file: ZipDeflate;
  private wide: number;

  constructor(
    zip: Zip,
    readonly index: number,
    readonly name: string,
    opts: { widths: number[]; freezeRow?: number; freezeCol?: number; mergeWidth?: number },
  ) {
    this.file = new ZipDeflate(`xl/worksheets/sheet${index}.xml`, { level: 6 });
    zip.add(this.file);
    this.wide = Math.max(2, Math.min(opts.mergeWidth ?? opts.widths.length, 14));
    const pane =
      opts.freezeRow || opts.freezeCol
        ? `<pane xSplit="${opts.freezeCol ?? 0}" ySplit="${opts.freezeRow ?? 0}" topLeftCell="${colName(opts.freezeCol ?? 0)}${(opts.freezeRow ?? 0) + 1}" activePane="bottomRight" state="frozen"/>`
        : "";
    const cols = opts.widths.length
      ? `<cols>${compressWidths(opts.widths)
          .map((c) => `<col min="${c.from + 1}" max="${c.to + 1}" width="${c.w}" customWidth="1"/>`)
          .join("")}</cols>`
      : "";
    this.push(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" showGridLines="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>`,
    );
  }

  private push(s: string) {
    this.chunks.push(s);
    this.bytes += s.length;
    if (this.bytes > 1 << 20) this.flush();
  }

  private flush() {
    if (!this.chunks.length) return;
    this.file.push(strToU8(this.chunks.join("")));
    this.chunks = [];
    this.bytes = 0;
  }

  /** Append a row of pre-rendered cells; returns its 1 based row number. */
  rawRow(cells: string, height?: number): number {
    this.row++;
    this.push(`<row r="${this.row}"${height ? ` ht="${height}" customHeight="1"` : ""}>${cells}</row>`);
    return this.row;
  }

  blank(): void {
    this.row++;
  }

  mergedRow(text: string, style: number, height: number): void {
    const r = this.rawRow(textCell(text, style) + Array.from({ length: this.wide - 1 }, () => `<c s="${style}"/>`).join(""), height);
    this.merges.push(`A${r}:${colName(this.wide - 1)}${r}`);
  }

  masthead(title: string, subtitle: string): void {
    this.mergedRow("", ST.rule, 5);
    this.mergedRow(title, ST.title, 32);
    this.mergedRow(subtitle, ST.subtitle, 22);
    this.mergedRow(EYEBROW, ST.eyebrow, 16);
    this.blank();
  }

  facts(rows: Array<[string, string | number, number?]>): void {
    for (const [k, v, s] of rows) {
      this.rawRow(textCell(k, ST.label) + (typeof v === "number" ? numCell(v, s ?? ST.num6) : textCell(v, ST.text)));
    }
    this.blank();
  }

  get currentRow(): number {
    return this.row;
  }

  end(): void {
    this.blank();
    this.mergedRow(DISCLAIMER, ST.disclaimer, 48);
    this.push(`</sheetData>${this.merges.length ? `<mergeCells count="${this.merges.length}">${this.merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : ""}</worksheet>`);
    this.flush();
    this.file.push(new Uint8Array(0), true);
  }
}

function compressWidths(w: number[]): Array<{ from: number; to: number; w: number }> {
  const out: Array<{ from: number; to: number; w: number }> = [];
  w.forEach((x, i) => {
    const last = out[out.length - 1];
    if (last && last.w === x && last.to === i - 1) last.to = i;
    else out.push({ from: i, to: i, w: x });
  });
  return out;
}

/** Workbook shell around streamed sheets. Sheets must be created in order 1, 2, 3 … */
export class WorkbookStream {
  private zip: Zip;
  private parts: BlobPart[] = [];
  private names: string[] = [];
  private done: Promise<Blob>;

  constructor() {
    let resolve!: (b: Blob) => void;
    let reject!: (e: unknown) => void;
    this.done = new Promise<Blob>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    this.zip = new Zip((err, chunk, final) => {
      if (err) return reject(err);
      this.parts.push(chunk as BlobPart);
      if (final) resolve(new Blob(this.parts, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    });
  }

  sheet(name: string, opts: ConstructorParameters<typeof SheetStream>[3]): SheetStream {
    const clean = name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);
    this.names.push(clean);
    return new SheetStream(this.zip, this.names.length, clean, opts);
  }

  private static(path: string, xml: string) {
    const f = new ZipDeflate(path, { level: 6 });
    this.zip.add(f);
    f.push(strToU8(xml), true);
  }

  finish(): Promise<Blob> {
    const n = this.names.length;
    this.static(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${Array.from({ length: n }, (_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    );
    this.static(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    );
    this.static(
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${this.names.map((nm, i) => `<sheet name="${esc(nm)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    );
    this.static(
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    );
    this.static("xl/styles.xml", STYLES);
    this.zip.end();
    return this.done;
  }
}
