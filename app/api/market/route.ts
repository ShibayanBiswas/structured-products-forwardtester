import { NextResponse } from "next/server";

import { ensureMarketSynced, marketMeta } from "@/lib/market";
import type { IndexKind } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(req: Request) {
  try {
    await ensureMarketSynced();
    const url = new URL(req.url);
    const raw = (url.searchParams.get("index") || "nifty").toLowerCase();
    const index: IndexKind = raw === "sensex" ? "sensex" : "nifty";
    return NextResponse.json(marketMeta(index));
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Market lookup failed" },
      { status: 400 },
    );
  }
}
