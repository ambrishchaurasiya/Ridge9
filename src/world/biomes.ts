/**
 * Ridge 9 — Valheim / Minecraft Style Multi-Field Seeded Biome Matrix
 *
 * Uses 4 continuous seeded noise fields (continentalness, temperature, humidity, erosion)
 * over the 4km x 4km (-2048..+2048m) outer world while preserving the guaranteed ±545m
 * Ridge 9 Watchtower Valley core hub on EVERY seed, with 4 dynamically carved drivable
 * mountain passes connecting the core valley out to the procedural world.
 */

import * as THREE from 'three';
import { WATER_LEVEL } from './constants';
import { lerp, smoothstep } from './noise';
import {
  createSeededRng,
  getWorldSeedHash,
  onWorldSeedChange,
  seededDomainWarp2D,
  seededFbm2D,
  seededRidgedFbm2D,
} from './seed';
import { getTerrainHeight } from './terrain';

export type BiomeId = 'pine' | 'snow' | 'swamp' | 'desert' | 'coast' | 'ocean';
export type BiomeParticleMode = 'rain' | 'snow' | 'mist' | 'spray' | 'dust';

export const SEA_LEVEL = WATER_LEVEL;
export const OUTER_WORLD_HALF = 2048; // 4km x 4km procedural world
export const OUTER_EXPLORE_LIMIT = 1950;
export const CORE_HUB_RADIUS = 545;
export const CORE_BLEND_OUTER = 740;
export const CHUNK_SIZE = 256;

export interface BiomeSample {
  id: BiomeId;
  continentalness: number; // -1 (deep ocean) .. +1 (high inland)
  temperature: number; // 0 (freezing) .. 1 (hot arid)
  humidity: number; // 0 (arid) .. 1 (wet bog)
  erosion: number; // 0 (craggy) .. 1 (flat plateau)
  coreBlend: number; // 1 inside Ridge 9 core hub, 0 in pure outer world
}

export interface BiomeAtmosphere {
  fogColor: number;
  fogDensityMul: number;
  hazeColor: number;
  hemiTint: number;
  particleMode: BiomeParticleMode;
  label: string;
}

export interface PassDefinition {
  angleRad: number;
  dirX: number;
  dirZ: number;
  label: string;
}

export type PoiKind = 'town' | 'lighthouse' | 'camp';

export interface WorldPoi {
  id: string;
  kind: PoiKind;
  name: string;
  x: number;
  z: number;
  padY: number;
  radius: number;
  biome: BiomeId;
  rotY: number;
  seaDirX?: number;
  seaDirZ?: number;
}

export const BIOME_ATMOSPHERES: Record<BiomeId, BiomeAtmosphere> = {
  pine: {
    fogColor: 0x8ea6b5,
    fogDensityMul: 1.0,
    hazeColor: 0xdcc0a0,
    hemiTint: 0xffffff,
    particleMode: 'rain',
    label: 'Alpine Pine Valley',
  },
  snow: {
    fogColor: 0xc2d5e8,
    fogDensityMul: 1.24,
    hazeColor: 0xddeaf7,
    hemiTint: 0xd9ecff,
    particleMode: 'snow',
    label: 'Snowy High Peaks',
  },
  swamp: {
    fogColor: 0x4b6a66,
    fogDensityMul: 1.62,
    hazeColor: 0x5d8279,
    hemiTint: 0x8fb0a5,
    particleMode: 'mist',
    label: 'Misty Bog / Swamp',
  },
  desert: {
    fogColor: 0xd6b07f,
    fogDensityMul: 1.15,
    hazeColor: 0xeac288,
    hemiTint: 0xffe4bd,
    particleMode: 'dust',
    label: 'Red-Rock Desert',
  },
  coast: {
    fogColor: 0x8ca9ba,
    fogDensityMul: 1.08,
    hazeColor: 0xb0cadb,
    hemiTint: 0xcbe0ed,
    particleMode: 'spray',
    label: 'Rocky Shoreline',
  },
  ocean: {
    fogColor: 0x6f94ad,
    fogDensityMul: 1.18,
    hazeColor: 0x98bdd4,
    hemiTint: 0xaad0ea,
    particleMode: 'spray',
    label: 'Coastal Sea',
  },
};

