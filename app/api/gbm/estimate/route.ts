import { NextResponse } from "next/server";

import { resolveGbmParams } from "@/lib/engine/paths";
import { ensureMarketSynced } from "@/lib/market";
import type { IndexKind } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    await ensureMarketSynced();
    const body = await req.json();
    const index: IndexKind = body.index === "sensex" ? "sensex" : "nifty";
    const params = resolveGbmParams({
      index,
      nPaths: 5000,
      tenorDays: 1940,
      mode: "historical",
      startDate: body.startDate || "2001-01-01",
      endDate: body.endDate,
    });
    return NextResponse.json(params);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "GBM estimate failed" },
      { status: 400 },
    );
  }
}
