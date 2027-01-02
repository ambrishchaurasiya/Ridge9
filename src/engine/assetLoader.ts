import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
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
  | 'desert_sand'
  | 'roof_shingles'
  | 'shore_pebbles'
  | 'mossy_bark'
  | 'gravel_road'
  | 'rusted_steel'
  | 'red_rock_strata'
  | 'worn_leather'
  | 'aged_plaster';

export type HdriSlotName = 'sunset' | 'twilight' | 'night' | 'overcast' | 'dawn' | 'desert_dusk';

export type ModelSlotName =
  | 'rock_boulder_a'
  | 'rock_boulder_b'
  | 'rock_boulder_c'
  | 'rock_cliff_tall'
  | 'rock_moss_a'
  | 'rock_moss_b'
  | 'tree_stump_a'
  | 'tree_stump_b'
  | 'fallen_branches'
  | 'forest_fern'
  | 'forest_shrub'
  | 'dead_branch'
  | 'desert_shrub'
  | 'wooden_lantern'
  | 'lantern_iron'
  | 'vintage_oil_lamp'
  | 'candlestick'
  | 'wooden_crate'
  | 'wooden_crate_b'
  | 'barrel'
  | 'barrel_b'
  | 'wooden_stool'
  | 'wooden_bucket'
  | 'metal_toolbox'
  | 'hatchet'
  | 'wooden_axe'
  | 'sledgehammer'
  | 'oil_can'
  | 'ammo_box'
  | 'food_cans'
  | 'enamel_pot'
  | 'painted_bench'
  | 'picnic_table'
  | 'wooden_table'
  | 'wooden_chair'
  | 'wooden_bookshelf'
  | 'barrel_stove'
  | 'wall_clock_prop'
  | 'street_lamp';

export type CharacterSlotName =
  | 'ranger_fire'
  | 'stalker_dark'
  | 'deer_roe'
  | 'bird_sparrow'
  | 'anims_male';

export interface ScannedPbrSet {
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  aoMap?: THREE.Texture;
}

export interface LoadedCC0Assets {
  active: boolean;
  textures: Partial<Record<TextureSlotName, ScannedPbrSet>>;
  hdris: Partial<Record<HdriSlotName, THREE.Texture>>; // Pre-filtered PMREM textures (lazy loaded!)
  models: Partial<Record<ModelSlotName, GLTF>>;
  characters: Partial<Record<CharacterSlotName, GLTF>>;
  loadHdriSlot: (slot: HdriSlotName) => Promise<THREE.Texture | undefined>;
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
  characters?: Partial<Record<CharacterSlotName, string>>;
}

export type LoadProgressCallback = (progress01: number, label: string) => void;

const ASSET_TIMEOUT_MS = 8000;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T, label: string): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        if (import.meta.env.DEV) {
          console.warn(`[assetLoader] Timeout (${ms}ms) loading ${label}, falling back.`);
        }
        resolve(fallback);
      }
    }, ms);
    promise.then(
      (val) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(val);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallback);
        }
      },
    );
  });
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Non-blocking, memory-hygienic asset loader (Milestone 15):
 * - Loads optimized 1K/512 PBR textures & 512px prop textures in small batches (concurrency 3),
 *   yielding requestAnimationFrame between batches so Electron NEVER hangs!
 * - Lazy-loads HDRIs: only `sunset.hdr` (512x256) loads & PMREM-bakes on startup; other HDRIs
 *   load on-demand via `loadHdriSlot(slot)` and immediately dispose raw equirectangular float buffers.
 * - Hard 8s per-asset timeout with clean procedural fallback.
 */
