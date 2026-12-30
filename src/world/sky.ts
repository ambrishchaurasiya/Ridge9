import * as THREE from 'three';
import { createSkyMaterial } from '../shaders/skyShader';

export interface SkyBundle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  iblScene: THREE.Scene;
  update: (elapsedTime: number) => void;
  setBloodMoon: (amount: number) => void;
  dispose: () => void;
}

export function createSkyDome(sunDirection: THREE.Vector3): SkyBundle {
  const geometry = new THREE.SphereGeometry(1550, 48, 28);
  const material = createSkyMaterial(sunDirection);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'SkyDome';
  mesh.frustumCulled = false;

  // Lightweight cloned sky scene baked into PMREMGenerator on preset changes
  const iblScene = new THREE.Scene();
  const iblGeo = new THREE.SphereGeometry(60, 24, 16);
  const iblMesh = new THREE.Mesh(iblGeo, material);
  iblScene.add(iblMesh);

  return {
    mesh,
    material,
    iblScene,
    update(elapsedTime: number) {
      material.uniforms.uTime.value = elapsedTime;
    },
    setBloodMoon(amount: number) {
      const a = Math.max(0, Math.min(1, amount));
      material.uniforms.uMoonScale.value = 1.0 + a * 1.45;
      material.uniforms.uBloodMoon.value = a;
    },
    dispose() {
      iblGeo.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
