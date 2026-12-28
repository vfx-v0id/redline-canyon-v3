import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { computeSunScreenProjection } from './hybridRt.ts';

test('computeSunScreenProjection projects ahead light cleanly inside [0,1] UV with high visibility', () => {
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 1100);
  camera.position.set(0, 4, 10);
  camera.lookAt(0, 12, -100);
  camera.updateMatrixWorld();

  const sunDir = new THREE.Vector3(14, 58, -84).normalize();
  const res = computeSunScreenProjection({
    lightWorldDir: sunDir,
    cameraPosition: camera.position,
    cameraMatrixWorldInverse: camera.matrixWorldInverse,
    cameraProjectionMatrix: camera.projectionMatrix,
    nightBlend: 0,
    volcanicBlend: 0,
    stormBlend: 0,
  });

  assert.ok(res.uvX > 0.25 && res.uvX < 0.85);
  assert.ok(res.uvY > 0.5 && res.uvY < 1.1);
  assert.ok(res.visibility > 0.7);
  assert.ok(res.rayR > res.rayB); // warm day desert light
});

test('computeSunScreenProjection hides rays when light is behind camera', () => {
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 1100);
  camera.position.set(0, 4, 10);
  camera.lookAt(0, 4, -50);
  camera.updateMatrixWorld();

  const behindDir = new THREE.Vector3(0, 10, 100).normalize();
  const res = computeSunScreenProjection({
    lightWorldDir: behindDir,
    cameraPosition: camera.position,
    cameraMatrixWorldInverse: camera.matrixWorldInverse,
    cameraProjectionMatrix: camera.projectionMatrix,
    nightBlend: 0,
    volcanicBlend: 0,
    stormBlend: 0,
  });

  assert.equal(res.visibility, 0);
});

test('computeSunScreenProjection shifts tint to cool moonlight at night and warm ember in volcano', () => {
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 1100);
  camera.position.set(0, 4, 10);
  camera.lookAt(0, 12, -100);
  camera.updateMatrixWorld();

  const sunDir = new THREE.Vector3(14, 58, -84).normalize();
  const nightRes = computeSunScreenProjection({
    lightWorldDir: sunDir,
    cameraPosition: camera.position,
    cameraMatrixWorldInverse: camera.matrixWorldInverse,
    cameraProjectionMatrix: camera.projectionMatrix,
    nightBlend: 1,
    volcanicBlend: 0,
    stormBlend: 0,
  });
  assert.ok(nightRes.rayB > nightRes.rayR);

  const volcanicNightRes = computeSunScreenProjection({
    lightWorldDir: sunDir,
    cameraPosition: camera.position,
    cameraMatrixWorldInverse: camera.matrixWorldInverse,
    cameraProjectionMatrix: camera.projectionMatrix,
    nightBlend: 1,
    volcanicBlend: 1,
    stormBlend: 0,
  });
  assert.ok(volcanicNightRes.rayR > nightRes.rayR);

  const stormDayRes = computeSunScreenProjection({
    lightWorldDir: sunDir,
    cameraPosition: camera.position,
    cameraMatrixWorldInverse: camera.matrixWorldInverse,
    cameraProjectionMatrix: camera.projectionMatrix,
    nightBlend: 0,
    volcanicBlend: 0,
    stormBlend: 1,
  });
  const clearDayRes = computeSunScreenProjection({
    lightWorldDir: sunDir,
    cameraPosition: camera.position,
    cameraMatrixWorldInverse: camera.matrixWorldInverse,
    cameraProjectionMatrix: camera.projectionMatrix,
    nightBlend: 0,
    volcanicBlend: 0,
    stormBlend: 0,
  });
  assert.ok(stormDayRes.visibility < clearDayRes.visibility);
});
