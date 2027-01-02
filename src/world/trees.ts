import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createTriplanarRockMaterial } from '../shaders/triplanarRockShader';
import { COMPOUND_LAYOUT, type SpatialColliderGrid } from './colliders';
import { LANDMARKS, TOWER_POS, WATER_LEVEL } from './constants';
import { mulberry32 } from './noise';
import type { ProceduralTextureLibrary } from './proceduralTextures';
import {
  ROAD_HALF_WIDTH,
  getCompoundTrailFactor,
  getLakeNormalizedDistance,
  getRoadDistance,
  getTerrainHeight,
  getTerrainNormal,
  queryTrailNetwork,
} from './terrain';

export interface SharedTreeAssets {
  spruceTrunkGeo: THREE.BufferGeometry;
  spruceFoliageGeo: THREE.BufferGeometry;
  pineTrunkGeo: THREE.BufferGeometry;
  pineFoliageGeo: THREE.BufferGeometry;
  snagGeo: THREE.BufferGeometry;
  barkMat: THREE.MeshStandardMaterial;
  snagMat: THREE.MeshStandardMaterial;
  foliageMat: THREE.MeshStandardMaterial;
  snowFoliageMat: THREE.MeshStandardMaterial;
  swampFoliageMat: THREE.MeshStandardMaterial;
}

export interface ForestBundle {
  group: THREE.Group;
  treeCount: number;
  clutterCount: number;
  sharedAssets: SharedTreeAssets;
  applySss: (lightDir: THREE.Vector3, colorHex: number, strength: number) => void;
  updateWind: (elapsedTime: number, windStrength: number) => void;
  dispose: () => void;
}

/**
 * Creates a curved, slightly V-folded alpha-cut conifer branch frond card.
 * UV convention matches pineFrondMap (v=0 woody stem at trunk -> v=1 outer needle tip).
 */