// Cached per-seed parameters & generated structures
let cachedHash = -1;
let seededOceanPhase = 0;
let seededTempPhase = 0;
let seededHumPhase = 0;
let cachedPasses: PassDefinition[] = [];
let cachedPois: WorldPoi[] = [];

function ensureCache(): void {
  const h = getWorldSeedHash();
  if (h === cachedHash) return;
  cachedHash = h;

  const rng = createSeededRng('BIOME_LAYOUT_V1');
  seededOceanPhase = rng() * Math.PI * 2;
  seededTempPhase = rng() * Math.PI * 2;
  seededHumPhase = rng() * Math.PI * 2;

  // 4 guaranteed drivable mountain passes (roughly NNE, ESE, SSW, WNW with seeded shift)
  const baseAngles = [0.22, 1.72, 3.24, 4.78];
  const labels = ['North Pass', 'East Pass', 'South Pass', 'West Pass'];
  cachedPasses = baseAngles.map((a, idx) => {
    const ang = a + (rng() - 0.5) * 0.42;
    return {
      angleRad: ang,
      dirX: Math.sin(ang),
      dirZ: -Math.cos(ang),
      label: labels[idx],
    };
  });

  // Reset POIs before running deterministic scan (avoid recursion while height flattens!)
  cachedPois = [];
  generateSeededPois();
}

export function getCorePasses(): readonly PassDefinition[] {
  ensureCache();
  return cachedPasses;
}

export function getWorldPois(): readonly WorldPoi[] {
  ensureCache();
  return cachedPois;
}

/** Pure continuous 4-field biome sampling BEFORE POI flattening */
export function sampleBiomeFields(x: number, z: number): BiomeSample {
  ensureCache();
  const r = Math.hypot(x, z);
  const coreBlend = 1 - smoothstep(CORE_HUB_RADIUS, CORE_BLEND_OUTER, r);

  // Organic domain warp so coastlines and climate zones curve naturally
  const warp = seededDomainWarp2D(x, z, 0.00055, 220, 17);
  const wx = warp.x;
  const wz = warp.z;

  // 1) Continentalness (-1 deep ocean .. +1 inland highlands)
  const contNoise = seededFbm2D(wx * 0.00062 + 3.1, wz * 0.00062 - 4.4, 4, 2);
  // Seeded directional ocean shelf guarantee (rotated per seed, never hardcoded N/S/E/W!)
  const ang = Math.atan2(wx, -wz);
  const shelfWave = Math.cos(ang - seededOceanPhase) * 0.34;
  // Pull outer rim slightly seaward on the shelf side so real coastlines & headlands always exist
  const edgePull = smoothstep(820, 1850, r);
  const contBias = lerp(0.55, 0.16 + shelfWave, edgePull);
  const continentalness = Math.max(-1, Math.min(1, contNoise * 0.72 + contBias));

  // 2) Temperature (0 freezing .. 1 hot arid)
  const tempNoise = seededFbm2D(wx * 0.00052 - 7.8, wz * 0.00052 + 2.9, 3, 29) * 0.5 + 0.5;
  const tempWave = Math.sin(ang - seededTempPhase) * 0.24 * edgePull;
  const temperature = Math.max(0, Math.min(1, tempNoise * 0.78 + 0.12 + tempWave));

  // 3) Humidity (0 arid .. 1 wet bog)
  const humNoise = seededFbm2D(wx * 0.00058 + 9.2, wz * 0.00058 + 5.7, 3, 53) * 0.5 + 0.5;
  const humWave = Math.cos(ang - seededHumPhase) * 0.22 * edgePull;
  const humidity = Math.max(0, Math.min(1, humNoise * 0.78 + 0.11 + humWave));

  // 4) Erosion (0 dramatic cliff peaks .. 1 flat buildable basins/plateaus)
  const erosion = Math.max(
    0,
    Math.min(1, seededFbm2D(wx * 0.00075 - 1.5, wz * 0.00075 - 8.3, 3, 71) * 0.5 + 0.5),
  );

  // Strict biome matrix classification
  let id: BiomeId = 'pine';
  if (coreBlend > 0.55) {
    id = 'pine';
  } else if (continentalness < 0.04) {
    id = 'ocean';
  } else if (continentalness < 0.145) {
    id = 'coast';
  } else {
    // Inland elevation preview for snowline check
    const rawPeak = seededRidgedFbm2D(wx * 0.0014 + 2.2, wz * 0.0014 - 3.6, 4, 97);
    const estMountain = smoothstep(0.32, 0.78, continentalness) * (1 - erosion * 0.55) * rawPeak;
    if (temperature < 0.30 || estMountain > 0.38) {
      id = 'snow';
    } else if (humidity > 0.58 && temperature > 0.34 && continentalness < 0.44) {
      id = 'swamp';
    } else if (temperature > 0.58 && humidity < 0.42) {
      id = 'desert';
    } else {
      id = 'pine';
    }
  }

  return { id, continentalness, temperature, humidity, erosion, coreBlend };
}

