import * as THREE from 'three';
import { TOWER_DECK_Y, TOWER_GROUND_Y, TOWER_HEIGHT, TOWER_POS } from './constants';
import { getTerrainHeight } from './terrain';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const TOWER_COLLISION = {
  catwalkHalfSize: 4.18, // Inside outer railing posts
  cabinOuterHalf: 2.55,
  cabinInnerHalf: 2.39,
  doorHalfWidth: 0.58,
  wallColliders: [
    // North wall (solid)
    { minX: -2.56, maxX: 2.56, minZ: -2.56, maxZ: -2.38 },
    // West wall (solid)
    { minX: -2.56, maxX: -2.38, minZ: -2.56, maxZ: 2.56 },
    // East wall (solid)
    { minX: 2.38, maxX: 2.56, minZ: -2.56, maxZ: 2.56 },
    // South wall left segment (doorway gap x in [-0.58, +0.58])
    { minX: -2.56, maxX: -0.58, minZ: 2.38, maxZ: 2.56 },
    // South wall right segment
    { minX: 0.58, maxX: 2.56, minZ: 2.38, maxZ: 2.56 },
    // Interior North wooden desk
    { minX: -1.16, maxX: 1.16, minZ: -2.38, maxZ: -1.56 },
    // Interior SW supply crate / woodstove pad
    { minX: -2.38, maxX: -1.48, minZ: 1.48, maxZ: 2.38 },
  ] as ColliderBox[],
} as const;

