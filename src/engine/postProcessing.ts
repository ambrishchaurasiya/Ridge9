import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export type QualityTier = 'low' | 'medium' | 'high' | 'ultra';

export interface ColorGradingParams {
  exposure: number;
  lift: [number, number, number];
  gamma: [number, number, number];
  gain: [number, number, number];
  saturation: number;
  contrast: number;
  vignette: number;
}

export interface PostProcessingPipeline {
  render: (scene: THREE.Scene, camera: THREE.PerspectiveCamera) => void;
  setSize: (width: number, height: number) => void;
  setGrading: (params: ColorGradingParams) => void;
  setThermal: (amount: number, time: number) => void;
  setLightningExposure: (flash: number) => void;
  setBrightness: (brightness: number) => void;
  setQualityTier: (tier: QualityTier) => void;
  setQualityEffectsEnabled: (enabled: boolean) => void;
  getLastRenderStats: () => { calls: number; triangles: number };
  dispose: () => void;
}

/**
 * Single-pass linear HDR post-processing pipeline:
 *   1. Scene -> Linear HDR HalfFloat RenderTarget (+ DepthTexture for Contact AO)
 *   2. Selective Half-Res UnrealBloomPass (HIGH threshold ~1.12, BEFORE tone mapping)
 *   3. Composite Pass:
 *      - Subtle noise-free depth-based contact AO (cabin desk, radio, corners)
 *      - ACES Filmic Tone Mapping (applied EXACTLY ONCE)
 *      - Lift / Gamma / Gain + Saturation + Contrast
 *      - Optional Phosphor-Green Thermal / Night-Vision Scope (T)
 *      - Subtle anti-banding Film Grain + Vignette -> sRGB
 */
