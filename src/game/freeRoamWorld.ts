import * as THREE from 'three';
import { createFreeRoamTextures, type FreeRoamTextureSet } from './freeRoamTextures';
import {
  applyBedCaustics,
  applyFresnelRim,
  applyMicroDetailPbr,
  applySubsurfaceScattering,
  applyWaterSurface,
} from './sss';
import { AssetRegistry } from '../assets/AssetRegistry';
import { batchStaticMeshes } from './batcher';
import type { ProceduralTextureSet } from './textures';

export const FREE_ROAM_RADIUS = 1450; // 3,000m circular diameter sandbox
export const FREE_ROAM_BOUNDARY_LIMIT = 1460;
export const FREE_ROAM_MAX_CLIMBABLE_SLOPE = 0.72;

// Landmarks coordinates in the 3,000m open-world map
export const FREE_ROAM_LANDMARKS = [
  {
    id: 'dunes',
    name: 'Red Canyon & Winding Passes',
    shortName: 'Canyon & Passes',
    desc: 'Massive terraced sandstone cliff walls carved by wide, driveable winding canyon trails and scenic viewpoints.',
    x: -360,
    z: -120,
    color: '#f59e0b',
    icon: 'mountain',
  },
  {
    id: 'volcano',
    name: 'Volcanic Caldera & Lava Rivers',
    shortName: 'Volcano Caldera',
    desc: 'Porous charcoal basalt slopes laced with braided glowing lava rivers and misty peaks.',
    x: 620,
    z: -620,
    color: '#ef4444',
    icon: 'flame',
  },
  {
    id: 'oasis',
    name: 'Oasis Pool & Arched Stone Bridge',
    shortName: 'Oasis Pool',
    desc: 'Shallow turquoise pool framed by red sandstone canyon walls and spanned by an open arched stone bridge.',
    x: 520,
    z: 520,
    color: '#06b6d4',
    icon: 'droplets',
  },
] as const;

export type FreeRoamLandmark = (typeof FREE_ROAM_LANDMARKS)[number];

// Single Continuous Oasis Pool + Shallow Climbable Bridge Channel + Cove + Cliff-Anchored Canyon Waterfall
export const OASIS_POOL = { x: 520, z: 520, waterY: 2.0, radius: 92.0, bedDepth: 1.25 };
export const OASIS_COVE = { x: 376, z: 424, radius: 42.0 };
const NECK_A = { x: 478, z: 492 };
const NECK_B = { x: 392, z: 434 };
const NECK_HALF_WIDTH = 14.0;
const BRIDGE_CHANNEL_DEPTH = 1.45; // Window-sill depth (~1.45m -> water reaches bottom of buggy windows!)

// Legacy reference coordinate kept for compatibility (waterfall geometry removed; solid canyon walls enclose pool)
export const WATERFALL_POS = { x: 576, z: 562, topY: 42.0, baseY: 2.0, radius: 13.0 };

// Weathered Arched Stone Bridge spanning perpendicular across the deep narrow cove waist between dry sandy banks
export const STONE_BRIDGE = {
  x: 434,
  z: 462,
  baseY: 3.15,
  archHeight: 3.55,
  length: 48.0,
  width: 13.4,
  yaw: Math.atan2(0.829, 0.559), // Perpendicular to channel axis (-0.829, -0.559)
};
/** Backwards-compatible alias for existing imports/tests. */
export const WOODEN_BRIDGE = {
  x: STONE_BRIDGE.x,
  z: STONE_BRIDGE.z,
  deckY: STONE_BRIDGE.baseY + STONE_BRIDGE.archHeight,
  length: STONE_BRIDGE.length,
  width: STONE_BRIDGE.width,
  yaw: STONE_BRIDGE.yaw,
};
export const VOLCANO_SUMMIT = { x: 620, z: -620, rimY: 66.0, craterY: 48.0, radius: 68.0 };

export interface SolidRockCollider {
  x: number;
  z: number;
  radius: number;
  height: number;
  halfW: number;
  halfD: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  rotY: number;
  contour: ReadonlyArray<{ x: number; z: number }>;
}

// Massive wide continuous canyon cliff massifs (80-200m wide, embedded 20m deep — zero skinny chess-piece pillars)
interface CanyonMassifSpec {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  rotY: number;
  topFlat?: number;
  colR: number;
  isWaterfallCliff?: boolean;
}

const CANYON_MASSIF_SPECS: ReadonlyArray<CanyonMassifSpec> = [
  // Towering West/NW Red Canyon outer wall (210-265m long, 96-118m wide, 84-116m tall)
  { x: -345, z: -360, w: 255, d: 112, h: 98, rotY: 0.24, colR: 60 },
  { x: -565, z: -295, w: 240, d: 108, h: 112, rotY: -0.38, colR: 58 },
  { x: -720, z: -135, w: 260, d: 114, h: 106, rotY: -1.12, colR: 60 },
  { x: -745, z: 75, w: 250, d: 108, h: 96, rotY: -1.48, colR: 58 },
  { x: -640, z: 270, w: 235, d: 104, h: 88, rotY: 0.92, colR: 54 },
  { x: -455, z: 395, w: 220, d: 98, h: 82, rotY: 0.35, colR: 52 },
  // Inner towering gorge walls creating narrow winding off-road canyon pathways right along CANYON_TRAIL_POINTS
  { x: -175, z: -248, w: 215, d: 96, h: 92, rotY: 0.34, colR: 50 },
  { x: -315, z: -205, w: 165, d: 84, h: 86, rotY: 0.18, colR: 46 },
  { x: -255, z: -18, w: 168, d: 80, h: 78, rotY: -0.36, colR: 44 },
  { x: -355, z: 185, w: 205, d: 92, h: 80, rotY: -0.22, colR: 48 },
  { x: -205, z: 280, w: 175, d: 86, h: 72, rotY: -0.58, colR: 44 },
  // North-West spur cliff range framing the valley vista with a dramatic narrow gorge entry
  { x: -45, z: -435, w: 205, d: 96, h: 84, rotY: 0.08, colR: 48 },
  { x: 145, z: -395, w: 190, d: 92, h: 76, rotY: -0.28, colR: 44 },
  // Towering Sandstone Gorge enclosing the Oasis Pool shoreline along back vector (0.8, 0.6)
  // 1. Flat-topped massive sill cliff pedestal facing the Oasis Pool (exact topY = 42.0m)
  { x: 616, z: 592, w: 148, d: 68, h: 42, rotY: Math.atan2(-0.8, -0.6), topFlat: 1, colR: 36, isWaterfallCliff: true },
  // 2. Left & Right towering canyon gorge shoulder walls framing the pool vista
  { x: 695, z: 515, w: 135, d: 112, h: 98, rotY: Math.atan2(-0.8, -0.6) + 0.12, colR: 48 },
  { x: 562, z: 688, w: 138, d: 114, h: 102, rotY: Math.atan2(-0.8, -0.6) - 0.12, colR: 48 },
  // 3. Enormous rear canyon gorge backwall closing the horizon
  { x: 715, z: 670, w: 300, d: 122, h: 118, rotY: Math.atan2(-0.8, -0.6), colR: 62 },
  // 4. Outer flanking canyon wing ranges curving around the Oasis Pool valley
  { x: 725, z: 458, w: 215, d: 102, h: 88, rotY: -0.92, colR: 50 },
  { x: 495, z: 720, w: 225, d: 104, h: 86, rotY: 0.16, colR: 52 },
  { x: 755, z: 595, w: 240, d: 112, h: 104, rotY: -0.55, colR: 56 },
];

// Initialized below once shared displacement & terrain helpers are declared
const _rockColliders: SolidRockCollider[] = [];
export const FREE_ROAM_ROCK_COLLIDERS: ReadonlyArray<SolidRockCollider> = _rockColliders;

// Driveable winding dirt/sand canyon trails & switchback overlook path carved smoothly through the formations
const CANYON_TRAIL_POINTS: ReadonlyArray<{ x: number; z: number; targetY: number; halfW: number }> = [
  { x: 0, z: 0, targetY: 0.5, halfW: 38 },
  { x: -115, z: -42, targetY: 2.0, halfW: 34 },
  { x: -245, z: -82, targetY: 4.5, halfW: 32 },
  { x: -385, z: -102, targetY: 7.5, halfW: 32 },
  { x: -492, z: -125, targetY: 12.0, halfW: 30 },
  { x: -475, z: -18, targetY: 16.5, halfW: 28 },
  { x: -428, z: 58, targetY: 19.5, halfW: 28 },
  // Second loop branch leading back toward southern dunes & oasis
  { x: -260, z: 32, targetY: 5.5, halfW: 30 },
  { x: -135, z: 105, targetY: 2.5, halfW: 32 },
  { x: 40, z: 195, targetY: 2.2, halfW: 34 },
  { x: 240, z: 320, targetY: 3.0, halfW: 32 },
  { x: 380, z: 385, targetY: 3.0, halfW: 30 },
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function distToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { dist: number; t: number } {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  const t = lenSq > 0.0001 ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq)) : 0;
  const cx = ax + vx * t;
  const cz = az + vz * t;
  return { dist: Math.hypot(px - cx, pz - cz), t };
}

/** Transforms world (x, z) into local coordinates along the Arched Stone Bridge. */
function worldToBridgeLocal(x: number, z: number): { lx: number; lz: number } {
  const dx = x - STONE_BRIDGE.x;
  const dz = z - STONE_BRIDGE.z;
  const c = Math.cos(STONE_BRIDGE.yaw);
  const s = Math.sin(STONE_BRIDGE.yaw);
  return {
    lx: dx * c - dz * s,
    lz: dx * s + dz * c,
  };
}

/** Smooth parabolic stone arch elevation along bridge length. */
export function stoneBridgeDeckYAtLocalX(lx: number): number {
  const halfLen = STONE_BRIDGE.length * 0.5;
  const t = Math.max(-1, Math.min(1, lx / halfLen));
  return STONE_BRIDGE.baseY + (1 - t * t) * STONE_BRIDGE.archHeight;
}

/**
 * Signed distance (< 0 inside water, > 0 on dry land) to the single unified Oasis Pool + Narrow Cove.
 * Uses a smooth union (smin) of the main waterfall basin, narrow bridge waist channel, and cove lobe.
 */
export function oasisPoolSignedDist(x: number, z: number): number {
  const dMain = Math.hypot(x - OASIS_POOL.x, z - OASIS_POOL.z) - OASIS_POOL.radius;
  const dCove = Math.hypot(x - OASIS_COVE.x, z - OASIS_COVE.z) - OASIS_COVE.radius;
  const dNeck = distToSegment(x, z, NECK_A.x, NECK_A.z, NECK_B.x, NECK_B.z).dist - NECK_HALF_WIDTH;

  // Smooth minimum for natural organic shoreline curves
  const k = 12.0;
  const smin = (a: number, b: number) => {
    const h = Math.max(k - Math.abs(a - b), 0.0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  };
  return smin(smin(dMain, dNeck), dCove);
}

/** Computes exact depth (>0 underwater, 0 on dry land) of the Oasis Pool at (x, z). */
export function oasisPoolDepthAt(x: number, z: number): number {
  if (isOnStoneBridge(x, z)) return 0;
  if (oasisPoolSignedDist(x, z) >= 0.0) return 0;
  const floorY = freeRoamTerrainHeight(x, z);
  return Math.max(0, OASIS_POOL.waterY - floorY);
}

/** Returns distance from the nearest point on the driveable canyon trail and interpolated height. */
function sampleCanyonTrail(x: number, z: number): { blend: number; y: number } {
  let bestDist = Infinity;
  let bestY = 0;
  let bestHalfW = 30;

  // Main winding canyon pass (indices 0..6)
  for (let i = 0; i < 6; i++) {
    const a = CANYON_TRAIL_POINTS[i];
    const b = CANYON_TRAIL_POINTS[i + 1];
    const seg = distToSegment(x, z, a.x, a.z, b.x, b.z);
    if (seg.dist < bestDist) {
      bestDist = seg.dist;
      bestY = a.targetY + (b.targetY - a.targetY) * seg.t;
      bestHalfW = a.halfW + (b.halfW - a.halfW) * seg.t;
    }
  }
  // Return loop to oasis (indices 7..11)
  for (let i = 7; i < CANYON_TRAIL_POINTS.length - 1; i++) {
    const a = CANYON_TRAIL_POINTS[i];
    const b = CANYON_TRAIL_POINTS[i + 1];
    const seg = distToSegment(x, z, a.x, a.z, b.x, b.z);
    if (seg.dist < bestDist) {
      bestDist = seg.dist;
      bestY = a.targetY + (b.targetY - a.targetY) * seg.t;
      bestHalfW = a.halfW + (b.halfW - a.halfW) * seg.t;
    }
  }

  const blend = 1 - smoothstep(bestHalfW * 0.55, bestHalfW * 1.45, bestDist);
  return { blend, y: bestY };
}

/**
 * Pure underlying TERRAIN mesh height solver (excludes the elevated Arched Stone Bridge deck so
 * the sunken turquoise pool water stays completely open underneath the hollow semicircular arch!).
 */
function freeRoamTerrainHeightInternal(x: number, z: number, includeMassifApron: boolean): number {
  const r = Math.hypot(x, z);

  // 1. Natural rolling golden valley hills & desert dunes
  let y =
    Math.sin(x * 0.0082 + z * 0.0064) * 8.2 +
    Math.cos(x * 0.016 - z * 0.014) * 4.8 +
    Math.sin(x * 0.032 + z * 0.028) * 1.6;

  // Flatten spawn valley pad slightly around (0, 0)
  const spawnFlat = 1 - smoothstep(18, 95, r);
  y = y * (1 - spawnFlat * 0.72);

  // Natural rolling jump swells in western dunes
  const dRamp1 = Math.hypot(x - -215, z - -145);
  if (dRamp1 < 42) {
    const p = 1 - dRamp1 / 42;
    y += p * p * 8.5;
  }
  const dRamp2 = Math.hypot(x - -465, z - 305);
  if (dRamp2 < 46) {
    const p = 1 - dRamp2 / 46;
    y += p * p * 9.5;
  }

  // Broad raised natural canyon massif shoulders integrated smoothly into the terrain
  const dWestRange = distToSegment(x, z, -360, -340, -645, -140).dist;
  if (dWestRange < 140) {
    const wT = 1 - smoothstep(28, 140, dWestRange);
    y += wT * wT * 26.0;
  }
  const dSouthRange = distToSegment(x, z, -650, 20, -410, 340).dist;
  if (dSouthRange < 130) {
    const sT = 1 - smoothstep(28, 130, dSouthRange);
    y += sT * sT * 22.0;
  }

  // Carve wide, driveable winding canyon passes & scenic switchbacks right through the terrain
  const trail = sampleCanyonTrail(x, z);
  if (trail.blend > 0.001) {
    y = y * (1 - trail.blend * 0.88) + trail.y * (trail.blend * 0.88);
  }

  // 2. Volcanic Biome & Climbable Mountain Slopes (North-East Sector)
  const dVolc = Math.hypot(x - VOLCANO_SUMMIT.x, z - VOLCANO_SUMMIT.z);
  if (dVolc < 560) {
    const t = 1 - dVolc / 560;
    const baseCone = Math.pow(t, 1.38) * 68.0;

    // Driveable spiral ridge bench winding up the basalt mountainside
    const targetR = 460 - t * 380;
    const ridgeDist = Math.abs(dVolc - targetR);
    let ridgeElev = 0;
    if (ridgeDist < 28) {
      ridgeElev = (1 - smoothstep(0, 28, ridgeDist)) * 5.2;
    }

    let craterDepth = 0;
    if (dVolc < VOLCANO_SUMMIT.radius) {
      const craterProg = 1 - dVolc / VOLCANO_SUMMIT.radius;
      craterDepth = craterProg * craterProg * 19.0;
    }

    const blend = smoothstep(0, 0.25, t);
    const volcY = baseCone + ridgeElev - craterDepth;
    y = Math.max(y, y * (1 - blend) + volcY * blend);
  }

  // 3. Single Unified Oasis Pool, Narrow Cove & Grounded Waterfall Cliff Plateau (South-East Sector)
  const poolSd = oasisPoolSignedDist(x, z);

  // Gently level the dry sandy beach shoreline ring surrounding the entire pool + cove
  if (poolSd < 85) {
    const shoreFlat = 1 - smoothstep(0, 85, Math.max(0, poolSd));
    const bankY = OASIS_POOL.waterY + 0.95;
    y = y * (1 - shoreFlat * 0.9) + bankY * (shoreFlat * 0.9);
  }

  // Smooth gently sloped sandy main pool basin (~1.25m deep -> bottom of car windows, easy to climb out everywhere!)
  if (poolSd < 5.0) {
    const basinT = smoothstep(5.0, -16.0, poolSd);
    const poolFloor = OASIS_POOL.waterY - OASIS_POOL.bedDepth;
    y = y * (1 - basinT) + poolFloor * basinT;
  }

  // Carve the bridge channel & second cove smoothly to window-sill depth (~1.45m deep -> y = 0.55m)
  // with gentle climbable banks (slope < 0.25!) so vehicles can drive straight out from ANY side!
  const neckSeg = distToSegment(x, z, NECK_A.x, NECK_A.z, NECK_B.x, NECK_B.z);
  const dCove = Math.hypot(x - OASIS_COVE.x, z - OASIS_COVE.z);
  const channelDist = Math.min(
    neckSeg.dist - NECK_HALF_WIDTH,
    dCove - OASIS_COVE.radius
  );
  if (channelDist < 6.0) {
    const coveT = smoothstep(6.0, -14.0, channelDist);
    const coveFloor = OASIS_POOL.waterY - BRIDGE_CHANNEL_DEPTH;
    const targetFloor = Math.min(y, coveFloor);
    y = y * (1 - coveT) + targetFloor * coveT;
  }

  // Connect towering canyon gorge ridges solidly behind the waterfall (exact topY = 42m lip + high back walls)
  const dPlat = Math.hypot(x - 634, z - 606);
  if (dPlat < 195 && poolSd > -8) {
    const platWeight = smoothstep(50, 140, 195 - dPlat);
    const poolFade = smoothstep(-8, 16, poolSd);
    y = Math.max(y, platWeight * poolFade * (WATERFALL_POS.topY - 0.5));
  }

  // Gentle earthen approach ramps leading onto BOTH dry-bank ends of the Arched Stone Bridge (strictly outside water!)
  const { lx, lz } = worldToBridgeLocal(x, z);
  const halfLen = STONE_BRIDGE.length * 0.5;
  const halfW = STONE_BRIDGE.width * 0.5;
  if (Math.abs(lx) > halfLen - 2.0 && Math.abs(lx) <= halfLen + 14.0 && Math.abs(lz) <= halfW + 4.5) {
    const rampX = Math.max(0, Math.abs(lx) - halfLen) / 14.0;
    const rampZ = Math.max(0, Math.abs(lz) - halfW) / 4.5;
    const rampBlend = (1 - smoothstep(0, 1, rampX)) * (1 - smoothstep(0, 1, rampZ));
    const bankFade = smoothstep(1.0, 6.0, poolSd);
    const targetEndY = STONE_BRIDGE.baseY;
    y = Math.max(y, y * (1 - rampBlend * bankFade) + targetEndY * (rampBlend * bankFade));
  }

  // 3b. Gentle concave off-road talus apron wrapping every canyon massif so players can drive smoothly up onto banked canyon skirts
  if (includeMassifApron) {
    const poolFade = smoothstep(0.0, 20.0, poolSd);
    if (poolFade > 0.001) {
      const trailClear = 1.0 - trail.blend * 0.7;
      let maxBerm = 0;
      for (let i = 0; i < CANYON_MASSIF_SPECS.length; i++) {
        const s = CANYON_MASSIF_SPECS[i];
        const dxW = x - s.x;
        const dzW = z - s.z;
        const maxRange = Math.max(s.w, s.d) * 0.85 + 42.0;
        if (Math.abs(dxW) > maxRange || Math.abs(dzW) > maxRange) continue;
        const cosR = Math.cos(s.rotY);
        const sinR = Math.sin(s.rotY);
        const lx = dxW * cosR - dzW * sinR;
        const lz = dxW * sinR + dzW * cosR;
        const ex = Math.max(0, Math.abs(lx) - s.w * 0.5);
        const ez = Math.max(0, Math.abs(lz) - s.d * 0.5);
        const dOut = Math.hypot(ex, ez);
        const apronW = 36.0;
        if (dOut < apronW) {
          const t = 1 - smoothstep(0, apronW, dOut);
          const berm = t * t * Math.min(11.0, s.h * 0.22);
          if (berm > maxBerm) maxBerm = berm;
        }
      }
      y += maxBerm * poolFade * trailClear;
    }
  }

  // 4. Distant outer canyon boundary cliffs ringing the 3,000m circular map
  if (r > 1220) {
    const cliffT = smoothstep(1220, FREE_ROAM_BOUNDARY_LIMIT, r);
    const bluffRidge = Math.sin(Math.atan2(z, x) * 16.0) * 12.0;
    y += cliffT * (84.0 + bluffRidge);
  }

  return y;
}

export function freeRoamTerrainHeight(x: number, z: number): number {
  return freeRoamTerrainHeightInternal(x, z, true);
}

/**
 * Shared deep-grounded base elevation across center, corners, and edges so ZERO section
 * of any canyon massif ever floats above sloped terrain (combined with 30m underground skirt).
 */
function getCanyonMassifBaseY(spec: CanyonMassifSpec): number {
  const cosR = Math.cos(spec.rotY);
  const sinR = Math.sin(spec.rotY);
  const hw = spec.w * 0.5;
  const hd = spec.d * 0.5;
  let minY = freeRoamTerrainHeightInternal(spec.x, spec.z, false);
  const samples = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
    [0, -hd],
    [0, hd],
    [-hw, 0],
    [hw, 0],
  ];
  for (let i = 0; i < samples.length; i++) {
    const [lx, lz] = samples[i];
    const wx = spec.x + lx * cosR + lz * sinR;
    const wz = spec.z - lx * sinR + lz * cosR;
    const sy = freeRoamTerrainHeightInternal(wx, wz, false);
    if (sy < minY) minY = sy;
  }
  return spec.isWaterfallCliff ? Math.min(0.0, minY) : minY - 1.5;
}