function createBranchCardGeometry(
  width: number,
  length: number,
  droop: number,
  innerDarkness: number,
): THREE.BufferGeometry {
  // 1x2 segments = 4 tris/card (3x lighter than 2x3 while keeping graceful arch & droop!)
  const geo = new THREE.PlaneGeometry(width, length, 1, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const v = uv.getY(i); // 0 = base near trunk, 1 = tip
    const z = v * length;
    const arch = Math.sin(v * Math.PI) * length * 0.08;
    const y = arch - v * v * droop + Math.abs(x) * 0.06;
    pos.setXYZ(i, x, y, z);

    const shade = innerDarkness + (1 - innerDarkness) * Math.pow(v, 0.68);
    colors[i * 3] = shade * 0.96;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade * 0.92;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildConiferArchetype(
  seed: number,
  height: number,
  baseRadius: number,
  whorls: number,
  cardsPerWhorl: number,
  boughSpread: number,
  droopFactor: number,
  startHeightFrac: number,
): { trunkGeo: THREE.BufferGeometry; foliageGeo: THREE.BufferGeometry } {
  const rng = mulberry32(seed);

  const trunkGeo = new THREE.CylinderGeometry(0.055, baseRadius, height + 1.0, 5, 2);
  trunkGeo.translate(0, (height - 1.0) * 0.5, 0);

  const cards: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);

  for (let w = 0; w < whorls; w++) {
    const t = w / Math.max(1, whorls - 1);
    const wy = height * (startHeightFrac + t * (0.91 - startHeightFrac));
    const envelope = Math.pow(1 - t, 0.72);
    const frondLen = boughSpread * (0.34 + 0.66 * envelope) * (0.92 + rng() * 0.18);
    const frondW = frondLen * (1.06 + (1 - t) * 0.24); // Fuller overlapping silhouettes!
    const droop = frondLen * droopFactor * (0.4 + 0.5 * (1 - t));
    const count = Math.max(3, Math.round(cardsPerWhorl - t * 1.1));
    const baseAngle = w * 1.13 + rng() * 0.4;

    for (let c = 0; c < count; c++) {
      const ang = baseAngle + (c / count) * Math.PI * 2 + (rng() - 0.5) * 0.30;
      const pitchDown = 0.16 + (1 - t) * 0.22 + (rng() - 0.5) * 0.12;
      const roll = (rng() - 0.5) * 0.16;
      const card = createBranchCardGeometry(frondW, frondLen, droop, 0.56 + t * 0.22);

      euler.set(pitchDown, ang, roll, 'YXZ');
      quat.setFromEuler(euler);
      pos.set(Math.sin(ang) * 0.08, wy + (rng() - 0.5) * 0.22, Math.cos(ang) * 0.08);
      mat4.compose(pos, quat, scale);
      card.applyMatrix4(mat4);
      cards.push(card);
    }
  }

  // Crossed vertical spire leader cards at top so silhouettes end cleanly
  for (let i = 0; i < 2; i++) {
    const topCard = createBranchCardGeometry(boughSpread * 0.42, height * 0.17, 0.05, 0.72);
    euler.set(-Math.PI / 2, i * (Math.PI / 2), 0, 'YXZ');
    quat.setFromEuler(euler);
    pos.set(0, height * 0.87, 0);
    mat4.compose(pos, quat, scale);
    topCard.applyMatrix4(mat4);
    cards.push(topCard);
  }

  const foliageGeo = mergeGeometries(cards, false);
  cards.forEach((g) => g.dispose());
  if (!foliageGeo) {
    throw new Error('Failed to merge conifer foliage geometries.');
  }

  return { trunkGeo, foliageGeo };
}

function buildSnagArchetype(seed: number): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const mainH = 10.6;
  const trunk = new THREE.CylinderGeometry(0.08, 0.34, mainH + 1.0, 6, 4);
  trunk.translate(0, (mainH - 1.0) * 0.5, 0);
  // Subtle wind-bent bow
  const tPos = trunk.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tPos.count; i++) {
    const y = tPos.getY(i);
    tPos.setX(i, tPos.getX(i) + Math.pow(Math.max(0, y / mainH), 1.8) * 0.65);
  }
  trunk.computeVertexNormals();
  parts.push(trunk);

  // Bare crooked stubs
  const mat4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3(1, 1, 1);
  for (let b = 0; b < 5; b++) {
    const bh = 3.6 + b * 1.45 + rng() * 0.4;
    const len = 1.6 + (1 - b / 5) * 1.3 + rng() * 0.5;
    const limb = new THREE.CylinderGeometry(0.028, 0.085, len, 5);
    limb.translate(0, len * 0.5, 0);
    const yaw = b * 2.15 + rng() * 0.6;
    e.set(0.85 + rng() * 0.35, yaw, 0, 'YXZ');
    q.setFromEuler(e);
    const px = Math.pow(Math.max(0, bh / mainH), 1.8) * 0.65;
    mat4.compose(new THREE.Vector3(px, bh, 0), q, s);
    limb.applyMatrix4(mat4);
    parts.push(limb);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  if (!merged) throw new Error('Failed to merge snag geometry.');
  return merged;
}

function buildCrossedTuftGeometry(width: number, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(width, height, 1, 2);
    p.translate(0, height * 0.44, 0);
    // Slight outward droop at top edge
    const pos = p.attributes.position as THREE.BufferAttribute;
    const uv = p.attributes.uv as THREE.BufferAttribute;
    for (let v = 0; v < pos.count; v++) {
      const vt = uv.getY(v);
      pos.setZ(v, pos.getZ(v) + vt * vt * 0.14);
    }
    p.rotateY((i / 3) * Math.PI);
    p.computeVertexNormals();
    parts.push(p);
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  if (!merged) throw new Error('Failed to merge ground clutter tuft geometry.');
  return merged;
}

interface TreePlacement {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  rotY: number;
  leanX: number;
  leanZ: number;
  tint: number;
}

