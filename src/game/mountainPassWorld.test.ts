import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MOUNTAIN_PASS_GUARDRAIL_OFFSET,
  MOUNTAIN_PASS_LAKE_Y,
  MOUNTAIN_PASS_ROAD_HALF_WIDTH,
  buildMountainPassCurbGeo,
  buildMountainPassGuardrailBeamGeo,
  buildMountainPassLakeWaterGeo,
  buildMountainPassRoadGeo,
  buildMountainPassTerrainGeo,
  buildMountainPassTunnelBoreGeo,
  buildMountainPassTunnelOverburdenGeo,
  buildMountainPassTunnelPortalGeo,
  mountainPassBankAt,
  mountainPassCenterX,
  mountainPassCrossSection,
  mountainPassGroundHeight,
  mountainPassRoadY,
  mountainPassSlopeX,
  mountainPassTunnelAt,
  mountainPassTunnelCeilingAt,
  mountainPassWaterYAt,
  perlin2D,
  perlinFbm2D,
  poissonDiskSample2D,
  resolveMountainPassChunkLod,
  resolveMountainPassCollisions,
  ridgedPerlin2D,
} from './mountainPassWorld';

test('Perlin noise generators are deterministic and finite', () => {
  const a1 = perlin2D(12.34, -56.78, 101);
  const a2 = perlin2D(12.34, -56.78, 101);
  assert.equal(a1, a2);
  assert.ok(Math.abs(a1) <= 1.5);

  const fbm = perlinFbm2D(-3.5, 8.2, 4, 211);
  assert.ok(Number.isFinite(fbm));
  assert.ok(Math.abs(fbm) <= 1.5);

  const ridged = ridgedPerlin2D(1.25, -4.75, 4, 313);
  assert.ok(ridged >= 0 && ridged <= 1.05);
});

test('spline road passes through origin and stays safely above lake surface', () => {
  assert.ok(Math.abs(mountainPassCenterX(0)) < 1e-6);
  for (let z = 0; z >= -3200; z -= 45) {
    const roadY = mountainPassRoadY(z);
    const bank = mountainPassBankAt(z);
    assert.ok(roadY > MOUNTAIN_PASS_LAKE_Y + 3.0);
    assert.ok(Math.abs(bank) <= 0.075);
    assert.ok(Number.isFinite(mountainPassSlopeX(z)));
  }
});

test('terrain cross-section forms road, Perlin mountain ridge on inner left, and submerged lakebed on outer right', () => {
  const z = -260;
  const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
  const onRoadY = mountainPassGroundHeight(cs.centerX, z);
  assert.ok(Math.abs(onRoadY - cs.roadY) < 1e-3);

  // Inner mountain shoulder is gently elevated & driveable
  const shoulderX = cs.centerX - (MOUNTAIN_PASS_ROAD_HALF_WIDTH + 3.2) * cs.sec;
  const shoulderY = mountainPassGroundHeight(shoulderX, z);
  assert.ok(shoulderY > cs.roadY);
  assert.ok(shoulderY < cs.roadY + 3.5);

  // Deep inner mountain ridge climbs to towering 120m-260m+ alpine peaks
  const midSlopeX = cs.centerX - 150 * cs.sec;
  const midSlopeY = mountainPassGroundHeight(midSlopeX, z);
  assert.ok(midSlopeY > cs.roadY + 75, `expected mid slope > roadY + 75, got ${midSlopeY}`);

  let maxInnerPeak = -Infinity;
  for (let probeZ = -120; probeZ >= -1200; probeZ -= 90) {
    const pcs = mountainPassCrossSection(mountainPassCenterX(probeZ), probeZ);
    const highWallY = mountainPassGroundHeight(pcs.centerX - 380 * pcs.sec, probeZ);
    maxInnerPeak = Math.max(maxInnerPeak, highWallY);
  }
  assert.ok(maxInnerPeak > 140, `expected towering alpine inner ridge > 140m, got ${maxInnerPeak}`);

  // Outer coastal embankment drops beneath lake surface
  const lakeX = cs.centerX + 35 * cs.sec;
  const lakeBedY = mountainPassGroundHeight(lakeX, z);
  assert.ok(lakeBedY < MOUNTAIN_PASS_LAKE_Y);
});

test('metallic guardrail collision prevents falling off the cliff into the lake', () => {
  const z = -420;
  const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
  const prevX = cs.centerX + 2.0 * cs.sec;
  const pastRailX = cs.centerX + (MOUNTAIN_PASS_GUARDRAIL_OFFSET + 3.5) * cs.sec;

  const col = resolveMountainPassCollisions(pastRailX, z, prevX, z, 2.15);
  assert.equal(col.hit, true);
  assert.equal(col.hitKind, 'guardrail');

  const resolvedCs = mountainPassCrossSection(col.x, col.z);
  assert.ok(resolvedCs.perpDist <= MOUNTAIN_PASS_GUARDRAIL_OFFSET);
});

test('Poisson-Disk sampling guarantees deterministic non-overlapping spacing', () => {
  const minDist = 10.0;
  const ptsA = poissonDiskSample2D(1337, 100, 80, minDist, 64);
  const ptsB = poissonDiskSample2D(1337, 100, 80, minDist, 64);
  assert.ok(ptsA.length > 10);
  assert.deepEqual(ptsA, ptsB);

  for (let i = 0; i < ptsA.length; i++) {
    for (let j = i + 1; j < ptsA.length; j++) {
      const d = Math.hypot(ptsA[i].x - ptsA[j].x, ptsA[i].y - ptsA[j].y);
      assert.ok(d >= minDist - 1e-6);
    }
  }
});

