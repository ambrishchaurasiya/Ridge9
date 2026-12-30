import * as THREE from 'three';
import type { PbrTextureSet } from '../world/proceduralTextures';

/**
 * Triplanar stratified granite rock PBR material (zero vertical UV stretching)
 * shared by the West rocky cliff overhang and all instanced valley/shoreline boulders.
 */
export function createTriplanarRockMaterial(
  rockDetail: PbrTextureSet,
  groundMicro: THREE.CanvasTexture,
  options?: {
    scale?: number;
    mossTop?: boolean;
    undersideDarken?: boolean;
  },
): THREE.MeshStandardMaterial {
  const scale = options?.scale ?? 0.055;
  const mossTop = options?.mossTop ?? true;
  const undersideDarken = options?.undersideDarken ?? true;

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.03,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRockMap = { value: rockDetail.map };
    shader.uniforms.uRockRoughMap = { value: rockDetail.roughnessMap };
    shader.uniforms.uRockNormalMap = { value: rockDetail.normalMap };
    shader.uniforms.uMicroMap = { value: groundMicro };
    shader.uniforms.uTriScale = { value: scale };
    shader.uniforms.uMossTop = { value: mossTop ? 1.0 : 0.0 };
    shader.uniforms.uUndersideDarken = { value: undersideDarken ? 1.0 : 0.0 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNormal;
        `,
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vec4 rkLocal = vec4(transformed, 1.0);
        vec3 rkNorm = objectNormal;
        #ifdef USE_INSTANCING
          rkLocal = instanceMatrix * rkLocal;
          rkNorm = mat3(instanceMatrix) * rkNorm;
        #endif
        vec4 rkWorld = modelMatrix * rkLocal;
        vRockWorldPos = rkWorld.xyz;
        vRockWorldNormal = normalize(mat3(modelMatrix) * rkNorm);
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform sampler2D uRockMap;
        uniform sampler2D uRockRoughMap;
        uniform sampler2D uRockNormalMap;
        uniform sampler2D uMicroMap;
        uniform float uTriScale;
        uniform float uMossTop;
        uniform float uUndersideDarken;

        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNormal;

        vec3 rkWeights(vec3 n) {
          vec3 w = pow(abs(n), vec3(4.5));
          return w / max(w.x + w.y + w.z, 0.0001);
        }

        vec3 rkTri(sampler2D tex, vec3 p, vec3 w, float s) {
          return texture2D(tex, p.zy * s).rgb * w.x
               + texture2D(tex, p.xz * s).rgb * w.y
               + texture2D(tex, p.xy * s).rgb * w.z;
        }
        `,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        vec3 rkP = vRockWorldPos;
        vec3 rkN = normalize(vRockWorldNormal);
        vec3 rkW = rkWeights(rkN);

        vec3 rMacro = rkTri(uRockMap, rkP, rkW, uTriScale);
        vec3 rMicro = rkTri(uRockMap, rkP, rkW, uTriScale * 3.4);
        float mVar = texture2D(uMicroMap, rkP.xz * 0.045 + rkP.y * 0.025).r;

        // Horizontal sedimentary warmth bands + granite crevices
        float strataBand = sin(rkP.y * 0.38 + mVar * 2.2) * 0.5 + 0.5;
        vec3 graniteBase = mix(rMacro, rMicro, 0.38) * 1.18;
        vec3 warmBand = vec3(1.16, 1.00, 0.85);
        vec3 coolBand = vec3(0.88, 0.85, 0.83);
        graniteBase *= mix(coolBand, warmBand, strataBand * 0.65 + mVar * 0.25);

        // Crevice AO darkening
        graniteBase *= mix(0.76, 1.08, smoothstep(0.18, 0.80, rMacro.r));

        // Optional mossy/lichen growth on upward-facing ledges
        float mossMask = uMossTop * smoothstep(0.62, 0.86, rkN.y) * smoothstep(0.32, 0.72, mVar);
        vec3 mossCol = vec3(0.14, 0.18, 0.075) * mix(0.90, 1.12, rMicro.r);
        graniteBase = mix(graniteBase, mossCol, mossMask * 0.72);

        // Subtle natural overhang underside AO (keeps shadow face legible)
        float underAO = 1.0 - uUndersideDarken * smoothstep(0.05, -0.58, rkN.y) * 0.26;
        diffuseColor.rgb *= graniteBase * underAO;
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        float rRough = rkTri(uRockRoughMap, rkP, rkW, uTriScale * 1.4).g;
        roughnessFactor = clamp(mix(max(0.82, rRough), 0.96, mossMask), 0.76, 0.98);
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        #include <normal_fragment_maps>
        vec3 rnX = texture2D(uRockNormalMap, rkP.zy * uTriScale * 1.5).xyz * 2.0 - 1.0;
        vec3 rnY = texture2D(uRockNormalMap, rkP.xz * uTriScale * 1.5).xyz * 2.0 - 1.0;
        vec3 rnZ = texture2D(uRockNormalMap, rkP.xy * uTriScale * 1.5).xyz * 2.0 - 1.0;
        vec3 rkRaw = vec3(0.0, rnX.y, rnX.x) * rkW.x + vec3(rnY.x, 0.0, rnY.y) * rkW.y + vec3(rnZ.x, rnZ.y, 0.0) * rkW.z;
        normal = normalize(normal + mat3(viewMatrix) * (rkRaw * 0.26));
        `,
      );
  };

  const key = `ridge9-triplanar-rock-${scale}-${mossTop}-${undersideDarken}`;
  material.customProgramCacheKey = () => key;
  return material;
}
