import * as THREE from 'three';
import { createTerrainPbrMaterial } from '../shaders/terrainShader';
import {
  LAKE_CENTER,
  LAKE_RADIUS_X,
  LAKE_RADIUS_Z,
  LANDMARKS,
  TOWER_GROUND_Y,
  TOWER_POS,
  WATER_LEVEL,
  WORLD_SIZE,
} from './constants';
import { COMPOUND_LAYOUT } from './colliders';
import { fbm2D, lerp, ridgedFbm2D, smoothstep } from './noise';
import type { ProceduralTextureLibrary } from './proceduralTextures';

export type TrailId = 'north' | 'east' | 'south';

export interface RoadQuery {
  distance: number;
  signedOffset: number; // Negative/positive across road width for twin wheel rut math
  trailId?: TrailId | null;
}

// 1) South logging road: clearing -> closed logging gate -> winding descent
const ROAD_CONTROL_POINTS = [
  new THREE.Vector2(0, 38),
  new THREE.Vector2(-10, 82),
  new THREE.Vector2(-48, 148),
  new THREE.Vector2(18, 205),
  new THREE.Vector2(66, 260),
  new THREE.Vector2(-32, 326),
  new THREE.Vector2(-94, 392),
  new THREE.Vector2(28, 466),
  new THREE.Vector2(88, 540),
  new THREE.Vector2(-24, 622),
  new THREE.Vector2(126, 738),
];

// 2) North trail: clearing -> East shore arc (dry land!) -> North Lakeshore Cabin & Dock
const NORTH_TRAIL_CONTROL_POINTS = [
  new THREE.Vector2(0, -22),
  new THREE.Vector2(56, -24),
  new THREE.Vector2(138, -32),
  new THREE.Vector2(236, -80),
  new THREE.Vector2(278, -158),
  new THREE.Vector2(252, -242),
  new THREE.Vector2(174, -296),
  new THREE.Vector2(92, -314),
  new THREE.Vector2(38, -316),
];

// 3) East trail: clearing -> winding ascent -> East Ridge Radio Tower & Generator Shed
const EAST_TRAIL_CONTROL_POINTS = [
  new THREE.Vector2(22, 4),
  new THREE.Vector2(76, 2),
  new THREE.Vector2(146, -8),
  new THREE.Vector2(218, -28),
  new THREE.Vector2(286, -48),
  new THREE.Vector2(342, -60),
];

const roadCurve2D = new THREE.SplineCurve(ROAD_CONTROL_POINTS);
const ROAD_SAMPLES: THREE.Vector2[] = roadCurve2D.getSpacedPoints(145);

const northTrailCurve = new THREE.SplineCurve(NORTH_TRAIL_CONTROL_POINTS);
const NORTH_TRAIL_SAMPLES: THREE.Vector2[] = northTrailCurve.getSpacedPoints(110);

const eastTrailCurve = new THREE.SplineCurve(EAST_TRAIL_CONTROL_POINTS);
const EAST_TRAIL_SAMPLES: THREE.Vector2[] = eastTrailCurve.getSpacedPoints(85);

export const ROAD_HALF_WIDTH = 5.4;
export const TRAIL_HALF_WIDTH = 3.9; // Comfortably wide for Forestry 4x4 Jeep

export function getRoadPoints(): readonly THREE.Vector2[] {
  return ROAD_SAMPLES;
}

export function getTrailPoints(id: TrailId): readonly THREE.Vector2[] {
  if (id === 'north') return NORTH_TRAIL_SAMPLES;
  if (id === 'east') return EAST_TRAIL_SAMPLES;
  return ROAD_SAMPLES;
}

function queryPolyline(x: number, z: number, pts: readonly THREE.Vector2[]): { distance: number; signedOffset: number } {
  let minDistSq = Infinity;
  let signedBest = 9999;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const abx = b.x - a.x;
    const abz = b.y - a.y;
    const abLenSq = abx * abx + abz * abz;
    const t = abLenSq > 0 ? Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.y) * abz) / abLenSq)) : 0;
    const px = a.x + abx * t;
    const pz = a.y + abz * t;
    const dx = x - px;
    const dz = z - pz;
    const dSq = dx * dx + dz * dz;
    if (dSq < minDistSq) {
      minDistSq = dSq;
      const abLen = Math.sqrt(abLenSq) || 1;
      signedBest = (abx * dz - abz * dx) / abLen;
    }
  }
  return { distance: Math.sqrt(minDistSq), signedOffset: signedBest };
}

