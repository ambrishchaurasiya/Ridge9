import * as THREE from 'three';

export interface SkyShaderUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uTime: THREE.IUniform<number>;
}

export function createSkyMaterial(sunDirection: THREE.Vector3): THREE.ShaderMaterial {
  const uniforms: SkyShaderUniforms = {
    uSunDir: { value: sunDirection.clone().normalize() },
    uTime: { value: 0 },
  };

  return new THREE.ShaderMaterial({
    name: 'Ridge9SkyShader',
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        vec3 sunDir = normalize(uSunDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Firewatch-inspired golden hour gradient
        vec3 horizonColor = vec3(0.95, 0.69, 0.46);
        vec3 midSkyColor  = vec3(0.86, 0.66, 0.56);
        vec3 zenithColor  = vec3(0.24, 0.42, 0.64);
        vec3 belowColor   = vec3(0.76, 0.55, 0.39);

        vec3 sky = mix(horizonColor, midSkyColor, smoothstep(0.0, 0.24, h));
        sky = mix(sky, zenithColor, smoothstep(0.14, 0.78, h));
        if (dir.y < 0.0) {
          sky = mix(horizonColor, belowColor, smoothstep(0.0, -0.35, dir.y));
        }

        // Warm atmospheric glow near the sun azimuth
        float sunDot = max(dot(dir, sunDir), 0.0);
        float mieGlow = pow(sunDot, 5.0) * 0.42 + pow(sunDot, 36.0) * 0.45;
        float horizonBand = exp(-abs(dir.y) * 5.2);
        sky += vec3(1.0, 0.72, 0.40) * (mieGlow * (0.45 + 0.55 * horizonBand));

        // Subtle high-altitude golden-lit cloud wisps
        if (dir.y > 0.025) {
          vec2 cloudUv = dir.xz / (dir.y + 0.14) * 0.85;
          cloudUv += vec2(uTime * 0.0035, -uTime * 0.0012);
          float c = fbm(cloudUv * vec2(1.1, 1.7));
          float cloudMask = smoothstep(0.52, 0.80, c) * smoothstep(0.025, 0.16, dir.y) * (1.0 - smoothstep(0.58, 0.92, dir.y));
          vec3 cloudShadow = vec3(0.64, 0.50, 0.54);
          vec3 cloudLit = mix(vec3(0.95, 0.80, 0.64), vec3(0.98, 0.85, 0.68), pow(sunDot, 2.5));
          vec3 cloudCol = mix(cloudShadow, cloudLit, 0.55 + 0.45 * pow(sunDot, 1.5));
          sky = mix(sky, cloudCol, cloudMask * 0.22);
        }

        // Crisp solar disc + soft halo
        float sunDisc = smoothstep(0.99905, 0.99965, dot(dir, sunDir));
        float sunHalo = smoothstep(0.985, 0.9995, dot(dir, sunDir)) * 0.25;
        sky += vec3(1.0, 0.93, 0.76) * (sunDisc * 2.2 + sunHalo);

        // Keep slightly under whiteout for clean ACES rolloff
        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
}
