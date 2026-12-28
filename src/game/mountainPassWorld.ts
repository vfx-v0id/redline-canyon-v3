import * as THREE from 'three';
import {
  applyFresnelRim,
  applyMicroDetailPbr,
  applyMountainSplat,
  applySnowCover,
  applySubsurfaceScattering,
  applyWaterSurface,
} from './sss';
import { AssetRegistry } from '../assets/AssetRegistry';
import type { ProceduralTextureSet } from './textures';

export const MOUNTAIN_PASS_ROAD_HALF_WIDTH = 7.0;
export const MOUNTAIN_PASS_LANE_OFFSET = 3.35;
export const MOUNTAIN_PASS_GUARDRAIL_OFFSET = 7.7;
export const MOUNTAIN_PASS_LAKE_Y = 0.0;
export const MOUNTAIN_PASS_CHUNK_LEN = 80;
export const MOUNTAIN_PASS_MAX_CLIMBABLE_SLOPE = 0.74;
export const MOUNTAIN_PASS_TUNNEL_PERIOD = 2240;
export const MOUNTAIN_PASS_TUNNEL_FIRST_START = -880;
export const MOUNTAIN_PASS_TUNNEL_LENGTH = 500;
export const MOUNTAIN_PASS_TUNNEL_HEIGHT = 7.2;

export type MountainPassLodTier = 0 | 1 | 2;

export function resolveMountainPassChunkLod(chunkDist: number): MountainPassLodTier {
  const absDist = Math.abs(chunkDist);
  if (absDist <= 2) return 0;
  if (absDist <= 5) return 1;
  return 2;
}

// ============================================================================
// Deterministic 2D Gradient Perlin Noise & Multifractal Ridge Helpers
// ============================================================================

function fadeQuintic(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function hashGrid(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Precomputed 16 unit gradient vectors for fast zero-allocation Perlin noise
const GRAD_X = new Float32Array(16);
const GRAD_Y = new Float32Array(16);
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2;
  GRAD_X[i] = Math.cos(a);
  GRAD_Y[i] = Math.sin(a);
}

function gradDot(ix: number, iy: number, dx: number, dy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  const idx = (h ^ (h >>> 16)) & 15;
  return GRAD_X[idx] * dx + GRAD_Y[idx] * dy;
}

/** Smooth deterministic 2D gradient Perlin noise in roughly [-1, 1]. */
export function perlin2D(x: number, y: number, seed = 101): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const dx = x - ix;
  const dy = y - iy;

  const u = fadeQuintic(dx);
  const v = fadeQuintic(dy);

  const n00 = gradDot(ix, iy, dx, dy, seed);
  const n10 = gradDot(ix + 1, iy, dx - 1, dy, seed);
  const n01 = gradDot(ix, iy + 1, dx, dy - 1, seed);
  const n11 = gradDot(ix + 1, iy + 1, dx - 1, dy - 1, seed);

  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v) * 1.4142135;
}

/** Multi-octave Perlin fractal Brownian motion in roughly [-1, 1]. */
export function perlinFbm2D(
  x: number,
  y: number,
  octaves = 4,
  seed = 101,
  lacunarity = 2.03,
  gain = 0.5
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += perlin2D(x * freq, y * freq, seed + i * 37) * amp;
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}

/** Sharp alpine ridged Perlin noise in [0, 1]. */
export function ridgedPerlin2D(
  x: number,
  y: number,
  octaves = 4,
  seed = 313,
  lacunarity = 2.08,
  gain = 0.52
): number {
  let sum = 0;
  let amp = 0.55;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    const n = perlin2D(x * freq, y * freq, seed + i * 53);
    const r = 1.0 - Math.min(1.0, Math.abs(n));
    sum += r * r * amp;
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}

// ============================================================================
// Deterministic Winding Mountain Highway Spline & Heightfield
// ============================================================================

function rawCenterX(z: number): number {
  // Smooth multi-frequency sweeping coastal mountain S-curves along Z
  return (
    perlin2D(z * 0.0029, 2.31, 109) * 112 +
    perlin2D(z * 0.0068, 7.19, 223) * 34 +
    Math.sin(z * 0.0052) * 26
  );
}

const CENTER_X_ZERO_OFFSET = rawCenterX(0);

/** Deterministic road centerline X coordinate at world Z. Passes cleanly through (0, y, 0). */
export function mountainPassCenterX(z: number): number {
  return rawCenterX(z) - CENTER_X_ZERO_OFFSET;
}

/** Horizontal road tangent slope dX/dZ at world Z. */
export function mountainPassSlopeX(z: number): number {
  return (mountainPassCenterX(z + 0.5) - mountainPassCenterX(z - 0.5));
}

/** Deterministic highway elevation Y at world Z with a continuous 4-7 deg alpine uphill climb as -Z grows. */
export function mountainPassRoadY(z: number): number {
  const n =
    perlin2D(z * 0.0024, 11.4, 307) * 5.2 +
    perlin2D(z * 0.0064, 3.2, 409) * 1.45;
  const climbDist = Math.max(0, -z);
  const rampIn = smoothstep(0, 38, climbDist);
  // Integrated ~5.3 deg base grade (0.093) modulated smoothly between ~4.3 deg and ~6.5 deg
  const uphill =
    rampIn *
    (climbDist * 0.093 + ((1 - Math.cos(climbDist * 0.0042)) / 0.0042) * 0.0185);
  return 11.4 + n + uphill;
}

/**
 * Water surface elevation at world Z:
 * Flat coastal lake basin near start (z >= -320), then gently rising alpine gorge river
 * along the uphill ascent so cliffs and turquoise water stay visually grounded.
 */
export function mountainPassWaterYAt(z: number): number {
  const beyondLake = Math.max(0, -320 - z);
  if (beyondLake <= 0) return MOUNTAIN_PASS_LAKE_Y;
  const blend = smoothstep(0, 140, beyondLake);
  return MOUNTAIN_PASS_LAKE_Y + blend * (beyondLake * 0.068);
}

/** Longitudinal highway grade dY/dZ at world Z. */
export function mountainPassRoadSlopeZ(z: number): number {
  return mountainPassRoadY(z + 0.5) - mountainPassRoadY(z - 0.5);
}

export interface MountainPassTunnelInfo {
  inTunnel: boolean;
  /** 0 outside, ramping 0..1 across entrance/exit portals */
  blend: number;
  zStart: number;
  zEnd: number;
  distIntoTunnel: number;
  distToNearestPortal: number;
  boreLeft: number;
  boreRight: number;
  height: number;
}

/**
 * Deterministic ~500m rock-cut mountain tunnels spaced along the alpine highway climb.
 */
export function mountainPassTunnelAt(z: number): MountainPassTunnelInfo {
  const empty: MountainPassTunnelInfo = {
    inTunnel: false,
    blend: 0,
    zStart: 0,
    zEnd: 0,
    distIntoTunnel: 0,
    distToNearestPortal: 9999,
    boreLeft: -MOUNTAIN_PASS_ROAD_HALF_WIDTH - 0.35,
    boreRight: MOUNTAIN_PASS_GUARDRAIL_OFFSET,
    height: MOUNTAIN_PASS_TUNNEL_HEIGHT,
  };
  if (z > MOUNTAIN_PASS_TUNNEL_FIRST_START + 20) return empty;
  const offset = MOUNTAIN_PASS_TUNNEL_FIRST_START - z;
  const cycleIdx = Math.max(0, Math.floor((offset + 40) / MOUNTAIN_PASS_TUNNEL_PERIOD));
  const zStart = MOUNTAIN_PASS_TUNNEL_FIRST_START - cycleIdx * MOUNTAIN_PASS_TUNNEL_PERIOD;
  const zEnd = zStart - MOUNTAIN_PASS_TUNNEL_LENGTH;
  const inTunnel = z <= zStart && z >= zEnd;
  const distFromStart = zStart - z;
  const distFromEnd = z - zEnd;
  const distToNearestPortal = inTunnel
    ? Math.min(distFromStart, distFromEnd)
    : z > zStart
      ? z - zStart
      : zEnd - z;
  const blend = inTunnel
    ? Math.min(smoothstep(0, 14, distFromStart), smoothstep(0, 14, distFromEnd))
    : 0;
  return {
    inTunnel,
    blend,
    zStart,
    zEnd,
    distIntoTunnel: Math.max(0, Math.min(MOUNTAIN_PASS_TUNNEL_LENGTH, distFromStart)),
    distToNearestPortal,
    boreLeft: -MOUNTAIN_PASS_ROAD_HALF_WIDTH - 0.35,
    boreRight: MOUNTAIN_PASS_GUARDRAIL_OFFSET,
    height: MOUNTAIN_PASS_TUNNEL_HEIGHT,
  };
}

/**
 * Returns interior vaulted ceiling clearance height (world Y) if (x, z) lies inside a tunnel bore, else null.
 */
export function mountainPassTunnelCeilingAt(x: number, z: number): number | null {
  const tun = mountainPassTunnelAt(z);
  if (!tun.inTunnel) return null;
  const cs = mountainPassCrossSection(x, z);
  if (cs.perpDist < tun.boreLeft - 0.5 || cs.perpDist > tun.boreRight + 0.5) return null;
  const midPerp = (tun.boreLeft + tun.boreRight) * 0.5;
  const halfSpan = (tun.boreRight - tun.boreLeft) * 0.5;
  const u = clamp01(Math.abs(cs.perpDist - midPerp) / Math.max(1, halfSpan));
  const archY = Math.sqrt(Math.max(0.05, 1 - u * u * 0.78));
  return cs.roadY + 2.55 + archY * (tun.height - 2.55);
}

/** Subtle realistic highway banking roll (radians) curving inward on bends. */
export function mountainPassBankAt(z: number): number {
  const c =
    (mountainPassCenterX(z - 4) - 2 * mountainPassCenterX(z) + mountainPassCenterX(z + 4)) /
    16;
  return THREE.MathUtils.clamp(-c * 4.5, -0.072, 0.072);
}

export interface MountainPassCrossSection {
  centerX: number;
  slopeX: number;
  sec: number;
  roadY: number;
  bank: number;
  /** Signed perpendicular offset from centerline (- = inner left mountain, + = outer right lake) */
  perpDist: number;
  /** Outward horizontal unit normal pointing toward the lake (+perp side) */
  outNx: number;
  outNz: number;
}

export function mountainPassCrossSection(x: number, z: number): MountainPassCrossSection {
  const centerX = mountainPassCenterX(z);
  const slopeX = mountainPassSlopeX(z);
  const sec = Math.hypot(slopeX, 1);
  const roadY = mountainPassRoadY(z);
  const bank = mountainPassBankAt(z);
  const perpDist = (x - centerX) / sec;
  return {
    centerX,
    slopeX,
    sec,
    roadY,
    bank,
    perpDist,
    outNx: 1 / sec,
    outNz: -slopeX / sec,
  };
}

/**
 * Computes exact ground elevation (m) at world (x, z):
 * - Smooth banked two-lane paved road across |perpDist| <= 7.0m
 * - Gravel/mossy driveable shoulder berm on inner edge (-7.0 .. -12.0m)
 * - Towering Perlin-noise alpine mountain ridges rising left of road (perpDist < -12m)
 * - Retaining stone embankment plunging cleanly beneath lake surface (y = 0) right of guardrail
 */
export function mountainPassGroundHeight(x: number, z: number): number {
  const cs = mountainPassCrossSection(x, z);
  const { roadY, bank, perpDist } = cs;
  const hw = MOUNTAIN_PASS_ROAD_HALF_WIDTH;

  // Paved two-lane roadway
  if (Math.abs(perpDist) <= hw) {
    return roadY + perpDist * bank;
  }

  // Outer coastal edge (right side -> guardrail shoulder + retaining riprap embankment into lake)
  if (perpDist > hw) {
    const outDist = perpDist - hw;
    const edgeY = roadY + hw * bank;
    if (outDist <= 0.75) {
      // Concrete curb & metallic guardrail apron
      return edgeY + smoothstep(0.0, 0.3, outDist) * 0.14;
    }
    if (outDist <= 1.45) {
      return edgeY + 0.14;
    }
    // Steep coastal embankment dropping cleanly below valley water surface
    const waterY = mountainPassWaterYAt(z);
    const dropT = smoothstep(1.45, 17.5, outDist);
    const shoreNoise =
      perlin2D(x * 0.045, z * 0.045, 521) * 1.15 +
      perlin2D(x * 0.12, z * 0.12, 617) * 0.38;
    const lakeBedY = waterY - 4.4 + shoreNoise * 0.75;
    return lerp(edgeY + 0.14, lakeBedY, dropT) + (1 - Math.abs(dropT * 2 - 1)) * shoreNoise * 0.55;
  }

  // Inner mountain side (left side -> gentle grassy berm -> Perlin mountain ridges)
  const inDist = -perpDist - hw;
  const innerEdgeY = roadY - hw * bank;
  if (inDist <= 0.48) {
    return innerEdgeY + smoothstep(0.0, 0.25, inDist) * 0.12;
  }

  // Gentle off-road shoulder berm (0.48m .. 5.2m)
  const shoulderBump = perlin2D(x * 0.055, z * 0.055, 701) * 0.22;
  if (inDist <= 5.2) {
    const sT = smoothstep(0.48, 5.2, inDist);
    return innerEdgeY + 0.12 + sT * 1.15 + sT * shoulderBump;
  }

  // Terraced alpine foothill bench transitioning organically into towering 120m-260m Perlin crags & mountain massif
  const dSlope = inDist - 5.2;
  const benchGain = smoothstep(0, 56, dSlope) * 26.0;
  const rollingFoothills =
    (perlinFbm2D(x * 0.015, z * 0.015, 3, 733) * 0.5 + 0.5) * smoothstep(0, 38, dSlope) * 24.0;

  const ridgeMask = smoothstep(14, 165, dSlope);
  const ridged = ridgedPerlin2D(x * 0.0058, z * 0.0058, 4, 881);
  const cragDetail = perlinFbm2D(x * 0.018, z * 0.018, 3, 919);
  const valleyCarve = 0.78 + 0.22 * perlin2D(z * 0.0042, x * 0.0038, 977);
  // High back-wall ridge ensures towering peaks block behind-mountain void even when camera orbits high
  const backWallLift = smoothstep(155, 420, dSlope) * 92.0;
  const highPeaks =
    ridgeMask * valleyCarve * (114.0 + ridged * 128.0 + cragDetail * 28.0) + backWallLift;

  return innerEdgeY + 1.27 + shoulderBump + benchGain + rollingFoothills + highPeaks;
}

export function mountainPassNormalAt(
  x: number,
  z: number,
  eps = 0.6
): { nx: number; ny: number; nz: number } {
  const hL = mountainPassGroundHeight(x - eps, z);
  const hR = mountainPassGroundHeight(x + eps, z);
  const hD = mountainPassGroundHeight(x, z - eps);
  const hU = mountainPassGroundHeight(x, z + eps);
  const dx = (hR - hL) / (2 * eps);
  const dz = (hU - hD) / (2 * eps);
  const len = Math.hypot(-dx, 1, -dz) || 1;
  return {
    nx: -dx / len,
    ny: 1 / len,
    nz: -dz / len,
  };
}

export function mountainPassSlopeAt(x: number, z: number): number {
  const n = mountainPassNormalAt(x, z, 0.75);
  return Math.sqrt(Math.max(0, 1 - n.ny * n.ny));
}

export interface MountainPassCollisionResult {
  hit: boolean;
  hitKind: 'none' | 'guardrail' | 'cliff' | 'tunnel-wall';
  x: number;
  z: number;
  nx: number;
  nz: number;
}

/**
 * Resolves smooth outward-normal collisions in Mountain Pass:
 * 1) Outer metallic guardrail (or tunnel right wall) at +7.7m keeps every vehicle safely on the highway.
 * 2) Inside rock-cut tunnels, solid inner wall at -7.0m keeps vehicles cleanly inside the tunnel bore.
 * 3) Steep inner mountain cliff walls (>0.74 slope or rapid rock rise) smoothly deflect outward onto the shoulder.
 */