const BRIDGE_ARCH_SPAN = 14.6;

/**
 * Full driveable surface height solver for vehicles and physics:
 * matches `freeRoamTerrainHeight` everywhere, EXCEPT lifts cleanly onto the curved deck
 * when driving across the Arched Stone Bridge!
 */
export function freeRoamGroundHeight(x: number, z: number): number {
  const terrainY = freeRoamTerrainHeight(x, z);
  const { lx, lz } = worldToBridgeLocal(x, z);
  const halfLen = STONE_BRIDGE.length * 0.5;
  const halfW = STONE_BRIDGE.width * 0.5;
  if (Math.abs(lx) <= halfLen && Math.abs(lz) <= halfW + 0.3) {
    return Math.max(terrainY, stoneBridgeDeckYAtLocalX(lx));
  }
  return terrainY;
}

/**
 * Height-aware driveable surface solver allowing vehicles to drive BOTH over the top of
 * the Arched Stone Bridge AND right underneath its hollow arch through the turquoise channel!
 */
export function freeRoamDriveHeight(x: number, z: number, currentY: number): number {
  const terrainY = freeRoamTerrainHeight(x, z);
  const { lx, lz } = worldToBridgeLocal(x, z);
  const halfLen = STONE_BRIDGE.length * 0.5;
  const halfW = STONE_BRIDGE.width * 0.5;
  if (Math.abs(lx) <= halfLen && Math.abs(lz) <= halfW + 0.3) {
    const deckY = stoneBridgeDeckYAtLocalX(lx);
    // If vehicle is down inside the water channel under the hollow arch, keep it on the submerged bed!
    if (Math.abs(lx) < BRIDGE_ARCH_SPAN + 0.8 && currentY < deckY - 1.55) {
      return terrainY;
    }
    return Math.max(terrainY, deckY);
  }
  return terrainY;
}

/** Computes terrain slope magnitude |∇h| using symmetric finite differences. */
export function freeRoamSlopeAt(x: number, z: number): { slope: number; gx: number; gz: number } {
  const eps = 2.0;
  const hL = freeRoamGroundHeight(x - eps, z);
  const hR = freeRoamGroundHeight(x + eps, z);
  const hD = freeRoamGroundHeight(x, z - eps);
  const hU = freeRoamGroundHeight(x, z + eps);
  const gx = (hR - hL) / (2 * eps);
  const gz = (hU - hD) / (2 * eps);
  return { slope: Math.hypot(gx, gz), gx, gz };
}

/**
 * Returns biome weighting for graphics, lighting, sky haze, and textures in Free Roam.
 */
export function freeRoamBiomeAt(x: number, z: number): {
  sector: 'dunes' | 'volcano' | 'oasis' | 'valley';
  volcanicBlend: number;
  oasisBlend: number;
  canyonBlend: number;
  valleyBlend: number;
} {
  const dVolc = Math.hypot(x - VOLCANO_SUMMIT.x, z - VOLCANO_SUMMIT.z);
  const volcanicBlend = 1 - smoothstep(180, 560, dVolc);

  const poolSd = oasisPoolSignedDist(x, z);
  const oasisBlend = 1 - smoothstep(45, 290, Math.max(0, poolSd));

  const dCanyon = Math.hypot(x - -360, z - -100);
  const canyonBlend = 1 - smoothstep(180, 580, dCanyon);

  const valleyBlend = Math.max(0, 1 - Math.max(volcanicBlend, oasisBlend, canyonBlend));

  let sector: 'dunes' | 'volcano' | 'oasis' | 'valley' = 'valley';
  if (volcanicBlend > 0.45 && volcanicBlend >= oasisBlend) {
    sector = 'volcano';
  } else if (oasisBlend > 0.45) {
    sector = 'oasis';
  } else if (canyonBlend > 0.45) {
    sector = 'dunes';
  }

  return { sector, volcanicBlend, oasisBlend, canyonBlend, valleyBlend };
}

/** Checks if the vehicle is on the arched stone bridge. */
export function isOnStoneBridge(x: number, z: number): boolean {
  const { lx, lz } = worldToBridgeLocal(x, z);
  return Math.abs(lx) <= STONE_BRIDGE.length * 0.5 + 0.6 && Math.abs(lz) <= STONE_BRIDGE.width * 0.5 + 0.3;
}

/** Backwards-compatible alias for existing tests/calls. */
export function isOnWoodenBridge(x: number, z: number): boolean {
  return isOnStoneBridge(x, z);
}

/** Checks if the vehicle is currently inside the single unified turquoise Oasis Pool / Cove. */
export function isInsideOasisPool(x: number, z: number): boolean {
  if (isOnStoneBridge(x, z)) return false;
  return oasisPoolSignedDist(x, z) < -1.0;
}

/** Waterfall geometry has been removed from Free Roam; returns no collision. */
export function checkWaterfallCollision(
  _x: number,
  _z: number
): { hit: boolean; pushX: number; pushZ: number } {
  return { hit: false, pushX: 0, pushZ: 0 };
}

/** Clamps vehicle inside the 3,000m circular map boundary with smooth repulsive bounce. */
export function clampFreeRoamBoundary(
  x: number,
  z: number
): { x: number; z: number; hit: boolean; bounceX: number; bounceZ: number } {
  const r = Math.hypot(x, z);
  if (r > FREE_ROAM_BOUNDARY_LIMIT) {
    const push = r - FREE_ROAM_BOUNDARY_LIMIT;
    const nx = x / r;
    const nz = z / r;
    return {
      x: x - nx * push,
      z: z - nz * push,
      hit: true,
      bounceX: -nx * 12.0,
      bounceZ: -nz * 12.0,
    };
  }
  return { x, z, hit: false, bounceX: 0, bounceZ: 0 };
}

/**
 * Full solid collision & slope-wall blocking solver for Free Roam:
 * prevents phasing through canyon cliff walls, steep slopes (> 0.55), waterfall impact column,
 * stone bridge side parapets, and outer canyon bluffs.
 */
export function resolveFreeRoamCollisions(
  x: number,
  z: number,
  prevX: number,
  prevZ: number,
  vehicleRadius = 2.0,
  currentY?: number
): {
  x: number;
  z: number;
  hit: boolean;
  hitKind: 'none' | 'rock' | 'cliff' | 'parapet' | 'waterfall' | 'boundary';
  nx: number;
  nz: number;
} {
  let rx = x;
  let rz = z;
  let hit = false;
  let hitKind: 'none' | 'rock' | 'cliff' | 'parapet' | 'waterfall' | 'boundary' = 'none';
  let nx = 0;
  let nz = 0;

  // 1. Stone bridge: support BOTH driving on top (solid parapets) AND driving under the hollow arch (solid stone piers)!
  const bl = worldToBridgeLocal(rx, rz);
  const prevBl = worldToBridgeLocal(prevX, prevZ);
  const halfLen = STONE_BRIDGE.length * 0.5;
  const halfW = STONE_BRIDGE.width * 0.5;
  const maxDeckZ = halfW - 1.15;
  const deckYAtCar = stoneBridgeDeckYAtLocalX(bl.lx);
  const isUnderBridge = currentY !== undefined && currentY < deckYAtCar - 1.55;
  const cB = Math.cos(STONE_BRIDGE.yaw);
  const sB = Math.sin(STONE_BRIDGE.yaw);

  if (isUnderBridge) {
    // Allow driving freely straight through the hollow arch water channel; collide ONLY with the FINITE masonry piers
    // (fixes the teleport bug that previously snapped cars anywhere in the bridge Z-strip from the Oasis Pool back inside the arch!)
    const pierOuterX = halfLen + 3.5;
    if (Math.abs(bl.lz) <= halfW + vehicleRadius) {
      for (const side of [-1, 1]) {
        const pMinX = side === -1 ? -pierOuterX : BRIDGE_ARCH_SPAN;
        const pMaxX = side === -1 ? -BRIDGE_ARCH_SPAN : pierOuterX;
        const pMinZ = -halfW;
        const pMaxZ = halfW;
        const nearX = Math.max(pMinX, Math.min(pMaxX, bl.lx));
        const nearZ = Math.max(pMinZ, Math.min(pMaxZ, bl.lz));
        const dxP = bl.lx - nearX;
        const dzP = bl.lz - nearZ;
        const distSq = dxP * dxP + dzP * dzP;
        const insidePier =
          bl.lx > pMinX && bl.lx < pMaxX && bl.lz > pMinZ && bl.lz < pMaxZ;
        if (insidePier || distSq < vehicleRadius * vehicleRadius) {
          let outLX = 0;
          let outLZ = 0;
          let targetLX = bl.lx;
          let targetLZ = bl.lz;
          if (insidePier) {
            const dLeft = bl.lx - pMinX;
            const dRight = pMaxX - bl.lx;
            const dBack = bl.lz - pMinZ;
            const dFront = pMaxZ - bl.lz;
            const minD = Math.min(dLeft, dRight, dBack, dFront);
            if (minD === dLeft) {
              outLX = -1;
              targetLX = pMinX - vehicleRadius;
            } else if (minD === dRight) {
              outLX = 1;
              targetLX = pMaxX + vehicleRadius;
            } else if (minD === dBack) {
              outLZ = -1;
              targetLZ = pMinZ - vehicleRadius;
            } else {
              outLZ = 1;
              targetLZ = pMaxZ + vehicleRadius;
            }
          } else {
            const dist = Math.sqrt(distSq) || 1;
            outLX = dxP / dist;
            outLZ = dzP / dist;
            targetLX = nearX + outLX * vehicleRadius;
            targetLZ = nearZ + outLZ * vehicleRadius;
          }
          rx = STONE_BRIDGE.x + targetLX * cB + targetLZ * sB;
          rz = STONE_BRIDGE.z - targetLX * sB + targetLZ * cB;
          nx = outLX * cB + outLZ * sB;
          nz = -outLX * sB + outLZ * cB;
          hit = true;
          hitKind = 'rock';
          break;
        }
      }
    }
  } else if (
    Math.abs(bl.lx) <= halfLen + 0.5 &&
    Math.abs(prevBl.lz) <= halfW - 0.5 &&
    Math.abs(bl.lz) > maxDeckZ
  ) {
    const sign = bl.lz >= 0 ? 1 : -1;
    const clampedLz = sign * maxDeckZ;
    rx = STONE_BRIDGE.x + bl.lx * cB + clampedLz * sB;
    rz = STONE_BRIDGE.z - bl.lx * sB + clampedLz * cB;
    nx = -sign * sB;
    nz = -sign * cB;
    hit = true;
    hitKind = 'parapet';
  }

  // 2. Exact closed-contour polygon collision matching EVERY canyon massif's real displaced outer rock face
  // (2 solver iterations prevent squeezing through seams where two canyon walls overlap)
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < FREE_ROAM_ROCK_COLLIDERS.length; i++) {
      const col = FREE_ROAM_ROCK_COLLIDERS[i];
      const cosR = Math.cos(col.rotY);
      const sinR = Math.sin(col.rotY);
      const dx = rx - col.x;
      const dz = rz - col.z;
      // Transform into massif local space (matching Three.js rotation.y)
      const localX = dx * cosR - dz * sinR;
      const localZ = dx * sinR + dz * cosR;

      // Fast tight AABB reject in local space
      if (
        localX < col.minX - vehicleRadius ||
        localX > col.maxX + vehicleRadius ||
        localZ < col.minZ - vehicleRadius ||
        localZ > col.maxZ + vehicleRadius
      ) {
        continue;
      }

      const poly = col.contour;
      const n = poly.length;
      let inside = false;
      let bestDistSq = Infinity;
      let closestX = localX;
      let closestZ = localZ;
      let segAX = 0;
      let segAZ = 0;
      let segBX = 0;
      let segBZ = 0;

      for (let a = 0, b = n - 1; a < n; b = a++) {
        const pa = poly[a];
        const pb = poly[b];
        if ((pa.z > localZ) !== (pb.z > localZ)) {
          const intersectX = ((pb.x - pa.x) * (localZ - pa.z)) / (pb.z - pa.z) + pa.x;
          if (localX < intersectX) inside = !inside;
        }
        const abx = pb.x - pa.x;
        const abz = pb.z - pa.z;
        const lenSq = abx * abx + abz * abz;
        const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((localX - pa.x) * abx + (localZ - pa.z) * abz) / lenSq)) : 0;
        const cx = pa.x + abx * t;
        const cz = pa.z + abz * t;
        const dSq = (localX - cx) * (localX - cx) + (localZ - cz) * (localZ - cz);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          closestX = cx;
          closestZ = cz;
          segAX = pa.x;
          segAZ = pa.z;
          segBX = pb.x;
          segBZ = pb.z;
        }
      }

      if (inside || bestDistSq < vehicleRadius * vehicleRadius) {
        const dist = Math.sqrt(bestDistSq);
        let outLX = 0;
        let outLZ = 0;
        if (dist > 1e-4) {
          const sign = inside ? 1 : -1;
          outLX = ((closestX - localX) / dist) * sign;
          outLZ = ((closestZ - localZ) / dist) * sign;
        } else {
          // Right on edge: use outward perpendicular normal of segment
          const ex = segBX - segAX;
          const ez = segBZ - segAZ;
          const eLen = Math.hypot(ex, ez) || 1;
          outLX = -ez / eLen;
          outLZ = ex / eLen;
          if (outLX * localX + outLZ * localZ < 0) {
            outLX = -outLX;
            outLZ = -outLZ;
          }
        }
        const targetLX = closestX + outLX * vehicleRadius;
        const targetLZ = closestZ + outLZ * vehicleRadius;
        const pushLX = targetLX - localX;
        const pushLZ = targetLZ - localZ;
        rx += pushLX * cosR + pushLZ * sinR;
        rz += -pushLX * sinR + pushLZ * cosR;
        nx = outLX * cosR + outLZ * sinR;
        nz = -outLX * sinR + outLZ * cosR;
        hit = true;
        hitKind = 'rock';
      }
    }
  }

  // 3. Steep canyon wall blocking (slope > 0.72) — skip inside gentle Oasis Pool/Cove banks!
  const poolSd = oasisPoolSignedDist(rx, rz);
  if (!isOnStoneBridge(rx, rz) && poolSd > -0.5) {
    const grad = freeRoamSlopeAt(rx, rz);
    if (grad.slope > FREE_ROAM_MAX_CLIMBABLE_SLOPE) {
      const prevH = freeRoamTerrainHeight(prevX, prevZ);
      const curH = freeRoamTerrainHeight(rx, rz);
      if (curH > prevH - 0.05) {
        const inv = 1 / Math.max(0.0001, grad.slope);
        const downX = -grad.gx * inv;
        const downZ = -grad.gz * inv;
        const excess = Math.min(2.2, (grad.slope - FREE_ROAM_MAX_CLIMBABLE_SLOPE) * 3.8 + 0.35);
        rx = prevX * 0.65 + (rx + downX * excess) * 0.35;
        rz = prevZ * 0.65 + (rz + downZ * excess) * 0.35;
        nx = downX;
        nz = downZ;
        hit = true;
        if (hitKind === 'none') hitKind = 'cliff';
      }
    }
  }

  // 5. Outer 3,000m canyon bluff boundary
  const bound = clampFreeRoamBoundary(rx, rz);
  if (bound.hit) {
    rx = bound.x;
    rz = bound.z;
    const r = Math.hypot(rx, rz) || 1;
    nx = -rx / r;
    nz = -rz / r;
    hit = true;
    hitKind = 'boundary';
  }

  return { x: rx, z: rz, hit, hitKind, nx, nz };
}

