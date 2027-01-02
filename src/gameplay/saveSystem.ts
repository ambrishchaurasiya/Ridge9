import type { TimeOfDayId } from '../engine/lighting';
import type { DeliveryContract } from './deliveryContracts';
import type { ShiftId } from './shiftClock';
import type { UpgradeLevels } from './upgrades';

export type GameMode = 'career' | 'explore';

export interface SaveGameData {
  version: 1;
  savedAt: string;
  mode?: GameMode;
  worldSeed?: string;
  shiftId: ShiftId;
  elapsedSeconds: number;
  inGameMinutes: number;
  moodId: TimeOfDayId;
  correct: number;
  missed: number;
  falseAlarms: number;
  trust: number;
  battery: number;
  activeEventIds: string[];
  player: {
    x: number;
    y: number;
    z: number;
    headingDeg: number;
    pitchDeg: number;
    crouching: boolean;
  };
  powerOnline: boolean;
  surgeGreen: boolean;
  doorOpen: boolean;
  groundFireLit: boolean;
  vehicle?: {
    x: number;
    z: number;
    heading: number;
    headlightsOn: boolean;
    inVehicle: boolean;
    fuel?: number;
  };
  career?: {
    cash: number;
    deliveriesCompleted: number;
    upgrades: UpgradeLevels;
    poweredOutposts: string[];
    foundSecrets: string[];
    activeContract: DeliveryContract | null;
  };
  survival?: {
    warmth: number;
    generatorFuel: number;
    hasFuelCan: boolean;
    usedFuelCans: string[];
    collectedNotes: string[];
    storyFlags: Record<string, boolean>;
  };
  tutorialStepsDone?: {
    walkedOutside: boolean;
    scannedOrDescended: boolean;
    spottedSmoke: boolean;
    reportedHazard: boolean;
  };
}

const SAVE_KEY = 'ridge9_save_v1';

export function saveGame(data: SaveGameData): boolean {
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function loadSavedGame(): SaveGameData | null {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SaveGameData>;
    if (parsed.version !== 1 || !parsed.shiftId || !parsed.player) return null;
    return parsed as SaveGameData;
  } catch {
    return null;
  }
}

export function hasSavedGame(): boolean {
  return loadSavedGame() !== null;
}

export function clearSavedGame(): void {
  try {
    window.localStorage.removeItem(SAVE_KEY);
  } catch {
    // Ignore storage errors
  }
}