export function resolveMountainPassCollisions(
  x: number,
  z: number,
  prevX: number,
  prevZ: number,
  vehicleRadius = 1.05
): MountainPassCollisionResult {
  const cs = mountainPassCrossSection(x, z);
  const tun = mountainPassTunnelAt(z);
  let outX = x;
  let outZ = z;
  let hit = false;
  let hitKind: MountainPassCollisionResult['hitKind'] = 'none';
  let hitNx = 0;
  let hitNz = 0;

  // Tightened lateral boundary: roadHalfWidth - vehicleHalfWidth - 0.35
  // keeps wheels and bumper cleanly inside the guardrail face and tunnel walls with zero phasing
  const clampedHalfW = Math.max(0.45, Math.min(2.6, vehicleRadius));
  const lateralLimit = Math.max(
    3.0,
    Math.min(MOUNTAIN_PASS_GUARDRAIL_OFFSET - 0.45, MOUNTAIN_PASS_ROAD_HALF_WIDTH - clampedHalfW - 0.35)
  );

  // 1. Metallic W-beam guardrail / outer tunnel concrete wall (+perp)
  const guardrailLimit = lateralLimit;
  if (cs.perpDist > guardrailLimit) {
    const pen = cs.perpDist - guardrailLimit;
    outX -= cs.outNx * pen;
    outZ -= cs.outNz * pen;
    hit = true;
    hitKind = tun.inTunnel ? 'tunnel-wall' : 'guardrail';
    hitNx = -cs.outNx;
    hitNz = -cs.outNz;
    return { hit, hitKind, x: outX, z: outZ, nx: hitNx, nz: hitNz };
  }

  // 2. Tunnel inner concrete/shotcrete wall (-perp)
  if (tun.inTunnel) {
    const innerTunnelLimit = -lateralLimit;
    if (cs.perpDist < innerTunnelLimit) {
      const pen = innerTunnelLimit - cs.perpDist;
      outX += cs.outNx * pen;
      outZ += cs.outNz * pen;
      hit = true;
      hitKind = 'tunnel-wall';
      hitNx = cs.outNx;
      hitNz = cs.outNz;
      return { hit, hitKind, x: outX, z: outZ, nx: hitNx, nz: hitNz };
    }
  }

  // 3. Inner steep alpine cliff rock walls (beyond the driveable gravel/grass shoulder)
  const shoulderEdge = -(MOUNTAIN_PASS_ROAD_HALF_WIDTH + 3.6);
  if (cs.perpDist < shoulderEdge) {
    const slope = mountainPassSlopeAt(outX, outZ);
    const groundY = mountainPassGroundHeight(outX, outZ);
    if (slope > MOUNTAIN_PASS_MAX_CLIMBABLE_SLOPE || groundY > cs.roadY + 3.1) {
      const rockNorm = mountainPassNormalAt(outX, outZ, 0.9);
      const hLen = Math.hypot(rockNorm.nx, rockNorm.nz);
      let pushX = hLen > 0.1 ? rockNorm.nx / hLen : cs.outNx;
      let pushZ = hLen > 0.1 ? rockNorm.nz / hLen : cs.outNz;
      // Ensure push vector always guides away from cliff back toward the roadway
      if (pushX * cs.outNx + pushZ * cs.outNz < 0.25) {
        pushX = cs.outNx;
        pushZ = cs.outNz;
      }
      const prevCs = mountainPassCrossSection(prevX, prevZ);
      const targetPerp = Math.max(shoulderEdge, prevCs.perpDist);
      const pen = Math.max(0.25, Math.min(2.6, targetPerp - cs.perpDist));
      outX += pushX * pen;
      outZ += pushZ * pen;
      hit = true;
      hitKind = 'cliff';
      hitNx = pushX;
      hitNz = pushZ;
    }
  }

  return { hit, hitKind, x: outX, z: outZ, nx: hitNx, nz: hitNz };
}

// ============================================================================
// Deterministic 2D Poisson-Disk Sampling (Zero-Overlap Vegetation Placement)
// ============================================================================

export interface PoissonPoint2D {
  x: number;
  y: number;
  rng: number;
}

/**
 * Deterministic Bridson 2D Poisson-Disk Sampler over rectangle [0, width] x [0, height].
 * Guarantees every pair of returned points sits at distance >= minDist.
 */
export function poissonDiskSample2D(
  seed: number,
  width: number,
  height: number,
  minDist: number,
  maxSamples = 96,
  kAttempts = 16
): PoissonPoint2D[] {
  if (width <= 0 || height <= 0 || minDist <= 0 || maxSamples <= 0) return [];
  let s = (seed | 0) ^ 0x9e3779b9;
  const rand = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const cellSize = minDist / Math.SQRT2;
  const cols = Math.max(1, Math.ceil(width / cellSize));
  const rows = Math.max(1, Math.ceil(height / cellSize));
  const grid = new Int32Array(cols * rows).fill(-1);
  const points: PoissonPoint2D[] = [];
  const active: number[] = [];

  const first: PoissonPoint2D = {
    x: rand() * width,
    y: rand() * height,
    rng: rand(),
  };
  points.push(first);
  active.push(0);
  const fc = Math.min(cols - 1, Math.floor(first.x / cellSize));
  const fr = Math.min(rows - 1, Math.floor(first.y / cellSize));
  grid[fr * cols + fc] = 0;

  const minDistSq = minDist * minDist;

  while (active.length > 0 && points.length < maxSamples) {
    const activeIdx = Math.floor(rand() * active.length);
    const pt = points[active[activeIdx]];
    let found = false;

    for (let attempt = 0; attempt < kAttempts; attempt++) {
      const angle = rand() * Math.PI * 2;
      const radius = minDist * (1 + rand());
      const nx = pt.x + Math.cos(angle) * radius;
      const ny = pt.y + Math.sin(angle) * radius;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;

      const gx = Math.floor(nx / cellSize);
      const gy = Math.floor(ny / cellSize);
      let ok = true;
      for (let oy = -2; oy <= 2 && ok; oy++) {
        const cy = gy + oy;
        if (cy < 0 || cy >= rows) continue;
        for (let ox = -2; ox <= 2; ox++) {
          const cx = gx + ox;
          if (cx < 0 || cx >= cols) continue;
          const neighborIdx = grid[cy * cols + cx];
          if (neighborIdx !== -1) {
            const np = points[neighborIdx];
            const dx = nx - np.x;
            const dy = ny - np.y;
            if (dx * dx + dy * dy < minDistSq) {
              ok = false;
              break;
            }
          }
        }
      }

      if (ok) {
        const idx = points.length;
        points.push({ x: nx, y: ny, rng: rand() });
        active.push(idx);
        grid[gy * cols + gx] = idx;
        found = true;
        break;
      }
    }

    if (!found) {
      active[activeIdx] = active[active.length - 1];
      active.pop();
    }
  }

  return points;
}

// ============================================================================
// Procedural Alpine Pine, Grass Cluster & Highway PBR Asset Builders
// ============================================================================

// Alpine 3D tree and grass tuft geometries are pre-baked via AssetRegistry.warmup().

