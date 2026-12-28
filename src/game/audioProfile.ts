export type AudioZone = 'desert_canyon' | 'dragon_valley' | 'desert_village' | 'mountain_pass';
export type AudioSurface = 'sand' | 'hard_road';
export type GuardrailMaterial = 'wood' | 'steel';
export type AudioVehicleType = 'buggy' | 'trophy-truck' | 'expedition-van' | 'desert-bike';

export interface EnginePreset {
  id: AudioVehicleType;
  minFreq: number;
  maxFreq: number;
  subType: OscillatorType;
  subGain: number;
  fundType: OscillatorType;
  fundGain: number;
  fifthType: OscillatorType;
  fifthGain: number;
  fifthDetuneCents: number;
  lfoMinHz: number;
  lfoMaxHz: number;
  lfoDepth: number;
  lfoRateScale: number;
  drive: number;
  filterClosedHz: number;
  filterOpenHz: number;
  filterQ: number;
  baseVolume: number;
  boostBarkGain: number;
}

export const ALL_AUDIO_ZONES: readonly AudioZone[] = [
  'desert_canyon',
  'dragon_valley',
  'desert_village',
  'mountain_pass',
];

export const ENGINE_PRESETS: Readonly<Record<AudioVehicleType, EnginePreset>> = {
  buggy: {
    id: 'buggy',
    minFreq: 45,
    maxFreq: 190,
    subType: 'triangle',
    subGain: 0.46,
    fundType: 'sawtooth',
    fundGain: 0.54,
    fifthType: 'sawtooth',
    fifthGain: 0.25,
    fifthDetuneCents: 6,
    lfoMinHz: 11,
    lfoMaxHz: 38,
    lfoDepth: 0.44,
    lfoRateScale: 1.0,
    drive: 2.8,
    filterClosedHz: 230,
    filterOpenHz: 2150,
    filterQ: 2.7,
    baseVolume: 0.16,
    boostBarkGain: 0.08,
  },
  'trophy-truck': {
    id: 'trophy-truck',
    minFreq: 38,
    maxFreq: 175,
    subType: 'sine',
    subGain: 0.56,
    fundType: 'sawtooth',
    fundGain: 0.62,
    fifthType: 'sawtooth',
    fifthGain: 0.3,
    fifthDetuneCents: -7,
    lfoMinHz: 10,
    lfoMaxHz: 34,
    lfoDepth: 0.48,
    lfoRateScale: 1.0,
    drive: 3.6,
    filterClosedHz: 220,
    filterOpenHz: 2400,
    filterQ: 3.0,
    baseVolume: 0.19,
    boostBarkGain: 0.11,
  },
  'expedition-van': {
    id: 'expedition-van',
    minFreq: 32,
    maxFreq: 135,
    subType: 'sine',
    subGain: 0.7,
    fundType: 'sawtooth',
    fundGain: 0.48,
    fifthType: 'triangle',
    fifthGain: 0.22,
    fifthDetuneCents: 4,
    lfoMinHz: 8,
    lfoMaxHz: 26,
    lfoDepth: 0.42,
    lfoRateScale: 1.0,
    drive: 2.4,
    filterClosedHz: 195,
    filterOpenHz: 1650,
    filterQ: 2.1,
    baseVolume: 0.18,
    boostBarkGain: 0.07,
  },
  'desert-bike': {
    id: 'desert-bike',
    minFreq: 75,
    maxFreq: 290,
    subType: 'sine',
    subGain: 0.56,
    fundType: 'sawtooth',
    fundGain: 0.62,
    fifthType: 'sawtooth',
    fifthGain: 0.28,
    fifthDetuneCents: 11,
    lfoMinHz: 14,
    lfoMaxHz: 48,
    lfoDepth: 0.62,
    lfoRateScale: 0.5, // Half firing rate for punchy 4-stroke single-cylinder thump
    drive: 3.8,
    filterClosedHz: 295,
    filterOpenHz: 2650,
    filterQ: 3.4,
    baseVolume: 0.165,
    boostBarkGain: 0.09,
  },
};

export function normalizeAudioVehicleType(vehicleType?: string): AudioVehicleType {
  if (
    vehicleType === 'trophy-truck' ||
    vehicleType === 'expedition-van' ||
    vehicleType === 'desert-bike' ||
    vehicleType === 'buggy'
  ) {
    return vehicleType;
  }
  return 'buggy';
}

