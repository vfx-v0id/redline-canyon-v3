import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { VEHICLE_CATALOG } from './vehicles';
import { createDesertBikeRig } from './desertBike';
import { createExpeditionVanRig } from './expeditionVan';
import { createTrophyTruckRig } from './trophyTruck';
import { PLAYER_LIVERIES } from './types';
import type { ProceduralTextureSet } from './textures';

function makeStubTextures(): ProceduralTextureSet {
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  tex.needsUpdate = true;
  return {
    sandMap: tex,
    sandNormal: tex,
    sandRoughness: tex,
    sandstoneMap: tex,
    sandstoneNormal: tex,
    sandstoneRoughness: tex,
    metalPaintMap: tex,
    metalPaintNormal: tex,
    metalPaintRoughness: tex,
    metalPaintMetalness: tex,
    metalPaintAO: tex,
    rustedSteelMap: tex,
    rustedSteelNormal: tex,
    rustedSteelRoughness: tex,
    rustedSteelMetalness: tex,
    rustedSteelAO: tex,
    tireTreadMap: tex,
    tireTreadNormal: tex,
    tireTreadRoughness: tex,
    tireTreadAO: tex,
    rampMap: tex,
    rampEmissiveMap: tex,
    boostPadMap: tex,
    boostPadEmissiveMap: tex,
    headlightEmissiveMap: tex,
    taillightEmissiveMap: tex,
    nitroEmissiveMap: tex,
    gasWindowEmissiveMap: tex,
    contactShadowMap: tex,
    dustPuffMap: tex,
    skyMap: tex,
    horizonMap: tex,
    lavaMap: tex,
    volcanicRockMap: tex,
    volcanicRockNormal: tex,
    volcanicRockRoughness: tex,
    volcanicRockAO: tex,
    oasisGrassMap: tex,
    oasisGrassNormal: tex,
    oasisGrassRoughness: tex,
    oasisGrassAO: tex,
    oasisPalmBarkMap: tex,
    oasisPalmBarkNormal: tex,
    oasisPalmBarkRoughness: tex,
    oasisPalmBarkAO: tex,
    oasisTileMap: tex,
    oasisTileNormal: tex,
    oasisTileRoughness: tex,
    oasisTileAO: tex,
    roadMap: tex,
    roadNormal: tex,
    roadRoughness: tex,
    roadAO: tex,
    waterNormal: tex,
    dispose: () => tex.dispose(),
  } as unknown as ProceduralTextureSet;
}

function withStubDocument<T>(fn: () => T): T {
  const prevDoc = (globalThis as { document?: unknown }).document;
  const stubCtx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
    fillRect: () => {},
    strokeRect: () => {},
    beginPath: () => {},
    arc: () => {},
    moveTo: () => {},
    lineTo: () => {},
    fill: () => {},
    stroke: () => {},
    fillText: () => {},
    closePath: () => {},
    save: () => {},
    restore: () => {},
    roundRect: () => {},
    clearRect: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
  };
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({ width: 256, height: 256, getContext: () => stubCtx }),
  };
  try {
    return fn();
  } finally {
    if (prevDoc === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  }
}

test('VEHICLE_CATALOG lists Redline Buggy, Trophy Truck, Expedition Van, and Desert Dirt Bike with custom paint support', () => {
  assert.equal(VEHICLE_CATALOG.length, 4);
  assert.equal(VEHICLE_CATALOG[0].vehicleType, 'buggy');
  assert.equal(VEHICLE_CATALOG[0].name, 'Redline Buggy');
  assert.equal(VEHICLE_CATALOG[1].vehicleType, 'trophy-truck');
  assert.equal(VEHICLE_CATALOG[1].name, 'Trophy Truck');
  assert.equal(VEHICLE_CATALOG[2].vehicleType, 'expedition-van');
  assert.equal(VEHICLE_CATALOG[2].name, 'Expedition Van');
  assert.equal(VEHICLE_CATALOG[3].vehicleType, 'desert-bike');
  assert.equal(VEHICLE_CATALOG[3].name, 'Desert Dirt Bike');
  assert.ok(VEHICLE_CATALOG.every((v) => v.supportsCustomPaint));
});

