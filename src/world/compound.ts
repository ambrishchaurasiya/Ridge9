import * as THREE from 'three';
import { attachWetWoodShader } from '../shaders/wetWoodShader';
import type { ColliderBox } from './tower';
import type { ProceduralTextureLibrary } from './proceduralTextures';
import { getTerrainHeight } from './terrain';

export interface CompoundBundle {
  group: THREE.Group;
  colliders: ColliderBox[];
  occluders: THREE.Object3D[];
  campfireWorldPos: THREE.Vector3;
  isCampfireLit: () => boolean;
  setCampfireLit: (lit: boolean) => void;
  toggleCampfire: () => boolean;
  update: (elapsedTime: number, rainIntensity: number, isNight: boolean) => void;
  dispose: () => void;
}

/**
 * Rich Lookout Ground Compound (~100m walkable radius around Ridge 9 base):
 * - Generator / fuel shed with pulsing status light & fuel drums
 * - Interactive stone campfire pit (toggleable [E] with embers, smoke & PointLight)
 * - Vintage forest-service 4x4 pickup truck (classic boxy silhouette, unlit headlights)
 * - Wooden outhouse / storage shed + stacked firewood & supply crates
 * - Trailhead signpost & short dirt-path overlook bench facing the lake
 */
export function createGroundCompound(textures: ProceduralTextureLibrary): CompoundBundle {
  const group = new THREE.Group();
  group.name = 'Ridge9GroundCompound';

  const colliders: ColliderBox[] = [];
  const occluders: THREE.Object3D[] = [];

  const registerBoxCollider = (x: number, z: number, halfW: number, halfD: number) => {
    colliders.push({ minX: x - halfW, maxX: x + halfW, minZ: z - halfD, maxZ: z + halfD });
  };

  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.sidingWood.map,
    roughnessMap: textures.sidingWood.roughnessMap,
    normalMap: textures.sidingWood.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 1.0,
    metalness: 0.02,
  });
  const plankMat = new THREE.MeshStandardMaterial({
    map: textures.deckWood.map,
    roughnessMap: textures.deckWood.roughnessMap,
    normalMap: textures.deckWood.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 1.0,
    metalness: 0.02,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    map: textures.galvanizedMetal.map,
    roughnessMap: textures.galvanizedMetal.roughnessMap,
    normalMap: textures.galvanizedMetal.normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 0.85,
    metalness: 0.35,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x32373b,
    roughness: 0.62,
    metalness: 0.58,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x1e2022,
    roughness: 0.92,
    metalness: 0.05,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.weatheredConcrete.map,
    roughnessMap: textures.weatheredConcrete.roughnessMap,
    roughness: 0.96,
    metalness: 0.02,
  });

  const wetWood = attachWetWoodShader([woodMat, plankMat], 'ridge9-compound-wet-v1');

  const ground = (x: number, z: number) => getTerrainHeight(x, z);

  // ---------------------------------------------------------------------------
  // 1. Generator / Fuel Shed (-14.5, -3.5)
  // ---------------------------------------------------------------------------
  const genX = -14.5;
  const genZ = -3.5;
  const genY = ground(genX, genZ);
  const genGroup = new THREE.Group();
  genGroup.position.set(genX, genY, genZ);

  const genPad = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.2, 4.6), stoneMat);
  genPad.position.y = -0.35;
  genPad.receiveShadow = true;
  genGroup.add(genPad);

  const genWalls = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.7, 3.4), metalMat);
  genWalls.position.y = 1.55;
  genWalls.castShadow = true;
  genWalls.receiveShadow = true;
  genGroup.add(genWalls);
  occluders.push(genWalls);

  const genRoof = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.22, 4.0), darkMetalMat);
  genRoof.position.set(0, 3.0, 0);
  genRoof.rotation.z = 0.08;
  genRoof.castShadow = true;
  genGroup.add(genRoof);

  // Fuel drums stacked beside shed
  const drumMat = new THREE.MeshStandardMaterial({ color: 0x8f3428, roughness: 0.65, metalness: 0.32 });
  for (const [dx, dz] of [[2.8, -0.7], [2.85, 0.25], [2.1, 1.45]]) {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.92, 12), drumMat);
    drum.position.set(dx, 0.62, dz);
    drum.castShadow = true;
    drum.receiveShadow = true;
    genGroup.add(drum);
  }

  // Pulsing status light above shed door
  const genLedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.85, 0.62) });
  const genLed = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), genLedMat);
  genLed.position.set(2.26, 2.25, 0.0);
  genGroup.add(genLed);
  const genLight = new THREE.PointLight(0x52eb80, 2.6, 8.5, 2.0);
  genLight.position.set(2.45, 2.25, 0.0);
  genGroup.add(genLight);

  group.add(genGroup);
  registerBoxCollider(genX, genZ, 2.35, 1.85);

  // ---------------------------------------------------------------------------
  // 2. Interactive Stone Campfire Pit (9.5, 16.5) near stair base
  // ---------------------------------------------------------------------------
  const fireX = 9.5;
  const fireZ = 16.5;
  const fireY = ground(fireX, fireZ);
  const campfireWorldPos = new THREE.Vector3(fireX, fireY + 0.6, fireZ);
  const fireGroup = new THREE.Group();
  fireGroup.position.set(fireX, fireY, fireZ);

  // Ring of granite rocks
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = 1.05 + (i % 2) * 0.1;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28 + (i % 3) * 0.05, 0), stoneMat);
    rock.position.set(Math.cos(a) * r, 0.14, Math.sin(a) * r);
    rock.scale.set(1.15, 0.72, 1.0);
    rock.castShadow = true;
    rock.receiveShadow = true;
    fireGroup.add(rock);
  }
  const ash = new THREE.Mesh(
    new THREE.CylinderGeometry(0.88, 0.96, 0.09, 12),
    new THREE.MeshStandardMaterial({ color: 0x262220, roughness: 1.0 }),
  );
  ash.position.y = 0.04;
  ash.receiveShadow = true;
  fireGroup.add(ash);

  // Crossed charred firewood logs
  const logMat = new THREE.MeshStandardMaterial({ color: 0x2b1e16, roughness: 0.98 });
  for (let i = 0; i < 3; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.15, 6), logMat);
    log.position.y = 0.18;
    log.rotation.z = Math.PI * 0.42;
    log.rotation.y = (i / 3) * Math.PI;
    fireGroup.add(log);
  }

  // Toggleable flame cone + point light + smoke puffs + ember sparks
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.95, 0.22) });
  const flameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.85, 7), flameMat);
  flameMesh.position.y = 0.45;
  fireGroup.add(flameMesh);

  const fireLight = new THREE.PointLight(0xff7b28, 11.0, 22, 1.75);
  fireLight.position.y = 0.95;
  fireGroup.add(fireLight);

  const fireSmoke: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const puff = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.35 + i * 0.12, 1),
      new THREE.MeshBasicMaterial({ color: 0x9aa0a6, transparent: true, opacity: 0.26, depthWrite: false }),
    );
    puff.position.set(0, 1.1 + i * 0.7, 0);
    fireGroup.add(puff);
    fireSmoke.push(puff);
  }

  // Log seating bench beside campfire
  const campBench = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.42, 0.42), plankMat);
  campBench.position.set(0.2, 0.22, 2.35);
  campBench.castShadow = true;
  campBench.receiveShadow = true;
  fireGroup.add(campBench);

  group.add(fireGroup);
  registerBoxCollider(fireX, fireZ, 1.1, 1.1);

  let fireLit = true;
  const setCampfireLit = (lit: boolean) => {
    fireLit = lit;
    flameMesh.visible = lit;
    fireLight.visible = lit;
    for (const p of fireSmoke) p.visible = lit;
  };
  setCampfireLit(true);

  // ---------------------------------------------------------------------------
  // 3. Vintage Forest-Service 4x4 Pickup Truck (-10.5, 19.0)
  // ---------------------------------------------------------------------------
  const truckX = -10.5;
  const truckZ = 19.0;
  const truckY = ground(truckX, truckZ);
  const truck = new THREE.Group();
  truck.position.set(truckX, truckY, truckZ);
  truck.rotation.y = 0.28;

  const paintMat = new THREE.MeshStandardMaterial({ color: 0x5b7553, roughness: 0.52, metalness: 0.28 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xc2c8cc, roughness: 0.34, metalness: 0.78 });
  const cabGlassMat = new THREE.MeshStandardMaterial({ color: 0x1b2630, roughness: 0.16, metalness: 0.55 });
  const unlitHeadMat = new THREE.MeshStandardMaterial({ color: 0x52575a, roughness: 0.45, metalness: 0.2 });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.55, 5.1), darkMetalMat);
  chassis.position.y = 0.68;
  chassis.castShadow = true;
  truck.add(chassis);

  // Engine hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.72, 1.65), paintMat);
  hood.position.set(0, 1.16, 1.62);
  hood.castShadow = true;
  hood.receiveShadow = true;
  truck.add(hood);
  occluders.push(hood);

  // Cab lower & upper roof
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.02, 1.48, 1.65), paintMat);
  cab.position.set(0, 1.56, 0.12);
  cab.castShadow = true;
  cab.receiveShadow = true;
  truck.add(cab);
  occluders.push(cab);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.58, 0.08), cabGlassMat);
  windshield.position.set(0, 1.88, 0.94);
  truck.add(windshield);
  const sideWin = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.52, 1.18), cabGlassMat);
  sideWin.position.set(0, 1.88, 0.12);
  truck.add(sideWin);

  // Rear pickup bed walls
  const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.16, 1.95), darkMetalMat);
  bedFloor.position.set(0, 1.0, -1.62);
  truck.add(bedFloor);
  for (const sx of [-0.94, 0.94]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.56, 2.0), paintMat);
    side.position.set(sx, 1.24, -1.62);
    side.castShadow = true;
    truck.add(side);
  }
  const tailgate = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.56, 0.12), paintMat);
  tailgate.position.set(0, 1.24, -2.58);
  truck.add(tailgate);

  // Roof lightbar (off)
  const rack = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 0.16), chromeMat);
  rack.position.set(0, 2.34, 0.2);
  truck.add(rack);

  // Bumpers + unlit classic round headlights
  for (const bz of [-2.68, 2.58]) {
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.24, 0.2), chromeMat);
    bumper.position.set(0, 0.72, bz);
    truck.add(bumper);
  }
  for (const hx of [-0.68, 0.68]) {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 12), unlitHeadMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(hx, 1.18, 2.48);
    truck.add(lamp);
  }

  // 4 rugged tires
  const wheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.34, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [[-1.02, 1.62], [1.02, 1.62], [-1.02, -1.55], [1.02, -1.55]]) {
    const w = new THREE.Mesh(wheelGeo, rubberMat);
    w.position.set(wx, 0.46, wz);
    w.castShadow = true;
    truck.add(w);
  }

  group.add(truck);
  registerBoxCollider(truckX, truckZ, 1.4, 2.75);

  // ---------------------------------------------------------------------------
  // 4. Outhouse / Tool Shed (16.0, 5.0)
  // ---------------------------------------------------------------------------
  const outX = 16.0;
  const outZ = 5.0;
  const outY = ground(outX, outZ);
  const outhouse = new THREE.Group();
  outhouse.position.set(outX, outY, outZ);
  outhouse.rotation.y = -0.32;

  const ohBody = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.55, 1.7), woodMat);
  ohBody.position.y = 1.28;
  ohBody.castShadow = true;
  ohBody.receiveShadow = true;
  outhouse.add(ohBody);
  occluders.push(ohBody);

  const ohRoof = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 2.2), darkMetalMat);
  ohRoof.position.y = 2.66;
  ohRoof.rotation.x = 0.14;
  ohRoof.castShadow = true;
  outhouse.add(ohRoof);

  group.add(outhouse);
  registerBoxCollider(outX, outZ, 1.0, 1.0);

  // ---------------------------------------------------------------------------
  // 5. Stacked Firewood & Crates near Stair Base
  // ---------------------------------------------------------------------------
  const fwX = 5.2;
  const fwZ = 10.6;
  const fwY = ground(fwX, fwZ);
  const fwStack = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.95, 0.85), woodMat);
  fwStack.position.set(fwX, fwY + 0.45, fwZ);
  fwStack.castShadow = true;
  fwStack.receiveShadow = true;
  group.add(fwStack);
  registerBoxCollider(fwX, fwZ, 1.25, 0.5);

  const crateX = -5.6;
  const crateZ = 8.4;
  const crateY = ground(crateX, crateZ);
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.95, 1.3), plankMat);
  crate.position.set(crateX, crateY + 0.45, crateZ);
  crate.castShadow = true;
  crate.receiveShadow = true;
  group.add(crate);
  registerBoxCollider(crateX, crateZ, 0.72, 0.72);

  // ---------------------------------------------------------------------------
  // 6. Trailhead Signpost (4.5, 17.5)
  // ---------------------------------------------------------------------------
  const signX = 4.5;
  const signZ = 17.5;
  const signY = ground(signX, signZ);
  const signGroup = new THREE.Group();
  signGroup.position.set(signX, signY, signZ);

  const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.25, 0.14), woodMat);
  post.position.y = 1.08;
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

  // ---------------------------------------------------------------------------
  // 7. Short Scenic Overlook Bench facing North across Lake (-23.5, -16.5)
  // ---------------------------------------------------------------------------
  const benchX = -23.5;
  const benchZ = -16.5;
  const benchY = ground(benchX, benchZ);
  const benchGroup = new THREE.Group();
  benchGroup.position.set(benchX, benchY, benchZ);
  benchGroup.rotation.y = 0.45;

  const benchSeat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.55), plankMat);
  benchSeat.position.y = 0.48;
  benchSeat.castShadow = true;
  benchSeat.receiveShadow = true;
  benchGroup.add(benchSeat);
  const benchBack = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.48, 0.09), plankMat);
  benchBack.position.set(0, 0.86, 0.24);
  benchBack.rotation.x = -0.15;
  benchGroup.add(benchBack);
  for (const bx of [-0.85, 0.85]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.52, 0.52), woodMat);
    leg.position.set(bx, 0.26, 0);
    benchGroup.add(leg);
  }
  group.add(benchGroup);

  // Subtle dirt footpath stepping stones leading from stair base to campfire & overlook bench
  const stepStoneGeo = new THREE.CylinderGeometry(0.45, 0.55, 0.08, 7);
  const pathPts: Array<[number, number]> = [
    [-2.35, 15.0], [-0.5, 16.0], [2.0, 16.5], [5.8, 16.5], [7.8, 16.5],
    [-4.8, 15.8], [-7.5, 16.8],
    [-16.5, -8.0], [-19.0, -11.5], [-21.4, -14.2],
  ];
  for (const [px, pz] of pathPts) {
    const py = ground(px, pz);
    const st = new THREE.Mesh(stepStoneGeo, stoneMat);
    st.position.set(px, py + 0.02, pz);
    st.receiveShadow = true;
    group.add(st);
  }

  return {
    group,
    colliders,
    occluders,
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
      genLight.intensity = isNight ? 2.4 + pulse * 0.9 : 0.8;

      if (fireLit) {
        const flick = 0.88 + Math.sin(elapsedTime * 11.5) * 0.14 + Math.cos(elapsedTime * 17.3) * 0.08;
        flameMesh.scale.set(0.92 + Math.sin(elapsedTime * 9.0) * 0.1, flick, 0.92 + Math.cos(elapsedTime * 8.0) * 0.1);
        fireLight.intensity = (isNight ? 13.5 : 6.0) * flick;
        fireSmoke.forEach((p, i) => {
          const rise = (elapsedTime * 1.1 + i * 0.75) % 3.8;
          p.position.y = 0.95 + rise;
          p.position.x = Math.sin(elapsedTime * 1.4 + i * 1.3) * (0.14 + rise * 0.1);
          const sc = 0.65 + rise * 0.28;
          p.scale.setScalar(sc);
          (p.material as THREE.MeshBasicMaterial).opacity = Math.max(0.02, 0.26 * (1 - rise / 3.8));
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
