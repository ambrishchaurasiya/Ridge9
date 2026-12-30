import type { TimeOfDayId } from '../engine/lighting';

export type ShiftId = 'tutorial' | 'night1' | 'night2' | 'night3' | 'endless';

export interface ShiftDefinition {
  id: ShiftId;
  title: string;
  subtitle: string;
  startMood: TimeOfDayId;
  deepMood: TimeOfDayId; // Switches partway through shift (e.g. Night 2 Twilight -> Night)
  deepMoodAtMinute: number; // 0..360 (-1 = never)
  realDurationSec: number; // Total real seconds for 12:00 AM -> 06:00 AM (0 = endless)
  spawnIntervalMin: number;
  spawnIntervalMax: number;
  maxConcurrent: number;
  minShiftTier: number;
  breakerTripChance: number;
  isEndless?: boolean;
}

export const SHIFT_ORDER: ShiftId[] = ['tutorial', 'night1', 'night2', 'night3', 'endless'];

export const SHIFT_DEFINITIONS: Record<ShiftId, ShiftDefinition> = {
  tutorial: {
    id: 'tutorial',
    title: 'Sunset Tutorial',
    subtitle: 'Golden Hour · 3 min · Guided watch',
    startMood: 1,
    deepMood: 1,
    deepMoodAtMinute: -1,
    realDurationSec: 180,
    spawnIntervalMin: 18,
    spawnIntervalMax: 26,
    maxConcurrent: 2,
    minShiftTier: 0,
    breakerTripChance: 0,
  },
  night1: {
    id: 'night1',
    title: 'Night 1 — Clear Watch',
    subtitle: 'Moonlit Night · 8 min · 12–06 AM',
    startMood: 3,
    deepMood: 3,
    deepMoodAtMinute: -1,
    realDurationSec: 480,
    spawnIntervalMin: 32,
    spawnIntervalMax: 48,
    maxConcurrent: 3,
    minShiftTier: 1,
    breakerTripChance: 0.08,
  },
  night2: {
    id: 'night2',
    title: 'Night 2 — Dusk to Dark',
    subtitle: 'Twilight → Night · Faster cadence',
    startMood: 2,
    deepMood: 3,
    deepMoodAtMinute: 90,
    realDurationSec: 480,
    spawnIntervalMin: 24,
    spawnIntervalMax: 38,
    maxConcurrent: 4,
    minShiftTier: 2,
    breakerTripChance: 0.22,
  },
  night3: {
    id: 'night3',
    title: 'Night 3 — Storm Watch',
    subtitle: 'Overcast Storm · Heavy threats',
    startMood: 5,
    deepMood: 5,
    deepMoodAtMinute: -1,
    realDurationSec: 480,
    spawnIntervalMin: 18,
    spawnIntervalMax: 30,
    maxConcurrent: 5,
    minShiftTier: 3,
    breakerTripChance: 0.35,
  },
  endless: {
    id: 'endless',
    title: 'Endless Shift',
    subtitle: 'Escalating anomalies · High score',
    startMood: 3,
    deepMood: 3,
    deepMoodAtMinute: -1,
    realDurationSec: 0,
    spawnIntervalMin: 26,
    spawnIntervalMax: 38,
    maxConcurrent: 5,
    minShiftTier: 3,
    breakerTripChance: 0.25,
    isEndless: true,
  },
};

const STORAGE_KEY = 'ridge9_endless_best_v1';

export interface EndlessRecord {
  bestSeconds: number;
  bestReports: number;
}

export function loadEndlessRecord(): EndlessRecord {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { bestSeconds: 0, bestReports: 0 };
    const parsed = JSON.parse(raw) as Partial<EndlessRecord>;
    return {
      bestSeconds: typeof parsed.bestSeconds === 'number' ? parsed.bestSeconds : 0,
      bestReports: typeof parsed.bestReports === 'number' ? parsed.bestReports : 0,
    };
  } catch {
    return { bestSeconds: 0, bestReports: 0 };
  }
}

export function saveEndlessRecord(seconds: number, reports: number): EndlessRecord {
  const prev = loadEndlessRecord();
  const next: EndlessRecord = {
    bestSeconds: Math.max(prev.bestSeconds, Math.floor(seconds)),
    bestReports: Math.max(prev.bestReports, reports),
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function formatClockFromMinutes(totalMinutes: number): string {
  const wrapped = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440;
  const hour24 = Math.floor(wrapped / 60);
  const mins = wrapped % 60;
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${String(hour12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${suffix}`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export class ShiftClock {
  public currentShift: ShiftDefinition = SHIFT_DEFINITIONS.night1;
  public elapsedSeconds = 0;
  public inGameMinutes = 0; // 0 = 12:00 AM, 360 = 06:00 AM
  public active = false;
  public completed = false;
  private deepMoodTriggered = false;

  public start(shiftId: ShiftId): ShiftDefinition {
    this.currentShift = SHIFT_DEFINITIONS[shiftId];
    this.elapsedSeconds = 0;
    this.inGameMinutes = 0;
    this.active = true;
    this.completed = false;
    this.deepMoodTriggered = false;
    return this.currentShift;
  }

  public update(dt: number): { reachedDawn: boolean; triggerDeepMood: boolean } {
    if (!this.active || this.completed) {
      return { reachedDawn: false, triggerDeepMood: false };
    }
    this.elapsedSeconds += dt;

    if (this.currentShift.isEndless) {
      // Loop clock gently every 8 min while tracking real survival time
      this.inGameMinutes = (this.elapsedSeconds / 480) * 360;
      return { reachedDawn: false, triggerDeepMood: false };
    }

    const dur = Math.max(1, this.currentShift.realDurationSec);
    const progress = Math.min(1, this.elapsedSeconds / dur);
    this.inGameMinutes = progress * 360;

    let triggerDeepMood = false;
    if (
      this.currentShift.deepMoodAtMinute >= 0 &&
      !this.deepMoodTriggered &&
      this.inGameMinutes >= this.currentShift.deepMoodAtMinute
    ) {
      this.deepMoodTriggered = true;
      triggerDeepMood = true;
    }

    if (progress >= 1) {
      this.completed = true;
      this.active = false;
      return { reachedDawn: true, triggerDeepMood };
    }
    return { reachedDawn: false, triggerDeepMood };
  }

  public jumpToMinutes(minutes: number): void {
    if (this.currentShift.isEndless) {
      this.inGameMinutes = Math.max(0, minutes);
      return;
    }
    const clamped = Math.max(0, Math.min(360, minutes));
    this.inGameMinutes = clamped;
    this.elapsedSeconds = (clamped / 360) * this.currentShift.realDurationSec;
  }

  public getFormattedClock(): string {
    if (this.currentShift.id === 'tutorial') {
      return `SUNSET · ${formatDuration(this.elapsedSeconds)}`;
    }
    if (this.currentShift.isEndless) {
      return formatDuration(this.elapsedSeconds);
    }
    return formatClockFromMinutes(this.inGameMinutes);
  }

  public reset(): void {
    this.elapsedSeconds = 0;
    this.inGameMinutes = 0;
    this.active = false;
    this.completed = false;
    this.deepMoodTriggered = false;
  }
}
