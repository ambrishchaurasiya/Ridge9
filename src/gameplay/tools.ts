import * as THREE from 'three';
import { createSearchlightConeMaterial } from '../shaders/searchlightShader';

export const DEFAULT_FOV = 60;
export const BINOCULAR_FOV = 15; // 4.0x optical zoom

export interface ToolsUpdateResult {
  fovScale: number;
  zoomAmount: number;
  swayPitch: number;
  swayYaw: number;
  searchlightOn: boolean;
  thermalAmount: number; // 0..1 smooth blend
  thermalActive: boolean;
  battery: number; // 0..100
  beamOrigin: THREE.Vector3;
  beamDir: THREE.Vector3;
}

export class LookoutTools {
  public searchlightOn = false;
  public thermalOn = false;
  public battery = 100;

  private readonly camera: THREE.PerspectiveCamera;
  private currentFov = DEFAULT_FOV;
  private searchlightIntensity = 0;
  private thermalBlend = 0;

  private readonly spotLight: THREE.SpotLight;
  private readonly spotTarget: THREE.Object3D;
  private readonly coneMesh: THREE.Mesh;
  private readonly coneMat: THREE.ShaderMaterial;
  private readonly coneGeo: THREE.CylinderGeometry;

  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpRayOrigin = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly coneAxis = new THREE.Vector3(0, -1, 0);
  private readonly coneLen = 140;
  private readonly raycaster = new THREE.Raycaster();
  private currentBeamDist = 140;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.camera = camera;

    this.spotLight = new THREE.SpotLight(0xfff0ce, 0, 260, Math.PI * 0.13, 0.52, 0.75);
    this.spotLight.castShadow = false;
    this.spotLight.shadow.mapSize.set(512, 512);
    this.spotLight.shadow.camera.near = 0.6;
    this.spotLight.shadow.camera.far = 160;
    this.spotLight.shadow.bias = -0.0008;
    this.spotLight.shadow.normalBias = 0.04;
    this.spotTarget = new THREE.Object3D();
    scene.add(this.spotLight, this.spotTarget);
    this.spotLight.target = this.spotTarget;