export function isHeavyVehicle(vehicleType: AudioVehicleType): boolean {
  return vehicleType === 'trophy-truck' || vehicleType === 'expedition-van';
}

export function resolveAudioZone(params: {
  mode: string;
  volcanicBlend: number;
  oasisBlend: number;
}): AudioZone {
  if (params.mode === 'mountain-pass') return 'mountain_pass';
  if (params.volcanicBlend >= 0.45 && params.volcanicBlend >= params.oasisBlend) {
    return 'dragon_valley';
  }
  if (params.oasisBlend >= 0.45) {
    return 'desert_village';
  }
  return 'desert_canyon';
}

export function zoneToSurface(zone: AudioZone): AudioSurface {
  return zone === 'dragon_valley' || zone === 'mountain_pass' ? 'hard_road' : 'sand';
}

export function zoneToGuardrailMaterial(zone: AudioZone): GuardrailMaterial {
  return zone === 'mountain_pass' ? 'steel' : 'wood';
}

export interface ProximityAudioParams {
  distance: number;
  gain: number;
  pan: number;
  dopplerRatio: number;
}

/**
 * Spatial attenuation, stereo pan, and subtle Doppler shift for nearby rival vehicles.
 * Returns gain = 0 beyond maxRange (45m default).
 */
export function computeProximityAudio(
  relRightX: number,
  distance: number,
  closingSpeed: number,
  maxRange = 45
): ProximityAudioParams {
  const safeDist = Math.max(0, Number.isFinite(distance) ? distance : maxRange);
  if (safeDist >= maxRange) {
    return { distance: safeDist, gain: 0, pan: 0, dopplerRatio: 1 };
  }
  // Exact inverse falloff requested: 1 / (1 + distance * 0.12)
  const rawGain = 1 / (1 + safeDist * 0.12);
  // Gentle fade-out over the outer 8m so voices vanish seamlessly at 45m
  const edgeFade = safeDist > maxRange - 8 ? (maxRange - safeDist) / 8 : 1;
  const gain = Math.max(0, Math.min(1, rawGain * edgeFade));
  const pan = Math.max(-0.92, Math.min(0.92, relRightX / Math.max(6, safeDist * 0.65)));
  // Closing speed > 0 raises pitch; separating (< 0) lowers pitch
  const safeClosing = Math.max(-35, Math.min(35, Number.isFinite(closingSpeed) ? closingSpeed : 0));
  const dopplerRatio = Math.max(0.84, Math.min(1.18, 1 + safeClosing * 0.0048));
  return { distance: safeDist, gain, pan, dopplerRatio };
}

/**
 * Smooth soft-clipping exhaust WaveShaper curve.
 */
export function makeSoftClipCurve(drive: number, samples = 512): Float32Array {
  const curve = new Float32Array(samples);
  const k = Math.max(0.5, drive);
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * k) / norm;
  }
  return curve;
}

/**
 * Asymmetric open-pipe soft-clipping curve introducing gritty even-order harmonics
 * for the Dune Buggy flat-4 / twin-cylinder exhaust rasp.
 */
export function makeAsymmetricSoftClipCurve(drive: number, bias = 0.22, samples = 512): Float32Array {
  const curve = new Float32Array(samples);
  const k = Math.max(0.5, drive);
  const posNorm = Math.tanh((1 + bias) * k);
  const negNorm = Math.abs(Math.tanh((-1 + bias) * k)) || 1;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    const shifted = x + bias;
    if (shifted >= 0) {
      curve[i] = Math.max(-1, Math.min(1, Math.tanh(shifted * k) / posNorm));
    } else {
      curve[i] = Math.max(-1, Math.min(1, Math.tanh(shifted * k * 1.18) / negNorm));
    }
  }
  return curve;
}

export function computeEngineFrequency(preset: EnginePreset, speedRatio: number, isBoosting: boolean): number {
  const s = Math.max(0, Math.min(1.35, speedRatio));
  const t = Math.min(1, s * 0.88 + (isBoosting ? 0.14 : 0));
  return preset.minFreq + (preset.maxFreq - preset.minFreq) * t;
}

