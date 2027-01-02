/**
 * Ridge 9 — Deterministic Chunk-Streaming Procedural World Manager (4km x 4km)
 *
 * Streams 256m x 256m chunks around the camera/player outside the guaranteed ±512m
 * core Ridge 9 basin, with:
 * - Max 1 chunk built per frame (zero hitching!)
 * - Proper GPU .dispose() and SpatialColliderGrid chunk register/unregister on unload
 * - 2K CC0 biome PBR splatting (snow, swamp mud, desert sand, forest floor, cliff rock)
 * - Global animated ocean plane masked outside the inner core basin
 * - Instanced biome flora + CC0 glTF props obeying strict slope & underwater rules
 * - Deterministic Abandoned Frontier Timber Towns, Coastal Lighthouses (sweeping beam!),
 *   and Scattered Ranger Camps with foundations embedded past minY - 0.8m.
 */

import * as THREE from 'three';
import type { LoadedCC0Assets, ModelSlotName } from '../engine/assetLoader';
import { createProceduralFlameMaterial } from '../shaders/flameShader';
import { createGlobalOcean } from '../shaders/oceanShader';
import {
  CHUNK_SIZE,
  OUTER_WORLD_HALF,
  SEA_LEVEL,
  getBiomeAt,
  getBiomeColorRGB,
  getWorldHeight,
  getWorldNormal,
  getWorldPois,
  queryPassCorridor,
  sampleBiomeFields,
  type BiomeId,
  type WorldPoi,
} from './biomes';
import type { SpatialColliderGrid } from './colliders';
import { StaticGeoBatcher } from './geoBatch';
import { lerp } from './noise';
import { createChunkRng, onWorldSeedChange } from './seed';
import type { SharedTreeAssets } from './trees';

export interface ChunkStats {
  loadedChunks: number;
  queuedChunks: number;
  ringRadius: number;
  townsBuilt: number;
  lighthousesBuilt: number;
  campsBuilt: number;
}

export interface ChunkManagerBundle {
  group: THREE.Group;
  oceanMesh: THREE.Mesh;
  update: (
    dt: number,
    elapsedTime: number,
    focusPos: THREE.Vector3,
    colliderGrid: SpatialColliderGrid,
    sunDir: THREE.Vector3,
    fogColor: THREE.Color,
    fogDensity: number,
    isNight: boolean,
    allowBuild?: boolean,
  ) => void;
  setRingRadius: (rings: number) => void;
  rebuildForNewSeed: (colliderGrid: SpatialColliderGrid) => void;
  getStats: () => ChunkStats;
  dispose: (colliderGrid?: SpatialColliderGrid) => void;
}

interface LoadedChunk {
  id: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  instancedMeshes: THREE.InstancedMesh[];
  sweepingBeams: THREE.Object3D[];
  flameMats: THREE.ShaderMaterial[];
  hasTown: boolean;
  hasLighthouse: boolean;
  hasCamp: boolean;
}

const CORE_HALF = 512; // Inner 4x4 chunks ([-512..512]) owned by Ridge 9 ValleyTerrain
const CHUNK_SEGS = 32; // 8m spacing — exact 2x multiple of core 4m mesh!

function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

function isCoreChunk(cx: number, cz: number): boolean {
  return cx >= -2 && cx <= 1 && cz >= -2 && cz <= 1;
}

function makeGrassTuftGeo(): THREE.BufferGeometry {
  // 3 tapered curved triangular blades angled around center (zero square billboard cards!)
  const bladeSegs = 2;
  const blades = 3;
  const vertsPerBlade = bladeSegs * 2 * 3; // Actually 1 base quad (2 tris) + 1 pointed tip tri = 3 tris (9 verts)
  void vertsPerBlade;
  const trisPerBlade = 3;
  const totalVerts = blades * trisPerBlade * 3;
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);

  let vi = 0;
  const pushVert = (x: number, y: number, z: number, shade: number) => {
    pos[vi] = x;
    pos[vi + 1] = y;
    pos[vi + 2] = z;
    norm[vi] = 0;
    norm[vi + 1] = 1;
    norm[vi + 2] = 0;
    col[vi] = shade;
    col[vi + 1] = shade;
    col[vi + 2] = shade;
    vi += 3;
  };

  for (let b = 0; b < blades; b++) {
    const ang = (b / blades) * Math.PI * 2 + 0.3;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    // Tangent along blade width (perpendicular to lean)
    const tx = -sa;
    const tz = ca;

    const rOff = 0.08;
    const bx = ca * rOff;
    const bz = sa * rOff;

    const w0 = 0.075;
    const w1 = 0.042;
    const h1 = 0.34;
    const h2 = 0.72 + (b === 1 ? 0.14 : 0);
    const lean1 = 0.09;
    const lean2 = 0.25;

    const p0L: [number, number, number] = [bx - tx * w0, 0.0, bz - tz * w0];
    const p0R: [number, number, number] = [bx + tx * w0, 0.0, bz + tz * w0];
    const p1L: [number, number, number] = [bx + ca * lean1 - tx * w1, h1, bz + sa * lean1 - tz * w1];
    const p1R: [number, number, number] = [bx + ca * lean1 + tx * w1, h1, bz + sa * lean1 + tz * w1];
    const p2T: [number, number, number] = [bx + ca * lean2, h2, bz + sa * lean2];

    // Base quad (dark grounded root AO -> mid)
    pushVert(p0L[0], p0L[1], p0L[2], 0.38);
    pushVert(p0R[0], p0R[1], p0R[2], 0.38);
    pushVert(p1R[0], p1R[1], p1R[2], 0.85);

    pushVert(p0L[0], p0L[1], p0L[2], 0.38);
    pushVert(p1R[0], p1R[1], p1R[2], 0.85);
    pushVert(p1L[0], p1L[1], p1L[2], 0.85);

    // Tapered tip triangle
    pushVert(p1L[0], p1L[1], p1L[2], 0.85);
    pushVert(p1R[0], p1R[1], p1R[2], 0.85);
    pushVert(p2T[0], p2T[1], p2T[2], 1.08);
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return merged;
}

function makeBoulderGeo(): THREE.BufferGeometry {
  const g = new THREE.DodecahedronGeometry(1.0, 0);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i);
    const vy = p.getY(i);
    const vz = p.getZ(i);
    const s = 0.82 + 0.28 * Math.sin(vx * 3.1 + vz * 2.4);
    p.setXYZ(i, vx * s * 1.15, vy * s * 0.78, vz * s * 1.05);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Sample terrain min/max across a box footprint so every procedural building
 * embeds firmly below `minY - 0.8m` (zero floating downhill corners!).
 */
function sampleBoxMinY(cx: number, cz: number, hw: number, hd: number, rotY = 0): { centerY: number; minY: number } {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const cy = getWorldHeight(cx, cz);
  let minY = cy;
  for (const [lx, lz] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]]) {
    const wx = cx + lx * c + lz * s;
    const wz = cz - lx * s + lz * c;
    const hy = getWorldHeight(wx, wz);
    if (hy < minY) minY = hy;
  }
  return { centerY: cy, minY };
}

interface ModelSubmeshTemplate {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  localMatrix: THREE.Matrix4;
  normScale: number;
  baseOffset: THREE.Vector3;
}

/**
 * Extracts normalized submesh templates ONCE per CC0 glTF slot so outer chunks
 * never clone full multi-mesh glTF trees or allocate duplicate geometries/materials.
 */
