import { NextResponse } from "next/server";

import { generatePaths } from "@/lib/engine/paths";
import { ensureMarketSynced } from "@/lib/market";
import type { IndexKind, PathCount, PathGenerateRequest } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    await ensureMarketSynced();
    const body = (await req.json()) as Partial<PathGenerateRequest>;
    const index: IndexKind = body.index === "sensex" ? "sensex" : "nifty";
    const nPaths: PathCount = body.nPaths === 10000 ? 10000 : 5000;
    const tenorDays = Number(body.tenorDays ?? 1940);
    const mode = body.mode === "manual" ? "manual" : "historical";

    if (!Number.isFinite(tenorDays) || tenorDays < 1 || tenorDays > 5000) {
      return NextResponse.json({ error: "tenorDays must be between 1 and 5000" }, { status: 400 });
    }

    const result = generatePaths({
      index,
      nPaths,
      tenorDays,
      mode,
      startDate: body.startDate,
      endDate: body.endDate,
      mu: body.mu,
      sigma: body.sigma,
      spot0: body.spot0,
      asof: body.asof,
    });

    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Path generation failed" },
      { status: 400 },
    );
  }
}
