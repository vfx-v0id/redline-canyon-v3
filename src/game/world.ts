import * as THREE from 'three';
import { batchStaticMeshes } from './batcher';
import { fbm2D, ridgedFbm2D } from './noise';
import type { ProceduralTextureSet } from './textures';
import {
  applyBedCaustics,
  applyFresnelRim,
  applyMicroDetailPbr,
  applySubsurfaceScattering,
  applyWaterSurface,
  createAnimatedFireMaterial,
} from './sss';
import { AssetRegistry } from '../assets/AssetRegistry';

export const ROAD_HALF_WIDTH = 22.0; // Wide Fury Road corridor = 44 units
export const CHUNK_LENGTH = 64;
export const CHUNK_COUNT = 10;

// Repeating 560m highway scenic cycle (Gas Station clearing -> Turn + Bottomless Cliff -> Water Wash -> Canyons)
const CYCLE_LEN = 560;
const CYCLE_PHASE_FREQ = (Math.PI * 2) / CYCLE_LEN;

// Macro biome cycle: 2000m sandy canyon + 1500m volcanic caldera + 1200m desert oasis city + 128m straight wooden bridge = 4828m loop
const VOLCANO_START = 2000;
const VOLCANO_LEN = 1500;
const OASIS_START = VOLCANO_START + VOLCANO_LEN; // 3500m
const OASIS_LEN = 1200;
const BRIDGE_START = OASIS_START + OASIS_LEN; // 4700m
const BRIDGE_LEN = 128; // Straight wooden bridge (2 chunks) returning to desert canyons
export const BIOME_CYCLE_LEN = BRIDGE_START + BRIDGE_LEN; // 4828m

export interface BridgeInfo {
  weight: number; // 0..1 smooth blend into straight flat bridge alignment
  isDeck: boolean; // true across the 128m wooden deck span
  centerZ: number;
  deckY: number;
  straightX: number;
}

export interface OasisWaterfallInfo {
  active: boolean;
  weight: number; // 0..1 bluff & cliff plateau weight
  streamWeight: number; // 0..1 water sheet crossing on top of the road
  centerZ: number;
  elevSide: number; // side with high oasis terrace & waterfall pouring onto track
  cliffSide: number; // opposite side with cliff chasm inside the village
  halfLen: number;
}

const OASIS_WF_OFFSETS = [360, 820];
const OASIS_WF_HALF_LEN = 48;
const OASIS_PUDDLE_DEPTH = 0.22;
const OASIS_PUDDLE_LEN_Z = 28.0;

/**
 * Deterministic volcanic biome blend (0 = desert/oasis, 1 = black asphalt volcanic caldera).
 * Runs from 2000m to 3500m inside each macro loop.
 */
export function volcanicBlendAt(z: number): number {
  const dist = -z;
  if (dist < VOLCANO_START - 80) return 0;
  const pos = dist % BIOME_CYCLE_LEN;
  if (pos < VOLCANO_START - 80 || pos > OASIS_START + 20) return 0;
  const fadeIn = smoothstep(VOLCANO_START - 80, VOLCANO_START + 24, pos);
  const fadeOut = 1 - smoothstep(OASIS_START - 84, OASIS_START + 16, pos);
  return fadeIn * fadeOut;
}

/**
 * Deterministic desert city & oasis biome blend (0 = canyon/volcano/bridge, 1 = Minecraft-style desert oasis city).
 * Runs from 3500m to 4700m inside each macro loop, fading cleanly into the straight wooden bridge at 4700m.
 */
export function oasisBlendAt(z: number): number {
  const dist = -z;
  if (dist < OASIS_START - 80) return 0;
  const pos = dist % BIOME_CYCLE_LEN;
  if (pos < OASIS_START - 80 || pos > BRIDGE_START + 8) return 0;
  const fadeIn = smoothstep(OASIS_START - 80, OASIS_START + 24, pos);
  const fadeOut = 1 - smoothstep(BRIDGE_START - 56, BRIDGE_START - 4, pos);
  return fadeIn * fadeOut;
}

/**
 * Straight wooden bridge spanning a canyon gap right after the Oasis City ends (4700m..4828m).
 */
export function bridgeInfoAt(z: number): BridgeInfo {
  const dist = -z;
  const halfDeck = BRIDGE_LEN * 0.5;
  const ramp = 56;
  const bridgeMidOffset = BRIDGE_START + halfDeck;
  if (dist < BRIDGE_START - ramp) {
    return { weight: 0, isDeck: false, centerZ: -bridgeMidOffset, deckY: 0, straightX: 0 };
  }
  const nearestCycle = Math.max(0, Math.round((dist - bridgeMidOffset) / BIOME_CYCLE_LEN));
  const centerDist = nearestCycle * BIOME_CYCLE_LEN + bridgeMidOffset;
  const d = Math.abs(dist - centerDist);
  if (d >= halfDeck + ramp) {
    return { weight: 0, isDeck: false, centerZ: -centerDist, deckY: 0, straightX: 0 };
  }
  const centerZ = -centerDist;
  const weight = d <= halfDeck ? 1 : 1 - smoothstep(halfDeck, halfDeck + ramp, d);
  return {
    weight,
    isDeck: d <= halfDeck,
    centerZ,
    deckY: baseHillsAt(centerZ),
    straightX: rawTrackCenterX(centerZ),
  };
}

/**
 * Elevated oasis -> cascading waterfall -> shallow wet track crossing -> cliff drop waterfall inside the city.
 */
export function getOasisWaterfallAt(z: number): OasisWaterfallInfo {
  const dist = -z;
  if (dist < OASIS_START + 100) {
    return { active: false, weight: 0, streamWeight: 0, centerZ: 0, elevSide: -1, cliffSide: 1, halfLen: OASIS_WF_HALF_LEN };
  }
  const cycleIdx = Math.floor(dist / BIOME_CYCLE_LEN);
  const pos = dist - cycleIdx * BIOME_CYCLE_LEN;
  if (pos < OASIS_START + 80 || pos > BRIDGE_START - 60) {
    return { active: false, weight: 0, streamWeight: 0, centerZ: 0, elevSide: -1, cliffSide: 1, halfLen: OASIS_WF_HALF_LEN };
  }
  for (let i = 0; i < OASIS_WF_OFFSETS.length; i++) {
    const wfPos = OASIS_START + OASIS_WF_OFFSETS[i];
    const d = Math.abs(pos - wfPos);
    if (d < OASIS_WF_HALF_LEN) {
      const centerZ = -(cycleIdx * BIOME_CYCLE_LEN + wfPos);
      const elevSide = (i + cycleIdx) % 2 === 0 ? -1 : 1;
      const weight = 1 - smoothstep(OASIS_WF_HALF_LEN * 0.56, OASIS_WF_HALF_LEN, d);
      const streamWeight = d < 18 ? 1 - smoothstep(10, 18, d) : 0;
      return {
        active: true,
        weight,
        streamWeight,
        centerZ,
        elevSide,
        cliffSide: -elevSide,
        halfLen: OASIS_WF_HALF_LEN,
      };
    }
  }
  return { active: false, weight: 0, streamWeight: 0, centerZ: 0, elevSide: -1, cliffSide: 1, halfLen: OASIS_WF_HALF_LEN };
}

/**
 * Lowest terrain elevation across a rectangular building footprint.
 */
export function minFootprintGroundY(
  bx: number,
  bz: number,
  halfExtentX: number,
  halfExtentZ: number
): number {
  const ys = [
    groundHeightAt(bx, bz),
    groundHeightAt(bx - halfExtentX, bz - halfExtentZ),
    groundHeightAt(bx + halfExtentX, bz - halfExtentZ),
    groundHeightAt(bx - halfExtentX, bz + halfExtentZ),
    groundHeightAt(bx + halfExtentX, bz + halfExtentZ),
  ];
  return Math.min(...ys);
}

/**
 * Returns true if any part of a desert-city building footprint overlaps a cliff chasm,
 * roadside drop-off, or bridge gorge so buildings never float over steep terrain.
 */
export function isOasisBuildingOnCliff(
  bx: number,
  bz: number,
  side: number,
  halfExtentX: number,
  halfExtentZ: number
): boolean {
  const padZ = 4.0;
  const sampleZs = [bz - halfExtentZ - padZ, bz, bz + halfExtentZ + padZ];
  for (const sz of sampleZs) {
    const wf = getOasisWaterfallAt(sz);
    if (wf.active && side === wf.cliffSide && Math.abs(sz - wf.centerZ) < wf.halfLen + 2.0) {
      return true;
    }
    const zones = getRoadsideZones(sz);
    if (zones.cliffWeight > 0.02 && side === zones.cliffSide) {
      return true;
    }
    if (bridgeInfoAt(sz).weight > 0.02) {
      return true;
    }
  }

  const corners: Array<[number, number]> = [
    [bx, bz],
    [bx - halfExtentX, bz - halfExtentZ],
    [bx + halfExtentX, bz - halfExtentZ],
    [bx - halfExtentX, bz + halfExtentZ],
    [bx + halfExtentX, bz + halfExtentZ],
  ];
  for (const [px, pz] of corners) {
    if (groundHeightAt(px, pz) < roadHeightAt(pz) - 0.6) {
      return true;
    }
  }
  return false;
}

/**
 * Computes the outermost road edge X offset on `side` across [z - radius, z + radius]
 * so wide mountains and volcanoes never spill onto curved highway sections.
 */
function clearRoadSideX(z: number, side: number, radius: number, extraMargin: number): number {
  let extremeRoadX = trackCenterX(z);
  const samples = 4;
  for (let i = -samples; i <= samples; i++) {
    const sz = z + (i / samples) * radius;
    const rx = trackCenterX(sz);
    if (side > 0 ? rx > extremeRoadX : rx < extremeRoadX) {
      extremeRoadX = rx;
    }
  }
  return extremeRoadX + side * (ROAD_HALF_WIDTH + radius + extraMargin);
}

export interface WaterBasinInfo {
  active: boolean;
  centerZ: number;
  surfaceY: number;
  depthAtRoad: number;
  dipWeight: number;
}

export interface RoadsideZoneInfo {
  flatWeight: number;
  flatSide: number;
  flatCenterZ: number;
  cliffWeight: number;
  cliffSide: number;
  cliffCenterZ: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hashCell(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// Smooth sweeping desert canyon turns (noticeable bends aligned with cliff overlooks)
function rawTrackCenterX(z: number): number {
  return (
    Math.sin(-z * CYCLE_PHASE_FREQ) * 32.0 +
    Math.sin(-z * (CYCLE_PHASE_FREQ * 0.5) + 0.85) * 24.0 +
    Math.cos(z * 0.017 - 0.5) * 7.0
  );
}

function rawTrackSlopeX(z: number): number {
  return (
    -Math.cos(-z * CYCLE_PHASE_FREQ) * 32.0 * CYCLE_PHASE_FREQ -
    Math.cos(-z * (CYCLE_PHASE_FREQ * 0.5) + 0.85) * 24.0 * (CYCLE_PHASE_FREQ * 0.5) -
    Math.sin(z * 0.017 - 0.5) * 7.0 * 0.017
  );
}

export function trackCenterX(z: number): number {
  const base = rawTrackCenterX(z);
  const br = bridgeInfoAt(z);
  if (br.weight <= 0.0001) return base;
  return THREE.MathUtils.lerp(base, br.straightX, br.weight);
}

export function trackSlopeX(z: number): number {
  const br = bridgeInfoAt(z);
  if (br.weight >= 0.9999) return 0;
  if (br.weight <= 0.0001) return rawTrackSlopeX(z);
  // Exact derivative across the S-curve entry/exit transition onto the straight wooden bridge
  return (trackCenterX(z + 0.25) - trackCenterX(z - 0.25)) * 2.0;
}

function baseHillsAt(z: number): number {
  // Rolling desert elevation swells up and down across the canyon
  return (
    Math.sin(z * 0.0085) * 3.8 +
    Math.cos(z * 0.019) * 1.45 +
    Math.sin(z * 0.048) * 0.14
  );
}

/**
 * Shallow flooded desert arroyo/wash where the road dips down and wheel-deep water (~0.27m) pools.
 * Water reaches only the lower ~half of the bottom half of the car wheels without submerging vehicles.
 */
export function waterBasinAt(z: number): WaterBasinInfo {
  const wf = getOasisWaterfallAt(z);
  if (wf.active && wf.streamWeight > 0.25) {
    const roadY = roadHeightAt(z);
    return {
      active: true,
      centerZ: wf.centerZ,
      surfaceY: roadY + OASIS_PUDDLE_DEPTH,
      depthAtRoad: OASIS_PUDDLE_DEPTH,
      dipWeight: 0,
    };
  }
  const offset = 415;
  const halfLen = 50;
  if (z > -(offset - halfLen)) {
    return { active: false, centerZ: -offset, surfaceY: 0, depthAtRoad: 0, dipWeight: 0 };
  }
  const u = -z - offset;
  const cycleIdx = Math.max(0, Math.round(u / CYCLE_LEN));
  const centerZ = -(offset + cycleIdx * CYCLE_LEN);
  if (
    volcanicBlendAt(centerZ) > 0.35 ||
    oasisBlendAt(centerZ) > 0.35 ||
    bridgeInfoAt(centerZ).weight > 0.05
  ) {
    return { active: false, centerZ, surfaceY: 0, depthAtRoad: 0, dipWeight: 0 };
  }
  const dist = Math.abs(z - centerZ);
  if (dist >= halfLen) {
    return { active: false, centerZ, surfaceY: 0, depthAtRoad: 0, dipWeight: 0 };
  }

  const t = 1 - dist / halfLen;
  const dipWeight = 0.5 - 0.5 * Math.cos(t * Math.PI);
  const basinFloorY = baseHillsAt(centerZ) - 3.6;
  const surfaceY = basinFloorY + 0.27;
  const roadY = roadHeightAt(z);
  const depthAtRoad = Math.max(0, surfaceY - roadY);

  return {
    active: dist < halfLen * 0.72,
    centerZ,
    surfaceY,
    depthAtRoad,
    dipWeight,
  };
}

// Highway vertical profile: rolling hills + smooth dip basins + flat straight wooden bridge
export function roadHeightAt(z: number): number {
  const hills = baseHillsAt(z);
  const br = bridgeInfoAt(z);
  if (br.weight > 0.0001) {
    return THREE.MathUtils.lerp(hills, br.deckY, br.weight);
  }
  const offset = 415;
  const halfLen = 50;
  if (z > -(offset - halfLen)) return hills;

  const u = -z - offset;
  const cycleIdx = Math.max(0, Math.round(u / CYCLE_LEN));
  const centerZ = -(offset + cycleIdx * CYCLE_LEN);
  if (
    volcanicBlendAt(centerZ) > 0.35 ||
    oasisBlendAt(centerZ) > 0.35 ||
    bridgeInfoAt(centerZ).weight > 0.05
  ) {
    return hills;
  }
  const dist = Math.abs(z - centerZ);
  if (dist >= halfLen) return hills;

  const t = 1 - dist / halfLen;
  const dipWeight = 0.5 - 0.5 * Math.cos(t * Math.PI);
  const basinFloorY = baseHillsAt(centerZ) - 3.6;
  const dipped = hills - 3.6 * dipWeight;
  return THREE.MathUtils.lerp(dipped, basinFloorY, Math.pow(dipWeight, 0.72));
}

/**
 * Deterministic roadside zone profile along Z:
 * - Gas station clearing: open flat sandy desert apron on one side beyond barrier
 * - Cliff overlook: after a sweeping turn, outside bank drops sharply into a misty bottomless pit
 */
export function getRoadsideZones(z: number): RoadsideZoneInfo {
  let flatWeight = 0;
  let flatSide = 1;
  let flatCenterZ = -165;

  const gasOffset = 165;
  const gasHalf = 58;
  if (z < -(gasOffset - gasHalf)) {
    const u = -z - gasOffset;
    const cycleIdx = Math.max(0, Math.round(u / CYCLE_LEN));
    flatCenterZ = -(gasOffset + cycleIdx * CYCLE_LEN);
    flatSide = cycleIdx % 2 === 0 ? 1 : -1;
    const d = Math.abs(z - flatCenterZ);
    if (d < gasHalf) {
      flatWeight = smoothstep(gasHalf, gasHalf - 20, d);
    }
  }

  let cliffWeight = 0;
  let cliffSide = -1;
  let cliffCenterZ = -290;

  const cliffOffset = 290;
  const cliffHalf = 62;
  if (z < -(cliffOffset - cliffHalf)) {
    const u = -z - cliffOffset;
    const cycleIdx = Math.max(0, Math.round(u / CYCLE_LEN));
    cliffCenterZ = -(cliffOffset + cycleIdx * CYCLE_LEN);
    // Place cliff on the outside of the turn right ahead of the driver's line of sight
    cliffSide = trackSlopeX(cliffCenterZ) < 0 ? -1 : 1;
    const d = Math.abs(z - cliffCenterZ);
    if (d < cliffHalf) {
      cliffWeight = smoothstep(cliffHalf, cliffHalf - 20, d);
    }
  }

  const suppressCliff = oasisBlendAt(z) > 0.25 || bridgeInfoAt(z).weight > 0.05;
  const suppressFlat = getOasisWaterfallAt(z).active || bridgeInfoAt(z).weight > 0.05;
  return {
    flatWeight: suppressFlat ? 0 : flatWeight,
    flatSide,
    flatCenterZ,
    cliffWeight: suppressCliff ? 0 : cliffWeight,
    cliffSide,
    cliffCenterZ,
  };
}

/**
 * Deterministic potholes and eroded crevices across the sandy road surface (outside water pools).
 */
export function roadDetailAt(
  lateral: number,
  worldZ: number
): { depth: number; potholeMask: number; creviceMask: number } {
  if (worldZ > -45 || Math.abs(lateral) > ROAD_HALF_WIDTH - 1.8) {
    return { depth: 0, potholeMask: 0, creviceMask: 0 };
  }
  if (bridgeInfoAt(worldZ).weight > 0.05 || getOasisWaterfallAt(worldZ).streamWeight > 0.05) {
    return { depth: 0, potholeMask: 0, creviceMask: 0 };
  }
  const water = waterBasinAt(worldZ);
  if (water.dipWeight > 0.25) {
    return { depth: 0, potholeMask: 0, creviceMask: 0 };
  }

  let depth = 0;
  let potholeMask = 0;
  let creviceMask = 0;

  // Potholes every ~20m (primary + secondary smaller crater for rich rally road texture)
  const pCell = Math.floor(worldZ / 20);
  if (hashCell(pCell * 3.17) > 0.18) {
    const pz = pCell * 20 + 4 + hashCell(pCell * 7.31) * 12;
    const pLat = (hashCell(pCell * 11.9) - 0.5) * (ROAD_HALF_WIDTH * 1.52);
    const pr = 1.9 + hashCell(pCell * 19.3) * 1.35;
    const pd = Math.hypot(lateral - pLat, worldZ - pz);
    if (pd < pr) {
      const m = Math.pow(1 - (pd / pr) * (pd / pr), 2);
      depth += 0.34 * m;
      potholeMask = Math.max(potholeMask, m);
    }
  }
  if (hashCell(pCell * 5.83 + 27.1) > 0.42) {
    const pz2 = pCell * 20 + 10 + hashCell(pCell * 9.71) * 8;
    const pLat2 = (hashCell(pCell * 15.1 + 4.2) - 0.5) * (ROAD_HALF_WIDTH * 1.48);
    const pr2 = 1.25 + hashCell(pCell * 23.7) * 0.85;
    const pd2 = Math.hypot(lateral - pLat2, worldZ - pz2);
    if (pd2 < pr2) {
      const m2 = Math.pow(1 - (pd2 / pr2) * (pd2 / pr2), 2);
      depth += 0.25 * m2;
      potholeMask = Math.max(potholeMask, m2 * 0.92);
    }
  }

  // Transverse desert crevices every ~54m
  const cCell = Math.floor(worldZ / 54);
  if (hashCell(cCell * 5.41 + 91) > 0.42) {
    const cz = cCell * 54 + 14 + hashCell(cCell * 13.7) * 26;
    const cSide = hashCell(cCell * 17.1) > 0.5 ? 1 : -1;
    const cStart = cSide > 0 ? 1.5 : -ROAD_HALF_WIDTH + 2.2;
    const cEnd = cSide > 0 ? ROAD_HALF_WIDTH - 2.2 : -1.5;
    if (lateral >= cStart && lateral <= cEnd) {
      const skew = (hashCell(cCell * 23.3) - 0.5) * 0.34;
      const jag = Math.sin(lateral * 0.85 + cCell) * 0.45;
      const distLine = Math.abs(worldZ - (cz + lateral * skew + jag));
      const halfW = 1.05;
      if (distLine < halfW) {
        const cm = Math.pow(1 - distLine / halfW, 1.5);
        depth += 0.31 * cm;
        creviceMask = cm;
      }
    }
  }

  return { depth, potholeMask, creviceMask };
}

export function groundHeightAt(worldX: number, worldZ: number): number {
  const cx = trackCenterX(worldZ);
  const lateral = worldX - cx;
  const dx = Math.abs(lateral);
  const side = lateral >= 0 ? 1 : -1;
  const baseH = roadHeightAt(worldZ);

  if (dx <= ROAD_HALF_WIDTH) {
    const rutInner = Math.exp(-Math.pow((dx - 6.2) / 2.2, 2)) * -0.09;
    const rutOuter = Math.exp(-Math.pow((dx - 13.8) / 2.4, 2)) * -0.08;
    const centerCrown = Math.exp(-Math.pow(dx / 4.2, 2)) * 0.08;
    const detail = roadDetailAt(lateral, worldZ);
    return baseH + rutInner + rutOuter + centerCrown - detail.depth;
  }

  const edge = dx - ROAD_HALF_WIDTH;
  const zones = getRoadsideZones(worldZ);
  const sideFlat = side === zones.flatSide ? zones.flatWeight : 0;
  const sideCliff = side === zones.cliffSide ? zones.cliffWeight : 0;

  let canyonY: number;
  if (edge < 5.0) {
    const t = edge / 5.0;
    canyonY = baseH + t * t * 2.6;
  } else {
    const wallT = edge - 5.0;
    const rise = Math.tanh(wallT / 13.0) * 16.5;
    const terrace = Math.sin(Math.min(wallT, 20) * 0.35) * 0.9;
    canyonY = baseH + 2.6 + rise + terrace;
  }

  if (sideFlat > 0.001) {
    const flatY = baseH + 0.35;
    canyonY = THREE.MathUtils.lerp(canyonY, flatY, sideFlat);
  }
  if (sideCliff > 0.001) {
    const cliffDrop = edge < 2.2 ? (edge / 2.2) * 0.35 : 0.35 - 58.0 * (1 - Math.exp(-(edge - 2.2) / 9.0));
    const cliffY = baseH + cliffDrop;
    canyonY = THREE.MathUtils.lerp(canyonY, cliffY, sideCliff);
  }
  const volV = volcanicBlendAt(worldZ);
  if (volV > 0.001 && sideCliff < 0.25 && edge > 0.8 && edge < 11.5) {
    const trenchT = Math.sin(clamp01((edge - 0.8) / 10.7) * Math.PI);
    const trenchY = baseH - 0.35 + (1 - trenchT) * 0.6;
    canyonY = THREE.MathUtils.lerp(canyonY, trenchY, volV * trenchT * (1 - sideCliff));
  }
  const oasisV = oasisBlendAt(worldZ);
  if (oasisV > 0.001 && sideCliff < 0.25) {
    const plazaY = edge < 58 ? baseH + 0.14 : baseH + 0.14 + Math.tanh((edge - 58) / 22) * 8.5;
    canyonY = THREE.MathUtils.lerp(canyonY, plazaY, oasisV * (1 - sideCliff));
  }
  const wf = getOasisWaterfallAt(worldZ);
  if (wf.active && wf.weight > 0.001) {
    if (side === wf.elevSide) {
      // High sandstone oasis bluff perched above the road
      const bluffT = smoothstep(3.0, 9.0, edge);
      const bluffY = baseH + 0.14 + bluffT * 13.5;
      canyonY = THREE.MathUtils.lerp(canyonY, bluffY, wf.weight);
    } else {
      // Dramatic cliff chasm right inside the village on the opposite side of the track
      const drop =
        edge < 2.2
          ? 0.14
          : 0.14 - 38.0 * (1 - Math.exp(-(edge - 2.2) / 5.2));
      const cliffY = baseH + drop;
      canyonY = THREE.MathUtils.lerp(canyonY, cliffY, wf.weight);
    }
  }
  const br = bridgeInfoAt(worldZ);
  if (br.weight > 0.05) {
    const chasmT = br.isDeck ? 1 : br.weight;
    canyonY = THREE.MathUtils.lerp(canyonY, br.deckY - 26.0, chasmT);
  }
  return canyonY;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function createGasSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#3c1e10';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CANYON GAS & STORE', 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Sculpted terraced sedimentary canyon mesa with vertical basalt flutes & strata vertex colors
function buildMesaGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(11, 20, 44, 28, 14);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const cBase = new THREE.Color('#8f4024');
  const cBand = new THREE.Color('#c9703c');
  const cDark = new THREE.Color('#662917');
  const cTop = new THREE.Color('#d98d56');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const ny = (y + 22) / 44;

    if (r > 0.2) {
      const ang = Math.atan2(z, x);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const warp = fbm2D(ca * 2.2 + 5, sa * 2.2 + ny * 2.6, 3, 41);
      const ridge = ridgedFbm2D(ca * 2.8 - ny * 0.9, sa * 2.8 + ny * 2.1, 3, 89);
      const strataStep = Math.sin((ny + warp * 0.08) * Math.PI * 7.5) * 0.048;
      const talus = ny < 0.26 ? Math.pow(1 - ny / 0.26, 1.8) * 0.24 : 0;
      const scale = 1 + warp * 0.14 + (ridge - 0.5) * 0.16 + strataStep + talus;
      x *= scale;
      z *= scale;
      pos.setXYZ(i, x, y, z);
    }

    const colorWarp = fbm2D(x * 0.09, z * 0.09 + ny * 3.5, 2, 131);
    const strata = Math.sin((ny + colorWarp * 0.07) * 19.0) * 0.5 + 0.5;
    if (ny > 0.92) {
      tmp.copy(cTop);
    } else if (strata < 0.35) {
      tmp.copy(cDark).lerp(cBase, strata / 0.35);
    } else {
      tmp.copy(cBase).lerp(cBand, (strata - 0.35) / 0.65);
    }
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

// Sculpted eroded sandstone hoodoo spire with fluted ribs & pinched neck caprock
function buildSpireGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(2.6, 9.5, 36, 22, 14);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const cBase = new THREE.Color('#8c3c21');
  const cBand = new THREE.Color('#cc723e');
  const cDark = new THREE.Color('#5d2515');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const ny = (y + 18) / 36;

    if (r > 0.15) {
      const ang = Math.atan2(z, x);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const pinch = 1 - Math.exp(-Math.pow((ny - 0.72) / 0.13, 2)) * 0.28;
      const capFlare = ny > 0.78 && ny < 0.94 ? 1.24 : 1.0;
      const noise = fbm2D(ca * 2.4 + 3.1, sa * 2.4 + ny * 3.4, 3, 59);
      const ridge = ridgedFbm2D(ca * 3.0, sa * 3.0 + ny * 2.5, 3, 97);
      const ledges = Math.sin((ny + noise * 0.06) * Math.PI * 8.0) * 0.06;
      const scale = pinch * capFlare * (1 + noise * 0.15 + (ridge - 0.5) * 0.14 + ledges);
      x *= scale;
      z *= scale;
      pos.setXYZ(i, x, y, z);
    }

    const strata = Math.sin(ny * 22.0 + fbm2D(x * 0.12, z * 0.12, 2, 163) * 1.4) * 0.5 + 0.5;
    tmp.copy(strata < 0.4 ? cDark : cBase).lerp(cBand, strata);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

// Wind-carved sandstone arch with multi-octave procedural erosion displacement
function buildArchGeometry(): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(34, 4.8, 14, 36, Math.PI);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n1 = fbm2D(x * 0.08 + y * 0.05, z * 0.09 + y * 0.04, 3, 193);
    const n2 = ridgedFbm2D(x * 0.14 - z * 0.06, y * 0.12 + z * 0.09, 3, 227) - 0.5;
    pos.setXYZ(
      i,
      x + (n1 * 1.1 + n2 * 0.85),
      y + (n1 * 1.25 + n2 * 0.7),
      z + (n1 * 0.95 + n2 * 0.8)
    );
  }
  geo.computeVertexNormals();
  return geo;
}

// Vertically ribbed saguaro cactus trunk/arm geometry
function buildRibbedCactusGeo(rTop: number, rBot: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(rTop, rBot, height, 18, 6);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.05) {
      const ang = Math.atan2(z, x);
      const rib = 1 + Math.cos(ang * 9) * 0.14;
      const ny = (y + height * 0.5) / height;
      const cap = ny > 0.92 ? 1 - (ny - 0.92) * 3.5 : 1;
      pos.setXYZ(i, x * rib * cap, y, z * rib * cap);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

// Corrugated 55-gallon wasteland oil barrel with rolled rims & twin reinforcement ribs
function buildOilBarrelGeo(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.7, 0.0),
    new THREE.Vector2(0.74, 0.06),
    new THREE.Vector2(0.68, 0.12),
    new THREE.Vector2(0.68, 0.56),
    new THREE.Vector2(0.75, 0.61),
    new THREE.Vector2(0.68, 0.66),
    new THREE.Vector2(0.68, 1.2),
    new THREE.Vector2(0.75, 1.25),
    new THREE.Vector2(0.68, 1.3),
    new THREE.Vector2(0.68, 1.74),
    new THREE.Vector2(0.74, 1.8),
    new THREE.Vector2(0.69, 1.85),
    new THREE.Vector2(0.58, 1.85),
    new THREE.Vector2(0.56, 1.75),
    new THREE.Vector2(0.0, 1.75),
  ];
  const geo = new THREE.LatheGeometry(pts, 16);
  geo.translate(0, -0.92, 0);
  geo.computeVertexNormals();
  return geo;
}

