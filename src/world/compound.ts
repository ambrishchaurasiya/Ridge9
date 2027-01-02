import * as THREE from 'three';
import { createProceduralFlameMaterial } from '../shaders/flameShader';
import { attachWetWoodShader } from '../shaders/wetWoodShader';
import { COMPOUND_LAYOUT, type ShelterBox, type SpatialColliderGrid } from './colliders';
import { mergeStaticChildrenInGroup } from './geoBatch';
import type { ProceduralTextureLibrary } from './proceduralTextures';
import { getTerrainHeight, sampleFootprint } from './terrain';
import type { ColliderBox } from './tower';

export interface CompoundBundle {
  group: THREE.Group;
  colliders: ColliderBox[];
  occluders: THREE.Object3D[];
  roofShelters: ShelterBox[];
  campfireWorldPos: THREE.Vector3;
  isCampfireLit: () => boolean;
  setCampfireLit: (lit: boolean) => void;
  toggleCampfire: () => boolean;
  update: (elapsedTime: number, rainIntensity: number, isNight: boolean) => void;
  dispose: () => void;
}

/**
 * Helper: gabled overhanging roof with fascia boards & rafters for authentic forestry buildings.
 */
function addGabledRoof(
  parent: THREE.Object3D,
  width: number,
  depth: number,
  eaveY: number,
  peakRise: number,
  overhang: number,
  roofMat: THREE.Material,
  trimMat: THREE.Material,
): void {
  const halfSpan = depth * 0.5 + overhang;
  const pitch = Math.atan2(peakRise, depth * 0.5);
  const slopeLen = Math.hypot(halfSpan, halfSpan * Math.tan(pitch));
  const fullW = width + overhang * 2;
  const midDrop = (halfSpan * 0.5) * Math.tan(pitch);
  const peakY = eaveY + peakRise;

  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(fullW, 0.14, slopeLen), roofMat);
    panel.position.set(0, peakY - midDrop + 0.06, side * (halfSpan * 0.5));
    panel.rotation.x = side * pitch;
    panel.castShadow = true;
    panel.receiveShadow = true;
    parent.add(panel);

    // Fascia board along eave
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(fullW + 0.04, 0.18, 0.07), trimMat);
    fascia.position.set(0, peakY - halfSpan * Math.tan(pitch) - 0.02, side * (halfSpan - 0.02));
    parent.add(fascia);

    // Exposed rafter tails beneath overhang
    const rCount = Math.max(3, Math.floor(fullW / 0.85));
    for (let r = 0; r <= rCount; r++) {
      const rx = -fullW * 0.45 + (r / rCount) * (fullW * 0.9);
      const rafter = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, slopeLen - 0.08), trimMat);
      rafter.position.set(rx, peakY - midDrop - 0.05, side * (halfSpan * 0.5));
      rafter.rotation.x = side * pitch;
      parent.add(rafter);
    }
  }

  // Ridge cap beam
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(fullW + 0.08, 0.16, 0.22), trimMat);
  ridge.position.set(0, peakY + 0.10, 0);
  parent.add(ridge);

  // Triangular gable end wall infill
  const gShape = new THREE.Shape();
  gShape.moveTo(-depth * 0.5, 0);
  gShape.lineTo(depth * 0.5, 0);
  gShape.lineTo(0, peakRise);
  gShape.closePath();
  const gGeo = new THREE.ExtrudeGeometry(gShape, { depth: width - 0.04, bevelEnabled: false });
  gGeo.rotateY(Math.PI / 2);
  const gable = new THREE.Mesh(gGeo, trimMat);
  gable.position.set(-width * 0.5 + 0.02, eaveY, 0);
  gable.castShadow = true;
  gable.receiveShadow = true;
  parent.add(gable);
}

/**
 * Rich Lookout Ground Compound with wider breathing room around Ridge 9:
 * - Architecturally detailed Generator / Fuel Shed (gabled metal roof, rafters, recessed door, vents, sconce)
 * - Architecturally detailed Outhouse / Tool Shed (pitched cedar roof, trim, crescent/framed door, vent pipe)
 * - Interactive stone campfire pit (deeply seated stones past minY - 0.8m!)
 * - Stacked firewood with slanted split logs, supply crate, trailhead signpost, overlook bench
 * - Note: Drivable Vintage Forestry 4x4 Jeep lives in src/world/vehicle.ts!
 */
