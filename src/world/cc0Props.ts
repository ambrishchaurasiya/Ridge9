import * as THREE from 'three';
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
  let propCount = 0;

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

  // ---------------------------------------------------------------------------
  // 2. Ground Compound Hero Props (Generator Shed, Woodpile, Campfire, Jeep Bay)
  // ---------------------------------------------------------------------------
  const gs = COMPOUND_LAYOUT.generatorShed;
  addTerrainProp('barrel', gs.x + 3.45, gs.z + 1.75, 0.92, 0.4, 0.05, { radiusCollider: 0.42 });
  addTerrainProp('barrel', gs.x + 2.85, gs.z + 2.45, 0.92, 1.9, 0.05, { radiusCollider: 0.42 });
  addTerrainProp('wooden_crate', gs.x - 3.05, gs.z - 0.85, 0.72, 0.25, 0.06, { radiusCollider: 0.5 });

  const fw = COMPOUND_LAYOUT.woodpile;
  addTerrainProp('wooden_crate', fw.x + 2.05, fw.z + 0.15, 0.62, -0.32, 0.05, { radiusCollider: 0.45 });
  const hatchet = addTerrainProp('hatchet', fw.x + 2.05, fw.z + 0.15, 0.46, 0.8, -0.58, { castShadow: true });
  if (hatchet) {
    hatchet.rotation.z = 0.35;
  }

  const fc = COMPOUND_LAYOUT.campfire;
  addTerrainProp('wooden_bucket', fc.x + 2.05, fc.z + 1.15, 0.38, 1.2, 0.04);
  const campLantern = addTerrainProp('wooden_lantern', fc.x - 1.75, fc.z + 1.45, 0.42, 0.3, 0.03, { castShadow: false });
  if (campLantern) addLanternFlame(campLantern, 0.15, 0.75);

  // ---------------------------------------------------------------------------
  // 3. North Shore Cabin Porch / Shoreline Props
  // ---------------------------------------------------------------------------
  const cab = LANDMARKS.cabin;
  addTerrainProp('wooden_crate', cab.x - 4.1, cab.z + 4.4, 0.76, 0.18, 0.05);
  addTerrainProp('barrel', cab.x + 4.1, cab.z + 3.9, 0.92, -0.7, 0.05);
  addTerrainProp('wooden_bucket', cab.x + 2.8, cab.z + 5.1, 0.38, 2.2, 0.04);
  const dockLantern = addTerrainProp('wooden_lantern', cab.x + 0.6, cab.z + 6.9, 0.44, -0.4, 0.03, { castShadow: false });
  if (dockLantern) addLanternFlame(dockLantern, 0.16, 0.95);

  // ---------------------------------------------------------------------------
  // 4. Photoscanned Nature Clutter (boulders, fallen deadwood, ferns, shrubs)
  // ---------------------------------------------------------------------------
  const rng = mulberry32(1099);

  // Hero boulders & outcrops around West cliff base, shoreline & clearing flanks
  const heroBoulders: Array<[number, number, number, ModelSlotName]> = [
    [-26, -12, 2.1, 'rock_boulder_a'],
    [-34, 16, 2.8, 'rock_boulder_b'],
    [28, -22, 2.3, 'rock_boulder_a'],
    [32, 18, 1.9, 'rock_boulder_b'],
    [-58, -56, 3.2, 'rock_boulder_b'],
    [68, -62, 2.9, 'rock_boulder_a'],
    [-270, 22, 4.8, 'rock_boulder_b'],
    [-295, 58, 5.4, 'rock_boulder_a'],
    [16, -295, 2.4, 'rock_boulder_a'],
    [-18, -308, 2.6, 'rock_boulder_b'],
  ];
  for (const [bx, bz, bh, slot] of heroBoulders) {
    addTerrainProp(slot, bx, bz, bh, rng() * Math.PI * 2, bh * 0.24, {
      castShadow: true,
      receiveShadow: true,
      radiusCollider: bh * 0.48,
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
    addTerrainProp('fallen_branches', wx, wz, h, rng() * Math.PI * 2, 0.12, {
      castShadow: false,
      receiveShadow: true,
    });
  }

  // Scatter photoscanned ferns & shrubs right along clearing rim & trail shoulders
  const trails = [...getTrailPoints('north'), ...getTrailPoints('east'), ...getTrailPoints('south')];
  let placedFoliage = 0;
  for (let i = 0; i < 62 && placedFoliage < 46; i++) {
    let fx = 0;
    let fz = 0;
    if (i < 22) {
      // Clearing perimeter
      const ang = (i / 22) * Math.PI * 2 + (rng() - 0.5) * 0.28;
      const rad = 16 + rng() * 34;
      fx = Math.cos(ang) * rad;
      fz = Math.sin(ang) * rad;
    } else {
      // Trail shoulder framing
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
    const p = addTerrainProp(slot, fx, fz, h, rng() * Math.PI * 2, 0.08, {
      castShadow: false,
      receiveShadow: true,
    });
    if (p) placedFoliage += 1;
  }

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
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}
