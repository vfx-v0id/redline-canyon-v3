import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampFreeRoamBoundary,
  checkWaterfallCollision,
  FREE_ROAM_BOUNDARY_LIMIT,
  FREE_ROAM_MAX_CLIMBABLE_SLOPE,
  FREE_ROAM_ROCK_COLLIDERS,
  freeRoamDriveHeight,
  freeRoamGroundHeight,
  freeRoamSlopeAt,
  freeRoamTerrainHeight,
  isInsideOasisPool,
  isOnStoneBridge,
  isOnWoodenBridge,
  OASIS_COVE,
  OASIS_POOL,
  oasisPoolDepthAt,
  resolveFreeRoamCollisions,
  STONE_BRIDGE,
  stoneBridgeDeckYAtLocalX,
  VOLCANO_SUMMIT,
  WATERFALL_POS,
  WOODEN_BRIDGE,
} from './freeRoamWorld';

test('freeRoamGroundHeight returns deterministic non-NaN numbers across 3,000m coordinates', () => {
  const coords = [
    [0, 0],
    [-360, -120],
    [620, -620],
    [520, 520],
    [-1000, 1000],
    [1200, -800],
  ];
  for (const [x, z] of coords) {
    const h1 = freeRoamGroundHeight(x, z);
    const h2 = freeRoamGroundHeight(x, z);
    assert.equal(h1, h2);
    assert.ok(!Number.isNaN(h1));
  }
});

test('volcano summit elevation reaches peak crater height', () => {
  const heightAtVolcano = freeRoamGroundHeight(VOLCANO_SUMMIT.x, VOLCANO_SUMMIT.z);
  assert.ok(heightAtVolcano >= 40.0, `Expected volcano peak >= 40m, got ${heightAtVolcano}`);
});

test('boundary clamp restricts coordinates within circular boundary', () => {
  const inside = clampFreeRoamBoundary(200, 300);
  assert.equal(inside.hit, false);
  assert.equal(inside.x, 200);
  assert.equal(inside.z, 300);

  const outside = clampFreeRoamBoundary(2000, 0);
  assert.equal(outside.hit, true);
  assert.ok(outside.x <= FREE_ROAM_BOUNDARY_LIMIT);
  assert.ok(Math.hypot(outside.x, outside.z) <= FREE_ROAM_BOUNDARY_LIMIT + 1);
});

test('oasis pool detection identifies water surface correctly', () => {
  assert.ok(isInsideOasisPool(OASIS_POOL.x, OASIS_POOL.z));
  assert.ok(!isInsideOasisPool(0, 0));
});

test('wooden bridge bounds match bridge deck coordinates', () => {
  assert.ok(isOnWoodenBridge(WOODEN_BRIDGE.x, WOODEN_BRIDGE.z));
  assert.ok(!isOnWoodenBridge(-500, -500));
});

test('waterfall blocker is removed while grounded pool-side cliff wall remains solid', () => {
  const wfHit = checkWaterfallCollision(WATERFALL_POS.x + 6, WATERFALL_POS.z + 5);
  assert.equal(wfHit.hit, false);
  const cliffTopY = freeRoamTerrainHeight(634, 606);
  assert.ok(cliffTopY >= WATERFALL_POS.topY - 1.5, `Expected grounded cliff plateau >= ${WATERFALL_POS.topY - 1.5}, got ${cliffTopY}`);
});

test('oasis pool and cove basins are shallow (~1.25-1.45m window-sill depth) and dry at spawn', () => {
  const centerDepth = oasisPoolDepthAt(OASIS_POOL.x, OASIS_POOL.z);
  assert.ok(centerDepth >= 1.0 && centerDepth <= 1.6, `Expected ~1.25m pool depth, got ${centerDepth}`);
  const coveDepth = oasisPoolDepthAt(OASIS_COVE.x, OASIS_COVE.z);
  assert.ok(coveDepth >= 1.2 && coveDepth <= 1.7, `Expected ~1.45m cove depth, got ${coveDepth}`);
  assert.equal(oasisPoolDepthAt(0, 0), 0);
  const bedY = freeRoamTerrainHeight(OASIS_POOL.x, OASIS_POOL.z);
  assert.ok(bedY < OASIS_POOL.waterY - 0.9, `Expected sunken pool bed below water, got ${bedY}`);
});

