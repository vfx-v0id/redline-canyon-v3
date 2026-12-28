import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ENGINE_PRESETS,
  computeAirborneRevState,
  computeEngineFrequency,
  computeFlagFlutter,
  computeOrganicEngineMod,
  computeProximityAudio,
  computeThrottleFilterFreq,
  isHeavyVehicle,
  makeSoftClipCurve,
  resolveAudioZone,
  zoneToGuardrailMaterial,
  zoneToSurface,
} from './audioProfile';

test('resolveAudioZone strictly isolates all four biomes and maps surfaces/guardrails accurately', () => {
  assert.equal(resolveAudioZone({ mode: 'mountain-pass', volcanicBlend: 1, oasisBlend: 1 }), 'mountain_pass');
  assert.equal(resolveAudioZone({ mode: 'normal', volcanicBlend: 0.72, oasisBlend: 0 }), 'dragon_valley');
  assert.equal(resolveAudioZone({ mode: 'normal', volcanicBlend: 0.1, oasisBlend: 0.65 }), 'desert_village');
  assert.equal(resolveAudioZone({ mode: 'normal', volcanicBlend: 0.2, oasisBlend: 0.1 }), 'desert_canyon');

  assert.equal(zoneToSurface('desert_canyon'), 'sand');
  assert.equal(zoneToSurface('desert_village'), 'sand');
  assert.equal(zoneToSurface('dragon_valley'), 'hard_road');
  assert.equal(zoneToSurface('mountain_pass'), 'hard_road');

  assert.equal(zoneToGuardrailMaterial('desert_canyon'), 'wood');
  assert.equal(zoneToGuardrailMaterial('dragon_valley'), 'wood');
  assert.equal(zoneToGuardrailMaterial('desert_village'), 'wood');
  assert.equal(zoneToGuardrailMaterial('mountain_pass'), 'steel');
});

test('vehicle engine presets match requested continuous frequency ranges and heavy classification', () => {
  assert.equal(ENGINE_PRESETS.buggy.minFreq, 45);
  assert.equal(ENGINE_PRESETS.buggy.maxFreq, 190);
  assert.equal(ENGINE_PRESETS['trophy-truck'].minFreq, 38);
  assert.equal(ENGINE_PRESETS['trophy-truck'].maxFreq, 175);
  assert.equal(ENGINE_PRESETS['expedition-van'].minFreq, 32);
  assert.equal(ENGINE_PRESETS['expedition-van'].maxFreq, 135);
  assert.equal(ENGINE_PRESETS['desert-bike'].minFreq, 75);
  assert.equal(ENGINE_PRESETS['desert-bike'].maxFreq, 290);
  assert.equal(ENGINE_PRESETS['desert-bike'].lfoRateScale, 0.5);

  assert.equal(isHeavyVehicle('trophy-truck'), true);
  assert.equal(isHeavyVehicle('expedition-van'), true);
  assert.equal(isHeavyVehicle('buggy'), false);
  assert.equal(isHeavyVehicle('desert-bike'), false);

  // Smooth continuous climb with no gear-shift drops
  let prev = computeEngineFrequency(ENGINE_PRESETS.buggy, 0, false);
  for (let i = 1; i <= 10; i++) {
    const f = computeEngineFrequency(ENGINE_PRESETS.buggy, i * 0.1, false);
    assert.ok(f >= prev, `Expected monotonic RPM rise at step ${i}: ${f} < ${prev}`);
    prev = f;
  }

  // Throttle opens lowpass filter; coasting/braking closes it
  const accelHz = computeThrottleFilterFreq(ENGINE_PRESETS['trophy-truck'], 0.6, 1.0, false, false);
  const coastHz = computeThrottleFilterFreq(ENGINE_PRESETS['trophy-truck'], 0.6, 0.0, false, true);
  assert.ok(accelHz > coastHz * 2);
});

test('computeProximityAudio applies inverse distance attenuation, stereo pan, and Doppler shift', () => {
  const near = computeProximityAudio(5, 4, 15, 45);
  const far = computeProximityAudio(5, 30, 15, 45);
  const out = computeProximityAudio(5, 46, 15, 45);

  assert.ok(near.gain > far.gain);
  assert.ok(Math.abs(near.gain - 1 / (1 + 4 * 0.12)) < 1e-6);
  assert.equal(out.gain, 0);
  assert.ok(near.pan > 0);
  assert.ok(computeProximityAudio(-5, 4, 0, 45).pan < 0);
  assert.ok(computeProximityAudio(0, 8, 20, 45).dopplerRatio > 1);
  assert.ok(computeProximityAudio(0, 8, -20, 45).dopplerRatio < 1);
});

