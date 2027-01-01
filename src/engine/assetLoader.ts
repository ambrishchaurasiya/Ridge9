import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

export type TextureSlotName =
  | 'forest_floor'
  | 'cliff_rock'
  | 'dirt_trail'
  | 'wood_planks'
  | 'cabin_siding'
  | 'pine_bark'
  | 'corrugated_metal'
  | 'concrete_stone'
  | 'wool_fabric'
  | 'snow_ground'
  | 'swamp_mud'
  | 'desert_sand';

export type HdriSlotName = 'sunset' | 'twilight' | 'night' | 'overcast';

export type ModelSlotName =
  | 'rock_boulder_a'
  | 'rock_boulder_b'
  | 'fallen_branches'
  | 'forest_fern'
  | 'forest_shrub'
  | 'dead_branch'
  | 'desert_shrub'
  | 'wooden_lantern'
  | 'wooden_crate'
  | 'wooden_crate_b'
  | 'barrel'
  | 'barrel_b'
  | 'wooden_stool'
  | 'wooden_bucket'
  | 'metal_toolbox'
  | 'hatchet'
  | 'painted_bench'
  | 'picnic_table'
  | 'wooden_table'
  | 'wooden_chair'
  | 'barrel_stove';

export interface ScannedPbrSet {
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  aoMap?: THREE.Texture;
}

export interface LoadedCC0Assets {
  active: boolean;
  textures: Partial<Record<TextureSlotName, ScannedPbrSet>>;
  hdris: Partial<Record<HdriSlotName, THREE.Texture>>; // Pre-filtered PMREM textures!
  models: Partial<Record<ModelSlotName, GLTF>>;
  applyAnisotropy: (level: number, maxGpuAnisotropy: number) => void;
  dispose: () => void;
}

interface ManifestTextureEntry {
  map?: string;
  normalMap?: string;
  roughnessMap?: string;
  aoMap?: string;
}

interface AssetManifest {
  version?: string;
  textures?: Partial<Record<TextureSlotName, ManifestTextureEntry>>;
  hdris?: Partial<Record<HdriSlotName, string>>;
  models?: Partial<Record<ModelSlotName, { url: string; role?: string; id?: string }>>;
}

export type LoadProgressCallback = (progress01: number, label: string) => void;

/**
 * Loads CC0 scanned PBR textures, 1K HDR environments (baked once via PMREMGenerator),
 * and low/mid-poly glTF props listed in `./assets-manifest.json`.
 *
 * Uses strictly relative `./` URLs so Vite `base: './'` and Electron `file://` work seamlessly.
 * Gracefully returns an empty fallback bundle if manifest or individual files are absent.
 */
