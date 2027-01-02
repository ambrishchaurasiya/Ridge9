import * as THREE from 'three';
import { resolveWorldSecrets, type SecretDef } from '../gameplay/secrets';
import { getWorldHeight } from './biomes';
import { sampleFootprint } from './terrain';

export interface SecretsWorldBundle {
  group: THREE.Group;
  secrets: SecretDef[];
  refreshForSeed: (foundIds: ReadonlySet<string>) => void;
  setFound: (foundIds: ReadonlySet<string>) => void;
  getNearestPrompt: (pos: THREE.Vector3, dir: THREE.Vector3, foundIds: ReadonlySet<string>) => SecretDef | null;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

/**
 * 6 Optional Hidden Secret Cases (*Easy Delivery Co.* flavor!) seated firmly
 * on terrain across the active World Seed with a subtle warm amber glint.
 */
export function createSecretsWorld(): SecretsWorldBundle {
  const group = new THREE.Group();
  group.name = 'HiddenSecretCases';

  const caseBodyGeo = new THREE.BoxGeometry(0.68, 0.34, 0.46);
  const caseBandGeo = new THREE.BoxGeometry(0.71, 0.08, 0.49);
  const glintGeo = new THREE.SphereGeometry(0.08, 8, 6);

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3b4834, roughness: 0.65, metalness: 0.35 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc99c4a, roughness: 0.35, metalness: 0.78 });
  const glintMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 1.45, 0.48) });

  let secrets: SecretDef[] = [];
  const entries: Array<{ def: SecretDef; root: THREE.Group; glint: THREE.Mesh }> = [];
  const tmpDir = new THREE.Vector3();

  const buildAll = (foundIds: ReadonlySet<string>) => {
    while (group.children.length > 0) {
      group.remove(group.children[0]);
    }
    entries.length = 0;
    secrets = resolveWorldSecrets();

    for (const def of secrets) {
      const root = new THREE.Group();
      const fp = sampleFootprint(def.x, def.z, 0.36, 0.25);
      // Use getWorldHeight seamlessly for outer biomes too
      const gy = Math.abs(def.x) < 512 && Math.abs(def.z) < 512 ? fp.minY : getWorldHeight(def.x, def.z);
      root.position.set(def.x, gy - 0.02, def.z);
      root.rotation.y = (def.x * 0.13 + def.z * 0.17) % (Math.PI * 2);

      const box = new THREE.Mesh(caseBodyGeo, bodyMat);
      box.position.y = 0.17;
      box.castShadow = true;
      box.receiveShadow = true;

      const band = new THREE.Mesh(caseBandGeo, brassMat);
      band.position.y = 0.24;

      const glint = new THREE.Mesh(glintGeo, glintMat);
      glint.position.set(0, 0.48, 0);

      root.add(box, band, glint);
      root.visible = !foundIds.has(def.id);
      group.add(root);
      entries.push({ def, root, glint });
    }
  };

  return {
    group,
    get secrets() {
      return secrets;
    },
    refreshForSeed(foundIds) {
      buildAll(foundIds);
    },
    setFound(foundIds) {
      for (const e of entries) {
        e.root.visible = !foundIds.has(e.def.id);
      }
    },
    getNearestPrompt(pos, dir, foundIds) {
      for (const e of entries) {
        if (foundIds.has(e.def.id) || !e.root.visible) continue;
        if (pos.distanceTo(e.root.position) < 4.2) {
          tmpDir.subVectors(e.root.position, pos).normalize();
          if (tmpDir.dot(dir) > 0.15) return e.def;
        }
      }
      return null;
    },
    update(elapsedTime) {
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        if (!e.root.visible) continue;
        e.glint.position.y = 0.46 + Math.sin(elapsedTime * 3.0 + i * 1.3) * 0.08;
        e.glint.scale.setScalar(0.85 + 0.3 * Math.max(0, Math.sin(elapsedTime * 4.2 + i)));
      }
    },
    dispose() {
      caseBodyGeo.dispose();
      caseBandGeo.dispose();
      glintGeo.dispose();
      bodyMat.dispose();
      brassMat.dispose();
      glintMat.dispose();
    },
  };
}
