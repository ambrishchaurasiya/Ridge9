import * as THREE from 'three';
import type { InputState } from '../engine/input';
import { TOWER_DECK_Y, TOWER_POS, getCompassCardinal, getSectorFromWorldXZ } from '../world/constants';
import { getTerrainHeight } from '../world/terrain';
import { TOWER_COLLISION, type ColliderBox } from '../world/tower';

export const PLAYER_EYE_HEIGHT = 1.66;
export const PLAYER_RADIUS = 0.28;
const MOVE_SPEED = 4.2;
const ACCEL = 14.0;
const BASE_MOUSE_SENS = 0.0021;
const MIN_PITCH = -Math.PI * 0.44;
const MAX_PITCH = Math.PI * 0.42;

export interface PlayerTelemetry {
  headingDeg: number;
  cardinal: string;
  sector: string;
  x: number;
  y: number;
  z: number;
  pitchDeg: number;
}

export class PlayerController {
  public readonly camera: THREE.PerspectiveCamera;
  public yaw = 0; // 0 = looking North (-Z) straight over the desk & lake toward the cabin
  public pitch = -0.055; // Slight natural downward gaze across the valley
  public sensitivityScale = 1.0;
  public invertY = false;

  private posX: number = TOWER_POS.x;
  private posZ: number = TOWER_POS.z + 0.35; // Center-south inside cabin facing North
  private velX = 0;
  private velZ = 0;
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
    // headingDeg = 0 (N), 90 (E), 180 (S), 270 (W) -> yaw = -headingRad
    this.yaw = -(yawDeg * Math.PI) / 180;
    this.pitch = (pitchDeg * Math.PI) / 180;
    this.velX = 0;
    this.velZ = 0;
    this.resolveCollisions();
    this.syncCamera(0, 0, 0);
  }

  public update(dt: number, input: InputState, swayPitch = 0, swayYaw = 0): void {
    const clampedDt = Math.min(dt, 0.05);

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

    // Move slightly slower while peering through binoculars
    const targetSpeed = input.zoomHeld ? MOVE_SPEED * 0.48 : MOVE_SPEED;
    const blend = 1 - Math.exp(-ACCEL * clampedDt);
    this.velX += (inputX * targetSpeed - this.velX) * blend;
    this.velZ += (inputZ * targetSpeed - this.velZ) * blend;

    // Sub-step movement and collision so lateral/diagonal strafing cannot tunnel through walls
    const subSteps = clampedDt > 0.02 ? 3 : 2;
    const stepDt = clampedDt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      this.posX += this.velX * stepDt;
      this.posZ += this.velZ * stepDt;
      this.resolveCollisions();
    }

    const speed = Math.hypot(this.velX, this.velZ);
    if (speed > 0.15) {
      this.bobTimer += clampedDt * (speed * 2.15);
    } else {
      this.bobTimer += clampedDt * 0.5;
    }
    const bobOffset = speed > 0.15 ? Math.sin(this.bobTimer) * 0.032 * Math.min(1, speed / MOVE_SPEED) : 0;

    this.syncCamera(bobOffset, swayPitch, swayYaw);
  }

  private resolveCollisions(): void {
    const r = PLAYER_RADIUS;
    const maxCatwalk = TOWER_COLLISION.catwalkHalfSize - r;

    // 3 iterative passes prevent corner snagging between wall + railing + desk
    for (let iter = 0; iter < 3; iter++) {
      // Constrain strictly to square exterior catwalk railings
      this.posX = Math.max(-maxCatwalk, Math.min(maxCatwalk, this.posX));
      this.posZ = Math.max(-maxCatwalk, Math.min(maxCatwalk, this.posZ));

      // Push out of cabin wall segments (with open doorway on South) and furniture
      for (const box of TOWER_COLLISION.wallColliders) {
        this.pushOutOfBox(box, r);
      }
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
      // Center somehow inside box: push out along nearest edge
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
      TOWER_DECK_Y + PLAYER_EYE_HEIGHT + bobOffset,
      this.posZ,
    );
    this.camera.rotation.set(this.pitch + swayPitch, this.yaw + swayYaw, 0, 'YXZ');
  }

  public getTelemetry(): PlayerTelemetry {
    this.camera.getWorldDirection(this.rayDir);
    const headingDeg = ((Math.atan2(this.rayDir.x, -this.rayDir.z) * 180) / Math.PI + 360) % 360;
    const cardinal = getCompassCardinal(headingDeg);

    // Lightweight terrain march along camera look ray to estimate which sector (A1-D4) player is observing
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