export function computeThrottleFilterFreq(
  preset: EnginePreset,
  speedRatio: number,
  throttle: number,
  isBoosting: boolean,
  isBrakingOrCoasting: boolean
): number {
  const s = Math.max(0, Math.min(1.35, speedRatio));
  const load = isBoosting ? 1.0 : Math.max(0, Math.min(1, throttle));
  const brakeMuffle = isBrakingOrCoasting && !isBoosting ? 0.34 : 1.0;
  const openRatio = Math.max(0, Math.min(1, (0.22 + s * 0.45 + load * 0.42) * brakeMuffle));
  return preset.filterClosedHz + (preset.filterOpenHz - preset.filterClosedHz) * openRatio;
}

export interface OrganicEngineMod {
  pitchMul: number; // ~0.975 .. 1.025 (+/- 2.5%)
  gainMul: number; // ~0.85 .. 1.15 (+/- 15%)
}

/**
 * Multi-rate incommensurate LFO/surge modulation so engines constantly breathe,
 * fluctuate with bumpy terrain load, and never sit on a flat static line.
 */
export function computeOrganicEngineMod(
  timeSec: number,
  speedRatio: number,
  seed = 0
): OrganicEngineMod {
  const t = timeSec + seed * 3.71;
  const speedScale = 0.55 + Math.min(0.65, Math.max(0, speedRatio) * 0.55);

  const slowTerrain = Math.sin(t * 2.13);
  const midSurge = Math.sin(t * 5.87 + Math.sin(t * 1.41) * 1.1);
  const fastMicro = Math.sin(t * 13.43 + seed * 1.9);
  const irregularPulse = Math.sin(t * 9.19) * Math.cos(t * 3.31);

  const pitchNorm = (slowTerrain * 0.46 + midSurge * 0.34 + fastMicro * 0.2) * Math.min(1, speedScale);
  const gainNorm = (slowTerrain * 0.35 + midSurge * 0.3 + irregularPulse * 0.35) * Math.min(1, speedScale + 0.15);

  return {
    pitchMul: 1 + Math.max(-0.025, Math.min(0.025, pitchNorm * 0.025)),
    gainMul: 1 + Math.max(-0.15, Math.min(0.15, gainNorm * 0.15)),
  };
}

export interface AirborneRevState {
  pitchBoostMul: number; // 1.0 -> ~1.30 (+25%..+35% in mid-air)
  limiterGainMul: number; // 15 Hz rhythmic fuel-cut bounce when near limiter
}

/**
 * Computes mid-air engine rev-up and 15 Hz fuel-cut rev-limiter stutter.
 */
export function computeAirborneRevState(airRevBlend: number, timeSec: number): AirborneRevState {
  const blend = Math.max(0, Math.min(1, airRevBlend));
  if (blend <= 0.001) {
    return { pitchBoostMul: 1, limiterGainMul: 1 };
  }

  // Surge +25% to +34% upward without ground traction load
  const bounceWave = Math.sin(timeSec * Math.PI * 2 * 15);
  const pitchSurge = 0.3 * blend + (blend > 0.55 ? bounceWave * 0.032 * ((blend - 0.55) / 0.45) : 0);
  const pitchBoostMul = 1 + Math.max(0, Math.min(0.35, pitchSurge));

  // Engage punchy 15 Hz rhythmic fuel-cut stutter once revved high in mid-air
  let limiterGainMul = 1;
  if (blend > 0.5) {
    const depth = (blend - 0.5) / 0.5;
    limiterGainMul = bounceWave > 0.15 ? 1 - 0.58 * depth : 1 + 0.06 * depth;
  }

  return { pitchBoostMul, limiterGainMul };
}

export interface FlagFlutterParams {
  active: boolean;
  gain: number;
  filterHz: number;
  rateHz: number;
}

/**
 * Very subtle cloth-flapping wind envelope (8-18 Hz irregular gusting, 650-1500 Hz bandpass)
 * attached solely to the player's rear flag.
 */