// Sculpted craggy volcanic stratovolcano cone with recessed glowing crater rim & basalt ridges
function buildVolcanoGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(16, 68, 92, 34, 18, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const cBase = new THREE.Color('#141216');
  const cMid = new THREE.Color('#241a18');
  const cScorch = new THREE.Color('#5c1c10');
  const cRim = new THREE.Color('#d93c0e');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const ny = (y + 46) / 92;

    if (r > 0.4) {
      const ang = Math.atan2(z, x);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      // Concave volcanic flank profile flaring near base
      const flare = 0.86 + Math.pow(1 - ny, 1.8) * 0.46;
      const ribs = ridgedFbm2D(ca * 3.1, sa * 3.1 + ny * 1.4, 3, 211);
      const gullies = Math.sin(ang * 9 + fbm2D(ca * 2, sa * 2, 2, 313) * 1.8) * 0.08 * (1 - ny * 0.45);
      const scale = flare * (0.9 + ribs * 0.24 + gullies);
      x *= scale;
      z *= scale;
      // Jagged uneven crater rim silhouette
      if (ny > 0.85) {
        y += Math.sin(ang * 5 + 0.6) * 4.2 + Math.cos(ang * 11) * 2.1;
      }
      pos.setXYZ(i, x, y, z);
    } else if (y > 40) {
      // Depress top center cap inward into a glowing caldera crater bowl
      pos.setY(i, y - 14.0);
    }

    const lavaVein = ridgedFbm2D(x * 0.045, z * 0.045 + ny * 2.0, 2, 419);
    if (ny > 0.86) {
      tmp.copy(cScorch).lerp(cRim, THREE.MathUtils.clamp((ny - 0.86) / 0.14, 0, 1));
    } else if (ny > 0.6) {
      tmp.copy(cMid).lerp(cScorch, (ny - 0.6) / 0.26);
    } else {
      tmp.copy(cBase).lerp(cMid, ny / 0.6);
    }
    if (lavaVein > 0.72 && ny > 0.25) {
      tmp.lerp(cRim, (lavaVein - 0.72) * 2.2);
    }
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

// Jagged dark basalt obsidian shard spire for volcanic roadside formations
function buildBasaltSpireGeo(): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(2.6, 12, 7, 4);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = fbm2D(x * 0.35 + 1.7, z * 0.35 + y * 0.2, 2, 509);
    pos.setXYZ(i, x * (1 + n * 0.32), y, z * (1 + n * 0.32));
  }
  geo.computeVertexNormals();
  return geo;
}

// --- Low-resolution procedural textures for Minecraft-style Desert City & Oasis (mobile-friendly baseline) ---
function createLowResCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  pixelated = true
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (pixelated) {
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
  }
  tex.needsUpdate = true;
  return tex;
}

function createLowResOasisSandstoneTex(): THREE.CanvasTexture {
  return createLowResCanvasTex(32, 32, (ctx, w, h) => {
    const rand = seededRandom(7103);
    ctx.fillStyle = '#e5c88f';
    ctx.fillRect(0, 0, w, h);
    // Subtle Minecraft-style pixel speckle + layered sandstone courses
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const v = rand();
        ctx.fillStyle = v > 0.72 ? '#efd9a7' : v < 0.25 ? '#c9a165' : '#e0bf84';
        ctx.fillRect(x, y, 2, 2);
      }
    }
    ctx.fillStyle = 'rgba(138, 96, 48, 0.35)';
    for (let y = 7; y < h; y += 8) ctx.fillRect(0, y, w, 1);
    for (let row = 0; row < 4; row++) {
      const xOff = row % 2 === 0 ? 0 : 8;
      for (let x = xOff; x < w; x += 16) ctx.fillRect(x, row * 8, 1, 8);
    }
  });
}

function createLowResCutSandstoneTex(): THREE.CanvasTexture {
  return createLowResCanvasTex(32, 32, (ctx, w, h) => {
    ctx.fillStyle = '#f0dbb0';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c8a369';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#d9b87c';
    ctx.fillRect(6, 14, w - 12, 4);
  });
}

function createLowResTerracottaTex(): THREE.CanvasTexture {
  return createLowResCanvasTex(32, 32, (ctx, w, h) => {
    const rand = seededRandom(4291);
    ctx.fillStyle = '#c86a38';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) {
      for (let x = 0; x < w; x += 4) {
        const r = rand();
        ctx.fillStyle = r > 0.65 ? '#d97c46' : r < 0.3 ? '#a94f24' : '#c66634';
        ctx.fillRect(x, y, 4, 4);
      }
    }
    // Decorative geometric cream band
    ctx.fillStyle = '#f3dcb0';
    ctx.fillRect(0, 12, w, 4);
    ctx.fillStyle = '#8f3f1b';
    for (let x = 2; x < w; x += 8) ctx.fillRect(x, 12, 4, 4);
  });
}

function createLowResAwningTex(): THREE.CanvasTexture {
  return createLowResCanvasTex(32, 16, (ctx, w, h) => {
    for (let x = 0; x < w; x += 8) {
      ctx.fillStyle = (x / 8) % 2 === 0 ? '#d45a28' : '#f4e4c2';
      ctx.fillRect(x, 0, 8, h);
    }
  });
}

function createLowResOasisGrassTex(): THREE.CanvasTexture {
  return createLowResCanvasTex(32, 32, (ctx, w, h) => {
    const rand = seededRandom(8171);
    ctx.fillStyle = '#5c9134';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) {
      for (let x = 0; x < w; x += 4) {
        const r = rand();
        ctx.fillStyle = r > 0.66 ? '#70a843' : r < 0.32 ? '#477326' : '#5c9134';
        ctx.fillRect(x, y, 4, 4);
      }
    }
  });
}

function createLowResPalmBarkTex(): THREE.CanvasTexture {
  return createLowResCanvasTex(16, 32, (ctx, w, h) => {
    for (let y = 0; y < h; y += 4) {
      ctx.fillStyle = (y / 4) % 2 === 0 ? '#78502e' : '#5e3c20';
      ctx.fillRect(0, y, w, 4);
      ctx.fillStyle = '#8f6239';
      ctx.fillRect(0, y, w, 1);
    }
  });
}

function createLowResPalmFrondTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 32, 32);

  // Simple blocky low-res frond silhouette with central rib + notched side leaflets
  ctx.fillStyle = '#4e842c';
  ctx.fillRect(14, 0, 4, 32); // central stem
  for (let row = 2; row < 30; row += 4) {
    const t = row / 32;
    const span = Math.max(4, Math.round(Math.sin(t * Math.PI) * 14));
    ctx.fillStyle = row % 8 === 2 ? '#6ca840' : '#437325';
    ctx.fillRect(16 - span, row, span * 2, 3);
    ctx.fillStyle = '#5c9634';
    ctx.fillRect(16 - Math.max(2, span - 3), row + 1, Math.max(4, (span - 3) * 2), 2);
  }
  ctx.fillStyle = '#7bb848';
  ctx.fillRect(15, 0, 2, 28);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Low-res animated turquoise waterfall texture with bright white foam streaks
function createLowResWaterfallTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1899a6';
  ctx.fillRect(0, 0, 32, 32);
  const rand = seededRandom(409);
  for (let x = 0; x < 32; x += 2) {
    const shade = rand();
    ctx.fillStyle = shade > 0.72 ? '#98f5f9' : shade > 0.42 ? '#34d1d8' : '#137c8c';
    ctx.fillRect(x, 0, 2, 32);
    for (let k = 0; k < 3; k++) {
      const y = Math.floor(rand() * 32);
      const h = 3 + Math.floor(rand() * 7);
      ctx.fillStyle = rand() > 0.35 ? '#e4ffff' : '#6be9ee';
      ctx.fillRect(x, y, 2, h);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Weathered timber plank deck texture for the straight wooden bridge
function createLowResBridgePlankTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#734d2c';
  ctx.fillRect(0, 0, 64, 64);
  const rand = seededRandom(733);
  const plankCount = 8;
  const ph = 64 / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const y = i * ph;
    const tones = ['#845732', '#7a4f2c', '#6e4627', '#8c5e36', '#653f22'];
    ctx.fillStyle = tones[Math.floor(rand() * tones.length)];
    ctx.fillRect(0, y, 64, ph - 1);
    // Plank seam
    ctx.fillStyle = '#331f10';
    ctx.fillRect(0, y + ph - 1, 64, 1);
    // Subtle wood grain & bolt dots
    ctx.fillStyle = 'rgba(42, 24, 10, 0.35)';
    ctx.fillRect(Math.floor(rand() * 20), y + 2, 36, 1);
    ctx.fillStyle = '#29221d';
    ctx.fillRect(4, y + 3, 2, 2);
    ctx.fillRect(58, y + 3, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 6);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Low-poly slightly arched palm frond blade geometry (only 4 triangles per frond!)
function buildLowDefPalmFrondGeo(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(2.4, 5.2, 1, 2);
  // Shift base pivot to y=0 extending outward along +Z with gentle droop
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, 2.6);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const t = z / 5.2;
    const archY = Math.sin(t * Math.PI) * 0.65 - t * t * 1.95;
    pos.setY(i, archY);
  }
  geo.computeVertexNormals();
  return geo;
}

export interface CanyonChunk {
  group: THREE.Group;
  startZ: number;
  bounds: THREE.Box3;
  waterMesh: THREE.Mesh | null;
  waterMeshes: THREE.Mesh[];
  waterSurfaceY: number | null;
  barrelFires: THREE.Vector3[];
  foliageMeshes: THREE.Object3D[];
  foliage3dMeshes: THREE.Object3D[];
  foliage2dMeshes: THREE.Object3D[];
  treeShadowMeshes: THREE.Object3D[];
  lodSwaps: Array<{
    mesh: THREE.Mesh;
    nearGeo: THREE.BufferGeometry;
    midGeo: THREE.BufferGeometry;
  }>;
  matSwaps: Array<{
    mesh: THREE.Mesh;
    stdMat: THREE.Material;
    lambertMat: THREE.Material;
  }>;
}

function createFastLambertTwin(src: THREE.MeshStandardMaterial): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({
    color: src.color.clone(),
    map: src.map ?? null,
    vertexColors: src.vertexColors,
    alphaTest: src.alphaTest,
    side: src.side,
    transparent: src.transparent,
    opacity: src.opacity,
    depthWrite: src.depthWrite,
    toneMapped: src.toneMapped,
    emissive: src.emissive ? src.emissive.clone() : new THREE.Color(0x000000),
    emissiveIntensity: src.emissiveIntensity ?? 1,
    emissiveMap: src.emissiveMap ?? null,
  });
  return mat;
}

export class CanyonWorld {
  public readonly group = new THREE.Group();
  public readonly chunks: CanyonChunk[] = [];
  private waterPuddlesEnabled = true;
  private foliage3dEnabled = false;
  private mobile60fps = false;
  private foliageCullDistance = Infinity;
  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMatrix = new THREE.Matrix4();
  private readonly textures: ProceduralTextureSet;
  private readonly _pRoad = new THREE.Color('#e4b47a');
  private readonly _pRoadLight = new THREE.Color('#edd0a0');
  private readonly _pTrack = new THREE.Color('#804723');
  private readonly _pTrackDark = new THREE.Color('#613218');
  private readonly _pCreviceDark = new THREE.Color('#441e0d');
  private readonly _pShoulder = new THREE.Color('#be6732');
  private readonly _pCliffCrevice = new THREE.Color('#531e10');
  private readonly _pCliffLow = new THREE.Color('#9c3f21');
  private readonly _pCliffMid = new THREE.Color('#752915');
  private readonly _pCliffHigh = new THREE.Color('#cf7942');
  private readonly _pCaprock = new THREE.Color('#dfa066');
  private readonly _pAbyssDark = new THREE.Color('#2d1108');
  private readonly _pvRoad = new THREE.Color('#1c1b20');
  private readonly _pvRoadLight = new THREE.Color('#2c2930');
  private readonly _pvTrack = new THREE.Color('#111014');
  private readonly _pvShoulder = new THREE.Color('#301610');
  private readonly _pvLavaAccent = new THREE.Color('#ff4912');
  private readonly _pvCliffLow = new THREE.Color('#1a1414');
  private readonly _pvCliffMid = new THREE.Color('#131114');
  private readonly _pvCliffHigh = new THREE.Color('#262022');
  private readonly _pvCliffCrevice = new THREE.Color('#0c0a0c');
  private readonly _pvAbyss = new THREE.Color('#1f0704');
  private readonly _pTmpCol = new THREE.Color();
  private readonly _pVolCol = new THREE.Color();
  private readonly _poRoad = new THREE.Color('#ead4a4');
  private readonly _poRoadKerb = new THREE.Color('#f3e3bd');
  private readonly _poSand = new THREE.Color('#e3c184');
  private readonly _poGrass = new THREE.Color('#5a8f34');
  private readonly _poCol = new THREE.Color();
  private readonly _pDummy = new THREE.Object3D();
  private readonly _pTint = new THREE.Color();
  private readonly _pCanyonCol = new THREE.Color();
  private readonly _barrelFireDists = new Float32Array(8);
  private readonly sandMat: THREE.MeshStandardMaterial;
  private readonly mesaMat: THREE.MeshStandardMaterial;
  private readonly rockMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly cactusMat: THREE.MeshStandardMaterial;
  private readonly scrubMat: THREE.MeshStandardMaterial;
  private readonly shrub3dMat: THREE.MeshStandardMaterial;
  private readonly grass3dMat: THREE.MeshStandardMaterial;
  private readonly signYellowMat: THREE.MeshStandardMaterial;
  private readonly bannerMat: THREE.MeshStandardMaterial;
  private readonly bannerAltMat: THREE.MeshStandardMaterial;
  private readonly rustMetalMat: THREE.MeshStandardMaterial;
  private readonly barrelMat: THREE.MeshStandardMaterial;
  private readonly fireMat: THREE.ShaderMaterial;

  // Map variation materials (water washes, gas station & store, roadside guardrails, cliff mist)
  private readonly waterNormalTex: THREE.CanvasTexture;
  private readonly waterMat: THREE.MeshStandardMaterial;
  private readonly gasSignTex: THREE.CanvasTexture;
  private readonly gasStuccoMat: THREE.MeshStandardMaterial;
  private readonly gasRoofMat: THREE.MeshStandardMaterial;
  private readonly gasPadMat: THREE.MeshStandardMaterial;
  private readonly gasWindowMat: THREE.MeshStandardMaterial;
  private readonly gasPumpMat: THREE.MeshStandardMaterial;
  private readonly gasSignMat: THREE.MeshStandardMaterial;
  private readonly guardrailMat: THREE.MeshStandardMaterial;
  private readonly cliffMistMat: THREE.MeshBasicMaterial;
  private readonly cMistDay = new THREE.Color('#c7753e');
  private readonly cMistVolc = new THREE.Color('#2d0e0a');
  private readonly cMistNight = new THREE.Color('#111b2e');
  private readonly cMistVolcNight = new THREE.Color('#5a1e0a');
  private readonly cMistTmpNight = new THREE.Color();
  private nightBlend = 0;

  // Volcanic biome PBR materials & scrolling molten lava textures
  private readonly asphaltMat: THREE.MeshStandardMaterial;
  private readonly volcanicRockMat: THREE.MeshStandardMaterial;
  private readonly volcanicBoulderMat: THREE.MeshStandardMaterial;
  private readonly obsidianMat: THREE.MeshStandardMaterial;
  private readonly lavaMapTex: THREE.CanvasTexture;
  private readonly lavaNormalTex: THREE.CanvasTexture;
  private readonly lavaRoughTex: THREE.CanvasTexture;
  private readonly lavaEmissiveTex: THREE.CanvasTexture;
  private readonly lavaMat: THREE.MeshStandardMaterial;
  private readonly volcanoAshMat: THREE.MeshBasicMaterial;
  private readonly volcanoGeo: THREE.BufferGeometry;
  private readonly volcanoMidGeo: THREE.BufferGeometry;
  private readonly basaltSpireGeo: THREE.BufferGeometry;
  private readonly craterDiscGeo: THREE.CircleGeometry;
  private readonly volcanoStreakGeo: THREE.PlaneGeometry;
  private readonly ashPuffGeo: THREE.PlaneGeometry;
  private bloomEnabled = true;

