import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * Creates a beveled RoundedBoxGeometry matching exact outer dimensions (w, h, d).
 * Clamps radius safely below half the smallest dimension so thin slats, stripes,
 * and trim panels never invert or self-intersect.
 */
export function roundedBox(
  w: number,
  h: number,
  d: number,
  radius?: number,
  segments = 3
): THREE.BufferGeometry {
  const minDim = Math.min(Math.abs(w), Math.abs(h), Math.abs(d));
  const targetRadius = radius ?? minDim * 0.16;
  const safeRadius = Math.max(0.0005, Math.min(targetRadius, minDim * 0.44));
  const geo = new RoundedBoxGeometry(w, h, d, segments, safeRadius);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a chunky, rounded off-road tire carcass using LatheGeometry rotated
 * onto the X wheel axle so sidewalls bulge softly and shoulders curve naturally
 * while matching the exact outer `radius` and `width`.
 */
export function createChunkyTireGeometry(
  radius: number,
  width: number,
  rimRatio = 0.54,
  radialSegments = 36
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const rimR = radius * rimRatio;
  const midSideR = THREE.MathUtils.lerp(rimR, radius, 0.46);
  const shoulderR = radius * 0.945;
  const crownR = radius * 0.992;

  const profile: THREE.Vector2[] = [
    new THREE.Vector2(rimR * 0.95, -hw * 0.72),
    new THREE.Vector2(rimR * 1.04, -hw * 0.88),
    new THREE.Vector2(midSideR, -hw * 1.0),
    new THREE.Vector2(radius * 0.84, -hw * 1.01),
    new THREE.Vector2(shoulderR, -hw * 0.88),
    new THREE.Vector2(radius * 0.98, -hw * 0.68),
    new THREE.Vector2(crownR, -hw * 0.34),
    new THREE.Vector2(radius, 0),
    new THREE.Vector2(crownR, hw * 0.34),
    new THREE.Vector2(radius * 0.98, hw * 0.68),
    new THREE.Vector2(shoulderR, hw * 0.88),
    new THREE.Vector2(radius * 0.84, hw * 1.01),
    new THREE.Vector2(midSideR, hw * 1.0),
    new THREE.Vector2(rimR * 1.04, hw * 0.88),
    new THREE.Vector2(rimR * 0.95, hw * 0.72),
    new THREE.Vector2(rimR * 0.95, -hw * 0.72),
  ];

  const geo = new THREE.LatheGeometry(profile, radialSegments);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth deep-dish alloy rim barrel with rolled outer and inner lip beads
 * oriented along the X wheel axle.
 */
export function createRoundedRimBarrelGeometry(
  rimRadius: number,
  width: number,
  radialSegments = 32
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(rimRadius * 0.84, -hw * 0.96),
    new THREE.Vector2(rimRadius * 1.0, -hw * 0.96),
    new THREE.Vector2(rimRadius * 1.02, -hw * 0.82),
    new THREE.Vector2(rimRadius * 0.93, -hw * 0.62),
    new THREE.Vector2(rimRadius * 0.88, 0),
    new THREE.Vector2(rimRadius * 0.93, hw * 0.62),
    new THREE.Vector2(rimRadius * 1.02, hw * 0.82),
    new THREE.Vector2(rimRadius * 1.0, hw * 0.96),
    new THREE.Vector2(rimRadius * 0.84, hw * 0.96),
    new THREE.Vector2(rimRadius * 0.84, -hw * 0.96),
  ];

  const geo = new THREE.LatheGeometry(profile, radialSegments);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Higher-segment smooth cylinder with recomputed smooth vertex normals.
 */
export function smoothCylinder(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  radialSegments = 16,
  heightSegments = 1,
  openEnded = false,
  thetaStart = 0,
  thetaLength = Math.PI * 2
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(
    radiusTop,
    radiusBottom,
    height,
    radialSegments,
    heightSegments,
    openEnded,
    thetaStart,
    thetaLength
  );
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth capsule helper with recomputed smooth normals for organic rider limbs
 * and rounded hardware housings.
 */
export function smoothCapsule(
  radius: number,
  length: number,
  capSegments = 10,
  radialSegments = 18
): THREE.BufferGeometry {
  const geo = new THREE.CapsuleGeometry(radius, length, capSegments, radialSegments);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth torus helper with higher segment counts so beadlocks, coil springs,
 * exhaust tips, and steering rims reflect continuous curved highlights.
 */
export function smoothTorus(
  radius: number,
  tube: number,
  radialSegments = 12,
  tubularSegments = 32,
  arc = Math.PI * 2
): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(radius, tube, radialSegments, tubularSegments, arc);
  geo.computeVertexNormals();
  return geo;
}
