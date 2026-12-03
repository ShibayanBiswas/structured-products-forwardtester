import { NextResponse } from "next/server";

import { marketMeta } from "@/lib/market";
import type { IndexKind } from "@/lib/types";

export const runtime = "nodejs";

export function GET(req: Request) {
  try {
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
