export const WORLD_SIZE = 2000;
export const WORLD_HALF = WORLD_SIZE / 2;
export const WATER_LEVEL = 0;

export const TOWER_POS = { x: 0, z: 0 } as const;
export const TOWER_GROUND_Y = 14.0;
export const TOWER_HEIGHT = 18.0; // Catwalk deck height above base ground
export const TOWER_DECK_Y = TOWER_GROUND_Y + TOWER_HEIGHT; // 32.0m

export const LAKE_CENTER = { x: 0, z: -168 } as const;
export const LAKE_RADIUS_X = 232;
export const LAKE_RADIUS_Z = 122;

export const LANDMARKS = {
  cabin: { x: 28, z: -322, padY: 2.8, sector: 'A3', label: 'North Shore Cabin' },
  radioTower: { x: 360, z: -65, padY: 58.0, sector: 'B4', label: 'East Ridge Radio Tower' },
  cliffOverhang: { x: -320, z: 35, padY: 30.0, sector: 'C1', label: 'West Cliff Overhang' },
  loggingRoadStart: { x: 0, z: 76, sector: 'C2/D2', label: 'South Logging Road' },
} as const;

export const SECTOR_EXTENT = 600; // A1-D4 covers [-600, 600] in X and Z (300m per cell)

const SECTOR_ROWS = ['A', 'B', 'C', 'D'] as const;
const SECTOR_COLS = ['1', '2', '3', '4'] as const;

export function getSectorFromWorldXZ(x: number, z: number): string {
  const normX = Math.max(0, Math.min(0.9999, (x + SECTOR_EXTENT) / (SECTOR_EXTENT * 2)));
  const normZ = Math.max(0, Math.min(0.9999, (z + SECTOR_EXTENT) / (SECTOR_EXTENT * 2)));
  const col = Math.floor(normX * 4);
  const row = Math.floor(normZ * 4);
  return `${SECTOR_ROWS[row]}${SECTOR_COLS[col]}`;
}

export function getCompassCardinal(deg: number): string {
  const dirs = [
    'N', 'NNE', 'NE', 'ENE',
    'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW',
    'W', 'WNW', 'NW', 'NNW',
  ] as const;
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return dirs[idx];
}
