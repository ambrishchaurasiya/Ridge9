import * as THREE from 'three';
import { createProceduralFlameMaterial } from '../shaders/flameShader';
import { COMPOUND_LAYOUT, type SpatialColliderGrid } from './colliders';
import { LANDMARKS } from './constants';
import { getTerrainHeight, getTrailPoints, type TrailId } from './terrain';

export interface FuelCanSpot {
  id: 'compound_can' | 'dock_can' | 'radio_can';
  label: string;
  position: THREE.Vector3;
  mesh: THREE.Group;
}

export interface TrailWorldBundle {
  group: THREE.Group;
  fuelCans: FuelCanSpot[];
  generatorRefuelPos: THREE.Vector3;
  brazierWorldPos: THREE.Vector3;
  radioResetBoxPos: THREE.Vector3;
  setFuelCanCollected: (id: string, collected: boolean) => void;
  setBeaconFaultActive: (active: boolean) => void;
  setGeneratorFuelLow: (low: boolean) => void;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

function createSignBladeTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#4f3520';
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#2d1c10';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 60);
    ctx.fillStyle = '#f2e4c4';
    ctx.font = 'bold 26px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 33);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createJerryCanMesh(redMat: THREE.Material, darkMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.44, 0.19), redMat);
  body.position.y = 0.22;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Stamped X-rib accent
  const rib = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.26, 0.21), redMat);
  rib.position.y = 0.20;
  g.add(rib);

  // Top handle & angled pouring spout
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 0.07), darkMat);
  handle.position.set(0, 0.47, 0);
  g.add(handle);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.12, 8), darkMat);
  spout.position.set(0.09, 0.48, 0.02);
  spout.rotation.z = -0.35;
  g.add(spout);

  // Subtle warm emissive halo ring so fuel cans are gently legible at night
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.24, 0.30, 16),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.45, 0.42, 0.18),
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  g.add(ring);

  return g;
}

/**
 * Connected trail signposts, night-visible orange reflector marker stakes,
 * North cabin porch brazier warm-up zone, East radio shed field-fault reset box,
 * and 3 collectible red Jerry Cans for Station Generator refueling!
 */