/** Creates a 3-plane crossed foliage cluster BufferGeometry for instanced shrubs/grass. */
function createCrossedCardGeometry(width: number, height: number): THREE.BufferGeometry {
  const planes = [0, Math.PI / 3, (Math.PI * 2) / 3];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vertOffset = 0;

  for (const ang of planes) {
    const hw = width * 0.5;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    positions.push(
      -hw * c, 0, -hw * s,
      hw * c, 0, hw * s,
      hw * c, height, hw * s,
      -hw * c, height, -hw * s
    );
    for (let k = 0; k < 4; k++) {
      normals.push(0, 1, 0);
    }
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(
      vertOffset + 0, vertOffset + 1, vertOffset + 2,
      vertOffset + 0, vertOffset + 2, vertOffset + 3
    );
    vertOffset += 4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Single source of truth for displacing canyon massif vertices — shared identically by
 * BOTH the 3D rendered mesh and the exact closed-contour solid collision polygons.
 */
function displaceCanyonVertex(
  px: number,
  py: number,
  pz: number,
  w: number,
  d: number,
  h: number,
  seed: number,
  flatTop: number
): { x: number; y: number; z: number } {
  const embed = 30.0;
  const totalH = h + embed;
  const ny = (py + totalH * 0.5) / totalH; // 0 at embedded base -> 1 at rim
  const ux = px / (w * 0.5);
  const uz = pz / (d * 0.5);

  // Broad stepped talus base widening naturally into the sand floor
  const talusFlare = ny < 0.38 ? Math.pow(1 - ny / 0.38, 1.5) * 0.34 : 0;
  const upperTaper = flatTop > 0.5 ? ny * 0.08 : ny * 0.22;
  const scaleX = 1 + talusFlare - upperTaper;
  const scaleZ = 1 + talusFlare * 1.12 - upperTaper;

  // Organic craggy rock shoulders & buttress alcoves (breaks box silhouette completely)
  const cragX =
    Math.sin(pz * 0.042 + ny * 2.2 + seed) * 8.2 +
    Math.cos(pz * 0.1 - ny * 4.2 + seed * 1.7) * 3.4;
  const cragZ =
    Math.sin(px * 0.036 + ny * 1.9 + seed * 1.3) * 9.0 +
    Math.cos(px * 0.09 + ny * 3.6 - seed * 0.9) * 3.8;

  // Stepped sedimentary rock shelf ledges
  const shelf = Math.sin(ny * 12.0 + Math.sin(px * 0.025 + seed) * 1.8) * 1.75;

  const ox = px * scaleX + cragX * (0.45 + 0.55 * Math.abs(ux)) + Math.sign(px) * shelf;
  const oz = pz * scaleZ + cragZ * (0.45 + 0.55 * Math.abs(uz)) + Math.sign(pz) * shelf * 0.7;
  let oy = py;

  // Undulating mesa rim height (flat exact lip for flatTop massifs)
  if (ny > 0.88 && flatTop < 0.5) {
    const edgeRoll = smoothstep(0.65, 1.0, Math.max(Math.abs(ux), Math.abs(uz)));
    const rimWave =
      Math.sin(ox * 0.024 + seed) * 6.4 +
      Math.cos(oz * 0.038 - seed * 1.4) * 4.2;
    oy += rimWave * (1 - edgeRoll * 0.55) - edgeRoll * 4.5;
  } else if (ny > 0.92 && flatTop > 0.5) {
    oy = totalH * 0.5;
  }

  return { x: ox, y: oy + totalH * 0.5 - embed, z: oz };
}

/**
 * Computes an exact closed 2D collision contour matching the rendered canyon massif's
 * outermost rock surface across the vehicle driving & apron-climbing height envelope.
 */
function buildSolidRockCollider(spec: CanyonMassifSpec, index: number): SolidRockCollider {
  const seed = index * 2.7;
  const flatTop = spec.topFlat ?? 0;
  const embed = 30.0;
  const totalH = spec.h + embed;
  const baseY = getCanyonMassifBaseY(spec);
  const segsW = 14;
  const segsD = 8;
  const cosR = Math.cos(spec.rotY);
  const sinR = Math.sin(spec.rotY);

  // Helper: evaluate outermost displaced point across the local contact height band above terrain
  const sampleOutermost = (px: number, pz: number, axis: 'posZ' | 'negZ' | 'posX' | 'negX') => {
    const wx = spec.x + px * cosR + pz * sinR;
    const wz = spec.z - px * sinR + pz * cosR;
    const terrY = freeRoamTerrainHeight(wx, wz);
    const localMinY = Math.max(-embed, terrY - baseY - 1.5);
    const localMaxY = Math.min(spec.h, Math.max(terrY - baseY + 10.0, 12.0));

    let bestX = px;
    let bestZ = pz;
    let bestMetric = axis === 'posZ' || axis === 'posX' ? -Infinity : Infinity;
    const steps = 6;
    for (let s = 0; s <= steps; s++) {
      const targetLocalY = localMinY + (localMaxY - localMinY) * (s / steps);
      const py = targetLocalY + embed - totalH * 0.5;
      const d = displaceCanyonVertex(px, py, pz, spec.w, spec.d, spec.h, seed, flatTop);
      if (axis === 'posZ' && d.z > bestMetric) {
        bestMetric = d.z;
        bestX = d.x;
        bestZ = d.z;
      } else if (axis === 'negZ' && d.z < bestMetric) {
        bestMetric = d.z;
        bestX = d.x;
        bestZ = d.z;
      } else if (axis === 'posX' && d.x > bestMetric) {
        bestMetric = d.x;
        bestX = d.x;
        bestZ = d.z;
      } else if (axis === 'negX' && d.x < bestMetric) {
        bestMetric = d.x;
        bestX = d.x;
        bestZ = d.z;
      }
    }
    return { x: bestX, z: bestZ };
  };

  const contour: { x: number; z: number }[] = [];
  // Front (+Z) face: left -> right
  for (let i = 0; i <= segsW; i++) {
    const px = -spec.w * 0.5 + (i / segsW) * spec.w;
    contour.push(sampleOutermost(px, spec.d * 0.5, 'posZ'));
  }
  // Right (+X) face: front -> back
  for (let j = segsD - 1; j >= 0; j--) {
    const pz = -spec.d * 0.5 + (j / segsD) * spec.d;
    contour.push(sampleOutermost(spec.w * 0.5, pz, 'posX'));
  }
  // Back (-Z) face: right -> left
  for (let i = segsW - 1; i >= 0; i--) {
    const px = -spec.w * 0.5 + (i / segsW) * spec.w;
    contour.push(sampleOutermost(px, -spec.d * 0.5, 'negZ'));
  }
  // Left (-X) face: back -> front
  for (let j = 1; j < segsD; j++) {
    const pz = -spec.d * 0.5 + (j / segsD) * spec.d;
    contour.push(sampleOutermost(-spec.w * 0.5, pz, 'negX'));
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < contour.length; i++) {
    const pt = contour[i];
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z < minZ) minZ = pt.z;
    if (pt.z > maxZ) maxZ = pt.z;
  }

  return {
    x: spec.x,
    z: spec.z,
    radius: spec.colR,
    height: spec.h,
    halfW: Math.max(Math.abs(minX), Math.abs(maxX)),
    halfD: Math.max(Math.abs(minZ), Math.abs(maxZ)),
    minX,
    maxX,
    minZ,
    maxZ,
    rotY: spec.rotY,
    contour,
  };
}

for (let i = 0; i < CANYON_MASSIF_SPECS.length; i++) {
  _rockColliders.push(buildSolidRockCollider(CANYON_MASSIF_SPECS[i], i));
}

/**
 * Builds a massive, multi-tiered, weathered sandstone canyon cliff massif (80-200m wide,
 * embedded 20m deep below ground so zero gap or chess-piece silhouette ever appears).
 */
function createCanyonMassifGeometry(
  w: number,
  d: number,
  h: number,
  seed: number,
  flatTop = 0
): THREE.BufferGeometry {
  const embed = 30.0;
  const totalH = h + embed;
  const geo = new THREE.BoxGeometry(w, totalH, d, 14, 10, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const v = displaceCanyonVertex(
      pos.getX(i),
      pos.getY(i),
      pos.getZ(i),
      w,
      d,
      h,
      seed,
      flatTop
    );
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  geo.computeVertexNormals();
  return geo;
}

/** Builds a terrain-hugging braided lava ribbon curving down from the volcano summit. */
function createLavaRibbonGeometry(
  startAngle: number,
  maxDist: number,
  baseWidth: number,
  wiggleFreq: number,
  wiggleAmp: number,
  seed: number
): THREE.BufferGeometry {
  const segs = 34;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const r = VOLCANO_SUMMIT.radius * 0.72 + t * (maxDist - VOLCANO_SUMMIT.radius * 0.72);
    const ang = startAngle + Math.sin(t * wiggleFreq + seed) * wiggleAmp;
    const cx = VOLCANO_SUMMIT.x + Math.cos(ang) * r;
    const cz = VOLCANO_SUMMIT.z + Math.sin(ang) * r;
    const tx = -Math.sin(ang);
    const tz = Math.cos(ang);
    const w = baseWidth * (0.7 + Math.sin(t * 9.0 + seed) * 0.22 + t * 0.75);

    const lx = cx - tx * w * 0.5;
    const lz = cz - tz * w * 0.5;
    const rx = cx + tx * w * 0.5;
    const rz = cz + tz * w * 0.5;
    const ly = freeRoamTerrainHeight(lx, lz) + 0.26;
    const ry = freeRoamTerrainHeight(rx, rz) + 0.26;

    positions.push(lx, ly, lz, rx, ry, rz);
    uvs.push(0, t * 4.0, 1, t * 4.0);

    if (i < segs) {
      const b = i * 2;
      indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Deterministic PRNG for repeatable foliage & rock placement. */
function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a continuous water mesh & matching shoreline foam ring spanning the unified
 * Oasis Pool + Narrow Bridge Cove contour at `waterY`.
 */
function createOasisWaterMeshes(
  waterMat: THREE.MeshStandardMaterial,
  foamMat: THREE.MeshBasicMaterial
): { waterMesh: THREE.Mesh; shorelineFoam: THREE.Mesh } {
  // Sample a high-res horizontal patch around the unified pool + cove, keeping only submerged triangles
  const minX = 322;
  const maxX = 622;
  const minZ = 370;
  const maxZ = 622;
  const segX = 56;
  const segZ = 56;
  const stepX = (maxX - minX) / segX;
  const stepZ = (maxZ - minZ) / segZ;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const grid = new Int32Array((segX + 1) * (segZ + 1)).fill(-1);

  const ensureVert = (ix: number, iz: number): number => {
    const key = iz * (segX + 1) + ix;
    if (grid[key] !== -1) return grid[key];
    const wx = minX + ix * stepX;
    const wz = minZ + iz * stepZ;
    const idx = positions.length / 3;
    positions.push(wx, OASIS_POOL.waterY, wz);
    normals.push(0, 1, 0);
    uvs.push(ix / segX, iz / segZ);
    grid[key] = idx;
    return idx;
  };

  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const cx = minX + (ix + 0.5) * stepX;
      const cz = minZ + (iz + 0.5) * stepZ;
      // Extend water slightly under sandy beach rim (+1.6m) so zero shoreline void gap ever shows
      if (oasisPoolSignedDist(cx, cz) < 1.6) {
        const a = ensureVert(ix, iz);
        const b = ensureVert(ix + 1, iz);
        const c = ensureVert(ix, iz + 1);
        const d = ensureVert(ix + 1, iz + 1);
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const waterGeo = new THREE.BufferGeometry();
  waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  waterGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  waterGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  waterGeo.setIndex(indices);

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.receiveShadow = true;
  waterMesh.renderOrder = 2;

  // Soft shoreline foam contour ring where pool water laps onto sandy beaches
  const foamPos: number[] = [];
  const foamCol: number[] = [];
  const foamIdx: number[] = [];
  const fGrid = new Int32Array((segX + 1) * (segZ + 1)).fill(-1);

  const ensureFoamVert = (ix: number, iz: number): number => {
    const key = iz * (segX + 1) + ix;
    if (fGrid[key] !== -1) return fGrid[key];
    const wx = minX + ix * stepX;
    const wz = minZ + iz * stepZ;
    const sd = oasisPoolSignedDist(wx, wz);
    const band = Math.exp(-Math.pow((sd + 2.5) / 4.2, 2.0));
    const idx = foamPos.length / 3;
    foamPos.push(wx, OASIS_POOL.waterY + 0.055, wz);
    foamCol.push(band, band, band);
    fGrid[key] = idx;
    return idx;
  };

  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const cx = minX + (ix + 0.5) * stepX;
      const cz = minZ + (iz + 0.5) * stepZ;
      const sd = oasisPoolSignedDist(cx, cz);
      if (sd > -12.0 && sd < 3.5) {
        const a = ensureFoamVert(ix, iz);
        const b = ensureFoamVert(ix + 1, iz);
        const c = ensureFoamVert(ix, iz + 1);
        const d = ensureFoamVert(ix + 1, iz + 1);
        foamIdx.push(a, c, b, b, c, d);
      }
    }
  }

  const foamGeo = new THREE.BufferGeometry();
  foamGeo.setAttribute('position', new THREE.Float32BufferAttribute(foamPos, 3));
  foamGeo.setAttribute('color', new THREE.Float32BufferAttribute(foamCol, 3));
  foamGeo.setIndex(foamIdx);

  const shorelineFoam = new THREE.Mesh(foamGeo, foamMat);
  shorelineFoam.renderOrder = 3;

  return { waterMesh, shorelineFoam };
}

/**
 * The complete 3,000m x 3,000m Open-World Sandbox scene graph manager.
 * Features massive continuous multi-tiered sandstone canyon walls carved by winding driveable
 * passes, volcanic basalt caldera with glowing braided lava rivers, single unified sunken
 * turquoise Oasis Pool with underwater caustics and cliff-anchored waterfall, and a weathered
 * Arched Stone Bridge spanning a narrow cove with an open hollow semicircular arch underneath.
 */
interface VolumetricMistPlume {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  baseX: number;
  baseZ: number;
  phase: number;
  speed: number;
  driftX: number;
  driftZ: number;
  riseH: number;
  baseScale: number;
  maxOpacity: number;
}

export class FreeRoamWorld {
  public readonly group = new THREE.Group();
  private readonly frTextures: FreeRoamTextureSet;
  private readonly terrainMeshes: THREE.Mesh[] = [];
  private readonly rockMeshes: THREE.Mesh[] = [];
  private readonly lavaMeshes: THREE.Mesh[] = [];
  private readonly poolMesh: THREE.Mesh;
  private readonly shorelineFoamMesh: THREE.Mesh;
  private readonly channelBedMesh: THREE.Mesh;
  private readonly lavaLakeMesh: THREE.Mesh;
  private readonly bridgeGroup = new THREE.Group();
  private readonly shrubInstanced: THREE.InstancedMesh;
  private readonly shrub3dInstanced: THREE.InstancedMesh;
  private readonly grassInstanced: THREE.InstancedMesh;
  private readonly grass3dInstanced: THREE.InstancedMesh;
  private readonly oasisBushInstanced: THREE.InstancedMesh;
  private readonly oasisBush3dInstanced: THREE.InstancedMesh;
  private palmTrunkInstanced!: THREE.InstancedMesh;
  private palmCoconutInstanced!: THREE.InstancedMesh;
  private palmFrondLowInstanced!: THREE.InstancedMesh;
  private palmFrond3dInstanced!: THREE.InstancedMesh;
  private palmSegGeo!: THREE.BufferGeometry;
  private palmCoconutGeo!: THREE.BufferGeometry;
  private palmFrondLowGeo!: THREE.BufferGeometry;
  private palmBarkTex?: THREE.CanvasTexture;
  private palmFrondTex?: THREE.CanvasTexture;
  private palmFrondLowMat?: THREE.MeshStandardMaterial;
  private palmTreeX = new Float32Array(0);
  private palmTreeZ = new Float32Array(0);
  private palmCrownBaseMats = new Float32Array(0);
  private palmTrunkBaseMats = new Float32Array(0);
  private palmTrunkTreeIdx = new Uint16Array(0);
  private palmCoconutBaseMats = new Float32Array(0);
  private palmCoconutTreeIdx = new Uint16Array(0);
  private palmFrondLowBaseMats = new Float32Array(0);
  private palmFrondLowTreeIdx = new Uint16Array(0);
  private palmFrond3dLocalMats = new Float32Array(0);
  private palmFrond3dBaseMats = new Float32Array(0);
  private palmFrond3dTreeIdx = new Uint16Array(0);
  private palmFrond3dVisibleMap = new Uint16Array(0);
  private palmTrunkCount = 0;
  private palmCoconutCount = 0;
  private palmFrondLowCount = 0;
  private palmFrond3dCount = 0;
  private readonly _palmCrownWorldMats: THREE.Matrix4[] = [];
  private readonly _palmTmpCrown = new THREE.Matrix4();
  private readonly _palmTmpSway = new THREE.Matrix4();
  private readonly _palmTmpLocal = new THREE.Matrix4();
  private readonly _palmTmpOut = new THREE.Matrix4();
  private readonly _palmTmpEuler = new THREE.Euler();
  private readonly _palmTmpQuat = new THREE.Quaternion();
  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMatrix = new THREE.Matrix4();
  private readonly cullItems: Array<{ obj: THREE.Object3D; bounds: THREE.Box3 }> = [];
  private readonly shadowCastMeshes: THREE.Object3D[] = [];
  private foliage3dEnabled = false;
  private mobile60fps = false;
  private foliageCullDistance = Infinity;
  private lastCullX = Number.NaN;
  private lastCullZ = Number.NaN;
  private lastPlayerX = 0;
  private lastPlayerZ = 0;
  private hasPlayerPos = false;
  private readonly shrubBaseMatrices: Float32Array;
  private readonly shrub3dBaseMatrices: Float32Array;
  private readonly shrubBaseColors: Float32Array;
  private readonly shrub3dBaseColors: Float32Array;
  private readonly shrubTotalCount: number;
  private readonly grassBaseMatrices: Float32Array;
  private readonly grass3dBaseMatrices: Float32Array;
  private readonly grassBaseColors: Float32Array;
  private readonly grass3dBaseColors: Float32Array;
  private readonly grassTotalCount: number;
  private readonly oasisBaseMatrices: Float32Array;
  private readonly oasis3dBaseMatrices: Float32Array;
  private readonly oasisBaseColors: Float32Array;
  private readonly oasis3dBaseColors: Float32Array;
  private readonly oasisTotalCount: number;
  private readonly waterMat: THREE.MeshStandardMaterial;
  private readonly terrainMat: THREE.MeshStandardMaterial;
  private readonly distantTerrainMat: THREE.MeshLambertMaterial;
  private readonly cliffMat: THREE.MeshStandardMaterial;
  private readonly basaltMat: THREE.MeshStandardMaterial;
  private readonly masonryMat: THREE.MeshStandardMaterial;
  private readonly lavaRibbonMat: THREE.MeshStandardMaterial;
  private readonly baseMaterials: THREE.Material[] = [];
  private readonly lambertTwins: {
    terrainMat: THREE.MeshLambertMaterial;
    cliffMat: THREE.MeshLambertMaterial;
    masonryMat: THREE.MeshLambertMaterial;
    bushMat: THREE.MeshLambertMaterial;
    grassMat: THREE.MeshLambertMaterial;
    oasisBushMat: THREE.MeshLambertMaterial;
    bush3dMat: THREE.MeshLambertMaterial;
    grass3dMat: THREE.MeshLambertMaterial;
    oasisBush3dMat: THREE.MeshLambertMaterial;
    palmTrunkMat?: THREE.MeshLambertMaterial;
    palmFrondMat?: THREE.MeshLambertMaterial;
    palmFrond3dMat?: THREE.MeshLambertMaterial;
    palmCoconutMat?: THREE.MeshLambertMaterial;
  };
  private readonly matSwaps: Array<{ mesh: THREE.Mesh; pbr: THREE.Material; fast: THREE.Material }> = [];
  // Pre-allocated zero-allocation ring-buffer pool for dynamic terrain chunk LOD refreshes
  private readonly chunkPoolGeos: THREE.BufferGeometry[] = [];
  private chunkPoolCursor = 0;

  constructor(textures: ProceduralTextureSet, maxAnisotropy = 8, mobile60fps = false) {
    this.group.name = 'FreeRoamOpenWorld';
    this.group.matrixAutoUpdate = false;
    this.group.updateMatrix();
    this.mobile60fps = mobile60fps;
    this.foliageCullDistance = mobile60fps ? 120 : Infinity;
    const initAniso = mobile60fps ? Math.min(2, maxAnisotropy) : maxAnisotropy;
    this.frTextures = createFreeRoamTextures(initAniso, textures.sandNormal, 512);
    this.distantTerrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });

    // Reusable palette colors for smooth biome vertex blending
    const cCanyonSand = new THREE.Color('#c95e2c');
    const cCanyonSandLight = new THREE.Color('#dc7f42');
    const cTrailSand = new THREE.Color('#d29a62');
    const cGoldenGrass = new THREE.Color('#c79435');
    const cGoldenDark = new THREE.Color('#9e7020');
    const cBasalt = new THREE.Color('#272625');
    const cBasaltDark = new THREE.Color('#19191b');
    const cOasisShore = new THREE.Color('#d2c09d');
    const cOasisBankGreen = new THREE.Color('#3e6d36');
    const cPoolShallow = new THREE.Color('#0e7490');
    const cPoolDeep = new THREE.Color('#155e75');
    const cCliffRock = new THREE.Color('#a84d2c');
    const cTmp = new THREE.Color();
    const cTmpMix = new THREE.Color();

    // 1. High-detail smooth vertex-colored terrain (6x6 grid = 36 chunks, 500m each)
    const CHUNK_SIZE = 500;
    const GRID_SIZE = 6;
    const HALF_SPAN = GRID_SIZE * CHUNK_SIZE * 0.5;
    const SEGS = 48;

    this.terrainMat = applyMicroDetailPbr(
      applyBedCaustics(
        applyFresnelRim(
          new THREE.MeshStandardMaterial({
            map: this.frTextures.terrainDetailMap,
            normalMap: this.frTextures.terrainDetailNormal,
            normalScale: new THREE.Vector2(1.9, 1.9),
            roughnessMap: this.frTextures.terrainRoughnessMap,
            aoMap: this.frTextures.terrainAoMap,
            aoMapIntensity: 0.72,
            vertexColors: true,
            roughness: 1.0,
            metalness: 0.02,
            envMapIntensity: 0.06,
          }),
          { color: '#ffc97d', intensity: 0.45, power: 3.4, cliffOnly: true }
        )
      ),
      { normalStrength: 0.34, scaleA: 0.22, scaleB: 1.12, grainStrength: 0.095 }
    );
    applySubsurfaceScattering(this.terrainMat, {
      color: '#ffb26b',
      intensity: 0.14,
      distortion: 0.35,
      power: 4.8,
      scale: 0.7,
      rim: 0.18,
      shadowMask: 0.96,
    });
    this.cliffMat = applyMicroDetailPbr(
      applyFresnelRim(
        new THREE.MeshStandardMaterial({
          map: this.frTextures.cliffMap,
          normalMap: this.frTextures.cliffNormal,
          normalScale: new THREE.Vector2(2.45, 2.45),
          roughnessMap: this.frTextures.cliffRoughnessMap,
          aoMap: this.frTextures.cliffAoMap,
          aoMapIntensity: 0.85,
          roughness: 1.0,
          metalness: 0.04,
          envMapIntensity: 0.04,
        }),
        { color: '#ffc87a', intensity: 0.58, power: 3.3 }
      ),
      { normalStrength: 0.42, scaleA: 0.18, scaleB: 0.88, grainStrength: 0.11 }
    );
    applySubsurfaceScattering(this.cliffMat, {
      color: '#ff8a48',
      intensity: 0.22,
      distortion: 0.38,
      power: 5.0,
      scale: 0.85,
      rim: 0.28,
      shadowMask: 0.9,
    });
    this.basaltMat = applyMicroDetailPbr(
      new THREE.MeshStandardMaterial({
        map: this.frTextures.basaltMap,
        normalMap: this.frTextures.basaltNormal,
        normalScale: new THREE.Vector2(2.2, 2.2),
        roughnessMap: this.frTextures.basaltRoughnessMap,
        aoMap: this.frTextures.basaltAoMap,
        aoMapIntensity: 0.88,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.08,
      }),
      { normalStrength: 0.38, scaleA: 0.26, scaleB: 1.3, grainStrength: 0.08 }
    );
    this.masonryMat = applyMicroDetailPbr(
      new THREE.MeshStandardMaterial({
        map: this.frTextures.masonryMap,
        normalMap: this.frTextures.masonryNormal,
        normalScale: new THREE.Vector2(2.0, 2.0),
        roughnessMap: this.frTextures.masonryRoughnessMap,
        aoMap: this.frTextures.masonryAoMap,
        aoMapIntensity: 0.82,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.1,
      }),
      { normalStrength: 0.26, scaleA: 0.32, scaleB: 1.25, grainStrength: 0.07 }
    );
    this.baseMaterials.push(this.terrainMat, this.cliffMat, this.basaltMat, this.masonryMat);

    for (let gx = 0; gx < GRID_SIZE; gx++) {
      for (let gz = 0; gz < GRID_SIZE; gz++) {
        const cx = -HALF_SPAN + (gx + 0.5) * CHUNK_SIZE;
        const cz = -HALF_SPAN + (gz + 0.5) * CHUNK_SIZE;
        if (Math.hypot(cx, cz) > FREE_ROAM_RADIUS + 380) continue;

        const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, SEGS, SEGS);
        geo.rotateX(-Math.PI * 0.5);

        const posAttr = geo.attributes.position as THREE.BufferAttribute;
        const colors = new Float32Array(posAttr.count * 3);
        const waterMask = new Float32Array(posAttr.count);

        for (let i = 0; i < posAttr.count; i++) {
          const vx = posAttr.getX(i) + cx;
          const vz = posAttr.getZ(i) + cz;
          const exactY = freeRoamTerrainHeight(vx, vz);
          const poolSd = oasisPoolSignedDist(vx, vz);
          const neckD = distToSegment(vx, vz, NECK_A.x, NECK_A.z, NECK_B.x, NECK_B.z).dist;
          const coveD = Math.hypot(vx - OASIS_COVE.x, vz - OASIS_COVE.z);
          // Only tuck coarse vertices STRICTLY inside the water bed so zero caustic tint leaks onto dry shore!
          let vy = exactY;
          if (neckD < NECK_HALF_WIDTH - 2.5 || coveD < OASIS_COVE.radius - 2.5) {
            vy = Math.min(vy, OASIS_POOL.waterY - BRIDGE_CHANNEL_DEPTH - 0.8);
          }
          posAttr.setY(i, vy);

          const biome = freeRoamBiomeAt(vx, vz);
          const grad = freeRoamSlopeAt(vx, vz).slope;
          const macroNoise =
            0.5 +
            0.5 * Math.sin(vx * 0.017 + vz * 0.013) * Math.cos(vx * 0.009 - vz * 0.021);

          // Base golden valley grass hills
          cTmp.copy(cGoldenDark).lerp(cGoldenGrass, 0.35 + macroNoise * 0.65);

          // Blend terracotta-orange red canyon sand
          cTmpMix.copy(cCanyonSand).lerp(cCanyonSandLight, macroNoise * 0.72);
          cTmp.lerp(cTmpMix, biome.canyonBlend);

          // Subtle packed dirt/sand trail ribbon guiding players through the canyon pass
          const trail = sampleCanyonTrail(vx, vz);
          if (trail.blend > 0.05 && biome.volcanicBlend < 0.4) {
            cTmp.lerp(cTrailSand, trail.blend * 0.55);
          }

          // Steep canyon/cliff walls become warm weathered red-orange sandstone
          if (biome.volcanicBlend < 0.5) {
            const cliffT = smoothstep(0.3, 0.65, grad);
            cTmp.lerp(cCliffRock, cliffT * 0.85);
          }

          // Oasis shoreline, lush mossy bank, and submerged bed tint STRICTLY from exactTerrainY inside poolSd < 0!
          if (poolSd < 110) {
            const shoreRing = 1 - smoothstep(-2, 26, poolSd);
            cTmp.lerp(cOasisShore, shoreRing * 0.86);
            const bankGreen = smoothstep(4, 28, poolSd) * (1 - smoothstep(28, 92, poolSd));
            cTmp.lerp(cOasisBankGreen, bankGreen * 0.68);
          }
          if (exactY < OASIS_POOL.waterY - 0.06 && poolSd < -0.25) {
            const subDepthT = smoothstep(OASIS_POOL.waterY - 0.05, OASIS_POOL.waterY - 1.15, exactY);
            cTmpMix.copy(cPoolShallow).lerp(cPoolDeep, subDepthT * 0.85);
            cTmp.lerp(cTmpMix, subDepthT * 0.92);
            waterMask[i] = subDepthT;
          }

          // Matte charcoal-black volcanic basalt
          if (biome.volcanicBlend > 0.01) {
            cTmpMix.copy(cBasaltDark).lerp(cBasalt, macroNoise * 0.85);
            cTmp.lerp(cTmpMix, Math.min(1, biome.volcanicBlend * 1.15));
          }

          colors[i * 3 + 0] = cTmp.r;
          colors[i * 3 + 1] = cTmp.g;
          colors[i * 3 + 2] = cTmp.b;
        }
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geo.setAttribute('aWaterMask', new THREE.BufferAttribute(waterMask, 1));
        geo.computeVertexNormals();
        geo.computeBoundingSphere();

        const mesh = new THREE.Mesh(geo, mobile60fps ? this.distantTerrainMat : this.terrainMat);
        mesh.position.set(cx, 0, cz);
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        this.group.add(mesh);
        this.terrainMeshes.push(mesh);
      }
    }

    // 1b. High-resolution sculpted bed & bank mesh (2.2m spacing!) spanning the bridge channel & second cove
    const chGeo = new THREE.PlaneGeometry(196, 176, 86, 76);
    chGeo.rotateX(-Math.PI * 0.5);
    const chPos = chGeo.attributes.position as THREE.BufferAttribute;
    const chCols = new Float32Array(chPos.count * 3);
    const chWaterMask = new Float32Array(chPos.count);
    const chCx = 422;
    const chCz = 458;
    for (let i = 0; i < chPos.count; i++) {
      const lx = chPos.getX(i);
      const lz = chPos.getZ(i);
      const vx = chCx + lx;
      const vz = chCz + lz;
      const exactY = freeRoamTerrainHeight(vx, vz);
      // Smoothly tuck far perimeter edge into surrounding chunks so zero seam/strip appears
      const edgeX = smoothstep(74, 98, Math.abs(lx));
      const edgeZ = smoothstep(64, 88, Math.abs(lz));
      const edgeFade = Math.max(edgeX, edgeZ);
      chPos.setY(i, exactY - edgeFade * 0.28);

      const poolSd = oasisPoolSignedDist(vx, vz);
      const macroNoise =
        0.5 + 0.5 * Math.sin(vx * 0.017 + vz * 0.013) * Math.cos(vx * 0.009 - vz * 0.021);
      cTmp.copy(cGoldenDark).lerp(cGoldenGrass, 0.35 + macroNoise * 0.65);
      if (poolSd < 110) {
        const shoreRing = 1 - smoothstep(-1.5, 24, poolSd);
        cTmp.lerp(cOasisShore, shoreRing * 0.88);
        const bankGreen = smoothstep(4, 24, poolSd) * (1 - smoothstep(24, 80, poolSd));
        cTmp.lerp(cOasisBankGreen, bankGreen * 0.65);
      }
      if (exactY < OASIS_POOL.waterY - 0.06 && poolSd < -0.25) {
        const subDepthT = smoothstep(OASIS_POOL.waterY - 0.05, OASIS_POOL.waterY - 1.15, exactY);
        cTmpMix.copy(cPoolShallow).lerp(cPoolDeep, subDepthT * 0.88);
        cTmp.lerp(cTmpMix, subDepthT * 0.94);
        chWaterMask[i] = subDepthT;
      }
      chCols[i * 3 + 0] = cTmp.r;
      chCols[i * 3 + 1] = cTmp.g;
      chCols[i * 3 + 2] = cTmp.b;
    }
    chGeo.setAttribute('color', new THREE.BufferAttribute(chCols, 3));
    chGeo.setAttribute('aWaterMask', new THREE.BufferAttribute(chWaterMask, 1));
    chGeo.computeVertexNormals();
    chGeo.computeBoundingSphere();

    const cliffFastMat = new THREE.MeshLambertMaterial({ map: this.frTextures.cliffMap });
    const masonryFastMat = new THREE.MeshLambertMaterial({ map: this.frTextures.masonryMap });
    this.channelBedMesh = new THREE.Mesh(chGeo, mobile60fps ? this.distantTerrainMat : this.terrainMat);
    this.channelBedMesh.position.set(chCx, 0.025, chCz);
    this.channelBedMesh.receiveShadow = true;
    this.channelBedMesh.castShadow = false;
    this.channelBedMesh.matrixAutoUpdate = false;
    this.channelBedMesh.updateMatrix();
    this.matSwaps.push({ mesh: this.channelBedMesh, pbr: this.terrainMat, fast: this.distantTerrainMat });
    this.group.add(this.channelBedMesh);

    // 2. Massive Continuous Sandstone Canyon Cliff Massifs & Waterfall Wall (embedded 20m deep!)
    for (let i = 0; i < CANYON_MASSIF_SPECS.length; i++) {
      const spec = CANYON_MASSIF_SPECS[i];
      const baseY = getCanyonMassifBaseY(spec);
      const geo = createCanyonMassifGeometry(
        spec.w,
        spec.d,
        spec.h,
        i * 2.7,
        spec.topFlat ?? 0
      );
      geo.computeBoundingSphere();
      const massif = new THREE.Mesh(geo, mobile60fps ? cliffFastMat : this.cliffMat);
      massif.position.set(spec.x, baseY, spec.z);
      massif.rotation.y = spec.rotY;
      massif.castShadow = false;
      massif.receiveShadow = true;
      massif.frustumCulled = true;
      massif.matrixAutoUpdate = false;
      massif.updateMatrix();
      this.group.add(massif);
      this.rockMeshes.push(massif);
      this.matSwaps.push({ mesh: massif, pbr: this.cliffMat, fast: cliffFastMat });
    }

    // 3. Volcanic Caldera Glowing Magma Lake & Braided Lava Rivers
    const lavaLakeGeo = new THREE.CircleGeometry(VOLCANO_SUMMIT.radius * 0.84, 36);
    lavaLakeGeo.rotateX(-Math.PI * 0.5);
    this.lavaRibbonMat = new THREE.MeshStandardMaterial({
      map: this.frTextures.lavaMap,
      emissiveMap: this.frTextures.lavaEmissiveMap,
      emissive: '#ff7a00',
      emissiveIntensity: 3.1,
      roughness: 0.35,
      metalness: 0.1,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.lavaLakeMesh = new THREE.Mesh(lavaLakeGeo, this.lavaRibbonMat);
    this.lavaLakeMesh.position.set(
      VOLCANO_SUMMIT.x,
      VOLCANO_SUMMIT.craterY + 1.8,
      VOLCANO_SUMMIT.z
    );
    this.lavaLakeMesh.matrixAutoUpdate = false;
    this.lavaLakeMesh.updateMatrix();
    this.group.add(this.lavaLakeMesh);

    const riverConfigs = [
      { ang: 2.05, dist: 495, w: 22, freq: 5.5, amp: 0.11 },
      { ang: 2.28, dist: 470, w: 16, freq: 6.2, amp: 0.14 },
      { ang: 2.52, dist: 450, w: 20, freq: 4.8, amp: 0.09 },
      { ang: 1.72, dist: 410, w: 15, freq: 5.0, amp: 0.13 },
      { ang: 2.86, dist: 380, w: 14, freq: 6.0, amp: 0.12 },
      { ang: 1.25, dist: 340, w: 13, freq: 4.5, amp: 0.11 },
      { ang: 3.45, dist: 360, w: 14, freq: 5.8, amp: 0.1 },
      { ang: -0.95, dist: 350, w: 14, freq: 5.2, amp: 0.11 },
      { ang: 0.15, dist: 390, w: 16, freq: 6.4, amp: 0.1 },
      { ang: -2.1, dist: 420, w: 15, freq: 5.6, amp: 0.13 },
    ];
    for (let i = 0; i < riverConfigs.length; i++) {
      const rc = riverConfigs[i];
      const rGeo = createLavaRibbonGeometry(rc.ang, rc.dist, rc.w, rc.freq, rc.amp, i * 2.3);
      rGeo.computeBoundingSphere();
      const rMesh = new THREE.Mesh(rGeo, this.lavaRibbonMat);
      rMesh.matrixAutoUpdate = false;
      rMesh.updateMatrix();
      this.group.add(rMesh);
      this.lavaMeshes.push(rMesh);
    }

    // 4. Single Unified Oasis Pool + Cove (reusing racing map `applyWaterSurface` shader + shoreline foam!)
    this.waterMat = applyWaterSurface(
      new THREE.MeshStandardMaterial({
        color: '#17a3b8',
        normalMap: this.frTextures.waterNormalTex,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughness: 0.05,
        metalness: 0.1,
        envMapIntensity: 0.35,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    this.baseMaterials.push(this.waterMat);

    const shoreFoamMat = new THREE.MeshBasicMaterial({
      color: '#e8fbff',
      vertexColors: true,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const { waterMesh, shorelineFoam } = createOasisWaterMeshes(this.waterMat, shoreFoamMat);
    waterMesh.geometry.computeBoundingSphere();
    shorelineFoam.geometry.computeBoundingSphere();
    waterMesh.matrixAutoUpdate = false;
    waterMesh.updateMatrix();
    shorelineFoam.matrixAutoUpdate = false;
    shorelineFoam.updateMatrix();
    this.poolMesh = waterMesh;
    this.shorelineFoamMesh = shorelineFoam;
    this.group.add(this.poolMesh);
    this.group.add(this.shorelineFoamMesh);

    // 5. Weathered Arched Stone Bridge spanning the narrow cove with an open hollow semicircular arch underneath
    this.buildArchedStoneBridge(masonryFastMat);
    this.bridgeGroup.matrixAutoUpdate = false;
    this.bridgeGroup.updateMatrix();
    this.group.add(this.bridgeGroup);

    // 7. Instanced Foliage — compact & firmly grounded into the sand so zero shrubs float!
    const baked = AssetRegistry.warmup();
    const rng = makeRng(20261227);
    const bushGeo = createCrossedCardGeometry(2.05, 1.35);
    const bushMat = new THREE.MeshStandardMaterial({
      map: this.frTextures.shrubCardMap,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.08,
    });
    const grassGeo = createCrossedCardGeometry(1.85, 1.0);
    const grassMat = new THREE.MeshStandardMaterial({
      map: this.frTextures.grassTuftMap,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.06,
    });
    const oasisBushGeo = createCrossedCardGeometry(3.6, 2.55);
    const oasisBushMat = new THREE.MeshStandardMaterial({
      map: this.frTextures.oasisLeafMap,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.1,
    });

    const MAX_SHRUBS = 720;
    const MAX_GRASS = 620;
    const MAX_OASIS = 175;

    // Volumetric 3D multi-stem shrub clusters and curved 3D grass tufts (hidden when 3D Foliage is OFF)
    const bush3dGeo = baked.shrubDesert3dGeo;
    const bush3dMat = applyMicroDetailPbr(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.06,
      }),
      { normalStrength: 0.0, grainStrength: 0.0, windSwayStrength: 0.045 }
    );
    const grass3dGeo = baked.grassDesert3dGeo;
    const grass3dMat = applyMicroDetailPbr(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.0,
        side: THREE.DoubleSide,
        envMapIntensity: 0.04,
      }),
      { normalStrength: 0.0, grainStrength: 0.0, windSwayStrength: 0.11 }
    );
    const oasisBush3dGeo = baked.shrubOasis3dGeo;
    const oasisBush3dMat = applyMicroDetailPbr(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.0,
        envMapIntensity: 0.08,
      }),
      { normalStrength: 0.0, grainStrength: 0.0, windSwayStrength: 0.05 }
    );
    this.baseMaterials.push(bushMat, grassMat, oasisBushMat, bush3dMat, grass3dMat, oasisBush3dMat);

    this.lambertTwins = {
      terrainMat: this.distantTerrainMat,
      cliffMat: cliffFastMat,
      masonryMat: masonryFastMat,
      bushMat: new THREE.MeshLambertMaterial({ map: this.frTextures.shrubCardMap, alphaTest: 0.42, side: THREE.DoubleSide }),
      grassMat: new THREE.MeshLambertMaterial({ map: this.frTextures.grassTuftMap, alphaTest: 0.4, side: THREE.DoubleSide }),
      oasisBushMat: new THREE.MeshLambertMaterial({ map: this.frTextures.oasisLeafMap, alphaTest: 0.4, side: THREE.DoubleSide }),
      bush3dMat: new THREE.MeshLambertMaterial({ vertexColors: true }),
      grass3dMat: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      oasisBush3dMat: new THREE.MeshLambertMaterial({ vertexColors: true }),
    };

    this.shrubInstanced = new THREE.InstancedMesh(bushGeo, mobile60fps ? this.lambertTwins.bushMat : bushMat, MAX_SHRUBS);
    this.grassInstanced = new THREE.InstancedMesh(grassGeo, mobile60fps ? this.lambertTwins.grassMat : grassMat, MAX_GRASS);
    this.oasisBushInstanced = new THREE.InstancedMesh(oasisBushGeo, mobile60fps ? this.lambertTwins.oasisBushMat : oasisBushMat, MAX_OASIS);
    this.shrubInstanced.frustumCulled = true;
    this.grassInstanced.frustumCulled = true;
    this.oasisBushInstanced.frustumCulled = true;
    this.shrubInstanced.receiveShadow = true;
    this.grassInstanced.receiveShadow = true;
    this.oasisBushInstanced.receiveShadow = true;
    this.oasisBushInstanced.castShadow = false;
    this.matSwaps.push(
      { mesh: this.shrubInstanced, pbr: bushMat, fast: this.lambertTwins.bushMat },
      { mesh: this.grassInstanced, pbr: grassMat, fast: this.lambertTwins.grassMat },
      { mesh: this.oasisBushInstanced, pbr: oasisBushMat, fast: this.lambertTwins.oasisBushMat }
    );

    this.shrub3dInstanced = new THREE.InstancedMesh(bush3dGeo, mobile60fps ? this.lambertTwins.bush3dMat : bush3dMat, MAX_SHRUBS);
    this.grass3dInstanced = new THREE.InstancedMesh(grass3dGeo, mobile60fps ? this.lambertTwins.grass3dMat : grass3dMat, MAX_GRASS);
    this.oasisBush3dInstanced = new THREE.InstancedMesh(oasisBush3dGeo, mobile60fps ? this.lambertTwins.oasisBush3dMat : oasisBush3dMat, MAX_OASIS);
    this.shrub3dInstanced.frustumCulled = true;
    this.grass3dInstanced.frustumCulled = true;
    this.oasisBush3dInstanced.frustumCulled = true;
    this.shrub3dInstanced.receiveShadow = true;
    this.shrub3dInstanced.castShadow = false;
    this.grass3dInstanced.receiveShadow = true;
    this.oasisBush3dInstanced.receiveShadow = true;
    this.oasisBush3dInstanced.castShadow = false;
    this.shrub3dInstanced.visible = false;
    this.grass3dInstanced.visible = false;
    this.oasisBush3dInstanced.visible = false;
    this.matSwaps.push(
      { mesh: this.shrub3dInstanced, pbr: bush3dMat, fast: this.lambertTwins.bush3dMat },
      { mesh: this.grass3dInstanced, pbr: grass3dMat, fast: this.lambertTwins.grass3dMat },
      { mesh: this.oasisBush3dInstanced, pbr: oasisBush3dMat, fast: this.lambertTwins.oasisBush3dMat }
    );

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    let sCount = 0;
    let gCount = 0;
    let oCount = 0;

    for (let attempt = 0; attempt < 2800 && sCount < MAX_SHRUBS; attempt++) {
      const ang = rng() * Math.PI * 2;
      const rad = 28 + Math.sqrt(rng()) * 1160;
      const fx = Math.cos(ang) * rad;
      const fz = Math.sin(ang) * rad;
      const biome = freeRoamBiomeAt(fx, fz);
      if (biome.volcanicBlend > 0.35 || oasisPoolSignedDist(fx, fz) < 4.5 || isOnStoneBridge(fx, fz)) continue;
      if (freeRoamSlopeAt(fx, fz).slope > 0.35) continue;
      const fy = freeRoamTerrainHeight(fx, fz);
      const scale = 0.62 + rng() * 0.58;
      const rotY = rng() * Math.PI * 2;
      const scaleY = scale * (0.78 + rng() * 0.32);
      dummy.position.set(fx, fy - 0.32 * scale, fz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(scale, scaleY, scale);
      dummy.updateMatrix();
      this.shrubInstanced.setMatrixAt(sCount, dummy.matrix);
      tint.setHSL(0.22 + (rng() - 0.5) * 0.05, 0.25 + rng() * 0.12, 0.48 + rng() * 0.18);
      this.shrubInstanced.setColorAt(sCount, tint);

      dummy.position.set(fx, fy - 0.18 * scale, fz);
      dummy.updateMatrix();
      this.shrub3dInstanced.setMatrixAt(sCount, dummy.matrix);
      tint.setHSL(0.22 + (rng() - 0.5) * 0.05, 0.18 + rng() * 0.12, 0.88 + rng() * 0.2);
      this.shrub3dInstanced.setColorAt(sCount, tint);
      sCount++;
    }
    this.shrubInstanced.count = sCount;
    this.shrubInstanced.instanceMatrix.needsUpdate = true;
    if (this.shrubInstanced.instanceColor) this.shrubInstanced.instanceColor.needsUpdate = true;
    this.shrubInstanced.computeBoundingSphere();
    this.shrubInstanced.matrixAutoUpdate = false;
    this.shrubInstanced.updateMatrix();
    this.group.add(this.shrubInstanced);

    this.shrub3dInstanced.count = sCount;
    this.shrub3dInstanced.instanceMatrix.needsUpdate = true;
    if (this.shrub3dInstanced.instanceColor) this.shrub3dInstanced.instanceColor.needsUpdate = true;
    this.shrub3dInstanced.computeBoundingSphere();
    this.shrub3dInstanced.matrixAutoUpdate = false;
    this.shrub3dInstanced.updateMatrix();
    this.group.add(this.shrub3dInstanced);

    for (let attempt = 0; attempt < 2600 && gCount < MAX_GRASS; attempt++) {
      const ang = rng() * Math.PI * 2;
      const rad = 18 + Math.sqrt(rng()) * 1120;
      const fx = Math.cos(ang) * rad;
      const fz = Math.sin(ang) * rad;
      const biome = freeRoamBiomeAt(fx, fz);
      if (biome.volcanicBlend > 0.3 || biome.oasisBlend > 0.55 || oasisPoolSignedDist(fx, fz) < 4.5 || isOnStoneBridge(fx, fz)) continue;
      if (freeRoamSlopeAt(fx, fz).slope > 0.35) continue;
      const fy = freeRoamTerrainHeight(fx, fz);
      const scale = 0.68 + rng() * 0.72;
      const rotY = rng() * Math.PI * 2;
      const scaleY = scale * (0.68 + rng() * 0.42);
      dummy.position.set(fx, fy - 0.22 * scale, fz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(scale, scaleY, scale);
      dummy.updateMatrix();
      this.grassInstanced.setMatrixAt(gCount, dummy.matrix);
      tint.setHSL(0.10 + (rng() - 0.5) * 0.02, 0.58 + rng() * 0.15, 0.52 + rng() * 0.16);
      this.grassInstanced.setColorAt(gCount, tint);

      dummy.position.set(fx, fy - 0.06 * scale, fz);
      dummy.scale.set(scale * 1.12, scaleY * 1.15, scale * 1.12);
      dummy.updateMatrix();
      this.grass3dInstanced.setMatrixAt(gCount, dummy.matrix);
      tint.setHSL(0.11 + (rng() - 0.5) * 0.025, 0.42 + rng() * 0.14, 0.86 + rng() * 0.16);
      this.grass3dInstanced.setColorAt(gCount, tint);
      gCount++;
    }
    this.grassInstanced.count = gCount;
    this.grassInstanced.instanceMatrix.needsUpdate = true;
    if (this.grassInstanced.instanceColor) this.grassInstanced.instanceColor.needsUpdate = true;
    this.grassInstanced.computeBoundingSphere();
    this.grassInstanced.matrixAutoUpdate = false;
    this.grassInstanced.updateMatrix();
    this.group.add(this.grassInstanced);

    this.grass3dInstanced.count = gCount;
    this.grass3dInstanced.instanceMatrix.needsUpdate = true;
    if (this.grass3dInstanced.instanceColor) this.grass3dInstanced.instanceColor.needsUpdate = true;
    this.grass3dInstanced.computeBoundingSphere();
    this.grass3dInstanced.matrixAutoUpdate = false;
    this.grass3dInstanced.updateMatrix();
    this.group.add(this.grass3dInstanced);

    // Compact emerald shrubs firmly rooted along the Oasis Pool & Cove dry shoreline
    for (let attempt = 0; attempt < 1000 && oCount < MAX_OASIS; attempt++) {
      const ang = rng() * Math.PI * 2;
      const dist = OASIS_POOL.radius * 0.85 + rng() * 110.0;
      const ox = OASIS_POOL.x - 24 + Math.cos(ang) * dist;
      const oz = OASIS_POOL.z - 16 + Math.sin(ang) * dist;
      const sd = oasisPoolSignedDist(ox, oz);
      if (sd < 4.5 || sd > 88 || isOnStoneBridge(ox, oz)) continue;
      if (freeRoamSlopeAt(ox, oz).slope > 0.36) continue;
      const oy = freeRoamTerrainHeight(ox, oz);
      if (oy > OASIS_POOL.waterY + 14) continue;
      const scale = 0.58 + rng() * 0.62;
      const rotY = rng() * Math.PI * 2;
      const scaleY = scale * (0.76 + rng() * 0.34);
      dummy.position.set(ox, oy - 0.48 * scale, oz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(scale, scaleY, scale);
      dummy.updateMatrix();
      this.oasisBushInstanced.setMatrixAt(oCount, dummy.matrix);
      tint.setHSL(0.32 + (rng() - 0.5) * 0.04, 0.48 + rng() * 0.15, 0.42 + rng() * 0.16);
      this.oasisBushInstanced.setColorAt(oCount, tint);

      dummy.position.set(ox, oy - 0.24 * scale, oz);
      dummy.updateMatrix();
      this.oasisBush3dInstanced.setMatrixAt(oCount, dummy.matrix);
      tint.setHSL(0.32 + (rng() - 0.5) * 0.04, 0.22 + rng() * 0.14, 0.86 + rng() * 0.2);
      this.oasisBush3dInstanced.setColorAt(oCount, tint);
      oCount++;
    }
    this.oasisBushInstanced.count = oCount;
    this.oasisBushInstanced.instanceMatrix.needsUpdate = true;
    if (this.oasisBushInstanced.instanceColor) this.oasisBushInstanced.instanceColor.needsUpdate = true;
    this.oasisBushInstanced.computeBoundingSphere();
    this.oasisBushInstanced.matrixAutoUpdate = false;
    this.oasisBushInstanced.updateMatrix();
    this.group.add(this.oasisBushInstanced);

    this.oasisBush3dInstanced.count = oCount;
    this.oasisBush3dInstanced.instanceMatrix.needsUpdate = true;
    if (this.oasisBush3dInstanced.instanceColor) this.oasisBush3dInstanced.instanceColor.needsUpdate = true;
    this.oasisBush3dInstanced.computeBoundingSphere();
    this.oasisBush3dInstanced.matrixAutoUpdate = false;
    this.oasisBush3dInstanced.updateMatrix();
    this.group.add(this.oasisBush3dInstanced);

    // Pre-allocate flat matrix/color caches once for zero-allocation 120m mobile culling
    this.shrubTotalCount = sCount;
    this.shrubBaseMatrices = new Float32Array(this.shrubInstanced.instanceMatrix.array.slice(0, sCount * 16));
    this.shrub3dBaseMatrices = new Float32Array(this.shrub3dInstanced.instanceMatrix.array.slice(0, sCount * 16));
    this.shrubBaseColors = new Float32Array(
      this.shrubInstanced.instanceColor
        ? (this.shrubInstanced.instanceColor.array as Float32Array).slice(0, sCount * 3)
        : new Float32Array(sCount * 3)
    );
    this.shrub3dBaseColors = new Float32Array(
      this.shrub3dInstanced.instanceColor
        ? (this.shrub3dInstanced.instanceColor.array as Float32Array).slice(0, sCount * 3)
        : new Float32Array(sCount * 3)
    );

    this.grassTotalCount = gCount;
    this.grassBaseMatrices = new Float32Array(this.grassInstanced.instanceMatrix.array.slice(0, gCount * 16));
    this.grass3dBaseMatrices = new Float32Array(this.grass3dInstanced.instanceMatrix.array.slice(0, gCount * 16));
    this.grassBaseColors = new Float32Array(
      this.grassInstanced.instanceColor
        ? (this.grassInstanced.instanceColor.array as Float32Array).slice(0, gCount * 3)
        : new Float32Array(gCount * 3)
    );
    this.grass3dBaseColors = new Float32Array(
      this.grass3dInstanced.instanceColor
        ? (this.grass3dInstanced.instanceColor.array as Float32Array).slice(0, gCount * 3)
        : new Float32Array(gCount * 3)
    );

    this.oasisTotalCount = oCount;
    this.oasisBaseMatrices = new Float32Array(this.oasisBushInstanced.instanceMatrix.array.slice(0, oCount * 16));
    this.oasis3dBaseMatrices = new Float32Array(this.oasisBush3dInstanced.instanceMatrix.array.slice(0, oCount * 16));
    this.oasisBaseColors = new Float32Array(
      this.oasisBushInstanced.instanceColor
        ? (this.oasisBushInstanced.instanceColor.array as Float32Array).slice(0, oCount * 3)
        : new Float32Array(oCount * 3)
    );
    this.oasis3dBaseColors = new Float32Array(
      this.oasisBush3dInstanced.instanceColor
        ? (this.oasisBush3dInstanced.instanceColor.array as Float32Array).slice(0, oCount * 3)
        : new Float32Array(oCount * 3)
    );

    // Pre-allocate small ring-buffer terrain chunk geometry pool for zero-alloc LOD streaming
    const POOL_SLOTS = 2;
    for (let i = 0; i < POOL_SLOTS; i++) {
      const pGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, 24, 24);
      pGeo.rotateX(-Math.PI * 0.5);
      const pCount = (pGeo.attributes.position as THREE.BufferAttribute).count;
      pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
      this.chunkPoolGeos.push(pGeo);
    }

    // Composite curved Palm Trees lining the Oasis Pool & Cove shoreline (batched into 4 InstancedMeshes)
    this.buildOasisPalmTrees(rng, baked.palmFrond3dGeo);

    // Precompute static world-space bounding boxes for fast camera frustum culling
    this.group.updateMatrixWorld(true);
    const registerCull = (obj: THREE.Object3D): void => {
      const bounds = new THREE.Box3().setFromObject(obj);
      bounds.expandByScalar(2.0);
      this.cullItems.push({ obj, bounds });
    };
    for (let i = 0; i < this.terrainMeshes.length; i++) registerCull(this.terrainMeshes[i]);
    registerCull(this.channelBedMesh);
    for (let i = 0; i < this.rockMeshes.length; i++) registerCull(this.rockMeshes[i]);
    for (let i = 0; i < this.lavaMeshes.length; i++) registerCull(this.lavaMeshes[i]);
    registerCull(this.lavaLakeMesh);
    registerCull(this.bridgeGroup);

    if (this.mobile60fps) {
      this.applyShadowCastingState(false);
    }
  }

  private buildArchedStoneBridge(masonryFastMat: THREE.MeshLambertMaterial): void {
    this.bridgeGroup.position.set(STONE_BRIDGE.x, 0, STONE_BRIDGE.z);
    this.bridgeGroup.rotation.y = STONE_BRIDGE.yaw;

    const halfLen = STONE_BRIDGE.length * 0.5;
    const halfW = STONE_BRIDGE.width * 0.5;
    const deckSegs = 32;
    const archSpan = 14.6; // 29.2m clear hollow semicircular arch opening wider than the 28m deep channel!
    const archSpringY = 1.65;
    const archRiseY = 4.35; // Underside vault crown at y = 6.0m (4.0m clear air above water at y = 2.0m!)

    // Extruded masonry bridge with true open hollow arch underneath; piers plunge deep to y = -4.5m into steep channel banks
    const archShape = new THREE.Shape();
    archShape.moveTo(-halfLen - 3.5, -4.5);
    archShape.lineTo(-halfLen - 3.5, STONE_BRIDGE.baseY);
    for (let i = 0; i <= deckSegs; i++) {
      const lx = -halfLen + (i / deckSegs) * STONE_BRIDGE.length;
      archShape.lineTo(lx, stoneBridgeDeckYAtLocalX(lx));
    }
    archShape.lineTo(halfLen + 3.5, STONE_BRIDGE.baseY);
    archShape.lineTo(halfLen + 3.5, -4.5);
    archShape.lineTo(archSpan, -4.5);
    archShape.lineTo(archSpan, archSpringY);
    // Cut wide, lofty open hollow semicircular vault underside right over the deep turquoise water
    for (let i = 0; i <= deckSegs; i++) {
      const a = (i / deckSegs) * Math.PI;
      const ax = Math.cos(a) * archSpan;
      const ay = archSpringY + Math.sin(a) * archRiseY;
      archShape.lineTo(ax, ay);
    }
    archShape.lineTo(-archSpan, archSpringY);
    archShape.lineTo(-archSpan, -4.5);
    archShape.closePath();

    const vaultGeo = new THREE.ExtrudeGeometry(archShape, {
      depth: STONE_BRIDGE.width,
      bevelEnabled: true,
      bevelThickness: 0.24,
      bevelSize: 0.14,
      bevelSegments: 2,
    });
    vaultGeo.translate(0, 0, -halfW);
    const vaultMesh = new THREE.Mesh(vaultGeo, this.mobile60fps ? masonryFastMat : this.masonryMat);
    vaultMesh.castShadow = !this.mobile60fps;
    vaultMesh.receiveShadow = true;
    vaultMesh.frustumCulled = true;
    vaultMesh.matrixAutoUpdate = false;
    vaultMesh.updateMatrix();
    this.bridgeGroup.add(vaultMesh);

    // Cut-stone voussoir arch trim framing the hollow opening clearly on both faces
    const trimRing = new THREE.Shape();
    for (let i = 0; i <= deckSegs; i++) {
      const a = (i / deckSegs) * Math.PI;
      const x = Math.cos(a) * (archSpan + 0.72);
      const y = archSpringY + Math.sin(a) * (archRiseY + 0.72);
      if (i === 0) trimRing.moveTo(x, y);
      else trimRing.lineTo(x, y);
    }
    for (let i = deckSegs; i >= 0; i--) {
      const a = (i / deckSegs) * Math.PI;
      const x = Math.cos(a) * (archSpan - 0.12);
      const y = archSpringY + Math.sin(a) * (archRiseY - 0.12);
      trimRing.lineTo(x, y);
    }
    trimRing.closePath();
    const trimGeo = new THREE.ExtrudeGeometry(trimRing, {
      depth: 0.55,
      bevelEnabled: false,
    });
    for (const side of [-1, 1]) {
      const trim = new THREE.Mesh(trimGeo, this.mobile60fps ? masonryFastMat : this.masonryMat);
      trim.position.z = side === -1 ? -halfW - 0.42 : halfW - 0.13;
      trim.castShadow = !this.mobile60fps;
      trim.receiveShadow = true;
      trim.frustumCulled = true;
      trim.matrixAutoUpdate = false;
      trim.updateMatrix();
      this.bridgeGroup.add(trim);
    }

    // Low weathered sandstone side parapets following the curved arch deck
    const parapetH = 1.15;
    const parapetW = 0.88;
    const pShape = new THREE.Shape();
    pShape.moveTo(-halfLen, STONE_BRIDGE.baseY);
    for (let i = 0; i <= deckSegs; i++) {
      const lx = -halfLen + (i / deckSegs) * STONE_BRIDGE.length;
      pShape.lineTo(lx, stoneBridgeDeckYAtLocalX(lx));
    }
    for (let i = deckSegs; i >= 0; i--) {
      const lx = -halfLen + (i / deckSegs) * STONE_BRIDGE.length;
      pShape.lineTo(lx, stoneBridgeDeckYAtLocalX(lx) + parapetH);
    }
    pShape.closePath();

    const pGeo = new THREE.ExtrudeGeometry(pShape, {
      depth: parapetW,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 1,
    });

    const pillarGeo = new THREE.BoxGeometry(1.5, 2.35, 1.5);
    for (const side of [-1, 1]) {
      const parapet = new THREE.Mesh(pGeo, this.mobile60fps ? masonryFastMat : this.masonryMat);
      parapet.position.z = side === -1 ? -halfW : halfW - parapetW;
      parapet.castShadow = false;
      parapet.receiveShadow = true;
      parapet.frustumCulled = true;
      parapet.matrixAutoUpdate = false;
      parapet.updateMatrix();
      this.bridgeGroup.add(parapet);

      for (const end of [-1, 1]) {
        const pillar = new THREE.Mesh(
          pillarGeo,
          this.mobile60fps ? masonryFastMat : this.masonryMat
        );
        pillar.position.set(end * (halfLen - 0.6), STONE_BRIDGE.baseY + 1.0, side * (halfW - 0.52));
        pillar.castShadow = false;
        pillar.receiveShadow = true;
        pillar.frustumCulled = true;
        pillar.matrixAutoUpdate = false;
        pillar.updateMatrix();
        this.bridgeGroup.add(pillar);
      }
    }

    batchStaticMeshes(this.bridgeGroup);
    for (const child of this.bridgeGroup.children) {
      if (child instanceof THREE.Mesh) {
        child.matrixAutoUpdate = false;
        child.updateMatrix();
        child.frustumCulled = true;
        if (child.castShadow) {
          this.shadowCastMeshes.push(child);
        }
        this.matSwaps.push({ mesh: child, pbr: this.masonryMat, fast: masonryFastMat });
      }
    }
  }

  private buildOasisPalmTrees(rng: () => number, frond3dGeo: THREE.BufferGeometry): void {
    // Reuse the EXACT sandstone-village low-def palm trees from Racing Mode (src/game/world.ts)
    const barkCanvas = document.createElement('canvas');
    barkCanvas.width = 16;
    barkCanvas.height = 32;
    const bCtx = barkCanvas.getContext('2d')!;
    for (let y = 0; y < 32; y += 4) {
      bCtx.fillStyle = (y / 4) % 2 === 0 ? '#78502e' : '#5e3c20';
      bCtx.fillRect(0, y, 16, 4);
      bCtx.fillStyle = '#8f6239';
      bCtx.fillRect(0, y, 16, 1);
    }
    const palmBarkTex = new THREE.CanvasTexture(barkCanvas);
    palmBarkTex.colorSpace = THREE.SRGBColorSpace;
    palmBarkTex.magFilter = THREE.NearestFilter;
    palmBarkTex.minFilter = THREE.LinearMipmapLinearFilter;

    const frondCanvas = document.createElement('canvas');
    frondCanvas.width = 32;
    frondCanvas.height = 32;
    const fCtx = frondCanvas.getContext('2d')!;
    fCtx.clearRect(0, 0, 32, 32);
    fCtx.fillStyle = '#4e842c';
    fCtx.fillRect(14, 0, 4, 32);
    for (let row = 2; row < 30; row += 4) {
      const t = row / 32;
      const span = Math.max(4, Math.round(Math.sin(t * Math.PI) * 14));
      fCtx.fillStyle = row % 8 === 2 ? '#6ca840' : '#437325';
      fCtx.fillRect(16 - span, row, span * 2, 3);
      fCtx.fillStyle = '#5c9634';
      fCtx.fillRect(16 - Math.max(2, span - 3), row + 1, Math.max(4, (span - 3) * 2), 2);
    }
    fCtx.fillStyle = '#7bb848';
    fCtx.fillRect(15, 0, 2, 28);
    const palmFrondTex = new THREE.CanvasTexture(frondCanvas);
    palmFrondTex.colorSpace = THREE.SRGBColorSpace;
    palmFrondTex.magFilter = THREE.NearestFilter;
    palmFrondTex.minFilter = THREE.LinearMipmapLinearFilter;

    const trunkMat = new THREE.MeshStandardMaterial({
      map: palmBarkTex,
      roughness: 0.94,
      metalness: 0.0,
    });
    const frondMat = new THREE.MeshStandardMaterial({
      map: palmFrondTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.86,
      metalness: 0.0,
    });
    const coconutMat = new THREE.MeshStandardMaterial({
      color: '#5a3a22',
      roughness: 0.9,
      metalness: 0.0,
    });
    const frond3dMat = applyMicroDetailPbr(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.78,
        metalness: 0.0,
        side: THREE.DoubleSide,
        shadowSide: THREE.DoubleSide,
        envMapIntensity: 0.08,
      }),
      { normalStrength: 0.0, grainStrength: 0.0, windSwayStrength: 0.055 }
    );
    this.baseMaterials.push(trunkMat, coconutMat, frond3dMat);

    const palmSegGeo = new THREE.CylinderGeometry(0.42, 0.52, 2.2, 5, 1);
    const coconutGeo = new THREE.DodecahedronGeometry(0.32, 0);
    const frondGeo = new THREE.PlaneGeometry(2.4, 5.2, 1, 2);
    frondGeo.rotateX(Math.PI / 2);
    frondGeo.translate(0, 0, 2.6);
    const fPos = frondGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < fPos.count; i++) {
      const z = fPos.getZ(i);
      const t = z / 5.2;
      fPos.setY(i, Math.sin(t * Math.PI) * 0.65 - t * t * 1.95);
    }
    frondGeo.computeVertexNormals();

    this.lambertTwins.palmTrunkMat = new THREE.MeshLambertMaterial({ map: palmBarkTex });
    this.lambertTwins.palmFrondMat = new THREE.MeshLambertMaterial({ map: palmFrondTex, alphaTest: 0.45, side: THREE.DoubleSide });
    this.lambertTwins.palmFrond3dMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.lambertTwins.palmCoconutMat = new THREE.MeshLambertMaterial({ color: '#5a3a22' });

    this.palmBarkTex = palmBarkTex;
    this.palmFrondTex = palmFrondTex;
    this.palmFrondLowMat = frondMat;
    this.palmSegGeo = palmSegGeo;
    this.palmCoconutGeo = coconutGeo;
    this.palmFrondLowGeo = frondGeo;

    const trunkMats: number[] = [];
    const trunkTreeIdx: number[] = [];
    const nutMats: number[] = [];
    const nutTreeIdx: number[] = [];
    const frondLowMats: number[] = [];
    const frondLowTreeIdx: number[] = [];
    const frond3dLocalMats: number[] = [];
    const frond3dBaseMats: number[] = [];
    const frond3dTreeIdx: number[] = [];
    const treeXs: number[] = [];
    const treeZs: number[] = [];
    const crownBaseMats: number[] = [];

    const treeObj = new THREE.Object3D();
    const partObj = new THREE.Object3D();
    const crownHub = new THREE.Object3D();
    const worldMat = new THREE.Matrix4();
    const crownWorldMat = new THREE.Matrix4();

    let placed = 0;
    for (let attempt = 0; attempt < 500 && placed < 30; attempt++) {
      const ang = rng() * Math.PI * 2;
      const dist = OASIS_POOL.radius * 0.85 + rng() * 68.0;
      const px = OASIS_POOL.x - 20 + Math.cos(ang) * dist;
      const pz = OASIS_POOL.z - 14 + Math.sin(ang) * dist;
      const sd = oasisPoolSignedDist(px, pz);
      if (sd < 4.0 || sd > 48 || isOnStoneBridge(px, pz)) continue;
      const py = freeRoamTerrainHeight(px, pz);
      if (py > OASIS_POOL.waterY + 10) continue;

      const treeIdx = placed;
      treeXs.push(px);
      treeZs.push(pz);
      treeObj.position.set(px, py - 0.35, pz);
      treeObj.rotation.set(0, rng() * Math.PI * 2, 0);
      treeObj.scale.setScalar(0.95 + rng() * 0.45);
      treeObj.updateMatrix();

      const archMode = placed % 4 === 0;
      let cx = 0;
      let cy = 0;
      if (archMode) {
        const segments = 9;
        for (let i = 0; i < segments; i++) {
          const t = i / (segments - 1);
          const rScale = 1.15 - t * 0.42;
          const tilt = 0.22 + t * 1.12;
          partObj.position.set(cx, cy + 1.05, 0);
          partObj.rotation.set(0, 0, -tilt);
          partObj.scale.set(rScale, 1.18, rScale);
          partObj.updateMatrix();
          worldMat.multiplyMatrices(treeObj.matrix, partObj.matrix);
          for (let k = 0; k < 16; k++) trunkMats.push(worldMat.elements[k]);
          trunkTreeIdx.push(treeIdx);
          cx += Math.sin(tilt) * 2.15;
          cy += Math.cos(tilt) * 2.15;
        }
      } else {
        const lean = (rng() - 0.5) * 0.24;
        const segments = 5;
        for (let i = 0; i < segments; i++) {
          const t = i / segments;
          const rScale = 1 - t * 0.28;
          const tilt = lean * (i + 1) * 0.48;
          partObj.position.set(cx, cy + 1.0, 0);
          partObj.rotation.set(0, 0, -tilt);
          partObj.scale.set(rScale, 1, rScale);
          partObj.updateMatrix();
          worldMat.multiplyMatrices(treeObj.matrix, partObj.matrix);
          for (let k = 0; k < 16; k++) trunkMats.push(worldMat.elements[k]);
          trunkTreeIdx.push(treeIdx);
          cx += Math.sin(tilt) * 1.9;
          cy += Math.cos(tilt) * 1.9;
        }
      }

      crownHub.position.set(cx, cy + 0.25, 0);
      crownHub.rotation.set(0, 0, 0);
      crownHub.scale.set(1, 1, 1);
      crownHub.updateMatrix();
      crownWorldMat.multiplyMatrices(treeObj.matrix, crownHub.matrix);
      for (let k = 0; k < 16; k++) crownBaseMats.push(crownWorldMat.elements[k]);
      this._palmCrownWorldMats.push(new THREE.Matrix4().copy(crownWorldMat));

      const nutCount = archMode ? 4 : 3;
      for (let c = 0; c < nutCount; c++) {
        const ca = (c / nutCount) * Math.PI * 2;
        partObj.position.set(Math.cos(ca) * 0.58, -0.35, Math.sin(ca) * 0.58);
        partObj.rotation.set(0, 0, 0);
        partObj.scale.set(1, 1, 1);
        partObj.updateMatrix();
        worldMat.multiplyMatrices(crownWorldMat, partObj.matrix);
        for (let k = 0; k < 16; k++) nutMats.push(worldMat.elements[k]);
        nutTreeIdx.push(treeIdx);
      }

      const frondCount = archMode ? 7 : 5;
      for (let f = 0; f < frondCount; f++) {
        const fyaw = (f / frondCount) * Math.PI * 2 + (rng() - 0.5) * 0.22;
        const fpitch = 0.06 + (rng() - 0.5) * 0.16;
        const fs = archMode ? 1.48 + rng() * 0.36 : 0.92 + rng() * 0.28;

        partObj.position.set(0, 0, 0);
        partObj.rotation.set(fpitch, fyaw, 0);
        partObj.scale.set(fs, fs, fs);
        partObj.updateMatrix();
        worldMat.multiplyMatrices(crownWorldMat, partObj.matrix);
        for (let k = 0; k < 16; k++) {
          frondLowMats.push(worldMat.elements[k]);
          frond3dLocalMats.push(partObj.matrix.elements[k]);
          frond3dBaseMats.push(worldMat.elements[k]);
        }
        frondLowTreeIdx.push(treeIdx);
        frond3dTreeIdx.push(treeIdx);
      }

      if (archMode) {
        for (let f = 0; f < 4; f++) {
          const fyaw = (f / 4) * Math.PI * 2 + 0.4;
          const fpitch = -0.3 + (rng() - 0.5) * 0.12;
          const fsTop = 1.15 + rng() * 0.22;
          partObj.position.set(0, 0, 0);
          partObj.rotation.set(fpitch, fyaw, 0);
          partObj.scale.set(fsTop, fsTop, fsTop);
          partObj.updateMatrix();
          worldMat.multiplyMatrices(crownWorldMat, partObj.matrix);
          for (let k = 0; k < 16; k++) {
            frond3dLocalMats.push(partObj.matrix.elements[k]);
            frond3dBaseMats.push(worldMat.elements[k]);
          }
          frond3dTreeIdx.push(treeIdx);
        }
      }

      placed++;
    }

    this.palmTreeX = new Float32Array(treeXs);
    this.palmTreeZ = new Float32Array(treeZs);
    this.palmCrownBaseMats = new Float32Array(crownBaseMats);

    this.palmTrunkCount = trunkTreeIdx.length;
    this.palmTrunkBaseMats = new Float32Array(trunkMats);
    this.palmTrunkTreeIdx = new Uint16Array(trunkTreeIdx);
    this.palmTrunkInstanced = new THREE.InstancedMesh(
      palmSegGeo,
      this.mobile60fps ? this.lambertTwins.palmTrunkMat : trunkMat,
      Math.max(1, this.palmTrunkCount)
    );
    this.palmTrunkInstanced.count = this.palmTrunkCount;
    (this.palmTrunkInstanced.instanceMatrix.array as Float32Array).set(this.palmTrunkBaseMats);
    this.palmTrunkInstanced.instanceMatrix.needsUpdate = true;
    this.palmTrunkInstanced.computeBoundingSphere();
    this.palmTrunkInstanced.castShadow = !this.mobile60fps;
    this.palmTrunkInstanced.frustumCulled = true;
    this.palmTrunkInstanced.matrixAutoUpdate = false;
    this.palmTrunkInstanced.updateMatrix();
    this.group.add(this.palmTrunkInstanced);
    this.shadowCastMeshes.push(this.palmTrunkInstanced);
    this.matSwaps.push({ mesh: this.palmTrunkInstanced, pbr: trunkMat, fast: this.lambertTwins.palmTrunkMat });

    this.palmCoconutCount = nutTreeIdx.length;
    this.palmCoconutBaseMats = new Float32Array(nutMats);
    this.palmCoconutTreeIdx = new Uint16Array(nutTreeIdx);
    this.palmCoconutInstanced = new THREE.InstancedMesh(
      coconutGeo,
      this.mobile60fps ? this.lambertTwins.palmCoconutMat : coconutMat,
      Math.max(1, this.palmCoconutCount)
    );
    this.palmCoconutInstanced.count = this.palmCoconutCount;
    (this.palmCoconutInstanced.instanceMatrix.array as Float32Array).set(this.palmCoconutBaseMats);
    this.palmCoconutInstanced.instanceMatrix.needsUpdate = true;
    this.palmCoconutInstanced.computeBoundingSphere();
    this.palmCoconutInstanced.castShadow = false;
    this.palmCoconutInstanced.frustumCulled = true;
    this.palmCoconutInstanced.matrixAutoUpdate = false;
    this.palmCoconutInstanced.updateMatrix();
    this.group.add(this.palmCoconutInstanced);
    this.matSwaps.push({ mesh: this.palmCoconutInstanced, pbr: coconutMat, fast: this.lambertTwins.palmCoconutMat });

    this.palmFrondLowCount = frondLowTreeIdx.length;
    this.palmFrondLowBaseMats = new Float32Array(frondLowMats);
    this.palmFrondLowTreeIdx = new Uint16Array(frondLowTreeIdx);
    this.palmFrondLowInstanced = new THREE.InstancedMesh(
      frondGeo,
      this.mobile60fps ? this.lambertTwins.palmFrondMat : frondMat,
      Math.max(1, this.palmFrondLowCount)
    );
    this.palmFrondLowInstanced.count = this.palmFrondLowCount;
    (this.palmFrondLowInstanced.instanceMatrix.array as Float32Array).set(this.palmFrondLowBaseMats);
    this.palmFrondLowInstanced.instanceMatrix.needsUpdate = true;
    this.palmFrondLowInstanced.computeBoundingSphere();
    this.palmFrondLowInstanced.castShadow = !this.mobile60fps;
    this.palmFrondLowInstanced.receiveShadow = true;
    this.palmFrondLowInstanced.frustumCulled = true;
    this.palmFrondLowInstanced.matrixAutoUpdate = false;
    this.palmFrondLowInstanced.updateMatrix();
    this.group.add(this.palmFrondLowInstanced);
    this.shadowCastMeshes.push(this.palmFrondLowInstanced);
    this.matSwaps.push({ mesh: this.palmFrondLowInstanced, pbr: frondMat, fast: this.lambertTwins.palmFrondMat });

    this.palmFrond3dCount = frond3dTreeIdx.length;
    this.palmFrond3dLocalMats = new Float32Array(frond3dLocalMats);
    this.palmFrond3dBaseMats = new Float32Array(frond3dBaseMats);
    this.palmFrond3dTreeIdx = new Uint16Array(frond3dTreeIdx);
    this.palmFrond3dVisibleMap = new Uint16Array(this.palmFrond3dCount);
    for (let i = 0; i < this.palmFrond3dCount; i++) this.palmFrond3dVisibleMap[i] = i;
    this.palmFrond3dInstanced = new THREE.InstancedMesh(
      frond3dGeo,
      this.mobile60fps ? this.lambertTwins.palmFrond3dMat : frond3dMat,
      Math.max(1, this.palmFrond3dCount)
    );
    this.palmFrond3dInstanced.count = this.palmFrond3dCount;
    (this.palmFrond3dInstanced.instanceMatrix.array as Float32Array).set(this.palmFrond3dBaseMats);
    this.palmFrond3dInstanced.instanceMatrix.needsUpdate = true;
    this.palmFrond3dInstanced.computeBoundingSphere();
    this.palmFrond3dInstanced.castShadow = !this.mobile60fps;
    this.palmFrond3dInstanced.receiveShadow = true;
    this.palmFrond3dInstanced.visible = false;
    this.palmFrond3dInstanced.frustumCulled = true;
    this.palmFrond3dInstanced.matrixAutoUpdate = false;
    this.palmFrond3dInstanced.updateMatrix();
    this.group.add(this.palmFrond3dInstanced);
    this.shadowCastMeshes.push(this.palmFrond3dInstanced);
    this.matSwaps.push({ mesh: this.palmFrond3dInstanced, pbr: frond3dMat, fast: this.lambertTwins.palmFrond3dMat });
  }

  /** Exposes terrain/rock/water/masonry materials for CSM shadow, bed caustics & water shader registration. */
  public getAllMaterials(): THREE.Material[] {
    return [...this.baseMaterials, this.distantTerrainMat];
  }

  /** Toggle water plane visibility during planar reflection render passes. */
  public setWaterVisible(visible: boolean): void {
    this.poolMesh.visible = visible;
    this.shorelineFoamMesh.visible = visible;
  }

  /** Toggle 3D volumetric shrubs, 3D grass tufts, and sculpted drooping feathered palm fronds instantaneously. */
  public setFoliage3dEnabled(enabled: boolean): void {
    this.foliage3dEnabled = enabled;
    this.shrubInstanced.visible = !enabled;
    this.shrub3dInstanced.visible = enabled;
    this.grassInstanced.visible = !enabled;
    this.grass3dInstanced.visible = enabled;
    this.oasisBushInstanced.visible = !enabled;
    this.oasisBush3dInstanced.visible = enabled;
    this.palmFrondLowInstanced.visible = !enabled;
    this.palmFrond3dInstanced.visible = enabled;
    if (!enabled) {
      const dst = this.palmFrond3dInstanced.instanceMatrix.array as Float32Array;
      for (let i = 0; i < this.palmFrond3dInstanced.count; i++) {
        const srcOff = this.palmFrond3dVisibleMap[i] * 16;
        const dstOff = i * 16;
        for (let k = 0; k < 16; k++) dst[dstOff + k] = this.palmFrond3dBaseMats[srcOff + k];
      }
      this.palmFrond3dInstanced.instanceMatrix.needsUpdate = true;
    }
    if (this.mobile60fps && this.hasPlayerPos) {
      this.applyMobile60DistanceCulling(this.lastPlayerX, this.lastPlayerZ);
    }
  }

  private applyShadowCastingState(enabled: boolean): void {
    for (let i = 0; i < this.shadowCastMeshes.length; i++) {
      this.shadowCastMeshes[i].castShadow = enabled;
    }
  }

  private setTexturesAnisotropy(aniso: number): void {
    const texKeys: Array<keyof FreeRoamTextureSet> = [
      'terrainDetailMap', 'terrainDetailNormal', 'terrainRoughnessMap', 'terrainAoMap',
      'cliffMap', 'cliffNormal', 'cliffRoughnessMap', 'cliffAoMap',
      'basaltMap', 'basaltNormal', 'basaltRoughnessMap', 'basaltAoMap',
      'lavaMap', 'lavaEmissiveMap',
      'masonryMap', 'masonryNormal', 'masonryRoughnessMap', 'masonryAoMap',
      'waterNormalTex', 'shrubCardMap', 'grassTuftMap', 'oasisLeafMap',
    ];
    for (let i = 0; i < texKeys.length; i++) {
      const t = this.frTextures[texKeys[i]];
      if (t instanceof THREE.Texture) {
        t.anisotropy = aniso;
        t.generateMipmaps = true;
        t.needsUpdate = true;
      }
    }
  }

  /**
   * Pre-allocated zero-allocation ring-buffer terrain chunk updater using analytic
   * finite-difference normals (no `new Float32Array`, no `computeVertexNormals()`).
   */
  public recycleTerrainChunkInPlace(cx: number, cz: number): THREE.BufferGeometry | null {
    if (this.chunkPoolGeos.length === 0) return null;
    const geo = this.chunkPoolGeos[this.chunkPoolCursor];
    this.chunkPoolCursor = (this.chunkPoolCursor + 1) % this.chunkPoolGeos.length;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const norm = geo.attributes.normal as THREE.BufferAttribute;
    const col = geo.attributes.color as THREE.BufferAttribute;
    const pArr = pos.array as Float32Array;
    const nArr = norm.array as Float32Array;
    const cArr = col.array as Float32Array;
    const eps = 2.0;

    for (let i = 0; i < pos.count; i++) {
      const idx = i * 3;
      const vx = pArr[idx] + cx;
      const vz = pArr[idx + 2] + cz;
      const h = freeRoamTerrainHeight(vx, vz);
      pArr[idx + 1] = h;
      const hL = freeRoamTerrainHeight(vx - eps, vz);
      const hR = freeRoamTerrainHeight(vx + eps, vz);
      const hD = freeRoamTerrainHeight(vx, vz - eps);
      const hU = freeRoamTerrainHeight(vx, vz + eps);
      const gx = (hR - hL) / (2 * eps);
      const gz = (hU - hD) / (2 * eps);
      const invLen = 1 / Math.hypot(-gx, 1, -gz);
      nArr[idx] = -gx * invLen;
      nArr[idx + 1] = invLen;
      nArr[idx + 2] = -gz * invLen;
      const biome = freeRoamBiomeAt(vx, vz);
      cArr[idx] = biome.volcanicBlend > 0.45 ? 0.16 : biome.canyonBlend > 0.45 ? 0.78 : 0.74;
      cArr[idx + 1] = biome.volcanicBlend > 0.45 ? 0.16 : biome.canyonBlend > 0.45 ? 0.39 : 0.56;
      cArr[idx + 2] = biome.volcanicBlend > 0.45 ? 0.17 : biome.canyonBlend > 0.45 ? 0.18 : 0.22;
    }
    pos.needsUpdate = true;
    norm.needsUpdate = true;
    col.needsUpdate = true;
    return geo;
  }

  /** Toggle '60 FPS Mobile' optimizations: 120m foliage cull, 2x anisotropy, fast Lambert terrain/cliffs/foliage, contact shadows only. */
  public setMobile60FpsMode(enabled: boolean, maxAnisotropy = 8): void {
    this.mobile60fps = enabled;
    this.foliageCullDistance = enabled ? 120 : Infinity;
    this.lastCullX = Number.NaN;
    this.lastCullZ = Number.NaN;
    const aniso = enabled ? Math.min(2, maxAnisotropy) : Math.max(1, maxAnisotropy);
    this.setTexturesAnisotropy(aniso);
    this.applyShadowCastingState(!enabled);

    for (let i = 0; i < this.matSwaps.length; i++) {
      const swap = this.matSwaps[i];
      swap.mesh.material = enabled ? swap.fast : swap.pbr;
    }
    for (let i = 0; i < this.terrainMeshes.length; i++) {
      this.terrainMeshes[i].material = enabled ? this.distantTerrainMat : this.terrainMat;
    }

    if (!enabled) {
      // Restore full desktop foliage instances & palms
      this.restoreInstancedBuffer(this.shrubInstanced, this.shrubBaseMatrices, this.shrubBaseColors, this.shrubTotalCount);
      this.restoreInstancedBuffer(this.shrub3dInstanced, this.shrub3dBaseMatrices, this.shrub3dBaseColors, this.shrubTotalCount);
      this.restoreInstancedBuffer(this.grassInstanced, this.grassBaseMatrices, this.grassBaseColors, this.grassTotalCount);
      this.restoreInstancedBuffer(this.grass3dInstanced, this.grass3dBaseMatrices, this.grass3dBaseColors, this.grassTotalCount);
      this.restoreInstancedBuffer(this.oasisBushInstanced, this.oasisBaseMatrices, this.oasisBaseColors, this.oasisTotalCount);
      this.restoreInstancedBuffer(this.oasisBush3dInstanced, this.oasis3dBaseMatrices, this.oasis3dBaseColors, this.oasisTotalCount);
      this.restorePalmInstancedBuffer(this.palmTrunkInstanced, this.palmTrunkBaseMats, this.palmTrunkCount);
      this.restorePalmInstancedBuffer(this.palmCoconutInstanced, this.palmCoconutBaseMats, this.palmCoconutCount);
      this.restorePalmInstancedBuffer(this.palmFrondLowInstanced, this.palmFrondLowBaseMats, this.palmFrondLowCount);
      this.restorePalmInstancedBuffer(this.palmFrond3dInstanced, this.palmFrond3dBaseMats, this.palmFrond3dCount);
      for (let i = 0; i < this.palmFrond3dCount; i++) this.palmFrond3dVisibleMap[i] = i;
    } else if (this.hasPlayerPos) {
      this.applyMobile60DistanceCulling(this.lastPlayerX, this.lastPlayerZ);
    }
  }

  private restorePalmInstancedBuffer(
    mesh: THREE.InstancedMesh,
    baseMat: Float32Array,
    totalCount: number
  ): void {
    (mesh.instanceMatrix.array as Float32Array).set(baseMat);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.count = totalCount;
    mesh.computeBoundingSphere();
  }

  private filterPalmInstancedByDistance(
    mesh: THREE.InstancedMesh,
    baseMat: Float32Array,
    treeIdxArr: Uint16Array,
    totalCount: number,
    px: number,
    pz: number,
    maxDistSq: number,
    visibleMap?: Uint16Array
  ): void {
    const dstMat = mesh.instanceMatrix.array as Float32Array;
    let outIdx = 0;
    for (let i = 0; i < totalCount; i++) {
      const tIdx = treeIdxArr[i];
      const dx = this.palmTreeX[tIdx] - px;
      const dz = this.palmTreeZ[tIdx] - pz;
      if (dx * dx + dz * dz <= maxDistSq) {
        const sOff = i * 16;
        const dOff = outIdx * 16;
        for (let k = 0; k < 16; k++) dstMat[dOff + k] = baseMat[sOff + k];
        if (visibleMap) visibleMap[outIdx] = i;
        outIdx++;
      }
    }
    mesh.count = outIdx;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  private restoreInstancedBuffer(
    mesh: THREE.InstancedMesh,
    baseMat: Float32Array,
    baseCol: Float32Array,
    totalCount: number
  ): void {
    (mesh.instanceMatrix.array as Float32Array).set(baseMat);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      (mesh.instanceColor.array as Float32Array).set(baseCol);
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.count = totalCount;
    mesh.computeBoundingSphere();
  }

  private filterInstancedByDistance(
    mesh: THREE.InstancedMesh,
    baseMat: Float32Array,
    baseCol: Float32Array,
    totalCount: number,
    px: number,
    pz: number,
    maxDistSq: number
  ): void {
    const dstMat = mesh.instanceMatrix.array as Float32Array;
    const dstCol = mesh.instanceColor ? (mesh.instanceColor.array as Float32Array) : null;
    let outIdx = 0;
    for (let i = 0; i < totalCount; i++) {
      const mOff = i * 16;
      const dx = baseMat[mOff + 12] - px;
      const dz = baseMat[mOff + 14] - pz;
      if (dx * dx + dz * dz <= maxDistSq) {
        const dOff = outIdx * 16;
        for (let k = 0; k < 16; k++) dstMat[dOff + k] = baseMat[mOff + k];
        if (dstCol) {
          const sCol = i * 3;
          const dCol = outIdx * 3;
          dstCol[dCol] = baseCol[sCol];
          dstCol[dCol + 1] = baseCol[sCol + 1];
          dstCol[dCol + 2] = baseCol[sCol + 2];
        }
        outIdx++;
      }
    }
    mesh.count = outIdx;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  /**
   * Hides off-screen / behind-camera terrain chunks, cliff massifs, lava meshes,
   * and bridge structures outside the current camera frustum.
   */
  public updateFrustumCulling(camera: THREE.Camera): number {
    camera.updateMatrixWorld();
    this.projScreenMatrix.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse
    );
    this.frustum.setFromProjectionMatrix(this.projScreenMatrix);
    let culled = 0;
    for (let i = 0; i < this.cullItems.length; i++) {
      const item = this.cullItems[i];
      const visible = this.frustum.intersectsBox(item.bounds);
      item.obj.visible = visible;
      if (!visible) culled++;
    }
    return culled;
  }

  /**
   * Updates dynamic animations: braided lava flow & glow pulse, water ripple UV scroll,
   * gentle palm crown breeze sway when 3D Foliage is enabled, and zero-allocation
   * 120m foliage culling + distant Lambert terrain LOD swapping in '60 FPS Mobile'.
   */
  public update(
    dt: number,
    simTime: number,
    _isPlayerOnBridge?: boolean,
    _cameraQuat?: THREE.Quaternion,
    playerX?: number,
    playerZ?: number
  ): void {
    this.frTextures.lavaEmissiveMap.offset.y += dt * 0.14;
    this.frTextures.lavaMap.offset.y += dt * 0.14;
    this.lavaRibbonMat.emissiveIntensity = 2.9 + Math.sin(simTime * 2.1) * 0.55;

    this.frTextures.waterNormalTex.offset.x = (this.frTextures.waterNormalTex.offset.x + dt * 0.03) % 1;
    this.frTextures.waterNormalTex.offset.y = (this.frTextures.waterNormalTex.offset.y + dt * 0.022) % 1;

    if (playerX !== undefined && playerZ !== undefined) {
      this.lastPlayerX = playerX;
      this.lastPlayerZ = playerZ;
      this.hasPlayerPos = true;
      if (this.mobile60fps) {
        const moved =
          Number.isNaN(this.lastCullX) ||
          Math.hypot(playerX - this.lastCullX, playerZ - this.lastCullZ) > 16;
        if (moved) {
          this.applyMobile60DistanceCulling(playerX, playerZ);
        }
      }
    }

    if (this.foliage3dEnabled && this.palmFrond3dInstanced.count > 0) {
      const treeCount = this.palmTreeX.length;
      for (let t = 0; t < treeCount; t++) {
        const p = simTime * 1.15 + t * 1.37;
        this._palmTmpEuler.set(Math.cos(p * 0.78) * 0.022, 0, Math.sin(p) * 0.032);
        this._palmTmpQuat.setFromEuler(this._palmTmpEuler);
        this._palmTmpSway.makeRotationFromQuaternion(this._palmTmpQuat);
        this._palmTmpCrown.fromArray(this.palmCrownBaseMats, t * 16);
        this._palmCrownWorldMats[t].multiplyMatrices(this._palmTmpCrown, this._palmTmpSway);
      }
      const dst = this.palmFrond3dInstanced.instanceMatrix.array as Float32Array;
      const visibleCount = this.palmFrond3dInstanced.count;
      for (let i = 0; i < visibleCount; i++) {
        const srcIdx = this.palmFrond3dVisibleMap[i];
        const tIdx = this.palmFrond3dTreeIdx[srcIdx];
        this._palmTmpLocal.fromArray(this.palmFrond3dLocalMats, srcIdx * 16);
        this._palmTmpOut.multiplyMatrices(this._palmCrownWorldMats[tIdx], this._palmTmpLocal);
        this._palmTmpOut.toArray(dst, i * 16);
      }
      this.palmFrond3dInstanced.instanceMatrix.needsUpdate = true;
    }
  }

  private applyMobile60DistanceCulling(playerX: number, playerZ: number): void {
    this.lastCullX = playerX;
    this.lastCullZ = playerZ;
    const maxDistSq = this.foliageCullDistance * this.foliageCullDistance;
    this.filterInstancedByDistance(this.shrubInstanced, this.shrubBaseMatrices, this.shrubBaseColors, this.shrubTotalCount, playerX, playerZ, maxDistSq);
    this.filterInstancedByDistance(this.grassInstanced, this.grassBaseMatrices, this.grassBaseColors, this.grassTotalCount, playerX, playerZ, maxDistSq);
    this.filterInstancedByDistance(this.oasisBushInstanced, this.oasisBaseMatrices, this.oasisBaseColors, this.oasisTotalCount, playerX, playerZ, maxDistSq);
    if (this.foliage3dEnabled) {
      this.filterInstancedByDistance(this.shrub3dInstanced, this.shrub3dBaseMatrices, this.shrub3dBaseColors, this.shrubTotalCount, playerX, playerZ, maxDistSq);
      this.filterInstancedByDistance(this.grass3dInstanced, this.grass3dBaseMatrices, this.grass3dBaseColors, this.grassTotalCount, playerX, playerZ, maxDistSq);
      this.filterInstancedByDistance(this.oasisBush3dInstanced, this.oasis3dBaseMatrices, this.oasis3dBaseColors, this.oasisTotalCount, playerX, playerZ, maxDistSq);
    }
    this.filterPalmInstancedByDistance(this.palmTrunkInstanced, this.palmTrunkBaseMats, this.palmTrunkTreeIdx, this.palmTrunkCount, playerX, playerZ, maxDistSq);
    this.filterPalmInstancedByDistance(this.palmCoconutInstanced, this.palmCoconutBaseMats, this.palmCoconutTreeIdx, this.palmCoconutCount, playerX, playerZ, maxDistSq);
    if (this.foliage3dEnabled) {
      this.filterPalmInstancedByDistance(this.palmFrond3dInstanced, this.palmFrond3dBaseMats, this.palmFrond3dTreeIdx, this.palmFrond3dCount, playerX, playerZ, maxDistSq, this.palmFrond3dVisibleMap);
    } else {
      this.filterPalmInstancedByDistance(this.palmFrondLowInstanced, this.palmFrondLowBaseMats, this.palmFrondLowTreeIdx, this.palmFrondLowCount, playerX, playerZ, maxDistSq);
    }
    for (let i = 0; i < this.terrainMeshes.length; i++) {
      const tm = this.terrainMeshes[i];
      tm.material = this.distantTerrainMat;
    }
  }

  public dispose(): void {
    for (const m of this.terrainMeshes) m.geometry.dispose();
    for (const pg of this.chunkPoolGeos) pg.dispose();
    this.channelBedMesh.geometry.dispose();
    for (const r of this.rockMeshes) r.geometry.dispose();
    for (const l of this.lavaMeshes) l.geometry.dispose();
    this.poolMesh.geometry.dispose();
    this.shorelineFoamMesh.geometry.dispose();
    (this.shorelineFoamMesh.material as THREE.Material).dispose();
    this.lavaLakeMesh.geometry.dispose();
    this.shrubInstanced.geometry.dispose();
    this.grassInstanced.geometry.dispose();
    this.oasisBushInstanced.geometry.dispose();
    this.shrubInstanced.dispose();
    this.grassInstanced.dispose();
    this.oasisBushInstanced.dispose();
    this.shrub3dInstanced.dispose();
    this.grass3dInstanced.dispose();
    this.oasisBush3dInstanced.dispose();
    this.palmTrunkInstanced.dispose();
    this.palmCoconutInstanced.dispose();
    this.palmFrondLowInstanced.dispose();
    this.palmFrond3dInstanced.dispose();
    this.palmSegGeo.dispose();
    this.palmCoconutGeo.dispose();
    this.palmFrondLowGeo.dispose();
    this.palmFrondLowMat?.dispose();
    this.palmBarkTex?.dispose();
    this.palmFrondTex?.dispose();
    for (const child of this.bridgeGroup.children) {
      if (child instanceof THREE.InstancedMesh) {
        child.dispose();
      } else if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
      }
    }
    // AssetRegistry owns shrubDesert3dGeo, shrubOasis3dGeo, grassDesert3dGeo, and palmFrond3dGeo
    for (const m of this.baseMaterials) m.dispose();
    this.distantTerrainMat.dispose();
    this.lavaRibbonMat.dispose();
    for (const twin of Object.values(this.lambertTwins)) {
      if (twin && twin !== this.distantTerrainMat) twin.dispose();
    }
    this.frTextures.dispose();
  }
}
