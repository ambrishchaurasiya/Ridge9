import * as THREE from 'three';
import type { InputState } from '../engine/input';
import { TOWER_DECK_Y, TOWER_GROUND_Y, TOWER_POS, getCompassCardinal, getSectorFromWorldXZ } from '../world/constants';
import { LANDINGS, STAIR_GAP, STAIR_RAMPS, sampleTowerSurfaceY } from '../world/stairsLayout';
import { getTerrainHeight } from '../world/terrain';
import { TOWER_COLLISION, type ColliderBox } from '../world/tower';

export const PLAYER_EYE_HEIGHT = 1.66;
export const PLAYER_CROUCH_HEIGHT = 1.05;
export const PLAYER_RADIUS = 0.28;
const MOVE_SPEED = 4.2;
const SPRINT_MULTIPLIER = 1.7;
const CROUCH_MULTIPLIER = 0.56;
const ACCEL = 14.0;
const JUMP_VELOCITY = 6.2;
const GRAVITY = 18.5;
const BASE_MOUSE_SENS = 0.0021;
const MIN_PITCH = -Math.PI * 0.44;
const MAX_PITCH = Math.PI * 0.42;
const COMPOUND_MAX_RADIUS = 108;

// Tower footing piers at ground level so player cannot walk straight through concrete bases
const TOWER_GROUND_PIERS: ColliderBox[] = [
  { minX: -4.1, maxX: -2.9, minZ: -4.1, maxZ: -2.9 },
  { minX: 2.9, maxX: 4.1, minZ: -4.1, maxZ: -2.9 },
  { minX: -4.1, maxX: -2.9, minZ: 2.9, maxZ: 4.1 },
  { minX: 2.9, maxX: 4.1, minZ: 2.9, maxZ: 4.1 },
];

export interface PlayerTelemetry {
  headingDeg: number;
  cardinal: string;
  sector: string;
  x: number;
  y: number;
  z: number;
  pitchDeg: number;
}

export interface PlayerMoveResult {
  surface: 'wood' | 'ground';
  speed: number;
  crouching: boolean;
  grounded: boolean;
  hitBoundary: boolean;
  footY: number;
}

export interface PlayerUpdateOptions {
  doorOpen: boolean;
  compoundColliders?: ColliderBox[];
}

export class PlayerController {
  public readonly camera: THREE.PerspectiveCamera;
  public yaw = 0; // 0 = looking North (-Z) straight over the desk & lake toward the cabin
  public pitch = -0.055; // Slight natural downward gaze across the valley
  public sensitivityScale = 1.0;
  public invertY = false;