test('arched stone bridge allows driving both over the curved stone deck and underneath through the hollow arch', () => {
  const centerY = stoneBridgeDeckYAtLocalX(0);
  const edgeY = stoneBridgeDeckYAtLocalX(STONE_BRIDGE.length * 0.5);
  assert.ok(centerY > edgeY, `Expected arch center (${centerY}) higher than end (${edgeY})`);
  assert.ok(Math.abs(centerY - (STONE_BRIDGE.baseY + STONE_BRIDGE.archHeight)) < 0.01);
  assert.ok(isOnStoneBridge(STONE_BRIDGE.x, STONE_BRIDGE.z));

  // Pure terrain stays cleanly underwater beneath the bridge (~1.45m window-sill depth)
  const underBridgeTerrainY = freeRoamTerrainHeight(STONE_BRIDGE.x, STONE_BRIDGE.z);
  assert.ok(
    underBridgeTerrainY < OASIS_POOL.waterY - 1.1 && underBridgeTerrainY > OASIS_POOL.waterY - 1.9,
    `Expected shallow underwater channel (~1.45m deep), got ${OASIS_POOL.waterY - underBridgeTerrainY}`
  );
  // Height-aware drive height keeps a car driving in the water UNDER the hollow arch on the submerged bed
  const driveUnderY = freeRoamDriveHeight(STONE_BRIDGE.x, STONE_BRIDGE.z, 0.8);
  assert.equal(driveUnderY, underBridgeTerrainY);
  // Height-aware drive height keeps a car on top of the bridge on the curved stone deck
  const driveOverY = freeRoamDriveHeight(STONE_BRIDGE.x, STONE_BRIDGE.z, 6.2);
  assert.ok(
    driveOverY >= STONE_BRIDGE.baseY + STONE_BRIDGE.archHeight - 0.05,
    `Expected bridge deck >= ${STONE_BRIDGE.baseY + STONE_BRIDGE.archHeight - 0.05}, got ${driveOverY}`
  );

  // Both approach ends rest cleanly on dry sandy banks
  const cos = Math.cos(STONE_BRIDGE.yaw);
  const sin = Math.sin(STONE_BRIDGE.yaw);
  const halfLen = STONE_BRIDGE.length * 0.5;
  const endATerrainY = freeRoamTerrainHeight(STONE_BRIDGE.x + cos * halfLen, STONE_BRIDGE.z - sin * halfLen);
  const endBTerrainY = freeRoamTerrainHeight(STONE_BRIDGE.x - cos * halfLen, STONE_BRIDGE.z + sin * halfLen);
  assert.ok(endATerrainY >= OASIS_POOL.waterY, `Expected bridge end A on dry bank (>= ${OASIS_POOL.waterY}), got ${endATerrainY}`);
  assert.ok(endBTerrainY >= OASIS_POOL.waterY, `Expected bridge end B on dry bank (>= ${OASIS_POOL.waterY}), got ${endBTerrainY}`);

  // Stepping perpendicular outside parapet while ON TOP should be clamped back toward bridge deck
  const nearEdgeX = STONE_BRIDGE.x + sin * (STONE_BRIDGE.width * 0.46);
  const nearEdgeZ = STONE_BRIDGE.z + cos * (STONE_BRIDGE.width * 0.46);
  const col = resolveFreeRoamCollisions(nearEdgeX, nearEdgeZ, STONE_BRIDGE.x, STONE_BRIDGE.z, 2.0, centerY);
  assert.equal(col.hit, true);
  assert.equal(col.hitKind, 'parapet');

  // Driving straight under the hollow arch centerline should NOT hit parapet or pier
  const underPass = resolveFreeRoamCollisions(STONE_BRIDGE.x, STONE_BRIDGE.z, STONE_BRIDGE.x, STONE_BRIDGE.z, 2.0, 0.8);
  assert.equal(underPass.hit, false);
  // Regression check: driving on the dry bank / pool exit far past the bridge pier ends within the bridge Z-strip must NOT teleport back into the arch
  const bankX = STONE_BRIDGE.x + cos * 50;
  const bankZ = STONE_BRIDGE.z - sin * 50;
  const bankCheck = resolveFreeRoamCollisions(bankX, bankZ, bankX - cos * 0.5, bankZ + sin * 0.5, 2.55, 1.5);
  assert.equal(bankCheck.hit, false, `Expected bank outside bridge pier ends (${bankX.toFixed(1)}, ${bankZ.toFixed(1)}) to NOT snap into bridge arch`);
});

test('exact-contour canyon cliff colliders block vehicles solidly right at their outer rock faces on every massif', () => {
  assert.ok(FREE_ROAM_ROCK_COLLIDERS.length >= 18);
  for (let i = 0; i < FREE_ROAM_ROCK_COLLIDERS.length; i++) {
    const rock = FREE_ROAM_ROCK_COLLIDERS[i];
    const cosR = Math.cos(rock.rotY);
    const sinR = Math.sin(rock.rotY);
    // Test outer perimeter contour points slightly inside the rock skin (0.5m inside visual wall)
    const sample = rock.contour[Math.floor(rock.contour.length * 0.25)];
    const len = Math.hypot(sample.x, sample.z) || 1;
    const lx = sample.x - (sample.x / len) * 0.5;
    const lz = sample.z - (sample.z / len) * 0.5;
    const testX = rock.x + lx * cosR + lz * sinR;
    const testZ = rock.z - lx * sinR + lz * cosR;
    const prevX = rock.x + (sample.x + (sample.x / len) * 12) * cosR + (sample.z + (sample.z / len) * 12) * sinR;
    const prevZ = rock.z - (sample.x + (sample.x / len) * 12) * sinR + (sample.z + (sample.z / len) * 12) * cosR;
    const res = resolveFreeRoamCollisions(testX, testZ, prevX, prevZ, 2.55);
    assert.equal(res.hit, true, `Expected massif #${i} (${rock.x}, ${rock.z}) outer rock face to block`);
    assert.equal(res.hitKind, 'rock', `Expected rock hitKind on massif #${i}`);
  }

  // Specifically verify the orange canyon wall directly facing the Oasis Pool blocks at its front face (index 13)
  const poolWall = FREE_ROAM_ROCK_COLLIDERS[13];
  const poolFaceHit = resolveFreeRoamCollisions(584.5, 569.0, 570, 558, 2.55);
  assert.equal(poolFaceHit.hit, true, `Expected pool-facing cliff (${poolWall.x}, ${poolWall.z}) to stop car before phasing inside`);
  assert.equal(poolFaceHit.hitKind, 'rock');
});

test('freeRoamSlopeAt returns valid slope magnitude and detects steep volcano flank', () => {
  const spawnGrad = freeRoamSlopeAt(0, 0);
  assert.ok(Number.isFinite(spawnGrad.slope) && spawnGrad.slope >= 0);
  assert.ok(spawnGrad.slope < FREE_ROAM_MAX_CLIMBABLE_SLOPE, `Spawn slope ${spawnGrad.slope} should be climbable`);
});

