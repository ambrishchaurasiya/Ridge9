import * as THREE from 'three';
import { createSkyMaterial } from '../shaders/skyShader';

export interface SkyBundle {
  mesh: THREE.Mesh;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

export function createSkyDome(sunDirection: THREE.Vector3): SkyBundle {
  const geometry = new THREE.SphereGeometry(1550, 48, 28);
  const material = createSkyMaterial(sunDirection);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'SkyDome';
  mesh.frustumCulled = false;

  return {
    mesh,
    update(elapsedTime: number) {
      material.uniforms.uTime.value = elapsedTime;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
