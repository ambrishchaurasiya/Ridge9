import * as THREE from 'three';
import { LANDMARKS, TOWER_POS, WATER_LEVEL } from './constants';
import { mulberry32 } from './noise';
import { ROAD_HALF_WIDTH, getLakeNormalizedDistance, getRoadDistance, getTerrainHeight, getTerrainNormal } from './terrain';

export interface ForestBundle {
  group: THREE.Group;
  dispose: () => void;
}

/**
 * Generates instanced stylized conifer trees (Firewatch-inspired multi-tier silhouettes)
 * and shoreline/ridge granite boulders using deterministic placement and sightline clearing.
 */
export function createForestAndRocks(): ForestBundle {
  const group = new THREE.Group();
  group.name = 'ForestAndRocks';
  const rng = mulberry32(90210);

  const treeTransforms: Array<{ x: number; y: number; z: number; scale: number; rot: number; tint: number }> = [];
  const tmpNormal = new THREE.Vector3();

  // Keep sightline corridors clean from tower (0,0) toward the 4 key landmarks
  const isClearCorridor = (x: number, z: number): boolean => {
    // Immediate tower promontory clearing
    if (Math.hypot(x - TOWER_POS.x, z - TOWER_POS.z) < 22) return true;

    // North shore cabin yard + dock sightline strip
    if (Math.hypot(x - LANDMARKS.cabin.x, z - LANDMARKS.cabin.z) < 24) return true;
    if (z < -240 && z > -340 && Math.abs(x - LANDMARKS.cabin.x) < 18) return true;

    // East radio tower clearing + narrow foreground sightline window
    if (Math.hypot(x - LANDMARKS.radioTower.x, z - LANDMARKS.radioTower.z) < 30) return true;
    // Slight thinning right along the direct tower->radio line so the equipment shed & base are readable
    const rx = LANDMARKS.radioTower.x;
    const rz = LANDMARKS.radioTower.z;
    const rLenSq = rx * rx + rz * rz;
    const rt = Math.max(0, Math.min(1, (x * rx + z * rz) / rLenSq));
    if (rt > 0.2 && rt < 1.0) {
      const distToLine = Math.hypot(x - rt * rx, z - rt * rz);
      if (distToLine < 18) return true;
    }

    // West cliff overhang immediate base & face clearing
    if (Math.hypot(x - LANDMARKS.cliffOverhang.x, z - LANDMARKS.cliffOverhang.z) < 36) return true;

    // Winding south dirt logging road corridor
    if (getRoadDistance(x, z) < ROAD_HALF_WIDTH + 6.5) return true;

    // Lake basin & beach buffer
    if (getLakeNormalizedDistance(x, z) < 1.07) return true;

    return false;
  };

  // Sample candidate positions across the valley & lower mountain slopes
  const maxAttempts = 4600;
  const targetTrees = 1250;

  for (let i = 0; i < maxAttempts && treeTransforms.length < targetTrees; i++) {
    // Biased distribution: rich coverage in mid-valley and foothills (30m..580m)
    const angle = rng() * Math.PI * 2;
    const radius = 26 + Math.pow(rng(), 0.72) * 580;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    if (isClearCorridor(x, z)) continue;

    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 1.1 || y > 132) continue;

    getTerrainNormal(x, z, tmpNormal);
    if (tmpNormal.y < 0.79) continue; // Skip sheer rock cliffs

    const scale = 0.78 + rng() * 0.72;
    const rot = rng() * Math.PI * 2;
    const tint = rng();

    // Sink base slightly (0.45m) so trunks never float on sloped hillsides
    treeTransforms.push({ x, y: y - 0.45, z, scale, rot, tint });
  }

  // Add a handful of scenic pines perched around the West cliff rim
  const cliffRimPositions = [
    [-332, 16], [-344, 34], [-336, 54], [-324, 62], [-302, 58], [-352, 22],
  ];
  for (const [cx, cz] of cliffRimPositions) {
    const cy = getTerrainHeight(cx, cz);
    treeTransforms.push({ x: cx, y: cy - 0.4, z: cz, scale: 0.75 + rng() * 0.4, rot: rng() * Math.PI * 2, tint: 0.35 + rng() * 0.3 });
  }

  const count = treeTransforms.length;

  // Trunk geometry
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.42, 4.6, 6);
  trunkGeo.translate(0, 2.3, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x5c4333,
    roughness: 0.95,
    metalness: 0.0,
  });

  // 3 stacked tapered conifer tiers for crisp silhouette at any distance
  const tier1Geo = new THREE.ConeGeometry(2.9, 5.8, 7);
  tier1Geo.translate(0, 5.4, 0);
  const tier2Geo = new THREE.ConeGeometry(2.3, 5.1, 7);
  tier2Geo.translate(0, 8.2, 0);
  const tier3Geo = new THREE.ConeGeometry(1.55, 4.4, 7);
  tier3Geo.translate(0, 10.9, 0);

  const foliageMat1 = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0 });
  const foliageMat2 = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.0 });
  const foliageMat3 = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.0 });

  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const tier1Mesh = new THREE.InstancedMesh(tier1Geo, foliageMat1, count);
  const tier2Mesh = new THREE.InstancedMesh(tier2Geo, foliageMat2, count);
  const tier3Mesh = new THREE.InstancedMesh(tier3Geo, foliageMat3, count);

  trunkMesh.name = 'PineTrunks';
  tier1Mesh.name = 'PineTierLower';
  tier2Mesh.name = 'PineTierMid';
  tier3Mesh.name = 'PineTierTop';

  const dummy = new THREE.Object3D();
  const baseDark = new THREE.Color(0x28412c);
  const baseMid = new THREE.Color(0x355336);
  const baseWarm = new THREE.Color(0x4c663d);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const t = treeTransforms[i];
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set((rng() - 0.5) * 0.04, t.rot, (rng() - 0.5) * 0.04);
    dummy.scale.set(t.scale * (0.92 + rng() * 0.16), t.scale * (0.95 + rng() * 0.25), t.scale * (0.92 + rng() * 0.16));
    dummy.updateMatrix();

    trunkMesh.setMatrixAt(i, dummy.matrix);
    tier1Mesh.setMatrixAt(i, dummy.matrix);
    tier2Mesh.setMatrixAt(i, dummy.matrix);
    tier3Mesh.setMatrixAt(i, dummy.matrix);

    tmpColor.copy(baseDark).lerp(baseMid, t.tint * 0.85);
    tier1Mesh.setColorAt(i, tmpColor);

    tmpColor.copy(baseMid).lerp(baseWarm, t.tint * 0.65);
    tier2Mesh.setColorAt(i, tmpColor);

    tmpColor.copy(baseWarm).offsetHSL(0, 0, 0.04 * (t.tint - 0.5));
    tier3Mesh.setColorAt(i, tmpColor);
  }

  trunkMesh.instanceMatrix.needsUpdate = true;
  tier1Mesh.instanceMatrix.needsUpdate = true;
  tier2Mesh.instanceMatrix.needsUpdate = true;
  tier3Mesh.instanceMatrix.needsUpdate = true;
  if (tier1Mesh.instanceColor) tier1Mesh.instanceColor.needsUpdate = true;
  if (tier2Mesh.instanceColor) tier2Mesh.instanceColor.needsUpdate = true;
  if (tier3Mesh.instanceColor) tier3Mesh.instanceColor.needsUpdate = true;

  // Keep shadow casting light & fast for Milestone 1
  trunkMesh.receiveShadow = true;
  tier1Mesh.receiveShadow = true;
  tier2Mesh.receiveShadow = true;
  tier3Mesh.receiveShadow = true;

  group.add(trunkMesh, tier1Mesh, tier2Mesh, tier3Mesh);

  // Instanced shoreline and promontory granite boulders
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
  // Subtle organic squash
  const rPos = rockGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    const vz = rPos.getZ(i);
    const wobble = 0.86 + 0.22 * Math.sin(vx * 3.1 + vy * 2.4) * Math.cos(vz * 2.8);
    rPos.setXYZ(i, vx * wobble * 1.15, vy * wobble * 0.72, vz * wobble);
  }
  rockGeo.computeVertexNormals();

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.04,
  });

  const rockPositions: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number; shade: number }> = [];

  // Ring of boulders hugging the lookout promontory slope
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + rng() * 0.2;
    const rad = 12 + rng() * 14;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    const y = getTerrainHeight(x, z);
    const s = 1.0 + rng() * 1.8;
    rockPositions.push({
      x, y: y - s * 0.28, z,
      sx: s * (0.9 + rng() * 0.5), sy: s * (0.7 + rng() * 0.5), sz: s * (0.9 + rng() * 0.5),
      rx: rng() * 0.5, ry: rng() * Math.PI * 2, rz: rng() * 0.5,
      shade: 0.45 + rng() * 0.25,
    });
  }

  // Shoreline rocks around the lake perimeter
  for (let i = 0; i < 75; i++) {
    const a = rng() * Math.PI * 2;
    const distScale = 0.94 + rng() * 0.14;
    const x = Math.cos(a) * 228 * distScale;
    const z = -168 + Math.sin(a) * 120 * distScale;
    if (Math.abs(x - LANDMARKS.cabin.x) < 16 && z < -250) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL - 0.8 || y > WATER_LEVEL + 4.5) continue;
    const s = 0.85 + rng() * 2.4;
    rockPositions.push({
      x, y: y - s * 0.35, z,
      sx: s * (1.0 + rng() * 0.6), sy: s * (0.65 + rng() * 0.4), sz: s * (0.9 + rng() * 0.5),
      rx: rng() * 0.4, ry: rng() * Math.PI * 2, rz: rng() * 0.4,
      shade: 0.42 + rng() * 0.28,
    });
  }

  // Talus boulders around the West cliff overhang base
  for (let i = 0; i < 36; i++) {
    const x = LANDMARKS.cliffOverhang.x + 14 + rng() * 54;
    const z = LANDMARKS.cliffOverhang.z + (rng() - 0.5) * 86;
    const y = getTerrainHeight(x, z);
    const s = 1.8 + rng() * 4.2;
    rockPositions.push({
      x, y: y - s * 0.32, z,
      sx: s * (1.0 + rng() * 0.6), sy: s * (0.6 + rng() * 0.5), sz: s * (0.85 + rng() * 0.6),
      rx: rng() * 0.5, ry: rng() * Math.PI * 2, rz: rng() * 0.5,
      shade: 0.48 + rng() * 0.25,
    });
  }

  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockPositions.length);
  rockMesh.name = 'ValleyBoulders';
  const rCol = new THREE.Color();
  for (let i = 0; i < rockPositions.length; i++) {
    const r = rockPositions[i];
    dummy.position.set(r.x, r.y, r.z);
    dummy.rotation.set(r.rx, r.ry, r.rz);
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.updateMatrix();
    rockMesh.setMatrixAt(i, dummy.matrix);
    rCol.setRGB(r.shade * 1.06, r.shade * 0.96, r.shade * 0.87);
    rockMesh.setColorAt(i, rCol);
  }
  rockMesh.instanceMatrix.needsUpdate = true;
  if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
  rockMesh.receiveShadow = true;
  rockMesh.castShadow = true;
  group.add(rockMesh);

  return {
    group,
    dispose() {
      trunkGeo.dispose();
      trunkMat.dispose();
      tier1Geo.dispose();
      tier2Geo.dispose();
      tier3Geo.dispose();
      foliageMat1.dispose();
      foliageMat2.dispose();
      foliageMat3.dispose();
      rockGeo.dispose();
      rockMat.dispose();
    },
  };
}
