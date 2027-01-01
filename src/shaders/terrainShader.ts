import * as THREE from 'three';
import type { ScannedPbrSet } from '../engine/assetLoader';
import { WATER_LEVEL, WORLD_SIZE } from '../world/constants';
import type { PbrTextureSet } from '../world/proceduralTextures';

/**
 * Hybrid procedural + real CC0 scanned PBR terrain shader built on MeshStandardMaterial.onBeforeCompile
 * so Three.js shadows, golden-hour/moonlight directional lights, searchlight SpotLight,
 * and exponential fog all work seamlessly with zero extra render passes.
 *
 * Features:
 * - Real scanned forest floor (mossy pine needles) & dirt trail maps when present
 * - Biome blending (alpine meadow, pine-needle floor, damp mossy scree, high-elevation frost)
 * - Triplanar stratified granite on steep rock slopes (zero vertical UV stretching)
 * - High-frequency micro-detail & normal perturbation sharp at 4.0x binocular zoom
 * - Seamless winding dirt trails & logging road splatting with gravel shoulders & damp wheel ruts
 * - Glossy darkened wet shoreline band (water level up to ~1.25m, noise-modulated)
 * - Darkened ground-contact dirt/moss around tower, cabin, and radio pads
 */
export interface TerrainMaterialBundle {
  material: THREE.MeshStandardMaterial;
  setCloudShadows: (strength: number) => void;
  setHeightFog: (colorHex: number, density: number, topY: number) => void;
  setRainWetness: (rainIntensity: number) => void;
  updateTime: (elapsedTime: number) => void;
}

