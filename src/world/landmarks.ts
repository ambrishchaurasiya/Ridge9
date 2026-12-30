import * as THREE from 'three';
import { LANDMARKS, WATER_LEVEL } from './constants';
import { getRoadPoints, getTerrainHeight } from './terrain';

export interface LandmarksBundle {
  group: THREE.Group;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

function createNorthShoreCabin(): THREE.Group {
  const cabin = new THREE.Group();
  cabin.name = 'LandmarkNorthShoreCabin';

  const baseX = LANDMARKS.cabin.x;
  const baseZ = LANDMARKS.cabin.z;
  const groundY = getTerrainHeight(baseX, baseZ);
  cabin.position.set(baseX, groundY, baseZ);

  const woodWallMat = new THREE.MeshStandardMaterial({ color: 0x7c4f31, roughness: 0.9, metalness: 0.02 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xcab08d, roughness: 0.85, metalness: 0.02 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x453b36, roughness: 0.88, metalness: 0.06 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x766c63, roughness: 0.95, metalness: 0.02 });
  const dockMat = new THREE.MeshStandardMaterial({ color: 0x6e5139, roughness: 0.92, metalness: 0.02 });
  const windowGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffd185,
    emissive: 0xffa63d,
    emissiveIntensity: 0.95,
    roughness: 0.25,
  });

  // Solid stone foundation buried into shoreline pad
  const foundation = new THREE.Mesh(new THREE.BoxGeometry(10.8, 2.2, 8.2), stoneMat);
  foundation.position.set(0, -0.5, 0);
  foundation.receiveShadow = true;
  foundation.castShadow = true;
  cabin.add(foundation);

  // Main cabin body (facing South toward the lookout tower)
  const body = new THREE.Mesh(new THREE.BoxGeometry(10.0, 4.1, 7.2), woodWallMat);
  body.position.set(0, 2.65, -0.4);
  body.castShadow = true;
  body.receiveShadow = true;
  cabin.add(body);

  // Horizontal log corner trim posts
  for (const sx of [-5.0, 5.0]) {
    for (const sz of [-4.0, 3.2]) {
      const corner = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.2, 0.45), trimMat);
      corner.position.set(sx, 2.65, sz);
      cabin.add(corner);
    }
  }

  // Pitched gable roof built cleanly from two sloped planes + ridge cap + end gables
  const slopeLen = 6.2;
  const pitch = 0.46; // ~26 degrees
  const roofWidth = 11.8;

  const leftSlope = new THREE.Mesh(new THREE.BoxGeometry(roofWidth, 0.34, slopeLen), roofMat);
  leftSlope.position.set(0, 5.95, -2.6);
  leftSlope.rotation.x = -pitch;
  leftSlope.castShadow = true;
  cabin.add(leftSlope);

  const rightSlope = new THREE.Mesh(new THREE.BoxGeometry(roofWidth, 0.34, slopeLen), roofMat);
  rightSlope.position.set(0, 5.95, 1.8);
  rightSlope.rotation.x = pitch;
  rightSlope.castShadow = true;
  cabin.add(rightSlope);

  const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(roofWidth + 0.2, 0.36, 0.46), trimMat);
  ridgeBeam.position.set(0, 7.28, -0.4);
  cabin.add(ridgeBeam);

  // Triangular gable walls on East/West ends
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-3.6, 0);
  gableShape.lineTo(3.6, 0);
  gableShape.lineTo(0, 2.62);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 9.95, bevelEnabled: false });
  gableGeo.rotateY(Math.PI / 2);
  const gableMesh = new THREE.Mesh(gableGeo, woodWallMat);
  gableMesh.position.set(-4.975, 4.7, -0.4);
  cabin.add(gableMesh);

  // Front porch facing South (+Z)
  const porchDeck = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.4, 2.8), dockMat);
  porchDeck.position.set(0, 0.65, 4.4);
  cabin.add(porchDeck);

  // Porch pillars & railing
  for (const px of [-4.9, -1.7, 1.7, 4.9]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.26, 3.6, 0.26), trimMat);
    post.position.set(px, 2.6, 5.55);
    cabin.add(post);
  }
  for (const rx of [-3.3, 3.3]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 0.18), trimMat);
    rail.position.set(rx, 1.65, 5.55);
    cabin.add(rail);
  }

  // Porch roof awning
  const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.24, 3.2), roofMat);
  porchRoof.position.set(0, 4.35, 4.45);
  porchRoof.rotation.x = 0.2;
  cabin.add(porchRoof);

  // Cozy glowing front door + south windows so it reads warmly through binoculars
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.5, 0.16), new THREE.MeshStandardMaterial({ color: 0x3b281c, roughness: 0.9 }));
  door.position.set(0, 2.05, 3.22);
  cabin.add(door);

  for (const wx of [-3.0, 3.0]) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.55, 0.18), trimMat);
    frame.position.set(wx, 2.75, 3.22);
    cabin.add(frame);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.82, 1.24, 0.2), windowGlowMat);
    glass.position.set(wx, 2.75, 3.24);
    cabin.add(glass);

    const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.28, 0.23), trimMat);
    mullionV.position.set(wx, 2.75, 3.24);
    cabin.add(mullionV);
  }

  // Side windows
  for (const sx of [-5.03, 5.03]) {
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.18, 1.5), windowGlowMat);
    glass.position.set(sx, 2.75, -0.4);
    cabin.add(glass);
  }

  // Stone chimney on the east roof slope
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(1.3, 6.2, 1.3), stoneMat);
  chimney.position.set(3.4, 5.6, -1.6);
  cabin.add(chimney);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.28, 1.65), trimMat);
  cap.position.set(3.4, 8.82, -1.6);
  cabin.add(cap);

  // Wooden lakeside dock extending South (+Z) from shore straight into the lake
  const dockStartLocalZ = 14.0;
  const dockLength = 42.0;
  const dockEndLocalZ = dockStartLocalZ + dockLength;
  const dockSurfaceLocalY = WATER_LEVEL - groundY + 0.65;

  const dockDeck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.28, dockLength), dockMat);
  dockDeck.position.set(0, dockSurfaceLocalY, dockStartLocalZ + dockLength * 0.5);
  cabin.add(dockDeck);

  // Wider boat platform at end of dock
  const dockEnd = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.3, 6.2), dockMat);
  dockEnd.position.set(0, dockSurfaceLocalY, dockEndLocalZ);
  cabin.add(dockEnd);

  // Walk ramp connecting porch to dock
  const rampStartY = 0.65;
  const rampLen = Math.hypot(dockStartLocalZ - 5.6, rampStartY - dockSurfaceLocalY);
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.24, rampLen), dockMat);
  ramp.position.set(0, (rampStartY + dockSurfaceLocalY) * 0.5, (5.6 + dockStartLocalZ) * 0.5);
  ramp.rotation.x = Math.atan2(rampStartY - dockSurfaceLocalY, dockStartLocalZ - 5.6);
  cabin.add(ramp);

  // Dock pilings driven deep into the lakebed so zero floating posts
  const pilingGeo = new THREE.CylinderGeometry(0.2, 0.24, 9.0, 7);
  for (let lz = dockStartLocalZ + 2; lz <= dockEndLocalZ + 2; lz += 7.5) {
    for (const lx of [-1.4, 1.4]) {
      const piling = new THREE.Mesh(pilingGeo, woodWallMat);
      piling.position.set(lx, dockSurfaceLocalY - 3.6, lz);
      cabin.add(piling);
    }
  }
  for (const lx of [-3.0, 3.0]) {
    const piling = new THREE.Mesh(pilingGeo, woodWallMat);
    piling.position.set(lx, dockSurfaceLocalY - 3.3, dockEndLocalZ + 2.4);
    cabin.add(piling);
  }

  return cabin;
}

