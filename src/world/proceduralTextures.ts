import * as THREE from 'three';
import type { LoadedCC0Assets } from '../engine/assetLoader';
import { fbm2D, mulberry32 } from './noise';

export interface PbrTextureSet {
  map: THREE.Texture;
  roughnessMap: THREE.Texture;
  normalMap: THREE.Texture;
  aoMap?: THREE.Texture;
  dispose: () => void;
}

export interface ProceduralTextureLibrary {
  deckWood: PbrTextureSet;
  cabinFloorWood: PbrTextureSet;
  sidingWood: PbrTextureSet;
  shingleRoof: PbrTextureSet;
  bark: PbrTextureSet;
  galvanizedMetal: PbrTextureSet;
  darkRubber: PbrTextureSet;
  weatheredConcrete: PbrTextureSet;
  rockDetail: PbrTextureSet;
  groundMicro: THREE.CanvasTexture;
  pineFrondMap: THREE.CanvasTexture;
  fernTuftMap: THREE.CanvasTexture;
  grassTuftMap: THREE.CanvasTexture;
  pilingWetMap: THREE.CanvasTexture;
  foundationContactMap: THREE.CanvasTexture;
  radioFaceMap: THREE.CanvasTexture;
  overrideWithCC0: (cc0: LoadedCC0Assets) => void;
  applyAnisotropy: (level: number, maxGpuAnisotropy: number) => void;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to acquire 2D canvas context.');
  return [canvas, ctx];
}