export function queryRoad(x: number, z: number): RoadQuery {
  if (z < 24 || z > 780 || x < -175 || x > 215) {
    return { distance: 9999, signedOffset: 9999, trailId: null };
  }
  const q = queryPolyline(x, z, ROAD_SAMPLES);
  return { distance: q.distance, signedOffset: q.signedOffset, trailId: 'south' };
}

export function queryTrailNetwork(x: number, z: number): { distance: number; trailId: TrailId | null; signedOffset: number; halfWidth: number } {
  let bestDist = 9999;
  let bestId: TrailId | null = null;
  let bestSigned = 9999;
  let bestHalf = TRAIL_HALF_WIDTH;

  if (x > -24 && x < 310 && z > -340 && z < 10) {
    const qn = queryPolyline(x, z, NORTH_TRAIL_SAMPLES);
    if (qn.distance < bestDist) {
      bestDist = qn.distance;
      bestId = 'north';
      bestSigned = qn.signedOffset;
      bestHalf = TRAIL_HALF_WIDTH;
    }
  }
  if (x > 2 && x < 370 && z > -90 && z < 32) {
    const qe = queryPolyline(x, z, EAST_TRAIL_SAMPLES);
    if (qe.distance < bestDist) {
      bestDist = qe.distance;
      bestId = 'east';
      bestSigned = qe.signedOffset;
      bestHalf = TRAIL_HALF_WIDTH;
    }
  }
  if (z > 24 && z < 440 && x > -145 && x < 110) {
    const qs = queryPolyline(x, z, ROAD_SAMPLES);
    if (qs.distance < bestDist) {
      bestDist = qs.distance;
      bestId = 'south';
      bestSigned = qs.signedOffset;
      bestHalf = ROAD_HALF_WIDTH;
    }
  }

  return { distance: bestDist, trailId: bestId, signedOffset: bestSigned, halfWidth: bestHalf };
}

export function getRoadDistance(x: number, z: number): number {
  return queryRoad(x, z).distance;
}

/**
 * Checks whether (x, z) is inside the soft navigable Ridge 9 valley bounds
 * (clearing + North Cabin trail + East Radio Ridge trail + South Gate clearing).
 */
export function isInsideRidge9Bounds(x: number, z: number): { inside: boolean; clampedX: number; clampedZ: number } {
  const dist = Math.hypot(x - TOWER_POS.x, z - TOWER_POS.z);
  const maxR = 545;
  if (dist <= maxR) {
    return { inside: true, clampedX: x, clampedZ: z };
  }
  const s = maxR / dist;
  return {
    inside: false,
    clampedX: TOWER_POS.x + (x - TOWER_POS.x) * s,
    clampedZ: TOWER_POS.z + (z - TOWER_POS.z) * s,
  };
}

/**
 * Signed lake factor: < 1.0 means inside lake basin shoreline, > 1.0 outside.
 */
export function getLakeNormalizedDistance(x: number, z: number): number {
  const dx = x - LAKE_CENTER.x;
  const dz = z - LAKE_CENTER.z;
  const angle = Math.atan2(dz, dx);
  const wobble =
    0.12 * Math.sin(angle * 3 + 0.6) +
    0.07 * Math.cos(angle * 5 - 1.1) +
    0.07 * fbm2D(x * 0.006, z * 0.006, 2);
  const nx = dx / (LAKE_RADIUS_X * (1 + wobble));
  const nz = dz / (LAKE_RADIUS_Z * (1 + wobble));
  return Math.sqrt(nx * nx + nz * nz);
}

function getBaseTerrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);

  // Subtle valley rolling floor
  const floorNoise = fbm2D(x * 0.0032 + 11.4, z * 0.0032 - 7.1, 4) * 7.2;
  let h = 6.0 + floorNoise;

  // Domain-warped coordinates for dramatic geological ridges & erosion couloirs
  const warpX = fbm2D(x * 0.0018 + 2.4, z * 0.0018 - 5.1, 3) * 145;
  const warpZ = fbm2D(x * 0.0018 - 6.2, z * 0.0018 + 3.8, 3) * 145;
  const wx = x + warpX;
  const wz = z + warpZ;

  // 360° mountain ridges encircling the valley starting past ~270m
  const ringFactor = smoothstep(260, 930, r);
  const ringAngle = Math.atan2(x, -z);
  const ridgeMain = ridgedFbm2D(wx * 0.0020 + 3.1, wz * 0.0020 + 8.7, 5);
  const ridgeCrest = ridgedFbm2D(wx * 0.0044 - 7.2, wz * 0.0044 + 4.5, 4);

  // Subtle radial erosion gullies carving sharp alpine chutes down the mountainsides
  const gullyFreq = 0.011;
  const gully = Math.pow(1 - Math.abs(fbm2D(wx * gullyFreq, wz * gullyFreq, 3)), 2.2);
  const gullyDepth = smoothstep(330, 820, r) * (1 - smoothstep(890, 995, r)) * gully * 28;

  const macroLobe =
    0.76 +
    0.24 * Math.sin(ringAngle * 4 + 0.8) +
    0.16 * Math.cos(ringAngle * 7 - 0.5) +
    0.10 * Math.sin(ringAngle * 3 - 1.2);

  // Slight saddle in the WSW direction (~254°) so golden-hour sun pours into the valley
  const sunAz = (254 * Math.PI) / 180;
  const angDiff = Math.atan2(Math.sin(ringAngle - sunAz), Math.cos(ringAngle - sunAz));
  const sunSaddle = 1.0 - 0.34 * Math.exp(-(angDiff * angDiff) / 0.22);

  const mountainHeight = (152 + ridgeMain * 218 + ridgeCrest * 58) * macroLobe * sunSaddle;
  h += ringFactor * ringFactor * mountainHeight - gullyDepth * ringFactor;

  // Subtle foothill spurs in the mid-distance
  const foothillMask = smoothstep(210, 420, r) * (1 - smoothstep(690, 960, r));
  h += foothillMask * (fbm2D(wx * 0.0055 - 4.2, wz * 0.0055 + 5.3, 3) * 14 + 5);

  // Carve the central flattened basin & alpine lake
  const lakeNorm = getLakeNormalizedDistance(x, z);
  const basinFlatten = 1 - smoothstep(0.85, 1.48, lakeNorm);
  const basinTarget = lerp(3.4, 6.2, smoothstep(0.95, 1.42, lakeNorm));
  h = lerp(h, basinTarget + floorNoise * 0.18, basinFlatten * 0.84);

  if (lakeNorm < 1.16) {
    const bedDepth = lerp(-6.6, 0.2, smoothstep(0.15, 1.0, lakeNorm));
    const shoreBlend = 1 - smoothstep(0.92, 1.16, lakeNorm);
    h = lerp(h, bedDepth + fbm2D(x * 0.02, z * 0.02, 2) * 0.45, shoreBlend);
  }

  // Strictly preserve flattened anchor pads:
  // 1) Central lookout tower & ground compound clearing at (0, 0) — generous breathing room
  const towerDist = Math.hypot(x - TOWER_POS.x, z - TOWER_POS.z);
  const towerPlateau = 1 - smoothstep(26.5, 48.0, towerDist);
  h = lerp(h, TOWER_GROUND_Y, towerPlateau);

  // Subtle flat micro-pads for outer clearing props (bench sits slightly outside main plateau)
  const benchDist = Math.hypot(x - COMPOUND_LAYOUT.overlookBench.x, z - COMPOUND_LAYOUT.overlookBench.z);
  const benchPad = 1 - smoothstep(2.4, 7.5, benchDist);
  h = lerp(h, TOWER_GROUND_Y - 0.15, benchPad * 0.92);

  // 2) North shore cabin pad
  const cabinDist = Math.hypot(x - LANDMARKS.cabin.x, z - LANDMARKS.cabin.z);
  const cabinPad = 1 - smoothstep(12.5, 34.0, cabinDist);
  h = lerp(h, LANDMARKS.cabin.padY, cabinPad);

  // 3) East ridge radio tower shoulder & pad
  const radioDist = Math.hypot(x - LANDMARKS.radioTower.x, z - LANDMARKS.radioTower.z);
  const radioShoulder = 1 - smoothstep(16.0, 125.0, radioDist);
  h = Math.max(h, lerp(h, LANDMARKS.radioTower.padY - 4.0, radioShoulder * 0.92));
  const radioPad = 1 - smoothstep(15.0, 44.0, radioDist);
  h = lerp(h, LANDMARKS.radioTower.padY, radioPad);

  // 4) West cliff overhang bench
  const cliffDist = Math.hypot(x - LANDMARKS.cliffOverhang.x, z - LANDMARKS.cliffOverhang.z);
  const cliffPad = 1 - smoothstep(20.0, 75.0, cliffDist);
  h = lerp(h, LANDMARKS.cliffOverhang.padY, cliffPad * 0.80);

  return h;
}

