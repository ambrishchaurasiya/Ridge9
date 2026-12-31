import * as THREE from 'three';

export interface FlameUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uDraft: THREE.IUniform<number>;
  uIntensity: THREE.IUniform<number>;
}

/**
 * Reusable animated procedural teardrop flame shader:
 * - Multi-zone color gradient: tiny cool blue-white inner core -> warm amber body -> tapered translucent orange tip
 * - Organic noise wobble reacting to cabin door draft (`uDraft`)
 * - Natural HDR luminance calibrated cleanly below blinding whiteout glare!
 */
export function createProceduralFlameMaterial(): THREE.ShaderMaterial {
  const uniforms: FlameUniforms = {
    uTime: { value: 0 },
    uDraft: { value: 0 },
    uIntensity: { value: 1.0 },
  };

  return new THREE.ShaderMaterial({
    name: 'Ridge9ProceduralFlame',
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uDraft;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec3 p = position;
        float h = clamp(uv.y, 0.0, 1.0);
        // Organic horizontal tongue dance scaled gently higher when door draft is open
        float amp = (0.08 + uDraft * 0.14) * h * h;
        p.x += (sin(uTime * 9.5 + h * 4.2) * 0.65 + sin(uTime * 17.3 - h * 6.0) * 0.35) * amp;
        p.z += (cos(uTime * 8.1 + h * 3.8) * 0.65 + cos(uTime * 14.9 - h * 5.2) * 0.35) * amp;
        // Subtle vertical stretch breathing
        p.y *= 1.0 + sin(uTime * 11.2) * (0.06 + uDraft * 0.08) * h;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDraft;
      uniform float uIntensity;
      varying vec2 vUv;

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
        vec2 q = vec2((vUv.x - 0.5) * 2.0, vUv.y);
        // Sculpted teardrop silhouette (wide lower belly tapering cleanly to soft tip)
        float n = noise2(vec2(q.x * 2.6, q.y * 4.8 - uTime * (4.8 + uDraft * 3.0)));
        float width = sin(clamp(q.y, 0.0, 1.0) * 3.14159) * (1.0 - q.y * 0.48);
        float d = abs(q.x + (n - 0.5) * 0.28 * q.y) / max(0.08, width);
        float shape = (1.0 - smoothstep(0.55, 1.05, d)) * smoothstep(0.0, 0.14, q.y) * (1.0 - smoothstep(0.76, 1.0, q.y));
        if (shape < 0.02) discard;

        // Multi-zone physical flame colors: blue-white base core -> warm amber -> orange tip
        vec3 coreCol  = vec3(0.68, 0.82, 1.35);
        vec3 bodyCol  = vec3(1.55, 0.96, 0.34);
        vec3 tipCol   = vec3(1.38, 0.42, 0.08);
        vec3 col = mix(coreCol, bodyCol, smoothstep(0.06, 0.32, q.y));
        col = mix(col, tipCol, smoothstep(0.45, 0.92, q.y));

        float flick = 0.86 + 0.14 * sin(uTime * 15.0 + n * 4.5);
        gl_FragColor = vec4(col * flick * uIntensity, shape * 0.92);
      }
    `,
  });
}