interface RadioTowerResult {
  group: THREE.Group;
  beaconMats: THREE.MeshBasicMaterial[];
  beaconHalos: THREE.Mesh[];
  beaconLight: THREE.PointLight;
}

function createEastRidgeRadioTower(): RadioTowerResult {
  const group = new THREE.Group();
  group.name = 'LandmarkEastRadioTower';

  const baseX = LANDMARKS.radioTower.x;
  const baseZ = LANDMARKS.radioTower.z;
  const groundY = getTerrainHeight(baseX, baseZ);
  group.position.set(baseX, groundY, baseZ);

  const redMat = new THREE.MeshStandardMaterial({ color: 0xc23c2c, roughness: 0.55, metalness: 0.32 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xe6e2dc, roughness: 0.55, metalness: 0.25 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x565a5e, roughness: 0.65, metalness: 0.5 });
  const shedMat = new THREE.MeshStandardMaterial({ color: 0x9aa09b, roughness: 0.78, metalness: 0.22 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x8d8881, roughness: 0.94, metalness: 0.04 });

  // Solid concrete pad extending slightly into terrain
  const pad = new THREE.Mesh(new THREE.BoxGeometry(16, 4.0, 16), concreteMat);
  pad.position.set(0, -1.6, 0);
  group.add(pad);

  // Equipment shed beside the mast base
  const shed = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.8, 4.8), shedMat);
  shed.position.set(-4.2, 2.2, 4.5);
  group.add(shed);
  const shedRoof = new THREE.Mesh(new THREE.BoxGeometry(7.3, 0.35, 5.4), steelMat);
  shedRoof.position.set(-4.2, 4.2, 4.5);
  group.add(shedRoof);

  // 48m tall red-and-white tapered lattice mast (6 alternating sections of 8m each)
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

    // 4 tapered corner legs
    for (let c = 0; c < 4; c++) {
      addBeam(group, corners0[c], corners1[c], 0.24, mat);
      // Horizontal perimeter ring at top of section
      addBeam(group, corners1[c], corners1[(c + 1) % 4], 0.16, mat);
      // Diagonal X cross-bracing on each side
      addBeam(group, corners0[c], corners1[(c + 1) % 4], 0.11, mat);
      addBeam(group, corners0[(c + 1) % 4], corners1[c], 0.11, mat);
    }
  }

  // Maintenance platform near top & microwave relay drums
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

  // Top spire mast
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.18, 6.2, 8), redMat);
  spire.position.set(0, totalHeight + 3.1, 0);
  group.add(spire);

  // Guy wires anchored cleanly down into the ground
  const guyHeights = [20, 38];
  const anchorAngles = [0.4, 2.5, 4.6];
  const wireMat = new THREE.LineBasicMaterial({ color: 0x3b3d40, transparent: true, opacity: 0.55 });
  for (const gh of guyHeights) {
    const hw = getHalfWidth(gh);
    for (const ang of anchorAngles) {
      const top = new THREE.Vector3(Math.cos(ang) * hw, gh, Math.sin(ang) * hw);
      const ax = Math.cos(ang) * 28;
      const az = Math.sin(ang) * 28;
      const ay = getTerrainHeight(baseX + ax, baseZ + az) - groundY;
      const anchor = new THREE.Vector3(ax, ay, az);
      const lineGeo = new THREE.BufferGeometry().setFromPoints([top, anchor]);
      group.add(new THREE.Line(lineGeo, wireMat));
    }
  }

  // Blinking red aviation beacons (top + mid height)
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
  const geo = new THREE.BoxGeometry(thickness, len, thickness);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(start).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(mesh);
}