export async function loadCC0Assets(
  renderer: THREE.WebGLRenderer,
  onProgress?: LoadProgressCallback,
): Promise<LoadedCC0Assets> {
  const textures: Partial<Record<TextureSlotName, ScannedPbrSet>> = {};
  const hdris: Partial<Record<HdriSlotName, THREE.Texture>> = {};
  const models: Partial<Record<ModelSlotName, GLTF>> = {};
  const characters: Partial<Record<CharacterSlotName, GLTF>> = {};
  const allTextures: THREE.Texture[] = [];
  const pmremRTs: THREE.WebGLRenderTarget[] = [];
  const hdriUrls: Partial<Record<HdriSlotName, string>> = {};
  const hdriInFlight = new Map<HdriSlotName, Promise<THREE.Texture | undefined>>();

  const applyAnisoToGltf = (gltf: GLTF | undefined, clamped: number) => {
    if (!gltf) return;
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
  };

  const rgbeLoader = new RGBELoader();
  let disposed = false;

  const loadHdriSlot = async (slot: HdriSlotName): Promise<THREE.Texture | undefined> => {
    if (disposed) return undefined;
    if (hdris[slot]) return hdris[slot];
    const url = hdriUrls[slot];
    if (!url) return undefined;
    const existing = hdriInFlight.get(slot);
    if (existing) return existing;

    const p = withTimeout(
      new Promise<THREE.Texture | undefined>((resolve) => {
        rgbeLoader.load(
          url,
          (hdrTex) => {
            if (disposed) {
              hdrTex.dispose();
              resolve(undefined);
              return;
            }
            hdrTex.mapping = THREE.EquirectangularReflectionMapping;
            const pmrem = new THREE.PMREMGenerator(renderer);
            pmrem.compileEquirectangularShader();
            const envRT = pmrem.fromEquirectangular(hdrTex);
            hdrTex.dispose(); // Immediately free raw float equirectangular buffer!
            pmrem.dispose();
            pmremRTs.push(envRT);
            hdris[slot] = envRT.texture;
            resolve(envRT.texture);
          },
          undefined,
          (err) => {
            if (import.meta.env.DEV) {
              console.warn(`[assetLoader] Failed HDRI '${slot}' (${url}):`, err);
            }
            resolve(undefined);
          },
        );
      }),
      ASSET_TIMEOUT_MS,
      undefined,
      `hdri:${slot}`,
    ).finally(() => {
      hdriInFlight.delete(slot);
    });

    hdriInFlight.set(slot, p);
    return p;
  };

  const makeResult = (active: boolean): LoadedCC0Assets => ({
    active,
    textures,
    hdris,
    models,
    characters,
    loadHdriSlot,
    applyAnisotropy(level: number, maxGpuAnisotropy: number) {
      const clamped = level <= 0 ? 1 : Math.max(1, Math.min(level, maxGpuAnisotropy));
      for (const tex of allTextures) {
        if (tex.anisotropy !== clamped) {
          tex.anisotropy = clamped;
          tex.needsUpdate = true;
        }
      }
      for (const gltf of Object.values(models)) applyAnisoToGltf(gltf, clamped);
      for (const gltf of Object.values(characters)) applyAnisoToGltf(gltf, clamped);
    },
    dispose() {
      disposed = true;
      allTextures.forEach((t) => t.dispose());
      pmremRTs.forEach((rt) => rt.dispose());
      const disposeGltf = (gltf?: GLTF) => {
        gltf?.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m) => m.dispose());
          }
        });
      };
      for (const g of Object.values(models)) disposeGltf(g);
      for (const g of Object.values(characters)) disposeGltf(g);
    },
  });

  onProgress?.(0.03, 'Reading asset manifest…');
  let manifest: AssetManifest | null = null;
  try {
    const res = await withTimeout(
      fetch('./assets-manifest.json', { cache: 'no-cache' }),
      ASSET_TIMEOUT_MS,
      null,
      'assets-manifest.json',
    );
    if (!res || !res.ok) return makeResult(false);
    manifest = (await res.json()) as AssetManifest;
  } catch {
    return makeResult(false);
  }

  Object.assign(hdriUrls, manifest.hdris ?? {});

  const texEntries = Object.entries(manifest.textures ?? {}) as Array<[TextureSlotName, ManifestTextureEntry]>;
  const modelEntries = Object.entries(manifest.models ?? {}) as Array<[ModelSlotName, { url: string }]>;
  const charEntries = Object.entries(manifest.characters ?? {}) as Array<[CharacterSlotName, string]>;
  // Startup only loads the single active mood HDRI (`sunset`); others lazy-load on switch!
  const totalSteps = Math.max(1, texEntries.length + 1 + modelEntries.length + charEntries.length);
  let doneSteps = 0;
  const tick = (phase: string, detail: string) => {
    doneSteps += 1;
    onProgress?.(0.05 + (doneSteps / totalSteps) * 0.92, `${phase} · ${detail}`);
  };

  const texLoader = new THREE.TextureLoader();
  const gltfLoader = new GLTFLoader();
  await MeshoptDecoder.ready;
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const defaultAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());

  const loadTex = (url: string, isColor: boolean): Promise<THREE.Texture | undefined> =>
    withTimeout(
      new Promise<THREE.Texture | undefined>((resolve) => {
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
      }),
      ASSET_TIMEOUT_MS,
      undefined,
      url,
    );

  // 1. Optimized PBR Surfaces (concurrency 3 + frame yields -> zero main-thread hang!)
  for (let i = 0; i < texEntries.length; i += 3) {
    const batch = texEntries.slice(i, i + 3);
    await Promise.all(
      batch.map(async ([slot, entry]) => {
        const [map, normalMap, roughnessMap, aoMap] = await Promise.all([
          entry.map ? loadTex(entry.map, true) : Promise.resolve(undefined),
          entry.normalMap ? loadTex(entry.normalMap, false) : Promise.resolve(undefined),
          entry.roughnessMap ? loadTex(entry.roughnessMap, false) : Promise.resolve(undefined),
          entry.aoMap ? loadTex(entry.aoMap, false) : Promise.resolve(undefined),
        ]);
        if (map || normalMap || roughnessMap || aoMap) {
          textures[slot] = { map, normalMap, roughnessMap, aoMap };
        }
        tick('Loading PBR Surfaces', slot.replace(/_/g, ' '));
      }),
    );
    await yieldToMain();
  }

  // 2. Startup HDRI ONLY (`sunset.hdr` — others lazy-load on mood switch!)
  await loadHdriSlot('sunset');
  tick('Loading Sky HDRI', 'sunset');
  await yieldToMain();

  // 3. Static Poly Haven glTF Props (concurrency 3 + frame yields)
  for (let i = 0; i < modelEntries.length; i += 3) {
    const batch = modelEntries.slice(i, i + 3);
    await Promise.all(
      batch.map(([slot, entry]) =>
        withTimeout(
          new Promise<void>((resolve) => {
            gltfLoader.load(
              entry.url,
              (gltf) => {
                models[slot] = gltf;
                tick('Loading World Props', slot.replace(/_/g, ' '));
                resolve();
              },
              undefined,
              () => {
                tick('Loading World Props', `${slot} (skipped)`);
                resolve();
              },
            );
          }),
          ASSET_TIMEOUT_MS,
          undefined,
          `model:${slot}`,
        ),
      ),
    );
    await yieldToMain();
  }

  // 4. MIT Rocketbox Rigged Characters & Shared Animations (concurrency 2 + frame yields)
  for (let i = 0; i < charEntries.length; i += 2) {
    const batch = charEntries.slice(i, i + 2);
    await Promise.all(
      batch.map(([slot, url]) =>
        withTimeout(
          new Promise<void>((resolve) => {
            gltfLoader.load(
              url,
              (gltf) => {
                characters[slot] = gltf;
                tick('Loading Characters', slot.replace(/_/g, ' '));
                resolve();
              },
              undefined,
              (err) => {
                if (import.meta.env.DEV) {
                  console.warn(`[assetLoader] Failed character '${slot}' (${url}):`, err);
                }
                tick('Loading Characters', `${slot} (fallback)`);
                resolve();
              },
            );
          }),
          ASSET_TIMEOUT_MS,
          undefined,
          `character:${slot}`,
        ),
      ),
    );
    await yieldToMain();
  }

  onProgress?.(1.0, 'Entering Ridge 9…');
  const hasAny =
    Object.keys(textures).length > 0 ||
    Object.keys(hdris).length > 0 ||
    Object.keys(models).length > 0 ||
    Object.keys(characters).length > 0;
  return makeResult(hasAny);
}
