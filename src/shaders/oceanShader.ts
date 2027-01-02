import * as THREE from 'three';
import { OUTER_WORLD_HALF, SEA_LEVEL, getWorldHeight } from '../world/biomes';

export interface OceanShaderBundle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  refreshDepth: () => void;
  dispose: () => void;
}

/**
 * Milestone 16 Living Animated Ocean Shader:
 * - Multi-directional 3D Gerstner wave swells (calm near shore, taller rolling offshore)
 * - Depth-based water tint via baked `aDepth = SEA_LEVEL - getWorldHeight(x, z)`:
 *   deep sapphire-navy offshore -> luminous coastal turquoise shallows
 * - Animated white wave crests + rolling shoreline surf foam bands
 * - Sun / moon Blinn-Phong specular sparkle + Schlick Fresnel sky reflection
 * - Masked cleanly outside ±512m core Ridge 9 basin (never overlaps CentralLake)
 */
export function createGlobalOcean(): OceanShaderBundle {
  const span = OUTER_WORLD_HALF * 2.55;
  const segs = 96; // Smooth Gerstner swells with ~44% fewer vertices across 5km expanse
  const geo = new THREE.PlaneGeometry(span, span, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const depths = new Float32Array(pos.count);
  const fillDepths = () => {
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wz = pos.getZ(i);
      depths[i] = SEA_LEVEL - getWorldHeight(wx, wz);
    }
    const existing = geo.getAttribute('aDepth') as THREE.BufferAttribute | undefined;
    if (existing) {
      existing.needsUpdate = true;
    } else {
      geo.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));
    }
  };
  fillDepths();

  const material = new THREE.ShaderMaterial({
    name: 'Ridge9LivingOcean',
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(-0.7, 0.25, -0.6).normalize() },
      uFogColor: { value: new THREE.Color(0x9bb2c2) },
      uFogDensity: { value: 0.0007 },
      uIsNight: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aDepth;
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vDepth;
      varying float vCrest;
      varying vec3 vWaveNormal;

      // Single Gerstner swell returning displacement + accumulating partial derivatives
      vec3 gerstner(vec2 dir, float steep, float wl, float speed, vec2 xz, float t, inout vec3 tang, inout vec3 bitang) {
        float k = 6.2831853 / wl;
        float amp = steep / k;
        float phase = k * (dot(dir, xz) - speed * t);
        float s = sin(phase);
        float c = cos(phase);

        tang += vec3(-dir.x * dir.x * steep * s, dir.x * steep * c, -dir.x * dir.y * steep * s);
        bitang += vec3(-dir.x * dir.y * steep * s, dir.y * steep * c, -dir.y * dir.y * steep * s);
        return vec3(dir.x * amp * c, amp * s, dir.y * amp * c);
      }

      void main() {
        float depth = aDepth;
        // Dampen swell height right at the waterline so beaches lap cleanly without tearing
        float shoreDamp = smoothstep(-0.2, 5.5, depth);
        vec2 xz = (modelMatrix * vec4(position, 1.0)).xz;

        vec3 tang = vec3(1.0, 0.0, 0.0);
        vec3 bitang = vec3(0.0, 0.0, 1.0);
        vec3 disp = vec3(0.0);
        disp += gerstner(normalize(vec2(0.86, 0.51)), 0.14 * shoreDamp, 46.0, 4.2, xz, uTime, tang, bitang);
        disp += gerstner(normalize(vec2(-0.55, 0.83)), 0.11 * shoreDamp, 29.0, 3.1, xz, uTime, tang, bitang);
        disp += gerstner(normalize(vec2(0.28, -0.96)), 0.08 * shoreDamp, 17.5, 2.5, xz, uTime, tang, bitang);

        vec4 wp = modelMatrix * vec4(position, 1.0);
        wp.xyz += disp;

        vWorldPos = wp.xyz;
        vDepth = depth;
        vCrest = clamp(disp.y * 0.85, 0.0, 1.0);
        vWaveNormal = normalize(cross(bitang, tang));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uIsNight;
      varying vec3 vWorldPos;
      varying float vDepth;
      varying float vCrest;
      varying vec3 vWaveNormal;

      // Fast hash noise for sparkling chop & organic surf foam breakup
      float h21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = h21(i);
        float b = h21(i + vec2(1.0, 0.0));
        float c = h21(i + vec2(0.0, 1.0));
        float d = h21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        // Mask strictly outside the inner Ridge 9 core hub so CentralLake never overlaps
        float maxAxis = max(abs(vWorldPos.x), abs(vWorldPos.z));
        if (maxAxis < 514.0) discard;
        // Skip deeply inland dry pixels far above sea level
        if (vDepth < -1.1) discard;

        vec2 uv = vWorldPos.xz;
        float n1 = vnoise(uv * 0.22 + vec2(uTime * 0.24, -uTime * 0.16));
        float n2 = vnoise(uv * 0.68 + vec2(-uTime * 0.34, uTime * 0.28));
        float micro = (n1 * 0.58 + n2 * 0.42) - 0.5;

        // Combine Gerstner wave normal with crisp capillary ripples
        vec3 N = normalize(vWaveNormal + vec3(micro * 0.26, 0.0, (n2 - n1) * 0.26));
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = max(0.001, dot(N, V));
        float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 4.0);

        // Depth-based coastal color gradient (turquoise shallows -> deep oceanic sapphire-navy)
        float shallowT = smoothstep(0.0, 6.2, max(0.0, vDepth));
        vec3 shallowDay = vec3(0.08, 0.34, 0.38);
        vec3 deepDay = vec3(0.025, 0.095, 0.175);
        vec3 shallowNight = vec3(0.02, 0.075, 0.095);
        vec3 deepNight = vec3(0.008, 0.024, 0.052);
        vec3 waterBody = mix(
          mix(shallowDay, deepDay, shallowT),
          mix(shallowNight, deepNight, shallowT),
          uIsNight
        );

        // Sky reflection tinted by horizon/fog + subtle cool zenith scatter
        vec3 reflCol = mix(uFogColor * 1.06, vec3(0.11, 0.19, 0.34), uIsNight * 0.68);
        vec3 col = mix(waterBody, reflCol, clamp(fresnel * 0.88 + 0.06, 0.0, 1.0));

        // Dual sun/moon specular highlight: broad satin sheen + razor sparkle glint
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);
        float ndoth = max(0.0, dot(N, H));
        float broadSpec = pow(ndoth, 42.0) * 0.32;
        float crispSpec = pow(ndoth, 280.0) * 1.95;
        vec3 specTint = mix(vec3(1.0, 0.88, 0.68), vec3(0.76, 0.89, 1.0), uIsNight);
        col += specTint * (broadSpec + crispSpec) * mix(0.95, 0.52, uIsNight);

        // Rolling shoreline surf foam bands + choppy offshore whitecaps
        float surfMask = smoothstep(-0.35, 0.25, vDepth) * (1.0 - smoothstep(0.6, 5.2, vDepth));
        float surfWave = sin(vDepth * 3.8 - uTime * 2.25 + n1 * 4.2);
        float surfBand = smoothstep(0.35, 0.92, surfWave) * surfMask;
        float edgeFoam = (1.0 - smoothstep(0.0, 1.35, max(0.0, vDepth))) * smoothstep(0.28, 0.66, n1 * 0.6 + n2 * 0.4);
        float whitecap = smoothstep(0.46, 0.78, vCrest + (n2 - 0.35) * 0.42) * smoothstep(1.8, 7.0, vDepth);
        float foamAmt = clamp(surfBand * 0.72 + edgeFoam * 0.95 + whitecap * 0.55, 0.0, 1.0);
        vec3 foamCol = mix(vec3(0.89, 0.94, 0.96), vec3(0.38, 0.48, 0.58), uIsNight);
        col = mix(col, foamCol, foamAmt * 0.82);

        // Atmospheric distance fog
        float dist = length(cameraPosition - vWorldPos);
        float fogAmt = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        col = mix(col, uFogColor, clamp(fogAmt, 0.0, 1.0));

        // Soft alpha fade right into the sand/rock beach & outside ±512m core seam
        float shoreAlpha = smoothstep(-0.22, 0.55, vDepth);
        float seamAlpha = smoothstep(514.0, 542.0, maxAxis);
        float alpha = shoreAlpha * seamAlpha * mix(0.95, 0.98, shallowT);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'GlobalProceduralOcean';
  mesh.position.set(0, SEA_LEVEL, 0);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;

  return {
    mesh,
    material,
    refreshDepth: fillDepths,
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
}