test('makeSoftClipCurve generates symmetric bounded saturation curve', () => {
  const curve = makeSoftClipCurve(3.0, 257);
  assert.ok(Math.abs(curve[128]) < 1e-6);
  assert.ok(Math.abs(curve[0] + 1) < 1e-6);
  assert.ok(Math.abs(curve[256] - 1) < 1e-6);
  assert.ok(Math.abs(curve[64] + curve[192]) < 1e-6);
});

test('organic engine modulation breathes within +/-2.5% pitch and +/-15% gain bounds', () => {
  let minP = Infinity;
  let maxP = -Infinity;
  let minG = Infinity;
  let maxG = -Infinity;
  for (let i = 0; i < 200; i++) {
    const m = computeOrganicEngineMod(i * 0.07, 0.85, 0);
    assert.ok(m.pitchMul >= 0.975 && m.pitchMul <= 1.025);
    assert.ok(m.gainMul >= 0.85 && m.gainMul <= 1.15);
    minP = Math.min(minP, m.pitchMul);
    maxP = Math.max(maxP, m.pitchMul);
    minG = Math.min(minG, m.gainMul);
    maxG = Math.max(maxG, m.gainMul);
  }
  assert.ok(maxP - minP > 0.02, 'Engine pitch should visibly fluctuate instead of staying flat');
  assert.ok(maxG - minG > 0.12, 'Engine gain should visibly breathe instead of staying flat');
});

test('airborne rev state surges pitch +25%..+35% and engages 15 Hz rev-limiter stutter', () => {
  const ground = computeAirborneRevState(0, 1.0);
  assert.equal(ground.pitchBoostMul, 1);
  assert.equal(ground.limiterGainMul, 1);

  let sawCut = false;
  let sawPeak = false;
  for (let i = 0; i < 60; i++) {
    const t = i * 0.005;
    const air = computeAirborneRevState(1.0, t);
    assert.ok(air.pitchBoostMul >= 1.25 && air.pitchBoostMul <= 1.35);
    if (air.limiterGainMul < 0.6) sawCut = true;
    if (air.limiterGainMul > 1.0) sawPeak = true;
  }
  assert.ok(sawCut && sawPeak, 'Expected 15 Hz rev-limiter fuel-cut stutter while airborne');
});

test('flag flutter stays silent when parked and subtly flutters at 8-18 Hz / 650-1500 Hz at speed', () => {
  const idle = computeFlagFlutter(2.0, 1.0);
  assert.equal(idle.active, false);
  assert.equal(idle.gain, 0);

  const fast = computeFlagFlutter(36.0, 1.23);
  assert.equal(fast.active, true);
  assert.ok(fast.rateHz >= 8 && fast.rateHz <= 18);
  assert.ok(fast.filterHz >= 650 && fast.filterHz <= 1500);
  assert.ok(fast.gain >= 0 && fast.gain <= 0.042);
});

test('makeAsymmetricSoftClipCurve introduces bounded even-harmonic asymmetry', async () => {
  const { makeAsymmetricSoftClipCurve } = await import('./audioProfile');
  const curve = makeAsymmetricSoftClipCurve(3.4, 0.28, 257);
  for (let i = 0; i < curve.length; i++) {
    assert.ok(curve[i] >= -1 && curve[i] <= 1);
  }
  // Asymmetric curve must differ at symmetric positive/negative sample offsets
  assert.ok(Math.abs(curve[64] + curve[192]) > 0.05);
});