  // Desert City & Oasis biome (low-res Minecraft desert village style, ready for future HD texture toggle)
  private readonly oasisSandstoneTex: THREE.CanvasTexture;
  private readonly oasisCutSandstoneTex: THREE.CanvasTexture;
  private readonly oasisTerracottaTex: THREE.CanvasTexture;
  private readonly oasisAwningTex: THREE.CanvasTexture;
  private readonly oasisGrassTex: THREE.CanvasTexture;
  private readonly palmBarkTex: THREE.CanvasTexture;
  private readonly palmFrondTex: THREE.CanvasTexture;
  private readonly oasisSandstoneMat: THREE.MeshStandardMaterial;
  private readonly oasisCutSandstoneMat: THREE.MeshStandardMaterial;
  private readonly oasisTerracottaMat: THREE.MeshStandardMaterial;
  private readonly oasisDoorMat: THREE.MeshStandardMaterial;
  private readonly oasisWindowMat: THREE.MeshStandardMaterial;
  private readonly oasisWindowCoolMat: THREE.MeshStandardMaterial;
  private readonly oasisAwningMat: THREE.MeshStandardMaterial;
  private readonly oasisGrassMat: THREE.MeshStandardMaterial;
  private readonly oasisWaterMat: THREE.MeshStandardMaterial;
  private readonly palmBarkMat: THREE.MeshStandardMaterial;
  private readonly palmFrondMat: THREE.MeshStandardMaterial;
  private readonly palmFrond3dMat: THREE.MeshStandardMaterial;
  private readonly oasisBoxGeo: THREE.BoxGeometry;
  private readonly palmSegGeo: THREE.CylinderGeometry;
  private readonly palmFrondGeo: THREE.BufferGeometry;
  private readonly palmFrond3dGeo: THREE.BufferGeometry;
  private readonly coconutGeo: THREE.DodecahedronGeometry;
  private readonly oasisLanternMat: THREE.MeshStandardMaterial;
  private readonly waterfallTex: THREE.CanvasTexture;
  private readonly waterfallMat: THREE.MeshStandardMaterial;
  private readonly waterfallMistMat: THREE.MeshBasicMaterial;
  private readonly bridgePlankTex: THREE.CanvasTexture;
  private readonly bridgePlankMat: THREE.MeshStandardMaterial;
  private readonly bridgeTimberMat: THREE.MeshStandardMaterial;

  // Shared procedural geometries for canyon dressing
  private readonly mesaGeo: THREE.BufferGeometry;
  private readonly mesaMidGeo: THREE.BufferGeometry;
  private readonly spireGeo: THREE.BufferGeometry;
  private readonly spireMidGeo: THREE.BufferGeometry;
  private readonly archGeo: THREE.BufferGeometry;
  private readonly archMidGeo: THREE.BufferGeometry;
  private readonly bushGeo: THREE.DodecahedronGeometry;
  private readonly shrubDesert3dGeo: THREE.BufferGeometry;
  private readonly shrubOasis3dGeo: THREE.BufferGeometry;
  private readonly grassDesert3dGeo: THREE.BufferGeometry;
  private readonly grassOasis3dGeo: THREE.BufferGeometry;
  private readonly pebbleGeo: THREE.DodecahedronGeometry;
  private readonly saguaro1ArmGeo: THREE.BufferGeometry;
  private readonly saguaro2ArmGeo: THREE.BufferGeometry;
  private readonly lambertTwins = new Map<THREE.Material, THREE.MeshLambertMaterial>();
  private readonly barrelGeo: THREE.LatheGeometry;
  private readonly fireCardGeo: THREE.PlaneGeometry;
  private readonly gatePostGeo: THREE.CylinderGeometry;
  private readonly gateStrutGeo: THREE.CylinderGeometry;
  private readonly gateFootingGeo: THREE.BoxGeometry;
  private readonly gateBeamGeo: THREE.BoxGeometry;
  private readonly gateStripeGeo: THREE.BoxGeometry;
  private readonly stakeGeo: THREE.BoxGeometry;
  private readonly signBoardGeo: THREE.BoxGeometry;

  // Shared geometries for gas station, barrier & cliff mist
  private readonly guardPostGeo: THREE.BoxGeometry;
  private readonly guardRailGeo: THREE.BoxGeometry;
  private readonly gasPadGeo: THREE.BoxGeometry;
  private readonly gasPillarGeo: THREE.CylinderGeometry;
  private readonly gasCanopyGeo: THREE.BoxGeometry;
  private readonly gasSignGeo: THREE.BoxGeometry;
  private readonly gasPumpGeo: THREE.BoxGeometry;
  private readonly gasStoreGeo: THREE.BoxGeometry;
  private readonly gasStoreRoofGeo: THREE.BoxGeometry;
  private readonly gasAwningGeo: THREE.BoxGeometry;
  private readonly gasWindowGeo: THREE.BoxGeometry;
  private readonly cliffMistGeo: THREE.PlaneGeometry;

  private readonly WIDTH_SEGS = 68;
  private readonly LENGTH_SEGS = 32;
  private readonly HALF_SPAN = 96;

