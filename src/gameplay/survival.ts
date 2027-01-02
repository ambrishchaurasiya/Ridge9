import type { ShiftId } from './shiftClock';

export interface SurvivalState {
  warmth: number; // 0..100
  generatorFuel: number; // 0..100
  hasFuelCan: boolean;
  warmingActive: boolean;
  frostIntensity: number; // 0..1 subtle corner frost tint below 25% warmth
  shiverOffset: number; // gentle breathing/shiver pulse
  fuelActiveOnShift: boolean;
  fuelDepletedJustNow: boolean;
}

export interface SurvivalUpdateInput {
  dt: number;
  elapsedTime: number;
  shiftId: ShiftId;
  moodId: 1 | 2 | 3 | 4 | 5;
  rainIntensity: number;
  inVehicleCab: boolean;
  nearHeatSource: boolean; // Cabin woodstove, lit campfire, or North cabin porch brazier
  insideTowerCabin: boolean;
  warmthDrainMult?: number; // From Heated Cab & Winter Coat upgrade (0.24..1.0)
}

/**
 * Light "30% Valheim" survival state (ZERO crafting menus!):
 * - Warmth (0-100%): night/storm rain chills outdoors; stove/campfire/brazier warm fast!
 * - Station Generator Fuel (0-100%): active on Night 2 & Night 3; top up via 3 red Jerry Cans (+45%).
 */
export class SurvivalSystem {
  public warmth = 100;
  public generatorFuel = 100;
  public hasFuelCan = false;
  public usedFuelCans = new Set<string>();
  public collectedNotes = new Set<string>();
  public storyFlags: Record<string, boolean> = {};

  private fuelWasAboveZero = true;

  public reset(shiftId: ShiftId): void {
    this.warmth = 100;
    this.generatorFuel = shiftId === 'night2' ? 78 : shiftId === 'night3' ? 68 : 100;
    this.hasFuelCan = false;
    this.usedFuelCans.clear();
    this.fuelWasAboveZero = true;
    // Note: collectedNotes persists cleanly across shifts via localStorage save / player progress!
  }

  public isFuelActive(shiftId: ShiftId): boolean {
    return shiftId === 'night2' || shiftId === 'night3';
  }

  public pickupFuelCan(canId: string): boolean {
    if (this.hasFuelCan || this.usedFuelCans.has(canId)) return false;
    this.hasFuelCan = true;
    this.usedFuelCans.add(canId);
    return true;
  }

  public pourFuelIntoGenerator(): number {
    if (!this.hasFuelCan) return 0;
    const prev = this.generatorFuel;
    this.generatorFuel = Math.min(100, this.generatorFuel + 45);
    this.hasFuelCan = false;
    this.fuelWasAboveZero = this.generatorFuel > 0.1;
    return this.generatorFuel - prev;
  }

  public update(inp: SurvivalUpdateInput): SurvivalState {
    const dt = Math.min(inp.dt, 0.05);
    const fuelActiveOnShift = this.isFuelActive(inp.shiftId);
    const chillMult = inp.warmthDrainMult ?? 1.0;

    // 1. Warmth simulation
    const isColdMood = inp.moodId === 2 || inp.moodId === 3 || inp.moodId === 5;
    let warmingActive = false;

    if (inp.nearHeatSource) {
      this.warmth = Math.min(100, this.warmth + dt * 16.5);
      warmingActive = true;
    } else if (inp.insideTowerCabin) {
      // Cozy insulated cabin warms slowly even away from stove
      this.warmth = Math.min(100, this.warmth + dt * (isColdMood ? 3.2 : 6.0));
      warmingActive = true;
    } else if (inp.inVehicleCab) {
      // Sheltered inside 4x4 cab — gentle chill during storms (reduced heavily by Heated Cab!)
      const cabRate = inp.rainIntensity > 0.35 ? -0.35 * chillMult : 0.65 + (1 - chillMult) * 1.4;
      this.warmth = Math.max(0, Math.min(100, this.warmth + dt * cabRate));
    } else if (isColdMood || inp.rainIntensity > 0.25) {
      // Cold night air + storm rain drain warmth outdoors
      const drain = ((inp.moodId === 5 ? 1.85 : inp.moodId === 3 ? 1.15 : 0.72) + inp.rainIntensity * 2.15) * chillMult;
      this.warmth = Math.max(0, this.warmth - dt * drain);
    } else {
      // Mild Golden Sunset / Dawn
      this.warmth = Math.min(100, this.warmth + dt * 2.4);
    }

    const frostIntensity = this.warmth < 25 ? (25 - this.warmth) / 25 : 0;
    const shiverOffset =
      frostIntensity > 0.02
        ? Math.sin(inp.elapsedTime * 19.0) * frostIntensity * 0.0045
        : 0;

    // 2. Station Generator Fuel drain (only active on Night 2 & Night 3)
    let fuelDepletedJustNow = false;
    if (fuelActiveOnShift) {
      const drainPerSec = inp.shiftId === 'night3' ? 0.36 : 0.24; // ~4.5-6.5 min tank — tense but fair!
      this.generatorFuel = Math.max(0, this.generatorFuel - dt * drainPerSec);
      if (this.generatorFuel <= 0.01 && this.fuelWasAboveZero) {
        fuelDepletedJustNow = true;
        this.fuelWasAboveZero = false;
      } else if (this.generatorFuel > 0.1) {
        this.fuelWasAboveZero = true;
      }
    } else {
      this.generatorFuel = 100;
      this.fuelWasAboveZero = true;
    }

    return {
      warmth: this.warmth,
      generatorFuel: this.generatorFuel,
      hasFuelCan: this.hasFuelCan,
      warmingActive,
      frostIntensity,
      shiverOffset,
      fuelActiveOnShift,
      fuelDepletedJustNow,
    };
  }
}
