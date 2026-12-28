import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeBarrelRollAngle,
  computeBarrelRollFlightDuration,
  computeRollPivotOffset,
  evaluateRampInteraction,
} from './rampPhysics';

const BASE_RAMP = {
  rampZ: -100,
  rampOffsetX: 0,
  rampHalfWidth: 2.55,
  rampHalfLength: 3.9,
  rampHeight: 2.35,
  vehicleHalfWidth: 1.15,
};

test('evaluateRampInteraction classifies centered, edge-left, edge-right, and miss correctly', () => {
  const center = evaluateRampInteraction({
    ...BASE_RAMP,
    playerZ: -100.5,
    playerOffsetX: 0.2,
  });
  assert.equal(center.kind, 'center');
  assert.equal(center.rollDir, 0);
  assert.equal(center.shouldLaunch, true);

  // Car shifted left of ramp center: right wheels on ramp, left wheels on road -> rollDir +1 (CCW)
  const edgeLeft = evaluateRampInteraction({
    ...BASE_RAMP,
    playerZ: -99.8,
    playerOffsetX: -2.4,
  });
  assert.equal(edgeLeft.kind, 'edge-left');
  assert.equal(edgeLeft.rollDir, 1);
  assert.equal(edgeLeft.shouldLaunch, true);

  // Car shifted right of ramp center: left wheels on ramp, right wheels on road -> rollDir -1 (CW)
  const edgeRight = evaluateRampInteraction({
    ...BASE_RAMP,
    playerZ: -99.8,
    playerOffsetX: 2.4,
  });
  assert.equal(edgeRight.kind, 'edge-right');
  assert.equal(edgeRight.rollDir, -1);
  assert.equal(edgeRight.shouldLaunch, true);

  // Far past the edge: completely clear of ramp
  const miss = evaluateRampInteraction({
    ...BASE_RAMP,
    playerZ: -100,
    playerOffsetX: 3.9,
  });
  assert.equal(miss.kind, 'none');
  assert.equal(miss.rollDir, 0);
  assert.equal(miss.shouldLaunch, false);

  // Pre-launch approach on lower half of edge: detected with rollDir, shouldLaunch false
  const approach = evaluateRampInteraction({
    ...BASE_RAMP,
    playerZ: -97.5,
    playerOffsetX: 2.2,
  });
  assert.equal(approach.kind, 'edge-right');
  assert.equal(approach.rollDir, -1);
  assert.equal(approach.shouldLaunch, false);
  assert.ok(approach.deckOffsetY > 0);
});

test('evaluateRampInteraction gives bikes a normal jump on off-angle ramp edge hits without barrel roll', () => {
  const bikeEdgeLeft = evaluateRampInteraction({
    ...BASE_RAMP,
    vehicleHalfWidth: 0.54,
    playerZ: -100.5,
    playerOffsetX: -2.4,
    allowBarrelRoll: false,
  });
  assert.equal(bikeEdgeLeft.kind, 'center');
  assert.equal(bikeEdgeLeft.rollDir, 0);
  assert.equal(bikeEdgeLeft.shouldLaunch, true);

  const bikeEdgeRight = evaluateRampInteraction({
    ...BASE_RAMP,
    vehicleHalfWidth: 0.54,
    playerZ: -98.0,
    playerOffsetX: 2.75,
    allowBarrelRoll: false,
  });
  assert.equal(bikeEdgeRight.kind, 'center');
  assert.equal(bikeEdgeRight.rollDir, 0);
  assert.equal(bikeEdgeRight.shouldLaunch, false);
  assert.ok(bikeEdgeRight.deckOffsetY > 0);
});

test('computeBarrelRollAngle starts continuously, flips upside-down at apex, and lands at +/-2*PI', () => {
  const start = 0.32;
  assert.ok(Math.abs(computeBarrelRollAngle(start, 1, 0) - start) < 1e-9);
  assert.ok(Math.abs(computeBarrelRollAngle(start, 1, 1) - Math.PI * 2) < 1e-9);
  assert.ok(Math.abs(computeBarrelRollAngle(-start, -1, 1) + Math.PI * 2) < 1e-9);

  const mid = computeBarrelRollAngle(0, 1, 0.5);
  assert.ok(Math.abs(mid - Math.PI) < 1e-6);

  const midNeg = computeBarrelRollAngle(0, -1, 0.5);
  assert.ok(Math.abs(midNeg + Math.PI) < 1e-6);
});

test('computeRollPivotOffset keeps roof above playerY when inverted and lands with zero shift', () => {
  const pivotY = 0.95;
  const inverted = computeRollPivotOffset({
    angle: Math.PI,
    pivotY,
    rollDir: 1,
    halfWidth: 1.15,
    isPreLaunch: false,
    airBlend: 1,
  });
  assert.ok(Math.abs(inverted.shiftX) < 1e-6);
  assert.ok(Math.abs(inverted.shiftY - pivotY * 2) < 1e-6);

  const landed = computeRollPivotOffset({
    angle: Math.PI * 2,
    pivotY,
    rollDir: 1,
    halfWidth: 1.15,
    isPreLaunch: false,
    airBlend: 1,
  });
  assert.ok(Math.abs(landed.shiftX) < 1e-6);
  assert.ok(Math.abs(landed.shiftY) < 1e-6);

  // Pre-launch planted wheel test: low left wheel (-1.15, 0) stays at y = 0 under Rz(+0.4)
  const angle = 0.4;
  const pre = computeRollPivotOffset({
    angle,
    pivotY,
    rollDir: 1,
    halfWidth: 1.15,
    isPreLaunch: true,
  });
  const lowWheelX = -1.15;
  const rotatedLowWheelY = lowWheelX * Math.sin(angle) + pre.shiftY;
  assert.ok(Math.abs(rotatedLowWheelY) < 1e-6);
});

test('computeBarrelRollFlightDuration scales sensibly with launch velocity and height', () => {
  const slow = computeBarrelRollFlightDuration(16, 1.0, 32);
  const fast = computeBarrelRollFlightDuration(22, 1.5, 32);
  assert.ok(slow >= 0.58 && slow < 1.5);
  assert.ok(fast > slow);
});
