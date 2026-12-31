import * as THREE from 'three';

export interface WaterShaderUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uFogColor: THREE.IUniform<THREE.Color>;
  uFogDensity: THREE.IUniform<number>;
  uHeightFogColor: THREE.IUniform<THREE.Color>;
  uHeightFogDensity: THREE.IUniform<number>;
  uHeightFogTop: THREE.IUniform<number>;
  uShallowColor: THREE.IUniform<THREE.Color>;
  uDeepColor: THREE.IUniform<THREE.Color>;
  uReflHorizon: THREE.IUniform<THREE.Color>;
  uReflZenith: THREE.IUniform<THREE.Color>;
  uSpecColor: THREE.IUniform<THREE.Color>;
  uSpecStrength: THREE.IUniform<number>;
  uRainIntensity: THREE.IUniform<number>;
  uWindStrength: THREE.IUniform<number>;
  uLightningFlash: THREE.IUniform<number>;
  uReflMap: THREE.IUniform<THREE.Texture | null>;
  uReflMatrix: THREE.IUniform<THREE.Matrix4>;
  uUsePlanarRefl: THREE.IUniform<number>;
}

/**
 * Alpine lake water shader featuring:
 * - Half-res planar reflection texture projected via mirrored camera matrix
 * - Schlick Fresnel blending deep teal water against sharp HDR scene reflections
 * - Domain-warped FBM wind ripples scaled by storm intensity
 * - Animated shoreline foam/lap line
 * - Expanding concentric raindrop splash rings during Storm Overcast / Night 3
 * - Matching exponential + low valley height mist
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
    uHeightFogColor: { value: fogColor.clone() },
    uHeightFogDensity: { value: 0.0024 },
    uHeightFogTop: { value: 26.0 },
    uShallowColor: { value: new THREE.Color(0x3b6c6c) },
    uDeepColor: { value: new THREE.Color(0x16384c) },
    uReflHorizon: { value: new THREE.Color(0xf0a870) },
    uReflZenith: { value: new THREE.Color(0x4573a8) },
    uSpecColor: { value: new THREE.Color(0xffdea3) },
    uSpecStrength: { value: 1.0 },
    uRainIntensity: { value: 0.0 },
    uWindStrength: { value: 0.35 },
    uLightningFlash: { value: 0.0 },
    uReflMap: { value: null },
    uReflMatrix: { value: new THREE.Matrix4() },
    uUsePlanarRefl: { value: 0.0 },
  };

  return new THREE.ShaderMaterial({
    name: 'Ridge9WaterShader',
    uniforms,
    transparent: true,
    depthWrite: true,
    vertexShader: /* glsl */ `
      attribute float aDepth;
      uniform float uTime;
      uniform float uWindStrength;
      uniform mat4 uReflMatrix;

      varying vec3 vWorldPos;
      varying float vDepth;
      varying float vFogDepth;
      varying vec4 vReflCoord;

      void main() {
        vec3 pos = position;
        float shoreAtten = smoothstep(0.0, 2.0, aDepth);
        float swellAmp = (0.04 + uWindStrength * 0.045) * shoreAtten;
        pos.y += sin(pos.x * 0.055 + uTime * (0.65 + uWindStrength * 0.4))
               * cos(pos.z * 0.072 - uTime * (0.52 + uWindStrength * 0.35)) * swellAmp;

        vec4 worldPos = modelMatrix * vec4(pos, 1.0);
        vWorldPos = worldPos.xyz;
        vDepth = aDepth;
        vReflCoord = uReflMatrix * worldPos;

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
      uniform vec3 uHeightFogColor;
      uniform float uHeightFogDensity;
      uniform float uHeightFogTop;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uReflHorizon;
      uniform vec3 uReflZenith;
      uniform vec3 uSpecColor;
      uniform float uSpecStrength;
      uniform float uRainIntensity;
      uniform float uWindStrength;
      uniform float uLightningFlash;
      uniform sampler2D uReflMap;
      uniform float uUsePlanarRefl;

      varying vec3 vWorldPos;
      varying float vDepth;
      varying float vFogDepth;
      varying vec4 vReflCoord;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      vec2 hash22(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.xx + p3.yz) * p3.zy);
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
        float speed = 1.0 + uWindStrength * 0.65;
        vec2 drift1 = vec2(uTime * 0.22 * speed, -uTime * 0.14 * speed);
        vec2 drift2 = vec2(-uTime * 0.17 * speed, uTime * 0.24 * speed);
        float n = 0.0;
        n += noise(p * 0.16 + drift1) * 0.48;
        n += noise(mat2(0.80, -0.60, 0.60, 0.80) * p * 0.34 + drift2) * 0.30;
        n += noise(mat2(0.54, 0.84, -0.84, 0.54) * p * 0.72 + drift1 * 1.35) * 0.16;
        n += noise(p * 1.45 - drift2 * 1.25) * 0.06;
        return n;
      }

      // Expanding concentric raindrop splash rings across lake surface
      float rainRingLayer(vec2 p, float scale, float timeOffset) {
        vec2 cell = floor(p * scale);
        vec2 local = fract(p * scale) - 0.5;
        vec2 rnd = hash22(cell + vec2(timeOffset * 1.7, timeOffset * 3.1));
        vec2 center = (rnd - 0.5) * 0.45;
        float t = fract(uTime * 1.45 + rnd.x * 4.7 + rnd.y * 2.3 + timeOffset);
        float d = length(local - center);
        float radius = t * 0.46;
        float ring = smoothstep(0.065, 0.0, abs(d - radius)) * (1.0 - t) * smoothstep(0.0, 0.08, t);
        return ring;
      }

      void main() {
        vec2 p = vWorldPos.xz;

        float eps = 0.42;
        float hC = rippleHeight(p);
        float hX = rippleHeight(p + vec2(eps, 0.0));
        float hZ = rippleHeight(p + vec2(0.0, eps));

        // Add subtle raindrop concentric splash perturbation during rainstorms
        float rainRipples = 0.0;
        if (uRainIntensity > 0.02) {
          float fadeRainDist = 1.0 - smoothstep(140.0, 420.0, vFogDepth);
          float r1 = rainRingLayer(p, 0.24, 0.0);
          float r2 = rainRingLayer(p + vec2(17.3, 9.1), 0.36, 0.53);
          rainRipples = (r1 + r2) * uRainIntensity * fadeRainDist;
        }

        float distFade = 1.0 - smoothstep(120.0, 520.0, vFogDepth) * 0.55;
        float slopeScale = (0.36 + uWindStrength * 0.16) * distFade;
        vec3 normal = normalize(vec3(
          (hC - hX) * slopeScale + rainRipples * 0.14,
          1.0,
          (hC - hZ) * slopeScale - rainRipples * 0.14
        ));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 sunDir = normalize(uSunDir);

        // Physically grounded Schlick Fresnel (F0 = 0.04 for water)
        float ndotv = clamp(dot(normal, viewDir), 0.0, 1.0);
        float fresnel = 0.05 + 0.90 * pow(1.0 - ndotv, 4.2);

        float depthMix = smoothstep(0.25, 5.2, vDepth);
        vec3 baseWater = mix(uShallowColor, uDeepColor, depthMix);

        // Analytical sky fallback reflection (always available)
        vec3 reflDir = reflect(-viewDir, normal);
        float skyHeight = clamp(reflDir.y, 0.0, 1.0);
        vec3 skyRefl = mix(uReflHorizon, uReflZenith, smoothstep(0.0, 0.46, skyHeight));

        // Sample half-res planar reflection render target with ripple distortion
        vec3 reflCol = skyRefl;
        if (uUsePlanarRefl > 0.5 && vReflCoord.w > 0.001) {
          vec2 projUv = vReflCoord.xy / vReflCoord.w;
          float distort = (0.012 + uWindStrength * 0.008) * (0.45 + 0.55 * (1.0 - ndotv));
          vec2 uv = projUv + normal.xz * distort;
          uv = clamp(uv, vec2(0.002), vec2(0.998));
          vec3 planar = texture2D(uReflMap, uv).rgb;
          float edgeMask = smoothstep(0.0, 0.06, projUv.x) * smoothstep(1.0, 0.94, projUv.x)
                         * smoothstep(0.0, 0.06, projUv.y) * smoothstep(1.0, 0.94, projUv.y);
          reflCol = mix(skyRefl, planar, edgeMask * 0.92);
        }

        // Crisp sun/moon specular glint path across ripples + slight lightning sheen
        float sunRefl = pow(max(dot(reflDir, sunDir), 0.0), 170.0);
        float sunSpread = pow(max(dot(reflDir, sunDir), 0.0), 20.0);
        reflCol += uSpecColor * (sunRefl * 2.2 + sunSpread * 0.28) * uSpecStrength * (1.0 - uRainIntensity * 0.55);
        reflCol += vec3(0.75, 0.85, 1.0) * uLightningFlash * 0.55;

        float breeze = smoothstep(0.32, 0.74, hC);
        vec3 col = mix(baseWater, reflCol, fresnel) * (0.94 + breeze * 0.08);

        // Brighten tiny raindrop splash ring crests subtly
        col += mix(uReflHorizon, vec3(0.88, 0.93, 0.98), 0.65) * rainRipples * 0.28;

        // Animated shoreline foam / gentle lap line hugging the lake perimeter
        float shoreBand = 1.0 - smoothstep(0.02, 0.95, vDepth);
        float lapWave = sin(vDepth * 11.5 - uTime * (1.55 + uWindStrength * 0.9) + hC * 3.6) * 0.5 + 0.5;
        float foamBreak = smoothstep(0.38, 0.76, lapWave * (0.65 + noise(p * 0.65 + uTime * 0.12) * 0.55));
        vec3 foamColor = mix(uReflHorizon, vec3(0.86, 0.89, 0.92), 0.58) * (0.68 + uRainIntensity * 0.22);
        col = mix(col, foamColor, shoreBand * foamBreak * (0.34 + uWindStrength * 0.12));

        // Base exponential distance fog matching scene.fog
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);

        // Soft low-altitude valley mist pooling over lake surface
        float mistAlt = clamp(1.0 - (vWorldPos.y / max(uHeightFogTop, 1.0)), 0.0, 1.0);
        float heightMist = (1.0 - exp(-vFogDepth * uHeightFogDensity * (0.55 + 0.45 * mistAlt))) * 0.48;
        float totalFog = clamp(max(fogFactor, fogFactor + heightMist * (1.0 - fogFactor)), 0.0, 1.0);
        vec3 blendedFog = mix(uFogColor, uHeightFogColor, clamp(heightMist * 1.4, 0.0, 1.0));
        col = mix(col, blendedFog, totalFog);

        float alpha = smoothstep(-0.08, 0.36, vDepth) * 0.95;
        if (alpha < 0.02) discard;

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}
