/**
 * Deterministic PRNG for GBM paths.
 * Seed rule matches Gift AIF Forwardtester: baseSeed + pathId * 1_000_003.
 */

export const GBM_BASE_SEED = 20260101;

/** Mulberry32 — fast 32-bit seeded generator. */
export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Path-local RNG (same seed composition as Gift AIF `gbm_spots`). */
export function pathRng(pathId: number, baseSeed = GBM_BASE_SEED): () => number {
  return mulberry32((baseSeed + pathId * 1_000_003) >>> 0);
}

/**
 * Box–Muller standard normals into `out` (length n).
 * Uses two uniforms per normal; leftover half-pair is discarded (deterministic).
 */
export function fillStandardNormals(out: Float64Array, next: () => number): void {
  const n = out.length;
  let i = 0;
  while (i < n) {
    const u1 = Math.max(1e-12, next());
    const u2 = next();
    const r = Math.sqrt(-2 * Math.log(u1));
    const theta = 2 * Math.PI * u2;
    out[i++] = r * Math.cos(theta);
    if (i < n) out[i++] = r * Math.sin(theta);
  }
}