function buildCrossedSpriteGeo(width: number, height: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const c45 = Math.SQRT1_2;
  const positions = new Float32Array([
    -hw, -0.04, 0, hw, -0.04, 0, hw, height, 0, -hw, height, 0,
    -hw * c45, -0.04, -hw * c45, hw * c45, -0.04, hw * c45, hw * c45, height, hw * c45, -hw * c45, height, -hw * c45,
    -hw * c45, -0.04, hw * c45, hw * c45, -0.04, -hw * c45, hw * c45, height, -hw * c45, -hw * c45, height, hw * c45,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  const indices = [
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
    8, 9, 10, 8, 10, 11,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function build2dGrassSpriteTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  for (let i = 0; i < 18; i++) {
    const t = i / 17;
    const baseX = lerp(24, size - 24, t) + (hashGrid(i, 3, 41) - 0.5) * 6;
    const tipX = baseX + (t - 0.5) * 44 + (hashGrid(i, 7, 41) - 0.5) * 14;
    const tipY = 18 + hashGrid(i, 11, 41) * 42;
    const grad = ctx.createLinearGradient(baseX, size, tipX, tipY);
    grad.addColorStop(0, '#445c2a');
    grad.addColorStop(0.55, '#6e943a');
    grad.addColorStop(1, '#9fc258');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 4.5 + hashGrid(i, 13, 41) * 3.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(baseX, size - 2);
    ctx.quadraticCurveTo((baseX + tipX) * 0.5, (size + tipY) * 0.45, tipX, tipY);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface MountainPbrTextureSet2048 {
  grassMap: THREE.DataTexture;
  grassNormal: THREE.DataTexture;
  grassRoughness: THREE.DataTexture;
  rockMap: THREE.DataTexture;
  rockNormal: THREE.DataTexture;
  rockRoughness: THREE.DataTexture;
}

/**
 * Generates seamless 2048x2048 procedural PBR maps (albedo, tangent-space normalMap, roughnessMap)
 * for deep alpine meadow grass and dark weathered granite/slate cliff rock using toroidal periodic octaves.
 */
function buildMountainPbrTextures2048(anisotropy = 8, texSize = 2048): MountainPbrTextureSet2048 {
  const S = Math.max(256, Math.min(2048, Math.floor(texSize)));
  const mask = S - 1;
  const total = S * S;
  const aniso = Math.max(1, anisotropy);

  // Build fast toroidal periodic lattice grid helper (size N always divides S)
  const makeGrid = (n: number, seed: number): Float32Array => {
    const g = new Float32Array(n * n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        g[y * n + x] = hashGrid(x, y, seed);
      }
    }
    return g;
  };

  const sampleGrid = (g: Float32Array, n: number, px: number, py: number): number => {
    const scale = n / S;
    const fx = px * scale;
    const fy = py * scale;
    const ix0 = Math.floor(fx) & (n - 1);
    const iy0 = Math.floor(fy) & (n - 1);
    const ix1 = (ix0 + 1) & (n - 1);
    const iy1 = (iy0 + 1) & (n - 1);
    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = g[iy0 * n + ix0];
    const b = g[iy0 * n + ix1];
    const c = g[iy1 * n + ix0];
    const d = g[iy1 * n + ix1];
    return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
  };

  const g16 = makeGrid(16, 101);
  const g32 = makeGrid(32, 203);
  const g64 = makeGrid(64, 307);
  const g128 = makeGrid(128, 409);
  const g256 = makeGrid(256, 521);
  const g512 = makeGrid(512, 631);

  const grassHeight = new Float32Array(total);
  const rockHeight = new Float32Array(total);

  const grassAlbData = new Uint8Array(total * 4);
  const grassRoughData = new Uint8Array(total * 4);
  const rockAlbData = new Uint8Array(total * 4);
  const rockRoughData = new Uint8Array(total * 4);

  for (let y = 0; y < S; y++) {
    const yOff = y * S;
    for (let x = 0; x < S; x++) {
      const idx = yOff + x;
      const pIdx = idx * 4;

      const n16 = sampleGrid(g16, 16, x, y);
      const n32 = sampleGrid(g32, 32, x, y);
      const n64 = sampleGrid(g64, 64, x, y);
      const n128 = sampleGrid(g128, 128, x, y);
      const n256 = sampleGrid(g256, 256, x, y);
      const n512 = sampleGrid(g512, 512, x, y);

      // Toroidally wrapped ultra-fine 2048px grain
      let hFine = ((x * 374761393 + y * 668265263) ^ 0x5bf03635) | 0;
      hFine = ((hFine ^ (hFine >>> 13)) * 1274126177) | 0;
      const fine = ((hFine ^ (hFine >>> 16)) >>> 0) / 4294967296;

      // Directional grass blade warp for fibrous meadow turf
      const bladeBias = (x * 1 + y * 2) & mask;
      const gBlade = sampleGrid(g512, 512, bladeBias, (y * 3) & mask);
      const gH = n32 * 0.25 + n64 * 0.24 + n128 * 0.21 + n256 * 0.16 + gBlade * 0.09 + fine * 0.05;
      grassHeight[idx] = gH;

      // Deep alpine emerald / forest olive / warm dry-moss patches
      const cloverWarm = Math.max(0, Math.min(1, (n32 - 0.35) * 1.9));
      const gR = Math.round(lerp(24, 66, gH) + cloverWarm * 14);
      const gG = Math.round(lerp(48, 108, gH) + n64 * 12);
      const gB = Math.round(lerp(18, 40, gH));
      grassAlbData[pIdx] = Math.min(255, gR);
      grassAlbData[pIdx + 1] = Math.min(255, gG);
      grassAlbData[pIdx + 2] = Math.min(255, gB);
      grassAlbData[pIdx + 3] = 255;

      const gRough = Math.round(lerp(244, 198, gH)); // ~0.78..0.96 roughness
      grassRoughData[pIdx] = gRough;
      grassRoughData[pIdx + 1] = gRough;
      grassRoughData[pIdx + 2] = gRough;
      grassRoughData[pIdx + 3] = 255;

      // Craggy dark weathered granite & fractured slate cliff rock
      const ridge1 = 1.0 - Math.abs(n32 * 2.0 - 1.0);
      const ridge2 = 1.0 - Math.abs(n64 * 2.0 - 1.0);
      const strata = 1.0 - Math.abs(sampleGrid(g16, 16, x, (y * 3) & mask) * 2.0 - 1.0);
      const rH = ridge1 * ridge1 * 0.34 + ridge2 * 0.24 + n128 * 0.18 + n256 * 0.12 + strata * 0.08 + fine * 0.04;
      rockHeight[idx] = rH;

      // Deep dark granite crevices (#1f2126) -> weathered charcoal slate (#3c3f44) -> subtle iron lichen (#544e46)
      const crevice = smoothstep(0.18, 0.42, ridge1);
      const lichen = Math.max(0, Math.min(1, (n16 - 0.56) * 2.4)) * 0.35;
      const rBaseR = lerp(28, 76, rH) * (0.62 + 0.38 * crevice) + lichen * 18;
      const rBaseG = lerp(30, 74, rH) * (0.62 + 0.38 * crevice) + lichen * 14;
      const rBaseB = lerp(34, 78, rH) * (0.62 + 0.38 * crevice) + lichen * 4;
      rockAlbData[pIdx] = Math.min(255, Math.round(rBaseR));
      rockAlbData[pIdx + 1] = Math.min(255, Math.round(rBaseG));
      rockAlbData[pIdx + 2] = Math.min(255, Math.round(rBaseB));
      rockAlbData[pIdx + 3] = 255;

      const rRough = Math.round(lerp(248, 212, rH)); // crisp weathered rock roughness (~0.83..0.97)
      rockRoughData[pIdx] = rRough;
      rockRoughData[pIdx + 1] = rRough;
      rockRoughData[pIdx + 2] = rRough;
      rockRoughData[pIdx + 3] = 255;
    }
  }

  // Derive wrapped tangent-space normal maps directly from the height buffers
  const buildNormalFromHeight = (hBuf: Float32Array, strength: number): THREE.DataTexture => {
    const nData = new Uint8Array(total * 4);
    for (let y = 0; y < S; y++) {
      const yUp = ((y - 1) & mask) * S;
      const yMid = y * S;
      const yDn = ((y + 1) & mask) * S;
      for (let x = 0; x < S; x++) {
        const xm = (x - 1) & mask;
        const xp = (x + 1) & mask;
        const dx = (hBuf[yMid + xp] - hBuf[yMid + xm]) * strength;
        const dy = (hBuf[yDn + x] - hBuf[yUp + x]) * strength;
        const invLen = 1 / Math.hypot(-dx, -dy, 1);
        const pIdx = (yMid + x) * 4;
        nData[pIdx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
        nData[pIdx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
        nData[pIdx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
        nData[pIdx + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(nData, S, S, THREE.RGBAFormat);
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = aniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };

  const finalizeDataTex = (data: Uint8Array, colorSpace: THREE.ColorSpace): THREE.DataTexture => {
    const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    tex.colorSpace = colorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = aniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    grassMap: finalizeDataTex(grassAlbData, THREE.SRGBColorSpace),
    grassNormal: buildNormalFromHeight(grassHeight, 5.4),
    grassRoughness: finalizeDataTex(grassRoughData, THREE.NoColorSpace),
    rockMap: finalizeDataTex(rockAlbData, THREE.SRGBColorSpace),
    rockNormal: buildNormalFromHeight(rockHeight, 7.6),
    rockRoughness: finalizeDataTex(rockRoughData, THREE.NoColorSpace),
  };
}

function buildHighwayTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const albedo = document.createElement('canvas');
  albedo.width = w;
  albedo.height = h;
  const ctx = albedo.getContext('2d')!;

  const rough = document.createElement('canvas');
  rough.width = w;
  rough.height = h;
  const rCtx = rough.getContext('2d')!;

  // Base slate-asphalt
  ctx.fillStyle = '#2d3138';
  ctx.fillRect(0, 0, w, h);

  // Base asphalt roughness (~0.84)
  rCtx.fillStyle = 'rgb(214,214,214)';
  rCtx.fillRect(0, 0, w, h);

  // Tire-worn lane polish bands
  const drawTireTrack = (cxNorm: number, widthNorm: number) => {
    const cx = cxNorm * w;
    const tw = widthNorm * w;
    const grad = ctx.createLinearGradient(cx - tw, 0, cx + tw, 0);
    grad.addColorStop(0, 'rgba(22,24,28,0)');
    grad.addColorStop(0.5, 'rgba(20,22,26,0.34)');
    grad.addColorStop(1, 'rgba(22,24,28,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - tw, 0, tw * 2, h);

    const rGrad = rCtx.createLinearGradient(cx - tw, 0, cx + tw, 0);
    rGrad.addColorStop(0, 'rgba(130,130,130,0)');
    rGrad.addColorStop(0.5, 'rgba(110,110,110,0.45)');
    rGrad.addColorStop(1, 'rgba(130,130,130,0)');
    rCtx.fillStyle = rGrad;
    rCtx.fillRect(cx - tw, 0, tw * 2, h);
  };
  drawTireTrack(0.24, 0.08);
  drawTireTrack(0.40, 0.08);
  drawTireTrack(0.60, 0.08);
  drawTireTrack(0.76, 0.08);

  // Fine mineral aggregate & subtle damp reflection patches
  for (let i = 0; i < 4200; i++) {
    const rx = hashGrid(i, 1, 71) * w;
    const ry = hashGrid(i, 2, 71) * h;
    const lum = Math.floor(34 + hashGrid(i, 3, 71) * 32);
    ctx.fillStyle = `rgb(${lum},${lum + 2},${lum + 5})`;
    ctx.fillRect(rx, ry, 2, 2);
  }
  for (let p = 0; p < 16; p++) {
    const px = (0.14 + hashGrid(p, 5, 91) * 0.72) * w;
    const py = hashGrid(p, 6, 91) * h;
    const rx = 18 + hashGrid(p, 7, 91) * 28;
    const ry = 28 + hashGrid(p, 8, 91) * 48;
    const dampGrad = rCtx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
    dampGrad.addColorStop(0, 'rgba(34,34,34,0.88)');
    dampGrad.addColorStop(1, 'rgba(140,140,140,0)');
    rCtx.fillStyle = dampGrad;
    rCtx.beginPath();
    rCtx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    rCtx.fill();

    ctx.fillStyle = 'rgba(14,17,22,0.22)';
    ctx.beginPath();
    ctx.ellipse(px, py, rx * 0.85, ry * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Matte weathered outer road edge fog lines (drawn AFTER damp patches so puddles never cause white glare)
  const leftLineX = Math.round(w * 0.048);
  const rightLineX = Math.round(w * 0.952) - 8;
  ctx.fillStyle = '#aeb6be';
  ctx.fillRect(leftLineX, 0, 8, h);
  ctx.fillRect(rightLineX, 0, 8, h);

  // Subtle weathered aggregate speckles on the painted edge lines for crisp matte road paint
  for (let i = 0; i < 420; i++) {
    const sy = hashGrid(i, 9, 131) * h;
    const lum = Math.floor(132 + hashGrid(i, 11, 131) * 42);
    ctx.fillStyle = `rgba(${lum},${lum + 2},${lum + 4},0.48)`;
    ctx.fillRect(leftLineX + hashGrid(i, 13, 131) * 7, sy, 2, 2);
    ctx.fillRect(rightLineX + hashGrid(i, 17, 131) * 7, sy, 2, 2);
  }

  // Dashed amber-yellow centerline stripes (tiled seamlessly along V)
  ctx.fillStyle = '#dda40d';
  const dashCount = 4;
  const stepH = h / dashCount;
  for (let d = 0; d < dashCount; d++) {
    ctx.fillRect(Math.round(w * 0.491), Math.round(d * stepH + stepH * 0.16), 9, Math.round(stepH * 0.54));
  }

  // Enforce high matte roughness (~0.97) on outer edge stripes & center dashes so sun never creates bloom glare
  rCtx.fillStyle = 'rgb(248,248,248)';
  rCtx.fillRect(leftLineX - 2, 0, 12, h);
  rCtx.fillRect(rightLineX - 2, 0, 12, h);
  for (let d = 0; d < dashCount; d++) {
    rCtx.fillRect(Math.round(w * 0.489), Math.round(d * stepH + stepH * 0.16), 13, Math.round(stepH * 0.54));
  }

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.max(1, anisotropy);
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(rough);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = Math.max(1, anisotropy);
  roughnessMap.needsUpdate = true;

  return { map, roughnessMap };
}

function buildTunnelLampPoolTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 4, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0.0, 'rgba(255, 162, 58, 0.42)');
  grad.addColorStop(0.35, 'rgba(255, 122, 24, 0.22)');
  grad.addColorStop(0.72, 'rgba(220, 88, 12, 0.06)');
  grad.addColorStop(1.0, 'rgba(180, 60, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// Volumetric Cloud Layer Shader & Streaming 3-LOD MountainPassWorld
// ============================================================================

interface ChunkLodRecord {
  index: number;
  currentLod: MountainPassLodTier;
  root: THREE.Group;
  lodGroups: [THREE.Group, THREE.Group, THREE.Group];
  waterMeshes: THREE.Mesh[];
  foliage3dMeshes: THREE.Object3D[];
  foliage2dMeshes: THREE.Object3D[];
  shadowMeshes: THREE.Object3D[];
  matSwaps: Array<{ mesh: THREE.Mesh; pbr: THREE.Material; fast: THREE.Material }>;
  geometries: THREE.BufferGeometry[];
  bounds: THREE.Box3;
}

const AUTUMN_ALPINE_PALETTE = [
  '#1b4b23', // deep evergreen pine
  '#235a2a', // alpine pine needle green
  '#173d1e', // shaded spruce green
  '#2f6626', // sunlit spruce olive
  '#d99b16', // autumn golden yellow
  '#eab308', // bright larch gold
  '#db5d14', // burnt autumn orange
  '#b53b1b', // autumn rust crimson
] as const;

export class MountainPassWorld {
  public readonly group = new THREE.Group();

  private readonly terrainMat: THREE.MeshStandardMaterial;
  private readonly farShoreLambertMat: THREE.MeshLambertMaterial;
  private readonly roadMat: THREE.MeshStandardMaterial;
  private readonly curbMat: THREE.MeshStandardMaterial;
  private readonly guardrailMetalMat: THREE.MeshStandardMaterial;
  private readonly guardrailPostMat: THREE.MeshStandardMaterial;
  private readonly reflectorMat: THREE.MeshStandardMaterial;
  private readonly lakeWaterMat: THREE.MeshStandardMaterial;
  private readonly pineTrunkMat: THREE.MeshStandardMaterial;
  private readonly pineCanopyMat: THREE.MeshStandardMaterial;
  private readonly shrubMat: THREE.MeshStandardMaterial;
  private readonly grassMat: THREE.MeshStandardMaterial;
  private readonly grass2dMat: THREE.MeshStandardMaterial;
  private readonly shrub2dMat: THREE.MeshStandardMaterial;
  private readonly tunnelLinerMat: THREE.MeshStandardMaterial;
  private readonly tunnelPortalMat: THREE.MeshStandardMaterial;
  private readonly tunnelLampHousingMat: THREE.MeshStandardMaterial;
  private readonly tunnelLampBulbMat: THREE.MeshStandardMaterial;
  private readonly tunnelLampPoolMat: THREE.MeshBasicMaterial;
  private readonly lambertTwins: {
    terrainMat: THREE.MeshLambertMaterial;
    roadMat: THREE.MeshLambertMaterial;
    curbMat: THREE.MeshLambertMaterial;
    guardrailMetalMat: THREE.MeshLambertMaterial;
    guardrailPostMat: THREE.MeshLambertMaterial;
    pineTrunkMat: THREE.MeshLambertMaterial;
    pineCanopyMat: THREE.MeshLambertMaterial;
    shrubMat: THREE.MeshLambertMaterial;
    grassMat: THREE.MeshLambertMaterial;
    grass2dMat: THREE.MeshLambertMaterial;
    shrub2dMat: THREE.MeshLambertMaterial;
    tunnelLinerMat: THREE.MeshLambertMaterial;
    tunnelPortalMat: THREE.MeshLambertMaterial;
  };
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly snowMat: THREE.ShaderMaterial;
  private readonly snowGeo: THREE.BufferGeometry;
  private readonly snowPoints: THREE.Points;
  private readonly snowPosAttr: THREE.BufferAttribute;
  private readonly snowHideAttr: THREE.BufferAttribute;
  private readonly snowCount = 1400;
  private bloomEnabled = true;
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly beamGeo: THREE.CylinderGeometry;
  private readonly beamGroup = new THREE.Group();
  private readonly _beamTmpUp = new THREE.Vector3(0, -1, 0);
  private readonly _beamTmpDir = new THREE.Vector3(0, -0.11, -1);
  private readonly _beamTmpRight = new THREE.Vector3(1, 0, 0);
  private readonly _beamTmpQuat = new THREE.Quaternion();

  private readonly roadTextures: { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
  private readonly mountainTextures: MountainPbrTextureSet2048;
  private readonly sprite2dTex: THREE.CanvasTexture;
  private readonly tunnelLampPoolTex: THREE.CanvasTexture;
  private readonly pineTrunkGeo: THREE.BufferGeometry;
  private readonly pineCanopyGeo: THREE.BufferGeometry;
  private readonly coniferCanopyMidGeo: THREE.BufferGeometry;
  private readonly broadleafTrunkGeo: THREE.BufferGeometry;
  private readonly broadleafCanopyGeo: THREE.BufferGeometry;
  private readonly broadleafCanopyMidGeo: THREE.BufferGeometry;
  private readonly farHorizonClusterGeo: THREE.BufferGeometry;
  private readonly lowPolyTrunkGeo: THREE.BufferGeometry;
  private readonly lowPolyCanopyGeo: THREE.BufferGeometry;
  private readonly shrubGeo: THREE.BufferGeometry;
  private readonly grassGeo: THREE.BufferGeometry;
  private readonly grass2dGeo: THREE.BufferGeometry;
  private readonly shrub2dGeo: THREE.BufferGeometry;
  private readonly guardrailPostGeo: THREE.BoxGeometry;
  private readonly tunnelLampHousingGeo: THREE.BoxGeometry;
  private readonly tunnelLampBulbGeo: THREE.BoxGeometry;
  private readonly tunnelLampPoolGeo: THREE.PlaneGeometry;
  private readonly cloudGroup = new THREE.Group();

  private readonly chunks = new Map<number, ChunkLodRecord>();
  private lastCenterChunk = Number.NaN;
  private lastPlayerZ = 0;
  private hasPlayerPos = false;
  private forceLodRefresh = false;
  private foliage3dEnabled = true;
  private mobile60fps = false;
  private foliageCullDistance = Infinity;
  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMatrix = new THREE.Matrix4();

  constructor(textures: ProceduralTextureSet, maxAnisotropy = 4, mobile60fps = false) {
    this.mobile60fps = mobile60fps;
    this.foliageCullDistance = mobile60fps ? 120 : Infinity;
    const roadAniso = mobile60fps ? Math.min(2, maxAnisotropy) : maxAnisotropy;
    const mtnAniso = mobile60fps ? 2 : Math.max(8, maxAnisotropy);
    const mtnTexSize = mobile60fps ? 512 : 2048;
    this.roadTextures = buildHighwayTextures(roadAniso);
    this.mountainTextures = buildMountainPbrTextures2048(mtnAniso, mtnTexSize);
    this.sprite2dTex = build2dGrassSpriteTexture();
    this.tunnelLampPoolTex = buildTunnelLampPoolTexture();
    this.farShoreLambertMat = new THREE.MeshLambertMaterial({ vertexColors: true });

    // Pass both grass and rock PBR maps into applyMountainSplat so base material
    // skips planar UV sampling completely (zero vertical cliff UV stretching)
    this.terrainMat = applyMountainSplat(
      applyFresnelRim(
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          vertexColors: true,
          roughness: 0.90,
          metalness: 0.0,
          envMapIntensity: 0.03,
        }),
        { color: '#6b7d8e', intensity: 0.10, power: 4.2, cliffOnly: true }
      ),
      {
        grassMap: this.mountainTextures.grassMap,
        grassNormalMap: this.mountainTextures.grassNormal,
        grassRoughnessMap: this.mountainTextures.grassRoughness,
        rockMap: this.mountainTextures.rockMap,
        rockNormalMap: this.mountainTextures.rockNormal,
        rockRoughnessMap: this.mountainTextures.rockRoughness,
      }
    );

    this.roadMat = applySnowCover(
      applyMicroDetailPbr(
        new THREE.MeshStandardMaterial({
          map: this.roadTextures.map,
          normalMap: textures.asphaltNormal,
          normalScale: new THREE.Vector2(0.85, 0.85),
          roughnessMap: this.roadTextures.roughnessMap,
          roughness: 0.94,
          metalness: 0.0,
          emissive: '#000000',
          emissiveIntensity: 0.0,
          toneMapped: true,
          envMapIntensity: 0.12,
        }),
        { normalStrength: 0.12, scaleA: 0.35, scaleB: 1.4, grainStrength: 0.04 }
      ),
      'road'
    );

    this.curbMat = applySnowCover(
      new THREE.MeshStandardMaterial({
        color: '#9aa0a6',
        normalMap: textures.sandstoneNormal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.86,
        metalness: 0.04,
        envMapIntensity: 0.05,
      }),
      'curb'
    );

    this.guardrailMetalMat = new THREE.MeshStandardMaterial({
      color: '#aeb7c2',
      roughness: 0.36,
      metalness: 0.78,
      envMapIntensity: 0.55,
      side: THREE.DoubleSide,
    });

    this.guardrailPostMat = new THREE.MeshStandardMaterial({
      color: '#525861',
      roughness: 0.48,
      metalness: 0.68,
      envMapIntensity: 0.35,
    });

    this.reflectorMat = new THREE.MeshStandardMaterial({
      color: '#ffd166',
      emissive: '#f59e0b',
      emissiveIntensity: 2.2,
      roughness: 0.22,
      metalness: 0.25,
    });

    this.lakeWaterMat = applyWaterSurface(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        normalMap: textures.sandNormal,
        normalScale: new THREE.Vector2(0.18, 0.18),
        roughness: 0.08,
        metalness: 0.12,
        transparent: true,
        opacity: 0.86,
        envMapIntensity: 0.65,
      })
    );

    const baked = AssetRegistry.warmup();
    this.pineTrunkGeo = baked.alpineTrees.coniferTrunkGeo;
    this.pineCanopyGeo = baked.alpineTrees.coniferCanopyGeo;
    this.coniferCanopyMidGeo = baked.alpineTrees.coniferCanopyMidGeo;
    this.broadleafTrunkGeo = baked.alpineTrees.broadleafTrunkGeo;
    this.broadleafCanopyGeo = baked.alpineTrees.broadleafCanopyGeo;
    this.broadleafCanopyMidGeo = baked.alpineTrees.broadleafCanopyMidGeo;
    this.farHorizonClusterGeo = baked.farHorizonForestClusterGeo;
    this.lowPolyTrunkGeo = baked.alpineTrees.lowPolyTrunkGeo;
    this.lowPolyCanopyGeo = baked.alpineTrees.lowPolyCanopyGeo;

    this.pineTrunkMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.01,
      envMapIntensity: 0.03,
      flatShading: true,
    });

    this.pineCanopyMat = applySnowCover(
      applyMicroDetailPbr(
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          vertexColors: true,
          roughness: 0.84,
          metalness: 0.02,
          envMapIntensity: 0.04,
          flatShading: true,
        }),
        { windSwayStrength: 0.045, grainStrength: 0.035, normalStrength: 0.0 }
      ),
      'foliage'
    );
    applySubsurfaceScattering(this.pineCanopyMat, {
      color: '#a3b856',
      intensity: 0.36,
      distortion: 0.3,
      power: 3.4,
      scale: 0.95,
      rim: 0.24,
      shadowMask: 0.65,
    });

    this.shrubGeo = baked.shrubOasis3dGeo;
    this.shrubMat = applySnowCover(
      applyMicroDetailPbr(
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          vertexColors: true,
          roughness: 0.82,
          metalness: 0.02,
          envMapIntensity: 0.05,
          flatShading: true,
        }),
        { windSwayStrength: 0.065, grainStrength: 0.04, normalStrength: 0.0 }
      ),
      'foliage'
    );
    applySubsurfaceScattering(this.shrubMat, {
      color: '#88cf5c',
      intensity: 0.45,
      distortion: 0.32,
      power: 3.2,
      scale: 1.1,
      rim: 0.28,
      shadowMask: 0.55,
    });

    this.grassGeo = baked.grassAlpine3dGeo;
    this.grassMat = applySnowCover(
      applyMicroDetailPbr(
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          vertexColors: true,
          roughness: 0.84,
          metalness: 0.01,
          side: THREE.DoubleSide,
          envMapIntensity: 0.03,
        }),
        { windSwayStrength: 0.16, grainStrength: 0.025, normalStrength: 0.0 }
      ),
      'foliage'
    );
    applySubsurfaceScattering(this.grassMat, {
      color: '#9ee878',
      intensity: 0.42,
      distortion: 0.25,
      power: 2.8,
      scale: 0.95,
      rim: 0.22,
      thin: true,
      shadowMask: 0.5,
    });

    this.grass2dGeo = buildCrossedSpriteGeo(1.05, 0.85);
    this.grass2dMat = applySnowCover(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: this.sprite2dTex,
        alphaTest: 0.42,
        roughness: 0.88,
        metalness: 0.0,
        side: THREE.DoubleSide,
        envMapIntensity: 0.02,
      }),
      'foliage'
    );

    this.shrub2dGeo = buildCrossedSpriteGeo(2.2, 1.55);
    this.shrub2dMat = applySnowCover(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: this.sprite2dTex,
        alphaTest: 0.42,
        roughness: 0.88,
        metalness: 0.0,
        side: THREE.DoubleSide,
        envMapIntensity: 0.02,
      }),
      'foliage'
    );

    this.guardrailPostGeo = new THREE.BoxGeometry(0.14, 1.05, 0.14);

    // Zero-FPS-hit tunnel materials (baked sodium-vapor vertex lighting + shared emissive lamp instancing)
    this.tunnelLinerMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      map: this.mountainTextures.rockMap,
      normalMap: this.mountainTextures.rockNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.88,
      metalness: 0.06,
      side: THREE.DoubleSide,
      envMapIntensity: 0.04,
    });
    this.tunnelLinerMat.customProgramCacheKey = () => 'mp_tunnel_liner_emissive_v1';
    this.tunnelLinerMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #ifdef USE_COLOR
          float mpLampWarm = smoothstep( 0.08, 0.58, vColor.r - vColor.b );
          totalEmissiveRadiance += vec3( 0.58, 0.27, 0.055 ) * mpLampWarm;
        #endif`
      );
    };
    this.tunnelPortalMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      map: this.mountainTextures.rockMap,
      normalMap: this.mountainTextures.rockNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.90,
      metalness: 0.04,
      envMapIntensity: 0.05,
    });
    this.tunnelLampHousingMat = new THREE.MeshStandardMaterial({
      color: '#1b2026',
      roughness: 0.52,
      metalness: 0.68,
    });
    this.tunnelLampBulbMat = new THREE.MeshStandardMaterial({
      color: '#ffd280',
      emissive: '#ff8a18',
      emissiveIntensity: 3.6,
      roughness: 0.22,
      metalness: 0.0,
      toneMapped: true,
    });
    this.tunnelLampPoolMat = new THREE.MeshBasicMaterial({
      map: this.tunnelLampPoolTex,
      color: '#ffcf86',
      transparent: true,
      opacity: 0.84,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: true,
    });
    this.tunnelLampPoolMat.userData = { skipVolumetricFog: true };
    this.tunnelLampHousingGeo = new THREE.BoxGeometry(0.96, 0.14, 0.42);
    this.tunnelLampBulbGeo = new THREE.BoxGeometry(0.78, 0.045, 0.22);
    this.tunnelLampPoolGeo = new THREE.PlaneGeometry(13.5, 19.0);
    this.tunnelLampPoolGeo.rotateX(-Math.PI / 2);

    this.lambertTwins = {
      terrainMat: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
      roadMat: new THREE.MeshLambertMaterial({ map: this.roadTextures.map }),
      curbMat: new THREE.MeshLambertMaterial({ color: '#9aa0a6' }),
      guardrailMetalMat: new THREE.MeshLambertMaterial({ color: '#aeb7c2', side: THREE.DoubleSide }),
      guardrailPostMat: new THREE.MeshLambertMaterial({ color: '#525861' }),
      pineTrunkMat: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
      pineCanopyMat: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
      shrubMat: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }),
      grassMat: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true, side: THREE.DoubleSide }),
      grass2dMat: new THREE.MeshLambertMaterial({ color: '#ffffff', map: this.sprite2dTex, alphaTest: 0.42, side: THREE.DoubleSide }),
      shrub2dMat: new THREE.MeshLambertMaterial({ color: '#ffffff', map: this.sprite2dTex, alphaTest: 0.42, side: THREE.DoubleSide }),
      tunnelLinerMat: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true, map: this.mountainTextures.rockMap, side: THREE.DoubleSide }),
      tunnelPortalMat: new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true, map: this.mountainTextures.rockMap }),
    };

    // Volumetric multi-layer drifting mountain cloud deck
    this.cloudMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uNight: { value: 0 },
        uSnowBlend: { value: 0 },
        uPlayerPos: { value: new THREE.Vector3() },
      },
      vertexShader: `
        varying vec2 vCloudUv;
        varying vec3 vCloudWorld;
        void main() {
          vCloudUv = uv;
          vec4 wp = modelMatrix * vec4( position, 1.0 );
          vCloudWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uNight;
        uniform float uSnowBlend;
        uniform vec3 uPlayerPos;
        varying vec2 vCloudUv;
        varying vec3 vCloudWorld;

        float clHash( vec2 p ) {
          return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453123 );
        }
        float clNoise( vec2 p ) {
          vec2 i = floor( p );
          vec2 f = fract( p );
          f = f * f * ( 3.0 - 2.0 * f );
          return mix(
            mix( clHash( i ), clHash( i + vec2( 1.0, 0.0 ) ), f.x ),
            mix( clHash( i + vec2( 0.0, 1.0 ) ), clHash( i + vec2( 1.0, 1.0 ) ), f.x ),
            f.y
          );
        }
        float clFbm( vec2 p ) {
          float v = 0.0;
          float a = 0.52;
          mat2 r = mat2( 0.80, -0.60, 0.60, 0.80 );
          for ( int i = 0; i < 4; i++ ) {
            v += a * clNoise( p );
            p = r * p * 2.03;
            a *= 0.5;
          }
          return v;
        }
        void main() {
          vec2 wp = vCloudWorld.xz * 0.0055 + vec2( uTime * 0.012, -uTime * 0.007 );
          float n1 = clFbm( wp );
          float n2 = clFbm( wp * 2.3 - vec2( uTime * 0.008, n1 * 0.6 ) );
          float billow = n1 * 0.68 + n2 * 0.32;
          float mask = smoothstep( mix( 0.44, 0.24, uSnowBlend ), mix( 0.78, 0.68, uSnowBlend ), billow );
          float distFade = 1.0 - smoothstep( 260.0, 760.0, length( vCloudWorld.xz - uPlayerPos.xz ) );
          float edgeFade = smoothstep( 0.0, 0.14, vCloudUv.x ) * smoothstep( 1.0, 0.86, vCloudUv.x )
                         * smoothstep( 0.0, 0.14, vCloudUv.y ) * smoothstep( 1.0, 0.86, vCloudUv.y );
          float alpha = mask * distFade * edgeFade * mix( 0.72, 0.36, uNight );
          if ( alpha < 0.01 ) discard;

          vec3 dayShadow = mix( vec3( 0.68, 0.77, 0.88 ), vec3( 0.58, 0.72, 0.86 ), uSnowBlend );
          vec3 dayBright = mix( vec3( 1.0, 0.99, 0.97 ), vec3( 0.82, 0.91, 0.99 ), uSnowBlend );
          vec3 nightShadow = mix( vec3( 0.04, 0.06, 0.12 ), vec3( 0.04, 0.08, 0.14 ), uSnowBlend );
          vec3 nightBright = mix( vec3( 0.15, 0.21, 0.34 ), vec3( 0.11, 0.18, 0.29 ), uSnowBlend );
          float crest = smoothstep( 0.46, 0.82, n2 * 0.6 + n1 * 0.4 );
          vec3 col = mix( mix( dayShadow, dayBright, crest ), mix( nightShadow, nightBright, crest ), uNight );
          gl_FragColor = vec4( col, alpha );
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.cloudMat.userData = { skipVolumetricFog: true };

    const cloudLayers = [
      { y: 122, w: 1450, h: 1450 },
      { y: 158, w: 1520, h: 1520 },
    ];
    for (const layer of cloudLayers) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(layer.w, layer.h), this.cloudMat);
      plane.rotation.x = -Math.PI / 2;
      plane.position.y = layer.y;
      plane.renderOrder = 4;
      plane.frustumCulled = false;
      this.cloudGroup.add(plane);
    }
    this.group.add(this.cloudGroup);

    // Wind-driven 3D Alpine Blizzard falling snow particles (bright in Day, lit inside headlight god-rays in Night)
    this.snowGeo = new THREE.BufferGeometry();
    const snowPositions = new Float32Array(this.snowCount * 3);
    const snowSizes = new Float32Array(this.snowCount);
    const snowSeeds = new Float32Array(this.snowCount);
    const snowHidden = new Float32Array(this.snowCount);
    for (let i = 0; i < this.snowCount; i++) {
      snowPositions[i * 3] = (Math.random() - 0.5) * 68;
      snowPositions[i * 3 + 1] = Math.random() * 28 - 4;
      snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 76;
      snowSizes[i] = 1.6 + Math.random() * 3.1;
      snowSeeds[i] = Math.random();
      snowHidden[i] = 0;
    }
    this.snowPosAttr = new THREE.BufferAttribute(snowPositions, 3);
    this.snowHideAttr = new THREE.BufferAttribute(snowHidden, 1);
    this.snowGeo.setAttribute('position', this.snowPosAttr);
    this.snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
    this.snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(snowSeeds, 1));
    this.snowGeo.setAttribute('aInTunnel', this.snowHideAttr);

    this.snowMat = new THREE.ShaderMaterial({
      uniforms: {
        uSnowBlend: { value: 0 },
        uNight: { value: 0 },
        uTime: { value: 0 },
        uHeadlightPos: { value: new THREE.Vector3() },
        uHeadlightDir: { value: new THREE.Vector3(0, -0.11, -1) },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aSeed;
        attribute float aInTunnel;
        uniform float uTime;
        uniform vec3 uHeadlightPos;
        uniform vec3 uHeadlightDir;
        varying float vBeamLit;
        varying float vSeed;
        varying float vDistFade;
        void main() {
          if ( aInTunnel > 0.5 ) {
            vBeamLit = 0.0;
            vSeed = aSeed;
            vDistFade = 0.0;
            gl_PointSize = 0.0;
            gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
            return;
          }
          vSeed = aSeed;
          vec4 wp = modelMatrix * vec4( position, 1.0 );
          vec4 mv = viewMatrix * wp;
          float dist = -mv.z;
          vDistFade = smoothstep( 1.2, 4.5, dist ) * ( 1.0 - smoothstep( 30.0, 56.0, dist ) );
          vec3 toFlake = wp.xyz - uHeadlightPos;
          float hDist = length( toFlake );
          float hCos = dot( toFlake / max( hDist, 0.001 ), normalize( uHeadlightDir ) );
          float hCone = smoothstep( 0.78, 0.96, hCos );
          float hRange = ( 1.0 - smoothstep( 10.0, 62.0, hDist ) ) * smoothstep( 0.4, 3.0, hDist );
          vBeamLit = hCone * hRange;
          float shimmer = 0.82 + 0.18 * sin( uTime * 5.2 + aSeed * 31.4 );
          gl_PointSize = clamp( aSize * shimmer * ( 28.0 / max( dist, 2.0 ) ), 1.4, 14.0 );
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uSnowBlend;
        uniform float uNight;
        varying float vBeamLit;
        varying float vSeed;
        varying float vDistFade;
        void main() {
          vec2 c = gl_PointCoord - vec2( 0.5 );
          float d = length( c ) * 2.0;
          if ( d > 1.0 ) discard;
          float soft = pow( 1.0 - d, 1.65 );
          vec3 dayCol = mix( vec3( 0.88, 0.94, 1.0 ), vec3( 0.98, 0.99, 1.0 ), vSeed );
          vec3 nightAmbient = vec3( 0.12, 0.20, 0.34 ) * 0.28;
          vec3 nightBeam = vec3( 1.15, 1.18, 1.24 ) * ( 0.85 + 0.75 * vSeed );
          vec3 nightCol = mix( nightAmbient, nightBeam, vBeamLit );
          vec3 col = mix( dayCol, nightCol, uNight );
          float alpha = soft * vDistFade * uSnowBlend * mix( 0.82, mix( 0.24, 0.96, vBeamLit ), uNight );
          if ( alpha < 0.01 ) discard;
          gl_FragColor = vec4( col, alpha );
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      fog: false,
    });
    this.snowMat.userData = { skipVolumetricFog: true };
    this.snowPoints = new THREE.Points(this.snowGeo, this.snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.renderOrder = 8;
    this.snowPoints.visible = false;
    this.group.add(this.snowPoints);

    // Subtle twin volumetric headlight god-ray cones illuminating Night Blizzard snowfall
    this.beamGeo = new THREE.CylinderGeometry(0.18, 4.6, 38, 16, 1, true);
    this.beamGeo.translate(0, -19, 0);
    this.beamMat = new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4( position, 1.0 );
          vViewPos = -mv.xyz;
          vNormalV = normalize( normalMatrix * normal );
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vec3 vDir = normalize( vViewPos );
          float edge = pow( abs( dot( normalize( vNormalV ), vDir ) ), 1.75 );
          float along = smoothstep( 0.0, 0.82, vUv.y ) * ( 1.0 - smoothstep( 0.9, 1.0, vUv.y ) );
          float alpha = edge * along * uOpacity;
          if ( alpha < 0.004 ) discard;
          vec3 beamCol = mix( vec3( 0.56, 0.72, 0.96 ), vec3( 0.98, 0.95, 0.86 ), smoothstep( 0.35, 0.98, vUv.y ) );
          gl_FragColor = vec4( beamCol * alpha, alpha );
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.beamMat.userData = { skipVolumetricFog: true };
    const leftBeam = new THREE.Mesh(this.beamGeo, this.beamMat);
    leftBeam.position.set(-0.62, 0, 0);
    const rightBeam = new THREE.Mesh(this.beamGeo, this.beamMat);
    rightBeam.position.set(0.62, 0, 0);
    leftBeam.renderOrder = 7;
    rightBeam.renderOrder = 7;
    leftBeam.frustumCulled = false;
    rightBeam.frustumCulled = false;
    this.beamGroup.add(leftBeam, rightBeam);
    this.beamGroup.visible = false;
    this.group.add(this.beamGroup);
    this.group.matrixAutoUpdate = false;
    this.group.updateMatrix();
  }

  public getAllMaterials(): THREE.Material[] {
    return [
      this.terrainMat,
      this.farShoreLambertMat,
      this.roadMat,
      this.curbMat,
      this.guardrailMetalMat,
      this.guardrailPostMat,
      this.reflectorMat,
      this.lakeWaterMat,
      this.pineTrunkMat,
      this.pineCanopyMat,
      this.shrubMat,
      this.grassMat,
      this.grass2dMat,
      this.shrub2dMat,
      this.tunnelLinerMat,
      this.tunnelPortalMat,
      this.tunnelLampHousingMat,
      this.tunnelLampBulbMat,
      this.tunnelLampPoolMat,
    ];
  }

  public setMobile60FpsMode(enabled: boolean, maxAnisotropy = 8): void {
    this.mobile60fps = enabled;
    this.foliageCullDistance = enabled ? 120 : Infinity;
    const roadAniso = enabled ? Math.min(2, maxAnisotropy) : Math.max(1, maxAnisotropy);
    const mtnAniso = enabled ? 2 : Math.max(8, maxAnisotropy);

    this.roadTextures.map.anisotropy = roadAniso;
    this.roadTextures.roughnessMap.anisotropy = roadAniso;
    this.roadTextures.map.needsUpdate = true;
    this.roadTextures.roughnessMap.needsUpdate = true;

    const mtnMaps = [
      this.mountainTextures.grassMap,
      this.mountainTextures.grassNormal,
      this.mountainTextures.grassRoughness,
      this.mountainTextures.rockMap,
      this.mountainTextures.rockNormal,
      this.mountainTextures.rockRoughness,
    ];
    for (let i = 0; i < mtnMaps.length; i++) {
      mtnMaps[i].anisotropy = mtnAniso;
      mtnMaps[i].generateMipmaps = true;
      mtnMaps[i].needsUpdate = true;
    }

    for (const rec of this.chunks.values()) {
      for (const sm of rec.shadowMeshes) {
        sm.castShadow = !enabled;
      }
      for (const swap of rec.matSwaps) {
        swap.mesh.material = enabled ? swap.fast : swap.pbr;
      }
    }

    this.forceLodRefresh = true;
    if (this.hasPlayerPos) {
      this.syncChunksAndLod(this.lastPlayerZ);
    } else {
      for (const rec of this.chunks.values()) {
        this.applyChunkFoliageVisibility(rec, 0);
      }
    }
  }

  private resolveTargetChunkLod(chunkIdx: number, centerChunk: number): MountainPassLodTier {
    if (this.mobile60fps) {
      const dist = Math.abs(chunkIdx - centerChunk);
      if (dist <= 0) return 0;
      if (dist <= 3) return 1;
      return 2;
    }
    return resolveMountainPassChunkLod(chunkIdx - centerChunk);
  }

  private applyChunkFoliageVisibility(rec: ChunkLodRecord, playerZ: number): void {
    const chunkMidZ = -(rec.index + 0.5) * MOUNTAIN_PASS_CHUNK_LEN;
    const inRange =
      !this.mobile60fps ||
      Math.abs(chunkMidZ - playerZ) <= this.foliageCullDistance + MOUNTAIN_PASS_CHUNK_LEN * 0.5;
    for (const m of rec.foliage3dMeshes) m.visible = this.foliage3dEnabled && inRange;
    for (const m of rec.foliage2dMeshes) m.visible = !this.foliage3dEnabled && inRange;
  }

  private syncChunksAndLod(playerZ: number): void {
    const centerChunk = Math.round(-playerZ / MOUNTAIN_PASS_CHUNK_LEN);
    if (this.forceLodRefresh || centerChunk !== this.lastCenterChunk) {
      this.forceLodRefresh = false;
      this.lastCenterChunk = centerChunk;
      const minChunk = this.mobile60fps ? centerChunk - 4 : centerChunk - 8;
      const maxChunk = this.mobile60fps ? centerChunk + 12 : centerChunk + 18;

      for (const [idx, rec] of this.chunks.entries()) {
        if (idx < minChunk || idx > maxChunk) {
          this.disposeChunkRecord(rec);
          this.chunks.delete(idx);
        }
      }

      for (let idx = minChunk; idx <= maxChunk; idx++) {
        let rec = this.chunks.get(idx);
        const targetLod = this.resolveTargetChunkLod(idx, centerChunk);
        if (!rec) {
          rec = this.buildChunkRecord(idx, targetLod);
          this.chunks.set(idx, rec);
          this.group.add(rec.root);
        } else if (rec.currentLod !== targetLod) {
          rec.lodGroups[rec.currentLod].visible = false;
          rec.lodGroups[targetLod].visible = true;
          rec.currentLod = targetLod;
        }
      }
    }

    for (const rec of this.chunks.values()) {
      this.applyChunkFoliageVisibility(rec, playerZ);
    }
  }

  public setFoliage3dEnabled(enabled: boolean): void {
    this.foliage3dEnabled = enabled;
    const refZ = this.hasPlayerPos ? this.lastPlayerZ : 0;
    for (const rec of this.chunks.values()) {
      this.applyChunkFoliageVisibility(rec, refZ);
    }
  }

  public setWaterVisible(visible: boolean): void {
    for (const rec of this.chunks.values()) {
      for (const w of rec.waterMeshes) w.visible = visible;
    }
  }

  /**
   * Hides streaming Mountain Pass chunks that lie outside the current camera frustum
   * (e.g., passed trailing chunks behind the camera) without mutating chunk lifecycle.
   */
  public updateFrustumCulling(camera: THREE.Camera): number {
    camera.updateMatrixWorld();
    this.projScreenMatrix.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse
    );
    this.frustum.setFromProjectionMatrix(this.projScreenMatrix);
    let culled = 0;
    for (const rec of this.chunks.values()) {
      const visible = this.frustum.intersectsBox(rec.bounds);
      rec.root.visible = visible;
      if (!visible) culled++;
    }
    return culled;
  }

  public setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled;
    this.tunnelLampBulbMat.emissiveIntensity = enabled ? 3.6 : 1.65;
    this.reflectorMat.emissiveIntensity = enabled ? 2.2 : 1.1;
  }

  public update(
    simTime: number,
    playerX: number,
    playerZ: number,
    nightBlend: number,
    snowBlend = 0,
    headlightPos?: THREE.Vector3,
    headlightDir?: THREE.Vector3,
    dt = 0.016
  ): void {
    this.cloudMat.uniforms.uTime.value = simTime;
    this.cloudMat.uniforms.uNight.value = nightBlend;
    this.cloudMat.uniforms.uSnowBlend.value = snowBlend;
    const roadElev = mountainPassRoadY(playerZ);
    this.cloudMat.uniforms.uPlayerPos.value.set(playerX, roadElev, playerZ);
    this.cloudGroup.position.set(playerX, roadElev, playerZ);

    // Update tunnel lamp pool brightness & falling snow particles (masked cleanly outside tunnel bores)
    const playerTun = mountainPassTunnelAt(playerZ);
    this.tunnelLampPoolMat.opacity = this.bloomEnabled ? 0.82 + nightBlend * 0.10 : 0.68 + nightBlend * 0.08;
    const snowActive = snowBlend > 0.01;
    this.snowPoints.visible = snowActive;
    if (snowActive) {
      this.snowMat.uniforms.uSnowBlend.value = snowBlend;
      this.snowMat.uniforms.uNight.value = nightBlend;
      this.snowMat.uniforms.uTime.value = simTime;
      if (headlightPos) this.snowMat.uniforms.uHeadlightPos.value.copy(headlightPos);
      if (headlightDir) this.snowMat.uniforms.uHeadlightDir.value.copy(headlightDir);
      const arr = this.snowPosAttr.array as Float32Array;
      const hideArr = this.snowHideAttr.array as Float32Array;
      const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
      const windX = 9.5 + Math.sin(simTime * 0.9) * 3.8;
      const fallY = 8.2;
      const windZ = 5.4;
      const halfX = 34;
      const minY = roadElev - 3;
      const maxY = roadElev + 25;
      const halfZ = 38;
      for (let i = 0; i < this.snowCount; i++) {
        const idx = i * 3;
        const speedMul = 0.72 + (i % 7) * 0.09;
        let x = arr[idx] + windX * speedMul * safeDt;
        let y = arr[idx + 1] - fallY * speedMul * safeDt;
        let z = arr[idx + 2] + windZ * speedMul * safeDt;
        while (x < playerX - halfX) x += halfX * 2;
        while (x > playerX + halfX) x -= halfX * 2;
        while (y < minY) y += maxY - minY;
        while (y > maxY) y -= maxY - minY;
        while (z < playerZ - halfZ) z += halfZ * 2;
        while (z > playerZ + halfZ) z -= halfZ * 2;
        arr[idx] = x;
        arr[idx + 1] = y;
        arr[idx + 2] = z;

        const flakeTun = mountainPassTunnelAt(z);
        if (flakeTun.inTunnel) {
          const cx = mountainPassCenterX(z);
          const relX = x - cx;
          const ry = mountainPassRoadY(z);
          hideArr[i] =
            relX > flakeTun.boreLeft - 1.5 &&
            relX < flakeTun.boreRight + 1.5 &&
            y < ry + MOUNTAIN_PASS_TUNNEL_HEIGHT + 1.2
              ? 1.0
              : 0.0;
        } else {
          hideArr[i] = 0.0;
        }
      }
      this.snowPosAttr.needsUpdate = true;
      this.snowHideAttr.needsUpdate = true;
    }

    const beamAlpha = snowBlend * nightBlend * 0.19 * (1.0 - playerTun.blend * 0.85);
    this.beamGroup.visible = beamAlpha > 0.004 && Boolean(headlightPos) && Boolean(headlightDir);
    if (this.beamGroup.visible && headlightPos && headlightDir) {
      this.beamMat.uniforms.uOpacity.value = beamAlpha;
      this.beamGroup.position.copy(headlightPos);
      this._beamTmpDir.copy(headlightDir).normalize();
      this._beamTmpQuat.setFromUnitVectors(this._beamTmpUp, this._beamTmpDir);
      this.beamGroup.quaternion.copy(this._beamTmpQuat);
      this._beamTmpRight.set(1, 0, 0).applyQuaternion(this._beamTmpQuat);
    }

    this.lastPlayerZ = playerZ;
    this.hasPlayerPos = true;
    this.syncChunksAndLod(playerZ);
  }

  public reset(): void {
    for (const rec of this.chunks.values()) {
      this.disposeChunkRecord(rec);
    }
    this.chunks.clear();
    this.lastCenterChunk = Number.NaN;
    this.hasPlayerPos = false;
    this.forceLodRefresh = false;
  }

  private disposeChunkRecord(rec: ChunkLodRecord): void {
    this.group.remove(rec.root);
    for (const g of rec.geometries) {
      g.dispose();
    }
  }

  private buildChunkRecord(chunkIdx: number, initialLod: MountainPassLodTier): ChunkLodRecord {
    const root = new THREE.Group();
    root.matrixAutoUpdate = false;
    root.updateMatrix();
    const zStart = -chunkIdx * MOUNTAIN_PASS_CHUNK_LEN; // toward +Z end of chunk
    const zEnd = zStart - MOUNTAIN_PASS_CHUNK_LEN; // toward -Z end of chunk

    const geometries: THREE.BufferGeometry[] = [];
    const waterMeshes: THREE.Mesh[] = [];
    const foliage3dMeshes: THREE.Object3D[] = [];
    const foliage2dMeshes: THREE.Object3D[] = [];
    const shadowMeshes: THREE.Object3D[] = [];
    const matSwaps: ChunkLodRecord['matSwaps'] = [];

    const registerStatic = (
      mesh: THREE.Mesh,
      pbr: THREE.Material,
      fast?: THREE.Material
    ): void => {
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      if (fast) {
        mesh.material = this.mobile60fps ? fast : pbr;
        matSwaps.push({ mesh, pbr, fast });
      }
    };

    // Deterministic 3x-dense Poisson-Disk autumn-alpine vegetation scatter on inner mountain slopes
    const vegSites = this.generatePoissonVegetationSites(chunkIdx, zStart, zEnd);

    const buildLodGroup = (lod: MountainPassLodTier): THREE.Group => {
      const lodGroup = new THREE.Group();
      lodGroup.matrixAutoUpdate = false;
      lodGroup.updateMatrix();
      const segZ = lod === 0 ? 30 : lod === 1 ? 16 : 8;
      const segMountainX = lod === 0 ? 34 : lod === 1 ? 20 : 11;
      const segShoreX = lod === 0 ? 7 : 4;

      // 1. Paved Two-Lane Asphalt Road Ribbon (constant perpendicular width)
      const roadGeo = buildMountainPassRoadGeo(zStart, zEnd, segZ);
      geometries.push(roadGeo);
      const roadMesh = new THREE.Mesh(roadGeo, this.roadMat);
      roadMesh.receiveShadow = true;
      roadMesh.frustumCulled = true;
      registerStatic(roadMesh, this.roadMat, this.lambertTwins.roadMat);
      lodGroup.add(roadMesh);

      // 2. Concrete Highway Edge Curbs (LOD 0 & LOD 1)
      if (lod <= 1) {
        const curbGeo = buildMountainPassCurbGeo(zStart, zEnd, segZ);
        geometries.push(curbGeo);
        const curbMesh = new THREE.Mesh(curbGeo, this.curbMat);
        curbMesh.castShadow = false;
        curbMesh.receiveShadow = true;
        curbMesh.frustumCulled = true;
        registerStatic(curbMesh, this.curbMat, this.lambertTwins.curbMat);
        lodGroup.add(curbMesh);
      }

      // 3. Outer Metallic W-Beam Guardrail + Posts + Amber Reflectors (skipped inside tunnels)
      if (lod <= 1) {
        const railGeo = buildMountainPassGuardrailBeamGeo(zStart, zEnd, segZ);
        if (railGeo.getAttribute('position').count > 0) {
          geometries.push(railGeo);
          const railMesh = new THREE.Mesh(railGeo, this.guardrailMetalMat);
          railMesh.castShadow = false;
          railMesh.receiveShadow = true;
          railMesh.frustumCulled = true;
          registerStatic(railMesh, this.guardrailMetalMat, this.lambertTwins.guardrailMetalMat);
          lodGroup.add(railMesh);
        } else {
          railGeo.dispose();
        }

        if (lod === 0) {
          const postSpacing = 6.0;
          const postSamples: number[] = [];
          const candidateCount = Math.floor(MOUNTAIN_PASS_CHUNK_LEN / postSpacing);
          for (let i = 0; i < candidateCount; i++) {
            const z = zStart - (i + 0.5) * (MOUNTAIN_PASS_CHUNK_LEN / candidateCount);
            if (!mountainPassTunnelAt(z).inTunnel) postSamples.push(z);
          }
          if (postSamples.length > 0) {
            const posts = new THREE.InstancedMesh(this.guardrailPostGeo, this.guardrailPostMat, postSamples.length);
            const refGeo = new THREE.BoxGeometry(0.08, 0.14, 0.08);
            geometries.push(refGeo);
            const refs = new THREE.InstancedMesh(refGeo, this.reflectorMat, postSamples.length);
            const dummy = new THREE.Object3D();
            for (let i = 0; i < postSamples.length; i++) {
              const z = postSamples[i];
              const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
              const px = cs.centerX + MOUNTAIN_PASS_GUARDRAIL_OFFSET * cs.sec;
              const py = cs.roadY + MOUNTAIN_PASS_GUARDRAIL_OFFSET * cs.bank;
              const yaw = Math.atan(cs.slopeX);
              dummy.position.set(px, py + 0.42, z);
              dummy.rotation.set(0, yaw, 0);
              dummy.scale.set(1, 1, 1);
              dummy.updateMatrix();
              posts.setMatrixAt(i, dummy.matrix);

              dummy.position.set(px - cs.outNx * 0.1, py + 0.76, z - cs.outNz * 0.1);
              dummy.updateMatrix();
              refs.setMatrixAt(i, dummy.matrix);
            }
            posts.instanceMatrix.needsUpdate = true;
            refs.instanceMatrix.needsUpdate = true;
            posts.computeBoundingSphere();
            refs.computeBoundingSphere();
            posts.castShadow = false;
            posts.receiveShadow = true;
            posts.frustumCulled = true;
            refs.frustumCulled = true;
            registerStatic(posts, this.guardrailPostMat, this.lambertTwins.guardrailPostMat);
            refs.matrixAutoUpdate = false;
            refs.updateMatrix();
            lodGroup.add(posts);
            lodGroup.add(refs);
          }
        }
      }

      // 4. Inner 120-260m Perlin Mountain Range + Outer Coastal Embankment + Organic Far-Shore Peaks
      const segFarX = lod === 0 ? 18 : lod === 1 ? 12 : 7;
      const terrainGeo = buildMountainPassTerrainGeo(zStart, zEnd, segZ, segMountainX, segShoreX, segFarX);
      geometries.push(terrainGeo);
      const terrainMesh = new THREE.Mesh(terrainGeo, this.terrainMat);
      terrainMesh.castShadow = false;
      terrainMesh.receiveShadow = true;
      terrainMesh.frustumCulled = true;
      registerStatic(terrainMesh, this.terrainMat, this.lambertTwins.terrainMat);
      lodGroup.add(terrainMesh);

      // 5. Reflective Coastal Lake / Alpine Gorge Water Surface
      const waterGeo = buildMountainPassLakeWaterGeo(zStart, zEnd, lod === 0 ? 18 : lod === 1 ? 10 : 4);
      geometries.push(waterGeo);
      const waterMesh = new THREE.Mesh(waterGeo, this.lakeWaterMat);
      waterMesh.receiveShadow = true;
      waterMesh.frustumCulled = true;
      waterMesh.matrixAutoUpdate = false;
      waterMesh.updateMatrix();
      waterMeshes.push(waterMesh);
      lodGroup.add(waterMesh);

      // 5b. ~500m Rock-Cut Mountain Tunnel Bore, Portal Arches, Overburden & Sodium Lamps (Zero PointLights)
      const midZ = (zStart + zEnd) * 0.5;
      const probeTunStart = mountainPassTunnelAt(zStart - 0.1);
      const probeTunMid = mountainPassTunnelAt(midZ);
      const probeTunEnd = mountainPassTunnelAt(zEnd + 0.1);
      const activeTun = probeTunMid.inTunnel
        ? probeTunMid
        : probeTunStart.inTunnel
          ? probeTunStart
          : probeTunEnd.inTunnel
            ? probeTunEnd
            : null;
      if (activeTun) {
        const tzStart = Math.min(zStart, activeTun.zStart);
        const tzEnd = Math.max(zEnd, activeTun.zEnd);
        if (tzStart > tzEnd + 0.25) {
          const tunSegZ = Math.max(4, Math.round((segZ * (tzStart - tzEnd)) / MOUNTAIN_PASS_CHUNK_LEN));
          const boreGeo = buildMountainPassTunnelBoreGeo(tzStart, tzEnd, tunSegZ);
          geometries.push(boreGeo);
          const boreMesh = new THREE.Mesh(boreGeo, this.tunnelLinerMat);
          if (lod === 0) {
            boreMesh.castShadow = !this.mobile60fps;
            shadowMeshes.push(boreMesh);
          } else {
            boreMesh.castShadow = false;
          }
          boreMesh.receiveShadow = true;
          boreMesh.frustumCulled = true;
          registerStatic(boreMesh, this.tunnelLinerMat, this.lambertTwins.tunnelLinerMat);
          lodGroup.add(boreMesh);

          const roofGeo = buildMountainPassTunnelOverburdenGeo(tzStart, tzEnd, Math.max(4, Math.round(tunSegZ * 0.5)));
          geometries.push(roofGeo);
          const roofMesh = new THREE.Mesh(roofGeo, this.terrainMat);
          roofMesh.castShadow = false;
          roofMesh.receiveShadow = true;
          roofMesh.frustumCulled = true;
          registerStatic(roofMesh, this.terrainMat, this.lambertTwins.terrainMat);
          lodGroup.add(roofMesh);

          if (lod <= 1) {
            if (activeTun.zStart <= zStart && activeTun.zStart > zEnd) {
              const pGeo = buildMountainPassTunnelPortalGeo(activeTun.zStart, true);
              geometries.push(pGeo);
              const pMesh = new THREE.Mesh(pGeo, this.tunnelPortalMat);
              if (lod === 0) {
                pMesh.castShadow = !this.mobile60fps;
                shadowMeshes.push(pMesh);
              } else {
                pMesh.castShadow = false;
              }
              pMesh.receiveShadow = true;
              pMesh.frustumCulled = true;
              registerStatic(pMesh, this.tunnelPortalMat, this.lambertTwins.tunnelPortalMat);
              lodGroup.add(pMesh);
            }
            if (activeTun.zEnd <= zStart && activeTun.zEnd > zEnd) {
              const pGeo = buildMountainPassTunnelPortalGeo(activeTun.zEnd, false);
              geometries.push(pGeo);
              const pMesh = new THREE.Mesh(pGeo, this.tunnelPortalMat);
              if (lod === 0) {
                pMesh.castShadow = !this.mobile60fps;
                shadowMeshes.push(pMesh);
              } else {
                pMesh.castShadow = false;
              }
              pMesh.receiveShadow = true;
              pMesh.frustumCulled = true;
              registerStatic(pMesh, this.tunnelPortalMat, this.lambertTwins.tunnelPortalMat);
              lodGroup.add(pMesh);
            }

            // Spaced overhead warm amber-orange sodium-vapor lamps + soft asphalt downward glow pools
            const lampPositions: number[] = [];
            for (let lz = activeTun.zStart - 14; lz > activeTun.zEnd + 6; lz -= 28) {
              if (lz <= zStart && lz > zEnd) lampPositions.push(lz);
            }
            if (lampPositions.length > 0) {
              const housings = new THREE.InstancedMesh(
                this.tunnelLampHousingGeo,
                this.tunnelLampHousingMat,
                lampPositions.length
              );
              const bulbs = new THREE.InstancedMesh(
                this.tunnelLampBulbGeo,
                this.tunnelLampBulbMat,
                lampPositions.length
              );
              const pools = new THREE.InstancedMesh(
                this.tunnelLampPoolGeo,
                this.tunnelLampPoolMat,
                lampPositions.length
              );
              const dummy = new THREE.Object3D();
              for (let i = 0; i < lampPositions.length; i++) {
                const lz = lampPositions[i];
                const cs = mountainPassCrossSection(mountainPassCenterX(lz), lz);
                const yaw = Math.atan(cs.slopeX);
                const topY = cs.roadY + MOUNTAIN_PASS_TUNNEL_HEIGHT - 0.24;
                dummy.position.set(cs.centerX, topY, lz);
                dummy.rotation.set(0, yaw, 0);
                dummy.scale.set(1, 1, 1);
                dummy.updateMatrix();
                housings.setMatrixAt(i, dummy.matrix);

                dummy.position.set(cs.centerX, topY - 0.065, lz);
                dummy.updateMatrix();
                bulbs.setMatrixAt(i, dummy.matrix);

                // Soft warm downward illumination pool resting cleanly along the asphalt grade
                const gradePitch = Math.atan2(
                  mountainPassRoadY(lz - 2) - mountainPassRoadY(lz + 2),
                  4
                );
                dummy.position.set(cs.centerX, cs.roadY + 0.05, lz);
                dummy.rotation.order = 'YXZ';
                dummy.rotation.set(gradePitch, yaw, cs.bank);
                dummy.updateMatrix();
                pools.setMatrixAt(i, dummy.matrix);
              }
              housings.instanceMatrix.needsUpdate = true;
              bulbs.instanceMatrix.needsUpdate = true;
              pools.instanceMatrix.needsUpdate = true;
              housings.computeBoundingSphere();
              bulbs.computeBoundingSphere();
              pools.computeBoundingSphere();
              housings.frustumCulled = true;
              bulbs.frustumCulled = true;
              pools.frustumCulled = true;
              housings.matrixAutoUpdate = false;
              bulbs.matrixAutoUpdate = false;
              pools.matrixAutoUpdate = false;
              housings.updateMatrix();
              bulbs.updateMatrix();
              pools.updateMatrix();
              lodGroup.add(housings, bulbs, pools);
            }
          }
        }
      }

      // 6. 3x-Dense Poisson-Disk Autumn-Alpine Trees
      // - Better Foliage ON (lod 0..1): Branched 3D trunks/limbs + irregular volumetric clusters (conifer + broadleaf)
      // - Better Foliage ON (lod 2, 250m+): Merged distant-horizon forest cluster proxy
      // - Better Foliage OFF: Lightweight low-poly LOD trees
      const pineStride = lod === 0 ? 1 : lod === 1 ? 2 : 3;
      const pineIndices: number[] = [];
      for (let i = 0; i < vegSites.pines.length; i += pineStride) pineIndices.push(i);
      if (pineIndices.length > 0) {
        const dummy = new THREE.Object3D();
        const treeCol = new THREE.Color();

        const trunksLow = new THREE.InstancedMesh(this.lowPolyTrunkGeo, this.pineTrunkMat, pineIndices.length);
        const canopiesLow = new THREE.InstancedMesh(this.lowPolyCanopyGeo, this.pineCanopyMat, pineIndices.length);

        if (lod <= 1) {
          const coniferSites: typeof vegSites.pines = [];
          const broadleafSites: typeof vegSites.pines = [];
          for (let k = 0; k < pineIndices.length; k++) {
            const site = vegSites.pines[pineIndices[k]];
            if (site.rng > 0.34) coniferSites.push(site);
            else broadleafSites.push(site);
          }

          if (coniferSites.length > 0) {
            const cTrunks = new THREE.InstancedMesh(this.pineTrunkGeo, this.pineTrunkMat, coniferSites.length);
            const cCanopyGeo = lod === 0 ? this.pineCanopyGeo : this.coniferCanopyMidGeo;
            const cCanopies = new THREE.InstancedMesh(cCanopyGeo, this.pineCanopyMat, coniferSites.length);
            for (let k = 0; k < coniferSites.length; k++) {
              const site = coniferSites[k];
              dummy.position.set(site.x, site.y - 0.15, site.z);
              dummy.rotation.set((site.rng - 0.5) * 0.08, site.yaw, (site.rng - 0.5) * 0.08);
              dummy.scale.setScalar(site.scale);
              dummy.updateMatrix();
              cTrunks.setMatrixAt(k, dummy.matrix);
              cCanopies.setMatrixAt(k, dummy.matrix);
              treeCol.set(site.colorHex);
              cCanopies.setColorAt(k, treeCol);
            }
            cTrunks.instanceMatrix.needsUpdate = true;
            cCanopies.instanceMatrix.needsUpdate = true;
            if (cCanopies.instanceColor) cCanopies.instanceColor.needsUpdate = true;
            cTrunks.computeBoundingSphere();
            cCanopies.computeBoundingSphere();
            if (lod === 0) {
              cTrunks.castShadow = !this.mobile60fps;
              cCanopies.castShadow = !this.mobile60fps;
              shadowMeshes.push(cTrunks, cCanopies);
            } else {
              cTrunks.castShadow = false;
              cCanopies.castShadow = false;
            }
            cTrunks.receiveShadow = true;
            cCanopies.receiveShadow = true;
            cTrunks.frustumCulled = true;
            cCanopies.frustumCulled = true;
            cTrunks.visible = this.foliage3dEnabled;
            cCanopies.visible = this.foliage3dEnabled;
            registerStatic(cTrunks, this.pineTrunkMat, this.lambertTwins.pineTrunkMat);
            registerStatic(cCanopies, this.pineCanopyMat, this.lambertTwins.pineCanopyMat);
            foliage3dMeshes.push(cTrunks, cCanopies);
            lodGroup.add(cTrunks, cCanopies);
          }

          if (broadleafSites.length > 0) {
            const bTrunks = new THREE.InstancedMesh(this.broadleafTrunkGeo, this.pineTrunkMat, broadleafSites.length);
            const bCanopyGeo = lod === 0 ? this.broadleafCanopyGeo : this.broadleafCanopyMidGeo;
            const bCanopies = new THREE.InstancedMesh(bCanopyGeo, this.pineCanopyMat, broadleafSites.length);
            for (let k = 0; k < broadleafSites.length; k++) {
              const site = broadleafSites[k];
              dummy.position.set(site.x, site.y - 0.15, site.z);
              dummy.rotation.set((site.rng - 0.5) * 0.08, site.yaw, (site.rng - 0.5) * 0.08);
              dummy.scale.setScalar(site.scale);
              dummy.updateMatrix();
              bTrunks.setMatrixAt(k, dummy.matrix);
              bCanopies.setMatrixAt(k, dummy.matrix);
              treeCol.set(site.colorHex);
              bCanopies.setColorAt(k, treeCol);
            }
            bTrunks.instanceMatrix.needsUpdate = true;
            bCanopies.instanceMatrix.needsUpdate = true;
            if (bCanopies.instanceColor) bCanopies.instanceColor.needsUpdate = true;
            bTrunks.computeBoundingSphere();
            bCanopies.computeBoundingSphere();
            if (lod === 0) {
              bTrunks.castShadow = !this.mobile60fps;
              bCanopies.castShadow = !this.mobile60fps;
              shadowMeshes.push(bTrunks, bCanopies);
            } else {
              bTrunks.castShadow = false;
              bCanopies.castShadow = false;
            }
            bTrunks.receiveShadow = true;
            bCanopies.receiveShadow = true;
            bTrunks.frustumCulled = true;
            bCanopies.frustumCulled = true;
            bTrunks.visible = this.foliage3dEnabled;
            bCanopies.visible = this.foliage3dEnabled;
            registerStatic(bTrunks, this.pineTrunkMat, this.lambertTwins.pineTrunkMat);
            registerStatic(bCanopies, this.pineCanopyMat, this.lambertTwins.pineCanopyMat);
            foliage3dMeshes.push(bTrunks, bCanopies);
            lodGroup.add(bTrunks, bCanopies);
          }
        } else {
          // LOD 2 (250m+ horizon chunks): single merged-proxy canopy cluster draw call for 3D Foliage
          const farClusters = new THREE.InstancedMesh(this.farHorizonClusterGeo, this.pineCanopyMat, pineIndices.length);
          for (let k = 0; k < pineIndices.length; k++) {
            const site = vegSites.pines[pineIndices[k]];
            dummy.position.set(site.x, site.y - 0.15, site.z);
            dummy.rotation.set(0, site.yaw, 0);
            dummy.scale.setScalar(site.scale);
            dummy.updateMatrix();
            farClusters.setMatrixAt(k, dummy.matrix);
            treeCol.set(site.colorHex);
            farClusters.setColorAt(k, treeCol);
          }
          farClusters.instanceMatrix.needsUpdate = true;
          if (farClusters.instanceColor) farClusters.instanceColor.needsUpdate = true;
          farClusters.computeBoundingSphere();
          farClusters.castShadow = false;
          farClusters.receiveShadow = true;
          farClusters.frustumCulled = true;
          farClusters.visible = this.foliage3dEnabled;
          registerStatic(farClusters, this.pineCanopyMat, this.lambertTwins.pineCanopyMat);
          foliage3dMeshes.push(farClusters);
          lodGroup.add(farClusters);
        }

        // Low-poly trees when 3D Foliage is OFF
        for (let k = 0; k < pineIndices.length; k++) {
          const site = vegSites.pines[pineIndices[k]];
          dummy.position.set(site.x, site.y - 0.15, site.z);
          dummy.rotation.set((site.rng - 0.5) * 0.08, site.yaw, (site.rng - 0.5) * 0.08);
          dummy.scale.setScalar(site.scale);
          dummy.updateMatrix();
          trunksLow.setMatrixAt(k, dummy.matrix);
          canopiesLow.setMatrixAt(k, dummy.matrix);
          treeCol.set(site.colorHex);
          canopiesLow.setColorAt(k, treeCol);
        }
        trunksLow.instanceMatrix.needsUpdate = true;
        canopiesLow.instanceMatrix.needsUpdate = true;
        if (canopiesLow.instanceColor) canopiesLow.instanceColor.needsUpdate = true;
        trunksLow.computeBoundingSphere();
        canopiesLow.computeBoundingSphere();
        trunksLow.receiveShadow = true;
        canopiesLow.receiveShadow = true;
        trunksLow.frustumCulled = true;
        canopiesLow.frustumCulled = true;
        trunksLow.visible = !this.foliage3dEnabled;
        canopiesLow.visible = !this.foliage3dEnabled;
        registerStatic(trunksLow, this.pineTrunkMat, this.lambertTwins.pineTrunkMat);
        registerStatic(canopiesLow, this.pineCanopyMat, this.lambertTwins.pineCanopyMat);
        foliage2dMeshes.push(trunksLow, canopiesLow);
        lodGroup.add(trunksLow, canopiesLow);
      }

      if (lod <= 1 && vegSites.shrubs.length > 0) {
        const shrubStride = lod === 0 ? 1 : 2;
        const shrubIndices: number[] = [];
        for (let i = 0; i < vegSites.shrubs.length; i += shrubStride) shrubIndices.push(i);
        if (shrubIndices.length > 0) {
          const shrubs3d = new THREE.InstancedMesh(this.shrubGeo, this.shrubMat, shrubIndices.length);
          const shrubs2d = new THREE.InstancedMesh(this.shrub2dGeo, this.shrub2dMat, shrubIndices.length);
          const dummy = new THREE.Object3D();
          const sCol = new THREE.Color();
          for (let k = 0; k < shrubIndices.length; k++) {
            const site = vegSites.shrubs[shrubIndices[k]];
            dummy.position.set(site.x, site.y - 0.1, site.z);
            dummy.rotation.set(0, site.yaw, 0);
            dummy.scale.setScalar(site.scale);
            dummy.updateMatrix();
            shrubs3d.setMatrixAt(k, dummy.matrix);
            shrubs2d.setMatrixAt(k, dummy.matrix);

            sCol.set(site.colorHex);
            shrubs3d.setColorAt(k, sCol);
            shrubs2d.setColorAt(k, sCol);
          }
          shrubs3d.instanceMatrix.needsUpdate = true;
          shrubs2d.instanceMatrix.needsUpdate = true;
          if (shrubs3d.instanceColor) shrubs3d.instanceColor.needsUpdate = true;
          if (shrubs2d.instanceColor) shrubs2d.instanceColor.needsUpdate = true;
          shrubs3d.computeBoundingSphere();
          shrubs2d.computeBoundingSphere();

          shrubs3d.castShadow = false;
          shrubs3d.receiveShadow = true;
          shrubs3d.visible = this.foliage3dEnabled;
          shrubs3d.frustumCulled = true;
          registerStatic(shrubs3d, this.shrubMat, this.lambertTwins.shrubMat);
          foliage3dMeshes.push(shrubs3d);
          lodGroup.add(shrubs3d);

          shrubs2d.receiveShadow = true;
          shrubs2d.visible = !this.foliage3dEnabled;
          shrubs2d.frustumCulled = true;
          registerStatic(shrubs2d, this.shrub2dMat, this.lambertTwins.shrub2dMat);
          foliage2dMeshes.push(shrubs2d);
          lodGroup.add(shrubs2d);
        }
      }

      if (lod <= 1 && vegSites.grass.length > 0) {
        const gStride = lod === 0 ? 1 : 3;
        const grassIndices: number[] = [];
        for (let i = 0; i < vegSites.grass.length; i += gStride) grassIndices.push(i);
        if (grassIndices.length > 0) {
          const grass3d = new THREE.InstancedMesh(this.grassGeo, this.grassMat, grassIndices.length);
          const grass2d = new THREE.InstancedMesh(this.grass2dGeo, this.grass2dMat, grassIndices.length);
          const dummy = new THREE.Object3D();
          const gCol = new THREE.Color();
          for (let k = 0; k < grassIndices.length; k++) {
            const site = vegSites.grass[grassIndices[k]];
            dummy.position.set(site.x, site.y - 0.04, site.z);
            dummy.rotation.set(0, site.yaw, 0);
            dummy.scale.setScalar(site.scale);
            dummy.updateMatrix();
            grass3d.setMatrixAt(k, dummy.matrix);
            grass2d.setMatrixAt(k, dummy.matrix);

            gCol.set(site.colorHex);
            grass3d.setColorAt(k, gCol);
            grass2d.setColorAt(k, gCol);
          }
          grass3d.instanceMatrix.needsUpdate = true;
          grass2d.instanceMatrix.needsUpdate = true;
          if (grass3d.instanceColor) grass3d.instanceColor.needsUpdate = true;
          if (grass2d.instanceColor) grass2d.instanceColor.needsUpdate = true;
          grass3d.computeBoundingSphere();
          grass2d.computeBoundingSphere();

          grass3d.receiveShadow = true;
          grass3d.visible = this.foliage3dEnabled;
          grass3d.frustumCulled = true;
          registerStatic(grass3d, this.grassMat, this.lambertTwins.grassMat);
          foliage3dMeshes.push(grass3d);
          lodGroup.add(grass3d);

          grass2d.receiveShadow = true;
          grass2d.visible = !this.foliage3dEnabled;
          grass2d.frustumCulled = true;
          registerStatic(grass2d, this.grass2dMat, this.lambertTwins.grass2dMat);
          foliage2dMeshes.push(grass2d);
          lodGroup.add(grass2d);
        }
      }

      lodGroup.visible = lod === initialLod;
      return lodGroup;
    };

    const lodGroups: [THREE.Group, THREE.Group, THREE.Group] = [
      buildLodGroup(0),
      buildLodGroup(1),
      buildLodGroup(2),
    ];
    root.add(lodGroups[0], lodGroups[1], lodGroups[2]);
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(lodGroups[0]);
    bounds.max.y += 6.0;
    bounds.expandByScalar(2.0);

    const rec: ChunkLodRecord = {
      index: chunkIdx,
      currentLod: initialLod,
      root,
      lodGroups,
      waterMeshes,
      foliage3dMeshes,
      foliage2dMeshes,
      shadowMeshes,
      matSwaps,
      geometries,
      bounds,
    };
    this.applyChunkFoliageVisibility(rec, this.hasPlayerPos ? this.lastPlayerZ : 0);
    return rec;
  }

  private generatePoissonVegetationSites(
    chunkIdx: number,
    zStart: number,
    zEnd: number
  ): {
    pines: Array<{ x: number; y: number; z: number; scale: number; yaw: number; rng: number; colorHex: string }>;
    shrubs: Array<{ x: number; y: number; z: number; scale: number; yaw: number; rng: number; colorHex: string }>;
    grass: Array<{ x: number; y: number; z: number; scale: number; yaw: number; rng: number; colorHex: string }>;
  } {
    // Multi-band Poisson-Disk vegetation scatter:
    // 1) Lower/middle slope lush band near the road (2m..52m from shoulder)
    // 2) Full upper mountain slope forest (up to 180m up the ridge)
    // 3) Lakeside alpine trees along the lower far-shore mountain slopes across the water
    const lowerPinesRaw = poissonDiskSample2D(chunkIdx * 6217 + 7, 46, MOUNTAIN_PASS_CHUNK_LEN, 5.4, 72);
    const pinesRaw = poissonDiskSample2D(chunkIdx * 7919 + 13, 185, MOUNTAIN_PASS_CHUNK_LEN, 6.4, 165);
    const farPinesRaw = poissonDiskSample2D(chunkIdx * 4423 + 89, 145, MOUNTAIN_PASS_CHUNK_LEN, 12.0, 38);
    const lowerShrubsRaw = poissonDiskSample2D(chunkIdx * 2999 + 17, 38, MOUNTAIN_PASS_CHUNK_LEN, 4.0, 56);
    const shrubsRaw = poissonDiskSample2D(chunkIdx * 5113 + 31, 95, MOUNTAIN_PASS_CHUNK_LEN, 5.2, 88);
    const grassRaw = poissonDiskSample2D(chunkIdx * 3571 + 47, 88, MOUNTAIN_PASS_CHUNK_LEN, 1.55, 460);

    const isNearTunnelBore = (z: number, perp: number): boolean => {
      if (perp < -24) return false;
      const tun = mountainPassTunnelAt(z);
      if (tun.inTunnel) return true;
      return tun.distToNearestPortal < 15 && perp > -18;
    };

    const pines: Array<{ x: number; y: number; z: number; scale: number; yaw: number; rng: number; colorHex: string }> = [];
    const tryAddPine = (wx: number, z: number, roadY: number, rng: number, maxSlope: number, scaleBase: number) => {
      const slope = mountainPassSlopeAt(wx, z);
      if (slope < maxSlope) {
        const wy = mountainPassGroundHeight(wx, z);
        if (wy < roadY + 178) {
          const autumnNoise = perlin2D(wx * 0.025, z * 0.025, 619) * 0.5 + 0.5;
          const palettePick = clamp01(autumnNoise * 0.65 + rng * 0.35);
          const colorIdx = Math.min(
            AUTUMN_ALPINE_PALETTE.length - 1,
            Math.floor(palettePick * AUTUMN_ALPINE_PALETTE.length)
          );
          // Anchor deeper (-0.65m) on steeper slopes so trunks never appear to float
          pines.push({
            x: wx,
            y: wy - (slope > 0.55 ? 0.65 : 0.2),
            z,
            scale: scaleBase + rng * 0.72,
            yaw: rng * Math.PI * 2,
            rng,
            colorHex: AUTUMN_ALPINE_PALETTE[colorIdx],
          });
        }
      }
    };

    for (const p of lowerPinesRaw) {
      const z = lerp(zStart, zEnd, p.y / MOUNTAIN_PASS_CHUNK_LEN);
      const perp = -(MOUNTAIN_PASS_ROAD_HALF_WIDTH + 2.4 + p.x);
      if (isNearTunnelBore(z, perp)) continue;
      const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
      tryAddPine(cs.centerX + perp * cs.sec, z, cs.roadY, p.rng, 0.91, 0.68);
    }

    for (const p of pinesRaw) {
      const z = lerp(zStart, zEnd, p.y / MOUNTAIN_PASS_CHUNK_LEN);
      const perp = -(MOUNTAIN_PASS_ROAD_HALF_WIDTH + 10.0 + p.x);
      if (isNearTunnelBore(z, perp)) continue;
      const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
      tryAddPine(cs.centerX + perp * cs.sec, z, cs.roadY, p.rng, 0.85, 0.78);
    }

    // Scattered lakeside alpine trees along lower far-shore mountain slopes across the water
    for (const p of farPinesRaw) {
      const z = lerp(zStart, zEnd, p.y / MOUNTAIN_PASS_CHUNK_LEN);
      const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
      const waterY = mountainPassWaterYAt(z);
      const farStart = cs.centerX + (MOUNTAIN_PASS_ROAD_HALF_WIDTH + 355.0) * cs.sec;
      const u = clamp01(0.06 + (p.x / 145) * 0.44);
      const wx = farStart + Math.pow(u, 1.24) * 430.0;
      const relH = sampleFarShoreRelH(wx, z, u);
      if (relH > 2.2 && relH < 95.0) {
        const autumnNoise = perlin2D(wx * 0.022, z * 0.022, 683) * 0.5 + 0.5;
        const colorIdx = Math.min(
          AUTUMN_ALPINE_PALETTE.length - 1,
          Math.floor(clamp01(autumnNoise * 0.7 + p.rng * 0.3) * AUTUMN_ALPINE_PALETTE.length)
        );
        pines.push({
          x: wx,
          y: waterY + relH - 0.85,
          z,
          scale: 1.45 + p.rng * 1.15,
          yaw: p.rng * Math.PI * 2,
          rng: p.rng,
          colorHex: AUTUMN_ALPINE_PALETTE[colorIdx],
        });
      }
    }

    const shrubs: Array<{ x: number; y: number; z: number; scale: number; yaw: number; rng: number; colorHex: string }> = [];
    const shrubColors = ['#3d702a', '#528232', '#9e7c24', '#bd5a1e', '#6f8f34'];
    const tryAddShrub = (wx: number, z: number, roadY: number, rng: number, maxSlope: number) => {
      const slope = mountainPassSlopeAt(wx, z);
      if (slope < maxSlope) {
        const wy = mountainPassGroundHeight(wx, z);
        if (wy < roadY + 135) {
          const idx = Math.floor(rng * shrubColors.length) % shrubColors.length;
          shrubs.push({
            x: wx,
            y: wy - (slope > 0.55 ? 0.35 : 0.08),
            z,
            scale: 0.66 + rng * 0.62,
            yaw: rng * Math.PI * 2,
            rng,
            colorHex: shrubColors[idx],
          });
        }
      }
    };
    for (const s of lowerShrubsRaw) {
      const z = lerp(zStart, zEnd, s.y / MOUNTAIN_PASS_CHUNK_LEN);
      const perp = -(MOUNTAIN_PASS_ROAD_HALF_WIDTH + 1.4 + s.x);
      if (isNearTunnelBore(z, perp)) continue;
      const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
      tryAddShrub(cs.centerX + perp * cs.sec, z, cs.roadY, s.rng, 0.86);
    }
    for (const s of shrubsRaw) {
      const z = lerp(zStart, zEnd, s.y / MOUNTAIN_PASS_CHUNK_LEN);
      const perp = -(MOUNTAIN_PASS_ROAD_HALF_WIDTH + 8.0 + s.x);
      if (isNearTunnelBore(z, perp)) continue;
      const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
      tryAddShrub(cs.centerX + perp * cs.sec, z, cs.roadY, s.rng, 0.78);
    }

    const grass: Array<{ x: number; y: number; z: number; scale: number; yaw: number; rng: number; colorHex: string }> = [];
    const grassColors = ['#2f6b24', '#3f822b', '#4d8a32', '#709634', '#94882a'];
    for (const g of grassRaw) {
      const z = lerp(zStart, zEnd, g.y / MOUNTAIN_PASS_CHUNK_LEN);
      const perp = -(MOUNTAIN_PASS_ROAD_HALF_WIDTH + 0.85 + g.x);
      if (isNearTunnelBore(z, perp)) continue;
      const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
      const wx = cs.centerX + perp * cs.sec;
      const slope = mountainPassSlopeAt(wx, z);
      if (slope < 0.78) {
        const wy = mountainPassGroundHeight(wx, z);
        if (wy < cs.roadY + 115) {
          const idx = Math.floor(g.rng * grassColors.length) % grassColors.length;
          grass.push({
            x: wx,
            y: wy - 0.08,
            z,
            scale: 0.92 + g.rng * 0.88,
            yaw: g.rng * Math.PI * 2,
            rng: g.rng,
            colorHex: grassColors[idx],
          });
        }
      }
    }

    return { pines, shrubs, grass };
  }

  public dispose(): void {
    this.reset();
    this.roadTextures.map.dispose();
    this.roadTextures.roughnessMap.dispose();
    this.mountainTextures.grassMap.dispose();
    this.mountainTextures.grassNormal.dispose();
    this.mountainTextures.grassRoughness.dispose();
    this.mountainTextures.rockMap.dispose();
    this.mountainTextures.rockNormal.dispose();
    this.mountainTextures.rockRoughness.dispose();
    this.sprite2dTex.dispose();
    this.tunnelLampPoolTex.dispose();
    // AssetRegistry owns shared 3D foliage/tree geometries
    this.grass2dGeo.dispose();
    this.shrub2dGeo.dispose();
    this.guardrailPostGeo.dispose();
    this.tunnelLampHousingGeo.dispose();
    this.tunnelLampBulbGeo.dispose();
    this.tunnelLampPoolGeo.dispose();
    this.cloudGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
    this.cloudMat.dispose();
    this.snowGeo.dispose();
    this.snowMat.dispose();
    this.beamGeo.dispose();
    this.beamMat.dispose();
    for (const mat of this.getAllMaterials()) {
      mat.dispose();
    }
    for (const twin of Object.values(this.lambertTwins)) {
      twin.dispose();
    }
  }
}

export function buildMountainPassRoadGeo(zStart: number, zEnd: number, segZ: number): THREE.BufferGeometry {
  const hw = MOUNTAIN_PASS_ROAD_HALF_WIDTH;
  const cols = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= segZ; r++) {
    const t = r / segZ;
    const z = lerp(zStart, zEnd, t);
    const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
    const vCoord = -z / 18.0;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const perp = lerp(-hw, hw, u);
      const x = cs.centerX + perp * cs.sec;
      const y = cs.roadY + perp * cs.bank + 0.02;
      positions.push(x, y, z);
      uvs.push(u, vCoord);
    }
  }

  const rowStride = cols + 1;
  for (let r = 0; r < segZ; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * rowStride + c;
      const b = a + 1;
      const d = a + rowStride;
      const e = d + 1;
      // CCW upward (+Y) winding: col (+X) x row (-Z) = +Y
      indices.push(a, b, d, b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export function buildMountainPassCurbGeo(zStart: number, zEnd: number, segZ: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const hw = MOUNTAIN_PASS_ROAD_HALF_WIDTH;

  const addStrip = (pInner: number, pOuter: number, hInnerFn: (inTun: boolean) => number, hOuterFn: (inTun: boolean) => number) => {
    const base = positions.length / 3;
    for (let r = 0; r <= segZ; r++) {
      const z = lerp(zStart, zEnd, r / segZ);
      const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
      const inTun = mountainPassTunnelAt(z).inTunnel;
      const xi = cs.centerX + pInner * cs.sec;
      const yi = cs.roadY + pInner * cs.bank + hInnerFn(inTun);
      const xo = cs.centerX + pOuter * cs.sec;
      const yo = cs.roadY + pOuter * cs.bank + hOuterFn(inTun);
      positions.push(xi, yi, z, xo, yo, z);
      uvs.push(xi * 0.14, -z * 0.14, xo * 0.14, -z * 0.14);
    }
    for (let r = 0; r < segZ; r++) {
      const a = base + r * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // CCW upward (+Y) winding
      indices.push(a, b, c, b, d, c);
    }
  };

  // Inner curb (becomes raised concrete tunnel walkway inside tunnels)
  addStrip(-hw - 0.85, -hw, (t) => (t ? 0.28 : 0.14), (t) => (t ? 0.24 : 0.02));
  // Outer guardrail curb (becomes clean concrete tunnel side walkway inside tunnels)
  addStrip(hw, hw + 1.15, (t) => (t ? 0.24 : 0.02), (t) => (t ? 0.28 : 0.16));

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export function buildMountainPassGuardrailBeamGeo(
  zStart: number,
  zEnd: number,
  segZ: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const gPerp = MOUNTAIN_PASS_GUARDRAIL_OFFSET;

  // Corrugated W-beam horizontal steel ribbon facing roadway; cleanly omitted inside tunnels
  const yProfile = [0.52, 0.64, 0.72, 0.84];
  const xProfile = [0.0, -0.07, 0.0, -0.07];
  const rowInTunnel: boolean[] = [];
  for (let r = 0; r <= segZ; r++) {
    const z = lerp(zStart, zEnd, r / segZ);
    rowInTunnel.push(mountainPassTunnelAt(z).inTunnel);
    const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
    const gx = cs.centerX + gPerp * cs.sec;
    const gy = cs.roadY + gPerp * cs.bank;
    for (let p = 0; p < 4; p++) {
      positions.push(gx + cs.outNx * xProfile[p], gy + yProfile[p], z + cs.outNz * xProfile[p]);
      uvs.push(p / 3, -z * 0.25);
    }
  }
  for (let r = 0; r < segZ; r++) {
    if (rowInTunnel[r] && rowInTunnel[r + 1]) continue;
    const zMid = lerp(zStart, zEnd, (r + 0.5) / segZ);
    if (mountainPassTunnelAt(zMid).inTunnel) continue;
    for (let p = 0; p < 3; p++) {
      const a = r * 4 + p;
      const b = a + 1;
      const c = a + 4;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function sampleFarShoreRelH(wx: number, z: number, u: number): number {
  // Organic domain-warped multi-octave alpine silhouettes (eliminates vertical folded-curtain ribbing)
  const warpX = perlinFbm2D(wx * 0.0028, z * 0.0028, 2, 1021) * 58.0;
  const warpZ = perlinFbm2D(wx * 0.0028 + 11.4, z * 0.0028 - 6.7, 2, 1033) * 58.0;
  const ridge = ridgedPerlin2D((wx + warpX) * 0.0042, (z + warpZ) * 0.0042, 4, 941);
  const fbm = perlinFbm2D((wx - warpZ * 0.4) * 0.011, (z + warpX * 0.4) * 0.011, 4, 991);
  const shoreCurve = perlin2D(z * 0.0048, 3.17, 1061) * 0.06;
  const uAdj = clamp01(u + shoreCurve);
  const elevMask = smoothstep(0.0, 0.30, uAdj) * (1 - smoothstep(0.86, 1.0, uAdj) * 0.18);
  return lerp(-4.8, 62.0 + ridge * 176.0 + fbm * 34.0, elevMask);
}

export function buildMountainPassTerrainGeo(
  zStart: number,
  zEnd: number,
  segZ: number,
  segMountainX: number,
  segShoreX: number,
  segFarX?: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const hw = MOUNTAIN_PASS_ROAD_HALF_WIDTH;

  // Non-linear cross-section lateral sample points from towering 120-260m peaks (-460m) -> shoulder (-7m)
  const innerSamples: number[] = [];
  for (let i = segMountainX; i >= 0; i--) {
    const u = i / segMountainX;
    const dist = 4.6 * u + Math.pow(u, 2.05) * 455.0;
    innerSamples.push(-hw - dist);
  }

  // Build terrain strip along Z with CCW upward (+Y) triangle winding & tunnel bore cutout
  const buildGrid = (offsets: number[], carveTunnel: boolean) => {
    const base = positions.length / 3;
    const cols = offsets.length;
    const rowInTun: boolean[] = [];
    for (let r = 0; r <= segZ; r++) {
      const z = lerp(zStart, zEnd, r / segZ);
      const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
      const tun = mountainPassTunnelAt(z);
      const insideOrPortal = tun.inTunnel || tun.distToNearestPortal < 3.5;
      rowInTun.push(insideOrPortal);
      for (let c = 0; c < cols; c++) {
        const perp = offsets[c];
        const wx = cs.centerX + perp * cs.sec;
        let wy = mountainPassGroundHeight(wx, z);
        // Carve/lower terrain mesh inside tunnel hollow bore so mountain wall never cuts across portal entrance
        if (carveTunnel && insideOrPortal && perp > -hw - 1.6) {
          wy = cs.roadY - 2.2;
        }
        positions.push(wx, wy, z);
        uvs.push(wx * 0.04, -z * 0.04);

        // Vertex color splat weights:
        // R: unused (1), G: lush alpine grass potential, B: gravel road shoulder / rocky shore weight
        const distFromRoad = Math.abs(perp) - hw;
        const shoulderW = 1 - smoothstep(0.0, 4.8, distFromRoad);
        const relElev = wy - cs.roadY;
        const peakRockW = smoothstep(78.0, 160.0, relElev);
        const grassHint = perp < -hw ? clamp01((1 - shoulderW * 0.65) * (1 - peakRockW * 0.72)) : 0.15;
        const screeWeight = clamp01(shoulderW * 0.85 + (perp > hw ? 0.88 : 0));
        colors.push(1.0, grassHint, screeWeight);
      }
    }
    for (let r = 0; r < segZ; r++) {
      const zMid = lerp(zStart, zEnd, (r + 0.5) / segZ);
      const midInTun = carveTunnel && (mountainPassTunnelAt(zMid).inTunnel || (rowInTun[r] && rowInTun[r + 1]));
      for (let c = 0; c < cols - 1; c++) {
        if (midInTun && (offsets[c] > -hw - 1.5 || offsets[c + 1] > -hw - 1.5)) continue;
        const a = base + r * cols + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        // CCW upward (+Y) winding: col (+X) x row (-Z) = +Y
        indices.push(a, b, d, b, e, d);
      }
    }
  };

  buildGrid(innerSamples, true);

  // Build outer rocky retaining cliff plunging into the reflective lake/river (right side)
  const outerSamples: number[] = [];
  for (let i = 0; i <= segShoreX; i++) {
    const u = i / segShoreX;
    outerSamples.push(hw + 1.15 + Math.pow(u, 1.4) * 24.0);
  }
  buildGrid(outerSamples, false);

  // Build towering 120m-255m organic alpine far-shore mountain range across the valley (+355m .. +785m)
  const farCols = Math.max(8, Math.min(20, segFarX ?? segShoreX + 8));
  const farBase = positions.length / 3;
  for (let r = 0; r <= segZ; r++) {
    const z = lerp(zStart, zEnd, r / segZ);
    const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
    const waterY = mountainPassWaterYAt(z);
    const farStart = cs.centerX + (hw + 355.0) * cs.sec;
    for (let c = 0; c < farCols; c++) {
      const u = c / (farCols - 1);
      const wx = farStart + Math.pow(u, 1.24) * 430.0;
      const relH = sampleFarShoreRelH(wx, z, u);
      const wy = waterY + relH;
      positions.push(wx, wy, z);
      uvs.push(wx * 0.04, -z * 0.04);
      const grassH = clamp01(1 - smoothstep(42.0, 128.0, relH));
      colors.push(1.0, grassH * 0.85, u < 0.09 ? 0.78 : 0.08);
    }
  }
  for (let r = 0; r < segZ; r++) {
    for (let c = 0; c < farCols - 1; c++) {
      const a = farBase + r * farCols + c;
      const b = a + 1;
      const d = a + farCols;
      const e = d + 1;
      // CCW upward (+Y) winding
      indices.push(a, b, d, b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export function buildMountainPassLakeWaterGeo(
  zStart: number,
  zEnd: number,
  segZ: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const segW = 8;

  for (let r = 0; r <= segZ; r++) {
    const z = lerp(zStart, zEnd, r / segZ);
    const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
    const waterY = mountainPassWaterYAt(z);
    const shoreX = cs.centerX + (MOUNTAIN_PASS_ROAD_HALF_WIDTH + 6.5) * cs.sec;
    const farX = shoreX + 410;
    for (let c = 0; c <= segW; c++) {
      const u = c / segW;
      const wx = lerp(shoreX, farX, Math.pow(u, 1.55));
      positions.push(wx, waterY, z);
      uvs.push(wx * 0.06, -z * 0.06);
      // Subtle shallow coastal teal -> deeper sapphire gradient -> distant shore shallow
      const deep = Math.sin(u * Math.PI);
      colors.push(lerp(0.55, 0.16, deep), lerp(0.86, 0.48, deep), lerp(0.88, 0.66, deep));
    }
  }

  const rowStride = segW + 1;
  for (let r = 0; r < segZ; r++) {
    for (let c = 0; c < segW; c++) {
      const a = r * rowStride + c;
      const b = a + 1;
      const d = a + rowStride;
      const e = d + 1;
      // CCW upward (+Y) winding
      indices.push(a, b, d, b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Arched ribbed concrete/shotcrete rock-cut tunnel liner with baked warm-amber sodium-vapor light pools.
 */
export function buildMountainPassTunnelBoreGeo(
  zStart: number,
  zEnd: number,
  segZ: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const arcSegs = 12;
  const pLeft = -MOUNTAIN_PASS_ROAD_HALF_WIDTH - 0.35;
  const pRight = MOUNTAIN_PASS_GUARDRAIL_OFFSET + 0.15;
  const midP = (pLeft + pRight) * 0.5;
  const halfSpan = (pRight - pLeft) * 0.5;
  const wallH = 2.6;
  const totalH = MOUNTAIN_PASS_TUNNEL_HEIGHT;

  for (let r = 0; r <= segZ; r++) {
    const z = lerp(zStart, zEnd, r / segZ);
    const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
    const tun = mountainPassTunnelAt(z);
    // Warm amber sodium-vapor light pools spaced every 28m inside tunnel (zero PointLight cost)
    const lampPhase = Math.abs(Math.sin(((tun.zStart - z) * Math.PI) / 28));
    const lampPool = Math.pow(Math.max(0, 1 - lampPhase), 2.4);
    const portalDaylight = 1 - smoothstep(0, 18, tun.distToNearestPortal);
    const ribShadow = 0.86 + 0.14 * Math.sin(-z * 1.15);

    for (let c = 0; c <= arcSegs; c++) {
      const t = c / arcSegs; // 0 = left base, 0.5 = ceiling crown, 1 = right base
      const theta = Math.PI * (1 - t); // PI -> 0
      const perp = midP + Math.cos(theta) * halfSpan;
      const archY = Math.sin(theta) * (totalH - wallH);
      const yOffset = c === 0 || c === arcSegs ? -0.15 : wallH * Math.min(1, Math.sin(theta) * 2.2 + 0.45) + archY;
      const wx = cs.centerX + perp * cs.sec;
      const wy = cs.roadY + perp * cs.bank + yOffset;
      positions.push(wx, wy, z);
      uvs.push(t * 2.2, -z * 0.18);

      const crownProximity = Math.sin(theta);
      const warmAmber = lampPool * (0.42 + 0.58 * crownProximity);
      const baseRock = (0.32 + 0.24 * portalDaylight) * ribShadow;
      // Warm amber-orange (#ff9922 / #ff6b00) sodium-vapor wash along the vault ceiling & walls
      const cr = clamp01(baseRock * 0.88 + warmAmber * 0.90);
      const cg = clamp01(baseRock * 0.86 + warmAmber * 0.48);
      const cb = clamp01(baseRock * 0.92 + warmAmber * 0.11 + portalDaylight * 0.18);
      colors.push(cr, cg, cb);
    }
  }

  const cols = arcSegs + 1;
  for (let r = 0; r < segZ; r++) {
    for (let c = 0; c < arcSegs; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Overburden alpine rock & moss mountain roof bridging cleanly ABOVE the tunnel crown
 * (never dipping across the portal opening) and anchored deep into the left mountain wall
 * and outer shoulder (-10m below road level) so zero floating gaps appear.
 */
export function buildMountainPassTunnelOverburdenGeo(
  zStart: number,
  zEnd: number,
  segZ: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const roofPerps = [-26.0, -18.0, -12.0, -7.2, 0.0, 5.2, 8.6, 10.6];
  const cols = roofPerps.length;

  for (let r = 0; r <= segZ; r++) {
    const z = lerp(zStart, zEnd, r / segZ);
    const cs = mountainPassCrossSection(mountainPassCenterX(z), z);
    for (let c = 0; c < cols; c++) {
      const perp = roofPerps[c];
      const wx = cs.centerX + perp * cs.sec;
      const naturalGround = mountainPassGroundHeight(wx, z);
      let wy: number;
      if (c === cols - 1) {
        // Outer rock skirt anchors deep below the right road shoulder (-10m)
        wy = cs.roadY - 10.0;
      } else if (c === cols - 2) {
        // Just outside the tunnel outer wall, drape smoothly from crown height toward shoulder rock
        wy = cs.roadY + MOUNTAIN_PASS_TUNNEL_HEIGHT * 0.52 + perlin2D(wx * 0.07, z * 0.07, 457) * 0.6;
      } else if (c <= 1) {
        // Blend cleanly straight into the main left mountain wall height
        wy = Math.max(naturalGround, cs.roadY + MOUNTAIN_PASS_TUNNEL_HEIGHT + 2.8);
      } else {
        // Always stay cleanly ABOVE the vaulted tunnel crown even right at the portal mouth!
        const uArch = clamp01((perp + 12.0) / 20.6);
        const archCrown = Math.sin(uArch * Math.PI) * 3.6;
        const noise = perlin2D(wx * 0.07, z * 0.07, 457) * 0.75;
        const roofMin = cs.roadY + MOUNTAIN_PASS_TUNNEL_HEIGHT + 0.95 + archCrown + noise;
        wy = Math.max(naturalGround, roofMin);
      }
      positions.push(wx, wy, z);
      uvs.push(wx * 0.04, -z * 0.04);
      const isMoss = c >= 2 && c <= 5 ? 0.55 : 0.25;
      colors.push(1.0, isMoss, c >= 6 ? 0.72 : 0.32);
    }
  }

  for (let r = 0; r < segZ; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      indices.push(a, b, d, b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Anchored rock-cut concrete entrance/exit portal arch headwall collar at zPortal.
 * Extends deeply into the main left mountain wall and -10m below both road shoulders
 * so there is zero floating gap on either side.
 */
export function buildMountainPassTunnelPortalGeo(
  zPortal: number,
  isEntrance: boolean
): THREE.BufferGeometry {
  const hw = MOUNTAIN_PASS_ROAD_HALF_WIDTH;
  const pLeftIn = -hw - 0.38;
  const pRightIn = MOUNTAIN_PASS_GUARDRAIL_OFFSET + 0.2;
  const midP = (pLeftIn + pRightIn) * 0.5;
  const innerHalf = (pRightIn - pLeftIn) * 0.5;
  const innerH = MOUNTAIN_PASS_TUNNEL_HEIGHT - 0.05;
  const depth = 3.4;
  const zFront = isEntrance ? zPortal + 0.55 : zPortal - 0.55;
  const zBack = isEntrance ? zPortal - depth : zPortal + depth;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const arcSegs = 14;

  for (let side = 0; side < 2; side++) {
    const zVal = side === 0 ? zFront : zBack;
    const scs = mountainPassCrossSection(mountainPassCenterX(zVal), zVal);
    for (let i = 0; i <= arcSegs; i++) {
      const t = i / arcSegs; // 0 = left base, 0.5 = crown, 1 = right base
      const theta = Math.PI * (1 - t);
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Inner hollow tunnel opening profile (extends down -0.4m below road surface)
      const pIn = midP + cosT * innerHalf;
      const yIn =
        scs.roadY +
        pIn * scs.bank +
        (i === 0 || i === arcSegs ? -0.4 : 2.55 + sinT * (innerH - 2.55));
      positions.push(scs.centerX + pIn * scs.sec, yIn, zVal);
      uvs.push(t * 2.0, side);
      colors.push(0.62, 0.63, 0.65); // Reinforced concrete arch ring

      // Outer anchored rock-wall collar (blends far into left mountain wall & -10m below ground!)
      const leftAnchor = smoothstep(0.45, 0.0, t);
      const rightAnchor = smoothstep(0.55, 1.0, t);
      const pOutBase = midP + cosT * (innerHalf + 2.4);
      const pOut = pOutBase - leftAnchor * 15.5 + rightAnchor * 1.4;
      const wxOut = scs.centerX + pOut * scs.sec;
      const crag = perlin2D(wxOut * 0.14, zVal * 0.14, 719) * 0.85;
      const yOut =
        i === 0 || i === arcSegs
          ? scs.roadY - 10.0
          : Math.max(
              scs.roadY + pOut * scs.bank + 2.8 + sinT * (innerH + 2.4) + crag,
              leftAnchor > 0.25 ? scs.roadY + 7.5 + leftAnchor * 6.5 + crag : scs.roadY + 2.2
            );
      positions.push(wxOut, yOut, zVal);
      uvs.push(wxOut * 0.06, yOut * 0.06);
      // Blend concrete ring into weathered alpine granite on the outer anchored wing
      const rockMix = clamp01(leftAnchor * 0.9 + (1 - Math.abs(t - 0.5) * 2) * 0.25);
      colors.push(lerp(0.56, 0.34, rockMix), lerp(0.57, 0.35, rockMix), lerp(0.59, 0.36, rockMix));
    }
  }

  const ringStride = (arcSegs + 1) * 2;
  for (let i = 0; i < arcSegs; i++) {
    const f0 = i * 2;
    const f1 = f0 + 1;
    const f2 = f0 + 2;
    const f3 = f0 + 3;
    const b0 = ringStride + f0;
    const b1 = ringStride + f1;
    const b2 = ringStride + f2;
    const b3 = ringStride + f3;
    // Front ring face
    indices.push(f0, f1, f2, f1, f3, f2);
    // Outer rock hood
    indices.push(f1, b1, f3, b1, b3, f3);
    // Inner soffit
    indices.push(f0, f2, b0, f2, b2, b0);
    // Back ring face
    indices.push(b0, b2, b1, b1, b2, b3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
