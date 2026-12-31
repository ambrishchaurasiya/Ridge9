import * as THREE from 'three';
import type { TimeOfDayId } from '../engine/lighting';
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
  setQualityEnabled: (enabled: boolean) => void;
  setRainDrawCount: (count: number) => void;
  update: (
    dt: number,
    elapsedTime: number,
    cameraPos: THREE.Vector3,
    onLightningStrike?: (delaySec: number, strength: number) => void,
  ) => WeatherState;
  dispose: () => void;
}

/**
 * Dynamic weather controller:
 * - Calm golden breeze at Sunset, soft mist at Dawn, crisp air at Night 1–2
 * - Heavy wind-tilted rainstorm + periodic lightning flashes on Storm Overcast (Preset 5) / Night 3
 * - GPU-animated falling rain streaks strictly culled outside the cabin roof & eave volume
 *   so rain NEVER falls inside the lookout cabin!
 * - Soft drifting low valley mist wisps pooling over the lake and shoreline hollows
 */
export function createWeatherSystem(): WeatherSystem {
  const group = new THREE.Group();
  group.name = 'WeatherSystem';

  const rng = mulberry32(42077);

  // ---------------------------------------------------------------------------
  // 1. GPU-Animated Wind-Tilted Rain Streaks (1,600 streaks, 1 draw call!)
  // ---------------------------------------------------------------------------
  const dropCount = 1600;
  const volW = 34.0;
  const volH = 18.0;
  const volD = 34.0;

  const positions = new Float32Array(dropCount * 2 * 3);
  const aEnds = new Float32Array(dropCount * 2); // 0 = head, 1 = tail
  const aSeeds = new Float32Array(dropCount * 2 * 3); // x: speed, y: phase, z: length

  for (let i = 0; i < dropCount; i++) {
    const x = (rng() - 0.5) * volW;
    const y = rng() * volH;
    const z = (rng() - 0.5) * volD;
    const speed = 15.0 + rng() * 9.0;
    const phase = rng();
    const len = 0.72 + rng() * 0.65;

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
  // Generous bounding sphere centered on tower so frustum culling never hides rain
  rainGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 40);

  const rainUniforms = {
    uTime: { value: 0 },
    uRainIntensity: { value: 0 },
    uWindStrength: { value: 0.3 },
    uLightningFlash: { value: 0 },
    uTowerPos: { value: new THREE.Vector3(TOWER_POS.x, TOWER_DECK_Y, TOWER_POS.z) },
    uColor: { value: new THREE.Color(0xc5d6e6) },
    uVolSize: { value: new THREE.Vector3(volW, volH, volD) },
  };

  const rainMat = new THREE.ShaderMaterial({
    name: 'Ridge9RainStreaks',
    uniforms: rainUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader: /* glsl */ `
      attribute float aEnd;
      attribute vec3 aSeed;

      uniform float uTime;
      uniform float uWindStrength;
      uniform vec3 uTowerPos;
      uniform vec3 uVolSize;

      varying float vAlpha;
      varying float vEnd;

      void main() {
        float speed = aSeed.x * (0.85 + uWindStrength * 0.25);
        float len = aSeed.z * (0.9 + uWindStrength * 0.45);
        float windSlopeX = 0.24 * uWindStrength;
        float windSlopeZ = 0.14 * uWindStrength;

        // Loop vertically inside box centered around tower deck
        float yLocal = mod(position.y - uTime * speed - aSeed.y * uVolSize.y, uVolSize.y) - 4.0;
        float xLocal = mod(position.x + uTime * speed * windSlopeX + uVolSize.x * 0.5, uVolSize.x) - uVolSize.x * 0.5;
        float zLocal = mod(position.z + uTime * speed * windSlopeZ + uVolSize.z * 0.5, uVolSize.z) - uVolSize.z * 0.5;

        // Compute streak base position FIRST for strict per-streak cabin shelter culling
        vec3 baseWorld = vec3(
          uTowerPos.x + xLocal,
          uTowerPos.y + yLocal,
          uTowerPos.z + zLocal
        );

        // Stretch tail upward opposite fall + wind direction
        xLocal -= aEnd * len * windSlopeX;
        yLocal += aEnd * len;
        zLocal -= aEnd * len * windSlopeZ;

        vec3 worldPos = vec3(
          uTowerPos.x + xLocal,
          uTowerPos.y + yLocal,
          uTowerPos.z + zLocal
        );

        // STRICT roof/cabin shelter culling on BOTH base & vertex with generous 4.4m eave clearance
        float inEaveBase = step(abs(baseWorld.x - uTowerPos.x), 4.45) * step(abs(baseWorld.z - uTowerPos.z), 4.45) * step(baseWorld.y, uTowerPos.y + 5.15);
        float inEaveVert = step(abs(worldPos.x - uTowerPos.x), 4.45) * step(abs(worldPos.z - uTowerPos.z), 4.45) * step(worldPos.y, uTowerPos.y + 5.15);
        float shelterMask = 1.0 - max(inEaveBase, inEaveVert);

        // Soft fade near box edges so streaks never pop abruptly
        float distEdge = max(abs(xLocal) / (uVolSize.x * 0.5), abs(zLocal) / (uVolSize.z * 0.5));
        float edgeFade = 1.0 - smoothstep(0.75, 1.0, distEdge);
        float vertFade = smoothstep(-3.8, -1.5, yLocal) * (1.0 - smoothstep(10.5, 13.8, yLocal));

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
  rainMesh.position.set(TOWER_POS.x, TOWER_DECK_Y, TOWER_POS.z);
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

  // Weather targets & lightning state
  let targetRain = 0;
  let targetWind = 0.35;
  let targetMist = 0.25;
  let curRain = 0;
  let curWind = 0.35;
  let curMist = 0.25;
  let qualityEnabled = true;

  let lightningTimer = 6.5;
  let lightningFlash = 0;
  let lightningPulseTimer = 0;
  let pendingDoubleFlash = false;
  let shakeAmount = 0;
  const pendingThunders: Array<{ remaining: number; strength: number }> = [];

  return {
    group,
    rainMesh,
    mistGroup,
    setMoodAndShift(moodId: TimeOfDayId, isStormShift: boolean) {
      if (moodId === 5 || isStormShift) {
        targetRain = moodId === 5 ? 1.0 : 0.72;
        targetWind = moodId === 5 ? 1.55 : 1.15;
        targetMist = 0.78;
        mistMat.color.setHex(0x7c8a96);
        rainUniforms.uColor.value.setHex(0xc4d4e4);
      } else if (moodId === 4) {
        targetRain = 0.0;
        targetWind = 0.32;
        targetMist = 0.86;
        mistMat.color.setHex(0xebd2ca);
      } else if (moodId === 3) {
        targetRain = 0.0;
        targetWind = 0.42;
        targetMist = 0.48;
        mistMat.color.setHex(0x3a5275);
      } else if (moodId === 2) {
        targetRain = 0.0;
        targetWind = 0.48;
        targetMist = 0.42;
        mistMat.color.setHex(0x6b6078);
      } else {
        targetRain = 0.0;
        targetWind = 0.28;
        targetMist = 0.30;
        mistMat.color.setHex(0xf2c8a2);
      }
    },
    setQualityEnabled(enabled: boolean) {
      qualityEnabled = enabled;
      if (!enabled) {
        rainMesh.visible = false;
        mistGroup.visible = false;
      }
    },
    setRainDrawCount(count: number) {
      const clamped = Math.max(0, Math.min(dropCount, Math.round(count)));
      rainGeo.setDrawRange(0, clamped * 2);
    },
    update(dt, elapsedTime, cameraPos, onLightningStrike) {
      const clampedDt = Math.min(dt, 0.05);
      const blend = 1 - Math.exp(-1.4 * clampedDt);
      curRain += (targetRain - curRain) * blend;
      curWind += (targetWind - curWind) * blend;
      curMist += (targetMist - curMist) * blend;

      // Update rain streaks
      rainUniforms.uTime.value = elapsedTime;
      rainUniforms.uRainIntensity.value = curRain;
      rainUniforms.uWindStrength.value = curWind;
      rainMesh.visible = qualityEnabled && curRain > 0.02;

      // Update low drifting valley mist wisps facing camera horizontally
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
      mistMat.dispose();
      mistTex.dispose();
    },
  };
}
