import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { LoadedCC0Assets, ModelSlotName } from '../engine/assetLoader';
import { createProceduralFlameMaterial } from '../shaders/flameShader';
import { COMPOUND_LAYOUT, type SpatialColliderGrid } from './colliders';
import { LANDMARKS, TOWER_DECK_Y, TOWER_POS, WATER_LEVEL } from './constants';
import { mulberry32 } from './noise';
import { getLakeNormalizedDistance, getTerrainHeight, getTrailPoints, queryTrailNetwork } from './terrain';

export interface CC0PropsBundle {
  group: THREE.Group;
  propCount: number;
  update: (elapsedTime: number, draft: number, isNight: boolean) => void;
  dispose: () => void;
}

/**
 * Clones a loaded glTF scene normalized so its tallest axis or width equals `targetSize` meters,
 * bottom-center pivoted cleanly at y = 0 for rock-solid grounding!
 */
function buildNormalizedProp(
  assets: LoadedCC0Assets,
  slot: ModelSlotName,
  targetHeight: number,
  options?: { castShadow?: boolean; receiveShadow?: boolean; colorMul?: number },
): THREE.Group | null {
  const gltf = assets.models[slot];
  if (!gltf) return null;

  const clone = gltf.scene.clone(true);
  clone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const refDim = Math.max(size.y, 0.001);
  const scale = targetHeight / refDim;
  clone.scale.setScalar(scale);
  clone.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);

  const castShadow = options?.castShadow ?? true;
  const receiveShadow = options?.receiveShadow ?? true;
  clone.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = castShadow;
    obj.receiveShadow = receiveShadow;
    if (options?.colorMul !== undefined && obj.material instanceof THREE.MeshStandardMaterial) {
      const mat = obj.material.clone();
      mat.color.multiplyScalar(options.colorMul);
      obj.material = mat;
    }
  });

  const wrapper = new THREE.Group();
  wrapper.name = `CC0_${slot}`;
  wrapper.add(clone);
  return wrapper;
}

/**
 * Places real photoscanned Poly Haven CC0 props into:
 * - Lookout cabin interior (stool, toolbox, wooden bucket, wooden lantern w/ procedural teardrop flame)
 * - Ground compound (barrels, wooden crates, bucket, hatchet near woodpile)
 * - North cabin porch (crate, barrel, glowing wooden lantern)
 * - Clearing, trail shoulders, shoreline & West cliff nature clutter (boulders, fallen deadwood, ferns, shrubs)
 *
 * Strictly preserves our walkable tower, stairs, heightmap, drivable 4x4 jeep, and existing colliders!
 */