export function createGroundCompound(
  textures: ProceduralTextureLibrary,
  colliderGrid?: SpatialColliderGrid,
): CompoundBundle {
  const group = new THREE.Group();
  group.name = 'Ridge9GroundCompound';

  const colliders: ColliderBox[] = [];
  const occluders: THREE.Object3D[] = [];
  const roofShelters: ShelterBox[] = [];

  const registerBox = (x: number, z: number, halfW: number, halfD: number) => {
    colliders.push({ minX: x - halfW, maxX: x + halfW, minZ: z - halfD, maxZ: z + halfD });
    colliderGrid?.addBox(x - halfW, x + halfW, z - halfD, z + halfD);
  };

  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.sidingWood.map,
    roughnessMap: textures.sidingWood.roughnessMap,
    normalMap: textures.sidingWood.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 1.0,
    metalness: 0.02,
  });
  const plankMat = new THREE.MeshStandardMaterial({
    map: textures.deckWood.map,
    roughnessMap: textures.deckWood.roughnessMap,
    normalMap: textures.deckWood.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 1.0,
    metalness: 0.02,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x5c422c,
    roughnessMap: textures.sidingWood.roughnessMap,
    roughness: 0.88,
    metalness: 0.02,
  });
  const shingleMat = new THREE.MeshStandardMaterial({
    map: textures.shingleRoof.map,
    roughnessMap: textures.shingleRoof.roughnessMap,
    normalMap: textures.shingleRoof.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 1.0,
    metalness: 0.05,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    map: textures.galvanizedMetal.map,
    roughnessMap: textures.galvanizedMetal.roughnessMap,
    normalMap: textures.galvanizedMetal.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.85,
    metalness: 0.36,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x33393d,
    roughness: 0.62,
    metalness: 0.56,
  });
  const darkInteriorMat = new THREE.MeshStandardMaterial({
    color: 0x161412,
    roughness: 1.0,
    metalness: 0.0,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.weatheredConcrete.map,
    roughnessMap: textures.weatheredConcrete.roughnessMap,
    normalMap: textures.weatheredConcrete.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.96,
    metalness: 0.02,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc29e52,
    roughness: 0.36,
    metalness: 0.82,
  });

  const wetWood = attachWetWoodShader([woodMat, plankMat, trimMat], 'ridge9-compound-wet-v2');

  // ---------------------------------------------------------------------------
  // 1. Detailed Generator / Fuel Shed (-19.5, -4.5)
  // ---------------------------------------------------------------------------
  const gs = COMPOUND_LAYOUT.generatorShed;
  const genFp = sampleFootprint(gs.x, gs.z, gs.halfW, gs.halfD, gs.rotY);
  const genGroup = new THREE.Group();
  genGroup.name = 'GeneratorShed';
  genGroup.position.set(gs.x, genFp.centerY, gs.z);
  genGroup.rotation.y = gs.rotY;

  // Deep concrete plinth extending past minY - 0.9m (zero floating downhill corner!)
  const genPadBottomLocal = genFp.minY - genFp.centerY - 0.95;
  const genPadTopLocal = 0.24;
  const genPadH = genPadTopLocal - genPadBottomLocal;
  const genPad = new THREE.Mesh(new THREE.BoxGeometry(5.6, genPadH, 4.4), stoneMat);
  genPad.position.y = genPadBottomLocal + genPadH * 0.5;
  genPad.receiveShadow = true;
  genPad.castShadow = true;
  genGroup.add(genPad);

  const genWalls = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.75, 3.6), metalMat);
  genWalls.position.y = genPadTopLocal + 1.375;
  genWalls.castShadow = true;
  genWalls.receiveShadow = true;
  genGroup.add(genWalls);
  occluders.push(genWalls);

  // Corner timber/steel trim boards
  for (const cx of [-2.3, 2.3]) {
    for (const cz of [-1.8, 1.8]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.8, 0.16), darkMetalMat);
      trim.position.set(cx, genPadTopLocal + 1.4, cz);
      genGroup.add(trim);
    }
  }

  // Gabled corrugated metal roof with overhang & exposed rafters
  addGabledRoof(genGroup, 4.6, 3.6, genPadTopLocal + 2.75, 0.85, 0.52, darkMetalMat, trimMat);

  // Recessed double steel door on East (+X) side facing tower
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.18, 1.56), darkMetalMat);
  doorFrame.position.set(2.31, genPadTopLocal + 1.09, 0);
  genGroup.add(doorFrame);
  const doorRecess = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.02, 1.38), darkInteriorMat);
  doorRecess.position.set(2.29, genPadTopLocal + 1.01, 0);
  genGroup.add(doorRecess);
  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.98, 1.32), new THREE.MeshStandardMaterial({ color: 0x4f5e53, roughness: 0.7, metalness: 0.4 }));
  doorPanel.position.set(2.33, genPadTopLocal + 0.99, 0);
  genGroup.add(doorPanel);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.06), brassMat);
  handle.position.set(2.39, genPadTopLocal + 1.0, 0.45);
  genGroup.add(handle);

  // Small framed concrete doorstep
  const genStep = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.16, 1.65), stoneMat);
  genStep.position.set(2.75, genPadTopLocal - 0.08, 0);
  genStep.receiveShadow = true;
  genGroup.add(genStep);

  // Framed louvered vent window on South (+Z) wall
  const ventFrame = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.72, 0.14), darkMetalMat);
  ventFrame.position.set(0, genPadTopLocal + 1.75, 1.81);
  genGroup.add(ventFrame);
  for (let lv = 0; lv < 4; lv++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.07, 0.12), trimMat);
    slat.position.set(0, genPadTopLocal + 1.52 + lv * 0.14, 1.84);
    slat.rotation.x = 0.42;
    genGroup.add(slat);
  }

  // Exterior exhaust pipe rising cleanly past roof overhang
  const exPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 4.1, 10), darkMetalMat);
  exPipe.position.set(-1.35, genPadTopLocal + 2.05, 1.35);
  exPipe.castShadow = true;
  genGroup.add(exPipe);
  const exCap = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.16, 10), darkMetalMat);
  exCap.position.set(-1.35, genPadTopLocal + 4.16, 1.35);
  genGroup.add(exCap);

  // Red fuel drums seated firmly on concrete pad
  const drumMat = new THREE.MeshStandardMaterial({ color: 0x8f3428, roughness: 0.62, metalness: 0.34 });
  for (const [dx, dz] of [[2.35, -1.45], [1.65, -2.18]]) {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 0.88, 12), drumMat);
    drum.position.set(dx, genPadTopLocal + 0.44, dz);
    drum.castShadow = true;
    drum.receiveShadow = true;
    genGroup.add(drum);
  }

  // Exterior warm sconce + pulsing green status LED above doorway
  const genLedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.85, 0.62) });
  const genLed = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), genLedMat);
  genLed.position.set(2.38, genPadTopLocal + 2.28, -0.58);
  genGroup.add(genLed);
  const sconceShade = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.14, 10), darkMetalMat);
  sconceShade.position.set(2.50, genPadTopLocal + 2.38, 0.0);
  genGroup.add(sconceShade);
  const genLight = new THREE.PointLight(0xffb86a, 2.2, 7.5, 2.1);
  genLight.position.set(2.62, genPadTopLocal + 2.18, 0.0);
  genGroup.add(genLight);

  group.add(genGroup);
  registerBox(gs.x, gs.z, 2.65, 2.15);
  roofShelters.push({
    minX: gs.x - 2.9,
    maxX: gs.x + 2.9,
    minY: genFp.centerY - 0.5,
    maxY: genFp.centerY + 4.1,
    minZ: gs.z - 2.5,
    maxZ: gs.z + 2.5,
  });

  // ---------------------------------------------------------------------------
  // 2. Interactive Stone Campfire Pit (deeply seated granite stones!)
  // ---------------------------------------------------------------------------
  const fc = COMPOUND_LAYOUT.campfire;
  const fireFp = sampleFootprint(fc.x, fc.z, fc.radius, fc.radius);
  const fireY = fireFp.centerY;
  const campfireWorldPos = new THREE.Vector3(fc.x, fireY + 0.6, fc.z);
  const fireGroup = new THREE.Group();
  fireGroup.name = 'CampfirePit';
  fireGroup.position.set(fc.x, fireY, fc.z);

  // Embedded crushed-ash/gravel pit base extending past minY - 0.85m
  const ashBaseBottom = fireFp.minY - fireY - 0.85;
  const ashTop = 0.08;
  const ashH = ashTop - ashBaseBottom;
  const ash = new THREE.Mesh(
    new THREE.CylinderGeometry(1.05, 1.25, ashH, 14),
    new THREE.MeshStandardMaterial({ color: 0x262220, roughness: 1.0 }),
  );
  ash.position.y = ashBaseBottom + ashH * 0.5;
  ash.receiveShadow = true;
  fireGroup.add(ash);

  // Ring of thick granite stones sunk firmly below terrain
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = 1.08 + (i % 2) * 0.08;
    const sx = Math.cos(a) * r;
    const sz = Math.sin(a) * r;
    const localGroundY = getTerrainHeight(fc.x + sx, fc.z + sz) - fireY;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32 + (i % 3) * 0.05, 0), stoneMat);
    rock.position.set(sx, localGroundY + 0.08, sz);
    rock.scale.set(1.15, 1.05, 1.0);
    rock.castShadow = true;
    rock.receiveShadow = true;
    fireGroup.add(rock);
  }

  // Crossed charred firewood logs
  const logMat = new THREE.MeshStandardMaterial({ color: 0x2b1e16, roughness: 0.98 });
  for (let i = 0; i < 4; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 1.15, 7), logMat);
    log.position.y = 0.22;
    log.rotation.z = Math.PI * 0.36;
    log.rotation.y = (i / 4) * Math.PI * 2;
    fireGroup.add(log);
  }

  const campFlameMat = createProceduralFlameMaterial();
  campFlameMat.uniforms.uIntensity.value = 0.92;
  const campFlameGroup = new THREE.Group();
  campFlameGroup.position.set(0, 0.24, 0);
  const flamePlaneGeo = new THREE.PlaneGeometry(0.95, 1.15);
  flamePlaneGeo.translate(0, 0.575, 0);
  for (let fi = 0; fi < 3; fi++) {
    const fp = new THREE.Mesh(flamePlaneGeo, campFlameMat);
    fp.rotation.y = (fi / 3) * Math.PI;
    campFlameGroup.add(fp);
  }
  // Smaller inner bright core flame
  const innerFlamePlaneGeo = new THREE.PlaneGeometry(0.56, 0.72);
  innerFlamePlaneGeo.translate(0, 0.36, 0);
  for (let fi = 0; fi < 2; fi++) {
    const fp = new THREE.Mesh(innerFlamePlaneGeo, campFlameMat);
    fp.rotation.y = (fi / 2) * Math.PI + 0.4;
    campFlameGroup.add(fp);
  }
  fireGroup.add(campFlameGroup);

  const fireLight = new THREE.PointLight(0xff8432, 6.2, 16, 2.0);
  fireLight.position.y = 0.98;
  fireGroup.add(fireLight);

  const fireSmoke: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const puff = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.35 + i * 0.12, 1),
      new THREE.MeshBasicMaterial({ color: 0x9aa0a6, transparent: true, opacity: 0.24, depthWrite: false }),
    );
    puff.position.set(0, 1.1 + i * 0.7, 0);
    fireGroup.add(puff);
    fireSmoke.push(puff);
  }

  // Rising drifting warm orange campfire embers (calibrated below harsh whiteout bloom)
  const emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.65, 0.62, 0.14) });
  const emberGeo = new THREE.OctahedronGeometry(0.036, 0);
  const fireEmbers: THREE.Mesh[] = [];
  for (let i = 0; i < 16; i++) {
    const e = new THREE.Mesh(emberGeo, emberMat);
    e.position.set((Math.sin(i * 4.3) * 0.35), 0.7 + (i % 5) * 0.45, Math.cos(i * 3.1) * 0.35);
    fireGroup.add(e);
    fireEmbers.push(e);
  }

  // Split-log bench beside campfire (embedded deep!)
  const benchLocalG = getTerrainHeight(fc.x + 0.2, fc.z + 2.45) - fireY;
  const campBench = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 0.42), plankMat);
  campBench.position.set(0.2, benchLocalG + 0.42, 2.45);
  campBench.castShadow = true;
  campBench.receiveShadow = true;
  fireGroup.add(campBench);
  for (const bx of [-0.72, 1.12]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 1.15, 8), logMat);
    leg.position.set(bx, benchLocalG - 0.18, 2.45);
    fireGroup.add(leg);
  }

  group.add(fireGroup);
  colliderGrid?.addCircle(fc.x, fc.z, 1.35);

  let fireLit = true;
  const setCampfireLit = (lit: boolean) => {
    fireLit = lit;
    campFlameGroup.visible = lit;
    fireLight.visible = lit;
    for (const p of fireSmoke) p.visible = lit;
    for (const e of fireEmbers) e.visible = lit;
  };
  setCampfireLit(true);

  // ---------------------------------------------------------------------------
  // 3. Detailed Outhouse / Tool Shed (20.5, 6.0)
  // ---------------------------------------------------------------------------
  const oh = COMPOUND_LAYOUT.outhouse;
  const ohFp = sampleFootprint(oh.x, oh.z, oh.halfW, oh.halfD, oh.rotY);
  const outhouse = new THREE.Group();
  outhouse.name = 'Outhouse';
  outhouse.position.set(oh.x, ohFp.centerY, oh.z);
  outhouse.rotation.y = oh.rotY;

  const ohPadBottom = ohFp.minY - ohFp.centerY - 0.85;
  const ohPadTop = 0.14;
  const ohPadH = ohPadTop - ohPadBottom;
  const ohBase = new THREE.Mesh(new THREE.BoxGeometry(2.0, ohPadH, 2.0), stoneMat);
  ohBase.position.y = ohPadBottom + ohPadH * 0.5;
  ohBase.receiveShadow = true;
  outhouse.add(ohBase);

  const ohBody = new THREE.Mesh(new THREE.BoxGeometry(1.65, 2.45, 1.65), woodMat);
  ohBody.position.y = ohPadTop + 1.225;
  ohBody.castShadow = true;
  ohBody.receiveShadow = true;
  outhouse.add(ohBody);
  occluders.push(ohBody);

  for (const cx of [-0.82, 0.82]) {
    for (const cz of [-0.82, 0.82]) {
      const ct = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.48, 0.11), trimMat);
      ct.position.set(cx, ohPadTop + 1.24, cz);
      outhouse.add(ct);
    }
  }

  addGabledRoof(outhouse, 1.65, 1.65, ohPadTop + 2.45, 0.62, 0.34, shingleMat, trimMat);

  // Recessed wooden door with dark backing + brass handle + wooden step (separated Z to prevent z-fighting!)
  const ohDoorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.94, 1.98, 0.08), trimMat);
  ohDoorFrame.position.set(0, ohPadTop + 0.99, 0.825);
  outhouse.add(ohDoorFrame);
  const ohDoor = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.84, 0.06), plankMat);
  ohDoor.position.set(0, ohPadTop + 0.92, 0.865);
  outhouse.add(ohDoor);
  const ohKnob = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), brassMat);
  ohKnob.position.set(0.26, ohPadTop + 0.92, 0.915);
  outhouse.add(ohKnob);
  const ohVent = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 3.25, 8), darkMetalMat);
  ohVent.position.set(-0.52, ohPadTop + 1.62, -0.52);
  outhouse.add(ohVent);
  const ohStep = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.18, 0.55), plankMat);
  ohStep.position.set(0, ohPadTop - 0.05, 1.12);
  outhouse.add(ohStep);

  group.add(outhouse);
  registerBox(oh.x, oh.z, 1.1, 1.1);
  roofShelters.push({
    minX: oh.x - 1.35,
    maxX: oh.x + 1.35,
    minY: ohFp.centerY - 0.5,
    maxY: ohFp.centerY + 3.4,
    minZ: oh.z - 1.35,
    maxZ: oh.z + 1.35,
  });

  // ---------------------------------------------------------------------------
  // 4. Stacked Split Firewood Rack & Supply Crate (buried past minY - 0.8m!)
  // ---------------------------------------------------------------------------
  const fw = COMPOUND_LAYOUT.woodpile;
  const fwFp = sampleFootprint(fw.x, fw.z, fw.halfW, fw.halfD);
  const fwGroup = new THREE.Group();
  fwGroup.position.set(fw.x, fwFp.centerY, fw.z);
  const fwBaseBot = fwFp.minY - fwFp.centerY - 0.8;
  for (const fx of [-1.25, 1.25]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.25 - fwBaseBot, 0.12), trimMat);
    post.position.set(fx, (1.25 + fwBaseBot) * 0.5, 0);
    post.castShadow = true;
    fwGroup.add(post);
  }
  // Stacked split logs row by row instead of a flat box
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 7; col++) {
      const lx = -1.05 + col * 0.35 + (row % 2) * 0.06;
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.82, 7), row % 2 === 0 ? woodMat : plankMat);
      log.rotation.x = Math.PI / 2;
      log.position.set(lx, 0.14 + row * 0.21, 0);
      log.castShadow = true;
      log.receiveShadow = true;
      fwGroup.add(log);
    }
  }
  group.add(fwGroup);
  registerBox(fw.x, fw.z, 1.4, 0.55);

  const cr = COMPOUND_LAYOUT.crate;
  const crFp = sampleFootprint(cr.x, cr.z, cr.halfW, cr.halfD);
  const crBot = crFp.minY - crFp.centerY - 0.8;
  const crateH = 0.95 - crBot;
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1.3, crateH, 1.3), plankMat);
  crate.position.set(cr.x, crFp.centerY + crBot + crateH * 0.5, cr.z);
  crate.castShadow = true;
  crate.receiveShadow = true;
  group.add(crate);
  registerBox(cr.x, cr.z, 0.72, 0.72);

  // ---------------------------------------------------------------------------
  // 5. Trailhead Signpost (buried deep past terrain!)
  // ---------------------------------------------------------------------------
  const sg = COMPOUND_LAYOUT.sign;
  const signY = getTerrainHeight(sg.x, sg.z);
  const signGroup = new THREE.Group();
  signGroup.position.set(sg.x, signY, sg.z);

  const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.1, 0.14), woodMat);
  post.position.y = 0.65;
  post.castShadow = true;
  signGroup.add(post);

  const signCanvas = document.createElement('canvas');
  signCanvas.width = 256;
  signCanvas.height = 96;
  const sctx = signCanvas.getContext('2d');
  if (sctx) {
    sctx.fillStyle = '#432d1c';
    sctx.fillRect(0, 0, 256, 96);
    sctx.strokeStyle = '#d8bc8a';
    sctx.lineWidth = 4;
    sctx.strokeRect(6, 6, 244, 84);
    sctx.fillStyle = '#f2e0be';
    sctx.font = 'bold 24px monospace';
    sctx.fillText('RIDGE 9 STATION', 18, 40);
    sctx.font = '16px monospace';
    sctx.fillText('ELEV 4,820 FT • LOOKOUT', 18, 68);
  }
  const signTex = new THREE.CanvasTexture(signCanvas);
  signTex.colorSpace = THREE.SRGBColorSpace;
  const signBoard = new THREE.Mesh(
    new THREE.BoxGeometry(1.55, 0.56, 0.08),
    new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.88 }),
  );
  signBoard.position.set(0, 1.92, 0.08);
  signBoard.castShadow = true;
  signGroup.add(signBoard);
  group.add(signGroup);
  colliderGrid?.addCircle(sg.x, sg.z, 0.28);

  // ---------------------------------------------------------------------------
  // 6. Scenic Overlook Bench facing North across Lake (-26.5, -18.5)
  // ---------------------------------------------------------------------------
  const bn = COMPOUND_LAYOUT.overlookBench;
  const bnFp = sampleFootprint(bn.x, bn.z, bn.halfW, bn.halfD, bn.rotY);
  const benchGroup = new THREE.Group();
  benchGroup.position.set(bn.x, bnFp.centerY, bn.z);
  benchGroup.rotation.y = bn.rotY;

  const benchSeat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.55), plankMat);
  benchSeat.position.y = 0.48;
  benchSeat.castShadow = true;
  benchSeat.receiveShadow = true;
  benchGroup.add(benchSeat);
  const benchBack = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.48, 0.09), plankMat);
  benchBack.position.set(0, 0.86, 0.24);
  benchBack.rotation.x = -0.15;
  benchGroup.add(benchBack);
  const bnBot = bnFp.minY - bnFp.centerY - 0.85;
  for (const bx of [-0.85, 0.85]) {
    const legH = 0.48 - bnBot;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, legH, 0.52), woodMat);
    leg.position.set(bx, bnBot + legH * 0.5, 0);
    leg.castShadow = true;
    benchGroup.add(leg);
  }
  group.add(benchGroup);
  registerBox(bn.x, bn.z, 1.15, 0.65);

  // Merge static same-material geometry across generator shed, outhouse, woodpile, campfire ring & bench!
  const compoundExclude = new Set<THREE.Object3D>([genLed, ...fireSmoke, ...fireEmbers]);
  mergeStaticChildrenInGroup(group, compoundExclude);
  occluders.length = 0;
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.castShadow && !(obj.material instanceof THREE.ShaderMaterial)) {
      occluders.push(obj);
    }
  });

  return {
    group,
    colliders,
    occluders,
    roofShelters,
    campfireWorldPos,
    isCampfireLit: () => fireLit,
    setCampfireLit,
    toggleCampfire() {
      setCampfireLit(!fireLit);
      return fireLit;
    },
    update(elapsedTime: number, rainIntensity: number, isNight: boolean) {
      wetWood.setWeather(rainIntensity, elapsedTime);

      const pulse = Math.sin(elapsedTime * 3.0) * 0.5 + 0.5;
      genLedMat.color.setRGB(0.2 + pulse * 0.25, 1.15 + pulse * 0.75, 0.45);
      genLight.intensity = isNight ? 2.6 + pulse * 0.5 : 0.6;

      if (fireLit) {
        const flick = 0.90 + Math.sin(elapsedTime * 11.5) * 0.08 + Math.cos(elapsedTime * 17.3) * 0.05;
        campFlameMat.uniforms.uTime.value = elapsedTime;
        campFlameMat.uniforms.uDraft.value = 0.25 + rainIntensity * 0.55;
        fireLight.intensity = (isNight ? 6.8 : 3.2) * flick;
        fireSmoke.forEach((p, i) => {
          const rise = (elapsedTime * 1.1 + i * 0.75) % 3.8;
          p.position.y = 0.95 + rise;
          p.position.x = Math.sin(elapsedTime * 1.4 + i * 1.3) * (0.14 + rise * 0.1);
          const sc = 0.65 + rise * 0.28;
          p.scale.setScalar(sc);
          (p.material as THREE.MeshBasicMaterial).opacity = Math.max(0.02, 0.26 * (1 - rise / 3.8));
        });
        fireEmbers.forEach((e, i) => {
          const rise = (elapsedTime * (1.2 + (i % 4) * 0.28) + i * 0.43) % 3.6;
          const swirl = elapsedTime * (1.8 + (i % 3) * 0.4) + i * 1.7;
          const rad = 0.14 + rise * 0.18;
          e.position.set(Math.sin(swirl) * rad, 0.55 + rise, Math.cos(swirl * 0.85) * rad);
          e.scale.setScalar(Math.max(0.25, 1.0 - rise / 3.8));
        });
      }
    },
    dispose() {
      signTex.dispose();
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
