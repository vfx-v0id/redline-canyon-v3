import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

interface MeshAccumulator {
  positions: number[];
  colors: number[];
  indices: number[];
}

function appendIndexedTriangles(
  acc: MeshAccumulator,
  verts: ReadonlyArray<number>,
  cols: ReadonlyArray<number>,
  tris: ReadonlyArray<number>
): void {
  const base = acc.positions.length / 3;
  for (let i = 0; i < verts.length; i++) acc.positions.push(verts[i]);
  for (let i = 0; i < cols.length; i++) acc.colors.push(cols[i]);
  for (let i = 0; i < tris.length; i++) acc.indices.push(base + tris[i]);
}

function appendBufferGeo(
  acc: MeshAccumulator,
  geo: THREE.BufferGeometry,
  colorFn: (x: number, y: number, z: number) => THREE.Color
): void {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  const pos = nonIdx.attributes.position as THREE.BufferAttribute;
  const base = acc.positions.length / 3;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const c = colorFn(x, y, z);
    acc.positions.push(x, y, z);
    acc.colors.push(c.r, c.g, c.b);
    acc.indices.push(base + i);
  }
  if (nonIdx !== geo) nonIdx.dispose();
  geo.dispose();
}

/**
 * Normalizes geometries into matching non-indexed BufferGeometries with position, normal, uv, and color
 * before calling Three.js mergeGeometries so merged batches never drop attributes or return null.
 */
