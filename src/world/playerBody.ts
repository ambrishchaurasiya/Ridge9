import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { LoadedCC0Assets } from '../engine/assetLoader';

export type PlayerBodyAnimState = 'idle' | 'walk' | 'sprint' | 'crouch' | 'sit';

export interface PlayerBodyBundle {
  group: THREE.Group;
  isLoaded: boolean;
  update: (
    dt: number,
    footX: number,
    footY: number,
    footZ: number,
    yawRad: number,
    state: PlayerBodyAnimState,
    inVehicleCab: boolean,
  ) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

/**
 * True First-Person Ranger Body powered by MIT Microsoft Rocketbox (`ranger_fire.glb`)
 * and shared `Bip01` animations (`rocketbox-anims-male.glb`, 81/81 bone match!).
 *
 * Milestone 16 Alignment Fix:
 * - Rocketbox `idle_breathe` / `walk` clips stand in a diagonal contrapposto stance (~25-35° twist!).
 * - Measures live horizontal shoulder axis (`Bip01 L Clavicle` -> `Bip01 R Clavicle`) every frame
 *   and counter-rotates `group.rotation.y` so chest, belt, legs & boots face DEAD STRAIGHT AHEAD
 *   along the camera forward vector with zero sideways twist!
 * - Scales `Bip01 Head` and `Bip01 Neck` to 0.001 in FP mode so nothing clips when looking down (-85°).
 */
export function createPlayerBody(assets: LoadedCC0Assets): PlayerBodyBundle {
  const group = new THREE.Group();
  group.name = 'FirstPersonRangerBody';

  const avatarGltf = assets.characters.ranger_fire;
  const animsGltf = assets.characters.anims_male;

  if (!avatarGltf) {
    return {
      group,
      isLoaded: false,
      update() {},
      setVisible() {},
      dispose() {},
    };
  }

  const model = cloneSkinned(avatarGltf.scene) as THREE.Group;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  const scale = size.y > 0.1 ? 1.78 / size.y : 1.0;
  model.scale.setScalar(scale);
  model.position.y = -box.min.y * scale;

  let headBone: THREE.Object3D | null = null;
  let neckBone: THREE.Object3D | null = null;
  let leftClav: THREE.Object3D | null = null;
  let rightClav: THREE.Object3D | null = null;
  let pelvisBone: THREE.Object3D | null = null;
  model.traverse((obj) => {
    const key = obj.name.replace(/[\s_.-]/g, '').toLowerCase();
    if (key === 'bip01head') headBone = obj;
    if (key === 'bip01neck') neckBone = obj;
    if (key === 'bip01lclavicle') leftClav = obj;
    if (key === 'bip01rclavicle') rightClav = obj;
    if (key === 'bip01pelvis') pelvisBone = obj;
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
    }
  });

  const hideHead = () => {
    if (headBone) headBone.scale.set(0.001, 0.001, 0.001);
    if (neckBone) neckBone.scale.set(0.001, 0.001, 0.001);
  };
  hideHead();

  group.add(model);

  const mixer = new THREE.AnimationMixer(model);
  const actions: Partial<Record<'idle' | 'walk' | 'sit', THREE.AnimationAction>> = {};
  if (animsGltf && animsGltf.animations.length > 0) {
    const findClip = (name: string) =>
      animsGltf.animations.find((c) => c.name.toLowerCase() === name.toLowerCase());
    const idleClip = findClip('idle_breathe') ?? findClip('idle');
    const walkClip = findClip('walk') ?? findClip('stroll');
    const sitClip = findClip('sit_chair_idle') ?? findClip('sit_table_idle') ?? idleClip;

    if (idleClip) actions.idle = mixer.clipAction(idleClip);
    if (walkClip) actions.walk = mixer.clipAction(walkClip);
    if (sitClip) actions.sit = mixer.clipAction(sitClip);
  }

  let activeAction: THREE.AnimationAction | null = null;
  let activeKey: 'idle' | 'walk' | 'sit' | null = null;
  if (actions.idle) {
    actions.idle.play();
    activeAction = actions.idle;
    activeKey = 'idle';
  }

  const switchAction = (target: 'idle' | 'walk' | 'sit', timeScale: number) => {
    const next = actions[target];
    if (!next) return;
    next.timeScale = timeScale;
    if (activeAction === next && activeKey === target) return;
    next.reset().setEffectiveWeight(1).play();
    if (activeAction) {
      next.crossFadeFrom(activeAction, 0.22, false);
    }
    activeAction = next;
    activeKey = target;
  };