function buildModelTemplateCache(
  assets: LoadedCC0Assets,
): Map<ModelSlotName, ModelSubmeshTemplate[]> {
  const cache = new Map<ModelSlotName, ModelSubmeshTemplate[]>();
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();

  for (const [slot, gltf] of Object.entries(assets.models) as Array<[ModelSlotName, typeof assets.models[ModelSlotName]]>) {
    if (!gltf) continue;
    gltf.scene.updateMatrixWorld(true);
    box.setFromObject(gltf.scene);
    box.getSize(size);
    box.getCenter(center);
    const normScale = 1.0 / Math.max(size.y, 0.001);
    const baseOffset = new THREE.Vector3(-center.x * normScale, -box.min.y * normScale, -center.z * normScale);
    const normMat = new THREE.Matrix4().compose(
      baseOffset,
      new THREE.Quaternion(),
      new THREE.Vector3(normScale, normScale, normScale),
    );
    const rootInv = new THREE.Matrix4().copy(gltf.scene.matrixWorld).invert();
    const parts: ModelSubmeshTemplate[] = [];
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
      const local = new THREE.Matrix4().multiplyMatrices(rootInv, o.matrixWorld);
      local.premultiply(normMat);
      parts.push({
        geometry: o.geometry,
        material: o.material,
        localMatrix: local,
        normScale,
        baseOffset,
      });
    });
    if (parts.length > 0) cache.set(slot, parts);
  }
  return cache;
}