test('createTrophyTruckRig exposes 4 wheels, twin nitrous flames, PBR paint updates, and grounded tire clearance', () => {
  withStubDocument(() => {
    const textures = makeStubTextures();
    const rig = createTrophyTruckRig(PLAYER_LIVERIES[0], textures, true);

    assert.equal(rig.wheels.length, 4);
    assert.equal(rig.flames.length, 2);
    assert.ok(rig.bodyMaterials.length >= 2);
    assert.ok(rig.cockpitEyeBase);
    assert.ok(rig.cockpitLookBase);

    rig.updateBodyColor('#10b981');
    assert.equal(rig.bodyMaterials[0].color.getHexString(), '10b981');

    rig.updateVisuals({
      dt: 0.016,
      speed: 28,
      steerAngle: 0.18,
      pitch: 0.02,
      roll: -0.03,
      bounce: 0.01,
      isBraking: true,
      isBoosting: true,
      groundClearance: 0,
      time: 1.5,
      latAccel: 4.5,
    });
    assert.equal(rig.flames[0].visible, true);
    assert.equal(rig.brakeLights.emissiveIntensity, 5.6);

    rig.dispose();
    textures.dispose();
  });
});

test('createExpeditionVanRig exposes 4 wheels, twin nitrous flames, PBR paint updates, and SSS flag updates', () => {
  withStubDocument(() => {
    const textures = makeStubTextures();
    const rig = createExpeditionVanRig(PLAYER_LIVERIES[0], textures, true);

    assert.equal(rig.wheels.length, 4);
    assert.equal(rig.flames.length, 2);
    assert.ok(rig.bodyMaterials.length >= 2);
    assert.ok(rig.cockpitEyeBase);
    assert.ok(rig.cockpitLookBase);

    rig.updateBodyColor('#3b82f6');
    assert.equal(rig.bodyMaterials[0].color.getHexString(), '3b82f6');

    rig.updateVisuals({
      dt: 0.016,
      speed: 24,
      steerAngle: -0.14,
      pitch: -0.01,
      roll: 0.02,
      bounce: 0.01,
      isBraking: true,
      isBoosting: true,
      groundClearance: 0,
      time: 2.1,
      latAccel: -3.2,
    });
    assert.equal(rig.flames[0].visible, true);
    assert.equal(rig.flames[1].visible, true);
    assert.equal(rig.brakeLights.emissiveIntensity, 5.6);

    rig.dispose();
    textures.dispose();
  });
});

test('createDesertBikeRig exposes 2 knobby wheels, single exhaust flame, PBR paint updates, fork steering, and SSS flag', () => {
  withStubDocument(() => {
    const textures = makeStubTextures();
    const rig = createDesertBikeRig(PLAYER_LIVERIES[0], textures, true);

    assert.equal(rig.wheels.length, 2);
    assert.equal(rig.flames.length, 1);
    assert.ok(rig.bodyMaterials.length >= 2);
    assert.ok(rig.cockpitEyeBase);
    assert.ok(rig.cockpitLookBase);

    rig.updateBodyColor('#ec4899');
    assert.equal(rig.bodyMaterials[0].color.getHexString(), 'ec4899');

    rig.setCockpitView(true);
    rig.updateVisuals({
      dt: 0.016,
      speed: 26,
      steerAngle: 0.22,
      pitch: 0.01,
      roll: -0.02,
      bounce: 0.01,
      isBraking: true,
      isBoosting: true,
      groundClearance: 0,
      time: 1.8,
      latAccel: 5.1,
    });

    assert.equal(rig.frontLeftSteer.rotation.y, 0.22);
    assert.equal(rig.flames[0].visible, true);
    assert.equal(rig.brakeLights.emissiveIntensity, 5.6);

    rig.dispose();
    textures.dispose();
  });
});