  // Scratch vectors (zero per-frame allocations)
  const tmpL = new THREE.Vector3();
  const tmpR = new THREE.Vector3();
  const tmpPelvis = new THREE.Vector3();
  const tmpInv = new THREE.Matrix4();
  let smoothedTwistCorrection = 0;
  let loggedBonesOnce = false;

  return {
    group,
    isLoaded: true,
    update(dt, footX, footY, footZ, yawRad, state, inVehicleCab) {
      const safeDt = Math.max(0, Math.min(dt, 0.05));

      if (state === 'sit') {
        switchAction('sit', 1.0);
        model.rotation.y = 0;
        model.position.x = 0;
        model.position.z = 0;
        group.position.set(footX, footY, footZ);
        group.rotation.y = yawRad;
        const sc = inVehicleCab ? 0.001 : 1;
        if (headBone) headBone.scale.set(sc, sc, sc);
        if (neckBone) neckBone.scale.set(sc, sc, sc);
        mixer.update(safeDt);
        return;
      }

      if (state === 'walk') switchAction('walk', 1.05);
      else if (state === 'sprint') switchAction('walk', 1.58);
      else if (state === 'crouch') switchAction('idle', 0.85);
      else switchAction('idle', 1.0);

      mixer.update(safeDt);
      hideHead();

      // Keep body cleanly behind eye line so looking down shows shoulders, chest, thighs & boots
      const backOffset = state === 'crouch' ? 0.28 : 0.22;
      const bx = Math.sin(yawRad) * backOffset;
      const bz = Math.cos(yawRad) * backOffset;
      const crouchDrop = state === 'crouch' ? -0.34 : 0.0;
      group.position.set(footX + bx, footY + crouchDrop, footZ + bz);
      // Rocketbox faces +Z; camera yaw=0 looks North (-Z), so add PI
      group.rotation.y = yawRad + Math.PI;
      group.updateMatrixWorld(true);

      // Temporarily restore neck scale ONLY for the matrix read because Rocketbox parents
      // clavicles under/near Neck — then hide head/neck cleanly before rendering!
      if (headBone) headBone.scale.set(1, 1, 1);
      if (neckBone) neckBone.scale.set(1, 1, 1);

      // Measure shoulder twist inside model-neutral group space and counter-rotate dead straight ahead!
      model.rotation.y = 0;
      model.position.x = 0;
      model.position.z = 0;
      model.updateMatrixWorld(true);

      if (leftClav && rightClav) {
        tmpInv.copy(group.matrixWorld).invert();
        leftClav.getWorldPosition(tmpL).applyMatrix4(tmpInv);
        rightClav.getWorldPosition(tmpR).applyMatrix4(tmpInv);
        // When Rocketbox faces +Z, LEFT shoulder is +X, RIGHT shoulder is -X.
        // Vector (R -> L) should point along (+1, 0, 0).
        const sx = tmpL.x - tmpR.x;
        const sz = tmpL.z - tmpR.z;
        if (Math.hypot(sx, sz) > 0.02) {
          // Rocketbox Bip01 clavicles sit along local +Z at rest (~90° in group space).
          // Measure dynamic twist delta relative to that rest axis so idle/walk leans cancel cleanly!
          const rawTwist = Math.atan2(sz, sx);
          let delta = rawTwist - Math.PI * 0.5;
          while (delta > Math.PI) delta -= Math.PI * 2;
          while (delta < -Math.PI) delta += Math.PI * 2;
          if (Math.abs(delta) < 0.85) {
            smoothedTwistCorrection = delta;
          }
          model.rotation.y = smoothedTwistCorrection;
          model.updateMatrixWorld(true);
        }
      } else if (import.meta.env.DEV && !loggedBonesOnce) {
        loggedBonesOnce = true;
        console.log('[DEV][FPBODY] missing clavicles');
      }

      // Now hide head & neck cleanly so zero jaw/collar clips the camera!
      hideHead();

      // Re-center pelvis directly beneath camera axis so body never drifts left/right when pitching -85°!
      if (pelvisBone) {
        tmpInv.copy(group.matrixWorld).invert();
        pelvisBone.getWorldPosition(tmpPelvis).applyMatrix4(tmpInv);
        model.position.x = -tmpPelvis.x;
        model.position.z = -tmpPelvis.z;
      }
    },
    setVisible(visible: boolean) {
      group.visible = visible;
    },
    dispose() {
      mixer.stopAllAction();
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
