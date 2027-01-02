import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Normalizes any BufferGeometry (indexed or non-indexed) so `mergeGeometries()` succeeds
 * safely with matching `position`, `normal`, and `uv` float32 attributes!
 */
export function normalizeGeoForMerge(raw: THREE.BufferGeometry, matrix?: THREE.Matrix4): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (matrix) g.applyMatrix4(matrix);
  if (!g.attributes.normal) g.computeVertexNormals();
  const posCount = g.attributes.position.count;
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posCount * 2), 2));
  }
  // Keep strictly matching core attributes so mergeGeometries never rejects mixed tangent/color/uv2!
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  return g;
}

interface BatchEntry {
  material: THREE.Material;
  geos: THREE.BufferGeometry[];
  castShadow: boolean;
  receiveShadow: boolean;
}

/**
 * Collects static geometry parts grouped by `(material, castShadow, receiveShadow)`
 * and merges each bucket into a SINGLE BufferGeometry / Mesh draw call!
 */
export class StaticGeoBatcher {
  private buckets = new Map<string, BatchEntry>();
  private matIds = new WeakMap<THREE.Material, number>();
  private nextMatId = 1;
  private tmpMat = new THREE.Matrix4();
  private tmpPos = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpScale = new THREE.Vector3(1, 1, 1);
  private tmpEuler = new THREE.Euler();

  private getMatId(mat: THREE.Material): number {
    let id = this.matIds.get(mat);
    if (!id) {
      id = this.nextMatId++;
      this.matIds.set(mat, id);
    }
    return id;
  }

  public addGeo(
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    matrix: THREE.Matrix4,
    options?: { castShadow?: boolean; receiveShadow?: boolean },
  ): void {
    const cs = Boolean(options?.castShadow);
    const rs = options?.receiveShadow ?? true;
    const key = `${this.getMatId(material)}_${cs ? 1 : 0}_${rs ? 1 : 0}`;
    let entry = this.buckets.get(key);
    if (!entry) {
      entry = { material, geos: [], castShadow: cs, receiveShadow: rs };
      this.buckets.set(key, entry);
    }
    entry.geos.push(normalizeGeoForMerge(geo, matrix));
  }

  public addTRS(
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    px: number,
    py: number,
    pz: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
    options?: { castShadow?: boolean; receiveShadow?: boolean },
  ): void {
    this.tmpPos.set(px, py, pz);
    this.tmpEuler.set(rx, ry, rz);
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpScale.set(sx, sy, sz);
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.addGeo(geo, material, this.tmpMat, options);
  }

  public flushInto(parent: THREE.Object3D, trackGeometries?: THREE.BufferGeometry[]): number {
    let meshCount = 0;
    for (const entry of this.buckets.values()) {
      if (entry.geos.length === 0) continue;
      const merged = mergeGeometries(entry.geos, false);
      for (const g of entry.geos) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, entry.material);
      mesh.castShadow = entry.castShadow;
      mesh.receiveShadow = entry.receiveShadow;
      parent.add(mesh);
      trackGeometries?.push(merged);
      meshCount += 1;
    }
    this.buckets.clear();
    return meshCount;
  }
}

/**
 * Merges static non-interactive child meshes sharing the same `(material, castShadow, receiveShadow)`
 * inside an existing Group hierarchy, preserving any object in `exclude` (animated doors, clocks,
 * interactive raycast targets, PointLights, InstancedMeshes, etc.)!
 */
export function mergeStaticChildrenInGroup(
  root: THREE.Object3D,
  exclude?: Set<THREE.Object3D>,
): { mergedCallsBefore: number; mergedCallsAfter: number; createdGeometries: THREE.BufferGeometry[] } {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMat = new THREE.Matrix4();
  const isExcluded = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== root) {
      if (exclude?.has(cur)) return true;
      cur = cur.parent;
    }
    return false;
  };

  const candidates: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj instanceof THREE.InstancedMesh || obj instanceof THREE.SkinnedMesh) return;
    if (Array.isArray(obj.material)) return;
    if (obj.material instanceof THREE.ShaderMaterial) return;
    if (isExcluded(obj)) return;
    if (!obj.geometry?.attributes?.position) return;
    if (obj.userData?.noMerge || obj.name.startsWith('Interact_')) return;
    candidates.push(obj);
  });

  // Group counts per bucket — only replace buckets with >= 2 meshes so singletons stay untouched!
  const counts = new Map<string, number>();
  const keyFor = (m: THREE.Mesh): string =>
    `${(m.material as THREE.Material).uuid}_${m.castShadow ? 1 : 0}_${m.receiveShadow ? 1 : 0}`;
  for (const m of candidates) {
    const k = keyFor(m);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }

  // Rebuild batcher strictly for multi-mesh buckets
  const multiBatcher = new StaticGeoBatcher();
  const toRemove: THREE.Mesh[] = [];
  const oldGeos = new Set<THREE.BufferGeometry>();
  for (const m of candidates) {
    if ((counts.get(keyFor(m)) ?? 0) < 2) continue;
    relMat.multiplyMatrices(rootInv, m.matrixWorld);
    multiBatcher.addGeo(m.geometry, m.material as THREE.Material, relMat, {
      castShadow: m.castShadow,
      receiveShadow: m.receiveShadow,
    });
    toRemove.push(m);
    oldGeos.add(m.geometry);
  }

  const createdGeometries: THREE.BufferGeometry[] = [];
  const afterCount = multiBatcher.flushInto(root, createdGeometries);
  for (const m of toRemove) {
    m.parent?.remove(m);
  }
  // Dispose orphaned original geometries (only if not still used by remaining meshes)
  const stillUsed = new Set<THREE.BufferGeometry>();
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) stillUsed.add(obj.geometry);
  });
  for (const g of oldGeos) {
    if (!stillUsed.has(g)) g.dispose();
  }

  return {
    mergedCallsBefore: toRemove.length,
    mergedCallsAfter: afterCount,
    createdGeometries,
  };
}
