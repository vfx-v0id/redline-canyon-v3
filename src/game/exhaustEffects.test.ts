import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyExhaustStunt,
  createBackfireState,
  stepBackfire,
} from './exhaustEffects.ts';

function makeDeterministicRand(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test('classifyExhaustStunt maps W+S to burnout, W+Space to rev, and blocks airborne', () => {
  assert.equal(classifyExhaustStunt({ up: false, down: false, handbrake: false }, false), 'none');
  assert.equal(classifyExhaustStunt({ up: true, down: false, handbrake: false }, false), 'none');
  assert.equal(classifyExhaustStunt({ up: true, down: true, handbrake: false }, false), 'burnout');
  assert.equal(classifyExhaustStunt({ up: true, down: false, handbrake: true }, false), 'rev');
  assert.equal(classifyExhaustStunt({ up: true, down: true, handbrake: true }, false), 'rev');
  assert.equal(classifyExhaustStunt({ up: true, down: true, handbrake: false }, true), 'none');
  assert.equal(classifyExhaustStunt({ up: true, down: false, handbrake: true }, true), 'none');
});

test('engine rev fires exhaust flames much more often than burnout', () => {
  const dt = 0.016;
  const totalSteps = Math.floor(10 / dt);

  const revState = createBackfireState();
  const revRand = makeDeterministicRand(1337);
  let revFires = 0;
  for (let i = 0; i < totalSteps; i++) {
    const res = stepBackfire(revState, 'rev', dt, revRand);
    if (res.fired) revFires++;
  }

  const burnoutState = createBackfireState();
  const burnoutRand = makeDeterministicRand(1337);
  let burnoutFires = 0;
  for (let i = 0; i < totalSteps; i++) {
    const res = stepBackfire(burnoutState, 'burnout', dt, burnoutRand);
    if (res.fired) burnoutFires++;
  }

  assert.ok(burnoutFires > 0, `expected occasional burnout flames, got ${burnoutFires}`);
  assert.ok(
    revFires >= burnoutFires * 3,
    `expected rev flames (${revFires}) to fire at least 3x more often than burnout flames (${burnoutFires})`
  );
});

test('stepBackfire resets cleanly when stunt input is released', () => {
  const state = createBackfireState();
  const rand = makeDeterministicRand(7);
  let firedAtLeastOnce = false;
  for (let i = 0; i < 40; i++) {
    if (stepBackfire(state, 'rev', 0.016, rand).fired) firedAtLeastOnce = true;
  }
  assert.equal(firedAtLeastOnce, true);

  const reset = stepBackfire(state, 'none', 0.016, rand);
  assert.equal(reset.mode, 'none');
  assert.equal(reset.fired, false);
  assert.equal(reset.intensity, 0);
  assert.equal(reset.revNormalized, 0);
});