export function computeFlagFlutter(speedMps: number, timeSec: number): FlagFlutterParams {
  const safeSpeed = Math.max(0, Number.isFinite(speedMps) ? speedMps : 0);
  if (safeSpeed < 5.5) {
    return { active: false, gain: 0, filterHz: 800, rateHz: 8 };
  }

  const speedNorm = Math.min(1, (safeSpeed - 5.5) / 36);
  const rateHz = 8 + speedNorm * 10; // 8 - 18 Hz flutter
  const gustCarrier = 0.55 + 0.45 * Math.sin(timeSec * 3.17 + Math.sin(timeSec * 1.29) * 1.5);
  const snapRaw =
    Math.sin(timeSec * Math.PI * 2 * rateHz) * 0.65 +
    Math.sin(timeSec * Math.PI * 2 * (rateHz * 1.43 + 1.1)) * 0.35;
  // Asymmetric fabric snap envelope (sharp whips, quiet troughs)
  const snapEnv = Math.pow(Math.max(0, (snapRaw + 1) * 0.5), 1.65);

  const filterHz = 650 + speedNorm * 650 + snapEnv * 200; // 650 - 1500 Hz
  const gain = Math.min(0.042, (0.008 + speedNorm * 0.026) * gustCarrier * (0.35 + snapEnv * 0.95));

  return { active: true, gain, filterHz, rateHz };
}

export type AudioWeatherMode = 'clear' | 'sandstorm' | 'blizzard';

export function resolveAudioWeather(zone: AudioZone, stormBlend: number): AudioWeatherMode {
  if (!Number.isFinite(stormBlend) || stormBlend < 0.03) {
    return 'clear';
  }
  return zone === 'mountain_pass' ? 'blizzard' : 'sandstorm';
}

export interface WindWhistleState {
  weather: AudioWeatherMode;
  gustEnv: number;
  // Normal clear high-speed passing air + subtle whistle
  clearAirHz: number;
  clearAirGain: number;
  clearWhistleHz: number;
  clearWhistleQ: number;
  clearWhistleGain: number;
  clearHarmonicGain: number;
  // Desert canyon / valley sandstorm gale + hollow whistle + airborne grit hiss
  sandGaleHz: number;
  sandGaleGain: number;
  sandWhistleHz: number;
  sandWhistleQ: number;
  sandWhistleGain: number;
  sandHarmonicGain: number;
  sandGritHz: number;
  sandGritGain: number;
  // Mountain pass snowstorm / blizzard gale + sharp whistle + sleet micro-ticks
  snowGaleHz: number;
  snowGaleGain: number;
  snowWhistleHz: number;
  snowWhistleQ: number;
  snowWhistleGain: number;
  snowHarmonicGain: number;
  snowSleetHz: number;
  snowSleetGain: number;
}

/**
 * Pure Aeolian wind-whistle + broad rushing-air + storm grit/sleet state computation.
 * Frequency ranges & Q factors are strictly bounded per weather/biome preset:
 * - Mountain Pass Snowstorm/Blizzard: 550-1450 Hz whistle (Q=14), 95-280 Hz gale, sleet micro-ticks
 * - Desert Sandstorm: 300-780 Hz hollow canyon whistle (Q=10), 110-350 Hz gale, 2400-5800 Hz grit
 * - Normal Clear Driving: subtle 420-950 Hz passing whistle (Q=9), 140-520 Hz rushing air
 */