/**
 * Primary exported height query shared by terrain mesh, lake depth,
 * trees, boulders, tower footings, and landmarks.
 */
export function getTerrainHeight(x: number, z: number): number {
  let h = getBaseTerrainHeight(x, z);

  // Smoothly grade South logging road, North lakeshore trail, and East radio trail into hillsides
  const tq = queryTrailNetwork(x, z);
  const gradePad = tq.halfWidth + 7.5;
  if (tq.distance < gradePad) {
    const smoothT = 1 - smoothstep(tq.halfWidth - 0.5, gradePad, tq.distance);
    const sampleStep = tq.trailId === 'south' ? 5 : 4;
    const localAvg =
      (getBaseTerrainHeight(x + sampleStep, z) +
        getBaseTerrainHeight(x - sampleStep, z) +
        getBaseTerrainHeight(x, z + sampleStep) +
        getBaseTerrainHeight(x, z - sampleStep)) *
      0.25;
    h = lerp(h, localAvg, smoothT * (tq.trailId === 'south' ? 0.78 : 0.72));
  }

  return h;
}

export function getTerrainNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 1.5;
  const hL = getTerrainHeight(x - e, z);
  const hR = getTerrainHeight(x + e, z);
  const hD = getTerrainHeight(x, z - e);
  const hU = getTerrainHeight(x, z + e);
  return out.set(hL - hR, 2 * e, hD - hU).normalize();
}

export interface FootprintSample {
  centerY: number;
  minY: number;
  maxY: number;
  normal: THREE.Vector3;
}

/**
 * Samples terrain heights across a structure's center + perimeter corners so foundations
 * always bury safely past minY (zero floating downhill corners on slopes!).
 */
export function sampleFootprint(
  x: number,
  z: number,
  halfW: number,
  halfD: number,
  rotY = 0,
): FootprintSample {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const centerY = getTerrainHeight(x, z);
  let minY = centerY;
  let maxY = centerY;

  const corners: Array<[number, number]> = [
    [-halfW, -halfD],
    [halfW, -halfD],
    [-halfW, halfD],
    [halfW, halfD],
    [0, -halfD],
    [0, halfD],
    [-halfW, 0],
    [halfW, 0],
  ];
  for (const [lx, lz] of corners) {
    const wx = x + lx * cos + lz * sin;
    const wz = z - lx * sin + lz * cos;
    const hy = getTerrainHeight(wx, wz);
    if (hy < minY) minY = hy;
    if (hy > maxY) maxY = hy;
  }

  return {
    centerY,
    minY,
    maxY,
    normal: getTerrainNormal(x, z),
  };
}

/**
 * Seats an Object3D solidly onto terrain using its footprint sample.
 */