function configureTex(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeat = true,
  anisotropy = 4,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a tileable tangent-space normal map from a scalar height buffer [0..1].
 */
function heightToNormalCanvas(height: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const at = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 3x3 Sobel filter for crisp smooth normals
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const i = (y * size + x) * 4;
      data[i] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function createWoodPlankSet(
  seed: number,
  baseRgb: [number, number, number],
  seamRgb: [number, number, number],
  planks: number,
  roughBase: number,
  wornScuffs: boolean,
): PbrTextureSet {
  const size = 512;
  const rng = mulberry32(seed);
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const plankH = size / planks;

  // Precompute per-plank tint, knot positions, and end-butt seam positions
  const plankTint = Array.from({ length: planks }, () => (rng() - 0.5) * 26);
  const plankSeamX = Array.from({ length: planks }, () => Math.floor(rng() * size));
  const knots: Array<{ x: number; y: number; rx: number; ry: number }> = [];
  for (let p = 0; p < planks; p++) {
    const kCount = rng() > 0.35 ? 1 + (rng() > 0.65 ? 1 : 0) : 0;
    for (let k = 0; k < kCount; k++) {
      knots.push({
        x: rng() * size,
        y: p * plankH + 14 + rng() * Math.max(8, plankH - 28),
        rx: 10 + rng() * 14,
        ry: 4 + rng() * 6,
      });
    }
  }

  for (let y = 0; y < size; y++) {
    const pIdx = Math.min(planks - 1, Math.floor(y / plankH));
    const localY = y - pIdx * plankH;
    const distEdgeY = Math.min(localY, plankH - localY);
    const buttX = plankSeamX[pIdx];
    const tint = plankTint[pIdx];

    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const p4 = i * 4;

      // Seamless periodic grain along X using sin/cos wrapped noise
      const u = (x / size) * Math.PI * 2;
      const warpX = Math.cos(u) * 1.4;
      const warpZ = Math.sin(u) * 1.4;
      const fine = fbm2D(warpX * 1.6 + pIdx * 3.7, y * 0.24 + warpZ * 0.8, 3);
      const fiber = Math.sin(y * 0.62 + fine * 5.2 + pIdx * 2.1) * 0.5 + 0.5;
      const macro = fbm2D(warpX * 0.8 + pIdx * 5.1, y * 0.04, 2) * 0.5 + 0.5;

      // Subtle knot darkening and height dip
      let knotAmt = 0;
      for (const k of knots) {
        let dx = Math.abs(x - k.x);
        if (dx > size * 0.5) dx = size - dx;
        const dy = y - k.y;
        const d = Math.hypot(dx / k.rx, dy / k.ry);
        if (d < 1.35) {
          knotAmt = Math.max(knotAmt, Math.max(0, 1 - d / 1.35));
        }
      }

      // Plank seams (horizontal groove + staggered vertical end butt joint)
      let distButt = Math.abs(x - buttX);
      if (distButt > size * 0.5) distButt = size - distButt;
      const seamY = distEdgeY < 2.5 ? 1 - distEdgeY / 2.5 : 0;
      const seamX = distButt < 2.0 ? 1 - distButt / 2.0 : 0;
      const seam = Math.max(seamY, seamX * 0.72);

      // Subtle weathered foot-traffic scuff lightening for outdoor catwalk
      const scuff = wornScuffs
        ? Math.max(0, fbm2D(x * 0.018 + 7.1, y * 0.018 - 3.3, 3)) * 0.22
        : 0;

      const grainShade = (fiber - 0.5) * 18 + (macro - 0.5) * 16 + tint + scuff * 34 - knotAmt * 38;
      const r = Math.max(0, Math.min(255, baseRgb[0] + grainShade));
      const g = Math.max(0, Math.min(255, baseRgb[1] + grainShade * 0.88));
      const b = Math.max(0, Math.min(255, baseRgb[2] + grainShade * 0.74));

      aImg.data[p4] = Math.round(r * (1 - seam) + seamRgb[0] * seam);
      aImg.data[p4 + 1] = Math.round(g * (1 - seam) + seamRgb[1] * seam);
      aImg.data[p4 + 2] = Math.round(b * (1 - seam) + seamRgb[2] * seam);
      aImg.data[p4 + 3] = 255;

      const rough = Math.max(
        0.35,
        Math.min(0.98, roughBase + (1 - fiber) * 0.14 + seam * 0.18 - scuff * 0.22 + knotAmt * 0.1),
      );
      const rByte = Math.round(rough * 255);
      rImg.data[p4] = rByte;
      rImg.data[p4 + 1] = rByte;
      rImg.data[p4 + 2] = rByte;
      rImg.data[p4 + 3] = 255;

      height[i] = Math.max(0, Math.min(1, 0.55 + (fiber - 0.5) * 0.16 - knotAmt * 0.18 - seam * 0.52));
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalC = heightToNormalCanvas(height, size, 2.2);

  const map = configureTex(albedoC, true);
  const roughnessMap = configureTex(roughC, false);
  const normalMap = configureTex(normalC, false);
  return {
    map,
    roughnessMap,
    normalMap,
    dispose() {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

function createShingleRoofSet(): PbrTextureSet {
  const size = 512;
  const rng = mulberry32(4419);
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const rows = 10;
  const cols = 8;
  const rowH = size / rows;
  const colW = size / cols;
  const tileShift = Array.from({ length: rows * cols }, () => (rng() - 0.5) * 20);

  for (let y = 0; y < size; y++) {
    const row = Math.min(rows - 1, Math.floor(y / rowH));
    const ly = (y - row * rowH) / rowH;
    const xOff = (row % 2) * (colW * 0.5);
    for (let x = 0; x < size; x++) {
      const wx = (x + xOff) % size;
      const col = Math.min(cols - 1, Math.floor(wx / colW));
      const lx = wx - col * colW;
      const gap = Math.min(lx, colW - lx) < 2.2 || ly < 0.08;
      const n = fbm2D(x * 0.06, y * 0.06, 3);
      const tVar = tileShift[row * cols + col];
      const base = gap ? 38 : 74 + tVar + n * 16 + ly * 12;

      const i = y * size + x;
      const p4 = i * 4;
      aImg.data[p4] = Math.max(0, Math.min(255, Math.round(base * 1.02)));
      aImg.data[p4 + 1] = Math.max(0, Math.min(255, Math.round(base * 0.96)));
      aImg.data[p4 + 2] = Math.max(0, Math.min(255, Math.round(base * 0.91)));
      aImg.data[p4 + 3] = 255;

      const rByte = Math.round(Math.max(0.65, Math.min(0.98, 0.84 + n * 0.12)) * 255);
      rImg.data[p4] = rByte;
      rImg.data[p4 + 1] = rByte;
      rImg.data[p4 + 2] = rByte;
      rImg.data[p4 + 3] = 255;

      height[i] = gap ? 0.15 : 0.35 + ly * 0.45 + n * 0.1;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const map = configureTex(albedoC, true);
  const roughnessMap = configureTex(roughC, false);
  const normalMap = configureTex(heightToNormalCanvas(height, size, 2.5), false);
  return {
    map,
    roughnessMap,
    normalMap,
    dispose() {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

function createBarkSet(): PbrTextureSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const nx = Math.cos(u) * 2.2;
      const ny = Math.sin(u) * 2.2;
      const ridge = Math.abs(fbm2D(nx * 2.4 + Math.cos(v) * 0.35, ny * 2.4 + y * 0.04, 4));
      const plate = 1 - Math.pow(ridge, 0.75);
      const i = y * size + x;
      const p4 = i * 4;
      const s = 0.62 + plate * 0.48;
      aImg.data[p4] = Math.round(92 * s);
      aImg.data[p4 + 1] = Math.round(68 * s);
      aImg.data[p4 + 2] = Math.round(52 * s);
      aImg.data[p4 + 3] = 255;

      const rByte = Math.round((0.88 + (1 - plate) * 0.09) * 255);
      rImg.data[p4] = rByte;
      rImg.data[p4 + 1] = rByte;
      rImg.data[p4 + 2] = rByte;
      rImg.data[p4 + 3] = 255;
      height[i] = plate;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const map = configureTex(albedoC, true);
  const roughnessMap = configureTex(roughC, false);
  const normalMap = configureTex(heightToNormalCanvas(height, size, 3.0), false);
  return {
    map,
    roughnessMap,
    normalMap,
    dispose() {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

function createMetalSet(
  baseRgb: [number, number, number],
  roughBase: number,
  ribbed: boolean,
  seed: number,
): PbrTextureSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm2D(x * 0.04 + seed, y * 0.04 - seed, 3);
      const streak = fbm2D(x * 0.14 + seed, y * 0.015, 2) * 0.12;
      const rib = ribbed ? Math.sin((x / size) * Math.PI * 2 * 16) * 0.5 + 0.5 : 0;
      const patina = Math.max(0, n) * 20;
      const i = y * size + x;
      const p4 = i * 4;
      aImg.data[p4] = Math.max(0, Math.min(255, Math.round(baseRgb[0] + patina - streak * 40 + rib * 12)));
      aImg.data[p4 + 1] = Math.max(0, Math.min(255, Math.round(baseRgb[1] + patina * 0.9 - streak * 36 + rib * 12)));
      aImg.data[p4 + 2] = Math.max(0, Math.min(255, Math.round(baseRgb[2] + patina * 0.78 - streak * 34 + rib * 12)));
      aImg.data[p4 + 3] = 255;

      const rough = Math.max(0.28, Math.min(0.95, roughBase + n * 0.15 + streak * 0.3));
      const rByte = Math.round(rough * 255);
      rImg.data[p4] = rByte;
      rImg.data[p4 + 1] = rByte;
      rImg.data[p4 + 2] = rByte;
      rImg.data[p4 + 3] = 255;

      height[i] = Math.max(0, Math.min(1, 0.5 + n * 0.14 + (rib - 0.5) * 0.48));
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const map = configureTex(albedoC, true);
  const roughnessMap = configureTex(roughC, false);
  const normalMap = configureTex(heightToNormalCanvas(height, size, ribbed ? 2.8 : 1.4), false);
  return {
    map,
    roughnessMap,
    normalMap,
    dispose() {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

function createConcreteSet(seed: number): PbrTextureSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n1 = fbm2D(x * 0.05 + seed, y * 0.05 - seed, 4);
      const pit = fbm2D(x * 0.24 + 11.2, y * 0.24 + 3.7, 2);
      const vGrad = y / size; // Subtle darkening near bottom (ground contact weathering)
      const moss = vGrad > 0.68 ? ((vGrad - 0.68) / 0.32) * (0.45 + Math.max(0, n1) * 0.55) : 0;

      const base = 138 + n1 * 24 + pit * 10;
      const i = y * size + x;
      const p4 = i * 4;
      aImg.data[p4] = Math.max(0, Math.min(255, Math.round(base * (1 - moss * 0.42) + 52 * moss * 0.22)));
      aImg.data[p4 + 1] = Math.max(0, Math.min(255, Math.round(base * 0.96 * (1 - moss * 0.32) + 72 * moss * 0.24)));
      aImg.data[p4 + 2] = Math.max(0, Math.min(255, Math.round(base * 0.90 * (1 - moss * 0.48) + 46 * moss * 0.16)));
      aImg.data[p4 + 3] = 255;

      const rByte = Math.round(Math.max(0.75, Math.min(0.99, 0.91 + n1 * 0.06)) * 255);
      rImg.data[p4] = rByte;
      rImg.data[p4 + 1] = rByte;
      rImg.data[p4 + 2] = rByte;
      rImg.data[p4 + 3] = 255;
      height[i] = Math.max(0, Math.min(1, 0.5 + n1 * 0.24 + pit * 0.22));
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const map = configureTex(albedoC, true, true);
  const roughnessMap = configureTex(roughC, false, true);
  const normalMap = configureTex(heightToNormalCanvas(height, size, 2.0), false, true);
  return {
    map,
    roughnessMap,
    normalMap,
    dispose() {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * True non-separable tileable 2D value noise (zero horizontal/vertical plaid banding!).
 */
function periodicHash(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function periodicNoise(u: number, v: number, period: number, seed: number): number {
  const px = u * period;
  const py = v * period;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = periodicHash(ix, iy, period, seed);
  const b = periodicHash(ix + 1, iy, period, seed);
  const c = periodicHash(ix, iy + 1, period, seed);
  const d = periodicHash(ix + 1, iy + 1, period, seed);
  return (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy) * 2 - 1;
}

function periodicFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * periodicNoise(u, v, period, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Tileable stratified fractured granite rock texture set for triplanar shaders.
 */
function createRockDetailSet(): PbrTextureSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = periodicFbm(u, v, 4, 3, 101);
      const mid = periodicFbm(u, v, 8, 3, 211);
      const micro = periodicFbm(u, v, 24, 2, 307);

      // Warped horizontal granite strata bands + vertical fracture joints
      const strata = Math.sin(v * Math.PI * 2 * 6.0 + macro * 2.6) * 0.5 + 0.5;
      const ridgeCrack = Math.pow(Math.max(0, 1 - Math.abs(mid) * 1.4), 3.0);
      const joint = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(u * Math.PI * 2 * 3.0 + macro * 2.2))), 6.0);
      const crack = Math.max(ridgeCrack * 0.65, joint * 0.45);

      const h = Math.max(0, Math.min(1, 0.54 + (strata - 0.5) * 0.22 + mid * 0.18 + micro * 0.10 - crack * 0.34));
      height[y * size + x] = h;

      // Brighter warm weathered Sierra granite so shadowed cliffs stay legible
      const shade = 0.72 + h * 0.42 - crack * 0.18 + (strata - 0.5) * 0.10;
      const p4 = (y * size + x) * 4;
      aImg.data[p4] = Math.max(0, Math.min(255, Math.round(184 * shade)));
      aImg.data[p4 + 1] = Math.max(0, Math.min(255, Math.round(168 * shade)));
      aImg.data[p4 + 2] = Math.max(0, Math.min(255, Math.round(150 * shade)));
      aImg.data[p4 + 3] = 255;

      const rough = Math.max(0.76, Math.min(0.98, 0.89 + crack * 0.08 - micro * 0.05));
      const rByte = Math.round(rough * 255);
      rImg.data[p4] = rByte;
      rImg.data[p4 + 1] = rByte;
      rImg.data[p4 + 2] = rByte;
      rImg.data[p4 + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const map = configureTex(albedoC, true);
  const roughnessMap = configureTex(roughC, false);
  const normalMap = configureTex(heightToNormalCanvas(height, size, 2.4), false);
  return {
    map,
    roughnessMap,
    normalMap,
    dispose() {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

function createGroundMicroTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = periodicFbm(u, v, 4, 3, 509);
      const n2 = periodicFbm(u, v, 16, 2, 613);
      // Smooth low-contrast variation so terrain stays organic and never stippled
      const vByte = Math.max(0, Math.min(255, Math.round((0.5 + n1 * 0.28 + n2 * 0.14) * 255)));
      const p4 = (y * size + x) * 4;
      img.data[p4] = vByte;
      img.data[p4 + 1] = vByte;
      img.data[p4 + 2] = vByte;
      img.data[p4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureTex(canvas, false);
}

/**
 * High-detail alpha-cut spruce/pine bough frond texture with zero alpha fringing.
 * Transparent background RGB is pre-filled with dark pine needle color to eliminate halos on mipmaps.
 */
function createPineFrondTexture(): THREE.CanvasTexture {
  const size = 512;
  const rng = mulberry32(7731);
  const [canvas, ctx] = makeCanvas(size, size);

  // RGB-padded transparent background (draw needles onto separate offscreen, composite RGB carefully)
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const startY = size * 0.94;
  const endY = size * 0.08;

  // Draw central woody twig stem
  ctx.strokeStyle = '#4e3928';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, startY);
  ctx.quadraticCurveTo(cx + 8, size * 0.52, cx - 2, endY + 26);
  ctx.stroke();

  // Draw lateral branchlets carrying layered dense individual needles
  const branches = 17;
  for (let b = 0; b < branches; b++) {
    const t = b / (branches - 1);
    const by = startY - (startY - endY) * (t * 0.92 + 0.03);
    const envelope = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.92 + 0.25);
    const maxLen = size * 0.42 * (1 - t * 0.52) * (0.68 + 0.32 * envelope);

    for (const side of [-1, 1]) {
      const len = maxLen * (0.82 + rng() * 0.32);
      const angle = side * (0.58 + (1 - t) * 0.42 + (rng() - 0.5) * 0.14);
      const tx = cx + Math.sin(angle) * len;
      const ty = by - Math.cos(angle) * len * 0.68;

      // Twig
      ctx.strokeStyle = '#533d2b';
      ctx.lineWidth = Math.max(2.5, 6.5 * (1 - t * 0.65));
      ctx.beginPath();
      ctx.moveTo(cx, by);
      ctx.lineTo(tx, ty);
      ctx.stroke();

      // Fan of individual pine needles along each branchlet
      const needleCount = Math.floor(24 + len * 0.14);
      for (let n = 0; n < needleCount; n++) {
        const nt = n / needleCount;
        const nx = cx + (tx - cx) * nt;
        const ny = by + (ty - by) * nt;
        const nSide = n % 2 === 0 ? 1 : -1;
        const nAng = angle + nSide * (0.52 + rng() * 0.55);
        const nLen = (18 + rng() * 24) * (1 - nt * 0.38) * (1 - t * 0.25);

        const ex = nx + Math.sin(nAng) * nLen;
        const ey = ny - Math.cos(nAng) * nLen * 0.85;

        // Slight inner-dark to outer-warm shading baked into frond so crown reads voluminous
        const bright = Math.round((0.55 + nt * 0.32 + t * 0.18 + (rng() - 0.5) * 0.16) * 255);
        const r = Math.min(255, Math.round(bright * 0.72));
        const g = Math.min(255, Math.round(bright * 0.92));
        const bl = Math.min(255, Math.round(bright * 0.62));
        ctx.strokeStyle = `rgb(${r},${g},${bl})`;
        ctx.lineWidth = 3.2 + rng() * 2.4;
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }
  }

  // Final tip needle tuft
  for (let n = 0; n < 26; n++) {
    const a = (rng() - 0.5) * 1.4;
    const l = 20 + rng() * 28;
    const bright = Math.round((0.75 + rng() * 0.22) * 255);
    ctx.strokeStyle = `rgb(${Math.round(bright * 0.74)},${Math.round(bright * 0.94)},${Math.round(bright * 0.64)})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx - 2, endY + 26);
    ctx.lineTo(cx - 2 + Math.sin(a) * l, endY + 26 - Math.cos(a) * l);
    ctx.stroke();
  }

  // Bleed RGB into transparent pixels to prevent black/white mipmap halos under alphaTest
  bleedAlphaEdges(ctx, size, [78, 96, 62]);

  const tex = configureTex(canvas, true, false, 4);
  return tex;
}

function createFernTuftTexture(): THREE.CanvasTexture {
  const size = 256;
  const rng = mulberry32(3199);
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const baseY = size * 0.95;

  const fronds = 7;
  for (let f = 0; f < fronds; f++) {
    const spread = (f / (fronds - 1) - 0.5) * 1.45 + (rng() - 0.5) * 0.14;
    const len = size * (0.64 + rng() * 0.25) * (1 - Math.abs(spread) * 0.22);
    const tipX = cx + Math.sin(spread) * len * 0.75;
    const tipY = baseY - Math.cos(spread) * len;

    ctx.strokeStyle = '#5c7542';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, baseY);
    ctx.quadraticCurveTo(cx + spread * 40, baseY - len * 0.55, tipX, tipY);
    ctx.stroke();

    const leaflets = 14;
    for (let l = 2; l < leaflets; l++) {
      const t = l / leaflets;
      const qx = (1 - t) * (1 - t) * cx + 2 * (1 - t) * t * (cx + spread * 40) + t * t * tipX;
      const qy = (1 - t) * (1 - t) * baseY + 2 * (1 - t) * t * (baseY - len * 0.55) + t * t * tipY;
      const lw = (1 - t * 0.75) * 24 + 5;
      for (const s of [-1, 1]) {
        const shade = Math.round((0.55 + t * 0.35 + (rng() - 0.5) * 0.15) * 185);
        ctx.fillStyle = `rgb(${Math.round(shade * 0.76)},${Math.round(shade * 1.0)},${Math.round(shade * 0.52)})`;
        ctx.beginPath();
        ctx.ellipse(qx + s * lw * 0.55, qy - 2, lw * 0.58, 4.2, spread * 0.65 - s * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  bleedAlphaEdges(ctx, size, [84, 108, 60]);
  return configureTex(canvas, true, false, 4);
}

function createGrassTuftTexture(): THREE.CanvasTexture {
  const size = 256;
  const rng = mulberry32(5521);
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const baseY = size * 0.98;
  for (let i = 0; i < 34; i++) {
    const startX = cx + (rng() - 0.5) * size * 0.48;
    const h = size * (0.42 + rng() * 0.48);
    const lean = (startX - cx) * 0.55 + (rng() - 0.5) * 38;
    const grad = ctx.createLinearGradient(startX, baseY, startX + lean, baseY - h);
    const warm = rng() > 0.62;
    grad.addColorStop(0, warm ? 'rgb(96,86,48)' : 'rgb(64,82,45)');
    grad.addColorStop(1, warm ? 'rgb(168,142,84)' : 'rgb(122,148,80)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 4 + rng() * 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(startX, baseY);
    ctx.quadraticCurveTo(startX + lean * 0.35, baseY - h * 0.55, startX + lean, baseY - h);
    ctx.stroke();
  }

  bleedAlphaEdges(ctx, size, [104, 114, 68]);
  return configureTex(canvas, true, false, 4);
}

function bleedAlphaEdges(
  ctx: CanvasRenderingContext2D,
  size: number,
  fallbackRgb: [number, number, number],
): void {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 16) {
      d[i] = fallbackRgb[0];
      d[i + 1] = fallbackRgb[1];
      d[i + 2] = fallbackRgb[2];
    }
  }
  ctx.putImageData(img, 0, 0);
}

function createVerticalWeatheringTexture(
  topRgb: [number, number, number],
  botRgb: [number, number, number],
  wetCutoff: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 256);
  const img = ctx.createImageData(128, 256);
  for (let y = 0; y < 256; y++) {
    const t = y / 255; // 0 top -> 1 bottom
    for (let x = 0; x < 128; x++) {
      const n = fbm2D(x * 0.08, y * 0.05, 3) * 0.08;
      const wet = Math.max(0, Math.min(1, (t - wetCutoff + n) / 0.16));
      const grain = fbm2D(x * 0.25, y * 0.08, 2) * 14;
      const p4 = (y * 128 + x) * 4;
      img.data[p4] = Math.max(0, Math.min(255, Math.round(topRgb[0] * (1 - wet) + botRgb[0] * wet + grain)));
      img.data[p4 + 1] = Math.max(0, Math.min(255, Math.round(topRgb[1] * (1 - wet) + botRgb[1] * wet + grain)));
      img.data[p4 + 2] = Math.max(0, Math.min(255, Math.round(topRgb[2] * (1 - wet) + botRgb[2] * wet + grain)));
      img.data[p4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureTex(canvas, true, false, 4);
}

function createRadioFaceTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 96);
  ctx.fillStyle = '#1f2522';
  ctx.fillRect(0, 0, 256, 96);

  // Subtle brushed metal bevel border
  ctx.strokeStyle = '#536058';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 88);

  // Speaker grille slots on left
  ctx.fillStyle = '#0e1110';
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(20, 22 + i * 9, 64, 4);
  }

  // Warm backlit frequency window
  ctx.fillStyle = '#334634';
  ctx.fillRect(102, 20, 88, 26);
  ctx.strokeStyle = '#8aa18c';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(102, 20, 88, 26);

  // Tick marks & frequency text
  ctx.fillStyle = '#d4f2c8';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('168.55 MHz', 108, 37);

  // Small label
  ctx.fillStyle = '#9aa89e';
  ctx.font = '9px sans-serif';
  ctx.fillText('USFS • CH-09', 104, 62);
  ctx.fillText('VOL       SQL', 104, 80);

  // Indicator dot cutout area
  ctx.fillStyle = '#101412';
  ctx.beginPath();
  ctx.arc(216, 26, 7, 0, Math.PI * 2);
  ctx.fill();

  return configureTex(canvas, true, false, 4);
}

export function createProceduralTextureLibrary(): ProceduralTextureLibrary {
  const deckWood = createWoodPlankSet(101, [142, 102, 68], [52, 34, 22], 10, 0.84, true);
  deckWood.map.repeat.set(3, 3);
  deckWood.roughnessMap.repeat.set(3, 3);
  deckWood.normalMap.repeat.set(3, 3);

  const cabinFloorWood = createWoodPlankSet(202, [154, 112, 76], [64, 42, 26], 8, 0.68, false);
  cabinFloorWood.map.repeat.set(2, 2);
  cabinFloorWood.roughnessMap.repeat.set(2, 2);
  cabinFloorWood.normalMap.repeat.set(2, 2);

  const sidingWood = createWoodPlankSet(303, [126, 84, 54], [48, 30, 18], 8, 0.86, false);
  sidingWood.map.repeat.set(2, 1);
  sidingWood.roughnessMap.repeat.set(2, 1);
  sidingWood.normalMap.repeat.set(2, 1);

  const shingleRoof = createShingleRoofSet();
  shingleRoof.map.repeat.set(4, 3);
  shingleRoof.roughnessMap.repeat.set(4, 3);
  shingleRoof.normalMap.repeat.set(4, 3);

  const bark = createBarkSet();
  const galvanizedMetal = createMetalSet([142, 146, 140], 0.56, true, 12.1);
  const darkRubber = createMetalSet([44, 46, 44], 0.82, false, 33.4);
  const weatheredConcrete = createConcreteSet(41.7);
  const rockDetail = createRockDetailSet();
  const groundMicro = createGroundMicroTexture();
  const pineFrondMap = createPineFrondTexture();
  const fernTuftMap = createFernTuftTexture();
  const grassTuftMap = createGrassTuftTexture();
  const pilingWetMap = createVerticalWeatheringTexture([118, 86, 58], [46, 36, 26], 0.52);
  const foundationContactMap = createVerticalWeatheringTexture([136, 128, 118], [68, 70, 52], 0.48);
  const radioFaceMap = createRadioFaceTexture();

  return {
    deckWood,
    cabinFloorWood,
    sidingWood,
    shingleRoof,
    bark,
    galvanizedMetal,
    darkRubber,
    weatheredConcrete,
    rockDetail,
    groundMicro,
    pineFrondMap,
    fernTuftMap,
    grassTuftMap,
    pilingWetMap,
    foundationContactMap,
    radioFaceMap,
    overrideWithCC0(cc0: LoadedCC0Assets) {
      const swap = (
        target: PbrTextureSet,
        src: { map?: THREE.Texture; normalMap?: THREE.Texture; roughnessMap?: THREE.Texture; aoMap?: THREE.Texture } | undefined,
        repeatX: number,
        repeatY: number,
      ) => {
        if (!src) return;
        const setRep = (t: THREE.Texture) => {
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.repeat.set(repeatX, repeatY);
          t.needsUpdate = true;
        };
        if (src.map) {
          target.map = src.map;
          setRep(target.map);
        }
        if (src.roughnessMap) {
          target.roughnessMap = src.roughnessMap;
          setRep(target.roughnessMap);
        }
        if (src.normalMap) {
          target.normalMap = src.normalMap;
          setRep(target.normalMap);
        }
        if (src.aoMap) {
          target.aoMap = src.aoMap;
          setRep(target.aoMap);
        }
      };

      swap(deckWood, cc0.textures.wood_planks, 3, 3);
      swap(cabinFloorWood, cc0.textures.wood_planks, 2, 2);
      swap(sidingWood, cc0.textures.cabin_siding, 2, 1);
      swap(bark, cc0.textures.pine_bark, 1, 3);
      swap(galvanizedMetal, cc0.textures.corrugated_metal, 2, 2);
      swap(weatheredConcrete, cc0.textures.concrete_stone, 2, 2);
      swap(rockDetail, cc0.textures.cliff_rock, 1, 1);
    },
    applyAnisotropy(level: number, maxGpuAnisotropy: number) {
      const clamped = level <= 0 ? 1 : Math.max(1, Math.min(level, maxGpuAnisotropy));
      const allTex: THREE.Texture[] = [
        deckWood.map, deckWood.roughnessMap, deckWood.normalMap,
        cabinFloorWood.map, cabinFloorWood.roughnessMap, cabinFloorWood.normalMap,
        sidingWood.map, sidingWood.roughnessMap, sidingWood.normalMap,
        shingleRoof.map, shingleRoof.roughnessMap, shingleRoof.normalMap,
        bark.map, bark.roughnessMap, bark.normalMap,
        galvanizedMetal.map, galvanizedMetal.roughnessMap, galvanizedMetal.normalMap,
        darkRubber.map, darkRubber.roughnessMap, darkRubber.normalMap,
        weatheredConcrete.map, weatheredConcrete.roughnessMap, weatheredConcrete.normalMap,
        rockDetail.map, rockDetail.roughnessMap, rockDetail.normalMap,
        groundMicro,
        pineFrondMap,
        fernTuftMap,
        grassTuftMap,
        pilingWetMap,
        foundationContactMap,
        radioFaceMap,
      ];
      for (const tex of allTex) {
        if (tex.anisotropy !== clamped) {
          tex.anisotropy = clamped;
          tex.needsUpdate = true;
        }
      }
    },
    dispose() {
      deckWood.dispose();
      cabinFloorWood.dispose();
      sidingWood.dispose();
      shingleRoof.dispose();
      bark.dispose();
      galvanizedMetal.dispose();
      darkRubber.dispose();
      weatheredConcrete.dispose();
      rockDetail.dispose();
      groundMicro.dispose();
      pineFrondMap.dispose();
      fernTuftMap.dispose();
      grassTuftMap.dispose();
      pilingWetMap.dispose();
      foundationContactMap.dispose();
      radioFaceMap.dispose();
    },
  };
}
