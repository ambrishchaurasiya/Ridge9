import * as THREE from 'three';

export interface ColorGradingParams {
  exposure: number;
  lift: [number, number, number]; // Subtle shadow color bias (around 0.0)
  gamma: [number, number, number]; // Midtone power (around 1.0)
  gain: [number, number, number]; // Highlight multiplier (around 1.0)
  saturation: number;
  contrast: number;
  vignette: number;
}

export interface PostProcessingPipeline {
  render: (scene: THREE.Scene, camera: THREE.Camera) => void;
  setSize: (width: number, height: number) => void;
  setGrading: (params: ColorGradingParams) => void;
  dispose: () => void;
}

/**
 * Lightweight single-pass HDR post-processing pipeline:
 *   Scene (Linear HDR HalfFloat RT) -> ACES Filmic Tone Mapping (EXACTLY ONCE)
 *   -> Lift / Gamma / Gain + Saturation + Contrast -> Subtle Vignette -> sRGB
 *
 * Keeps draw cost tiny (1 fullscreen quad) and avoids heavy bloom/SSAO until Phase C/D.
 */
export function createPostProcessing(renderer: THREE.WebGLRenderer): PostProcessingPipeline {
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  const w = Math.max(1, Math.floor(size.x));
  const h = Math.max(1, Math.floor(size.y));

  // WebGL2 HalfFloat HDR render target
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

      varying vec2 vUv;

      // Exact Narkowicz ACES Filmic curve (single tone-mapping pass!)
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

      void main() {
        vec3 hdr = texture2D(tDiffuse, vUv).rgb * uExposure;
        vec3 mapped = acesFilm(max(hdr, vec3(0.0)));

        // Lift / Gamma / Gain grading in normalized tone-mapped space
        vec3 graded = clamp(mapped * uGain + uLift * (1.0 - mapped), 0.0, 1.0);
        graded = pow(max(graded, vec3(0.0001)), 1.0 / max(uGamma, vec3(0.1)));

        // Gentle contrast pivot around mid-grey
        graded = clamp((graded - 0.5) * uContrast + 0.5, 0.0, 1.0);

        // Saturation preserving perceived luminance
        float luma = dot(graded, vec3(0.2126, 0.7152, 0.0722));
        graded = clamp(mix(vec3(luma), graded, uSaturation), 0.0, 1.0);

        // Very subtle optical lens vignette
        vec2 centered = vUv - 0.5;
        float vig = 1.0 - smoothstep(0.32, 0.86, length(centered * vec2(1.08, 1.0)));
        graded *= mix(1.0 - uVignette, 1.0, vig);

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
    dispose() {
      quadGeo.dispose();
      material.dispose();
      rt.dispose();
    },
  };
}