export function createChunkManager(
  cc0Assets: LoadedCC0Assets,
  sharedTrees: SharedTreeAssets,
): ChunkManagerBundle {
  const group = new THREE.Group();
  group.name = 'ChunkStreamingWorld';

  const ocean = createGlobalOcean();
  const { mesh: oceanMesh, material: oceanMat } = ocean;
  group.add(oceanMesh);

  // Shared geometry prototypes for ultra-cheap InstancedMesh batches per chunk
  const boulderGeo = makeBoulderGeo();
  const grassTuftGeo = makeGrassTuftGeo();
  const outerGrassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  // Shared PBR materials upgraded with real scanned CC0 textures!
  const sidingTex = cc0Assets.textures.cabin_siding;
  const plankTex = cc0Assets.textures.wood_planks;
  const metalTex = cc0Assets.textures.corrugated_metal;
  const roofTex = cc0Assets.textures.roof_shingles ?? metalTex;
  const stoneTex = cc0Assets.textures.concrete_stone;
  const plasterTex = cc0Assets.textures.aged_plaster;
  const cliffTex = cc0Assets.textures.cliff_rock;
  const forestTex = cc0Assets.textures.forest_floor;
  const snowTex = cc0Assets.textures.snow_ground;
  const swampTex = cc0Assets.textures.swamp_mud;
  const desertTex = cc0Assets.textures.desert_sand;

  const boulderMat = new THREE.MeshStandardMaterial({
    color: 0x7b7a75,
    map: cliffTex?.map ?? null,
    normalMap: cliffTex?.normalMap ?? null,
    roughnessMap: cliffTex?.roughnessMap ?? null,
    roughness: 0.92,
  });
  const sidingMat = new THREE.MeshStandardMaterial({
    color: 0xa6896d,
    map: sidingTex?.map ?? null,
    normalMap: sidingTex?.normalMap ?? null,
    roughnessMap: sidingTex?.roughnessMap ?? null,
    roughness: 0.88,
  });
  const plankMat = new THREE.MeshStandardMaterial({
    color: 0x8d6e50,
    map: plankTex?.map ?? null,
    normalMap: plankTex?.normalMap ?? null,
    roughnessMap: plankTex?.roughnessMap ?? null,
    roughness: 0.86,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x7a746e,
    map: roofTex?.map ?? null,
    normalMap: roofTex?.normalMap ?? null,
    roughnessMap: roofTex?.roughnessMap ?? null,
    roughness: 0.82,
    metalness: 0.14,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x8b8a84,
    map: stoneTex?.map ?? null,
    normalMap: stoneTex?.normalMap ?? null,
    roughnessMap: stoneTex?.roughnessMap ?? null,
    roughness: 0.90,
  });
  const lhStripeWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xe6e0d2,
    map: plasterTex?.map ?? null,
    normalMap: plasterTex?.normalMap ?? null,
    roughnessMap: plasterTex?.roughnessMap ?? null,
    roughness: 0.84,
  });
  const lhStripeRedMat = new THREE.MeshStandardMaterial({ color: 0x9c382c, roughness: 0.78 });
  const darkWindowMat = new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.25, metalness: 0.4 });
  const warmGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.45, 0.55) });
  const beamMat = new THREE.ShaderMaterial({
    name: 'LighthouseVolumetricBeam',
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uOpacity: { value: 0.22 },
      uColor: { value: new THREE.Color(1.0, 0.86, 0.58) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        // vUv.y = 1.0 at lens apex, 0.0 at far cone end
        float along = vUv.y;
        float distFade = pow(clamp(along, 0.0, 1.0), 1.65) * (1.0 - smoothstep(0.92, 1.0, along));
        float rim = abs(dot(normalize(vNormalV), normalize(vViewPos)));
        float edgeFade = pow(rim, 1.9);
        float a = distFade * edgeFade * uOpacity;
        if (a < 0.002) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });

  // Rich outer-biome PBR terrain shader: real texture grain + slope rock + macro breakup + snowline + wet shore!
  const terrainBaseMap = forestTex?.map ?? snowTex?.map ?? desertTex?.map ?? null;
  const terrainNormalMap = cliffTex?.normalMap ?? swampTex?.normalMap ?? null;
  const terrainRoughMap = forestTex?.roughnessMap ?? null;
  const chunkTerrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: terrainBaseMap,
    normalMap: terrainNormalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: terrainRoughMap,
    roughness: 0.94,
    metalness: 0.02,
    color: 0xf4f2ee,
  });
  chunkTerrainMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vChunkWPos;
        varying vec3 vChunkWNorm;
        `,
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vec4 r9Cw = modelMatrix * vec4(transformed, 1.0);
        vChunkWPos = r9Cw.xyz;
        vChunkWNorm = normalize(mat3(modelMatrix) * objectNormal);
        `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vChunkWPos;
        varying vec3 vChunkWNorm;
        float r9Hash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.345);
          return fract(p.x * p.y);
        }
        float r9Noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(r9Hash(i), r9Hash(i + vec2(1.0, 0.0)), f.x),
            mix(r9Hash(i + vec2(0.0, 1.0)), r9Hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        `,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #ifdef USE_MAP
          // World-space dual-scale sampling eliminates chunk-UV repetition across 4km!
          vec4 sNear = texture2D( map, vChunkWPos.xz * 0.095 );
          vec4 sFar  = texture2D( map, vChunkWPos.xz * 0.019 + vec2(0.37, 0.71) );
          float texLum = dot(mix(sNear.rgb, sFar.rgb, 0.42), vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb *= mix(0.74, 1.24, clamp(texLum * 1.48, 0.0, 1.0));
        #endif

        // Macro organic breakup so huge ridges & plains never look flat
        float macro = r9Noise(vChunkWPos.xz * 0.012);
        float micro = r9Noise(vChunkWPos.xz * 0.14);
        diffuseColor.rgb *= mix(0.84, 1.14, macro * 0.65 + micro * 0.35);

        // Layered warm alpine granite on steep slopes (matches core ValleyTerrain rock tone!)
        float slope = 1.0 - clamp(vChunkWNorm.y, 0.0, 1.0);
        float rockMask = smoothstep(0.20, 0.44, slope);
        float strata = sin(vChunkWPos.y * 0.65 + macro * 5.0) * 0.5 + 0.5;
        vec3 cliffCol = mix(vec3(0.24, 0.22, 0.20), vec3(0.36, 0.33, 0.29), strata * 0.6 + micro * 0.4);
        diffuseColor.rgb = mix(diffuseColor.rgb, cliffCol, rockMask * 0.84);

        // High-altitude frost/snowline dusting on gentler upper slopes
        float snowLine = smoothstep(96.0, 138.0, vChunkWPos.y + (macro - 0.5) * 18.0) * (1.0 - smoothstep(0.34, 0.58, slope));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.82, 0.88), snowLine * 0.78);

        // Damp darkened shoreline & bog mud edge near SEA_LEVEL (0.0m)
        float wetBand = 1.0 - smoothstep(-0.2, 2.2 + macro * 1.2, vChunkWPos.y);
        diffuseColor.rgb *= mix(1.0, 0.62, wetBand * 0.75);
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        float r9Wet = 1.0 - smoothstep(-0.2, 2.2, vChunkWPos.y);
        roughnessFactor = mix(roughnessFactor, 0.24, r9Wet * 0.82);
        `,
      );
  };
  chunkTerrainMat.customProgramCacheKey = () => 'ridge9-outer-chunk-m16-pbr-v2';

  let ringRadius = 3;
  const loaded = new Map<string, LoadedChunk>();
  let queue: Array<{ cx: number; cz: number; distSq: number }> = [];
  let lastCenterCx = 9999;
  let lastCenterCz = 9999;
  let lastIsNight = false;

  // Hoisted scratch objects (zero per-frame GC allocations!)
  const tmpMat4 = new THREE.Matrix4();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();
  const tmpEuler = new THREE.Euler();
  const tmpNormal = new THREE.Vector3();
  const tmpColor = new THREE.Color();
  const rgbOut: [number, number, number] = [0, 0, 0];

  // Shared CC0 model template cache (ZERO duplicate glTF cloning per chunk!)
  const modelTemplates = buildModelTemplateCache(cc0Assets);
  const propBatcher = new Map<ModelSlotName, THREE.Matrix4[]>();
  const poiGeoBatcher = new StaticGeoBatcher();

  // Shared primitive prototypes for StaticGeoBatcher (disposed once in chunkManager.dispose)
  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const unitPlaneGeo = new THREE.PlaneGeometry(1, 1);
  const unitCyl6Geo = new THREE.CylinderGeometry(1, 1, 1, 6);
  const unitCyl12Geo = new THREE.CylinderGeometry(1, 1, 1, 12);
  const unitCone4Geo = new THREE.ConeGeometry(1, 1, 4);
  unitCone4Geo.rotateY(Math.PI * 0.25);
  const unitCone12Geo = new THREE.ConeGeometry(1, 1, 12);
  const unitSphereGeo = new THREE.SphereGeometry(1, 8, 6);
  const unitRockGeo = new THREE.DodecahedronGeometry(0.28, 0);
  const unitTentGeo = new THREE.ConeGeometry(2.6, 2.3, 3);

  const queuePropInstance = (
    slot: ModelSlotName,
    x: number,
    y: number,
    z: number,
    height: number,
    rotY: number,
  ) => {
    if (!modelTemplates.has(slot)) return;
    tmpPos.set(x, y, z);
    tmpEuler.set(0, rotY, 0);
    tmpQuat.setFromEuler(tmpEuler);
    tmpScale.set(height, height, height);
    tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
    let list = propBatcher.get(slot);
    if (!list) {
      list = [];
      propBatcher.set(slot, list);
    }
    list.push(tmpMat4.clone());
  };

  const flushPropInstances = (chunk: LoadedChunk) => {
    const instMat = new THREE.Matrix4();
    for (const [slot, matrices] of propBatcher.entries()) {
      const parts = modelTemplates.get(slot);
      if (!parts || matrices.length === 0) continue;
      for (const part of parts) {
        const inst = new THREE.InstancedMesh(part.geometry, part.material, matrices.length);
        inst.castShadow = false;
        inst.receiveShadow = true;
        for (let i = 0; i < matrices.length; i++) {
          instMat.multiplyMatrices(matrices[i], part.localMatrix);
          inst.setMatrixAt(i, instMat);
        }
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        chunk.group.add(inst);
        chunk.instancedMeshes.push(inst);
      }
    }
    propBatcher.clear();
  };

  function buildFrontierTown(
    poi: WorldPoi,
    chunk: LoadedChunk,
    colliderGrid: SpatialColliderGrid,
  ): void {
    const rng = createChunkRng(Math.round(poi.x), Math.round(poi.z), 777);
    const townGroup = new THREE.Group();
    townGroup.name = `FrontierTown_${poi.id}`;
    townGroup.position.set(poi.x, 0, poi.z);
    chunk.group.add(townGroup);

    const dirX = Math.sin(poi.rotY);
    const dirZ = Math.cos(poi.rotY);
    const perpX = Math.cos(poi.rotY);
    const perpZ = -Math.sin(poi.rotY);

    // 5-6 weathered gabled timber buildings flanking a wide dirt main street (ALL merged!)
    const buildingSlots = [
      { along: -24, side: -14, w: 9.5, d: 7.4, h: 5.0 },
      { along: -6, side: -15, w: 10.5, d: 8.2, h: 5.6 },
      { along: 14, side: -14.5, w: 8.8, d: 7.0, h: 4.8 },
      { along: -20, side: 14.5, w: 10.0, d: 7.8, h: 5.2 },
      { along: 0, side: 14.5, w: 11.0, d: 8.0, h: 6.2 },
      { along: 22, side: 14.0, w: 8.5, d: 7.2, h: 4.6 },
    ];

    for (const b of buildingSlots) {
      const bx = poi.x + dirX * b.along + perpX * b.side;
      const bz = poi.z + dirZ * b.along + perpZ * b.side;
      const lx = bx - poi.x;
      const lz = bz - poi.z;
      const rotY = poi.rotY + (b.side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      const fp = sampleBoxMinY(bx, bz, b.w * 0.5, b.d * 0.5, rotY);
      if (fp.minY < SEA_LEVEL + 0.8) continue;

      const foundTop = fp.centerY + 0.45;
      const foundBot = fp.minY - 0.9;
      const foundH = Math.max(1.2, foundTop - foundBot);
      poiGeoBatcher.addTRS(unitBoxGeo, stoneMat, lx, foundBot + foundH * 0.5, lz, 0, rotY, 0, b.w + 0.4, foundH, b.d + 0.4, { castShadow: false, receiveShadow: true });
      poiGeoBatcher.addTRS(unitBoxGeo, sidingMat, lx, foundTop + b.h * 0.5, lz, 0, rotY, 0, b.w, b.h, b.d, { castShadow: false, receiveShadow: true });

      const cc = Math.abs(Math.cos(rotY));
      const ss = Math.abs(Math.sin(rotY));
      const ex = (b.w * 0.5) * cc + (b.d * 0.5) * ss;
      const ez = (b.w * 0.5) * ss + (b.d * 0.5) * cc;
      colliderGrid.addBox(bx - ex, bx + ex, bz - ez, bz + ez, chunk.id);

      const hyp = Math.hypot(b.w, b.d);
      poiGeoBatcher.addTRS(
        unitCone4Geo,
        roofMat,
        lx,
        foundTop + b.h + 1.15,
        lz,
        0,
        rotY,
        0,
        0.56 * b.w * 1.48,
        2.5,
        0.56 * b.d * 1.48,
        { castShadow: false, receiveShadow: true },
      );
      void hyp;

      const porchX = lx + Math.sin(rotY) * (b.d * 0.5 + 1.0);
      const porchZ = lz + Math.cos(rotY) * (b.d * 0.5 + 1.0);
      poiGeoBatcher.addTRS(unitBoxGeo, plankMat, porchX, foundTop + 2.8, porchZ, 0, rotY, 0, b.w * 0.85, 0.16, 2.2, { castShadow: false, receiveShadow: true });

      const isLit = rng() > 0.72;
      for (const wxOff of [-2.2, 2.2]) {
        poiGeoBatcher.addTRS(
          unitPlaneGeo,
          isLit && wxOff > 0 ? warmGlowMat : darkWindowMat,
          lx + Math.sin(rotY) * (b.d * 0.5 + 0.04) + Math.cos(rotY) * wxOff,
          foundTop + 1.9,
          lz + Math.cos(rotY) * (b.d * 0.5 + 0.04) - Math.sin(rotY) * wxOff,
          0,
          rotY,
          0,
          1.15,
          1.35,
          1,
          { castShadow: false, receiveShadow: false },
        );
      }

      if (isLit) {
        poiGeoBatcher.addTRS(
          unitSphereGeo,
          warmGlowMat,
          lx + Math.sin(rotY) * (b.d * 0.5 + 1.8),
          foundTop + 2.45,
          lz + Math.cos(rotY) * (b.d * 0.5 + 1.8),
          0,
          0,
          0,
          0.16,
          0.16,
          0.16,
          { castShadow: false, receiveShadow: false },
        );
      }
    }

    // Old Frontier Water Tower at end of main street
    const wtx = poi.x + dirX * 32;
    const wtz = poi.z + dirZ * 32;
    const wtBase = sampleBoxMinY(wtx, wtz, 3.2, 3.2);
    if (wtBase.minY >= SEA_LEVEL + 0.8) {
      const legH = 10.5 + (wtBase.centerY - wtBase.minY);
      for (const [lxOff, lzOff] of [[-2.0, -2.0], [2.0, -2.0], [-2.0, 2.0], [2.0, 2.0]]) {
        poiGeoBatcher.addTRS(unitCyl6Geo, plankMat, wtx - poi.x + lxOff, wtBase.minY - 0.6 + legH * 0.5, wtz - poi.z + lzOff, 0, 0, 0, 0.26, legH, 0.26, { castShadow: false, receiveShadow: true });
      }
      poiGeoBatcher.addTRS(unitCyl12Geo, sidingMat, wtx - poi.x, wtBase.centerY + 11.4, wtz - poi.z, 0, 0, 0, 2.8, 4.8, 2.8, { castShadow: false, receiveShadow: true });
      poiGeoBatcher.addTRS(unitCone12Geo, roofMat, wtx - poi.x, wtBase.centerY + 14.6, wtz - poi.z, 0, 0, 0, 3.2, 1.8, 3.2, { castShadow: false, receiveShadow: true });
      colliderGrid.addCircle(wtx, wtz, 2.8, chunk.id);
    }

    // Split-rail wooden fences merged directly into plankMat bucket!
    for (const side of [-1, 1]) {
      for (let i = -2; i <= 2; i++) {
        const fx = poi.x + dirX * (i * 4.0) + perpX * (side * 8.6);
        const fz = poi.z + dirZ * (i * 4.0) + perpZ * (side * 8.6);
        const fy = getWorldHeight(fx, fz);
        if (fy < SEA_LEVEL + 0.8) continue;
        poiGeoBatcher.addTRS(unitBoxGeo, plankMat, fx - poi.x, fy + 0.55, fz - poi.z, 0, 0, 0, 0.18, 1.4, 0.18, { castShadow: false, receiveShadow: true });
        if (i < 2) {
          poiGeoBatcher.addTRS(unitBoxGeo, plankMat, fx - poi.x + dirX * 2.0, fy + 0.85, fz - poi.z + dirZ * 2.0, 0, Math.PI * 0.5 - poi.rotY, 0, 3.8, 0.12, 0.10, { castShadow: false, receiveShadow: true });
        }
      }
    }

    poiGeoBatcher.flushInto(townGroup, chunk.geometries);

    // Street clutter instanced from shared CC0 glTF templates (zero duplicate cloning!)
    const townPropSlots: ModelSlotName[] = [
      'wooden_crate', 'barrel', 'wooden_crate_b', 'barrel_b',
      'painted_bench', 'picnic_table', 'barrel_stove',
      'wooden_table', 'wooden_chair', 'wooden_bookshelf', 'ammo_box',
    ];
    for (const side of [-1, 1]) {
      const lx = poi.x + dirX * (side * 8) + perpX * (side * 6.8);
      const lz = poi.z + dirZ * (side * 8) + perpZ * (side * 6.8);
      const ly = getWorldHeight(lx, lz);
      if (ly >= SEA_LEVEL + 0.8) {
        queuePropInstance('street_lamp', lx, ly - 0.05, lz, 3.9, poi.rotY);
      }
    }
    for (let i = 0; i < 10; i++) {
      const along = -28 + rng() * 56;
      const side = (rng() > 0.5 ? 1 : -1) * (5.5 + rng() * 4.5);
      const px = poi.x + dirX * along + perpX * side;
      const pz = poi.z + dirZ * along + perpZ * side;
      const py = getWorldHeight(px, pz);
      if (py < SEA_LEVEL + 0.8) continue;
      const slot = townPropSlots[Math.floor(rng() * townPropSlots.length)];
      const h = slot === 'picnic_table' ? 0.85 : slot === 'wooden_bookshelf' ? 1.85 : slot === 'painted_bench' ? 0.88 : slot === 'barrel_stove' ? 1.05 : slot === 'ammo_box' ? 0.34 : 0.92;
      queuePropInstance(slot, px, py - 0.04, pz, h, rng() * Math.PI * 2);
      colliderGrid.addCircle(px, pz, 0.55, chunk.id);
    }

    chunk.hasTown = true;
  }

  function buildCoastalLighthouse(
    poi: WorldPoi,
    chunk: LoadedChunk,
    colliderGrid: SpatialColliderGrid,
  ): void {
    const lhGroup = new THREE.Group();
    lhGroup.name = `Lighthouse_${poi.id}`;
    const fp = sampleBoxMinY(poi.x, poi.z, 5.2, 5.2);
    lhGroup.position.set(poi.x, 0, poi.z);
    chunk.group.add(lhGroup);

    const baseTop = Math.max(SEA_LEVEL + 3.0, fp.centerY + 0.6);
    const baseBot = fp.minY - 1.5;
    const baseH = Math.max(2.6, baseTop - baseBot);

    const plinthGeo = new THREE.CylinderGeometry(5.6, 6.4, baseH, 12);
    poiGeoBatcher.addTRS(plinthGeo, stoneMat, 0, baseBot + baseH * 0.5, 0, 0, 0, 0, 1, 1, 1, { castShadow: false, receiveShadow: true });
    plinthGeo.dispose();
    colliderGrid.addCircle(poi.x, poi.z, 4.4, chunk.id);

    const bands = 4;
    const bandH = 6.0;
    for (let i = 0; i < bands; i++) {
      const rBot = lerp(3.4, 2.05, i / bands);
      const rTop = lerp(3.4, 2.05, (i + 1) / bands);
      const bg = new THREE.CylinderGeometry(rTop, rBot, bandH, 14);
      poiGeoBatcher.addTRS(bg, i % 2 === 0 ? lhStripeWhiteMat : lhStripeRedMat, 0, baseTop + bandH * 0.5 + i * bandH, 0, 0, 0, 0, 1, 1, 1, { castShadow: true, receiveShadow: true });
      bg.dispose();
    }

    const lanternY = baseTop + bands * bandH;
    const deckGeo = new THREE.CylinderGeometry(2.9, 2.5, 0.45, 16);
    const domeGeo = new THREE.SphereGeometry(2.0, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
    poiGeoBatcher.addTRS(deckGeo, roofMat, 0, lanternY + 0.2, 0, 0, 0, 0, 1, 1, 1, { castShadow: false, receiveShadow: true });
    poiGeoBatcher.addTRS(domeGeo, roofMat, 0, lanternY + 2.6, 0, 0, 0, 0, 1, 1, 1, { castShadow: false, receiveShadow: true });
    poiGeoBatcher.addTRS(unitCyl12Geo, warmGlowMat, 0, lanternY + 1.5, 0, 0, 0, 0, 1.15, 2.2, 1.15, { castShadow: false, receiveShadow: false });
    deckGeo.dispose();
    domeGeo.dispose();

    // Sweeping HDR volumetric beacon beam (kept separate for rotation animation!)
    const beamPivot = new THREE.Group();
    beamPivot.position.set(0, lanternY + 1.5, 0);
    const coneGeo = new THREE.ConeGeometry(16, 130, 16, 1, true);
    coneGeo.rotateX(Math.PI * 0.5);
    coneGeo.translate(0, 0, 65);
    chunk.geometries.push(coneGeo);
    const beamA = new THREE.Mesh(coneGeo, beamMat);
    const beamB = new THREE.Mesh(coneGeo, beamMat);
    beamB.rotation.y = Math.PI;
    beamPivot.add(beamA, beamB);
    lhGroup.add(beamPivot);
    chunk.sweepingBeams.push(beamPivot);

    // Keeper's cottage batched cleanly
    const kx = -(poi.seaDirX ?? 1) * 10.5;
    const kz = -(poi.seaDirZ ?? 0) * 10.5;
    const kfp = sampleBoxMinY(poi.x + kx, poi.z + kz, 3.6, 2.8);
    if (kfp.minY >= SEA_LEVEL + 0.8) {
      const kTop = kfp.centerY + 0.3;
      const kH = Math.max(1.2, kTop - (kfp.minY - 0.9));
      poiGeoBatcher.addTRS(unitBoxGeo, stoneMat, kx, kfp.minY - 0.9 + kH * 0.5, kz, 0, 0, 0, 7.2, kH, 5.6, { castShadow: false, receiveShadow: true });
      poiGeoBatcher.addTRS(unitBoxGeo, sidingMat, kx, kTop + 1.7, kz, 0, 0, 0, 6.8, 3.4, 5.2, { castShadow: false, receiveShadow: true });
      poiGeoBatcher.addTRS(unitCone4Geo, roofMat, kx, kTop + 4.35, kz, 0, 0, 0, 4.8 * 1.18, 2.1, 4.8 * 0.92, { castShadow: false, receiveShadow: true });
      colliderGrid.addBox(poi.x + kx - 3.6, poi.x + kx + 3.6, poi.z + kz - 2.8, poi.z + kz + 2.8, chunk.id);
    }

    poiGeoBatcher.flushInto(lhGroup, chunk.geometries);
    queuePropInstance('barrel', poi.x + 5.4, baseTop - 0.05, poi.z + 1.2, 0.95, 0.3);
    chunk.hasLighthouse = true;
  }

  function buildRangerCamp(
    poi: WorldPoi,
    chunk: LoadedChunk,
    colliderGrid: SpatialColliderGrid,
  ): void {
    const campGroup = new THREE.Group();
    campGroup.name = `RangerCamp_${poi.id}`;
    const gy = getWorldHeight(poi.x, poi.z);
    if (gy < SEA_LEVEL + 0.8) return;
    campGroup.position.set(poi.x, 0, poi.z);
    chunk.group.add(campGroup);

    // Batch 8 campfire stones + lean-to tent into 2 draw calls
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      poiGeoBatcher.addTRS(unitRockGeo, stoneMat, Math.cos(a) * 0.85, gy + 0.12, Math.sin(a) * 0.85, 0, a, 0, 1, 1, 1, { castShadow: false, receiveShadow: true });
    }
    poiGeoBatcher.addTRS(unitTentGeo, roofMat, -4.2, gy + 1.1, -1.6, 0, poi.rotY, 0, 1.3, 1.0, 1.6, { castShadow: false, receiveShadow: true });
    poiGeoBatcher.flushInto(campGroup, chunk.geometries);
    colliderGrid.addCircle(poi.x - 4.2, poi.z - 1.6, 2.1, chunk.id);

    const flameGeo = new THREE.ConeGeometry(0.28, 0.95, 8, 1, true);
    chunk.geometries.push(flameGeo);
    const flameMat = createProceduralFlameMaterial();
    chunk.flameMats.push(flameMat);
    chunk.materials.push(flameMat);
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(0, gy + 0.45, 0);
    campGroup.add(flame);

    const fLight = new THREE.PointLight(0xff9b42, 3.2, 16, 1.8);
    fLight.position.set(0, gy + 1.15, 0);
    campGroup.add(fLight);

    const slots: Array<{ slot: ModelSlotName; x: number; z: number; h: number }> = [
      { slot: 'wooden_crate', x: 2.8, z: -2.1, h: 0.78 },
      { slot: 'barrel_b', x: 3.9, z: -1.4, h: 0.92 },
      { slot: 'wooden_stool', x: -1.4, z: 2.2, h: 0.52 },
      { slot: 'hatchet', x: 2.1, z: -1.6, h: 0.42 },
      { slot: 'wooden_lantern', x: -2.4, z: 1.4, h: 0.40 },
    ];
    for (const s of slots) {
      queuePropInstance(s.slot, poi.x + s.x, getWorldHeight(poi.x + s.x, poi.z + s.z) - 0.04, poi.z + s.z, s.h, poi.rotY + s.x);
    }

    chunk.hasCamp = true;
  }

  function buildChunk(cx: number, cz: number, colliderGrid: SpatialColliderGrid): void {
    const id = chunkKey(cx, cz);
    if (loaded.has(id) || isCoreChunk(cx, cz)) return;

    const minX = cx * CHUNK_SIZE;
    const minZ = cz * CHUNK_SIZE;
    const centerX = minX + CHUNK_SIZE * 0.5;
    const centerZ = minZ + CHUNK_SIZE * 0.5;

    const cGroup = new THREE.Group();
    cGroup.name = `Chunk_${cx}_${cz}`;

    const chunk: LoadedChunk = {
      id,
      cx,
      cz,
      group: cGroup,
      geometries: [],
      materials: [],
      instancedMeshes: [],
      sweepingBeams: [],
      flameMats: [],
      hasTown: false,
      hasLighthouse: false,
      hasCamp: false,
    };

    // 1) Terrain mesh stitched seamlessly to getWorldHeight(x,z)
    const tGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, CHUNK_SEGS, CHUNK_SEGS);
    tGeo.rotateX(-Math.PI / 2);
    const posAttr = tGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const biomeCache: BiomeId[] = new Array(posAttr.count);

    for (let i = 0; i < posAttr.count; i++) {
      const wx = centerX + posAttr.getX(i);
      const wz = centerZ + posAttr.getZ(i);
      const wy = getWorldHeight(wx, wz);
      posAttr.setY(i, wy);
      getWorldNormal(wx, wz, tmpNormal);
      const biome = getBiomeAt(wx, wz);
      biomeCache[i] = biome;
      getBiomeColorRGB(biome, wy, tmpNormal.y, rgbOut);
      tmpColor.setRGB(rgbOut[0], rgbOut[1], rgbOut[2]).convertSRGBToLinear();
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
    tGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    tGeo.computeVertexNormals();
    chunk.geometries.push(tGeo);

    const tMesh = new THREE.Mesh(tGeo, chunkTerrainMat);
    tMesh.position.set(centerX, 0, centerZ);
    tMesh.receiveShadow = true;
    tMesh.castShadow = false;
    cGroup.add(tMesh);

    // 1b) Watertight -18m downward vertical skirt walls along all 4 chunk borders (outward winding)
    const halfC = CHUNK_SIZE * 0.5;
    const skirtDepth = 18.0;
    const skCount = CHUNK_SEGS * 4 * 6;
    const skPos = new Float32Array(skCount * 3);
    const skNorm = new Float32Array(skCount * 3);
    const skCol = new Float32Array(skCount * 3);
    let si = 0;
    const pushSkirtSide = (x0: number, z0: number, x1: number, z1: number) => {
      const ex = x1 - x0;
      const ez = z1 - z0;
      const len = Math.hypot(ex, ez) || 1;
      const nx = ez / len;
      const nz = -ex / len;
      for (let s = 0; s < CHUNK_SEGS; s++) {
        const t0 = s / CHUNK_SEGS;
        const t1 = (s + 1) / CHUNK_SEGS;
        const ax = lerp(x0, x1, t0);
        const az = lerp(z0, z1, t0);
        const bx = lerp(x0, x1, t1);
        const bz = lerp(z0, z1, t1);
        const ay = getWorldHeight(ax, az);
        const by = getWorldHeight(bx, bz);
        getBiomeColorRGB(getBiomeAt(ax, az), ay, 0.5, rgbOut);
        tmpColor.setRGB(rgbOut[0] * 0.72, rgbOut[1] * 0.72, rgbOut[2] * 0.72).convertSRGBToLinear();
        const r = tmpColor.r;
        const g = tmpColor.g;
        const b = tmpColor.b;
        const verts: Array<[number, number, number]> = [
          [ax, ay, az],
          [bx, by, bz],
          [ax, ay - skirtDepth, az],
          [bx, by, bz],
          [bx, by - skirtDepth, bz],
          [ax, ay - skirtDepth, az],
        ];
        for (const [vx, vy, vz] of verts) {
          skPos[si] = vx;
          skPos[si + 1] = vy;
          skPos[si + 2] = vz;
          skNorm[si] = nx;
          skNorm[si + 1] = 0;
          skNorm[si + 2] = nz;
          skCol[si] = r;
          skCol[si + 1] = g;
          skCol[si + 2] = b;
          si += 3;
        }
      }
    };
    pushSkirtSide(minX, minZ, minX + CHUNK_SIZE, minZ); // North
    pushSkirtSide(minX + CHUNK_SIZE, minZ, minX + CHUNK_SIZE, minZ + CHUNK_SIZE); // East
    pushSkirtSide(minX + CHUNK_SIZE, minZ + CHUNK_SIZE, minX, minZ + CHUNK_SIZE); // South
    pushSkirtSide(minX, minZ + CHUNK_SIZE, minX, minZ); // West
    void halfC;

    const skGeo = new THREE.BufferGeometry();
    skGeo.setAttribute('position', new THREE.BufferAttribute(skPos, 3));
    skGeo.setAttribute('normal', new THREE.BufferAttribute(skNorm, 3));
    skGeo.setAttribute('color', new THREE.BufferAttribute(skCol, 3));
    chunk.geometries.push(skGeo);
    const skMesh = new THREE.Mesh(skGeo, chunkTerrainMat);
    skMesh.receiveShadow = false;
    skMesh.castShadow = false;
    cGroup.add(skMesh);

    // 2) Deterministic biome-matched InstancedMesh alpha-cut conifers + boulders + grass tufts
    const rng = createChunkRng(cx, cz, 101);
    const pois = getWorldPois();
    const isNearPoi = (wx: number, wz: number, pad = 12): boolean => {
      for (const p of pois) {
        if (Math.hypot(wx - p.x, wz - p.z) < p.radius + pad) return true;
      }
      return false;
    };

    interface TreeRec { m: THREE.Matrix4; r: number; g: number; b: number; trunkR: number; wx: number; wz: number }
    const spruceList: TreeRec[] = [];
    const pineList: TreeRec[] = [];
    const snowSpruceList: TreeRec[] = [];
    const swampSpruceList: TreeRec[] = [];
    const snagTransforms: Array<{ m: THREE.Matrix4; wx: number; wz: number }> = [];
    const boulderTransforms: Array<{ m: THREE.Matrix4; wx: number; wz: number; r: number }> = [];
    const grassTransforms: Array<{ m: THREE.Matrix4; r: number; g: number; b: number }> = [];

    const maxTries = 68;
    for (let i = 0; i < maxTries; i++) {
      const wx = minX + rng() * CHUNK_SIZE;
      const wz = minZ + rng() * CHUNK_SIZE;
      if (Math.abs(wx) <= CORE_HALF + 8 && Math.abs(wz) <= CORE_HALF + 8) continue;

      const wy = getWorldHeight(wx, wz);
      // STRICT CONSTRAINT: zero land trees/props underwater!
      if (wy < SEA_LEVEL + 0.85) continue;
      if (isNearPoi(wx, wz, 8)) continue;
      if (queryPassCorridor(wx, wz).passFactor > 0.35) continue;

      getWorldNormal(wx, wz, tmpNormal);
      // STRICT CONSTRAINT: no trees floating on sheer cliffs
      if (tmpNormal.y < 0.70) continue;

      const b = sampleBiomeFields(wx, wz);
      const biome = getBiomeAt(wx, wz);

      if (rng() < 0.14 || biome === 'coast') {
        const sc = 0.8 + rng() * 1.9;
        tmpPos.set(wx, wy - 0.35 * sc, wz);
        tmpEuler.set((rng() - 0.5) * 0.4, rng() * Math.PI * 2, (rng() - 0.5) * 0.4);
        tmpQuat.setFromEuler(tmpEuler);
        tmpScale.set(sc * (0.9 + rng() * 0.4), sc * (0.7 + rng() * 0.4), sc);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        boulderTransforms.push({ m: tmpMat4.clone(), wx, wz, r: sc * 0.85 });
      } else if (biome === 'swamp') {
        const sc = 0.78 + rng() * 0.72;
        tmpPos.set(wx, wy - 0.45, wz);
        tmpEuler.set((rng() - 0.5) * 0.12, rng() * Math.PI * 2, (rng() - 0.5) * 0.12);
        tmpQuat.setFromEuler(tmpEuler);
        if (rng() < 0.58) {
          tmpScale.set(sc, sc * (0.9 + rng() * 0.35), sc);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          snagTransforms.push({ m: tmpMat4.clone(), wx, wz });
        } else {
          tmpScale.set(sc * 0.88, sc * (0.85 + rng() * 0.35), sc * 0.88);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          swampSpruceList.push({
            m: tmpMat4.clone(),
            r: 0.56 + rng() * 0.14,
            g: 0.66 + rng() * 0.14,
            b: 0.52 + rng() * 0.12,
            trunkR: 0.32 * sc,
            wx,
            wz,
          });
        }
      } else if (biome === 'snow' && wy < 122 && b.erosion > 0.26) {
        const sc = 0.78 + rng() * 0.92;
        tmpPos.set(wx, wy - 0.42, wz);
        tmpEuler.set((rng() - 0.5) * 0.05, rng() * Math.PI * 2, (rng() - 0.5) * 0.05);
        tmpQuat.setFromEuler(tmpEuler);
        tmpScale.set(sc, sc * (0.88 + rng() * 0.38), sc);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        snowSpruceList.push({
          m: tmpMat4.clone(),
          r: 0.68 + rng() * 0.14,
          g: 0.77 + rng() * 0.12,
          b: 0.84 + rng() * 0.10,
          trunkR: 0.32 * sc,
          wx,
          wz,
        });
      } else if (biome === 'pine') {
        const sc = 0.78 + rng() * 0.95;
        tmpPos.set(wx, wy - 0.42, wz);
        tmpEuler.set((rng() - 0.5) * 0.05, rng() * Math.PI * 2, (rng() - 0.5) * 0.05);
        tmpQuat.setFromEuler(tmpEuler);
        tmpScale.set(sc, sc * (0.86 + rng() * 0.42), sc);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        const shade = 0.85 + rng() * 0.30;
        // Match core trees.ts sRGB palette (0x526b48 .. 0x889958) before converting to linear!
        const rec: TreeRec = {
          m: tmpMat4.clone(),
          r: Math.min(1, 0.42 * shade + rng() * 0.08),
          g: Math.min(1, 0.53 * shade + rng() * 0.06),
          b: Math.min(1, 0.33 * shade + rng() * 0.04),
          trunkR: 0.32 * sc,
          wx,
          wz,
        };
        if (rng() < 0.56) spruceList.push(rec);
        else pineList.push(rec);
      }
    }

    const emitConiferBatch = (
      list: TreeRec[],
      trunkGeo: THREE.BufferGeometry,
      folGeo: THREE.BufferGeometry,
      folMat: THREE.Material,
    ) => {
      if (list.length === 0) return;
      const trunks = new THREE.InstancedMesh(trunkGeo, sharedTrees.barkMat, list.length);
      const fol = new THREE.InstancedMesh(folGeo, folMat, list.length);
      trunks.receiveShadow = true;
      fol.receiveShadow = true;
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        trunks.setMatrixAt(i, t.m);
        fol.setMatrixAt(i, t.m);
        tmpColor.setRGB(t.r, t.g, t.b).convertSRGBToLinear();
        fol.setColorAt(i, tmpColor);
        colliderGrid.addCircle(t.wx, t.wz, t.trunkR, id);
      }
      trunks.instanceMatrix.needsUpdate = true;
      fol.instanceMatrix.needsUpdate = true;
      if (fol.instanceColor) fol.instanceColor.needsUpdate = true;
      cGroup.add(trunks, fol);
      chunk.instancedMeshes.push(trunks, fol);
    };

    emitConiferBatch(spruceList, sharedTrees.spruceTrunkGeo, sharedTrees.spruceFoliageGeo, sharedTrees.foliageMat);
    emitConiferBatch(pineList, sharedTrees.pineTrunkGeo, sharedTrees.pineFoliageGeo, sharedTrees.foliageMat);
    emitConiferBatch(snowSpruceList, sharedTrees.spruceTrunkGeo, sharedTrees.spruceFoliageGeo, sharedTrees.snowFoliageMat);
    emitConiferBatch(swampSpruceList, sharedTrees.spruceTrunkGeo, sharedTrees.spruceFoliageGeo, sharedTrees.swampFoliageMat);

    if (snagTransforms.length > 0) {
      const snags = new THREE.InstancedMesh(sharedTrees.snagGeo, sharedTrees.snagMat, snagTransforms.length);
      snags.receiveShadow = true;
      for (let i = 0; i < snagTransforms.length; i++) {
        snags.setMatrixAt(i, snagTransforms[i].m);
        colliderGrid.addCircle(snagTransforms[i].wx, snagTransforms[i].wz, 0.35, id);
      }
      snags.instanceMatrix.needsUpdate = true;
      cGroup.add(snags);
      chunk.instancedMeshes.push(snags);
    }

    if (boulderTransforms.length > 0) {
      const boulders = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderTransforms.length);
      boulders.receiveShadow = true;
      for (let i = 0; i < boulderTransforms.length; i++) {
        boulders.setMatrixAt(i, boulderTransforms[i].m);
        colliderGrid.addCircle(boulderTransforms[i].wx, boulderTransforms[i].wz, boulderTransforms[i].r, id);
      }
      boulders.instanceMatrix.needsUpdate = true;
      cGroup.add(boulders);
      chunk.instancedMeshes.push(boulders);
    }

    // 2b) Lightweight outer biome grass / sedge / coastal scrub tufts (1 draw call per chunk!)
    for (let i = 0; i < 84; i++) {
      const wx = minX + rng() * CHUNK_SIZE;
      const wz = minZ + rng() * CHUNK_SIZE;
      if (Math.abs(wx) <= CORE_HALF + 6 && Math.abs(wz) <= CORE_HALF + 6) continue;
      const wy = getWorldHeight(wx, wz);
      if (wy < SEA_LEVEL + 0.35) continue;
      if (isNearPoi(wx, wz, 10)) continue;
      if (queryPassCorridor(wx, wz).passFactor > 0.45) continue;
      const biome = getBiomeAt(wx, wz);
      if (biome === 'ocean' || biome === 'snow') continue;
      getWorldNormal(wx, wz, tmpNormal);
      if (tmpNormal.y < 0.72) continue;

      const sc = biome === 'swamp' ? 1.2 + rng() * 0.9 : biome === 'desert' ? 0.75 + rng() * 0.65 : 0.85 + rng() * 0.95;
      tmpPos.set(wx, wy - 0.08, wz);
      tmpEuler.set(0, rng() * Math.PI * 2, 0);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.set(sc * 1.15, sc * (biome === 'swamp' ? 1.45 : 0.95), sc * 1.15);
      tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
      const v = 0.82 + rng() * 0.34;
      if (biome === 'desert') grassTransforms.push({ m: tmpMat4.clone(), r: 0.56 * v, g: 0.48 * v, b: 0.28 * v });
      else if (biome === 'swamp') grassTransforms.push({ m: tmpMat4.clone(), r: 0.28 * v, g: 0.38 * v, b: 0.24 * v });
      else if (biome === 'coast') grassTransforms.push({ m: tmpMat4.clone(), r: 0.42 * v, g: 0.46 * v, b: 0.28 * v });
      else grassTransforms.push({ m: tmpMat4.clone(), r: 0.34 * v, g: 0.45 * v, b: 0.24 * v });
    }
    if (grassTransforms.length > 0) {
      const grassInst = new THREE.InstancedMesh(grassTuftGeo, outerGrassMat, grassTransforms.length);
      grassInst.receiveShadow = true;
      for (let i = 0; i < grassTransforms.length; i++) {
        grassInst.setMatrixAt(i, grassTransforms[i].m);
        tmpColor.setRGB(grassTransforms[i].r, grassTransforms[i].g, grassTransforms[i].b).convertSRGBToLinear();
        grassInst.setColorAt(i, tmpColor);
      }
      grassInst.instanceMatrix.needsUpdate = true;
      if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
      cGroup.add(grassInst);
      chunk.instancedMeshes.push(grassInst);
    }

    // 3) Desert scrub & swamp clutter instanced from shared CC0 glTF templates
    propBatcher.clear();
    for (let i = 0; i < 2; i++) {
      const wx = minX + rng() * CHUNK_SIZE;
      const wz = minZ + rng() * CHUNK_SIZE;
      const wy = getWorldHeight(wx, wz);
      if (wy < SEA_LEVEL + 0.9 || isNearPoi(wx, wz, 8)) continue;
      const biome = getBiomeAt(wx, wz);
      const slot: ModelSlotName | null =
        biome === 'desert' ? 'desert_shrub'
          : biome === 'swamp' ? (i % 2 === 0 ? 'dead_branch' : 'fallen_branches')
            : biome === 'pine' ? 'forest_fern'
              : null;
      if (!slot) continue;
      const h = slot === 'dead_branch' ? 1.65 : slot === 'desert_shrub' ? 1.15 : 0.72;
      queuePropInstance(slot, wx, wy - 0.08, wz, h, rng() * Math.PI * 2);
    }

    // 4) Build any seeded POI whose center belongs to this chunk (queues POI props into propBatcher!)
    for (const poi of pois) {
      const pcx = Math.floor(poi.x / CHUNK_SIZE);
      const pcz = Math.floor(poi.z / CHUNK_SIZE);
      if (pcx === cx && pcz === cz) {
        if (poi.kind === 'town') buildFrontierTown(poi, chunk, colliderGrid);
        else if (poi.kind === 'lighthouse') buildCoastalLighthouse(poi, chunk, colliderGrid);
        else buildRangerCamp(poi, chunk, colliderGrid);
      }
    }

    // Flush ALL chunk & POI CC0 props into 1 InstancedMesh per (slot, submesh)!
    flushPropInstances(chunk);

    group.add(cGroup);
    loaded.set(id, chunk);
  }

  function unloadChunk(id: string, colliderGrid?: SpatialColliderGrid): void {
    const ch = loaded.get(id);
    if (!ch) return;
    group.remove(ch.group);
    for (const inst of ch.instancedMeshes) {
      inst.dispose();
    }
    ch.geometries.forEach((g) => g.dispose());
    ch.materials.forEach((m) => m.dispose());
    colliderGrid?.unregisterChunk(id);
    loaded.delete(id);
  }

  function clearAllChunks(colliderGrid?: SpatialColliderGrid): void {
    for (const id of Array.from(loaded.keys())) {
      unloadChunk(id, colliderGrid);
    }
    queue = [];
    lastCenterCx = 9999;
    lastCenterCz = 9999;
  }

  onWorldSeedChange(() => {
    // Queue will be flushed immediately on next rebuildForNewSeed / update
    queue = [];
    lastCenterCx = 9999;
    lastCenterCz = 9999;
  });

  const maxChunkIdx = Math.floor(OUTER_WORLD_HALF / CHUNK_SIZE) - 1;
  const minChunkIdx = -Math.floor(OUTER_WORLD_HALF / CHUNK_SIZE);

  return {
    group,
    oceanMesh,
    setRingRadius(rings: number) {
      ringRadius = Math.max(2, Math.min(4, Math.round(rings)));
      lastCenterCx = 9999;
    },
    rebuildForNewSeed(colliderGrid: SpatialColliderGrid) {
      clearAllChunks(colliderGrid);
      ocean.refreshDepth();
    },
    update(dt, elapsedTime, focusPos, colliderGrid, sunDir, fogColor, fogDensity, isNight, allowBuild = true) {
      void dt;
      // Sync global living ocean shader
      oceanMat.uniforms.uTime.value = elapsedTime;
      (oceanMat.uniforms.uSunDir.value as THREE.Vector3).copy(sunDir);
      (oceanMat.uniforms.uFogColor.value as THREE.Color).copy(fogColor);
      oceanMat.uniforms.uFogDensity.value = fogDensity;
      oceanMat.uniforms.uIsNight.value = isNight ? 1.0 : 0.0;
      lastIsNight = isNight;

      // Animate lighthouse sweeping beams & camp flames
      beamMat.uniforms.uOpacity.value = lastIsNight ? 0.26 : 0.10;
      for (const ch of loaded.values()) {
        for (const beam of ch.sweepingBeams) {
          beam.rotation.y = elapsedTime * 0.55;
          beam.visible = true;
        }
        for (let i = 0; i < ch.flameMats.length; i++) {
          ch.flameMats[i].uniforms.uTime.value = elapsedTime + i * 2.1;
          ch.flameMats[i].uniforms.uDraft.value = 0.25;
        }
      }

      // Recompute active chunk grid when crossing chunk boundaries
      const ccx = Math.floor(focusPos.x / CHUNK_SIZE);
      const ccz = Math.floor(focusPos.z / CHUNK_SIZE);
      if (ccx !== lastCenterCx || ccz !== lastCenterCz) {
        lastCenterCx = ccx;
        lastCenterCz = ccz;
        const needed = new Set<string>();
        const newQueue: Array<{ cx: number; cz: number; distSq: number }> = [];

        for (let dz = -ringRadius; dz <= ringRadius; dz++) {
          for (let dx = -ringRadius; dx <= ringRadius; dx++) {
            const tx = ccx + dx;
            const tz = ccz + dz;
            if (tx < minChunkIdx || tx > maxChunkIdx || tz < minChunkIdx || tz > maxChunkIdx) continue;
            if (isCoreChunk(tx, tz)) continue;
            const key = chunkKey(tx, tz);
            needed.add(key);
            if (!loaded.has(key)) {
              newQueue.push({ cx: tx, cz: tz, distSq: dx * dx + dz * dz });
            }
          }
        }

        for (const key of Array.from(loaded.keys())) {
          if (!needed.has(key)) {
            unloadChunk(key, colliderGrid);
          }
        }
        newQueue.sort((a, b) => a.distSq - b.distSq);
        queue = newQueue;
      }

      // STRICT FRAME BUDGET: build at most 1 chunk per frame, skipping when prev frame > 22ms!
      if (allowBuild && queue.length > 0) {
        const next = queue.shift()!;
        buildChunk(next.cx, next.cz, colliderGrid);
      }
    },
    getStats(): ChunkStats {
      let townsBuilt = 0;
      let lighthousesBuilt = 0;
      let campsBuilt = 0;
      for (const ch of loaded.values()) {
        if (ch.hasTown) townsBuilt++;
        if (ch.hasLighthouse) lighthousesBuilt++;
        if (ch.hasCamp) campsBuilt++;
      }
      return {
        loadedChunks: loaded.size,
        queuedChunks: queue.length,
        ringRadius,
        townsBuilt,
        lighthousesBuilt,
        campsBuilt,
      };
    },
    dispose(colliderGrid?: SpatialColliderGrid) {
      clearAllChunks(colliderGrid);
      boulderGeo.dispose();
      grassTuftGeo.dispose();
      outerGrassMat.dispose();
      unitBoxGeo.dispose();
      unitPlaneGeo.dispose();
      unitCyl6Geo.dispose();
      unitCyl12Geo.dispose();
      unitCone4Geo.dispose();
      unitCone12Geo.dispose();
      unitSphereGeo.dispose();
      unitRockGeo.dispose();
      unitTentGeo.dispose();
      boulderMat.dispose();
      sidingMat.dispose();
      plankMat.dispose();
      roofMat.dispose();
      stoneMat.dispose();
      lhStripeWhiteMat.dispose();
      lhStripeRedMat.dispose();
      darkWindowMat.dispose();
      warmGlowMat.dispose();
      beamMat.dispose();
      chunkTerrainMat.dispose();
      ocean.dispose();
    },
  };
}
