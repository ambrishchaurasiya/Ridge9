export interface CircleCollider {
  x: number;
  z: number;
  r: number;
}

export interface AabbCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ShelterBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/**
 * Single source of truth for Ridge 9 clearing layout (wider breathing room around tower),
 * micro-pads flattened directly into terrain.ts, and parked Forestry 4x4 starting bay.
 */
export const COMPOUND_LAYOUT = {
  generatorShed: { x: -19.5, z: -4.5, halfW: 3.1, halfD: 2.5, rotY: 0.14 },
  outhouse: { x: 20.5, z: 6.0, halfW: 1.4, halfD: 1.4, rotY: -0.35 },
  campfire: { x: 11.5, z: 18.5, radius: 2.4 },
  jeepBay: { x: -12.5, z: 22.5, rotY: 0.34, halfW: 2.6, halfD: 3.6 },
  woodpile: { x: 6.8, z: 11.5, halfW: 1.6, halfD: 0.85 },
  crate: { x: -6.8, z: 9.8, halfW: 0.9, halfD: 0.9 },
  sign: { x: 5.5, z: 20.5 },
  overlookBench: { x: -26.5, z: -18.5, halfW: 1.8, halfD: 1.1, rotY: 0.45 },
} as const;

const CELL_SIZE = 16;

function cellKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/**
 * Lightweight spatial-grid collider registry supporting O(1)-ish nearby lookups
 * for thousands of tree trunks, boulders, buildings, and ground props with smooth sliding.
 */
export class SpatialColliderGrid {
  private readonly circles = new Map<string, CircleCollider[]>();
  private readonly boxes = new Map<string, AabbCollider[]>();
  private readonly chunkCircles = new Map<string, Array<{ key: string; col: CircleCollider }>>();
  private readonly chunkBoxes = new Map<string, Array<{ key: string; col: AabbCollider }>>();
  private allBoxes: AabbCollider[] = [];
  private dynamicVehicleCircle: CircleCollider | null = null;
  private circleCount = 0;

  public clear(): void {
    this.circles.clear();
    this.boxes.clear();
    this.chunkCircles.clear();
    this.chunkBoxes.clear();
    this.allBoxes = [];
    this.dynamicVehicleCircle = null;
    this.circleCount = 0;
  }

  public getCircleCount(): number {
    return this.circleCount;
  }

  public getBoxCount(): number {
    return this.allBoxes.length;
  }