/** Pass carving proximity (0 = on pass centerline, 1 = outside pass corridor) */
export function queryPassCorridor(x: number, z: number): { dist: number; passFactor: number } {
  ensureCache();
  const r = Math.hypot(x, z);
  if (r < 320 || r > 1180) return { dist: 9999, passFactor: 0 };

  let bestDist = 9999;
  for (const p of cachedPasses) {
    const proj = x * p.dirX + z * p.dirZ;
    if (proj < 300 || proj > 1140) continue;
    const perp = Math.abs(x * -p.dirZ + z * p.dirX);
    if (perp < bestDist) bestDist = perp;
  }
  const radialFade = smoothstep(380, 560, r) * (1 - smoothstep(880, 1180, r));
  const passFactor = (1 - smoothstep(22, 108, bestDist)) * radialFade;
  return { dist: bestDist, passFactor };
}

function getUnflattenedOuterHeight(x: number, z: number): number {
  const b = sampleBiomeFields(x, z);
  const warp = seededDomainWarp2D(x, z, 0.0011, 85, 113);
  const wx = warp.x;
  const wz = warp.z;

  // Smooth continuous coastal -> inland elevation (ZERO hard step cliffs!)
  const seaToShore = smoothstep(-0.65, 0.04, b.continentalness);
  const shoreToLand = smoothstep(0.03, 0.16, b.continentalness);
  const inlandT = smoothstep(0.14, 0.85, b.continentalness);

  const rolling = seededFbm2D(wx * 0.0024 + 4.1, wz * 0.0024 - 6.3, 4, 131);
  const ridges = seededRidgedFbm2D(wx * 0.0015 - 2.3, wz * 0.0015 + 7.1, 4, 149);

  // Smooth biome weights (never hard if/else cliff walls!)
  const swampW =
    smoothstep(0.50, 0.66, b.humidity) *
    smoothstep(0.28, 0.40, b.temperature) *
    (1 - smoothstep(0.36, 0.56, b.continentalness));
  const desertW =
    smoothstep(0.50, 0.66, b.temperature) *
    (1 - smoothstep(0.34, 0.52, b.humidity));
  const snowW = smoothstep(0.36, 0.22, b.temperature);

  const mountainMask = smoothstep(0.24, 0.72, b.continentalness) * (1.15 - b.erosion * 0.72);
  let peakBoost = 0.92;
  peakBoost = lerp(peakBoost, 1.38, snowW);
  peakBoost = lerp(peakBoost, 0.72, desertW);
  peakBoost = lerp(peakBoost, 0.25, swampW);

  const oceanH = lerp(-18.0, -0.1, seaToShore);
  const shoreH = lerp(-0.1, 7.8, shoreToLand);
  let landH = 7.8 + inlandT * 28.0 + rolling * 14.5 + mountainMask * (26.0 + ridges * 138.0 * peakBoost);

  // Smoothly blend flat soggy swamp pools
  if (swampW > 0.001) {
    const bogPool = seededFbm2D(x * 0.011 + 8.3, z * 0.011 - 2.9, 3, 173);
    const poolCut = smoothstep(-0.18, -0.42, bogPool);
    const bogH = lerp(2.2 + bogPool * 2.4, SEA_LEVEL - 0.45, poolCut);
    landH = lerp(landH, bogH, swampW * 0.78);
  }
  // Smoothly blend terraced desert mesas
  if (desertW > 0.001) {
    const terrace = Math.round(landH / 18.0) * 18.0;
    const mesaBlend = smoothstep(26.0, 56.0, landH) * 0.36;
    landH = lerp(landH, lerp(landH, terrace, mesaBlend) + rolling * 3.5, desertW);
  }

  let h = lerp(oceanH, shoreH, smoothstep(0.0, 0.07, b.continentalness));
  h = lerp(h, landH, smoothstep(0.11, 0.22, b.continentalness));
  return h;
}

