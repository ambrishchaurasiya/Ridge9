import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD_SIZE, WATER_LEVEL } from './constants';
import { mulberry32 } from './noise';
import {
  createWorldHeightMaskTexture,
  getCompoundTrailFactor,
  getLakeNormalizedDistance,
  getTerrainHeight,
  getTerrainNormal,
  queryTrailNetwork,
} from './terrain';
import { COMPOUND_LAYOUT } from './colliders';

export interface GroundCoverBundle {
  group: THREE.Group;
  setGrassCount: (count: number) => void;
  setDrawDistance: (meters: number) => void;
  update: (
    elapsedTime: number,
    windStrength: number,
    playerPos: THREE.Vector3,
    jeepPos: THREE.Vector3 | null,
    keyLightDir: THREE.Vector3,
    keyLightColorHex: number,
    sssColorHex: number,
    sssStrength: number,
    ambientTintHex: number,
    fogColorHex: number,
    fogDensity: number,
  ) => void;
  dispose: () => void;
}

const MAX_GRASS_INSTANCES = 14000;
const MAX_OUTER_GRASS = 7200;
const GRASS_TILE_SIZE = 104.0; // Inner 0-52m radius dense 3-blade ring

function buildOuterGrassTuftGeometry(): THREE.BufferGeometry {
  const blades: THREE.BufferGeometry[] = [];
  const specs = [
    { angle: 0.2, offsetX: -0.09, offsetZ: 0.04, height: 0.85, width: 0.28, curve: 0.24 },
    { angle: 2.3, offsetX: 0.11, offsetZ: -0.03, height: 0.72, width: 0.26, curve: 0.20 },
  ];
  for (const sp of specs) {
    const verts = [-sp.width * 0.5, -0.04, 0, sp.width * 0.5, -0.04, 0, -sp.width * 0.26, sp.height * 0.55, sp.curve * 0.35, sp.width * 0.26, sp.height * 0.55, sp.curve * 0.35, 0, sp.height, sp.curve];
    const uvs = [0, 0, 1, 0, 0.2, 0.55, 0.8, 0.55, 0.5, 1];
    const indices = [0, 1, 2, 1, 3, 2, 2, 3, 4];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.rotateY(sp.angle);
    g.computeVertexNormals();
    blades.push(g);
  }
  const merged = mergeGeometries(blades, false);
  blades.forEach((b) => b.dispose());
  if (!merged) throw new Error('Failed to merge outer LOD grass tuft.');
  return merged;
}

/**
 * Builds a single curved, tapered 3-blade grass tuft geometry (low-poly, high silhouette beauty!).
 */
function buildGrassTuftGeometry(): THREE.BufferGeometry {
  const blades: THREE.BufferGeometry[] = [];
  const specs = [
    { angle: 0.0, offsetX: -0.06, offsetZ: 0.03, height: 0.68, width: 0.12, curve: 0.19 },
    { angle: 2.1, offsetX: 0.08, offsetZ: -0.02, height: 0.56, width: 0.11, curve: 0.16 },
    { angle: 4.1, offsetX: -0.01, offsetZ: -0.08, height: 0.62, width: 0.115, curve: 0.17 },
  ];

  for (const sp of specs) {
    const segs = 3;
    const verts: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const y = t * sp.height;
      const bend = t * t * sp.curve;
      const hw = sp.width * 0.5 * (1 - t * 0.88);
      if (s < segs) {
        verts.push(-hw, y, bend, hw, y, bend);
        uvs.push(0, t, 1, t);
      } else {
        verts.push(0, y, bend);
        uvs.push(0.5, 1);
      }
    }

    for (let s = 0; s < segs - 1; s++) {
      const a = s * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    const tipIdx = segs * 2;
    const baseL = (segs - 1) * 2;
    indices.push(baseL, baseL + 1, tipIdx);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.rotateY(sp.angle);
    g.translate(sp.offsetX, -0.03, sp.offsetZ);
    g.computeVertexNormals();
    blades.push(g);
  }

  const merged = mergeGeometries(blades, false);
  blades.forEach((b) => b.dispose());
  if (!merged) throw new Error('Failed to merge grass tuft geometry.');
  return merged;
}