export function createTerrainPbrMaterial(
  splatMap: THREE.DataTexture,
  rockDetail: PbrTextureSet,
  groundMicro: THREE.CanvasTexture,
  forestFloor?: ScannedPbrSet,
  dirtTrail?: ScannedPbrSet,
): TerrainMaterialBundle {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1.0,
    metalness: 0.02,
  });

  const uTime = { value: 0 };
  const uCloudShadowStrength = { value: 0.44 };
  const uHeightFogColor = { value: new THREE.Color(0xe6a674) };
  const uHeightFogDensity = { value: 0.0022 };
  const uHeightFogTop = { value: 26.0 };
  const uRainWetness = { value: 0.0 };
  const hasForest = Boolean(forestFloor?.map);
  const hasDirt = Boolean(dirtTrail?.map);

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSplatMap = { value: splatMap };
    shader.uniforms.uRockMap = { value: rockDetail.map };
    shader.uniforms.uRockRoughMap = { value: rockDetail.roughnessMap };
    shader.uniforms.uRockNormalMap = { value: rockDetail.normalMap };
    shader.uniforms.uMicroMap = { value: groundMicro };
    shader.uniforms.uForestMap = { value: forestFloor?.map ?? groundMicro };
    shader.uniforms.uForestNormalMap = { value: forestFloor?.normalMap ?? rockDetail.normalMap };
    shader.uniforms.uForestRoughMap = { value: forestFloor?.roughnessMap ?? rockDetail.roughnessMap };
    shader.uniforms.uDirtMap = { value: dirtTrail?.map ?? groundMicro };
    shader.uniforms.uDirtNormalMap = { value: dirtTrail?.normalMap ?? rockDetail.normalMap };
    shader.uniforms.uDirtRoughMap = { value: dirtTrail?.roughnessMap ?? rockDetail.roughnessMap };
    shader.uniforms.uHasForest = { value: hasForest ? 1.0 : 0.0 };
    shader.uniforms.uHasDirt = { value: hasDirt ? 1.0 : 0.0 };
    shader.uniforms.uWorldSize = { value: WORLD_SIZE };
    shader.uniforms.uWaterLevel = { value: WATER_LEVEL };
    shader.uniforms.uTime = uTime;
    shader.uniforms.uCloudShadowStrength = uCloudShadowStrength;
    shader.uniforms.uHeightFogColor = uHeightFogColor;
    shader.uniforms.uHeightFogDensity = uHeightFogDensity;
    shader.uniforms.uHeightFogTop = uHeightFogTop;
    shader.uniforms.uRainWetness = uRainWetness;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;
        `,
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vec4 r9World = modelMatrix * vec4(transformed, 1.0);
        vTerrainWorldPos = r9World.xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform sampler2D uSplatMap;
        uniform sampler2D uRockMap;
        uniform sampler2D uRockRoughMap;
        uniform sampler2D uRockNormalMap;
        uniform sampler2D uMicroMap;
        uniform sampler2D uForestMap;
        uniform sampler2D uForestNormalMap;
        uniform sampler2D uForestRoughMap;
        uniform sampler2D uDirtMap;
        uniform sampler2D uDirtNormalMap;
        uniform sampler2D uDirtRoughMap;
        uniform float uHasForest;
        uniform float uHasDirt;
        uniform float uWorldSize;
        uniform float uWaterLevel;
        uniform float uTime;
        uniform float uCloudShadowStrength;
        uniform vec3 uHeightFogColor;
        uniform float uHeightFogDensity;
        uniform float uHeightFogTop;
        uniform float uRainWetness;

        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;

        vec3 r9TriWeights(vec3 n) {
          vec3 w = abs(n);
          w = pow(w, vec3(4.0));
          return w / max(w.x + w.y + w.z, 0.0001);
        }

        vec3 r9SampleTriplanar(sampler2D tex, vec3 p, vec3 w, float scale) {
          vec3 cx = texture2D(tex, p.zy * scale).rgb;
          vec3 cy = texture2D(tex, p.xz * scale).rgb;
          vec3 cz = texture2D(tex, p.xy * scale).rgb;
          return cx * w.x + cy * w.y + cz * w.z;
        }
        `,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        vec3 r9P = vTerrainWorldPos;
        vec3 r9N = normalize(vTerrainWorldNormal);
        vec3 r9W = r9TriWeights(r9N);
        float r9Slope = 1.0 - clamp(r9N.y, 0.0, 1.0);
        float r9Elev = r9P.y;

        // World UV into splat map (R=road, G=wheel ruts, B=moisture, A=pad clearing)
        vec2 splatUv = vec2(
          (r9P.x + uWorldSize * 0.5) / uWorldSize,
          1.0 - (r9P.z + uWorldSize * 0.5) / uWorldSize
        );
        vec4 r9Splat = texture2D(uSplatMap, splatUv);

        // Multi-scale rotated ground micro-detail so distant slopes & close turf stay lush without repetition
        vec2 r9UvRot = mat2(0.80, -0.60, 0.60, 0.80) * r9P.xz;
        vec2 r9UvRot2 = mat2(0.54, 0.84, -0.84, 0.54) * r9P.xz;
        float mCoarse = texture2D(uMicroMap, r9P.xz * 0.0052).r;
        float mMacro  = texture2D(uMicroMap, r9UvRot2 * 0.0145).r;
        float mMid    = texture2D(uMicroMap, r9UvRot * 0.028).r;
        float mFine   = texture2D(uMicroMap, r9P.xz * 0.115).r;
        float mBlade  = texture2D(uMicroMap, r9UvRot * 0.34).r;
        float microShade = mix(0.82, 1.16, mMid * 0.45 + mFine * 0.35 + mBlade * 0.20);

        // Triplanar stratified granite sampling (two scales to kill tiling!)
        vec3 rockMacro = r9SampleTriplanar(uRockMap, r9P, r9W, 0.014);
        vec3 rockMicro = r9SampleTriplanar(uRockMap, r9P, r9W, 0.056);
        vec3 rockCol = mix(rockMacro, rockMicro, 0.42);
        vec3 rockWarmTint = vec3(1.12, 0.98, 0.86);
        vec3 rockCoolTint = vec3(0.86, 0.86, 0.89);
        rockCol *= mix(rockWarmTint, rockCoolTint, smoothstep(0.32, 0.78, mCoarse));

        // Rich organic biome palette matched cleanly to 3D grass-blade root AO
        vec3 lakeBedCol    = vec3(0.050, 0.072, 0.064);
        vec3 drySandCol    = vec3(0.34, 0.24, 0.145) * microShade;
        vec3 wetSandCol    = vec3(0.10, 0.076, 0.052) * mix(0.88, 1.12, mFine);
        vec3 lushMossTurf  = vec3(0.088, 0.145, 0.052) * microShade;
        vec3 goldenMeadow  = vec3(0.185, 0.195, 0.076) * microShade;
        vec3 needleLitter  = vec3(0.078, 0.066, 0.036) * mix(0.85, 1.15, mFine);
        vec3 dampSoilCol   = vec3(0.086, 0.068, 0.048) * microShade;
        vec3 screeGravel   = vec3(0.185, 0.172, 0.155) * mix(0.80, 1.18, mFine);
        vec3 frostCol      = vec3(0.56, 0.54, 0.52) * mix(0.92, 1.08, mFine);
        vec3 gravelRoadCol = vec3(0.26, 0.17, 0.10) * mix(0.84, 1.14, mFine);
        vec3 rutDirtCol    = vec3(0.125, 0.078, 0.044) * mix(0.88, 1.12, mMid);
        vec3 shoulderCol   = vec3(0.195, 0.142, 0.092) * microShade;

        // Dual-scale macro+micro meadow breakup (eliminates uniform painted green!)
        float dryPatch = smoothstep(0.34, 0.74, mCoarse * 0.65 + mMacro * 0.35);
        vec3 meadowCol = mix(lushMossTurf, goldenMeadow, dryPatch);
        // Subtle dark grass-root micro-stipple matching 3D blade bases
        meadowCol *= mix(0.80, 1.08, smoothstep(0.22, 0.78, mBlade * 0.6 + mFine * 0.4));

        vec3 forestFloor = mix(lushMossTurf * 0.78, needleLitter, smoothstep(0.28, 0.72, mMacro * 0.55 + mMid * 0.45));

        // Blend real CC0 scanned Forest Ground 04 (dual-scale rotated to kill tiling!)
        if (uHasForest > 0.5) {
          vec3 ffA = texture2D(uForestMap, r9P.xz * 0.085).rgb;
          vec3 ffB = texture2D(uForestMap, r9UvRot * 0.024).rgb;
          vec3 ffScan = mix(ffB, ffA, 0.58);
          forestFloor = mix(forestFloor, ffScan * mix(0.76, 1.12, mMid) * vec3(0.95, 1.02, 0.88), 0.76);
          meadowCol = mix(meadowCol, ffScan * vec3(0.92, 1.18, 0.74), 0.46);
        }

        // Blend real CC0 scanned Brown Mud Leaves 01 onto dirt trails & ruts!
        if (uHasDirt > 0.5) {
          vec3 dtA = texture2D(uDirtMap, r9P.xz * 0.14).rgb;
          vec3 dtB = texture2D(uDirtMap, r9UvRot * 0.042).rgb;
          vec3 dtScan = mix(dtB, dtA, 0.62);
          gravelRoadCol = mix(gravelRoadCol, dtScan * vec3(1.18, 1.04, 0.88), 0.78);
          rutDirtCol = mix(rutDirtCol, dtScan * vec3(0.78, 0.66, 0.54), 0.74);
          shoulderCol = mix(shoulderCol, dtScan * vec3(1.02, 0.94, 0.78), 0.58);
        }

        // Elevation-based biome transition
        vec3 r9Alb = lakeBedCol;
        r9Alb = mix(r9Alb, drySandCol, smoothstep(uWaterLevel - 0.7, uWaterLevel + 0.9, r9Elev));
        vec3 lowVeg = mix(meadowCol, forestFloor, smoothstep(0.42, 0.80, mCoarse));
        r9Alb = mix(r9Alb, lowVeg, smoothstep(uWaterLevel + 1.0, uWaterLevel + 5.2, r9Elev));

        // Darken pine-needle litter & subtle canopy AO beneath dense conifer stands
        float forestMix = smoothstep(14.0, 48.0, r9Elev) * (1.0 - smoothstep(115.0, 165.0, r9Elev));
        r9Alb = mix(r9Alb, forestFloor * 0.84, forestMix * 0.66);

        // Moisture hollows & mossy scree darken soil
        float moistMix = clamp(r9Splat.b * (1.0 - r9Slope * 1.4), 0.0, 1.0);
        r9Alb = mix(r9Alb, dampSoilCol, moistMix * 0.58);

        // Gritty gravel / talus scree transition edging steep rocky faces
        float screeMask = smoothstep(0.08, 0.22, r9Slope) * (1.0 - smoothstep(0.24, 0.38, r9Slope));
        r9Alb = mix(r9Alb, screeGravel, screeMask * 0.52 * smoothstep(0.25, 0.72, mMid));

        // Steep cliff faces blend smoothly to triplanar granite (zero stretch!)
        float highRockBias = smoothstep(105.0, 178.0, r9Elev) * 0.55;
        float rockMask = clamp(smoothstep(0.14, 0.36, r9Slope + highRockBias * 0.28), 0.0, 1.0);
        float rockAO = mix(0.76, 1.06, smoothstep(0.2, 0.8, rockMacro.r));
        r9Alb = mix(r9Alb, rockCol * rockAO, rockMask);

        // Subtle high-elevation frost / mineral dusting on tallest distant ridge peaks
        float frostMask = smoothstep(155.0, 235.0, r9Elev + (mCoarse - 0.5) * 32.0) * smoothstep(0.08, 0.52, r9N.y);
        r9Alb = mix(r9Alb, frostCol, frostMask * 0.60);

        // Ground contact dirt/gravel pads under tower, cabin, and radio shed
        float padMix = r9Splat.a * (1.0 - smoothstep(0.26, 0.45, r9Slope));
        r9Alb = mix(r9Alb, shoulderCol * 0.82, padMix * 0.72);

        // Seamless winding dirt trails & logging road with gravel shoulders & damp twin wheel ruts
        float roadAmt = r9Splat.r * smoothstep(uWaterLevel + 0.4, uWaterLevel + 1.4, r9Elev);
        float shoulderEdge = smoothstep(0.04, 0.42, roadAmt);
        float coreRoad = smoothstep(0.32, 0.82, roadAmt);
        float ruts = r9Splat.g * coreRoad;
        r9Alb = mix(r9Alb, shoulderCol, shoulderEdge * 0.80);
        r9Alb = mix(r9Alb, gravelRoadCol, coreRoad * 0.94);
        r9Alb = mix(r9Alb, rutDirtCol, ruts * 0.86);

        // Glossy darkened wet shoreline band (water level up to ~1.25m, organic noise edge!)
        float wetEdge = uWaterLevel + 1.15 + (mMid - 0.5) * 0.62;
        float wetMask = (1.0 - smoothstep(wetEdge - 0.45, wetEdge + 0.28, r9Elev)) * smoothstep(uWaterLevel - 1.2, uWaterLevel - 0.25, r9Elev);
        float wetBand = clamp(wetMask, 0.0, 1.0);
        r9Alb = mix(r9Alb, wetSandCol, wetBand * 0.82);

        // Storm rain darkens soil, gravel road, and exposed rock slightly
        r9Alb *= mix(1.0, 0.76, uRainWetness * (0.45 + 0.55 * clamp(roadAmt + rockMask * 0.5, 0.0, 1.0)));

        // Gentle macro slope AO darkening in concavities/under cliffs
        r9Alb *= mix(1.0, 0.80, smoothstep(0.16, 0.62, r9Slope) * (1.0 - rockMask * 0.45));

        // Subtle procedural moving cloud shadows drifting slowly across the 2km valley
        vec2 cShadUv1 = r9P.xz * 0.00145 + vec2(uTime * 0.011, uTime * 0.0045);
        vec2 cShadUv2 = mat2(0.76, -0.65, 0.65, 0.76) * r9P.xz * 0.0029 + vec2(uTime * 0.016, -uTime * 0.006);
        float cShadowSample = texture2D(uMicroMap, cShadUv1).r * 0.65 + texture2D(uMicroMap, cShadUv2).r * 0.35;
        float cShadowMask = smoothstep(0.46, 0.74, cShadowSample) * uCloudShadowStrength;
        r9Alb *= mix(1.0, 0.56, clamp(cShadowMask, 0.0, 0.72));

        diffuseColor.rgb = r9Alb;
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        float r9RockRough = r9SampleTriplanar(uRockRoughMap, r9P, r9W, 0.022).g;
        float r9ForestRough = uHasForest > 0.5 ? texture2D(uForestRoughMap, r9P.xz * 0.085).g : 0.94;
        float r9DirtRough = uHasDirt > 0.5 ? texture2D(uDirtRoughMap, r9P.xz * 0.14).g : 0.82;
        // Matte moss/turf vs subtly smoother damp soil, pebbles & worn ruts
        float r9Rough = mix(r9ForestRough, 0.80, smoothstep(0.25, 0.80, mFine * 0.5 + moistMix * 0.5));
        r9Rough = mix(r9Rough, max(0.80, r9RockRough), rockMask);
        r9Rough = mix(r9Rough, min(r9DirtRough, 0.82), coreRoad * 0.75);
        r9Rough = mix(r9Rough, 0.64, ruts * 0.85);
        r9Rough = mix(r9Rough, 0.22, wetBand * 0.90); // Glossy wet shoreline catching sky/sun!
        r9Rough = mix(r9Rough, 0.30, uRainWetness * (0.35 + roadAmt * 0.55 + rockMask * 0.35));
        roughnessFactor = clamp(r9Rough, 0.18, 0.98);
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        #include <normal_fragment_maps>
        // Stronger tactile turf/soil + triplanar cliff normal relief (attenuated cleanly with distance)
        float r9CamDist = length(vViewPosition);
        float r9DetailFade = 1.0 - smoothstep(105.0, 560.0, r9CamDist) * 0.58;
        vec3 tnX = texture2D(uRockNormalMap, r9P.zy * 0.036).xyz * 2.0 - 1.0;
        vec3 tnY = texture2D(uRockNormalMap, r9P.xz * 0.048).xyz * 2.0 - 1.0;
        vec3 tnYFine = uHasForest > 0.5
          ? (texture2D(uForestNormalMap, r9P.xz * 0.085).xyz * 2.0 - 1.0)
          : (texture2D(uRockNormalMap, r9P.xz * 0.19).xyz * 2.0 - 1.0);
        if (uHasDirt > 0.5 && coreRoad > 0.05) {
          vec3 tnDirt = texture2D(uDirtNormalMap, r9P.xz * 0.14).xyz * 2.0 - 1.0;
          tnYFine = mix(tnYFine, tnDirt, coreRoad * 0.85);
        }
        vec3 tnZ = texture2D(uRockNormalMap, r9P.xy * 0.036).xyz * 2.0 - 1.0;
        vec3 triRaw = vec3(0.0, tnX.y, tnX.x) * r9W.x + vec3(tnY.x * 0.42 + tnYFine.x * 0.58, 0.0, tnY.y * 0.42 + tnYFine.y * 0.58) * r9W.y + vec3(tnZ.x, tnZ.y, 0.0) * r9W.z;
        float nStrength = mix(0.22, 0.42, max(rockMask, roadAmt * 0.65)) * (1.0 - wetBand * 0.72) * r9DetailFade;
        normal = normalize(normal + mat3(viewMatrix) * (triRaw * nStrength));
        `,
      )
      .replace(
        '#include <fog_fragment>',
        /* glsl */ `
        #include <fog_fragment>
        // Height-based valley mist pooling softly in lake basin & pine hollows while keeping peaks crisp
        float mistBand = clamp(1.0 - smoothstep(uWaterLevel + 1.0, uHeightFogTop, vTerrainWorldPos.y), 0.0, 1.0);
        float mistDist = length(vTerrainWorldPos - cameraPosition);
        float hMist = (1.0 - exp(-mistDist * uHeightFogDensity * mistBand)) * 0.56;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, clamp(hMist, 0.0, 0.62));
        `,
      );
  };

  material.customProgramCacheKey = () => 'ridge9-terrain-pbr-triplanar-v5-cc0';
  return {
    material,
    setCloudShadows(strength: number) {
      uCloudShadowStrength.value = strength;
    },
    setHeightFog(colorHex: number, density: number, topY: number) {
      uHeightFogColor.value.setHex(colorHex);
      uHeightFogDensity.value = density;
      uHeightFogTop.value = topY;
    },
    setRainWetness(rainIntensity: number) {
      uRainWetness.value = Math.max(0, Math.min(1, rainIntensity));
    },
    updateTime(elapsedTime: number) {
      uTime.value = elapsedTime;
    },
  };
}
