import * as THREE from 'three';
import { createTriplanarRockMaterial } from '../shaders/triplanarRockShader';
import type { ShelterBox, SpatialColliderGrid } from './colliders';
import { LANDMARKS, WATER_LEVEL } from './constants';
import { mergeStaticChildrenInGroup } from './geoBatch';
import type { ProceduralTextureLibrary } from './proceduralTextures';
import { getRoadPoints, getTerrainHeight, sampleFootprint } from './terrain';

export type BeaconMode = 'normal' | 'fault' | 'sos';

export interface LandmarksBundle {
  group: THREE.Group;
  roofShelters: ShelterBox[];
  update: (elapsedTime: number, beaconScale?: number) => void;
  setCabinVisible: (visible: boolean) => void;
  setCabinWindowRed: (red: boolean) => void;
  setBeaconMode: (mode: BeaconMode) => void;
  dispose: () => void;
}

interface CabinResult {
  group: THREE.Group;
  structureGroup: THREE.Group;
  windowGlowMat: THREE.MeshStandardMaterial;
  cabinHaloMat: THREE.MeshBasicMaterial;
  haloTex: THREE.CanvasTexture;
}

function createNorthShoreCabin(textures: ProceduralTextureLibrary): CabinResult {
  const cabin = new THREE.Group();
  cabin.name = 'LandmarkNorthShoreCabin';

  // Separate group for cabin walls/roof/chimney/porch so missing_cabin leaves dock & foundation eerily intact
  const structureGroup = new THREE.Group();
  structureGroup.name = 'NorthCabinStructure';
  cabin.add(structureGroup);

  const baseX = LANDMARKS.cabin.x;
  const baseZ = LANDMARKS.cabin.z;
  const groundY = getTerrainHeight(baseX, baseZ);
  cabin.position.set(baseX, groundY, baseZ);

  const woodWallMat = new THREE.MeshStandardMaterial({
    map: textures.sidingWood.map,
    roughnessMap: textures.sidingWood.roughnessMap,
    normalMap: textures.sidingWood.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 1.0,
    metalness: 0.02,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xcab08d,
    roughnessMap: textures.sidingWood.roughnessMap,
    roughness: 0.85,
    metalness: 0.02,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    map: textures.shingleRoof.map,
    roughnessMap: textures.shingleRoof.roughnessMap,
    normalMap: textures.shingleRoof.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 1.0,
    metalness: 0.05,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.foundationContactMap,
    roughnessMap: textures.weatheredConcrete.roughnessMap,
    normalMap: textures.weatheredConcrete.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.95,
    metalness: 0.02,
  });
  const dockMat = new THREE.MeshStandardMaterial({
    map: textures.deckWood.map,
    roughnessMap: textures.deckWood.roughnessMap,
    normalMap: textures.deckWood.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 1.0,
    metalness: 0.02,
  });
  const pilingMat = new THREE.MeshStandardMaterial({
    map: textures.pilingWetMap,
    roughness: 0.62,
    metalness: 0.02,
  });
  const windowGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffd185,
    emissive: 0xffa63d,
    emissiveIntensity: 1.32,
    roughness: 0.25,
  });

  // Soft additive atmospheric window halo just outside the cabin porch (warms lake mist at night!)
  const haloCanvas = document.createElement('canvas');
  haloCanvas.width = 128;
  haloCanvas.height = 64;
  const hctx = haloCanvas.getContext('2d');
  if (hctx) {
    const g = hctx.createRadialGradient(64, 32, 4, 64, 32, 60);
    g.addColorStop(0, 'rgba(255, 195, 115, 0.55)');
    g.addColorStop(0.45, 'rgba(255, 155, 72, 0.22)');
    g.addColorStop(1, 'rgba(255, 120, 40, 0.0)');
    hctx.fillStyle = g;
    hctx.fillRect(0, 0, 128, 64);
  }
  const haloTex = new THREE.CanvasTexture(haloCanvas);
  haloTex.colorSpace = THREE.SRGBColorSpace;
  const cabinHaloMat = new THREE.MeshBasicMaterial({
    map: haloTex,
    color: 0xffbc6e,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const cabinWindowHalo = new THREE.Mesh(new THREE.PlaneGeometry(18.0, 9.5), cabinHaloMat);
  cabinWindowHalo.position.set(0, 2.8, 6.2);
  structureGroup.add(cabinWindowHalo);

  // Ground-contact weathered stone foundation buried safely past minY - 0.9m (zero floating downhill corner!)
  const cabinFp = sampleFootprint(baseX, baseZ, 5.8, 5.0);
  const fBot = cabinFp.minY - groundY - 0.95;
  const fTop = 0.68;
  const fH = fTop - fBot;
  const foundation = new THREE.Mesh(new THREE.BoxGeometry(10.6, fH, 8.6), stoneMat);
  foundation.position.set(0, fBot + fH * 0.5, -0.2);
  foundation.receiveShadow = true;
  foundation.castShadow = true;
  cabin.add(foundation);

  // Main cabin body facing South toward the lookout tower
  const body = new THREE.Mesh(new THREE.BoxGeometry(10.0, 4.1, 7.2), woodWallMat);
  body.position.set(0, 2.65, -0.4);
  body.castShadow = true;
  body.receiveShadow = true;
  structureGroup.add(body);

  for (const sx of [-5.0, 5.0]) {
    for (const sz of [-4.0, 3.2]) {
      const corner = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.2, 0.45), trimMat);
      corner.position.set(sx, 2.65, sz);
      structureGroup.add(corner);
    }
  }

  const slopeLen = 6.2;
  const pitch = 0.46;
  const roofWidth = 11.8;

  const leftSlope = new THREE.Mesh(new THREE.BoxGeometry(roofWidth, 0.34, slopeLen), roofMat);
  leftSlope.position.set(0, 5.95, -2.6);
  leftSlope.rotation.x = -pitch;
  leftSlope.castShadow = true;
  structureGroup.add(leftSlope);

  const rightSlope = new THREE.Mesh(new THREE.BoxGeometry(roofWidth, 0.34, slopeLen), roofMat);
  rightSlope.position.set(0, 5.95, 1.8);
  rightSlope.rotation.x = pitch;
  rightSlope.castShadow = true;
  structureGroup.add(rightSlope);

  const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(roofWidth + 0.2, 0.36, 0.46), trimMat);
  ridgeBeam.position.set(0, 7.28, -0.4);
  structureGroup.add(ridgeBeam);

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-3.6, 0);
  gableShape.lineTo(3.6, 0);
  gableShape.lineTo(0, 2.62);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 9.95, bevelEnabled: false });
  gableGeo.rotateY(Math.PI / 2);
  const gableMesh = new THREE.Mesh(gableGeo, woodWallMat);
  gableMesh.position.set(-4.975, 4.7, -0.4);
  structureGroup.add(gableMesh);

  // Front porch facing South (+Z)
  const porchDeck = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.4, 2.8), dockMat);
  porchDeck.position.set(0, 0.65, 4.4);
  structureGroup.add(porchDeck);

  for (const px of [-4.9, -1.7, 1.7, 4.9]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.26, 3.6, 0.26), trimMat);
    post.position.set(px, 2.6, 5.55);
    structureGroup.add(post);
  }
  for (const rx of [-3.3, 3.3]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 0.18), trimMat);
    rail.position.set(rx, 1.65, 5.55);
    structureGroup.add(rail);
  }

  const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.24, 3.2), roofMat);
  porchRoof.position.set(0, 4.35, 4.45);
  porchRoof.rotation.x = 0.2;
  structureGroup.add(porchRoof);

  // Recessed door, framed windows with shutters & sills, and porch steps
  const doorRecess = new THREE.Mesh(
    new THREE.BoxGeometry(1.56, 2.58, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x161210, roughness: 1.0 }),
  );
  doorRecess.position.set(0, 2.02, 3.21);
  structureGroup.add(doorRecess);
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(1.36, 2.42, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x42291b, roughness: 0.9 }),
  );
  door.position.set(0, 2.0, 3.24);
  structureGroup.add(door);

  const shutterMat = new THREE.MeshStandardMaterial({ color: 0x2f4338, roughness: 0.85 });
  for (const wx of [-3.0, 3.0]) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.55, 0.18), trimMat);
    frame.position.set(wx, 2.75, 3.22);
    structureGroup.add(frame);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.82, 1.24, 0.2), windowGlowMat);
    glass.position.set(wx, 2.75, 3.24);
    structureGroup.add(glass);

    const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.28, 0.23), trimMat);
    mullionV.position.set(wx, 2.75, 3.24);
    structureGroup.add(mullionV);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.14, 0.34), trimMat);
    sill.position.set(wx, 1.98, 3.30);
    structureGroup.add(sill);

    for (const shSide of [-1, 1]) {
      const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.52, 0.08), shutterMat);
      shutter.position.set(wx + shSide * 1.26, 2.75, 3.24);
      structureGroup.add(shutter);
    }
  }

  // Wooden front porch steps leading down toward dock
  for (let st = 0; st < 2; st++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.26, 0.55), dockMat);
    step.position.set(0, 0.42 - st * 0.28, 6.0 + st * 0.52);
    step.receiveShadow = true;
    structureGroup.add(step);
  }

  for (const sx of [-5.03, 5.03]) {
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.18, 1.5), windowGlowMat);
    glass.position.set(sx, 2.75, -0.4);
    structureGroup.add(glass);
  }

  // Stone chimney
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(1.3, 6.2, 1.3), stoneMat);
  chimney.position.set(3.4, 5.6, -1.6);
  structureGroup.add(chimney);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.28, 1.65), trimMat);
  cap.position.set(3.4, 8.82, -1.6);
  structureGroup.add(cap);

  // Small stacked firewood pile tucked cleanly beside porch
  const firewood = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 0.75), woodWallMat);
  firewood.position.set(-4.1, 0.45, 3.8);
  structureGroup.add(firewood);

  // Wooden lakeside dock extending South (+Z) into the lake (remains when cabin vanishes!)
  const dockStartLocalZ = 14.0;
  const dockLength = 42.0;
  const dockEndLocalZ = dockStartLocalZ + dockLength;
  const dockSurfaceLocalY = WATER_LEVEL - groundY + 0.65;

  const dockDeck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.28, dockLength), dockMat);
  dockDeck.position.set(0, dockSurfaceLocalY, dockStartLocalZ + dockLength * 0.5);
  cabin.add(dockDeck);

  const dockEnd = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.3, 6.2), dockMat);
  dockEnd.position.set(0, dockSurfaceLocalY, dockEndLocalZ);
  cabin.add(dockEnd);

  const rampStartY = 0.65;
  const rampLen = Math.hypot(dockStartLocalZ - 5.6, rampStartY - dockSurfaceLocalY);
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.24, rampLen), dockMat);
  ramp.position.set(0, (rampStartY + dockSurfaceLocalY) * 0.5, (5.6 + dockStartLocalZ) * 0.5);
  ramp.rotation.x = Math.atan2(rampStartY - dockSurfaceLocalY, dockStartLocalZ - 5.6);
  cabin.add(ramp);

  // Pilings with damp waterline gradient map driven deep into the lakebed
  const pilingGeo = new THREE.CylinderGeometry(0.2, 0.24, 9.0, 8);
  for (let lz = dockStartLocalZ + 2; lz <= dockEndLocalZ + 2; lz += 7.5) {
    for (const lx of [-1.4, 1.4]) {
      const piling = new THREE.Mesh(pilingGeo, pilingMat);
      piling.position.set(lx, dockSurfaceLocalY - 3.6, lz);
      cabin.add(piling);
    }
  }
  for (const lx of [-3.0, 3.0]) {
    const piling = new THREE.Mesh(pilingGeo, pilingMat);
    piling.position.set(lx, dockSurfaceLocalY - 3.3, dockEndLocalZ + 2.4);
    cabin.add(piling);
  }

  return { group: cabin, structureGroup, windowGlowMat, cabinHaloMat, haloTex };
}

