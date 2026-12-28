import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROAD_HALF_WIDTH,
  getOasisWaterfallAt,
  groundHeightAt,
  isOasisBuildingOnCliff,
  minFootprintGroundY,
  oasisBlendAt,
  roadHeightAt,
  trackCenterX,
} from './world';

test('oasis waterfall cliff zones exclude all nearby building rows on cliff side', () => {
  for (const wfDist of [3860, 4320]) {
    const centerZ = -wfDist;
    const wf = getOasisWaterfallAt(centerZ);
    assert.equal(wf.active, true, `Expected active waterfall at z=${centerZ}`);

    const rowOffsets = [
      { edgeOffset: 8, hx: 5.4, hz: 5.6 },
      { edgeOffset: 24, hx: 5.6, hz: 5.6 },
      { edgeOffset: 44, hx: 7.0, hz: 8.2 },
    ];

    for (let dz = -wf.halfLen; dz <= wf.halfLen; dz += 4) {
      const bz = centerZ + dz;
      const cx = trackCenterX(bz);
      for (const row of rowOffsets) {
        const bx = cx + wf.cliffSide * (ROAD_HALF_WIDTH + row.edgeOffset);
        assert.equal(
          isOasisBuildingOnCliff(bx, bz, wf.cliffSide, row.hx, row.hz),
          true,
          `Expected building at z=${bz}, edge=${row.edgeOffset} on cliff side to be removed`
        );
      }
    }
  }
});

test('non-cliff oasis plaza buildings are kept and grounded', () => {
  for (const dist of [3620, 4080, 4480]) {
    const bz = -dist;
    assert.ok(oasisBlendAt(bz) > 0.9, `Expected full oasis blend at z=${bz}`);
    assert.equal(getOasisWaterfallAt(bz).active, false);

    const cx = trackCenterX(bz);
    for (const side of [-1, 1]) {
      const bx = cx + side * (ROAD_HALF_WIDTH + 10);
      assert.equal(isOasisBuildingOnCliff(bx, bz, side, 5.4, 5.6), false);
      const minY = minFootprintGroundY(bx, bz, 5.4, 5.6);
      assert.ok(minY >= roadHeightAt(bz) - 0.6, `Expected grounded base at z=${bz}`);
    }
  }
});

test('no allowed oasis building footprint dips below road level across full biome', () => {
  const rows = [
    { edgeOffset: 8, hx: 5.4, hz: 5.6 },
    { edgeOffset: 22, hx: 5.6, hz: 5.6 },
    { edgeOffset: 40, hx: 7.0, hz: 8.2 },
  ];

  for (let dist = 3500; dist <= 4700; dist += 6) {
    const bz = -dist;
    const cx = trackCenterX(bz);
    for (const side of [-1, 1]) {
      for (const row of rows) {
        const bx = cx + side * (ROAD_HALF_WIDTH + row.edgeOffset);
        if (isOasisBuildingOnCliff(bx, bz, side, row.hx, row.hz)) continue;

        const corners: Array<[number, number]> = [
          [bx, bz],
          [bx - row.hx, bz - row.hz],
          [bx + row.hx, bz - row.hz],
          [bx - row.hx, bz + row.hz],
          [bx + row.hx, bz + row.hz],
        ];
        for (const [px, pz] of corners) {
          const gy = groundHeightAt(px, pz);
          const ry = roadHeightAt(pz);
          assert.ok(
            gy >= ry - 0.6,
            `Building corner (${px.toFixed(1)}, ${pz.toFixed(1)}) sits at ${gy.toFixed(2)} below road ${ry.toFixed(2)}`
          );
        }
      }
    }
  }
});