test('resolveAudioWeather and computeWindWhistleState isolate snowstorm, sandstorm, and clear presets', async () => {
  const { resolveAudioWeather, computeWindWhistleState } = await import('./audioProfile');

  assert.equal(resolveAudioWeather('mountain_pass', 0), 'clear');
  assert.equal(resolveAudioWeather('mountain_pass', 0.8), 'blizzard');
  assert.equal(resolveAudioWeather('desert_canyon', 0.8), 'sandstorm');
  assert.equal(resolveAudioWeather('dragon_valley', 0.5), 'sandstorm');

  // Snowstorm / Blizzard: strongest 550-1450 Hz whistle (Q=14), 95-280 Hz gale, sleet micro-ticks, zero sandstorm/clear
  const bliz = computeWindWhistleState({
    zone: 'mountain_pass',
    stormBlend: 1,
    speedRatio: 0.9,
    speedMps: 36,
    timeSec: 2.35,
  });
  assert.equal(bliz.weather, 'blizzard');
  assert.equal(bliz.snowWhistleQ, 14);
  assert.ok(bliz.snowWhistleHz >= 550 && bliz.snowWhistleHz <= 1450);
  assert.ok(bliz.snowGaleHz >= 95 && bliz.snowGaleHz <= 280);
  assert.ok(bliz.snowWhistleGain > 0 && bliz.snowGaleGain > 0 && bliz.snowSleetGain > 0);
  assert.equal(bliz.sandGaleGain, 0);
  assert.equal(bliz.sandWhistleGain, 0);
  assert.equal(bliz.clearAirGain, 0);
  assert.equal(bliz.clearWhistleGain, 0);

  // Sandstorm: 300-780 Hz hollow canyon whistle (Q=10), 110-350 Hz gale, 2400-5800 Hz grit hiss, zero blizzard
  const sand = computeWindWhistleState({
    zone: 'desert_canyon',
    stormBlend: 1,
    speedRatio: 0.85,
    speedMps: 38,
    timeSec: 1.8,
  });
  assert.equal(sand.weather, 'sandstorm');
  assert.equal(sand.sandWhistleQ, 10);
  assert.ok(sand.sandWhistleHz >= 300 && sand.sandWhistleHz <= 780);
  assert.ok(sand.sandGaleHz >= 110 && sand.sandGaleHz <= 350);
  assert.ok(sand.sandGritHz >= 2400 && sand.sandGritHz <= 5800);
  assert.ok(sand.sandWhistleGain > 0 && sand.sandGaleGain > 0 && sand.sandGritGain > 0);
  assert.equal(sand.snowGaleGain, 0);
  assert.equal(sand.snowWhistleGain, 0);
  assert.equal(sand.clearAirGain, 0);

  // Clear high-speed driving: subtle 420-950 Hz whistle (Q=9) + 140-520 Hz rushing air, zero storm channels
  const clearFast = computeWindWhistleState({
    zone: 'desert_canyon',
    stormBlend: 0,
    speedRatio: 0.9,
    speedMps: 42,
    timeSec: 3.1,
  });
  assert.equal(clearFast.weather, 'clear');
  assert.equal(clearFast.clearWhistleQ, 9);
  assert.ok(clearFast.clearWhistleHz >= 420 && clearFast.clearWhistleHz <= 950);
  assert.ok(clearFast.clearAirHz >= 140 && clearFast.clearAirHz <= 520);
  assert.ok(clearFast.clearAirGain > 0 && clearFast.clearWhistleGain > 0);
  assert.equal(clearFast.sandGaleGain, 0);
  assert.equal(clearFast.snowGaleGain, 0);
  assert.ok(bliz.snowWhistleGain > clearFast.clearWhistleGain);

  // Parked clear vehicle should produce zero passing whistle
  const clearParked = computeWindWhistleState({
    zone: 'mountain_pass',
    stormBlend: 0,
    speedRatio: 0,
    speedMps: 0,
    timeSec: 1.0,
  });
  assert.equal(clearParked.clearAirGain, 0);
  assert.equal(clearParked.clearWhistleGain, 0);
});

test('computeStormSurfaceState produces snow crunch, icy skid, and loose-sand drag in matching biomes only', async () => {
  const { computeStormSurfaceState } = await import('./audioProfile');

  const mpBliz = computeStormSurfaceState({
    zone: 'mountain_pass',
    stormBlend: 1,
    speedRatio: 0.75,
    grounded: true,
    isSliding: true,
    isBraking: false,
    slideAmt: 0.8,
    timeSec: 0.5,
  });
  assert.ok(mpBliz.hardRoadClearScale < 0.2);
  assert.ok(mpBliz.snowCrunchHz >= 700 && mpBliz.snowCrunchHz <= 1800);
  assert.ok(mpBliz.snowCrunchGain > 0);
  assert.ok(mpBliz.iceSkidHz >= 1800 && mpBliz.iceSkidHz <= 3600);
  assert.ok(mpBliz.iceSkidGain > 0);
  assert.equal(mpBliz.sandDragGain, 0);

  const desertStorm = computeStormSurfaceState({
    zone: 'desert_canyon',
    stormBlend: 1,
    speedRatio: 0.8,
    grounded: true,
    isSliding: false,
    isBraking: false,
    slideAmt: 0,
    timeSec: 0.5,
  });
  assert.equal(desertStorm.hardRoadClearScale, 1);
  assert.equal(desertStorm.snowCrunchGain, 0);
  assert.equal(desertStorm.iceSkidGain, 0);
  assert.ok(desertStorm.sandDragHz >= 120 && desertStorm.sandDragHz <= 380);
  assert.ok(desertStorm.sandDragGain > 0);
});