/**
 * Dense Valheim-style GPU-instanced wind grass + natural ground clutter:
 * - Single draw call scrolling grass field wrapping smoothly around player/jeep camera
 * - Rolling wind waves + live player & 4x4 push-bend + backlit SSS translucency
 * - Exact 16-bit terrain height + exclusion mask baked across entire 2km valley
 * - Instanced mossy pebbles, fallen pine logs, wildflowers/heather, and damp mushrooms
 */
export function createGroundCover(): GroundCoverBundle {
  const group = new THREE.Group();
  group.name = 'ValheimGroundCover';

  const rng = mulberry32(71337);
  const heightMaskTex = createWorldHeightMaskTexture();

  // ---------------------------------------------------------------------------
  // 1. GPU-Instanced Scrolling Wind Grass (up to 14,000 tufts, 1 draw call!)
  // ---------------------------------------------------------------------------
  const grassGeo = buildGrassTuftGeometry();
  const baseOffsets = new Float32Array(MAX_GRASS_INSTANCES * 4); // x, z, scale, rotY
  const seeds = new Float32Array(MAX_GRASS_INSTANCES * 2); // phase, colorMix

  for (let i = 0; i < MAX_GRASS_INSTANCES; i++) {
    baseOffsets[i * 4] = rng() * GRASS_TILE_SIZE;
    baseOffsets[i * 4 + 1] = rng() * GRASS_TILE_SIZE;
    baseOffsets[i * 4 + 2] = 0.72 + Math.pow(rng(), 0.75) * 0.92;
    baseOffsets[i * 4 + 3] = rng() * Math.PI * 2;
    seeds[i * 2] = rng() * 6.283185;
    seeds[i * 2 + 1] = rng();
  }

  grassGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(baseOffsets, 4));
  grassGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 2));

  const grassUniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: 0.4 },
    uCenterPos: { value: new THREE.Vector3(0, 14, 0) },
    uPlayerPos: { value: new THREE.Vector3(0, 14, 0) },
    uJeepPos: { value: new THREE.Vector3(9999, 0, 9999) },
    uJeepActive: { value: 0 },
    uTileSize: { value: GRASS_TILE_SIZE },
    uWorldSize: { value: WORLD_SIZE },
    uHeightMask: { value: heightMaskTex },
    uKeyLightDir: { value: new THREE.Vector3(-0.8, 0.35, 0.4).normalize() },
    uKeyLightColor: { value: new THREE.Color(0xffc885) },
    uSssColor: { value: new THREE.Color(0xffcf70) },
    uSssStrength: { value: 0.45 },
    uAmbientColor: { value: new THREE.Color(0x526b5c) },
    uFogColor: { value: new THREE.Color(0xe6a674) },
    uFogDensity: { value: 0.00072 },
  };

  const grassMat = new THREE.ShaderMaterial({
    name: 'Ridge9ValheimWindGrass',
    uniforms: grassUniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aOffset;
      attribute vec2 aSeed;

      uniform float uTime;
      uniform float uWindStrength;
      uniform vec3 uCenterPos;
      uniform vec3 uPlayerPos;
      uniform vec3 uJeepPos;
      uniform float uJeepActive;
      uniform float uTileSize;
      uniform float uWorldSize;
      uniform sampler2D uHeightMask;

      varying float vHeightT;
      varying float vShade;
      varying float vDry;
      varying float vFogDepth;
      varying float vBackLight;
      uniform vec3 uKeyLightDir;

      // Exact 16-bit height decode from RGBA texture with manual bilinear interpolation
      vec4 sampleWorld(vec2 worldXZ) {
        vec2 uv = (worldXZ + uWorldSize * 0.5) / uWorldSize;
        uv = clamp(uv, 0.001, 0.999);
        float texSize = 512.0;
        vec2 fuv = uv * (texSize - 1.0);
        vec2 i0 = floor(fuv);
        vec2 frac = fuv - i0;

        vec4 t00 = texture2D(uHeightMask, (i0 + vec2(0.0, 0.0) + 0.5) / texSize);
        vec4 t10 = texture2D(uHeightMask, (i0 + vec2(1.0, 0.0) + 0.5) / texSize);
        vec4 t01 = texture2D(uHeightMask, (i0 + vec2(0.0, 1.0) + 0.5) / texSize);
        vec4 t11 = texture2D(uHeightMask, (i0 + vec2(1.0, 1.0) + 0.5) / texSize);

        float h00 = (t00.r * 255.0 * 256.0 + t00.g * 255.0) / 65535.0;
        float h10 = (t10.r * 255.0 * 256.0 + t10.g * 255.0) / 65535.0;
        float h01 = (t01.r * 255.0 * 256.0 + t01.g * 255.0) / 65535.0;
        float h11 = (t11.r * 255.0 * 256.0 + t11.g * 255.0) / 65535.0;

        float hNorm = mix(mix(h00, h10, frac.x), mix(h01, h11, frac.x), frac.y);
        float h = -12.0 + hNorm * 272.0;
        float mask = mix(mix(t00.b, t10.b, frac.x), mix(t01.b, t11.b, frac.x), frac.y);
        float dry = mix(mix(t00.a, t10.a, frac.x), mix(t01.a, t11.a, frac.x), frac.y);
        return vec4(h, mask, dry, 1.0);
      }

      void main() {
        float halfTile = uTileSize * 0.5;
        vec2 wrapped = mod(aOffset.xy - uCenterPos.xz + halfTile, uTileSize) - halfTile;
        vec2 worldXZ = uCenterPos.xz + wrapped;

        vec4 wm = sampleWorld(worldXZ);
        float distNorm = length(wrapped) / halfTile;
        float edgeFade = 1.0 - smoothstep(0.68, 1.0, distNorm);
        float scale = aOffset.z * wm.y * edgeFade;

        // Collapse masked tufts to zero cheaply
        if (scale < 0.04) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        // Rotate tuft around Y
        float c = cos(aOffset.w);
        float s = sin(aOffset.w);
        vec3 local = vec3(
          position.x * c - position.z * s,
          position.y,
          position.x * s + position.z * c
        ) * scale;

        float ht = uv.y;
        // Rolling Valheim-style wind waves across the meadow
        float wave = sin(uTime * (1.3 + uWindStrength * 0.8) + worldXZ.x * 0.14 + worldXZ.y * 0.09)
                   + 0.48 * sin(uTime * (2.6 + uWindStrength * 1.1) + worldXZ.x * 0.34 - worldXZ.y * 0.25 + aSeed.x);
        float gust = wave * (0.14 + uWindStrength * 0.24) * ht * ht;
        local.x += gust * 0.92;
        local.z += gust * 0.42;
        local.y -= abs(gust) * 0.22;

        // Live player push-bend
        vec2 toPlayer = worldXZ - uPlayerPos.xz;
        float dPlayer = length(toPlayer);
        if (dPlayer < 1.35 && abs(wm.x - (uPlayerPos.y - 1.5)) < 2.2) {
          float push = (1.0 - dPlayer / 1.35) * ht * 0.65;
          vec2 dir = dPlayer > 0.01 ? toPlayer / dPlayer : vec2(1.0, 0.0);
          local.xz += dir * push;
          local.y -= push * 0.48;
        }

        // Live 4x4 Jeep push-bend
        if (uJeepActive > 0.5) {
          vec2 toJeep = worldXZ - uJeepPos.xz;
          float dJeep = length(toJeep);
          if (dJeep < 2.65 && abs(wm.x - uJeepPos.y) < 2.8) {
            float pushJ = (1.0 - dJeep / 2.65) * ht * 1.05;
            vec2 dirJ = dJeep > 0.01 ? toJeep / dJeep : vec2(0.0, 1.0);
            local.xz += dirJ * pushJ;
            local.y -= pushJ * 0.68;
          }
        }

        vec3 worldPos = vec3(worldXZ.x + local.x, wm.x + local.y, worldXZ.y + local.z);
        vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
        gl_Position = projectionMatrix * mvPos;

        vec3 viewDir = normalize(worldPos - cameraPosition);
        vBackLight = pow(clamp(dot(viewDir, normalize(uKeyLightDir)), 0.0, 1.0), 3.0);
        vHeightT = ht;
        vShade = 0.62 + 0.38 * aSeed.y;
        vDry = wm.z * 0.7 + aSeed.y * 0.3;
        vFogDepth = -mvPos.z;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uKeyLightColor;
      uniform vec3 uSssColor;
      uniform float uSssStrength;
      uniform vec3 uAmbientColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying float vHeightT;
      varying float vShade;
      varying float vDry;
      varying float vFogDepth;
      varying float vBackLight;

      void main() {
        vec3 baseLush = vec3(0.075, 0.135, 0.046); // Rooted directly into terrain lushMossTurf AO
        vec3 tipLush  = vec3(0.24, 0.36, 0.12);
        vec3 tipDry   = vec3(0.38, 0.34, 0.14);

        vec3 tipCol = mix(tipLush, tipDry, smoothstep(0.32, 0.90, vDry));
        vec3 albedo = mix(baseLush, tipCol, smoothstep(0.0, 0.9, vHeightT)) * vShade;

        // Soft top-lit AO gradient (dark roots, warm sunlit tips)
        float ao = mix(0.45, 1.06, vHeightT);
        vec3 lit = albedo * (uAmbientColor * 1.15 + uKeyLightColor * 0.52) * ao;
        lit += albedo * uSssColor * (0.16 + vBackLight * 0.80) * uSssStrength * vHeightT;

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        vec3 finalCol = mix(lit, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });

  const grassInst = new THREE.Mesh(grassGeo, grassMat);
  grassInst.name = 'ScrollingWindGrassInner';
  grassInst.frustumCulled = false;
  grassInst.receiveShadow = false;
  grassInst.castShadow = false;
  // Use proper InstancedBufferGeometry so WebGL2 instancing activates cleanly
  const instGrassGeo = new THREE.InstancedBufferGeometry();
  instGrassGeo.copy(grassGeo as unknown as THREE.InstancedBufferGeometry);
  instGrassGeo.setAttribute('position', grassGeo.getAttribute('position'));
  instGrassGeo.setAttribute('normal', grassGeo.getAttribute('normal'));
  instGrassGeo.setAttribute('uv', grassGeo.getAttribute('uv'));
  instGrassGeo.setAttribute('aOffset', grassGeo.getAttribute('aOffset'));
  instGrassGeo.setAttribute('aSeed', grassGeo.getAttribute('aSeed'));
  instGrassGeo.setIndex(grassGeo.getIndex());
  instGrassGeo.instanceCount = MAX_GRASS_INSTANCES;
  instGrassGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2000);
  grassInst.geometry = instGrassGeo;
  grassGeo.dispose();
  group.add(grassInst);

  // Outer LOD ring (52m .. drawDistance): wider sparser 2-blade tufts blending smoothly into turf!
  const outerGeoBase = buildOuterGrassTuftGeometry();
  const outerOffsets = new Float32Array(MAX_OUTER_GRASS * 4);
  const outerSeeds = new Float32Array(MAX_OUTER_GRASS * 2);
  const OUTER_BASE_TILE = 280.0;
  for (let i = 0; i < MAX_OUTER_GRASS; i++) {
    outerOffsets[i * 4] = rng() * OUTER_BASE_TILE;
    outerOffsets[i * 4 + 1] = rng() * OUTER_BASE_TILE;
    outerOffsets[i * 4 + 2] = 0.85 + rng() * 1.15;
    outerOffsets[i * 4 + 3] = rng() * Math.PI * 2;
    outerSeeds[i * 2] = rng() * 6.283185;
    outerSeeds[i * 2 + 1] = rng();
  }
  const instOuterGeo = new THREE.InstancedBufferGeometry();
  instOuterGeo.setAttribute('position', outerGeoBase.getAttribute('position'));
  instOuterGeo.setAttribute('normal', outerGeoBase.getAttribute('normal'));
  instOuterGeo.setAttribute('uv', outerGeoBase.getAttribute('uv'));
  instOuterGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(outerOffsets, 4));
  instOuterGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(outerSeeds, 2));
  instOuterGeo.setIndex(outerGeoBase.getIndex());
  instOuterGeo.instanceCount = MAX_OUTER_GRASS;
  instOuterGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2000);
  outerGeoBase.dispose();

  const outerUniforms = {
    uTime: grassUniforms.uTime,
    uWindStrength: grassUniforms.uWindStrength,
    uCenterPos: grassUniforms.uCenterPos,
    uTileSize: { value: OUTER_BASE_TILE },
    uDrawDist: { value: 140.0 },
    uWorldSize: grassUniforms.uWorldSize,
    uHeightMask: grassUniforms.uHeightMask,
    uKeyLightColor: grassUniforms.uKeyLightColor,
    uAmbientColor: grassUniforms.uAmbientColor,
    uFogColor: grassUniforms.uFogColor,
    uFogDensity: grassUniforms.uFogDensity,
  };

  const outerMat = new THREE.ShaderMaterial({
    name: 'Ridge9OuterLodGrass',
    uniforms: outerUniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aOffset;
      attribute vec2 aSeed;
      uniform float uTime;
      uniform float uWindStrength;
      uniform vec3 uCenterPos;
      uniform float uTileSize;
      uniform float uDrawDist;
      uniform float uWorldSize;
      uniform sampler2D uHeightMask;
      varying float vHeightT;
      varying float vDry;
      varying float vFogDepth;
      varying float vShade;

      vec4 sampleWorld(vec2 worldXZ) {
        vec2 uv = clamp((worldXZ + uWorldSize * 0.5) / uWorldSize, 0.001, 0.999);
        float texSize = 512.0;
        vec2 fuv = uv * (texSize - 1.0);
        vec2 i0 = floor(fuv);
        vec2 frac = fuv - i0;
        vec4 t00 = texture2D(uHeightMask, (i0 + vec2(0.0, 0.0) + 0.5) / texSize);
        vec4 t10 = texture2D(uHeightMask, (i0 + vec2(1.0, 0.0) + 0.5) / texSize);
        vec4 t01 = texture2D(uHeightMask, (i0 + vec2(0.0, 1.0) + 0.5) / texSize);
        vec4 t11 = texture2D(uHeightMask, (i0 + vec2(1.0, 1.0) + 0.5) / texSize);
        float h00 = (t00.r * 255.0 * 256.0 + t00.g * 255.0) / 65535.0;
        float h10 = (t10.r * 255.0 * 256.0 + t10.g * 255.0) / 65535.0;
        float h01 = (t01.r * 255.0 * 256.0 + t01.g * 255.0) / 65535.0;
        float h11 = (t11.r * 255.0 * 256.0 + t11.g * 255.0) / 65535.0;
        float h = -12.0 + mix(mix(h00, h10, frac.x), mix(h01, h11, frac.x), frac.y) * 272.0;
        float mask = mix(mix(t00.b, t10.b, frac.x), mix(t01.b, t11.b, frac.x), frac.y);
        float dry = mix(mix(t00.a, t10.a, frac.x), mix(t01.a, t11.a, frac.x), frac.y);
        return vec4(h, mask, dry, 1.0);
      }

      void main() {
        float halfTile = uTileSize * 0.5;
        vec2 wrapped = mod(aOffset.xy - uCenterPos.xz + halfTile, uTileSize) - halfTile;
        vec2 worldXZ = uCenterPos.xz + wrapped;
        float r = length(wrapped);
        // Smooth inner fade-in from 36..52m and outer fade-out toward drawDist
        float ringMask = smoothstep(36.0, 52.0, r) * (1.0 - smoothstep(uDrawDist * 0.68, uDrawDist, r));
        vec4 wm = sampleWorld(worldXZ);
        float scale = aOffset.z * wm.y * ringMask;
        if (scale < 0.05) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        float c = cos(aOffset.w);
        float s = sin(aOffset.w);
        vec3 local = vec3(position.x * c - position.z * s, position.y, position.x * s + position.z * c) * scale;
        float ht = uv.y;
        float wave = sin(uTime * (1.1 + uWindStrength * 0.6) + worldXZ.x * 0.10 + worldXZ.y * 0.08 + aSeed.x);
        local.x += wave * (0.14 + uWindStrength * 0.18) * ht * ht;
        vec3 worldPos = vec3(worldXZ.x + local.x, wm.x + local.y, worldXZ.y + local.z);
        vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
        gl_Position = projectionMatrix * mvPos;
        vHeightT = ht;
        vDry = wm.z * 0.72 + aSeed.y * 0.28;
        vShade = 0.68 + 0.32 * aSeed.y;
        vFogDepth = -mvPos.z;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uKeyLightColor;
      uniform vec3 uAmbientColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying float vHeightT;
      varying float vDry;
      varying float vFogDepth;
      varying float vShade;
      void main() {
        vec3 baseCol = vec3(0.082, 0.138, 0.048);
        vec3 tipCol = mix(vec3(0.18, 0.26, 0.09), vec3(0.28, 0.26, 0.11), smoothstep(0.32, 0.85, vDry));
        vec3 albedo = mix(baseCol, tipCol, vHeightT) * vShade;
        vec3 lit = albedo * (uAmbientColor * 1.12 + uKeyLightColor * 0.48) * mix(0.58, 1.0, vHeightT);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        gl_FragColor = vec4(mix(lit, uFogColor, clamp(fogFactor, 0.0, 1.0)), 1.0);
      }
    `,
  });

  const outerGrassInst = new THREE.Mesh(instOuterGeo, outerMat);
  outerGrassInst.name = 'ScrollingWindGrassOuterLOD';
  outerGrassInst.frustumCulled = false;
  group.add(outerGrassInst);

  // ---------------------------------------------------------------------------
  // 2. Natural Ground Clutter: Fallen Logs, Mossy Pebbles, Wildflowers & Mushrooms
  // ---------------------------------------------------------------------------
  const dummy = new THREE.Object3D();
  const tmpN = new THREE.Vector3();
  const tmpCol = new THREE.Color();

  const isClearProp = (x: number, z: number): boolean => {
    if (Math.hypot(x, z) < 7.5) return true;
    if (x > -4.2 && x < 3.6 && z > 3.5 && z < 16.0) return true;
    if (Math.hypot(x - COMPOUND_LAYOUT.generatorShed.x, z - COMPOUND_LAYOUT.generatorShed.z) < 4.5) return true;
    if (Math.hypot(x - COMPOUND_LAYOUT.outhouse.x, z - COMPOUND_LAYOUT.outhouse.z) < 2.6) return true;
    if (Math.hypot(x - COMPOUND_LAYOUT.campfire.x, z - COMPOUND_LAYOUT.campfire.z) < 3.0) return true;
    if (Math.hypot(x - COMPOUND_LAYOUT.jeepBay.x, z - COMPOUND_LAYOUT.jeepBay.z) < 4.2) return true;
    if (getCompoundTrailFactor(x, z) > 0.35) return true;
    const tq = queryTrailNetwork(x, z);
    if (tq.trailId && tq.distance < tq.halfWidth + 1.2) return true;
    if (getLakeNormalizedDistance(x, z) < 1.05) return true;
    return false;
  };

  // A) Mossy cobbles & pebbles
  const pebbleGeo = new THREE.DodecahedronGeometry(0.24, 0);
  pebbleGeo.scale(1.25, 0.62, 1.0);
  const pebbleMat = new THREE.MeshStandardMaterial({
    color: 0x7a7b74,
    roughness: 0.92,
    metalness: 0.02,
  });
  const pebblePts: Array<{ x: number; y: number; z: number; s: number; rx: number; ry: number; rz: number; c: number }> = [];
  for (let i = 0; i < 480; i++) {
    const a = rng() * Math.PI * 2;
    const rad = 8 + Math.pow(rng(), 0.72) * 145;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    if (getLakeNormalizedDistance(x, z) < 1.02) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.3) continue;
    if (Math.hypot(x, z) < 5.5) continue;
    const s = 0.55 + rng() * 1.45;
    pebblePts.push({ x, y: y - s * 0.08, z, s, rx: rng() * 0.4, ry: rng() * 6.28, rz: rng() * 0.4, c: 0.78 + rng() * 0.36 });
  }
  const pebbleInst = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebblePts.length);
  pebbleInst.name = 'GroundPebbles';
  pebbleInst.receiveShadow = true;
  for (let i = 0; i < pebblePts.length; i++) {
    const p = pebblePts[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(p.rx, p.ry, p.rz);
    dummy.scale.setScalar(p.s);
    dummy.updateMatrix();
    pebbleInst.setMatrixAt(i, dummy.matrix);
    tmpCol.setRGB(p.c * 0.96, p.c, p.c * 0.92);
    pebbleInst.setColorAt(i, tmpCol);
  }
  pebbleInst.instanceMatrix.needsUpdate = true;
  if (pebbleInst.instanceColor) pebbleInst.instanceColor.needsUpdate = true;
  group.add(pebbleInst);

  // B) Fallen weathered pine logs around clearing edge + damp mushrooms beside them
  const logGeo = new THREE.CylinderGeometry(0.18, 0.24, 3.6, 8);
  logGeo.rotateZ(Math.PI / 2);
  const logMat = new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.96 });
  const mushCapGeo = new THREE.SphereGeometry(0.085, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.6);
  const mushMat = new THREE.MeshStandardMaterial({ color: 0xd46a42, roughness: 0.72 });

  const logs: Array<{ x: number; y: number; z: number; ry: number; s: number }> = [];
  const mushrooms: Array<{ x: number; y: number; z: number; s: number }> = [];
  for (let i = 0; i < 65 && logs.length < 28; i++) {
    const a = rng() * Math.PI * 2;
    const rad = 22 + rng() * 68;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    if (isClearProp(x, z)) continue;
    const y = getTerrainHeight(x, z);
    getTerrainNormal(x, z, tmpN);
    if (tmpN.y < 0.85 || y < WATER_LEVEL + 1.2) continue;
    const ry = rng() * Math.PI * 2;
    const s = 0.75 + rng() * 0.6;
    logs.push({ x, y: y + 0.04, z, ry, s });
    for (let m = 0; m < 3; m++) {
      const mx = x + (rng() - 0.5) * 2.2;
      const mz = z + (rng() - 0.5) * 2.2;
      mushrooms.push({
        x: mx,
        y: getTerrainHeight(mx, mz) + 0.05,
        z: mz,
        s: 0.65 + rng() * 0.75,
      });
    }
  }

  const logInst = new THREE.InstancedMesh(logGeo, logMat, logs.length);
  logInst.name = 'FallenPineLogs';
  logInst.receiveShadow = true;
  logInst.castShadow = false;
  for (let i = 0; i < logs.length; i++) {
    const l = logs[i];
    dummy.position.set(l.x, l.y, l.z);
    dummy.rotation.set(0, l.ry, 0);
    dummy.scale.setScalar(l.s);
    dummy.updateMatrix();
    logInst.setMatrixAt(i, dummy.matrix);
  }
  logInst.instanceMatrix.needsUpdate = true;
  group.add(logInst);

  const mushInst = new THREE.InstancedMesh(mushCapGeo, mushMat, mushrooms.length);
  mushInst.name = 'DampLogMushrooms';
  for (let i = 0; i < mushrooms.length; i++) {
    const m = mushrooms[i];
    dummy.position.set(m.x, m.y, m.z);
    dummy.rotation.set(0, rng() * 6.28, 0);
    dummy.scale.setScalar(m.s);
    dummy.updateMatrix();
    mushInst.setMatrixAt(i, dummy.matrix);
  }
  mushInst.instanceMatrix.needsUpdate = true;
  group.add(mushInst);

  // C) Alpine wildflowers & heather patches scattered softly through meadows
  const flowerGeo = new THREE.IcosahedronGeometry(0.11, 0);
  const flowerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
  });
  const flowerPalette = [0xc9a84a, 0xd8d2b8, 0x9b7eb5, 0xc47b60];
  const flowerPts: Array<{ x: number; y: number; z: number; s: number; col: number }> = [];
  for (let i = 0; i < 420; i++) {
    const a = rng() * Math.PI * 2;
    const rad = 11 + Math.pow(rng(), 0.78) * 115;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    if (isClearProp(x, z)) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 1.0) continue;
    flowerPts.push({
      x,
      y: y + 0.24,
      z,
      s: 0.55 + rng() * 0.85,
      col: flowerPalette[Math.floor(rng() * flowerPalette.length)],
    });
  }
  const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerPts.length);
  flowerInst.name = 'AlpineWildflowers';
  for (let i = 0; i < flowerPts.length; i++) {
    const f = flowerPts[i];
    dummy.position.set(f.x, f.y, f.z);
    dummy.rotation.set(0, rng() * 6.28, 0);
    dummy.scale.set(f.s * 1.1, f.s * 0.65, f.s * 1.1);
    dummy.updateMatrix();
    flowerInst.setMatrixAt(i, dummy.matrix);
    tmpCol.setHex(f.col);
    flowerInst.setColorAt(i, tmpCol);
  }
  flowerInst.instanceMatrix.needsUpdate = true;
  if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
  group.add(flowerInst);

  return {
    group,
    setGrassCount(count: number) {
      instGrassGeo.instanceCount = Math.max(0, Math.min(MAX_GRASS_INSTANCES, Math.round(count)));
      const ratio = Math.max(0.25, Math.min(1, count / MAX_GRASS_INSTANCES));
      instOuterGeo.instanceCount = Math.round(MAX_OUTER_GRASS * ratio);
    },
    setDrawDistance(meters: number) {
      const clamped = Math.max(60, Math.min(190, meters));
      outerUniforms.uDrawDist.value = clamped;
    },
    update(
      elapsedTime,
      windStrength,
      playerPos,
      jeepPos,
      keyLightDir,
      keyLightColorHex,
      sssColorHex,
      sssStrength,
      ambientTintHex,
      fogColorHex,
      fogDensity,
    ) {
      const inCoreHub = Math.max(Math.abs(playerPos.x), Math.abs(playerPos.z)) < 470;
      group.visible = inCoreHub;
      if (!inCoreHub) return;
      grassUniforms.uTime.value = elapsedTime;
      grassUniforms.uWindStrength.value = windStrength;
      grassUniforms.uCenterPos.value.copy(playerPos);
      grassUniforms.uPlayerPos.value.copy(playerPos);
      if (jeepPos) {
        grassUniforms.uJeepPos.value.copy(jeepPos);
        grassUniforms.uJeepActive.value = 1.0;
      } else {
        grassUniforms.uJeepActive.value = 0.0;
      }
      grassUniforms.uKeyLightDir.value.copy(keyLightDir).normalize();
      grassUniforms.uKeyLightColor.value.setHex(keyLightColorHex);
      grassUniforms.uSssColor.value.setHex(sssColorHex);
      grassUniforms.uSssStrength.value = sssStrength;
      grassUniforms.uAmbientColor.value.setHex(ambientTintHex);
      grassUniforms.uFogColor.value.setHex(fogColorHex);
      grassUniforms.uFogDensity.value = fogDensity;
    },
    dispose() {
      heightMaskTex.dispose();
      instGrassGeo.dispose();
      grassMat.dispose();
      instOuterGeo.dispose();
      outerMat.dispose();
      pebbleGeo.dispose();
      pebbleMat.dispose();
      logGeo.dispose();
      logMat.dispose();
      mushCapGeo.dispose();
      mushMat.dispose();
      flowerGeo.dispose();
      flowerMat.dispose();
    },
  };
}
