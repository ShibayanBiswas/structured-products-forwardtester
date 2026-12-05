import { handle, json, readJson } from "@/lib/api";
import { fullPath, parseConfig } from "@/lib/server/paths";

export const runtime = "nodejs";

/** Every simulated session of one path. */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson(req);
    return json(await fullPath(parseConfig(b.config), Number(b.path)));
  });
}