export interface TowerBundle {
  group: THREE.Group;
  deckY: number;
  searchlightMountLocal: THREE.Vector3;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

function createWoodPlankTexture(baseHex: string, lineHex: string, planks = 8): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);

    const step = 512 / planks;
    for (let i = 0; i < planks; i++) {
      // Subtle per-plank brightness variation (pure procedural CanvasTexture, zero external images)
      const alpha = (i % 3 === 0 ? 0.06 : i % 2 === 0 ? -0.04 : 0.02);
      ctx.fillStyle = alpha > 0 ? `rgba(255,235,205,${alpha})` : `rgba(25,15,8,${-alpha})`;
      ctx.fillRect(0, i * step, 512, step);

      // Subtle wood grain streaks
      ctx.fillStyle = 'rgba(40,22,10,0.06)';
      for (let g = 0; g < 6; g++) {
        const gy = i * step + ((g * 19 + i * 11) % step);
        ctx.fillRect(0, gy, 512, 1.5);
      }

      // Plank seam
      ctx.fillStyle = lineHex;
      ctx.fillRect(0, i * step, 512, 3);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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

export function createLookoutTower(): TowerBundle {
  const group = new THREE.Group();
  group.name = 'Ridge9LookoutTower';
  group.position.set(TOWER_POS.x, TOWER_DECK_Y, TOWER_POS.z);

  const deckPlankTex = createWoodPlankTexture('#8f6847', '#4a3322', 10);
  deckPlankTex.repeat.set(3, 3);
  const cabinFloorTex = createWoodPlankTexture('#9e7450', '#5a3d27', 8);
  cabinFloorTex.repeat.set(2, 2);
  const sidingTex = createWoodPlankTexture('#7b5234', '#4e3320', 8);
  sidingTex.repeat.set(2, 1);

  const timberDark = new THREE.MeshStandardMaterial({ color: 0x5c3e28, roughness: 0.9, metalness: 0.02 });
  const timberMid = new THREE.MeshStandardMaterial({ color: 0x7a5436, roughness: 0.88, metalness: 0.02 });
  const sidingMat = new THREE.MeshStandardMaterial({ map: sidingTex, roughness: 0.88, metalness: 0.02 });
  const interiorWallMat = new THREE.MeshStandardMaterial({ color: 0xc29e73, roughness: 0.86, metalness: 0.01 });
  const deckMat = new THREE.MeshStandardMaterial({ map: deckPlankTex, roughness: 0.9, metalness: 0.02 });
  const cabinFloorMat = new THREE.MeshStandardMaterial({ map: cabinFloorTex, roughness: 0.86, metalness: 0.02 });
  const trimCreamMat = new THREE.MeshStandardMaterial({ color: 0xe3d8c5, roughness: 0.78, metalness: 0.02 });
  const doorRedMat = new THREE.MeshStandardMaterial({ color: 0x9b3e2c, roughness: 0.72, metalness: 0.05 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x45413e, roughness: 0.86, metalness: 0.08 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x8a8279, roughness: 0.95, metalness: 0.02 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.52, metalness: 0.65 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xdbeaf2,
    transparent: true,
    opacity: 0.11,
    roughness: 0.08,
    metalness: 0.3,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const groundLocalY = -TOWER_HEIGHT; // -18.0m relative to deckY

  // ---------------------------------------------------------------------------
  // 1. Substructure: concrete footings, battered corner legs, cross-bracing
  // ---------------------------------------------------------------------------
  const bayHeights = [groundLocalY + 0.6, groundLocalY + 6.5, groundLocalY + 12.2, -0.35];
  const halfAt = (localY: number) => {
    const t = (localY - groundLocalY) / TOWER_HEIGHT;
    return 3.75 * (1 - t) + 2.55 * t;
  };

  // Concrete piers reaching deep into terrain under each battered corner
  const footHalf = halfAt(bayHeights[0]);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const worldX = TOWER_POS.x + sx * footHalf;
      const worldZ = TOWER_POS.z + sz * footHalf;
      const terrainLocalY = getTerrainHeight(worldX, worldZ) - TOWER_DECK_Y;
      const pierHeight = (bayHeights[0] + 0.4) - (terrainLocalY - 3.5);
      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.15, pierHeight, 1.15), concreteMat);
      pier.position.set(sx * footHalf, (bayHeights[0] + 0.4) - pierHeight * 0.5, sz * footHalf);
      pier.receiveShadow = true;
      pier.castShadow = true;
      group.add(pier);
    }
  }

  // Main corner columns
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

  // Horizontal girts and diagonal X-bracing across all 3 structural bays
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
    }
  }

  // Support cantilever floor beams under the 8.8m x 8.8m catwalk deck
  for (const offset of [-3.9, -2.55, -1.25, 0, 1.25, 2.55, 3.9]) {
    const joist = new THREE.Mesh(new THREE.BoxGeometry(8.9, 0.32, 0.22), timberDark);
    joist.position.set(0, -0.34, offset);
    joist.castShadow = false;
    joist.receiveShadow = true;
    group.add(joist);
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pStart = new THREE.Vector3(sx * 2.72, -2.5, sz * 2.72);
      const pEnd = new THREE.Vector3(sx * 4.1, -0.32, sz * 4.1);
      addTimberBeam(group, pStart, pEnd, 0.18, 0.18, timberDark, false);
    }
  }

  // Exterior switchback wooden stair flights descending beneath the tower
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
      const sx = xBase + dirSign * t * 2.8;
      const sy = yStart + t * flightH;
      const tread = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 1.1), timberMid);
      tread.position.set(sx, sy, zFlight);
      group.add(tread);
    }
    const landing = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.18, 1.4), timberDark);
    landing.position.set(xBase + dirSign * 3.1, yEnd, zFlight);
    group.add(landing);
  }

  // ---------------------------------------------------------------------------
  // 2. Square Catwalk Deck & Perimeter Railings (local y = 0.0)
  // ---------------------------------------------------------------------------
  const catwalkDeck = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.24, 8.8), deckMat);
  catwalkDeck.position.set(0, -0.12, 0);
  catwalkDeck.receiveShadow = true;
  catwalkDeck.castShadow = true;
  group.add(catwalkDeck);

  // Clean fascia skirt framing catwalk edge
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

  // Railing posts around perimeter at ±4.28m
  const railSpan = 4.28;
  const postPositions = [-4.28, -2.14, 0, 2.14, 4.28];
  const postGeo = new THREE.BoxGeometry(0.13, 1.14, 0.13);
  for (const px of postPositions) {
    for (const pz of [-railSpan, railSpan]) {
      const post = new THREE.Mesh(postGeo, timberDark);
      post.position.set(px, 0.57, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      group.add(post);
    }
  }
  for (const pz of [-2.14, 0, 2.14]) {
    for (const px of [-railSpan, railSpan]) {
      const post = new THREE.Mesh(postGeo, timberDark);
      post.position.set(px, 0.57, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      group.add(post);
    }
  }

  // Top cap rail + two horizontal mid rails + toe-kick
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

  // ---------------------------------------------------------------------------
  // 3. Lookout Cabin Interior Floor, Knee Walls, Windows, Mullions, Open Door
  // ---------------------------------------------------------------------------
  // Slightly lifted interior plank rug/floor seamless over catwalk (avoid z-fighting with +0.012m)
  const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(4.92, 0.04, 4.92), cabinFloorMat);
  cabinFloor.position.set(0, 0.01, 0);
  cabinFloor.receiveShadow = true;
  group.add(cabinFloor);

  // Build helper for exterior/interior knee wall panels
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

    // Subtle interior warm painted wainscot backing (thin offset inset)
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

    // Crisp cream windowsill cap
    const sill = new THREE.Mesh(
      new THREE.BoxGeometry(isZWall ? lenX + 0.04 : wallThick + 0.09, 0.06, isZWall ? wallThick + 0.09 : lenZ + 0.04),
      trimCreamMat,
    );
    sill.position.set(x, kneeH + 0.01, z);
    sill.receiveShadow = true;
    group.add(sill);
  };

  // North, West, East full knee walls
  addKneeSegment(0, -wallHalf, 5.1, wallThick);
  addKneeSegment(-wallHalf, 0, wallThick, 4.94);
  addKneeSegment(wallHalf, 0, wallThick, 4.94);

  // South knee wall split cleanly around doorway gap x in [-0.62, +0.62]
  const sideLen = 2.55 - 0.62; // 1.93m each side
  addKneeSegment(-(0.62 + sideLen * 0.5), wallHalf, sideLen, wallThick);
  addKneeSegment(0.62 + sideLen * 0.5, wallHalf, sideLen, wallThick);

  // Continuous upper header band above windows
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

  // Sturdy corner posts
  for (const sx of [-wallHalf, wallHalf]) {
    for (const sz of [-wallHalf, wallHalf]) {
      const cp = new THREE.Mesh(new THREE.BoxGeometry(0.22, headerTop, 0.22), timberDark);
      cp.position.set(sx, headerTop * 0.5, sz);
      cp.castShadow = true;
      cp.receiveShadow = true;
      group.add(cp);
    }
  }

  // Slender window mullions — wide unobstructed center pane on North window framing the lake & cabin
  const mullionH = headerBottom - kneeH;
  const mullionGeo = new THREE.BoxGeometry(0.08, mullionH, 0.14);
  const mullionZGeo = new THREE.BoxGeometry(0.14, mullionH, 0.08);
  for (const mx of [-1.28, 1.28]) {
    const mn = new THREE.Mesh(mullionGeo, trimCreamMat);
    mn.position.set(mx, kneeH + mullionH * 0.5, -wallHalf);
    mn.castShadow = true;
    group.add(mn);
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
  // Thin horizontal transom bar near top of windows (above eye height so sightlines stay totally clear!)
  const transomY = 2.18;
  for (const sz of [-wallHalf]) {
    const tr = new THREE.Mesh(new THREE.BoxGeometry(4.92, 0.045, 0.09), trimCreamMat);
    tr.position.set(0, transomY, sz);
    group.add(tr);
  }
  for (const sx of [-wallHalf, wallHalf]) {
    const tr = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.045, 4.92), trimCreamMat);
    tr.position.set(sx, transomY, 0);
    group.add(tr);
  }

  // Door frame jambs & lintel on South wall + South window mullions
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

  // Subtle lightly-tinted glass panes around cabin (never obscures view)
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

  // Open weathered red lookout door swung outward on the East hinge of the South doorway
  const doorPivot = new THREE.Group();
  doorPivot.position.set(0.62, 0.04, wallHalf + 0.06);
  doorPivot.rotation.y = Math.PI * 0.62; // Swung nicely open outward so path is 100% clear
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
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshStandardMaterial({ color: 0xc9a659, metalness: 0.75, roughness: 0.3 }));
  knob.position.set(-1.02, 1.0, 0.06);
  doorPivot.add(knob);
  group.add(doorPivot);

  // ---------------------------------------------------------------------------
  // 4. Roof Overhang, Ceiling, Rafters, Chimney & Spinning Anemometer
  // ---------------------------------------------------------------------------
  // Pyramid roof sized to extend ~1.2m overhang over cabin walls while keeping high sightlines
  const roofRadius = 5.45; // Square diagonal radius for 7.7m x 7.7m eave footprint (±3.85m)
  const roofGeo = new THREE.ConeGeometry(roofRadius, 2.05, 4);
  roofGeo.rotateY(Math.PI / 4);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.set(0, 3.82, 0);
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);

  // Interior flat wood soffit/ceiling under the roof so looking up feels warm & finished
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(7.65, 0.14, 7.65), timberDark);
  ceiling.position.set(0, 2.86, 0);
  ceiling.receiveShadow = true;
  group.add(ceiling);

  // Trim fascia ring around eaves
  const eaveHalf = 3.86;
  for (const s of [-eaveHalf, eaveHalf]) {
    const fx = new THREE.Mesh(new THREE.BoxGeometry(eaveHalf * 2 + 0.18, 0.16, 0.14), trimCreamMat);
    fx.position.set(0, 2.84, s);
    group.add(fx);
    const fz = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, eaveHalf * 2 + 0.18), trimCreamMat);
    fz.position.set(s, 2.84, 0);
    group.add(fz);
  }

  // Exposed diagonal eaves rafters visible from catwalk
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

  // Small metal stovepipe chimney on the SW roof corner
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.65, 10), steelMat);
  pipe.position.set(-1.65, 4.15, 1.45);
  group.add(pipe);
  const pipeCap = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.18, 10), steelMat);
  pipeCap.position.set(-1.65, 5.05, 1.45);
  group.add(pipeCap);

  // Rooftop weather station spire & rotating anemometer cups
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

  // Exterior physical searchlight housing mounted on the North-West eave corner
  const searchlightMountLocal = new THREE.Vector3(0, 2.74, 0);
  const pendantRod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.36, 6), steelMat);
  pendantRod.position.set(0, 2.66, -0.35);
  group.add(pendantRod);
  const pendantShade = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.16, 12, 1, true), steelMat);
  pendantShade.position.set(0, 2.48, -0.35);
  group.add(pendantShade);
  const pendantBulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffe4ad }),
  );
  pendantBulb.position.set(0, 2.44, -0.35);
  group.add(pendantBulb);

  // ---------------------------------------------------------------------------
  // 5. Cozy Cabin Interior Props (Wooden desk under North window, crate in SW)
  // ---------------------------------------------------------------------------
  const deskGroup = new THREE.Group();
  deskGroup.position.set(0, 0, -1.96);

  const deskTopMat = new THREE.MeshStandardMaterial({ color: 0x865b38, roughness: 0.72, metalness: 0.04 });
  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.07, 0.78), deskTopMat);
  deskTop.position.set(0, 0.78, 0);
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  deskGroup.add(deskTop);

  // Desk drawer apron + 4 sturdy legs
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
    // Contour rings & subtle lake silhouette
    mctx.strokeStyle = '#9b8362';
    mctx.lineWidth = 1.5;
    for (let i = 1; i <= 5; i++) {
      mctx.beginPath();
      mctx.ellipse(128, 96, i * 22, i * 15, 0.15, 0, Math.PI * 2);
      mctx.stroke();
    }
    mctx.fillStyle = '#7398a6';
    mctx.beginPath();
    mctx.ellipse(128, 66, 36, 18, 0, 0, Math.PI * 2);
    mctx.fill();
    mctx.strokeStyle = '#4a3d2f';
    mctx.lineWidth = 2;
    mctx.strokeRect(10, 10, 236, 172);
    // Grid lines (A1-D4)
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
  mapSheet.position.set(-0.08, 0.818, 0.04);
  deskGroup.add(mapSheet);

  // Vintage Forest Service VHF radio transceiver on right side of desk
  const radioBodyMat = new THREE.MeshStandardMaterial({ color: 0x5c685f, roughness: 0.65, metalness: 0.22 });
  const radioBox = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.24), radioBodyMat);
  radioBox.position.set(0.76, 0.895, -0.14);
  radioBox.rotation.y = -0.18;
  deskGroup.add(radioBox);
  const radioFace = new THREE.Mesh(
    new THREE.BoxGeometry(0.31, 0.10, 0.016),
    new THREE.MeshStandardMaterial({ color: 0x2c332f, roughness: 0.55, metalness: 0.15 }),
  );
  radioFace.position.set(0.738, 0.895, -0.02);
  radioFace.rotation.y = -0.18;
  deskGroup.add(radioFace);
  const radioDial = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.026, 12),
    trimCreamMat,
  );
  radioDial.rotation.x = Math.PI / 2;
  radioDial.rotation.z = 0.18;
  radioDial.position.set(0.835, 0.895, -0.026);
  deskGroup.add(radioDial);
  const radioAnt = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.34, 6), steelMat);
  radioAnt.position.set(0.89, 1.13, -0.16);
  deskGroup.add(radioAnt);
  const radioLed = new THREE.Mesh(
    new THREE.SphereGeometry(0.014, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x4ef080 }),
  );
  radioLed.position.set(0.64, 0.905, 0.002);
  deskGroup.add(radioLed);

  // Enamel coffee mug + red thermos on left side of desk
  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.04, 0.095, 12),
    new THREE.MeshStandardMaterial({ color: 0xeae5da, roughness: 0.35 }),
  );
  mug.position.set(-0.62, 0.862, 0.08);
  deskGroup.add(mug);

  const thermos = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, 0.26, 12),
    new THREE.MeshStandardMaterial({ color: 0xb13d2e, roughness: 0.42, metalness: 0.25 }),
  );
  thermos.position.set(-0.82, 0.945, -0.12);
  deskGroup.add(thermos);

  const thermosCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.053, 0.055, 12),
    steelMat,
  );
  thermosCap.position.set(-0.82, 1.09, -0.12);
  deskGroup.add(thermosCap);

  // Small brass/green banker desk lamp on far left corner
  const lampBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.09, 0.03, 12),
    new THREE.MeshStandardMaterial({ color: 0xb58e49, metalness: 0.72, roughness: 0.3 }),
  );
  lampBase.position.set(-0.95, 0.83, -0.2);
  deskGroup.add(lampBase);
  const lampStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.26, 8),
    new THREE.MeshStandardMaterial({ color: 0xb58e49, metalness: 0.72, roughness: 0.3 }),
  );
  lampStem.position.set(-0.95, 0.96, -0.2);
  deskGroup.add(lampStem);
  const lampShade = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.08, 12),
    new THREE.MeshStandardMaterial({ color: 0x2f6b47, roughness: 0.32, metalness: 0.15 }),
  );
  lampShade.position.set(-0.92, 1.09, -0.16);
  deskGroup.add(lampShade);

  group.add(deskGroup);

  // SW corner wooden supply crate
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.62, 0.84), timberMid);
  crate.position.set(-1.93, 0.34, 1.93);
  crate.castShadow = true;
  crate.receiveShadow = true;
  group.add(crate);
  const crateLid = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 0.9), timberDark);
  crateLid.position.set(-1.93, 0.66, 1.93);
  group.add(crateLid);

  // Tiny note: ensure TOWER_GROUND_Y constant is referenced neatly
  void TOWER_GROUND_Y;

  return {
    group,
    deckY: TOWER_DECK_Y,
    searchlightMountLocal,
    update(elapsedTime: number) {
      anemometer.rotation.y = elapsedTime * 2.1;
    },
    dispose() {
      deckPlankTex.dispose();
      cabinFloorTex.dispose();
      sidingTex.dispose();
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
