/**
 * Ridge 9 — Master Deterministic Seed Engine
 *
 * Uses FNV-1a 32-bit hashing -> mulberry32 PRNG -> seeded permutation tables
 * driving all procedural noise fields, outer chunk flora, boulders, weather tint,
 * and POI placement. Same seed = exact same 4km x 4km world!
 */

import { lerp, mulberry32 } from './noise';

export const DEFAULT_WORLD_SEED = 'RIDGE9';

const PERM_SIZE = 256;
const RANDOM_WORDS = [
  'PINE', 'RIDGE', 'FROST', 'CEDAR', 'ALPHA', 'WOLF', 'STORM',
  'MIST', 'ASHEN', 'BIRCH', 'EMBER', 'NORTH', 'CREST', 'FJORD',
];

let activeSeedLabel = DEFAULT_WORLD_SEED;
let activeSeedHash = 0;
let perm = new Uint8Array(PERM_SIZE * 2);
let gradX = new Float32Array(PERM_SIZE);
let gradZ = new Float32Array(PERM_SIZE);
const seedListeners = new Set<(seed: string, hash: number) => void>();

/** FNV-1a 32-bit hash for arbitrary string or number seeds */
export function hashSeed(input: string | number): number {
  const str = normalizeSeed(input);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function normalizeSeed(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return DEFAULT_WORLD_SEED;
  const cleaned = String(input).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 18);
  return cleaned.length > 0 ? cleaned : DEFAULT_WORLD_SEED;
}

export function generateRandomSeed(): string {
  const w = RANDOM_WORDS[Math.floor(Math.random() * RANDOM_WORDS.length)];
  const n = Math.floor(10 + Math.random() * 899);
  return `${w}${n}`;
}

function buildPermutationTables(hash: number): void {
  const rng = mulberry32(hash ^ 0x9e3779b9);
  const base = new Uint8Array(PERM_SIZE);
  for (let i = 0; i < PERM_SIZE; i++) base[i] = i;
  // Fisher-Yates shuffle
  for (let i = PERM_SIZE - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = base[i];
    base[i] = base[j];
    base[j] = tmp;
  }
  for (let i = 0; i < PERM_SIZE * 2; i++) {
    perm[i] = base[i & 255];
  }
  // Unit gradient directions
  for (let i = 0; i < PERM_SIZE; i++) {
    const a = rng() * Math.PI * 2;
    gradX[i] = Math.cos(a);
    gradZ[i] = Math.sin(a);
  }
}

export function setWorldSeed(seed: string | number): { seed: string; hash: number } {
  const normalized = normalizeSeed(seed);
  const hash = hashSeed(normalized);
  const changed = normalized !== activeSeedLabel || hash !== activeSeedHash;
  activeSeedLabel = normalized;
  activeSeedHash = hash;
  buildPermutationTables(hash);
  if (changed) {
    for (const cb of seedListeners) cb(activeSeedLabel, activeSeedHash);
  }
  return { seed: activeSeedLabel, hash: activeSeedHash };
}

export function getWorldSeed(): string {
  return activeSeedLabel;
}

export function getWorldSeedHash(): number {
  return activeSeedHash;
}

export function onWorldSeedChange(cb: (seed: string, hash: number) => void): () => void {
  seedListeners.add(cb);
  return () => seedListeners.delete(cb);
}

/** Deterministic PRNG scoped to the active world seed + arbitrary salt string or chunk coords */
export function createSeededRng(salt: string | number): () => number {
  const s = typeof salt === 'number' ? salt >>> 0 : hashSeed(salt);
  let h = activeSeedHash ^ s;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return mulberry32(h);
}

export function createChunkRng(cx: number, cz: number, salt = 0): () => number {
  let h = activeSeedHash;
  h ^= Math.imul(cx | 0, 374761393);
  h ^= Math.imul(cz | 0, 668265263);
  h ^= Math.imul(salt | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return mulberry32(h);
}

/** Fast seeded 2D Perlin-style gradient noise in [-1, 1] using permutation tables */
export function seededNoise2D(x: number, z: number, channel = 0): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;

  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = zf * zf * zf * (zf * (zf * 6 - 15) + 10);

  const cx = (xi + (channel * 73)) & 255;
  const cz = (zi + (channel * 151)) & 255;

  const aa = perm[(perm[cx] + cz) & 255];
  const ab = perm[(perm[cx] + ((cz + 1) & 255)) & 255];
  const ba = perm[(perm[(cx + 1) & 255] + cz) & 255];
  const bb = perm[(perm[(cx + 1) & 255] + ((cz + 1) & 255)) & 255];

  const dotAA = gradX[aa] * xf + gradZ[aa] * zf;
  const dotBA = gradX[ba] * (xf - 1) + gradZ[ba] * zf;
  const dotAB = gradX[ab] * xf + gradZ[ab] * (zf - 1);
  const dotBB = gradX[bb] * (xf - 1) + gradZ[bb] * (zf - 1);

  return lerp(lerp(dotAA, dotBA, u), lerp(dotAB, dotBB, u), v) * 1.41421356;
}

export function seededFbm2D(
  x: number,
  z: number,
  octaves = 4,
  channel = 0,
  lacunarity = 2.02,
  gain = 0.5,
): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let maxAmp = 0;

  for (let i = 0; i < octaves; i++) {
    value += amplitude * seededNoise2D(x * frequency, z * frequency, channel + i * 7);
    maxAmp += amplitude;
    frequency *= lacunarity;
    amplitude *= gain;
  }
  return maxAmp > 0 ? value / maxAmp : 0;
}

export function seededRidgedFbm2D(x: number, z: number, octaves = 4, channel = 0): number {
  let value = 0;
  let amplitude = 0.55;
  let frequency = 1;
  let weight = 1;
  let maxAmp = 0;

  for (let i = 0; i < octaves; i++) {
    const n = seededNoise2D(x * frequency, z * frequency, channel + i * 11);
    let signal = 1 - Math.abs(n);
    signal *= signal * weight;
    weight = Math.max(0.2, Math.min(1, signal * 1.75));
    value += signal * amplitude;
    maxAmp += amplitude;
    frequency *= 2.08;
    amplitude *= 0.48;
  }
  return maxAmp > 0 ? value / maxAmp : 0;
}

/** Deterministic domain-warped coordinate helper */
export function seededDomainWarp2D(
  x: number,
  z: number,
  freq: number,
  amp: number,
  channel = 3,
): { x: number; z: number } {
  const wx = seededFbm2D(x * freq + 5.2, z * freq - 1.7, 3, channel) * amp;
  const wz = seededFbm2D(x * freq - 3.9, z * freq + 7.4, 3, channel + 19) * amp;
  return { x: x + wx, z: z + wz };
}

// Initialize immediately with default seed
setWorldSeed(DEFAULT_WORLD_SEED);
