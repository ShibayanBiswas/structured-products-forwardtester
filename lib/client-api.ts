import type { IndexKind, MarketMeta, PathGenerateRequest, PathGenerateResult, GbmParams } from "@/lib/types";

async function readJson<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof body?.error === "string" ? body.error : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return body as T;
}

export async function fetchMarketMeta(index: IndexKind): Promise<MarketMeta> {
  const res = await fetch(`/api/market?index=${index}`, { cache: "no-store" });
  return readJson(res);
}

export async function estimateParams(body: {
  index: IndexKind;
  startDate: string;
  endDate: string;
}): Promise<GbmParams> {
  const res = await fetch("/api/gbm/estimate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return readJson(res);
}

export async function generatePaths(body: PathGenerateRequest): Promise<PathGenerateResult> {
  const res = await fetch("/api/paths/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return readJson(res);
}

/**
 * Build + download the full Simulated Paths workbook in the browser
 * (avoids Vercel serverless response size limits on large path grids).
 */
export async function downloadPathsExcel(body: PathGenerateRequest): Promise<void> {
  const { downloadPathsWorkbook } = await import("@/lib/export/paths-xlsx");
  await downloadPathsWorkbook(body);
}