function generateSeededPois(): void {
  const rng = createSeededRng('WORLD_POIS_V1');
  const pois: WorldPoi[] = [];

  const isFarEnough = (x: number, z: number, minDist: number): boolean => {
    for (const p of pois) {
      if (Math.hypot(x - p.x, z - p.z) < minDist) return false;
    }
    return true;
  };

  // 1) 1-2 Abandoned Frontier Timber Towns (flat inland desert/meadow, >= 750m from tower)
  const targetTowns = 2;
  const townNames = ['Alder Gulch', 'Copperflat Crossing'];
  for (let attempt = 0; attempt < 240 && pois.filter((p) => p.kind === 'town').length < targetTowns; attempt++) {
    const ang = rng() * Math.PI * 2;
    const rad = 820 + rng() * 880;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (Math.abs(x) > 1760 || Math.abs(z) > 1760) continue;
    if (!isFarEnough(x, z, 620)) continue;

    const b = sampleBiomeFields(x, z);
    if (b.id !== 'desert' && b.id !== 'pine') continue;
    if (b.continentalness < 0.22) continue;

    const hc = getUnflattenedOuterHeight(x, z);
    if (hc < SEA_LEVEL + 6.0 || hc > 82.0) continue;

    // Require flat-enough local slope across town main street
    const hN = getUnflattenedOuterHeight(x, z - 28);
    const hS = getUnflattenedOuterHeight(x, z + 28);
    const hE = getUnflattenedOuterHeight(x + 28, z);
    const hW = getUnflattenedOuterHeight(x - 28, z);
    const spread = Math.max(hN, hS, hE, hW, hc) - Math.min(hN, hS, hE, hW, hc);
    if (spread > 18.0) continue;

    const idx = pois.filter((p) => p.kind === 'town').length;
    pois.push({
      id: `town_${idx}`,
      kind: 'town',
      name: townNames[idx % townNames.length],
      x,
      z,
      padY: Math.max(SEA_LEVEL + 8.5, hc),
      radius: 56,
      biome: b.id,
      rotY: rng() * Math.PI * 2,
    });
  }

  // Fallback town if random seed had unusually steep inland terrain
  if (pois.filter((p) => p.kind === 'town').length === 0) {
    const fallbackAng = seededTempPhase + 0.4;
    const x = Math.cos(fallbackAng) * 980;
    const z = Math.sin(fallbackAng) * 980;
    pois.push({
      id: 'town_0',
      kind: 'town',
      name: townNames[0],
      x,
      z,
      padY: Math.max(SEA_LEVEL + 14.0, getUnflattenedOuterHeight(x, z)),
      radius: 56,
      biome: 'desert',
      rotY: fallbackAng,
    });
  }

  // 2) 1-2 Coastal Lighthouses (STRICTLY on elevated headlands adjacent to real ocean water!)
  const targetLH = 2;
  const lhNames = ['Cape Verdigris Light', 'North Point Beacon'];
  for (let attempt = 0; attempt < 360 && pois.filter((p) => p.kind === 'lighthouse').length < targetLH; attempt++) {
    const ang = rng() * Math.PI * 2;
    const rad = 760 + rng() * 1020;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (Math.abs(x) > 1780 || Math.abs(z) > 1780) continue;
    if (!isFarEnough(x, z, 620)) continue;

    const b = sampleBiomeFields(x, z);
    if (b.continentalness < 0.06 || b.continentalness > 0.24) continue;
    const hc = getUnflattenedOuterHeight(x, z);
    if (hc < SEA_LEVEL + 2.2 || hc > 36.0) continue;

    // Confirm real ocean water exists nearby within 45..135m!
    let seaDirX = 0;
    let seaDirZ = 0;
    let foundWater = false;
    for (let k = 0; k < 8; k++) {
      const ka = (k / 8) * Math.PI * 2;
      const wx = x + Math.cos(ka) * 85;
      const wz = z + Math.sin(ka) * 85;
      if (getUnflattenedOuterHeight(wx, wz) < SEA_LEVEL - 0.5) {
        seaDirX = Math.cos(ka);
        seaDirZ = Math.sin(ka);
        foundWater = true;
        break;
      }
    }
    if (!foundWater) continue;

    const idx = pois.filter((p) => p.kind === 'lighthouse').length;
    pois.push({
      id: `lighthouse_${idx}`,
      kind: 'lighthouse',
      name: lhNames[idx % lhNames.length],
      x,
      z,
      padY: Math.max(SEA_LEVEL + 7.5, hc + 2.5),
      radius: 22,
      biome: 'coast',
      rotY: Math.atan2(seaDirX, seaDirZ),
      seaDirX,
      seaDirZ,
    });
  }

  // Guaranteed shoreline ray-march fallback if random attempts missed a narrow headland (e.g. ALPHA7)
  if (pois.filter((p) => p.kind === 'lighthouse').length === 0) {
    outerSearch: for (let angStep = 0; angStep < 36; angStep++) {
      const ang = seededOceanPhase + (angStep / 36) * Math.PI * 2;
      const dx = Math.sin(ang);
      const dz = -Math.cos(ang);
      for (let rad = 740; rad <= 1840; rad += 35) {
        const x = dx * rad;
        const z = dz * rad;
        const hHere = getUnflattenedOuterHeight(x, z);
        if (hHere < SEA_LEVEL + 0.5 || hHere > 58.0) continue;
        // Check ocean water within 80..220m in ANY outward direction
        for (let k = 0; k < 8; k++) {
          const ka = ang + (k / 8) * Math.PI * 2;
          const kx = Math.sin(ka);
          const kz = -Math.cos(ka);
          if (getUnflattenedOuterHeight(x + kx * 140, z + kz * 140) < SEA_LEVEL - 0.3 ||
              getUnflattenedOuterHeight(x + kx * 210, z + kz * 210) < SEA_LEVEL - 0.5) {
            pois.push({
              id: 'lighthouse_0',
              kind: 'lighthouse',
              name: lhNames[0],
              x,
              z,
              padY: Math.max(SEA_LEVEL + 7.5, Math.min(28.0, hHere + 1.5)),
              radius: 22,
              biome: 'coast',
              rotY: Math.atan2(kx, kz),
              seaDirX: kx,
              seaDirZ: kz,
            });
            break outerSearch;
          }
        }
      }
    }
  }

  // 3) 4-6 Scattered Ranger Camps / Outposts across remote clearings
  const campNames = ['Pine Hollow Camp', 'Warden Cache', 'Elk Creek Post', 'Ridge Outpost', 'Sedge Landing', 'Basalt Watch'];
  for (let attempt = 0; attempt < 260 && pois.filter((p) => p.kind === 'camp').length < 6; attempt++) {
    const ang = rng() * Math.PI * 2;
    const rad = 690 + rng() * 1080;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (Math.abs(x) > 1790 || Math.abs(z) > 1790) continue;
    if (!isFarEnough(x, z, 360)) continue;

    const b = sampleBiomeFields(x, z);
    if (b.id === 'ocean' || b.continentalness < 0.14) continue;
    const hc = getUnflattenedOuterHeight(x, z);
    if (hc < SEA_LEVEL + 2.8 || hc > 105.0) continue;

    const idx = pois.filter((p) => p.kind === 'camp').length;
    pois.push({
      id: `camp_${idx}`,
      kind: 'camp',
      name: campNames[idx % campNames.length],
      x,
      z,
      padY: Math.max(SEA_LEVEL + 3.2, hc),
      radius: 16,
      biome: b.id,
      rotY: rng() * Math.PI * 2,
    });
  }

  cachedPois = pois;
}

