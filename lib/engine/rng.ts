/**
 * Counter based, per path random streams. Path p of a run draws from its own xoshiro128**
 * generator seeded by splitmix32(seed, p), so any single path can be regenerated on its own,
 * in any order, on the server or in the browser, and always gives the same numbers.
 */

export const BASE_SEED = 20260101;

function splitmix32(state: number): () => number {
  let s = state >>> 0;
  return () => {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
}

/** xoshiro128** returning uint32. */
export function xoshiro128ss(seedA: number, seedB: number): () => number {
  const sm = splitmix32((Math.imul(seedA >>> 0, 0x9e3779b1) ^ (seedB >>> 0)) >>> 0);
  let a = sm();
  let b = sm();
  let c = sm();
  let d = sm();
  if ((a | b | c | d) === 0) a = 1;
  return () => {
    const t = b << 9;
    let r = Math.imul(b, 5);
    r = Math.imul((r << 7) | (r >>> 25), 9);
    c ^= a;
    d ^= b;
    b ^= c;
    a ^= d;
    c ^= t;
    d = (d << 11) | (d >>> 21);
    return r >>> 0;
  };
}

const INV_2_31 = 1 / 2147483648;

/**
 * Standard normal stream by the Marsaglia polar method: two uniforms on (−1, 1) accepted
 * inside the unit circle give two independent N(0,1) draws. No trigonometry, so the only
 * transcendental step is one log per pair.
 */
export function normalStream(seed: number, pathId: number): () => number {
  const next = xoshiro128ss(seed, pathId);
  let spare = 0;
  let hasSpare = false;
  return () => {
    if (hasSpare) {
      hasSpare = false;
      return spare;
    }
    let u = 0;
    let v = 0;
    let s = 0;
    do {
      u = next() * INV_2_31 - 1;
      v = next() * INV_2_31 - 1;
      s = u * u + v * v;
    } while (s >= 1 || s === 0);
    const f = Math.sqrt((-2 * Math.log(s)) / s);
    spare = v * f;
    hasSpare = true;
    return u * f;
  };
}