interface RadioTowerResult {
  group: THREE.Group;
  beaconMats: THREE.MeshBasicMaterial[];
  beaconHalos: THREE.Mesh[];
  beaconLight: THREE.PointLight;
}

function createEastRidgeRadioTower(textures: ProceduralTextureLibrary): RadioTowerResult {
  const group = new THREE.Group();
  group.name = 'LandmarkEastRadioTower';

  const baseX = LANDMARKS.radioTower.x;
  const baseZ = LANDMARKS.radioTower.z;
  const groundY = getTerrainHeight(baseX, baseZ);
  group.position.set(baseX, groundY, baseZ);

  const redMat = new THREE.MeshStandardMaterial({ color: 0xc23c2c, roughness: 0.55, metalness: 0.34 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xe6e2dc, roughness: 0.56, metalness: 0.26 });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x565a5e,
    roughnessMap: textures.galvanizedMetal.roughnessMap,
    roughness: 0.62,
    metalness: 0.54,
  });
  const shedMat = new THREE.MeshStandardMaterial({
    map: textures.galvanizedMetal.map,
    roughnessMap: textures.galvanizedMetal.roughnessMap,
    normalMap: textures.galvanizedMetal.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 1.0,
    metalness: 0.28,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.weatheredConcrete.map,
    roughnessMap: textures.weatheredConcrete.roughnessMap,
    normalMap: textures.weatheredConcrete.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 1.0,
    metalness: 0.04,
  });

  // Ground-weathered concrete footing slab buried safely past minY - 0.95m
  const radioFp = sampleFootprint(baseX, baseZ, 8.8, 8.8);
  const rPadBot = radioFp.minY - groundY - 0.95;
  const rPadTop = 0.4;
  const rPadH = rPadTop - rPadBot;
  const pad = new THREE.Mesh(new THREE.BoxGeometry(16, rPadH, 16), concreteMat);
  pad.position.set(0, rPadBot + rPadH * 0.5, 0);
  pad.receiveShadow = true;
  group.add(pad);

  // Subtle dirt/moss contact apron at pad base
  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(17.2, 0.35, 17.2),
    new THREE.MeshStandardMaterial({ color: 0x453e34, roughness: 0.96 }),
  );
  apron.position.set(0, 0.12, 0);
  group.add(apron);

  // Detailed gabled galvanized steel equipment shed
  const shedGroup = new THREE.Group();
  shedGroup.position.set(-4.2, rPadTop, 4.5);
  const shed = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.6, 4.8), shedMat);
  shed.position.set(0, 1.8, 0);
  shed.castShadow = true;
  shed.receiveShadow = true;
  shedGroup.add(shed);

  for (const cx of [-3.4, 3.4]) {
    for (const cz of [-2.4, 2.4]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.64, 0.22), steelMat);
      trim.position.set(cx, 1.82, cz);
      shedGroup.add(trim);
    }
  }
  const sPitch = 0.34;
  const sSlopeLen = 3.45;
  for (const side of [-1, 1]) {
    const rPanel = new THREE.Mesh(new THREE.BoxGeometry(7.9, 0.22, sSlopeLen), steelMat);
    rPanel.position.set(0, 4.18, side * 1.48);
    rPanel.rotation.x = side * sPitch;
    rPanel.castShadow = true;
    shedGroup.add(rPanel);
  }
  const sRidge = new THREE.Mesh(new THREE.BoxGeometry(8.05, 0.24, 0.32), steelMat);
  sRidge.position.set(0, 4.78, 0);
  shedGroup.add(sRidge);

  const sDoorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.65, 2.55, 0.16), steelMat);
  sDoorFrame.position.set(-0.6, 1.28, 2.42);
  shedGroup.add(sDoorFrame);
  const sDoor = new THREE.Mesh(new THREE.BoxGeometry(1.38, 2.38, 0.18), new THREE.MeshStandardMaterial({ color: 0x3b454b, roughness: 0.72, metalness: 0.45 }));
  sDoor.position.set(-0.6, 1.20, 2.44);
  shedGroup.add(sDoor);
  const sVent = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.9, 0.16), steelMat);
  sVent.position.set(1.7, 2.2, 2.42);
  shedGroup.add(sVent);
  const sPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 5.2, 10), steelMat);
  sPipe.position.set(2.3, 2.6, -1.6);
  shedGroup.add(sPipe);
  const sStep = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.22, 0.85), concreteMat);
  sStep.position.set(-0.6, 0.08, 2.95);
  shedGroup.add(sStep);
  const sBulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.35, 0.75) }));
  sBulb.position.set(-0.6, 2.75, 2.62);
  shedGroup.add(sBulb);
  group.add(shedGroup);

  // 48m tall red-and-white tapered lattice mast
  const sections = 6;
  const secHeight = 8.0;
  const totalHeight = sections * secHeight;
  const getHalfWidth = (y: number) => 2.85 * (1 - y / (totalHeight * 1.18)) + 0.55;

  for (let s = 0; s < sections; s++) {
    const y0 = s * secHeight;
    const y1 = (s + 1) * secHeight;
    const hw0 = getHalfWidth(y0);
    const hw1 = getHalfWidth(y1);
    const mat = s % 2 === 0 ? whiteMat : redMat;

    const corners0 = [
      new THREE.Vector3(-hw0, y0, -hw0),
      new THREE.Vector3(hw0, y0, -hw0),
      new THREE.Vector3(hw0, y0, hw0),
      new THREE.Vector3(-hw0, y0, hw0),
    ];
    const corners1 = [
      new THREE.Vector3(-hw1, y1, -hw1),
      new THREE.Vector3(hw1, y1, -hw1),
      new THREE.Vector3(hw1, y1, hw1),
      new THREE.Vector3(-hw1, y1, hw1),
    ];

    for (let c = 0; c < 4; c++) {
      addBeam(group, corners0[c], corners1[c], 0.24, mat);
      addBeam(group, corners1[c], corners1[(c + 1) % 4], 0.16, mat);
      addBeam(group, corners0[c], corners1[(c + 1) % 4], 0.11, mat);
      addBeam(group, corners0[(c + 1) % 4], corners1[c], 0.11, mat);
    }
  }

  const plat = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.26, 3.4), steelMat);
  plat.position.set(0, totalHeight - 8, 0);
  group.add(plat);

  const dishGeo = new THREE.CylinderGeometry(1.15, 0.9, 0.55, 16);
  dishGeo.rotateZ(Math.PI / 2);
  const dish1 = new THREE.Mesh(dishGeo, whiteMat);
  dish1.position.set(-1.6, totalHeight - 10, 0.4);
  group.add(dish1);
  const dish2 = new THREE.Mesh(dishGeo, whiteMat);
  dish2.position.set(-1.45, totalHeight - 18, -0.6);
  dish2.scale.setScalar(0.8);
  group.add(dish2);

  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.18, 6.2, 8), redMat);
  spire.position.set(0, totalHeight + 3.1, 0);
  group.add(spire);

  // Guy wires & concrete ground anchor blocks
  const guyHeights = [20, 38];
  const anchorAngles = [0.4, 2.5, 4.6];
  const wireMat = new THREE.LineBasicMaterial({ color: 0x3b3d40, transparent: true, opacity: 0.58 });
  for (const ang of anchorAngles) {
    const ax = Math.cos(ang) * 28;
    const az = Math.sin(ang) * 28;
    const ay = getTerrainHeight(baseX + ax, baseZ + az) - groundY;
    const anchorBlock = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 1.8), concreteMat);
    anchorBlock.position.set(ax, ay - 0.1, az);
    group.add(anchorBlock);

    for (const gh of guyHeights) {
      const hw = getHalfWidth(gh);
      const top = new THREE.Vector3(Math.cos(ang) * hw, gh, Math.sin(ang) * hw);
      const anchor = new THREE.Vector3(ax, ay + 0.5, az);
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([top, anchor]), wireMat));
    }
  }

  // Blinking red aviation beacons
  const beaconMats: THREE.MeshBasicMaterial[] = [];
  const beaconHalos: THREE.Mesh[] = [];
  const beaconPositions = [
    new THREE.Vector3(0, totalHeight + 6.3, 0),
    new THREE.Vector3(1.5, 32, 1.5),
    new THREE.Vector3(-1.5, 32, -1.5),
  ];

  const bulbGeo = new THREE.SphereGeometry(0.55, 12, 10);
  const haloGeo = new THREE.SphereGeometry(1.75, 12, 10);

  for (let i = 0; i < beaconPositions.length; i++) {
    const bMat = new THREE.MeshBasicMaterial({ color: 0xff2b1c });
    const bulb = new THREE.Mesh(bulbGeo, bMat);
    bulb.position.copy(beaconPositions[i]);
    if (i > 0) bulb.scale.setScalar(0.68);
    group.add(bulb);
    beaconMats.push(bMat);

    const hMat = new THREE.MeshBasicMaterial({
      color: 0xff2d1c,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(haloGeo, hMat);
    halo.position.copy(beaconPositions[i]);
    if (i > 0) halo.scale.setScalar(0.65);
    group.add(halo);
    beaconHalos.push(halo);
  }

  const beaconLight = new THREE.PointLight(0xff2b1c, 16, 48, 1.5);
  beaconLight.position.set(0, totalHeight + 6.3, 0);
  group.add(beaconLight);

  return { group, beaconMats, beaconHalos, beaconLight };
}

function addBeam(
  parent: THREE.Object3D,
  start: THREE.Vector3,
  end: THREE.Vector3,
  thickness: number,
  material: THREE.Material,
): void {
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(thickness, len, thickness), material);
  mesh.position.copy(start).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(mesh);
}

