/**
 * Ridge 9 — Valheim-Grade Dynamic Biome Atmosphere & Living Wildlife
 *
 * Adds:
 * - Seamless camera-centered biome particles (snowflakes in peaks, blowing ochre dust in desert,
 *   teal bog mist in swamp, sea spray at coast)
 * - Circling silhouette hawks/crows soaring over valley ridges & coastlines
 * - Chimney smoke wisps curling from the North Shore Cabin & lookout tower stovepipe
 * - Drifting golden pine needles/leaves fluttering around the lookout clearing
 * - Expanding calm fish ripple rings on the alpine lake surface
 */

import * as THREE from 'three';
import type { BiomeParticleMode } from './biomes';
import { LAKE_CENTER, LANDMARKS, TOWER_DECK_Y, TOWER_POS, WATER_LEVEL } from './constants';
import { mulberry32 } from './noise';

export interface BiomeAtmosphereFX {
  group: THREE.Group;
  update: (
    dt: number,
    elapsedTime: number,
    cameraPos: THREE.Vector3,
    mode: BiomeParticleMode,
    isNight: boolean,
  ) => void;
  dispose: () => void;
}

export function createBiomeAtmosphereFX(): BiomeAtmosphereFX {
  const group = new THREE.Group();
  group.name = 'BiomeAtmosphereFX';
  const rng = mulberry32(99104);

  // ---------------------------------------------------------------------------
  // 1. Camera-Centered Biome Particles (Snow / Desert Dust / Swamp Mist / Sea Spray)
  // ---------------------------------------------------------------------------
  const pCount = 120;
  const vol = 40.0;
  const volH = 20.0;
  const pBaseX = new Float32Array(pCount);
  const pBaseY = new Float32Array(pCount);
  const pBaseZ = new Float32Array(pCount);
  const pPhase = new Float32Array(pCount);
  const pSpeed = new Float32Array(pCount);
  for (let i = 0; i < pCount; i++) {
    pBaseX[i] = rng() * vol;
    pBaseY[i] = rng() * volH;
    pBaseZ[i] = rng() * vol;
    pPhase[i] = rng() * Math.PI * 2;
    pSpeed[i] = 0.65 + rng() * 0.85;
  }
  const pGeo = new THREE.PlaneGeometry(0.14, 0.14);
  const pMat = new THREE.MeshBasicMaterial({
    color: 0xeef5fc,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const pPoints = new THREE.InstancedMesh(pGeo, pMat, pCount);
  pPoints.frustumCulled = false;
  pPoints.visible = false;
  group.add(pPoints);

  // ---------------------------------------------------------------------------
  // 2. Circling Silhouette Hawks / Crows high over valley ridges
  // ---------------------------------------------------------------------------
  interface Bird {
    pivot: THREE.Group;
    leftWing: THREE.Mesh;
    rightWing: THREE.Mesh;
    cx: number;
    cz: number;
    cy: number;
    radius: number;
    speed: number;
    phase: number;
  }
  const birdMat = new THREE.MeshBasicMaterial({ color: 0x161b20, side: THREE.DoubleSide });
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([0, 0, -0.35, 1.35, 0.08, 0.12, 0, 0, 0.28]), 3),
  );
  const birds: Bird[] = [];
  for (let i = 0; i < 8; i++) {
    const pivot = new THREE.Group();
    const lw = new THREE.Mesh(wingGeo, birdMat);
    const rw = new THREE.Mesh(wingGeo, birdMat);
    rw.scale.x = -1;
    pivot.add(lw, rw);
    const sc = 0.85 + rng() * 0.55;
    pivot.scale.setScalar(sc);
    group.add(pivot);
    birds.push({
      pivot,
      leftWing: lw,
      rightWing: rw,
      cx: (rng() - 0.5) * 420,
      cz: -120 + (rng() - 0.5) * 320,
      cy: 62 + rng() * 58,
      radius: 42 + rng() * 88,
      speed: (0.14 + rng() * 0.18) * (rng() > 0.5 ? 1 : -1),
      phase: rng() * Math.PI * 2,
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Soft Chimney Smoke Wisps (North Cabin + Watchtower Stove Flue)
  // ---------------------------------------------------------------------------
  interface SmokePuff {
    mesh: THREE.Mesh;
    originX: number;
    originY: number;
    originZ: number;
    phase: number;
    speed: number;
  }
  const puffGeo = new THREE.SphereGeometry(0.65, 7, 5);
  const puffMat = new THREE.MeshBasicMaterial({
    color: 0xd8dce0,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
  });
  const smokePuffs: SmokePuff[] = [];
  const chimneys = [
    { x: TOWER_POS.x + 1.85, y: TOWER_DECK_Y + 4.45, z: TOWER_POS.z - 1.45, count: 9 },
    { x: LANDMARKS.cabin.x + 2.8, y: LANDMARKS.cabin.padY + 6.4, z: LANDMARKS.cabin.z - 1.2, count: 9 },
  ];
  for (const ch of chimneys) {
    for (let i = 0; i < ch.count; i++) {
      const m = new THREE.Mesh(puffGeo, puffMat);
      group.add(m);
      smokePuffs.push({
        mesh: m,
        originX: ch.x,
        originY: ch.y,
        originZ: ch.z,
        phase: i / ch.count,
        speed: 0.11 + rng() * 0.05,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Drifting Pine Needles / Golden Leaves near clearing
  // ---------------------------------------------------------------------------
  const leafCount = 90;
  const leafGeo = new THREE.PlaneGeometry(0.14, 0.07);
  const leafMat = new THREE.MeshBasicMaterial({
    color: 0x9e7d43,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
  });
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
  const leafMeta = Array.from({ length: leafCount }, () => ({
    ox: (rng() - 0.5) * 40,
    oy: rng() * 14,
    oz: (rng() - 0.5) * 40,
    speed: 0.55 + rng() * 0.85,
    phase: rng() * Math.PI * 2,
  }));
  leaves.frustumCulled = false;
  group.add(leaves);

  // ---------------------------------------------------------------------------
  // 5. Calm Lake Fish Ripple Rings
  // ---------------------------------------------------------------------------
  const ringGeo = new THREE.RingGeometry(0.6, 0.76, 20);
  ringGeo.rotateX(-Math.PI / 2);
  const fishRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number; speed: number }> = [];
  for (let i = 0; i < 6; i++) {
    const rMat = new THREE.MeshBasicMaterial({
      color: 0xdbeeff,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const m = new THREE.Mesh(ringGeo, rMat);
    m.position.set(
      LAKE_CENTER.x + (rng() - 0.5) * 260,
      WATER_LEVEL + 0.08,
      LAKE_CENTER.z + (rng() - 0.5) * 140,
    );
    group.add(m);
    fishRings.push({ mesh: m, mat: rMat, phase: rng(), speed: 0.22 + rng() * 0.14 });
  }

  // Hoisted scratch objects
  const tmpMat4 = new THREE.Matrix4();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const tmpScale = new THREE.Vector3(1, 1, 1);
  const targetColor = new THREE.Color();

  let curOpacity = 0;
  let curFall = 1.8;
  let curDrift = 1.6;
  let curSize = 4.2;

  return {
    group,
    update(dt, elapsedTime, cameraPos, mode, isNight) {
      const safeDt = Math.max(0, Math.min(dt, 0.05));
      const k = 1 - Math.exp(-2.2 * safeDt);

      let tgtOp = 0.0;
      let tgtFall = 1.5;
      let tgtDrift = 1.5;
      let tgtSize = 4.0;
      if (mode === 'snow') {
        targetColor.setHex(isNight ? 0x9db8d6 : 0xf2f7fc);
        tgtOp = 0.78;
        tgtFall = 2.6;
        tgtDrift = 2.1;
        tgtSize = 5.4;
      } else if (mode === 'dust') {
        targetColor.setHex(isNight ? 0x7d6b52 : 0xdcb985);
        tgtOp = 0.42;
        tgtFall = 0.35;
        tgtDrift = 6.2;
        tgtSize = 6.8;
      } else if (mode === 'mist') {
        targetColor.setHex(isNight ? 0x3b5856 : 0x7fa39c);
        tgtOp = 0.24;
        tgtFall = 0.12;
        tgtDrift = 1.1;
        tgtSize = 18.0;
      } else if (mode === 'spray') {
        targetColor.setHex(isNight ? 0x6f8ca6 : 0xd0e4f2);
        tgtOp = 0.34;
        tgtFall = 0.65;
        tgtDrift = 4.4;
        tgtSize = 4.8;
      } else {
        targetColor.setHex(0xdcebf7);
      }

      curOpacity += (tgtOp - curOpacity) * k;
      curFall += (tgtFall - curFall) * k;
      curDrift += (tgtDrift - curDrift) * k;
      curSize += (tgtSize - curSize) * k;

      pMat.color.lerp(targetColor, Math.max(0, Math.min(1, k)));
      pMat.opacity = Math.max(0, Math.min(1, curOpacity * 0.72));
      pPoints.visible = curOpacity > 0.02;
      if (pPoints.visible) {
        const halfV = vol * 0.5;
        const halfH = volH * 0.5;
        const qScale = Math.max(0.5, Math.min(2.6, curSize * 0.14));
        for (let i = 0; i < pCount; i++) {
          const sp = pSpeed[i];
          const ph = pPhase[i];
          const wx = pBaseX[i] + elapsedTime * curDrift * sp + Math.sin(elapsedTime * 1.1 + ph) * 1.4;
          const wy = pBaseY[i] - elapsedTime * curFall * sp;
          const wz = pBaseZ[i] + elapsedTime * curDrift * 0.4 * sp + Math.cos(elapsedTime * 0.9 + ph) * 1.1;
          tmpPos.set(
            cameraPos.x + ((((wx - cameraPos.x + halfV) % vol) + vol) % vol) - halfV,
            cameraPos.y + ((((wy - cameraPos.y + halfH) % volH) + volH) % volH) - halfH,
            cameraPos.z + ((((wz - cameraPos.z + halfV) % vol) + vol) % vol) - halfV,
          );
          tmpEuler.set(elapsedTime * 0.9 + ph, elapsedTime * 1.3 + ph, ph);
          tmpQuat.setFromEuler(tmpEuler);
          tmpScale.setScalar(qScale * sp);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          pPoints.setMatrixAt(i, tmpMat4);
        }
        pPoints.instanceMatrix.needsUpdate = true;
        tmpScale.set(1, 1, 1);
      }

      // Update circling silhouette birds
      for (const b of birds) {
        const a = b.phase + elapsedTime * b.speed;
        const bx = b.cx + Math.cos(a) * b.radius;
        const bz = b.cz + Math.sin(a) * b.radius;
        const by = b.cy + Math.sin(elapsedTime * 0.6 + b.phase) * 3.5;
        b.pivot.position.set(bx, by, bz);
        b.pivot.rotation.y = -a + (b.speed > 0 ? Math.PI : 0);
        const flap = Math.sin(elapsedTime * 4.2 + b.phase * 5.0) * 0.28 + 0.12;
        b.leftWing.rotation.z = flap;
        b.rightWing.rotation.z = -flap;
        b.pivot.visible = !isNight;
      }

      // Chimney smoke wisps
      puffMat.color.setHex(isNight ? 0x566478 : 0xdde1e5);
      for (const sp of smokePuffs) {
        const t = (sp.phase + elapsedTime * sp.speed) % 1.0;
        sp.mesh.position.set(
          sp.originX + t * 5.8 + Math.sin(elapsedTime * 1.1 + sp.phase * 6.0) * t * 1.4,
          sp.originY + t * 14.0,
          sp.originZ - t * 2.2,
        );
        sp.mesh.scale.setScalar(0.55 + t * 2.9);
      }

      // Drifting golden pine needles around camera
      leafMat.opacity = isNight ? 0.15 : 0.68;
      for (let i = 0; i < leafCount; i++) {
        const lm = leafMeta[i];
        const lx = cameraPos.x + ((((lm.ox + elapsedTime * 1.8 * lm.speed) % 40) + 60) % 40 - 20);
        const ly = cameraPos.y - 4 + ((((lm.oy - elapsedTime * 0.85 * lm.speed) % 14) + 28) % 14);
        const lz = cameraPos.z + ((((lm.oz + elapsedTime * 0.7 * lm.speed) % 40) + 60) % 40 - 20);
        tmpPos.set(lx, ly, lz);
        tmpEuler.set(elapsedTime * 1.5 + lm.phase, elapsedTime * 0.9 + lm.phase, lm.phase);
        tmpQuat.setFromEuler(tmpEuler);
        tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        leaves.setMatrixAt(i, tmpMat4);
      }
      leaves.instanceMatrix.needsUpdate = true;

      // Calm lake fish ripples
      for (const fr of fishRings) {
        const t = (fr.phase + elapsedTime * fr.speed) % 1.0;
        fr.mesh.scale.setScalar(0.6 + t * 6.8);
        fr.mat.opacity = Math.sin(t * Math.PI) * (isNight ? 0.14 : 0.28);
      }
    },
    dispose() {
      pGeo.dispose();
      pMat.dispose();
      wingGeo.dispose();
      birdMat.dispose();
      puffGeo.dispose();
      puffMat.dispose();
      leafGeo.dispose();
      leafMat.dispose();
      ringGeo.dispose();
      fishRings.forEach((f) => f.mat.dispose());
    },
  };
}
