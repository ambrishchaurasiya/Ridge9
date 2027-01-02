import type { TimeOfDayId } from '../engine/lighting';
import { getWorldPois } from '../world/biomes';
import { LANDMARKS, TOWER_POS } from '../world/constants';
import { mulberry32 } from '../world/noise';
import { hashSeed } from '../world/seed';

export type CargoTypeId =
  | 'fuel_drum'
  | 'medicine_crate'
  | 'repair_parts'
  | 'portable_generator'
  | 'timber_bundle';

export type ContractWeatherMode = 'clear' | 'mist' | 'rain' | 'thunderstorm';
export type ContractTimeMode = 'dawn' | 'sunset' | 'twilight' | 'night';

export interface CargoDef {
  id: CargoTypeId;
  name: string;
  weightLabel: string;
  massFactor: number; // 0.85..1.48 affects acceleration/hill climb
  fragility: number; // 0.35..1.55 affects jolt damage
  baseBonus: number;
  accentHex: string;
}

export const CARGO_ORDER: CargoTypeId[] = [
  'fuel_drum',
  'medicine_crate',
  'repair_parts',
  'portable_generator',
  'timber_bundle',
];

export const CARGO_DEFS: Record<CargoTypeId, CargoDef> = {
  fuel_drum: {
    id: 'fuel_drum',
    name: 'Fuel Drum',
    weightLabel: 'MEDIUM',
    massFactor: 1.08,
    fragility: 0.72,
    baseBonus: 35,
    accentHex: '#c84b31',
  },
  medicine_crate: {
    id: 'medicine_crate',
    name: 'Medicine Crate',
    weightLabel: 'LIGHT · FRAGILE',
    massFactor: 0.88,
    fragility: 1.55,
    baseBonus: 75,
    accentHex: '#e6e8ec',
  },
  repair_parts: {
    id: 'repair_parts',
    name: 'Repair Parts Box',
    weightLabel: 'HEAVY',
    massFactor: 1.24,
    fragility: 0.55,
    baseBonus: 55,
    accentHex: '#6c7c52',
  },
  portable_generator: {
    id: 'portable_generator',
    name: 'Portable Generator',
    weightLabel: 'VERY HEAVY',
    massFactor: 1.46,
    fragility: 0.90,
    baseBonus: 110,
    accentHex: '#e0a52c',
  },
  timber_bundle: {
    id: 'timber_bundle',
    name: 'Timber Bundle',
    weightLabel: 'HEAVY LONG HAUL',
    massFactor: 1.34,
    fragility: 0.36,
    baseBonus: 65,
    accentHex: '#9d744c',
  },
};

export interface DeliveryDestination {
  id: string;
  name: string;
  regionLabel: string;
  x: number;
  z: number;
  distanceM: number;
  isCore: boolean;
}

export interface ContractConditions {
  roadRoughness: number; // 0..100
  mudSnowSlip: number; // 0..100
  weather: ContractWeatherMode;
  fogDensity: number; // 0..100
  timeOfDay: ContractTimeMode;
}

export interface DeliveryContract {
  id: string;
  contractCode: string;
  destinationId: string;
  destinationName: string;
  destX: number;
  destZ: number;
  distanceM: number;
  cargoId: CargoTypeId;
  conditions: ContractConditions;
  basePay: number;
  riskBonus: number;
  totalPayout: number;
  integrity: number; // 0..100 live state
}

export interface PayoutBreakdown {
  basePay: number;
  riskBonus: number;
  totalPayout: number;
  multiplier: number;
}

export function timeModeToMoodId(mode: ContractTimeMode): TimeOfDayId {
  if (mode === 'dawn') return 4;
  if (mode === 'sunset') return 1;
  if (mode === 'twilight') return 2;
  return 3;
}

export function getContractDestinations(): DeliveryDestination[] {
  const out: DeliveryDestination[] = [
    {
      id: 'core_north_cabin',
      name: 'North Shore Cabin',
      regionLabel: 'SECTOR A2 · LAKE',
      x: LANDMARKS.cabin.x,
      z: LANDMARKS.cabin.z + 10.5,
      distanceM: Math.round(Math.hypot(LANDMARKS.cabin.x - TOWER_POS.x, LANDMARKS.cabin.z + 10.5 - TOWER_POS.z)),
      isCore: true,
    },
    {
      id: 'core_east_radio',
      name: 'East Ridge Radio Tower',
      regionLabel: 'SECTOR B4 · RIDGE',
      x: LANDMARKS.radioTower.x - 10.5,
      z: LANDMARKS.radioTower.z + 4.0,
      distanceM: Math.round(Math.hypot(LANDMARKS.radioTower.x - 10.5 - TOWER_POS.x, LANDMARKS.radioTower.z + 4 - TOWER_POS.z)),
      isCore: true,
    },
  ];

  const pois = getWorldPois();
  for (const p of pois) {
    const label =
      p.kind === 'town' ? 'OUTER TOWN'
        : p.kind === 'lighthouse' ? 'COAST LIGHTHOUSE'
          : `${p.biome.toUpperCase()} CAMP`;
    out.push({
      id: p.id,
      name: p.name,
      regionLabel: label,
      x: p.x + (p.kind === 'lighthouse' ? -(p.seaDirX ?? 1) * 14 : 12),
      z: p.z + (p.kind === 'lighthouse' ? -(p.seaDirZ ?? 0) * 14 : 12),
      distanceM: Math.round(Math.hypot(p.x - TOWER_POS.x, p.z - TOWER_POS.z)),
      isCore: false,
    });
  }
  return out;
}

