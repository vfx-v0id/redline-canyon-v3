import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CINEMA_FRAME_INTERVAL_MS,
  CINEMA_PRESETS,
  applyMutualExclusivity,
  blendCinemaGrade,
  createCinemaPacerState,
  getCinemaPreset,
  resetCinemaPacer,
  resolveCinemaPresetIdForMode,
  stepCinemaPacer,
} from './cinema.ts';

test('cinema presets match exact requested shutter, grading, and exposure values', () => {
  const madMax = CINEMA_PRESETS['mad-max'];
  assert.equal(madMax.blurNormal, 0.15);
  assert.equal(madMax.blurNitro, 0.4);
  assert.equal(madMax.contrast, 1.15);
  assert.equal(madMax.saturation, 1.25);
  assert.equal(madMax.vignette, 1.25);
  assert.equal(madMax.use24Fps, true);
  assert.deepEqual(madMax.day.highlights, { r: 1.08, g: 0.96, b: 0.82 });
  assert.deepEqual(madMax.day.shadows, { r: 0.9, g: 0.96, b: 1.06 });
  assert.equal(madMax.day.exposure, 1.18);
  assert.deepEqual(madMax.night.shadows, { r: 0.75, g: 0.88, b: 1.18 });
  assert.deepEqual(madMax.night.highlights, { r: 0.85, g: 0.95, b: 1.15 });
  assert.equal(madMax.night.exposure, 1.25);
  assert.equal(madMax.protectWarmNightEmissives, true);

  const dune = CINEMA_PRESETS.dune;
  assert.equal(dune.blurNormal, 0.24);
  assert.equal(dune.blurNitro, 0.5);
  assert.equal(dune.contrast, 1.1);
  assert.equal(dune.saturation, 0.82);
  assert.equal(dune.vignette, 1.15);
  assert.equal(dune.day.exposure, 1.22);
  assert.equal(dune.night.exposure, 1.2);

  const br = CINEMA_PRESETS['blade-runner'];
  assert.equal(br.blurNormal, 0.22);
  assert.equal(br.blurNitro, 0.46);
  assert.equal(br.contrast, 1.2);
  assert.equal(br.saturation, 1.18);
  assert.equal(br.vignette, 1.35);
  assert.equal(br.day.exposure, 1.15);
  assert.equal(br.night.exposure, 1.28);

  const mid = blendCinemaGrade(madMax, 0.5);
  assert.ok(Math.abs(mid.exposure - 1.215) < 1e-6);

  const glacial24 = getCinemaPreset('glacial-imax-24', true);
  assert.equal(glacial24.use24Fps, true);
  assert.equal(glacial24.isMountainPass, true);
  assert.ok(glacial24.godRayStrength > 0.5);

  const glacialUnlocked = getCinemaPreset('glacial-imax-unlocked', true);
  assert.equal(glacialUnlocked.use24Fps, false);
  assert.deepEqual(glacialUnlocked.day, glacial24.day);

  const golden24 = getCinemaPreset('golden-summit-24', true);
  assert.equal(golden24.use24Fps, true);
  assert.ok(golden24.godRayColor.r > golden24.godRayColor.b);

  const goldenUnlocked = getCinemaPreset('golden-summit-unlocked', true);
  assert.equal(goldenUnlocked.use24Fps, false);
  assert.deepEqual(goldenUnlocked.day, golden24.day);

  assert.equal(resolveCinemaPresetIdForMode('mad-max', true), 'glacial-imax-24');
  assert.equal(resolveCinemaPresetIdForMode('golden-summit-unlocked', false), 'mad-max');
});

test('stepCinemaPacer maintains exact 24.00 FPS cadence with remainder carry-over', () => {
  const pacer = createCinemaPacerState();
  const renders: number[] = [];

  // Simulate 120Hz rAF ticks (~8.3333ms) over 2 seconds
  const tickMs = 1000 / 120;
  for (let i = 0; i <= 240; i++) {
    const now = i * tickMs;
    const res = stepCinemaPacer(pacer, now, CINEMA_FRAME_INTERVAL_MS);
    if (res.shouldRender) renders.push(now);
  }

  // Over 2.0s starting at t=0, we expect ~49 rendered frames (0ms + 48 intervals)
  assert.equal(renders.length, 49);
  for (let i = 1; i < renders.length; i++) {
    const gap = renders[i] - renders[i - 1];
    assert.ok(
      Math.abs(gap - CINEMA_FRAME_INTERVAL_MS) < 0.01,
      `Expected ~41.67ms spacing, got ${gap.toFixed(4)}ms at index ${i}`
    );
  }

  resetCinemaPacer(pacer);
  assert.equal(pacer.lastTickMs, null);
  assert.equal(pacer.accumulatorMs, 0);
});

test('stepCinemaPacer tolerance window prevents jitter double-waits on 60Hz displays', () => {
  const pacer = createCinemaPacerState();
  assert.equal(stepCinemaPacer(pacer, 0).shouldRender, true);
  assert.equal(stepCinemaPacer(pacer, 16.67).shouldRender, false);
  assert.equal(stepCinemaPacer(pacer, 33.33).shouldRender, false);
  // Arrives at 41.0ms (0.67ms early, inside 1.25ms tolerance window): should render cleanly
  assert.equal(stepCinemaPacer(pacer, 41.0).shouldRender, true);
  assert.ok(pacer.accumulatorMs < 0);
  // Next tick at 41.0 + 41.67 = 82.67ms stays strictly locked
  assert.equal(stepCinemaPacer(pacer, 58.0).shouldRender, false);
  assert.equal(stepCinemaPacer(pacer, 74.67).shouldRender, false);
  assert.equal(stepCinemaPacer(pacer, 83.0).shouldRender, true);
});

test('applyMutualExclusivity keeps cinema and manual tone mapping mutually exclusive while allowing both OFF', () => {
  type Flags = { useCinemaPreset: boolean; toneMappingEnabled: boolean };
  const bothOff: Flags = { useCinemaPreset: false, toneMappingEnabled: false };
  const cinemaOn = applyMutualExclusivity<Flags>(bothOff, { useCinemaPreset: true });
  assert.equal(cinemaOn.useCinemaPreset, true);
  assert.equal(cinemaOn.toneMappingEnabled, false);

  const switchedToTone = applyMutualExclusivity<Flags>(
    { useCinemaPreset: true, toneMappingEnabled: false },
    { toneMappingEnabled: true }
  );
  assert.equal(switchedToTone.toneMappingEnabled, true);
  assert.equal(switchedToTone.useCinemaPreset, false);

  const turnedOff = applyMutualExclusivity<Flags>(
    { useCinemaPreset: false, toneMappingEnabled: true },
    { toneMappingEnabled: false }
  );
  assert.equal(turnedOff.toneMappingEnabled, false);
  assert.equal(turnedOff.useCinemaPreset, undefined);
});
