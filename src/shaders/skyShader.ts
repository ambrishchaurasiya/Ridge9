import * as THREE from 'three';

export interface SkyUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uMoonDir: THREE.IUniform<THREE.Vector3>;
  uTime: THREE.IUniform<number>;
  uZenithColor: THREE.IUniform<THREE.Color>;
  uMidColor: THREE.IUniform<THREE.Color>;
  uHorizonColor: THREE.IUniform<THREE.Color>;
  uBelowColor: THREE.IUniform<THREE.Color>;
  uMieColor: THREE.IUniform<THREE.Color>;
  uMieStrength: THREE.IUniform<number>;
  uSunIntensity: THREE.IUniform<number>;
  uMoonIntensity: THREE.IUniform<number>;
  uMoonScale: THREE.IUniform<number>;
  uBloodMoon: THREE.IUniform<number>;
  uStarIntensity: THREE.IUniform<number>;
  uCloudiness: THREE.IUniform<number>;
  uCloudLitColor: THREE.IUniform<THREE.Color>;
  uCloudShadowColor: THREE.IUniform<THREE.Color>;
  uCloudSpeed: THREE.IUniform<number>;
}

/**
 * Physically inspired Rayleigh + Mie scattering sky dome with:
 * - Crisp sun disc & Mie forward-scattering horizon glow
 * - Pale textured moon disc & soft earthshine halo (supports blood-moon scale/tint anomaly)
 * - Multi-layer twinkling starfield (masked behind clouds & horizon)
 * - Dual-layer drifting clouds (high wispy cirrus + thicker low ridge deck)
 */
