export type UpgradeId =
  | 'fuelTank'
  | 'lightbar'
  | 'tires'
  | 'heatedCab'
  | 'turboEngine'
  | 'suspension';

export type UpgradeLevels = Record<UpgradeId, number>;

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  shortTag: string;
  desc: string;
  maxLevel: number;
  costs: [number, number, number]; // Costs for Lv 1, Lv 2, Lv 3
  levelLabels: [string, string, string, string];
}

export const UPGRADE_ORDER: UpgradeId[] = [
  'fuelTank',
  'lightbar',
  'tires',
  'heatedCab',
  'turboEngine',
  'suspension',
];

export const UPGRADE_DEFS: Record<UpgradeId, UpgradeDef> = {
  fuelTank: {
    id: 'fuelTank',
    name: 'Extended Fuel Tank',
    shortTag: 'RANGE',
    desc: 'Auxiliary steel saddle tanks for long outer-biome hauls.',
    maxLevel: 3,
    costs: [180, 340, 560],
    levelLabels: ['100% Cap', '+35% Cap', '+70% Cap', '+110% Cap'],
  },
  lightbar: {
    id: 'lightbar',
    name: 'Roof LED Lightbar',
    shortTag: 'VISIBILITY',
    desc: 'Mounted high-beam bar cutting cleanly through night storms & fog.',
    maxLevel: 3,
    costs: [160, 310, 520],
    levelLabels: ['Stock', 'Compact LED', 'Wide Dual', 'Arctic Array'],
  },
  tires: {
    id: 'tires',
    name: 'All-Terrain Mud/Snow Tires',
    shortTag: 'TRACTION',
    desc: 'Deep-lugged tires reducing slip on mud, snow & steep hills.',
    maxLevel: 3,
    costs: [200, 380, 620],
    levelLabels: ['Stock', 'AT Tread', 'Mud-Terrain', 'Studded Pro'],
  },
  heatedCab: {
    id: 'heatedCab',
    name: 'Heated Cab & Winter Coat',
    shortTag: 'WARMTH',
    desc: 'Dramatically slows storm and night warmth drain on foot or driving.',
    maxLevel: 3,
    costs: [140, 280, 480],
    levelLabels: ['Stock', 'Wool Liner', 'Cab Heater', 'Expedition'],
  },
  turboEngine: {
    id: 'turboEngine',
    name: 'Diesel Turbo Engine',
    shortTag: 'TORQUE',
    desc: 'Stronger acceleration and steep-grade climbing with heavy cargo.',
    maxLevel: 3,
    costs: [240, 460, 740],
    levelLabels: ['Stock', 'Stage 1 Tune', 'Turbocharger', 'Twin-Scroll'],
  },
  suspension: {
    id: 'suspension',
    name: 'Reinforced Suspension',
    shortTag: 'CARGO CARE',
    desc: 'Heavy-duty coilovers cushioning jolts and protecting fragile freight.',
    maxLevel: 3,
    costs: [170, 320, 540],
    levelLabels: ['Stock', 'Heavy Springs', 'Gas Shocks', 'Baja Coilover'],
  },
};

export function createDefaultUpgrades(): UpgradeLevels {
  return {
    fuelTank: 0,
    lightbar: 0,
    tires: 0,
    heatedCab: 0,
    turboEngine: 0,
    suspension: 0,
  };
}

export function normalizeUpgrades(raw?: Partial<UpgradeLevels>): UpgradeLevels {
  const base = createDefaultUpgrades();
  if (!raw) return base;
  for (const id of UPGRADE_ORDER) {
    const v = Number(raw[id]);
    if (Number.isFinite(v)) {
      base[id] = Math.max(0, Math.min(3, Math.round(v)));
    }
  }
  return base;
}

export function getNextUpgradeCost(id: UpgradeId, currentLevel: number): number | null {
  const def = UPGRADE_DEFS[id];
  if (currentLevel >= def.maxLevel) return null;
  return def.costs[Math.max(0, Math.min(2, currentLevel))];
}

/** Total tank capacity multiplier (1.0 -> 1.35 -> 1.70 -> 2.10) */
export function getFuelCapacityMult(lv: number): number {
  return [1.0, 1.35, 1.70, 2.10][Math.max(0, Math.min(3, lv))];
}

/** High-beam LED lightbar intensity, distance & spread */
export function getLightbarSpecs(lv: number): { intensity: number; distance: number; angle: number } {
  const clamped = Math.max(0, Math.min(3, lv));
  return [
    { intensity: 0, distance: 0, angle: 0.35 },
    { intensity: 95, distance: 120, angle: 0.48 },
    { intensity: 155, distance: 155, angle: 0.60 },
    { intensity: 225, distance: 195, angle: 0.72 },
  ][clamped];
}

/** Slip reduction factor & top-speed bonus from All-Terrain tires */
export function getTireGripStats(lv: number): { slipResist: number; speedBonus: number } {
  const clamped = Math.max(0, Math.min(3, lv));
  return [
    { slipResist: 1.0, speedBonus: 1.0 },
    { slipResist: 0.70, speedBonus: 1.06 },
    { slipResist: 0.45, speedBonus: 1.12 },
    { slipResist: 0.25, speedBonus: 1.18 },
  ][clamped];
}

/** Multiplier on storm/night cold drain (lower is warmer!) */
export function getWarmthDrainMult(lv: number): number {
  return [1.0, 0.72, 0.46, 0.24][Math.max(0, Math.min(3, lv))];
}

/** Engine acceleration & hill-climb multiplier */
export function getEngineTorqueMult(lv: number): number {
  return [1.0, 1.18, 1.38, 1.62][Math.max(0, Math.min(3, lv))];
}

/** Multiplier on fragile cargo impact damage & camera jolt (lower is smoother!) */
export function getSuspensionDamageMult(lv: number): number {
  return [1.0, 0.72, 0.48, 0.28][Math.max(0, Math.min(3, lv))];
}