export function createPostProcessing(renderer: THREE.WebGLRenderer): PostProcessingPipeline {
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  const w = Math.max(1, Math.floor(size.x));
  const h = Math.max(1, Math.floor(size.y));

  const depthTexture = new THREE.DepthTexture(w, h);
  depthTexture.type = THREE.UnsignedIntType;
  depthTexture.minFilter = THREE.NearestFilter;
  depthTexture.magFilter = THREE.NearestFilter;

  const rt = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    depthTexture,
    stencilBuffer: false,
  });

  // Selective HDR bloom at half-resolution (0.5x) for mid-range laptop speed
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
    0.24, // intimate soft glow without whiteout halos
    0.38,
    1.24, // high threshold: beacons, flares, flames, red cabin window, headlights
  );
  bloomPass.renderToScreen = false;

  const quadScene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let bloomEnabled = true;
  let aoEnabled = true;
  let grainEnabled = true;
  let currentLightning = 0;

  const uniforms = {
    tDiffuse: { value: rt.texture },
    tDepth: { value: depthTexture },
    uResolution: { value: new THREE.Vector2(w, h) },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 2200.0 },
    uExposure: { value: 1.0 },
    uBrightness: { value: 1.0 },
    uLightning: { value: 0.0 },
    uLift: { value: new THREE.Vector3(0, 0, 0) },
    uGamma: { value: new THREE.Vector3(1, 1, 1) },
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uSaturation: { value: 1.06 },
    uContrast: { value: 1.04 },
    uVignette: { value: 0.18 },
    uThermal: { value: 0.0 },
    uTime: { value: 0.0 },
    uAoStrength: { value: 0.30 },
    uGrainStrength: { value: 0.022 },
  };

  const material = new THREE.ShaderMaterial({
    name: 'Ridge9AcesColorGrade',
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform sampler2D tDepth;
      uniform vec2 uResolution;
      uniform float uCameraNear;
      uniform float uCameraFar;
      uniform float uExposure;
      uniform float uBrightness;
      uniform float uLightning;
      uniform vec3 uLift;
      uniform vec3 uGamma;
      uniform vec3 uGain;
      uniform float uSaturation;
      uniform float uContrast;
      uniform float uVignette;
      uniform float uThermal;
      uniform float uTime;
      uniform float uAoStrength;
      uniform float uGrainStrength;

      varying vec2 vUv;

      vec3 acesFilm(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      vec3 linearToSrgb(vec3 c) {
        vec3 lo = c * 12.92;
        vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
        return mix(lo, hi, step(vec3(0.0031308), c));
      }

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float readLinearDepth(vec2 uv) {
        float z = texture2D(tDepth, uv).r;
        float ndc = z * 2.0 - 1.0;
        return (2.0 * uCameraNear * uCameraFar) / (uCameraFar + uCameraNear - ndc * (uCameraFar - uCameraNear));
      }

      // Noise-free lightweight near-field Contact AO (deepens cabin corners, furniture, stairs & ground props)
      float computeContactAO(vec2 uv) {
        float dCenter = readLinearDepth(uv);
        if (dCenter > 28.0) return 1.0;

        vec2 texel = 1.0 / max(uResolution, vec2(1.0));
        float rad = mix(5.5, 1.8, clamp(dCenter / 24.0, 0.0, 1.0));
        float occ = 0.0;

        vec2 offsets[8];
        offsets[0] = vec2( 1.0,  0.0);
        offsets[1] = vec2(-1.0,  0.0);
        offsets[2] = vec2( 0.0,  1.0);
        offsets[3] = vec2( 0.0, -1.0);
        offsets[4] = vec2( 0.707,  0.707);
        offsets[5] = vec2(-0.707,  0.707);
        offsets[6] = vec2( 0.707, -0.707);
        offsets[7] = vec2(-0.707, -0.707);

        for (int i = 0; i < 8; i++) {
          float dSample = readLinearDepth(uv + offsets[i] * texel * rad);
          float diff = dCenter - dSample;
          if (diff > 0.012 && diff < 1.55) {
            occ += smoothstep(0.012, 0.24, diff) * (1.0 - smoothstep(0.65, 1.55, diff));
          }
        }
        float distFade = 1.0 - smoothstep(8.0, 26.0, dCenter);
        return 1.0 - clamp((occ / 8.0) * 1.65 * uAoStrength * distFade, 0.0, 0.52);
      }

      void main() {
        vec3 rawHdr = texture2D(tDiffuse, vUv).rgb;
        float ao = uAoStrength > 0.005 ? computeContactAO(vUv) : 1.0;

        float effExposure = uExposure * uBrightness * (1.0 + uLightning * 0.65);
        vec3 hdr = rawHdr * ao * effExposure;
        vec3 mapped = acesFilm(max(hdr, vec3(0.0)));

        vec3 graded = clamp(mapped * uGain + uLift * (1.0 - mapped), 0.0, 1.0);
        graded = pow(max(graded, vec3(0.0001)), 1.0 / max(uGamma, vec3(0.1)));
        graded = clamp((graded - 0.5) * uContrast + 0.5, 0.0, 1.0);

        float luma = dot(graded, vec3(0.2126, 0.7152, 0.0722));
        graded = clamp(mix(vec3(luma), graded, uSaturation), 0.0, 1.0);

        // Optional Thermal / Phosphor-Green Night-Vision Scope (T)
        if (uThermal > 0.01) {
          float rawLuma = dot(rawHdr * effExposure, vec3(0.26, 0.62, 0.12));
          float nv = pow(clamp(rawLuma * 1.45, 0.0, 1.0), 0.68);
          float heatSignal = clamp(rawHdr.r * effExposure * 1.35 - rawHdr.b * effExposure * 0.75, 0.0, 1.0);
          float hotBoost = smoothstep(0.45, 1.15, heatSignal);

          vec3 scopeDark = vec3(0.015, 0.055, 0.032);
          vec3 scopeMid  = vec3(0.14, 0.68, 0.34);
          vec3 scopeHot  = vec3(1.0, 0.96, 0.72);
          vec3 thermalCol = mix(scopeDark, scopeMid, nv);
          thermalCol = mix(thermalCol, scopeHot, clamp(hotBoost * 0.92 + smoothstep(0.82, 1.0, nv) * 0.45, 0.0, 1.0));

          float scan = 0.94 + 0.06 * sin(vUv.y * 540.0 + uTime * 8.0);
          float grainT = (hash21(vUv * 420.0 + fract(uTime * 1.7)) - 0.5) * 0.045;
          thermalCol = clamp(thermalCol * scan + grainT, 0.0, 1.0);

          graded = mix(graded, thermalCol, uThermal);
        }

        vec2 centered = vUv - 0.5;
        float vigStrength = mix(uVignette, 0.52, uThermal);
        float vig = 1.0 - smoothstep(0.32, 0.86, length(centered * vec2(1.08, 1.0)));
        graded *= mix(1.0 - vigStrength, 1.0, vig);

        vec3 outColor = linearToSrgb(graded);

        // Subtle perceptually uniform anti-banding film grain in sRGB space
        if (uGrainStrength > 0.001 && uThermal < 0.5) {
          float gNoise = hash21(vUv * uResolution * 0.75 + fract(uTime * 13.7)) - 0.5;
          outColor = clamp(outColor + gNoise * uGrainStrength, 0.0, 1.0);
        }

        gl_FragColor = vec4(outColor, 1.0);
      }
    `,
  });

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo, material);
  quadMesh.frustumCulled = false;
  quadScene.add(quadMesh);

  let lastSceneCalls = 0;
  let lastSceneTris = 0;

  return {
    render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
      uniforms.uCameraNear.value = camera.near;
      uniforms.uCameraFar.value = camera.far;
      uniforms.uLightning.value = currentLightning;

      renderer.setRenderTarget(rt);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);
      lastSceneCalls = renderer.info.render.calls;
      lastSceneTris = renderer.info.render.triangles;

      if (bloomEnabled) {
        bloomPass.render(renderer, rt, rt, 0, false);
      }

      renderer.setRenderTarget(null);
      renderer.render(quadScene, quadCamera);
    },
    getLastRenderStats() {
      return { calls: lastSceneCalls, triangles: lastSceneTris };
    },
    setSize(_width: number, _height: number) {
      renderer.getDrawingBufferSize(size);
      const nw = Math.max(1, Math.floor(size.x));
      const nh = Math.max(1, Math.floor(size.y));
      rt.setSize(nw, nh);
      bloomPass.setSize(Math.max(1, Math.floor(nw * 0.5)), Math.max(1, Math.floor(nh * 0.5)));
      uniforms.uResolution.value.set(nw, nh);
    },
    setGrading(params: ColorGradingParams) {
      uniforms.uExposure.value = params.exposure;
      uniforms.uLift.value.set(params.lift[0], params.lift[1], params.lift[2]);
      uniforms.uGamma.value.set(params.gamma[0], params.gamma[1], params.gamma[2]);
      uniforms.uGain.value.set(params.gain[0], params.gain[1], params.gain[2]);
      uniforms.uSaturation.value = params.saturation;
      uniforms.uContrast.value = params.contrast;
      uniforms.uVignette.value = params.vignette;
    },
    setThermal(amount: number, time: number) {
      uniforms.uThermal.value = Math.max(0, Math.min(1, amount));
      uniforms.uTime.value = time;
    },
    setLightningExposure(flash: number) {
      currentLightning = Math.max(0, Math.min(1, flash));
    },
    setBrightness(brightness: number) {
      uniforms.uBrightness.value = Math.max(0.8, Math.min(1.3, brightness));
    },
    setQualityTier(tier: QualityTier) {
      let aoTarget = 0.0;
      if (tier === 'low') {
        bloomEnabled = false;
        aoEnabled = false;
        grainEnabled = false;
        aoTarget = 0.0;
      } else if (tier === 'medium') {
        bloomEnabled = true;
        bloomPass.strength = 0.20;
        aoEnabled = true;
        grainEnabled = true;
        aoTarget = 0.26;
      } else if (tier === 'high') {
        bloomEnabled = true;
        bloomPass.strength = 0.24;
        aoEnabled = true;
        grainEnabled = true;
        aoTarget = 0.42;
      } else {
        bloomEnabled = true;
        bloomPass.strength = 0.28;
        aoEnabled = true;
        grainEnabled = true;
        aoTarget = 0.48;
      }
      uniforms.uAoStrength.value = aoEnabled ? aoTarget : 0.0;
      uniforms.uGrainStrength.value = grainEnabled ? 0.022 : 0.0;
    },
    setQualityEffectsEnabled(enabled: boolean) {
      bloomEnabled = enabled;
      aoEnabled = enabled;
      grainEnabled = enabled;
      uniforms.uAoStrength.value = enabled ? 0.42 : 0.0;
      uniforms.uGrainStrength.value = enabled ? 0.022 : 0.0;
    },
    dispose() {
      quadGeo.dispose();
      material.dispose();
      bloomPass.dispose();
      depthTexture.dispose();
      rt.dispose();
    },
  };
}
