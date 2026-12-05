import { handle, json, readJson } from "@/lib/api";
import { parseInputs, runForwardTest } from "@/lib/server/forwardtest";
import { parseConfig } from "@/lib/server/paths";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Forward test one product on every path of the path set, Book2 column for column. */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson(req);
    return json(await runForwardTest(parseConfig(b.config), parseInputs(b)));
  });
}
