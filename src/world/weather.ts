import * as THREE from 'three';
import type { TimeOfDayId } from '../engine/lighting';
import type { ShelterBox } from './colliders';
import { LAKE_CENTER, TOWER_DECK_Y, TOWER_POS, WATER_LEVEL } from './constants';
import { mulberry32 } from './noise';

export interface WeatherState {
  rainIntensity: number; // 0..1
  windStrength: number; // 0.2..1.8
  mistStrength: number; // 0..1
  lightningFlash: number; // 0..1 bright flash pulse
  shakeAmount: number; // 0..1 micro rumble from close thunder
}

export interface WeatherSystem {
  group: THREE.Group;
  rainMesh: THREE.LineSegments;
  mistGroup: THREE.Group;
  setMoodAndShift: (moodId: TimeOfDayId, isStormShift: boolean) => void;
  setWeatherOverride: (mode: 'auto' | 'clear' | 'mist' | 'rain' | 'thunderstorm') => void;
  setQualityEnabled: (enabled: boolean) => void;
  setRainDrawCount: (count: number) => void;
  setShelters: (shelters: ShelterBox[]) => void;
  update: (
    dt: number,
    elapsedTime: number,
    cameraPos: THREE.Vector3,
    onLightningStrike?: (delaySec: number, strength: number) => void,
  ) => WeatherState;
  dispose: () => void;
}

const MAX_SHELTERS = 6;

/**
 * Dynamic weather controller:
 * - Global camera-centered falling rain streaks using seamless world-space modulo wrapping
 *   so rain pours uniformly EVERYWHERE across the 2km valley (on foot, trails, lake, 4x4 jeep!).
 * - Strict multi-roof shelter culling inside watchtower eaves, generator shed, outhouse,
 *   North cabin/porch, East radio shed, AND the 4x4 jeep cab when driving in 1st-person!
 */
