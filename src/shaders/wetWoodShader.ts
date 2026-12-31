import * as THREE from 'three';

export interface WetWoodHandle {
  setWeather: (rainIntensity: number, elapsedTime: number) => void;
}

/**
 * Lightweight onBeforeCompile wetness & puddle-patch shader for exterior wood planks,
 * railings, stairs, landings, and dock surfaces.
 *
 * Darkens wet wood albedo and drops roughness into irregular streaky puddle patches (0.12–0.28)
 * with subtle expanding raindrop splash rings on horizontal surfaces during heavy rain!
 */
export function attachWetWoodShader(
  materials: THREE.MeshStandardMaterial[],
  cacheTag = 'ridge9-wet-wood-v1',
): WetWoodHandle {
  const uRainWetness = { value: 0.0 };
  const uWetTime = { value: 0.0 };

  materials.forEach((mat, idx) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uRainWetness = uRainWetness;
      shader.uniforms.uWetTime = uWetTime;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          varying vec3 vWetWorldPos;
          varying vec3 vWetWorldNormal;
          `,
        )
        .replace(
          '#include <worldpos_vertex>',
          /* glsl */ `
          #include <worldpos_vertex>
          vec4 wwPos = modelMatrix * vec4(transformed, 1.0);
          vWetWorldPos = wwPos.xyz;
          vWetWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
          `,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform float uRainWetness;
          uniform float uWetTime;
          varying vec3 vWetWorldPos;
          varying vec3 vWetWorldNormal;

          float wwHash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }

          float wwNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(wwHash(i), wwHash(i + vec2(1.0, 0.0)), f.x),
              mix(wwHash(i + vec2(0.0, 1.0)), wwHash(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }

          float wwPuddleRipple(vec2 p) {
            vec2 cell = floor(p * 1.9);
            vec2 local = fract(p * 1.9) - 0.5;
            vec2 rnd = vec2(wwHash(cell), wwHash(cell + 17.3));
            float t = fract(uWetTime * 2.1 + rnd.x * 6.0);
            float d = length(local - (rnd - 0.5) * 0.45);
            return smoothstep(0.06, 0.0, abs(d - t * 0.42)) * (1.0 - t) * smoothstep(0.0, 0.08, t);
          }
          `,
        )
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
          #include <color_fragment>
          // Mask out cabin interior floor so only exposed exterior wood gets soaked!
          float wwInCabin = step(abs(vWetWorldPos.x), 2.42) * step(abs(vWetWorldPos.z), 2.42) * step(31.8, vWetWorldPos.y) * step(vWetWorldPos.y, 35.2);
          float wwExposed = 1.0 - wwInCabin;
          float wwUp = smoothstep(0.25, 0.85, vWetWorldNormal.y);
          float wwStreak = wwNoise(vWetWorldPos.xz * vec2(0.85, 2.2)) * 0.65 + wwNoise(vWetWorldPos.xz * 2.8) * 0.35;
          float wwPuddle = smoothstep(0.42, 0.72, wwStreak) * wwUp * wwExposed * uRainWetness;
          float wwDamp = wwExposed * uRainWetness * (0.45 + 0.55 * wwUp);
          diffuseColor.rgb *= mix(1.0, 0.62, wwDamp);
          diffuseColor.rgb *= mix(1.0, 0.78, wwPuddle);
          `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `
          #include <roughnessmap_fragment>
          float wwRip = 0.0;
          if (wwPuddle > 0.15) {
            wwRip = wwPuddleRipple(vWetWorldPos.xz) * wwPuddle;
          }
          roughnessFactor = mix(roughnessFactor, 0.44, wwDamp * 0.65);
          roughnessFactor = mix(roughnessFactor, 0.14, wwPuddle * 0.92);
          roughnessFactor = clamp(roughnessFactor + wwRip * 0.18, 0.12, 0.98);
          `,
        );
    };
    mat.customProgramCacheKey = () => `${cacheTag}-${idx}`;
  });

  return {
    setWeather(rainIntensity: number, elapsedTime: number) {
      uRainWetness.value = Math.max(0, Math.min(1, rainIntensity));
      uWetTime.value = elapsedTime;
    },
  };
}