    this.coneGeo = new THREE.CylinderGeometry(0.18, 22.0, this.coneLen, 28, 1, true);
    this.coneGeo.translate(0, -this.coneLen * 0.5, 0);
    this.coneMat = createSearchlightConeMaterial();
    this.coneMesh = new THREE.Mesh(this.coneGeo, this.coneMat);
    this.coneMesh.name = 'SearchlightVolumetricCone';
    this.coneMesh.visible = false;
    this.coneMesh.renderOrder = 5;
    scene.add(this.coneMesh);
  }

  public setSearchlightShadows(enabled: boolean, mapSize = 512): void {
    this.spotLight.castShadow = enabled;
    if (enabled) {
      const clamped = Math.max(256, Math.min(1024, Math.round(mapSize)));
      if (this.spotLight.shadow.mapSize.x !== clamped) {
        this.spotLight.shadow.mapSize.set(clamped, clamped);
        if (this.spotLight.shadow.map) {
          this.spotLight.shadow.map.dispose();
          this.spotLight.shadow.map = null;
        }
        this.spotLight.shadow.needsUpdate = true;
      }
    }
  }

  public toggleSearchlight(): boolean {
    this.searchlightOn = !this.searchlightOn;
    return this.searchlightOn;
  }

  public setSearchlight(enabled: boolean): void {
    this.searchlightOn = enabled;
  }

  public toggleThermal(): boolean {
    if (!this.thermalOn && this.battery <= 4) {
      return false;
    }
    this.thermalOn = !this.thermalOn;
    return this.thermalOn;
  }

  public setThermal(enabled: boolean): void {
    this.thermalOn = enabled;
  }

  public rechargeBattery(amount: number): void {
    this.battery = Math.max(0, Math.min(100, this.battery + amount));
  }

  public getBeamOrigin(): THREE.Vector3 {
    return this.tmpOrigin;
  }

  public reset(): void {
    this.searchlightOn = false;
    this.searchlightIntensity = 0;
    this.thermalOn = false;
    this.battery = 100;
    this.thermalBlend = 0;
    this.currentBeamDist = this.coneLen;
    this.currentFov = DEFAULT_FOV;
    this.camera.fov = DEFAULT_FOV;
    this.camera.updateProjectionMatrix();
    this.spotLight.intensity = 0;
    this.coneMesh.visible = false;
  }

  public update(
    dt: number,
    elapsedTime: number,
    zoomHeld: boolean,
    rainIntensity = 0,
    mistStrength = 0.35,
    steadyHeld = false,
    occluders: THREE.Object3D[] = [],
    sprintFovOffset = 0,
  ): ToolsUpdateResult {
    const clampedDt = Math.min(dt, 0.05);

    // Thermal Scope battery drain while active
    if (this.thermalOn) {
      this.battery = Math.max(0, this.battery - clampedDt * 5.8);
      if (this.battery <= 0.1) {
        this.thermalOn = false;
      }
    }
    const targetThermal = this.thermalOn ? 1 : 0;
    this.thermalBlend += (targetThermal - this.thermalBlend) * (1 - Math.exp(-11 * clampedDt));

    // Smooth FOV interpolation for binoculars (+ subtle sprint FOV boost!)
    const targetFov = zoomHeld ? BINOCULAR_FOV : DEFAULT_FOV + sprintFovOffset;
    const fovBlend = 1 - Math.exp(-10.5 * clampedDt);
    this.currentFov += (targetFov - this.currentFov) * fovBlend;

    if (Math.abs(this.camera.fov - this.currentFov) > 0.01) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    const zoomAmount = Math.max(
      0,
      Math.min(1, (DEFAULT_FOV - this.currentFov) / (DEFAULT_FOV - BINOCULAR_FOV)),
    );
    const fovScale = this.currentFov / DEFAULT_FOV;

    // Holding Shift while zoomed steadies breathing sway
    const steadyScale = zoomHeld && steadyHeld ? 0.15 : 1.0;
    const swayAmt = zoomAmount * 0.0022 * steadyScale;
    const swayPitch =
      swayAmt * (Math.sin(elapsedTime * 1.15) * 0.72 + Math.sin(elapsedTime * 2.31) * 0.28);
    const swayYaw =
      swayAmt * (Math.cos(elapsedTime * 0.87) * 0.65 + Math.sin(elapsedTime * 1.73) * 0.35);

    const targetInt = this.searchlightOn ? 1 : 0;
    this.searchlightIntensity += (targetInt - this.searchlightIntensity) * (1 - Math.exp(-12 * clampedDt));

    this.camera.getWorldDirection(this.tmpDir);

    this.tmpRight.set(-this.tmpDir.z, 0, this.tmpDir.x);
    if (this.tmpRight.lengthSq() > 0.0001) {
      this.tmpRight.normalize();
    } else {
      this.tmpRight.set(1, 0, 0);
    }

    // Raycast forward against solid walls/roof/furniture/terrain so searchlight NEVER pierces walls
    let hitDist = this.coneLen;
    if (this.searchlightIntensity > 0.01 && occluders.length > 0) {
      this.tmpRayOrigin.copy(this.camera.position).addScaledVector(this.tmpDir, 0.18);
      this.raycaster.set(this.tmpRayOrigin, this.tmpDir);
      this.raycaster.near = 0.05;
      this.raycaster.far = this.coneLen + 0.5;
      const hits = this.raycaster.intersectObjects(occluders, false);
      if (hits.length > 0) {
        hitDist = Math.max(0.15, hits[0].distance + 0.18);
      }
    }

    // Keep beam & SpotLight safely on the viewer's side of any close wall
    const forwardOffset = Math.min(0.62, Math.max(0.08, hitDist - 0.35));
    const rightOffset = hitDist < 1.2 ? 0.06 : 0.22;
    this.tmpOrigin
      .copy(this.camera.position)
      .addScaledVector(this.tmpDir, forwardOffset)
      .addScaledVector(this.tmpRight, rightOffset);
    this.tmpOrigin.y -= 0.08;

    const maxConeReach = Math.max(0.4, Math.min(this.coneLen, hitDist - forwardOffset));
    this.currentBeamDist += (maxConeReach - this.currentBeamDist) * (1 - Math.exp(-26 * clampedDt));

    this.spotLight.position.copy(this.tmpOrigin);
    this.spotTarget.position.copy(this.tmpOrigin).addScaledVector(this.tmpDir, Math.min(90, Math.max(2, this.currentBeamDist + 2)));
    // When beam terminates cleanly against a solid wall, clamp light distance tightly so zero bleed hits behind the wall
    this.spotLight.distance = hitDist < this.coneLen - 2 ? Math.max(1.2, hitDist + 0.6) : 260;
    this.spotLight.intensity = this.searchlightIntensity * (58 + rainIntensity * 14);

    this.coneMat.uniforms.uTime.value = elapsedTime;
    this.coneMat.uniforms.uIntensity.value = this.searchlightIntensity;
    this.coneMat.uniforms.uRainIntensity.value = rainIntensity;
    this.coneMat.uniforms.uMistStrength.value = mistStrength;
    this.coneMesh.visible = this.searchlightIntensity > 0.01 && maxConeReach > 0.45;
    if (this.coneMesh.visible) {
      this.coneMesh.position.copy(this.tmpOrigin);
      this.tmpQuat.setFromUnitVectors(this.coneAxis, this.tmpDir);
      this.coneMesh.quaternion.copy(this.tmpQuat);
      const scaleY = Math.max(0.005, Math.min(1, this.currentBeamDist / this.coneLen));
      const scaleXZ = 0.28 + 0.72 * scaleY;
      this.coneMesh.scale.set(scaleXZ, scaleY, scaleXZ);
    }

    return {
      fovScale,
      zoomAmount,
      swayPitch,
      swayYaw,
      searchlightOn: this.searchlightOn,
      thermalAmount: this.thermalBlend,
      thermalActive: this.thermalOn,
      battery: this.battery,
      beamOrigin: this.tmpOrigin,
      beamDir: this.tmpDir,
    };
  }

  public dispose(): void {
    this.coneGeo.dispose();
    this.coneMat.dispose();
    this.spotLight.removeFromParent();
    this.spotTarget.removeFromParent();
    this.coneMesh.removeFromParent();
  }
}