/**
 * South logging road props ONLY — the road surface itself is now 100% seamlessly
 * splatted directly into the procedural PBR terrain shader (no raised ribbon seam!).
 */
function createSouthLoggingRoadDetails(textures: ProceduralTextureLibrary): THREE.Group {
  const group = new THREE.Group();
  group.name = 'LandmarkSouthLoggingRoad';

  const points = getRoadPoints();
  const postMat = new THREE.MeshStandardMaterial({
    map: textures.sidingWood.map,
    roughness: 0.94,
    metalness: 0.02,
  });
  const gateRedMat = new THREE.MeshStandardMaterial({ color: 0xb9422f, roughness: 0.72, metalness: 0.1 });
  const gateWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe3dfd6, roughness: 0.72, metalness: 0.05 });

  const gateIdx = 7;
  const gp = points[gateIdx];
  const gpNext = points[gateIdx + 1];
  const dir = new THREE.Vector2(gpNext.x - gp.x, gpNext.y - gp.y).normalize();
  const angle = Math.atan2(dir.x, dir.y);
  const gateY = getTerrainHeight(gp.x, gp.y);

  const gate = new THREE.Group();
  gate.position.set(gp.x, gateY, gp.y);
  gate.rotation.y = angle;

  for (const sx of [-4.6, 4.6]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.0, 0.42), postMat);
    post.position.set(sx, 0.95, 0);
    gate.add(post);
  }
  for (let i = 0; i < 8; i++) {
    const seg = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.28, 0.18),
      i % 2 === 0 ? gateRedMat : gateWhiteMat,
    );
    seg.position.set(-3.85 + i * 1.1, 1.4, 0);
    gate.add(seg);
  }
  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.9, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x3b4938, roughness: 0.85 }),
  );
  sign.position.set(5.6, 1.75, 0.05);
  gate.add(sign);
  group.add(gate);

  // Weathered timber guide posts with amber reflectors along the winding road shoulders
  const postGeo = new THREE.CylinderGeometry(0.11, 0.14, 1.8, 6);
  const reflectorGeo = new THREE.BoxGeometry(0.16, 0.28, 0.16);
  const reflectorMat = new THREE.MeshStandardMaterial({ color: 0xdca54b, roughness: 0.4, metalness: 0.2 });

  for (let i = 10; i < points.length - 4; i += 4) {
    const p = points[i];
    const pPrev = points[i - 1];
    const pNext = points[i + 1];
    const tx = pNext.x - pPrev.x;
    const tz = pNext.y - pPrev.y;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;

    const side = i % 8 === 0 ? 1 : -1;
    const px = p.x + nx * side * 5.6;
    const pz = p.y + nz * side * 5.6;
    const py = getTerrainHeight(px, pz);

    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(px, py + 0.55, pz);
    group.add(post);

    const refl = new THREE.Mesh(reflectorGeo, reflectorMat);
    refl.position.set(px, py + 1.25, pz);
    group.add(refl);
  }

  return group;
}

