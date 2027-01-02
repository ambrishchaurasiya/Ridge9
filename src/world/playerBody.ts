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
 * - Scales `Bip01 Head` to ~0.001 so eyeballs/helmet never clip the first-person camera.
 * - Keeps full-body `castShadow = true` so your real human shadow hits catwalk, stairs & ground.
 * - Shifts slightly backward (~0.20m) so looking down reveals your torso, boots & legs cleanly.
 * - Crossfades seamlessly between idle_breathe, walk, sprint, crouch, and sit_chair_idle (jeep!).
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
  // Normalize Rocketbox avatar height to realistic ~1.78m standing ranger
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  const scale = size.y > 0.1 ? 1.78 / size.y : 1.0;
  model.scale.setScalar(scale);
  model.position.y = -box.min.y * scale;

  let headBone: THREE.Object3D | null = null;
  let neckBone: THREE.Object3D | null = null;
  model.traverse((obj) => {
    if (obj.name === 'Bip01 Head') headBone = obj;
    if (obj.name === 'Bip01 Neck') neckBone = obj;
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      // Avoid premature frustum culling when standing right over the boots!
      obj.frustumCulled = false;
    }
  });

  // Hide head/neck right away for clean first-person view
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

  return {
    group,
    isLoaded: true,
    update(dt, footX, footY, footZ, yawRad, state, inVehicleCab) {
      const safeDt = Math.max(0, Math.min(dt, 0.05));

      if (state === 'sit') {
        switchAction('sit', 1.0);
        // Seat cleanly inside 4x4 cab or chase-view body
        group.position.set(footX, footY, footZ);
        group.rotation.y = yawRad;
        // Restore head/neck only when viewing jeep in 3rd-person chase cam
        const sc = inVehicleCab ? 0.001 : 1;
        if (headBone) headBone.scale.set(sc, sc, sc);
        if (neckBone) neckBone.scale.set(sc, sc, sc);
      } else {
        if (state === 'walk') switchAction('walk', 1.05);
        else if (state === 'sprint') switchAction('walk', 1.58);
        else if (state === 'crouch') switchAction('idle', 0.85);
        else switchAction('idle', 1.0);

        // Shift body behind eye line (~0.36m back) so looking straight down shows chest, arms, boots & legs cleanly!
        const backOffset = 0.36;
        const bx = Math.sin(yawRad) * backOffset;
        const bz = Math.cos(yawRad) * backOffset;
        const crouchDrop = state === 'crouch' ? -0.34 : 0.0;
        group.position.set(footX + bx, footY + crouchDrop, footZ + bz);
        // Rocketbox faces +Z; camera yaw=0 looks North (-Z), so add PI
        group.rotation.y = yawRad + Math.PI;
      }

      mixer.update(safeDt);
      if (state !== 'sit' || inVehicleCab) {
        hideHead();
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