export function createWeatherSystem(): WeatherSystem {
  const group = new THREE.Group();
  group.name = 'WeatherSystem';

  const rng = mulberry32(42077);

  // ---------------------------------------------------------------------------
  // 1. GPU-Animated Global Camera-Centered Rain Streaks (1,600 streaks, 1 draw call!)
  // ---------------------------------------------------------------------------
  const dropCount = 1600;
  const volW = 40.0;
  const volH = 22.0;
  const volD = 40.0;

  const positions = new Float32Array(dropCount * 2 * 3);
  const aEnds = new Float32Array(dropCount * 2); // 0 = head, 1 = tail
  const aSeeds = new Float32Array(dropCount * 2 * 3); // x: speed, y: phase, z: length

  for (let i = 0; i < dropCount; i++) {
    const x = rng() * volW;
    const y = rng() * volH;
    const z = rng() * volD;
    const speed = 15.5 + rng() * 9.5;
    const phase = rng();
    const len = 0.78 + rng() * 0.68;

    for (let e = 0; e < 2; e++) {
      const idx = i * 2 + e;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      aEnds[idx] = e;
      aSeeds[idx * 3] = speed;
      aSeeds[idx * 3 + 1] = phase;
      aSeeds[idx * 3 + 2] = len;
    }
  }

  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  rainGeo.setAttribute('aEnd', new THREE.BufferAttribute(aEnds, 1));
  rainGeo.setAttribute('aSeed', new THREE.BufferAttribute(aSeeds, 3));
  rainGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2000);

  const shelterMinArr = Array.from({ length: MAX_SHELTERS }, () => new THREE.Vector3(9999, 9999, 9999));
  const shelterMaxArr = Array.from({ length: MAX_SHELTERS }, () => new THREE.Vector3(-9999, -9999, -9999));
  // Default shelter 0 = lookout watchtower cabin eaves
  shelterMinArr[0].set(TOWER_POS.x - 4.45, TOWER_DECK_Y - 1.2, TOWER_POS.z - 4.45);
  shelterMaxArr[0].set(TOWER_POS.x + 4.45, TOWER_DECK_Y + 5.15, TOWER_POS.z + 4.45);

  const rainUniforms = {
    uTime: { value: 0 },
    uRainIntensity: { value: 0 },
    uWindStrength: { value: 0.3 },
    uLightningFlash: { value: 0 },
    uCameraPos: { value: new THREE.Vector3(TOWER_POS.x, TOWER_DECK_Y + 1.6, TOWER_POS.z) },
    uColor: { value: new THREE.Color(0xc5d6e6) },
    uVolSize: { value: new THREE.Vector3(volW, volH, volD) },
    uShelterMin: { value: shelterMinArr },
    uShelterMax: { value: shelterMaxArr },
    uShelterCount: { value: 1 },
  };

  const rainMat = new THREE.ShaderMaterial({
    name: 'Ridge9GlobalRainStreaks',
    uniforms: rainUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader: /* glsl */ `
      #define MAX_SHELTERS 6
      attribute float aEnd;
      attribute vec3 aSeed;

      uniform float uTime;
      uniform float uWindStrength;
      uniform vec3 uCameraPos;
      uniform vec3 uVolSize;
      uniform vec3 uShelterMin[MAX_SHELTERS];
      uniform vec3 uShelterMax[MAX_SHELTERS];
      uniform int uShelterCount;

      varying float vAlpha;
      varying float vEnd;

      float isInsideAnyShelter(vec3 p) {
        float hit = 0.0;
        for (int i = 0; i < MAX_SHELTERS; i++) {
          if (i >= uShelterCount) break;
          vec3 mn = uShelterMin[i];
          vec3 mx = uShelterMax[i];
          float ix = step(mn.x, p.x) * step(p.x, mx.x);
          float iy = step(mn.y, p.y) * step(p.y, mx.y);
          float iz = step(mn.z, p.z) * step(p.z, mx.z);
          hit = max(hit, ix * iy * iz);
        }
        return hit;
      }

      void main() {
        float speed = aSeed.x * (0.85 + uWindStrength * 0.25);
        float len = aSeed.z * (0.9 + uWindStrength * 0.45);
        float windSlopeX = 0.24 * uWindStrength;
        float windSlopeZ = 0.14 * uWindStrength;

        vec3 halfBox = uVolSize * 0.5;
        vec3 baseRaw = vec3(
          position.x + uTime * speed * windSlopeX,
          position.y - uTime * speed - aSeed.y * uVolSize.y,
          position.z + uTime * speed * windSlopeZ
        );

        // Seamless world-space modulo wrapping centered continuously on camera.position
        vec3 rel = mod(baseRaw - uCameraPos + halfBox, uVolSize) - halfBox;
        vec3 baseWorld = uCameraPos + rel;

        // Stretch tail upward opposite fall + wind direction
        vec3 worldPos = baseWorld + vec3(-aEnd * len * windSlopeX, aEnd * len, -aEnd * len * windSlopeZ);

        // Cull strictly inside ANY roof/cab shelter volume (check both head & tail!)
        float shelterMask = 1.0 - max(isInsideAnyShelter(baseWorld), isInsideAnyShelter(worldPos));

        float distEdge = max(abs(rel.x) / halfBox.x, abs(rel.z) / halfBox.z);
        float edgeFade = 1.0 - smoothstep(0.76, 1.0, distEdge);
        float vertFade = 1.0 - smoothstep(halfBox.y * 0.65, halfBox.y, abs(rel.y));

        vAlpha = shelterMask * edgeFade * vertFade;
        vEnd = aEnd;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uRainIntensity;
      uniform float uLightningFlash;
      uniform vec3 uColor;

      varying float vAlpha;
      varying float vEnd;

      void main() {
        float alpha = vAlpha * uRainIntensity * mix(0.42, 0.08, vEnd);
        if (alpha < 0.01) discard;
        vec3 col = uColor * (0.85 + uLightningFlash * 1.4);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const rainMesh = new THREE.LineSegments(rainGeo, rainMat);
  rainMesh.name = 'StormRainStreaks';
  rainMesh.renderOrder = 6;
  rainMesh.frustumCulled = false;
  rainMesh.visible = false;
  group.add(rainMesh);

  // ---------------------------------------------------------------------------
  // 2. Soft Low Drifting Valley Mist Wisps over Lake & Pine Hollows
  // ---------------------------------------------------------------------------
  const mistGroup = new THREE.Group();
  mistGroup.name = 'ValleyMistWisps';

  const mistCanvas = document.createElement('canvas');
  mistCanvas.width = 256;
  mistCanvas.height = 128;
  const mctx = mistCanvas.getContext('2d');
  if (mctx) {
    mctx.clearRect(0, 0, 256, 128);
    const blobs = [
      [128, 64, 96, 0.24],
      [78, 72, 68, 0.16],
      [176, 68, 72, 0.18],
      [122, 48, 62, 0.12],
    ];
    for (const [bx, by, r, op] of blobs) {
      const grad = mctx.createRadialGradient(bx, by, 4, bx, by, r);
      grad.addColorStop(0, `rgba(225, 232, 240, ${op})`);
      grad.addColorStop(0.55, `rgba(205, 216, 228, ${op * 0.45})`);
      grad.addColorStop(1, 'rgba(195, 208, 220, 0)');
      mctx.fillStyle = grad;
      mctx.beginPath();
      mctx.ellipse(bx, by, r, r * 0.48, 0, 0, Math.PI * 2);
      mctx.fill();
    }
  }
  const mistTex = new THREE.CanvasTexture(mistCanvas);
  mistTex.colorSpace = THREE.SRGBColorSpace;

  const mistMat = new THREE.MeshBasicMaterial({
    map: mistTex,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mistGeo = new THREE.PlaneGeometry(180, 48);
  const mistItems: Array<{ mesh: THREE.Mesh; baseX: number; baseZ: number; speed: number; phase: number }> = [];
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Mesh(mistGeo, mistMat);
    const angle = (i / 16) * Math.PI * 2 + rng() * 0.3;
    const rad = i < 8 ? 60 + rng() * 110 : 180 + rng() * 170;
    const baseX = LAKE_CENTER.x + Math.cos(angle) * rad * 1.18;
    const baseZ = (i < 8 ? LAKE_CENTER.z : -120) + Math.sin(angle) * rad * 0.72;
    const scale = 0.85 + rng() * 0.9;
    m.position.set(baseX, WATER_LEVEL + 6.0 + rng() * 11.0, baseZ);
    m.scale.set(scale, 0.7 + rng() * 0.5, 1);
    mistGroup.add(m);
    mistItems.push({
      mesh: m,
      baseX,
      baseZ,
      speed: 2.2 + rng() * 2.8,
      phase: rng() * Math.PI * 2,
    });
  }
  group.add(mistGroup);

  // ---------------------------------------------------------------------------
  // 2b. Extra Ground-Hugging Forest Mist Ribbons (clearing + lakeshore + pine trunks)
  // ---------------------------------------------------------------------------
  const ribbonGeo = new THREE.PlaneGeometry(92, 16);
  const ribbonItems: Array<{ mesh: THREE.Mesh; baseX: number; baseZ: number; speed: number; phase: number }> = [];
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(ribbonGeo, mistMat);
    const angle = (i / 12) * Math.PI * 2 + 0.25;
    const rad = i < 6 ? 26 + rng() * 34 : 95 + rng() * 90;
    const baseX = Math.cos(angle) * rad;
    const baseZ = (i < 6 ? -8 : -168) + Math.sin(angle) * rad * 0.78;
    const baseY = i < 6 ? 16.5 + rng() * 3.8 : WATER_LEVEL + 2.4 + rng() * 4.5;
    m.position.set(baseX, baseY, baseZ);
    m.scale.set(0.75 + rng() * 0.85, 0.7 + rng() * 0.5, 1);
    mistGroup.add(m);
    ribbonItems.push({ mesh: m, baseX, baseZ, speed: 1.6 + rng() * 2.0, phase: rng() * Math.PI * 2 });
  }

  // ---------------------------------------------------------------------------
  // 3. Slanted Golden God Rays / Sun Shafts (Golden Sunset & Misty Dawn!)
  // ---------------------------------------------------------------------------
  const godRayGroup = new THREE.Group();
  godRayGroup.name = 'GoldenGodRays';

  const rayCanvas = document.createElement('canvas');
  rayCanvas.width = 64;
  rayCanvas.height = 256;
  const rc = rayCanvas.getContext('2d');
  if (rc) {
    const hGrad = rc.createLinearGradient(0, 0, 64, 0);
    hGrad.addColorStop(0.0, 'rgba(255, 224, 152, 0)');
    hGrad.addColorStop(0.32, 'rgba(255, 218, 138, 0.42)');
    hGrad.addColorStop(0.5, 'rgba(255, 238, 185, 0.78)');
    hGrad.addColorStop(0.68, 'rgba(255, 218, 138, 0.42)');
    hGrad.addColorStop(1.0, 'rgba(255, 224, 152, 0)');
    rc.fillStyle = hGrad;
    rc.fillRect(0, 0, 64, 256);
    rc.globalCompositeOperation = 'destination-in';
    const vGrad = rc.createLinearGradient(0, 0, 0, 256);
    vGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
    vGrad.addColorStop(0.28, 'rgba(255,255,255,0.85)');
    vGrad.addColorStop(0.76, 'rgba(255,255,255,0.55)');
    vGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
    rc.fillStyle = vGrad;
    rc.fillRect(0, 0, 64, 256);
  }
  const rayTex = new THREE.CanvasTexture(rayCanvas);
  rayTex.colorSpace = THREE.SRGBColorSpace;

  const rayMat = new THREE.MeshBasicMaterial({
    map: rayTex,
    color: new THREE.Color(1.05, 0.78, 0.44),
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const rayGeo = new THREE.PlaneGeometry(34, 240);
  const rayMeshes: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }> = [];
  for (let i = 0; i < 9; i++) {
    const rm = new THREE.Mesh(rayGeo, rayMat);
    const angle = -1.1 + i * 0.28;
    const dist = 95 + rng() * 165;
    const bx = Math.sin(angle) * dist * 1.15 + (rng() - 0.5) * 40;
    const bz = -Math.cos(angle) * dist * 0.85 - 40;
    const by = 52 + rng() * 28;
    rm.position.set(bx, by, bz);
    rm.scale.set(0.85 + rng() * 0.75, 0.85 + rng() * 0.35, 1);
    rm.rotation.z = -0.62;
    godRayGroup.add(rm);
    rayMeshes.push({ mesh: rm, baseX: bx, baseY: by, baseZ: bz, phase: rng() * Math.PI * 2 });
  }
  godRayGroup.renderOrder = 4;
  group.add(godRayGroup);

  // ---------------------------------------------------------------------------
  // 4. Living Night Fireflies & Sunset/Dawn Golden Pollen Motes
  // ---------------------------------------------------------------------------
  const softDotCanvas = document.createElement('canvas');
  softDotCanvas.width = 32;
  softDotCanvas.height = 32;
  const sdc = softDotCanvas.getContext('2d');
  if (sdc) {
    const dg = sdc.createRadialGradient(16, 16, 0, 16, 16, 16);
    dg.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    dg.addColorStop(0.32, 'rgba(255, 232, 165, 0.72)');
    dg.addColorStop(1.0, 'rgba(255, 195, 95, 0.0)');
    sdc.fillStyle = dg;
    sdc.fillRect(0, 0, 32, 32);
  }
  const softDotTex = new THREE.CanvasTexture(softDotCanvas);

  // Fireflies (subtle HDR glowing orbs hovering near grass & lakeshore at Twilight/Night)
  const fireflyCount = 80;
  const ffPos = new Float32Array(fireflyCount * 3);
  const ffBase: Array<{ x: number; y: number; z: number; phase: number; sp: number }> = [];
  for (let i = 0; i < fireflyCount; i++) {
    const nearLake = i >= 44;
    const fx = nearLake ? (rng() - 0.5) * 190 : (rng() - 0.5) * 68;
    const fz = nearLake ? -90 - rng() * 165 : -24 + rng() * 64;
    const fy = nearLake ? WATER_LEVEL + 1.1 + rng() * 2.4 : 14.9 + rng() * 2.6;
    ffPos[i * 3] = fx;
    ffPos[i * 3 + 1] = fy;
    ffPos[i * 3 + 2] = fz;
    ffBase.push({ x: fx, y: fy, z: fz, phase: rng() * Math.PI * 2, sp: 0.7 + rng() * 0.9 });
  }
  const ffGeo = new THREE.BufferGeometry();
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
  const ffMat = new THREE.PointsMaterial({
    map: softDotTex,
    color: new THREE.Color(1.65, 1.25, 0.35),
    size: 0.42,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const fireflies = new THREE.Points(ffGeo, ffMat);
  fireflies.name = 'NightFireflies';
  group.add(fireflies);

  // Golden Pollen / Dust Motes (Sunset & Dawn)
  const pollenCount = 96;
  const plPos = new Float32Array(pollenCount * 3);
  const plBase: Array<{ x: number; y: number; z: number; phase: number }> = [];
  for (let i = 0; i < pollenCount; i++) {
    const px = (rng() - 0.5) * 64;
    const py = 14.8 + rng() * 20.5;
    const pz = -26 + rng() * 58;
    plPos[i * 3] = px;
    plPos[i * 3 + 1] = py;
    plPos[i * 3 + 2] = pz;
    plBase.push({ x: px, y: py, z: pz, phase: rng() * Math.PI * 2 });
  }
  const plGeo = new THREE.BufferGeometry();
  plGeo.setAttribute('position', new THREE.BufferAttribute(plPos, 3));
  const plMat = new THREE.PointsMaterial({
    map: softDotTex,
    color: new THREE.Color(1.15, 0.92, 0.55),
    size: 0.22,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pollen = new THREE.Points(plGeo, plMat);
  pollen.name = 'GoldenPollenMotes';
  group.add(pollen);

  // Weather targets & lightning state
  let targetRain = 0;
  let targetWind = 0.35;
  let targetMist = 0.25;
  let targetRayOpacity = 0.16;
  let targetFirefly = 0.0;
  let targetPollen = 0.42;
  let curRain = 0;
  let curWind = 0.35;
  let curMist = 0.25;
  let curRay = 0.16;
  let curFirefly = 0.0;
  let curPollen = 0.42;
  let qualityEnabled = true;

  let lightningTimer = 6.5;
  let lightningFlash = 0;
  let lightningPulseTimer = 0;
  let pendingDoubleFlash = false;
  let shakeAmount = 0;
  const pendingThunders: Array<{ remaining: number; strength: number }> = [];

  let weatherOverride: 'auto' | 'clear' | 'mist' | 'rain' | 'thunderstorm' = 'auto';
  const applyOverride = () => {
    if (weatherOverride === 'clear') {
      targetRain = 0.0;
      targetWind = 0.25;
      targetMist = 0.14;
    } else if (weatherOverride === 'mist') {
      targetRain = 0.0;
      targetWind = 0.35;
      targetMist = 0.92;
      mistMat.color.setHex(0xc8d2dc);
    } else if (weatherOverride === 'rain') {
      targetRain = 0.85;
      targetWind = 1.05;
      targetMist = 0.65;
      mistMat.color.setHex(0x8896a4);
      rainUniforms.uColor.value.setHex(0xc4d4e4);
    } else if (weatherOverride === 'thunderstorm') {
      targetRain = 1.0;
      targetWind = 1.55;
      targetMist = 0.80;
      mistMat.color.setHex(0x6d7c8a);
      rainUniforms.uColor.value.setHex(0xc4d4e4);
    }
  };

  return {
    group,
    rainMesh,
    mistGroup,
    setWeatherOverride(mode) {
      weatherOverride = mode;
      if (mode !== 'auto') applyOverride();
    },
    setMoodAndShift(moodId: TimeOfDayId, isStormShift: boolean) {
      if (weatherOverride !== 'auto') {
        applyOverride();
        return;
      }
      if (moodId === 5 || isStormShift) {
        targetRain = moodId === 5 ? 1.0 : 0.72;
        targetWind = moodId === 5 ? 1.55 : 1.15;
        targetMist = 0.78;
        targetRayOpacity = 0.0;
        targetFirefly = 0.0;
        targetPollen = 0.0;
        mistMat.color.setHex(0x7c8a96);
        rainUniforms.uColor.value.setHex(0xc4d4e4);
      } else if (moodId === 4) {
        targetRain = 0.0;
        targetWind = 0.32;
        targetMist = 0.86;
        targetRayOpacity = 0.14;
        targetFirefly = 0.08;
        targetPollen = 0.38;
        rayMat.color.setRGB(1.05, 0.84, 0.72);
        mistMat.color.setHex(0xebd2ca);
      } else if (moodId === 3) {
        targetRain = 0.0;
        targetWind = 0.42;
        targetMist = 0.52;
        targetRayOpacity = 0.0;
        targetFirefly = 0.82;
        targetPollen = 0.0;
        mistMat.color.setHex(0x3a5275);
      } else if (moodId === 2) {
        targetRain = 0.0;
        targetWind = 0.48;
        targetMist = 0.45;
        targetRayOpacity = 0.03;
        targetFirefly = 0.62;
        targetPollen = 0.08;
        mistMat.color.setHex(0x6b6078);
      } else {
        targetRain = 0.0;
        targetWind = 0.28;
        targetMist = 0.34;
        targetRayOpacity = 0.17;
        targetFirefly = 0.0;
        targetPollen = 0.48;
        rayMat.color.setRGB(1.12, 0.78, 0.42);
        mistMat.color.setHex(0xf2c8a2);
      }
    },
    setQualityEnabled(enabled: boolean) {
      qualityEnabled = enabled;
      if (!enabled) {
        rainMesh.visible = false;
        mistGroup.visible = false;
        godRayGroup.visible = false;
        fireflies.visible = false;
        pollen.visible = false;
      }
    },
    setRainDrawCount(count: number) {
      const clamped = Math.max(0, Math.min(dropCount, Math.round(count)));
      rainGeo.setDrawRange(0, clamped * 2);
      // Scale god rays lightly down on LOW tier (< 600 drops)
      const isLow = count < 650;
      godRayGroup.scale.setScalar(isLow ? 0.85 : 1.0);
      rayMeshes.forEach((rm, idx) => {
        rm.mesh.visible = !isLow || idx % 2 === 0;
      });
    },
    setShelters(shelters: ShelterBox[]) {
      const n = Math.min(MAX_SHELTERS, shelters.length);
      rainUniforms.uShelterCount.value = n;
      for (let i = 0; i < MAX_SHELTERS; i++) {
        if (i < n) {
          const s = shelters[i];
          shelterMinArr[i].set(s.minX, s.minY, s.minZ);
          shelterMaxArr[i].set(s.maxX, s.maxY, s.maxZ);
        } else {
          shelterMinArr[i].set(9999, 9999, 9999);
          shelterMaxArr[i].set(-9999, -9999, -9999);
        }
      }
    },
    update(dt, elapsedTime, cameraPos, onLightningStrike) {
      const clampedDt = Math.min(dt, 0.05);
      const blend = 1 - Math.exp(-1.4 * clampedDt);
      curRain += (targetRain - curRain) * blend;
      curWind += (targetWind - curWind) * blend;
      curMist += (targetMist - curMist) * blend;
      curRay += (targetRayOpacity - curRay) * blend;
      curFirefly += (targetFirefly - curFirefly) * blend;
      curPollen += (targetPollen - curPollen) * blend;

      // Update global camera-centered rain streaks
      rainUniforms.uTime.value = elapsedTime;
      rainUniforms.uRainIntensity.value = curRain;
      rainUniforms.uWindStrength.value = curWind;
      rainUniforms.uCameraPos.value.copy(cameraPos);
      rainMesh.visible = qualityEnabled && curRain > 0.02;

      // Update low drifting valley mist wisps + forest mist ribbons
      mistGroup.visible = qualityEnabled && curMist > 0.04;
      if (mistGroup.visible) {
        mistMat.opacity = 0.08 + curMist * 0.22;
        for (const item of mistItems) {
          const drift = Math.sin(elapsedTime * 0.045 * item.speed + item.phase) * 34.0;
          item.mesh.position.x = item.baseX + drift;
          item.mesh.position.z = item.baseZ + Math.cos(elapsedTime * 0.03 + item.phase) * 14.0;
          item.mesh.rotation.y = Math.atan2(
            cameraPos.x - item.mesh.position.x,
            cameraPos.z - item.mesh.position.z,
          );
        }
        for (const rb of ribbonItems) {
          rb.mesh.position.x = rb.baseX + Math.sin(elapsedTime * 0.06 * rb.speed + rb.phase) * 16.0;
          rb.mesh.position.z = rb.baseZ + Math.cos(elapsedTime * 0.045 + rb.phase) * 8.0;
          rb.mesh.rotation.y = Math.atan2(
            cameraPos.x - rb.mesh.position.x,
            cameraPos.z - rb.mesh.position.z,
          );
        }
      }

      // Slanted Golden God Rays (Sunset & Dawn)
      godRayGroup.visible = qualityEnabled && curRay > 0.008;
      if (godRayGroup.visible) {
        rayMat.opacity = curRay * (0.86 + Math.sin(elapsedTime * 0.35) * 0.14);
        for (const r of rayMeshes) {
          r.mesh.position.x = r.baseX + Math.sin(elapsedTime * 0.08 + r.phase) * 6.5;
          r.mesh.rotation.y = Math.atan2(cameraPos.x - r.mesh.position.x, cameraPos.z - r.mesh.position.z) * 0.45;
        }
      }

      // Living HDR Night Fireflies
      fireflies.visible = qualityEnabled && curFirefly > 0.02;
      if (fireflies.visible) {
        ffMat.opacity = curFirefly * (0.72 + Math.sin(elapsedTime * 2.1) * 0.18);
        const fpa = ffGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < fireflyCount; i++) {
          const b = ffBase[i];
          const t = elapsedTime * b.sp + b.phase;
          fpa.setXYZ(
            i,
            b.x + Math.sin(t * 0.65) * 2.1,
            b.y + Math.sin(t * 1.15) * 0.55,
            b.z + Math.cos(t * 0.58) * 1.9,
          );
        }
        fpa.needsUpdate = true;
      }

      // Golden Sunset / Dawn Pollen Motes
      pollen.visible = qualityEnabled && curPollen > 0.02;
      if (pollen.visible) {
        plMat.opacity = curPollen * 0.46;
        const ppa = plGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pollenCount; i++) {
          const b = plBase[i];
          const t = elapsedTime * 0.42 + b.phase;
          ppa.setXYZ(
            i,
            cameraPos.x + ((((b.x - cameraPos.x + t * 2.2) % 64) + 64) % 64) - 32,
            b.y + Math.sin(t * 1.4) * 0.85,
            cameraPos.z + ((((b.z - cameraPos.z + t * 0.9) % 58) + 58) % 58) - 29,
          );
        }
        ppa.needsUpdate = true;
      }

      // Procedural storm lightning flashes + delayed thunder trigger (1.2–3.0s)
      lightningFlash *= Math.exp(-9.5 * clampedDt);
      shakeAmount *= Math.exp(-5.5 * clampedDt);

      if (curRain > 0.45) {
        lightningTimer -= clampedDt;
        if (lightningTimer <= 0) {
          lightningFlash = 0.92;
          pendingDoubleFlash = rng() > 0.38;
          lightningPulseTimer = 0.14;
          lightningTimer = 7.5 + rng() * 11.0;

          const delaySec = 1.2 + rng() * 1.8;
          const strength = 0.55 + rng() * 0.45;
          pendingThunders.push({ remaining: delaySec, strength });
          onLightningStrike?.(delaySec, strength);
        }
        if (pendingDoubleFlash) {
          lightningPulseTimer -= clampedDt;
          if (lightningPulseTimer <= 0) {
            lightningFlash = Math.max(lightningFlash, 0.72);
            pendingDoubleFlash = false;
          }
        }
      }

      for (let i = pendingThunders.length - 1; i >= 0; i--) {
        pendingThunders[i].remaining -= clampedDt;
        if (pendingThunders[i].remaining <= 0) {
          shakeAmount = Math.max(shakeAmount, pendingThunders[i].strength * 0.65);
          pendingThunders.splice(i, 1);
        }
      }

      rainUniforms.uLightningFlash.value = lightningFlash;

      return {
        rainIntensity: curRain,
        windStrength: curWind,
        mistStrength: curMist,
        lightningFlash,
        shakeAmount,
      };
    },
    dispose() {
      rainGeo.dispose();
      rainMat.dispose();
      mistGeo.dispose();
      ribbonGeo.dispose();
      mistMat.dispose();
      mistTex.dispose();
      rayGeo.dispose();
      rayMat.dispose();
      rayTex.dispose();
      ffGeo.dispose();
      ffMat.dispose();
      plGeo.dispose();
      plMat.dispose();
      softDotTex.dispose();
    },
  };
}
