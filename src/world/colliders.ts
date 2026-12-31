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
  private allBoxes: AabbCollider[] = [];
  private dynamicVehicleCircle: CircleCollider | null = null;
  private circleCount = 0;

  public clear(): void {
    this.circles.clear();
    this.boxes.clear();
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

  public addCircle(x: number, z: number, r: number): void {
    if (r <= 0.02) return;
    const col: CircleCollider = { x, z, r };
    const minCx = Math.floor((x - r) / CELL_SIZE);
    const maxCx = Math.floor((x + r) / CELL_SIZE);
    const minCz = Math.floor((z - r) / CELL_SIZE);
    const maxCz = Math.floor((z + r) / CELL_SIZE);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const k = cellKey(cx, cz);
        let bucket = this.circles.get(k);
        if (!bucket) {
          bucket = [];
          this.circles.set(k, bucket);
        }
        bucket.push(col);
      }
    }
    this.circleCount++;
  }

  public addBox(minX: number, maxX: number, minZ: number, maxZ: number): void {
    const col: AabbCollider = { minX, maxX, minZ, maxZ };
    this.allBoxes.push(col);
    const minCx = Math.floor(minX / CELL_SIZE);
    const maxCx = Math.floor(maxX / CELL_SIZE);
    const minCz = Math.floor(minZ / CELL_SIZE);
    const maxCz = Math.floor(maxZ / CELL_SIZE);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const k = cellKey(cx, cz);
        let bucket = this.boxes.get(k);
        if (!bucket) {
          bucket = [];
          this.boxes.set(k, bucket);
        }
        bucket.push(col);
      }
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

    for (let pass = 0; pass < 2; pass++) {
      for (const c of nearCircles) {
        const dx = out.x - c.x;
        const dz = out.z - c.z;
        const minDist = entityRadius + c.r;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          out.hit = true;
          if (distSq > 1e-6) {
            const dist = Math.sqrt(distSq);
            const push = minDist - dist;
            out.x += (dx / dist) * push;
            out.z += (dz / dist) * push;
          } else {
            out.x += minDist;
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
          if (distSq > 1e-6) {
            const dist = Math.sqrt(distSq);
            const push = entityRadius - dist;
            out.x += (dx / dist) * push;
            out.z += (dz / dist) * push;
          } else {
            const penLeft = Math.abs(out.x - b.minX);
            const penRight = Math.abs(b.maxX - out.x);
            const penTop = Math.abs(out.z - b.minZ);
            const penBottom = Math.abs(b.maxZ - out.z);
            const minPen = Math.min(penLeft, penRight, penTop, penBottom);
            if (minPen === penLeft) out.x = b.minX - entityRadius;
            else if (minPen === penRight) out.x = b.maxX + entityRadius;
            else if (minPen === penTop) out.z = b.minZ - entityRadius;
            else out.z = b.maxZ + entityRadius;
          }
        }
      }
    }

    return out;
  }
}
