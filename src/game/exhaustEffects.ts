export type ExhaustStuntMode = 'none' | 'burnout' | 'rev';

export interface StuntKeyInput {
  up: boolean;
  down: boolean;
  handbrake: boolean;
}

export interface BackfireState {
  mode: ExhaustStuntMode;
  cooldown: number;
  burstRemaining: number;
  burstDuration: number;
  burstIntensity: number;
  revPhase: number;
}

export interface BackfireStepResult {
  mode: ExhaustStuntMode;
  fired: boolean;
  intensity: number;
  revNormalized: number;
}

export function createBackfireState(): BackfireState {
  return {
    mode: 'none',
    cooldown: 0,
    burstRemaining: 0,
    burstDuration: 0.12,
    burstIntensity: 0,
    revPhase: 0,
  };
}

export function resetBackfireState(state: BackfireState): void {
  state.mode = 'none';
  state.cooldown = 0;
  state.burstRemaining = 0;
  state.burstDuration = 0.12;
  state.burstIntensity = 0;
  state.revPhase = 0;
}

/**
 * Classifies player stunt input:
 * - W + Space (on ground): Engine rev with frequent exhaust fire shots
 * - W + S (on ground): Burnout with heavy rear tire smoke and occasional exhaust flames
 */
export function classifyExhaustStunt(
  keys: StuntKeyInput,
  isAirborne: boolean
): ExhaustStuntMode {
  if (isAirborne) return 'none';
  if (keys.up && keys.handbrake) return 'rev';
  if (keys.up && keys.down) return 'burnout';
  return 'none';
}

export function stepBackfire(
  state: BackfireState,
  mode: ExhaustStuntMode,
  dt: number,
  rand: () => number = Math.random
): BackfireStepResult {
  const safeDt = Math.max(0, Math.min(0.1, dt));

  if (mode === 'none') {
    if (state.mode !== 'none' || state.burstRemaining > 0) {
      resetBackfireState(state);
    }
    return { mode: 'none', fired: false, intensity: 0, revNormalized: 0 };
  }

  // Initialize cadence when entering a mode or switching between burnout and rev
  if (state.mode !== mode) {
    state.mode = mode;
    state.burstRemaining = 0;
    state.burstIntensity = 0;
    state.cooldown =
      mode === 'rev'
        ? 0.08 + rand() * 0.07 // Fast initial pop when revving
        : 0.55 + rand() * 0.40; // Occasional flame during burnout
  }

  state.revPhase += safeDt * (mode === 'rev' ? 11.5 : 7.0);
  const revWave = 0.5 + 0.5 * Math.sin(state.revPhase) * 0.72 + 0.5 * Math.sin(state.revPhase * 2.3) * 0.28;
  const revNormalized =
    mode === 'rev'
      ? Math.min(1, 0.78 + revWave * 0.22)
      : Math.min(0.95, 0.68 + revWave * 0.22);

  let fired = false;
  state.cooldown -= safeDt;
  if (state.cooldown <= 0) {
    fired = true;
    if (mode === 'rev') {
      // Frequent sharp fire shots (~3-6 pops per second)
      state.burstDuration = 0.095 + rand() * 0.065;
      state.burstRemaining = state.burstDuration;
      state.burstIntensity = 0.95 + rand() * 0.35;
      state.cooldown = 0.16 + rand() * 0.18;
    } else {
      // Burnout flames happen much less often (~0.6-1.0 pops per second)
      state.burstDuration = 0.11 + rand() * 0.075;
      state.burstRemaining = state.burstDuration;
      state.burstIntensity = 0.72 + rand() * 0.28;
      state.cooldown = 0.95 + rand() * 0.80;
    }
  }

  let intensity = 0;
  if (state.burstRemaining > 0) {
    const t = state.burstRemaining / Math.max(0.001, state.burstDuration);
    // Punchy ignition envelope: quick bright flash tapering out smoothly
    intensity = state.burstIntensity * Math.pow(Math.max(0, t), 0.55);
    state.burstRemaining = Math.max(0, state.burstRemaining - safeDt);
  }

  return {
    mode,
    fired,
    intensity,
    revNormalized,
  };
}