  private posX: number = TOWER_POS.x;
  private posZ: number = TOWER_POS.z + 0.35; // Center-south inside cabin facing North
  private footY: number = TOWER_DECK_Y;
  private velX = 0;
  private velZ = 0;
  private velY = 0;
  private grounded = true;
  private currentSurface: 'wood' | 'ground' = 'wood';
  private currentEyeHeight = PLAYER_EYE_HEIGHT;
  private crouching = false;
  private wasJumpHeld = false;
  private hitBoundary = false;
  private bobTimer = 0;

  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    this.camera.rotation.order = 'YXZ';
    this.syncCamera(0, 0, 0);
  }

  public applyLookDelta(dx: number, dy: number, fovScale: number): void {
    const sens = BASE_MOUSE_SENS * this.sensitivityScale * fovScale;
    const ySign = this.invertY ? -1 : 1;
    this.yaw -= dx * sens;
    this.pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, this.pitch - dy * sens * ySign));
  }

  public setPose(x: number, z: number, yawDeg: number, pitchDeg: number): void {
    this.posX = x;
    this.posZ = z;
    this.footY = TOWER_DECK_Y;
    this.velX = 0;
    this.velZ = 0;
    this.velY = 0;
    this.grounded = true;
    this.crouching = false;
    this.currentEyeHeight = PLAYER_EYE_HEIGHT;
    this.currentSurface = 'wood';
    // headingDeg = 0 (N), 90 (E), 180 (S), 270 (W) -> yaw = -headingRad
    this.yaw = -(yawDeg * Math.PI) / 180;
    this.pitch = (pitchDeg * Math.PI) / 180;
    this.resolveCollisions(true, []);
    this.syncCamera(0, 0, 0);
  }

  public setFullPose(
    x: number,
    footY: number,
    z: number,
    yawDeg: number,
    pitchDeg: number,
    crouching = false,
  ): void {
    this.posX = x;
    this.posZ = z;
    this.footY = footY;
    this.velX = 0;
    this.velZ = 0;
    this.velY = 0;
    this.crouching = crouching;
    this.currentEyeHeight = crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_EYE_HEIGHT;
    this.yaw = -(yawDeg * Math.PI) / 180;
    this.pitch = (pitchDeg * Math.PI) / 180;
    const sample = sampleTowerSurfaceY(this.posX, this.posZ, this.footY + 0.35, getTerrainHeight(this.posX, this.posZ));
    this.currentSurface = sample.surface;
    this.grounded = Math.abs(this.footY - sample.y) < 0.2;
    this.syncCamera(0, 0, 0);
  }

  public getFootPosition(): { x: number; y: number; z: number; crouching: boolean; surface: 'wood' | 'ground' } {
    return {
      x: this.posX,
      y: this.footY,
      z: this.posZ,
      crouching: this.crouching,
      surface: this.currentSurface,
    };
  }

  public update(
    dt: number,
    input: InputState,
    swayPitch = 0,
    swayYaw = 0,
    options: PlayerUpdateOptions = { doorOpen: false },
  ): PlayerMoveResult {
    const clampedDt = Math.min(dt, 0.05);
    this.hitBoundary = false;

    // Horizontal forward/right from current yaw
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    this.forwardVec.set(-sinY, 0, -cosY);
    this.rightVec.set(cosY, 0, -sinY);

    let inputX = 0;
    let inputZ = 0;
    if (input.forward) {
      inputX += this.forwardVec.x;
      inputZ += this.forwardVec.z;
    }
    if (input.backward) {
      inputX -= this.forwardVec.x;
      inputZ -= this.forwardVec.z;
    }
    if (input.right) {
      inputX += this.rightVec.x;
      inputZ += this.rightVec.z;
    }
    if (input.left) {
      inputX -= this.rightVec.x;
      inputZ -= this.rightVec.z;
    }

    const inputLen = Math.hypot(inputX, inputZ);
    if (inputLen > 0.001) {
      inputX /= inputLen;
      inputZ /= inputLen;
    }

    this.crouching = input.crouch;
    const targetEye = this.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_EYE_HEIGHT;
    this.currentEyeHeight += (targetEye - this.currentEyeHeight) * (1 - Math.exp(-12.5 * clampedDt));

    let speedMult = 1.0;
    if (input.zoomHeld) {
      speedMult = 0.48;
    } else if (this.crouching) {
      speedMult = CROUCH_MULTIPLIER;
    } else if (input.sprint && inputLen > 0.1) {
      speedMult = SPRINT_MULTIPLIER;
    }
    const targetSpeed = MOVE_SPEED * speedMult;
    const blend = 1 - Math.exp(-ACCEL * clampedDt);
    this.velX += (inputX * targetSpeed - this.velX) * blend;
    this.velZ += (inputZ * targetSpeed - this.velZ) * blend;

    // Jump edge trigger
    const jumpPressed = input.jump && !this.wasJumpHeld;
    this.wasJumpHeld = input.jump;
    if (jumpPressed && this.grounded && !input.zoomHeld) {
      this.velY = JUMP_VELOCITY;
      this.grounded = false;
    }

    // Apply gravity
    if (!this.grounded) {
      this.velY -= GRAVITY * clampedDt;
    }

    // Sub-step horizontal movement & collisions
    const subSteps = clampedDt > 0.02 ? 3 : 2;
    const stepDt = clampedDt / subSteps;
    const compoundColliders = options.compoundColliders ?? [];
    for (let s = 0; s < subSteps; s++) {
      this.posX += this.velX * stepDt;
      this.posZ += this.velZ * stepDt;
      this.resolveCollisions(options.doorOpen, compoundColliders);
    }

    // Vertical surface sampling (deck / landings / switchback ramps / valley terrain)
    this.footY += this.velY * clampedDt;
    const groundY = getTerrainHeight(this.posX, this.posZ);
    const sample = sampleTowerSurfaceY(this.posX, this.posZ, this.footY, groundY);
    this.currentSurface = sample.surface;

    if (this.footY <= sample.y + (this.grounded ? 0.55 : 0.02) && this.velY <= 0.1) {
      // Smoothly snap down onto ramps & floors when walking, or land cleanly from jump
      if (this.grounded && sample.y < this.footY) {
        const snapBlend = 1 - Math.exp(-26 * clampedDt);
        this.footY += (sample.y - this.footY) * snapBlend;
        if (Math.abs(this.footY - sample.y) < 0.03) this.footY = sample.y;
      } else {
        this.footY = sample.y;
      }
      this.velY = 0;
      this.grounded = true;
    } else if (this.footY > sample.y + 0.08) {
      this.grounded = false;
    }

    // Never fall beneath actual terrain
    if (this.footY < groundY) {
      this.footY = groundY;
      this.velY = 0;
      this.grounded = true;
    }

    const speed = Math.hypot(this.velX, this.velZ);
    if (speed > 0.15 && this.grounded) {
      this.bobTimer += clampedDt * (speed * (this.crouching ? 1.8 : 2.15));
    } else {
      this.bobTimer += clampedDt * 0.5;
    }
    const bobAmp = this.crouching ? 0.012 : input.zoomHeld ? 0.008 : 0.032;
    const bobOffset =
      speed > 0.15 && this.grounded
        ? Math.sin(this.bobTimer) * bobAmp * Math.min(1.25, speed / MOVE_SPEED)
        : 0;

    this.syncCamera(bobOffset, swayPitch, swayYaw);

    return {
      surface: this.currentSurface,
      speed,
      crouching: this.crouching,
      grounded: this.grounded,
      hitBoundary: this.hitBoundary,
      footY: this.footY,
    };
  }

  private resolveCollisions(doorOpen: boolean, compoundColliders: ColliderBox[]): void {
    const r = PLAYER_RADIUS;
    const onTowerDeck = this.footY >= TOWER_DECK_Y - 1.65;

    if (onTowerDeck) {
      const maxCatwalk = TOWER_COLLISION.catwalkHalfSize - r;
      for (let iter = 0; iter < 3; iter++) {
        // Allow stepping straight out the SE catwalk stair gap onto Landing 0!
        const inStairGapX = this.posX >= STAIR_GAP.minX + 0.14 && this.posX <= STAIR_GAP.maxX - 0.14;
        const onLanding0OrBelow = inStairGapX && this.posZ >= TOWER_COLLISION.catwalkHalfSize - r - 0.05;

        this.posX = Math.max(-maxCatwalk, Math.min(maxCatwalk, this.posX));
        if (this.posZ < -maxCatwalk) this.posZ = -maxCatwalk;
        if (!inStairGapX && this.posZ > maxCatwalk) {
          this.posZ = maxCatwalk;
        } else if (onLanding0OrBelow) {
          // Keep safely inside Landing 0 width while exiting the catwalk
          this.posX = Math.max(LANDINGS[0].minX + r * 0.65, Math.min(LANDINGS[0].maxX - r * 0.65, this.posX));
        }

        // Push out of cabin walls and interior furniture
        for (const box of TOWER_COLLISION.wallColliders) {
          this.pushOutOfBox(box, r);
        }
        if (!doorOpen) {
          this.pushOutOfBox(TOWER_COLLISION.doorBox, r);
        }
      }
      return;
    }

    // Check if currently navigating the 3-flight switchback stairs / landings
    if (this.footY > TOWER_GROUND_Y + 0.35) {
      let matched = false;
      // Union lateral containment across whichever landing/ramp the player occupies
      let uMinX = Infinity;
      let uMaxX = -Infinity;
      let uMinZ = Infinity;
      let uMaxZ = -Infinity;
      for (const l of LANDINGS) {
        if (
          this.posX >= l.minX - 0.35 &&
          this.posX <= l.maxX + 0.35 &&
          this.posZ >= l.minZ - 0.35 &&
          this.posZ <= l.maxZ + 0.35 &&
          Math.abs(this.footY - l.y) < 1.8
        ) {
          uMinX = Math.min(uMinX, l.minX + r * 0.65);
          uMaxX = Math.max(uMaxX, l.maxX - r * 0.65);
          uMinZ = Math.min(uMinZ, l.minZ + r * 0.55);
          uMaxZ = Math.max(uMaxZ, l.maxZ - r * 0.55);
          matched = true;
        }
      }
      for (const ramp of STAIR_RAMPS) {
        const t = Math.max(0, Math.min(1, (this.posZ - ramp.zAtHigh) / (ramp.zAtLow - ramp.zAtHigh)));
        const ry = ramp.yHigh + (ramp.yLow - ramp.yHigh) * t;
        if (
          this.posX >= ramp.minX - 0.35 &&
          this.posX <= ramp.maxX + 0.35 &&
          this.posZ >= ramp.minZ - 0.35 &&
          this.posZ <= ramp.maxZ + 0.35 &&
          Math.abs(this.footY - ry) < 1.8
        ) {
          uMinX = Math.min(uMinX, ramp.minX + r * 0.65);
          uMaxX = Math.max(uMaxX, ramp.maxX - r * 0.65);
          uMinZ = Math.min(uMinZ, ramp.minZ - 0.5);
          uMaxZ = Math.max(uMaxZ, ramp.maxZ + 0.5);
          matched = true;
        }
      }
      if (matched && uMinX <= uMaxX) {
        this.posX = Math.max(uMinX, Math.min(uMaxX, this.posX));
        this.posZ = Math.max(uMinZ, Math.min(uMaxZ, this.posZ));
      }
      return;
    }

    // Ground clearing compound collisions & soft wilderness radius
    for (let iter = 0; iter < 2; iter++) {
      for (const pier of TOWER_GROUND_PIERS) {
        this.pushOutOfBox(pier, r);
      }
      for (const box of compoundColliders) {
        this.pushOutOfBox(box, r);
      }
    }

    const dist = Math.hypot(this.posX - TOWER_POS.x, this.posZ - TOWER_POS.z);
    if (dist > COMPOUND_MAX_RADIUS) {
      const scale = COMPOUND_MAX_RADIUS / dist;
      this.posX = TOWER_POS.x + (this.posX - TOWER_POS.x) * scale;
      this.posZ = TOWER_POS.z + (this.posZ - TOWER_POS.z) * scale;
      this.hitBoundary = true;
    }
  }

  private pushOutOfBox(box: ColliderBox, radius: number): void {
    const closestX = Math.max(box.minX, Math.min(this.posX, box.maxX));
    const closestZ = Math.max(box.minZ, Math.min(this.posZ, box.maxZ));

    const dx = this.posX - closestX;
    const dz = this.posZ - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq >= radius * radius) return;

    if (distSq > 0.000001) {
      const dist = Math.sqrt(distSq);
      const push = radius - dist;
      this.posX += (dx / dist) * push;
      this.posZ += (dz / dist) * push;
    } else {
      const penLeft = Math.abs(this.posX - box.minX);
      const penRight = Math.abs(box.maxX - this.posX);
      const penTop = Math.abs(this.posZ - box.minZ);
      const penBottom = Math.abs(box.maxZ - this.posZ);
      const minPen = Math.min(penLeft, penRight, penTop, penBottom);
      if (minPen === penLeft) this.posX = box.minX - radius;
      else if (minPen === penRight) this.posX = box.maxX + radius;
      else if (minPen === penTop) this.posZ = box.minZ - radius;
      else this.posZ = box.maxZ + radius;
    }
  }

  private syncCamera(bobOffset: number, swayPitch: number, swayYaw: number): void {
    this.camera.position.set(
      this.posX,
      this.footY + this.currentEyeHeight + bobOffset,
      this.posZ,
    );
    this.camera.rotation.set(this.pitch + swayPitch, this.yaw + swayYaw, 0, 'YXZ');
  }

  public getTelemetry(): PlayerTelemetry {
    this.camera.getWorldDirection(this.rayDir);
    const headingDeg = ((Math.atan2(this.rayDir.x, -this.rayDir.z) * 180) / Math.PI + 360) % 360;
    const cardinal = getCompassCardinal(headingDeg);

    let sampleX = this.camera.position.x + this.rayDir.x * 360;
    let sampleZ = this.camera.position.z + this.rayDir.z * 360;
    for (let dist = 40; dist <= 720; dist += 18) {
      const px = this.camera.position.x + this.rayDir.x * dist;
      const py = this.camera.position.y + this.rayDir.y * dist;
      const pz = this.camera.position.z + this.rayDir.z * dist;
      if (py <= getTerrainHeight(px, pz) + 0.5) {
        sampleX = px;
        sampleZ = pz;
        break;
      }
    }

    return {
      headingDeg,
      cardinal,
      sector: getSectorFromWorldXZ(sampleX, sampleZ),
      x: this.camera.position.x,
      y: this.camera.position.y,
      z: this.camera.position.z,
      pitchDeg: (this.pitch * 180) / Math.PI,
    };
  }
}
