import type { QualityTier } from './postProcessing';

export interface Ridge9Settings {
  qualityTier: QualityTier;
  masterVolume: number; // 0..1
  ambienceVolume: number; // 0..1
  sfxVolume: number; // 0..1
  muted: boolean;
  mouseSensitivity: number; // 0.4..2.2
  invertY: boolean;
  brightness: number; // 0.8..1.3
}

export interface QualityPresetSpec {
  tier: QualityTier;
  label: string;
  pixelRatioCap: number;
  shadowMapSize: number;
  indoorShadowMapSize: number; // 0 = disabled
  searchlightShadows: boolean;
  reflectionsEnabled: boolean;
  reflectionScale: number;
  rainDropCount: number;
  grassCount: number;
  weatherEffectsEnabled: boolean;
}

export const QUALITY_PRESET_SPECS: Record<QualityTier, QualityPresetSpec> = {
  low: {
    tier: 'low',
    label: 'LOW',
    pixelRatioCap: 1.0,
    shadowMapSize: 512,
    indoorShadowMapSize: 0,
    searchlightShadows: false,
    reflectionsEnabled: false,
    reflectionScale: 0.25,
    rainDropCount: 500,
    grassCount: 2500,
    weatherEffectsEnabled: true,
  },
  medium: {
    tier: 'medium',
    label: 'MEDIUM',
    pixelRatioCap: 1.25,
    shadowMapSize: 1024,
    indoorShadowMapSize: 512,
    searchlightShadows: true,
    reflectionsEnabled: true,
    reflectionScale: 0.40,
    rainDropCount: 900,
    grassCount: 6000,
    weatherEffectsEnabled: true,
  },
  high: {
    tier: 'high',
    label: 'HIGH',
    pixelRatioCap: 1.5,
    shadowMapSize: 2048,
    indoorShadowMapSize: 512,
    searchlightShadows: true,
    reflectionsEnabled: true,
    reflectionScale: 0.65,
    rainDropCount: 1400,
    grassCount: 10000,
    weatherEffectsEnabled: true,
  },
  ultra: {
    tier: 'ultra',
    label: 'ULTRA',
    pixelRatioCap: 2.0,
    shadowMapSize: 4096,
    indoorShadowMapSize: 1024,
    searchlightShadows: true,
    reflectionsEnabled: true,
    reflectionScale: 0.75,
    rainDropCount: 1600,
    grassCount: 14000,
    weatherEffectsEnabled: true,
  },
};

export const QUALITY_ORDER: readonly QualityTier[] = ['low', 'medium', 'high', 'ultra'] as const;

export const DEFAULT_SETTINGS: Ridge9Settings = {
  qualityTier: 'high',
  masterVolume: 0.72,
  ambienceVolume: 0.85,
  sfxVolume: 0.9,
  muted: false,
  mouseSensitivity: 1.0,
  invertY: false,
  brightness: 1.0,
};

const STORAGE_KEY = 'ridge9_settings_v1';

function clamp(v: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

export function loadSettings(): Ridge9Settings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Ridge9Settings>;
    const tier = QUALITY_ORDER.includes(parsed.qualityTier as QualityTier)
      ? (parsed.qualityTier as QualityTier)
      : DEFAULT_SETTINGS.qualityTier;
    return {
      qualityTier: tier,
      masterVolume: clamp(parsed.masterVolume ?? DEFAULT_SETTINGS.masterVolume, 0, 1, DEFAULT_SETTINGS.masterVolume),
      ambienceVolume: clamp(parsed.ambienceVolume ?? DEFAULT_SETTINGS.ambienceVolume, 0, 1, DEFAULT_SETTINGS.ambienceVolume),
      sfxVolume: clamp(parsed.sfxVolume ?? DEFAULT_SETTINGS.sfxVolume, 0, 1, DEFAULT_SETTINGS.sfxVolume),
      muted: Boolean(parsed.muted),
      mouseSensitivity: clamp(parsed.mouseSensitivity ?? DEFAULT_SETTINGS.mouseSensitivity, 0.4, 2.2, DEFAULT_SETTINGS.mouseSensitivity),
      invertY: Boolean(parsed.invertY),
      brightness: clamp(parsed.brightness ?? DEFAULT_SETTINGS.brightness, 0.8, 1.3, DEFAULT_SETTINGS.brightness),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Ridge9Settings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / sandbox restriction errors
  }
}

export function resetSettings(): Ridge9Settings {
  const fresh = { ...DEFAULT_SETTINGS };
  saveSettings(fresh);
  return fresh;
}
