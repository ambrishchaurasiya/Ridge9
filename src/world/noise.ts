/**
 * Deterministic 2D value/gradient noise and seeded PRNG helpers.
 * Pure TypeScript, zero external dependencies.
 */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function noise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;

  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  return lerp(lerp(a, b, u), lerp(c, d, u), v) * 2 - 1;
}

export function fbm2D(x: number, z: number, octaves = 5, lacunarity = 2.02, gain = 0.5): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let maxAmp = 0;

  for (let i = 0; i < octaves; i++) {
    value += amplitude * noise2D(x * frequency, z * frequency);
    maxAmp += amplitude;
    frequency *= lacunarity;
    amplitude *= gain;
  }

  return maxAmp > 0 ? value / maxAmp : 0;
}

export function ridgedFbm2D(x: number, z: number, octaves = 4): number {
  let value = 0;
  let amplitude = 0.55;
  let frequency = 1;
  let weight = 1;
  let maxAmp = 0;

  for (let i = 0; i < octaves; i++) {
    const n = noise2D(x * frequency, z * frequency);
    let signal = 1 - Math.abs(n);
    signal *= signal * weight;
    weight = Math.max(0.2, Math.min(1, signal * 1.7));
    value += signal * amplitude;
    maxAmp += amplitude;
    frequency *= 2.1;
    amplitude *= 0.48;
  }

  return maxAmp > 0 ? value / maxAmp : 0;
}
