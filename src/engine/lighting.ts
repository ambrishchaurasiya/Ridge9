import * as THREE from 'three';

export interface LightingRig {
  sunDirection: THREE.Vector3;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  cabinFillLight: THREE.PointLight;
  rimLight: THREE.DirectionalLight;
  fog: THREE.FogExp2;
  dispose: () => void;
}

/**
 * Temporary pleasant golden-hour lighting rig tailored for clear sightlines,
 * warm sunlit ridges, cool alpine shadows, and warm cabin legibility.
 */
export function createGoldenHourLighting(
  scene: THREE.Scene,
  towerCenter: THREE.Vector3,
  towerDeckY: number,
): LightingRig {
  // Sun in the WSW (~254° azimuth, ~15° elevation) for dramatic golden cross-light
  // across the lake, cabin, and east radio tower.
  const sunAzimuthRad = (254 * Math.PI) / 180;
  const sunElevationRad = (15 * Math.PI) / 180;

  // Direction pointing *toward* the sun (matches our heading math: N=-Z, E=+X)
  const sunDirection = new THREE.Vector3(
    Math.sin(sunAzimuthRad) * Math.cos(sunElevationRad),
    Math.sin(sunElevationRad),
    -Math.cos(sunAzimuthRad) * Math.cos(sunElevationRad),
  ).normalize();

  // Primary golden-hour sun light with crisp shadows covering the tower & promontory
  const sunLight = new THREE.DirectionalLight(0xffcb8c, 2.55);
  sunLight.position.copy(towerCenter).addScaledVector(sunDirection, 140);
  sunLight.target.position.set(towerCenter.x, towerDeckY - 4, towerCenter.z);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 40;
  sunLight.shadow.camera.far = 260;
  const shadowExtent = 34;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.055;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Sky-to-ground hemisphere bounce so shadows remain rich and readable (never black)
  const hemiLight = new THREE.HemisphereLight(0x9bc4e8, 0x8a6446, 1.15);
  scene.add(hemiLight);

  // Gentle cool opposite fill so shaded east/north tower faces & backlit West cliff show clean detail
  const rimLight = new THREE.DirectionalLight(0xaac7e8, 0.72);
  rimLight.position.copy(towerCenter).addScaledVector(sunDirection, -100);
  rimLight.position.y = towerDeckY + 45;
  rimLight.castShadow = false;
  scene.add(rimLight);

  // Cozy warm interior bounce light inside the lookout cabin
  const cabinFillLight = new THREE.PointLight(0xffd49b, 2.4, 14, 1.4);
  cabinFillLight.position.set(towerCenter.x, towerDeckY + 2.25, towerCenter.z - 0.35);
  cabinFillLight.castShadow = false;
  scene.add(cabinFillLight);

  // Atmospheric golden-peach horizon haze giving layered Firewatch mountain depth
  const fog = new THREE.FogExp2(0xdba97e, 0.00072);
  scene.fog = fog;

  return {
    sunDirection,
    sunLight,
    hemiLight,
    cabinFillLight,
    rimLight,
    fog,
    dispose() {
      scene.remove(sunLight, sunLight.target, hemiLight, rimLight, cabinFillLight);
    },
  };
}
