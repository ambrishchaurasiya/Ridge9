import * as THREE from 'three';
import type { TimeOfDayPreset } from '../engine/lighting';
import { createWaterMaterial } from '../shaders/waterShader';
import { LAKE_CENTER, LAKE_RADIUS_X, LAKE_RADIUS_Z, WATER_LEVEL } from './constants';
import { getTerrainHeight } from './terrain';

export interface LakeBundle {
  mesh: THREE.Mesh;
  update: (elapsedTime: number) => void;
  setWeather: (rainIntensity: number, windStrength: number, lightningFlash: number) => void;
  setHeightFog: (colorHex: number, density: number, topY: number) => void;
  setReflectionsEnabled: (enabled: boolean) => void;
  setReflectionScale: (scale: number) => void;
  setSize: (width: number, height: number) => void;
  renderReflection: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    hideDuringReflection?: THREE.Object3D[],
  ) => void;
  applyMood: (preset: TimeOfDayPreset, keyDirection: THREE.Vector3) => void;
  dispose: () => void;
}

export function createLake(
  sunDirection: THREE.Vector3,
  fogColor: THREE.Color,
  fogDensity: number,
): LakeBundle {
  const width = LAKE_RADIUS_X * 2.55;
  const depth = LAKE_RADIUS_Z * 2.65;
  const geometry = new THREE.PlaneGeometry(width, depth, 96, 64);
  geometry.rotateX(-Math.PI / 2);

  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const depths = new Float32Array(pos.count);

  for (let i = 0; i < pos.count; i++) {
    const worldX = pos.getX(i) + LAKE_CENTER.x;
    const worldZ = pos.getZ(i) + LAKE_CENTER.z;
    const terrainY = getTerrainHeight(worldX, worldZ);
    depths[i] = WATER_LEVEL - terrainY;
  }

  geometry.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));

  const material = createWaterMaterial(sunDirection, fogColor, fogDensity);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'CentralLake';
  mesh.position.set(LAKE_CENTER.x, WATER_LEVEL, LAKE_CENTER.z);
  mesh.renderOrder = 2;

  // Dynamic resolution planar reflection render target scaled by Graphics Quality tier
  let reflScale = 0.5;
  let lastW = window.innerWidth;
  let lastH = Math.max(1, window.innerHeight);
  let reflRT = new THREE.WebGLRenderTarget(
    Math.max(128, Math.floor(lastW * reflScale)),
    Math.max(72, Math.floor(lastH * reflScale)),
    {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    },
  );
  material.uniforms.uReflMap.value = reflRT.texture;
  material.uniforms.uUsePlanarRefl.value = 1.0;

  let reflectionsEnabled = true;
  const reflCam = new THREE.PerspectiveCamera();
  const biasMatrix = new THREE.Matrix4().set(
    0.5, 0.0, 0.0, 0.5,
    0.0, 0.5, 0.0, 0.5,
    0.0, 0.0, 0.5, 0.5,
    0.0, 0.0, 0.0, 1.0,
  );
  const reflMatrix = material.uniforms.uReflMatrix.value as THREE.Matrix4;
  const tmpTarget = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const tmpFrustum = new THREE.Frustum();
  const tmpFrustumMatrix = new THREE.Matrix4();
  const tmpLakeSphere = new THREE.Sphere();
  const clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_LEVEL + 0.12);
  const prevClipPlanes: THREE.Plane[] = [];

  return {
    mesh,
    update(elapsedTime: number) {
      material.uniforms.uTime.value = elapsedTime;
    },
    setWeather(rainIntensity: number, windStrength: number, lightningFlash: number) {
      material.uniforms.uRainIntensity.value = rainIntensity;
      material.uniforms.uWindStrength.value = windStrength;
      material.uniforms.uLightningFlash.value = lightningFlash;
    },
    setHeightFog(colorHex: number, density: number, topY: number) {
      (material.uniforms.uHeightFogColor.value as THREE.Color).setHex(colorHex);
      material.uniforms.uHeightFogDensity.value = density;
      material.uniforms.uHeightFogTop.value = topY;
    },
    setReflectionsEnabled(enabled: boolean) {
      reflectionsEnabled = enabled;
      material.uniforms.uUsePlanarRefl.value = enabled ? 1.0 : 0.0;
    },
    setReflectionScale(scale: number) {
      reflScale = Math.max(0.2, Math.min(1.0, scale));
      const rw = Math.max(128, Math.floor(lastW * reflScale));
      const rh = Math.max(72, Math.floor(lastH * reflScale));
      reflRT.setSize(rw, rh);
    },
    setSize(w: number, h: number) {
      lastW = Math.max(1, w);
      lastH = Math.max(1, h);
      const rw = Math.max(128, Math.floor(lastW * reflScale));
      const rh = Math.max(72, Math.floor(lastH * reflScale));
      reflRT.setSize(rw, rh);
    },
    renderReflection(
      renderer: THREE.WebGLRenderer,
      scene: THREE.Scene,
      camera: THREE.PerspectiveCamera,
      hideDuringReflection?: THREE.Object3D[],
    ) {
      if (!reflectionsEnabled) {
        material.uniforms.uUsePlanarRefl.value = 0.0;
        return;
      }

      // Skip reflection pass when camera is below water or far away in outer biomes
      if (camera.position.y <= WATER_LEVEL + 0.1) {
        material.uniforms.uUsePlanarRefl.value = 0.0;
        return;
      }
      const ldx = camera.position.x - LAKE_CENTER.x;
      const ldz = camera.position.z - LAKE_CENTER.z;
      if (ldx * ldx + ldz * ldz > 680 * 680) {
        material.uniforms.uUsePlanarRefl.value = 0.0;
        return;
      }

      // Frustum-cull planar reflection when lake is completely behind/outside camera view
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      camera.updateMatrixWorld();
      tmpFrustumMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      tmpFrustum.setFromProjectionMatrix(tmpFrustumMatrix);
      tmpLakeSphere.copy(mesh.geometry.boundingSphere!).applyMatrix4(mesh.matrixWorld);
      if (!tmpFrustum.intersectsSphere(tmpLakeSphere)) {
        material.uniforms.uUsePlanarRefl.value = 0.0;
        return;
      }

      // Build mirrored virtual camera across horizontal plane y = WATER_LEVEL
      reflCam.fov = camera.fov;
      reflCam.aspect = camera.aspect;
      reflCam.near = camera.near;
      reflCam.far = camera.far;
      reflCam.updateProjectionMatrix();

      camera.getWorldDirection(tmpDir);
      tmpUp.set(0, 1, 0).applyQuaternion(camera.quaternion);

      reflCam.position.set(
        camera.position.x,
        2 * WATER_LEVEL - camera.position.y,
        camera.position.z,
      );
      tmpTarget.copy(camera.position).addScaledVector(tmpDir, 40.0);
      tmpTarget.y = 2 * WATER_LEVEL - tmpTarget.y;
      reflCam.up.set(tmpUp.x, -tmpUp.y, tmpUp.z).normalize();
      reflCam.lookAt(tmpTarget);
      reflCam.updateMatrixWorld();

      reflMatrix.copy(biasMatrix);
      reflMatrix.multiply(reflCam.projectionMatrix);
      reflMatrix.multiply(reflCam.matrixWorldInverse);

      const prevVis = mesh.visible;
      mesh.visible = false;
      const hiddenStates: boolean[] = [];
      if (hideDuringReflection) {
        for (const obj of hideDuringReflection) {
          hiddenStates.push(obj.visible);
          obj.visible = false;
        }
      }

      const prevRT = renderer.getRenderTarget();
      const prevShadowAuto = renderer.shadowMap.autoUpdate;
      prevClipPlanes.length = 0;
      for (const p of renderer.clippingPlanes) prevClipPlanes.push(p);

      renderer.shadowMap.autoUpdate = false;
      renderer.clippingPlanes = [clipPlane];
      renderer.setRenderTarget(reflRT);
      renderer.clear(true, true, false);
      renderer.render(scene, reflCam);

      renderer.setRenderTarget(prevRT);
      renderer.clippingPlanes = prevClipPlanes;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      mesh.visible = prevVis;
      if (hideDuringReflection) {
        for (let i = 0; i < hideDuringReflection.length; i++) {
          hideDuringReflection[i].visible = hiddenStates[i];
        }
      }

      material.uniforms.uUsePlanarRefl.value = 1.0;
    },
    applyMood(preset: TimeOfDayPreset, keyDirection: THREE.Vector3) {
      const u = material.uniforms;
      (u.uSunDir.value as THREE.Vector3).copy(keyDirection);
      (u.uFogColor.value as THREE.Color).setHex(preset.fog.color);
      u.uFogDensity.value = preset.fog.density;
      (u.uShallowColor.value as THREE.Color).setHex(preset.water.shallow);
      (u.uDeepColor.value as THREE.Color).setHex(preset.water.deep);
      (u.uReflHorizon.value as THREE.Color).setHex(preset.water.reflHorizon);
      (u.uReflZenith.value as THREE.Color).setHex(preset.water.reflZenith);
      (u.uSpecColor.value as THREE.Color).setHex(preset.water.specColor);
      u.uSpecStrength.value = preset.water.specStrength;
    },
    dispose() {
      reflRT.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
