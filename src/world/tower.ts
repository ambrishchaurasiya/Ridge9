import * as THREE from 'three';
import { createProceduralFlameMaterial } from '../shaders/flameShader';
import { createRainGlassMaterial } from '../shaders/rainGlassShader';
import { attachWetWoodShader } from '../shaders/wetWoodShader';
import { TOWER_DECK_Y, TOWER_GROUND_Y, TOWER_HEIGHT, TOWER_POS } from './constants';
import { mergeStaticChildrenInGroup } from './geoBatch';
import type { ProceduralTextureLibrary } from './proceduralTextures';
import { LANDINGS, STAIR_GAP, STAIR_RAMPS } from './stairsLayout';
import { getTerrainHeight } from './terrain';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const TOWER_COLLISION = {
  catwalkHalfSize: 4.18,
  cabinOuterHalf: 2.55,
  cabinInnerHalf: 2.39,
  doorHalfWidth: 0.58,
  doorBox: { minX: -0.60, maxX: 0.60, minZ: 2.36, maxZ: 2.58 } as ColliderBox,
  wallColliders: [
    // Cabin perimeter walls (with open doorway gap at South center)
    { minX: -2.56, maxX: 2.56, minZ: -2.56, maxZ: -2.38 },
    { minX: -2.56, maxX: -2.38, minZ: -2.56, maxZ: 2.56 },
    { minX: 2.38, maxX: 2.56, minZ: -2.56, maxZ: 2.56 },
    { minX: -2.56, maxX: -0.58, minZ: 2.38, maxZ: 2.56 },
    { minX: 0.58, maxX: 2.56, minZ: 2.38, maxZ: 2.56 },
    // Interior furniture colliders
    { minX: -1.16, maxX: 1.16, minZ: -2.38, maxZ: -1.56 }, // North desk
    { minX: -0.44, maxX: 0.44, minZ: -0.09, maxZ: 0.79 },  // Center Osborne alidade stand
    { minX: 1.38, maxX: 2.28, minZ: 1.08, maxZ: 2.04 },    // SE cast-iron wood stove & hearth
    { minX: -2.38, maxX: -1.36, minZ: -0.78, maxZ: 1.24 }, // West sleeping cot
    { minX: 1.72, maxX: 2.38, minZ: -1.10, maxZ: 0.42 },   // East storage shelf
    { minX: -2.38, maxX: -1.48, minZ: 1.48, maxZ: 2.38 },  // SW supply crate
  ] as ColliderBox[],
} as const;

export type CabinInteractableId = 'radio' | 'map' | 'breaker' | 'charger' | 'door' | 'campfire';

export interface TowerBundle {
  group: THREE.Group;
  deckY: number;
  occluders: THREE.Object3D[];
  searchlightMountLocal: THREE.Vector3;
  isDoorOpen: () => boolean;
  setDoorOpen: (open: boolean) => void;
  toggleDoor: () => boolean;
  setClockMinutes: (inGameMinutes: number) => void;
  update: (elapsedTime: number, windStrength?: number, rainIntensity?: number) => void;
  applyMood: (windowWarmth: number, lampIntensity: number, zoomAmount: number) => void;
  setPowerState: (online: boolean, surgeGreen?: boolean) => void;
  getInteractableTarget: (worldPos: THREE.Vector3, worldDir: THREE.Vector3) => { id: CabinInteractableId; label: string } | null;
  dispose: () => void;
}

