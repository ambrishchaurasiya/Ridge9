import * as THREE from 'three';

export interface SearchlightConeUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uIntensity: THREE.IUniform<number>;
  uColor: THREE.IUniform<THREE.Color>;
}

/**
 * Volumetric additive light cone shader for the lookout searchlight.
 * Geometry should be an open-ended cylinder tapered at origin (y=0) to wide end (y=1).
 */
export function createSearchlightConeMaterial(): THREE.ShaderMaterial {
  const uniforms: SearchlightConeUniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 0 },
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
      uniform vec3 uColor;

      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        // vUv.y = 1.0 at lamp origin (narrow end), 0.0 at far end (wide end)
        float distNorm = 1.0 - vUv.y;

        // Soft entry near bulb and long atmospheric fade outward
        float entryFade = smoothstep(0.0, 0.06, distNorm);
        float axialFade = pow(1.0 - distNorm, 1.75);

        // Edge Fresnel softening so the cone never reads like a hard mesh tube
        float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.65);

        // Subtle atmospheric haze shimmer drifting through the beam
        float shimmer = 0.88 + 0.12 * sin(vUv.y * 18.0 - uTime * 1.6 + vUv.x * 6.2831);

        float alpha = entryFade * axialFade * edge * shimmer * uIntensity * 0.52;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}