export function createCC0WorldProps(
  assets: LoadedCC0Assets,
  colliderGrid?: SpatialColliderGrid,
): CC0PropsBundle {
  const group = new THREE.Group();
  group.name = 'CC0PhotoscannedProps';

  const flameMats: THREE.ShaderMaterial[] = [];
  const lanternLights: THREE.PointLight[] = [];
  const instancedMeshes: THREE.InstancedMesh[] = [];
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  let propCount = 0;

  // Shared per-slot template cache for instanced terrain clutter (zero cloned geometries/materials!)
  interface PropPart {
    geometry: THREE.BufferGeometry;
    material: THREE.Material;
    localMatrix: THREE.Matrix4;
  }
  const partCache = new Map<ModelSlotName, PropPart[]>();
  const getSlotParts = (slot: ModelSlotName): PropPart[] | null => {
    if (partCache.has(slot)) return partCache.get(slot)!;
    const gltf = assets.models[slot];
    if (!gltf) return null;
    gltf.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const normScale = 1.0 / Math.max(size.y, 0.001);
    const normMat = new THREE.Matrix4().compose(
      new THREE.Vector3(-center.x * normScale, -box.min.y * normScale, -center.z * normScale),
      new THREE.Quaternion(),
      new THREE.Vector3(normScale, normScale, normScale),
    );
    const rootInv = new THREE.Matrix4().copy(gltf.scene.matrixWorld).invert();
    const parts: PropPart[] = [];
    gltf.scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || Array.isArray(obj.material)) return;
      const local = new THREE.Matrix4().multiplyMatrices(rootInv, obj.matrixWorld);
      local.premultiply(normMat);
      parts.push({ geometry: obj.geometry, material: obj.material, localMatrix: local });
    });
    partCache.set(slot, parts);
    return parts.length > 0 ? parts : null;
  };

  interface QueuedInst {
    matrix: THREE.Matrix4;
    castShadow: boolean;
    colorMul?: number;
  }
  const instQueues = new Map<string, { slot: ModelSlotName; castShadow: boolean; items: QueuedInst[] }>();
  const tmpM4 = new THREE.Matrix4();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const tmpScale = new THREE.Vector3();
  const tmpCol = new THREE.Color();

  const addInstancedTerrainProp = (
    slot: ModelSlotName,
    x: number,
    z: number,
    height: number,
    rotY: number,
    sink = 0.04,
    options?: { castShadow?: boolean; radiusCollider?: number; colorMul?: number },
  ): boolean => {
    const parts = getSlotParts(slot);
    if (!parts) return false;
    const gy = getTerrainHeight(x, z);
    tmpPos.set(x, gy - sink, z);
    tmpEuler.set(0, rotY, 0);
    tmpQuat.setFromEuler(tmpEuler);
    tmpScale.set(height, height, height);
    tmpM4.compose(tmpPos, tmpQuat, tmpScale);
    const cs = Boolean(options?.castShadow);
    const key = `${slot}_${cs ? 1 : 0}`;
    let q = instQueues.get(key);
    if (!q) {
      q = { slot, castShadow: cs, items: [] };
      instQueues.set(key, q);
    }
    q.items.push({ matrix: tmpM4.clone(), castShadow: cs, colorMul: options?.colorMul });
    if (options?.radiusCollider && colliderGrid) {
      colliderGrid.addCircle(x, z, options.radiusCollider);
    }
    propCount += 1;
    return true;
  };

  const flushInstancedProps = () => {
    const localM = new THREE.Matrix4();
    for (const entry of instQueues.values()) {
      const parts = getSlotParts(entry.slot);
      if (!parts || entry.items.length === 0) continue;
      const hasTint = entry.items.some((it) => it.colorMul !== undefined);
      for (const part of parts) {
        const inst = new THREE.InstancedMesh(part.geometry, part.material, entry.items.length);
        inst.castShadow = entry.castShadow;
        inst.receiveShadow = true;
        for (let i = 0; i < entry.items.length; i++) {
          localM.multiplyMatrices(entry.items[i].matrix, part.localMatrix);
          inst.setMatrixAt(i, localM);
          if (hasTint) {
            const c = entry.items[i].colorMul ?? 1.0;
            tmpCol.setRGB(c, c, c);
            inst.setColorAt(i, tmpCol);
          }
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        group.add(inst);
        instancedMeshes.push(inst);
      }
    }
    instQueues.clear();
  };

  const addTerrainProp = (
    slot: ModelSlotName,
    x: number,
    z: number,
    height: number,
    rotY: number,
    sink = 0.04,
    options?: { castShadow?: boolean; receiveShadow?: boolean; radiusCollider?: number; colorMul?: number },
  ): THREE.Group | null => {
    const p = buildNormalizedProp(assets, slot, height, options);
    if (!p) return null;
    const gy = getTerrainHeight(x, z);
    p.position.set(x, gy - sink, z);
    p.rotation.y = rotY;
    group.add(p);
    if (options?.radiusCollider && colliderGrid) {
      colliderGrid.addCircle(x, z, options.radiusCollider);
    }
    propCount += 1;
    return p;
  };

  // Helper: attach warm animated procedural teardrop flame inside a wooden_lantern prop
  const addLanternFlame = (parent: THREE.Group, localY: number, lightIntensity: number) => {
    const fm = createProceduralFlameMaterial();
    fm.uniforms.uIntensity.value = 0.78;
    flameMats.push(fm);

    const fg = new THREE.PlaneGeometry(0.055, 0.092);
    fg.translate(0, 0.046, 0);
    for (let i = 0; i < 2; i++) {
      const m = new THREE.Mesh(fg, fm);
      m.position.set(0, localY, 0);
      m.rotation.y = i * Math.PI * 0.5;
      parent.add(m);
    }
    const lt = new THREE.PointLight(0xffa94e, lightIntensity, 3.6, 2.4);
    lt.position.set(0, localY + 0.08, 0);
    parent.add(lt);
    lanternLights.push(lt);
  };

  // ---------------------------------------------------------------------------
  // 1. Lookout Cabin Interior Hero Props (never block doorway or walk paths!)
  // ---------------------------------------------------------------------------
  const stool = buildNormalizedProp(assets, 'wooden_stool', 0.48, { castShadow: true, receiveShadow: true });
  if (stool) {
    stool.position.set(TOWER_POS.x - 0.62, TOWER_DECK_Y + 0.03, TOWER_POS.z - 1.24);
    stool.rotation.y = 0.42;
    group.add(stool);
    propCount += 1;
  }

  const toolbox = buildNormalizedProp(assets, 'metal_toolbox', 0.25, { castShadow: true, receiveShadow: true });
  if (toolbox) {
    toolbox.position.set(TOWER_POS.x + 1.48, TOWER_DECK_Y + 0.03, TOWER_POS.z + 0.55);
    toolbox.rotation.y = -0.58;
    group.add(toolbox);
    propCount += 1;
  }

  const cabinBucket = buildNormalizedProp(assets, 'wooden_bucket', 0.34, { castShadow: true, receiveShadow: true });
  if (cabinBucket) {
    cabinBucket.position.set(TOWER_POS.x + 1.24, TOWER_DECK_Y + 0.03, TOWER_POS.z + 1.98);
    cabinBucket.rotation.y = 0.85;
    group.add(cabinBucket);
    propCount += 1;
  }

  // Real photoscanned wooden storm lantern sitting on cabin SW supply crate (clear of breaker panel!)
  const cabinLantern = buildNormalizedProp(assets, 'wooden_lantern', 0.36, { castShadow: false, receiveShadow: true });
  if (cabinLantern) {
    cabinLantern.position.set(TOWER_POS.x - 1.78, TOWER_DECK_Y + 0.69, TOWER_POS.z + 1.62);
    cabinLantern.rotation.y = 0.65;
    addLanternFlame(cabinLantern, 0.135, 0.50);
    group.add(cabinLantern);
    propCount += 1;
  }

  // M12 Cabin storytelling props (vintage oil lamp, enamel pot, food cans, candlestick, ammo box)
  const oilLamp = buildNormalizedProp(assets, 'vintage_oil_lamp', 0.28, { castShadow: true, receiveShadow: true });
  if (oilLamp) {
    oilLamp.position.set(TOWER_POS.x + 0.92, TOWER_DECK_Y + 0.80, TOWER_POS.z - 2.02);
    oilLamp.rotation.y = -0.35;
    group.add(oilLamp);
    propCount += 1;
  }
  const cans = buildNormalizedProp(assets, 'food_cans', 0.14, { castShadow: false, receiveShadow: true });
  if (cans) {
    cans.position.set(TOWER_POS.x - 1.52, TOWER_DECK_Y + 0.69, TOWER_POS.z + 1.88);
    cans.rotation.y = 0.4;
    group.add(cans);
    propCount += 1;
  }
  const enamelPot = buildNormalizedProp(assets, 'enamel_pot', 0.20, { castShadow: true, receiveShadow: true });
  if (enamelPot) {
    enamelPot.position.set(TOWER_POS.x + 1.82, TOWER_DECK_Y + 0.86, TOWER_POS.z + 1.56);
    group.add(enamelPot);
    propCount += 1;
  }
  const ammoBox = buildNormalizedProp(assets, 'ammo_box', 0.22, { castShadow: true, receiveShadow: true });
  if (ammoBox) {
    ammoBox.position.set(TOWER_POS.x + 1.44, TOWER_DECK_Y + 0.03, TOWER_POS.z + 1.05);
    ammoBox.rotation.y = 0.28;
    group.add(ammoBox);
    propCount += 1;
  }
  const deckLantern = buildNormalizedProp(assets, 'lantern_iron', 0.34, { castShadow: false, receiveShadow: true });
  if (deckLantern) {
    deckLantern.position.set(TOWER_POS.x - 2.82, TOWER_DECK_Y + 0.03, TOWER_POS.z - 2.82);
    addLanternFlame(deckLantern, 0.12, 0.55);
    group.add(deckLantern);
    propCount += 1;
  }

  // ---------------------------------------------------------------------------
  // 2. Ground Compound Hero Props (Generator Shed, Woodpile, Campfire, Jeep Bay)
  // ---------------------------------------------------------------------------
  const gs = COMPOUND_LAYOUT.generatorShed;
  addTerrainProp('barrel', gs.x + 3.45, gs.z + 1.75, 0.92, 0.4, 0.05, { radiusCollider: 0.42 });
  addTerrainProp('barrel_b', gs.x + 2.85, gs.z + 2.45, 0.92, 1.9, 0.05, { radiusCollider: 0.42 });
  addTerrainProp('wooden_crate', gs.x - 3.05, gs.z - 0.85, 0.72, 0.25, 0.06, { radiusCollider: 0.5 });
  addTerrainProp('oil_can', gs.x + 2.25, gs.z + 2.15, 0.30, 0.75, 0.02);
  addTerrainProp('sledgehammer', gs.x - 2.65, gs.z + 1.35, 0.92, 1.15, 0.03);
  addTerrainProp('wooden_crate_b', gs.x - 2.15, gs.z + 2.25, 0.68, -0.45, 0.05, { radiusCollider: 0.46 });

  const fw = COMPOUND_LAYOUT.woodpile;
  addTerrainProp('wooden_crate', fw.x + 2.05, fw.z + 0.15, 0.62, -0.32, 0.05, { radiusCollider: 0.45 });
  const hatchet = addTerrainProp('hatchet', fw.x + 2.05, fw.z + 0.15, 0.46, 0.8, -0.58, { castShadow: true });
  if (hatchet) {
    hatchet.rotation.z = 0.35;
  }
  addTerrainProp('wooden_axe', fw.x - 1.55, fw.z + 0.35, 0.92, -0.65, 0.04);

  const fc = COMPOUND_LAYOUT.campfire;
  addTerrainProp('wooden_bucket', fc.x + 2.05, fc.z + 1.15, 0.38, 1.2, 0.04);
  addTerrainProp('picnic_table', fc.x + 4.35, fc.z - 1.15, 0.86, -0.52, 0.05, { radiusCollider: 0.95 });
  addTerrainProp('painted_bench', fc.x - 2.45, fc.z - 1.25, 0.84, 0.82, 0.04, { radiusCollider: 0.65 });
  addTerrainProp('barrel_stove', fc.x + 2.85, fc.z - 2.55, 1.02, 0.35, 0.05, { radiusCollider: 0.48 });
  const campLantern = addTerrainProp('wooden_lantern', fc.x - 1.75, fc.z + 1.45, 0.42, 0.3, 0.03, { castShadow: false });
  if (campLantern) addLanternFlame(campLantern, 0.15, 0.75);

  // Scenic MIT Rocketbox Roe Deer (SkinnedMesh — MUST use SkeletonUtils.clone!)
  const deerGltf = assets.characters.deer_roe;
  if (deerGltf) {
    const deer = cloneSkinned(deerGltf.scene) as THREE.Group;
    deer.updateMatrixWorld(true);
    const db = new THREE.Box3().setFromObject(deer);
    const ds = new THREE.Vector3();
    db.getSize(ds);
    const sc = ds.y > 0.05 ? 1.18 / ds.y : 1.0;
    deer.scale.setScalar(sc);
    const dx = -22.5;
    const dz = -38.5;
    const groundY = Math.max(WATER_LEVEL + 0.25, getTerrainHeight(dx, dz));
    deer.position.set(dx, groundY - db.min.y * sc - 0.04, dz);
    deer.rotation.y = 1.15;
    deer.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
      }
    });
    group.add(deer);
    propCount += 1;
  }

  // ---------------------------------------------------------------------------
  // 3. North Shore Cabin Porch / Shoreline & East Radio Shed Props
  // ---------------------------------------------------------------------------
  const cab = LANDMARKS.cabin;
  addTerrainProp('wooden_crate', cab.x - 4.1, cab.z + 4.4, 0.76, 0.18, 0.05);
  addTerrainProp('barrel', cab.x + 4.1, cab.z + 3.9, 0.92, -0.7, 0.05);
  addTerrainProp('wooden_bucket', cab.x + 2.8, cab.z + 5.1, 0.38, 2.2, 0.04);
  addTerrainProp('painted_bench', cab.x - 3.0, cab.z + 5.8, 0.84, 0.15, 0.04);
  addTerrainProp('wooden_axe', cab.x + 4.8, cab.z + 3.2, 0.92, 0.9, 0.04);
  const dockLantern = addTerrainProp('wooden_lantern', cab.x + 0.6, cab.z + 6.9, 0.44, -0.4, 0.03, { castShadow: false });
  if (dockLantern) addLanternFlame(dockLantern, 0.16, 0.95);

  const rs = LANDMARKS.radioTower;
  addTerrainProp('wooden_crate_b', rs.x - 6.5, rs.z + 5.2, 0.78, 0.35, 0.05);
  addTerrainProp('barrel_b', rs.x - 5.4, rs.z + 6.1, 0.92, 1.1, 0.05);
  addTerrainProp('street_lamp', rs.x - 3.5, rs.z + 7.5, 3.8, -0.2, 0.08, { castShadow: false });

  // ---------------------------------------------------------------------------
  // 4. Photoscanned Nature Clutter (boulders, mossy rocks, stumps, fallen deadwood, ferns, shrubs)
  // ---------------------------------------------------------------------------
  const rng = mulberry32(1099);

  // Hero boulders, mossy rocks & tree stumps around West cliff base, shoreline & clearing flanks
  const heroBoulders: Array<[number, number, number, ModelSlotName]> = [
    [-26, -12, 2.1, 'rock_boulder_a'],
    [-34, 16, 2.8, 'rock_boulder_b'],
    [-38, -28, 2.4, 'rock_moss_a'],
    [28, -22, 2.3, 'rock_boulder_c'],
    [36, 4, 2.2, 'rock_moss_b'],
    [32, 18, 1.9, 'rock_boulder_b'],
    [-58, -56, 3.2, 'rock_boulder_b'],
    [68, -62, 2.9, 'rock_boulder_a'],
    [-270, 22, 4.8, 'rock_cliff_tall'],
    [-295, 58, 5.4, 'rock_boulder_a'],
    [16, -295, 2.4, 'rock_moss_a'],
    [-18, -308, 2.6, 'rock_boulder_c'],
    [-15, 29, 0.95, 'tree_stump_a'],
    [24, 13, 0.88, 'tree_stump_b'],
    [-31, -8, 1.05, 'tree_stump_a'],
  ];
  for (const [bx, bz, bh, slot] of heroBoulders) {
    const heavyHighPoly =
      slot === 'rock_moss_a' || slot === 'rock_moss_b' || slot === 'rock_cliff_tall' || slot === 'tree_stump_a' || slot === 'tree_stump_b';
    addInstancedTerrainProp(slot, bx, bz, bh, rng() * Math.PI * 2, bh * 0.22, {
      castShadow: !heavyHighPoly,
      radiusCollider: slot.startsWith('tree_stump') ? 0.55 : bh * 0.45,
      colorMul: 0.92 + rng() * 0.16,
    });
  }

  // Scatter realistic fallen mossy branches/deadwood around clearing & trails
  const branchSpots: Array<[number, number, number]> = [
    [-14, -26, 0.95],
    [14, -20, 1.15],
    [-28, 4, 1.25],
    [26, -2, 1.0],
    [18, 28, 1.3],
    [-18, 32, 1.05],
    [45, -14, 1.35],
    [-42, -32, 1.2],
  ];
  for (const [wx, wz, h] of branchSpots) {
    if (getLakeNormalizedDistance(wx, wz) < 1.08) continue;
    addInstancedTerrainProp('fallen_branches', wx, wz, h, rng() * Math.PI * 2, 0.12, {
      castShadow: false,
    });
  }

  // Scatter photoscanned ferns & shrubs right along clearing rim & trail shoulders (INSTANCED!)
  const trails = [...getTrailPoints('north'), ...getTrailPoints('east'), ...getTrailPoints('south')];
  let placedFoliage = 0;
  for (let i = 0; i < 62 && placedFoliage < 46; i++) {
    let fx = 0;
    let fz = 0;
    if (i < 22) {
      const ang = (i / 22) * Math.PI * 2 + (rng() - 0.5) * 0.28;
      const rad = 16 + rng() * 34;
      fx = Math.cos(ang) * rad;
      fz = Math.sin(ang) * rad;
    } else {
      const pt = trails[Math.floor(rng() * trails.length)];
      if (!pt) continue;
      const side = rng() > 0.5 ? 1 : -1;
      fx = pt.x + side * (5.2 + rng() * 5.8);
      fz = pt.y + (rng() - 0.5) * 8.0;
    }
    if (getTerrainHeight(fx, fz) < WATER_LEVEL + 0.9) continue;
    if (getLakeNormalizedDistance(fx, fz) < 1.06) continue;
    const trailInfo = queryTrailNetwork(fx, fz);
    if (trailInfo.distance < trailInfo.halfWidth + 1.2) continue;
    if (Math.hypot(fx - COMPOUND_LAYOUT.campfire.x, fz - COMPOUND_LAYOUT.campfire.z) < 4.5) continue;
    if (Math.hypot(fx - COMPOUND_LAYOUT.generatorShed.x, fz - COMPOUND_LAYOUT.generatorShed.z) < 5.2) continue;
    if (Math.hypot(fx - COMPOUND_LAYOUT.jeepBay.x, fz - COMPOUND_LAYOUT.jeepBay.z) < 5.5) continue;
    if (Math.hypot(fx - LANDMARKS.cabin.x, fz - (LANDMARKS.cabin.z + 5)) < 8.5) continue;

    const slot: ModelSlotName = i % 2 === 0 ? 'forest_fern' : 'forest_shrub';
    const h = slot === 'forest_fern' ? 0.58 + rng() * 0.42 : 0.65 + rng() * 0.48;
    if (addInstancedTerrainProp(slot, fx, fz, h, rng() * Math.PI * 2, 0.08, { castShadow: false })) {
      placedFoliage += 1;
    }
  }

  flushInstancedProps();

  return {
    group,
    propCount,
    update(elapsedTime: number, draft: number, isNight: boolean) {
      for (let i = 0; i < flameMats.length; i++) {
        flameMats[i].uniforms.uTime.value = elapsedTime + i * 1.7;
        flameMats[i].uniforms.uDraft.value = draft;
      }
      for (let i = 0; i < lanternLights.length; i++) {
        const flick = 0.88 + Math.sin(elapsedTime * 11.2 + i * 2.1) * 0.08;
        lanternLights[i].intensity = (isNight ? 0.62 : 0.28) * flick;
      }
    },
    dispose() {
      flameMats.forEach((m) => m.dispose());
      instancedMeshes.forEach((im) => im.dispose());
      ownedGeos.forEach((g) => g.dispose());
      ownedMats.forEach((m) => m.dispose());
    },
  };
}
