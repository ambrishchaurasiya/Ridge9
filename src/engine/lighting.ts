import * as THREE from 'three';
import type { HdriSlotName } from './assetLoader';
import type { ColorGradingParams } from './postProcessing';

export type TimeOfDayId = 1 | 2 | 3 | 4 | 5;

export interface TimeOfDayPreset {
  id: TimeOfDayId;
  label: string;
  sunAzimuthDeg: number;
  sunElevationDeg: number;
  moonAzimuthDeg: number;
  moonElevationDeg: number;
  sky: {
    zenith: number;
    mid: number;
    horizon: number;
    below: number;
    mie: number;
    mieStrength: number;
    sunIntensity: number;
    moonIntensity: number;
    starIntensity: number;
    cloudiness: number;
    cloudLit: number;
    cloudShadow: number;
    cloudSpeed: number;
  };
  fog: {
    color: number;
    density: number;
  };
  lights: {
    keyColor: number;
    keyIntensity: number;
    keyIsMoon: boolean;
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    fillColor: number;
    fillIntensity: number;
    cabinLampIntensity: number; // Overhead tungsten glow
    deskLampIntensity: number; // Focused desk lamp warmth
    cabinWindowWarmth: number; // 0..1 night interior reflection boost
    beaconScale: number; // Multiplier on East radio tower red strobe
  };
  terrain: {
    cloudShadowStrength: number;
  };
  water: {
    shallow: number;
    deep: number;
    reflHorizon: number;
    reflZenith: number;
    specColor: number;
    specStrength: number;
  };
  sss: {
    color: number;
    strength: number;
  };
  grading: ColorGradingParams;
}

