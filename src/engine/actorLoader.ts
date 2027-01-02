import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export type DropInActorKey =
  | 'jeep_4x4'
  | 'deer'
  | 'wolf'
  | 'crow'
  | 'owl'
  | 'stalker_override';

export interface LoadedActorOverride {
  key: DropInActorKey;
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  mixer: THREE.AnimationMixer | null;
}

export interface DropInActorRegistry {
  overrides: Partial<Record<DropInActorKey, LoadedActorOverride>>;
  get: (key: DropInActorKey) => LoadedActorOverride | null;
  update: (dt: number) => void;
  dispose: () => void;
}

interface ActorsManifest {
  overrides?: Partial<Record<DropInActorKey, string>>;
}

/**
 * Zero-code drop-in loader for optional manual Sketchfab / Mixamo `.glb` actors & vehicles
 * placed inside `public/models/actors/` and registered in `actors-manifest.json`.
 * Defaults to `{}` (empty) so zero 404 requests ever fire when absent.
 */
export async function loadDropInActors(): Promise<DropInActorRegistry> {
  const overrides: Partial<Record<DropInActorKey, LoadedActorOverride>> = {};
  const mixers: THREE.AnimationMixer[] = [];
  const gltfs: GLTF[] = [];

  try {
    const res = await fetch('./models/actors/actors-manifest.json', { cache: 'no-cache' });
    if (res.ok) {
      const manifest = (await res.json()) as ActorsManifest;
      const entries = Object.entries(manifest.overrides ?? {}) as Array<[DropInActorKey, string]>;
      if (entries.length > 0) {
        const loader = new GLTFLoader();
        await MeshoptDecoder.ready;
        loader.setMeshoptDecoder(MeshoptDecoder);
        await Promise.all(
          entries.map(
            ([key, url]) =>
              new Promise<void>((resolve) => {
                loader.load(
                  url,
                  (gltf) => {
                    gltfs.push(gltf);
                    const mixer = gltf.animations.length > 0 ? new THREE.AnimationMixer(gltf.scene) : null;
                    if (mixer) {
                      mixers.push(mixer);
                      mixer.clipAction(gltf.animations[0]).play();
                    }
                    overrides[key] = {
                      key,
                      scene: gltf.scene,
                      animations: gltf.animations,
                      mixer,
                    };
                    resolve();
                  },
                  undefined,
                  () => resolve(),
                );
              }),
          ),
        );
      }
    }
  } catch {
    // Graceful no-op fallback
  }

  return {
    overrides,
    get: (key) => overrides[key] ?? null,
    update(dt: number) {
      for (const m of mixers) m.update(dt);
    },
    dispose() {
      for (const g of gltfs) {
        g.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m) => m.dispose());
          }
        });
      }
    },
  };
}
