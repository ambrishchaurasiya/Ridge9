import * as THREE from 'three';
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

export interface RoadSample {
  x: number;
  z: number;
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
const ROAD_SAMPLES: THREE.Vector2[] = roadCurve2D.getSpacedPoints(120);

export const ROAD_HALF_WIDTH = 6.2;

export function getRoadPoints(): readonly THREE.Vector2[] {
  return ROAD_SAMPLES;
}

export function getRoadDistance(x: number, z: number): number {
  // Quick bounding reject for non-south areas
  if (z < 36 || z > 780 || x < -170 || x > 210) return 9999;

  let minDistSq = Infinity;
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
    if (dSq < minDistSq) minDistSq = dSq;
  }
  return Math.sqrt(minDistSq);
}

/**
 * Signed lake factor: < 1.0 means inside lake basin shoreline, > 1.0 outside.
 */
export function getLakeNormalizedDistance(x: number, z: number): number {
  const dx = x - LAKE_CENTER.x;
  const dz = z - LAKE_CENTER.z;
  const angle = Math.atan2(dz, dx);
  const wobble =
    0.11 * Math.sin(angle * 3 + 0.6) +
    0.07 * Math.cos(angle * 5 - 1.1) +
    0.06 * fbm2D(x * 0.006, z * 0.006, 2);
  const nx = dx / (LAKE_RADIUS_X * (1 + wobble));
  const nz = dz / (LAKE_RADIUS_Z * (1 + wobble));
  return Math.sqrt(nx * nx + nz * nz);
}

function getBaseTerrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);

  // Subtle valley rolling floor
  const floorNoise = fbm2D(x * 0.0032 + 11.4, z * 0.0032 - 7.1, 4) * 7.5;
  let h = 6.0 + floorNoise;

  // 360° mountain ridges encircling the valley starting past ~315m
  const ringFactor = smoothstep(265, 930, r);
  const ringAngle = Math.atan2(x, -z); // 0 = N, pi/2 = E, pi = S, -pi/2 = W
  const ridgeDetail = ridgedFbm2D(x * 0.0021 + 3.1, z * 0.0021 + 8.7, 5);
  const macroLobe = 0.72 + 0.28 * Math.sin(ringAngle * 4 + 0.8) + 0.16 * Math.cos(ringAngle * 7 - 0.5);

  // Slight saddle in the WSW direction (~254° = -1.85 rad) so golden-hour sun pours into the valley
  const sunAz = (254 * Math.PI) / 180;
  const angDiff = Math.atan2(Math.sin(ringAngle - sunAz), Math.cos(ringAngle - sunAz));
  const sunSaddle = 1.0 - 0.34 * Math.exp(-(angDiff * angDiff) / 0.22);

  // Second slight rise in north/east so lake + radio tower sit against layered peaks
  const mountainHeight = (165 + ridgeDetail * 210) * macroLobe * sunSaddle;
  h += ringFactor * ringFactor * mountainHeight;

  // Gentle secondary foothill ripples in the mid-distance
  const foothillMask = smoothstep(220, 420, r) * (1 - smoothstep(680, 960, r));
  h += foothillMask * (fbm2D(x * 0.006 - 4.2, z * 0.006 + 5.3, 3) * 14 + 6);

  // Carve the central flattened basin & alpine lake
  const lakeNorm = getLakeNormalizedDistance(x, z);
  const basinFlatten = 1 - smoothstep(0.85, 1.48, lakeNorm);
  const basinTarget = lerp(3.4, 6.2, smoothstep(0.95, 1.42, lakeNorm));
  h = lerp(h, basinTarget + floorNoise * 0.2, basinFlatten * 0.82);

  if (lakeNorm < 1.16) {
    const bedDepth = lerp(-6.6, 0.2, smoothstep(0.15, 1.0, lakeNorm));
    const shoreBlend = 1 - smoothstep(0.92, 1.16, lakeNorm);
    h = lerp(h, bedDepth + fbm2D(x * 0.02, z * 0.02, 2) * 0.45, shoreBlend);
  }

  // Smooth elevated rocky promontory supporting the Ridge 9 lookout tower at (0, 0)
  const towerDist = Math.hypot(x - TOWER_POS.x, z - TOWER_POS.z);
  const towerPlateau = 1 - smoothstep(10.5, 42.0, towerDist);
  h = lerp(h, TOWER_GROUND_Y, towerPlateau);

  // Ensure northern shore cabin pad sits cleanly above water level with a flat yard
  const cabinDist = Math.hypot(x - LANDMARKS.cabin.x, z - LANDMARKS.cabin.z);
  const cabinPad = 1 - smoothstep(11.0, 32.0, cabinDist);
  h = lerp(h, LANDMARKS.cabin.padY, cabinPad);

  // Raise East ridge shoulder for the radio tower (prominent silhouette against eastern peaks)
  const radioDist = Math.hypot(x - LANDMARKS.radioTower.x, z - LANDMARKS.radioTower.z);
  const radioShoulder = 1 - smoothstep(16.0, 125.0, radioDist);
  h = Math.max(h, lerp(h, LANDMARKS.radioTower.padY - 4.0, radioShoulder * 0.92));
  const radioPad = 1 - smoothstep(13.0, 42.0, radioDist);
  h = lerp(h, LANDMARKS.radioTower.padY, radioPad);

  // Sculpt West cliff bench beneath the cantilevered rock overhang
  const cliffDist = Math.hypot(x - LANDMARKS.cliffOverhang.x, z - LANDMARKS.cliffOverhang.z);
  const cliffPad = 1 - smoothstep(20.0, 75.0, cliffDist);
  h = lerp(h, LANDMARKS.cliffOverhang.padY, cliffPad * 0.78);

  return h;
}