export function calculateContractPayout(
  distanceM: number,
  cargoId: CargoTypeId,
  cond: ContractConditions,
): PayoutBreakdown {
  const cargo = CARGO_DEFS[cargoId];
  const basePay = Math.round(85 + Math.min(distanceM, 1850) * 0.095 + cargo.baseBonus);

  // Fair SnowRunner-style multiplier: easy sunset run (~$140) -> brutal foggy night storm ($720+)!
  let mult = 1.0;
  mult += (cond.roadRoughness / 100) * 0.55;
  mult += (cond.mudSnowSlip / 100) * 0.65;
  mult += (cond.fogDensity / 100) * 0.45;
  mult +=
    cond.weather === 'thunderstorm' ? 0.85
      : cond.weather === 'rain' ? 0.45
        : cond.weather === 'mist' ? 0.22
          : 0.0;
  mult +=
    cond.timeOfDay === 'night' ? 0.58
      : cond.timeOfDay === 'twilight' ? 0.28
        : cond.timeOfDay === 'dawn' ? 0.12
          : 0.0;

  const totalPayout = Math.round((basePay * mult) / 5) * 5;
  const riskBonus = Math.max(0, totalPayout - basePay);
  return { basePay, riskBonus, totalPayout, multiplier: mult };
}

export function buildContract(
  dest: DeliveryDestination,
  cargoId: CargoTypeId,
  cond: ContractConditions,
  codeSalt = 0,
): DeliveryContract {
  const payout = calculateContractPayout(dest.distanceM, cargoId, cond);
  const rawHash = hashSeed(
    `${dest.id}|${cargoId}|${cond.roadRoughness}|${cond.mudSnowSlip}|${cond.weather}|${cond.fogDensity}|${cond.timeOfDay}|${codeSalt}`,
  );
  const code = `R9-${(rawHash % 9000 + 1000).toString(10)}`;
  return {
    id: `${dest.id}_${cargoId}_${rawHash.toString(36).slice(0, 5)}`,
    contractCode: code,
    destinationId: dest.id,
    destinationName: dest.name,
    destX: dest.x,
    destZ: dest.z,
    distanceM: dest.distanceM,
    cargoId,
    conditions: { ...cond },
    basePay: payout.basePay,
    riskBonus: payout.riskBonus,
    totalPayout: payout.totalPayout,
    integrity: 100,
  };
}

export function generateContractBoard(seedStr: string, roundOffset = 0): DeliveryContract[] {
  const dests = getContractDestinations();
  const rng = mulberry32(hashSeed(`${seedStr}:JOBS:${roundOffset}`));
  const pickDest = (preferOuter: boolean): DeliveryDestination => {
    const pool = preferOuter
      ? dests.filter((d) => !d.isCore)
      : dests.filter((d) => d.isCore);
    const list = pool.length > 0 ? pool : dests;
    return list[Math.floor(rng() * list.length)];
  };

  // Contract 1: Easy / approach run (core valley landmark, Sunset/Dawn, clear!)
  const c1 = buildContract(
    pickDest(false),
    rng() < 0.5 ? 'fuel_drum' : 'repair_parts',
    {
      roadRoughness: 15 + Math.floor(rng() * 15),
      mudSnowSlip: 10 + Math.floor(rng() * 15),
      weather: 'clear',
      fogDensity: 12 + Math.floor(rng() * 18),
      timeOfDay: rng() < 0.65 ? 'sunset' : 'dawn',
    },
    roundOffset + 1,
  );

  // Contract 2: Standard / dusk run (mid-to-outer haul, Mist/Rain!)
  const c2 = buildContract(
    pickDest(true),
    CARGO_ORDER[Math.floor(rng() * CARGO_ORDER.length)],
    {
      roadRoughness: 38 + Math.floor(rng() * 24),
      mudSnowSlip: 32 + Math.floor(rng() * 25),
      weather: rng() < 0.5 ? 'mist' : 'rain',
      fogDensity: 35 + Math.floor(rng() * 28),
      timeOfDay: rng() < 0.5 ? 'twilight' : 'dawn',
    },
    roundOffset + 2,
  );

  // Contract 3: High-Risk Storm Haul (outer town / lighthouse / camp, Night + Thunderstorm!)
  const c3 = buildContract(
    pickDest(true),
    rng() < 0.5 ? 'portable_generator' : 'medicine_crate',
    {
      roadRoughness: 68 + Math.floor(rng() * 28),
      mudSnowSlip: 65 + Math.floor(rng() * 32),
      weather: 'thunderstorm',
      fogDensity: 60 + Math.floor(rng() * 35),
      timeOfDay: 'night',
    },
    roundOffset + 3,
  );

  return [c1, c2, c3];
}