export function createTrailMarkersAndSurvivalProps(
  colliderGrid?: SpatialColliderGrid,
): TrailWorldBundle {
  const group = new THREE.Group();
  group.name = 'TrailMarkersAndProps';

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3e26, roughness: 0.92, metalness: 0.02 });
  const stakeMat = new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.92 });
  const orangeRibbonMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 0.58, 0.12) });
  const reflectorMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 0.72, 0.16) });
  const jerryRedMat = new THREE.MeshStandardMaterial({ color: 0xb52b20, roughness: 0.48, metalness: 0.25 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x26292c, roughness: 0.65, metalness: 0.68 });
  const signTextures: THREE.CanvasTexture[] = [];

  // ---------------------------------------------------------------------------
  // 1. Weathered Wooden Directional Signposts at Clearing Trailheads
  // ---------------------------------------------------------------------------
  const addSignpost = (x: number, z: number, rotY: number, blades: string[]) => {
    const sg = new THREE.Group();
    const gy = getTerrainHeight(x, z);
    sg.position.set(x, gy, z);
    sg.rotation.y = rotY;

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.7, 0.16), woodMat);
    post.position.y = 0.95; // buried 0.4m deep into soil
    post.castShadow = true;
    post.receiveShadow = true;
    sg.add(post);

    blades.forEach((label, idx) => {
      const tex = createSignBladeTexture(label);
      signTextures.push(tex);
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(1.55, 0.36, 0.08),
        new THREE.MeshStandardMaterial({
          map: tex,
          emissive: 0xe6d4a8,
          emissiveMap: tex,
          emissiveIntensity: 0.48,
          roughness: 0.85,
        }),
      );
      blade.position.set(0.32, 1.98 - idx * 0.46, 0.06);
      blade.castShadow = true;
      sg.add(blade);
    });

    colliderGrid?.addCircle(x, z, 0.28);
    group.add(sg);
  };

  // Clearing junctions clearly orienting all 3 routes
  addSignpost(5.2, -16.5, 0.08, ['NORTH CABIN →', '← LOOKOUT']);
  addSignpost(18.5, 8.8, Math.PI * 0.1, ['EAST RADIO →', '← SOUTH GATE']);
  addSignpost(-5.8, 35.0, Math.PI * 0.48, ['SOUTH GATE →']);

  // ---------------------------------------------------------------------------
  // 2. Subtle Orange Trail-Marker Ribbons / Reflector Stakes along Curves
  // ---------------------------------------------------------------------------
  const stakeGeo = new THREE.CylinderGeometry(0.045, 0.055, 1.45, 6);
  const reflGeo = new THREE.BoxGeometry(0.11, 0.16, 0.03);
  const ribbonGeo = new THREE.BoxGeometry(0.28, 0.09, 0.02);

  const postMats: THREE.Matrix4[] = [];
  const reflMats: THREE.Matrix4[] = [];
  const ribMats: THREE.Matrix4[] = [];
  const tmpM = new THREE.Matrix4();
  const tmpP = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const tmpS = new THREE.Vector3(1, 1, 1);
  const tmpE = new THREE.Euler();

  const placeMarkersForTrail = (id: TrailId, step: number, offsetSide: number) => {
    const pts = getTrailPoints(id);
    for (let i = 4; i < pts.length - 4; i += step) {
      const a = pts[i];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b.x - a.x;
      const dz = b.y - a.y;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const side = (i / step) % 2 === 0 ? 1 : -1;
      const mx = a.x + nx * offsetSide * side;
      const mz = a.y + nz * offsetSide * side;
      const my = getTerrainHeight(mx, mz);
      const yaw = Math.atan2(dx, dz);

      tmpP.set(mx, my + 0.48, mz);
      tmpE.set(0, 0, 0);
      tmpQ.setFromEuler(tmpE);
      tmpM.compose(tmpP, tmpQ, tmpS);
      postMats.push(tmpM.clone());

      tmpP.set(mx, my + 1.05, mz);
      tmpE.set(0, yaw, 0);
      tmpQ.setFromEuler(tmpE);
      tmpM.compose(tmpP, tmpQ, tmpS);
      reflMats.push(tmpM.clone());

      tmpP.set(mx + nx * 0.12 * side, my + 0.92, mz + nz * 0.12 * side);
      tmpE.set(0, yaw + 0.35, 0);
      tmpQ.setFromEuler(tmpE);
      tmpM.compose(tmpP, tmpQ, tmpS);
      ribMats.push(tmpM.clone());
    }
  };

  placeMarkersForTrail('north', 7, 4.7);
  placeMarkersForTrail('east', 7, 4.7);
  placeMarkersForTrail('south', 8, 6.2);

  if (postMats.length > 0) {
    const postInst = new THREE.InstancedMesh(stakeGeo, stakeMat, postMats.length);
    const reflInst = new THREE.InstancedMesh(reflGeo, reflectorMat, reflMats.length);
    const ribInst = new THREE.InstancedMesh(ribbonGeo, orangeRibbonMat, ribMats.length);
    for (let i = 0; i < postMats.length; i++) {
      postInst.setMatrixAt(i, postMats[i]);
      reflInst.setMatrixAt(i, reflMats[i]);
      ribInst.setMatrixAt(i, ribMats[i]);
    }
    postInst.instanceMatrix.needsUpdate = true;
    reflInst.instanceMatrix.needsUpdate = true;
    ribInst.instanceMatrix.needsUpdate = true;
    postInst.computeBoundingSphere();
    reflInst.computeBoundingSphere();
    ribInst.computeBoundingSphere();
    group.add(postInst, reflInst, ribInst);
  }

  // ---------------------------------------------------------------------------
  // 3. North Cabin Porch Brazier / Lantern (Fast Warm-Up Zone!)
  // ---------------------------------------------------------------------------
  const brazierX = LANDMARKS.cabin.x - 2.6;
  const brazierZ = LANDMARKS.cabin.z + 5.6;
  const brazierY = getTerrainHeight(brazierX, brazierZ);
  const brazierWorldPos = new THREE.Vector3(brazierX, brazierY + 0.65, brazierZ);

  const brazierGroup = new THREE.Group();
  brazierGroup.name = 'NorthCabinBrazier';
  brazierGroup.position.set(brazierX, brazierY, brazierZ);

  const bStand = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 0.9, 8), ironMat);
  bStand.position.y = 0.25; // buried slightly
  bStand.castShadow = true;
  brazierGroup.add(bStand);
  const bBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.26, 0.28, 10), ironMat);
  bBowl.position.y = 0.72;
  bBowl.castShadow = true;
  brazierGroup.add(bBowl);
  const brazierFlameMat = createProceduralFlameMaterial();
  brazierFlameMat.uniforms.uIntensity.value = 0.88;
  const brazierFlameGroup = new THREE.Group();
  brazierFlameGroup.position.set(0, 0.80, 0);
  const bfGeo = new THREE.PlaneGeometry(0.56, 0.72);
  bfGeo.translate(0, 0.36, 0);
  for (let i = 0; i < 3; i++) {
    const bf = new THREE.Mesh(bfGeo, brazierFlameMat);
    bf.rotation.y = (i / 3) * Math.PI;
    brazierFlameGroup.add(bf);
  }
  brazierGroup.add(brazierFlameGroup);
  const bLight = new THREE.PointLight(0xff8c38, 2.8, 10.5, 2.0);
  bLight.position.set(0, 1.20, 0);
  brazierGroup.add(bLight);
  colliderGrid?.addCircle(brazierX, brazierZ, 0.55);
  group.add(brazierGroup);

  // ---------------------------------------------------------------------------
  // 4. East Radio Shed Exterior Field-Fault Reset Box
  // ---------------------------------------------------------------------------
  const resetX = LANDMARKS.radioTower.x - 4.0;
  const resetZ = LANDMARKS.radioTower.z + 2.2;
  const resetY = getTerrainHeight(resetX, resetZ);
  const radioResetBoxPos = new THREE.Vector3(resetX, resetY + 1.35, resetZ);

  const resetGroup = new THREE.Group();
  resetGroup.name = 'RadioFieldResetBox';
  resetGroup.position.set(resetX, resetY, resetZ);
  const rPost = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.9, 0.16), ironMat);
  rPost.position.y = 0.7;
  resetGroup.add(rPost);
  const rBox = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.65, 0.28), new THREE.MeshStandardMaterial({ color: 0x454e52, roughness: 0.55, metalness: 0.6 }));
  rBox.position.y = 1.38;
  rBox.castShadow = true;
  resetGroup.add(rBox);
  const resetLedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.4, 0.45) });
  const resetLed = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), resetLedMat);
  resetLed.position.set(0, 1.56, 0.16);
  resetGroup.add(resetLed);
  const resetLight = new THREE.PointLight(0x4ef080, 1.2, 6.0, 2.0);
  resetLight.position.set(0, 1.62, 0.35);
  resetGroup.add(resetLight);
  colliderGrid?.addCircle(resetX, resetZ, 0.45);
  group.add(resetGroup);

  // Subtle fuel drop-off pulse ring right by the Generator Shed door
  const genRefuelX = COMPOUND_LAYOUT.generatorShed.x + 2.95;
  const genRefuelZ = COMPOUND_LAYOUT.generatorShed.z + 0.1;
  const genRefuelY = getTerrainHeight(genRefuelX, genRefuelZ);
  const generatorRefuelPos = new THREE.Vector3(genRefuelX, genRefuelY + 0.9, genRefuelZ);
  const fuelPulseMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.6, 0.65, 0.18),
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const fuelPulseRing = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.85, 24), fuelPulseMat);
  fuelPulseRing.rotation.x = -Math.PI / 2;
  fuelPulseRing.position.set(genRefuelX, genRefuelY + 0.06, genRefuelZ);
  group.add(fuelPulseRing);

  // ---------------------------------------------------------------------------
  // 5. Three Collectible Red Jerry Cans (Compound, North Dock, East Radio Shed)
  // ---------------------------------------------------------------------------
  const canConfigs: Array<{ id: FuelCanSpot['id']; label: string; x: number; z: number; rotY: number }> = [
    { id: 'compound_can', label: '[E] Pick Up Jerry Can', x: COMPOUND_LAYOUT.jeepBay.x + 2.6, z: COMPOUND_LAYOUT.jeepBay.z - 0.8, rotY: 0.4 },
    { id: 'dock_can', label: '[E] Pick Up Jerry Can', x: LANDMARKS.cabin.x + 4.8, z: LANDMARKS.cabin.z + 5.8, rotY: -0.5 },
    { id: 'radio_can', label: '[E] Pick Up Jerry Can', x: LANDMARKS.radioTower.x - 1.8, z: LANDMARKS.radioTower.z + 4.8, rotY: 0.8 },
  ];

  const fuelCans: FuelCanSpot[] = canConfigs.map((cfg) => {
    const mesh = createJerryCanMesh(jerryRedMat, ironMat);
    const cy = getTerrainHeight(cfg.x, cfg.z);
    mesh.position.set(cfg.x, cy, cfg.z);
    mesh.rotation.y = cfg.rotY;
    group.add(mesh);
    return {
      id: cfg.id,
      label: cfg.label,
      position: new THREE.Vector3(cfg.x, cy + 0.25, cfg.z),
      mesh,
    };
  });

  let faultActive = false;
  let fuelLow = false;

  return {
    group,
    fuelCans,
    generatorRefuelPos,
    brazierWorldPos,
    radioResetBoxPos,
    setFuelCanCollected(id, collected) {
      const can = fuelCans.find((c) => c.id === id);
      if (can) can.mesh.visible = !collected;
    },
    setBeaconFaultActive(active) {
      faultActive = active;
    },
    setGeneratorFuelLow(low) {
      fuelLow = low;
    },
    update(elapsedTime) {
      // Gentle procedural teardrop brazier flame flicker
      const flick = 0.90 + Math.sin(elapsedTime * 11.4) * 0.08 + Math.cos(elapsedTime * 19.7) * 0.05;
      brazierFlameMat.uniforms.uTime.value = elapsedTime;
      brazierFlameMat.uniforms.uDraft.value = 0.35;
      bLight.intensity = 2.8 * flick;

      // Radio field-fault reset LED pulses red/amber when active
      if (faultActive) {
        const p = Math.sin(elapsedTime * 7.5) > 0 ? 2.4 : 0.4;
        resetLedMat.color.setRGB(p, p * 0.18, p * 0.08);
        resetLight.color.setHex(0xff3e24);
        resetLight.intensity = 1.6 * (0.6 + 0.4 * Math.sin(elapsedTime * 7.5));
      } else {
        resetLedMat.color.setRGB(0.22, 1.35, 0.45);
        resetLight.color.setHex(0x4ef080);
        resetLight.intensity = 0.9;
      }

      // Warm pulsing drop-off ring at generator shed when fuel is low
      if (fuelLow) {
        const pulse = 0.32 + 0.25 * Math.sin(elapsedTime * 4.2);
        fuelPulseMat.opacity = pulse;
        const sc = 0.95 + 0.1 * Math.sin(elapsedTime * 4.2);
        fuelPulseRing.scale.setScalar(sc);
      } else {
        fuelPulseMat.opacity = 0;
      }
    },
    dispose() {
      signTextures.forEach((t) => t.dispose());
      group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          obj.dispose();
        }
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}