function buildFacetedRock(
  w: number,
  h: number,
  d: number,
  segsX: number,
  segsY: number,
  segsZ: number,
  seed: number,
  ruggedness: number,
  material: THREE.Material,
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d, segsX, segsY, segsZ);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const ny = (y / (h * 0.5)) * 0.5 + 0.5;
    const strata = Math.sin(y * 0.48 + seed) * 0.72 + Math.cos(z * 0.14 + y * 0.22 + seed * 1.7) * 0.58;
    const facet =
      Math.sin(x * 0.17 + z * 0.19 + seed * 2.3) * Math.cos(y * 0.25 - x * 0.11 + seed) * ruggedness;
    const edgeShift = Math.sin(z * 0.09 + seed * 0.7) * (w * 0.09);
    x += strata * (0.9 + ruggedness * 0.4) + facet + edgeShift * (0.4 + 0.6 * ny);
    y += Math.sin(x * 0.13 + z * 0.12 + seed * 1.3) * (ruggedness * 0.45);
    z += Math.cos(x * 0.14 + y * 0.21 + seed * 2.1) * (ruggedness * 0.68);

    pos.setXYZ(i, x, y, z);
  }
  const nonIndexed = geo.toNonIndexed();
  geo.dispose();
  nonIndexed.computeVertexNormals();
  const mesh = new THREE.Mesh(nonIndexed, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createWestCliffOverhang(textures: ProceduralTextureLibrary): THREE.Group {
  const group = new THREE.Group();
  group.name = 'LandmarkWestCliffOverhang';

  const baseX = LANDMARKS.cliffOverhang.x;
  const baseZ = LANDMARKS.cliffOverhang.z;
  const groundY = getTerrainHeight(baseX, baseZ);
  group.position.set(baseX, groundY, baseZ);

  // Seamless triplanar stratified granite rock PBR material (zero stretched vertical UVs!)
  const cliffMat = createTriplanarRockMaterial(textures.rockDetail, textures.groundMicro, {
    scale: 0.048,
    mossTop: true,
    undersideDarken: true,
  });

  const backWall = buildFacetedRock(46, 44, 96, 6, 8, 10, 1.4, 3.2, cliffMat);
  backWall.position.set(-20, 12, 0);
  group.add(backWall);

  const throat = buildFacetedRock(30, 22, 62, 5, 5, 8, 3.1, 2.4, cliffMat);
  throat.position.set(-4, 15, -2);
  throat.rotation.z = 0.16;
  group.add(throat);

  const cragSpecs = [
    { x: -10, y: 15, z: -38, w: 34, h: 36, d: 28, seed: 5.2, ry: 0.18, rz: -0.05 },
    { x: -2, y: 11, z: -48, w: 24, h: 24, d: 24, seed: 7.4, ry: -0.22, rz: 0.08 },
    { x: -8, y: 14, z: 37, w: 36, h: 34, d: 30, seed: 9.1, ry: -0.14, rz: -0.04 },
    { x: 2, y: 9, z: 48, w: 22, h: 22, d: 26, seed: 11.3, ry: 0.28, rz: 0.07 },
  ];
  for (const c of cragSpecs) {
    const crag = buildFacetedRock(c.w, c.h, c.d, 5, 6, 5, c.seed, 3.2, cliffMat);
    crag.position.set(c.x, c.y, c.z);
    crag.rotation.set(0, c.ry, c.rz);
    group.add(crag);
  }

  const lowerLedge = buildFacetedRock(52, 10, 68, 6, 3, 8, 13.7, 2.6, cliffMat);
  lowerLedge.position.set(10, 27.5, -1);
  lowerLedge.rotation.z = -0.07;
  group.add(lowerLedge);

  const mainBrow = buildFacetedRock(62, 11.5, 58, 7, 3, 7, 17.2, 2.9, cliffMat);
  mainBrow.position.set(19, 34.5, -2);
  mainBrow.rotation.set(0.02, 0.05, -0.06);
  group.add(mainBrow);

  const prow = buildFacetedRock(30, 8.8, 34, 5, 2, 5, 21.8, 2.2, cliffMat);
  prow.position.set(41, 36.8, -3);
  prow.rotation.set(0.03, 0.16, -0.09);
  group.add(prow);

  const crown = buildFacetedRock(58, 6.2, 56, 6, 2, 6, 26.5, 2.0, cliffMat);
  crown.position.set(8, 41.2, -1);
  group.add(crown);

  for (let i = -2; i <= 2; i++) {
    const rib = buildFacetedRock(12, 20 + Math.abs(i) * 2.5, 9.5, 3, 4, 3, 40 + i * 3.1, 1.8, cliffMat);
    rib.position.set(-2 + Math.abs(i) * 2.5, 16, i * 14.5);
    rib.rotation.y = i * 0.14;
    group.add(rib);
  }

  return group;
}

export function createLandmarks(
  textures: ProceduralTextureLibrary,
  colliderGrid?: SpatialColliderGrid,
): LandmarksBundle {
  const group = new THREE.Group();
  group.name = 'ValleyLandmarks';

  const cabin = createNorthShoreCabin(textures);
  const radio = createEastRidgeRadioTower(textures);
  const road = createSouthLoggingRoadDetails(textures);
  const cliff = createWestCliffOverhang(textures);

  mergeStaticChildrenInGroup(cabin.structureGroup);
  mergeStaticChildrenInGroup(radio.group, new Set([...radio.beaconHalos]));
  mergeStaticChildrenInGroup(road);
  mergeStaticChildrenInGroup(cliff);

  group.add(cabin.group, radio.group, road, cliff);

  // Register solid building & tower base colliders for walking & driving
  const cx = LANDMARKS.cabin.x;
  const cz = LANDMARKS.cabin.z;
  const cy = getTerrainHeight(cx, cz);
  colliderGrid?.addBox(cx - 5.3, cx + 5.3, cz - 4.2, cz + 5.7);

  const rx = LANDMARKS.radioTower.x;
  const rz = LANDMARKS.radioTower.z;
  const ry = getTerrainHeight(rx, rz);
  colliderGrid?.addBox(rx - 8.2, rx + 8.2, rz - 8.2, rz + 8.2);

  const roofShelters: ShelterBox[] = [
    { minX: cx - 5.9, maxX: cx + 5.9, minY: cy - 0.5, maxY: cy + 7.5, minZ: cz - 4.8, maxZ: cz + 6.2 },
    { minX: rx - 8.4, maxX: rx - 0.1, minY: ry - 0.5, maxY: ry + 5.5, minZ: rz + 1.4, maxZ: rz + 7.6 },
  ];

  let beaconMode: BeaconMode = 'normal';
  let cabinWindowRed = false;

  // Morse SOS pattern (... --- ...) in seconds: dot=0.18, dash=0.54, gap=0.18, letter=0.42
  const SOS_TIMELINE: Array<[number, number]> = [
    [0.0, 0.18], [0.36, 0.54], [0.72, 0.90], // S
    [1.32, 1.86], [2.04, 2.58], [2.76, 3.30], // O
    [3.72, 3.90], [4.08, 4.26], [4.44, 4.62], // S
  ];
  const SOS_PERIOD = 5.5;

  return {
    group,
    roofShelters,
    setCabinVisible(visible: boolean) {
      cabin.structureGroup.visible = visible;
    },
    setCabinWindowRed(red: boolean) {
      cabinWindowRed = red;
      if (red) {
        cabin.windowGlowMat.color.setHex(0xff291c);
        cabin.windowGlowMat.emissive.setHex(0xe8100a);
        cabin.windowGlowMat.emissiveIntensity = 2.6;
        cabin.cabinHaloMat.color.setHex(0xff2418);
        cabin.cabinHaloMat.opacity = 0.72;
      } else {
        cabin.windowGlowMat.color.setHex(0xffd185);
        cabin.windowGlowMat.emissive.setHex(0xffa63d);
        cabin.windowGlowMat.emissiveIntensity = 1.32;
        cabin.cabinHaloMat.color.setHex(0xffbc6e);
        cabin.cabinHaloMat.opacity = 0.48;
      }
    },
    setBeaconMode(mode: BeaconMode) {
      beaconMode = mode;
    },
    update(elapsedTime: number, beaconScale = 1.0) {
      let pulse = 0.08;
      if (beaconMode === 'sos') {
        const t = elapsedTime % SOS_PERIOD;
        let on = false;
        for (const [start, end] of SOS_TIMELINE) {
          if (t >= start && t <= end) {
            on = true;
            break;
          }
        }
        pulse = on ? 1.25 : 0.03;
      } else if (beaconMode === 'fault') {
        // Stuttering erratic orange-red beacon fault
        const stutter = Math.sin(elapsedTime * 23.0) * Math.sin(elapsedTime * 7.7);
        pulse = stutter > -0.25 ? 1.35 : 0.05;
      } else {
        const cycle = elapsedTime % 1.6;
        pulse =
          cycle < 0.28
            ? Math.sin((cycle / 0.28) * Math.PI)
            : cycle > 0.36 && cycle < 0.56
              ? 0.65 * Math.sin(((cycle - 0.36) / 0.2) * Math.PI)
              : 0.08;
      }

      const effectiveScale = beaconMode === 'normal' ? beaconScale : Math.max(1.5, beaconScale);
      for (const mat of radio.beaconMats) {
        // Drive beacon cleanly above HDR bloom threshold (~1.15) on active flashes!
        const hdr = 1.0 + pulse * 1.65;
        mat.color.setRGB(
          (0.32 + pulse * 0.68) * Math.max(1.0, effectiveScale * 0.85) * hdr,
          beaconMode === 'fault' ? (0.14 + pulse * 0.32) * hdr : (0.04 + pulse * 0.14) * hdr,
          (0.03 + pulse * 0.09) * hdr,
        );
      }
      for (const halo of radio.beaconHalos) {
        const hMat = halo.material as THREE.MeshBasicMaterial;
        hMat.opacity = Math.min(0.95, (0.08 + pulse * 0.68) * effectiveScale);
        const s = (0.8 + pulse * 0.78) * (0.9 + effectiveScale * 0.18);
        halo.scale.setScalar(halo === radio.beaconHalos[0] ? s : s * 0.65);
      }
      radio.beaconLight.intensity = (4 + pulse * 30) * effectiveScale;

      if (cabinWindowRed) {
        cabin.windowGlowMat.emissiveIntensity = 2.4 + Math.sin(elapsedTime * 2.4) * 0.45;
      }
    },
    dispose() {
      cabin.haloTex.dispose();
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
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
