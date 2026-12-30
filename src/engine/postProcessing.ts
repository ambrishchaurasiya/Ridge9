import * as THREE from 'three';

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
  render: (scene: THREE.Scene, camera: THREE.Camera) => void;
  setSize: (width: number, height: number) => void;
  setGrading: (params: ColorGradingParams) => void;
  setThermal: (amount: number, time: number) => void;
  dispose: () => void;
}

/**
 * Lightweight single-pass HDR post-processing pipeline:
 *   Scene (Linear HDR HalfFloat RT) -> ACES Filmic Tone Mapping (EXACTLY ONCE)
 *   -> Lift / Gamma / Gain + Saturation + Contrast
 *   -> Optional Phosphor-Green Thermal / Night-Vision Scope pass (T)
 *   -> Subtle Vignette -> sRGB
 */
export function createPostProcessing(renderer: THREE.WebGLRenderer): PostProcessingPipeline {
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  const w = Math.max(1, Math.floor(size.x));
  const h = Math.max(1, Math.floor(size.y));

  const rt = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const quadScene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const uniforms = {
    tDiffuse: { value: rt.texture },
    uExposure: { value: 1.0 },
    uLift: { value: new THREE.Vector3(0, 0, 0) },
    uGamma: { value: new THREE.Vector3(1, 1, 1) },
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uSaturation: { value: 1.06 },
    uContrast: { value: 1.04 },
    uVignette: { value: 0.18 },
    uThermal: { value: 0.0 },
    uTime: { value: 0.0 },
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
      uniform float uExposure;
      uniform vec3 uLift;
      uniform vec3 uGamma;
      uniform vec3 uGain;
      uniform float uSaturation;
      uniform float uContrast;
      uniform float uVignette;
      uniform float uThermal;
      uniform float uTime;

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

      void main() {
        vec3 hdr = texture2D(tDiffuse, vUv).rgb * uExposure;
        vec3 mapped = acesFilm(max(hdr, vec3(0.0)));

        vec3 graded = clamp(mapped * uGain + uLift * (1.0 - mapped), 0.0, 1.0);
        graded = pow(max(graded, vec3(0.0001)), 1.0 / max(uGamma, vec3(0.1)));
        graded = clamp((graded - 0.5) * uContrast + 0.5, 0.0, 1.0);

        float luma = dot(graded, vec3(0.2126, 0.7152, 0.0722));
        graded = clamp(mix(vec3(luma), graded, uSaturation), 0.0, 1.0);

        // Optional Thermal / Phosphor-Green Night-Vision Scope (T)
        if (uThermal > 0.01) {
          // Boost dark visibility + highlight bright thermal hazards strongly
          float rawLuma = dot(hdr, vec3(0.26, 0.62, 0.12));
          float nv = pow(clamp(rawLuma * 1.45, 0.0, 1.0), 0.68);
          // Warm bright red/orange signatures pop bright white-amber inside phosphor view
          float heatSignal = clamp(hdr.r * 1.35 - hdr.b * 0.75, 0.0, 1.0);
          float hotBoost = smoothstep(0.45, 1.15, heatSignal);

          vec3 scopeDark = vec3(0.015, 0.055, 0.032);
          vec3 scopeMid  = vec3(0.14, 0.68, 0.34);
          vec3 scopeHot  = vec3(1.0, 0.96, 0.72);
          vec3 thermalCol = mix(scopeDark, scopeMid, nv);
          thermalCol = mix(thermalCol, scopeHot, clamp(hotBoost * 0.92 + smoothstep(0.82, 1.0, nv) * 0.45, 0.0, 1.0));

          // Subtle scanline + tiny sensor grain
          float scan = 0.94 + 0.06 * sin(vUv.y * 540.0 + uTime * 8.0);
          float grain = (hash21(vUv * 420.0 + fract(uTime * 1.7)) - 0.5) * 0.045;
          thermalCol = clamp(thermalCol * scan + grain, 0.0, 1.0);

          graded = mix(graded, thermalCol, uThermal);
        }

        vec2 centered = vUv - 0.5;
        float vigStrength = mix(uVignette, 0.52, uThermal);
        float vig = 1.0 - smoothstep(0.32, 0.86, length(centered * vec2(1.08, 1.0)));
        graded *= mix(1.0 - vigStrength, 1.0, vig);

        gl_FragColor = vec4(linearToSrgb(graded), 1.0);
      }
    `,
  });

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo, material);
  quadMesh.frustumCulled = false;
  quadScene.add(quadMesh);

  return {
    render(scene: THREE.Scene, camera: THREE.Camera) {
      renderer.setRenderTarget(rt);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);

      renderer.setRenderTarget(null);
      renderer.render(quadScene, quadCamera);
    },
    setSize(_width: number, _height: number) {
      renderer.getDrawingBufferSize(size);
      rt.setSize(Math.max(1, Math.floor(size.x)), Math.max(1, Math.floor(size.y)));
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
    dispose() {
      quadGeo.dispose();
      material.dispose();
      rt.dispose();
    },
  };
}
