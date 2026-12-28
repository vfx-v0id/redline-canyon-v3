import * as THREE from 'three';
import type { BuggyLivery } from './types';
import type { BuggyRig } from './buggy';
import { createNumberPlateTexture, type ProceduralTextureSet } from './textures';
import { applyFresnelRim, applySubsurfaceScattering, createAnimatedFireMaterial } from './sss';
import { roundedBox, smoothCapsule, smoothCylinder, smoothTorus } from './vehicleGeometry';

const FRONT_WHEEL_R = 0.49;
const REAR_WHEEL_R = 0.49;
const FRONT_WHEEL_W = 0.19;
const REAR_WHEEL_W = 0.26;
const FRONT_Z = -1.13;
const REAR_Z = 0.68;
const FORK_RAKE = 0.38;

/**
 * Analytical law-of-cosines Two-Bone Inverse Kinematics solver.
 * Solves exact joint position `outJoint` so |outJoint - root| === len1 and |target - outJoint| === len2.
 */
function solveTwoBoneIK(
  root: THREE.Vector3,
  target: THREE.Vector3,
  len1: number,
  len2: number,
  poleHint: THREE.Vector3,
  outJoint: THREE.Vector3,
  outClampedTarget?: THREE.Vector3
): void {
  const dir = new THREE.Vector3().subVectors(target, root);
  const rawDist = dir.length();
  const minDist = Math.abs(len1 - len2) + 0.008;
  const maxDist = len1 + len2 - 0.006;
  const dist = THREE.MathUtils.clamp(rawDist, minDist, maxDist);

  if (rawDist > 1e-5) {
    dir.divideScalar(rawDist);
  } else {
    dir.set(0, -1, 0);
  }

  if (outClampedTarget) {
    outClampedTarget.copy(root).addScaledVector(dir, dist);
  }

  const cosAlpha = THREE.MathUtils.clamp(
    (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist),
    -1,
    1
  );
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  const bend = poleHint.clone().addScaledVector(dir, -poleHint.dot(dir));
  if (bend.lengthSq() < 1e-6) {
    bend.set(0, 0, -1).addScaledVector(dir, -dir.z);
  }
  bend.normalize();

  outJoint
    .copy(root)
    .addScaledVector(dir, len1 * cosAlpha)
    .addScaledVector(bend, len1 * sinAlpha);
}

/**
 * Bakes subtle vertex Ambient Occlusion darkening along height/depth creases.
 */
function bakeVerticalAO(
  geo: THREE.BufferGeometry,
  minFactor = 0.52,
  maxFactor = 1.0
): THREE.BufferGeometry {
  geo.computeBoundingBox();
  const box = geo.boundingBox;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const minY = box ? box.min.y : -0.5;
  const spanY = box ? Math.max(0.001, box.max.y - box.min.y) : 1.0;

  for (let i = 0; i < pos.count; i++) {
    const yNorm = THREE.MathUtils.clamp((pos.getY(i) - minY) / spanY, 0, 1);
    const ao = THREE.MathUtils.lerp(minFactor, maxFactor, Math.pow(yNorm, 0.72));
    colors[i * 3] = ao;
    colors[i * 3 + 1] = ao * 0.99;
    colors[i * 3 + 2] = ao * 0.98;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Hollow open-rim knobby dirt bike wheel with anodized rim, cross-laced spokes & wave brake rotor.
 * Uses a Lathe profile for the tire carcass so the center rim window remains cleanly open.
 */
function createDirtBikeWheel(
  radius: number,
  width: number,
  tireMat: THREE.MeshStandardMaterial,
  rimMat: THREE.MeshStandardMaterial,
  spokeMat: THREE.MeshStandardMaterial,
  accentMat: THREE.MeshStandardMaterial,
  discMat: THREE.MeshStandardMaterial,
  isRear: boolean
): THREE.Group {
  const wheel = new THREE.Group();
  const hw = width * 0.5;
  const rimR = radius * 0.68;
  const carcassOut = radius * 0.945;

  // Hollow tire carcass cross-section revolved cleanly around the wheel axle (open rim center!)
  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(rimR * 0.98, -hw * 0.66),
    new THREE.Vector2(radius * 0.77, -hw * 0.86),
    new THREE.Vector2(radius * 0.82, -hw * 0.93),
    new THREE.Vector2(radius * 0.89, -hw * 0.85),
    new THREE.Vector2(carcassOut * 0.97, -hw * 0.68),
    new THREE.Vector2(carcassOut * 0.995, -hw * 0.44),
    new THREE.Vector2(carcassOut, -hw * 0.2),
    new THREE.Vector2(carcassOut, hw * 0.2),
    new THREE.Vector2(carcassOut * 0.995, hw * 0.44),
    new THREE.Vector2(carcassOut * 0.97, hw * 0.68),
    new THREE.Vector2(radius * 0.89, hw * 0.85),
    new THREE.Vector2(radius * 0.82, hw * 0.93),
    new THREE.Vector2(radius * 0.77, hw * 0.86),
    new THREE.Vector2(rimR * 0.98, hw * 0.66),
    new THREE.Vector2(rimR * 0.98, -hw * 0.66),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 40);
  tireGeo.computeVertexNormals();
  tireGeo.rotateZ(Math.PI / 2);
  bakeVerticalAO(tireGeo, 0.78, 1.0);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  wheel.add(tire);

  // Staggered beveled off-road knobby tread blocks around tire crown
  const centerLugGeo = roundedBox(width * 0.54, radius * 0.1, radius * 0.13, 0.012, 2);
  const shoulderLugGeo = roundedBox(width * 0.3, radius * 0.095, radius * 0.115, 0.01, 2);
  const lugCount = 20;
  for (let i = 0; i < lugCount; i++) {
    const angle = (i / lugCount) * Math.PI * 2;
    const sinA = Math.sin(angle);
    const cosA = Math.cos(angle);
    const r = carcassOut;
    if (i % 2 === 0) {
      const cLug = new THREE.Mesh(centerLugGeo, tireMat);
      cLug.position.set(0, cosA * r, sinA * r);
      cLug.rotation.x = -angle;
      wheel.add(cLug);
    } else {
      const lLug = new THREE.Mesh(shoulderLugGeo, tireMat);
      lLug.position.set(-width * 0.29, cosA * (r * 0.985), sinA * (r * 0.985));
      lLug.rotation.x = -angle;
      lLug.rotation.z = 0.22;
      const rLug = new THREE.Mesh(shoulderLugGeo, tireMat);
      rLug.position.set(width * 0.29, cosA * (r * 0.985), sinA * (r * 0.985));
      rLug.rotation.x = -angle;
      rLug.rotation.z = -0.22;
      wheel.add(lLug, rLug);
    }
  }

  // Hollow metallic anodized rim hoop + spoke bed
  const rimProfile: THREE.Vector2[] = [
    new THREE.Vector2(rimR * 0.89, -hw * 0.68),
    new THREE.Vector2(rimR * 0.96, -hw * 0.72),
    new THREE.Vector2(rimR * 1.0, -hw * 0.7),
    new THREE.Vector2(rimR * 1.0, hw * 0.7),
    new THREE.Vector2(rimR * 0.96, hw * 0.72),
    new THREE.Vector2(rimR * 0.89, hw * 0.68),
    new THREE.Vector2(rimR * 0.86, 0),
    new THREE.Vector2(rimR * 0.89, -hw * 0.68),
  ];
  const rimGeo = new THREE.LatheGeometry(rimProfile, 40);
  rimGeo.computeVertexNormals();
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.castShadow = true;
  wheel.add(rim);

  // Subtle rim pinstripe accent band
  const pinBandGeo = smoothTorus(rimR * 0.93, 0.012, 10, 36);
  pinBandGeo.rotateY(Math.PI / 2);
  const pinBandL = new THREE.Mesh(pinBandGeo, accentMat);
  pinBandL.position.x = -hw * 0.68;
  const pinBandR = pinBandL.clone();
  pinBandR.position.x = hw * 0.68;
  wheel.add(pinBandL, pinBandR);

  // CNC billet central hub + axle flanges
  const hubGeo = smoothCylinder(radius * 0.145, radius * 0.145, width * 0.86, 24);
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, accentMat);
  const flangeGeo = smoothCylinder(radius * 0.21, radius * 0.21, 0.022, 22);
  flangeGeo.rotateZ(Math.PI / 2);
  const flangeL = new THREE.Mesh(flangeGeo, spokeMat);
  flangeL.position.x = -hw * 0.62;
  const flangeR = flangeL.clone();
  flangeR.position.x = hw * 0.62;
  const axleGeo = smoothCylinder(radius * 0.065, radius * 0.065, width * 1.15, 14);
  axleGeo.rotateZ(Math.PI / 2);
  const axle = new THREE.Mesh(axleGeo, spokeMat);
  wheel.add(hub, flangeL, flangeR, axle);

  // 16 cross-laced metallic wire spokes on each side (clearly visible inside open rim!)
  const spokeCount = 16;
  const hubR = radius * 0.19;
  const spokeTargetR = rimR * 0.89;
  for (let s = 0; s < spokeCount; s++) {
    const a1 = (s / spokeCount) * Math.PI * 2;
    const crossDir = s % 2 === 0 ? 0.34 : -0.34;
    for (const side of [-1, 1]) {
      const pHub = new THREE.Vector3(
        side * hw * 0.62,
        Math.cos(a1) * hubR,
        Math.sin(a1) * hubR
      );
      const pRim = new THREE.Vector3(
        side * hw * 0.1,
        Math.cos(a1 + crossDir) * spokeTargetR,
        Math.sin(a1 + crossDir) * spokeTargetR
      );
      const sVec = new THREE.Vector3().subVectors(pRim, pHub);
      const sLen = sVec.length();
      const sGeo = smoothCylinder(0.0085, 0.0085, sLen, 8);
      const sMesh = new THREE.Mesh(sGeo, spokeMat);
      sMesh.position.copy(pHub).addScaledVector(sVec, 0.5);
      sMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sVec.normalize());
      wheel.add(sMesh);
    }
  }

  // Drilled wave brake rotor with carrier spider arms
  const discR = isRear ? radius * 0.44 : radius * 0.52;
  const discX = isRear ? hw + 0.018 : -(hw + 0.018);
  const discOuterGeo = new THREE.RingGeometry(discR * 0.64, discR, 32);
  discOuterGeo.rotateY(Math.PI / 2);
  const discInnerGeo = new THREE.RingGeometry(radius * 0.15, discR * 0.42, 24);
  discInnerGeo.rotateY(Math.PI / 2);
  const discMatSide = discMat.clone();
  discMatSide.side = THREE.DoubleSide;
  const discOuter = new THREE.Mesh(discOuterGeo, discMatSide);
  discOuter.position.x = discX;
  const discInner = new THREE.Mesh(discInnerGeo, accentMat);
  discInner.position.x = discX;
  wheel.add(discOuter, discInner);

  for (let arm = 0; arm < 5; arm++) {
    const aa = (arm / 5) * Math.PI * 2;
    const carrier = new THREE.Mesh(roundedBox(0.012, discR * 0.34, 0.032, 0.004, 2), spokeMat);
    carrier.position.set(discX, Math.cos(aa) * discR * 0.52, Math.sin(aa) * discR * 0.52);
    carrier.rotation.x = -aa;
    wheel.add(carrier);
  }

  if (isRear) {
    // Rear drive sprocket + bolt ring
    const sprocketGeo = new THREE.RingGeometry(radius * 0.18, radius * 0.39, 28);
    sprocketGeo.rotateY(Math.PI / 2);
    const sprocketMat = spokeMat.clone();
    sprocketMat.side = THREE.DoubleSide;
    const sprocket = new THREE.Mesh(sprocketGeo, sprocketMat);
    sprocket.position.x = -(hw + 0.02);
    wheel.add(sprocket);
  }

  return wheel;
}