/**
 * Unified 4km x 4km World Height Query:
 * - Inside ±545m: exact Ridge 9 Core Hub (`getTerrainHeight`)
 * - 545m..740m: seamless apron stitching + 4 carved drivable mountain passes
 * - Outside 740m: seeded multi-biome terrain + automatic flat POI plateaus
 */
export function getWorldHeight(x: number, z: number): number {
  ensureCache();
  const r = Math.hypot(x, z);
  const coreBlend = 1 - smoothstep(CORE_HUB_RADIUS, CORE_BLEND_OUTER, r);

  // Fast path inside guaranteed core valley hub
  if (coreBlend >= 0.9999) {
    // Still check if carving a pass at outer core edge
    const pass = queryPassCorridor(x, z);
    const coreH = getTerrainHeight(x, z);
    if (pass.passFactor > 0.01) {
      return lerp(coreH, 28.0, pass.passFactor * 0.68);
    }
    return coreH;
  }

  let outerH = getUnflattenedOuterHeight(x, z);

  // Automatic smooth plateau flattening under every seeded POI (towns, lighthouses, camps!)
  for (const poi of cachedPois) {
    const d = Math.hypot(x - poi.x, z - poi.z);
    if (d < poi.radius * 1.95) {
      const f = 1 - smoothstep(poi.radius * 0.72, poi.radius * 1.95, d);
      outerH = lerp(outerH, poi.padY, f);
    }
  }

  if (coreBlend > 0.0001) {
    const coreH = getTerrainHeight(x, z);
    let blended = lerp(outerH, coreH, coreBlend);
    const pass = queryPassCorridor(x, z);
    if (pass.passFactor > 0.01) {
      const passTarget = Math.max(SEA_LEVEL + 14.0, Math.min(blended, blended * 0.64 + 14.0));
      blended = lerp(blended, passTarget, pass.passFactor * 0.50);
    }
    return blended;
  }

  const pass = queryPassCorridor(x, z);
  if (pass.passFactor > 0.01) {
    const passTarget = Math.max(SEA_LEVEL + 14.0, outerH * 0.78 + 8.0);
    outerH = lerp(outerH, passTarget, pass.passFactor * 0.35);
  }
  return outerH;
}

