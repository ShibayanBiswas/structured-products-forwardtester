import { handle, json, readJson } from "@/lib/api";
import { BadRequest, parseConfig, pathSlice } from "@/lib/server/paths";

export const runtime = "nodejs";
export const maxDuration = 60;

/** A window of the path grid: global expiry columns or daily sessions, for a range of paths. */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson(req);
    const mode = b.mode === "daily" ? "daily" : b.mode === "expiries" ? "expiries" : null;
    if (!mode) throw new BadRequest("mode must be expiries or daily");
    const str = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : undefined);
    return json(
      await pathSlice(parseConfig(b.config), {
        mode,
        pathFrom: Number(b.pathFrom ?? 1),
        pathTo: Number(b.pathTo ?? b.pathFrom ?? 1),
        dateFrom: str("dateFrom"),
        dateTo: str("dateTo"),
      }),
    );
  });
}