function addTubeBetween(
  parent: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
  radialSegments = 14
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const segs = Math.max(12, radialSegments);
  const geo = smoothCylinder(radius, radius, len, segs);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function aimLimbSegment(
  pivot: THREE.Object3D,
  segmentMesh: THREE.Mesh,
  startPoint: THREE.Vector3,
  endPoint: THREE.Vector3
): void {
  const parent = pivot.parent;
  if (!parent) return;
  const startLocal = parent.worldToLocal(startPoint.clone());
  const endLocal = parent.worldToLocal(endPoint.clone());
  const dir = endLocal.clone().sub(startLocal);
  const len = Math.max(0.04, dir.length());
  pivot.position.copy(startLocal);
  pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
  segmentMesh.position.set(0, -len * 0.5, 0);
}

/**
 * Creates a smooth extruded YZ side-profile contoured fairing/fender mesh.
 */
function createContouredProfileMesh(
  points: [number, number][],
  width: number,
  bevelSize: number,
  mat: THREE.Material,
  aoMin = 0.72
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, width - bevelSize * 2),
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 4,
    curveSegments: 14,
  });
  // Extrude is in XY (+Z depth). Rotate around Y by -PI/2 so X -> Z (forward/back) and Z -> -X (centered width).
  geo.translate(0, 0, -(width - bevelSize * 2) * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  bakeVerticalAO(geo, aoMin, 1.0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function createDesertBikeRig(
  livery: BuggyLivery,
  textures: ProceduralTextureSet,
  isPlayer: boolean
): BuggyRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Dynamic lean pivot grounded on tire contact patch line (y = 0)
  const leanGroup = new THREE.Group();
  bodyGroup.add(leanGroup);

  // ── EXACT 5-LAYER PBR MATERIALS WITH SUBTLE BAKED AO SUPPORT ───────────────
  const bodyMat = applyFresnelRim(
    new THREE.MeshPhysicalMaterial({
      color: livery.body,
      map: textures.metalPaintMap,
      normalMap: textures.metalPaintNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: textures.metalPaintRoughness,
      metalnessMap: textures.metalPaintMetalness,
      aoMap: textures.metalPaintAO,
      aoMapIntensity: 1.85,
      envMapIntensity: 0.36,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.4,
      clearcoatRoughness: 0.36,
    }),
    { color: '#ffd58e', intensity: 0.62, power: 3.0 }
  );
  const bodyMatDark = applyFresnelRim(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(livery.body).multiplyScalar(0.74),
      map: textures.metalPaintMap,
      normalMap: textures.metalPaintNormal,
      normalScale: new THREE.Vector2(1.5, 1.5),
      roughnessMap: textures.metalPaintRoughness,
      metalnessMap: textures.metalPaintMetalness,
      aoMap: textures.metalPaintAO,
      aoMapIntensity: 2.0,
      envMapIntensity: 0.3,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.22,
      clearcoatRoughness: 0.48,
    }),
    { color: '#ffca7a', intensity: 0.48, power: 3.2 }
  );
  const accentMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: livery.accent,
      map: textures.metalPaintMap,
      normalMap: textures.metalPaintNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: textures.metalPaintRoughness,
      metalnessMap: textures.metalPaintMetalness,
      aoMap: textures.metalPaintAO,
      aoMapIntensity: 1.75,
      envMapIntensity: 0.42,
      roughness: 1.0,
      metalness: 1.0,
    }),
    { color: '#ffe0a3', intensity: 0.42, power: 3.2 }
  );
  // Toned-down cloth/matte trim material (for jacket folds, helmet peak, gloves — no bloom blowout)
  const bodyMatMatte = new THREE.MeshStandardMaterial({
    color: new THREE.Color(livery.body).multiplyScalar(0.84),
    map: textures.metalPaintMap,
    normalMap: textures.metalPaintNormal,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: textures.metalPaintRoughness,
    aoMap: textures.metalPaintAO,
    aoMapIntensity: 1.9,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.16,
  });
  const cageMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: livery.cage,
      map: textures.rustedSteelMap,
      normalMap: textures.rustedSteelNormal,
      normalScale: new THREE.Vector2(1.55, 1.55),
      roughnessMap: textures.rustedSteelRoughness,
      metalnessMap: textures.rustedSteelMetalness,
      aoMap: textures.rustedSteelAO,
      aoMapIntensity: 1.9,
      envMapIntensity: 0.56,
      roughness: 1.0,
      metalness: 1.0,
    }),
    { color: '#ffd9a0', intensity: 0.5, power: 3.2 }
  );
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: '#1b1d22',
    map: textures.rustedSteelMap,
    normalMap: textures.rustedSteelNormal,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: textures.rustedSteelRoughness,
    metalnessMap: textures.rustedSteelMetalness,
    aoMap: textures.rustedSteelAO,
    aoMapIntensity: 1.95,
    envMapIntensity: 0.42,
    roughness: 0.84,
    metalness: 0.86,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: '#c4ccd6',
    map: textures.rustedSteelMap,
    normalMap: textures.rustedSteelNormal,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: textures.rustedSteelRoughness,
    aoMap: textures.rustedSteelAO,
    aoMapIntensity: 1.65,
    roughness: 0.34,
    metalness: 0.92,
    envMapIntensity: 0.78,
  });
  const engineBronzeMat = new THREE.MeshStandardMaterial({
    color: '#7a6142',
    map: textures.rustedSteelMap,
    normalMap: textures.rustedSteelNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.rustedSteelRoughness,
    aoMap: textures.rustedSteelAO,
    aoMapIntensity: 1.9,
    roughness: 0.46,
    metalness: 0.84,
  });
  const engineBlockMat = new THREE.MeshStandardMaterial({
    color: '#2e3138',
    map: textures.rustedSteelMap,
    normalMap: textures.rustedSteelNormal,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughnessMap: textures.rustedSteelRoughness,
    aoMap: textures.rustedSteelAO,
    aoMapIntensity: 2.1,
    vertexColors: true,
    roughness: 0.65,
    metalness: 0.78,
  });
  const shockMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: livery.shock,
      map: textures.metalPaintMap,
      roughnessMap: textures.metalPaintRoughness,
      metalnessMap: textures.metalPaintMetalness,
      roughness: 0.34,
      metalness: 0.86,
      emissive: livery.shock,
      emissiveIntensity: 0.1,
    }),
    { color: '#ffe3a8', intensity: 0.48, power: 3.0 }
  );
  const forkGoldMat = new THREE.MeshStandardMaterial({
    color: '#cfa03c',
    roughness: 0.28,
    metalness: 0.9,
    envMapIntensity: 0.82,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#232221',
    map: textures.tireTreadMap,
    normalMap: textures.tireTreadNormal,
    normalScale: new THREE.Vector2(1.8, 1.8),
    roughnessMap: textures.tireTreadRoughness,
    aoMap: textures.tireTreadAO,
    aoMapIntensity: 1.8,
    roughness: 0.94,
    metalness: 0.08,
  });
  const rimAnodizedMat = new THREE.MeshStandardMaterial({
    color: '#262930',
    map: textures.rustedSteelMap,
    normalMap: textures.rustedSteelNormal,
    roughness: 0.36,
    metalness: 0.92,
    envMapIntensity: 0.82,
  });
  const seatGripMat = new THREE.MeshStandardMaterial({
    color: '#181716',
    map: textures.tireTreadMap,
    normalMap: textures.tireTreadNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.88,
    metalness: 0.05,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: '#272a32',
    map: textures.metalPaintMap,
    normalMap: textures.metalPaintNormal,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: textures.metalPaintRoughness,
    aoMap: textures.metalPaintAO,
    aoMapIntensity: 1.75,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.14,
  });
  const goggleMat = new THREE.MeshPhysicalMaterial({
    color: '#d97706',
    emissive: '#78350f',
    emissiveIntensity: 0.2,
    roughness: 0.08,
    metalness: 0.7,
    clearcoat: 1.0,
  });
  const exhaustMat = new THREE.MeshStandardMaterial({
    color: '#a3abb6',
    map: textures.rustedSteelMap,
    normalMap: textures.rustedSteelNormal,
    roughness: 0.3,
    metalness: 0.94,
    envMapIntensity: 0.78,
  });
  let numberPlateTex = createNumberPlateTexture(livery.number, livery.body, livery.accent);
  const numberPlateMat = new THREE.MeshStandardMaterial({
    map: numberPlateTex,
    roughness: 0.45,
    metalness: 0.12,
  });
  const headLightMat = new THREE.MeshStandardMaterial({
    color: '#fff7ed',
    map: textures.headlightEmissiveMap,
    emissive: '#ffdf9e',
    emissiveMap: textures.headlightEmissiveMap,
    emissiveIntensity: 3.0,
    roughness: 0.18,
  });
  const brakeLights = new THREE.MeshStandardMaterial({
    color: '#7f1d1d',
    map: textures.taillightEmissiveMap,
    emissive: '#dc2626',
    emissiveMap: textures.taillightEmissiveMap,
    emissiveIntensity: 0.95,
    roughness: 0.28,
  });

  // ── 1. TUBULAR PERIMETER STEEL FRAME, ENGINE (BAKED AO), SKID PLATE & EXHAUST
  const frameGroup = new THREE.Group();
  leanGroup.add(frameGroup);

  const steeringHeadTop = new THREE.Vector3(0, 1.08, -0.74);
  const steeringHeadBot = new THREE.Vector3(0, 0.84, -0.84);
  const downtubeKnee = new THREE.Vector3(0, 0.4, -0.55);
  const cradleBotRear = new THREE.Vector3(0, 0.36, 0.18);
  const swingarmPivot = new THREE.Vector3(0, 0.48, 0.22);
  const spineRear = new THREE.Vector3(0, 0.93, 0.2);
  const subframeTip = new THREE.Vector3(0, 1.0, 0.66);

  addTubeBetween(frameGroup, steeringHeadBot, steeringHeadTop, 0.044, cageMat, 10);

  for (const s of [-1, 1]) {
    addTubeBetween(
      frameGroup,
      new THREE.Vector3(s * 0.04, steeringHeadTop.y - 0.03, steeringHeadTop.z),
      new THREE.Vector3(s * 0.15, 0.89, -0.14),
      0.025,
      cageMat,
      8
    );
    addTubeBetween(
      frameGroup,
      new THREE.Vector3(s * 0.15, 0.89, -0.14),
      new THREE.Vector3(s * 0.14, swingarmPivot.y + 0.05, swingarmPivot.z),
      0.025,
      cageMat,
      8
    );
    addTubeBetween(
      frameGroup,
      new THREE.Vector3(s * 0.03, steeringHeadBot.y, steeringHeadBot.z),
      new THREE.Vector3(s * 0.11, downtubeKnee.y, downtubeKnee.z),
      0.023,
      cageMat,
      8
    );
    addTubeBetween(
      frameGroup,
      new THREE.Vector3(s * 0.11, downtubeKnee.y, downtubeKnee.z),
      new THREE.Vector3(s * 0.13, cradleBotRear.y, cradleBotRear.z),
      0.023,
      cageMat,
      8
    );
    addTubeBetween(
      frameGroup,
      new THREE.Vector3(s * 0.13, cradleBotRear.y, cradleBotRear.z),
      new THREE.Vector3(s * 0.14, swingarmPivot.y + 0.05, swingarmPivot.z),
      0.023,
      cageMat,
      8
    );
    addTubeBetween(
      frameGroup,
      new THREE.Vector3(s * 0.13, spineRear.y - 0.06, spineRear.z - 0.06),
      new THREE.Vector3(s * 0.11, subframeTip.y, subframeTip.z),
      0.018,
      cageMat,
      7
    );
    addTubeBetween(
      frameGroup,
      new THREE.Vector3(s * 0.13, swingarmPivot.y + 0.06, swingarmPivot.z + 0.02),
      new THREE.Vector3(s * 0.11, subframeTip.y - 0.05, subframeTip.z - 0.16),
      0.016,
      cageMat,
      7
    );

    // Serrated steel footpeg + bracket at (s * 0.245, 0.365, 0.14)
    const pegMount = new THREE.Mesh(roundedBox(0.055, 0.065, 0.075, 0.01, 2), darkSteelMat);
    pegMount.position.set(s * 0.16, 0.365, 0.14);
    const peg = new THREE.Mesh(roundedBox(0.145, 0.026, 0.065, 0.008, 2), alloyMat);
    peg.position.set(s * 0.245, 0.36, 0.14);
    frameGroup.add(pegMount, peg);
  }

  // Exposed single-cylinder air-cooled desert engine with baked AO crevices
  const crankcase = new THREE.Mesh(
    bakeVerticalAO(roundedBox(0.28, 0.24, 0.34, 0.042, 3), 0.45, 0.92),
    engineBlockMat
  );
  crankcase.position.set(0, 0.5, -0.14);
  crankcase.castShadow = true;
  frameGroup.add(crankcase);

  const statorCap = new THREE.Mesh(smoothCylinder(0.105, 0.105, 0.06, 24), engineBronzeMat);
  statorCap.rotation.z = Math.PI / 2;
  statorCap.position.set(-0.145, 0.48, -0.14);
  const clutchCap = new THREE.Mesh(smoothCylinder(0.115, 0.115, 0.07, 24), engineBronzeMat);
  clutchCap.rotation.z = Math.PI / 2;
  clutchCap.position.set(0.15, 0.48, -0.12);
  frameGroup.add(statorCap, clutchCap);

  const cylinder = new THREE.Mesh(
    bakeVerticalAO(roundedBox(0.195, 0.24, 0.205, 0.028, 3), 0.4, 0.95),
    engineBlockMat
  );
  cylinder.position.set(0, 0.7, -0.22);
  cylinder.rotation.x = -0.2; // tilt top of cylinder slightly forward (-Z) into airflow
  cylinder.castShadow = true;
  frameGroup.add(cylinder);

  for (let f = 0; f < 6; f++) {
    const fin = new THREE.Mesh(roundedBox(0.245, 0.013, 0.245, 0.004, 2), alloyMat);
    fin.position.set(0, 0.61 + f * 0.036, -0.205 - f * 0.007);
    fin.rotation.x = -0.2;
    frameGroup.add(fin);
  }

  const headCover = new THREE.Mesh(roundedBox(0.22, 0.068, 0.225, 0.02, 3), alloyMat);
  headCover.position.set(0, 0.825, -0.245);
  headCover.rotation.x = -0.2;
  frameGroup.add(headCover);

  // Heavy perforated bash/skid plate
  const skidFlat = new THREE.Mesh(roundedBox(0.28, 0.03, 0.64, 0.01, 2), alloyMat);
  skidFlat.position.set(0, 0.32, -0.18);
  const skidNose = new THREE.Mesh(roundedBox(0.26, 0.03, 0.34, 0.01, 2), alloyMat);
  skidNose.position.set(0, 0.43, -0.59);
  skidNose.rotation.x = -0.68; // nose sweeps up forward (-Z)
  frameGroup.add(skidFlat, skidNose);

  // Twin side radiators with recessed dark AO cores
  for (const s of [-1, 1]) {
    const rad = new THREE.Mesh(roundedBox(0.055, 0.27, 0.14, 0.014, 2), darkSteelMat);
    rad.position.set(s * 0.155, 0.82, -0.55);
    rad.rotation.x = 0.2;
    rad.rotation.y = s * -0.12;
    frameGroup.add(rad);
  }

  // Sweeping exhaust header + compact upswept rear muffler silencer (pointing +Z rear & +Y up)
  const headerCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.05, 0.78, -0.35),
    new THREE.Vector3(0.18, 0.68, -0.46),
    new THREE.Vector3(0.2, 0.51, -0.28),
    new THREE.Vector3(0.18, 0.55, 0.14),
    new THREE.Vector3(0.17, 0.76, 0.28),
  ]);
  const headerGeo = new THREE.TubeGeometry(headerCurve, 32, 0.028, 14, false);
  headerGeo.computeVertexNormals();
  const headerPipe = new THREE.Mesh(headerGeo, exhaustMat);
  headerPipe.castShadow = true;
  frameGroup.add(headerPipe);

  const mufflerGroup = new THREE.Group();
  mufflerGroup.position.set(0.17, 0.86, 0.5);
  mufflerGroup.rotation.x = -0.3;
  const mufflerBody = new THREE.Mesh(smoothCylinder(0.064, 0.058, 0.42, 24), darkSteelMat);
  mufflerBody.rotation.x = Math.PI / 2;
  mufflerBody.castShadow = true;
  const mufflerBand = new THREE.Mesh(smoothCylinder(0.068, 0.068, 0.036, 24), alloyMat);
  mufflerBand.rotation.x = Math.PI / 2;
  mufflerBand.position.z = -0.1;
  const mufflerTip = new THREE.Mesh(smoothCylinder(0.04, 0.058, 0.075, 24), exhaustMat);
  mufflerTip.rotation.x = Math.PI / 2;
  mufflerTip.position.z = 0.24;
  mufflerGroup.add(mufflerBody, mufflerBand, mufflerTip);
  frameGroup.add(mufflerGroup);

  const flameMat = createAnimatedFireMaterial('nitro');
  const backfireMat = createAnimatedFireMaterial('oil');
  const flameGeo = new THREE.ConeGeometry(0.11, 0.75, 14, 1, true);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.37);
  const exhaustFlame = new THREE.Mesh(flameGeo, flameMat);
  exhaustFlame.position.set(0, 0, 0.25);
  exhaustFlame.visible = false;
  const innerCross = new THREE.Mesh(flameGeo, flameMat);
  innerCross.rotation.z = Math.PI / 2;
  innerCross.scale.setScalar(0.84);
  exhaustFlame.add(innerCross);
  mufflerGroup.add(exhaustFlame);
  const flames: THREE.Mesh[] = [exhaustFlame];

  // ── 2. CONTOURED FUEL TANK, RADIATOR SHROUDS, GRIPPER SEAT & REAR FENDER ───
  // Smooth extruded desert rally tank silhouette (contoured, no harsh cube corners)
  const tankMesh = createContouredProfileMesh(
    [
      [-0.68, 0.98],
      [-0.6, 1.15],
      [-0.4, 1.2],
      [-0.14, 1.07],
      [-0.12, 0.94],
      [-0.56, 0.9],
    ],
    0.31,
    0.04,
    bodyMat,
    0.72
  );
  const fuelCap = new THREE.Mesh(smoothCylinder(0.044, 0.048, 0.032, 22), alloyMat);
  fuelCap.position.set(0, 1.205, -0.45);
  fuelCap.rotation.x = -0.18;
  leanGroup.add(tankMesh, fuelCap);

  // Sculpted side radiator shrouds + rear side number panels
  for (const s of [-1, 1]) {
    const shroudMesh = createContouredProfileMesh(
      [
        [-0.72, 0.98],
        [-0.55, 1.1],
        [-0.3, 0.96],
        [-0.36, 0.78],
        [-0.68, 0.82],
      ],
      0.048,
      0.012,
      bodyMat,
      0.68
    );
    shroudMesh.position.set(s * 0.185, 0, 0);
    shroudMesh.rotation.y = s * -0.18;

    const shroudStripe = createContouredProfileMesh(
      [
        [-0.68, 0.95],
        [-0.5, 1.03],
        [-0.37, 0.94],
        [-0.43, 0.88],
      ],
      0.03,
      0.006,
      bodyMatDark,
      0.75
    );
    shroudStripe.position.set(s * 0.2, 0, 0);
    shroudStripe.rotation.y = s * -0.18;

    const sidePanel = createContouredProfileMesh(
      [
        [0.18, 0.94],
        [0.42, 0.99],
        [0.56, 0.97],
        [0.42, 0.78],
        [0.2, 0.8],
      ],
      0.042,
      0.01,
      bodyMatDark,
      0.65
    );
    sidePanel.position.set(s * 0.16, 0, 0);

    const plateDecal = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.135), numberPlateMat);
    plateDecal.position.set(s * 0.188, 0.9, 0.37);
    plateDecal.rotation.y = s * (Math.PI / 2);

    leanGroup.add(shroudMesh, shroudStripe, sidePanel, plateDecal);
  }

  // Contoured single-rider ribbed motocross gripper seat tucked tightly against the cargo rack
  const seatMesh = createContouredProfileMesh(
    [
      [-0.22, 1.07],
      [-0.02, 1.0],
      [0.16, 0.99],
      [0.31, 1.02],
      [0.3, 0.95],
      [-0.18, 0.96],
    ],
    0.22,
    0.03,
    seatGripMat,
    0.72
  );
  leanGroup.add(seatMesh);

  for (let r = 0; r < 3; r++) {
    const rib = new THREE.Mesh(roundedBox(0.185, 0.014, 0.022, 0.004, 2), darkSteelMat);
    rib.position.set(0, 1.015 + r * 0.005, 0.02 + r * 0.095);
    leanGroup.add(rib);
  }

  // Compact upswept rear motocross fender (tighter tail overhang matching shortened wheelbase)
  const tailFender = createContouredProfileMesh(
    [
      [0.28, 1.02],
      [0.58, 1.06],
      [0.89, 1.11],
      [0.92, 1.08],
      [0.62, 1.0],
      [0.3, 0.96],
    ],
    0.22,
    0.016,
    bodyMat,
    0.66
  );
  const tailUnderTray = createContouredProfileMesh(
    [
      [0.52, 0.99],
      [0.87, 1.07],
      [0.83, 1.03],
      [0.54, 0.95],
    ],
    0.16,
    0.01,
    darkSteelMat,
    0.58
  );
  const tailLight = new THREE.Mesh(roundedBox(0.125, 0.034, 0.045, 0.01, 2), brakeLights);
  tailLight.position.set(0, 1.08, 0.88);
  tailLight.rotation.x = 0.24;
  leanGroup.add(tailFender, tailUnderTray, tailLight);

  // ── 3. SHORTENED REAR SWINGARM, MONOSHOCK, CHAIN GUARD & REAR WHEEL ───────
  const swingarmGroup = new THREE.Group();
  swingarmGroup.position.set(0, 0.48, 0.22);
  leanGroup.add(swingarmGroup);

  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(roundedBox(0.05, 0.088, 0.49, 0.014, 2), alloyMat);
    arm.position.set(s * 0.16, 0, 0.235);
    arm.castShadow = true;
    swingarmGroup.add(arm);
  }
  const chainGuard = new THREE.Mesh(roundedBox(0.032, 0.052, 0.34, 0.008, 2), darkSteelMat);
  chainGuard.position.set(-0.175, 0.066, 0.24);
  swingarmGroup.add(chainGuard);

  const shockOrigin = new THREE.Vector3(0, 0.9, 0.24);
  const shockAttach = new THREE.Vector3(0, 0.56, 0.36);
  addTubeBetween(leanGroup, shockOrigin, shockAttach, 0.034, alloyMat, 14);
  const springCoil = new THREE.Mesh(smoothCylinder(0.056, 0.056, 0.22, 22), shockMat);
  springCoil.position.lerpVectors(shockOrigin, shockAttach, 0.5);
  springCoil.rotation.x = -0.52;
  const piggyback = new THREE.Mesh(smoothCylinder(0.028, 0.028, 0.12, 18), forkGoldMat);
  piggyback.position.set(0.065, 0.86, 0.27);
  leanGroup.add(springCoil, piggyback);

  const rearWheel = createDirtBikeWheel(
    REAR_WHEEL_R,
    REAR_WHEEL_W,
    tireMat,
    rimAnodizedMat,
    alloyMat,
    accentMat,
    alloyMat,
    true
  );
  rearWheel.position.set(0, REAR_WHEEL_R, REAR_Z);
  leanGroup.add(rearWheel);

  // ── 3B. OVERLAND MOUNTAINEERING / EXPLORER ADVENTURE LUGGAGE ──────────────
  const luggageGroup = new THREE.Group();
  leanGroup.add(luggageGroup);

  const brushedAluminumMat = alloyMat.clone();
  brushedAluminumMat.vertexColors = true;

  const packFabricMat = new THREE.MeshStandardMaterial({
    color: '#6b705c',
    map: textures.metalPaintMap,
    normalMap: textures.sandNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    aoMap: textures.metalPaintAO,
    aoMapIntensity: 1.7,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.05,
  });
  const reserveFuelMat = new THREE.MeshStandardMaterial({
    color: '#b91c1c',
    map: textures.metalPaintMap,
    normalMap: textures.metalPaintNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    aoMap: textures.metalPaintAO,
    aoMapIntensity: 1.65,
    vertexColors: true,
    roughness: 0.54,
    metalness: 0.18,
  });

  // Rear Tubular Steel Cargo Rack anchored right behind the rider's seat
  const rackY = 1.125;
  const rackFrontZ = 0.28;
  const rackRearZ = 0.8;
  const rackHalfW = 0.2;

  for (const s of [-1, 1]) {
    // Frame-to-rack diagonal support stays
    addTubeBetween(
      luggageGroup,
      new THREE.Vector3(s * 0.125, 0.96, 0.33),
      new THREE.Vector3(s * rackHalfW, rackY, rackFrontZ + 0.02),
      0.015,
      cageMat,
      8
    );
    addTubeBetween(
      luggageGroup,
      new THREE.Vector3(s * 0.11, 1.0, 0.64),
      new THREE.Vector3(s * rackHalfW, rackY, rackRearZ - 0.03),
      0.015,
      cageMat,
      8
    );
    // Main longitudinal rack perimeter rails
    addTubeBetween(
      luggageGroup,
      new THREE.Vector3(s * rackHalfW, rackY, rackFrontZ),
      new THREE.Vector3(s * rackHalfW, rackY, rackRearZ),
      0.016,
      cageMat,
      8
    );
  }
  // Rack crossbars & grab rail
  for (const cz of [rackFrontZ, 0.45, 0.62, rackRearZ]) {
    addTubeBetween(
      luggageGroup,
      new THREE.Vector3(-rackHalfW, rackY, cz),
      new THREE.Vector3(rackHalfW, rackY, cz),
      0.015,
      cageMat,
      8
    );
  }

  // Rugged Beveled Aluminum Expedition Top-Box (with corner bumpers & stainless latches)
  const topBoxGroup = new THREE.Group();
  topBoxGroup.position.set(0, rackY + 0.145, 0.65);
  luggageGroup.add(topBoxGroup);

  const boxW = 0.34;
  const boxH = 0.23;
  const boxD = 0.3;
  const topBoxShell = new THREE.Mesh(
    bakeVerticalAO(roundedBox(boxW, boxH, boxD, 0.028, 3), 0.68, 1.0),
    brushedAluminumMat
  );
  topBoxShell.castShadow = true;
  topBoxShell.receiveShadow = true;
  const topBoxSeal = new THREE.Mesh(
    roundedBox(boxW + 0.012, 0.022, boxD + 0.012, 0.008, 2),
    darkSteelMat
  );
  topBoxSeal.position.y = boxH * 0.24;
  const topBoxLid = new THREE.Mesh(
    bakeVerticalAO(roundedBox(boxW + 0.016, 0.055, boxD + 0.016, 0.018, 3), 0.8, 1.0),
    brushedAluminumMat
  );
  topBoxLid.position.y = boxH * 0.39;
  topBoxLid.castShadow = true;
  topBoxGroup.add(topBoxShell, topBoxSeal, topBoxLid);

  // Protective dark polymer corner bumpers + top tie-down bars + rear latch clasps
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const topBumper = new THREE.Mesh(roundedBox(0.058, 0.056, 0.058, 0.014, 2), darkSteelMat);
      topBumper.position.set(sx * (boxW * 0.45), boxH * 0.43, sz * (boxD * 0.45));
      const botBumper = new THREE.Mesh(roundedBox(0.052, 0.048, 0.052, 0.012, 2), darkSteelMat);
      botBumper.position.set(sx * (boxW * 0.45), -boxH * 0.43, sz * (boxD * 0.45));
      topBoxGroup.add(topBumper, botBumper);
    }
    const latch = new THREE.Mesh(roundedBox(0.036, 0.068, 0.024, 0.007, 2), darkSteelMat);
    latch.position.set(sx * 0.095, boxH * 0.2, boxD * 0.52);
    const latchTab = new THREE.Mesh(roundedBox(0.026, 0.032, 0.028, 0.006, 2), alloyMat);
    latchTab.position.set(sx * 0.095, boxH * 0.24, boxD * 0.53);
    const tieLoop = new THREE.Mesh(roundedBox(0.02, 0.022, 0.22, 0.006, 2), darkSteelMat);
    tieLoop.position.set(sx * 0.145, boxH * 0.54, 0);
    topBoxGroup.add(latch, latchTab, tieLoop);
  }

  // Strapped Cylindrical Rolled Sleeping Bag / Dry-Bag Pack tucked right behind the rider
  const dryBagGroup = new THREE.Group();
  dryBagGroup.position.set(0, rackY + 0.09, 0.365);
  luggageGroup.add(dryBagGroup);

  const rollGeo = bakeVerticalAO(smoothCylinder(0.092, 0.092, 0.42, 28), 0.66, 1.0);
  rollGeo.rotateZ(Math.PI / 2);
  const dryBagRoll = new THREE.Mesh(rollGeo, packFabricMat);
  dryBagRoll.castShadow = true;
  dryBagRoll.receiveShadow = true;
  dryBagGroup.add(dryBagRoll);

  for (const sx of [-1, 1]) {
    const endCap = new THREE.Mesh(smoothCylinder(0.088, 0.082, 0.026, 24), darkSteelMat);
    endCap.rotation.z = Math.PI / 2;
    endCap.position.x = sx * 0.21;
    const strap = new THREE.Mesh(smoothTorus(0.095, 0.012, 10, 28), darkSteelMat);
    strap.rotation.y = Math.PI / 2;
    strap.position.x = sx * 0.125;
    const buckle = new THREE.Mesh(roundedBox(0.032, 0.036, 0.024, 0.006, 2), alloyMat);
    buckle.position.set(sx * 0.125, 0.092, -0.028);
    dryBagGroup.add(endCap, strap, buckle);
  }

  // Twin Side Adventure Pannier Saddlebags (angled above tightened rear axle & clearing upswept exhaust)
  for (const s of [-1, 1]) {
    const pannierGroup = new THREE.Group();
    pannierGroup.position.set(s * 0.305, 0.945, 0.5);
    pannierGroup.rotation.x = 0.14;
    pannierGroup.rotation.y = s * -0.03;
    luggageGroup.add(pannierGroup);

    // Side tubular pannier mounting hoop
    addTubeBetween(
      luggageGroup,
      new THREE.Vector3(s * 0.14, 0.99, 0.32),
      new THREE.Vector3(s * 0.22, 0.96, 0.32),
      0.012,
      cageMat,
      12
    );
    addTubeBetween(
      luggageGroup,
      new THREE.Vector3(s * 0.14, 1.0, 0.64),
      new THREE.Vector3(s * 0.22, 0.92, 0.66),
      0.012,
      cageMat,
      12
    );

    const panCase = new THREE.Mesh(
      bakeVerticalAO(roundedBox(0.145, 0.23, 0.38, 0.026, 3), 0.62, 1.0),
      brushedAluminumMat
    );
    panCase.castShadow = true;
    panCase.receiveShadow = true;
    const panLid = new THREE.Mesh(
      bakeVerticalAO(roundedBox(0.155, 0.044, 0.39, 0.016, 3), 0.75, 1.0),
      darkSteelMat
    );
    panLid.position.y = 0.115;
    panCase.add(panLid);

    // Protective corner caps + dual luggage straps + side latch
    for (const sz of [-1, 1]) {
      const bumper = new THREE.Mesh(roundedBox(0.158, 0.042, 0.046, 0.012, 2), darkSteelMat);
      bumper.position.set(0, -0.095, sz * 0.172);
      const strap = new THREE.Mesh(roundedBox(0.156, 0.24, 0.024, 0.006, 2), darkSteelMat);
      strap.position.set(0, 0.01, sz * 0.105);
      panCase.add(bumper, strap);
    }
    const sideClasp = new THREE.Mesh(roundedBox(0.022, 0.052, 0.042, 0.006, 2), darkSteelMat);
    sideClasp.position.set(s * 0.078, 0.07, 0);
    const reflector = new THREE.Mesh(
      roundedBox(0.012, 0.024, 0.055, 0.004, 2),
      shockMat
    );
    reflector.position.set(s * 0.075, -0.045, 0.125);
    panCase.add(sideClasp, reflector);
    pannierGroup.add(panCase);
  }

  // Compact Red/Metallic Reserve Fuel Canister mounted cleanly on left pannier/rack side
  const fuelCanGroup = new THREE.Group();
  fuelCanGroup.position.set(-0.395, 1.005, 0.54);
  fuelCanGroup.rotation.x = 0.14;
  luggageGroup.add(fuelCanGroup);

  const canShell = new THREE.Mesh(
    bakeVerticalAO(roundedBox(0.068, 0.2, 0.25, 0.02, 3), 0.58, 1.0),
    reserveFuelMat
  );
  canShell.castShadow = true;
  const canMountKnob = new THREE.Mesh(smoothCylinder(0.026, 0.026, 0.032, 18), alloyMat);
  canMountKnob.rotation.z = Math.PI / 2;
  canMountKnob.position.set(-0.032, 0.01, 0);
  const canSpout = new THREE.Mesh(smoothCylinder(0.016, 0.02, 0.045, 18), darkSteelMat);
  canSpout.position.set(0, 0.11, -0.085);
  canSpout.rotation.x = -0.35;
  const canBracket = new THREE.Mesh(roundedBox(0.024, 0.05, 0.18, 0.007, 2), cageMat);
  canBracket.position.set(0.038, 0, 0);
  fuelCanGroup.add(canShell, canMountKnob, canSpout, canBracket);

  // ── 4. FORWARD-RAKED TELESCOPIC FRONT FORKS, HANDLEBARS & HOLLOW FRONT WHEEL
  const frontLeftSteer = new THREE.Group();
  frontLeftSteer.position.set(0, 0.96, -0.79);
  leanGroup.add(frontLeftSteer);
  const frontRightSteer = new THREE.Group();

  // Positive rotation around +X tilts bottom (-Y) cleanly FORWARD (-Z) toward front axle!
  const forkAssembly = new THREE.Group();
  forkAssembly.rotation.x = FORK_RAKE;
  frontLeftSteer.add(forkAssembly);

  const clampUpper = new THREE.Mesh(roundedBox(0.3, 0.034, 0.1, 0.01, 2), alloyMat);
  clampUpper.position.set(0, 0.12, -0.02);
  const clampLower = new THREE.Mesh(roundedBox(0.3, 0.04, 0.11, 0.012, 2), alloyMat);
  clampLower.position.set(0, -0.1, -0.02);
  forkAssembly.add(clampUpper, clampLower);

  // Twin inverted telescopic front forks aligned straight down to the axle clamps
  for (const s of [-1, 1]) {
    const outerTube = new THREE.Mesh(smoothCylinder(0.034, 0.032, 0.48, 20), forkGoldMat);
    outerTube.position.set(s * 0.13, -0.06, -0.04);
    outerTube.castShadow = true;
    const innerStanchion = new THREE.Mesh(smoothCylinder(0.024, 0.024, 0.34, 16), alloyMat);
    innerStanchion.position.set(s * 0.13, -0.37, -0.04);
    const axleLug = new THREE.Mesh(roundedBox(0.045, 0.075, 0.095, 0.012, 2), alloyMat);
    axleLug.position.set(s * 0.13, -0.52, -0.08);
    const forkGuard = createContouredProfileMesh(
      [
        [-0.08, -0.49],
        [-0.07, -0.25],
        [-0.04, -0.25],
        [-0.04, -0.49],
      ],
      0.048,
      0.008,
      bodyMatDark,
      0.75
    );
    forkGuard.position.set(s * 0.13, 0, 0);
    forkAssembly.add(outerTube, innerStanchion, axleLug, forkGuard);
  }

  // Front wheel placed cleanly at axle center (y = FRONT_WHEEL_R, z = FRONT_Z in leanGroup space)
  const frontWheel = createDirtBikeWheel(
    FRONT_WHEEL_R,
    FRONT_WHEEL_W,
    tireMat,
    rimAnodizedMat,
    alloyMat,
    accentMat,
    alloyMat,
    false
  );
  const localAxle = new THREE.Vector3(0, FRONT_WHEEL_R - 0.96, FRONT_Z - -0.79);
  localAxle.applyAxisAngle(new THREE.Vector3(1, 0, 0), -FORK_RAKE);
  frontWheel.position.copy(localAxle);
  forkAssembly.add(frontWheel);

  // Curved high-clearance front motocross beak fender projecting cleanly forward (-Z) above the tire
  const beakFender = createContouredProfileMesh(
    [
      [-0.08, -0.02],
      [-0.26, 0.01],
      [-0.48, -0.01],
      [-0.63, -0.04],
      [-0.61, -0.075],
      [-0.36, -0.05],
      [-0.09, -0.055],
    ],
    0.185,
    0.014,
    bodyMat,
    0.68
  );
  beakFender.rotation.x = -0.16;
  forkAssembly.add(beakFender);

  // Sculpted front rally cowl & circular desert headlight facing forward (-Z)
  const frontCowl = createContouredProfileMesh(
    [
      [-0.08, -0.02],
      [-0.14, 0.1],
      [-0.08, 0.22],
      [-0.02, 0.21],
      [-0.03, 0.0],
    ],
    0.24,
    0.018,
    bodyMat,
    0.72
  );
  const headlightGroup = new THREE.Group();
  headlightGroup.position.set(0, 0.08, -0.13);
  headlightGroup.rotation.x = -FORK_RAKE * 0.85;
  const headlightHousing = new THREE.Mesh(smoothCylinder(0.076, 0.082, 0.08, 28), darkSteelMat);
  headlightHousing.rotation.x = Math.PI / 2;
  const headlightLens = new THREE.Mesh(smoothCylinder(0.064, 0.064, 0.03, 28), headLightMat);
  headlightLens.rotation.x = Math.PI / 2;
  headlightLens.position.set(0, 0, -0.035);
  headlightGroup.add(headlightHousing, headlightLens);
  forkAssembly.add(frontCowl, headlightGroup);

  // Level motocross handlebars (counter-rotated by -FORK_RAKE so grips track horizontally!)
  const barGroup = new THREE.Group();
  barGroup.position.set(0, 0.22, -0.01);
  barGroup.rotation.x = -FORK_RAKE;
  forkAssembly.add(barGroup);

  const barStem = new THREE.Mesh(smoothCylinder(0.02, 0.02, 0.32, 18), alloyMat);
  barStem.rotation.z = Math.PI / 2;
  barGroup.add(barStem);

  const crossbarPad = new THREE.Mesh(smoothCylinder(0.025, 0.025, 0.19, 18), darkSteelMat);
  crossbarPad.rotation.z = Math.PI / 2;
  crossbarPad.position.set(0, 0.022, 0);
  barGroup.add(crossbarPad);

  const dashBox = new THREE.Mesh(roundedBox(0.105, 0.05, 0.04, 0.01, 2), darkSteelMat);
  dashBox.position.set(0, 0.04, -0.065);
  dashBox.rotation.x = -0.55;
  const dashScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.08, 0.034),
    new THREE.MeshStandardMaterial({
      color: '#0f172a',
      emissive: '#38bdf8',
      emissiveIntensity: 0.85,
      roughness: 0.2,
    })
  );
  dashScreen.position.set(0, 0.046, -0.052);
  dashScreen.rotation.x = -0.55;
  barGroup.add(dashBox, dashScreen);

  const gripAnchors: { left: THREE.Object3D; right: THREE.Object3D } = {
    left: new THREE.Object3D(),
    right: new THREE.Object3D(),
  };

  for (const s of [-1, 1]) {
    const sweepArm = addTubeBetween(
      barGroup,
      new THREE.Vector3(s * 0.15, 0, 0),
      new THREE.Vector3(s * 0.34, 0.04, 0.13),
      0.016,
      alloyMat,
      14
    );
    sweepArm.castShadow = false;

    const grip = new THREE.Mesh(smoothCylinder(0.022, 0.022, 0.13, 18), tireMat);
    grip.rotation.z = Math.PI / 2;
    grip.rotation.y = s * -0.26;
    grip.position.set(s * 0.32, 0.038, 0.125);
    barGroup.add(grip);

    const handguard = createContouredProfileMesh(
      [
        [-0.04, -0.025],
        [-0.06, 0.01],
        [-0.03, 0.035],
        [0.02, 0.02],
      ],
      0.13,
      0.008,
      bodyMatDark,
      0.75
    );
    handguard.position.set(s * 0.34, 0.04, 0.08);
    handguard.rotation.y = s * -0.32;
    barGroup.add(handguard);

    const lever = new THREE.Mesh(roundedBox(0.105, 0.013, 0.02, 0.004, 2), alloyMat);
    lever.position.set(s * 0.3, 0.034, 0.082);
    lever.rotation.y = s * -0.2;
    barGroup.add(lever);

    const anchor = s < 0 ? gripAnchors.left : gripAnchors.right;
    anchor.position.set(s * 0.33, 0.042, 0.128);
    barGroup.add(anchor);
  }

  // ── 5. ARTICULATED ORGANIC DESERT RIDER (FORWARD ATTACK LEAN + 2-BONE IK + CLOTH SCARF)
  const riderGroup = new THREE.Group();
  leanGroup.add(riderGroup);

  // Pelvis / hips shifted forward onto the saddle pocket (aggressive rally attack stance)
  const pelvis = new THREE.Mesh(
    bakeVerticalAO(smoothCapsule(0.125, 0.12, 12, 22), 0.58, 0.96),
    pantsMat
  );
  pelvis.rotation.z = Math.PI / 2;
  pelvis.scale.set(0.95, 1.05, 1.02);
  pelvis.position.set(0, 1.09, 0.05);
  pelvis.castShadow = true;
  riderGroup.add(pelvis);

  // Torso Group leans FORWARD (-0.32 rad around +X tilts +Y toward -Z handlebars!)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 1.13, 0.03);
  torsoGroup.rotation.x = -0.32;
  riderGroup.add(torsoGroup);

  // Sculpted tapered armored rally jacket torso (smooth curved profile: waist -> chest -> shoulders)
  const torsoProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.115, 0.0),
    new THREE.Vector2(0.132, 0.06),
    new THREE.Vector2(0.145, 0.12),
    new THREE.Vector2(0.162, 0.2),
    new THREE.Vector2(0.176, 0.28),
    new THREE.Vector2(0.185, 0.35),
    new THREE.Vector2(0.185, 0.39),
    new THREE.Vector2(0.168, 0.43),
    new THREE.Vector2(0.135, 0.46),
    new THREE.Vector2(0.102, 0.48),
    new THREE.Vector2(0.082, 0.49),
    new THREE.Vector2(0.0, 0.49),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 32);
  torsoGeo.computeVertexNormals();
  torsoGeo.scale(1.08, 1.0, 0.72);
  bakeVerticalAO(torsoGeo, 0.56, 1.0);
  const jacketCore = new THREE.Mesh(torsoGeo, bodyMatMatte);
  jacketCore.castShadow = true;
  jacketCore.receiveShadow = true;

  // Contoured chamfered chest & back armor plates
  const chestPlate = createContouredProfileMesh(
    [
      [-0.11, 0.15],
      [-0.145, 0.32],
      [-0.115, 0.44],
      [-0.06, 0.44],
      [-0.06, 0.15],
    ],
    0.27,
    0.022,
    bodyMatDark,
    0.72
  );
  const backPack = createContouredProfileMesh(
    [
      [0.08, 0.13],
      [0.185, 0.17],
      [0.19, 0.41],
      [0.09, 0.44],
    ],
    0.22,
    0.022,
    darkSteelMat,
    0.58
  );
  const jacketStripe = new THREE.Mesh(
    bakeVerticalAO(smoothCapsule(0.032, 0.18, 10, 16), 0.75, 1.0),
    accentMat
  );
  jacketStripe.position.set(0, 0.3, -0.145);

  torsoGroup.add(jacketCore, chestPlate, backPack, jacketStripe);

  // Wrapped Desert Riding Scarf around the rider's neck + 2 multi-segment wind-reactive Cloth Tails
  const scarfMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#d97706',
      map: textures.metalPaintMap,
      normalMap: textures.sandNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.88,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
    { color: '#fcd34d', intensity: 0.55, power: 2.8 }
  );
  const scarfSss = applySubsurfaceScattering(scarfMat, {
    color: new THREE.Color('#fbbf24'),
    intensity: 0.78,
    distortion: 0.42,
    power: 2.6,
    scale: 1.4,
    rim: 0.42,
    thin: true,
  });

  const scarfWrap = new THREE.Mesh(smoothTorus(0.115, 0.042, 14, 32), scarfMat);
  scarfWrap.rotation.x = Math.PI / 2 + 0.14;
  scarfWrap.position.set(0, 0.47, -0.01);
  scarfWrap.castShadow = true;
  torsoGroup.add(scarfWrap);

  const scarfWrapInner = new THREE.Mesh(smoothTorus(0.105, 0.032, 12, 28), scarfMat);
  scarfWrapInner.rotation.x = Math.PI / 2 - 0.1;
  scarfWrapInner.position.set(0, 0.495, -0.015);
  torsoGroup.add(scarfWrapInner);

  interface ScarfTailSim {
    anchor: THREE.Group;
    geo: THREE.BufferGeometry;
    segCount: number;
    segLen: number;
    halfWidthBase: number;
    nodes: THREE.Vector3[];
    prevNodes: THREE.Vector3[];
    phaseOffset: number;
    restSpreadX: number;
  }

  function createScarfTail(anchorPos: THREE.Vector3, length: number, halfWidth: number, phaseOffset: number, restSpreadX: number): ScarfTailSim {
    const anchor = new THREE.Group();
    anchor.position.copy(anchorPos);
    torsoGroup.add(anchor);

    const segCount = 10;
    const segLen = length / segCount;
    const vertCount = (segCount + 1) * 2;
    const posArr = new Float32Array(vertCount * 3);
    const uvArr = new Float32Array(vertCount * 2);
    const idxArr: number[] = [];

    const nodes: THREE.Vector3[] = [];
    const prevNodes: THREE.Vector3[] = [];
    for (let i = 0; i <= segCount; i++) {
      const z = i * segLen;
      const y = -i * 0.025;
      const x = restSpreadX * (i / segCount);
      nodes.push(new THREE.Vector3(x, y, z));
      prevNodes.push(new THREE.Vector3(x, y, z));
      uvArr[i * 4 + 0] = 0;
      uvArr[i * 4 + 1] = i / segCount;
      uvArr[i * 4 + 2] = 1;
      uvArr[i * 4 + 3] = i / segCount;
    }
    for (let i = 0; i < segCount; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idxArr.push(a, c, b, b, c, d);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    geo.setIndex(idxArr);

    const tailMesh = new THREE.Mesh(geo, scarfMat);
    tailMesh.castShadow = true;
    tailMesh.frustumCulled = false;
    anchor.add(tailMesh);

    return { anchor, geo, segCount, segLen, halfWidthBase: halfWidth, nodes, prevNodes, phaseOffset, restSpreadX };
  }

  const scarfTails: ScarfTailSim[] = [
    createScarfTail(new THREE.Vector3(-0.07, 0.45, 0.1), 0.72, 0.048, 0.0, -0.09),
    createScarfTail(new THREE.Vector3(0.06, 0.44, 0.11), 0.6, 0.042, 1.85, 0.08),
  ];

  // Rounded aerodynamic Motocross Helmet (counter-tilted +0.24 rad so face looks cleanly ahead -Z; NO bright white top strip!)
  const helmetPivot = new THREE.Group();
  helmetPivot.position.set(0, 0.56, -0.015);
  helmetPivot.rotation.x = 0.24;
  torsoGroup.add(helmetPivot);

  const helmetShell = new THREE.Mesh(new THREE.SphereGeometry(0.158, 32, 24), bodyMat);
  helmetShell.scale.set(0.92, 1.02, 1.1);
  helmetShell.position.set(0, 0.06, 0.01);
  helmetShell.castShadow = true;

  // Contoured swept MX chin guard (smoothly curved profile, zero boxy slab!)
  const helmetChin = createContouredProfileMesh(
    [
      [-0.03, -0.03],
      [-0.17, -0.04],
      [-0.205, 0.03],
      [-0.14, 0.065],
      [-0.03, 0.05],
    ],
    0.19,
    0.022,
    bodyMatDark,
    0.72
  );

  // Sleek aerodynamic curved sun visor peak (matte dark painted — NO bright emissive white strip!)
  const helmetPeak = createContouredProfileMesh(
    [
      [-0.03, 0.17],
      [-0.16, 0.19],
      [-0.25, 0.155],
      [-0.23, 0.142],
      [-0.11, 0.168],
      [-0.02, 0.152],
    ],
    0.175,
    0.01,
    bodyMatMatte,
    0.78
  );

  // Curved wraparound tinted motocross goggles
  const goggleBand = new THREE.Mesh(smoothCylinder(0.148, 0.148, 0.038, 32, 1, true), darkSteelMat);
  goggleBand.position.set(0, 0.075, 0.01);
  const goggleFrame = new THREE.Mesh(
    smoothCylinder(0.165, 0.165, 0.068, 32, 1, false, Math.PI * 0.72, Math.PI * 0.56),
    darkSteelMat
  );
  goggleFrame.position.set(0, 0.075, -0.02);
  const goggleLens = new THREE.Mesh(
    smoothCylinder(0.168, 0.168, 0.05, 32, 1, true, Math.PI * 0.76, Math.PI * 0.48),
    goggleMat
  );
  goggleLens.position.set(0, 0.075, -0.024);

  helmetPivot.add(helmetShell, helmetChin, helmetPeak, goggleBand, goggleFrame, goggleLens);

  // ── 6. ANALYTICAL 2-BONE IK ARMS (SHOULDER -> ELBOW -> GLOVED HAND ON GRIP) ─
  const L1_ARM = 0.325;
  const L2_ARM = 0.315;
  interface RiderArmIK {
    side: -1 | 1;
    shoulderAnchor: THREE.Object3D;
    upperPivot: THREE.Group;
    upperMesh: THREE.Mesh;
    forearmPivot: THREE.Group;
    forearmMesh: THREE.Mesh;
    gloveMesh: THREE.Mesh;
  }
  const armsIK: RiderArmIK[] = [];

  for (const s of [-1, 1] as const) {
    const shoulderAnchor = new THREE.Object3D();
    shoulderAnchor.position.set(s * 0.195, 0.4, -0.01);
    torsoGroup.add(shoulderAnchor);

    const pauldron = new THREE.Mesh(
      bakeVerticalAO(new THREE.SphereGeometry(0.076, 20, 16), 0.65, 1.0),
      bodyMatMatte
    );
    pauldron.scale.set(1.0, 0.92, 1.05);
    pauldron.position.copy(shoulderAnchor.position);
    torsoGroup.add(pauldron);

    const upperPivot = new THREE.Group();
    leanGroup.add(upperPivot);
    const upperGeo = bakeVerticalAO(smoothCapsule(0.048, L1_ARM - 0.07, 10, 18), 0.65, 1.0);
    const upperMesh = new THREE.Mesh(upperGeo, bodyMatMatte);
    upperMesh.castShadow = true;
    const elbowPad = new THREE.Mesh(new THREE.SphereGeometry(0.052, 18, 16), darkSteelMat);
    elbowPad.position.set(0, -L1_ARM * 0.5, 0);
    upperMesh.add(elbowPad);
    upperPivot.add(upperMesh);

    const forearmPivot = new THREE.Group();
    leanGroup.add(forearmPivot);
    const forearmGeo = bakeVerticalAO(smoothCapsule(0.041, L2_ARM - 0.07, 10, 18), 0.68, 1.0);
    const forearmMesh = new THREE.Mesh(forearmGeo, bodyMatMatte);
    forearmMesh.castShadow = true;
    const gloveMesh = new THREE.Mesh(smoothCapsule(0.038, 0.04, 10, 18), darkSteelMat);
    gloveMesh.rotation.z = Math.PI / 2;
    gloveMesh.position.set(0, -L2_ARM * 0.5, 0);
    forearmMesh.add(gloveMesh);
    forearmPivot.add(forearmMesh);

    armsIK.push({ side: s, shoulderAnchor, upperPivot, upperMesh, forearmPivot, forearmMesh, gloveMesh });
  }

  // ── 7. ANALYTICAL 2-BONE IK LEGS (HIP -> KNEE -> RIDING BOOT ON FOOTPEG) ───
  const L1_LEG = 0.41;
  const L2_LEG = 0.4;
  interface RiderLegIK {
    side: -1 | 1;
    hipAnchor: THREE.Object3D;
    thighPivot: THREE.Group;
    thighMesh: THREE.Mesh;
    shinPivot: THREE.Group;
    shinMesh: THREE.Mesh;
    bootFoot: THREE.Mesh;
  }
  const legsIK: RiderLegIK[] = [];

  for (const s of [-1, 1] as const) {
    const hipAnchor = new THREE.Object3D();
    hipAnchor.position.set(s * 0.14, 1.07, 0.05);
    riderGroup.add(hipAnchor);

    const thighPivot = new THREE.Group();
    leanGroup.add(thighPivot);
    const thighGeo = bakeVerticalAO(smoothCapsule(0.068, L1_LEG - 0.1, 10, 20), 0.58, 0.96);
    const thighMesh = new THREE.Mesh(thighGeo, pantsMat);
    thighMesh.castShadow = true;
    const kneeGuard = new THREE.Mesh(new THREE.SphereGeometry(0.066, 18, 16), bodyMatDark);
    kneeGuard.scale.set(0.88, 1.15, 1.05);
    kneeGuard.position.set(0, -L1_LEG * 0.5, -0.015);
    thighMesh.add(kneeGuard);
    thighPivot.add(thighMesh);

    const shinPivot = new THREE.Group();
    leanGroup.add(shinPivot);
    const shinGeo = bakeVerticalAO(smoothCapsule(0.058, L2_LEG - 0.09, 10, 20), 0.55, 0.94);
    const shinMesh = new THREE.Mesh(shinGeo, darkSteelMat);
    shinMesh.castShadow = true;
    const bootStrap = new THREE.Mesh(smoothCylinder(0.062, 0.062, 0.045, 20), bodyMatDark);
    bootStrap.position.set(0, 0.04, 0);
    shinMesh.add(bootStrap);
    shinPivot.add(shinMesh);

    const bootFoot = new THREE.Mesh(
      smoothCapsule(0.048, 0.14, 10, 18),
      darkSteelMat
    );
    bootFoot.rotation.x = Math.PI / 2;
    bootFoot.scale.set(1.05, 1.0, 0.85);
    bootFoot.castShadow = true;
    leanGroup.add(bootFoot);

    legsIK.push({ side: s, hipAnchor, thighPivot, thighMesh, shinPivot, shinMesh, bootFoot });
  }

  // ── 8. EXACT SPRING-INERTIA WHIP ANTENNA FLAGPOLE + SSS PENNANT ───────────
  const mountPos = new THREE.Vector3(-0.2, 1.135, 0.8);
  const poleBracket = new THREE.Mesh(smoothCylinder(0.03, 0.034, 0.08, 16), darkSteelMat);
  poleBracket.position.copy(mountPos);
  leanGroup.add(poleBracket);

  const springBase = new THREE.Mesh(smoothCylinder(0.023, 0.027, 0.085, 16), shockMat);
  springBase.position.set(mountPos.x, mountPos.y + 0.048, mountPos.z);
  leanGroup.add(springBase);

  const whipSegCount = 5;
  const segLen = 0.32;
  const whipSegments: THREE.Group[] = [];
  let whipParent: THREE.Object3D = leanGroup;
  for (let s = 0; s < whipSegCount; s++) {
    const segGroup = new THREE.Group();
    if (s === 0) {
      segGroup.position.set(mountPos.x, mountPos.y + 0.09, mountPos.z);
    } else {
      segGroup.position.set(0, segLen, 0);
    }
    const t0 = s / whipSegCount;
    const t1 = (s + 1) / whipSegCount;
    const rBot = THREE.MathUtils.lerp(0.015, 0.007, t0);
    const rTop = THREE.MathUtils.lerp(0.015, 0.007, t1);
    const segMesh = new THREE.Mesh(smoothCylinder(rTop, rBot, segLen, 14), cageMat);
    segMesh.position.y = segLen * 0.5;
    segMesh.castShadow = true;
    segGroup.add(segMesh);
    whipParent.add(segGroup);
    whipSegments.push(segGroup);
    whipParent = segGroup;
  }

  const poleTipBall = new THREE.Mesh(new THREE.SphereGeometry(0.023, 16, 14), shockMat);
  poleTipBall.position.y = segLen;
  whipParent.add(poleTipBall);

  const flagAnchor = new THREE.Group();
  flagAnchor.position.set(0, segLen - 0.02, 0);
  whipParent.add(flagAnchor);

  const flagCols = 14;
  const flagRows = 6;
  const flagLen = 0.88;
  const flagHeight = 0.44;
  const flagGeo = new THREE.BufferGeometry();
  const flagVertCount = (flagCols + 1) * (flagRows + 1);
  const positions = new Float32Array(flagVertCount * 3);
  const flagU = new Float32Array(flagVertCount);
  const flagNy = new Float32Array(flagVertCount);
  const flagRestY = new Float32Array(flagVertCount);
  const flagRestZ = new Float32Array(flagVertCount);
  const uvs = new Float32Array(flagVertCount * 2);
  const indices: number[] = [];

  for (let iy = 0; iy <= flagRows; iy++) {
    const v = iy / flagRows;
    const ny = (v - 0.5) * 2;
    for (let ix = 0; ix <= flagCols; ix++) {
      const u = ix / flagCols;
      const idx = iy * (flagCols + 1) + ix;
      const taper = THREE.MathUtils.lerp(1.0, 0.62, u);
      const notch = u > 0.72 ? 1.0 - Math.max(0, 1 - Math.abs(ny) * 2.2) * ((u - 0.72) / 0.28) * 0.42 : 1.0;
      const yPos = ny * (flagHeight * 0.5) * taper - flagHeight * 0.48;
      const zPos = u * flagLen * notch;

      positions[idx * 3 + 0] = 0;
      positions[idx * 3 + 1] = yPos;
      positions[idx * 3 + 2] = zPos;

      flagU[idx] = u;
      flagNy[idx] = ny;
      flagRestY[idx] = yPos;
      flagRestZ[idx] = zPos;
      uvs[idx * 2 + 0] = u;
      uvs[idx * 2 + 1] = v;
    }
  }
  for (let iy = 0; iy < flagRows; iy++) {
    for (let ix = 0; ix < flagCols; ix++) {
      const a = iy * (flagCols + 1) + ix;
      const b = a + 1;
      const c = a + (flagCols + 1);
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }
  flagGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  flagGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  flagGeo.setIndex(indices);
  flagGeo.computeVertexNormals();

  const flagMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: livery.accent,
      map: textures.metalPaintMap,
      normalMap: textures.sandNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
      envMapIntensity: 0.25,
      roughness: 0.92,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
    { color: '#ffd994', intensity: 0.72, power: 2.6 }
  );
  const flagSss = applySubsurfaceScattering(flagMat, {
    color: new THREE.Color(livery.accent).lerp(new THREE.Color('#ffbe66'), 0.45),
    intensity: 0.85,
    distortion: 0.45,
    power: 2.8,
    scale: 1.5,
    rim: 0.45,
    thin: true,
  });
  const flagMesh = new THREE.Mesh(flagGeo, flagMat);
  flagMesh.castShadow = true;
  flagAnchor.add(flagMesh);

  // Soft radial contact shadow grounded cleanly beneath tightened adventure dirt bike
  const shadowGeo = new THREE.PlaneGeometry(1.68, 2.88);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowPlane = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  shadowPlane.position.set(0, 0.05, -0.2);
  root.add(shadowPlane);

  const wheels: THREE.Object3D[] = [frontWheel, rearWheel];

  const updateBodyColor = (hex: string) => {
    bodyMat.color.set(hex);
    bodyMatDark.color.set(hex).multiplyScalar(0.74);
    bodyMatMatte.color.set(hex).multiplyScalar(0.84);
  };

  const setLivery = (next: BuggyLivery) => {
    updateBodyColor(next.body);
    accentMat.color.set(next.accent);
    cageMat.color.set(next.cage);
    shockMat.color.set(next.shock);
    shockMat.emissive.set(next.shock);
    flagMat.color.set(next.accent);
    flagSss.color.value.set(next.accent).lerp(new THREE.Color('#ffbe66'), 0.45);
    scarfSss.color.value.set('#fbbf24');
    const prev = numberPlateTex;
    numberPlateTex = createNumberPlateTexture(next.number, next.body, next.accent);
    numberPlateMat.map = numberPlateTex;
    numberPlateMat.needsUpdate = true;
    prev.dispose();
  };

  let isCockpit = false;
  const setCockpitView = (active: boolean) => {
    isCockpit = active;
    helmetPivot.visible = !active;
    backPack.visible = !active;
    scarfWrap.visible = !active;
    scarfWrapInner.visible = !active;
    for (let i = 0; i < scarfTails.length; i++) {
      scarfTails[i].anchor.visible = !active;
    }
  };

  const setBloomEnabled = (enabled: boolean) => {
    headLightMat.emissiveIntensity = enabled ? 3.0 : 1.7;
  };

  let wheelSpinAngle = 0;
  let leanAngle = 0;
  let suspBob = 0;
  let poleBendX = 0;
  let poleVelX = 0;
  let poleBendZ = 0;
  let poleVelZ = 0;
  let prevGroundClearance = 0;
  let flagPhase = 0;
  const whipWeights = [0.06, 0.12, 0.2, 0.28, 0.34];
  const whipWeightSum = whipWeights.reduce((a, b) => a + b, 0);

  const _shoulderW = new THREE.Vector3();
  const _gripW = new THREE.Vector3();
  const _elbowW = new THREE.Vector3();
  const _armPole = new THREE.Vector3();
  const _hipW = new THREE.Vector3();
  const _pegW = new THREE.Vector3();
  const _kneeW = new THREE.Vector3();
  const _legPole = new THREE.Vector3();
  const _leanQuat = new THREE.Quaternion();
  const _clampedTarget = new THREE.Vector3();
  const _scarfTemp = new THREE.Vector3();
  const _scarfDelta = new THREE.Vector3();

  const updateVisuals: BuggyRig['updateVisuals'] = ({
    dt,
    speed,
    steerAngle,
    pitch,
    roll,
    bounce,
    isBraking,
    isBoosting,
    groundClearance,
    time,
    latAccel,
    backfireIntensity = 0,
  }) => {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);

    // 1. Steer front telescopic forks + handlebars + beak fender + front wheel cleanly
    frontLeftSteer.rotation.y = steerAngle;

    // 2. Spin both knobby wheels proportionally
    wheelSpinAngle -= (speed * safeDt) / FRONT_WHEEL_R;
    frontWheel.rotation.x = wheelSpinAngle;
    rearWheel.rotation.x = (wheelSpinAngle * FRONT_WHEEL_R) / REAR_WHEEL_R;

    // 3. Suspension bob & chassis pitch/roll + authentic desert bike turn lean
    const targetBob = Math.sin(time * 8.2) * Math.min(0.016, Math.abs(speed) * 0.00055);
    suspBob = THREE.MathUtils.damp(suspBob, targetBob, 12, safeDt);
    bodyGroup.position.y = bounce + suspBob;
    bodyGroup.rotation.x = pitch;
    bodyGroup.rotation.z = roll;

    const speedLeanFactor = THREE.MathUtils.clamp(Math.abs(speed) / 18, 0.2, 1.0);
    const latLean =
      latAccel !== undefined
        ? THREE.MathUtils.clamp(-latAccel * 0.022, -0.34, 0.34)
        : 0;
    const steerLean = THREE.MathUtils.clamp(steerAngle * 0.95 * speedLeanFactor, -0.32, 0.32);
    const targetLean = THREE.MathUtils.clamp(steerLean + latLean * 0.65, -0.38, 0.38);
    leanAngle = THREE.MathUtils.damp(leanAngle, targetLean, 9.5, safeDt);
    leanGroup.rotation.z = leanAngle;

    // Rider body dynamically absorbs suspension bounce + leans slightly further into corners & looks into apex
    const riderBounceSquat = THREE.MathUtils.clamp(-bounce * 0.38 + suspBob * 0.6, -0.05, 0.04);
    riderGroup.position.y = riderBounceSquat;
    torsoGroup.rotation.x = -0.32 - Math.min(0.06, Math.abs(riderBounceSquat) * 0.9);
    torsoGroup.rotation.z = leanAngle * 0.2;
    helmetPivot.rotation.y = THREE.MathUtils.damp(helmetPivot.rotation.y, steerAngle * 0.58, 10, safeDt);

    // 4. Sync world transforms & run Analytical Two-Bone IK for BOTH Arms and BOTH Legs
    leanGroup.updateMatrixWorld(true);
    leanGroup.getWorldQuaternion(_leanQuat);

    for (let i = 0; i < armsIK.length; i++) {
      const arm = armsIK[i];
      arm.shoulderAnchor.getWorldPosition(_shoulderW);
      const gripAnchor = arm.side < 0 ? gripAnchors.left : gripAnchors.right;
      gripAnchor.getWorldPosition(_gripW);

      // Pole vector points elbows outward laterally, slightly down & back for athletic MX stance
      _armPole.set(arm.side * 1.1, -0.45, 0.32).applyQuaternion(_leanQuat).normalize();
      solveTwoBoneIK(_shoulderW, _gripW, L1_ARM, L2_ARM, _armPole, _elbowW, _clampedTarget);

      aimLimbSegment(arm.upperPivot, arm.upperMesh, _shoulderW, _elbowW);
      aimLimbSegment(arm.forearmPivot, arm.forearmMesh, _elbowW, _clampedTarget);
    }

    for (let i = 0; i < legsIK.length; i++) {
      const leg = legsIK[i];
      leg.hipAnchor.getWorldPosition(_hipW);
      // Lock boot sole target directly onto the footpeg at (side * 0.245, 0.385, 0.14) in leanGroup space
      _pegW.set(leg.side * 0.245, 0.385, 0.14);
      leanGroup.localToWorld(_pegW);

      // Pole vector points knees cleanly forward (-Z) and slightly outward around tank shrouds
      _legPole.set(leg.side * 0.26, 0.18, -1.0).applyQuaternion(_leanQuat).normalize();
      solveTwoBoneIK(_hipW, _pegW, L1_LEG, L2_LEG, _legPole, _kneeW, _clampedTarget);

      aimLimbSegment(leg.thighPivot, leg.thighMesh, _hipW, _kneeW);
      aimLimbSegment(leg.shinPivot, leg.shinMesh, _kneeW, _clampedTarget);

      // Place riding boot foot firmly on the footpeg aligned with bike chassis
      const pegLocal = leanGroup.worldToLocal(_clampedTarget.clone());
      leg.bootFoot.position.set(pegLocal.x, pegLocal.y - 0.015, pegLocal.z - 0.045);
    }

    // 5. Wind-reactive Cloth Physics (Multi-Segment Verlet Ribbon Chain) for Both Scarf Tails
    const windSpeed = Math.max(2.5, Math.abs(speed) + (isBoosting ? 18 : 0));
    const latWhip = leanAngle * 1.45 - steerAngle * 0.6;
    for (let t = 0; t < scarfTails.length; t++) {
      const tail = scarfTails[t];
      tail.nodes[0].set(0, 0, 0);
      tail.prevNodes[0].set(0, 0, 0);

      for (let n = 1; n <= tail.segCount; n++) {
        const u = n / tail.segCount;
        const cur = tail.nodes[n];
        const prev = tail.prevNodes[n];

        const vx = (cur.x - prev.x) * 0.86;
        const vy = (cur.y - prev.y) * 0.86;
        const vz = (cur.z - prev.z) * 0.86;
        prev.copy(cur);

        const flutter =
          Math.sin(time * (7.5 + windSpeed * 0.28) - u * 6.5 + tail.phaseOffset) *
          (0.016 + Math.min(0.045, windSpeed * 0.0014)) *
          u;
        const vertRipple =
          Math.cos(time * (6.2 + windSpeed * 0.22) - u * 5.2 + tail.phaseOffset) *
          (0.01 + Math.min(0.028, windSpeed * 0.0009)) *
          u;

        // Wind drags nodes backward (+Z), gravity gently sags low-speed (-Y), turns whip sideways (X)
        const windForceZ = (0.04 + windSpeed * 0.0085) * safeDt * 60;
        const gravityY = -0.028 * (1 - Math.min(0.65, windSpeed / 42)) * safeDt * 60;
        const spreadX = (tail.restSpreadX * 0.12 - latWhip * 0.025) * safeDt * 60;

        cur.x += vx + flutter + spreadX;
        cur.y += vy + gravityY + vertRipple;
        cur.z += vz + windForceZ;
      }

      // Distance constraint relaxation pass (4 iterations for taut cloth ribbon length)
      for (let iter = 0; iter < 4; iter++) {
        for (let n = 1; n <= tail.segCount; n++) {
          const a = tail.nodes[n - 1];
          const b = tail.nodes[n];
          _scarfDelta.subVectors(b, a);
          const dist = _scarfDelta.length();
          if (dist > 1e-5) {
            const diff = (dist - tail.segLen) / dist;
            if (n === 1) {
              b.addScaledVector(_scarfDelta, -diff);
            } else {
              a.addScaledVector(_scarfDelta, diff * 0.35);
              b.addScaledVector(_scarfDelta, -diff * 0.65);
            }
          }
          // Keep tail outside rider back armor so it never clips into the pack
          if (b.z < n * tail.segLen * 0.35 && b.y < 0.05) {
            b.z = n * tail.segLen * 0.35;
          }
        }
      }

      // Write animated cloth strip vertices
      const posAttr = tail.geo.attributes.position as THREE.BufferAttribute;
      for (let n = 0; n <= tail.segCount; n++) {
        const u = n / tail.segCount;
        const center = tail.nodes[n];
        const halfW = tail.halfWidthBase * (1 - u * 0.42);
        const rollWave = Math.sin(time * 9.0 - u * 5.0 + tail.phaseOffset) * 0.015 * u;
        _scarfTemp.set(halfW, rollWave, 0);

        posAttr.setXYZ(n * 2, center.x - _scarfTemp.x, center.y - _scarfTemp.y, center.z);
        posAttr.setXYZ(n * 2 + 1, center.x + _scarfTemp.x, center.y + _scarfTemp.y, center.z);
      }
      posAttr.needsUpdate = true;
      tail.geo.computeVertexNormals();
    }

    // 6. Rear brake light intensity (toned crimson idle, vivid braking)
    brakeLights.emissiveIntensity = isBraking ? 5.6 : 0.95;

    // 7. Grounded soft contact shadow
    const heightFactor = THREE.MathUtils.clamp(1 - groundClearance / 14, 0.14, 1);
    (shadowPlane.material as THREE.MeshBasicMaterial).opacity = 0.85 * heightFactor;
    shadowPlane.scale.setScalar(1 + Math.min(0.65, groundClearance * 0.06));
    shadowPlane.position.y = -groundClearance + 0.05;

    // 8. Exact spring-inertia whip antenna flagpole + SSS cloth wave physics
    const latInertia =
      latAccel !== undefined
        ? -latAccel * 0.022 + steerAngle * 0.28
        : steerAngle * 1.45 - roll * 1.2;
    const roadRippleX = Math.sin(time * (11 + speed * 0.18)) * Math.min(0.08, speed * 0.0018);
    const targetBendX = THREE.MathUtils.clamp(latInertia + roadRippleX, -1.05, 1.05);

    const landKick = prevGroundClearance > 0.35 && groundClearance <= 0.08 ? 0.28 : 0;
    prevGroundClearance = groundClearance;
    const windDrag =
      speed * 0.02 + (isBoosting ? 0.38 : 0) - (isBraking ? 0.52 : 0) - pitch * 1.35 + landKick;
    const targetBendZ = THREE.MathUtils.clamp(windDrag, -0.32, 1.02);

    const stiffness = 26;
    const damping = 4.4;
    poleVelX += ((targetBendX - poleBendX) * stiffness - poleVelX * damping) * safeDt;
    poleBendX = THREE.MathUtils.clamp(poleBendX + poleVelX * safeDt, -1.25, 1.25);

    poleVelZ += ((targetBendZ - poleBendZ) * (stiffness * 0.85) - poleVelZ * (damping * 1.05)) * safeDt;
    poleBendZ = THREE.MathUtils.clamp(poleBendZ + poleVelZ * safeDt, -0.5, 1.25);

    for (let s = 0; s < whipSegCount; s++) {
      const w = whipWeights[s] / whipWeightSum;
      whipSegments[s].rotation.z = -poleBendX * w;
      whipSegments[s].rotation.x = poleBendZ * w;
    }

    flagAnchor.rotation.x = -poleBendZ * 0.72;
    flagAnchor.rotation.z = poleBendX * 0.28;

    flagPhase += safeDt * (7.2 + speed * 0.34 + (isBoosting ? 12.5 : 0));
    const speedFactor = Math.min(1, speed / 34);
    const waveAmpBase = 0.055 + speedFactor * 0.24 + (isBoosting ? 0.14 : 0);
    const gravitySag = THREE.MathUtils.clamp(1 - speed / 22, 0, 1) * 0.38;
    const whipTrailX = poleBendX * 0.26 - poleVelX * 0.055;

    const flagPos = flagGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < flagVertCount; i++) {
      const u = flagU[i];
      if (u <= 0.001) continue;
      const ny = flagNy[i];
      const env = Math.pow(u, 1.15);
      const amp = waveAmpBase * env;
      const wave1 = Math.sin(u * 7.8 - flagPhase + ny * 0.65);
      const wave2 = Math.sin(u * 14.5 - flagPhase * 1.65 - ny * 2.15) * 0.34;
      const flutter =
        Math.sin(u * 23.0 - flagPhase * 2.75 + ny * 3.9) * (isBoosting ? 0.2 : 0.1) * u;
      const waveX = (wave1 + wave2 + flutter) * amp + whipTrailX * u * u;
      const verticalRipple =
        Math.sin(u * 9.5 - flagPhase * 1.15 + ny * 1.4) * (0.045 + speedFactor * 0.06) * env;
      const sagY = -gravitySag * u * u;
      const foldZ = flagRestZ[i] - Math.abs(waveX) * 0.16 * u;
      flagPos.setX(i, waveX);
      flagPos.setY(i, flagRestY[i] + verticalRipple + sagY);
      flagPos.setZ(i, foldZ);
    }
    flagPos.needsUpdate = true;
    flagGeo.computeVertexNormals();

    // 9. Nitrous / Backfire exhaust flames from upswept tail silencer
    const showBackfire = !isBoosting && backfireIntensity > 0.02;
    if (isBoosting) {
      flameMat.uniforms.uHeatShift.value = 0.5 + 0.5 * Math.sin(time * 28.0);
    } else if (showBackfire) {
      backfireMat.uniforms.uHeatShift.value = THREE.MathUtils.clamp(backfireIntensity * 0.85, 0, 1);
    }
    for (let i = 0; i < flames.length; i++) {
      const f = flames[i];
      if (isBoosting) {
        if (f.material !== flameMat) {
          f.material = flameMat;
          const cross = f.children[0] as THREE.Mesh | undefined;
          if (cross) cross.material = flameMat;
        }
        f.visible = true;
        const flicker = 0.84 + Math.sin(time * 48) * 0.24 + Math.random() * 0.16;
        f.scale.set(0.95 + Math.random() * 0.22, 0.95 + Math.random() * 0.22, flicker * 1.45);
      } else if (showBackfire) {
        if (f.material !== backfireMat) {
          f.material = backfireMat;
          const cross = f.children[0] as THREE.Mesh | undefined;
          if (cross) cross.material = backfireMat;
        }
        f.visible = true;
        const popScale = backfireIntensity * (0.85 + Math.sin(time * 62) * 0.22);
        const w = 0.72 + popScale * 0.42;
        f.scale.set(w, w, 0.75 + popScale * 1.12);
      } else {
        f.visible = false;
      }
    }

    if (isPlayer && isCockpit) {
      helmetPivot.visible = false;
    }
  };

  const dispose = () => {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geos.add(obj.geometry);
        const list = Array.isArray(obj.material) ? obj.material : [obj.material];
        list.forEach((m) => mats.add(m));
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    flameMat.dispose();
    backfireMat.dispose();
    numberPlateTex.dispose();
  };

  return {
    root,
    bodyGroup,
    frontLeftSteer,
    frontRightSteer,
    wheels,
    flames,
    brakeLights,
    shadowPlane,
    bodyMaterials: [bodyMat, bodyMatDark],
    accentMaterials: [accentMat],
    cageMaterial: cageMat,
    shockMaterial: shockMat,
    numberPlateMat,
    numberPlateTex,
    cockpitEyeBase: new THREE.Vector3(0, 1.56, -0.14),
    cockpitLookBase: new THREE.Vector3(0, 1.38, -10.5),
    getLeanAngle: () => leanAngle,
    setLivery,
    updateBodyColor,
    setCockpitView,
    setBloomEnabled,
    updateVisuals,
    dispose,
  };
}
