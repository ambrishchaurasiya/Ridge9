import * as THREE from 'three';

/**
 * Lightweight animated rain-on-cabin-glass shader.
 * Renders subtle downward-sliding refraction beads & thin trails during rainstorms
 * while staying crystal-clear during calm weather or Right-Click Binoculars zoom.
 */
export function createRainGlassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'Ridge9CabinRainGlass',
    uniforms: {
      uTime: { value: 0 },
      uRainIntensity: { value: 0 },
      uBaseOpacity: { value: 0.045 },
      uTint: { value: new THREE.Color(0xbcd4e8) },
      uWarmth: { value: 0.1 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uRainIntensity;
      uniform float uBaseOpacity;
      uniform vec3 uTint;
      uniform float uWarmth;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float rainDrops(vec2 uv, float t, float scale) {
        vec2 st = uv * vec2(scale * 2.2, scale);
        vec2 id = floor(st);
        vec2 gv = fract(st) - 0.5;
        float rnd = hash21(id);
        float dropT = fract(t * (0.35 + rnd * 0.35) + rnd * 6.0);
        float y = 0.42 - dropT * 0.84;
        float x = sin(dropT * 10.0 + rnd * 12.0) * 0.08 + (rnd - 0.5) * 0.55;
        float head = smoothstep(0.085, 0.025, length(vec2((gv.x - x) * 1.8, (gv.y - y) * 1.15)));
        float trailMask = smoothstep(y, y + 0.38, gv.y) * smoothstep(0.48, y + 0.02, gv.y);
        float trail = smoothstep(0.032, 0.008, abs(gv.x - x)) * trailMask * 0.55;
        return max(head, trail);
      }

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fres = pow(1.0 - abs(dot(normalize(vNormalWorld), viewDir)), 3.2);

        float alpha = uBaseOpacity + fres * 0.055;
        vec3 col = mix(uTint, vec3(0.95, 0.78, 0.58), uWarmth * 0.35);

        if (uRainIntensity > 0.03) {
          float d1 = rainDrops(vUv, uTime, 9.0);
          float d2 = rainDrops(vUv + vec2(0.37, 0.61), uTime * 1.18, 15.0);
          float drops = clamp((d1 + d2 * 0.75) * uRainIntensity, 0.0, 1.0);
          col = mix(col, vec3(0.84, 0.90, 0.96), drops * 0.85);
          alpha = max(alpha, drops * 0.42);
        }

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.65));
      }
    `,
  });
}