export function createForestAndRocks(
  textures: ProceduralTextureLibrary,
  colliderGrid?: SpatialColliderGrid,
): ForestBundle {
  const group = new THREE.Group();
  group.name = 'ForestAndRocks';
  const rng = mulberry32(90210);
  const tmpNormal = new THREE.Vector3();

  // Strict sightline clearing so NO tree blocks landmarks or ground compound from the catwalk
  const isClearCorridor = (x: number, z: number): boolean => {
    if (Math.hypot(x - TOWER_POS.x, z - TOWER_POS.z) < 33) return true;
    // Ground overlook bench & trail view toward lake
    if (Math.hypot(x - COMPOUND_LAYOUT.overlookBench.x, z - COMPOUND_LAYOUT.overlookBench.z) < 10.5) return true;
    if (getCompoundTrailFactor(x, z) > 0.15) return true;

    // North shore cabin yard + direct lake-side sightline strip
    if (Math.hypot(x - LANDMARKS.cabin.x, z - LANDMARKS.cabin.z) < 25) return true;
    if (z < -230 && z > -350 && Math.abs(x - LANDMARKS.cabin.x) < 22) return true;

    // East radio tower pad + narrow tower->radio sightline corridor
    if (Math.hypot(x - LANDMARKS.radioTower.x, z - LANDMARKS.radioTower.z) < 32) return true;
    const rx = LANDMARKS.radioTower.x;
    const rz = LANDMARKS.radioTower.z;
    const rLenSq = rx * rx + rz * rz;
    const rt = Math.max(0, Math.min(1, (x * rx + z * rz) / rLenSq));
    if (rt > 0.16 && rt < 1.0) {
      const distToLine = Math.hypot(x - rt * rx, z - rt * rz);
      if (distToLine < 21) return true;
    }

    // West cliff face & overhang apron
    if (Math.hypot(x - LANDMARKS.cliffOverhang.x, z - LANDMARKS.cliffOverhang.z) < 42) return true;
    if (x < -190 && x > -340 && Math.abs(z - LANDMARKS.cliffOverhang.z) < 32) return true;

    // All 3 connected drivable trails (North Cabin, East Radio Tower, South Logging Road) + gate sightline
    const tq = queryTrailNetwork(x, z);
    if (tq.trailId && tq.distance < tq.halfWidth + 4.8) return true;
    if (z > 40 && z < 165 && Math.abs(x) < 16) return true;

    // Lake & wet shoreline band
    if (getLakeNormalizedDistance(x, z) < 1.08) return true;

    return false;
  };

  const sprucePlacements: TreePlacement[] = [];
  const pinePlacements: TreePlacement[] = [];
  const snagPlacements: TreePlacement[] = [];

  const maxAttempts = 12000;
  const targetTotal = 2850;

  for (let i = 0; i < maxAttempts && sprucePlacements.length + pinePlacements.length + snagPlacements.length < targetTotal; i++) {
    // Rich forest density from mid-valley out onto surrounding ridge shoulders
    const angle = rng() * Math.PI * 2;
    const radius = 26 + Math.pow(rng(), 0.66) * 510;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (Math.max(Math.abs(x), Math.abs(z)) > 504) continue;

    if (isClearCorridor(x, z)) continue;

    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 1.45 || y > 152) continue;

    getTerrainNormal(x, z, tmpNormal);
    if (tmpNormal.y < 0.72) continue; // Keep sheer granite cliffs bare

    const p: TreePlacement = {
      x,
      y: y - 0.35, // Slight root embed so zero floating trunks on slopes
      z,
      scaleX: 0.80 + rng() * 0.56,
      scaleY: 0.82 + rng() * 0.68,
      rotY: rng() * Math.PI * 2,
      leanX: (rng() - 0.5) * 0.06,
      leanZ: (rng() - 0.5) * 0.06,
      tint: rng(),
    };

    const pick = rng();
    if (pick < 0.062) {
      snagPlacements.push(p);
    } else if (y > 42 || pick < 0.54) {
      sprucePlacements.push(p);
    } else {
      pinePlacements.push(p);
    }
  }

  // Scenic wind-bent pines & spruce crowning the West cliff top rim
  const cliffRimPositions: Array<[number, number, number]> = [
    [-334, 14, 0.85], [-348, 32, 1.0], [-338, 56, 0.92],
    [-324, 66, 0.88], [-302, 62, 0.82], [-356, 20, 0.96],
  ];
  for (const [cx, cz, sc] of cliffRimPositions) {
    const cy = getTerrainHeight(cx, cz);
    sprucePlacements.push({
      x: cx, y: cy - 0.3, z: cz, scaleX: sc, scaleY: sc * 0.95, rotY: rng() * Math.PI * 2,
      leanX: 0.06, leanZ: (rng() - 0.5) * 0.05, tint: 0.3 + rng() * 0.4,
    });
  }

  // Build 3 procedural conifer archetypes
  const spruce = buildConiferArchetype(1101, 13.8, 0.34, 8, 5, 3.6, 0.38, 0.16);
  const pine = buildConiferArchetype(2202, 11.4, 0.38, 6, 6, 4.3, 0.24, 0.22);
  const snagGeo = buildSnagArchetype(3303);

  const barkMat = new THREE.MeshStandardMaterial({
    map: textures.bark.map,
    roughnessMap: textures.bark.roughnessMap,
    normalMap: textures.bark.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 1.0,
    metalness: 0.0,
  });

  const snagMat = new THREE.MeshStandardMaterial({
    map: textures.bark.map,
    color: 0x9b8e80, // Sun-bleached deadwood silver-brown
    roughness: 0.95,
    metalness: 0.0,
  });

  const sssLightDir = { value: new THREE.Vector3(-0.9, 0.22, 0.28).normalize() };
  const sssColor = { value: new THREE.Color(0xffc268) };
  const sssStrength = { value: 0.48 };
  const windTime = { value: 0 };
  const windStrength = { value: 0.35 };

  const attachFoliageSss = (mat: THREE.MeshStandardMaterial, cacheKey: string, factor: number, swayAmp = 0.28) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSssLightDir = sssLightDir;
      shader.uniforms.uSssColor = sssColor;
      shader.uniforms.uSssStrength = sssStrength;
      shader.uniforms.uSssFactor = { value: factor };
      shader.uniforms.uWindTime = windTime;
      shader.uniforms.uWindStrength = windStrength;
      shader.uniforms.uSwayAmp = { value: swayAmp };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform float uWindTime;
          uniform float uWindStrength;
          uniform float uSwayAmp;
          varying vec3 vFolWorldPos;
          `,
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
          #include <begin_vertex>
          // Lightweight GPU wind sway anchored at base, growing smoothly toward crown/blade tips
          float r9Phase = 0.0;
          #ifdef USE_INSTANCING
            r9Phase = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
          #endif
          float r9H = max(0.0, transformed.y);
          float r9Weight = smoothstep(0.0, uSwayAmp > 0.2 ? 12.0 : 0.9, r9H);
          float r9Gust = sin(uWindTime * (1.25 + uWindStrength * 0.75) + r9Phase)
                       + 0.45 * sin(uWindTime * 2.6 + r9Phase * 1.9);
          float r9Disp = r9Gust * uSwayAmp * (0.3 + uWindStrength * 0.85) * r9Weight;
          transformed.x += r9Disp;
          transformed.z += r9Disp * 0.55;
          `,
        )
        .replace(
          '#include <worldpos_vertex>',
          /* glsl */ `
          #include <worldpos_vertex>
          vec4 fPos = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            fPos = instanceMatrix * fPos;
          #endif
          vFolWorldPos = (modelMatrix * fPos).xyz;
          `,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform vec3 uSssLightDir;
          uniform vec3 uSssColor;
          uniform float uSssStrength;
          uniform float uSssFactor;
          varying vec3 vFolWorldPos;
          `,
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `
          #include <emissivemap_fragment>
          // Subtle view-dependent backlit translucency (SSS wrap lighting) — warm rim glow through needles
          vec3 fViewDir = normalize(vFolWorldPos - cameraPosition);
          float backScatter = pow(clamp(dot(fViewDir, normalize(uSssLightDir)), 0.0, 1.0), 3.2);
          float wrapGlow = 0.22 + 0.78 * backScatter;
          totalEmissiveRadiance += diffuseColor.rgb * uSssColor * (wrapGlow * uSssStrength * uSssFactor * 0.72);
          `,
        );
    };
    mat.customProgramCacheKey = () => `${cacheKey}-wind-v2`;
  };

  const foliageMat = new THREE.MeshStandardMaterial({
    map: textures.pineFrondMap,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.0,
  });
  attachFoliageSss(foliageMat, 'ridge9-foliage-sss-v1', 1.0, 0.42);

  // Outer biome variants sharing the EXACT same pineFrondMap (zero extra VRAM!)
  const snowFoliageMat = new THREE.MeshStandardMaterial({
    color: 0xd9e8f2,
    map: textures.pineFrondMap,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.0,
  });
  attachFoliageSss(snowFoliageMat, 'ridge9-foliage-snow-sss-v1', 0.65, 0.36);

  const swampFoliageMat = new THREE.MeshStandardMaterial({
    color: 0x627358,
    map: textures.pineFrondMap,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.0,
  });
  attachFoliageSss(swampFoliageMat, 'ridge9-foliage-swamp-sss-v1', 0.55, 0.34);

  const dummy = new THREE.Object3D();
  const cDeep = new THREE.Color(0x526b48);
  const cMid = new THREE.Color(0x6c8856);
  const cWarm = new THREE.Color(0x889958);
  const cAutumn = new THREE.Color(0x9b8848);
  const tmpCol = new THREE.Color();

  const populateConifers = (
    name: string,
    trunkGeo: THREE.BufferGeometry,
    foliageGeo: THREE.BufferGeometry,
    placements: TreePlacement[],
  ) => {
    const trunkInst = new THREE.InstancedMesh(trunkGeo, barkMat, placements.length);
    const folInst = new THREE.InstancedMesh(foliageGeo, foliageMat, placements.length);
    trunkInst.name = `${name}Trunks`;
    folInst.name = `${name}Foliage`;

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.leanX, p.rotY, p.leanZ);
      dummy.scale.set(p.scaleX, p.scaleY, p.scaleX);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      folInst.setMatrixAt(i, dummy.matrix);

      // Subtle natural forest tint diversity
      if (p.tint < 0.45) tmpCol.copy(cDeep).lerp(cMid, p.tint / 0.45);
      else if (p.tint < 0.92) tmpCol.copy(cMid).lerp(cWarm, (p.tint - 0.45) / 0.47);
      else tmpCol.copy(cWarm).lerp(cAutumn, (p.tint - 0.92) / 0.08);
      folInst.setColorAt(i, tmpCol);

      // Register solid trunk cylinder collider scaled accurately by tree archetype/scale
      const baseTrunkR = name === 'RidgeSpruce' ? 0.56 : 0.64;
      colliderGrid?.addCircle(p.x, p.z, baseTrunkR * p.scaleX);
    }

    trunkInst.instanceMatrix.needsUpdate = true;
    folInst.instanceMatrix.needsUpdate = true;
    if (folInst.instanceColor) folInst.instanceColor.needsUpdate = true;

    trunkInst.receiveShadow = true;
    folInst.receiveShadow = true;
    // Keep shadow maps ultra-fast while grounding nearby lookouts
    trunkInst.castShadow = false;
    folInst.castShadow = false;
    group.add(trunkInst, folInst);
  };

  populateConifers('RidgeSpruce', spruce.trunkGeo, spruce.foliageGeo, sprucePlacements);
  populateConifers('ValleyPine', pine.trunkGeo, pine.foliageGeo, pinePlacements);

  const snagInst = new THREE.InstancedMesh(snagGeo, snagMat, snagPlacements.length);
  snagInst.name = 'WeatheredSnags';
  for (let i = 0; i < snagPlacements.length; i++) {
    const p = snagPlacements[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(p.leanX * 1.6, p.rotY, p.leanZ * 1.6);
    dummy.scale.set(p.scaleX, p.scaleY * 0.95, p.scaleX);
    dummy.updateMatrix();
    snagInst.setMatrixAt(i, dummy.matrix);
    colliderGrid?.addCircle(p.x, p.z, 0.48 * p.scaleX);
  }
  snagInst.instanceMatrix.needsUpdate = true;
  snagInst.receiveShadow = true;
  group.add(snagInst);

  // ---------------------------------------------------------------------------
  // Instanced Angular Faceted Boulders using Triplanar Granite PBR Shader
  // ---------------------------------------------------------------------------
  const rockBaseGeo = new THREE.IcosahedronGeometry(1.0, 1);
  const rPos = rockBaseGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    const vz = rPos.getZ(i);
    const chisel = 0.82 + 0.24 * Math.sin(vx * 3.8 + vy * 2.1) * Math.cos(vz * 3.1 - vx * 1.4);
    rPos.setXYZ(i, vx * chisel * 1.18, vy * chisel * 0.72, vz * chisel);
  }
  const rockGeo = rockBaseGeo.toNonIndexed();
  rockBaseGeo.dispose();
  rockGeo.computeVertexNormals();

  const rockMat = createTriplanarRockMaterial(textures.rockDetail, textures.groundMicro, {
    scale: 0.22,
    mossTop: true,
    undersideDarken: false,
  });

  const rockSpecs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number; shade: number }> = [];

  const isNearCompoundProp = (x: number, z: number): boolean => {
    if (Math.hypot(x - TOWER_POS.x, z - TOWER_POS.z) < 26.0) return true;
    if (getCompoundTrailFactor(x, z) > 0.1) return true;
    if (Math.hypot(x - COMPOUND_LAYOUT.generatorShed.x, z - COMPOUND_LAYOUT.generatorShed.z) < 6.0) return true;
    if (Math.hypot(x - COMPOUND_LAYOUT.outhouse.x, z - COMPOUND_LAYOUT.outhouse.z) < 4.5) return true;
    if (Math.hypot(x - COMPOUND_LAYOUT.campfire.x, z - COMPOUND_LAYOUT.campfire.z) < 5.0) return true;
    if (Math.hypot(x - COMPOUND_LAYOUT.jeepBay.x, z - COMPOUND_LAYOUT.jeepBay.z) < 6.5) return true;
    if (Math.hypot(x - COMPOUND_LAYOUT.overlookBench.x, z - COMPOUND_LAYOUT.overlookBench.z) < 5.0) return true;
    const tq = queryTrailNetwork(x, z);
    if (tq.trailId && tq.distance < tq.halfWidth + 2.8) return true;
    return false;
  };

  // Ring of granite boulders edging the expanded lookout clearing (never blocking trails or buildings!)
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 + rng() * 0.18;
    const rad = 28.0 + rng() * 14;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    if (isNearCompoundProp(x, z)) continue;
    const y = getTerrainHeight(x, z);
    const s = 1.0 + rng() * 1.9;
    rockSpecs.push({
      x, y: y - s * 0.44, z,
      sx: s * (0.9 + rng() * 0.55), sy: s * (0.65 + rng() * 0.42), sz: s * (0.85 + rng() * 0.5),
      rx: rng() * 0.35, ry: rng() * Math.PI * 2, rz: rng() * 0.35,
      shade: 0.86 + rng() * 0.24,
    });
  }

  // Wet shoreline boulders hugging the lake perimeter
  for (let i = 0; i < 115; i++) {
    const a = rng() * Math.PI * 2;
    const distScale = 0.94 + rng() * 0.14;
    const x = Math.cos(a) * 230 * distScale;
    const z = -168 + Math.sin(a) * 120 * distScale;
    const tqShore = queryTrailNetwork(x, z);
    if (tqShore.trailId && tqShore.distance < tqShore.halfWidth + 2.5) continue;
    if (Math.abs(x - LANDMARKS.cabin.x) < 16 && z < -250) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL - 0.8 || y > WATER_LEVEL + 4.8) continue;
    const s = 0.75 + rng() * 2.5;
    rockSpecs.push({
      x, y: y - s * 0.46, z,
      sx: s * (1.0 + rng() * 0.65), sy: s * (0.6 + rng() * 0.42), sz: s * (0.9 + rng() * 0.55),
      rx: rng() * 0.35, ry: rng() * Math.PI * 2, rz: rng() * 0.35,
      shade: y < WATER_LEVEL + 1.0 ? 0.58 + rng() * 0.15 : 0.84 + rng() * 0.28,
    });
  }

  // Talus boulders tumbled beneath the West cliff overhang
  for (let i = 0; i < 55; i++) {
    const x = LANDMARKS.cliffOverhang.x + 12 + rng() * 64;
    const z = LANDMARKS.cliffOverhang.z + (rng() - 0.5) * 92;
    const y = getTerrainHeight(x, z);
    const s = 1.6 + rng() * 4.4;
    rockSpecs.push({
      x, y: y - s * 0.48, z,
      sx: s * (1.0 + rng() * 0.65), sy: s * (0.62 + rng() * 0.48), sz: s * (0.85 + rng() * 0.6),
      rx: rng() * 0.4, ry: rng() * Math.PI * 2, rz: rng() * 0.4,
      shade: 0.82 + rng() * 0.28,
    });
  }

  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockSpecs.length);
  rockInst.name = 'ValleyBoulders';
  const rCol = new THREE.Color();
  for (let i = 0; i < rockSpecs.length; i++) {
    const r = rockSpecs[i];
    dummy.position.set(r.x, r.y, r.z);
    dummy.rotation.set(r.rx, r.ry, r.rz);
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);
    rCol.setRGB(r.shade, r.shade * 0.98, r.shade * 0.94);
    rockInst.setColorAt(i, rCol);
    // Register solid boulder collision cylinder
    colliderGrid?.addCircle(r.x, r.z, Math.max(r.sx, r.sz) * 0.82);
  }
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.receiveShadow = true;
  rockInst.castShadow = false;
  group.add(rockInst);

  // ---------------------------------------------------------------------------
  // Instanced Low Ferns & Alpine Grass Tufts (shoreline, clearings, road shoulders)
  // ---------------------------------------------------------------------------
  const fernGeo = buildCrossedTuftGeometry(1.75, 1.05);
  const grassGeo = buildCrossedTuftGeometry(1.45, 0.92);

  const fernMat = new THREE.MeshStandardMaterial({
    map: textures.fernTuftMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.88,
    metalness: 0.0,
  });
  attachFoliageSss(fernMat, 'ridge9-fern-sss-v1', 0.85, 0.11);
  const grassMat = new THREE.MeshStandardMaterial({
    map: textures.grassTuftMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0.0,
  });
  attachFoliageSss(grassMat, 'ridge9-grass-sss-v1', 0.9, 0.14);

  const fernList: Array<{ x: number; y: number; z: number; s: number; ry: number; shade: number }> = [];
  const grassList: Array<{ x: number; y: number; z: number; s: number; ry: number; shade: number }> = [];

  for (let i = 0; i < 3800 && (fernList.length < 720 || grassList.length < 720); i++) {
    let x = 0;
    let z = 0;
    const mode = rng();
    if (mode < 0.42) {
      // Cluster around lake shoreline buffer
      const a = rng() * Math.PI * 2;
      const d = 1.05 + rng() * 0.24;
      x = Math.cos(a) * 232 * d;
      z = -168 + Math.sin(a) * 122 * d;
    } else if (mode < 0.68) {
      // Cluster along South logging road shoulders
      z = 64 + rng() * 440;
      const d = ROAD_HALF_WIDTH + 0.5 + rng() * 6.5;
      const sign = rng() > 0.5 ? 1 : -1;
      // Approximate road center bias
      x = Math.sin(z * 0.015) * 40 + sign * d + (rng() - 0.5) * 85;
      const rd = getRoadDistance(x, z);
      if (rd < ROAD_HALF_WIDTH - 0.4 || rd > ROAD_HALF_WIDTH + 10.5) continue;
    } else {
      // Tower promontory edge & valley meadow clearing borders
      const a = rng() * Math.PI * 2;
      const rad = 11 + Math.pow(rng(), 0.65) * 220;
      x = Math.cos(a) * rad;
      z = Math.sin(a) * rad;
    }

    if (getLakeNormalizedDistance(x, z) < 1.03) continue;
    const tqClutter = queryTrailNetwork(x, z);
    if (tqClutter.trailId && tqClutter.distance < tqClutter.halfWidth - 0.35) continue;
    if (Math.hypot(x - TOWER_POS.x, z - TOWER_POS.z) < 6.5) continue;

    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.9 || y > 78) continue;

    const item = {
      x,
      y: y - 0.08,
      z,
      s: 0.72 + rng() * 0.85,
      ry: rng() * Math.PI * 2,
      shade: 0.75 + rng() * 0.35,
    };

    if (rng() < 0.48 && fernList.length < 720) fernList.push(item);
    else if (grassList.length < 720) grassList.push(item);
  }

  const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, fernList.length);
  fernInst.name = 'AlpineFerns';
  for (let i = 0; i < fernList.length; i++) {
    const f = fernList[i];
    dummy.position.set(f.x, f.y, f.z);
    dummy.rotation.set(0, f.ry, 0);
    dummy.scale.setScalar(f.s);
    dummy.updateMatrix();
    fernInst.setMatrixAt(i, dummy.matrix);
    tmpCol.setRGB(f.shade * 0.95, f.shade, f.shade * 0.86);
    fernInst.setColorAt(i, tmpCol);
  }
  fernInst.instanceMatrix.needsUpdate = true;
  if (fernInst.instanceColor) fernInst.instanceColor.needsUpdate = true;
  fernInst.receiveShadow = true;
  group.add(fernInst);

  const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassList.length);
  grassInst.name = 'AlpineGrassTufts';
  for (let i = 0; i < grassList.length; i++) {
    const g = grassList[i];
    dummy.position.set(g.x, g.y, g.z);
    dummy.rotation.set(0, g.ry, 0);
    dummy.scale.setScalar(g.s);
    dummy.updateMatrix();
    grassInst.setMatrixAt(i, dummy.matrix);
    tmpCol.setRGB(g.shade, g.shade * 0.98, g.shade * 0.82);
    grassInst.setColorAt(i, tmpCol);
  }
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  grassInst.receiveShadow = true;
  group.add(grassInst);

  return {
    group,
    treeCount: sprucePlacements.length + pinePlacements.length + snagPlacements.length,
    clutterCount: fernList.length + grassList.length,
    sharedAssets: {
      spruceTrunkGeo: spruce.trunkGeo,
      spruceFoliageGeo: spruce.foliageGeo,
      pineTrunkGeo: pine.trunkGeo,
      pineFoliageGeo: pine.foliageGeo,
      snagGeo,
      barkMat,
      snagMat,
      foliageMat,
      snowFoliageMat,
      swampFoliageMat,
    },
    applySss(lightDir: THREE.Vector3, colorHex: number, strength: number) {
      sssLightDir.value.copy(lightDir).normalize();
      sssColor.value.setHex(colorHex);
      sssStrength.value = strength;
    },
    updateWind(elapsedTime: number, strength: number) {
      windTime.value = elapsedTime;
      windStrength.value = strength;
    },
    dispose() {
      spruce.trunkGeo.dispose();
      spruce.foliageGeo.dispose();
      pine.trunkGeo.dispose();
      pine.foliageGeo.dispose();
      snagGeo.dispose();
      rockGeo.dispose();
      fernGeo.dispose();
      grassGeo.dispose();
      barkMat.dispose();
      snagMat.dispose();
      foliageMat.dispose();
      snowFoliageMat.dispose();
      swampFoliageMat.dispose();
      rockMat.dispose();
      fernMat.dispose();
      grassMat.dispose();
    },
  };
}