export function createSkyMaterial(initialSunDir: THREE.Vector3): THREE.ShaderMaterial {
  const uniforms: SkyUniforms = {
    uSunDir: { value: initialSunDir.clone().normalize() },
    uMoonDir: { value: new THREE.Vector3(0.32, 0.50, -0.80).normalize() },
    uTime: { value: 0 },
    uZenithColor: { value: new THREE.Color(0x28548a) },
    uMidColor: { value: new THREE.Color(0xb88672) },
    uHorizonColor: { value: new THREE.Color(0xefa972) },
    uBelowColor: { value: new THREE.Color(0xaa7c58) },
    uMieColor: { value: new THREE.Color(0xffb866) },
    uMieStrength: { value: 0.72 },
    uSunIntensity: { value: 1.0 },
    uMoonIntensity: { value: 0.0 },
    uMoonScale: { value: 1.0 },
    uBloodMoon: { value: 0.0 },
    uStarIntensity: { value: 0.0 },
    uCloudiness: { value: 0.42 },
    uCloudLitColor: { value: new THREE.Color(0xffd7a8) },
    uCloudShadowColor: { value: new THREE.Color(0x6d5762) },
    uCloudSpeed: { value: 1.0 },
  };

  return new THREE.ShaderMaterial({
    name: 'Ridge9RayleighMieSky',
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
      uniform vec3 uMoonDir;
      uniform float uTime;
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uBelowColor;
      uniform vec3 uMieColor;
      uniform float uMieStrength;
      uniform float uSunIntensity;
      uniform float uMoonIntensity;
      uniform float uMoonScale;
      uniform float uBloodMoon;
      uniform float uStarIntensity;
      uniform float uCloudiness;
      uniform vec3 uCloudLitColor;
      uniform vec3 uCloudShadowColor;
      uniform float uCloudSpeed;

      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm4(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.03 + vec2(11.3, 4.7);
          a *= 0.5;
        }
        return v;
      }

      float starsLayer(vec3 dir, float scale, float density) {
        vec2 uv = vec2(atan(dir.x, -dir.z) / 6.283185 + 0.5, asin(clamp(dir.y, -1.0, 1.0)) / 1.570796);
        vec2 grid = uv * scale;
        vec2 id = floor(grid);
        vec2 gv = fract(grid) - 0.5;
        float rnd = hash21(id);
        if (rnd < density) return 0.0;
        vec2 offset = vec2(hash21(id + 3.1) - 0.5, hash21(id + 7.7) - 0.5) * 0.6;
        float d = length(gv - offset);
        float twinkle = 0.72 + 0.28 * sin(uTime * (1.2 + rnd * 2.5) + rnd * 62.8);
        float star = smoothstep(0.11, 0.015, d) * twinkle;
        return star * smoothstep(density, 1.0, rnd);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        vec3 sunDir = normalize(uSunDir);
        vec3 moonDir = normalize(uMoonDir);
        float elev = clamp(dir.y, 0.0, 1.0);

        // Rayleigh atmospheric zenith -> mid-sky -> horizon scattering curve
        float opticalDepth = pow(1.0 - elev, 2.2);
        vec3 sky = mix(uZenithColor, uMidColor, smoothstep(0.12, 0.86, 1.0 - elev));
        sky = mix(sky, uHorizonColor, smoothstep(0.55, 1.0, opticalDepth));
        if (dir.y < 0.0) {
          sky = mix(uHorizonColor, uBelowColor, smoothstep(0.0, -0.32, dir.y));
        }

        // Henyey-Greenstein-inspired Mie forward scattering around sun azimuth
        float sunCos = max(dot(dir, sunDir), 0.0);
        float horizonBand = exp(-abs(dir.y) * 4.5);
        float mieWide = pow(sunCos, 4.0) * 0.42;
        float mieTight = pow(sunCos, 32.0) * 0.62;
        sky += uMieColor * (mieWide + mieTight) * uMieStrength * (0.45 + 0.65 * horizonBand);

        // Subtle warm anti-solar twilight belt (Belt of Venus)
        float antiSun = max(dot(dir, -sunDir), 0.0);
        sky += uMidColor * pow(antiSun, 3.0) * horizonBand * 0.14 * uSunIntensity;

        // Crisp sun disc + warm corona (faded nicely under storm overcast)
        if (uSunIntensity > 0.01 && sunDir.y > -0.14) {
          float sDot = dot(dir, sunDir);
          float disc = smoothstep(0.99905, 0.99962, sDot);
          float halo = smoothstep(0.986, 0.9995, sDot) * 0.35;
          sky += mix(uMieColor, vec3(1.0, 0.96, 0.86), 0.72) * (disc * 3.8 + halo) * uSunIntensity;
        }

        // Pale moon disc with subtle lunar maria + cool earthshine glow (supports Blood Moon anomaly!)
        float effectiveMoonVis = max(uMoonIntensity, uBloodMoon * 0.95);
        if (effectiveMoonVis > 0.01 && moonDir.y > -0.12) {
          float mDot = dot(dir, moonDir);
          float baseAngle = 0.042 * max(0.8, uMoonScale);
          float edgeOuter = cos(baseAngle);
          float edgeInner = cos(baseAngle * 0.82);
          float moonDisc = smoothstep(edgeOuter, edgeInner, mDot);
          if (moonDisc > 0.001) {
            vec3 mUp = abs(moonDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
            vec3 mRight = normalize(cross(mUp, moonDir));
            vec3 mTangentUp = cross(moonDir, mRight);
            vec2 mUv = vec2(dot(dir - moonDir, mRight), dot(dir - moonDir, mTangentUp)) * (26.0 / max(1.0, uMoonScale));
            float maria = 0.76 + 0.28 * fbm4(mUv * 2.2 + 1.5);
            vec3 normalMoon = vec3(0.86, 0.91, 1.0) * 2.1;
            vec3 bloodMoonCol = vec3(1.65, 0.34, 0.16);
            vec3 moonColor = mix(normalMoon, bloodMoonCol, uBloodMoon) * maria;
            sky = mix(sky, moonColor, moonDisc * effectiveMoonVis);
          }
          vec3 haloCol = mix(vec3(0.55, 0.70, 0.92), vec3(0.95, 0.22, 0.10), uBloodMoon);
          float earthshine = (pow(max(mDot, 0.0), 8.0) * 0.16 + pow(max(mDot, 0.0), 42.0) * 0.30) * effectiveMoonVis;
          sky += haloCol * earthshine;
        }

        // Twinkling starfield visible at twilight/night with crisper contrast & richer Milky Way dust band
        float starMask = uStarIntensity * smoothstep(0.025, 0.22, dir.y) * (1.0 - smoothstep(0.55, 0.94, uCloudiness));
        if (starMask > 0.01) {
          float s1 = starsLayer(dir, 145.0, 0.958);
          float s2 = starsLayer(dir + vec3(0.17, 0.0, 0.29), 260.0, 0.974) * 0.8;
          // Rich arched Milky Way dust band with subtle warm-blue core variation
          float mwBand = exp(-pow((dir.x * 0.72 + dir.z * 0.34 - 0.16), 2.0) * 11.5) * smoothstep(0.08, 0.45, dir.y);
          float mwNoise = fbm4(dir.xz * 3.8 + vec2(2.1, -1.4));
          float mwDust = smoothstep(0.32, 0.78, fbm4(dir.xz * 7.5 - vec2(0.8, 3.2)));
          vec3 mwColor = mix(vec3(0.22, 0.30, 0.48), vec3(0.42, 0.38, 0.54), mwDust * 0.45);
          vec3 starsCol = vec3(0.90, 0.94, 1.0) * (s1 * 1.75 + s2 * 1.05) + mwColor * mwBand * mwNoise * 0.34;
          sky += starsCol * starMask;
        }

        // Dual-layer drifting clouds: high wispy cirrus + richer low ridge deck with silver-lining rims
        if (dir.y > 0.015) {
          float tMove = uTime * uCloudSpeed;
          vec2 domeUv = dir.xz / (dir.y + 0.15);

          vec3 activeLightDir = uSunIntensity >= uMoonIntensity ? sunDir : moonDir;
          float lightAlign = max(dot(dir, activeLightDir), 0.0);
          float stormFactor = smoothstep(0.62, 0.92, uCloudiness);

          // Layer 1: High wispy cirrus streaks
          vec2 cirrusUv = domeUv * vec2(0.75, 1.45) + vec2(tMove * 0.004, -tMove * 0.0018);
          float c1 = fbm4(cirrusUv * 1.6);
          float cirrusMask = smoothstep(0.54 - uCloudiness * 0.12, 0.85, c1)
                           * smoothstep(0.02, 0.16, dir.y)
                           * (1.0 - smoothstep(0.65, 0.96, dir.y));
          vec3 cirrusCol = mix(uCloudShadowColor, uCloudLitColor, 0.62 + 0.38 * pow(lightAlign, 2.0));
          sky = mix(sky, cirrusCol, cirrusMask * (0.22 + uCloudiness * 0.18));

          // Layer 2: Volumetric-feeling ridge clouds with dark storm undersides & bright silver-lining edges
          vec2 lowUv = domeUv * 0.62 + vec2(tMove * 0.0095, tMove * 0.0038);
          float c2 = fbm4(lowUv * 2.1);
          float c2Edge = fbm4((lowUv + activeLightDir.xz * 0.095) * 2.1);
          float thresh = mix(0.66, 0.25, uCloudiness);
          float lowMask = smoothstep(thresh, thresh + 0.25, c2)
                        * smoothstep(0.015, 0.14, dir.y);
          float densityShade = smoothstep(thresh, thresh + 0.45, c2);
          float rimLight = clamp((c2 - c2Edge) * 3.1 + 0.42, 0.0, 1.0);
          float silverLining = pow(lightAlign, 4.0) * (1.0 - smoothstep(0.55, 0.95, lowMask)) * 0.95;
          vec3 underside = uCloudShadowColor * mix(0.95, 0.68, stormFactor * densityShade);
          vec3 lowCol = mix(underside, uCloudLitColor, clamp(rimLight * 0.72 + pow(lightAlign, 3.0) * 0.45, 0.0, 1.0));
          lowCol += uCloudLitColor * silverLining * (0.65 - stormFactor * 0.28);
          float lowOpacity = lowMask * mix(0.46, 0.94, uCloudiness);
          sky = mix(sky, lowCol, lowOpacity);
        }

        // Smooth warm atmospheric horizon scattering band so peaks dissolve seamlessly into fog
        float horizonBlend = exp(-abs(dir.y) * 12.0);
        vec3 warmBand = mix(uHorizonColor, uMieColor, uSunIntensity * 0.28);
        sky = mix(sky, warmBand, horizonBlend * 0.46);

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
}
