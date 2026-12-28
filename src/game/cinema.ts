export type CinemaPresetId =
  | 'mad-max'
  | 'dune'
  | 'blade-runner'
  | 'glacial-imax-24'
  | 'glacial-imax-unlocked'
  | 'golden-summit-24'
  | 'golden-summit-unlocked';

export interface CinemaRgb {
  r: number;
  g: number;
  b: number;
}

export interface CinemaGradeConfig {
  highlights: CinemaRgb;
  midtones: CinemaRgb;
  shadows: CinemaRgb;
  exposure: number;
}

export interface CinemaPresetConfig {
  id: CinemaPresetId;
  label: string;
  shutterLabel: string;
  use24Fps: boolean;
  isMountainPass: boolean;
  blurNormal: number;
  blurNitro: number;
  contrast: number;
  saturation: number;
  vignette: number;
  godRayStrength: number;
  godRayColor: CinemaRgb;
  protectWarmNightEmissives: boolean;
  day: CinemaGradeConfig;
  night: CinemaGradeConfig;
}

export const CINEMA_FRAME_INTERVAL_MS = 1000 / 24; // 41.666666666666664 ms
export const CINEMA_PACER_TOLERANCE_MS = 1.25;

export const CINEMA_PRESET_OPTIONS: ReadonlyArray<{
  value: CinemaPresetId;
  label: string;
  shutter: string;
}> = [
  { value: 'mad-max', label: 'Mad Max: Fury Road', shutter: '90° crisp' },
  { value: 'dune', label: 'Dune: Arrakis', shutter: '180° fluid' },
  { value: 'blade-runner', label: 'Blade Runner 2049', shutter: '180° moody' },
];

export const MOUNTAIN_CINEMA_PRESET_OPTIONS: ReadonlyArray<{
  value: CinemaPresetId;
  label: string;
  shutter: string;
}> = [
  { value: 'glacial-imax-24', label: 'Glacial IMAX (24fps)', shutter: '24fps crisp + god rays' },
  { value: 'glacial-imax-unlocked', label: 'Glacial IMAX (Unlocked)', shutter: 'Native FPS + god rays' },
  { value: 'golden-summit-24', label: 'Golden Summit (24fps)', shutter: '24fps warm + god rays' },
  { value: 'golden-summit-unlocked', label: 'Golden Summit (Unlocked)', shutter: 'Native FPS + god rays' },
];

const NEUTRAL_MIDTONES: CinemaRgb = { r: 1, g: 1, b: 1 };

