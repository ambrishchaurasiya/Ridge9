import * as THREE from 'three';

export interface SearchlightConeUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uIntensity: THREE.IUniform<number>;
  uRainIntensity: THREE.IUniform<number>;
  uMistStrength: THREE.IUniform<number>;
  uColor: THREE.IUniform<THREE.Color>;
}

/**
 * Soft-edged volumetric additive light cone shader for the lookout searchlight.
 * Features Fresnel edge softening, axial distance attenuation, and scrolling mist/rain motes
 * drifting through the beam so it reads atmospherically across foggy/stormy nights.
 */
export function createSearchlightConeMaterial(): THREE.ShaderMaterial {
  const uniforms: SearchlightConeUniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 0 },
    uRainIntensity: { value: 0 },
    uMistStrength: { value: 0.35 },
    uColor: { value: new THREE.Color(0xfff1d2) },
  };

  return new THREE.ShaderMaterial({
    name: 'Ridge9SearchlightCone',
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uRainIntensity;
      uniform float uMistStrength;
      uniform vec3 uColor;

      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 19.19);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        // vUv.y = 1.0 at lamp origin (narrow end), 0.0 at far end (wide end)
        float distNorm = 1.0 - vUv.y;

        // Soft entry near bulb and smooth atmospheric falloff outward
        float entryFade = smoothstep(0.0, 0.12, distNorm);
        float axialFade = pow(1.0 - distNorm, 2.05);

        // Smooth squared Fresnel edge softening (eliminates hard cardboard cone edge!)
        float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float edge = pow(ndotv, 2.55);

        // Dual-layer scrolling volumetric mist wisps inside the shaft
        float mist1 = noise2(vec2(vUv.x * 5.0 + uTime * 0.08, distNorm * 9.0 - uTime * 0.35));
        float mist2 = noise2(vec2(vUv.x * 11.0 - uTime * 0.14, distNorm * 18.0 - uTime * 0.52));
        float mistMod = mix(0.84, 1.16, mist1 * 0.62 + mist2 * 0.38);

        // Subtle sparkling rain/dust motes catching the beam
        float moteGrid = hash21(floor(vec2(vUv.x * 46.0 + uTime * 1.1, distNorm * 32.0 + uTime * (1.8 + uRainIntensity * 5.5))));
        float motes = smoothstep(0.96 - uRainIntensity * 0.035, 0.995, moteGrid) * (0.22 + uRainIntensity * 0.68);

        float scatterBoost = 0.70 + uMistStrength * 0.45 + uRainIntensity * 0.28;
        float alpha = entryFade * axialFade * edge * (mistMod + motes * 0.52) * uIntensity * 0.19 * scatterBoost;
        gl_FragColor = vec4(uColor * (0.95 + motes * 0.45), clamp(alpha, 0.0, 0.42));
      }
    `,
  });
}
