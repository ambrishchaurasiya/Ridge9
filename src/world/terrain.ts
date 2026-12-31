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
import { fbm2D, lerp, ridgedFbm2D, smoothstep } from './noise';
import type { ProceduralTextureLibrary } from './proceduralTextures';

export interface RoadQuery {
  distance: number;
  signedOffset: number; // Negative/positive across road width for twin wheel rut math
}

// Precomputed winding south logging road polyline for fast deterministic distance queries
const ROAD_CONTROL_POINTS = [
  new THREE.Vector2(0, 56),
  new THREE.Vector2(-12, 92),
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

const roadCurve2D = new THREE.SplineCurve(ROAD_CONTROL_POINTS);
const ROAD_SAMPLES: THREE.Vector2[] = roadCurve2D.getSpacedPoints(140);

export const ROAD_HALF_WIDTH = 5.4;

export function getRoadPoints(): readonly THREE.Vector2[] {
  return ROAD_SAMPLES;
}

export function queryRoad(x: number, z: number): RoadQuery {
  if (z < 34 || z > 780 || x < -175 || x > 215) {
    return { distance: 9999, signedOffset: 9999 };
  }

  let minDistSq = Infinity;
  let signedBest = 9999;

  for (let i = 0; i < ROAD_SAMPLES.length - 1; i++) {
    const a = ROAD_SAMPLES[i];
    const b = ROAD_SAMPLES[i + 1];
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
      const cross = (abx * dz - abz * dx) / abLen;
      signedBest = cross;
    }
  }
  return { distance: Math.sqrt(minDistSq), signedOffset: signedBest };
}

export function getRoadDistance(x: number, z: number): number {
  return queryRoad(x, z).distance;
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
  // 1) Central lookout tower rocky promontory at (0, 0)
  const towerDist = Math.hypot(x - TOWER_POS.x, z - TOWER_POS.z);
  const towerPlateau = 1 - smoothstep(10.5, 42.0, towerDist);
  h = lerp(h, TOWER_GROUND_Y, towerPlateau);

  // 2) North shore cabin pad
  const cabinDist = Math.hypot(x - LANDMARKS.cabin.x, z - LANDMARKS.cabin.z);
  const cabinPad = 1 - smoothstep(11.0, 32.0, cabinDist);
  h = lerp(h, LANDMARKS.cabin.padY, cabinPad);

  // 3) East ridge radio tower shoulder & pad
  const radioDist = Math.hypot(x - LANDMARKS.radioTower.x, z - LANDMARKS.radioTower.z);
  const radioShoulder = 1 - smoothstep(16.0, 125.0, radioDist);
  h = Math.max(h, lerp(h, LANDMARKS.radioTower.padY - 4.0, radioShoulder * 0.92));
  const radioPad = 1 - smoothstep(13.0, 42.0, radioDist);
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

  // Smoothly grade the southern winding logging road into the hillside (zero raised ribbon needed)
  const roadDist = getRoadDistance(x, z);
  if (roadDist < ROAD_HALF_WIDTH + 9.0) {
    const smoothT = 1 - smoothstep(ROAD_HALF_WIDTH - 0.5, ROAD_HALF_WIDTH + 9.0, roadDist);
    const localAvg =
      (getBaseTerrainHeight(x + 5, z) +
        getBaseTerrainHeight(x - 5, z) +
        getBaseTerrainHeight(x, z + 5) +
        getBaseTerrainHeight(x, z - 5)) *
      0.25;
    h = lerp(h, localAvg, smoothT * 0.78);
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

/**
 * Generates a 512x512 RGBA DataTexture terrain splat map covering the 2000x2000m world:
 * R = seamless logging road mask (soft gravel shoulder -> compacted dirt core)
 * G = twin damp darker tire rut tracks down the road
 * B = natural moisture / gully drainage darkness
 * A = structure ground-contact clearing dirt pads (tower, cabin, radio shed)
 */
function createTerrainSplatMap(): THREE.DataTexture {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
  const half = WORLD_SIZE * 0.5;

  for (let iy = 0; iy < size; iy++) {
    // Match UV convention in terrainShader.ts (v=1 -> -Z North, v=0 -> +Z South)
    const v = iy / (size - 1);
    const z = half - v * WORLD_SIZE;

    for (let ix = 0; ix < size; ix++) {
      const u = ix / (size - 1);
      const x = -half + u * WORLD_SIZE;

      const rq = queryRoad(x, z);
      const nEdge = fbm2D(x * 0.09 + 4.1, z * 0.09 - 2.3, 2) * 1.15;

      // Fade road smoothly at its northern trailhead clearing (z ~ 56..86)
      const startFade = smoothstep(54, 82, z);
      const roadW = ROAD_HALF_WIDTH + nEdge;
      const roadAmt = rq.distance < roadW + 3.2
        ? (1 - smoothstep(roadW * 0.42, roadW + 2.8, rq.distance)) * startFade
        : 0;

      // Twin wheel ruts offset ±1.65m from spline center
      let rutAmt = 0;
      if (roadAmt > 0.25) {
        const rutDist = Math.abs(Math.abs(rq.signedOffset) - 1.65);
        rutAmt = (1 - smoothstep(0.32, 1.05, rutDist)) * startFade;
      }

      // Moisture & drainage accumulation near shore hollows and valleys
      const elev = getTerrainHeight(x, z);
      const moNoise = fbm2D(x * 0.0085 - 3.7, z * 0.0085 + 6.4, 3) * 0.5 + 0.5;
      const lakeNorm = getLakeNormalizedDistance(x, z);
      const shoreMoist = 1 - smoothstep(0.95, 1.38, lakeNorm);
      const hollowMoist = smoothstep(0.45, 0.85, moNoise) * (1 - smoothstep(35, 110, elev));
      const moist = Math.max(shoreMoist * 0.65, hollowMoist * 0.72);

      // Ground contact dirt/gravel pads under tower, cabin, and radio shed
      const dTower = Math.hypot(x - TOWER_POS.x, z - TOWER_POS.z);
      const dCabin = Math.hypot(x - LANDMARKS.cabin.x, z - LANDMARKS.cabin.z);
      const dRadio = Math.hypot(x - LANDMARKS.radioTower.x, z - LANDMARKS.radioTower.z);
      const pad = Math.max(
        1 - smoothstep(5.5, 15.5, dTower),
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

export interface TerrainBundle {
  mesh: THREE.Mesh;
  update: (elapsedTime: number) => void;
  setCloudShadows: (strength: number) => void;
  setHeightFog: (colorHex: number, density: number, topY: number) => void;
  setRainWetness: (rainIntensity: number) => void;
  dispose: () => void;
}

export function createTerrainMesh(textures: ProceduralTextureLibrary): TerrainBundle {
  const segments = 260;
  const geometry = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const pos = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, getTerrainHeight(x, z));
  }
  geometry.computeVertexNormals();

  const splatMap = createTerrainSplatMap();
  const terrainMat = createTerrainPbrMaterial(splatMap, textures.rockDetail, textures.groundMicro);

  const mesh = new THREE.Mesh(geometry, terrainMat.material);
  mesh.name = 'ValleyTerrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;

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
      terrainMat.material.dispose();
    },
  };
}