export const TIME_OF_DAY_PRESETS: Record<TimeOfDayId, TimeOfDayPreset> = {
  1: {
    id: 1,
    label: 'Golden Sunset',
    sunAzimuthDeg: 254,
    sunElevationDeg: 13,
    moonAzimuthDeg: 45,
    moonElevationDeg: -22,
    sky: {
      zenith: 0x26528a,
      mid: 0xb6826c,
      horizon: 0xf0a76f,
      below: 0xb07c56,
      mie: 0xffb968,
      mieStrength: 0.72,
      sunIntensity: 1.0,
      moonIntensity: 0.0,
      starIntensity: 0.0,
      cloudiness: 0.42,
      cloudLit: 0xffd7a4,
      cloudShadow: 0x6f5662,
      cloudSpeed: 1.0,
    },
    fog: { color: 0xe6a674, density: 0.00072 },
    lights: {
      keyColor: 0xffc885,
      keyIntensity: 2.75,
      keyIsMoon: false,
      hemiSky: 0x94bce4,
      hemiGround: 0x7b5c46,
      hemiIntensity: 1.16,
      fillColor: 0x96bce6,
      fillIntensity: 0.80,
      cabinLampIntensity: 1.2,
      deskLampIntensity: 0.8,
      cabinWindowWarmth: 0.10,
      beaconScale: 1.0,
    },
    terrain: { cloudShadowStrength: 0.44 },
    water: {
      shallow: 0x3b6c6c,
      deep: 0x16384c,
      reflHorizon: 0xf0a870,
      reflZenith: 0x4573a8,
      specColor: 0xffdea3,
      specStrength: 1.0,
    },
    sss: { color: 0xffc268, strength: 0.48 },
    grading: {
      exposure: 1.04,
      lift: [0.008, 0.002, 0.018], // Subtle cool violet-blue shadow lift
      gamma: [1.03, 1.00, 0.96], // Warm golden mids
      gain: [1.06, 1.01, 0.93], // Amber highlights
      saturation: 1.08,
      contrast: 1.06,
      vignette: 0.18,
    },
  },

  2: {
    id: 2,
    label: 'Blue-Hour Twilight',
    sunAzimuthDeg: 258,
    sunElevationDeg: -4,
    moonAzimuthDeg: 24,
    moonElevationDeg: 24,
    sky: {
      zenith: 0x0d1d3d,
      mid: 0x264173,
      horizon: 0x72596d,
      below: 0x232d40,
      mie: 0xe6844d,
      mieStrength: 0.62,
      sunIntensity: 0.42,
      moonIntensity: 0.52,
      starIntensity: 0.55,
      cloudiness: 0.46,
      cloudLit: 0xc28a7a,
      cloudShadow: 0x1d2842,
      cloudSpeed: 0.85,
    },
    fog: { color: 0x4f4960, density: 0.00084 },
    lights: {
      keyColor: 0x7f9fd6,
      keyIntensity: 1.05,
      keyIsMoon: true,
      hemiSky: 0x4c6b9e,
      hemiGround: 0x2a3140,
      hemiIntensity: 0.92,
      fillColor: 0xc98b6c,
      fillIntensity: 0.34,
      cabinLampIntensity: 5.0,
      deskLampIntensity: 1.35,
      cabinWindowWarmth: 0.48,
      beaconScale: 1.45,
    },
    terrain: { cloudShadowStrength: 0.25 },
    water: {
      shallow: 0x1d3448,
      deep: 0x0c192a,
      reflHorizon: 0x7d6073,
      reflZenith: 0x1d3561,
      specColor: 0xb7cff5,
      specStrength: 0.65,
    },
    sss: { color: 0x8fb0e8, strength: 0.26 },
    grading: {
      exposure: 1.06,
      lift: [0.004, 0.010, 0.028],
      gamma: [0.99, 1.00, 1.04],
      gain: [1.04, 1.01, 1.04],
      saturation: 1.06,
      contrast: 1.07,
      vignette: 0.22,
    },
  },

  3: {
    id: 3,
    label: 'Moonlit Night',
    sunAzimuthDeg: 280,
    sunElevationDeg: -32,
    moonAzimuthDeg: 18,
    moonElevationDeg: 29,
    sky: {
      zenith: 0x060d1f,
      mid: 0x102140,
      horizon: 0x213654,
      below: 0x0b1424,
      mie: 0x6286bd,
      mieStrength: 0.16,
      sunIntensity: 0.0,
      moonIntensity: 1.0,
      starIntensity: 1.0,
      cloudiness: 0.34,
      cloudLit: 0x567199,
      cloudShadow: 0x0c1426,
      cloudSpeed: 0.7,
    },
    fog: { color: 0x1c2e48, density: 0.00078 },
    lights: {
      keyColor: 0xb4ccf2,
      keyIntensity: 1.48,
      keyIsMoon: true,
      hemiSky: 0x4b6a9a,
      hemiGround: 0x222b3a,
      hemiIntensity: 1.08,
      fillColor: 0x4e6b96,
      fillIntensity: 0.56,
      cabinLampIntensity: 6.2,
      deskLampIntensity: 1.55,
      cabinWindowWarmth: 0.60,
      beaconScale: 1.75,
    },
    terrain: { cloudShadowStrength: 0.18 },
    water: {
      shallow: 0x132638,
      deep: 0x07121f,
      reflHorizon: 0x284163,
      reflZenith: 0x0d1b36,
      specColor: 0xd0e3ff,
      specStrength: 1.15,
    },
    sss: { color: 0x86aef0, strength: 0.30 },
    grading: {
      exposure: 1.18,
      lift: [0.006, 0.014, 0.030],
      gamma: [0.98, 1.02, 1.08],
      gain: [1.04, 1.04, 1.08],
      saturation: 0.96,
      contrast: 1.08,
      vignette: 0.25,
    },
  },

  4: {
    id: 4,
    label: 'Misty Dawn',
    sunAzimuthDeg: 86,
    sunElevationDeg: 11,
    moonAzimuthDeg: 260,
    moonElevationDeg: -24,
    sky: {
      zenith: 0x425b91,
      mid: 0xb88fa8,
      horizon: 0xf2bfae,
      below: 0x9b8486,
      mie: 0xffcbb0,
      mieStrength: 0.66,
      sunIntensity: 0.92,
      moonIntensity: 0.0,
      starIntensity: 0.08,
      cloudiness: 0.50,
      cloudLit: 0xffe2cf,
      cloudShadow: 0x766c85,
      cloudSpeed: 0.8,
    },
    fog: { color: 0xddb6b0, density: 0.00102 },
    lights: {
      keyColor: 0xffd2b8,
      keyIntensity: 2.35,
      keyIsMoon: false,
      hemiSky: 0xb4c2e6,
      hemiGround: 0x74655c,
      hemiIntensity: 1.15,
      fillColor: 0xa4b8da,
      fillIntensity: 0.66,
      cabinLampIntensity: 1.3,
      deskLampIntensity: 0.65,
      cabinWindowWarmth: 0.08,
      beaconScale: 1.05,
    },
    terrain: { cloudShadowStrength: 0.36 },
    water: {
      shallow: 0x406c70,
      deep: 0x1d3e52,
      reflHorizon: 0xf0bfb0,
      reflZenith: 0x627cad,
      specColor: 0xffe3cc,
      specStrength: 0.92,
    },
    sss: { color: 0xffcbb0, strength: 0.44 },
    grading: {
      exposure: 1.02,
      lift: [0.006, 0.004, 0.014],
      gamma: [1.01, 1.01, 1.02],
      gain: [1.03, 0.99, 1.01],
      saturation: 1.03,
      contrast: 1.03,
      vignette: 0.15,
    },
  },

  5: {
    id: 5,
    label: 'Storm Overcast',
    sunAzimuthDeg: 215,
    sunElevationDeg: 40,
    moonAzimuthDeg: 40,
    moonElevationDeg: -20,
    sky: {
      zenith: 0x26313d,
      mid: 0x45515e,
      horizon: 0x6e7880,
      below: 0x3b444b,
      mie: 0x9aa6b0,
      mieStrength: 0.24,
      sunIntensity: 0.24,
      moonIntensity: 0.0,
      starIntensity: 0.0,
      cloudiness: 0.92,
      cloudLit: 0x8e99a3,
      cloudShadow: 0x2c3640,
      cloudSpeed: 2.2,
    },
    fog: { color: 0x657078, density: 0.00108 },
    lights: {
      keyColor: 0xaabccc,
      keyIntensity: 1.15,
      keyIsMoon: false,
      hemiSky: 0x8c9dab,
      hemiGround: 0x525d60,
      hemiIntensity: 1.55,
      fillColor: 0x8394a3,
      fillIntensity: 0.74,
      cabinLampIntensity: 4.8,
      deskLampIntensity: 1.25,
      cabinWindowWarmth: 0.35,
      beaconScale: 1.6,
    },
    terrain: { cloudShadowStrength: 0.58 },
    water: {
      shallow: 0x2b3e42,
      deep: 0x16242b,
      reflHorizon: 0x6c7780,
      reflZenith: 0x384552,
      specColor: 0xbac7d4,
      specStrength: 0.35,
    },
    sss: { color: 0xa8bac8, strength: 0.24 },
    grading: {
      exposure: 1.14,
      lift: [0.012, 0.020, 0.028], // Lifted stormy spruce shadow detail (never black silhouettes)
      gamma: [1.00, 1.02, 1.04],
      gain: [0.98, 1.00, 1.03],
      saturation: 0.88,
      contrast: 1.05,
      vignette: 0.22,
    },
  },
};