function addTimberBeam(
  parent: THREE.Object3D,
  start: THREE.Vector3,
  end: THREE.Vector3,
  width: number,
  depth: number,
  material: THREE.Material,
  castShadow = true,
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  const geo = new THREE.BoxGeometry(width, len, depth);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(start).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function createLookoutTower(
  textures: ProceduralTextureLibrary,
  topoMapTex?: THREE.CanvasTexture,
  woolFabric?: import('../engine/assetLoader').ScannedPbrSet,
): TowerBundle {
  const group = new THREE.Group();
  group.name = 'Ridge9LookoutTower';
  group.position.set(TOWER_POS.x, TOWER_DECK_Y, TOWER_POS.z);

  const occluders: THREE.Object3D[] = [];
  const registerOcc = <T extends THREE.Object3D>(obj: T): T => {
    occluders.push(obj);
    return obj;
  };

  // Full procedural PBR materials (exterior wood gets dynamic wet puddle shader!)
  const timberDark = new THREE.MeshStandardMaterial({
    color: 0x62432c,
    roughnessMap: textures.sidingWood.roughnessMap,
    normalMap: textures.sidingWood.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.9,
    metalness: 0.02,
  });
  const timberMid = new THREE.MeshStandardMaterial({
    color: 0x815a3b,
    roughnessMap: textures.deckWood.roughnessMap,
    normalMap: textures.deckWood.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.88,
    metalness: 0.02,
  });
  const sidingMat = new THREE.MeshStandardMaterial({
    map: textures.sidingWood.map,
    roughnessMap: textures.sidingWood.roughnessMap,
    normalMap: textures.sidingWood.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 1.0,
    metalness: 0.02,
  });
  const interiorWallMat = new THREE.MeshStandardMaterial({
    color: 0xc5a277,
    roughnessMap: textures.cabinFloorWood.roughnessMap,
    normalMap: textures.cabinFloorWood.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.9,
    metalness: 0.01,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    map: textures.deckWood.map,
    roughnessMap: textures.deckWood.roughnessMap,
    normalMap: textures.deckWood.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 1.0,
    metalness: 0.02,
  });
  const cabinFloorMat = new THREE.MeshStandardMaterial({
    map: textures.cabinFloorWood.map,
    roughnessMap: textures.cabinFloorWood.roughnessMap,
    normalMap: textures.cabinFloorWood.normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughness: 1.0,
    metalness: 0.02,
  });
  const trimCreamMat = new THREE.MeshStandardMaterial({
    color: 0xe1d5c0,
    roughnessMap: textures.sidingWood.roughnessMap,
    normalMap: textures.sidingWood.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughness: 0.82,
    metalness: 0.02,
  });
  const doorRedMat = new THREE.MeshStandardMaterial({
    color: 0x9b3e2c,
    roughnessMap: textures.sidingWood.roughnessMap,
    normalMap: textures.sidingWood.normalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: 0.78,
    metalness: 0.04,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    map: textures.shingleRoof.map,
    roughnessMap: textures.shingleRoof.roughnessMap,
    normalMap: textures.shingleRoof.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 1.0,
    metalness: 0.06,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.weatheredConcrete.map,
    roughnessMap: textures.weatheredConcrete.roughnessMap,
    normalMap: textures.weatheredConcrete.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 1.0,
    metalness: 0.02,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x454a4e,
    roughnessMap: textures.galvanizedMetal.roughnessMap,
    normalMap: textures.galvanizedMetal.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.58,
    metalness: 0.62,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x222528,
    roughness: 0.74,
    metalness: 0.68,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xb58e49,
    metalness: 0.74,
    roughness: 0.28,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    map: textures.darkRubber.map,
    roughnessMap: textures.darkRubber.roughnessMap,
    normalMap: textures.darkRubber.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 1.0,
    metalness: 0.06,
  });
  const glassMat = createRainGlassMaterial();

  // Dynamic exterior wet wood puddle shader (automatically excludes cabin interior floor!)
  const wetWood = attachWetWoodShader([deckMat, timberDark, timberMid, trimCreamMat, sidingMat], 'ridge9-tower-wet-v1');

  const groundLocalY = -TOWER_HEIGHT;

  // ---------------------------------------------------------------------------
  // 1. Substructure: concrete footings, battered timber legs, bracing
  // ---------------------------------------------------------------------------
  const bayHeights = [groundLocalY + 0.6, groundLocalY + 6.5, groundLocalY + 12.2, -0.35];
  const halfAt = (localY: number) => {
    const t = (localY - groundLocalY) / TOWER_HEIGHT;
    return 3.75 * (1 - t) + 2.55 * t;
  };

  const footHalf = halfAt(bayHeights[0]);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const worldX = TOWER_POS.x + sx * footHalf;
      const worldZ = TOWER_POS.z + sz * footHalf;
      const terrainLocalY = getTerrainHeight(worldX, worldZ) - TOWER_DECK_Y;
      const pierHeight = (bayHeights[0] + 0.4) - (terrainLocalY - 3.5);
      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.22, pierHeight, 1.22), concreteMat);
      pier.position.set(sx * footHalf, (bayHeights[0] + 0.4) - pierHeight * 0.5, sz * footHalf);
      pier.receiveShadow = true;
      pier.castShadow = true;
      group.add(pier);

      const collar = new THREE.Mesh(
        new THREE.BoxGeometry(1.42, 0.36, 1.42),
        new THREE.MeshStandardMaterial({ color: 0x3b352c, roughness: 0.96 }),
      );
      collar.position.set(sx * footHalf, terrainLocalY + 0.1, sz * footHalf);
      group.add(collar);

      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.38, 0.56), steelMat);
      shoe.position.set(sx * footHalf, bayHeights[0] + 0.25, sz * footHalf);
      group.add(shoe);
    }
  }

  const cornerSigns: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (const [sx, sz] of cornerSigns) {
    const bot = new THREE.Vector3(sx * halfAt(bayHeights[0]), bayHeights[0], sz * halfAt(bayHeights[0]));
    const top = new THREE.Vector3(sx * halfAt(bayHeights[3]), bayHeights[3], sz * halfAt(bayHeights[3]));
    addTimberBeam(group, bot, top, 0.36, 0.36, timberDark, true);
  }

  for (let b = 0; b < bayHeights.length - 1; b++) {
    const y0 = bayHeights[b];
    const y1 = bayHeights[b + 1];
    const h0 = halfAt(y0);
    const h1 = halfAt(y1);

    const c0 = cornerSigns.map(([sx, sz]) => new THREE.Vector3(sx * h0, y0, sz * h0));
    const c1 = cornerSigns.map(([sx, sz]) => new THREE.Vector3(sx * h1, y1, sz * h1));

    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      addTimberBeam(group, c1[i], c1[next], 0.24, 0.24, timberDark, false);
      addTimberBeam(group, c0[i], c1[next], 0.14, 0.14, timberMid, false);
      addTimberBeam(group, c0[next], c1[i], 0.14, 0.14, timberMid, false);

      const gusset = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.46), steelMat);
      gusset.position.copy(c1[i]);
      group.add(gusset);
    }
  }

  // Cantilever deck floor joists & knee braces
  for (const offset of [-3.9, -2.55, -1.25, 0, 1.25, 2.55, 3.9]) {
    const joist = new THREE.Mesh(new THREE.BoxGeometry(8.9, 0.32, 0.22), timberDark);
    joist.position.set(0, -0.34, offset);
    joist.receiveShadow = true;
    joist.castShadow = true;
    group.add(joist);
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addTimberBeam(
        group,
        new THREE.Vector3(sx * 2.72, -2.5, sz * 2.72),
        new THREE.Vector3(sx * 4.1, -0.32, sz * 4.1),
        0.18,
        0.18,
        timberDark,
        false,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Real Walkable Multi-Flight Switchback Wooden Stairs & Landings
  // ---------------------------------------------------------------------------
  const addStairPost = (x: number, yBottom: number, z: number, height = 1.08) => {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.11, height, 0.11), timberDark);
    p.position.set(x, yBottom + height * 0.5, z);
    p.castShadow = true;
    p.receiveShadow = true;
    group.add(p);
  };

  // Diagonal knee braces under Landing 0 anchored cleanly to main tower SE structure (no spindly 18m sticks!)
  addTimberBeam(group, new THREE.Vector3(2.76, -0.18, 5.40), new THREE.Vector3(2.76, -2.6, 3.85), 0.18, 0.18, timberDark, true);
  addTimberBeam(group, new THREE.Vector3(1.34, -0.18, 5.40), new THREE.Vector3(1.34, -2.6, 3.85), 0.18, 0.18, timberDark, true);

  // Support stilts under lower landings down to concrete pads/terrain
  const supportCoords: Array<[number, number, number]> = [
    [2.78, LANDINGS[1].y - TOWER_DECK_Y, 15.05],
    [-0.52, LANDINGS[1].y - TOWER_DECK_Y, 15.05],
    [2.78, LANDINGS[1].y - TOWER_DECK_Y, 13.65],
    [-0.52, LANDINGS[1].y - TOWER_DECK_Y, 13.65],
    [-3.05, LANDINGS[2].y - TOWER_DECK_Y, 5.45],
    [0.92, LANDINGS[2].y - TOWER_DECK_Y, 5.45],
  ];
  for (const [sx, syTop, sz] of supportCoords) {
    const tGroundLocal = getTerrainHeight(TOWER_POS.x + sx, TOWER_POS.z + sz) - TOWER_DECK_Y;
    const h = syTop - (tGroundLocal - 1.2);
    if (h > 0.2) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.24, h, 0.24), timberDark);
      col.position.set(sx, syTop - h * 0.5, sz);
      col.castShadow = true;
      col.receiveShadow = true;
      group.add(col);
      // Weathered concrete footing pier embedded firmly past terrain
      const pier = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.35, 0.56), concreteMat);
      pier.position.set(sx, tGroundLocal - 0.35, sz);
      pier.castShadow = true;
      pier.receiveShadow = true;
      group.add(pier);
    }
  }

  // Landings (flush walkable wooden platforms)
  for (const l of LANDINGS) {
    const w = l.maxX - l.minX;
    const d = l.maxZ - l.minZ;
    const cx = (l.minX + l.maxX) * 0.5;
    const cz = (l.minZ + l.maxZ) * 0.5;
    const ly = l.y - TOWER_DECK_Y;
    const plat = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, d), deckMat);
    plat.position.set(cx, ly - 0.12, cz);
    plat.castShadow = true;
    plat.receiveShadow = true;
    group.add(plat);
    registerOcc(plat);

    // Corner handrail posts
    addStairPost(l.minX + 0.08, ly, l.minZ + 0.08);
    addStairPost(l.maxX - 0.08, ly, l.minZ + 0.08);
    addStairPost(l.minX + 0.08, ly, l.maxZ - 0.08);
    addStairPost(l.maxX - 0.08, ly, l.maxZ - 0.08);
  }

  // Outer guardrails along Landing 1 back edge and Landing 2 west edge
  const addRailSegment = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    addTimberBeam(group, new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1), 0.08, 0.09, trimCreamMat, true);
    addTimberBeam(group, new THREE.Vector3(x0, y0 - 0.42, z0), new THREE.Vector3(x1, y1 - 0.42, z1), 0.06, 0.07, timberMid, false);
  };
  addRailSegment(-0.55, -6.0 + 1.04, 15.08, 2.80, -6.0 + 1.04, 15.08);
  addRailSegment(-3.08, -12.0 + 1.04, 4.12, -3.08, -12.0 + 1.04, 5.50);
  addRailSegment(-3.08, -12.0 + 1.04, 4.12, 0.95, -12.0 + 1.04, 4.12);
  addRailSegment(2.78, 1.04, 4.28, 2.78, 1.04, 5.50);
  addRailSegment(1.32, 1.04, 4.28, 1.32, 1.04, 5.50);

  // Build 3 wide stair flights matching STAIR_RAMPS exactly
  for (const r of STAIR_RAMPS) {
    const w = r.maxX - r.minX;
    const cx = (r.minX + r.maxX) * 0.5;
    const yH = r.yHigh - TOWER_DECK_Y;
    const yL = r.yLow - TOWER_DECK_Y;
    const steps = 20;

    // Steps/treads
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const z = r.zAtHigh + (r.zAtLow - r.zAtHigh) * t;
      const y = yH + (yL - yH) * t;
      const tread = new THREE.Mesh(new THREE.BoxGeometry(w, 0.09, 0.48), deckMat);
      tread.position.set(cx, y - 0.045, z);
      tread.castShadow = s % 2 === 0;
      tread.receiveShadow = true;
      group.add(tread);
    }

    // Twin sloped stringer beams underneath treads
    for (const sx of [r.minX + 0.12, r.maxX - 0.12]) {
      addTimberBeam(
        group,
        new THREE.Vector3(sx, yH - 0.24, r.zAtHigh),
        new THREE.Vector3(sx, yL - 0.24, r.zAtLow),
        0.14,
        0.26,
        timberDark,
        true,
      );
      // Handrails following stair pitch cleanly
      addRailSegment(sx, yH + 1.04, r.zAtHigh, sx, yL + 1.04, r.zAtLow);
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Square Catwalk Deck, Railings (with open South-East stair gap!)
  // ---------------------------------------------------------------------------
  const catwalkDeck = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.24, 8.8), deckMat));
  catwalkDeck.position.set(0, -0.12, 0);
  catwalkDeck.receiveShadow = true;
  catwalkDeck.castShadow = true;
  group.add(catwalkDeck);

  const fasciaGeoX = new THREE.BoxGeometry(8.92, 0.32, 0.12);
  const fasciaGeoZ = new THREE.BoxGeometry(0.12, 0.32, 8.92);
  for (const s of [-4.4, 4.4]) {
    const fx = new THREE.Mesh(fasciaGeoX, timberDark);
    fx.position.set(0, -0.16, s);
    group.add(fx);
    const fz = new THREE.Mesh(fasciaGeoZ, timberDark);
    fz.position.set(s, -0.16, 0);
    group.add(fz);
  }

  const railSpan = 4.28;
  const postGeo = new THREE.BoxGeometry(0.13, 1.14, 0.13);
  const bracketGeo = new THREE.BoxGeometry(0.19, 0.14, 0.19);
  const topStrapGeo = new THREE.BoxGeometry(0.17, 0.045, 0.17);

  const addPostWithHardware = (px: number, pz: number) => {
    const post = new THREE.Mesh(postGeo, timberDark);
    post.position.set(px, 0.57, pz);
    post.castShadow = true;
    post.receiveShadow = true;
    group.add(post);

    const baseBracket = new THREE.Mesh(bracketGeo, steelMat);
    baseBracket.position.set(px, 0.07, pz);
    group.add(baseBracket);

    const railStrap = new THREE.Mesh(topStrapGeo, steelMat);
    railStrap.position.set(px, 1.07, pz);
    group.add(railStrap);
  };

  for (const px of [-4.28, -2.14, 0, 2.14, 4.28]) {
    addPostWithHardware(px, -railSpan);
  }
  // South railing posts frame the open stair gap cleanly!
  for (const px of [-4.28, -2.14, 0, STAIR_GAP.minX, STAIR_GAP.maxX, 4.28]) {
    addPostWithHardware(px, railSpan);
  }
  for (const pz of [-2.14, 0, 2.14]) {
    for (const px of [-railSpan, railSpan]) addPostWithHardware(px, pz);
  }

  const railLevels = [
    { y: 1.12, h: 0.08, w: 0.18, mat: trimCreamMat },
    { y: 0.74, h: 0.06, w: 0.09, mat: timberMid },
    { y: 0.38, h: 0.06, w: 0.09, mat: timberMid },
    { y: 0.11, h: 0.12, w: 0.07, mat: timberDark },
  ];
  for (const rl of railLevels) {
    // North, West, East full spans
    const north = new THREE.Mesh(new THREE.BoxGeometry(railSpan * 2 + 0.18, rl.h, rl.w), rl.mat);
    north.position.set(0, rl.y, -railSpan);
    north.castShadow = true;
    north.receiveShadow = true;
    group.add(north);

    for (const sx of [-railSpan, railSpan]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(rl.w, rl.h, railSpan * 2 + 0.18), rl.mat);
      side.position.set(sx, rl.y, 0);
      side.castShadow = true;
      side.receiveShadow = true;
      group.add(side);
    }

    // South railing split into West section + East corner section leaving open STAIR_GAP!
    const wLen = STAIR_GAP.minX - (-railSpan);
    const sWest = new THREE.Mesh(new THREE.BoxGeometry(wLen, rl.h, rl.w), rl.mat);
    sWest.position.set(-railSpan + wLen * 0.5, rl.y, railSpan);
    sWest.castShadow = true;
    sWest.receiveShadow = true;
    group.add(sWest);

    const eLen = railSpan - STAIR_GAP.maxX;
    const sEast = new THREE.Mesh(new THREE.BoxGeometry(eLen, rl.h, rl.w), rl.mat);
    sEast.position.set(STAIR_GAP.maxX + eLen * 0.5, rl.y, railSpan);
    sEast.castShadow = true;
    sEast.receiveShadow = true;
    group.add(sEast);
  }

  for (const sx of [-railSpan, railSpan]) {
    for (const sz of [-railSpan, railSpan]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.095, 0.24), steelMat);
      cap.position.set(sx, 1.12, sz);
      group.add(cap);
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Cabin Interior Floor, Shadow-Casting Walls, Mullions, Glass & Hinged Door
  // ---------------------------------------------------------------------------
  const cabinFloor = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(4.92, 0.06, 4.92), cabinFloorMat));
  cabinFloor.position.set(0, 0.0, 0);
  cabinFloor.castShadow = true;
  cabinFloor.receiveShadow = true;
  group.add(cabinFloor);

  const wallHalf = 2.47;
  const kneeH = 0.88;
  const wallThick = 0.16;
  const headerBottom = 2.62;
  const headerTop = 2.94;
  const headerH = headerTop - headerBottom;

  const addKneeSegment = (x: number, z: number, lenX: number, lenZ: number) => {
    const ext = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(lenX, kneeH, lenZ), sidingMat));
    ext.position.set(x, kneeH * 0.5, z);
    ext.castShadow = true;
    ext.receiveShadow = true;
    group.add(ext);

    const isZWall = lenX > lenZ;
    const inner = new THREE.Mesh(
      new THREE.BoxGeometry(isZWall ? lenX - 0.04 : 0.03, kneeH - 0.04, isZWall ? 0.03 : lenZ - 0.04),
      interiorWallMat,
    );
    const inwardX = isZWall ? 0 : x > 0 ? -wallThick * 0.45 : wallThick * 0.45;
    const inwardZ = isZWall ? (z > 0 ? -wallThick * 0.45 : wallThick * 0.45) : 0;
    inner.position.set(x + inwardX, kneeH * 0.5, z + inwardZ);
    inner.castShadow = true;
    inner.receiveShadow = true;
    group.add(inner);

    const baseBoard = new THREE.Mesh(
      new THREE.BoxGeometry(isZWall ? lenX - 0.02 : 0.05, 0.09, isZWall ? 0.05 : lenZ - 0.02),
      timberDark,
    );
    baseBoard.position.set(x + inwardX * 1.15, 0.075, z + inwardZ * 1.15);
    baseBoard.receiveShadow = true;
    group.add(baseBoard);

    const sill = new THREE.Mesh(
      new THREE.BoxGeometry(isZWall ? lenX + 0.04 : wallThick + 0.09, 0.06, isZWall ? wallThick + 0.09 : lenZ + 0.04),
      trimCreamMat,
    );
    sill.position.set(x, kneeH + 0.01, z);
    sill.castShadow = true;
    sill.receiveShadow = true;
    group.add(sill);
  };

  addKneeSegment(0, -wallHalf, 5.1, wallThick);
  addKneeSegment(-wallHalf, 0, wallThick, 4.94);
  addKneeSegment(wallHalf, 0, wallThick, 4.94);

  const sideLen = 2.55 - 0.62;
  addKneeSegment(-(0.62 + sideLen * 0.5), wallHalf, sideLen, wallThick);
  addKneeSegment(0.62 + sideLen * 0.5, wallHalf, sideLen, wallThick);

  const addHeader = (x: number, z: number, lx: number, lz: number) => {
    const h = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(lx, headerH, lz), trimCreamMat));
    h.position.set(x, headerBottom + headerH * 0.5, z);
    h.castShadow = true;
    h.receiveShadow = true;
    group.add(h);
  };
  addHeader(0, -wallHalf, 5.12, wallThick + 0.02);
  addHeader(0, wallHalf, 5.12, wallThick + 0.02);
  addHeader(-wallHalf, 0, wallThick + 0.02, 4.94);
  addHeader(wallHalf, 0, wallThick + 0.02, 4.94);

  for (const sx of [-wallHalf, wallHalf]) {
    for (const sz of [-wallHalf, wallHalf]) {
      const cp = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(0.22, headerTop, 0.22), timberDark));
      cp.position.set(sx, headerTop * 0.5, sz);
      cp.castShadow = true;
      cp.receiveShadow = true;
      group.add(cp);
    }
  }

  const mullionH = headerBottom - kneeH;
  const mullionGeo = new THREE.BoxGeometry(0.08, mullionH, 0.14);
  const mullionZGeo = new THREE.BoxGeometry(0.14, mullionH, 0.08);
  for (const mx of [-1.28, 1.28]) {
    const mn = registerOcc(new THREE.Mesh(mullionGeo, trimCreamMat));
    mn.position.set(mx, kneeH + mullionH * 0.5, -wallHalf);
    mn.castShadow = true;
    mn.receiveShadow = true;
    group.add(mn);

    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.17), steelMat);
    latch.position.set(mx, kneeH + 0.05, -wallHalf);
    group.add(latch);
  }
  for (const mz of [-1.28, 1.28]) {
    const mw = registerOcc(new THREE.Mesh(mullionZGeo, trimCreamMat));
    mw.position.set(-wallHalf, kneeH + mullionH * 0.5, mz);
    mw.castShadow = true;
    mw.receiveShadow = true;
    group.add(mw);

    const me = registerOcc(new THREE.Mesh(mullionZGeo, trimCreamMat));
    me.position.set(wallHalf, kneeH + mullionH * 0.5, mz);
    me.castShadow = true;
    me.receiveShadow = true;
    group.add(me);
  }

  const transomY = 2.18;
  const trN = new THREE.Mesh(new THREE.BoxGeometry(4.92, 0.045, 0.09), trimCreamMat);
  trN.position.set(0, transomY, -wallHalf);
  trN.castShadow = true;
  group.add(trN);
  for (const sx of [-wallHalf, wallHalf]) {
    const tr = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.045, 4.92), trimCreamMat);
    tr.position.set(sx, transomY, 0);
    tr.castShadow = true;
    group.add(tr);
  }

  // Door jambs & lintel
  for (const dx of [-0.62, 0.62]) {
    const jamb = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(0.11, headerBottom, 0.22), trimCreamMat));
    jamb.position.set(dx, headerBottom * 0.5, wallHalf);
    jamb.castShadow = true;
    jamb.receiveShadow = true;
    group.add(jamb);
  }
  const lintel = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.14, 0.22), trimCreamMat));
  lintel.position.set(0, 2.34, wallHalf);
  lintel.castShadow = true;
  group.add(lintel);

  const southThreshold = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.045, 0.28), steelMat);
  southThreshold.position.set(0, 0.02, wallHalf);
  group.add(southThreshold);

  const addGlass = (x: number, z: number, lx: number, lz: number, yCenter: number, h: number) => {
    const pane = new THREE.Mesh(new THREE.BoxGeometry(lx, h, lz), glassMat);
    pane.position.set(x, yCenter, z);
    pane.renderOrder = 3;
    group.add(pane);
  };
  addGlass(0, -wallHalf, 4.86, 0.02, kneeH + mullionH * 0.5, mullionH);
  addGlass(-wallHalf, 0, 0.02, 4.86, kneeH + mullionH * 0.5, mullionH);
  addGlass(wallHalf, 0, 0.02, 4.86, kneeH + mullionH * 0.5, mullionH);
  addGlass(-1.58, wallHalf, 1.78, 0.02, kneeH + mullionH * 0.5, mullionH);
  addGlass(1.58, wallHalf, 1.78, 0.02, kneeH + mullionH * 0.5, mullionH);

  // Functional Hinged Red Wooden Door with REAL see-through glass window cutout (openable/closable via [E]!)
  const doorPivot = new THREE.Group();
  doorPivot.position.set(0.62, 0.02, wallHalf + 0.06);
  let doorOpen = true;
  let doorAngle = Math.PI * 0.62;
  doorPivot.rotation.y = doorAngle;

  const doorBottomRail = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(1.16, 1.10, 0.075), doorRedMat));
  doorBottomRail.position.set(-0.58, 0.55, 0);
  doorBottomRail.castShadow = true;
  doorBottomRail.receiveShadow = true;
  doorPivot.add(doorBottomRail);

  const doorTopRail = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.34, 0.075), doorRedMat));
  doorTopRail.position.set(-0.58, 2.21, 0);
  doorTopRail.castShadow = true;
  doorTopRail.receiveShadow = true;
  doorPivot.add(doorTopRail);

  const doorLeftStile = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.94, 0.075), doorRedMat));
  doorLeftStile.position.set(-1.04, 1.57, 0);
  doorLeftStile.castShadow = true;
  doorLeftStile.receiveShadow = true;
  doorPivot.add(doorLeftStile);

  const doorRightStile = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.94, 0.075), doorRedMat));
  doorRightStile.position.set(-0.12, 1.57, 0);
  doorRightStile.castShadow = true;
  doorRightStile.receiveShadow = true;
  doorPivot.add(doorRightStile);

  // Cream window trim molding frames around cutout
  const trimTop = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.05, 0.095), trimCreamMat);
  trimTop.position.set(-0.58, 2.02, 0);
  const trimBot = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.05, 0.095), trimCreamMat);
  trimBot.position.set(-0.58, 1.12, 0);
  const trimL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.94, 0.095), trimCreamMat);
  trimL.position.set(-0.91, 1.57, 0);
  const trimR = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.94, 0.095), trimCreamMat);
  trimR.position.set(-0.25, 1.57, 0);
  doorPivot.add(trimTop, trimBot, trimL, trimR);

  const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.86, 0.025), glassMat);
  doorGlass.position.set(-0.58, 1.57, 0);
  doorGlass.renderOrder = 3;
  doorPivot.add(doorGlass);

  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), brassMat);
  knob.position.set(-1.02, 1.0, 0.065);
  doorPivot.add(knob);
  const knobIn = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), brassMat);
  knobIn.position.set(-1.02, 1.0, -0.065);
  doorPivot.add(knobIn);
  group.add(doorPivot);

  // ---------------------------------------------------------------------------
  // 5. Shingled Roof Overhang, Ceiling, Rafters, Chimney & Anemometer
  // ---------------------------------------------------------------------------
  const roofRadius = 5.45;
  const roofGeo = new THREE.ConeGeometry(roofRadius, 2.05, 4);
  roofGeo.rotateY(Math.PI / 4);
  const roof = registerOcc(new THREE.Mesh(roofGeo, roofMat));
  roof.position.set(0, 3.82, 0);
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);

  const ceiling = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(7.65, 0.16, 7.65), timberDark));
  ceiling.position.set(0, 2.86, 0);
  ceiling.castShadow = true;
  ceiling.receiveShadow = true;
  group.add(ceiling);

  const eaveHalf = 3.86;
  for (const s of [-eaveHalf, eaveHalf]) {
    const fx = new THREE.Mesh(new THREE.BoxGeometry(eaveHalf * 2 + 0.18, 0.16, 0.14), trimCreamMat);
    fx.position.set(0, 2.84, s);
    group.add(fx);
    const fz = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, eaveHalf * 2 + 0.18), trimCreamMat);
    fz.position.set(s, 2.84, 0);
    group.add(fz);
  }

  for (const r of [-2.4, -1.2, 0, 1.2, 2.4]) {
    for (const s of [-1, 1]) {
      const rafterN = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 1.35), timberMid);
      rafterN.position.set(r, 2.75, s * 3.15);
      group.add(rafterN);
      const rafterE = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.12, 0.1), timberMid);
      rafterE.position.set(s * 3.15, 2.75, r);
      group.add(rafterE);
    }
  }

  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.65, 10), steelMat);
  pipe.position.set(1.82, 4.15, 1.56);
  group.add(pipe);
  const pipeCap = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.18, 10), steelMat);
  pipeCap.position.set(1.82, 5.05, 1.56);
  group.add(pipeCap);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.35, 8), steelMat);
  mast.position.set(0, 5.45, 0);
  group.add(mast);

  const anemometer = new THREE.Group();
  anemometer.position.set(0, 6.08, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.025, 0.025), steelMat);
    arm.position.set(Math.cos(a) * 0.27, 0, Math.sin(a) * 0.27);
    arm.rotation.y = -a;
    anemometer.add(arm);
    const cup = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), steelMat);
    cup.position.set(Math.cos(a) * 0.56, 0, Math.sin(a) * 0.56);
    anemometer.add(cup);
  }
  group.add(anemometer);

  const searchlightMountLocal = new THREE.Vector3(0, 2.74, 0);
  const pendantPivot = new THREE.Group();
  pendantPivot.position.set(0, 2.84, -0.35);
  const pendantRod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.36, 6), steelMat);
  pendantRod.position.set(0, -0.18, 0);
  pendantPivot.add(pendantRod);
  const greenEnamelMat = new THREE.MeshStandardMaterial({
    color: 0x265c3a,
    roughness: 0.34,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  const pendantShade = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.16, 16, 1, true), greenEnamelMat);
  pendantShade.position.set(0, -0.36, 0);
  pendantPivot.add(pendantShade);
  const pendantRim = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.012, 8, 20), steelMat);
  pendantRim.rotation.x = Math.PI / 2;
  pendantRim.position.set(0, -0.44, 0);
  pendantPivot.add(pendantRim);
  const pendantBulbMat = new THREE.MeshBasicMaterial({ color: 0xffe4ad });
  const pendantBulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), pendantBulbMat);
  pendantBulb.position.set(0, -0.40, 0);
  pendantPivot.add(pendantBulb);
  group.add(pendantPivot);

  // ---------------------------------------------------------------------------
  // 6. North Desk + Clutter + Coffee Mug Rising Steam
  // ---------------------------------------------------------------------------
  const deskGroup = new THREE.Group();
  deskGroup.position.set(0, 0, -1.96);

  const deskTopMat = new THREE.MeshStandardMaterial({
    map: textures.cabinFloorWood.map,
    roughnessMap: textures.cabinFloorWood.roughnessMap,
    normalMap: textures.cabinFloorWood.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: 0xb8906a,
    roughness: 0.85,
    metalness: 0.03,
  });
  const deskTop = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.07, 0.78), deskTopMat));
  deskTop.position.set(0, 0.78, 0);
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  deskGroup.add(deskTop);

  const apron = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.14, 0.66), timberDark);
  apron.position.set(0, 0.68, 0);
  apron.castShadow = true;
  deskGroup.add(apron);
  for (const lx of [-1.0, 1.0]) {
    for (const lz of [-0.3, 0.3]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.08), timberDark);
      leg.position.set(lx, 0.37, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      deskGroup.add(leg);
    }
  }

  // Shared Valheim-style topographic valley map sheet (falls back cleanly if omitted)
  let fallbackMapTex: THREE.CanvasTexture | null = null;
  if (!topoMapTex) {
    const mapCanvas = document.createElement('canvas');
    mapCanvas.width = 256;
    mapCanvas.height = 192;
    const mctx = mapCanvas.getContext('2d');
    if (mctx) {
      mctx.fillStyle = '#e8dcc0';
      mctx.fillRect(0, 0, 256, 192);
      mctx.strokeStyle = '#9b8362';
      mctx.lineWidth = 1.5;
      for (let i = 1; i <= 5; i++) {
        mctx.beginPath();
        mctx.ellipse(128, 96, i * 22, i * 15, 0.15, 0, Math.PI * 2);
        mctx.stroke();
      }
      mctx.fillStyle = '#628b99';
      mctx.beginPath();
      mctx.ellipse(128, 66, 36, 18, 0, 0, Math.PI * 2);
      mctx.fill();
      mctx.strokeStyle = '#4a3d2f';
      mctx.lineWidth = 2;
      mctx.strokeRect(10, 10, 236, 172);
    }
    fallbackMapTex = new THREE.CanvasTexture(mapCanvas);
    fallbackMapTex.colorSpace = THREE.SRGBColorSpace;
  }
  const mapTex = topoMapTex ?? fallbackMapTex!;
  const mapSheet = new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.68 * 0.88),
    new THREE.MeshStandardMaterial({ map: mapTex, roughness: 0.92 }),
  );
  mapSheet.rotation.x = -Math.PI / 2;
  mapSheet.position.set(-0.08, 0.822, 0.04);
  mapSheet.receiveShadow = true;
  deskGroup.add(mapSheet);

  // Beeswax desk candle in brass saucer holder with procedural teardrop flame + soot wisps
  const candleGroup = new THREE.Group();
  candleGroup.position.set(-0.44, 0.818, -0.22);
  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.064, 0.014, 14), brassMat);
  saucer.position.y = 0.007;
  saucer.castShadow = true;
  candleGroup.add(saucer);
  const waxBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.027, 0.125, 12),
    new THREE.MeshStandardMaterial({ color: 0xe6d4ab, roughness: 0.72, metalness: 0.02 }),
  );
  waxBody.position.y = 0.072;
  waxBody.castShadow = true;
  candleGroup.add(waxBody);
  const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.016, 6), ironMat);
  wick.position.y = 0.14;
  candleGroup.add(wick);

  const candleFlameMat = createProceduralFlameMaterial();
  candleFlameMat.uniforms.uIntensity.value = 0.72;
  const candleFlameGeo = new THREE.PlaneGeometry(0.036, 0.062);
  candleFlameGeo.translate(0, 0.031, 0);
  for (let fi = 0; fi < 2; fi++) {
    const cf = new THREE.Mesh(candleFlameGeo, candleFlameMat);
    cf.position.y = 0.142;
    cf.rotation.y = fi * (Math.PI * 0.5);
    candleGroup.add(cf);
  }
  // Intimate warm candle bounce light (strictly non-blinding!)
  const candleLight = new THREE.PointLight(0xffa74d, 0.34, 2.4, 2.5);
  candleLight.position.set(0, 0.21, 0);
  candleGroup.add(candleLight);

  // Tiny warm rising ember/soot wisps above candle
  const flameWisps: THREE.Mesh[] = [];
  const wispGeo = new THREE.OctahedronGeometry(0.008, 0);
  for (let i = 0; i < 6; i++) {
    const wm = new THREE.Mesh(
      wispGeo,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 0.55, 0.16), transparent: true, opacity: 0.55, depthWrite: false }),
    );
    wm.position.set(0, 0.2 + i * 0.05, 0);
    candleGroup.add(wm);
    flameWisps.push(wm);
  }
  deskGroup.add(candleGroup);

  // VHF Radio
  const radioUnit = new THREE.Group();
  radioUnit.position.set(0.76, 0.895, -0.14);
  radioUnit.rotation.y = -0.18;
  const radioBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.155, 0.24),
    new THREE.MeshStandardMaterial({
      color: 0x5c685f,
      roughnessMap: textures.darkRubber.roughnessMap,
      roughness: 0.72,
      metalness: 0.25,
    }),
  );
  radioBox.castShadow = true;
  radioBox.receiveShadow = true;
  radioUnit.add(radioBox);

  const radioFace = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.125, 0.012),
    new THREE.MeshStandardMaterial({ map: textures.radioFaceMap, roughness: 0.58, metalness: 0.14 }),
  );
  radioFace.position.set(0, 0, 0.121);
  radioUnit.add(radioFace);

  for (const kx of [0.005, 0.07]) {
    const knobBody = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.022, 12), rubberMat);
    knobBody.rotation.x = Math.PI / 2;
    knobBody.position.set(kx, -0.028, 0.132);
    radioUnit.add(knobBody);
    const knobCap = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.008, 10), trimCreamMat);
    knobCap.rotation.x = Math.PI / 2;
    knobCap.position.set(kx, -0.028, 0.144);
    radioUnit.add(knobCap);
  }
  const radioLed = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 8), new THREE.MeshBasicMaterial({ color: 0x56f588 }));
  radioLed.position.set(0.114, 0.029, 0.129);
  radioUnit.add(radioLed);
  const antBase = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.04, 10), rubberMat);
  antBase.position.set(0.135, 0.095, -0.05);
  radioUnit.add(antBase);
  const radioAnt = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.010, 0.34, 6), steelMat);
  radioAnt.position.set(0.135, 0.27, -0.05);
  radioUnit.add(radioAnt);
  const micBody = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.095, 0.032), rubberMat);
  micBody.position.set(-0.225, -0.042, 0.03);
  micBody.rotation.z = 0.08;
  radioUnit.add(micBody);
  deskGroup.add(radioUnit);

  // Coffee mug + rising soft steam wisps
  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.04, 0.095, 12),
    new THREE.MeshStandardMaterial({ color: 0xeae5da, roughness: 0.32 }),
  );
  mug.position.set(-0.62, 0.862, 0.08);
  mug.castShadow = true;
  deskGroup.add(mug);

  const steamWisps: THREE.Mesh[] = [];
  const steamGeo = new THREE.SphereGeometry(0.022, 6, 6);
  for (let i = 0; i < 4; i++) {
    const sMat = new THREE.MeshBasicMaterial({ color: 0xf4f0e8, transparent: true, opacity: 0.22, depthWrite: false });
    const wisp = new THREE.Mesh(steamGeo, sMat);
    wisp.position.set(-0.62, 0.94 + i * 0.06, 0.08);
    deskGroup.add(wisp);
    steamWisps.push(wisp);
  }

  // Red thermos
  const thermos = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, 0.26, 12),
    new THREE.MeshStandardMaterial({ color: 0xb13d2e, roughness: 0.42, metalness: 0.24 }),
  );
  thermos.position.set(-0.82, 0.945, -0.12);
  thermos.castShadow = true;
  deskGroup.add(thermos);
  const thermosCap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.053, 0.055, 12), steelMat);
  thermosCap.position.set(-0.82, 1.09, -0.12);
  deskGroup.add(thermosCap);

  // Clipboard / logbook on left desk corner
  const clipboard = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.015, 0.32),
    new THREE.MeshStandardMaterial({ color: 0x6e4a2f, roughness: 0.85 }),
  );
  clipboard.position.set(-0.66, 0.825, -0.18);
  clipboard.rotation.y = 0.22;
  deskGroup.add(clipboard);
  const logPage = new THREE.Mesh(
    new THREE.PlaneGeometry(0.20, 0.26),
    new THREE.MeshStandardMaterial({ color: 0xd0c1a6, roughness: 0.96 }),
  );
  logPage.rotation.x = -Math.PI / 2;
  logPage.rotation.z = 0.22;
  logPage.position.set(-0.66, 0.835, -0.18);
  deskGroup.add(logPage);

  // Banker desk lamp
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.03, 12), brassMat);
  lampBase.position.set(-0.95, 0.83, -0.2);
  deskGroup.add(lampBase);
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.26, 8), brassMat);
  lampStem.position.set(-0.95, 0.96, -0.2);
  deskGroup.add(lampStem);
  const lampShade = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.08, 12),
    new THREE.MeshStandardMaterial({ color: 0x2f6b47, roughness: 0.3, metalness: 0.14 }),
  );
  lampShade.position.set(-0.92, 1.09, -0.16);
  deskGroup.add(lampShade);

  // Thermal Scope Desk Charger Dock
  const chargerGroup = new THREE.Group();
  chargerGroup.position.set(0.38, 0.815, -0.05);
  const chargerBase = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.14), rubberMat);
  chargerBase.position.set(0, 0.022, 0);
  chargerGroup.add(chargerBase);
  const chargerLedMat = new THREE.MeshBasicMaterial({ color: 0xffb84d });
  const chargerLed = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), chargerLedMat);
  chargerLed.position.set(0, 0.032, 0.072);
  chargerGroup.add(chargerLed);
  const chargerCradle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.065), steelMat);
  chargerCradle.position.set(0, 0.06, -0.01);
  chargerGroup.add(chargerCradle);
  deskGroup.add(chargerGroup);

  group.add(deskGroup);

  // ---------------------------------------------------------------------------
  // 7. Centerpiece Osborne Fire Finder / Alidade (0, 0, 0.35)
  // ---------------------------------------------------------------------------
  const alidadeGroup = new THREE.Group();
  alidadeGroup.position.set(0, 0, 0.35);

  const pedBase = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.86, 0.76), timberDark));
  pedBase.position.y = 0.43;
  pedBase.castShadow = true;
  pedBase.receiveShadow = true;
  alidadeGroup.add(pedBase);
  const pedTop = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.07, 0.86), deskTopMat);
  pedTop.position.y = 0.895;
  pedTop.castShadow = true;
  pedTop.receiveShadow = true;
  alidadeGroup.add(pedTop);

  // Circular azimuth disc + brass rotating sight ring
  const azRing = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.06, 28), brassMat);
  azRing.position.y = 0.96;
  azRing.castShadow = true;
  alidadeGroup.add(azRing);
  const azMap = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.065, 28), new THREE.MeshStandardMaterial({ map: mapTex, roughness: 0.7 }));
  azMap.position.y = 0.962;
  alidadeGroup.add(azMap);

  const alidadeSpinner = new THREE.Group();
  alidadeSpinner.position.y = 1.00;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.02, 0.56), ironMat);
  alidadeSpinner.add(bar);
  for (const vz of [-0.26, 0.26]) {
    const vane = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.14, 0.015), brassMat);
    vane.position.set(0, 0.075, vz);
    alidadeSpinner.add(vane);
  }
  alidadeGroup.add(alidadeSpinner);
  group.add(alidadeGroup);

  // ---------------------------------------------------------------------------
  // 8. Wood-Burning Cast-Iron Stove + Hearth + Glowing Embers + Split Logs (SE corner)
  // ---------------------------------------------------------------------------
  const stoveGroup = new THREE.Group();
  stoveGroup.position.set(1.82, 0, 1.56);

  const hearth = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.055, 0.92), concreteMat);
  hearth.position.y = 0.027;
  hearth.receiveShadow = true;
  stoveGroup.add(hearth);

  const stoveBody = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.68, 0.56), ironMat));
  stoveBody.position.y = 0.42;
  stoveBody.castShadow = true;
  stoveBody.receiveShadow = true;
  stoveGroup.add(stoveBody);

  // Subtle top lip & damper collar
  const stoveTop = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.05, 0.62), ironMat);
  stoveTop.position.y = 0.77;
  stoveGroup.add(stoveTop);

  for (const lx of [-0.23, 0.23]) {
    for (const lz of [-0.21, 0.21]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.14, 0.065), ironMat);
      leg.position.set(lx, 0.09, lz);
      stoveGroup.add(leg);
    }
  }
  const flue = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 2.15, 12), ironMat);
  flue.position.y = 1.82;
  flue.castShadow = true;
  stoveGroup.add(flue);

  // Framed glass firebox window showing glowing orange embers & split charred logs!
  const doorBezel = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.36), ironMat);
  doorBezel.position.set(-0.295, 0.43, 0);
  stoveGroup.add(doorBezel);
  const stoveEmberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 0.44, 0.09) });
  const emberSlit = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.22), stoveEmberMat);
  emberSlit.position.set(-0.317, 0.43, 0);
  emberSlit.rotation.y = -Math.PI / 2;
  stoveGroup.add(emberSlit);
  // Small animated teardrop flame dancing inside stove window behind charred logs
  const stoveFlameMat = createProceduralFlameMaterial();
  stoveFlameMat.uniforms.uIntensity.value = 0.72;
  const stoveFlameGeo = new THREE.PlaneGeometry(0.14, 0.16);
  stoveFlameGeo.translate(0, 0.08, 0);
  const stFlameA = new THREE.Mesh(stoveFlameGeo, stoveFlameMat);
  stFlameA.position.set(-0.319, 0.35, -0.02);
  stFlameA.rotation.y = -Math.PI / 2;
  const stFlameB = new THREE.Mesh(stoveFlameGeo, stoveFlameMat);
  stFlameB.position.set(-0.32, 0.36, 0.04);
  stFlameB.rotation.y = -Math.PI / 2 + 0.18;
  stoveGroup.add(stFlameA, stFlameB);
  // Dark charred log bars inside stove window for realistic depth
  for (let lb = 0; lb < 2; lb++) {
    const innerLog = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.035, 0.24, 6), ironMat);
    innerLog.position.set(-0.324, 0.39 + lb * 0.055, (lb - 0.5) * 0.05);
    innerLog.rotation.x = Math.PI * 0.46 + (lb - 0.5) * 0.3;
    stoveGroup.add(innerLog);
  }
  // Soft dancing warm hearth bounce light onto floor & rug (tight 3.2m radius — zero wall bleed!)
  const stoveGlowLight = new THREE.PointLight(0xff7d2b, 0.95, 3.2, 2.3);
  stoveGlowLight.position.set(-0.46, 0.44, 0);
  stoveGroup.add(stoveGlowLight);

  // Firewood basket with individual split logs beside stove
  const woodBasket = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.34), timberDark);
  woodBasket.position.set(-0.22, 0.17, -0.58);
  woodBasket.castShadow = true;
  stoveGroup.add(woodBasket);
  for (let sl = 0; sl < 3; sl++) {
    const sLog = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.36, 7), timberMid);
    sLog.rotation.z = Math.PI / 2;
    sLog.position.set(-0.22, 0.32 + (sl % 2) * 0.05, -0.66 + sl * 0.08);
    stoveGroup.add(sLog);
  }
  group.add(stoveGroup);

  // ---------------------------------------------------------------------------
  // 9. High-Detail Sculpted Iron-Frame Bed / Cot + Plaid Blanket + Puffy Pillow + Woven Rug
  // ---------------------------------------------------------------------------
  const plaidCanvas = document.createElement('canvas');
  plaidCanvas.width = 256;
  plaidCanvas.height = 256;
  const pCtx = plaidCanvas.getContext('2d');
  if (pCtx) {
    pCtx.fillStyle = '#3f523a'; // Deep forestry olive base
    pCtx.fillRect(0, 0, 256, 256);
    pCtx.fillStyle = 'rgba(138, 42, 34, 0.55)'; // Warm burgundy plaid stripes
    for (let i = 0; i < 256; i += 64) {
      pCtx.fillRect(i, 0, 14, 256);
      pCtx.fillRect(0, i, 256, 14);
    }
    pCtx.fillStyle = 'rgba(220, 185, 118, 0.42)'; // Cream/gold thin cross-threads
    for (let i = 28; i < 256; i += 64) {
      pCtx.fillRect(i, 0, 4, 256);
      pCtx.fillRect(0, i, 256, 4);
    }
  }
  const plaidTex = new THREE.CanvasTexture(plaidCanvas);
  plaidTex.colorSpace = THREE.SRGBColorSpace;
  plaidTex.wrapS = THREE.RepeatWrapping;
  plaidTex.wrapT = THREE.RepeatWrapping;
  plaidTex.repeat.set(2, 2.6);

  const rugCanvas = document.createElement('canvas');
  rugCanvas.width = 256;
  rugCanvas.height = 384;
  const rCtx = rugCanvas.getContext('2d');
  if (rCtx) {
    rCtx.fillStyle = '#6e3628';
    rCtx.fillRect(0, 0, 256, 384);
    rCtx.strokeStyle = '#d4b580';
    rCtx.lineWidth = 10;
    rCtx.strokeRect(18, 18, 220, 348);
    rCtx.fillStyle = '#2d4438';
    rCtx.fillRect(42, 42, 172, 300);
    rCtx.fillStyle = '#c98842';
    rCtx.beginPath();
    rCtx.moveTo(128, 96);
    rCtx.lineTo(186, 192);
    rCtx.lineTo(128, 288);
    rCtx.lineTo(70, 192);
    rCtx.closePath();
    rCtx.fill();
    rCtx.fillStyle = '#efe2c8';
    rCtx.beginPath();
    rCtx.moveTo(128, 146);
    rCtx.lineTo(156, 192);
    rCtx.lineTo(128, 238);
    rCtx.lineTo(100, 192);
    rCtx.closePath();
    rCtx.fill();
  }
  const rugTex = new THREE.CanvasTexture(rugCanvas);
  rugTex.colorSpace = THREE.SRGBColorSpace;

  // Woven patterned floor rug beneath sleeping cot & cabin center
  const floorRug = new THREE.Mesh(
    new THREE.BoxGeometry(1.55, 0.016, 2.18),
    new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.96, metalness: 0.0 }),
  );
  floorRug.position.set(-1.32, 0.008, 0.22);
  floorRug.receiveShadow = true;
  group.add(floorRug);

  // Subtle beveled wood baseboards along knee walls
  for (const [bx, bz, bw, bd] of [
    [0, -wallHalf + 0.07, 4.86, 0.06],
    [-wallHalf + 0.07, 0, 0.06, 4.86],
    [wallHalf - 0.07, 0, 0.06, 4.86],
    [-1.56, wallHalf - 0.07, 1.78, 0.06],
    [1.56, wallHalf - 0.07, 1.78, 0.06],
  ]) {
    const bb = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.11, bd), timberDark);
    bb.position.set(bx, 0.055, bz);
    group.add(bb);
  }

  // Framed topographic valley poster on lower SW solid knee wall beside cot
  const posterCanvas = document.createElement('canvas');
  posterCanvas.width = 256;
  posterCanvas.height = 192;
  const ptCtx = posterCanvas.getContext('2d');
  if (ptCtx) {
    ptCtx.fillStyle = '#e7dec9';
    ptCtx.fillRect(0, 0, 256, 192);
    ptCtx.strokeStyle = '#6f8564';
    ptCtx.lineWidth = 2;
    for (let r = 18; r < 110; r += 14) {
      ptCtx.beginPath();
      ptCtx.ellipse(128, 98, r * 1.1, r * 0.72, 0.2, 0, Math.PI * 2);
      ptCtx.stroke();
    }
    ptCtx.fillStyle = '#5a8298';
    ptCtx.beginPath();
    ptCtx.ellipse(128, 98, 28, 16, -0.1, 0, Math.PI * 2);
    ptCtx.fill();
    ptCtx.fillStyle = '#2e261d';
    ptCtx.font = 'bold 14px monospace';
    ptCtx.fillText('RIDGE 9 • SECTOR TOPO', 38, 174);
  }
  const posterTex = new THREE.CanvasTexture(posterCanvas);
  posterTex.colorSpace = THREE.SRGBColorSpace;
  const posterFrame = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.44, 0.58), timberDark);
  posterFrame.position.set(-wallHalf + 0.08, 0.58, -1.42);
  const posterFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.52, 0.38),
    new THREE.MeshStandardMaterial({ map: posterTex, roughness: 0.88 }),
  );
  posterFace.position.set(-wallHalf + 0.105, 0.58, -1.42);
  posterFace.rotation.y = Math.PI / 2;
  group.add(posterFrame, posterFace);

  const cotGroup = new THREE.Group();
  cotGroup.name = 'SculptedIronCot';
  cotGroup.position.set(-1.88, 0, 0.22);

  // Tubular dark-iron bed frame rails, headboard/footboard arcs, legs & diagonal braces
  const ironFrameMat = new THREE.MeshStandardMaterial({ color: 0x26292c, roughness: 0.56, metalness: 0.68 });
  for (const lx of [-0.39, 0.39]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.92, 10), ironFrameMat);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(lx, 0.36, 0);
    rail.castShadow = true;
    cotGroup.add(rail);
    for (const lz of [-0.90, 0.90]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.022, lz < 0 ? 0.82 : 0.58, 10), ironFrameMat);
      leg.position.set(lx, (lz < 0 ? 0.82 : 0.58) * 0.5, lz);
      leg.castShadow = true;
      cotGroup.add(leg);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), brassMat);
      cap.position.set(lx, lz < 0 ? 0.83 : 0.59, lz);
      cotGroup.add(cap);
    }
    // Diagonal side leg brace
    addTimberBeam(cotGroup, new THREE.Vector3(lx, 0.12, -0.88), new THREE.Vector3(lx, 0.34, -0.45), 0.026, 0.026, ironFrameMat, false);
    addTimberBeam(cotGroup, new THREE.Vector3(lx, 0.12, 0.88), new THREE.Vector3(lx, 0.34, 0.45), 0.026, 0.026, ironFrameMat, false);
  }
  // Curved headboard & footboard cross-bars
  for (const [fz, fy] of [[-0.90, 0.72], [-0.90, 0.50], [0.90, 0.50]]) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.78, 8), ironFrameMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, fy, fz);
    cotGroup.add(bar);
  }

  // Stretched olive canvas base under mattress
  const canvasBase = registerOcc(new THREE.Mesh(
    new THREE.BoxGeometry(0.78, 0.04, 1.80),
    new THREE.MeshStandardMaterial({ color: 0x5c5848, roughness: 0.98 }),
  ));
  canvasBase.position.y = 0.36;
  cotGroup.add(canvasBase);

  // Sculpted rounded/beveled mattress (smooth soft pillow-top profile!)
  const mattGeo = new THREE.BoxGeometry(0.76, 0.16, 1.78, 6, 4, 10);
  const mPos = mattGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < mPos.count; i++) {
    const vx = mPos.getX(i);
    const vy = mPos.getY(i);
    const vz = mPos.getZ(i);
    const ex = Math.abs(vx) / 0.38;
    const ez = Math.abs(vz) / 0.89;
    const round = Math.max(0, (ex * ex + ez * ez) - 0.85) * 0.045;
    if (vy > 0) mPos.setY(i, vy - round + (1 - ex * ex) * 0.018);
  }
  mattGeo.computeVertexNormals();
  const mattress = new THREE.Mesh(
    mattGeo,
    new THREE.MeshStandardMaterial({ color: 0xded6c5, roughness: 0.95 }),
  );
  mattress.position.y = 0.455;
  mattress.castShadow = true;
  mattress.receiveShadow = true;
  cotGroup.add(mattress);

  // Layered draped woven plaid wool blanket (soft sculpted edges + slight overhang drape!)
  const blGeo = new THREE.BoxGeometry(0.84, 0.06, 1.24, 10, 2, 12);
  const bPos = blGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const vx = bPos.getX(i);
    const vy = bPos.getY(i);
    const vz = bPos.getZ(i);
    const sideDrape = Math.pow(Math.abs(vx) / 0.42, 4.0) * 0.11;
    const wrinkle = Math.sin(vz * 8.0 + vx * 5.0) * 0.008;
    bPos.setY(i, vy - sideDrape + wrinkle);
  }
  blGeo.computeVertexNormals();
  if (woolFabric) {
    for (const wt of [woolFabric.map, woolFabric.normalMap, woolFabric.roughnessMap]) {
      if (wt) {
        wt.wrapS = THREE.RepeatWrapping;
        wt.wrapT = THREE.RepeatWrapping;
        wt.repeat.set(2, 3);
        wt.needsUpdate = true;
      }
    }
  }
  const blanketMat = woolFabric?.map
    ? new THREE.MeshStandardMaterial({
        map: woolFabric.map,
        normalMap: woolFabric.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: woolFabric.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
        color: 0xd0c2ae,
      })
    : new THREE.MeshStandardMaterial({ map: plaidTex, roughness: 0.92, metalness: 0.0 });
  const blanket = new THREE.Mesh(blGeo, blanketMat);
  blanket.position.set(0.01, 0.545, 0.25);
  blanket.castShadow = true;
  blanket.receiveShadow = true;
  cotGroup.add(blanket);

  // Asymmetric folded-back blanket cuff revealing crisp cream sheet underneath
  const cuffGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.82, 10);
  cuffGeo.rotateZ(Math.PI / 2);
  const cuff = new THREE.Mesh(cuffGeo, new THREE.MeshStandardMaterial({ color: 0xeae4d6, roughness: 0.96 }));
  cuff.position.set(0.0, 0.555, -0.36);
  cuff.rotation.y = 0.08;
  cotGroup.add(cuff);

  // Puffy curved pillow with subtle central head crease!
  const pilGeo = new THREE.SphereGeometry(0.28, 16, 12);
  pilGeo.scale(1.12, 0.34, 0.72);
  const pPos = pilGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pPos.count; i++) {
    const vx = pPos.getX(i);
    const vy = pPos.getY(i);
    const vz = pPos.getZ(i);
    if (vy > 0) {
      const dent = Math.exp(-(vx * vx * 16 + vz * vz * 22)) * 0.032;
      pPos.setY(i, vy - dent);
    }
  }
  pilGeo.computeVertexNormals();
  const pillow = new THREE.Mesh(
    pilGeo,
    new THREE.MeshStandardMaterial({ color: 0xf1ebe0, roughness: 0.94 }),
  );
  pillow.position.set(0, 0.59, -0.62);
  pillow.rotation.x = 0.14;
  pillow.rotation.y = -0.05;
  pillow.castShadow = true;
  pillow.receiveShadow = true;
  cotGroup.add(pillow);
  group.add(cotGroup);

  // ---------------------------------------------------------------------------
  // 10. East Equipment Storage Shelf + Clutter (rope, lantern, rations, flashlight, battery)
  // ---------------------------------------------------------------------------
  const shelfGroup = new THREE.Group();
  shelfGroup.position.set(2.06, 0, -0.35);

  for (const sy of [0.18, 0.56, 0.92]) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.05, 1.38), timberMid);
    plank.position.y = sy;
    plank.castShadow = true;
    plank.receiveShadow = true;
    shelfGroup.add(plank);
  }
  for (const sz of [-0.64, 0.64]) {
    for (const sx of [-0.22, 0.22]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.98, 0.05), timberDark);
      sp.position.set(sx, 0.49, sz);
      shelfGroup.add(sp);
    }
  }
  // Coiled climbing rope
  const rope = new THREE.Mesh(
    new THREE.TorusGeometry(0.14, 0.038, 8, 18),
    new THREE.MeshStandardMaterial({ color: 0xb08f5a, roughness: 0.95 }),
  );
  rope.rotation.x = Math.PI / 2;
  rope.position.set(0, 0.62, -0.36);
  shelfGroup.add(rope);
  // Kerosene oil lantern with glass chimney & animated teardrop flame
  const lanternBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.085, 0.16, 10),
    new THREE.MeshStandardMaterial({ color: 0x8f2d24, roughness: 0.48, metalness: 0.42 }),
  );
  lanternBody.position.set(0, 1.02, 0.35);
  lanternBody.castShadow = true;
  shelfGroup.add(lanternBody);
  const lanternGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.058, 0.14, 12, 1, true),
    new THREE.MeshPhysicalMaterial({ color: 0xffe8c2, transparent: true, opacity: 0.28, roughness: 0.18, depthWrite: false, side: THREE.DoubleSide }),
  );
  lanternGlass.position.set(0, 1.16, 0.35);
  shelfGroup.add(lanternGlass);
  const lanternCap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.025, 12), ironMat);
  lanternCap.position.set(0, 1.24, 0.35);
  shelfGroup.add(lanternCap);
  const lanternFlameMat = createProceduralFlameMaterial();
  lanternFlameMat.uniforms.uIntensity.value = 0.78;
  const lfGeo = new THREE.PlaneGeometry(0.042, 0.076);
  lfGeo.translate(0, 0.038, 0);
  for (let fi = 0; fi < 2; fi++) {
    const lf = new THREE.Mesh(lfGeo, lanternFlameMat);
    lf.position.set(0, 1.105, 0.35);
    lf.rotation.y = fi * (Math.PI * 0.5);
    shelfGroup.add(lf);
  }
  const lanternLight = new THREE.PointLight(0xffab52, 0.42, 2.5, 2.4);
  lanternLight.position.set(0, 1.17, 0.35);
  shelfGroup.add(lanternLight);
  // Canned rations
  const canMat = new THREE.MeshStandardMaterial({ color: 0xaab0b4, metalness: 0.72, roughness: 0.38 });
  for (const cz of [-0.08, 0.06, 0.18]) {
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.11, 10), canMat);
    can.position.set(0.05, 0.64, cz);
    shelfGroup.add(can);
  }
  // Flashlight & spare battery pack
  const flash = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.022, 0.22, 8), rubberMat);
  flash.rotation.x = Math.PI / 2;
  flash.position.set(-0.08, 0.97, -0.1);
  shelfGroup.add(flash);
  const batt = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.18), new THREE.MeshStandardMaterial({ color: 0x3b4852, roughness: 0.65 }));
  batt.position.set(0, 0.26, 0.25);
  shelfGroup.add(batt);
  group.add(shelfGroup);

  // SW supply crate
  const crate = registerOcc(new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.62, 0.84), sidingMat));
  crate.position.set(-1.93, 0.34, 1.93);
  crate.castShadow = true;
  crate.receiveShadow = true;
  group.add(crate);
  const crateLid = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 0.9), timberDark);
  crateLid.position.set(-1.93, 0.66, 1.93);
  crateLid.castShadow = true;
  group.add(crateLid);

  // Red Fire Extinguisher mounted near SE doorway post
  const extTank = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.075, 0.44, 12),
    new THREE.MeshStandardMaterial({ color: 0xc22b20, roughness: 0.36, metalness: 0.35 }),
  );
  extTank.position.set(0.82, 0.72, 2.28);
  extTank.castShadow = true;
  group.add(extTank);
  const extTop = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.1, 8), ironMat);
  extTop.position.set(0.82, 0.98, 2.28);
  group.add(extTop);

  // Hanging yellow rain jacket on solid NE corner post (never blocks windows!)
  const coatGroup = new THREE.Group();
  coatGroup.position.set(2.26, 1.56, -2.26);
  coatGroup.rotation.y = -Math.PI * 0.75;
  const pegRail = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.05), timberDark);
  pegRail.position.set(0, 0.16, 0);
  coatGroup.add(pegRail);
  const jacketMat = new THREE.MeshStandardMaterial({ color: 0xd4a428, roughness: 0.52 });
  const jacketBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.64, 0.12), jacketMat);
  jacketBody.position.set(0, -0.22, 0.06);
  jacketBody.castShadow = true;
  const jacketSleeveL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.44, 0.10), jacketMat);
  jacketSleeveL.position.set(-0.20, -0.18, 0.06);
  jacketSleeveL.rotation.z = 0.16;
  const jacketSleeveR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.44, 0.10), jacketMat);
  jacketSleeveR.position.set(0.20, -0.18, 0.06);
  jacketSleeveR.rotation.z = -0.16;
  const jacketCollar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.12), new THREE.MeshStandardMaterial({ color: 0x3b2c1a, roughness: 0.85 }));
  jacketCollar.position.set(0, 0.11, 0.06);
  coatGroup.add(jacketBody, jacketSleeveL, jacketSleeveR, jacketCollar);
  group.add(coatGroup);

  // ---------------------------------------------------------------------------
  // 11. Animated Wall Clock centered on solid door transom header (live Shift Clock!)
  // ---------------------------------------------------------------------------
  const clockCanvas = document.createElement('canvas');
  clockCanvas.width = 256;
  clockCanvas.height = 256;
  const cCtx = clockCanvas.getContext('2d');
  if (cCtx) {
    cCtx.fillStyle = '#f2ebdc';
    cCtx.fillRect(0, 0, 256, 256);
    cCtx.translate(128, 128);
    for (let i = 0; i < 60; i++) {
      const ang = (i / 60) * Math.PI * 2;
      const major = i % 5 === 0;
      cCtx.strokeStyle = major ? '#1d1c1a' : '#6c665d';
      cCtx.lineWidth = major ? 5 : 2;
      cCtx.beginPath();
      cCtx.moveTo(Math.sin(ang) * (major ? 90 : 102), -Math.cos(ang) * (major ? 90 : 102));
      cCtx.lineTo(Math.sin(ang) * 114, -Math.cos(ang) * 114);
      cCtx.stroke();
    }
  }
  const clockTex = new THREE.CanvasTexture(clockCanvas);
  clockTex.colorSpace = THREE.SRGBColorSpace;

  const clockGroup = new THREE.Group();
  clockGroup.position.set(0.0, 2.48, wallHalf - 0.10);
  clockGroup.rotation.y = Math.PI; // Faces inward (-Z)

  const clockRim = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.055, 24), ironMat);
  clockRim.rotation.x = Math.PI / 2;
  clockGroup.add(clockRim);
  const clockFace = new THREE.Mesh(new THREE.CircleGeometry(0.168, 24), new THREE.MeshStandardMaterial({ map: clockTex, roughness: 0.78 }));
  clockFace.position.z = 0.03;
  clockGroup.add(clockFace);

  const hourPivot = new THREE.Group();
  hourPivot.position.z = 0.038;
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.09, 0.01), ironMat);
  hourHand.position.y = 0.038;
  hourPivot.add(hourHand);
  clockGroup.add(hourPivot);

  const minPivot = new THREE.Group();
  minPivot.position.z = 0.044;
  const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.128, 0.01), ironMat);
  minHand.position.y = 0.055;
  minPivot.add(minHand);
  clockGroup.add(minPivot);
  group.add(clockGroup);

  // ---------------------------------------------------------------------------
  // 12. Breaker Panel (SW corner) & Floating Warm Cabin Dust Motes
  // ---------------------------------------------------------------------------
  const breakerGroup = new THREE.Group();
  breakerGroup.position.set(-2.22, 1.32, 2.22);
  breakerGroup.rotation.y = Math.PI * 0.75;
  const breakerBox = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.52, 0.14), steelMat);
  breakerBox.castShadow = true;
  breakerGroup.add(breakerBox);
  const breakerTrim = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.42, 0.03), rubberMat);
  breakerTrim.position.set(0, 0, 0.072);
  breakerGroup.add(breakerTrim);

  const breakerLeverPivot = new THREE.Group();
  breakerLeverPivot.position.set(0, -0.02, 0.09);
  const leverArm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.035), brassMat);
  leverArm.position.set(0, 0.06, 0.02);
  breakerLeverPivot.add(leverArm);
  breakerGroup.add(breakerLeverPivot);

  const breakerLedMat = new THREE.MeshBasicMaterial({ color: 0x4ef080 });
  const breakerLed = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), breakerLedMat);
  breakerLed.position.set(0, 0.14, 0.092);
  breakerGroup.add(breakerLed);

  const breakerHaloMat = new THREE.MeshBasicMaterial({
    color: 0xff2b1c,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const breakerHalo = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), breakerHaloMat);
  breakerHalo.position.set(0, 0.14, 0.095);
  breakerGroup.add(breakerHalo);
  group.add(breakerGroup);

  // Subtle floating dust motes illuminated inside cabin lamp / sunset beam
  const moteCount = 65;
  const motePos = new Float32Array(moteCount * 3);
  const moteBase: Array<[number, number, number]> = [];
  for (let i = 0; i < moteCount; i++) {
    const mx = (Math.sin(i * 12.7) * 0.5) * 4.2;
    const my = 0.6 + ((i * 0.73) % 2.0);
    const mz = (Math.cos(i * 7.9) * 0.5) * 4.2;
    motePos[i * 3] = mx;
    motePos[i * 3 + 1] = my;
    motePos[i * 3 + 2] = mz;
    moteBase.push([mx, my, mz]);
  }
  const moteCanvas = document.createElement('canvas');
  moteCanvas.width = 32;
  moteCanvas.height = 32;
  const mc = moteCanvas.getContext('2d');
  if (mc) {
    const mg = mc.createRadialGradient(16, 16, 0, 16, 16, 16);
    mg.addColorStop(0.0, 'rgba(255, 240, 200, 1.0)');
    mg.addColorStop(0.35, 'rgba(255, 224, 170, 0.55)');
    mg.addColorStop(1.0, 'rgba(255, 210, 140, 0.0)');
    mc.fillStyle = mg;
    mc.fillRect(0, 0, 32, 32);
  }
  const moteTex = new THREE.CanvasTexture(moteCanvas);
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const moteMat = new THREE.PointsMaterial({
    color: 0xffe4b8,
    map: moteTex,
    size: 0.048,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dustMotes = new THREE.Points(moteGeo, moteMat);
  group.add(dustMotes);

  // 4 Pinned Reference Baseline Snapshot Cards along East knee wall
  const snapshotTexList: THREE.CanvasTexture[] = [];
  const createSnapshotCard = (label: string, drawScene: (ctx: CanvasRenderingContext2D) => void, zPos: number, rotZ: number) => {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 132;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#eee7d8';
      ctx.fillRect(0, 0, 160, 132);
      ctx.fillStyle = '#253244';
      ctx.fillRect(10, 10, 140, 88);
      drawScene(ctx);
      ctx.fillStyle = '#2c241d';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(label, 14, 118);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    snapshotTexList.push(tex);
    const card = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 0.265),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 }),
    );
    card.position.set(2.365, 0.56, zPos);
    card.rotation.y = -Math.PI / 2;
    card.rotation.z = rotZ;
    group.add(card);
  };
  createSnapshotCard('N • CABIN A3', (ctx) => {
    ctx.fillStyle = '#47657a'; ctx.fillRect(10, 62, 140, 36);
    ctx.fillStyle = '#33483b'; ctx.beginPath(); ctx.moveTo(10, 62); ctx.lineTo(58, 36); ctx.lineTo(102, 48); ctx.lineTo(150, 32); ctx.lineTo(150, 62); ctx.fill();
    ctx.fillStyle = '#a87d56'; ctx.fillRect(72, 56, 18, 10);
    ctx.fillStyle = '#ffcf7a'; ctx.fillRect(75, 60, 4, 3); ctx.fillRect(83, 60, 4, 3);
  }, -1.55, 0.04);
  createSnapshotCard('E • TOWER B4', (ctx) => {
    ctx.fillStyle = '#3d5144'; ctx.beginPath(); ctx.moveTo(10, 98); ctx.lineTo(80, 46); ctx.lineTo(150, 98); ctx.fill();
    ctx.strokeStyle = '#d44c3d'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(76, 62); ctx.lineTo(80, 18); ctx.lineTo(84, 62); ctx.stroke();
    ctx.fillStyle = '#ff3d2e'; ctx.beginPath(); ctx.arc(80, 18, 3.5, 0, Math.PI * 2); ctx.fill();
  }, 0.62, -0.05);
  createSnapshotCard('S • ROAD C2', (ctx) => {
    ctx.fillStyle = '#3b4e38'; ctx.fillRect(10, 52, 140, 46);
    ctx.strokeStyle = '#be8f61'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(75, 98); ctx.quadraticCurveTo(96, 76, 58, 60); ctx.stroke();
  }, 0.98, 0.03);
  createSnapshotCard('W • CLIFF C1', (ctx) => {
    ctx.fillStyle = '#334237'; ctx.fillRect(10, 64, 140, 34);
    ctx.fillStyle = '#8e7f70'; ctx.fillRect(36, 40, 74, 24);
  }, -1.92, -0.03);

  let powerOnline = true;
  let surgeActive = false;
  let lastRainIntensity = 0;

  const interactTargets: Array<{ id: CabinInteractableId; label: string; local: THREE.Vector3; maxDist: number }> = [
    { id: 'radio', label: '[E] Use VHF Radio (R)', local: new THREE.Vector3(0.76, 0.92, -2.06), maxDist: 3.1 },
    { id: 'map', label: '[E] Open Sector Map (M)', local: new THREE.Vector3(-0.08, 0.84, -1.92), maxDist: 3.1 },
    { id: 'charger', label: '[E] Charge Thermal Scope', local: new THREE.Vector3(0.38, 0.86, -2.00), maxDist: 3.0 },
    { id: 'breaker', label: '[E] Flip Breaker Panel', local: new THREE.Vector3(-2.12, 1.32, 2.12), maxDist: 3.4 },
    { id: 'door', label: '[E] Close Door', local: new THREE.Vector3(0.0, 1.25, 2.48), maxDist: 3.2 },
  ];
  const tmpTargetWorld = new THREE.Vector3();
  const tmpToTarget = new THREE.Vector3();

  void TOWER_GROUND_Y;

  // Merge static same-material geometry (railings, stilts, stairs, bracing, studs, trim, furniture)
  const towerExclude = new Set<THREE.Object3D>([
    doorPivot,
    pendantPivot,
    anemometer,
    alidadeSpinner,
    hourPivot,
    minPivot,
    breakerLeverPivot,
    chargerLed,
    emberSlit,
    ...steamWisps,
    ...flameWisps,
  ]);
  mergeStaticChildrenInGroup(group, towerExclude);
  occluders.length = 0;
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.castShadow && !(obj.material instanceof THREE.ShaderMaterial)) {
      occluders.push(obj);
    }
  });

  return {
    group,
    deckY: TOWER_DECK_Y,
    occluders,
    searchlightMountLocal,
    isDoorOpen: () => doorOpen,
    setDoorOpen(open: boolean) {
      doorOpen = open;
    },
    toggleDoor() {
      doorOpen = !doorOpen;
      return doorOpen;
    },
    setClockMinutes(inGameMinutes: number) {
      const hours = (inGameMinutes / 60) % 12;
      const mins = inGameMinutes % 60;
      hourPivot.rotation.z = -(hours / 12) * Math.PI * 2;
      minPivot.rotation.z = -(mins / 60) * Math.PI * 2;
    },
    update(elapsedTime: number, windStrength = 0.4, rainIntensity = 0) {
      lastRainIntensity = rainIntensity;
      wetWood.setWeather(rainIntensity, elapsedTime);
      anemometer.rotation.y += 0.02 + windStrength * 0.065;
      alidadeSpinner.rotation.y = Math.sin(elapsedTime * 0.14) * 0.15;

      // Smoothly swing hinged cabin door toward open or closed angle
      const targetAngle = doorOpen ? Math.PI * 0.62 : 0.0;
      doorAngle += (targetAngle - doorAngle) * 0.16;
      doorPivot.rotation.y = doorAngle;

      // Hanging pendant lamp sway during gusts
      const swayAmp = 0.015 + windStrength * 0.055;
      pendantPivot.rotation.z = Math.sin(elapsedTime * 1.65) * swayAmp;
      pendantPivot.rotation.x = Math.cos(elapsedTime * 1.25 + 0.8) * swayAmp * 0.65;

      // Coffee mug rising steam wisps
      steamWisps.forEach((w, i) => {
        const rise = (elapsedTime * 0.28 + i * 0.12) % 0.48;
        w.position.y = 0.92 + rise;
        w.position.x = -0.62 + Math.sin(elapsedTime * 1.8 + i * 2.1) * (0.015 + rise * 0.05);
        w.scale.setScalar(0.8 + rise * 2.2);
        (w.material as THREE.MeshBasicMaterial).opacity = Math.max(0.0, 0.22 * (1 - rise / 0.48));
      });

      // Floating warm dust motes drifting inside cabin
      const mp = moteGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < moteCount; i++) {
        const [bx, by, bz] = moteBase[i];
        mp.setXYZ(
          i,
          bx + Math.sin(elapsedTime * 0.28 + i * 1.7) * 0.16,
          by + Math.sin(elapsedTime * 0.19 + i * 0.9) * 0.12,
          bz + Math.cos(elapsedTime * 0.24 + i * 1.3) * 0.16,
        );
      }
      mp.needsUpdate = true;

      // Subtle stove ember & procedural teardrop flames reacting to cabin door draft!
      const draft = doorOpen ? Math.min(1.0, 0.38 + windStrength * 0.42) : 0.08;
      candleFlameMat.uniforms.uTime.value = elapsedTime;
      candleFlameMat.uniforms.uDraft.value = draft;
      lanternFlameMat.uniforms.uTime.value = elapsedTime + 2.3;
      lanternFlameMat.uniforms.uDraft.value = draft * 0.45;
      stoveFlameMat.uniforms.uTime.value = elapsedTime + 5.1;
      stoveFlameMat.uniforms.uDraft.value = 0.2;

      const cFlick = 0.88 + Math.sin(elapsedTime * 13.5) * 0.08 + Math.cos(elapsedTime * 21.1) * (0.04 + draft * 0.06);
      candleLight.intensity = 0.34 * cFlick;
      lanternLight.intensity = 0.38 * (0.92 + Math.sin(elapsedTime * 9.1) * 0.06);

      flameWisps.forEach((w, i) => {
        const rise = (elapsedTime * 0.42 + i * 0.14) % 0.72;
        w.position.y = 0.21 + rise;
        w.position.x = Math.sin(elapsedTime * 3.1 + i * 1.9) * (0.015 + rise * (0.06 + draft * 0.14));
        w.position.z = Math.cos(elapsedTime * 2.6 + i * 1.4) * (0.012 + rise * 0.04);
        w.scale.setScalar(Math.max(0.2, 1.0 - rise / 0.72));
        (w.material as THREE.MeshBasicMaterial).opacity = Math.max(0.0, 0.52 * (1 - rise / 0.72));
      });

      const ep = 0.76 + Math.sin(elapsedTime * 6.5) * 0.14 + Math.cos(elapsedTime * 11.3) * 0.06;
      stoveEmberMat.color.setRGB(1.42 * ep, 0.44 * ep, 0.09 * ep);
      stoveGlowLight.intensity = 0.85 + ep * 0.35;

      glassMat.uniforms.uTime.value = elapsedTime;

      if (!powerOnline) {
        const blink = Math.sin(elapsedTime * 5.0) * 0.5 + 0.5;
        breakerHaloMat.opacity = 0.25 + blink * 0.45;
        breakerLedMat.color.setRGB(1.8, 0.14 + blink * 0.15, 0.08);
      } else {
        breakerHaloMat.opacity = 0;
        breakerLedMat.color.setRGB(0.35, 1.35, 0.55);
      }
      if (surgeActive) {
        const scr = Math.sin(elapsedTime * 31.0) > 0;
        pendantBulbMat.color.setRGB(scr ? 0.55 : 0.08, scr ? 1.75 : 0.22, scr ? 0.82 : 0.12);
      }
    },
    setPowerState(online: boolean, surgeGreen = false) {
      powerOnline = online;
      surgeActive = surgeGreen;
      breakerLeverPivot.rotation.x = online ? 0.42 : -0.68;
      chargerLedMat.color.setHex(online ? 0xffb84d : 0x332010);
      if (!online) pendantBulbMat.color.setHex(0x3a3228);
    },
    getInteractableTarget(worldPos: THREE.Vector3, worldDir: THREE.Vector3) {
      let best: { id: CabinInteractableId; label: string; score: number } | null = null;
      const insideCab =
        Math.abs(worldPos.x - TOWER_POS.x) < 2.55 &&
        Math.abs(worldPos.z - TOWER_POS.z) < 2.55 &&
        Math.abs(worldPos.y - (TOWER_DECK_Y + 1.5)) < 2.2;

      for (const item of interactTargets) {
        if (!insideCab && item.id !== 'door') continue;
        tmpTargetWorld.copy(item.local).add(group.position);
        tmpToTarget.subVectors(tmpTargetWorld, worldPos);
        const dist = tmpToTarget.length();
        if (dist > item.maxDist) continue;
        tmpToTarget.normalize();
        const dot = tmpToTarget.dot(worldDir);
        const minDot = item.id === 'breaker' || item.id === 'door' ? 0.72 : 0.84;
        if (dot < minDot) continue;
        const score = dot - dist * 0.06;
        if (!best || score > best.score) {
          let label = item.label;
          if (item.id === 'breaker' && powerOnline) label = 'Breaker Panel (ONLINE)';
          else if (item.id === 'door') label = doorOpen ? '[E] Close Door' : '[E] Open Door';
          best = { id: item.id, label, score };
        }
      }
      return best ? { id: best.id, label: best.label } : null;
    },
    applyMood(windowWarmth: number, lampIntensity: number, zoomAmount: number) {
      const binoClear = 1 - Math.min(1, zoomAmount * 1.15);
      glassMat.uniforms.uBaseOpacity.value = (0.04 + windowWarmth * 0.03) * binoClear + 0.012 * (1 - binoClear);
      glassMat.uniforms.uWarmth.value = windowWarmth * binoClear;
      glassMat.uniforms.uRainIntensity.value = lastRainIntensity * binoClear;
      moteMat.opacity = 0.16 + windowWarmth * 0.16;

      if (!surgeActive) {
        const lit = powerOnline ? Math.min(1, lampIntensity / 6.8) : 0;
        pendantBulbMat.color.setRGB(
          powerOnline ? 0.65 + lit * 0.68 : 0.22,
          powerOnline ? 0.54 + lit * 0.52 : 0.20,
          powerOnline ? 0.38 + lit * 0.24 : 0.18,
        );
      }
    },
    dispose() {
      fallbackMapTex?.dispose();
      moteTex.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      steamGeo.dispose();
      wispGeo.dispose();
      snapshotTexList.forEach((t) => t.dispose());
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
