import * as THREE from 'three';
import type { InputState } from '../engine/input';
import { OUTER_EXPLORE_LIMIT, getWorldHeight, getWorldNormal } from '../world/biomes';
import type { SpatialColliderGrid } from '../world/colliders';
import { TOWER_DECK_Y, TOWER_GROUND_Y, TOWER_POS, WATER_LEVEL, getCompassCardinal, getSectorFromWorldXZ } from '../world/constants';
import { LANDINGS, STAIR_GAP, STAIR_RAMPS, sampleTowerSurfaceY } from '../world/stairsLayout';
import { TOWER_COLLISION, type ColliderBox } from '../world/tower';

export const PLAYER_EYE_HEIGHT = 1.66;
export const PLAYER_CROUCH_HEIGHT = 1.05;
export const PLAYER_RADIUS = 0.28;
export type PlayerGait = 'crouch' | 'walk' | 'sprint';

const MOVE_SPEED = 4.2;
const SPRINT_MULTIPLIER = 1.72;
const CROUCH_MULTIPLIER = 0.56;
const ACCEL = 14.5;
const AIR_ACCEL = 5.2;
const JUMP_VELOCITY = 6.35;
const GRAVITY = 19.0;
const COYOTE_TIME = 0.10;
const JUMP_BUFFER_TIME = 0.10;
const STAMINA_DRAIN_PER_SEC = 21.0;
const STAMINA_REGEN_PER_SEC = 18.0;
const STAMINA_REGEN_DELAY = 0.65;
const BASE_MOUSE_SENS = 0.0021;
const MIN_PITCH = -Math.PI * 0.44;
const MAX_PITCH = Math.PI * 0.42;
const WORLD_EXPLORE_RADIUS = OUTER_EXPLORE_LIMIT;

// Tower footing piers at ground level so player cannot walk through concrete bases
const TOWER_GROUND_PIERS: ColliderBox[] = [
  { minX: -4.15, maxX: -2.85, minZ: -4.15, maxZ: -2.85 },
  { minX: 2.85, maxX: 4.15, minZ: -4.15, maxZ: -2.85 },
  { minX: -4.15, maxX: -2.85, minZ: 2.85, maxZ: 4.15 },
  { minX: 2.85, maxX: 4.15, minZ: 2.85, maxZ: 4.15 },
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
  gait: PlayerGait;
  crouching: boolean;
  grounded: boolean;
  landed: boolean;
  impactStrength: number; // 0..1 scaled by peak fallSpeed
  stamina: number; // 0..100
  sprintFovOffset: number; // 0..4 degrees
  hitBoundary: boolean;
  footY: number;
}

export interface PlayerUpdateOptions {
  doorOpen: boolean;
  compoundColliders?: ColliderBox[];
  colliderGrid?: SpatialColliderGrid;
}

export class PlayerController {
  public readonly camera: THREE.PerspectiveCamera;
  public yaw = 0; // 0 = looking North (-Z)
  public pitch = -0.055;
  public sensitivityScale = 1.0;
  public invertY = false;

  private posX: number = TOWER_POS.x;
  private posZ: number = TOWER_POS.z + 0.35;
  private footY: number = TOWER_DECK_Y;
  private velX = 0;
  private velZ = 0;
  private velY = 0;
  private grounded = true;
  private coyoteTimer = COYOTE_TIME;
  private jumpBufferTimer = 0;
  private wasJumpHeld = false;
  private airTime = 0;
  private peakFallSpeed = 0;
  private landingDip = 0;
  private landingDipVel = 0;

  private stamina = 100;
  private staminaRegenWait = 0;
  private exhausted = false;
  private sprintBlend = 0;