export function getWorldNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 2.0;
  const hL = getWorldHeight(x - e, z);
  const hR = getWorldHeight(x + e, z);
  const hD = getWorldHeight(x, z - e);
  const hU = getWorldHeight(x, z + e);
  return out.set(hL - hR, 2 * e, hD - hU).normalize();
}

export function getBiomeAt(x: number, z: number): BiomeId {
  const r = Math.hypot(x, z);
  if (r <= CORE_HUB_RADIUS) return 'pine';
  const h = getWorldHeight(x, z);
  if (h < SEA_LEVEL + 0.05) return 'ocean';
  const b = sampleBiomeFields(x, z);
  if (b.id === 'ocean') {
    return h < SEA_LEVEL + 6.5 ? 'coast' : 'pine';
  }
  if (h > 106.0) return 'snow';
  return b.id;
}

export function getBiomeColorRGB(biome: BiomeId, height: number, slopeY: number, out: [number, number, number]): void {
  // Grounded natural albedo tint for vertex-shaded outer chunk terrain & topographic map
  if (height < SEA_LEVEL + 0.05) {
    out[0] = 0.22; out[1] = 0.25; out[2] = 0.23; return; // Seabed
  }
  if (slopeY < 0.62) {
    out[0] = 0.36; out[1] = 0.34; out[2] = 0.31; return; // Exposed cliff rock
  }
  switch (biome) {
    case 'snow': {
      const snowMix = smoothstep(0.60, 0.80, slopeY);
      out[0] = lerp(0.38, 0.82, snowMix);
      out[1] = lerp(0.41, 0.86, snowMix);
      out[2] = lerp(0.45, 0.91, snowMix);
      break;
    }
    case 'swamp':
      out[0] = 0.32; out[1] = 0.39; out[2] = 0.28;
      break;
    case 'desert': {
      const redRock = smoothstep(26.0, 52.0, height);
      out[0] = lerp(0.62, 0.54, redRock);
      out[1] = lerp(0.48, 0.31, redRock);
      out[2] = lerp(0.31, 0.20, redRock);
      break;
    }
    case 'coast':
      out[0] = 0.42; out[1] = 0.38; out[2] = 0.32;
      break;
    default: // pine (matched cleanly to core ValleyTerrain warm olive-moss floor!)
      out[0] = 0.31; out[1] = 0.37; out[2] = 0.20;
      break;
  }
}

onWorldSeedChange(() => {
  cachedHash = -1;
  ensureCache();
});