/**
 * Primary exported height query shared by terrain mesh, lake depth,
 * trees, rocks, tower footings, and landmarks.
 */
export function getTerrainHeight(x: number, z: number): number {
  let h = getBaseTerrainHeight(x, z);

  // Slightly smooth/flatten terrain along the southern winding logging road
  const roadDist = getRoadDistance(x, z);
  if (roadDist < ROAD_HALF_WIDTH + 9.0) {
    // Keep road gently terraced without deep trenches
    const smoothT = 1 - smoothstep(ROAD_HALF_WIDTH - 0.5, ROAD_HALF_WIDTH + 9.0, roadDist);
    const localAvg =
      (getBaseTerrainHeight(x + 5, z) +
        getBaseTerrainHeight(x - 5, z) +
        getBaseTerrainHeight(x, z + 5) +
        getBaseTerrainHeight(x, z - 5)) *
      0.25;
    h = lerp(h, localAvg, smoothT * 0.72);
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

export function createTerrainMesh(): THREE.Mesh {
  const segments = 220;
  const geometry = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const cSand = new THREE.Color(0xc29e74);
  const cMeadow = new THREE.Color(0x6b7f4b);
  const cForest = new THREE.Color(0x4a613c);
  const cHighForest = new THREE.Color(0x42523a);
  const cRock = new THREE.Color(0x7d7167);
  const cWarmRock = new THREE.Color(0x917a65);
  const cPeak = new THREE.Color(0xb2a596);
  const cRoad = new THREE.Color(0xa67c52);
  const cRoadEdge = new THREE.Color(0x886c4a);
  const cLakeBed = new THREE.Color(0x3a4942);
  const tmpColor = new THREE.Color();
  const tmpNormal = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);
  }

  geometry.computeVertexNormals();

  const normAttr = geometry.attributes.normal as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    tmpNormal.set(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
    const slope = 1 - Math.max(0, tmpNormal.y);
    const variation = fbm2D(x * 0.015, z * 0.015, 2) * 0.5 + 0.5;

    if (y < WATER_LEVEL - 0.6) {
      tmpColor.copy(cLakeBed);
    } else if (y < WATER_LEVEL + 1.45) {
      const t = smoothstep(WATER_LEVEL - 0.6, WATER_LEVEL + 1.45, y);
      tmpColor.copy(cLakeBed).lerp(cSand, t);
    } else if (y < 24) {
      const t = smoothstep(1.45, 22, y);
      tmpColor.copy(cSand).lerp(cMeadow, smoothstep(1.45, 6.2, y));
      tmpColor.lerp(cForest, t * 0.55);
    } else if (y < 95) {
      const t = smoothstep(24, 95, y);
      tmpColor.copy(cForest).lerp(cHighForest, t);
    } else {
      const t = smoothstep(95, 210, y);
      tmpColor.copy(cHighForest).lerp(cRock, t * 0.85);
      tmpColor.lerp(cPeak, smoothstep(175, 275, y) * 0.65);
    }

    // Rock exposure on steeper cliffs and tower promontory edge
    const rockMix = smoothstep(0.18, 0.42, slope);
    if (rockMix > 0.01) {
      const rockTone = variation > 0.5 ? cWarmRock : cRock;
      tmpColor.lerp(rockTone, rockMix * 0.88);
    }

    // Subtle organic meadow variation
    const tint = (variation - 0.5) * 0.06;
    tmpColor.offsetHSL(0, tint * 0.4, tint);

    // Highlight rocky gravel pad under the lookout tower
    const towerDist = Math.hypot(x - TOWER_POS.x, z - TOWER_POS.z);
    if (towerDist < 15.5) {
      const padMix = 1 - smoothstep(6.5, 15.5, towerDist);
      tmpColor.lerp(cWarmRock, padMix * 0.65);
    }

    // Highlight cabin dirt clearing
    const cabinDist = Math.hypot(x - LANDMARKS.cabin.x, z - LANDMARKS.cabin.z);
    if (cabinDist < 15) {
      tmpColor.lerp(cRoadEdge, (1 - smoothstep(6.0, 15.0, cabinDist)) * 0.42);
    }

    // Warm ochre winding dirt logging road
    const roadDist = getRoadDistance(x, z);
    if (roadDist < ROAD_HALF_WIDTH + 3.5 && y > WATER_LEVEL + 0.5) {
      const coreMix = 1 - smoothstep(ROAD_HALF_WIDTH * 0.55, ROAD_HALF_WIDTH + 0.6, roadDist);
      const shoulderMix = 1 - smoothstep(ROAD_HALF_WIDTH, ROAD_HALF_WIDTH + 3.5, roadDist);
      tmpColor.lerp(cRoadEdge, shoulderMix * 0.58);
      tmpColor.lerp(cRoad, coreMix * 0.92);
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'ValleyTerrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}
