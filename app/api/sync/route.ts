import { NextResponse } from "next/server";

import { ensureMarketSynced } from "@/lib/market";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Daily / on-demand Yahoo sync for Nifty + Sensex. */
export async function GET() {
  try {
    const report = await ensureMarketSynced(true);
    return NextResponse.json(report);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Sync failed" },
      { status: 500 },
    );
  }
}

export async function POST() {
  return GET();
}
