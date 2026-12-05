/**
 * The product master. MongoDB holds one versioned snapshot document written by the Upload
 * page; every server instance re-checks that version at most every 30 seconds and reloads
 * when an upload changed it, so a new master reaches every instance without a redeploy.
 * The bundled desk master answers when MongoDB is unset, empty or unreachable.
 */
import seed from "@/lib/data/products.json";
import { COLLECTIONS, getDb } from "@/lib/db/mongo";
import type { Product } from "@/lib/types";

export const SNAPSHOT_ID = "product-master";

export type MasterMeta = { version: string; updatedAt: string | null; sources: string[]; source: "mongodb" | "bundled" };
export type Master = MasterMeta & { products: Product[]; byCode: Map<string, Product> };

type SnapshotDoc = { _id: string; version: string; updatedAt: string; sources: string[]; products: Product[] };

const bundledSeed = seed as { source: string; products: Product[] };

function build(meta: MasterMeta, products: Product[]): Master {
  return { ...meta, products, byCode: new Map(products.map((p) => [p.productCode.toUpperCase(), p])) };
}

export function bundledMaster(): Master {
  return build({ version: "bundled", updatedAt: null, sources: [bundledSeed.source], source: "bundled" }, bundledSeed.products);
}

const CHECK_MS = 30_000;
const TIMEOUT_MS = 8_000;

type Cache = { current: Master | null; checkedAt: number; task: Promise<Master> | null };
const g = globalThis as unknown as { __ftMaster?: Cache };
const cache: Cache = g.__ftMaster ?? (g.__ftMaster = { current: null, checkedAt: 0, task: null });

function withTimeout<T>(p: Promise<T>): Promise<T | null> {
  return Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), TIMEOUT_MS))]);
}

async function readVersion(): Promise<string | null> {
  const db = await getDb();
  if (!db) return null;
  const doc = await db.collection<SnapshotDoc>(COLLECTIONS.meta).findOne({ _id: SNAPSHOT_ID }, { projection: { version: 1 } });
  return doc?.version ?? null;
}

async function readSnapshot(): Promise<Master | null> {
  const db = await getDb();
  if (!db) return null;
  const doc = await db.collection<SnapshotDoc>(COLLECTIONS.meta).findOne({ _id: SNAPSHOT_ID });
  if (!doc?.products?.length) return null;
  return build({ version: doc.version, updatedAt: doc.updatedAt, sources: doc.sources ?? [], source: "mongodb" }, doc.products);
}

async function load(): Promise<Master> {
  try {
    if (cache.current?.source === "mongodb") {
      const v = await withTimeout(readVersion());
      if (v && v === cache.current.version) return cache.current;
    }
    const snap = await withTimeout(readSnapshot());
    if (snap) return snap;
  } catch (err) {
    console.error("MongoDB read failed:", err instanceof Error ? err.message : err);
  }
  if (cache.current) return cache.current;
  return bundledMaster();
}

/** Current product master. Re-checks the MongoDB version at most every 30 seconds. */
export async function getMaster(opts?: { fresh?: boolean }): Promise<Master> {
  // A fresh read must not reuse a load that started before a write.
  if (opts?.fresh && cache.task) await cache.task.catch(() => undefined);
  const stale = opts?.fresh || !cache.current || Date.now() - cache.checkedAt > CHECK_MS;
  if (!stale) return cache.current!;
  if (!cache.task) {
    cache.task = load()
      .then((m) => {
        cache.current = m;
        cache.checkedAt = Date.now();
        return m;
      })
      .finally(() => {
        cache.task = null;
      });
  }
  return cache.task;
}

const LOCK_ID = "upload-lock";
const LOCK_MS = 120_000;

/** One upload at a time across all instances; a stale lock expires after two minutes. */
export async function acquireUploadLock(): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const now = Date.now();
  try {
    const res = await db.collection<{ _id: string; until: number }>(COLLECTIONS.meta).findOneAndUpdate(
      { _id: LOCK_ID, $or: [{ until: { $lt: now } }, { until: { $exists: false } }] },
      { $set: { until: now + LOCK_MS } },
      { upsert: true, returnDocument: "after" },
    );
    return Boolean(res);
  } catch {
    return false;
  }
}

export async function releaseUploadLock(): Promise<void> {
  const db = await getDb();
  await db?.collection<{ _id: string }>(COLLECTIONS.meta).deleteOne({ _id: LOCK_ID });
}

const MAX_SNAPSHOT_BYTES = 15 * 1024 * 1024;

/** Replace the master in one write and keep an audit row of the upload. */
export async function writeMaster(products: Product[], sources: string[], summary: Record<string, unknown>): Promise<MasterMeta> {
  const db = await getDb();
  if (!db) throw new Error("MongoDB is not reachable");
  const updatedAt = new Date().toISOString();
  const version = updatedAt.replace(/\D/g, "").slice(0, 17);
  const doc: SnapshotDoc = { _id: SNAPSHOT_ID, version, updatedAt, sources, products };
  const bytes = Buffer.byteLength(JSON.stringify(doc));
  if (bytes > MAX_SNAPSHOT_BYTES) throw new Error(`Product master too large for one snapshot, ${(bytes / 1048576).toFixed(1)} MB`);
  await db.collection<SnapshotDoc>(COLLECTIONS.meta).replaceOne({ _id: SNAPSHOT_ID }, doc, { upsert: true });
  await db.collection(COLLECTIONS.uploads).insertOne({ version, updatedAt, sources, products: products.length, ...summary });
  return { version, updatedAt, sources, source: "mongodb" };
}
