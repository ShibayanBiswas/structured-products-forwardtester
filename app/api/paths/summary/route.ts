import { handle, json, readJson } from "@/lib/api";
import { parseConfig, pathSummary } from "@/lib/server/paths";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Resolve a path set and summarise every path: bands, expiry distributions, forward check. */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson(req);
    return json(await pathSummary(parseConfig(b.config)));
  });
}
