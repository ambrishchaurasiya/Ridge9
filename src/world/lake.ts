import * as THREE from 'three';
import type { TimeOfDayPreset } from '../engine/lighting';
import { createWaterMaterial } from '../shaders/waterShader';
import { LAKE_CENTER, LAKE_RADIUS_X, LAKE_RADIUS_Z, WATER_LEVEL } from './constants';
import { getTerrainHeight } from './terrain';

export interface LakeBundle {
  mesh: THREE.Mesh;
  update: (elapsedTime: number) => void;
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

  return {
    mesh,
    update(elapsedTime: number) {
      material.uniforms.uTime.value = elapsedTime;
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
      geometry.dispose();
      material.dispose();
    },
  };
}
