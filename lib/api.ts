import { NextResponse } from "next/server";

import { NotFound } from "@/lib/server/forwardtest";
import { BadRequest } from "@/lib/server/paths";

/** JSON with NaN and ±Infinity written as null. */
export function json(data: unknown, init?: { status?: number; cache?: string }) {
  const body = JSON.stringify(data, (_k, v) => (typeof v === "number" && !Number.isFinite(v) ? null : v));
  return new NextResponse(body, {
    status: init?.status ?? 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": init?.cache ?? "no-store" },
  });
}

export function apiError(message: string, status = 500) {
  return json({ error: message }, { status });
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = (await req.json()) as unknown;
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  throw new BadRequest("Send a JSON object body");
}

/** Plain messages for desk input errors; server faults stay in the log. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof BadRequest) return apiError(err.message, 400);
    if (err instanceof NotFound) return apiError(err.message, 404);
    console.error(err);
    return apiError("Something went wrong on the server, please retry");
  }
}