export function seatOnTerrain(
  obj: THREE.Object3D,
  x: number,
  z: number,
  halfW: number,
  halfD: number,
  rotY = 0,
  sinkOffset = 0,
): FootprintSample {
  const fp = sampleFootprint(x, z, halfW, halfD, rotY);
  obj.position.set(x, fp.centerY - sinkOffset, z);
  obj.rotation.y = rotY;
  return fp;
}

function distToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq)) : 0;
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

/**
 * Returns 0..1 clearing trail factor connecting tower stair base -> campfire, 4x4 bay,
 * generator shed, overlook bench, and South logging road head.
 */
export function getCompoundTrailFactor(x: number, z: number): number {
  if (Math.hypot(x, z) > 88) return 0;
  const d = Math.min(
    // Stair base -> campfire
    distToSegment2D(x, z, -2.3, 14.5, COMPOUND_LAYOUT.campfire.x, COMPOUND_LAYOUT.campfire.z),
    // Stair base -> jeep bay -> South logging road head
    distToSegment2D(x, z, -2.3, 14.5, COMPOUND_LAYOUT.jeepBay.x, COMPOUND_LAYOUT.jeepBay.z),
    distToSegment2D(x, z, COMPOUND_LAYOUT.jeepBay.x, COMPOUND_LAYOUT.jeepBay.z, 0, 62),
    // Tower base -> generator shed
    distToSegment2D(x, z, -4.0, 4.0, COMPOUND_LAYOUT.generatorShed.x, COMPOUND_LAYOUT.generatorShed.z),
    // Generator shed -> overlook bench
    distToSegment2D(x, z, COMPOUND_LAYOUT.generatorShed.x, COMPOUND_LAYOUT.generatorShed.z, COMPOUND_LAYOUT.overlookBench.x, COMPOUND_LAYOUT.overlookBench.z),
    // Tower base -> outhouse
    distToSegment2D(x, z, 3.0, 7.0, COMPOUND_LAYOUT.outhouse.x, COMPOUND_LAYOUT.outhouse.z),
    // Clearing hint North toward lake overlook
    distToSegment2D(x, z, 0, -4.5, 0, -34),
  );
  const edgeNoise = fbm2D(x * 0.14 + 2.2, z * 0.14 - 5.1, 2) * 0.65;
  return 1 - smoothstep(1.35 + edgeNoise * 0.45, 3.25 + edgeNoise, d);
}

/**
 * Generates a 512x512 RGBA DataTexture terrain splat map covering the 2000x2000m world:
 * R = seamless logging road + clearing dirt trail mask
 * G = twin damp darker tire rut tracks down the road
 * B = natural moisture / gully drainage darkness
 * A = structure ground-contact clearing dirt pads (tower, cabin, radio shed, compound props)
 */
