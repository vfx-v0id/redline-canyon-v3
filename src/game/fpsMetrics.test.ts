import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeOnePercentLowFps,
  createFpsTrackerState,
  formatPrimaryFpsLabel,
  recordRenderedFrameMetrics,
  resetFpsTrackerState,
  stepFpsReportWindow,
} from './fpsMetrics.ts';

test('uncapped workMs EMA computes true engine FPS independent of 180Hz VSync cadence', () => {
  const state = createFpsTrackerState(1000);
  // Simulate 180 Hz display interval (5.55ms between rAFs) where actual CPU+GPU work takes ~2.5ms (400 FPS)
  let now = 1000;
  let lastSnapshot = null;
  for (let i = 0; i < 60; i++) {
    now += 1000 / 180;
    recordRenderedFrameMetrics(state, 2.5, 118);
    const snap = stepFpsReportWindow(state, now, 250);
    if (snap) lastSnapshot = snap;
  }

  assert.ok(lastSnapshot !== null);
  assert.equal(lastSnapshot.trueFps, 400);
  assert.equal(lastSnapshot.displayFps, 180);
  assert.equal(lastSnapshot.isVSyncCapped, true);
  assert.equal(lastSnapshot.workMs.toFixed(1), '2.5');
  assert.equal(lastSnapshot.drawCalls, 118);
  assert.equal(formatPrimaryFpsLabel(lastSnapshot), '400 FPS (180Hz VSync)');
});

test('EMA smoothing (alpha=0.08) damps single-frame spikes while 1% Low exposes worst frame over last 120 frames', () => {
  const state = createFpsTrackerState(0);
  for (let i = 0; i < 40; i++) {
    recordRenderedFrameMetrics(state, 4.0, 95);
  }
  // Micro-stutter spike of 25ms (40 FPS)
  recordRenderedFrameMetrics(state, 25.0, 95);

  const snap = stepFpsReportWindow(state, 250, 250);
  assert.ok(snap !== null);
  // Smoothed workMs: 4.0 * 0.92 + 25.0 * 0.08 = 5.68ms -> 176 FPS (not wild jump to 40 FPS)
  assert.equal(snap.workMs.toFixed(2), '5.68');
  assert.equal(snap.trueFps, 176);
  // Worst frame in last 120 frames is 25ms -> 40 FPS 1% low
  assert.equal(snap.onePercentLowFps, 40);

  // Push 120 clean 4.0ms frames so the old 25ms stutter rolls out of the 120-frame window
  for (let i = 0; i < 120; i++) {
    recordRenderedFrameMetrics(state, 4.0, 95);
  }
  assert.equal(computeOnePercentLowFps(state), 250);

  resetFpsTrackerState(state, 500);
  assert.equal(state.workSampleCount, 0);
  assert.equal(state.hasWorkSample, false);
});

test('uncapped or GPU-bound frame rate matches true FPS without VSync suffix', () => {
  const state = createFpsTrackerState(0);
  let now = 0;
  let lastSnapshot = null;
  for (let i = 0; i < 30; i++) {
    now += 1000 / 60;
    recordRenderedFrameMetrics(state, 16.7, 74);
    const snap = stepFpsReportWindow(state, now, 250);
    if (snap) lastSnapshot = snap;
  }
  assert.ok(lastSnapshot !== null);
  assert.equal(lastSnapshot.trueFps, 60);
  assert.equal(lastSnapshot.displayFps, 60);
  assert.equal(lastSnapshot.isVSyncCapped, false);
  assert.equal(formatPrimaryFpsLabel(lastSnapshot), '60 FPS');
});