function directionFromAzEl(azDeg: number, elDeg: number, out = new THREE.Vector3()): THREE.Vector3 {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  return out
    .set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
    .normalize();
}

export interface LightingRig {
  sunDirection: THREE.Vector3;
  moonDirection: THREE.Vector3;
  activeKeyDirection: THREE.Vector3;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  cabinFillLight: THREE.PointLight;
  deskLampLight: THREE.PointLight;
  rimLight: THREE.DirectionalLight;
  fog: THREE.FogExp2;
  getCurrentPreset: () => TimeOfDayPreset;
  setShadowQuality: (mapSize: number) => void;
  setIndoorShadowQuality: (mapSize: number) => void;
  refreshIndoorShadows: () => void;
  setHdriEnvironments: (hdris: Partial<Record<HdriSlotName, THREE.Texture>>) => void;
  applyPreset: (id: TimeOfDayId, skyMat: THREE.ShaderMaterial, iblScene: THREE.Scene) => TimeOfDayPreset;
  dispose: () => void;
}

export function createLightingRig(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  towerCenter: THREE.Vector3,
  towerDeckY: number,
): LightingRig {
  const sunDirection = directionFromAzEl(
    TIME_OF_DAY_PRESETS[1].sunAzimuthDeg,
    TIME_OF_DAY_PRESETS[1].sunElevationDeg,
  );
  const moonDirection = directionFromAzEl(
    TIME_OF_DAY_PRESETS[1].moonAzimuthDeg,
    TIME_OF_DAY_PRESETS[1].moonElevationDeg,
  );
  const activeKeyDirection = sunDirection.clone();

  // Primary directional key light (sun or moon) with crisp tightened PCFSoftShadowMap
  const sunLight = new THREE.DirectionalLight(0xffc885, 2.75);
  sunLight.position.copy(towerCenter).addScaledVector(sunDirection, 140);
  sunLight.target.position.set(towerCenter.x, towerDeckY - 4, towerCenter.z);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 260;
  const shadowExtent = 38;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.048;
  sunLight.shadow.radius = 2.8;
  scene.add(sunLight, sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0x94bce4, 0x865d3f, 1.08);
  scene.add(hemiLight);

  // Subtle sky-opposite fill so shadowed faces (like backlit West cliff) stay legible
  const rimLight = new THREE.DirectionalLight(0x9dbde0, 0.65);
  rimLight.position.copy(towerCenter).addScaledVector(sunDirection, -100);
  rimLight.position.y = towerDeckY + 45;
  rimLight.castShadow = false;
  scene.add(rimLight);

  // Cozy warm tungsten overhead cabin pendant bulb (castShadow blocks light behind solid cabin walls!)
  const cabinFillLight = new THREE.PointLight(0xffc680, 1.2, 12.5, 1.75);
  cabinFillLight.position.set(towerCenter.x, towerDeckY + 2.28, towerCenter.z - 0.35);
  cabinFillLight.castShadow = true;
  cabinFillLight.shadow.mapSize.set(512, 512);
  cabinFillLight.shadow.camera.near = 0.15;
  cabinFillLight.shadow.camera.far = 13;
  cabinFillLight.shadow.bias = -0.002;
  cabinFillLight.shadow.normalBias = 0.045;
  cabinFillLight.shadow.radius = 2.4;
  cabinFillLight.shadow.autoUpdate = false;
  cabinFillLight.shadow.needsUpdate = true;
  scene.add(cabinFillLight);

  // Focused desk lamp tungsten pool tightened so zero glow leaks outside solid knee walls
  const deskLampLight = new THREE.PointLight(0xffb45c, 0.8, 3.8, 2.2);
  deskLampLight.position.set(towerCenter.x - 0.92, towerDeckY + 1.06, towerCenter.z - 2.08);
  deskLampLight.castShadow = false;
  scene.add(deskLampLight);

  const fog = new THREE.FogExp2(0xe6a674, 0.00072);
  scene.fog = fog;

  // Dynamic PMREMGenerator for sky-accurate PBR reflections on wet shore, glass & metal
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  let envRT: THREE.WebGLRenderTarget | null = null;
  let hdriMap: Partial<Record<HdriSlotName, THREE.Texture>> = {};
  let currentPreset: TimeOfDayPreset = TIME_OF_DAY_PRESETS[1];

  const applyPreset = (
    id: TimeOfDayId,
    skyMat: THREE.ShaderMaterial,
    iblScene: THREE.Scene,
  ): TimeOfDayPreset => {
    const p = TIME_OF_DAY_PRESETS[id];
    currentPreset = p;

    directionFromAzEl(p.sunAzimuthDeg, p.sunElevationDeg, sunDirection);
    directionFromAzEl(p.moonAzimuthDeg, p.moonElevationDeg, moonDirection);
    activeKeyDirection.copy(p.lights.keyIsMoon ? moonDirection : sunDirection);

    // Sync sky dome uniforms
    const su = skyMat.uniforms;
    (su.uSunDir.value as THREE.Vector3).copy(sunDirection);
    (su.uMoonDir.value as THREE.Vector3).copy(moonDirection);
    (su.uZenithColor.value as THREE.Color).setHex(p.sky.zenith);
    (su.uMidColor.value as THREE.Color).setHex(p.sky.mid);
    (su.uHorizonColor.value as THREE.Color).setHex(p.sky.horizon);
    (su.uBelowColor.value as THREE.Color).setHex(p.sky.below);
    (su.uMieColor.value as THREE.Color).setHex(p.sky.mie);
    su.uMieStrength.value = p.sky.mieStrength;
    su.uSunIntensity.value = p.sky.sunIntensity;
    su.uMoonIntensity.value = p.sky.moonIntensity;
    su.uStarIntensity.value = p.sky.starIntensity;
    su.uCloudiness.value = p.sky.cloudiness;
    (su.uCloudLitColor.value as THREE.Color).setHex(p.sky.cloudLit);
    (su.uCloudShadowColor.value as THREE.Color).setHex(p.sky.cloudShadow);
    su.uCloudSpeed.value = p.sky.cloudSpeed;

    // Synchronize fog directly with horizon atmosphere (zero hard horizon seam!)
    fog.color.setHex(p.fog.color);
    fog.density = p.fog.density;
    renderer.setClearColor(p.fog.color, 1);

    // Reposition key directional light (sun or moon)
    const keyPosDir = activeKeyDirection.clone();
    if (keyPosDir.y < 0.08) keyPosDir.y = 0.08;
    keyPosDir.normalize();
    sunLight.color.setHex(p.lights.keyColor);
    sunLight.intensity = p.lights.keyIntensity;
    sunLight.position.copy(towerCenter).addScaledVector(keyPosDir, 140);
    sunLight.target.position.set(towerCenter.x, towerDeckY - 4, towerCenter.z);
    sunLight.target.updateMatrixWorld();

    hemiLight.color.setHex(p.lights.hemiSky);
    hemiLight.groundColor.setHex(p.lights.hemiGround);
    hemiLight.intensity = p.lights.hemiIntensity;

    rimLight.color.setHex(p.lights.fillColor);
    rimLight.intensity = p.lights.fillIntensity;
    rimLight.position.copy(towerCenter).addScaledVector(keyPosDir, -100);
    rimLight.position.y = towerDeckY + 48;

    cabinFillLight.intensity = p.lights.cabinLampIntensity;
    if (cabinFillLight.castShadow) cabinFillLight.shadow.needsUpdate = true;
    deskLampLight.intensity = p.lights.deskLampIntensity;

    // Use real scanned 1K CC0 HDRI PMREM when available (procedural sky dome stays live in background!)
    const slot: HdriSlotName =
      p.id === 1 ? 'sunset'
        : p.id === 2 ? 'twilight'
          : p.id === 3 ? 'night'
            : p.id === 4 ? (hdriMap.dawn ? 'dawn' : 'sunset')
              : 'overcast';
    const scannedEnv = hdriMap[slot];
    if (scannedEnv) {
      scene.environment = scannedEnv;
      scene.environmentIntensity =
        p.id === 1 ? 0.92
          : p.id === 2 ? 0.78
            : p.id === 3 ? 0.65
              : p.id === 4 ? 0.74
                : 0.85;
    } else {
      // Seamless procedural fallback bake ONLY on preset switch
      if (envRT) envRT.dispose();
      envRT = pmremGenerator.fromScene(iblScene, 0.035);
      scene.environment = envRT.texture;
      scene.environmentIntensity = p.id === 3 ? 0.85 : p.id === 2 ? 0.92 : 1.0;
    }

    return p;
  };

  return {
    sunDirection,
    moonDirection,
    activeKeyDirection,
    sunLight,
    hemiLight,
    cabinFillLight,
    deskLampLight,
    rimLight,
    fog,
    getCurrentPreset: () => currentPreset,
    setShadowQuality(mapSize: number) {
      const clamped = Math.max(512, Math.min(4096, Math.round(mapSize)));
      if (sunLight.shadow.mapSize.x === clamped && sunLight.shadow.mapSize.y === clamped) return;
      sunLight.shadow.mapSize.set(clamped, clamped);
      if (sunLight.shadow.map) {
        sunLight.shadow.map.dispose();
        sunLight.shadow.map = null;
      }
      sunLight.shadow.needsUpdate = true;
    },
    setIndoorShadowQuality(mapSize: number) {
      if (mapSize <= 0) {
        cabinFillLight.castShadow = false;
        return;
      }
      cabinFillLight.castShadow = true;
      const clamped = Math.max(256, Math.min(1024, Math.round(mapSize)));
      if (cabinFillLight.shadow.mapSize.x === clamped && cabinFillLight.shadow.mapSize.y === clamped) return;
      cabinFillLight.shadow.mapSize.set(clamped, clamped);
      if (cabinFillLight.shadow.map) {
        cabinFillLight.shadow.map.dispose();
        cabinFillLight.shadow.map = null;
      }
      cabinFillLight.shadow.needsUpdate = true;
    },
    refreshIndoorShadows() {
      if (cabinFillLight.castShadow) {
        cabinFillLight.shadow.needsUpdate = true;
      }
    },
    setHdriEnvironments(hdris: Partial<Record<HdriSlotName, THREE.Texture>>) {
      hdriMap = { ...hdris };
    },
    applyPreset,
    dispose() {
      if (envRT) envRT.dispose();
      pmremGenerator.dispose();
      scene.remove(sunLight, sunLight.target, hemiLight, rimLight, cabinFillLight, deskLampLight);
    },
  };
}