export const CINEMA_PRESETS: Record<CinemaPresetId, CinemaPresetConfig> = {
  'mad-max': {
    id: 'mad-max',
    label: 'Mad Max: Fury Road',
    shutterLabel: '90° crisp shutter',
    use24Fps: true,
    isMountainPass: false,
    blurNormal: 0.15,
    blurNitro: 0.4,
    contrast: 1.15,
    saturation: 1.25,
    vignette: 1.25,
    godRayStrength: 0,
    godRayColor: { r: 1.0, g: 0.76, b: 0.42 },
    protectWarmNightEmissives: true,
    day: {
      highlights: { r: 1.08, g: 0.96, b: 0.82 },
      midtones: NEUTRAL_MIDTONES,
      shadows: { r: 0.9, g: 0.96, b: 1.06 },
      exposure: 1.18,
    },
    night: {
      highlights: { r: 0.85, g: 0.95, b: 1.15 },
      midtones: NEUTRAL_MIDTONES,
      shadows: { r: 0.75, g: 0.88, b: 1.18 },
      exposure: 1.25,
    },
  },
  dune: {
    id: 'dune',
    label: 'Dune: Arrakis',
    shutterLabel: '180° fluid shutter',
    use24Fps: true,
    isMountainPass: false,
    blurNormal: 0.24,
    blurNitro: 0.5,
    contrast: 1.1,
    saturation: 0.82,
    vignette: 1.15,
    godRayStrength: 0,
    godRayColor: { r: 1.0, g: 0.78, b: 0.48 },
    protectWarmNightEmissives: false,
    day: {
      highlights: { r: 1.06, g: 1.01, b: 0.88 },
      midtones: NEUTRAL_MIDTONES,
      shadows: { r: 0.98, g: 0.94, b: 0.86 },
      exposure: 1.22,
    },
    night: {
      highlights: { r: 0.88, g: 0.93, b: 1.04 },
      midtones: NEUTRAL_MIDTONES,
      shadows: { r: 0.82, g: 0.86, b: 0.96 },
      exposure: 1.2,
    },
  },
  'blade-runner': {
    id: 'blade-runner',
    label: 'Blade Runner 2049',
    shutterLabel: '180° moody shutter',
    use24Fps: true,
    isMountainPass: false,
    blurNormal: 0.22,
    blurNitro: 0.46,
    contrast: 1.2,
    saturation: 1.18,
    vignette: 1.35,
    godRayStrength: 0,
    godRayColor: { r: 1.0, g: 0.68, b: 0.36 },
    protectWarmNightEmissives: false,
    day: {
      highlights: { r: 1.14, g: 0.92, b: 0.72 },
      midtones: NEUTRAL_MIDTONES,
      shadows: { r: 1.02, g: 0.88, b: 0.76 },
      exposure: 1.15,
    },
    night: {
      highlights: { r: 0.8, g: 1.04, b: 1.12 },
      midtones: NEUTRAL_MIDTONES,
      shadows: { r: 0.78, g: 0.9, b: 0.98 },
      exposure: 1.28,
    },
  },
  'glacial-imax-24': {
    id: 'glacial-imax-24',
    label: 'Glacial IMAX (24fps)',
    shutterLabel: '24fps crisp 180° shutter + glacial god rays',
    use24Fps: true,
    isMountainPass: true,
    blurNormal: 0.16,
    blurNitro: 0.42,
    contrast: 1.16,
    saturation: 1.06,
    vignette: 1.12,
    godRayStrength: 1.05,
    godRayColor: { r: 0.84, g: 0.94, b: 1.1 },
    protectWarmNightEmissives: true,
    day: {
      highlights: { r: 0.98, g: 1.03, b: 1.1 },
      midtones: { r: 0.95, g: 1.0, b: 1.05 },
      shadows: { r: 0.84, g: 0.93, b: 1.12 },
      exposure: 1.16,
    },
    night: {
      highlights: { r: 0.84, g: 0.96, b: 1.16 },
      midtones: { r: 0.88, g: 0.95, b: 1.08 },
      shadows: { r: 0.76, g: 0.88, b: 1.16 },
      exposure: 1.22,
    },
  },
  'glacial-imax-unlocked': {
    id: 'glacial-imax-unlocked',
    label: 'Glacial IMAX (Unlocked)',
    shutterLabel: 'Unlocked native FPS + glacial god rays',
    use24Fps: false,
    isMountainPass: true,
    blurNormal: 0.14,
    blurNitro: 0.36,
    contrast: 1.16,
    saturation: 1.06,
    vignette: 1.12,
    godRayStrength: 1.05,
    godRayColor: { r: 0.84, g: 0.94, b: 1.1 },
    protectWarmNightEmissives: true,
    day: {
      highlights: { r: 0.98, g: 1.03, b: 1.1 },
      midtones: { r: 0.95, g: 1.0, b: 1.05 },
      shadows: { r: 0.84, g: 0.93, b: 1.12 },
      exposure: 1.16,
    },
    night: {
      highlights: { r: 0.84, g: 0.96, b: 1.16 },
      midtones: { r: 0.88, g: 0.95, b: 1.08 },
      shadows: { r: 0.76, g: 0.88, b: 1.16 },
      exposure: 1.22,
    },
  },
  'golden-summit-24': {
    id: 'golden-summit-24',
    label: 'Golden Summit (24fps)',
    shutterLabel: '24fps filmic shutter + golden god rays',
    use24Fps: true,
    isMountainPass: true,
    blurNormal: 0.19,
    blurNitro: 0.45,
    contrast: 1.14,
    saturation: 1.18,
    vignette: 1.16,
    godRayStrength: 1.2,
    godRayColor: { r: 1.1, g: 0.84, b: 0.46 },
    protectWarmNightEmissives: true,
    day: {
      highlights: { r: 1.12, g: 0.99, b: 0.82 },
      midtones: { r: 1.06, g: 0.99, b: 0.9 },
      shadows: { r: 0.88, g: 0.93, b: 1.05 },
      exposure: 1.18,
    },
    night: {
      highlights: { r: 1.04, g: 0.93, b: 0.86 },
      midtones: { r: 0.98, g: 0.95, b: 0.92 },
      shadows: { r: 0.8, g: 0.87, b: 1.04 },
      exposure: 1.24,
    },
  },
  'golden-summit-unlocked': {
    id: 'golden-summit-unlocked',
    label: 'Golden Summit (Unlocked)',
    shutterLabel: 'Unlocked native FPS + golden god rays',
    use24Fps: false,
    isMountainPass: true,
    blurNormal: 0.16,
    blurNitro: 0.38,
    contrast: 1.14,
    saturation: 1.18,
    vignette: 1.16,
    godRayStrength: 1.2,
    godRayColor: { r: 1.1, g: 0.84, b: 0.46 },
    protectWarmNightEmissives: true,
    day: {
      highlights: { r: 1.12, g: 0.99, b: 0.82 },
      midtones: { r: 1.06, g: 0.99, b: 0.9 },
      shadows: { r: 0.88, g: 0.93, b: 1.05 },
      exposure: 1.18,
    },
    night: {
      highlights: { r: 1.04, g: 0.93, b: 0.86 },
      midtones: { r: 0.98, g: 0.95, b: 0.92 },
      shadows: { r: 0.8, g: 0.87, b: 1.04 },
      exposure: 1.24,
    },
  },
};