  public addCircle(x: number, z: number, r: number, chunkId?: string): void {
    if (r <= 0.02) return;
    const col: CircleCollider = { x, z, r };
    const minCx = Math.floor((x - r) / CELL_SIZE);
    const maxCx = Math.floor((x + r) / CELL_SIZE);
    const minCz = Math.floor((z - r) / CELL_SIZE);
    const maxCz = Math.floor((z + r) / CELL_SIZE);
    let chunkList = chunkId ? this.chunkCircles.get(chunkId) : undefined;
    if (chunkId && !chunkList) {
      chunkList = [];
      this.chunkCircles.set(chunkId, chunkList);
    }
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const k = cellKey(cx, cz);
        let bucket = this.circles.get(k);
        if (!bucket) {
          bucket = [];
          this.circles.set(k, bucket);
        }
        bucket.push(col);
        chunkList?.push({ key: k, col });
      }
    }
    this.circleCount++;
  }

  public addBox(minX: number, maxX: number, minZ: number, maxZ: number, chunkId?: string): void {
    const col: AabbCollider = { minX, maxX, minZ, maxZ };
    this.allBoxes.push(col);
    const minCx = Math.floor(minX / CELL_SIZE);
    const maxCx = Math.floor(maxX / CELL_SIZE);
    const minCz = Math.floor(minZ / CELL_SIZE);
    const maxCz = Math.floor(maxZ / CELL_SIZE);
    let chunkList = chunkId ? this.chunkBoxes.get(chunkId) : undefined;
    if (chunkId && !chunkList) {
      chunkList = [];
      this.chunkBoxes.set(chunkId, chunkList);
    }
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const k = cellKey(cx, cz);
        let bucket = this.boxes.get(k);
        if (!bucket) {
          bucket = [];
          this.boxes.set(k, bucket);
        }
        bucket.push(col);
        chunkList?.push({ key: k, col });
      }
    }
  }

  public unregisterChunk(chunkId: string): void {
    const cList = this.chunkCircles.get(chunkId);
    if (cList) {
      const removed = new Set<CircleCollider>();
      for (const entry of cList) {
        const bucket = this.circles.get(entry.key);
        if (bucket) {
          const idx = bucket.indexOf(entry.col);
          if (idx >= 0) bucket.splice(idx, 1);
          if (bucket.length === 0) this.circles.delete(entry.key);
        }
        removed.add(entry.col);
      }
      this.circleCount = Math.max(0, this.circleCount - removed.size);
      this.chunkCircles.delete(chunkId);
    }
    const bList = this.chunkBoxes.get(chunkId);
    if (bList) {
      const removed = new Set<AabbCollider>();
      for (const entry of bList) {
        const bucket = this.boxes.get(entry.key);
        if (bucket) {
          const idx = bucket.indexOf(entry.col);
          if (idx >= 0) bucket.splice(idx, 1);
          if (bucket.length === 0) this.boxes.delete(entry.key);
        }
        removed.add(entry.col);
      }
      this.allBoxes = this.allBoxes.filter((b) => !removed.has(b));
      this.chunkBoxes.delete(chunkId);
    }
  }

  public setVehicleCircle(x: number, z: number, r: number): void {
    this.dynamicVehicleCircle = r > 0 ? { x, z, r } : null;
  }

  /**
   * Smooth 2-pass circle push-out against all nearby tree trunks, boulders, buildings, props,
   * and optional parked vehicle collider. Mutates and returns `out`.
   */
  public resolveCircle(
    x: number,
    z: number,
    entityRadius: number,
    includeVehicle = true,
    out: { x: number; z: number; hit: boolean } = { x, z, hit: false },
  ): { x: number; z: number; hit: boolean } {
    out.x = x;
    out.z = z;
    out.hit = false;

    const minCx = Math.floor((x - entityRadius - 4) / CELL_SIZE);
    const maxCx = Math.floor((x + entityRadius + 4) / CELL_SIZE);
    const minCz = Math.floor((z - entityRadius - 4) / CELL_SIZE);
    const maxCz = Math.floor((z + entityRadius + 4) / CELL_SIZE);

    const nearCircles = new Set<CircleCollider>();
    const nearBoxes = new Set<AabbCollider>();

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const k = cellKey(cx, cz);
        const cb = this.circles.get(k);
        if (cb) {
          for (const c of cb) nearCircles.add(c);
        }
        const bb = this.boxes.get(k);
        if (bb) {
          for (const b of bb) nearBoxes.add(b);
        }
      }
    }
    if (includeVehicle && this.dynamicVehicleCircle) {
      nearCircles.add(this.dynamicVehicleCircle);
    }

    for (let pass = 0; pass < 3; pass++) {
      let pushSumX = 0;
      let pushSumZ = 0;
      let hitCount = 0;

      for (const c of nearCircles) {
        const dx = out.x - c.x;
        const dz = out.z - c.z;
        const minDist = entityRadius + c.r;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          out.hit = true;
          hitCount++;
          if (distSq > 1e-6) {
            const dist = Math.sqrt(distSq);
            const push = minDist - dist;
            pushSumX += (dx / dist) * push;
            pushSumZ += (dz / dist) * push;
          } else {
            pushSumX += minDist;
          }
        }
      }

      for (const b of nearBoxes) {
        const closestX = Math.max(b.minX, Math.min(out.x, b.maxX));
        const closestZ = Math.max(b.minZ, Math.min(out.z, b.maxZ));
        const dx = out.x - closestX;
        const dz = out.z - closestZ;
        const distSq = dx * dx + dz * dz;
        if (distSq < entityRadius * entityRadius) {
          out.hit = true;
          hitCount++;
          if (distSq > 1e-6) {
            const dist = Math.sqrt(distSq);
            const push = entityRadius - dist;
            pushSumX += (dx / dist) * push;
            pushSumZ += (dz / dist) * push;
          } else {
            const penLeft = Math.abs(out.x - b.minX);
            const penRight = Math.abs(b.maxX - out.x);
            const penTop = Math.abs(out.z - b.minZ);
            const penBottom = Math.abs(b.maxZ - out.z);
            const minPen = Math.min(penLeft, penRight, penTop, penBottom);
            if (minPen === penLeft) pushSumX += (b.minX - entityRadius) - out.x;
            else if (minPen === penRight) pushSumX += (b.maxX + entityRadius) - out.x;
            else if (minPen === penTop) pushSumZ += (b.minZ - entityRadius) - out.z;
            else pushSumZ += (b.maxZ + entityRadius) - out.z;
          }
        }
      }

      if (hitCount === 0) break;
      const damp = hitCount > 1 ? 0.65 / Math.sqrt(hitCount) : 1.0;
      out.x += pushSumX * damp;
      out.z += pushSumZ * damp;
    }

    return out;
  }
}
