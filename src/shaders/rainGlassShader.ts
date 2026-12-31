import * as THREE from 'three';

/**
 * Rich animated rain-on-cabin-glass shader featuring:
 * - Dense layered static micro-droplets clinging to glass
 * - Fast-running meandering vertical rivulets with wet trails
 * - Subtle normal/specular refraction brightening glowing lights behind wet panes
 * - Soft condensation fog hugging bottom corners during rain/storms
 * - Smoothly thins and clears when peering through Right-Click Binoculars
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
      uLightGlow: { value: new THREE.Color(0xffca82) },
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
      uniform vec3 uLightGlow;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      // Layered static micro-droplets clinging across pane
      float staticDrops(vec2 uv, float scale) {
        vec2 st = uv * vec2(scale * 2.4, scale);
        vec2 id = floor(st);
        vec2 gv = fract(st) - 0.5;
        float rnd = hash21(id);
        if (rnd < 0.34) return 0.0;
        vec2 off = (vec2(hash21(id + 3.7), hash21(id + 9.2)) - 0.5) * 0.55;
        float d = length((gv - off) * vec2(1.15, 0.95));
        float r = 0.07 + 0.07 * hash21(id + 14.5);
        return smoothstep(r, r * 0.25, d) * smoothstep(0.34, 0.95, rnd);
      }

      // Fast-running meandering vertical rivulets with fading trail & refraction specular rim
      vec2 rivuletLayer(vec2 uv, float t, float scale) {
        vec2 st = uv * vec2(scale * 2.6, scale * 0.55);
        vec2 id = floor(st);
        vec2 gv = fract(st) - 0.5;
        float rnd = hash21(id);
        float dropT = fract(t * (0.28 + rnd * 0.32) + rnd * 7.3);
        float y = 0.45 - dropT * 0.90;
        float wobble = sin(gv.y * 18.0 + rnd * 25.0) * 0.08 + sin(dropT * 9.0 + rnd * 12.0) * 0.05;
        float x = wobble + (rnd - 0.5) * 0.5;
        vec2 delta = vec2((gv.x - x) * 2.4, (gv.y - y) * 1.1);
        float head = smoothstep(0.095, 0.02, length(delta));
        float trailMask = smoothstep(y, y + 0.46, gv.y) * smoothstep(0.50, y + 0.02, gv.y);
        float trail = smoothstep(0.036, 0.008, abs(gv.x - x)) * trailMask * 0.65;
        // Normal highlight approximation simulating refracted edge of wet bead
        float spec = head * clamp(-delta.y * 8.0 + 0.35, 0.0, 1.0);
        return vec2(max(head, trail), spec);
      }

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fres = pow(1.0 - abs(dot(normalize(vNormalWorld), viewDir)), 3.0);

        float alpha = uBaseOpacity + fres * 0.06;
        vec3 col = mix(uTint, uLightGlow, uWarmth * 0.32);

        if (uRainIntensity > 0.02) {
          // Soft bottom-corner condensation fog on cold rainy panes
          float edgeX = abs(vUv.x - 0.5) * 2.0;
          float botMask = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.2);
          float cornerCond = botMask * (0.35 + 0.65 * smoothstep(0.35, 1.0, edgeX));
          float condNoise = noise(vUv * vec2(14.0, 7.0) + vec2(0.0, uTime * 0.01));
          float condensation = cornerCond * (0.45 + 0.55 * condNoise) * uRainIntensity * 0.24;

          float sd1 = staticDrops(vUv, 14.0);
          float sd2 = staticDrops(vUv + vec2(0.41, 0.23), 24.0) * 0.72;
          vec2 r1 = rivuletLayer(vUv, uTime, 8.5);
          vec2 r2 = rivuletLayer(vUv + vec2(0.37, 0.61), uTime * 1.24, 13.5);

          float wetMask = clamp((max(sd1, sd2) * 0.68 + max(r1.x, r2.x * 0.85)) * uRainIntensity, 0.0, 1.0);
          float refractSpec = clamp((r1.y + r2.y * 0.7 + sd1 * 0.35) * uRainIntensity, 0.0, 1.0);

          vec3 dropCol = mix(vec3(0.76, 0.85, 0.94), uLightGlow * 1.18, clamp(uWarmth * 0.55 + refractSpec * 0.4, 0.0, 1.0));
          col = mix(col, vec3(0.68, 0.76, 0.82), condensation);
          col = mix(col, dropCol, wetMask * 0.88);
          col += vec3(0.92, 0.96, 1.0) * refractSpec * 0.24;

          alpha = max(alpha, condensation * 0.9 + wetMask * 0.46);
        }

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.72));
      }
    `,
  });
}
