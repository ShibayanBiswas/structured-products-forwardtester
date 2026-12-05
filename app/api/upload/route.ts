import { timingSafeEqual } from "node:crypto";

import { unzipSync } from "fflate";

import { apiError, handle, json } from "@/lib/api";
import { acquireUploadLock, getMaster, releaseUploadLock, writeMaster } from "@/lib/data/products";
import { mongoConfigured } from "@/lib/db/mongo";
import { todayIst } from "@/lib/dates";
import { compilePayoff } from "@/lib/engine/formula";
import { DEFAULT_DEBT_RATE, DEFAULT_DERIV_RATE, valuationOf, valuePath } from "@/lib/engine/forwardtest";
import type { Product } from "@/lib/types";
import { parseProductWorkbook, type ParseIssue } from "@/lib/workbook/parse";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024;
/** A product master expands to a few MB; anything far larger is not one. */
const MAX_UNZIPPED_BYTES = 64 * 1024 * 1024;

function unzippedBytes(buf: Uint8Array): number {
  let total = 0;
  unzipSync(buf, {
    filter: (f) => {
      total += f.originalSize;
      return false;
    },
  });
  return total;
}

function keyOk(given: string): boolean {
  const expected = process.env.DESK_WRITE_KEY?.trim();
  if (!expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function same(a: Product, b: Product): boolean {
  return (
    a.underlying === b.underlying &&
    a.finalExpiries.join() === b.finalExpiries.join() &&
    a.initialLevel === b.initialLevel &&
    a.issuePrice === b.issuePrice &&
    compilePayoff(a.payoffFormula).text === compilePayoff(b.payoffFormula).text &&
    a.debtComponent === b.debtComponent &&
    a.maturityDate === b.maturityDate
  );
}

/**
 * Product master upload. Multipart form: file, the workbook; commit, "1" to publish; key,
 * the Desk Key (needed only to publish).
 *
 * Every call parses and validates the workbook, compares it with the live master and dry
 * runs every product (coupon on a flat, a −30% and a +30% fixing). Only a commit with the
 * right key and no row errors takes the upload lock and writes a new master version.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > MAX_BYTES + 64 * 1024) return apiError("The workbook is larger than 4 MB", 413);
    const form = await req.formData().catch(() => null);
    if (!form) return apiError("Send the workbook as a multipart form", 400);
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return apiError("Choose a product master workbook", 400);
    if (!/\.xlsx$|\.xlsm$/i.test(file.name)) return apiError(`${file.name} is not an .xlsx workbook`, 400);
    if (file.size > MAX_BYTES) return apiError(`${file.name} is larger than 4 MB`, 413);
    const commit = form.get("commit") === "1";

    const bytes = new Uint8Array(await file.arrayBuffer());
    let expanded = 0;
    try {
      expanded = unzippedBytes(bytes);
    } catch {
      return apiError("Workbook rejected: the file is not a readable .xlsx workbook", 422);
    }
    if (expanded > MAX_UNZIPPED_BYTES) return apiError("Workbook rejected: it expands to more than 64 MB", 422);

    let parsed;
    try {
      parsed = await parseProductWorkbook(bytes);
    } catch (e) {
      return apiError(`Workbook rejected: ${e instanceof Error ? e.message : String(e)}`, 422);
    }

    const t0 = Date.now();
    const issues: ParseIssue[] = [...parsed.issues];
    const today = todayIst();
    for (const p of parsed.products) {
      const v = valuationOf(p, { valuationDate: today, debtRate: DEFAULT_DEBT_RATE, derivRate: DEFAULT_DERIV_RATE });
      for (const move of [0, -0.3, 0.3]) {
        const row = valuePath(p, [p.initialLevel * (1 + move)], v);
        if (!Number.isFinite(row.value)) {
          issues.push({ row: 0, productCode: p.productCode, level: "error", message: `Dry run gives no value at a ${move * 100}% move` });
          break;
        }
      }
    }
    const dryRunMs = Date.now() - t0;

    const live = await getMaster({ fresh: true });
    const incoming = new Map(parsed.products.map((p) => [p.productCode.toUpperCase(), p]));
    const added = parsed.products.filter((p) => !live.byCode.has(p.productCode.toUpperCase())).map((p) => p.productCode);
    const removed = live.products.filter((p) => !incoming.has(p.productCode.toUpperCase())).map((p) => p.productCode);
    const changed = parsed.products
      .filter((p) => {
        const old = live.byCode.get(p.productCode.toUpperCase());
        return old && !same(old, p);
      })
      .map((p) => p.productCode);

    const errors = issues.filter((i) => i.level === "error");
    const report = {
      file: file.name,
      sheet: parsed.sheet,
      headerRow: parsed.headerRow,
      layout: parsed.layout,
      products: parsed.products.length,
      nifty: parsed.products.filter((p) => p.underlying === "nifty").length,
      sensex: parsed.products.filter((p) => p.underlying === "sensex").length,
      errors: errors.length,
      warnings: issues.length - errors.length,
      issues: issues.slice(0, 300),
      diff: { added: added.length, removed: removed.length, changed: changed.length, unchanged: parsed.products.length - added.length - changed.length, sample: { added: added.slice(0, 20), removed: removed.slice(0, 20), changed: changed.slice(0, 20) } },
      live: { version: live.version, source: live.source, products: live.products.length },
      dryRunMs,
      committed: false as boolean,
      version: null as string | null,
    };

    if (!commit) return json(report);
    if (!mongoConfigured() || !process.env.DESK_WRITE_KEY) return apiError("Publishing is disabled on this server: MongoDB or the Desk Key is not configured", 503);
    if (!keyOk(String(form.get("key") ?? ""))) return apiError("Wrong Desk Key", 401);
    if (errors.length) return apiError(`Nothing was published: ${errors.length} row error${errors.length > 1 ? "s" : ""} to fix first`, 422);
    if (!parsed.products.length) return apiError("Nothing was published: the workbook has no products", 422);
    if (!(await acquireUploadLock())) return apiError("Another upload is in progress, try again in a minute", 409);
    let meta;
    try {
      meta = await writeMaster(parsed.products, [file.name], { added: added.length, removed: removed.length, changed: changed.length });
    } finally {
      await releaseUploadLock();
    }
    const reloaded = await getMaster({ fresh: true });
    if (reloaded.version !== meta.version) return apiError("Written, but the reload did not pick it up yet; refresh in a minute", 500);
    return json({ ...report, committed: true, version: meta.version, live: { version: meta.version, source: "mongodb", products: parsed.products.length } });
  });
}