export function computeWindWhistleState(params: {
  zone: AudioZone;
  stormBlend: number;
  speedRatio: number;
  speedMps: number;
  timeSec: number;
}): WindWhistleState {
  const weather = resolveAudioWeather(params.zone, params.stormBlend);
  const storm = Math.max(0, Math.min(1, Number.isFinite(params.stormBlend) ? params.stormBlend : 0));
  const spdRatio = Math.max(0, Math.min(1.4, Number.isFinite(params.speedRatio) ? params.speedRatio : 0));
  const spdMps = Math.max(0, Number.isFinite(params.speedMps) ? params.speedMps : 0);
  const speedNorm = Math.min(1, Math.max(spdRatio, spdMps / 46));
  const t = Number.isFinite(params.timeSec) ? params.timeSec : 0;

  // Organic multi-rate pitch glide (0..1) and natural surging gust envelope (0.28..1.0)
  const glideWave =
    0.5 +
    0.26 * Math.sin(t * 0.61 + Math.sin(t * 0.23) * 1.4) +
    0.16 * Math.sin(t * 1.37 + 0.9) +
    0.08 * Math.sin(t * 2.53 + 2.1);
  const glide = Math.max(0, Math.min(1, glideWave));

  const gustRaw =
    0.5 +
    0.34 * Math.sin(t * 0.43 + Math.sin(t * 0.17) * 1.6) +
    0.16 * Math.cos(t * 1.11 + 0.5);
  const gustEnv = Math.max(0.28, Math.min(1, 0.28 + gustRaw * 0.72));

  // Clear passing air + subtle aerodynamic whistle (scales cleanly above ~8 m/s)
  const clearSpeed = Math.max(0, Math.min(1, (spdMps - 6) / 36));
  const clearWhistleOn = Math.max(0, Math.min(1, (spdMps - 11) / 30));
  const clearAirHz = 140 + (speedNorm * 0.65 + glide * 0.35) * 380; // 140..520 Hz
  const clearAirGain =
    weather === 'clear'
      ? Math.min(0.11, clearSpeed * (0.045 + gustEnv * 0.055))
      : 0;
  const clearWhistleHz = 420 + (clearWhistleOn * 0.45 + glide * 0.55) * 530; // 420..950 Hz
  const clearWhistleGain =
    weather === 'clear' && clearWhistleOn > 0.01
      ? Math.min(0.032, clearWhistleOn * clearWhistleOn * (0.012 + gustEnv * 0.018))
      : 0;
  const clearHarmonicGain = clearWhistleGain * 0.28;

  // Desert / Dragon Valley Sandstorm (gale 110-350 Hz, hollow whistle 300-780 Hz Q=10, grit 2400-5800 Hz)
  const sandActive = weather === 'sandstorm';
  const sandIntensity = sandActive ? storm : 0;
  const sandGaleHz = 110 + (gustEnv * 0.58 + speedNorm * 0.42) * 240; // 110..350 Hz
  const sandGaleGain = sandActive
    ? Math.min(0.24, sandIntensity * (0.075 + gustEnv * 0.09 + speedNorm * 0.065))
    : 0;
  const sandWhistleHz = 300 + (glide * 0.68 + speedNorm * 0.32) * 480; // 300..780 Hz
  const sandWhistleGain = sandActive
    ? Math.min(0.078, sandIntensity * (0.018 + gustEnv * 0.038 + speedNorm * 0.02))
    : 0;
  const sandHarmonicGain = sandWhistleGain * 0.32;
  const gritPelting = Math.min(1, 0.22 + speedNorm * 0.78);
  const sandGritHz = 2400 + (speedNorm * 0.65 + glide * 0.35) * 3400; // 2400..5800 Hz
  const sandGritGain = sandActive
    ? Math.min(0.11, sandIntensity * gritPelting * (0.028 + gustEnv * 0.042 + speedNorm * 0.038))
    : 0;

  // Mountain Pass Snowstorm / Blizzard (strongest whistle 550-1450 Hz Q=14, gale 95-280 Hz, sleet micro-ticks)
  const snowActive = weather === 'blizzard';
  const snowIntensity = snowActive ? storm : 0;
  const snowGaleHz = 95 + (gustEnv * 0.55 + speedNorm * 0.45) * 185; // 95..280 Hz
  const snowGaleGain = snowActive
    ? Math.min(0.26, snowIntensity * (0.085 + gustEnv * 0.105 + speedNorm * 0.065))
    : 0;
  const snowWhistleHz = 550 + (glide * 0.66 + speedNorm * 0.34) * 900; // 550..1450 Hz
  const snowWhistleGain = snowActive
    ? Math.min(0.115, snowIntensity * (0.028 + gustEnv * 0.056 + speedNorm * 0.028))
    : 0;
  const snowHarmonicGain = snowWhistleGain * 0.36;
  const sleetTickEnv = Math.pow(
    Math.max(0, 0.5 + 0.5 * Math.sin(t * (19 + speedNorm * 24) + Math.sin(t * 7.3) * 1.9)),
    2.4
  );
  const snowSleetHz = 3200 + (speedNorm * 0.7 + glide * 0.3) * 2800; // 3200..6000 Hz
  const snowSleetGain = snowActive
    ? Math.min(0.065, snowIntensity * (0.14 + speedNorm * 0.86) * (0.012 + sleetTickEnv * 0.042))
    : 0;

  return {
    weather,
    gustEnv,
    clearAirHz,
    clearAirGain,
    clearWhistleHz,
    clearWhistleQ: 9,
    clearWhistleGain,
    clearHarmonicGain,
    sandGaleHz,
    sandGaleGain,
    sandWhistleHz,
    sandWhistleQ: 10,
    sandWhistleGain,
    sandHarmonicGain,
    sandGritHz,
    sandGritGain,
    snowGaleHz,
    snowGaleGain,
    snowWhistleHz,
    snowWhistleQ: 14,
    snowWhistleGain,
    snowHarmonicGain,
    snowSleetHz,
    snowSleetGain,
  };
}