  private currentSurface: 'wood' | 'ground' = 'wood';
  private currentEyeHeight = PLAYER_EYE_HEIGHT;
  private crouching = false;
  private hitBoundary = false;
  private bobTimer = 0;

  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();
  private readonly gridRes = { x: 0, z: 0, hit: false };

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
    this.coyoteTimer = COYOTE_TIME;
    this.jumpBufferTimer = 0;
    this.airTime = 0;
    this.peakFallSpeed = 0;
    this.landingDip = 0;
    this.landingDipVel = 0;
    this.crouching = false;
    this.currentEyeHeight = PLAYER_EYE_HEIGHT;
    this.currentSurface = 'wood';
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
    this.airTime = 0;
    this.peakFallSpeed = 0;
    this.landingDip = 0;
    this.landingDipVel = 0;
    this.crouching = crouching;
    this.currentEyeHeight = crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_EYE_HEIGHT;
    this.yaw = -(yawDeg * Math.PI) / 180;
    this.pitch = (pitchDeg * Math.PI) / 180;
    const sample = sampleTowerSurfaceY(this.posX, this.posZ, this.footY + 0.35, getWorldHeight(this.posX, this.posZ));
    this.currentSurface = sample.surface;
    this.grounded = Math.abs(this.footY - sample.y) < 0.2;
    this.coyoteTimer = this.grounded ? COYOTE_TIME : 0;
    this.syncCamera(0, 0, 0);
  }

  public getFootPosition(): { x: number; y: number; z: number; crouching: boolean; surface: 'wood' | 'ground'; grounded: boolean } {
    return {
      x: this.posX,
      y: this.footY,
      z: this.posZ,
      crouching: this.crouching,
      surface: this.currentSurface,
      grounded: this.grounded,
    };
  }

  public getStamina(): number {
    return this.stamina;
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

    // Stamina-backed sprint logic
    const wantsSprint = input.sprint && inputLen > 0.1 && !this.crouching && !input.zoomHeld;
    const isSprinting = wantsSprint && !this.exhausted && this.stamina > 1.0 && this.grounded;

    if (isSprinting) {
      this.stamina = Math.max(0, this.stamina - STAMINA_DRAIN_PER_SEC * clampedDt);
      this.staminaRegenWait = STAMINA_REGEN_DELAY;
      if (this.stamina <= 0.5) {
        this.exhausted = true;
      }
    } else {
      if (this.staminaRegenWait > 0) {
        this.staminaRegenWait -= clampedDt;
      } else {
        this.stamina = Math.min(100, this.stamina + STAMINA_REGEN_PER_SEC * clampedDt);
        if (this.exhausted && this.stamina >= 22) {
          this.exhausted = false;
        }
      }
    }

    let gait: PlayerGait = 'walk';
    let speedMult = 1.0;
    if (input.zoomHeld) {
      speedMult = 0.48;
      gait = 'crouch';
    } else if (this.crouching) {
      speedMult = CROUCH_MULTIPLIER;
      gait = 'crouch';
    } else if (isSprinting) {
      speedMult = SPRINT_MULTIPLIER;
      gait = 'sprint';
    }

    this.sprintBlend += ((isSprinting ? 1 : 0) - this.sprintBlend) * (1 - Math.exp(-8.5 * clampedDt));

    const targetSpeed = MOVE_SPEED * speedMult;
    const accelRate = this.grounded ? ACCEL : AIR_ACCEL;
    const blend = 1 - Math.exp(-accelRate * clampedDt);
    this.velX += (inputX * targetSpeed - this.velX) * blend;
    this.velZ += (inputZ * targetSpeed - this.velZ) * blend;

    // Coyote time & jump buffering for crisp, responsive jump feel
    if (this.grounded) {
      this.coyoteTimer = COYOTE_TIME;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - clampedDt);
    }

    const jumpPressed = input.jump && !this.wasJumpHeld;
    this.wasJumpHeld = input.jump;
    if (jumpPressed) {
      this.jumpBufferTimer = JUMP_BUFFER_TIME;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - clampedDt);
    }

    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0 && !input.zoomHeld) {
      this.velY = JUMP_VELOCITY;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.airTime = 0;
      this.peakFallSpeed = 0;
    }

    if (!this.grounded) {
      this.velY -= GRAVITY * clampedDt;
      this.airTime += clampedDt;
      if (this.velY < 0) {
        this.peakFallSpeed = Math.max(this.peakFallSpeed, -this.velY);
      }
    }

    // Sub-step horizontal movement & smooth sliding collisions
    const subSteps = clampedDt > 0.02 ? 3 : 2;
    const stepDt = clampedDt / subSteps;
    const compoundColliders = options.compoundColliders ?? [];
    for (let s = 0; s < subSteps; s++) {
      this.posX += this.velX * stepDt;
      this.posZ += this.velZ * stepDt;
      this.resolveCollisions(options.doorOpen, compoundColliders, options.colliderGrid);
    }

    // Vertical surface sampling
    const wasGrounded = this.grounded;
    this.footY += this.velY * clampedDt;
    const groundY = getWorldHeight(this.posX, this.posZ);
    const sample = sampleTowerSurfaceY(this.posX, this.posZ, this.footY, groundY);
    this.currentSurface = sample.surface;

    let landed = false;
    let impactStrength = 0;

    if (this.footY <= sample.y + (this.grounded ? 0.55 : 0.03) && this.velY <= 0.1) {
      if (!wasGrounded && this.airTime > 0.14) {
        landed = true;
        impactStrength = Math.max(0.22, Math.min(1.0, (this.peakFallSpeed - 2.0) / 10.5));
        this.landingDipVel -= impactStrength * 2.25;
      }
      if (this.grounded && sample.y > this.footY && sample.y - this.footY <= 0.42) {
        const upBlend = 1 - Math.exp(-28 * clampedDt);
        this.footY += (sample.y - this.footY) * upBlend;
        if (Math.abs(sample.y - this.footY) < 0.025) this.footY = sample.y;
      } else if (this.grounded && sample.y < this.footY) {
        const snapBlend = 1 - Math.exp(-26 * clampedDt);
        this.footY += (sample.y - this.footY) * snapBlend;
        if (Math.abs(this.footY - sample.y) < 0.03) this.footY = sample.y;
      } else {
        this.footY = sample.y;
      }
      this.velY = 0;
      this.grounded = true;
      this.airTime = 0;
      this.peakFallSpeed = 0;
    } else if (this.footY > sample.y + 0.09) {
      this.grounded = false;
    }

    // Clamp beneath terrain never possible
    if (this.footY < groundY) {
      if (!wasGrounded && this.airTime > 0.14) {
        landed = true;
        impactStrength = Math.max(0.22, Math.min(1.0, (this.peakFallSpeed - 2.0) / 10.5));
        this.landingDipVel -= impactStrength * 2.25;
      }
      this.footY = groundY;
      this.velY = 0;
      this.grounded = true;
      this.airTime = 0;
      this.peakFallSpeed = 0;
    }

    // Spring-damper landing dip & crisp recovery
    const springK = 120.0;
    const dampC = 16.0;
    this.landingDipVel += (-springK * this.landingDip - dampC * this.landingDipVel) * clampedDt;
    this.landingDip += this.landingDipVel * clampedDt;
    if (this.landingDip < -0.28) this.landingDip = -0.28;
    if (this.landingDip > 0.08) this.landingDip = 0.08;

    const speed = Math.hypot(this.velX, this.velZ);
    if (speed > 0.15 && this.grounded) {
      this.bobTimer += clampedDt * (speed * (isSprinting ? 2.4 : this.crouching ? 1.8 : 2.15));
    } else {
      this.bobTimer += clampedDt * 0.5;
    }
    const bobAmp = this.crouching ? 0.012 : input.zoomHeld ? 0.008 : isSprinting ? 0.052 : 0.030;
    const bobOffset =
      speed > 0.15 && this.grounded
        ? Math.sin(this.bobTimer) * bobAmp * Math.min(1.25, speed / MOVE_SPEED)
        : 0;

    this.syncCamera(bobOffset + this.landingDip, swayPitch, swayYaw);

    return {
      surface: this.currentSurface,
      speed,
      gait,
      crouching: this.crouching,
      grounded: this.grounded,
      landed,
      impactStrength,
      stamina: this.stamina,
      sprintFovOffset: this.sprintBlend * 4.0,
      hitBoundary: this.hitBoundary,
      footY: this.footY,
    };
  }

  private resolveCollisions(
    doorOpen: boolean,
    compoundColliders: ColliderBox[],
    colliderGrid?: SpatialColliderGrid,
  ): void {
    const r = PLAYER_RADIUS;
    const distFromTowerXZ = Math.hypot(this.posX - TOWER_POS.x, this.posZ - TOWER_POS.z);
    const onTowerDeck = distFromTowerXZ < 6.2 && this.footY >= TOWER_DECK_Y - 1.65;

    if (onTowerDeck) {
      const maxCatwalk = TOWER_COLLISION.catwalkHalfSize - r;
      for (let iter = 0; iter < 3; iter++) {
        const inStairGapX = this.posX >= STAIR_GAP.minX + 0.14 && this.posX <= STAIR_GAP.maxX - 0.14;
        const onLanding0OrBelow = inStairGapX && this.posZ >= TOWER_COLLISION.catwalkHalfSize - r - 0.05;

        this.posX = Math.max(-maxCatwalk, Math.min(maxCatwalk, this.posX));
        if (this.posZ < -maxCatwalk) this.posZ = -maxCatwalk;
        if (!inStairGapX && this.posZ > maxCatwalk) {
          this.posZ = maxCatwalk;
        } else if (onLanding0OrBelow) {
          this.posX = Math.max(LANDINGS[0].minX + r * 0.65, Math.min(LANDINGS[0].maxX - r * 0.65, this.posX));
        }

        for (const box of TOWER_COLLISION.wallColliders) {
          this.pushOutOfBox(box, r);
        }
        if (!doorOpen) {
          this.pushOutOfBox(TOWER_COLLISION.doorBox, r);
        }
      }
      return;
    }

    // Navigating the 3-flight switchback stairs / landings (ONLY within tower stair footprint!)
    if (distFromTowerXZ < 9.5 && this.footY > TOWER_GROUND_Y + 0.35 && this.footY < TOWER_DECK_Y + 1.5) {
      let matched = false;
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

    // Ground & valley exploration: tower piers + compound props + SpatialColliderGrid (trees, boulders, buildings, jeep)
    const prevX = this.posX;
    const prevZ = this.posZ;
    for (let iter = 0; iter < 2; iter++) {
      for (const pier of TOWER_GROUND_PIERS) {
        this.pushOutOfBox(pier, r);
      }
      for (const box of compoundColliders) {
        this.pushOutOfBox(box, r);
      }
      if (colliderGrid) {
        colliderGrid.resolveCircle(this.posX, this.posZ, r, true, this.gridRes);
        this.posX = this.gridRes.x;
        this.posZ = this.gridRes.z;
      }
    }

    // Keep player out of deep lake/ocean water
    const terrainHere = getWorldHeight(this.posX, this.posZ);
    if (terrainHere < WATER_LEVEL - 0.15) {
      this.posX = prevX;
      this.posZ = prevZ;
    } else {
      // Prevent climbing or slipping into sheer near-vertical cliff faces (slope > ~52°),
      // while allowing smooth downhill slide & full traversal of the 4 carved mountain passes.
      const prevH = getWorldHeight(prevX, prevZ);
      if (terrainHere > prevH + 0.02) {
        const slopeN = getWorldNormal(this.posX, this.posZ);
        if (slopeN.y < 0.62) {
          // Project motion perpendicular to horizontal normal (slide along cliff wall)
          const hLen = Math.hypot(slopeN.x, slopeN.z) || 1;
          const nx = slopeN.x / hLen;
          const nz = slopeN.z / hLen;
          const dx = this.posX - prevX;
          const dz = this.posZ - prevZ;
          const into = dx * nx + dz * nz;
          if (into < 0) {
            const slideX = prevX + (dx - nx * into);
            const slideZ = prevZ + (dz - nz * into);
            const slideH = getWorldHeight(slideX, slideZ);
            if (slideH <= prevH + 0.35 && getWorldNormal(slideX, slideZ).y >= 0.56) {
              this.posX = slideX;
              this.posZ = slideZ;
            } else {
              this.posX = prevX;
              this.posZ = prevZ;
            }
          } else {
            this.posX = prevX;
            this.posZ = prevZ;
          }
          // Damp velocity component pushing uphill into the rock wall
          const vInto = this.velX * nx + this.velZ * nz;
          if (vInto < 0) {
            this.velX -= nx * vInto;
            this.velZ -= nz * vInto;
          }
        }
      }
    }

    // Soft valley perimeter boundary
    const dist = Math.hypot(this.posX - TOWER_POS.x, this.posZ - TOWER_POS.z);
    if (dist > WORLD_EXPLORE_RADIUS) {
      const scale = WORLD_EXPLORE_RADIUS / dist;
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
      if (py <= getWorldHeight(px, pz) + 0.5) {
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