  constructor(textures: ProceduralTextureSet) {
    this.textures = textures;

    this.textures.sandMap.repeat.set(1, 1);
    this.textures.sandNormal.repeat.set(1, 1);
    this.textures.sandRoughness.repeat.set(1, 1);

    this.sandMat = applyBedCaustics(
      applyFresnelRim(
        new THREE.MeshStandardMaterial({
          map: this.textures.sandMap,
          normalMap: this.textures.sandNormal,
          normalScale: new THREE.Vector2(1.85, 1.85),
          roughnessMap: this.textures.sandRoughness,
          roughness: 1.0,
          metalness: 0.02,
          envMapIntensity: 0.01,
          vertexColors: true,
          side: THREE.DoubleSide,
        }),
        { color: '#ffc97d', intensity: 0.52, power: 3.4, cliffOnly: true }
      )
    );
    applySubsurfaceScattering(this.sandMat, {
      color: '#ffb26b',
      intensity: 0.15,
      distortion: 0.35,
      power: 4.8,
      scale: 0.7,
      rim: 0.2,
      shadowMask: 0.96,
    });

    this.mesaMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        map: this.textures.sandstoneMap,
        normalMap: this.textures.sandstoneNormal,
        normalScale: new THREE.Vector2(2.35, 2.35),
        roughnessMap: this.textures.sandstoneRoughness,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.01,
        vertexColors: true,
      }),
      { color: '#ffc87a', intensity: 0.68, power: 3.3 }
    );
    applySubsurfaceScattering(this.mesaMat, {
      color: '#ff8a48',
      intensity: 0.26,
      distortion: 0.38,
      power: 5.0,
      scale: 0.85,
      rim: 0.34,
      shadowMask: 0.9,
    });

    this.rockMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        map: this.textures.sandstoneMap,
        normalMap: this.textures.sandstoneNormal,
        normalScale: new THREE.Vector2(2.45, 2.45),
        roughnessMap: this.textures.sandstoneRoughness,
        color: '#c46a3c',
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.01,
        flatShading: true,
      }),
      { color: '#ffca80', intensity: 0.65, power: 3.2 }
    );
    applySubsurfaceScattering(this.rockMat, {
      color: '#ff8c4c',
      intensity: 0.28,
      distortion: 0.36,
      power: 4.8,
      scale: 0.9,
      rim: 0.34,
      shadowMask: 0.9,
    });

    this.woodMat = new THREE.MeshStandardMaterial({
      color: '#523220',
      envMapIntensity: 0.08,
      roughness: 0.92,
      metalness: 0.12,
    });

    this.rustMetalMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        color: '#b8967c',
        map: this.textures.rustedSteelMap,
        normalMap: this.textures.rustedSteelNormal,
        normalScale: new THREE.Vector2(1.5, 1.5),
        roughnessMap: this.textures.rustedSteelRoughness,
        metalnessMap: this.textures.rustedSteelMetalness,
        envMapIntensity: 0.22,
        roughness: 1.0,
        metalness: 1.0,
      }),
      { color: '#ffd596', intensity: 0.64, power: 3.0 }
    );

    this.barrelMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        color: '#a38068',
        map: this.textures.rustedSteelMap,
        normalMap: this.textures.rustedSteelNormal,
        normalScale: new THREE.Vector2(1.75, 1.75),
        roughnessMap: this.textures.rustedSteelRoughness,
        metalnessMap: this.textures.rustedSteelMetalness,
        envMapIntensity: 0.2,
        roughness: 1.0,
        metalness: 1.0,
      }),
      { color: '#ffd596', intensity: 0.62, power: 3.0 }
    );

    this.fireMat = createAnimatedFireMaterial('oil');

    this.cactusMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        color: '#4b5a34',
        roughness: 0.86,
        metalness: 0.02,
        envMapIntensity: 0.02,
      }),
      { color: '#d8f080', intensity: 0.62, power: 2.9 }
    );
    applySubsurfaceScattering(this.cactusMat, {
      color: '#9ec44a',
      intensity: 0.52,
      distortion: 0.42,
      power: 3.4,
      scale: 1.25,
      rim: 0.45,
      shadowMask: 0.78,
    });

    this.scrubMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        color: '#6e5e32',
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.02,
        flatShading: true,
      }),
      { color: '#ffcf80', intensity: 0.52, power: 2.8 }
    );
    applySubsurfaceScattering(this.scrubMat, {
      color: '#e6b868',
      intensity: 0.44,
      distortion: 0.4,
      power: 3.2,
      scale: 1.15,
      rim: 0.42,
      thin: true,
      shadowMask: 0.65,
    });

    this.shrub3dMat = applyMicroDetailPbr(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.06,
      }),
      { normalStrength: 0.0, grainStrength: 0.0, windSwayStrength: 0.045 }
    );

    this.grass3dMat = applyMicroDetailPbr(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.0,
        side: THREE.DoubleSide,
        envMapIntensity: 0.04,
      }),
      { normalStrength: 0.0, grainStrength: 0.0, windSwayStrength: 0.085 }
    );

    this.signYellowMat = new THREE.MeshStandardMaterial({
      color: '#d97706',
      envMapIntensity: 0.14,
      roughness: 0.5,
      metalness: 0.25,
    });

    this.bannerMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        color: '#7f1d1d',
        envMapIntensity: 0.12,
        roughness: 0.78,
        metalness: 0.15,
        side: THREE.DoubleSide,
      }),
      { color: '#ffac6b', intensity: 0.6, power: 2.8 }
    );
    applySubsurfaceScattering(this.bannerMat, {
      color: '#ff5b3b',
      intensity: 0.75,
      distortion: 0.46,
      power: 2.8,
      scale: 1.45,
      rim: 0.5,
      thin: true,
      shadowMask: 0.35,
    });

    this.bannerAltMat = new THREE.MeshStandardMaterial({
      color: '#1c1917',
      envMapIntensity: 0.12,
      roughness: 0.82,
      metalness: 0.22,
      side: THREE.DoubleSide,
    });
    applySubsurfaceScattering(this.bannerAltMat, {
      color: '#d98e54',
      intensity: 0.4,
      distortion: 0.4,
      power: 3.2,
      scale: 1.1,
      rim: 0.38,
      thin: true,
      shadowMask: 0.4,
    });

    // Shallow canyon wash water surface
    this.waterNormalTex = this.textures.sandNormal.clone();
    this.waterNormalTex.wrapS = THREE.RepeatWrapping;
    this.waterNormalTex.wrapT = THREE.RepeatWrapping;
    this.waterNormalTex.repeat.set(6, 6);
    this.waterNormalTex.needsUpdate = true;

    this.waterMat = applyWaterSurface(
      new THREE.MeshStandardMaterial({
        color: '#255c63',
        normalMap: this.waterNormalTex,
        normalScale: new THREE.Vector2(0.26, 0.26),
        roughness: 0.06,
        metalness: 0.12,
        envMapIntensity: 0.25,
        transparent: true,
        opacity: 0.76,
        depthWrite: false,
      })
    );

    // Dusty roadside gas station & convenience store materials
    this.gasSignTex = createGasSignTexture();
    this.gasStuccoMat = new THREE.MeshStandardMaterial({
      color: '#d2aa7d',
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.05,
    });
    this.gasRoofMat = new THREE.MeshStandardMaterial({
      color: '#8f3f20',
      map: this.textures.rustedSteelMap,
      roughnessMap: this.textures.rustedSteelRoughness,
      roughness: 0.85,
      metalness: 0.35,
      envMapIntensity: 0.12,
    });
    this.gasPadMat = new THREE.MeshStandardMaterial({
      color: '#8a6c50',
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.02,
    });
    this.gasWindowMat = new THREE.MeshStandardMaterial({
      color: '#2c3d46',
      emissive: '#ffffff',
      emissiveMap: this.textures.gasWindowEmissiveMap,
      emissiveIntensity: 2.2,
      roughness: 0.15,
      metalness: 0.4,
      envMapIntensity: 0.5,
      toneMapped: false,
    });
    this.gasPumpMat = new THREE.MeshStandardMaterial({
      color: '#b91c1c',
      roughness: 0.48,
      metalness: 0.35,
      envMapIntensity: 0.2,
    });
    this.gasSignMat = new THREE.MeshStandardMaterial({
      map: this.gasSignTex,
      roughness: 0.55,
      metalness: 0.2,
      envMapIntensity: 0.1,
    });
    this.guardrailMat = new THREE.MeshStandardMaterial({
      color: '#7a5a42',
      map: this.textures.rustedSteelMap,
      roughnessMap: this.textures.rustedSteelRoughness,
      metalnessMap: this.textures.rustedSteelMetalness,
      roughness: 0.9,
      metalness: 0.65,
      envMapIntensity: 0.14,
    });
    this.cliffMistMat = new THREE.MeshBasicMaterial({
      map: this.textures.dustPuffMap,
      color: '#c7753e',
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    // Volcanic biome PBR black asphalt / basalt stone & animated flowing molten lava
    this.asphaltMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        map: this.textures.asphaltMap,
        normalMap: this.textures.asphaltNormal,
        normalScale: new THREE.Vector2(1.95, 1.95),
        roughnessMap: this.textures.asphaltRoughness,
        roughness: 1.0,
        metalness: 0.08,
        envMapIntensity: 0.05,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
      { color: '#ff4e1c', intensity: 0.44, power: 3.5, cliffOnly: true }
    );

    this.volcanicRockMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        map: this.textures.asphaltMap,
        normalMap: this.textures.asphaltNormal,
        normalScale: new THREE.Vector2(2.4, 2.4),
        roughnessMap: this.textures.asphaltRoughness,
        emissive: '#ff360d',
        emissiveMap: this.textures.lavaEmissiveMap,
        emissiveIntensity: 0.42,
        roughness: 1.0,
        metalness: 0.06,
        envMapIntensity: 0.03,
        vertexColors: true,
      }),
      { color: '#ff5218', intensity: 0.72, power: 3.0 }
    );

    this.volcanicBoulderMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        color: '#2a2426',
        map: this.textures.asphaltMap,
        normalMap: this.textures.asphaltNormal,
        normalScale: new THREE.Vector2(2.2, 2.2),
        roughnessMap: this.textures.asphaltRoughness,
        emissive: '#ff360d',
        emissiveMap: this.textures.lavaEmissiveMap,
        emissiveIntensity: 0.28,
        roughness: 1.0,
        metalness: 0.08,
        envMapIntensity: 0.04,
        flatShading: true,
      }),
      { color: '#ff5722', intensity: 0.56, power: 3.1 }
    );

    this.obsidianMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        color: '#19171c',
        normalMap: this.textures.asphaltNormal,
        normalScale: new THREE.Vector2(1.4, 1.4),
        roughness: 0.26,
        metalness: 0.45,
        envMapIntensity: 0.35,
        flatShading: true,
      }),
      { color: '#ff6026', intensity: 0.72, power: 2.8 }
    );

    this.lavaMapTex = this.textures.lavaMap.clone();
    this.lavaMapTex.wrapS = THREE.RepeatWrapping;
    this.lavaMapTex.wrapT = THREE.RepeatWrapping;
    this.lavaMapTex.repeat.set(1.5, 4.5);
    this.lavaMapTex.needsUpdate = true;

    this.lavaNormalTex = this.textures.lavaNormal.clone();
    this.lavaNormalTex.wrapS = THREE.RepeatWrapping;
    this.lavaNormalTex.wrapT = THREE.RepeatWrapping;
    this.lavaNormalTex.repeat.set(1.5, 4.5);
    this.lavaNormalTex.needsUpdate = true;

    this.lavaRoughTex = this.textures.lavaRoughness.clone();
    this.lavaRoughTex.wrapS = THREE.RepeatWrapping;
    this.lavaRoughTex.wrapT = THREE.RepeatWrapping;
    this.lavaRoughTex.repeat.set(1.5, 4.5);
    this.lavaRoughTex.needsUpdate = true;

    this.lavaEmissiveTex = this.textures.lavaEmissiveMap.clone();
    this.lavaEmissiveTex.wrapS = THREE.RepeatWrapping;
    this.lavaEmissiveTex.wrapT = THREE.RepeatWrapping;
    this.lavaEmissiveTex.repeat.set(1.5, 4.5);
    this.lavaEmissiveTex.needsUpdate = true;

    this.lavaMat = new THREE.MeshStandardMaterial({
      map: this.lavaMapTex,
      normalMap: this.lavaNormalTex,
      normalScale: new THREE.Vector2(1.85, 1.85),
      roughnessMap: this.lavaRoughTex,
      emissive: '#ff4e14',
      emissiveMap: this.lavaEmissiveTex,
      emissiveIntensity: 2.25,
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 0.12,
      toneMapped: false,
      side: THREE.DoubleSide,
    });

    this.volcanoAshMat = new THREE.MeshBasicMaterial({
      map: this.textures.dustPuffMap,
      color: '#1b110f',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const bakedAssets = AssetRegistry.warmup();
    this.volcanoGeo = bakedAssets.volcanoNearGeo;
    this.volcanoMidGeo = bakedAssets.volcanoMidGeo;
    this.basaltSpireGeo = buildBasaltSpireGeo();
    this.craterDiscGeo = new THREE.CircleGeometry(14.8, 22);
    this.craterDiscGeo.rotateX(-Math.PI / 2);
    this.volcanoStreakGeo = new THREE.PlaneGeometry(9.5, 62, 1, 8);
    this.ashPuffGeo = new THREE.PlaneGeometry(34, 34);

    // Desert City & Oasis low-res materials & shared low-poly geometries
    this.oasisSandstoneTex = createLowResOasisSandstoneTex();
    this.oasisCutSandstoneTex = createLowResCutSandstoneTex();
    this.oasisTerracottaTex = createLowResTerracottaTex();
    this.oasisAwningTex = createLowResAwningTex();
    this.oasisGrassTex = createLowResOasisGrassTex();
    this.palmBarkTex = createLowResPalmBarkTex();
    this.palmFrondTex = createLowResPalmFrondTex();

    this.oasisSandstoneMat = new THREE.MeshStandardMaterial({
      map: this.oasisSandstoneTex,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.03,
    });
    this.oasisCutSandstoneMat = new THREE.MeshStandardMaterial({
      map: this.oasisCutSandstoneTex,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.03,
    });
    this.oasisTerracottaMat = new THREE.MeshStandardMaterial({
      map: this.oasisTerracottaTex,
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.04,
    });
    this.oasisDoorMat = new THREE.MeshStandardMaterial({
      color: '#5a381d',
      roughness: 0.92,
      metalness: 0.02,
      envMapIntensity: 0.03,
    });
    this.oasisWindowMat = new THREE.MeshStandardMaterial({
      color: '#2a1c11',
      emissive: '#ffaa38',
      emissiveIntensity: 0.0,
      roughness: 0.85,
      metalness: 0.0,
      envMapIntensity: 0.02,
    });
    this.oasisWindowCoolMat = new THREE.MeshStandardMaterial({
      color: '#212b38',
      emissive: '#62b8ff',
      emissiveIntensity: 0.0,
      roughness: 0.82,
      metalness: 0.0,
      envMapIntensity: 0.02,
    });
    this.oasisAwningMat = new THREE.MeshStandardMaterial({
      map: this.oasisAwningTex,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.03,
    });
    this.oasisGrassMat = new THREE.MeshStandardMaterial({
      map: this.oasisGrassTex,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.02,
    });
    this.oasisWaterMat = new THREE.MeshStandardMaterial({
      color: '#1eb2b8',
      roughness: 0.1,
      metalness: 0.12,
      transparent: true,
      opacity: 0.84,
      envMapIntensity: 0.35,
      side: THREE.DoubleSide,
    });
    this.palmBarkMat = new THREE.MeshStandardMaterial({
      map: this.palmBarkTex,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.02,
    });
    this.palmFrondMat = new THREE.MeshStandardMaterial({
      map: this.palmFrondTex,
      alphaTest: 0.45,
      roughness: 0.86,
      metalness: 0.0,
      side: THREE.DoubleSide,
      shadowSide: THREE.DoubleSide,
      envMapIntensity: 0.03,
    });
    this.palmFrond3dMat = applyMicroDetailPbr(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.78,
        metalness: 0.0,
        side: THREE.DoubleSide,
        shadowSide: THREE.DoubleSide,
        envMapIntensity: 0.06,
      }),
      { normalStrength: 0.0, grainStrength: 0.0, windSwayStrength: 0.055 }
    );
    this.palmFrond3dMat.visible = false;
    this.oasisBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.palmSegGeo = new THREE.CylinderGeometry(0.42, 0.52, 2.2, 5, 1);
    this.palmFrondGeo = buildLowDefPalmFrondGeo();
    this.palmFrond3dGeo = bakedAssets.palmFrond3dGeo;
    this.coconutGeo = new THREE.DodecahedronGeometry(0.32, 0);
    this.oasisLanternMat = new THREE.MeshStandardMaterial({
      color: '#ffcf70',
      emissive: '#ff9d2e',
      emissiveIntensity: 1.5,
      roughness: 0.45,
      metalness: 0.0,
    });
    this.waterfallTex = createLowResWaterfallTex();
    this.waterfallTex.repeat.set(2.5, 2.2);
    this.waterfallMat = new THREE.MeshStandardMaterial({
      map: this.waterfallTex,
      color: '#d8ffff',
      emissive: '#1f8f99',
      emissiveIntensity: 0.35,
      roughness: 0.14,
      metalness: 0.05,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.waterfallMistMat = new THREE.MeshBasicMaterial({
      map: this.textures.dustPuffMap,
      color: '#d8f9fc',
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.bridgePlankTex = createLowResBridgePlankTex();
    this.bridgePlankMat = new THREE.MeshStandardMaterial({
      map: this.bridgePlankTex,
      roughness: 0.9,
      metalness: 0.03,
      envMapIntensity: 0.04,
    });
    this.bridgeTimberMat = new THREE.MeshStandardMaterial({
      color: '#52341c',
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.03,
    });

    this.mesaGeo = bakedAssets.mesaNearGeo;
    this.mesaMidGeo = bakedAssets.mesaMidGeo;
    this.spireGeo = bakedAssets.spireNearGeo;
    this.spireMidGeo = bakedAssets.spireMidGeo;
    this.archGeo = bakedAssets.archNearGeo;
    this.archMidGeo = bakedAssets.archMidGeo;
    this.bushGeo = new THREE.DodecahedronGeometry(0.95, 1);
    this.shrubDesert3dGeo = bakedAssets.shrubDesert3dGeo;
    this.shrubOasis3dGeo = bakedAssets.shrubOasis3dGeo;
    this.grassDesert3dGeo = bakedAssets.grassDesert3dGeo;
    this.grassOasis3dGeo = bakedAssets.grassOasis3dGeo;
    this.pebbleGeo = new THREE.DodecahedronGeometry(0.45, 1);
    this.saguaro1ArmGeo = bakedAssets.saguaro1ArmGeo;
    this.saguaro2ArmGeo = bakedAssets.saguaro2ArmGeo;
    this.barrelGeo = buildOilBarrelGeo();
    this.fireCardGeo = new THREE.PlaneGeometry(1.75, 2.75, 1, 6);
    this.fireCardGeo.translate(0, 1.375, 0);
    this.gatePostGeo = new THREE.CylinderGeometry(0.22, 0.28, 12.2, 8);
    this.gateStrutGeo = new THREE.CylinderGeometry(0.08, 0.08, 3.0, 6);
    this.gateFootingGeo = new THREE.BoxGeometry(2.6, 1.1, 2.6);
    this.gateBeamGeo = new THREE.BoxGeometry((ROAD_HALF_WIDTH + 1.8) * 2, 1.7, 0.42);
    this.gateStripeGeo = new THREE.BoxGeometry(2.6, 1.74, 0.46);
    this.stakeGeo = new THREE.BoxGeometry(0.22, 2.3, 0.22);
    this.signBoardGeo = new THREE.BoxGeometry(1.15, 0.72, 0.12);

    this.guardPostGeo = new THREE.BoxGeometry(0.28, 1.35, 0.28);
    this.guardRailGeo = new THREE.BoxGeometry(0.14, 0.26, 8.2);
    this.gasPadGeo = new THREE.BoxGeometry(28, 0.32, 34);
    this.gasPillarGeo = new THREE.CylinderGeometry(0.16, 0.18, 4.6, 8);
    this.gasCanopyGeo = new THREE.BoxGeometry(10.5, 0.65, 13.0);
    this.gasSignGeo = new THREE.BoxGeometry(0.3, 1.35, 11.4);
    this.gasPumpGeo = new THREE.BoxGeometry(0.85, 1.85, 0.72);
    this.gasStoreGeo = new THREE.BoxGeometry(9.6, 4.4, 14.5);
    this.gasStoreRoofGeo = new THREE.BoxGeometry(11.4, 0.5, 16.0);
    this.gasAwningGeo = new THREE.BoxGeometry(3.2, 0.25, 14.0);
    this.gasWindowGeo = new THREE.BoxGeometry(0.2, 1.8, 3.4);
    this.cliffMistGeo = new THREE.PlaneGeometry(76, 76);
    this.cliffMistGeo.rotateX(-Math.PI / 2);

    // Pre-build vertex-lit MeshLambertMaterial twins for 60 FPS Mobile material swapping
    const lambertTargets: THREE.MeshStandardMaterial[] = [
      this.sandMat,
      this.mesaMat,
      this.rockMat,
      this.woodMat,
      this.cactusMat,
      this.scrubMat,
      this.shrub3dMat,
      this.grass3dMat,
      this.asphaltMat,
      this.volcanicRockMat,
      this.volcanicBoulderMat,
      this.oasisSandstoneMat,
      this.oasisCutSandstoneMat,
      this.oasisTerracottaMat,
      this.oasisDoorMat,
      this.oasisAwningMat,
      this.oasisGrassMat,
      this.palmBarkMat,
      this.palmFrondMat,
      this.palmFrond3dMat,
      this.bridgePlankMat,
      this.bridgeTimberMat,
      this.guardrailMat,
      this.gasPadMat,
      this.gasStuccoMat,
      this.gasRoofMat,
    ];
    for (let i = 0; i < lambertTargets.length; i++) {
      const stdMat = lambertTargets[i];
      this.lambertTwins.set(stdMat, createFastLambertTwin(stdMat));
    }

    for (let i = 0; i < CHUNK_COUNT; i++) {
      const startZ = 64 - i * CHUNK_LENGTH;
      const chunk = this.createChunk(i, startZ);
      this.chunks.push(chunk);
      this.group.add(chunk.group);
    }
  }

  public getAllMaterials(): THREE.Material[] {
    return [
      this.sandMat,
      this.mesaMat,
      this.rockMat,
      this.woodMat,
      this.rustMetalMat,
      this.barrelMat,
      this.fireMat,
      this.cactusMat,
      this.scrubMat,
      this.shrub3dMat,
      this.grass3dMat,
      this.signYellowMat,
      this.bannerMat,
      this.bannerAltMat,
      this.waterMat,
      this.gasStuccoMat,
      this.gasRoofMat,
      this.gasPadMat,
      this.gasWindowMat,
      this.gasPumpMat,
      this.gasSignMat,
      this.guardrailMat,
      this.cliffMistMat,
      this.asphaltMat,
      this.volcanicRockMat,
      this.volcanicBoulderMat,
      this.obsidianMat,
      this.lavaMat,
      this.volcanoAshMat,
      this.oasisSandstoneMat,
      this.oasisCutSandstoneMat,
      this.oasisTerracottaMat,
      this.oasisDoorMat,
      this.oasisWindowMat,
      this.oasisWindowCoolMat,
      this.oasisAwningMat,
      this.oasisGrassMat,
      this.oasisWaterMat,
      this.palmBarkMat,
      this.palmFrondMat,
      this.palmFrond3dMat,
      this.oasisLanternMat,
      this.waterfallMat,
      this.waterfallMistMat,
      this.bridgePlankMat,
      this.bridgeTimberMat,
    ];
  }

  private createChunk(index: number, startZ: number): CanyonChunk {
    const group = new THREE.Group();
    const terrainGeo = new THREE.BufferGeometry();
    const cols = this.WIDTH_SEGS + 1;
    const rows = this.LENGTH_SEGS + 1;
    const vertCount = cols * rows;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const waterMasks = new Float32Array(vertCount);
    const indices: number[] = [];

    for (let r = 0; r < this.LENGTH_SEGS; r++) {
      for (let c = 0; c < this.WIDTH_SEGS; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = (r + 1) * cols + c;
        const e = d + 1;
        indices.push(a, b, d, b, e, d);
      }
    }

    terrainGeo.setIndex(indices);
    terrainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    terrainGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    terrainGeo.setAttribute('aWaterMask', new THREE.BufferAttribute(waterMasks, 1));

    const terrainMesh = new THREE.Mesh(terrainGeo, this.sandMat);
    terrainMesh.receiveShadow = true;
    terrainMesh.matrixAutoUpdate = false;
    terrainMesh.updateMatrix();
    terrainMesh.name = 'terrain';
    group.add(terrainMesh);

    const props = new THREE.Group();
    props.name = 'props';
    props.matrixAutoUpdate = false;
    props.updateMatrix();
    group.add(props);

    group.matrixAutoUpdate = false;
    group.updateMatrix();
    const chunk: CanyonChunk = {
      group,
      startZ,
      bounds: new THREE.Box3(),
      waterMesh: null,
      waterMeshes: [],
      waterSurfaceY: null,
      barrelFires: [],
      foliageMeshes: [],
      foliage3dMeshes: [],
      foliage2dMeshes: [],
      treeShadowMeshes: [],
      lodSwaps: [],
      matSwaps: [],
    };
    this.populateChunk(chunk, index);
    return chunk;
  }

  private populateChunk(chunk: CanyonChunk, seedIndex: number): void {
    const terrainMesh = chunk.group.getObjectByName('terrain') as THREE.Mesh;
    const geo = terrainMesh.geometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const col = geo.attributes.color as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const waterMaskAttr = geo.attributes.aWaterMask as THREE.BufferAttribute;

    const cols = this.WIDTH_SEGS + 1;
    const rows = this.LENGTH_SEGS + 1;
    const rand = seededRandom(1013 + seedIndex * 317);

    const cRoad = this._pRoad;
    const cRoadLight = this._pRoadLight;
    const cTrack = this._pTrack;
    const cTrackDark = this._pTrackDark;
    const cCreviceDark = this._pCreviceDark;
    const cShoulder = this._pShoulder;
    const cCliffCrevice = this._pCliffCrevice;
    const cCliffLow = this._pCliffLow;
    const cCliffMid = this._pCliffMid;
    const cCliffHigh = this._pCliffHigh;
    const cCaprock = this._pCaprock;
    const cAbyssDark = this._pAbyssDark;
    // Volcanic black asphalt / dark basalt stone palette with subtle glowing reddish-orange edge accents
    const vRoad = this._pvRoad;
    const vRoadLight = this._pvRoadLight;
    const vTrack = this._pvTrack;
    const vShoulder = this._pvShoulder;
    const vLavaAccent = this._pvLavaAccent;
    const vCliffLow = this._pvCliffLow;
    const vCliffMid = this._pvCliffMid;
    const vCliffHigh = this._pvCliffHigh;
    const vCliffCrevice = this._pvCliffCrevice;
    const vAbyss = this._pvAbyss;
    const tmpCol = this._pTmpCol;
    const volCol = this._pVolCol;
    const oRoad = this._poRoad;
    const oRoadKerb = this._poRoadKerb;
    const oSand = this._poSand;
    const oGrass = this._poGrass;
    const oCol = this._poCol;

    const chunkMidZ = chunk.startZ - CHUNK_LENGTH * 0.5;
    const volMid = volcanicBlendAt(chunkMidZ);
    const oasisMid = oasisBlendAt(chunkMidZ);
    const brMid = bridgeInfoAt(chunkMidZ);
    terrainMesh.material = volMid >= 0.45 ? this.asphaltMat : this.sandMat;

    let chunkWaterInfo: WaterBasinInfo | null = null;

    for (let r = 0; r < rows; r++) {
      const v = r / this.LENGTH_SEGS;
      const worldZ = chunk.startZ - v * CHUNK_LENGTH;
      const cx = trackCenterX(worldZ);
      const baseH = roadHeightAt(worldZ);
      const volV = volcanicBlendAt(worldZ);
      const oasisV = oasisBlendAt(worldZ);
      const wf = getOasisWaterfallAt(worldZ);
      const br = bridgeInfoAt(worldZ);
      const brDistFromCenter = Math.abs(worldZ - br.centerZ);
      const brPitT =
        br.weight > 0.01
          ? smoothstep(BRIDGE_LEN * 0.5 + 1.0, BRIDGE_LEN * 0.5 - 12.0, brDistFromCenter)
          : 0;
      const water = waterBasinAt(worldZ);
      if (water.active && water.dipWeight > 0.05 && !chunkWaterInfo) {
        chunkWaterInfo = water;
      }
      const zones = getRoadsideZones(worldZ);

      for (let c = 0; c < cols; c++) {
        const u = c / this.WIDTH_SEGS;
        const s = (u - 0.5) * 2;
        const lateral = Math.sign(s) * Math.pow(Math.abs(s), 1.32) * this.HALF_SPAN;
        const worldX = cx + lateral;
        const adx = Math.abs(lateral);
        const side = lateral >= 0 ? 1 : -1;

        let y = baseH;
        if (adx <= ROAD_HALF_WIDTH) {
          const rutInner = Math.exp(-Math.pow((adx - 6.2) / 2.2, 2)) * -0.09;
          const rutOuter = Math.exp(-Math.pow((adx - 13.8) / 2.4, 2)) * -0.08;
          const bermMid = Math.exp(-Math.pow((adx - 10.0) / 1.5, 2)) * 0.045;
          const centerCrown = Math.exp(-Math.pow(adx / 4.2, 2)) * 0.08;
          const roadNoise = fbm2D(worldX * 0.06, worldZ * 0.05, 3, 19) * 0.055;
          const sandRipple = Math.sin(worldZ * 0.46 + roadNoise * 12) * 0.022;
          const detail = roadDetailAt(lateral, worldZ);
          y = baseH + rutInner + rutOuter + bermMid + centerCrown + roadNoise + sandRipple - detail.depth;

          const rutBlend = Math.min(
            1,
            Math.exp(-Math.pow((adx - 6.2) / 2.0, 2)) + Math.exp(-Math.pow((adx - 13.8) / 2.2, 2))
          );
          const windPatch = fbm2D(worldX * 0.045, worldZ * 0.032, 3, 37) * 0.5 + 0.5;
          const gritNoise = fbm2D(worldX * 0.16, worldZ * 0.14, 2, 71) * 0.5 + 0.5;
          tmpCol.copy(cRoad).lerp(cRoadLight, windPatch * 0.42);
          tmpCol.lerp(cShoulder, gritNoise * 0.14);
          tmpCol.lerp(cTrack, rutBlend * 0.72);
          if (rutBlend > 0.65) {
            tmpCol.lerp(cTrackDark, (rutBlend - 0.65) * 0.65);
          }
          if (detail.potholeMask > 0.01) {
            tmpCol.lerp(cCreviceDark, detail.potholeMask * 0.88);
          }
          if (detail.creviceMask > 0.01) {
            tmpCol.lerp(cCreviceDark, detail.creviceMask * 0.92);
          }
          if (adx > ROAD_HALF_WIDTH - 3.6) {
            const edgeT = (adx - (ROAD_HALF_WIDTH - 3.6)) / 3.6;
            tmpCol.lerp(cShoulder, edgeT * edgeT * 0.92);
          }

          if (volV > 0.001) {
            volCol.copy(vRoad).lerp(vRoadLight, windPatch * 0.45);
            volCol.lerp(vTrack, rutBlend * 0.65);
            if (detail.potholeMask > 0.01) {
              volCol.lerp(vTrack, detail.potholeMask * 0.85);
            }
            if (detail.creviceMask > 0.01) {
              // Glowing reddish-orange magma peeking through asphalt cracks
              volCol.lerp(vLavaAccent, detail.creviceMask * 0.55);
            }
            if (adx > ROAD_HALF_WIDTH - 3.8) {
              const edgeT = (adx - (ROAD_HALF_WIDTH - 3.8)) / 3.8;
              volCol.lerp(vShoulder, edgeT * 0.8);
              volCol.lerp(vLavaAccent, Math.pow(edgeT, 3.0) * 0.58);
            }
            tmpCol.lerp(volCol, volV);
          }

          if (oasisV > 0.001) {
            oCol.copy(oRoad).lerp(oRoadKerb, adx > ROAD_HALF_WIDTH - 2.6 ? 0.85 : windPatch * 0.25);
            tmpCol.lerp(oCol, oasisV);
          }
          if (brPitT > 0.001) {
            // Drop rendered terrain into deep canyon chasm beneath the straight wooden bridge deck
            y = THREE.MathUtils.lerp(y, br.deckY - 28.0, brPitT);
            tmpCol.lerp(cAbyssDark, brPitT * 0.78);
          }
        } else {
          const edge = adx - ROAD_HALF_WIDTH;
          const sideFlat = side === zones.flatSide ? zones.flatWeight : 0;
          const sideCliff = side === zones.cliffSide ? zones.cliffWeight : 0;

          let canyonY: number;
          const canyonCol = this._pCanyonCol;

          if (edge < 5.0) {
            const t = edge / 5.0;
            const drift = fbm2D(worldX * 0.08, worldZ * 0.07, 3, 107) * 0.85 * t;
            canyonY = baseH + t * t * 2.6 + drift;
            const ao = Math.sin(t * Math.PI) * 0.14;
            canyonCol.copy(cShoulder).lerp(cCliffLow, t * 0.76).lerp(cCliffCrevice, ao);
          } else {
            const wallT = edge - 5.0;
            const warpX = worldX * 0.038 + fbm2D(worldX * 0.02, worldZ * 0.02, 2, 149) * 0.9;
            const warpZ = worldZ * 0.034;
            const ridge = ridgedFbm2D(warpX, warpZ, 4, 173);
            const fbmWall = fbm2D(worldX * 0.065, worldZ * 0.055, 3, 211);
            const rise = Math.tanh(wallT / 13.0) * 16.5;
            const ledge =
              Math.sin((Math.min(wallT, 28) + fbmWall * 3.5) * 0.42) * 0.95 +
              Math.sin(Math.min(wallT, 28) * 0.95) * 0.34;
            const erosion = ((ridge - 0.35) * 5.2 + fbmWall * 2.1) * Math.min(1, wallT / 6.0);
            canyonY = baseH + 2.6 + rise + ledge + erosion;

            const strataWarp = fbm2D(worldX * 0.04, worldZ * 0.03, 2, 241) * 1.4;
            const strata = Math.sin((canyonY + strataWarp) * 0.68) * 0.5 + 0.5;
            const gullyAO = Math.max(0, 0.58 - ridge) * 0.75;
            if (canyonY > baseH + 17.6) {
              canyonCol.copy(cCliffHigh).lerp(cCaprock, Math.min(1, (canyonY - (baseH + 17.6)) / 3.0));
            } else if (strata < 0.36) {
              canyonCol.copy(cCliffMid).lerp(cCliffLow, strata / 0.36);
            } else {
              canyonCol.copy(cCliffLow).lerp(cCliffHigh, (strata - 0.36) / 0.64);
            }
            canyonCol.lerp(cCliffCrevice, gullyAO);
          }

          y = canyonY;
          tmpCol.copy(canyonCol);

          if (sideFlat > 0.001) {
            const flatRipple = fbm2D(worldX * 0.05, worldZ * 0.05, 2, 83) * 0.25;
            const flatY = baseH + 0.35 + flatRipple;
            y = THREE.MathUtils.lerp(y, flatY, sideFlat);
            tmpCol.lerp(cRoad, sideFlat * 0.78);
          }

          if (sideCliff > 0.001) {
            const cragNoise = fbm2D(worldX * 0.09, worldZ * 0.09, 3, 277) * 1.8;
            const drop =
              edge < 2.2
                ? (edge / 2.2) * 0.35
                : 0.35 - 58.0 * (1 - Math.exp(-(edge - 2.2) / 9.0)) + cragNoise * Math.min(1, edge / 6);
            const cliffY = baseH + drop;
            y = THREE.MathUtils.lerp(y, cliffY, sideCliff);
            const abyssT = clamp01(-drop / 24.0);
            tmpCol.lerp(cCliffCrevice, sideCliff * 0.65).lerp(cAbyssDark, sideCliff * abyssT);
          }

          if (volV > 0.001) {
            // Carve a shallow molten lava trench along the volcanic road flanks so flowing lava rivers sit cleanly visible
            if (sideCliff < 0.25 && edge > 0.8 && edge < 11.5) {
              const trenchT = Math.sin(clamp01((edge - 0.8) / 10.7) * Math.PI);
              const trenchY = baseH - 0.35 + (1 - trenchT) * 0.6;
              y = THREE.MathUtils.lerp(y, trenchY, volV * trenchT * (1 - sideCliff));
            }
            const wallRelY = y - baseH;
            volCol.copy(vCliffMid);
            if (edge < 11.0) {
              // Glowing reddish-orange lava bank reflection hugging roadside basalt trench
              const bankGlow = Math.exp(-Math.pow((edge - 5.6) / 3.8, 2));
              volCol.copy(vCliffLow).lerp(vLavaAccent, bankGlow * 0.42);
            } else if (wallRelY > 14.0) {
              volCol.copy(vCliffLow).lerp(vCliffHigh, clamp01((wallRelY - 14.0) / 8.0));
            } else {
              const vein = ridgedFbm2D(worldX * 0.055, worldZ * 0.055, 2, 311);
              volCol.copy(vCliffMid).lerp(vCliffCrevice, Math.max(0, 0.5 - vein));
              if (vein > 0.78) {
                volCol.lerp(vLavaAccent, (vein - 0.78) * 1.4);
              }
            }
            if (sideCliff > 0.01) {
              volCol.lerp(vAbyss, sideCliff * 0.85);
            }
            tmpCol.lerp(volCol, volV);
          }
          if (oasisV > 0.001) {
            // Wide flat sandy desert city plaza extending far back for dense multi-row skyline
            if (sideCliff < 0.25) {
              const oasisPlazaY =
                edge < 58 ? baseH + 0.14 : baseH + 0.14 + Math.tanh((edge - 58) / 22) * 8.5;
              y = THREE.MathUtils.lerp(y, oasisPlazaY, oasisV * (1 - sideCliff));
            }
            oCol.copy(oSand);
            if (edge > 1.8 && edge < 14.5) {
              const grassBand = Math.sin(clamp01((edge - 1.8) / 12.7) * Math.PI);
              oCol.lerp(oGrass, grassBand * 0.85);
            }
            tmpCol.lerp(oCol, oasisV);
          }
          if (wf.active && wf.weight > 0.001) {
            if (side === wf.elevSide) {
              // Elevated sandstone bluff cradling the upper oasis pool
              const bluffT = smoothstep(3.0, 9.0, edge);
              const bluffY = baseH + 0.14 + bluffT * 13.5;
              y = THREE.MathUtils.lerp(y, bluffY, wf.weight);
              if (edge > 9.5 && edge < 42.0) {
                oCol.copy(oGrass).lerp(oSand, 0.18);
              } else {
                oCol.copy(cCliffLow).lerp(cCaprock, bluffT * 0.65);
              }
              tmpCol.lerp(oCol, wf.weight);
            } else {
              // Dramatic cliff chasm right inside the desert village
              const drop =
                edge < 2.2
                  ? 0.14
                  : 0.14 - 38.0 * (1 - Math.exp(-(edge - 2.2) / 5.2));
              const cliffY = baseH + drop;
              y = THREE.MathUtils.lerp(y, cliffY, wf.weight);
              const abyssT = clamp01(-drop / 22.0);
              oCol.copy(cCliffMid).lerp(cAbyssDark, abyssT * 0.88);
              tmpCol.lerp(oCol, wf.weight);
            }
          }
          if (brPitT > 0.001) {
            // Deep canyon gorge flanking the straight wooden bridge
            const wallSlope = edge < 24 ? br.deckY - 28.0 : br.deckY - 28.0 + Math.tanh((edge - 24) / 14) * 20.0;
            y = THREE.MathUtils.lerp(y, wallSlope, brPitT);
            const darkT = clamp01((br.deckY - y) / 22.0);
            tmpCol.lerp(cCliffMid, brPitT * 0.4).lerp(cAbyssDark, brPitT * darkT * 0.82);
          }
        }

        const idx = r * cols + c;
        pos.setXYZ(idx, worldX, y, worldZ);
        col.setXYZ(idx, tmpCol.r, tmpCol.g, tmpCol.b);
        uv.setXY(idx, (lateral + this.HALF_SPAN) / 14, -worldZ / 14);
        const submerge = water.active ? clamp01((water.surfaceY - y + 0.035) / 0.24) : 0;
        waterMaskAttr.setX(idx, submerge);
      }
    }

    pos.needsUpdate = true;
    col.needsUpdate = true;
    uv.needsUpdate = true;
    waterMaskAttr.needsUpdate = true;

    // Zero-allocation analytic finite-difference normals written straight into pre-allocated ring buffer
    const normAttr = geo.attributes.normal as THREE.BufferAttribute;
    const pArr = pos.array as Float32Array;
    const nArr = normAttr.array as Float32Array;
    for (let r = 0; r < rows; r++) {
      const r0 = r > 0 ? r - 1 : r;
      const r1 = r < rows - 1 ? r + 1 : r;
      for (let c = 0; c < cols; c++) {
        const c0 = c > 0 ? c - 1 : c;
        const c1 = c < cols - 1 ? c + 1 : c;
        const iL = (r * cols + c0) * 3;
        const iR = (r * cols + c1) * 3;
        const iD = (r0 * cols + c) * 3;
        const iU = (r1 * cols + c) * 3;
        const ax = pArr[iR] - pArr[iL];
        const ay = pArr[iR + 1] - pArr[iL + 1];
        const az = pArr[iR + 2] - pArr[iL + 2];
        const bx = pArr[iU] - pArr[iD];
        const by = pArr[iU + 1] - pArr[iD + 1];
        const bz = pArr[iU + 2] - pArr[iD + 2];
        let nx = ay * bz - az * by;
        let ny = az * bx - ax * bz;
        let nz = ax * by - ay * bx;
        if (ny < 0) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        const inv = 1 / Math.max(1e-6, Math.hypot(nx, ny, nz));
        const oi = (r * cols + c) * 3;
        nArr[oi] = nx * inv;
        nArr[oi + 1] = ny * inv;
        nArr[oi + 2] = nz * inv;
      }
    }
    normAttr.needsUpdate = true;
    geo.computeBoundingSphere();

    // Clear and dispose previous dynamic props group
    const props = chunk.group.getObjectByName('props') as THREE.Group;
    chunk.waterMesh = null;
    chunk.waterMeshes = [];
    chunk.barrelFires = [];
    chunk.foliageMeshes = [];
    chunk.foliage3dMeshes = [];
    chunk.foliage2dMeshes = [];
    chunk.treeShadowMeshes = [];
    chunk.lodSwaps = [];
    chunk.matSwaps = [];
    chunk.waterSurfaceY = null;
    while (props.children.length > 0) {
      const child = props.children.pop()!;
      child.traverse((node) => {
        if (node instanceof THREE.InstancedMesh) {
          node.dispose();
        } else if (node.userData?.disposeGeo && node instanceof THREE.Mesh) {
          node.geometry.dispose();
        }
      });
    }

    const chunkEndZ = chunk.startZ - CHUNK_LENGTH;
    const midZones = getRoadsideZones(chunkMidZ);
    const isVolcanicChunk = volMid >= 0.35;
    const isBridgeChunk = brMid.isDeck || brMid.weight > 0.35;
    const isOasisChunk = oasisMid >= 0.35 && !isBridgeChunk;

    // 0-Bridge. Straight wooden trestle bridge spanning the canyon gorge right after the desert village
    const brSpan = bridgeInfoAt(chunkMidZ);
    if (brSpan.weight > 0.05) {
      const bStartZ = -(Math.abs(brSpan.centerZ) - BRIDGE_LEN * 0.5);
      const bEndZ = -(Math.abs(brSpan.centerZ) + BRIDGE_LEN * 0.5);
      const segStartZ = Math.min(chunk.startZ, bStartZ);
      const segEndZ = Math.max(chunkEndZ, bEndZ);
      if (segStartZ - segEndZ > 1.0) {
        const bridgeSeg = this.buildWoodenBridgeSegment(
          brSpan.straightX,
          brSpan.deckY,
          segStartZ,
          segEndZ,
          bStartZ,
          bEndZ
        );
        props.add(bridgeSeg);
      }
    }

    // 0A. Shallow flooded canyon water plane whenever chunk enters a water wash basin
    if (chunkWaterInfo) {
      const wGeo = new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2 + 12, CHUNK_LENGTH + 2, 16, 12);
      wGeo.rotateX(-Math.PI / 2);
      const wPos = wGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < wPos.count; i++) {
        const lx = wPos.getX(i);
        const lz = wPos.getZ(i);
        const wz = chunkMidZ + lz;
        wPos.setX(i, trackCenterX(wz) + lx);
      }
      wPos.needsUpdate = true;
      wGeo.computeVertexNormals();
      const waterMesh = new THREE.Mesh(wGeo, this.waterMat);
      waterMesh.position.set(0, chunkWaterInfo.surfaceY, chunkMidZ);
      waterMesh.receiveShadow = true;
      waterMesh.renderOrder = -1;
      waterMesh.visible = this.waterPuddlesEnabled;
      waterMesh.userData = { disposeGeo: true, noBatch: true };
      props.add(waterMesh);
      chunk.waterMesh = waterMesh;
      chunk.waterMeshes.push(waterMesh);
      chunk.waterSurfaceY = chunkWaterInfo.surfaceY;
    }

    // 0A-Volcanic. Flowing molten lava channels hugging both sides of the black asphalt highway
    if (volMid >= 0.25) {
      for (const side of [-1, 1]) {
        if (side === midZones.cliffSide && midZones.cliffWeight > 0.35) continue;
        const lGeo = new THREE.PlaneGeometry(8.8, CHUNK_LENGTH + 4, 4, 16);
        lGeo.rotateX(-Math.PI / 2);
        const lPos = lGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < lPos.count; i++) {
          const lx = lPos.getX(i);
          const lz = lPos.getZ(i);
          const wz = chunkMidZ + lz;
          const cx = trackCenterX(wz);
          const bankDist = ROAD_HALF_WIDTH + 5.6 + lx;
          const lat = side * bankDist;
          lPos.setX(i, cx + lat);
          lPos.setY(i, roadHeightAt(wz) + 0.36 + Math.sin(wz * 0.14 + side) * 0.05);
        }
        lPos.needsUpdate = true;
        lGeo.computeVertexNormals();
        const lavaRiver = new THREE.Mesh(lGeo, this.lavaMat);
        lavaRiver.position.set(0, 0, chunkMidZ);
        lavaRiver.userData = { disposeGeo: true };
        props.add(lavaRiver);

        // Glowing reddish-orange lava accent strip tucked along the black asphalt shoulder edge
        const sGeo = new THREE.PlaneGeometry(1.4, CHUNK_LENGTH + 2, 1, 14);
        sGeo.rotateX(-Math.PI / 2);
        const sPos = sGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < sPos.count; i++) {
          const lx = sPos.getX(i);
          const lz = sPos.getZ(i);
          const wz = chunkMidZ + lz;
          const cx = trackCenterX(wz);
          sPos.setX(i, cx + side * (ROAD_HALF_WIDTH - 0.55) + lx);
          sPos.setY(i, roadHeightAt(wz) + 0.14);
        }
        sPos.needsUpdate = true;
        const accentStrip = new THREE.Mesh(sGeo, this.lavaMat);
        accentStrip.position.set(0, 0, chunkMidZ);
        accentStrip.userData = { disposeGeo: true };
        props.add(accentStrip);
      }
    }

    // 0A-Oasis. Shimmering turquoise oasis pools, grass borders, AND dramatic elevated oasis waterfall landmarks
    if (isOasisChunk) {
      for (const side of [-1, 1]) {
        if (side === midZones.cliffSide && midZones.cliffWeight > 0.3) continue;
        const wfMidCheck = getOasisWaterfallAt(chunkMidZ);
        if (wfMidCheck.active && wfMidCheck.weight > 0.25) continue;
        const hasPool = (seedIndex + (side > 0 ? 1 : 0)) % 3 !== 0;
        if (!hasPool) continue;
        const poolLen = CHUNK_LENGTH * 0.72;
        const oGeo = new THREE.PlaneGeometry(5.6, poolLen, 2, 8);
        oGeo.rotateX(-Math.PI / 2);
        const oPos = oGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < oPos.count; i++) {
          const lx = oPos.getX(i);
          const lz = oPos.getZ(i);
          const wz = chunkMidZ + lz;
          oPos.setX(i, trackCenterX(wz) + side * (ROAD_HALF_WIDTH + 5.2) + lx);
          oPos.setY(i, roadHeightAt(wz) + 0.22);
        }
        oPos.needsUpdate = true;
        oGeo.computeVertexNormals();
        const pool = new THREE.Mesh(oGeo, this.oasisWaterMat);
        pool.position.set(0, 0, chunkMidZ);
        pool.userData = { disposeGeo: true };
        props.add(pool);

        const gGeo = new THREE.PlaneGeometry(8.2, poolLen + 3, 2, 8);
        gGeo.rotateX(-Math.PI / 2);
        const gPos = gGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < gPos.count; i++) {
          const lx = gPos.getX(i);
          const lz = gPos.getZ(i);
          const wz = chunkMidZ + lz;
          gPos.setX(i, trackCenterX(wz) + side * (ROAD_HALF_WIDTH + 5.2) + lx);
          gPos.setY(i, roadHeightAt(wz) + 0.17);
        }
        gPos.needsUpdate = true;
        const grassStrip = new THREE.Mesh(gGeo, this.oasisGrassMat);
        grassStrip.position.set(0, 0, chunkMidZ);
        grassStrip.receiveShadow = true;
        grassStrip.userData = { disposeGeo: true };
        props.add(grassStrip);
      }

      // Spawn the elevated oasis -> waterfall -> toggleable road puddle -> cliff drop waterfall landmark once per centerZ
      const wfCenterCheck = getOasisWaterfallAt(chunkMidZ);
      if (
        wfCenterCheck.active &&
        wfCenterCheck.centerZ <= chunk.startZ &&
        wfCenterCheck.centerZ > chunkEndZ
      ) {
        const { group: wfGroup, puddleMesh } = this.buildOasisWaterfallLandmark(wfCenterCheck, seedIndex);
        props.add(wfGroup);
        props.add(puddleMesh);
        chunk.waterMeshes.push(puddleMesh);
        if (!chunk.waterMesh) {
          chunk.waterMesh = puddleMesh;
          chunk.waterSurfaceY = roadHeightAt(wfCenterCheck.centerZ) + OASIS_PUDDLE_DEPTH;
        }
      }
    }

    // 0B. Protective rusted roadside guardrails along open Gas Station clearings & Cliff edges
    for (let gz = chunk.startZ - 4; gz > chunkEndZ; gz -= 8) {
      const zZones = getRoadsideZones(gz);
      const cx = trackCenterX(gz);
      const slope = trackSlopeX(gz);
      const yaw = Math.atan(slope);

      for (const side of [-1, 1]) {
        const isGasEdge = side === zZones.flatSide && zZones.flatWeight > 0.25;
        const isCliffEdge = side === zZones.cliffSide && zZones.cliffWeight > 0.22;
        if (!isGasEdge && !isCliffEdge) continue;

        const bx = cx + side * (ROAD_HALF_WIDTH + 0.95);
        const by = roadHeightAt(gz);
        const railGroup = new THREE.Group();
        railGroup.position.set(bx, by, gz);
        railGroup.rotation.y = yaw;

        const post = new THREE.Mesh(this.guardPostGeo, this.guardrailMat);
        post.position.y = 0.62;
        post.castShadow = false;
        const railTop = new THREE.Mesh(this.guardRailGeo, this.guardrailMat);
        railTop.position.y = 0.98;
        railTop.castShadow = false;
        const railMid = new THREE.Mesh(this.guardRailGeo, this.guardrailMat);
        railMid.position.y = 0.56;
        railMid.castShadow = false;
        railGroup.add(post, railTop, railMid);
        props.add(railGroup);
      }
    }

    // 0C. Gas Station in desert, massive Erupting Volcano in volcanic, OR Oasis Village Plaza with Well in desert city
    if (midZones.flatCenterZ <= chunk.startZ && midZones.flatCenterZ > chunkEndZ) {
      const gz = midZones.flatCenterZ;
      const side = midZones.flatSide;
      if (isVolcanicChunk) {
        const heroScale = 1.18;
        const heroBaseR = 110 * heroScale;
        const vx = clearRoadSideX(gz, side, heroBaseR, 26);
        const vy = roadHeightAt(gz) - 6.0;
        const heroVolcano = this.buildEruptingVolcano(heroScale);
        heroVolcano.position.set(vx, vy, gz);
        heroVolcano.rotation.y = rand() * Math.PI * 2;
        props.add(heroVolcano);
      } else if (isOasisChunk) {
        const px = clearRoadSideX(gz, side, 16, 16);
        if (!isOasisBuildingOnCliff(px, gz, side, 5.6, 5.6)) {
          const py = minFootprintGroundY(px, gz, 5.6, 5.6);
          const well = this.buildOasisWell();
          well.position.set(px, py, gz);
          props.add(well);
        }
      } else {
        const gx = trackCenterX(gz) + side * (ROAD_HALF_WIDTH + 18.5);
        const gy = roadHeightAt(gz) + 0.35;
        const station = this.buildGasStation(side);
        station.position.set(gx, gy, gz);
        station.rotation.y = Math.atan(trackSlopeX(gz));
        props.add(station);
      }
    }

    // 0C-Oasis. Dense multi-row Minecraft-style Desert City hugging the road with tall churches & citadel towers
    if (isOasisChunk) {
      for (const side of [-1, 1]) {
        // Row 1: Close bustling streetfront (houses, market stalls, townhouses right beside the highway!)
        for (let b = 0; b < 4; b++) {
          const bz = chunk.startZ - 8 - b * 16 + (rand() - 0.5) * 3.5;
          const bwf = getOasisWaterfallAt(bz);
          if (bwf.active && bwf.weight > 0.25 && side === bwf.elevSide && Math.abs(bz - bwf.centerZ) < 32) {
            continue;
          }
          const roll = rand();
          const margin = 2.2 + rand() * 3.2;
          const bx = clearRoadSideX(bz, side, 4.6, margin);
          if (isOasisBuildingOnCliff(bx, bz, side, 5.4, 5.6)) continue;
          const obj =
            roll < 0.24
              ? this.buildMarketStall()
              : roll < 0.48
                ? this.buildMinecraftHouse(0)
                : roll < 0.74
                  ? this.buildMinecraftHouse(1)
                  : roll < 0.9
                    ? this.buildTallHouse()
                    : this.buildMinecraftHouse(2);
          const by = minFootprintGroundY(bx, bz, 5.4, 5.6);
          obj.position.set(bx, by, bz);
          obj.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
          props.add(obj);
          if (roll >= 0.24) {
            chunk.barrelFires.push(
              new THREE.Vector3(bx + (side > 0 ? -4.2 : 4.2), by + 4.1, bz)
            );
          }
        }

        // Row 2: Dense mid-city residential blocks, watchtowers & courtyards directly behind the streetfront
        for (let b = 0; b < 3; b++) {
          const bz = chunk.startZ - 11 - b * 21 + (rand() - 0.5) * 4.5;
          const bwf = getOasisWaterfallAt(bz);
          const onElevPool = bwf.active && side === bwf.elevSide && Math.abs(bz - bwf.centerZ) < 28;
          if (onElevPool) continue;
          const roll = rand();
          const margin = 14.5 + rand() * 5.0;
          const bx = clearRoadSideX(bz, side, 6.4, margin);
          if (isOasisBuildingOnCliff(bx, bz, side, 5.6, 5.6)) continue;
          const obj =
            roll < 0.28
              ? this.buildTallHouse()
              : roll < 0.56
                ? this.buildMinecraftHouse(1)
                : roll < 0.8
                  ? this.buildMinecraftHouse(2)
                  : this.buildMinecraftHouse(0);
          const by = minFootprintGroundY(bx, bz, 5.6, 5.6);
          obj.position.set(bx, by, bz);
          obj.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
          props.add(obj);
        }

        // Row 3: Towering city skyline (Desert Churches/Cathedrals, Grand Citadel Towers & Tall Keeps)
        for (let b = 0; b < 2; b++) {
          const bz = chunk.startZ - 16 - b * 32 + (rand() - 0.5) * 6.0;
          const roll = rand();
          const margin = 28.5 + rand() * 9.5;
          const bx = clearRoadSideX(bz, side, 8.8, margin);
          if (isOasisBuildingOnCliff(bx, bz, side, 7.0, 8.2)) continue;
          const obj =
            roll < 0.36
              ? this.buildDesertChurch()
              : roll < 0.68
                ? this.buildGrandTower()
                : this.buildTallHouse();
          const by = minFootprintGroundY(bx, bz, 7.0, 8.2);
          obj.position.set(bx, by, bz);
          obj.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
          props.add(obj);
        }
      }
    }

    // Distant second erupting volcano peak looming off to the side of the volcanic highway corridor
    if (isVolcanicChunk && seedIndex % 2 === 0 && midZones.flatWeight < 0.25) {
      const vz = chunkMidZ - 12;
      const side = seedIndex % 4 === 0 ? -1 : 1;
      if (!(side === midZones.cliffSide && midZones.cliffWeight > 0.2)) {
        const vScale = 0.92 + rand() * 0.3;
        const vBaseR = 110 * vScale;
        const vx = clearRoadSideX(vz, side, vBaseR, 34);
        const vy = roadHeightAt(vz) - 10;
        const volcano = this.buildEruptingVolcano(vScale);
        volcano.position.set(vx, vy, vz);
        volcano.rotation.y = rand() * Math.PI * 2;
        props.add(volcano);
      }
    }

    // 0D. Smoky abyss mist layers floating down inside the bottomless cliff pit
    if (midZones.cliffWeight > 0.35) {
      const side = midZones.cliffSide;
      const mx = trackCenterX(chunkMidZ) + side * (ROAD_HALF_WIDTH + 34);
      const my = roadHeightAt(chunkMidZ);
      const mistA = new THREE.Mesh(this.cliffMistGeo, this.cliffMistMat);
      mistA.position.set(mx, my - 11.5, chunkMidZ);
      const mistB = new THREE.Mesh(this.cliffMistGeo, this.cliffMistMat);
      mistB.position.set(mx + side * 8, my - 23.0, chunkMidZ - 6);
      mistB.scale.setScalar(1.3);
      props.add(mistA, mistB);
    }

    // 1. Sandstone mesas & spires pushed clear of the road (omitted near gas stations, cliffs, oasis city, and bridge)
    for (const side of [-1, 1]) {
      if (isOasisChunk || isBridgeChunk) continue;
      const numFormations = 2 + Math.floor(rand() * 2);
      for (let i = 0; i < numFormations; i++) {
        const z = chunk.startZ - rand() * CHUNK_LENGTH;
        const zZones = getRoadsideZones(z);
        if (
          (side === zZones.flatSide && zZones.flatWeight > 0.12) ||
          (side === zZones.cliffSide && zZones.cliffWeight > 0.12)
        ) {
          continue;
        }
        const groundY = roadHeightAt(z);

        const isMesa = rand() > 0.38;
        const rockMatToUse = isVolcanicChunk ? this.volcanicRockMat : this.mesaMat;
        const rock = new THREE.Mesh(
          isVolcanicChunk && rand() > 0.55 ? this.volcanoGeo : isMesa ? this.mesaGeo : this.spireGeo,
          rockMatToUse
        );
        const isMiniVolc = rock.geometry === this.volcanoGeo;
        const sx = isMiniVolc ? 0.52 + rand() * 0.38 : 0.85 + rand() * 1.1;
        const sy = isMiniVolc ? 0.48 + rand() * 0.42 : 0.7 + rand() * 0.85;
        const sz = isMiniVolc ? 0.52 + rand() * 0.38 : 0.85 + rand() * 1.1;
        const halfH = isMiniVolc ? 46 * sy : isMesa ? 22 * sy : 18 * sy;
        // volcanoGeo flares out to ~110m radius at scale 1.0 (not 20m like mesaGeo!)
        const maxRadius = (isMiniVolc ? 110 : isMesa ? 20 : 9.5) * Math.max(sx, sz);

        const x = isMiniVolc
          ? clearRoadSideX(z, side, maxRadius, 22 + rand() * 24)
          : trackCenterX(z) + side * (ROAD_HALF_WIDTH + maxRadius + 14 + rand() * 24);

        rock.scale.set(sx, sy, sz);
        rock.position.set(x, groundY + halfH - 8, z);
        rock.rotation.y = rand() * Math.PI * 2;
        rock.castShadow = false;
        rock.receiveShadow = true;
        props.add(rock);
      }
    }

    // 2. Natural sandstone arch across standard canyon sections (skip over gas stations, cliffs, oasis city & bridge)
    if (!isOasisChunk && !isBridgeChunk && seedIndex > 0 && seedIndex % 3 === 1 && midZones.flatWeight < 0.1 && midZones.cliffWeight < 0.1) {
      const archZ = chunkMidZ;
      const archX = trackCenterX(archZ);
      const arch = new THREE.Mesh(this.archGeo, isVolcanicChunk ? this.volcanicBoulderMat : this.rockMat);
      arch.position.set(archX, roadHeightAt(archZ) - 4.5, archZ);
      arch.scale.set(1.0 + rand() * 0.16, 0.86 + rand() * 0.14, 1.45);
      arch.rotation.y = (rand() - 0.5) * 0.3;
      arch.castShadow = !this.mobile60fps;
      arch.receiveShadow = true;
      props.add(arch);
    }

    // 3. Rusted wasteland steel war-gate with flaming oil-barrel braziers (skipped in peaceful oasis city & bridge)
    if (!isOasisChunk && !isBridgeChunk && seedIndex % 4 === 2 && midZones.flatWeight < 0.15 && midZones.cliffWeight < 0.15) {
      const gateZ = chunk.startZ - CHUNK_LENGTH * 0.35;
      const gx = trackCenterX(gateZ);
      const gy = roadHeightAt(gateZ);
      const gateGroup = new THREE.Group();
      gateGroup.position.set(gx, gy, gateZ);

      for (const side of [-1, 1]) {
        const tx = side * (ROAD_HALF_WIDTH + 1.0);
        const footing = new THREE.Mesh(this.gateFootingGeo, this.rockMat);
        footing.position.set(tx, 0.45, 0);
        gateGroup.add(footing);

        for (const cxOff of [-0.72, 0.72]) {
          for (const czOff of [-0.72, 0.72]) {
            const leg = new THREE.Mesh(this.gatePostGeo, this.rustMetalMat);
            leg.position.set(tx + cxOff, 6.0, czOff);
            leg.castShadow = false;
            gateGroup.add(leg);
          }
        }
        for (let level = 0; level < 4; level++) {
          const ly = 2.0 + level * 2.6;
          const diag = new THREE.Mesh(this.gateStrutGeo, this.rustMetalMat);
          diag.position.set(tx, ly, 0.72);
          diag.rotation.z = level % 2 === 0 ? 0.72 : -0.72;
          const diagBack = diag.clone();
          diagBack.position.z = -0.72;
          const rung = new THREE.Mesh(this.gateStrutGeo, this.rustMetalMat);
          rung.position.set(tx, ly + 1.1, 0.72);
          rung.rotation.z = Math.PI / 2;
          rung.scale.set(1, 0.52, 1);
          gateGroup.add(diag, diagBack, rung);
        }
      }

      const beam = new THREE.Mesh(this.gateBeamGeo, this.bannerMat);
      beam.position.set(0, 10.9, 0);
      beam.castShadow = false;
      gateGroup.add(beam);
      const flangeTop = new THREE.Mesh(this.gateBeamGeo, this.rustMetalMat);
      flangeTop.position.set(0, 11.88, 0);
      flangeTop.scale.set(1.01, 0.16, 1.8);
      flangeTop.castShadow = false;
      const flangeBot = flangeTop.clone();
      flangeBot.position.y = 9.92;
      gateGroup.add(flangeTop, flangeBot);

      for (let k = -7; k <= 7; k++) {
        if (Math.abs(k) % 2 === 1) {
          const stripe = new THREE.Mesh(this.gateStripeGeo, this.bannerAltMat);
          stripe.position.set(k * 2.9, 10.9, 0);
          gateGroup.add(stripe);
        }
      }

      for (const side of [-1, 1]) {
        const bx = side * (ROAD_HALF_WIDTH + 1.0);
        const drum = new THREE.Mesh(this.barrelGeo, this.barrelMat);
        drum.scale.set(1.2, 0.72, 1.2);
        drum.position.set(bx, 12.6, 0);
        gateGroup.add(drum);
        for (let f = 0; f < 3; f++) {
          const card = new THREE.Mesh(this.fireCardGeo, this.fireMat);
          card.position.set(bx, 13.05, 0);
          card.rotation.y = (f * Math.PI) / 3;
          card.scale.set(1.18, 1.25, 1.18);
          card.renderOrder = 3;
          gateGroup.add(card);
        }
      }

      props.add(gateGroup);
    }

    // 4. Roadside warning stakes & flaming oil-barrel beacons (shifted cleanly inside shoulders away from cliffs)
    for (let k = 0; k < 4; k++) {
      const z = chunk.startZ - k * (CHUNK_LENGTH / 4) - 8;
      const slope = trackSlopeX(z);
      const cx = trackCenterX(z);
      const zZones = getRoadsideZones(z);
      let side = slope > 0.08 ? -1 : slope < -0.08 ? 1 : k % 2 === 0 ? -1 : 1;
      if (side === zZones.cliffSide && zZones.cliffWeight > 0.25) {
        side = -side;
      }
      const sx = cx + side * (ROAD_HALF_WIDTH + 1.1);
      const sy = groundHeightAt(sx, z);

      if (isBridgeChunk) continue;
      if (isOasisChunk) {
        const zWf = getOasisWaterfallAt(z);
        if (zWf.active && zWf.weight > 0.25 && Math.abs(z - zWf.centerZ) < 28) continue;
        // Periodically arch lush low-def palm trees halfway across the road forming overhead shade canopies
        const shouldArch = k === 1 || (k === 3 && seedIndex % 2 === 0);
        if (shouldArch) {
          const archPalm = this.buildLowDefPalmTree(seedIndex * 19 + k * 13, 1.05 + rand() * 0.16, 'arch');
          const px = cx + side * (ROAD_HALF_WIDTH + 2.6);
          archPalm.position.set(px, roadHeightAt(z) + 0.14, z);
          // Rotate local +X lean straight inward over the highway
          archPalm.rotation.y = side > 0 ? Math.PI : 0;
          props.add(archPalm);

          // Sometimes pair an arching palm on the opposite side to frame a full oasis canopy tunnel
          if (k === 1 && seedIndex % 2 === 1) {
            const oppSide = -side;
            const oppPalm = this.buildLowDefPalmTree(seedIndex * 31 + k * 17, 1.0 + rand() * 0.14, 'arch');
            const ox = cx + oppSide * (ROAD_HALF_WIDTH + 2.6);
            oppPalm.position.set(ox, roadHeightAt(z) + 0.14, z - 2.5);
            oppPalm.rotation.y = oppSide > 0 ? Math.PI : 0;
            props.add(oppPalm);
          }
        } else {
          const palm = this.buildLowDefPalmTree(seedIndex * 13 + k * 7, 0.92 + rand() * 0.35);
          const px = cx + side * (ROAD_HALF_WIDTH + 2.6 + rand() * 1.8);
          palm.position.set(px, roadHeightAt(z) + 0.14, z);
          palm.rotation.y = rand() * Math.PI * 2;
          props.add(palm);
        }
        continue;
      }

      if (k % 2 === 0) {
        const barrel = new THREE.Mesh(this.barrelGeo, this.barrelMat);
        barrel.position.set(sx, sy + 0.86, z);
        barrel.castShadow = false;
        props.add(barrel);

        chunk.barrelFires.push(new THREE.Vector3(sx, sy + 2.65, z));

        for (let f = 0; f < 3; f++) {
          const card = new THREE.Mesh(this.fireCardGeo, this.fireMat);
          card.position.set(sx, sy + 1.56, z);
          card.rotation.y = (f * Math.PI) / 3 + 0.35;
          card.scale.set(0.95 + rand() * 0.18, 0.92 + rand() * 0.28, 1.0);
          card.renderOrder = 3;
          props.add(card);
        }
      } else {
        const stake = new THREE.Mesh(this.stakeGeo, this.rustMetalMat);
        stake.position.set(sx, sy + 1.05, z);
        stake.rotation.z = side * -0.14;
        stake.castShadow = false;
        props.add(stake);

        const board = new THREE.Mesh(this.signBoardGeo, this.signYellowMat);
        board.position.set(sx, sy + 1.95, z);
        board.rotation.y = side > 0 ? -0.32 : 0.32;
        board.castShadow = false;
        const border = new THREE.Mesh(this.signBoardGeo, this.rustMetalMat);
        border.position.set(sx, sy + 1.95, z);
        border.rotation.y = board.rotation.y;
        border.scale.set(1.12, 1.16, 0.55);
        props.add(border, board);
      }
    }

    // 5. Instanced desert scrub bushes, 3D bushes & 3D grass tufts (or volcanic basalt boulders)
    const bushCount = isBridgeChunk ? 0 : 18;
    const bushInst = new THREE.InstancedMesh(
      this.bushGeo,
      isVolcanicChunk ? this.volcanicBoulderMat : this.scrubMat,
      Math.max(1, bushCount)
    );
    bushInst.visible = bushCount > 0 && (isVolcanicChunk || !this.foliage3dEnabled);
    bushInst.castShadow = false;
    bushInst.receiveShadow = true;

    const bush3dInst =
      !isVolcanicChunk && bushCount > 0
        ? new THREE.InstancedMesh(
            isOasisChunk ? this.shrubOasis3dGeo : this.shrubDesert3dGeo,
            this.shrub3dMat,
            bushCount
          )
        : null;
    if (bush3dInst) {
      bush3dInst.visible = this.foliage3dEnabled;
      bush3dInst.castShadow = false;
      bush3dInst.receiveShadow = true;
    }

    const dummy = this._pDummy;
    const tint = this._pTint;
    for (let i = 0; i < bushCount; i++) {
      let side = i % 2 === 0 ? -1 : 1;
      const z = chunk.startZ - rand() * CHUNK_LENGTH;
      const zZones = getRoadsideZones(z);
      if (side === zZones.cliffSide && zZones.cliffWeight > 0.2) side = -side;
      const offsetOut =
        side === zZones.flatSide && zZones.flatWeight > 0.2 ? 32 + rand() * 14 : 2.2 + rand() * 14;
      const x = trackCenterX(z) + side * (ROAD_HALF_WIDTH + offsetOut);
      const y = groundHeightAt(x, z);
      const sc = 0.65 + rand() * 0.95;
      dummy.position.set(x, y + 0.32 * sc, z);
      dummy.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
      dummy.scale.set(sc * 1.25, sc * 0.65, sc * 1.15);
      dummy.updateMatrix();
      bushInst.setMatrixAt(i, dummy.matrix);
      if (isVolcanicChunk) {
        tint.setHSL(0.03 + rand() * 0.04, 0.25, 0.14 + rand() * 0.12);
      } else {
        tint.setHSL(0.11 + rand() * 0.08, 0.3 + rand() * 0.15, 0.34 + rand() * 0.14);
      }
      bushInst.setColorAt(i, tint);

      if (bush3dInst) {
        dummy.position.set(x, y - 0.14 * sc, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(sc * 0.85, sc * 0.82, sc * 0.85);
        dummy.updateMatrix();
        bush3dInst.setMatrixAt(i, dummy.matrix);
        tint.setHSL(
          isOasisChunk ? 0.32 : 0.21 + (rand() - 0.5) * 0.05,
          0.22 + rand() * 0.12,
          0.86 + rand() * 0.18
        );
        bush3dInst.setColorAt(i, tint);
      }
    }
    bushInst.instanceMatrix.needsUpdate = true;
    if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
    bushInst.computeBoundingSphere();
    props.add(bushInst);
    if (bushCount > 0) {
      chunk.foliageMeshes.push(bushInst);
      if (!isVolcanicChunk) {
        chunk.foliage2dMeshes.push(bushInst);
      }
    }
    if (bush3dInst) {
      bush3dInst.instanceMatrix.needsUpdate = true;
      if (bush3dInst.instanceColor) bush3dInst.instanceColor.needsUpdate = true;
      bush3dInst.computeBoundingSphere();
      props.add(bush3dInst);
      chunk.foliageMeshes.push(bush3dInst);
      chunk.foliage3dMeshes.push(bush3dInst);
    }

    // Curved multi-blade 3D roadside grass tufts in Desert Canyon & Oasis when Better Foliage is ON
    if (!isBridgeChunk && !isVolcanicChunk) {
      const grassCount = isOasisChunk ? 22 : 16;
      const grassInst = new THREE.InstancedMesh(
        isOasisChunk ? this.grassOasis3dGeo : this.grassDesert3dGeo,
        this.grass3dMat,
        grassCount
      );
      grassInst.visible = this.foliage3dEnabled;
      grassInst.receiveShadow = true;
      grassInst.castShadow = false;
      for (let i = 0; i < grassCount; i++) {
        let side = i % 2 === 0 ? -1 : 1;
        const z = chunk.startZ - rand() * CHUNK_LENGTH;
        const zZones = getRoadsideZones(z);
        if (side === zZones.cliffSide && zZones.cliffWeight > 0.2) side = -side;
        const offsetOut = 1.6 + rand() * (isOasisChunk ? 10.5 : 12.0);
        const x = trackCenterX(z) + side * (ROAD_HALF_WIDTH + offsetOut);
        const y = groundHeightAt(x, z);
        const sc = 0.72 + rand() * 0.65;
        dummy.position.set(x, y - 0.04, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(sc, sc * (0.78 + rand() * 0.36), sc);
        dummy.updateMatrix();
        grassInst.setMatrixAt(i, dummy.matrix);
        tint.setHSL(
          isOasisChunk ? 0.28 + rand() * 0.06 : 0.1 + rand() * 0.04,
          0.35 + rand() * 0.2,
          0.84 + rand() * 0.16
        );
        grassInst.setColorAt(i, tint);
      }
      grassInst.instanceMatrix.needsUpdate = true;
      if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
      grassInst.computeBoundingSphere();
      props.add(grassInst);
      chunk.foliageMeshes.push(grassInst);
      chunk.foliage3dMeshes.push(grassInst);
    }

    const pebbleCount = isBridgeChunk ? 0 : 28;
    const pebbleInst = new THREE.InstancedMesh(
      this.pebbleGeo,
      isVolcanicChunk ? this.volcanicBoulderMat : this.rockMat,
      Math.max(1, pebbleCount)
    );
    pebbleInst.visible = pebbleCount > 0;
    for (let i = 0; i < pebbleCount; i++) {
      let side = i % 2 === 0 ? -1 : 1;
      const z = chunk.startZ - rand() * CHUNK_LENGTH;
      const zZones = getRoadsideZones(z);
      if (side === zZones.cliffSide && zZones.cliffWeight > 0.2) side = -side;
      const x = trackCenterX(z) + side * (ROAD_HALF_WIDTH + 2.4 + rand() * 10);
      const y = groundHeightAt(x, z);
      const sc = 0.5 + rand() * 1.3;
      dummy.position.set(x, y + 0.14 * sc, z);
      dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      dummy.scale.set(sc * 1.2, sc * 0.55, sc);
      dummy.updateMatrix();
      pebbleInst.setMatrixAt(i, dummy.matrix);
    }
    pebbleInst.instanceMatrix.needsUpdate = true;
    pebbleInst.computeBoundingSphere();
    props.add(pebbleInst);

    // 6. Iconic desert saguaro cacti in canyon chunks, OR jagged obsidian spires + fire vents in volcanic chunks
    const cactusCount = isBridgeChunk ? 0 : 3;
    for (let i = 0; i < cactusCount; i++) {
      let side = rand() > 0.5 ? 1 : -1;
      const z = chunk.startZ - rand() * CHUNK_LENGTH;
      const zZones = getRoadsideZones(z);
      if (side === zZones.cliffSide && zZones.cliffWeight > 0.15) side = -side;
      if (side === zZones.flatSide && zZones.flatWeight > 0.2) continue;

      const x = trackCenterX(z) + side * (ROAD_HALF_WIDTH + 3.4 + rand() * 6.5);
      const y = groundHeightAt(x, z);

      if (isOasisChunk) {
        const zWf = getOasisWaterfallAt(z);
        if (zWf.active && zWf.weight > 0.25 && side === zWf.cliffSide) continue;
        const px = trackCenterX(z) + side * (ROAD_HALF_WIDTH + 10.5 + rand() * 7.5);
        const palm = this.buildLowDefPalmTree(seedIndex * 29 + i * 11, 0.96 + rand() * 0.48);
        palm.position.set(px, groundHeightAt(px, z), z);
        palm.rotation.y = rand() * Math.PI * 2;
        props.add(palm);
        continue;
      }

      if (isVolcanicChunk) {
        const vent = new THREE.Group();
        const s = 0.85 + rand() * 0.65;
        vent.position.set(x, y, z);
        vent.rotation.y = rand() * Math.PI * 2;
        vent.scale.setScalar(s);

        const spireMain = new THREE.Mesh(this.basaltSpireGeo, this.obsidianMat);
        spireMain.position.y = 4.6;
        spireMain.rotation.z = (rand() - 0.5) * 0.35;
        spireMain.castShadow = false;
        const spireSub = new THREE.Mesh(this.basaltSpireGeo, this.obsidianMat);
        spireSub.scale.set(0.65, 0.72, 0.65);
        spireSub.position.set(1.6, 2.8, 0.8);
        spireSub.rotation.z = -0.32;
        vent.add(spireMain, spireSub);

        for (let f = 0; f < 2; f++) {
          const flame = new THREE.Mesh(this.fireCardGeo, this.fireMat);
          flame.position.set(-0.6, 0.4, 0.2);
          flame.rotation.y = f * (Math.PI / 2) + 0.25;
          flame.scale.set(1.3, 1.5 + rand() * 0.6, 1.3);
          flame.renderOrder = 3;
          vent.add(flame);
        }
        props.add(vent);
        continue;
      }

      const cMesh = new THREE.Mesh(
        rand() > 0.35 ? this.saguaro2ArmGeo : this.saguaro1ArmGeo,
        this.cactusMat
      );
      const s = 0.72 + rand() * 0.55;
      cMesh.position.set(x, y, z);
      cMesh.rotation.y = rand() * Math.PI * 2;
      cMesh.scale.setScalar(s);
      cMesh.castShadow = false;
      props.add(cMesh);
    }

    // Batch repeated static prop meshes (buildings, palms, guardrails, gates, cacti, barrels)
    // into per-chunk InstancedMesh draw calls with zero visual change.
    batchStaticMeshes(props);

    // Register LOD geometry swaps, fast Mobile 60 FPS Lambert material twins, and freeze static transforms
    chunk.group.traverse((obj) => {
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
      if (obj instanceof THREE.Mesh) {
        obj.frustumCulled = true;
        if (
          obj.geometry === this.palmSegGeo ||
          obj.geometry === this.palmFrondGeo ||
          obj.geometry === this.palmFrond3dGeo
        ) {
          obj.castShadow = !this.mobile60fps;
          chunk.treeShadowMeshes.push(obj);
        }
        if (obj.geometry === this.mesaGeo) {
          chunk.lodSwaps.push({ mesh: obj, nearGeo: this.mesaGeo, midGeo: this.mesaMidGeo });
        } else if (obj.geometry === this.spireGeo) {
          chunk.lodSwaps.push({ mesh: obj, nearGeo: this.spireGeo, midGeo: this.spireMidGeo });
        } else if (obj.geometry === this.archGeo) {
          chunk.lodSwaps.push({ mesh: obj, nearGeo: this.archGeo, midGeo: this.archMidGeo });
        } else if (obj.geometry === this.volcanoGeo) {
          chunk.lodSwaps.push({ mesh: obj, nearGeo: this.volcanoGeo, midGeo: this.volcanoMidGeo });
        }
        if (!Array.isArray(obj.material)) {
          const twin = this.lambertTwins.get(obj.material);
          if (twin) {
            chunk.matSwaps.push({ mesh: obj, stdMat: obj.material, lambertMat: twin });
            if (this.mobile60fps) {
              obj.material = twin;
            }
          }
        }
      }
    });

    // Precompute generous world-space bounds for fast chunk-level frustum culling.
    chunk.group.visible = true;
    chunk.group.updateMatrixWorld(true);
    chunk.bounds.setFromObject(chunk.group);
    chunk.bounds.expandByScalar(2.0);
  }

  private addBox(
    parent: THREE.Group,
    mat: THREE.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    _castShadow = false
  ): THREE.Mesh {
    const m = new THREE.Mesh(this.oasisBoxGeo, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.castShadow = false;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  // Minecraft desert village style blocky sandstone houses & watchtower (variant: 0=small, 1=stepped 2-story, 2=watchtower)
  private buildMinecraftHouse(variant: 0 | 1 | 2): THREE.Group {
    const g = new THREE.Group();
    const sand = this.oasisSandstoneMat;
    const cut = this.oasisCutSandstoneMat;
    const terra = this.oasisTerracottaMat;
    const door = this.oasisDoorMat;
    const win = this.oasisWindowMat;
    const winBlue = this.oasisWindowCoolMat;
    const lantern = this.oasisLanternMat;

    if (variant === 0) {
      // Small classic desert village house
      this.addBox(g, sand, 8, 5.5, 8, 0, 2.75, 0);
      // Cut sandstone corner pillars
      for (const cx of [-3.6, 3.6]) {
        for (const cz of [-3.6, 3.6]) {
          this.addBox(g, cut, 1.1, 6.0, 1.1, cx, 3.0, cz);
        }
      }
      // Terracotta accent frieze stripe
      this.addBox(g, terra, 8.2, 0.9, 8.2, 0, 4.3, 0, false);
      // Flat parapet roof merlons
      this.addBox(g, cut, 8.4, 0.6, 8.4, 0, 5.8, 0);
      for (const mx of [-3.4, 0, 3.4]) {
        this.addBox(g, sand, 1.4, 0.9, 0.8, mx, 6.5, 3.7, false);
        this.addBox(g, sand, 1.4, 0.9, 0.8, mx, 6.5, -3.7, false);
      }
      // Wooden doorway & step facing +Z (toward road after rotation)
      this.addBox(g, door, 1.8, 3.1, 0.35, 0, 1.55, 3.95, false);
      this.addBox(g, cut, 2.8, 0.45, 1.2, 0, 0.22, 4.45, false);
      // Glowing doorway lantern & inhabited front/side/back windows
      this.addBox(g, lantern, 0.48, 0.65, 0.48, 1.35, 2.65, 4.25, false);
      this.addBox(g, win, 1.25, 1.25, 0.28, -2.1, 2.6, 3.96, false);
      this.addBox(g, win, 1.25, 1.25, 0.28, 2.1, 2.6, 3.96, false);
      this.addBox(g, winBlue, 1.2, 1.15, 0.28, 3.96, 2.6, 0, false).rotation.y = Math.PI * 0.5;
      this.addBox(g, win, 1.2, 1.15, 0.28, -3.96, 2.6, 0, false).rotation.y = Math.PI * 0.5;
      this.addBox(g, win, 1.25, 1.15, 0.28, 0, 2.6, -3.96, false);
    } else if (variant === 1) {
      // Stepped two-story desert village residence
      this.addBox(g, sand, 10, 6, 9, 0, 3, 0);
      this.addBox(g, terra, 10.2, 0.9, 9.2, 0, 4.8, 0, false);
      this.addBox(g, cut, 10.4, 0.6, 9.4, 0, 6.2, 0);
      // Second floor stepped cube offset back
      this.addBox(g, sand, 6.4, 5.0, 5.6, -1.3, 8.9, -1.2);
      this.addBox(g, terra, 6.6, 0.85, 5.8, -1.3, 10.4, -1.2, false);
      this.addBox(g, cut, 6.8, 0.6, 6.0, -1.3, 11.7, -1.2);
      for (const mx of [-4.0, -1.3, 1.4]) {
        this.addBox(g, sand, 1.3, 0.9, 0.8, mx, 12.4, 1.5, false);
      }
      // Corner pilasters
      for (const cx of [-4.6, 4.6]) {
        this.addBox(g, cut, 1.1, 6.4, 1.1, cx, 3.2, 4.1);
        this.addBox(g, cut, 1.1, 6.4, 1.1, cx, 3.2, -4.1);
      }
      // Doors, porch lanterns & warm/cool inhabited windows on all visible faces
      this.addBox(g, door, 1.9, 3.2, 0.35, 1.2, 1.6, 4.45, false);
      this.addBox(g, lantern, 0.48, 0.68, 0.48, 2.55, 2.85, 4.75, false);
      this.addBox(g, lantern, 0.48, 0.68, 0.48, -0.15, 2.85, 4.75, false);
      this.addBox(g, win, 1.4, 1.4, 0.28, -2.1, 2.8, 4.46, false);
      this.addBox(g, winBlue, 1.25, 1.25, 0.28, 3.3, 2.8, 4.46, false);
      this.addBox(g, win, 1.35, 1.3, 0.28, -1.3, 8.9, 1.65, false);
      this.addBox(g, win, 1.3, 1.3, 0.28, 4.96, 2.8, 0.6, false).rotation.y = Math.PI * 0.5;
      this.addBox(g, winBlue, 1.3, 1.3, 0.28, -4.96, 2.8, -0.6, false).rotation.y = Math.PI * 0.5;
      this.addBox(g, win, 1.2, 1.25, 0.28, 1.95, 8.9, -1.2, false).rotation.y = Math.PI * 0.5;
      this.addBox(g, win, 1.2, 1.25, 0.28, -4.55, 8.9, -1.2, false).rotation.y = Math.PI * 0.5;
      this.addBox(g, this.oasisAwningMat, 4.6, 0.25, 2.4, 1.2, 3.7, 5.5, false);
    } else {
      // Tall blocky sandstone village watchtower
      this.addBox(g, sand, 5.6, 15.5, 5.6, 0, 7.75, 0);
      for (const cx of [-2.55, 2.55]) {
        for (const cz of [-2.55, 2.55]) {
          this.addBox(g, cut, 1.0, 16.0, 1.0, cx, 8.0, cz);
        }
      }
      // Terracotta banner bands
      this.addBox(g, terra, 5.85, 1.0, 5.85, 0, 6.0, 0, false);
      this.addBox(g, terra, 5.85, 1.0, 5.85, 0, 13.0, 0, false);
      // Crenellated overhanging crown
      this.addBox(g, cut, 6.8, 0.85, 6.8, 0, 15.8, 0);
      for (const mx of [-2.6, 0, 2.6]) {
        this.addBox(g, sand, 1.2, 1.15, 0.8, mx, 16.8, 3.0, false);
        this.addBox(g, sand, 1.2, 1.15, 0.8, mx, 16.8, -3.0, false);
      }
      for (const mz of [-2.6, 2.6]) {
        this.addBox(g, sand, 0.8, 1.15, 1.2, 3.0, 16.8, mz, false);
        this.addBox(g, sand, 0.8, 1.15, 1.2, -3.0, 16.8, mz, false);
      }
      this.addBox(g, door, 1.7, 3.0, 0.35, 0, 1.5, 2.75, false);
      this.addBox(g, lantern, 0.72, 0.95, 0.72, 0, 16.6, 0, false);
      this.addBox(g, win, 1.1, 1.85, 0.3, 0, 10.2, 2.75, false);
      this.addBox(g, win, 1.1, 1.85, 0.3, 0, 10.2, -2.75, false);
      this.addBox(g, winBlue, 1.1, 1.85, 0.3, 2.75, 10.2, 0, false).rotation.y = Math.PI * 0.5;
      this.addBox(g, winBlue, 1.1, 1.85, 0.3, -2.75, 10.2, 0, false).rotation.y = Math.PI * 0.5;
    }

    return g;
  }

  private buildMarketStall(): THREE.Group {
    const g = new THREE.Group();
    this.addBox(g, this.oasisSandstoneMat, 6.8, 1.1, 2.6, 0, 0.55, 0);
    this.addBox(g, this.oasisCutSandstoneMat, 7.0, 0.3, 2.9, 0, 1.2, 0, false);
    for (const px of [-3.1, 3.1]) {
      for (const pz of [-1.4, 1.4]) {
        this.addBox(g, this.oasisDoorMat, 0.35, 4.0, 0.35, px, 2.0, pz, false);
      }
    }
    const awning = this.addBox(g, this.oasisAwningMat, 7.6, 0.22, 4.4, 0, 4.05, 0.2, false);
    awning.rotation.x = 0.16;
    // Small crate & terracotta jar blocks beside counter
    this.addBox(g, this.oasisDoorMat, 1.1, 1.1, 1.1, -2.2, 1.75, -0.2, false);
    this.addBox(g, this.oasisTerracottaMat, 0.9, 1.2, 0.9, 2.1, 1.8, 0.1, false);
    return g;
  }

  private buildOasisWell(): THREE.Group {
    const g = new THREE.Group();
    // Stepped sandstone square plaza base
    this.addBox(g, this.oasisCutSandstoneMat, 10.5, 0.45, 10.5, 0, 0.22, 0, false);
    // Low raised sandstone curb walls framing bright turquoise water
    this.addBox(g, this.oasisSandstoneMat, 6.2, 1.2, 1.0, 0, 1.0, 2.6);
    this.addBox(g, this.oasisSandstoneMat, 6.2, 1.2, 1.0, 0, 1.0, -2.6);
    this.addBox(g, this.oasisSandstoneMat, 1.0, 1.2, 4.4, 2.6, 1.0, 0);
    this.addBox(g, this.oasisSandstoneMat, 1.0, 1.2, 4.4, -2.6, 1.0, 0);
    this.addBox(g, this.oasisWaterMat, 4.4, 0.45, 4.4, 0, 1.15, 0, false);
    // 4 slender sandstone pillars + flat shaded canopy roof
    for (const px of [-2.6, 2.6]) {
      for (const pz of [-2.6, 2.6]) {
        this.addBox(g, this.oasisCutSandstoneMat, 0.85, 4.0, 0.85, px, 3.6, pz);
      }
    }
    this.addBox(g, this.oasisSandstoneMat, 6.8, 0.75, 6.8, 0, 5.9, 0);
    this.addBox(g, this.oasisTerracottaMat, 7.0, 0.45, 7.0, 0, 6.35, 0, false);
    return g;
  }

  // Narrow 3-story stacked sandstone desert townhouse for dense vertical city skyline
  private buildTallHouse(): THREE.Group {
    const g = new THREE.Group();
    const sand = this.oasisSandstoneMat;
    const cut = this.oasisCutSandstoneMat;
    const terra = this.oasisTerracottaMat;
    const win = this.oasisWindowMat;
    const lantern = this.oasisLanternMat;

    // Ground floor
    this.addBox(g, sand, 7.6, 6.0, 7.2, 0, 3.0, 0);
    this.addBox(g, terra, 7.8, 0.85, 7.4, 0, 4.9, 0, false);
    this.addBox(g, cut, 8.0, 0.55, 7.6, 0, 6.1, 0);
    // Second floor slightly overhanging balcony
    this.addBox(g, sand, 6.8, 5.4, 6.4, 0, 9.0, 0);
    this.addBox(g, terra, 7.0, 0.8, 6.6, 0, 10.7, 0, false);
    this.addBox(g, cut, 7.2, 0.55, 6.8, 0, 11.9, 0);
    // Third floor tower room
    this.addBox(g, sand, 5.2, 4.8, 5.0, 0, 14.5, -0.4);
    this.addBox(g, cut, 5.6, 0.6, 5.4, 0, 17.1, -0.4);
    for (const mx of [-2.0, 0, 2.0]) {
      this.addBox(g, sand, 1.0, 0.9, 0.8, mx, 17.8, 2.1, false);
      this.addBox(g, sand, 1.0, 0.9, 0.8, mx, 17.8, -2.9, false);
    }
    this.addBox(g, this.oasisDoorMat, 1.8, 3.1, 0.35, 0, 1.55, 3.55, false);
    this.addBox(g, this.oasisAwningMat, 4.8, 0.24, 2.4, 0, 3.8, 4.6, false);
    this.addBox(g, win, 1.25, 1.5, 0.28, -1.8, 8.8, 3.16, false);
    this.addBox(g, win, 1.25, 1.5, 0.28, 1.8, 8.8, 3.16, false);
    this.addBox(g, this.oasisWindowCoolMat, 1.15, 1.35, 0.28, 0, 14.5, 2.08, false);
    this.addBox(g, win, 1.25, 1.4, 0.28, 3.36, 8.8, 0, false).rotation.y = Math.PI * 0.5;
    this.addBox(g, win, 1.25, 1.4, 0.28, -3.36, 8.8, 0, false).rotation.y = Math.PI * 0.5;
    this.addBox(g, lantern, 0.52, 0.72, 0.52, 1.6, 2.5, 3.9, false);
    this.addBox(g, lantern, 0.52, 0.72, 0.52, -1.6, 2.5, 3.9, false);
    return g;
  }

  // Monumental Minecraft-style desert citadel tower / keep
  private buildGrandTower(): THREE.Group {
    const g = new THREE.Group();
    const sand = this.oasisSandstoneMat;
    const cut = this.oasisCutSandstoneMat;
    const terra = this.oasisTerracottaMat;
    const win = this.oasisWindowMat;

    // Wide battered base podium
    this.addBox(g, cut, 11.4, 4.0, 11.4, 0, 2.0, 0);
    // Main towering shaft
    this.addBox(g, sand, 8.8, 19.5, 8.8, 0, 13.7, 0);
    for (const cx of [-4.1, 4.1]) {
      for (const cz of [-4.1, 4.1]) {
        this.addBox(g, cut, 1.4, 23.8, 1.4, cx, 11.9, cz);
      }
    }
    this.addBox(g, terra, 9.2, 1.2, 9.2, 0, 10.5, 0, false);
    this.addBox(g, terra, 9.2, 1.2, 9.2, 0, 19.8, 0, false);
    // Overhanging crenellated battlement crown
    this.addBox(g, cut, 11.0, 1.3, 11.0, 0, 23.8, 0);
    for (const m of [-4.2, -1.4, 1.4, 4.2]) {
      this.addBox(g, sand, 1.5, 1.6, 1.0, m, 25.2, 4.9, false);
      this.addBox(g, sand, 1.5, 1.6, 1.0, m, 25.2, -4.9, false);
      this.addBox(g, sand, 1.0, 1.6, 1.5, 4.9, 25.2, m, false);
      this.addBox(g, sand, 1.0, 1.6, 1.5, -4.9, 25.2, m, false);
    }
    // High glowing beacon lantern perched in turret crown & windows on all sides
    this.addBox(g, this.oasisLanternMat, 1.8, 2.2, 1.8, 0, 25.4, 0, false);
    this.addBox(g, win, 1.45, 3.1, 0.35, 0, 14.8, 4.36, false);
    this.addBox(g, win, 1.45, 3.1, 0.35, 0, 14.8, -4.36, false);
    this.addBox(g, this.oasisWindowCoolMat, 1.4, 2.8, 0.35, 4.36, 14.8, 0, false).rotation.y = Math.PI * 0.5;
    this.addBox(g, this.oasisWindowCoolMat, 1.4, 2.8, 0.35, -4.36, 14.8, 0, false).rotation.y = Math.PI * 0.5;
    this.addBox(g, this.oasisDoorMat, 2.6, 4.0, 0.45, 0, 2.0, 5.6, false);
    return g;
  }

  // Towering desert village church / sandstone cathedral-mosque landmark (~32m tall spire!)
  private buildDesertChurch(): THREE.Group {
    const g = new THREE.Group();
    const sand = this.oasisSandstoneMat;
    const cut = this.oasisCutSandstoneMat;
    const terra = this.oasisTerracottaMat;
    const win = this.oasisWindowMat;
    const lantern = this.oasisLanternMat;

    // Wide stepped nave hall
    this.addBox(g, cut, 15.0, 1.4, 12.6, 0, 0.7, 0);
    this.addBox(g, sand, 13.6, 11.2, 11.0, 0, 7.0, 0);
    this.addBox(g, terra, 14.0, 1.1, 11.4, 0, 9.8, 0, false);
    this.addBox(g, cut, 14.2, 0.85, 11.6, 0, 12.8, 0);

    // Stepped blocky sandstone dome rising above the nave
    this.addBox(g, sand, 8.2, 2.4, 8.2, -1.6, 14.4, 0);
    this.addBox(g, cut, 5.8, 2.0, 5.8, -1.6, 16.6, 0);
    this.addBox(g, terra, 3.4, 1.6, 3.4, -1.6, 18.4, 0, false);
    this.addBox(g, lantern, 1.0, 1.8, 1.0, -1.6, 20.0, 0, false);

    // Soaring bell tower / minaret spire attached on the corner (~32m high!)
    this.addBox(g, sand, 4.8, 24.5, 4.8, 5.2, 12.25, 3.6);
    for (const cx of [3.0, 7.4]) {
      for (const cz of [1.4, 5.8]) {
        this.addBox(g, cut, 0.9, 25.0, 0.9, cx, 12.5, cz);
      }
    }
    this.addBox(g, terra, 5.2, 1.0, 5.2, 5.2, 17.0, 3.6, false);
    this.addBox(g, cut, 6.0, 0.9, 6.0, 5.2, 24.6, 3.6);
    // Open belfry top & glowing spire finial
    this.addBox(g, lantern, 2.2, 2.6, 2.2, 5.2, 26.4, 3.6, false);
    this.addBox(g, cut, 4.6, 1.0, 4.6, 5.2, 28.2, 3.6);
    this.addBox(g, sand, 2.8, 2.4, 2.8, 5.2, 29.8, 3.6);
    this.addBox(g, terra, 1.2, 2.8, 1.2, 5.2, 32.0, 3.6, false);

    // Grand recessed front arched portal, glowing rose window & lit nave side windows
    this.addBox(g, cut, 5.2, 6.4, 1.1, -1.4, 4.2, 5.6);
    this.addBox(g, this.oasisDoorMat, 3.2, 4.8, 0.45, -1.4, 3.4, 5.95, false);
    this.addBox(g, lantern, 2.4, 2.4, 0.4, -1.4, 9.2, 5.55, false);
    this.addBox(g, win, 1.45, 3.8, 0.35, -4.8, 6.8, 5.5, false);
    this.addBox(g, win, 1.45, 3.8, 0.35, 2.0, 6.8, 5.5, false);
    this.addBox(g, win, 1.4, 3.6, 0.35, -6.78, 6.8, -1.8, false).rotation.y = Math.PI * 0.5;
    this.addBox(g, this.oasisWindowCoolMat, 1.4, 3.6, 0.35, -6.78, 6.8, 2.2, false).rotation.y = Math.PI * 0.5;
    this.addBox(g, win, 1.4, 3.6, 0.35, 6.78, 6.8, -1.8, false).rotation.y = Math.PI * 0.5;
    this.addBox(g, this.oasisWindowCoolMat, 1.4, 3.6, 0.35, 6.78, 6.8, 2.2, false).rotation.y = Math.PI * 0.5;
    return g;
  }

  // Elevated oasis bluff -> waterfall -> toggleable road water puddle -> cliff waterfall plunging into village chasm
  private buildOasisWaterfallLandmark(
    wf: OasisWaterfallInfo,
    seed: number
  ): { group: THREE.Group; puddleMesh: THREE.Mesh } {
    const g = new THREE.Group();
    const cz = wf.centerZ;
    const cx = trackCenterX(cz);
    const roadY = roadHeightAt(cz);
    const elev = wf.elevSide;
    const cliff = wf.cliffSide;

    // 1. Elevated turquoise oasis pool & sandstone rim perched atop the high bluff
    const bluffTopY = roadY + 13.64;
    const poolX = cx + elev * (ROAD_HALF_WIDTH + 21.0);
    // Blocky Minecraft sandstone cliff retaining wall framing the elevated terrace
    this.addBox(g, this.oasisCutSandstoneMat, 26, 1.2, 38, poolX, bluffTopY - 0.55, cz);
    this.addBox(g, this.oasisGrassMat, 24, 0.5, 36, poolX, bluffTopY + 0.12, cz, false);
    this.addBox(g, this.oasisWaterMat, 20, 0.45, 26, poolX - elev * 1.4, bluffTopY + 0.28, cz, false);
    // Stepped blocky sandstone lip notches flanking the waterfall spillway on top
    for (const zOff of [-12.5, 12.5]) {
      this.addBox(g, this.oasisSandstoneMat, 4.5, 2.4, 9.0, cx + elev * (ROAD_HALF_WIDTH + 9.8), bluffTopY + 1.0, cz + zOff);
    }
    // 4 lush low-def palm trees leaning out over the high oasis pool
    for (let i = 0; i < 4; i++) {
      const pSideZ = i < 2 ? -1 : 1;
      const pz = cz + pSideZ * (10.5 + (i % 2) * 5.2);
      const px = cx + elev * (ROAD_HALF_WIDTH + 11.5 + (i % 2) * 8.5);
      const palm = this.buildLowDefPalmTree(seed * 41 + i * 17, 1.0 + (i % 2) * 0.22, i % 2 === 0 ? 'arch' : 'normal');
      palm.position.set(px, bluffTopY + 0.3, pz);
      palm.rotation.y = elev > 0 ? Math.PI : 0;
      g.add(palm);
    }

    // 2. Upper cascading animated waterfall tumbling from the high oasis pool down onto the road edge
    const upperWfGeo = new THREE.PlaneGeometry(17.5, 15.6, 1, 6);
    const upperWf = new THREE.Mesh(upperWfGeo, this.waterfallMat);
    upperWf.position.set(cx + elev * (ROAD_HALF_WIDTH + 5.6), roadY + 7.1, cz);
    upperWf.rotation.order = 'YXZ';
    upperWf.rotation.y = elev > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
    upperWf.rotation.x = -0.34;
    upperWf.renderOrder = 2;
    upperWf.userData = { disposeGeo: true };
    g.add(upperWf);

    // Secondary bright foam splash plane slightly offset for depth
    const upperMistGeo = new THREE.PlaneGeometry(18, 12);
    for (let m = 0; m < 3; m++) {
      const puff = new THREE.Mesh(upperMistGeo, this.waterfallMistMat);
      puff.position.set(cx + elev * (ROAD_HALF_WIDTH + 2.4), roadY + 1.8 + m * 0.9, cz + (m - 1) * 5.5);
      puff.rotation.y = elev > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      puff.renderOrder = 3;
      puff.userData = { disposeGeo: true };
      g.add(puff);
    }

    // 3. Static road water puddle crossing the track (uses shared waterMat and honors Remove Water Puddles toggle)
    const puddleLenX = ROAD_HALF_WIDTH * 2 + 10.0;
    const puddleGeo = new THREE.PlaneGeometry(puddleLenX, OASIS_PUDDLE_LEN_Z, 16, 8);
    puddleGeo.rotateX(-Math.PI / 2);
    const pPos = puddleGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pPos.count; i++) {
      const lx = pPos.getX(i);
      const lz = pPos.getZ(i);
      const wz = cz + lz;
      pPos.setX(i, trackCenterX(wz) + lx);
      pPos.setY(i, roadHeightAt(wz) + OASIS_PUDDLE_DEPTH);
    }
    pPos.needsUpdate = true;
    puddleGeo.computeVertexNormals();
    const puddleMesh = new THREE.Mesh(puddleGeo, this.waterMat);
    puddleMesh.position.set(0, 0, cz);
    puddleMesh.receiveShadow = true;
    puddleMesh.renderOrder = -1;
    puddleMesh.visible = this.waterPuddlesEnabled;
    puddleMesh.userData = { disposeGeo: true, noBatch: true };

    // 4. Lower tall waterfall spilling off the opposite road edge straight down into the village cliff chasm!
    const lowerWfGeo = new THREE.PlaneGeometry(19.5, 36.0, 1, 8);
    const lowerWf = new THREE.Mesh(lowerWfGeo, this.waterfallMat);
    lowerWf.position.set(cx + cliff * (ROAD_HALF_WIDTH + 3.4), roadY - 17.6, cz);
    lowerWf.rotation.order = 'YXZ';
    lowerWf.rotation.y = cliff > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    lowerWf.rotation.x = 0.08;
    lowerWf.renderOrder = 2;
    lowerWf.userData = { disposeGeo: true };
    g.add(lowerWf);

    // Rising white/turquoise waterfall mist clouds filling the village cliff chasm below
    const chasmMistGeo = new THREE.PlaneGeometry(34, 34);
    chasmMistGeo.rotateX(-Math.PI / 2);
    for (let m = 0; m < 3; m++) {
      const mist = new THREE.Mesh(chasmMistGeo, this.waterfallMistMat);
      mist.position.set(cx + cliff * (ROAD_HALF_WIDTH + 10.5 + m * 5), roadY - 22.0 + m * 3.8, cz + (m - 1) * 7.5);
      mist.renderOrder = 1;
      mist.userData = { disposeGeo: true };
      g.add(mist);
    }

    // Low Minecraft sandstone cliff parapet walls flanking the spillway (leaving waterfall gap clear!)
    for (const zOff of [-22, 22]) {
      this.addBox(g, this.oasisCutSandstoneMat, 1.4, 1.6, 22, cx + cliff * (ROAD_HALF_WIDTH + 1.4), roadY + 0.85, cz + zOff);
    }

    return { group: g, puddleMesh };
  }

  // Straight wooden trestle bridge spanning the canyon gorge right after the desert oasis city
  private buildWoodenBridgeSegment(
    straightX: number,
    deckY: number,
    segStartZ: number,
    segEndZ: number,
    bridgeStartZ: number,
    bridgeEndZ: number
  ): THREE.Group {
    const g = new THREE.Group();
    const len = segStartZ - segEndZ;
    const midZ = (segStartZ + segEndZ) * 0.5;
    const deckW = ROAD_HALF_WIDTH * 2 + 2.8;

    // Thick wooden plank roadway deck flush at exact vehicle roadHeightAt(z)
    const deckGeo = new THREE.BoxGeometry(deckW, 1.15, len + 0.6);
    const deck = new THREE.Mesh(deckGeo, this.bridgePlankMat);
    deck.position.set(straightX, deckY - 0.52, midZ);
    deck.receiveShadow = true;
    deck.castShadow = false;
    deck.userData = { disposeGeo: true };
    g.add(deck);

    // Heavy longitudinal side girders & timber railings running straight along both edges
    for (const side of [-1, 1]) {
      const rx = straightX + side * (ROAD_HALF_WIDTH + 0.95);
      this.addBox(g, this.bridgeTimberMat, 1.15, 2.2, len + 0.8, rx, deckY - 1.1, midZ);
      this.addBox(g, this.bridgeTimberMat, 0.36, 0.32, len + 0.6, rx, deckY + 1.55, midZ);
      this.addBox(g, this.bridgeTimberMat, 0.32, 0.28, len + 0.6, rx, deckY + 0.85, midZ);

      // Vertical wooden railing posts every 8m
      for (let z = segStartZ - 2; z >= segEndZ + 1; z -= 8) {
        this.addBox(g, this.bridgeTimberMat, 0.52, 2.15, 0.52, rx, deckY + 0.95, z);
      }
    }

    // Tall wooden support trestle bents plunging deep into the canyon chasm below every ~20m
    for (let z = segStartZ - 10; z >= segEndZ + 4; z -= 20) {
      const bentY = deckY - 15.8;
      for (const px of [-ROAD_HALF_WIDTH + 1.5, -8.5, 8.5, ROAD_HALF_WIDTH - 1.5]) {
        this.addBox(g, this.bridgeTimberMat, 1.45, 30.0, 1.45, straightX + px, bentY, z);
      }
      // Horizontal cross-beams uniting trestle pillars
      this.addBox(g, this.bridgeTimberMat, deckW - 2.0, 1.2, 1.2, straightX, deckY - 6.0, z, false);
      this.addBox(g, this.bridgeTimberMat, deckW - 2.0, 1.2, 1.2, straightX, deckY - 15.0, z, false);
    }

    // Solid sandstone abutment walls anchoring both bridge ends flush into the canyon rims
    if (segStartZ >= bridgeStartZ - 2) {
      this.addBox(g, this.oasisCutSandstoneMat, deckW + 6.0, 12.0, 4.5, straightX, deckY - 6.0, bridgeStartZ + 1.5);
    }
    if (segEndZ <= bridgeEndZ + 2) {
      this.addBox(g, this.oasisCutSandstoneMat, deckW + 6.0, 12.0, 4.5, straightX, deckY - 6.0, bridgeEndZ - 1.5);
    }

    return g;
  }

  // Intentionally low-definition, mobile-friendly palm tree (normal or arching halfway across the road!)
  private buildLowDefPalmTree(seed: number, scale = 1.0, archMode: 'normal' | 'arch' = 'normal'): THREE.Group {
    const g = new THREE.Group();
    g.scale.setScalar(scale);
    const rand = seededRandom(seed + 17);

    let cx = 0;
    let cy = 0;
    if (archMode === 'arch') {
      // Sweeping tall arched trunk curving cleanly inward along +X high above the highway
      const segments = 9;
      for (let i = 0; i < segments; i++) {
        const seg = new THREE.Mesh(this.palmSegGeo, this.palmBarkMat);
        const t = i / (segments - 1);
        const rScale = 1.15 - t * 0.42;
        seg.scale.set(rScale, 1.18, rScale);
        // Starts nearly upright, then sweeps horizontally across ~half the road while staying 11-13.5m high
        const tilt = 0.22 + t * 1.12;
        seg.position.set(cx, cy + 1.05, 0);
        seg.rotation.z = -tilt;
        seg.castShadow = !this.mobile60fps;
        g.add(seg);
        cx += Math.sin(tilt) * 2.15;
        cy += Math.cos(tilt) * 2.15;
      }
    } else {
      const lean = (rand() - 0.5) * 0.24;
      const segments = 5;
      for (let i = 0; i < segments; i++) {
        const seg = new THREE.Mesh(this.palmSegGeo, this.palmBarkMat);
        const t = i / segments;
        const rScale = 1 - t * 0.28;
        seg.scale.set(rScale, 1, rScale);
        const tilt = lean * (i + 1) * 0.48;
        seg.position.set(cx, cy + 1.0, 0);
        seg.rotation.z = -tilt;
        seg.castShadow = !this.mobile60fps;
        g.add(seg);
        cx += Math.sin(tilt) * 1.9;
        cy += Math.cos(tilt) * 1.9;
      }
    }

    const crown = new THREE.Group();
    crown.position.set(cx, cy + 0.25, 0);
    const nutCount = archMode === 'arch' ? 4 : 3;
    for (let c = 0; c < nutCount; c++) {
      const ca = (c / nutCount) * Math.PI * 2;
      const nut = new THREE.Mesh(this.coconutGeo, this.oasisDoorMat);
      nut.position.set(Math.cos(ca) * 0.58, -0.35, Math.sin(ca) * 0.58);
      nut.castShadow = false;
      crown.add(nut);
    }
    const frondCount = archMode === 'arch' ? 7 : 5;
    for (let f = 0; f < frondCount; f++) {
      const yaw = (f / frondCount) * Math.PI * 2 + (rand() - 0.5) * 0.22;
      const pitch = 0.06 + (rand() - 0.5) * 0.16;
      const fs = archMode === 'arch' ? 1.48 + rand() * 0.36 : 0.92 + rand() * 0.28;
      const frond = new THREE.Mesh(this.palmFrondGeo, this.palmFrondMat);
      frond.rotation.y = yaw;
      frond.rotation.x = pitch;
      frond.scale.set(fs, fs, fs);
      frond.castShadow = !this.mobile60fps;
      frond.receiveShadow = true;
      crown.add(frond);

      const frond3d = new THREE.Mesh(this.palmFrond3dGeo, this.palmFrond3dMat);
      frond3d.rotation.y = yaw;
      frond3d.rotation.x = pitch;
      frond3d.scale.set(fs, fs, fs);
      frond3d.castShadow = !this.mobile60fps;
      frond3d.receiveShadow = true;
      crown.add(frond3d);
    }
    if (archMode === 'arch') {
      // Extra lush upper crown tier exclusively in 3D Foliage mode
      for (let f = 0; f < 4; f++) {
        const frond3dTop = new THREE.Mesh(this.palmFrond3dGeo, this.palmFrond3dMat);
        frond3dTop.rotation.y = (f / 4) * Math.PI * 2 + 0.4;
        frond3dTop.rotation.x = -0.32 + (rand() - 0.5) * 0.12;
        const fsTop = 1.15 + rand() * 0.22;
        frond3dTop.scale.set(fsTop, fsTop, fsTop);
        frond3dTop.castShadow = !this.mobile60fps;
        frond3dTop.receiveShadow = true;
        crown.add(frond3dTop);
      }
    }
    g.add(crown);
    return g;
  }

  private buildEruptingVolcano(scale = 1.0): THREE.Group {
    const g = new THREE.Group();
    g.scale.setScalar(scale);

    // Towering craggy basalt stratovolcano cone
    const cone = new THREE.Mesh(this.volcanoGeo, this.volcanicRockMat);
    cone.position.y = 44;
    cone.castShadow = false;
    cone.receiveShadow = true;
    g.add(cone);

    // Glowing molten caldera lava pool seated inside the depressed crater rim
    const craterLava = new THREE.Mesh(this.craterDiscGeo, this.lavaMat);
    craterLava.position.y = 82;
    g.add(craterLava);

    // 4 incandescent flowing lava river streaks cascading down the outer volcanic flanks
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + 0.35;
      const streak = new THREE.Mesh(this.volcanoStreakGeo, this.lavaMat);
      streak.position.set(Math.cos(ang) * 44, 52, Math.sin(ang) * 44);
      streak.rotation.order = 'YXZ';
      streak.rotation.y = -ang + Math.PI * 0.5;
      streak.rotation.x = -0.52;
      g.add(streak);
    }

    // Roaring erupting lava fire column reusing the animated HDR fire shader
    for (let f = 0; f < 4; f++) {
      const flame = new THREE.Mesh(this.fireCardGeo, this.fireMat);
      flame.position.set(0, 79, 0);
      flame.rotation.y = (f * Math.PI) / 4;
      flame.scale.set(16.0, 18.5, 16.0);
      flame.renderOrder = 3;
      g.add(flame);
    }

    // Towering dark volcanic ash smoke plume billowing above the eruption
    for (let p = 0; p < 3; p++) {
      const puff = new THREE.Mesh(this.ashPuffGeo, this.volcanoAshMat);
      puff.position.set((p - 1) * 9, 118 + p * 16, (p % 2 === 0 ? -4 : 4));
      puff.rotation.y = p * 1.1;
      const ps = 1.0 + p * 0.38;
      puff.scale.set(ps * 1.25, ps, ps);
      puff.renderOrder = 2;
      g.add(puff);
    }

    return g;
  }

  private buildGasStation(side: number): THREE.Group {
    const g = new THREE.Group();
    const inward = -side; // points back toward the highway

    // Sun-bleached sand/concrete apron pad
    const pad = new THREE.Mesh(this.gasPadGeo, this.gasPadMat);
    pad.position.set(0, -0.02, 0);
    pad.receiveShadow = true;
    g.add(pad);

    // Fuel canopy (closer to highway barrier) + 4 rusted steel pillars + vintage signage
    const canopyX = inward * 4.5;
    const canopy = new THREE.Mesh(this.gasCanopyGeo, this.gasRoofMat);
    canopy.position.set(canopyX, 4.75, 2.0);
    canopy.castShadow = false;
    canopy.receiveShadow = true;
    g.add(canopy);

    const signBoard = new THREE.Mesh(this.gasSignGeo, this.gasSignMat);
    signBoard.position.set(canopyX + inward * 5.25, 4.8, 2.0);
    g.add(signBoard);

    for (const pxOff of [-4.2, 4.2]) {
      for (const pzOff of [-5.2, 5.2]) {
        const pillar = new THREE.Mesh(this.gasPillarGeo, this.rustMetalMat);
        pillar.position.set(canopyX + pxOff, 2.3, 2.0 + pzOff);
        pillar.castShadow = false;
        g.add(pillar);
      }
    }

    // Raised concrete pump island + 2 vintage crimson desert gas pumps
    const island = new THREE.Mesh(this.gasAwningGeo, this.gasPadMat);
    island.scale.set(0.75, 1.0, 0.58);
    island.position.set(canopyX, 0.22, 2.0);
    g.add(island);

    for (const pumpZ of [-1.4, 5.4]) {
      const pump = new THREE.Mesh(this.gasPumpGeo, this.gasPumpMat);
      pump.position.set(canopyX, 1.15, pumpZ);
      pump.castShadow = false;
      const topDial = new THREE.Mesh(this.gasWindowGeo, this.gasWindowMat);
      topDial.scale.set(3.2, 0.34, 0.22);
      topDial.position.set(canopyX, 1.55, pumpZ);
      g.add(pump, topDial);
    }

    // Small sandy adobe gas station convenience store set behind the pumps
    const storeX = -inward * 6.8;
    const storeZ = -2.2;
    const storeBody = new THREE.Mesh(this.gasStoreGeo, this.gasStuccoMat);
    storeBody.position.set(storeX, 2.25, storeZ);
    storeBody.castShadow = false;
    storeBody.receiveShadow = true;
    const storeRoof = new THREE.Mesh(this.gasStoreRoofGeo, this.gasRoofMat);
    storeRoof.position.set(storeX, 4.65, storeZ);
    storeRoof.castShadow = false;
    const porchAwning = new THREE.Mesh(this.gasAwningGeo, this.gasRoofMat);
    porchAwning.position.set(storeX + inward * 5.8, 3.2, storeZ);
    porchAwning.rotation.z = -inward * 0.14;
    porchAwning.castShadow = false;
    g.add(storeBody, storeRoof, porchAwning);

    for (const pzOff of [-5.8, 0, 5.8]) {
      const post = new THREE.Mesh(this.gasPillarGeo, this.woodMat);
      post.scale.set(0.75, 0.68, 0.75);
      post.position.set(storeX + inward * 7.1, 1.55, storeZ + pzOff);
      post.castShadow = false;
      g.add(post);
    }

    // Storefront glowing amber windows & entrance door facing the road
    for (const wzOff of [-3.6, 3.6]) {
      const win = new THREE.Mesh(this.gasWindowGeo, this.gasWindowMat);
      win.position.set(storeX + inward * 4.82, 2.05, storeZ + wzOff);
      g.add(win);
    }
    const door = new THREE.Mesh(this.gasWindowGeo, this.woodMat);
    door.scale.set(1.1, 1.35, 0.56);
    door.position.set(storeX + inward * 4.82, 1.25, storeZ);
    g.add(door);

    // Stacked rusty drums beside the store
    for (let b = 0; b < 3; b++) {
      const drum = new THREE.Mesh(this.barrelGeo, this.barrelMat);
      drum.position.set(storeX + inward * 3.8, 0.92, storeZ + 8.8 + b * 1.65);
      drum.castShadow = false;
      g.add(drum);
    }

    return g;
  }

  public getNearestWaterSurfaceY(camZ: number): number | null {
    if (!this.waterPuddlesEnabled) return null;
    let bestY: number | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      if (!c.waterMesh || c.waterSurfaceY === null) continue;
      const midZ = c.startZ - CHUNK_LENGTH * 0.5;
      if (midZ > camZ + 55 || midZ < camZ - 260) continue;
      const dist = Math.abs(midZ - (camZ - 35));
      if (dist < bestDist) {
        bestDist = dist;
        bestY = c.waterSurfaceY;
      }
    }
    return bestY;
  }

  public setWaterPuddlesEnabled(enabled: boolean): void {
    this.waterPuddlesEnabled = enabled;
    for (let i = 0; i < this.chunks.length; i++) {
      const meshes = this.chunks[i].waterMeshes;
      for (let j = 0; j < meshes.length; j++) {
        meshes[j].visible = enabled;
      }
    }
  }

  public setWaterVisible(visible: boolean): void {
    for (let i = 0; i < this.chunks.length; i++) {
      const meshes = this.chunks[i].waterMeshes;
      for (let j = 0; j < meshes.length; j++) {
        meshes[j].visible = visible && this.waterPuddlesEnabled;
      }
    }
  }

  public setFoliage3dEnabled(enabled: boolean): void {
    this.foliage3dEnabled = enabled;
    this.palmFrondMat.visible = !enabled;
    this.palmFrond3dMat.visible = enabled;
    for (let i = 0; i < this.chunks.length; i++) {
      const ch = this.chunks[i];
      for (let j = 0; j < ch.foliage3dMeshes.length; j++) {
        ch.foliage3dMeshes[j].visible = enabled;
      }
      for (let j = 0; j < ch.foliage2dMeshes.length; j++) {
        ch.foliage2dMeshes[j].visible = !enabled;
      }
    }
  }

  public setMobile60FpsMode(enabled: boolean, maxAnisotropy = 8): void {
    this.mobile60fps = enabled;
    this.foliageCullDistance = enabled ? 120 : Infinity;
    const aniso = enabled ? 2 : Math.max(1, maxAnisotropy);
    const texList = [
      this.textures.sandMap,
      this.textures.sandNormal,
      this.textures.sandRoughness,
      this.textures.sandstoneMap,
      this.textures.sandstoneNormal,
      this.textures.asphaltMap,
      this.textures.asphaltNormal,
      this.textures.asphaltRoughness,
      this.waterNormalTex,
    ];
    for (let i = 0; i < texList.length; i++) {
      const t = texList[i];
      if (t && t.anisotropy !== aniso) {
        t.anisotropy = aniso;
        t.generateMipmaps = true;
        t.needsUpdate = true;
      }
    }
    for (let i = 0; i < this.chunks.length; i++) {
      const ch = this.chunks[i];
      const trees = ch.treeShadowMeshes;
      for (let t = 0; t < trees.length; t++) {
        trees[t].castShadow = !enabled;
      }
      for (let m = 0; m < ch.matSwaps.length; m++) {
        const entry = ch.matSwaps[m];
        entry.mesh.material = enabled ? entry.lambertMat : entry.stdMat;
      }
    }
  }

  public setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled;
    this.lavaMat.emissiveIntensity = enabled ? 2.25 : 0.25;
    this.volcanicRockMat.emissiveIntensity = enabled ? 0.42 : 0.0;
    this.volcanicBoulderMat.emissiveIntensity = enabled ? 0.28 : 0.0;
    this.gasWindowMat.emissiveIntensity = enabled ? 2.4 : 1.15;
    this.oasisLanternMat.emissiveIntensity = enabled ? 1.65 : 1.05;
    this.waterfallMat.emissiveIntensity = enabled ? 0.35 : 0.0;
  }

  public setAtmosphereTint(volcanicBlend: number, nightBlend = 0): void {
    this.nightBlend = nightBlend;
    this.cMistTmpNight.copy(this.cMistNight).lerp(this.cMistVolcNight, volcanicBlend);
    this.cliffMistMat.color
      .copy(this.cMistDay)
      .lerp(this.cMistVolc, volcanicBlend)
      .lerp(this.cMistTmpNight, nightBlend);
    if (this.bloomEnabled) {
      this.volcanicRockMat.emissiveIntensity = THREE.MathUtils.lerp(0.42, 1.18, nightBlend);
      this.volcanicBoulderMat.emissiveIntensity = THREE.MathUtils.lerp(0.28, 0.88, nightBlend);
      this.oasisWindowMat.emissiveIntensity = THREE.MathUtils.lerp(0.0, 2.45, nightBlend);
      this.oasisWindowCoolMat.emissiveIntensity = THREE.MathUtils.lerp(0.0, 1.9, nightBlend);
      this.oasisLanternMat.emissiveIntensity = THREE.MathUtils.lerp(1.5, 3.25, nightBlend);
    } else {
      this.volcanicRockMat.emissiveIntensity = THREE.MathUtils.lerp(0.0, 0.32, nightBlend);
      this.volcanicBoulderMat.emissiveIntensity = THREE.MathUtils.lerp(0.0, 0.24, nightBlend);
      this.oasisWindowMat.emissiveIntensity = THREE.MathUtils.lerp(0.0, 0.95, nightBlend);
      this.oasisWindowCoolMat.emissiveIntensity = THREE.MathUtils.lerp(0.0, 0.78, nightBlend);
      this.oasisLanternMat.emissiveIntensity = THREE.MathUtils.lerp(0.0, 1.15, nightBlend);
    }
  }

  /**
   * Returns up to `maxCount` nearest flaming roadside barrel fire positions near the player
   * (zero allocations) so Night mode can attach real dynamic firelight spill.
   */
  public getNearestBarrelFires(
    playerX: number,
    playerZ: number,
    out: THREE.Vector3[],
    maxCount = 2
  ): number {
    const foundDist = this._barrelFireDists;
    let count = 0;
    for (let c = 0; c < this.chunks.length; c++) {
      const fires = this.chunks[c].barrelFires;
      for (let i = 0; i < fires.length; i++) {
        const p = fires[i];
        const dz = p.z - playerZ;
        // Prefer barrels alongside or ahead of the player (-Z direction)
        if (dz > 18 || dz < -110) continue;
        const dx = p.x - playerX;
        const dSq = dx * dx + dz * dz;
        if (count < maxCount) {
          out[count].copy(p);
          foundDist[count] = dSq;
          count++;
        } else {
          let worst = 0;
          for (let j = 1; j < maxCount; j++) {
            if (foundDist[j] > foundDist[worst]) worst = j;
          }
          if (dSq < foundDist[worst]) {
            out[worst].copy(p);
            foundDist[worst] = dSq;
          }
        }
      }
    }
    return count;
  }

  /**
   * Hides entire world chunks outside the camera frustum so the renderer and
   * shadow cascades skip traversing hundreds of off-screen child meshes.
   * Returns the number of chunks culled.
   */
  public updateFrustumCulling(camera: THREE.Camera): number {
    camera.updateMatrixWorld();
    this.projScreenMatrix.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse
    );
    this.frustum.setFromProjectionMatrix(this.projScreenMatrix);
    const camZ = camera.position.z;
    const cullFolDist = this.foliageCullDistance;
    let culled = 0;
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      const visible = this.frustum.intersectsBox(c.bounds);
      c.group.visible = visible;
      if (!visible) {
        culled++;
        continue;
      }
      const midZ = c.startZ - CHUNK_LENGTH * 0.5;
      const distZ = Math.abs(midZ - camZ);
      const useMidLod = distZ > 80;
      for (let l = 0; l < c.lodSwaps.length; l++) {
        const ls = c.lodSwaps[l];
        const targetGeo = useMidLod ? ls.midGeo : ls.nearGeo;
        if (ls.mesh.geometry !== targetGeo) {
          ls.mesh.geometry = targetGeo;
        }
        ls.mesh.castShadow = ls.nearGeo === this.archGeo && !this.mobile60fps && !useMidLod;
      }
      if (c.foliageMeshes.length > 0) {
        const foliageVisible =
          !this.mobile60fps || distZ <= cullFolDist + CHUNK_LENGTH * 0.5;
        for (let f = 0; f < c.foliageMeshes.length; f++) {
          const fm = c.foliageMeshes[f];
          if (c.foliage3dMeshes.includes(fm)) {
            fm.visible = foliageVisible && this.foliage3dEnabled;
          } else if (c.foliage2dMeshes.includes(fm)) {
            fm.visible = foliageVisible && !this.foliage3dEnabled;
          } else {
            fm.visible = foliageVisible;
          }
        }
      }
    }
    return culled;
  }

  public update(playerZ: number, nextChunkSeed: () => number, dt = 0.016): void {
    this.waterNormalTex.offset.y -= dt * 0.08;
    this.waterNormalTex.offset.x += dt * 0.025;

    // Continuously flow molten lava rivers along the volcanic roadside and down volcano flanks
    const lavaScrollY = dt * 0.14;
    const lavaScrollX = dt * 0.028;
    this.lavaMapTex.offset.y -= lavaScrollY;
    this.lavaMapTex.offset.x += lavaScrollX;
    this.lavaNormalTex.offset.y -= lavaScrollY;
    this.lavaNormalTex.offset.x += lavaScrollX;
    this.lavaRoughTex.offset.y -= lavaScrollY;
    this.lavaRoughTex.offset.x += lavaScrollX;
    this.lavaEmissiveTex.offset.y -= lavaScrollY;
    this.lavaEmissiveTex.offset.x += lavaScrollX;
    // Animate cascading oasis waterfalls
    this.waterfallTex.offset.y += dt * 1.45;
    if (this.bloomEnabled) {
      const nightBoost = THREE.MathUtils.lerp(1.0, 1.58, this.nightBlend);
      const pulse = (2.05 + Math.sin(performance.now() * 0.0028) * 0.35) * nightBoost;
      this.lavaMat.emissiveIntensity = pulse;
    } else {
      this.lavaMat.emissiveIntensity = THREE.MathUtils.lerp(0.25, 0.9, this.nightBlend);
    }

    let minStartZ = Infinity;
    for (let i = 0; i < this.chunks.length; i++) {
      if (this.chunks[i].startZ < minStartZ) {
        minStartZ = this.chunks[i].startZ;
      }
    }

    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i];
      if (chunk.startZ - CHUNK_LENGTH > playerZ + 52) {
        minStartZ -= CHUNK_LENGTH;
        chunk.startZ = minStartZ;
        this.populateChunk(chunk, nextChunkSeed());
      }
    }
  }

  public reset(): void {
    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i];
      chunk.startZ = 64 - i * CHUNK_LENGTH;
      this.populateChunk(chunk, i);
    }
  }

  public dispose(): void {
    this.sandMat.dispose();
    this.mesaMat.dispose();
    this.rockMat.dispose();
    this.woodMat.dispose();
    this.rustMetalMat.dispose();
    this.barrelMat.dispose();
    this.fireMat.dispose();
    this.cactusMat.dispose();
    this.scrubMat.dispose();
    this.shrub3dMat.dispose();
    this.grass3dMat.dispose();
    for (const twin of this.lambertTwins.values()) {
      twin.dispose();
    }
    this.lambertTwins.clear();
    this.signYellowMat.dispose();
    this.bannerMat.dispose();
    this.bannerAltMat.dispose();
    this.waterNormalTex.dispose();
    this.waterMat.dispose();
    this.gasSignTex.dispose();
    this.gasStuccoMat.dispose();
    this.gasRoofMat.dispose();
    this.gasPadMat.dispose();
    this.gasWindowMat.dispose();
    this.gasPumpMat.dispose();
    this.gasSignMat.dispose();
    this.guardrailMat.dispose();
    this.cliffMistMat.dispose();
    this.asphaltMat.dispose();
    this.volcanicRockMat.dispose();
    this.volcanicBoulderMat.dispose();
    this.obsidianMat.dispose();
    this.lavaMapTex.dispose();
    this.lavaNormalTex.dispose();
    this.lavaRoughTex.dispose();
    this.lavaEmissiveTex.dispose();
    this.lavaMat.dispose();
    this.volcanoAshMat.dispose();

    // AssetRegistry owns mesaGeo/spireGeo/archGeo/volcanoGeo/saguaro/shrub3d/grass3d/palmFrond3dGeo
    this.bushGeo.dispose();
    this.pebbleGeo.dispose();
    this.barrelGeo.dispose();
    this.fireCardGeo.dispose();
    this.gatePostGeo.dispose();
    this.gateStrutGeo.dispose();
    this.gateFootingGeo.dispose();
    this.gateBeamGeo.dispose();
    this.gateStripeGeo.dispose();
    this.stakeGeo.dispose();
    this.signBoardGeo.dispose();
    this.guardPostGeo.dispose();
    this.guardRailGeo.dispose();
    this.gasPadGeo.dispose();
    this.gasPillarGeo.dispose();
    this.gasCanopyGeo.dispose();
    this.gasSignGeo.dispose();
    this.gasPumpGeo.dispose();
    this.gasStoreGeo.dispose();
    this.gasStoreRoofGeo.dispose();
    this.gasAwningGeo.dispose();
    this.gasWindowGeo.dispose();
    this.cliffMistGeo.dispose();
    this.basaltSpireGeo.dispose();
    this.craterDiscGeo.dispose();
    this.volcanoStreakGeo.dispose();
    this.ashPuffGeo.dispose();
    this.oasisSandstoneTex.dispose();
    this.oasisCutSandstoneTex.dispose();
    this.oasisTerracottaTex.dispose();
    this.oasisAwningTex.dispose();
    this.oasisGrassTex.dispose();
    this.palmBarkTex.dispose();
    this.palmFrondTex.dispose();
    this.oasisSandstoneMat.dispose();
    this.oasisCutSandstoneMat.dispose();
    this.oasisTerracottaMat.dispose();
    this.oasisDoorMat.dispose();
    this.oasisWindowMat.dispose();
    this.oasisWindowCoolMat.dispose();
    this.oasisAwningMat.dispose();
    this.oasisGrassMat.dispose();
    this.oasisWaterMat.dispose();
    this.palmBarkMat.dispose();
    this.palmFrondMat.dispose();
    this.palmFrond3dMat.dispose();
    this.oasisLanternMat.dispose();
    this.waterfallTex.dispose();
    this.waterfallMat.dispose();
    this.waterfallMistMat.dispose();
    this.bridgePlankTex.dispose();
    this.bridgePlankMat.dispose();
    this.bridgeTimberMat.dispose();
    this.oasisBoxGeo.dispose();
    this.palmSegGeo.dispose();
    this.palmFrondGeo.dispose();
    this.coconutGeo.dispose();

    for (const chunk of this.chunks) {
      chunk.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.userData?.disposeGeo) {
          obj.geometry.dispose();
        }
      });
    }
  }
}
