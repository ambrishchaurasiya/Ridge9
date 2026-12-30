import * as THREE from 'three';
import { TOWER_DECK_Y, TOWER_GROUND_Y, TOWER_HEIGHT, TOWER_POS } from './constants';
import type { ProceduralTextureLibrary } from './proceduralTextures';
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
  wallColliders: [
    { minX: -2.56, maxX: 2.56, minZ: -2.56, maxZ: -2.38 },
    { minX: -2.56, maxX: -2.38, minZ: -2.56, maxZ: 2.56 },
    { minX: 2.38, maxX: 2.56, minZ: -2.56, maxZ: 2.56 },
    { minX: -2.56, maxX: -0.58, minZ: 2.38, maxZ: 2.56 },
    { minX: 0.58, maxX: 2.56, minZ: 2.38, maxZ: 2.56 },
    { minX: -1.16, maxX: 1.16, minZ: -2.38, maxZ: -1.56 },
    { minX: -2.38, maxX: -1.48, minZ: 1.48, maxZ: 2.38 },
  ] as ColliderBox[],
} as const;

export interface TowerBundle {
  group: THREE.Group;
  deckY: number;
  searchlightMountLocal: THREE.Vector3;
  update: (elapsedTime: number) => void;
  applyMood: (windowWarmth: number, lampIntensity: number, zoomAmount: number) => void;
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

export function createLookoutTower(textures: ProceduralTextureLibrary): TowerBundle {
  const group = new THREE.Group();
  group.name = 'Ridge9LookoutTower';
  group.position.set(TOWER_POS.x, TOWER_DECK_Y, TOWER_POS.z);

  // Full procedural PBR wood, roof shingle, concrete, metal & rubber materials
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
  const rubberMat = new THREE.MeshStandardMaterial({
    map: textures.darkRubber.map,
    roughnessMap: textures.darkRubber.roughnessMap,
    normalMap: textures.darkRubber.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 1.0,
    metalness: 0.06,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbcd4e8,
    transparent: true,
    opacity: 0.045,
    roughness: 0.42,
    metalness: 0.14,
    envMapIntensity: 0.45,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const groundLocalY = -TOWER_HEIGHT;

  // ---------------------------------------------------------------------------
  // 1. Substructure: ground-weathered concrete footings, battered legs, bracing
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

      // Dark moss/soil ground-contact collar right where pier emerges from rock
      const collar = new THREE.Mesh(
        new THREE.BoxGeometry(1.42, 0.36, 1.42),
        new THREE.MeshStandardMaterial({ color: 0x3b352c, roughness: 0.96 }),
      );
      collar.position.set(sx * footHalf, terrainLocalY + 0.1, sz * footHalf);
      group.add(collar);

      // Steel shoe bracket anchoring timber column onto concrete pier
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

      // Steel gusset plate at beam joints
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

  // Exterior wooden stair flights descending beneath the catwalk
  const stairFlights = 3;
  const flightH = (TOWER_HEIGHT - 0.3) / stairFlights;
  for (let f = 0; f < stairFlights; f++) {
    const yStart = groundLocalY + f * flightH;
    const yEnd = yStart + flightH;
    const steps = 12;
    const dirSign = f % 2 === 0 ? 1 : -1;
    const xBase = f % 2 === 0 ? -1.4 : 1.4;
    const zFlight = 3.15 + (f === 0 ? 0.5 : 0);

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const tread = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 1.1), timberMid);
      tread.position.set(xBase + dirSign * t * 2.8, yStart + t * flightH, zFlight);
      group.add(tread);
    }
    const landing = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.18, 1.4), timberDark);
    landing.position.set(xBase + dirSign * 3.1, yEnd, zFlight);
    group.add(landing);
  }

  // ---------------------------------------------------------------------------
  // 2. Square Catwalk Deck, Railings & Weathered Metal Corner Brackets
  // ---------------------------------------------------------------------------
  const catwalkDeck = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.24, 8.8), deckMat);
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

  // Railing posts + steel base mounting brackets + bolt caps
  const railSpan = 4.28;
  const postPositions = [-4.28, -2.14, 0, 2.14, 4.28];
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

  for (const px of postPositions) {
    for (const pz of [-railSpan, railSpan]) addPostWithHardware(px, pz);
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
    for (const s of [-railSpan, railSpan]) {
      const rx = new THREE.Mesh(new THREE.BoxGeometry(railSpan * 2 + 0.18, rl.h, rl.w), rl.mat);
      rx.position.set(0, rl.y, s);
      rx.castShadow = rl.y > 1.0;
      rx.receiveShadow = true;
      group.add(rx);

      const rz = new THREE.Mesh(new THREE.BoxGeometry(rl.w, rl.h, railSpan * 2 + 0.18), rl.mat);
      rz.position.set(s, rl.y, 0);
      rz.castShadow = rl.y > 1.0;
      rz.receiveShadow = true;
      group.add(rz);
    }
  }

  // Corner L-brackets binding top cap rail
  for (const sx of [-railSpan, railSpan]) {
    for (const sz of [-railSpan, railSpan]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.095, 0.24), steelMat);
      cap.position.set(sx, 1.12, sz);
      group.add(cap);
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Lookout Cabin Interior Floor, Knee Walls, Windows, Mullions, Open Door
  // ---------------------------------------------------------------------------
  const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(4.92, 0.04, 4.92), cabinFloorMat);
  cabinFloor.position.set(0, 0.01, 0);
  cabinFloor.receiveShadow = true;
  group.add(cabinFloor);

  const wallHalf = 2.47;
  const kneeH = 0.88;
  const wallThick = 0.16;
  const headerBottom = 2.62;
  const headerTop = 2.94;
  const headerH = headerTop - headerBottom;

  const addKneeSegment = (x: number, z: number, lenX: number, lenZ: number) => {
    const ext = new THREE.Mesh(new THREE.BoxGeometry(lenX, kneeH, lenZ), sidingMat);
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
    inner.receiveShadow = true;
    group.add(inner);

    // Baseboard trim right where walls meet cabin floor
    const baseBoard = new THREE.Mesh(
      new THREE.BoxGeometry(isZWall ? lenX - 0.02 : 0.05, 0.09, isZWall ? 0.05 : lenZ - 0.02),
      timberDark,
    );
    baseBoard.position.set(x + inwardX * 1.15, 0.075, z + inwardZ * 1.15);
    group.add(baseBoard);

    const sill = new THREE.Mesh(
      new THREE.BoxGeometry(isZWall ? lenX + 0.04 : wallThick + 0.09, 0.06, isZWall ? wallThick + 0.09 : lenZ + 0.04),
      trimCreamMat,
    );
    sill.position.set(x, kneeH + 0.01, z);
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
    const h = new THREE.Mesh(new THREE.BoxGeometry(lx, headerH, lz), trimCreamMat);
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
      const cp = new THREE.Mesh(new THREE.BoxGeometry(0.22, headerTop, 0.22), timberDark);
      cp.position.set(sx, headerTop * 0.5, sz);
      cp.castShadow = true;
      cp.receiveShadow = true;
      group.add(cp);
    }
  }

  // Panoramic flanking mullions (zero center bar obstructing lake & cabin!)
  const mullionH = headerBottom - kneeH;
  const mullionGeo = new THREE.BoxGeometry(0.08, mullionH, 0.14);
  const mullionZGeo = new THREE.BoxGeometry(0.14, mullionH, 0.08);
  for (const mx of [-1.28, 1.28]) {
    const mn = new THREE.Mesh(mullionGeo, trimCreamMat);
    mn.position.set(mx, kneeH + mullionH * 0.5, -wallHalf);
    mn.castShadow = true;
    group.add(mn);

    // Subtle steel window latch plate at sill junction
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.17), steelMat);
    latch.position.set(mx, kneeH + 0.05, -wallHalf);
    group.add(latch);
  }
  for (const mz of [-1.28, 1.28]) {
    const mw = new THREE.Mesh(mullionZGeo, trimCreamMat);
    mw.position.set(-wallHalf, kneeH + mullionH * 0.5, mz);
    mw.castShadow = true;
    group.add(mw);

    const me = new THREE.Mesh(mullionZGeo, trimCreamMat);
    me.position.set(wallHalf, kneeH + mullionH * 0.5, mz);
    me.castShadow = true;
    group.add(me);
  }

  const transomY = 2.18;
  const trN = new THREE.Mesh(new THREE.BoxGeometry(4.92, 0.045, 0.09), trimCreamMat);
  trN.position.set(0, transomY, -wallHalf);
  group.add(trN);
  for (const sx of [-wallHalf, wallHalf]) {
    const tr = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.045, 4.92), trimCreamMat);
    tr.position.set(sx, transomY, 0);
    group.add(tr);
  }

  // Door frame jambs, threshold & open weathered red timber door
  for (const dx of [-0.62, 0.62]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.11, headerBottom, 0.22), trimCreamMat);
    jamb.position.set(dx, headerBottom * 0.5, wallHalf);
    jamb.castShadow = true;
    group.add(jamb);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.14, 0.22), trimCreamMat);
  lintel.position.set(0, 2.34, wallHalf);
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

  const doorPivot = new THREE.Group();
  doorPivot.position.set(0.62, 0.04, wallHalf + 0.06);
  doorPivot.rotation.y = Math.PI * 0.62;
  const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.16, 2.24, 0.07), doorRedMat);
  doorLeaf.position.set(-0.58, 1.12, 0);
  doorLeaf.castShadow = true;
  doorLeaf.receiveShadow = true;
  doorPivot.add(doorLeaf);
  const doorGlassFrame = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.92, 0.09), trimCreamMat);
  doorGlassFrame.position.set(-0.58, 1.54, 0);
  doorPivot.add(doorGlassFrame);
  const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.8, 0.1), glassMat);
  doorGlass.position.set(-0.58, 1.54, 0);
  doorPivot.add(doorGlass);
  const knob = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xc9a659, metalness: 0.78, roughness: 0.28 }),
  );
  knob.position.set(-1.02, 1.0, 0.06);
  doorPivot.add(knob);
  group.add(doorPivot);

  // ---------------------------------------------------------------------------
  // 4. Shingled Roof Overhang, Ceiling, Rafters, Chimney & Anemometer
  // ---------------------------------------------------------------------------
  const roofRadius = 5.45;
  const roofGeo = new THREE.ConeGeometry(roofRadius, 2.05, 4);
  roofGeo.rotateY(Math.PI / 4);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.set(0, 3.82, 0);
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);

  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(7.65, 0.14, 7.65), timberDark);
  ceiling.position.set(0, 2.86, 0);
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
  pipe.position.set(-1.65, 4.15, 1.45);
  group.add(pipe);
  const pipeCap = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.18, 10), steelMat);
  pipeCap.position.set(-1.65, 5.05, 1.45);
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
  const pendantRod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.36, 6), steelMat);
  pendantRod.position.set(0, 2.66, -0.35);
  group.add(pendantRod);
  const pendantShade = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.16, 12, 1, true), steelMat);
  pendantShade.position.set(0, 2.48, -0.35);
  group.add(pendantShade);
  const pendantBulbMat = new THREE.MeshBasicMaterial({ color: 0xffe4ad });
  const pendantBulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 10, 8),
    pendantBulbMat,
  );
  pendantBulb.position.set(0, 2.44, -0.35);
  group.add(pendantBulb);

  // ---------------------------------------------------------------------------
  // 5. Cozy Cabin Interior Props (Wood PBR desk, detailed VHF radio, crate)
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
  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.07, 0.78), deskTopMat);
  deskTop.position.set(0, 0.78, 0);
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  deskGroup.add(deskTop);

  const apron = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.14, 0.66), timberDark);
  apron.position.set(0, 0.68, 0);
  deskGroup.add(apron);
  for (const lx of [-1.0, 1.0]) {
    for (const lz of [-0.3, 0.3]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.08), timberDark);
      leg.position.set(lx, 0.37, lz);
      leg.castShadow = true;
      deskGroup.add(leg);
    }
  }

  // Topographic valley map sheet lying flat on desk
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
    mctx.strokeStyle = 'rgba(74,61,47,0.35)';
    mctx.lineWidth = 1;
    for (let g = 1; g < 4; g++) {
      mctx.beginPath();
      mctx.moveTo(10 + g * 59, 10);
      mctx.lineTo(10 + g * 59, 182);
      mctx.stroke();
      mctx.beginPath();
      mctx.moveTo(10, 10 + g * 43);
      mctx.lineTo(246, 10 + g * 43);
      mctx.stroke();
    }
  }
  const mapTex = new THREE.CanvasTexture(mapCanvas);
  mapTex.colorSpace = THREE.SRGBColorSpace;
  const mapSheet = new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.48),
    new THREE.MeshStandardMaterial({ map: mapTex, roughness: 0.9 }),
  );
  mapSheet.rotation.x = -Math.PI / 2;
  mapSheet.position.set(-0.08, 0.82, 0.04);
  deskGroup.add(mapSheet);

  // Detailed USFS VHF radio transceiver (olive enamel casing, rubber feet, dial faceplate, LED, antenna, mic handset)
  const radioUnit = new THREE.Group();
  radioUnit.position.set(0.76, 0.895, -0.14);
  radioUnit.rotation.y = -0.18;

  const radioBodyMat = new THREE.MeshStandardMaterial({
    color: 0x5c685f,
    roughnessMap: textures.darkRubber.roughnessMap,
    normalMap: textures.darkRubber.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.72,
    metalness: 0.25,
  });
  const radioBox = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.155, 0.24), radioBodyMat);
  radioBox.castShadow = true;
  radioBox.receiveShadow = true;
  radioUnit.add(radioBox);

  // Recessed faceplate using procedural frequency-strip & speaker grille canvas texture
  const radioFace = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.125, 0.012),
    new THREE.MeshStandardMaterial({
      map: textures.radioFaceMap,
      roughness: 0.58,
      metalness: 0.14,
    }),
  );
  radioFace.position.set(0, 0, 0.121);
  radioUnit.add(radioFace);

  // Matte dark rubber knobs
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

  // Green standby status LED
  const radioLed = new THREE.Mesh(
    new THREE.SphereGeometry(0.009, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x56f588 }),
  );
  radioLed.position.set(0.114, 0.029, 0.129);
  radioUnit.add(radioLed);

  // Rubberized antenna base + whip
  const antBase = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.04, 10), rubberMat);
  antBase.position.set(0.135, 0.095, -0.05);
  radioUnit.add(antBase);
  const radioAnt = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.010, 0.34, 6), steelMat);
  radioAnt.position.set(0.135, 0.27, -0.05);
  radioUnit.add(radioAnt);

  // Side mic handset resting beside unit
  const micBody = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.095, 0.032), rubberMat);
  micBody.position.set(-0.225, -0.042, 0.03);
  micBody.rotation.z = 0.08;
  radioUnit.add(micBody);

  deskGroup.add(radioUnit);

  // Enamel coffee mug + red thermos
  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.04, 0.095, 12),
    new THREE.MeshStandardMaterial({ color: 0xeae5da, roughness: 0.32 }),
  );
  mug.position.set(-0.62, 0.862, 0.08);
  deskGroup.add(mug);

  const thermos = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, 0.26, 12),
    new THREE.MeshStandardMaterial({ color: 0xb13d2e, roughness: 0.42, metalness: 0.24 }),
  );
  thermos.position.set(-0.82, 0.945, -0.12);
  deskGroup.add(thermos);

  const thermosCap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.053, 0.055, 12), steelMat);
  thermosCap.position.set(-0.82, 1.09, -0.12);
  deskGroup.add(thermosCap);

  // Brass/green banker desk lamp
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xb58e49, metalness: 0.72, roughness: 0.3 });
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

  group.add(deskGroup);

  // SW corner wooden supply crate
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.62, 0.84), sidingMat);
  crate.position.set(-1.93, 0.34, 1.93);
  crate.castShadow = true;
  crate.receiveShadow = true;
  group.add(crate);
  const crateLid = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 0.9), timberDark);
  crateLid.position.set(-1.93, 0.66, 1.93);
  group.add(crateLid);

  void TOWER_GROUND_Y;

  return {
    group,
    deckY: TOWER_DECK_Y,
    searchlightMountLocal,
    update(elapsedTime: number) {
      anemometer.rotation.y = elapsedTime * 2.1;
    },
    applyMood(windowWarmth: number, lampIntensity: number, zoomAmount: number) {
      // Crystal-clear architectural window panes: subtle cool/IBL sheen at night, zero milky emissive haze or glare
      const binoClear = 1 - Math.min(1, zoomAmount * 1.15);
      glassMat.opacity = (0.04 + windowWarmth * 0.032) * binoClear + 0.018 * (1 - binoClear);
      glassMat.envMapIntensity = (0.35 + windowWarmth * 0.35) * binoClear;
      glassMat.emissiveIntensity = 0.0;

      // Overhead tungsten pendant bulb glow
      const lit = Math.min(1, lampIntensity / 8.0);
      pendantBulbMat.color.setRGB(
        0.72 + lit * 0.85,
        0.62 + lit * 0.58,
        0.46 + lit * 0.22,
      );
    },
    dispose() {
      mapTex.dispose();
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
    },
  };
}