test('3-tier LOD classifier selects high, medium, and horizon tiers by chunk distance', () => {
  assert.equal(resolveMountainPassChunkLod(0), 0);
  assert.equal(resolveMountainPassChunkLod(-2), 0);
  assert.equal(resolveMountainPassChunkLod(3), 1);
  assert.equal(resolveMountainPassChunkLod(-5), 1);
  assert.equal(resolveMountainPassChunkLod(6), 2);
  assert.equal(resolveMountainPassChunkLod(10), 2);
});

test('chunk geometries have CCW upward (+Y) normals, valid UVs, tall far-shore peaks, and computed bounding spheres', () => {
  const zStart = 0;
  const zEnd = -80;

  const roadGeo = buildMountainPassRoadGeo(zStart, zEnd, 12);
  const curbGeo = buildMountainPassCurbGeo(zStart, zEnd, 12);
  const railGeo = buildMountainPassGuardrailBeamGeo(zStart, zEnd, 12);
  const terrainGeo = buildMountainPassTerrainGeo(zStart, zEnd, 12, 20, 8);
  const waterGeo = buildMountainPassLakeWaterGeo(zStart, zEnd, 10);

  let maxFarShoreY = -Infinity;
  const posAttr = terrainGeo.getAttribute('position');
  for (let i = 0; i < posAttr.count; i++) {
    if (posAttr.getX(i) > 350) {
      maxFarShoreY = Math.max(maxFarShoreY, posAttr.getY(i));
    }
  }
  assert.ok(maxFarShoreY > 110, `expected far-shore alpine ridge > 110m, got ${maxFarShoreY}`);

  for (const geo of [roadGeo, curbGeo, railGeo, terrainGeo, waterGeo]) {
    assert.ok(geo.boundingSphere && geo.boundingSphere.radius > 10, 'boundingSphere must be computed');
    const uv = geo.getAttribute('uv');
    assert.ok(uv && uv.count > 0, 'uv attribute must exist for normal mapping');
    let maxUvSpan = 0;
    for (let i = 0; i < uv.count; i++) {
      maxUvSpan = Math.max(maxUvSpan, Math.abs(uv.getX(i)), Math.abs(uv.getY(i)));
    }
    assert.ok(maxUvSpan > 0.1, 'uv coordinates must be non-degenerate');
  }

  for (const geo of [roadGeo, curbGeo, terrainGeo, waterGeo]) {
    const normals = geo.getAttribute('normal');
    assert.ok(normals && normals.count > 0);
    for (let i = 0; i < normals.count; i++) {
      const ny = normals.getY(i);
      assert.ok(ny > 0, `expected upward +Y normal, got ${ny}`);
    }
  }

  roadGeo.dispose();
  curbGeo.dispose();
  railGeo.dispose();
  terrainGeo.dispose();
  waterGeo.dispose();
});

test('continuous uphill climb grade rises steadily while valley water tracks cleanly below', () => {
  const y0 = mountainPassRoadY(0);
  const y500 = mountainPassRoadY(-500);
  const y1500 = mountainPassRoadY(-1500);
  const y2500 = mountainPassRoadY(-2500);

  assert.ok(y500 > y0 + 30, `expected climb at -500m, got ${y500} vs ${y0}`);
  assert.ok(y1500 > y500 + 70, `expected steady climb at -1500m, got ${y1500} vs ${y500}`);
  assert.ok(y2500 > y1500 + 70, `expected steady climb at -2500m, got ${y2500} vs ${y1500}`);
  assert.ok(mountainPassWaterYAt(-2500) < y2500 - 25);
});

test('500m rock-cut mountain tunnel registers bounds, ceiling clearance, walls, and meshes', () => {
  const outside = mountainPassTunnelAt(-400);
  assert.equal(outside.inTunnel, false);

  const inside = mountainPassTunnelAt(-1100);
  assert.equal(inside.inTunnel, true);
  assert.equal(inside.zStart - inside.zEnd, 500);

  const cx = mountainPassCenterX(-1100);
  const ceilY = mountainPassTunnelCeilingAt(cx, -1100);
  assert.ok(ceilY !== null && ceilY > mountainPassRoadY(-1100) + 6.0);

  const cs = mountainPassCrossSection(cx, -1100);
  const hitInner = resolveMountainPassCollisions(
    cs.centerX - (MOUNTAIN_PASS_ROAD_HALF_WIDTH + 1.5) * cs.sec,
    -1100,
    cs.centerX,
    -1098,
    0.9
  );
  assert.equal(hitInner.hit, true);
  assert.equal(hitInner.hitKind, 'tunnel-wall');

  const boreGeo = buildMountainPassTunnelBoreGeo(-880, -960, 12);
  const roofGeo = buildMountainPassTunnelOverburdenGeo(-880, -960, 8);
  const portalGeo = buildMountainPassTunnelPortalGeo(-880, true);
  assert.ok(boreGeo.getAttribute('position').count > 20);
  assert.ok(roofGeo.getAttribute('position').count > 20);
  assert.ok(portalGeo.getAttribute('position').count > 20);
  boreGeo.dispose();
  roofGeo.dispose();
  portalGeo.dispose();
});


