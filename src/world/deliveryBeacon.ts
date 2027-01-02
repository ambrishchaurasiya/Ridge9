import * as THREE from 'three';
import { getWorldHeight } from './biomes';
import type { DeliveryDestination } from '../gameplay/deliveryContracts';

export interface DeliveryBeaconBundle {
  group: THREE.Group;
  setTarget: (x: number, z: number, active: boolean) => void;
  setPoweredOutposts: (poweredIds: ReadonlySet<string>, destinations: readonly DeliveryDestination[]) => void;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

/**
 * Glowing Amber Destination Drop Zone + Vertical Sky Flare Beacon
 * plus permanent warm amber Outpost Power-On glows for every completed delivery!
 */
export function createDeliveryBeacon(): DeliveryBeaconBundle {
  const group = new THREE.Group();
  group.name = 'DeliveryBeaconAndOutpostPower';

  // 1) Active contract Destination Drop Zone ring + sky flare
  const activeGroup = new THREE.Group();
  activeGroup.name = 'ActiveDeliveryDropZone';
  activeGroup.visible = false;

  const ringGeo = new THREE.RingGeometry(5.6, 6.8, 36);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 1.35, 0.25),
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);

  const innerRingGeo = new THREE.RingGeometry(2.8, 3.25, 28);
  innerRingGeo.rotateX(-Math.PI / 2);
  const innerRingMesh = new THREE.Mesh(innerRingGeo, ringMat);
  innerRingMesh.position.y = 0.08;

  // Vertical soft sky flare column so players spot drop zones cleanly through storm/fog!
  const beamGeo = new THREE.CylinderGeometry(0.45, 2.6, 72, 16, 1, true);
  beamGeo.translate(0, 36, 0);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(1.0, 0.66, 0.18) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewPos;
      void main() {
        float hFade = pow(1.0 - vUv.y, 1.75) * smoothstep(0.0, 0.06, vUv.y);
        float rim = abs(dot(normalize(vNormV), normalize(vViewPos)));
        float pulse = 0.78 + 0.22 * sin(uTime * 3.1 - vUv.y * 8.0);
        float a = hFade * pow(rim, 1.4) * pulse * 0.42;
        if (a < 0.002) discard;
        gl_FragColor = vec4(uColor * 1.4, a);
      }
    `,
  });
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);

  const dropLight = new THREE.PointLight(0xffb44c, 4.5, 24, 1.8);
  dropLight.position.set(0, 2.8, 0);

  activeGroup.add(ringMesh, innerRingMesh, beamMesh, dropLight);
  group.add(activeGroup);

  // 2) Permanently Powered-ON Outpost Warm Glow Markers
  const poweredGroup = new THREE.Group();
  poweredGroup.name = 'PoweredOutpostGlows';
  group.add(poweredGroup);

  const lampGeo = new THREE.SphereGeometry(0.45, 10, 8);
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.35, 0.55) });
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.13, 5.2, 6);
  poleGeo.translate(0, 2.6, 0);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b352d, roughness: 0.85, metalness: 0.25 });
  const outpostLights: THREE.PointLight[] = [];

  return {
    group,
    setTarget(x, z, active) {
      activeGroup.visible = active;
      if (active) {
        const y = getWorldHeight(x, z) + 0.35;
        activeGroup.position.set(x, y, z);
      }
    },
    setPoweredOutposts(poweredIds, destinations) {
      // Clear old markers cleanly
      while (poweredGroup.children.length > 0) {
        const ch = poweredGroup.children[0];
        poweredGroup.remove(ch);
      }
      outpostLights.length = 0;

      for (const dest of destinations) {
        if (!poweredIds.has(dest.id)) continue;
        const py = getWorldHeight(dest.x, dest.z);
        const marker = new THREE.Group();
        marker.position.set(dest.x + 6.5, py - 0.5, dest.z + 2.0);
        const pole = new THREE.Mesh(poleGeo, poleMat);
        const bulb = new THREE.Mesh(lampGeo, lampMat);
        bulb.position.set(0, 5.35, 0);
        const pl = new THREE.PointLight(0xffb85c, 5.5, 28, 1.6);
        pl.position.set(0, 5.4, 0);
        marker.add(pole, bulb, pl);
        poweredGroup.add(marker);
        outpostLights.push(pl);
      }
    },
    update(elapsedTime) {
      if (activeGroup.visible) {
        beamMat.uniforms.uTime.value = elapsedTime;
        const pulse = 0.85 + 0.18 * Math.sin(elapsedTime * 3.4);
        ringMesh.scale.setScalar(0.96 + 0.06 * Math.sin(elapsedTime * 2.2));
        innerRingMesh.rotation.z = elapsedTime * 0.6;
        ringMat.opacity = 0.55 + 0.25 * pulse;
        dropLight.intensity = 3.8 + 1.8 * pulse;
      }
    },
    dispose() {
      ringGeo.dispose();
      innerRingGeo.dispose();
      beamGeo.dispose();
      lampGeo.dispose();
      poleGeo.dispose();
      ringMat.dispose();
      beamMat.dispose();
      lampMat.dispose();
      poleMat.dispose();
    },
  };
}