export interface StormSurfaceState {
  // Attenuation multiplier for clear hard-road tire hum/hiss (1 in clear weather, drops in blizzard)
  hardRoadClearScale: number;
  // Packed-snow tire crunch (Mountain Pass blizzard, 700-1800 Hz modulated at wheel rotation speed)
  snowCrunchHz: number;
  snowCrunchGain: number;
  // Icy tire slip/skid hiss (Mountain Pass blizzard drifting/hard braking, 1800-3600 Hz)
  iceSkidHz: number;
  iceSkidGain: number;
  // Attenuation multiplier for dry-road rubber screech during snowstorm
  hardDriftClearScale: number;
  // Heavier loose-sand tire drag during Sandstorm (120-380 Hz)
  sandDragHz: number;
  sandDragGain: number;
}

export function computeStormSurfaceState(params: {
  zone: AudioZone;
  stormBlend: number;
  speedRatio: number;
  grounded: boolean;
  isSliding: boolean;
  isBraking: boolean;
  slideAmt: number;
  timeSec: number;
}): StormSurfaceState {
  const storm = Math.max(0, Math.min(1, Number.isFinite(params.stormBlend) ? params.stormBlend : 0));
  const speedNorm = Math.max(0, Math.min(1.2, Number.isFinite(params.speedRatio) ? params.speedRatio : 0));
  const t = Number.isFinite(params.timeSec) ? params.timeSec : 0;

  const isMpBlizzard = params.zone === 'mountain_pass' && storm >= 0.03;
  const hardRoadClearScale = isMpBlizzard ? Math.max(0.08, 1 - storm * 0.92) : 1;
  const hardDriftClearScale = isMpBlizzard ? Math.max(0.15, 1 - storm * 0.85) : 1;

  // Packed-snow tire crunch: 700-1800 Hz rhythmic crunch pulsed at wheel rotation cadence
  const wheelCadenceHz = 6 + Math.min(1, speedNorm) * 22;
  const crunchPulse = 0.52 + 0.48 * Math.sin(t * Math.PI * 2 * wheelCadenceHz);
  const snowCrunchHz = 700 + Math.min(1, speedNorm) * 1100; // 700..1800 Hz
  const snowCrunchGain =
    isMpBlizzard && params.grounded
      ? Math.min(0.19, storm * (0.025 + Math.min(1, speedNorm) * 0.135) * crunchPulse)
      : 0;

  // Icy tire slip/skid hiss: 1800-3600 Hz when sliding/drifting or braking hard on snow/ice
  const icyBrake = params.isBraking && speedNorm > 0.12 ? 0.55 : 0;
  const iceSlip = Math.max(params.isSliding ? Math.max(0.45, params.slideAmt) : 0, icyBrake);
  const iceSkidHz = 1800 + Math.min(1, speedNorm * 0.6 + iceSlip * 0.4) * 1800; // 1800..3600 Hz
  const iceSkidGain =
    isMpBlizzard && params.grounded && iceSlip > 0.02
      ? Math.min(0.16, storm * (0.04 + iceSlip * 0.115))
      : 0;

  // Sandstorm loose-sand heavy tire drag (120-380 Hz) on sand surfaces
  const isDesertSandstorm = zoneToSurface(params.zone) === 'sand' && storm >= 0.03;
  const sandDragHz = 120 + Math.min(1, speedNorm) * 260; // 120..380 Hz
  const sandDragGain =
    isDesertSandstorm && params.grounded
      ? Math.min(0.16, storm * (0.024 + Math.min(1, speedNorm) * 0.125))
      : 0;

  return {
    hardRoadClearScale,
    snowCrunchHz,
    snowCrunchGain,
    iceSkidHz,
    iceSkidGain,
    hardDriftClearScale,
    sandDragHz,
    sandDragGain,
  };
}