export function safeMergeGeometries(
  parts: THREE.BufferGeometry[],
  disposeInputs = true
): THREE.BufferGeometry {
  const normalized: THREE.BufferGeometry[] = [];
  for (let p = 0; p < parts.length; p++) {
    const src = parts[p];
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (!g.attributes.normal) {
      g.computeVertexNormals();
    }
    const count = (g.attributes.position as THREE.BufferAttribute).count;
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (!g.attributes.color) {
      const cols = new Float32Array(count * 3);
      cols.fill(1);
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    normalized.push(g);
    if (disposeInputs) src.dispose();
  }
  const merged = mergeGeometries(normalized, false);
  for (let i = 0; i < normalized.length; i++) normalized[i].dispose();
  if (!merged) {
    return new THREE.BoxGeometry(1, 1, 1);
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Builds a sculpted 3D drooping, feathered palm frond:
 * tapered arched V-shaped central midrib spine + 18 pairs of individual angled, folded,
 * gently drooping 3D leaflet blades with baked base-to-tip vertex color shading.
 * Pivot sits at (0, 0, 0), extending outward along +Z (length ≈ 5.4m).
 */
export function buildSculpted3DPalmFrondGeo(): THREE.BufferGeometry {
  const acc: MeshAccumulator = { positions: [], colors: [], indices: [] };
  const length = 5.4;
  const midribSegs = 12;

  const spinePoint = (t: number) => ({
    y: Math.sin(t * Math.PI * 0.86) * 0.88 - t * t * 2.15,
    z: t * length,
  });
  const spineTangentY = (t: number) => {
    const a = spinePoint(Math.max(0, t - 0.02));
    const b = spinePoint(Math.min(1, t + 0.02));
    const dy = b.y - a.y;
    const dz = Math.max(0.0001, b.z - a.z);
    return dy / dz;
  };

  const cStemBase = new THREE.Color('#4d6b24');
  const cStemTip = new THREE.Color('#6c9430');
  const cLeafInner = new THREE.Color('#254f1a');
  const cLeafMid = new THREE.Color('#4d8e2c');
  const cLeafTip = new THREE.Color('#7db844');
  const cTmp = new THREE.Color();

  // 1. Arched tapered 3D V-shaped central midrib spine
  const spineBaseVerts: number[] = [];
  const spineCols: number[] = [];
  const spineTris: number[] = [];
  for (let i = 0; i <= midribSegs; i++) {
    const t = i / midribSegs;
    const p = spinePoint(t);
    const halfW = 0.085 * (1 - t * 0.82) + 0.012;
    const ridgeH = 0.075 * (1 - t * 0.8) + 0.01;
    spineBaseVerts.push(-halfW, p.y, p.z, 0, p.y + ridgeH, p.z, halfW, p.y, p.z);
    cTmp.copy(cStemBase).lerp(cStemTip, t);
    for (let k = 0; k < 3; k++) spineCols.push(cTmp.r, cTmp.g, cTmp.b);
    if (i < midribSegs) {
      const a = i * 3;
      const b = a + 3;
      spineTris.push(
        a + 0, b + 0, a + 1, a + 1, b + 0, b + 1,
        a + 1, b + 1, a + 2, a + 2, b + 1, b + 2,
        a + 0, a + 2, b + 0, b + 0, a + 2, b + 2
      );
    }
  }
  appendIndexedTriangles(acc, spineBaseVerts, spineCols, spineTris);

  // 2. 18 pairs of individually sculpted, V-folded, drooping 3D leaflet blades
  const pairs = 18;
  for (let i = 0; i < pairs; i++) {
    const t = 0.1 + (i / (pairs - 1)) * 0.86;
    const root = spinePoint(t);
    const slope = spineTangentY(t);
    const envelope = Math.sin(Math.pow((t - 0.05) / 0.96, 0.72) * Math.PI);
    const bladeLen = 0.42 + envelope * 1.18;
    const bladeWidth = 0.095 + envelope * 0.065;
    const forwardSweep = 0.34 + t * 0.56;

    for (const side of [-1, 1]) {
      const j = hash1(i * 13.7 + side * 4.1);
      const len = bladeLen * (0.9 + j * 0.18);
      const lift = (0.18 - t * 0.24) + (j - 0.5) * 0.06;
      const droop = 0.38 + t * 0.42 + j * 0.14;

      const rootZ = root.z;
      const rootY = root.y + 0.02;
      const rootX = side * (0.04 * (1 - t * 0.6));

      const midX = side * (len * 0.52);
      const midY = rootY + lift * len * 0.5 + slope * 0.08;
      const midZ = rootZ + forwardSweep * len * 0.34;

      const tipX = side * (len * 0.96);
      const tipY = midY - droop * len * 0.55;
      const tipZ = rootZ + forwardSweep * len * 0.82;

      const verts = [
        rootX, rootY, rootZ - bladeWidth * 0.36,
        rootX, rootY + 0.015, rootZ + bladeWidth * 0.36,
        midX, midY - 0.028, midZ - bladeWidth * 0.54,
        midX, midY + 0.042, midZ,
        midX, midY - 0.028, midZ + bladeWidth * 0.54,
        tipX, tipY, tipZ,
      ];
      cTmp.copy(cLeafInner).lerp(cLeafMid, 0.28 + j * 0.18);
      const r0 = cTmp.r, g0 = cTmp.g, b0 = cTmp.b;
      cTmp.copy(cLeafMid).lerp(cLeafTip, 0.32 + t * 0.35);
      const r1 = cTmp.r, g1 = cTmp.g, b1 = cTmp.b;
      cTmp.copy(cLeafTip).multiplyScalar(0.95 + j * 0.12);
      const r2 = cTmp.r, g2 = cTmp.g, b2 = cTmp.b;

      const cols = [
        r0, g0, b0,
        r0, g0, b0,
        r1 * 0.88, g1 * 0.9, b1 * 0.88,
        r1, g1, b1,
        r1 * 0.88, g1 * 0.9, b1 * 0.88,
        r2, g2, b2,
      ];
      const tris = [
        0, 2, 3,
        0, 3, 1,
        1, 3, 4,
        2, 5, 3,
        3, 5, 4,
      ];
      appendIndexedTriangles(acc, verts, cols, tris);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(acc.positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(acc.colors, 3));
  geo.setIndex(acc.indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds a bushy, volumetric 3D multi-stem shrub cluster (curved woody stems + organic
 * layered faceted foliage clump lobes with baked core-to-tip ambient occlusion vertex colors).
 * Roots extend slightly below y=0 so shrubs stay firmly anchored on sloped terrain.
 */
export function buildVolumetric3DShrubGeo(variant: 'desert' | 'oasis'): THREE.BufferGeometry {
  const acc: MeshAccumulator = { positions: [], colors: [], indices: [] };
  const isOasis = variant === 'oasis';
  const branchCount = isOasis ? 6 : 5;
  const stemColor = new THREE.Color(isOasis ? '#4a3d28' : '#63533a');
  const innerLeaf = new THREE.Color(isOasis ? '#154720' : '#3c4923');
  const midLeaf = new THREE.Color(isOasis ? '#267836' : '#5e7037');
  const outerLeaf = new THREE.Color(isOasis ? '#47a64d' : '#859657');
  const baseRadius = isOasis ? 1.55 : 0.98;
  const baseHeight = isOasis ? 1.95 : 1.08;
  const tmpColor = new THREE.Color();

  for (let b = 0; b < branchCount; b++) {
    const ang = (b / branchCount) * Math.PI * 2 + (hash1(b * 7.3) - 0.5) * 0.45;
    const reach = baseRadius * (0.45 + hash1(b * 11.9) * 0.25);
    const stemH = baseHeight * (0.55 + hash1(b * 5.7) * 0.28);
    const rBot = isOasis ? 0.085 : 0.055;
    const rTop = rBot * 0.42;
    const cyl = new THREE.CylinderGeometry(rTop, rBot, stemH, 5, 1);
    cyl.translate(0, stemH * 0.5 - 0.16, 0);
    const tilt = 0.38 + hash1(b * 3.1) * 0.28;
    cyl.rotateZ(tilt);
    cyl.rotateY(ang);
    appendBufferGeo(acc, cyl, () => stemColor);

    const tipX = Math.cos(ang) * reach * 0.72;
    const tipZ = -Math.sin(ang) * reach * 0.72;
    const tipY = stemH * 0.78;
    const lobeCount = 2;
    for (let l = 0; l < lobeCount; l++) {
      const seed = b * 19.3 + l * 7.1 + (isOasis ? 5.0 : 0.0);
      const lobeR = baseRadius * (l === 0 ? 0.46 : 0.35) * (0.86 + hash1(seed) * 0.28);
      const lobe = new THREE.IcosahedronGeometry(lobeR, 1);
      const lPos = lobe.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < lPos.count; i++) {
        let vx = lPos.getX(i);
        let vy = lPos.getY(i);
        let vz = lPos.getZ(i);
        const bump =
          0.78 +
          0.32 * Math.sin(vx * 5.2 + vy * 3.8 + seed) * Math.cos(vz * 4.9 - seed * 0.7) +
          0.14 * Math.sin(vy * 8.4 - vx * 6.1 + seed * 1.3);
        vx *= bump * 1.18;
        vy *= bump * 0.82;
        vz *= bump * 1.14;
        lPos.setXYZ(i, vx, vy, vz);
      }
      const offAng = ang + (l === 0 ? 0.2 : -0.55);
      const ox = tipX + Math.cos(offAng) * (l === 0 ? 0.14 : lobeR * 0.68);
      const oy = tipY + (l === 0 ? 0.12 : lobeR * 0.42);
      const oz = tipZ + Math.sin(offAng) * (l === 0 ? 0.14 : lobeR * 0.68);
      lobe.translate(ox, oy, oz);
      appendBufferGeo(acc, lobe, (x, y, z) => {
        const normH = Math.max(0, Math.min(1, y / (baseHeight * 1.15)));
        const radial = Math.min(1, Math.hypot(x, z) / (baseRadius * 1.05));
        const sunAO = normH * 0.68 + radial * 0.32;
        if (sunAO < 0.48) {
          return tmpColor.copy(innerLeaf).lerp(midLeaf, sunAO / 0.48);
        }
        return tmpColor.copy(midLeaf).lerp(outerLeaf, (sunAO - 0.48) / 0.52);
      });
    }
  }

  const coreR = baseRadius * 0.58;
  const coreGeo = new THREE.IcosahedronGeometry(coreR, 1);
  const cPos = coreGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cPos.count; i++) {
    let vx = cPos.getX(i);
    let vy = cPos.getY(i);
    let vz = cPos.getZ(i);
    const bump = 0.8 + 0.28 * Math.cos(vx * 4.5 + vz * 4.1) * Math.sin(vy * 5.2 + 1.4);
    cPos.setXYZ(i, vx * bump * 1.24, vy * bump * 0.84, vz * bump * 1.22);
  }
  coreGeo.translate(0, baseHeight * 0.72, 0);
  appendBufferGeo(acc, coreGeo, (x, y, z) => {
    const normH = Math.max(0, Math.min(1, y / (baseHeight * 1.2)));
    const radial = Math.min(1, Math.hypot(x, z) / (baseRadius * 0.85));
    const sunAO = normH * 0.72 + radial * 0.28;
    return tmpColor.copy(innerLeaf).lerp(outerLeaf, sunAO);
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(acc.positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(acc.colors, 3));
  geo.setIndex(acc.indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Curved multi-blade 3D grass tufts (NO crossed X-cards):
 * each blade tapers in width, arcs outward along a quadratic curve, and bakes root-to-tip AO.
 */
export function build3DGrassTuftGeo(variant: 'desert' | 'oasis' | 'alpine'): THREE.BufferGeometry {
  const acc: MeshAccumulator = { positions: [], colors: [], indices: [] };
  const bladeCount = variant === 'alpine' ? 8 : variant === 'oasis' ? 7 : 6;
  const baseH = variant === 'alpine' ? 0.76 : variant === 'oasis' ? 1.05 : 0.92;
  const baseW = variant === 'desert' ? 0.14 : 0.125;

  const cRoot = new THREE.Color(
    variant === 'alpine' ? '#48523d' : variant === 'oasis' ? '#25521d' : '#634824'
  );
  const cMid = new THREE.Color(
    variant === 'alpine' ? '#828e72' : variant === 'oasis' ? '#4a8f34' : '#a87d36'
  );
  const cTip = new THREE.Color(
    variant === 'alpine' ? '#eef4dc' : variant === 'oasis' ? '#82c852' : '#d6a84c'
  );

  for (let b = 0; b < bladeCount; b++) {
    const j = hash1(b * 17.3 + (variant === 'desert' ? 3.1 : variant === 'oasis' ? 9.7 : 15.2));
    const ang = (b / bladeCount) * Math.PI * 2 + (j - 0.5) * 0.42;
    const tilt = (0.34 + j * 0.45) * baseH;
    const h = baseH * (0.76 + j * 0.44);
    const hw = baseW * 0.5 * (0.85 + j * 0.3);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const rx = -sa * hw;
    const rz = ca * hw;

    // Arch mid-station & outward drooping tip
    const midOut = tilt * 0.42;
    const midY = h * 0.54;
    const tipOut = tilt;
    const tipY = h * (0.94 - j * 0.14);
    const fold = 0.032; // slight V-fold normal ridge so sunlight glints across blades

    const verts = [
      -rx, -0.06, -rz,
      0, -0.06, 0,
      rx, -0.06, rz,
      ca * midOut - rx * 0.58, midY, sa * midOut - rz * 0.58,
      ca * (midOut + fold), midY + 0.025, sa * (midOut + fold),
      ca * midOut + rx * 0.58, midY, sa * midOut + rz * 0.58,
      ca * tipOut, tipY, sa * tipOut,
    ];
    const cols = [
      cRoot.r, cRoot.g, cRoot.b,
      cRoot.r, cRoot.g, cRoot.b,
      cRoot.r, cRoot.g, cRoot.b,
      cMid.r, cMid.g, cMid.b,
      cMid.r * 1.06, cMid.g * 1.06, cMid.b * 1.04,
      cMid.r, cMid.g, cMid.b,
      cTip.r, cTip.g, cTip.b,
    ];
    const tris = [
      0, 1, 4, 0, 4, 3,
      1, 2, 5, 1, 5, 4,
      3, 4, 6, 4, 5, 6,
    ];
    appendIndexedTriangles(acc, verts, cols, tris);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(acc.positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(acc.colors, 3));
  geo.setIndex(acc.indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Helper to build a curved tapered 3D trunk/limb section using TubeGeometry
 * with baked bark gradient colors.
 */
function buildCurvedBranchGeo(
  points: THREE.Vector3[],
  rBottom: number,
  rTop: number,
  tubularSegs: number,
  radialSegs: number
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const tube = new THREE.TubeGeometry(curve, tubularSegs, 1, radialSegs, false);
  const pos = tube.attributes.position as THREE.BufferAttribute;
  const uv = tube.attributes.uv as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const ptTmp = new THREE.Vector3();
  const cDark = new THREE.Color('#2d1b12');
  const cLight = new THREE.Color('#5a3b27');
  const cTmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, uv.getX(i)));
    curve.getPointAt(t, ptTmp);
    const radius = THREE.MathUtils.lerp(rBottom, rTop, t);
    const ox = pos.getX(i) - ptTmp.x;
    const oy = pos.getY(i) - ptTmp.y;
    const oz = pos.getZ(i) - ptTmp.z;
    pos.setXYZ(i, ptTmp.x + ox * radius, ptTmp.y + oy * radius, ptTmp.z + oz * radius);

    cTmp.copy(cDark).lerp(cLight, Math.min(1, t * 0.85 + 0.12));
    cols[i * 3] = cTmp.r;
    cols[i * 3 + 1] = cTmp.g;
    cols[i * 3 + 2] = cTmp.b;
  }
  tube.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  tube.computeVertexNormals();
  return tube;
}

/**
 * Helper to displace an Icosahedron/Dodecahedron into an irregular organic foliage cluster
 * with neutral grayscale core-to-tip ambient occlusion so `instanceColor` tints richly.
 */
function buildFoliageClusterGeo(
  radius: number,
  detail: number,
  seed: number,
  cx: number,
  cy: number,
  cz: number,
  squashY: number,
  treeBaseY: number,
  treeTopY: number,
  useDodecahedron = false
): THREE.BufferGeometry {
  const geo = useDodecahedron
    ? new THREE.DodecahedronGeometry(radius, detail)
    : new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const wobble =
      0.78 +
      0.26 * Math.sin(ang * 3.0 + seed) * Math.cos(y * 1.9 + seed * 0.7) +
      0.16 * Math.sin(x * 2.1 - z * 2.3 + seed * 1.4);
    x = x * wobble * 1.12 + cx;
    y = y * wobble * squashY + cy;
    z = z * wobble * 1.12 + cz;
    pos.setXYZ(i, x, y, z);

    const radial = Math.min(1, Math.hypot(x - cx, z - cz) / Math.max(0.3, radius * 1.15));
    const hNorm = Math.max(0, Math.min(1, (y - treeBaseY) / Math.max(1.0, treeTopY - treeBaseY)));
    const shade = THREE.MathUtils.lerp(0.46, 1.0, 0.52 * hNorm + 0.48 * radial);
    cols[i * 3] = shade;
    cols[i * 3 + 1] = shade;
    cols[i * 3 + 2] = shade;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

export interface AlpineTree3DAssets {
  coniferTrunkGeo: THREE.BufferGeometry;
  coniferCanopyGeo: THREE.BufferGeometry;
  coniferCanopyMidGeo: THREE.BufferGeometry;
  broadleafTrunkGeo: THREE.BufferGeometry;
  broadleafCanopyGeo: THREE.BufferGeometry;
  broadleafCanopyMidGeo: THREE.BufferGeometry;
  lowPolyTrunkGeo: THREE.BufferGeometry;
  lowPolyCanopyGeo: THREE.BufferGeometry;
}

/**
 * Builds true 3D volumetric alpine trees (curved tapered trunks + angled limbs + irregular
 * displaced Icosahedron/Dodecahedron foliage clusters with baked core-to-tip AO, ZERO cones
 * and ZERO 2D crossed X-cards when 3D Foliage is ON), plus lightweight cones when OFF.
 */
export function buildAlpineTree3DAssets(): AlpineTree3DAssets {
  // 1A. Conifer 3D Branched Trunk & Limbs (curved tapered main trunk anchored -1.2m + 6 angled limbs)
  const cTrunkParts: THREE.BufferGeometry[] = [];
  cTrunkParts.push(
    buildCurvedBranchGeo(
      [
        new THREE.Vector3(0, -1.2, 0),
        new THREE.Vector3(0.11, 1.6, 0.06),
        new THREE.Vector3(-0.08, 4.4, -0.09),
        new THREE.Vector3(0.05, 7.6, 0.04),
      ],
      0.38,
      0.08,
      7,
      6
    )
  );
  const coniferBranchSpecs = [
    { y: 2.3, ang: 0.4, len: 1.75, lift: 0.45 },
    { y: 2.7, ang: 2.5, len: 1.65, lift: 0.42 },
    { y: 3.1, ang: 4.5, len: 1.6, lift: 0.48 },
    { y: 4.3, ang: 1.25, len: 1.35, lift: 0.5 },
    { y: 4.8, ang: 3.45, len: 1.3, lift: 0.54 },
    { y: 5.9, ang: 5.5, len: 0.95, lift: 0.52 },
  ];
  for (let i = 0; i < coniferBranchSpecs.length; i++) {
    const b = coniferBranchSpecs[i];
    const ca = Math.cos(b.ang);
    const sa = Math.sin(b.ang);
    cTrunkParts.push(
      buildCurvedBranchGeo(
        [
          new THREE.Vector3(0, b.y, 0),
          new THREE.Vector3(ca * b.len * 0.52, b.y + b.lift * 0.55, sa * b.len * 0.52),
          new THREE.Vector3(ca * b.len, b.y + b.lift, sa * b.len),
        ],
        0.13,
        0.04,
        3,
        4
      )
    );
  }
  const coniferTrunkGeo = safeMergeGeometries(cTrunkParts);

  // 1B. Conifer 3D Irregular Foliage Bough Clusters (strictly displaced Icosahedron/Dodecahedron clusters, NO cones!)
  const cLeafParts: THREE.BufferGeometry[] = [];
  const cLeafMidParts: THREE.BufferGeometry[] = [];
  const cClusters = [
    // Lower spreading boughs
    { cx: 1.35, cy: 2.85, cz: 0.58, r: 1.45, sy: 0.62, dodeca: false },
    { cx: -1.18, cy: 3.15, cz: 0.88, r: 1.4, sy: 0.6, dodeca: true },
    { cx: -0.35, cy: 3.45, cz: -1.32, r: 1.36, sy: 0.64, dodeca: false },
    { cx: 0.15, cy: 3.3, cz: 0.12, r: 1.55, sy: 0.68, dodeca: true },
    // Middle bough whorl
    { cx: 0.46, cy: 4.85, cz: 1.05, r: 1.24, sy: 0.66, dodeca: false },
    { cx: -1.04, cy: 5.2, cz: -0.42, r: 1.22, sy: 0.64, dodeca: true },
    { cx: 0.72, cy: 5.35, cz: -0.82, r: 1.15, sy: 0.66, dodeca: false },
    { cx: -0.05, cy: 5.15, cz: 0.08, r: 1.3, sy: 0.72, dodeca: false },
    // Upper crown & tapered spire cluster
    { cx: 0.48, cy: 6.65, cz: 0.42, r: 0.96, sy: 0.74, dodeca: true },
    { cx: -0.44, cy: 6.85, cz: -0.38, r: 0.94, sy: 0.74, dodeca: false },
    { cx: 0.04, cy: 7.55, cz: 0.02, r: 1.02, sy: 0.92, dodeca: false },
    { cx: 0.02, cy: 8.65, cz: -0.02, r: 0.68, sy: 1.15, dodeca: true },
  ];
  for (let i = 0; i < cClusters.length; i++) {
    const cl = cClusters[i];
    cLeafParts.push(
      buildFoliageClusterGeo(
        cl.r,
        1,
        i * 7.3 + 2.1,
        cl.cx,
        cl.cy,
        cl.cz,
        cl.sy,
        2.0,
        9.4,
        cl.dodeca
      )
    );
    if (i % 2 === 0 || i >= 9) {
      cLeafMidParts.push(
        buildFoliageClusterGeo(
          cl.r * 1.14,
          0,
          i * 7.3 + 2.1,
          cl.cx,
          cl.cy,
          cl.cz,
          cl.sy,
          2.0,
          9.4,
          cl.dodeca
        )
      );
    }
  }
  const coniferCanopyGeo = safeMergeGeometries(cLeafParts);
  const coniferCanopyMidGeo = safeMergeGeometries(cLeafMidParts);

  // 2A. Broadleaf Alpine/Birch 3D Trunk & Forked Limbs (curved trunk + 5 wide-spreading limbs)
  const bTrunkParts: THREE.BufferGeometry[] = [];
  bTrunkParts.push(
    buildCurvedBranchGeo(
      [
        new THREE.Vector3(0, -1.2, 0),
        new THREE.Vector3(-0.14, 1.35, 0.08),
        new THREE.Vector3(0.12, 3.25, -0.08),
        new THREE.Vector3(0.04, 4.9, 0.05),
      ],
      0.34,
      0.14,
      6,
      6
    )
  );
  const broadleafLimbs = [
    { startY: 2.8, ang: 0.2, reach: 1.95, endY: 4.85 },
    { startY: 3.1, ang: 1.85, reach: 2.05, endY: 5.15 },
    { startY: 3.3, ang: 3.35, reach: 1.88, endY: 4.95 },
    { startY: 3.6, ang: 4.95, reach: 1.92, endY: 5.3 },
    { startY: 4.2, ang: 0.95, reach: 1.1, endY: 6.3 },
  ];
  for (let i = 0; i < broadleafLimbs.length; i++) {
    const l = broadleafLimbs[i];
    const ca = Math.cos(l.ang);
    const sa = Math.sin(l.ang);
    bTrunkParts.push(
      buildCurvedBranchGeo(
        [
          new THREE.Vector3(0.04, l.startY, 0),
          new THREE.Vector3(ca * l.reach * 0.56, (l.startY + l.endY) * 0.52, sa * l.reach * 0.56),
          new THREE.Vector3(ca * l.reach, l.endY, sa * l.reach),
        ],
        0.16,
        0.05,
        3,
        4
      )
    );
  }
  const broadleafTrunkGeo = safeMergeGeometries(bTrunkParts);

  // 2B. Broadleaf 3D Multi-Cluster Crown (irregular displaced foliage puffs seated on forked limbs)
  const bLeafParts: THREE.BufferGeometry[] = [];
  const bLeafMidParts: THREE.BufferGeometry[] = [];
  const bClusters = [
    { cx: 1.75, cy: 5.15, cz: 0.4, r: 1.48, sy: 0.78, dodeca: false },
    { cx: -0.5, cy: 5.4, cz: 1.82, r: 1.54, sy: 0.76, dodeca: true },
    { cx: -1.78, cy: 5.2, cz: -0.35, r: 1.45, sy: 0.8, dodeca: false },
    { cx: 0.42, cy: 5.55, cz: -1.74, r: 1.48, sy: 0.78, dodeca: true },
    { cx: 0.75, cy: 6.55, cz: 0.86, r: 1.38, sy: 0.82, dodeca: false },
    { cx: -0.78, cy: 6.7, cz: -0.68, r: 1.36, sy: 0.84, dodeca: true },
    { cx: 0.04, cy: 7.25, cz: 0.05, r: 1.62, sy: 0.86, dodeca: false },
  ];
  for (let i = 0; i < bClusters.length; i++) {
    const cl = bClusters[i];
    bLeafParts.push(
      buildFoliageClusterGeo(
        cl.r,
        1,
        i * 11.7 + 4.3,
        cl.cx,
        cl.cy,
        cl.cz,
        cl.sy,
        3.8,
        8.6,
        cl.dodeca
      )
    );
    if (i % 2 === 0 || i === 6) {
      bLeafMidParts.push(
        buildFoliageClusterGeo(
          cl.r * 1.12,
          0,
          i * 11.7 + 4.3,
          cl.cx,
          cl.cy,
          cl.cz,
          cl.sy,
          3.8,
          8.6,
          cl.dodeca
        )
      );
    }
  }
  const broadleafCanopyGeo = safeMergeGeometries(bLeafParts);
  const broadleafCanopyMidGeo = safeMergeGeometries(bLeafMidParts);

  // 3. Lightweight low-poly trees when 'Better Foliage' / '3D Foliage' toggle is OFF
  const lowTrunk = new THREE.CylinderGeometry(0.18, 0.3, 3.8, 4, 1);
  lowTrunk.translate(0, 1.1, 0);
  const ltPos = lowTrunk.attributes.position as THREE.BufferAttribute;
  const ltCol = new Float32Array(ltPos.count * 3);
  for (let i = 0; i < ltPos.count; i++) {
    ltCol[i * 3] = 0.24;
    ltCol[i * 3 + 1] = 0.15;
    ltCol[i * 3 + 2] = 0.1;
  }
  lowTrunk.setAttribute('color', new THREE.BufferAttribute(ltCol, 3));
  const lowPolyTrunkGeo = safeMergeGeometries([lowTrunk]);

  const lowCone = new THREE.ConeGeometry(2.35, 7.2, 4, 1);
  lowCone.translate(0, 5.5, 0);
  const lcPos = lowCone.attributes.position as THREE.BufferAttribute;
  const lcCol = new Float32Array(lcPos.count * 3);
  for (let i = 0; i < lcPos.count; i++) {
    const t = THREE.MathUtils.clamp((lcPos.getY(i) - 2.0) / 7.0, 0, 1);
    const v = THREE.MathUtils.lerp(0.56, 1.0, t);
    lcCol[i * 3] = v;
    lcCol[i * 3 + 1] = v;
    lcCol[i * 3 + 2] = v;
  }
  lowCone.setAttribute('color', new THREE.BufferAttribute(lcCol, 3));
  const lowPolyCanopyGeo = safeMergeGeometries([lowCone]);

  return {
    coniferTrunkGeo,
    coniferCanopyGeo,
    coniferCanopyMidGeo,
    broadleafTrunkGeo,
    broadleafCanopyGeo,
    broadleafCanopyMidGeo,
    lowPolyTrunkGeo,
    lowPolyCanopyGeo,
  };
}