export async function loadCC0Assets(
  renderer: THREE.WebGLRenderer,
  onProgress?: LoadProgressCallback,
): Promise<LoadedCC0Assets> {
  const textures: Partial<Record<TextureSlotName, ScannedPbrSet>> = {};
  const hdris: Partial<Record<HdriSlotName, THREE.Texture>> = {};
  const models: Partial<Record<ModelSlotName, GLTF>> = {};
  const allTextures: THREE.Texture[] = [];
  const pmremRTs: THREE.WebGLRenderTarget[] = [];

  const makeResult = (active: boolean): LoadedCC0Assets => ({
    active,
    textures,
    hdris,
    models,
    applyAnisotropy(level: number, maxGpuAnisotropy: number) {
      const clamped = level <= 0 ? 1 : Math.max(1, Math.min(level, maxGpuAnisotropy));
      for (const tex of allTextures) {
        if (tex.anisotropy !== clamped) {
          tex.anisotropy = clamped;
          tex.needsUpdate = true;
        }
      }
      // Also push anisotropy onto loaded glTF prop textures
      for (const gltf of Object.values(models)) {
        if (!gltf) continue;
        gltf.scene.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial) {
              for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap]) {
                if (t && t.anisotropy !== clamped) {
                  t.anisotropy = clamped;
                  t.needsUpdate = true;
                }
              }
            }
          }
        });
      }
    },
    dispose() {
      allTextures.forEach((t) => t.dispose());
      pmremRTs.forEach((rt) => rt.dispose());
      for (const gltf of Object.values(models)) {
        gltf?.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m) => m.dispose());
          }
        });
      }
    },
  });

  onProgress?.(0.04, 'Reading asset manifest...');
  let manifest: AssetManifest | null = null;
  try {
    const res = await fetch('./assets-manifest.json', { cache: 'no-cache' });
    if (!res.ok) return makeResult(false);
    manifest = (await res.json()) as AssetManifest;
  } catch {
    return makeResult(false);
  }

  const texEntries = Object.entries(manifest.textures ?? {}) as Array<[TextureSlotName, ManifestTextureEntry]>;
  const hdriEntries = Object.entries(manifest.hdris ?? {}) as Array<[HdriSlotName, string]>;
  const modelEntries = Object.entries(manifest.models ?? {}) as Array<[ModelSlotName, { url: string }]>;
  const totalSteps = Math.max(1, texEntries.length + hdriEntries.length + modelEntries.length);
  let doneSteps = 0;
  const tick = (label: string) => {
    doneSteps += 1;
    onProgress?.(0.06 + (doneSteps / totalSteps) * 0.90, label);
  };

  const texLoader = new THREE.TextureLoader();
  const rgbeLoader = new RGBELoader();
  const gltfLoader = new GLTFLoader();
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const defaultAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());

  const loadTex = (url: string, isColor: boolean): Promise<THREE.Texture | undefined> =>
    new Promise((resolve) => {
      texLoader.load(
        url,
        (t) => {
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.anisotropy = defaultAniso;
          t.needsUpdate = true;
          allTextures.push(t);
          resolve(t);
        },
        undefined,
        () => resolve(undefined),
      );
    });

  // 1. Load PBR texture sets in parallel batches
  await Promise.all(
    texEntries.map(async ([slot, entry]) => {
      const [map, normalMap, roughnessMap, aoMap] = await Promise.all([
        entry.map ? loadTex(entry.map, true) : Promise.resolve(undefined),
        entry.normalMap ? loadTex(entry.normalMap, false) : Promise.resolve(undefined),
        entry.roughnessMap ? loadTex(entry.roughnessMap, false) : Promise.resolve(undefined),
        entry.aoMap ? loadTex(entry.aoMap, false) : Promise.resolve(undefined),
      ]);
      if (map || normalMap || roughnessMap || aoMap) {
        textures[slot] = { map, normalMap, roughnessMap, aoMap };
      }
      tick(`Loading surface · ${slot.replace(/_/g, ' ')}`);
    }),
  );

  // 2. Load 1K HDR environments & bake via PMREMGenerator once
  await Promise.all(
    hdriEntries.map(
      ([slot, url]) =>
        new Promise<void>((resolve) => {
          rgbeLoader.load(
            url,
            (hdrTex) => {
              hdrTex.mapping = THREE.EquirectangularReflectionMapping;
              const envRT = pmrem.fromEquirectangular(hdrTex);
              pmremRTs.push(envRT);
              hdris[slot] = envRT.texture;
              hdrTex.dispose();
              tick(`Baking HDRI sky · ${slot}`);
              resolve();
            },
            undefined,
            () => {
              tick(`HDRI fallback · ${slot}`);
              resolve();
            },
          );
        }),
    ),
  );
  pmrem.dispose();

  // 3. Load low/mid-poly glTF props
  await Promise.all(
    modelEntries.map(
      ([slot, entry]) =>
        new Promise<void>((resolve) => {
          gltfLoader.load(
            entry.url,
            (gltf) => {
              models[slot] = gltf;
              tick(`Loading model · ${slot.replace(/_/g, ' ')}`);
              resolve();
            },
            undefined,
            () => {
              tick(`Model skipped · ${slot.replace(/_/g, ' ')}`);
              resolve();
            },
          );
        }),
    ),
  );

  onProgress?.(1.0, 'Entering Ridge 9...');
  const hasAny =
    Object.keys(textures).length > 0 ||
    Object.keys(hdris).length > 0 ||
    Object.keys(models).length > 0;
  return makeResult(hasAny);
}
