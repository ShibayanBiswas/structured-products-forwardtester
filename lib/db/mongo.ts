import { MongoClient, type Db } from "mongodb";

/** Collections in the rbi_sp_forwardtester database on the shared SP desk cluster. */
export const COLLECTIONS = { meta: "meta", uploads: "uploads" } as const;

export const DEFAULT_DB_NAME = "rbi_sp_forwardtester";

type Cache = { client: MongoClient | null; task: Promise<Db | null> | null };
const globalCache = globalThis as unknown as { __ftMongo?: Cache };
const cache: Cache = globalCache.__ftMongo ?? { client: null, task: null };
globalCache.__ftMongo = cache;

export function mongoConfigured(): boolean {
  return Boolean(process.env.MONGODB_URI?.trim());
}

/** Shared connection, or null when MONGODB_URI is unset or the cluster is unreachable. */
export async function getDb(): Promise<Db | null> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) return null;
  if (!cache.task) {
    cache.task = (async () => {
      const client = new MongoClient(uri, { serverSelectionTimeoutMS: 6000, connectTimeoutMS: 6000, socketTimeoutMS: 15000, maxPoolSize: 5 });
      try {
        await client.connect();
        cache.client = client;
        return client.db(process.env.FT_MONGODB_DB?.trim() || DEFAULT_DB_NAME);
      } catch (err) {
        console.error("MongoDB connect failed:", err instanceof Error ? err.message : err);
        await client.close().catch(() => undefined);
        cache.task = null;
        return null;
      }
    })();
  }
  return cache.task;
}

export async function closeDb(): Promise<void> {
  const client = cache.client;
  cache.client = null;
  cache.task = null;
  if (client) await client.close().catch(() => undefined);
}