function createSouthLoggingRoadDetails(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'LandmarkSouthLoggingRoad';

  const points = getRoadPoints();
  const postMat = new THREE.MeshStandardMaterial({ color: 0x6c513a, roughness: 0.94, metalness: 0.02 });
  const gateRedMat = new THREE.MeshStandardMaterial({ color: 0xb9422f, roughness: 0.72, metalness: 0.1 });
  const gateWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe3dfd6, roughness: 0.72, metalness: 0.05 });

  // Place wooden trailhead gate across the road where it meets the tower ridge clearing
  const gateIdx = 5;
  const gp = points[gateIdx];
  const gpNext = points[gateIdx + 1];
  const dir = new THREE.Vector2(gpNext.x - gp.x, gpNext.y - gp.y).normalize();
  const angle = Math.atan2(dir.x, dir.y);
  const gateY = getTerrainHeight(gp.x, gp.y);

  const gate = new THREE.Group();
  gate.position.set(gp.x, gateY, gp.y);
  gate.rotation.y = angle;

  for (const sx of [-4.4, 4.4]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.8, 0.42), postMat);
    post.position.set(sx, 0.9, 0);
    gate.add(post);
  }
  // Striped horizontal logging road barrier bar
  for (let i = 0; i < 8; i++) {
    const seg = new THREE.Mesh(
      new THREE.BoxGeometry(1.06, 0.28, 0.18),
      i % 2 === 0 ? gateRedMat : gateWhiteMat,
    );
    seg.position.set(-3.72 + i * 1.06, 1.38, 0);
    gate.add(seg);
  }
  // Small trail marker sign on the right post
  const sign = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 0.12), new THREE.MeshStandardMaterial({ color: 0x3b4938, roughness: 0.85 }));
  sign.position.set(5.4, 1.75, 0.05);
  gate.add(sign);
  group.add(gate);

  // Subtle weathered wooden guide posts & wheel-rut contrast along the outer road curves
  const postGeo = new THREE.CylinderGeometry(0.11, 0.14, 1.7, 6);
  const reflectorGeo = new THREE.BoxGeometry(0.16, 0.28, 0.16);
  const reflectorMat = new THREE.MeshStandardMaterial({ color: 0xdca54b, roughness: 0.4, metalness: 0.2 });

  for (let i = 8; i < points.length - 4; i += 4) {
    const p = points[i];
    const pPrev = points[i - 1];
    const pNext = points[i + 1];
    const tx = pNext.x - pPrev.x;
    const tz = pNext.y - pPrev.y;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;

    const side = i % 8 === 0 ? 1 : -1;
    const px = p.x + nx * side * 6.0;
    const pz = p.y + nz * side * 6.0;
    const py = getTerrainHeight(px, pz);

    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(px, py + 0.55, pz);
    group.add(post);

    const refl = new THREE.Mesh(reflectorGeo, reflectorMat);
    refl.position.set(px, py + 1.25, pz);
    group.add(refl);
  }

  // Subtle raised dirt ribbon tapering smoothly at the trailhead start so zero abrupt rectangular cutoff
  const ribbonVerts: number[] = [];
  const ribbonIndices: number[] = [];
  const roadHalf = 4.5;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const pA = points[Math.max(0, i - 1)];
    const pB = points[Math.min(points.length - 1, i + 1)];
    const tx = pB.x - pA.x;
    const tz = pB.y - pA.y;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;

    // Taper width and sink gently beneath terrain over first 4 samples
    const startFade = Math.min(1, i / 4.5);
    const halfW = roadHalf * (0.35 + 0.65 * startFade);
    const yOffset = -0.35 + 0.53 * startFade;

    const lx = p.x - nx * halfW;
    const lz = p.y - nz * halfW;
    const rx = p.x + nx * halfW;
    const rz = p.y + nz * halfW;

    ribbonVerts.push(lx, getTerrainHeight(lx, lz) + yOffset, lz);
    ribbonVerts.push(rx, getTerrainHeight(rx, rz) + yOffset, rz);

    if (i < points.length - 1) {
      const idx = i * 2;
      ribbonIndices.push(idx, idx + 1, idx + 2);
      ribbonIndices.push(idx + 1, idx + 3, idx + 2);
    }
  }

  const ribbonGeo = new THREE.BufferGeometry();
  ribbonGeo.setAttribute('position', new THREE.Float32BufferAttribute(ribbonVerts, 3));
  ribbonGeo.setIndex(ribbonIndices);
  ribbonGeo.computeVertexNormals();

  const ribbonMat = new THREE.MeshStandardMaterial({
    color: 0xb18357,
    roughness: 0.96,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
  ribbonMesh.receiveShadow = true;
  group.add(ribbonMesh);

  return group;
}

/**
 * Helper to create a chiseled, angular stratified granite rock slab/column
 * via deterministic multi-frequency vertex displacement (zero smooth spheres or Lego boxes).
 */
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
    // Stratified horizontal cliff ledges + angular shear
    const strata = Math.sin(y * 0.48 + seed) * 0.65 + Math.cos(z * 0.14 + y * 0.22 + seed * 1.7) * 0.55;
    const facet =
      Math.sin(x * 0.17 + z * 0.19 + seed * 2.3) * Math.cos(y * 0.25 - x * 0.11 + seed) * ruggedness;
    // Slight inward taper near bottom for natural overhanging rock profile
    const edgeShift = Math.sin(z * 0.09 + seed * 0.7) * (w * 0.08);
    x += strata * (0.9 + ruggedness * 0.4) + facet + edgeShift * (0.4 + 0.6 * ny);
    y += Math.sin(x * 0.13 + z * 0.12 + seed * 1.3) * (ruggedness * 0.42);
    z += Math.cos(x * 0.14 + y * 0.21 + seed * 2.1) * (ruggedness * 0.65);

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

function createWestCliffOverhang(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'LandmarkWestCliffOverhang';

  const baseX = LANDMARKS.cliffOverhang.x;
  const baseZ = LANDMARKS.cliffOverhang.z;
  const groundY = getTerrainHeight(baseX, baseZ);
  group.position.set(baseX, groundY, baseZ);

  const rockLight = new THREE.MeshStandardMaterial({ color: 0xa1876c, roughness: 0.92, metalness: 0.03 });
  const rockMid = new THREE.MeshStandardMaterial({ color: 0x7e6856, roughness: 0.95, metalness: 0.03 });
  const rockDark = new THREE.MeshStandardMaterial({ color: 0x5c4c42, roughness: 0.96, metalness: 0.02 });
  const capMoss = new THREE.MeshStandardMaterial({ color: 0x4f633b, roughness: 0.95, metalness: 0.0 });

  // Main rugged back wall anchored deeply into the western hillside
  const backWall = buildFacetedRock(46, 44, 96, 5, 7, 10, 1.4, 3.2, rockDark);
  backWall.position.set(-20, 12, 0);
  group.add(backWall);

  // Recessed shadowed overhang throat column
  const throat = buildFacetedRock(30, 22, 62, 4, 5, 8, 3.1, 2.4, rockDark);
  throat.position.set(-4, 15, -2);
  throat.rotation.z = 0.16;
  group.add(throat);

  // Flanking angular crag buttresses (North & South) replacing smooth round spheres
  const cragSpecs = [
    { x: -10, y: 15, z: -38, w: 34, h: 36, d: 28, seed: 5.2, ry: 0.18, rz: -0.05, mat: rockMid },
    { x: -2, y: 11, z: -48, w: 24, h: 24, d: 24, seed: 7.4, ry: -0.22, rz: 0.08, mat: rockLight },
    { x: -8, y: 14, z: 37, w: 36, h: 34, d: 30, seed: 9.1, ry: -0.14, rz: -0.04, mat: rockMid },
    { x: 2, y: 9, z: 48, w: 22, h: 22, d: 26, seed: 11.3, ry: 0.28, rz: 0.07, mat: rockLight },
  ];
  for (const c of cragSpecs) {
    const crag = buildFacetedRock(c.w, c.h, c.d, 4, 5, 4, c.seed, 3.1, c.mat);
    crag.position.set(c.x, c.y, c.z);
    crag.rotation.set(0, c.ry, c.rz);
    group.add(crag);
  }

  // Stepped cantilevered granite brow jutting East (+X) out over the valley
  const lowerLedge = buildFacetedRock(52, 10, 68, 6, 3, 8, 13.7, 2.6, rockMid);
  lowerLedge.position.set(10, 27.5, -1);
  lowerLedge.rotation.z = -0.07;
  group.add(lowerLedge);

  const mainBrow = buildFacetedRock(62, 11.5, 58, 7, 3, 7, 17.2, 2.9, rockLight);
  mainBrow.position.set(19, 34.5, -2);
  mainBrow.rotation.set(0.02, 0.05, -0.06);
  group.add(mainBrow);

  // Chiseled eastern prow nose overhanging the talus slope
  const prow = buildFacetedRock(30, 8.8, 34, 5, 2, 5, 21.8, 2.2, rockLight);
  prow.position.set(41, 36.8, -3);
  prow.rotation.set(0.03, 0.16, -0.09);
  group.add(prow);

  // Upper rocky cap & subtle mossy crown
  const crown = buildFacetedRock(58, 6.2, 56, 6, 2, 6, 26.5, 2.0, rockMid);
  crown.position.set(8, 41.2, -1);
  group.add(crown);

  const mossCap = buildFacetedRock(50, 2.2, 46, 5, 1, 5, 31.0, 1.1, capMoss);
  mossCap.position.set(6, 44.3, -1);
  group.add(mossCap);

  // Angular vertical fracture ribs under the lip for dramatic silhouette contrast
  for (let i = -2; i <= 2; i++) {
    const rib = buildFacetedRock(12, 20 + Math.abs(i) * 2.5, 9.5, 2, 4, 2, 40 + i * 3.1, 1.6, i % 2 === 0 ? rockLight : rockMid);
    rib.position.set(-2 + Math.abs(i) * 2.5, 16, i * 14.5);
    rib.rotation.y = i * 0.14;
    group.add(rib);
  }

  return group;
}

export function createLandmarks(): LandmarksBundle {
  const group = new THREE.Group();
  group.name = 'ValleyLandmarks';

  const cabin = createNorthShoreCabin();
  const radio = createEastRidgeRadioTower();
  const road = createSouthLoggingRoadDetails();
  const cliff = createWestCliffOverhang();

  group.add(cabin, radio.group, road, cliff);

  return {
    group,
    update(elapsedTime: number) {
      // Crisp realistic red aviation strobe cadence (~1.6s period)
      const cycle = elapsedTime % 1.6;
      const pulse =
        cycle < 0.28
          ? Math.sin((cycle / 0.28) * Math.PI)
          : cycle > 0.36 && cycle < 0.56
            ? 0.65 * Math.sin(((cycle - 0.36) / 0.2) * Math.PI)
            : 0.08;

      for (const mat of radio.beaconMats) {
        mat.color.setRGB(0.28 + pulse * 0.72, 0.04 + pulse * 0.12, 0.03 + pulse * 0.08);
      }
      for (const halo of radio.beaconHalos) {
        const hMat = halo.material as THREE.MeshBasicMaterial;
        hMat.opacity = 0.08 + pulse * 0.62;
        const s = 0.8 + pulse * 0.65;
        halo.scale.setScalar(halo === radio.beaconHalos[0] ? s : s * 0.65);
      }
      radio.beaconLight.intensity = 4 + pulse * 26;
    },
    dispose() {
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
