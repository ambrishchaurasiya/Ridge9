import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { LoadedCC0Assets } from '../engine/assetLoader';
import { getWorldHeight } from './biomes';

export interface StalkerActorBundle {
  group: THREE.Group;
  isLoaded: boolean;
  setActive: (active: boolean, x?: number, z?: number) => void;
  update: (dt: number, elapsedTime: number, playerPos: THREE.Vector3) => void;
  dispose: () => void;
}

/**
 * Creepy Rigged Stalker / Missing Ranger Entity powered by MIT Microsoft Rocketbox
 * (`stalker_dark.glb` + shared `idle_breathe` / `idle_look_around` Bip01 animations).
 *
 * Darkened weathered coat + subtle eerie breathing + slow head/torso tracking toward
 * the player when watching just past the flashlight beam edge in fog and rain!
 */
export function createStalkerActor(assets: LoadedCC0Assets): StalkerActorBundle {
  const group = new THREE.Group();
  group.name = 'RiggedStalkerEntity';
  group.visible = false;

  const avatarGltf = assets.characters.stalker_dark;
  const animsGltf = assets.characters.anims_male;

  if (!avatarGltf) {
    return {
      group,
      isLoaded: false,
      setActive() {},
      update() {},
      dispose() {},
    };
  }

  const model = cloneSkinned(avatarGltf.scene) as THREE.Group;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  // Slightly tall eerie proportion (~1.96m!)
  const scale = size.y > 0.1 ? 1.96 / size.y : 1.0;
  model.scale.setScalar(scale);
  model.position.y = -box.min.y * scale;

  let headBone: THREE.Object3D | null = null;
  let spineBone: THREE.Object3D | null = null;
  model.traverse((obj) => {
    const key = obj.name.replace(/[\s_.-]/g, '').toLowerCase();
    if (key === 'bip01head') headBone = obj;
    if (key === 'bip01spine1') spineBone = obj;
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      // Clone & darken coat/material for eerie weathered Missing Ranger silhouette
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const darkMats = mats.map((m) => {
        const cm = m.clone();
        if (cm instanceof THREE.MeshStandardMaterial) {
          cm.color.multiplyScalar(0.32);
          cm.roughness = Math.min(1, cm.roughness + 0.18);
        }
        return cm;
      });
      obj.material = Array.isArray(obj.material) ? darkMats : darkMats[0];
    }
  });

  group.add(model);

  // Faint eerie pale eye glints visible barely inside fog/flashlight edge
  const eyeGeo = new THREE.SphereGeometry(0.018, 6, 6);
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.25, 1.35, 1.55) });
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.035, 1.76, 0.11);
  eyeR.position.set(0.035, 1.76, 0.11);
  group.add(eyeL, eyeR);

  const mixer = new THREE.AnimationMixer(model);
  if (animsGltf && animsGltf.animations.length > 0) {
    const clip =
      animsGltf.animations.find((c) => c.name === 'idle_breathe') ??
      animsGltf.animations.find((c) => c.name === 'idle_look_around') ??
      animsGltf.animations[0];
    const act = mixer.clipAction(clip);
    act.timeScale = 0.72; // Unnaturally slow breathing
    act.play();
  }

  let curActive = false;

  return {
    group,
    isLoaded: true,
    setActive(active, x, z) {
      curActive = active;
      group.visible = active;
      if (active && x !== undefined && z !== undefined) {
        group.position.set(x, getWorldHeight(x, z) - 0.04, z);
      }
    },
    update(dt, elapsedTime, playerPos) {
      if (!curActive) return;
      const safeDt = Math.max(0, Math.min(dt, 0.05));
      mixer.update(safeDt);

      // Slowly stare & turn torso toward player
      const dx = playerPos.x - group.position.x;
      const dz = playerPos.z - group.position.z;
      const targetYaw = Math.atan2(dx, dz);
      const diff = Math.atan2(Math.sin(targetYaw - group.rotation.y), Math.cos(targetYaw - group.rotation.y));
      group.rotation.y += diff * (1 - Math.exp(-1.4 * safeDt));

      if (spineBone) {
        spineBone.rotation.x += Math.sin(elapsedTime * 1.15) * 0.015;
      }
      if (headBone) {
        headBone.rotation.z = Math.sin(elapsedTime * 0.65) * 0.09; // Unsettling slight head tilt
      }
    },
    dispose() {
      mixer.stopAllAction();
      eyeGeo.dispose();
      eyeMat.dispose();
      model.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose());
        }
      });
    },
  };
}