export function isMountainCinemaPreset(id?: string): boolean {
  return (
    id === 'glacial-imax-24' ||
    id === 'glacial-imax-unlocked' ||
    id === 'golden-summit-24' ||
    id === 'golden-summit-unlocked'
  );
}

export function resolveCinemaPresetIdForMode(
  id: string | undefined,
  isMountainPass: boolean
): CinemaPresetId {
  if (isMountainPass) {
    if (isMountainCinemaPreset(id)) return id as CinemaPresetId;
    return 'glacial-imax-24';
  }
  if (id === 'dune' || id === 'blade-runner' || id === 'mad-max') return id;
  return 'mad-max';
}

export function getCinemaPreset(id?: string, isMountainPass = false): CinemaPresetConfig {
  const resolved = resolveCinemaPresetIdForMode(id, isMountainPass || isMountainCinemaPreset(id));
  return CINEMA_PRESETS[resolved];
}

export function lerpCinemaRgb(a: CinemaRgb, b: CinemaRgb, t: number): CinemaRgb {
  const k = Math.max(0, Math.min(1, t));
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  };
}

export function blendCinemaGrade(
  preset: CinemaPresetConfig,
  nightBlend: number
): CinemaGradeConfig {
  const k = Math.max(0, Math.min(1, nightBlend));
  return {
    highlights: lerpCinemaRgb(preset.day.highlights, preset.night.highlights, k),
    midtones: lerpCinemaRgb(preset.day.midtones, preset.night.midtones, k),
    shadows: lerpCinemaRgb(preset.day.shadows, preset.night.shadows, k),
    exposure: preset.day.exposure + (preset.night.exposure - preset.day.exposure) * k,
  };
}

export interface CinemaPacerState {
  lastTickMs: number | null;
  accumulatorMs: number;
}

export function createCinemaPacerState(): CinemaPacerState {
  return {
    lastTickMs: null,
    accumulatorMs: 0,
  };
}

export function resetCinemaPacer(state: CinemaPacerState): void {
  state.lastTickMs = null;
  state.accumulatorMs = 0;
}

/**
 * Constant-interval 24.00 FPS frame pacer using high-resolution timestamps,
 * remainder carry-over (`accumulator %= interval`), and a small tolerance window
 * so frames stay spaced at a uniform 41.6667ms cadence without jitter spikes.
 */
export function stepCinemaPacer(
  state: CinemaPacerState,
  nowMs: number,
  intervalMs: number = CINEMA_FRAME_INTERVAL_MS,
  toleranceMs: number = CINEMA_PACER_TOLERANCE_MS
): { shouldRender: boolean; remainderMs: number } {
  if (state.lastTickMs === null) {
    state.lastTickMs = nowMs;
    state.accumulatorMs = 0;
    return { shouldRender: true, remainderMs: 0 };
  }

  let deltaMs = nowMs - state.lastTickMs;
  state.lastTickMs = nowMs;
  if (deltaMs < 0) deltaMs = 0;
  // Clamp long background pauses so we don't spin or corrupt cadence
  if (deltaMs > 250) {
    state.accumulatorMs = 0;
    return { shouldRender: true, remainderMs: 0 };
  }

  state.accumulatorMs += deltaMs;

  if (state.accumulatorMs + toleranceMs >= intervalMs) {
    if (state.accumulatorMs >= intervalMs) {
      state.accumulatorMs = state.accumulatorMs % intervalMs;
    } else {
      // Slightly early within tolerance window: carry small negative debt so next frame waits slightly longer
      state.accumulatorMs -= intervalMs;
    }
    return { shouldRender: true, remainderMs: state.accumulatorMs };
  }

  return { shouldRender: false, remainderMs: state.accumulatorMs };
}

/**
 * Enforces one-way mutual exclusivity between 'Use Cinema Preset' and 'Enable Tone Mapping'.
 * Both may be OFF at the same time, never both ON together.
 */
export function applyMutualExclusivity<
  T extends { useCinemaPreset?: boolean; toneMappingEnabled?: boolean },
>(prev: T, partial: Partial<T>): Partial<T> {
  const next: Partial<T> = { ...partial };
  const cinemaRequested = partial.useCinemaPreset;
  const toneRequested = partial.toneMappingEnabled;

  if (cinemaRequested === true) {
    next.useCinemaPreset = true;
    next.toneMappingEnabled = false;
  } else if (toneRequested === true) {
    next.toneMappingEnabled = true;
    next.useCinemaPreset = false;
  } else if (prev.useCinemaPreset && prev.toneMappingEnabled) {
    // Normalize corrupt state if somehow loaded with both true
    next.toneMappingEnabled = false;
  }
  return next;
}