function createTerrainSplatMap(): THREE.DataTexture {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
  const half = WORLD_SIZE * 0.5;

  for (let iy = 0; iy < size; iy++) {
    const v = iy / (size - 1);
    const z = half - v * WORLD_SIZE;

    for (let ix = 0; ix < size; ix++) {
      const u = ix / (size - 1);
      const x = -half + u * WORLD_SIZE;

      const tq = queryTrailNetwork(x, z);
      const nEdge = fbm2D(x * 0.09 + 4.1, z * 0.09 - 2.3, 2) * 0.95;

      const startFade = tq.trailId === 'south' ? smoothstep(32, 62, z) : 1.0;
      const roadW = tq.halfWidth + nEdge;
      const roadOnly = tq.trailId && tq.distance < roadW + 3.0
        ? (1 - smoothstep(roadW * 0.42, roadW + 2.4, tq.distance)) * startFade * (tq.trailId === 'south' ? 1.0 : 0.92)
        : 0;
      const trailAmt = getCompoundTrailFactor(x, z) * 0.78;
      const roadAmt = Math.max(roadOnly, trailAmt);

      let rutAmt = 0;
      if (roadOnly > 0.25) {
        const rutOffset = tq.trailId === 'south' ? 1.65 : 1.05;
        const rutDist = Math.abs(Math.abs(tq.signedOffset) - rutOffset);
        rutAmt = (1 - smoothstep(0.28, 0.92, rutDist)) * startFade * (tq.trailId === 'south' ? 1.0 : 0.78);
      }

      const elev = getTerrainHeight(x, z);
      const moNoise = fbm2D(x * 0.0085 - 3.7, z * 0.0085 + 6.4, 3) * 0.5 + 0.5;
      const lakeNorm = getLakeNormalizedDistance(x, z);
      const shoreMoist = 1 - smoothstep(0.95, 1.38, lakeNorm);
      const hollowMoist = smoothstep(0.45, 0.85, moNoise) * (1 - smoothstep(35, 110, elev));
      const moist = Math.max(shoreMoist * 0.65, hollowMoist * 0.72);

      const dTower = Math.hypot(x - TOWER_POS.x, z - TOWER_POS.z);
      const dFire = Math.hypot(x - COMPOUND_LAYOUT.campfire.x, z - COMPOUND_LAYOUT.campfire.z);
      const dGen = Math.hypot(x - COMPOUND_LAYOUT.generatorShed.x, z - COMPOUND_LAYOUT.generatorShed.z);
      const dOut = Math.hypot(x - COMPOUND_LAYOUT.outhouse.x, z - COMPOUND_LAYOUT.outhouse.z);
      const dJeep = Math.hypot(x - COMPOUND_LAYOUT.jeepBay.x, z - COMPOUND_LAYOUT.jeepBay.z);
      const dCabin = Math.hypot(x - LANDMARKS.cabin.x, z - LANDMARKS.cabin.z);
      const dRadio = Math.hypot(x - LANDMARKS.radioTower.x, z - LANDMARKS.radioTower.z);
      const pad = Math.max(
        1 - smoothstep(5.5, 14.5, dTower),
        (1 - smoothstep(1.4, 3.8, dFire)) * 0.9,
        (1 - smoothstep(2.4, 5.2, dGen)) * 0.85,
        (1 - smoothstep(1.1, 3.0, dOut)) * 0.78,
        (1 - smoothstep(2.2, 5.2, dJeep)) * 0.72,
        1 - smoothstep(6.0, 15.5, dCabin),
        1 - smoothstep(7.5, 18.0, dRadio),
      );

      const i = (iy * size + ix) * 4;
      data[i] = Math.round(Math.max(0, Math.min(1, roadAmt)) * 255);
      data[i + 1] = Math.round(Math.max(0, Math.min(1, rutAmt)) * 255);
      data[i + 2] = Math.round(Math.max(0, Math.min(1, moist)) * 255);
      data[i + 3] = Math.round(Math.max(0, Math.min(1, pad)) * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a 512x512 RGBA DataTexture packing EXACT 16-bit terrain height + grass mask
 * across the entire 2000x2000m world (no WebGL float-linear extension needed!):
 *   R = height high byte, G = height low byte (decoded over [-12m, 260m] -> ~4mm precision!)
 *   B = grass density mask (0 = excluded: water, road, trails, pads, steep cliffs, treeline)
 *   A = dry/golden meadow tint variation
 */
export function createWorldHeightMaskTexture(): THREE.DataTexture {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
  const half = WORLD_SIZE * 0.5;
  const minH = -12.0;
  const rangeH = 272.0;
  const tmpN = new THREE.Vector3();

  for (let iz = 0; iz < size; iz++) {
    const z = -half + (iz / (size - 1)) * WORLD_SIZE;
    for (let ix = 0; ix < size; ix++) {
      const x = -half + (ix / (size - 1)) * WORLD_SIZE;
      const h = getTerrainHeight(x, z);
      const normH = Math.max(0, Math.min(1, (h - minH) / rangeH));
      const h16 = Math.round(normH * 65535);
      const hi = (h16 >> 8) & 0xff;
      const lo = h16 & 0xff;

      getTerrainNormal(x, z, tmpN);
      const lakeNorm = getLakeNormalizedDistance(x, z);
      const tq = queryTrailNetwork(x, z);
      const trail = getCompoundTrailFactor(x, z);

      let mask = 1.0;
      // Keep out of lake & wet shoreline band
      mask *= smoothstep(1.02, 1.13, lakeNorm);
      mask *= smoothstep(WATER_LEVEL + 0.55, WATER_LEVEL + 1.8, h);
      // Keep off steep rocky cliffs & alpine peaks
      mask *= smoothstep(0.68, 0.88, tmpN.y);
      mask *= 1 - smoothstep(115, 165, h);
      // Keep off South logging road, North lakeshore trail, East radio trail & compound dirt paths
      if (tq.trailId && tq.distance < tq.halfWidth + 2.6) {
        mask *= smoothstep(tq.halfWidth - 0.6, tq.halfWidth + 2.1, tq.distance);
      }
      mask *= 1 - smoothstep(0.28, 0.65, trail);

      // Keep cleanly outside building/structure footprints & stair landing
      const inTower = Math.abs(x - TOWER_POS.x) < 5.0 && Math.abs(z - TOWER_POS.z) < 5.0;
      const inStairs = x > -3.8 && x < 3.4 && z > 3.8 && z < 15.8;
      const inGen = Math.hypot(x - COMPOUND_LAYOUT.generatorShed.x, z - COMPOUND_LAYOUT.generatorShed.z) < 4.2;
      const inOut = Math.hypot(x - COMPOUND_LAYOUT.outhouse.x, z - COMPOUND_LAYOUT.outhouse.z) < 2.2;
      const inFire = Math.hypot(x - COMPOUND_LAYOUT.campfire.x, z - COMPOUND_LAYOUT.campfire.z) < 2.5;
      const inWood = Math.hypot(x - COMPOUND_LAYOUT.woodpile.x, z - COMPOUND_LAYOUT.woodpile.z) < 2.0;
      const inCrate = Math.hypot(x - COMPOUND_LAYOUT.crate.x, z - COMPOUND_LAYOUT.crate.z) < 1.3;
      const inCabin = Math.hypot(x - LANDMARKS.cabin.x, z - LANDMARKS.cabin.z) < 8.5;
      const inRadio = Math.hypot(x - LANDMARKS.radioTower.x, z - LANDMARKS.radioTower.z) < 10.5;
      if (inTower || inStairs || inGen || inOut || inFire || inWood || inCrate || inCabin || inRadio) {
        mask = 0;
      }

      const dryTint = fbm2D(x * 0.022 + 5.1, z * 0.022 - 3.7, 3) * 0.5 + 0.5;

      const idx = (iz * size + ix) * 4;
      data[idx] = hi;
      data[idx + 1] = lo;
      data[idx + 2] = Math.round(Math.max(0, Math.min(1, mask)) * 255);
      data[idx + 3] = Math.round(Math.max(0, Math.min(1, dryTint)) * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.NearestFilter; // Manual bilinear decode in GLSL preserves exact 16-bit height!
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export interface TerrainBundle {
  mesh: THREE.Mesh;
  update: (elapsedTime: number) => void;
  setCloudShadows: (strength: number) => void;
  setHeightFog: (colorHex: number, density: number, topY: number) => void;
  setRainWetness: (rainIntensity: number) => void;
  dispose: () => void;
}

export function createTerrainMesh(
  textures: ProceduralTextureLibrary,
  forestFloor?: import('../engine/assetLoader').ScannedPbrSet,
  dirtTrail?: import('../engine/assetLoader').ScannedPbrSet,
  heightFn: (x: number, z: number) => number = getTerrainHeight,
): TerrainBundle {
  const CORE_SPAN = 1024; // Exact ±512m matching outer 256m chunk grid!
  const segments = 256; // 4.0m vertex spacing (aligns cleanly with outer 32/64-seg chunks)
  const geometry = new THREE.PlaneGeometry(CORE_SPAN, CORE_SPAN, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const pos = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, heightFn(x, z));
  }
  geometry.computeVertexNormals();

  // Build watertight -18m downward vertical skirt along all 4 perimeter edges (outward winding)
  const skirtDepth = 18.0;
  const edgePts: Array<[number, number]> = [];
  const half = CORE_SPAN * 0.5;
  const pushEdge = (x0: number, z0: number, x1: number, z1: number) => {
    for (let s = 0; s < segments; s++) {
      const t0 = s / segments;
      const t1 = (s + 1) / segments;
      edgePts.push([lerp(x0, x1, t0), lerp(z0, z1, t0)]);
      edgePts.push([lerp(x0, x1, t1), lerp(z0, z1, t1)]);
    }
  };
  // Winding so cross(down, edgeDir) points outward
  pushEdge(-half, -half, half, -half); // North (-Z)
  pushEdge(half, -half, half, half); // East (+X)
  pushEdge(half, half, -half, half); // South (+Z)
  pushEdge(-half, half, -half, -half); // West (-X)

  const quadCount = edgePts.length / 2;
  const skirtPos = new Float32Array(quadCount * 6 * 3);
  const skirtNorm = new Float32Array(quadCount * 6 * 3);
  const skirtUv = new Float32Array(quadCount * 6 * 2);
  let si = 0;
  let ui = 0;
  for (let q = 0; q < quadCount; q++) {
    const [x0, z0] = edgePts[q * 2];
    const [x1, z1] = edgePts[q * 2 + 1];
    const y0 = heightFn(x0, z0);
    const y1 = heightFn(x1, z1);
    const yb0 = y0 - skirtDepth;
    const yb1 = y1 - skirtDepth;

    // Outward normal: perpendicular to horizontal edge pointing away from center
    const ex = x1 - x0;
    const ez = z1 - z0;
    const len = Math.hypot(ex, ez) || 1;
    const nx = ez / len;
    const nz = -ex / len;

    // Two outward-facing triangles matching normal (nx, 0, nz)
    const verts: Array<[number, number, number]> = [
      [x0, y0, z0],
      [x1, y1, z1],
      [x0, yb0, z0],
      [x1, y1, z1],
      [x1, yb1, z1],
      [x0, yb0, z0],
    ];
    for (const [vx, vy, vz] of verts) {
      skirtPos[si] = vx;
      skirtPos[si + 1] = vy;
      skirtPos[si + 2] = vz;
      skirtNorm[si] = nx;
      skirtNorm[si + 1] = 0;
      skirtNorm[si + 2] = nz;
      skirtUv[ui] = (vx / WORLD_SIZE) + 0.5;
      skirtUv[ui + 1] = (vz / WORLD_SIZE) + 0.5;
      si += 3;
      ui += 2;
    }
  }
  const skirtGeo = new THREE.BufferGeometry();
  skirtGeo.setAttribute('position', new THREE.BufferAttribute(skirtPos, 3));
  skirtGeo.setAttribute('normal', new THREE.BufferAttribute(skirtNorm, 3));
  skirtGeo.setAttribute('uv', new THREE.BufferAttribute(skirtUv, 2));

  const splatMap = createTerrainSplatMap();
  const terrainMat = createTerrainPbrMaterial(
    splatMap,
    textures.rockDetail,
    textures.groundMicro,
    forestFloor,
    dirtTrail,
  );

  const mesh = new THREE.Mesh(geometry, terrainMat.material);
  mesh.name = 'ValleyTerrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;

  const skirtMesh = new THREE.Mesh(skirtGeo, terrainMat.material);
  skirtMesh.name = 'ValleyTerrainSkirt';
  skirtMesh.receiveShadow = false;
  skirtMesh.castShadow = false;
  mesh.add(skirtMesh);

  // Keep WATER_LEVEL referenced for clarity
  void WATER_LEVEL;

  return {
    mesh,
    update(elapsedTime: number) {
      terrainMat.updateTime(elapsedTime);
    },
    setCloudShadows(strength: number) {
      terrainMat.setCloudShadows(strength);
    },
    setHeightFog(colorHex: number, density: number, topY: number) {
      terrainMat.setHeightFog(colorHex, density, topY);
    },
    setRainWetness(rainIntensity: number) {
      terrainMat.setRainWetness(rainIntensity);
    },
    dispose() {
      splatMap.dispose();
      geometry.dispose();
      skirtGeo.dispose();
      terrainMat.material.dispose();
    },
  };
}
