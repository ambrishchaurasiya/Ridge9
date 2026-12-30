import * as THREE from 'three';

export interface WaterShaderUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uFogColor: THREE.IUniform<THREE.Color>;
  uFogDensity: THREE.IUniform<number>;
}

/**
 * Organic alpine lake water shader with domain-warped FBM ripples
 * (zero checkerboard interference), Fresnel sky/sun reflection, and fog blending.
 */
export function createWaterMaterial(
  sunDirection: THREE.Vector3,
  fogColor: THREE.Color,
  fogDensity: number,
): THREE.ShaderMaterial {
  const uniforms: WaterShaderUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: sunDirection.clone().normalize() },
    uFogColor: { value: fogColor.clone() },
    uFogDensity: { value: fogDensity },
  };

  return new THREE.ShaderMaterial({
    name: 'Ridge9WaterShader',
    uniforms,
    transparent: true,
    depthWrite: true,
    vertexShader: /* glsl */ `
      attribute float aDepth;
      uniform float uTime;

      varying vec3 vWorldPos;
      varying float vDepth;
      varying float vFogDepth;

      void main() {
        vec3 pos = position;
        float shoreAtten = smoothstep(0.0, 1.8, aDepth);
        pos.y += sin(pos.x * 0.055 + uTime * 0.65) * cos(pos.z * 0.072 - uTime * 0.52) * 0.045 * shoreAtten;

        vec4 worldPos = modelMatrix * vec4(pos, 1.0);
        vWorldPos = worldPos.xyz;
        vDepth = aDepth;

        vec4 mvPos = viewMatrix * worldPos;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying float vDepth;
      varying float vFogDepth;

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

      float rippleHeight(vec2 p) {
        vec2 drift1 = vec2(uTime * 0.22, -uTime * 0.14);
        vec2 drift2 = vec2(-uTime * 0.17, uTime * 0.24);
        float n = 0.0;
        n += noise(p * 0.16 + drift1) * 0.50;
        n += noise(mat2(0.80, -0.60, 0.60, 0.80) * p * 0.34 + drift2) * 0.30;
        n += noise(mat2(0.54, 0.84, -0.84, 0.54) * p * 0.72 + drift1 * 1.4) * 0.15;
        n += noise(p * 1.45 - drift2 * 1.3) * 0.05;
        return n;
      }

      void main() {
        vec2 p = vWorldPos.xz;

        // Finite-difference normal from organic multi-octave drifting noise
        float eps = 0.45;
        float hC = rippleHeight(p);
        float hX = rippleHeight(p + vec2(eps, 0.0));
        float hZ = rippleHeight(p + vec2(0.0, eps));
        float distFade = 1.0 - smoothstep(120.0, 520.0, vFogDepth) * 0.55;
        vec3 normal = normalize(vec3((hC - hX) * 0.42 * distFade, 1.0, (hC - hZ) * 0.42 * distFade));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 sunDir = normalize(uSunDir);

        // Fresnel blend between deep alpine teal water and warm golden sky reflection
        float ndotv = clamp(dot(normal, viewDir), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 3.6) * 0.78 + 0.12;

        vec3 shallowCol = vec3(0.24, 0.43, 0.43);
        vec3 deepCol    = vec3(0.09, 0.22, 0.30);
        float depthMix = smoothstep(0.25, 4.8, vDepth);
        vec3 baseWater = mix(shallowCol, deepCol, depthMix);

        vec3 reflDir = reflect(-viewDir, normal);
        float skyHeight = clamp(reflDir.y, 0.0, 1.0);
        vec3 reflHorizon = vec3(0.95, 0.72, 0.50);
        vec3 reflZenith = vec3(0.31, 0.49, 0.69);
        vec3 reflCol = mix(reflHorizon, reflZenith, smoothstep(0.0, 0.46, skyHeight));

        float sunRefl = pow(max(dot(reflDir, sunDir), 0.0), 160.0);
        float sunSpread = pow(max(dot(reflDir, sunDir), 0.0), 20.0);
        reflCol += vec3(1.0, 0.87, 0.64) * (sunRefl * 2.1 + sunSpread * 0.28);

        // Soft breeze streak variation across the lake surface
        float breeze = smoothstep(0.32, 0.74, hC);
        vec3 col = mix(baseWater, reflCol, fresnel) * (0.94 + breeze * 0.10);

        // Subtle shoreline foam/wetness rim
        float edge = 1.0 - smoothstep(0.05, 0.65, vDepth);
        float shoreWave = smoothstep(0.45, 0.80, sin(vDepth * 10.0 - uTime * 1.6 + hC * 3.0) * 0.5 + 0.5);
        col = mix(col, vec3(0.87, 0.77, 0.65), edge * shoreWave * 0.24);

        // Match exponential fog seamlessly
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = smoothstep(-0.08, 0.40, vDepth) * 0.94;
        if (alpha < 0.02) discard;

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}
