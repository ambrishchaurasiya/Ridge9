import { TOWER_DECK_Y, TOWER_GROUND_Y, TOWER_POS } from './constants';

export interface WalkableRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
  surface: 'wood' | 'ground';
}

export interface WalkableRamp {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  zAtHigh: number;
  zAtLow: number;
  yHigh: number;
  yLow: number;
}

/**
 * Single source of truth for the walkable lookout deck, catwalk gap, and 3-flight switchback stairs.
 * World coordinates are relative to TOWER_POS (0, 0).
 */
export const STAIR_GAP = {
  minX: 1.35,
  maxX: 2.75,
  z: 4.28,
} as const;

export const LANDINGS: readonly WalkableRect[] = [
  // Landing 0: flush extension right outside South-East catwalk gap (y = 32.0)
  { minX: 1.25, maxX: 2.85, minZ: 4.18, maxZ: 5.55, y: TOWER_DECK_Y, surface: 'wood' },
  // Landing 1: bottom of Flight 1 / start of Flight 2 (y = 26.0)
  { minX: -0.60, maxX: 2.85, minZ: 13.55, maxZ: 15.15, y: TOWER_DECK_Y - 6.0, surface: 'wood' },
  // Landing 2: bottom of Flight 2 / start of Flight 3 (y = 20.0)
  { minX: -3.15, maxX: 1.00, minZ: 4.05, maxZ: 5.55, y: TOWER_DECK_Y - 12.0, surface: 'wood' },
];

export const STAIR_RAMPS: readonly WalkableRamp[] = [
  // Flight 1: descends South (+Z) from Landing 0 (32m) -> Landing 1 (26m)
  {
    minX: 1.25, maxX: 2.85,
    minZ: 5.55, maxZ: 13.55,
    zAtHigh: 5.55, zAtLow: 13.55,
    yHigh: TOWER_DECK_Y, yLow: TOWER_DECK_Y - 6.0,
  },
  // Flight 2: descends North (-Z) from Landing 1 (26m) -> Landing 2 (20m)
  {
    minX: -0.60, maxX: 1.00,
    minZ: 5.55, maxZ: 13.55,
    zAtHigh: 13.55, zAtLow: 5.55,
    yHigh: TOWER_DECK_Y - 6.0, yLow: TOWER_DECK_Y - 12.0,
  },
  // Flight 3: descends South (+Z) from Landing 2 (20m) -> Ground clearing (14m)
  {
    minX: -3.15, maxX: -1.55,
    minZ: 5.55, maxZ: 13.55,
    zAtHigh: 5.55, zAtLow: 13.55,
    yHigh: TOWER_DECK_Y - 12.0, yLow: TOWER_GROUND_Y,
  },
];

export const TOWER_DECK_RECT: WalkableRect = {
  minX: TOWER_POS.x - 4.32,
  maxX: TOWER_POS.x + 4.32,
  minZ: TOWER_POS.z - 4.32,
  maxZ: TOWER_POS.z + 4.32,
  y: TOWER_DECK_Y,
  surface: 'wood',
};

export interface SurfaceSample {
  y: number;
  surface: 'wood' | 'ground';
  onStairsOrTower: boolean;
}

/**
 * Returns the highest walkable floor/landing/ramp/deck surface AT or JUST BELOW currentFootY
 * (allows stepping down cleanly, climbing up stairs smoothly, and jumping off cleanly!).
 */
export function sampleTowerSurfaceY(
  x: number,
  z: number,
  currentFootY: number,
  groundY: number,
): SurfaceSample {
  const maxStepUp = 1.15;
  let bestY = groundY;
  let bestSurface: 'wood' | 'ground' = 'ground';
  let onStructure = false;

  const tryCandidate = (cy: number) => {
    if (cy <= currentFootY + maxStepUp && cy > bestY) {
      bestY = cy;
      bestSurface = 'wood';
      onStructure = true;
    }
  };

  // Main tower deck & cabin floor
  if (
    x >= TOWER_DECK_RECT.minX &&
    x <= TOWER_DECK_RECT.maxX &&
    z >= TOWER_DECK_RECT.minZ &&
    z <= TOWER_DECK_RECT.maxZ
  ) {
    tryCandidate(TOWER_DECK_RECT.y);
  }

  // Landings
  for (const l of LANDINGS) {
    if (x >= l.minX - 0.1 && x <= l.maxX + 0.1 && z >= l.minZ - 0.1 && z <= l.maxZ + 0.1) {
      tryCandidate(l.y);
    }
  }

  // Ramps (smooth linear slope interpolation!)
  for (const r of STAIR_RAMPS) {
    if (x >= r.minX - 0.1 && x <= r.maxX + 0.1 && z >= r.minZ - 0.1 && z <= r.maxZ + 0.1) {
      const t = Math.max(0, Math.min(1, (z - r.zAtHigh) / (r.zAtLow - r.zAtHigh)));
      const ry = r.yHigh + (r.yLow - r.yHigh) * t;
      tryCandidate(ry);
    }
  }

  return { y: bestY, surface: bestSurface, onStairsOrTower: onStructure };
}
