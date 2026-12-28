import * as THREE from 'three';
import type { BuggyLivery } from './types';
import type { BuggyRig } from './buggy';
import { createNumberPlateTexture, type ProceduralTextureSet } from './textures';
import { applyFresnelRim, applySubsurfaceScattering, createAnimatedFireMaterial } from './sss';
import {
  createChunkyTireGeometry,
  createRoundedRimBarrelGeometry,
  roundedBox,
  smoothCapsule,
  smoothCylinder,
  smoothTorus,
} from './vehicleGeometry';

const FRONT_WHEEL_R = 0.6;
const REAR_WHEEL_R = 0.62;
const FRONT_WHEEL_W = 0.52;
const REAR_WHEEL_W = 0.56;
const FRONT_Z = -1.68;
const REAR_Z = 1.58;
const FRONT_TRACK_X = 1.32;
const REAR_TRACK_X = 1.34;

function createExpeditionWheelMesh(
  radius: number,
  width: number,
  tireMat: THREE.MeshStandardMaterial,
  rimMat: THREE.MeshStandardMaterial,
  hubMat: THREE.MeshStandardMaterial,
  accentMat: THREE.MeshStandardMaterial,
  lugCount = 16
): THREE.Group {
  const wheel = new THREE.Group();

  const tireGeo = createChunkyTireGeometry(radius * 0.955, width, 0.54, 36);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  wheel.add(tire);

  const lugGeo = roundedBox(width * 0.92, radius * 0.105, radius * 0.16, 0.016, 2);
  const lugSideGeo = roundedBox(width * 1.0, radius * 0.085, radius * 0.12, 0.014, 2);
  for (let i = 0; i < lugCount; i++) {
    const angle = (i / lugCount) * Math.PI * 2;
    const sinA = Math.sin(angle);
    const cosA = Math.cos(angle);
    const r = radius * 0.96;
    const lug = new THREE.Mesh(i % 2 === 0 ? lugGeo : lugSideGeo, tireMat);
    lug.position.set(i % 2 === 0 ? 0 : i % 4 === 1 ? -0.024 : 0.024, cosA * r, sinA * r);
    lug.rotation.x = -angle;
    wheel.add(lug);
  }

  const ringGeo = smoothTorus(radius * 0.72, radius * 0.1, 14, 32);
  ringGeo.rotateY(Math.PI / 2);
  const ringL = new THREE.Mesh(ringGeo, tireMat);
  ringL.position.x = -width * 0.41;
  const ringR = ringL.clone();
  ringR.position.x = width * 0.41;
  wheel.add(ringL, ringR);

  const rimGeo = createRoundedRimBarrelGeometry(radius * 0.54, width * 0.94, 32);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  wheel.add(rim);

  const rotorGeo = smoothCylinder(radius * 0.39, radius * 0.39, 0.05, 24);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, hubMat);
  rotor.position.x = width * 0.16;
  wheel.add(rotor);

  const lockGeo = smoothTorus(radius * 0.53, 0.036, 12, 32);
  lockGeo.rotateY(Math.PI / 2);
  const lockOut = new THREE.Mesh(lockGeo, accentMat);
  lockOut.position.x = width * 0.48;
  const lockIn = lockOut.clone();
  lockIn.position.x = -width * 0.48;
  wheel.add(lockOut, lockIn);

  const boltGeo = smoothCylinder(0.02, 0.02, 0.04, 10);
  boltGeo.rotateZ(Math.PI / 2);
  for (let b = 0; b < 8; b++) {
    const ba = (b / 8) * Math.PI * 2;
    const br = radius * 0.53;
    const boltOut = new THREE.Mesh(boltGeo, hubMat);
    boltOut.position.set(width * 0.5, Math.cos(ba) * br, Math.sin(ba) * br);
    const boltIn = new THREE.Mesh(boltGeo, hubMat);
    boltIn.position.set(-width * 0.5, Math.cos(ba) * br, Math.sin(ba) * br);
    wheel.add(boltOut, boltIn);
  }

  const spokeGeo = roundedBox(width * 1.0, radius * 0.92, 0.072, 0.014, 2);
  for (let s = 0; s < 3; s++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.rotation.x = (s * Math.PI) / 3;
    wheel.add(spoke);
  }

  const hubGeo = smoothCylinder(radius * 0.19, radius * 0.23, width * 1.1, 20);
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, hubMat);
  const nutGeo = smoothCylinder(radius * 0.09, radius * 0.09, width * 1.17, 12);
  nutGeo.rotateZ(Math.PI / 2);
  const nut = new THREE.Mesh(nutGeo, accentMat);
  wheel.add(hub, nut);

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

function addCoilSpringBetween(
  parent: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  coilRadius: number,
  wireRadius: number,
  turns: number,
  mat: THREE.Material
): void {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const group = new THREE.Group();
  group.position.copy(a).addScaledVector(dir, 0.5);
  group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());

  const ringGeo = smoothTorus(coilRadius, wireRadius, 10, 20);
  ringGeo.rotateX(Math.PI / 2);
  const startY = -len * 0.34;
  const endY = len * 0.34;
  for (let i = 0; i < turns; i++) {
    const t = turns > 1 ? i / (turns - 1) : 0.5;
    const coil = new THREE.Mesh(ringGeo, mat);
    coil.position.y = THREE.MathUtils.lerp(startY, endY, t);
    coil.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.14;
    group.add(coil);
  }
  parent.add(group);
}

function createVanDashGaugeTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#12100e';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let y = 0; y < h; y += 4) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  const drawDial = (
    cx: number,
    cy: number,
    r: number,
    ticks: number,
    redFrom: number,
    label: string,
    nums: string[]
  ) => {
    const grad = ctx.createRadialGradient(cx, cy - r * 0.2, r * 0.1, cx, cy, r);
    grad.addColorStop(0, '#211d1a');
    grad.addColorStop(1, '#090807');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#5c5249';
    ctx.lineWidth = 5;
    ctx.stroke();

    const startA = Math.PI * 0.75;
    const sweep = Math.PI * 1.5;

    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 12, startA + sweep * redFrom, startA + sweep);
    ctx.stroke();

    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= ticks; i++) {
      const t = i / ticks;
      const a = startA + sweep * t;
      const major = i % 2 === 0;
      const rIn = r - (major ? 26 : 17);
      const rOut = r - 6;
      ctx.strokeStyle = t >= redFrom ? '#f87171' : '#fef3c7';
      ctx.lineWidth = major ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
      ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
      ctx.stroke();

      if (major && nums[i / 2]) {
        const rn = r - 44;
        ctx.fillStyle = t >= redFrom ? '#fca5a5' : '#fde68a';
        ctx.fillText(nums[i / 2], cx + Math.cos(a) * rn, cy + Math.sin(a) * rn);
      }
    }

    ctx.fillStyle = 'rgba(254, 243, 199, 0.78)';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(label, cx, cy + r * 0.42);
  };

  drawDial(155, 134, 102, 16, 0.75, 'RPM x1000', ['0', '1', '2', '3', '4', '5', '6', '7', '8']);
  drawDial(372, 144, 78, 12, 0.8, 'BOOST', ['0', '', '1', '', '2', '', '3']);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Flared rugged overland wheel-arch cladding lip hugging each lifted wheel well. */
function createWheelArchCladding(
  archRadius: number,
  flareOut: number,
  mat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  const outerR = archRadius + 0.14;
  shape.absarc(0, 0, outerR, Math.PI, 0, true);
  shape.absarc(0, 0, archRadius - 0.02, 0, Math.PI, false);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: flareOut,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 3,
    curveSegments: 18,
  });
  geo.computeVertexNormals();
  geo.rotateY(Math.PI / 2);
  const arch = new THREE.Mesh(geo, mat);
  arch.castShadow = true;
  arch.receiveShadow = true;
  g.add(arch);
  return g;
}

export function createExpeditionVanRig(
  livery: BuggyLivery,
  textures: ProceduralTextureSet,
  isPlayer: boolean
): BuggyRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Exact 5-layer PBR material pipeline matching Buggy & Trophy Truck
  const bodyMat = applyFresnelRim(
    new THREE.MeshPhysicalMaterial({
      color: livery.body,
      map: textures.metalPaintMap,
      normalMap: textures.metalPaintNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: textures.metalPaintRoughness,
      metalnessMap: textures.metalPaintMetalness,
      aoMap: textures.metalPaintAO,
      aoMapIntensity: 1.7,
      envMapIntensity: 0.36,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.36,
      clearcoatRoughness: 0.38,
    }),
    { color: '#ffd58e', intensity: 0.72, power: 2.8 }
  );
  const bodyMatDark = applyFresnelRim(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(livery.body).multiplyScalar(0.8),
      map: textures.metalPaintMap,
      normalMap: textures.metalPaintNormal,
      normalScale: new THREE.Vector2(1.5, 1.5),
      roughnessMap: textures.metalPaintRoughness,
      metalnessMap: textures.metalPaintMetalness,
      aoMap: textures.metalPaintAO,
      aoMapIntensity: 1.85,
      envMapIntensity: 0.32,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.24,
      clearcoatRoughness: 0.48,
    }),
    { color: '#ffca7a', intensity: 0.6, power: 3.0 }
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
      aoMapIntensity: 1.55,
      envMapIntensity: 0.52,
      roughness: 1.0,
      metalness: 1.0,
    }),
    { color: '#ffe0a3', intensity: 0.68, power: 2.9 }
  );
  const cageMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: livery.cage,
      map: textures.rustedSteelMap,
      normalMap: textures.rustedSteelNormal,
      normalScale: new THREE.Vector2(1.55, 1.55),
      roughnessMap: textures.rustedSteelRoughness,
      metalnessMap: textures.rustedSteelMetalness,
      aoMap: textures.rustedSteelAO,
      aoMapIntensity: 1.75,
      envMapIntensity: 0.62,
      roughness: 1.0,
      metalness: 1.0,
    }),
    { color: '#ffd996', intensity: 0.88, power: 2.5 }
  );
  const claddingMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#1f1c1a',
      map: textures.rustedSteelMap,
      normalMap: textures.rustedSteelNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: textures.rustedSteelRoughness,
      aoMap: textures.rustedSteelAO,
      aoMapIntensity: 1.6,
      envMapIntensity: 0.35,
      roughness: 0.92,
      metalness: 0.15,
    }),
    { color: '#ffd699', intensity: 0.5, power: 3.0 }
  );
  const shockMat = new THREE.MeshStandardMaterial({
    color: livery.shock,
    map: textures.metalPaintMap,
    envMapIntensity: 0.48,
    roughness: 0.52,
    metalness: 0.4,
  });
  const metalMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#e8e4de',
      map: textures.rustedSteelMap,
      normalMap: textures.rustedSteelNormal,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughnessMap: textures.rustedSteelRoughness,
      metalnessMap: textures.rustedSteelMetalness,
      aoMap: textures.rustedSteelAO,
      aoMapIntensity: 1.55,
      envMapIntensity: 0.72,
      roughness: 1.0,
      metalness: 1.0,
    }),
    { color: '#ffe5b5', intensity: 0.76, power: 2.7 }
  );
  const aluminumMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#d6d3d1',
      map: textures.metalPaintMap,
      normalMap: textures.metalPaintNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: textures.metalPaintRoughness,
      aoMap: textures.metalPaintAO,
      aoMapIntensity: 1.2,
      envMapIntensity: 0.8,
      roughness: 0.34,
      metalness: 0.88,
    }),
    { color: '#fef3c7', intensity: 0.55, power: 2.8 }
  );
  const rustPatchMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#8c3c1d',
      map: textures.rustedSteelMap,
      normalMap: textures.rustedSteelNormal,
      normalScale: new THREE.Vector2(1.85, 1.85),
      roughnessMap: textures.rustedSteelRoughness,
      metalnessMap: textures.rustedSteelMetalness,
      aoMap: textures.rustedSteelAO,
      aoMapIntensity: 1.9,
      envMapIntensity: 0.45,
      roughness: 1.0,
      metalness: 1.0,
    }),
    { color: '#ffbd75', intensity: 0.52, power: 3.2 }
  );
  const gearCaseMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#a16207',
      map: textures.metalPaintMap,
      normalMap: textures.metalPaintNormal,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: textures.metalPaintRoughness,
      aoMap: textures.metalPaintAO,
      aoMapIntensity: 1.4,
      roughness: 0.7,
      metalness: 0.15,
    }),
    { color: '#fde68a', intensity: 0.42, power: 3.0 }
  );
  const fuelCanMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#b91c1c',
      map: textures.metalPaintMap,
      normalMap: textures.metalPaintNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: textures.metalPaintRoughness,
      aoMap: textures.metalPaintAO,
      aoMapIntensity: 1.4,
      roughness: 0.54,
      metalness: 0.3,
    }),
    { color: '#fca5a5', intensity: 0.45, power: 2.8 }
  );
  const sootMat = new THREE.MeshStandardMaterial({
    color: '#171311',
    envMapIntensity: 0.25,
    roughness: 0.96,
    metalness: 0.12,
  });
  const aoCavityMat = new THREE.MeshStandardMaterial({
    color: '#0d0806',
    envMapIntensity: 0.05,
    roughness: 1.0,
    metalness: 0.0,
  });
  const tireMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      map: textures.tireTreadMap,
      normalMap: textures.tireTreadNormal,
      normalScale: new THREE.Vector2(1.65, 1.65),
      roughnessMap: textures.tireTreadRoughness,
      aoMap: textures.tireTreadAO,
      aoMapIntensity: 1.68,
      envMapIntensity: 0.2,
      color: '#ebd7be',
      roughness: 1.0,
      metalness: 0.02,
    }),
    { color: '#ffcf8a', intensity: 0.58, power: 3.0 }
  );
  const rimMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#4a423b',
      map: textures.rustedSteelMap,
      normalMap: textures.rustedSteelNormal,
      normalScale: new THREE.Vector2(1.3, 1.3),
      roughnessMap: textures.rustedSteelRoughness,
      metalnessMap: textures.rustedSteelMetalness,
      aoMap: textures.rustedSteelAO,
      aoMapIntensity: 1.7,
      envMapIntensity: 0.65,
      roughness: 1.0,
      metalness: 1.0,
    }),
    { color: '#ffe0a6', intensity: 0.72, power: 2.8 }
  );
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#16222c',
    roughness: 0.09,
    metalness: 0.22,
    clearcoat: 1.0,
    opacity: 0.85,
    transparent: true,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: '#fef3c7',
    emissiveMap: textures.headlightEmissiveMap,
    emissiveIntensity: isPlayer ? 3.4 : 2.2,
    roughness: 0.1,
    toneMapped: false,
  });
  const ledBarMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    emissive: '#fef08a',
    emissiveIntensity: isPlayer ? 3.8 : 2.2,
    roughness: 0.1,
    toneMapped: false,
  });
  const amberMarkerMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#f59e0b',
    emissiveIntensity: 2.0,
    roughness: 0.2,
    toneMapped: false,
  });
  const brakeLights = new THREE.MeshStandardMaterial({
    color: '#dc2626',
    emissive: '#ef4444',
    emissiveMap: textures.taillightEmissiveMap,
    emissiveIntensity: 1.6,
    roughness: 0.2,
    toneMapped: false,
  });

  // Soft radial contact shadow grounded beneath expedition van
  const shadowGeo = new THREE.PlaneGeometry(4.2, 6.2);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.64,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.y = 0.04;
  root.add(shadowPlane);

  // 1. Lifted 4x4 Overland Chassis Frame, Skid Plate & Side Rock-Slider Steps
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(roundedBox(0.18, 0.22, 4.45, 0.028, 2), cageMat);
    rail.position.set(side * 0.56, 0.72, -0.02);
    rail.castShadow = true;
    rail.receiveShadow = true;
    bodyGroup.add(rail);

    // Side rock-slider steps + tread step bars below cab/cargo flank
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 1.24, 0.64, -1.04),
      new THREE.Vector3(side * 1.24, 0.64, 0.96),
      0.056,
      cageMat
    );
    const stepPlate = new THREE.Mesh(roundedBox(0.24, 0.04, 1.88, 0.012, 2), aluminumMat);
    stepPlate.position.set(side * 1.13, 0.67, -0.04);
    bodyGroup.add(stepPlate);
    for (const sz of [-0.88, 0.0, 0.88]) {
      addTubeBetween(
        bodyGroup,
        new THREE.Vector3(side * 0.62, 0.68, sz),
        new THREE.Vector3(side * 1.22, 0.64, sz),
        0.04,
        cageMat
      );
    }
  }
  const underbodyPan = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.14, 4.05), aoCavityMat);
  underbodyPan.position.set(0, 0.74, 0.02);
  bodyGroup.add(underbodyPan);

  // Angled heavy aluminum front skid plate protecting front diff & steering rack
  const skidPlate = new THREE.Mesh(roundedBox(1.42, 0.08, 0.92, 0.024, 3), aluminumMat);
  skidPlate.position.set(0, 0.64, -2.14);
  skidPlate.rotation.x = -0.52;
  skidPlate.castShadow = true;
  bodyGroup.add(skidPlate);

  // 2. High-Roof Overland Van Body Silhouette (sculpted nose, full panel-van sides, high roof)
  // Short stubby rugged overland engine hood
  const hood = new THREE.Mesh(roundedBox(1.96, 0.44, 0.92, 0.085, 3), bodyMat);
  hood.position.set(0, 1.26, -1.86);
  hood.rotation.x = 0.12;
  hood.castShadow = true;
  hood.receiveShadow = true;
  bodyGroup.add(hood);

  // Raised center hood louver cowl & racing accent stripe
  const hoodCowl = new THREE.Mesh(roundedBox(0.92, 0.08, 0.68, 0.026, 3), bodyMatDark);
  hoodCowl.position.set(0, 1.49, -1.78);
  hoodCowl.rotation.x = 0.12;
  const hoodStripe = new THREE.Mesh(roundedBox(0.36, 0.03, 0.88, 0.01, 2), accentMat);
  hoodStripe.position.set(0, 1.54, -1.82);
  hoodStripe.rotation.x = 0.12;
  bodyGroup.add(hoodCowl, hoodStripe);

  // Number plate decals on hood & side cargo panels
  let numberPlateTex = createNumberPlateTexture(livery.number, livery.body, livery.accent);
  const numberPlateMat = new THREE.MeshStandardMaterial({
    map: numberPlateTex,
    roughness: 0.4,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const hoodPlateGeo = new THREE.PlaneGeometry(0.58, 0.5);
  hoodPlateGeo.rotateX(-Math.PI / 2 + 0.12);
  const hoodPlate = new THREE.Mesh(hoodPlateGeo, numberPlateMat);
  hoodPlate.position.set(0, 1.56, -1.8);
  bodyGroup.add(hoodPlate);

  // Main full-length van body (lower beltline tub + upper side walls + high-roof canopy)
  const lowerTub = new THREE.Mesh(roundedBox(2.14, 0.68, 3.68, 0.08, 3), bodyMat);
  lowerTub.position.set(0, 1.18, 0.36);
  lowerTub.castShadow = true;
  lowerTub.receiveShadow = true;
  bodyGroup.add(lowerTub);

  // Rear upper panel-van cargo walls (left & right flanking solid walls behind front cab)
  for (const side of [-1, 1]) {
    const cargoWall = new THREE.Mesh(roundedBox(0.18, 0.84, 2.38, 0.045, 3), bodyMat);
    cargoWall.position.set(side * 0.98, 1.88, 1.0);
    cargoWall.castShadow = true;
    cargoWall.receiveShadow = true;
    bodyGroup.add(cargoWall);

    // Recessed horizontal panel-van body rib grooves & side overland stripe
    const sideRecess = new THREE.Mesh(roundedBox(0.04, 0.34, 2.08, 0.012, 2), bodyMatDark);
    sideRecess.position.set(side * 1.06, 1.88, 1.0);
    const sideCladding = new THREE.Mesh(roundedBox(0.06, 0.24, 3.72, 0.018, 2), claddingMat);
    sideCladding.position.set(side * 1.07, 0.94, 0.36);
    const sideStripe = new THREE.Mesh(roundedBox(0.05, 0.14, 3.62, 0.014, 2), accentMat);
    sideStripe.position.set(side * 1.08, 1.38, 0.36);
    bodyGroup.add(sideRecess, sideCladding, sideStripe);

    // Rugged side expedition number plate & small rear tinted side-cargo porthole window
    const sidePlate = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.6), numberPlateMat);
    sidePlate.position.set(side * 1.085, 1.86, 0.42);
    sidePlate.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    const cargoWin = new THREE.Mesh(roundedBox(0.05, 0.42, 0.86, 0.016, 2), glassMat);
    cargoWin.position.set(side * 1.07, 1.9, 1.48);
    const winTrim = new THREE.Mesh(roundedBox(0.06, 0.48, 0.92, 0.02, 2), claddingMat);
    winTrim.position.set(side * 1.055, 1.9, 1.48);
    bodyGroup.add(sidePlate, cargoWin, winTrim);

    // Front cab A-pillar, B-pillar & recessed cab door window + exterior mirror
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.99, 1.5, -1.44),
      new THREE.Vector3(side * 0.94, 2.34, -0.92),
      0.062,
      cageMat
    );
    const cabWin = new THREE.Mesh(roundedBox(0.04, 0.64, 0.94, 0.012, 2), glassMat);
    cabWin.position.set(side * 1.0, 1.88, -0.68);
    bodyGroup.add(cabWin);

    // Door handle on cab door
    const doorHandle = new THREE.Mesh(roundedBox(0.06, 0.05, 0.16, 0.016, 2), claddingMat);
    doorHandle.position.set(side * 1.09, 1.42, -0.42);
    bodyGroup.add(doorHandle);

    // Tall overland expedition side mirror
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 1.05, 1.62, -1.16),
      new THREE.Vector3(side * 1.32, 1.72, -1.14),
      0.025,
      cageMat
    );
    const mirrorHousing = new THREE.Mesh(roundedBox(0.2, 0.3, 0.1, 0.032, 3), claddingMat);
    mirrorHousing.position.set(side * 1.35, 1.74, -1.14);
    mirrorHousing.castShadow = true;
    const mirrorFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.15, 0.24),
      new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.12, metalness: 0.94 })
    );
    mirrorFace.position.set(side * 1.35, 1.74, -1.085);
    bodyGroup.add(mirrorHousing, mirrorFace);
  }

  // Sculpted High-Roof Overland Roofline Shell
  const highRoofMain = new THREE.Mesh(roundedBox(1.96, 0.26, 3.16, 0.085, 3), bodyMat);
  highRoofMain.position.set(0, 2.38, 0.62);
  highRoofMain.castShadow = true;
  highRoofMain.receiveShadow = true;
  bodyGroup.add(highRoofMain);

  // Sloped front aerodynamic brow fairing transitioning windshield -> high roof
  const roofBrow = new THREE.Mesh(roundedBox(1.92, 0.22, 0.56, 0.072, 3), bodyMatDark);
  roofBrow.position.set(0, 2.33, -0.98);
  roofBrow.rotation.x = 0.28;
  roofBrow.castShadow = true;
  bodyGroup.add(roofBrow);

  // Cab interior dark cavity backing
  const cabAO = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.72, 1.15), aoCavityMat);
  cabAO.position.set(0, 1.64, -0.78);
  bodyGroup.add(cabAO);

  // Sloped panoramic van windshield
  const windshield = new THREE.Mesh(roundedBox(1.78, 0.88, 0.06, 0.018, 2), glassMat);
  windshield.position.set(0, 1.92, -1.2);
  windshield.rotation.x = -0.46;
  bodyGroup.add(windshield);

  const sunBanner = new THREE.Mesh(roundedBox(1.8, 0.14, 0.07, 0.016, 2), accentMat);
  sunBanner.position.set(0, 2.22, -1.04);
  sunBanner.rotation.x = -0.46;
  bodyGroup.add(sunBanner);

  // 3. Distinctive Twin Vertical Rear Swing-Out Barn Doors + Hinges, Seam, Ladder & Spare Wheel
  for (const side of [-1, 1]) {
    const door = new THREE.Mesh(roundedBox(0.95, 1.44, 0.12, 0.036, 3), bodyMat);
    door.position.set(side * 0.495, 1.56, 2.18);
    door.castShadow = true;
    door.receiveShadow = true;
    bodyGroup.add(door);

    // Tinted upper barn door window + dark rubber gasket frame
    const doorWinTrim = new THREE.Mesh(roundedBox(0.68, 0.5, 0.05, 0.018, 2), claddingMat);
    doorWinTrim.position.set(side * 0.49, 1.92, 2.23);
    const doorWin = new THREE.Mesh(roundedBox(0.6, 0.42, 0.04, 0.014, 2), glassMat);
    doorWin.position.set(side * 0.49, 1.92, 2.245);
    bodyGroup.add(doorWinTrim, doorWin);

    // Heavy exposed barn-door hinges (2 per outer door edge)
    for (const hy of [1.14, 1.98]) {
      const hinge = new THREE.Mesh(roundedBox(0.14, 0.09, 0.1, 0.022, 2), cageMat);
      hinge.position.set(side * 0.94, hy, 2.23);
      bodyGroup.add(hinge);
    }

    // Center latch handle
    const handle = new THREE.Mesh(roundedBox(0.06, 0.16, 0.07, 0.018, 2), claddingMat);
    handle.position.set(side * 0.1, 1.44, 2.25);
    bodyGroup.add(handle);
  }
  // Crisp dark vertical center barn-door split seam
  const doorSeam = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.48, 0.14), aoCavityMat);
  doorSeam.position.set(0, 1.56, 2.19);
  bodyGroup.add(doorSeam);

  // Rear left barn-door mounted spare off-road wheel on heavy swing-out carrier
  const spareCarrier = new THREE.Mesh(roundedBox(0.68, 0.18, 0.14, 0.032, 2), cageMat);
  spareCarrier.position.set(-0.5, 1.38, 2.28);
  bodyGroup.add(spareCarrier);
  const rearSpare = createExpeditionWheelMesh(0.56, 0.4, tireMat, rimMat, metalMat, accentMat, 14);
  rearSpare.position.set(-0.5, 1.44, 2.48);
  rearSpare.rotation.y = Math.PI / 2;
  rearSpare.scale.setScalar(0.92);
  bodyGroup.add(rearSpare);

  // Rear right barn-door mounted tubular steel expedition ladder up to the roof rack
  for (const lx of [0.34, 0.72]) {
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(lx, 0.92, 2.34),
      new THREE.Vector3(lx, 2.52, 2.22),
      0.032,
      cageMat
    );
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(lx, 2.52, 2.22),
      new THREE.Vector3(lx, 2.56, 2.02),
      0.032,
      cageMat
    );
  }
  for (let r = 0; r < 5; r++) {
    const t = r / 4;
    const ry = THREE.MathUtils.lerp(1.08, 2.38, t);
    const rz = THREE.MathUtils.lerp(2.33, 2.23, t);
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(0.34, ry, rz),
      new THREE.Vector3(0.72, ry, rz),
      0.024,
      metalMat
    );
  }

  // 4. Heavy Front Overland Winch Bumper, Bull-Bar, Fog Pods & Raised Desert Snorkel
  const frontGrilleAO = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.46, 0.14), aoCavityMat);
  frontGrilleAO.position.set(0, 1.12, -2.32);
  bodyGroup.add(frontGrilleAO);

  for (let g = 0; g < 3; g++) {
    const slat = new THREE.Mesh(roundedBox(1.06, 0.045, 0.07, 0.012, 2), claddingMat);
    slat.position.set(0, 1.0 + g * 0.11, -2.36);
    bodyGroup.add(slat);
  }

  // Functional dual front headlights (paired with Night Mode god rays) + amber markers
  for (const side of [-1, 1]) {
    const hlHousing = new THREE.Mesh(roundedBox(0.38, 0.26, 0.12, 0.03, 2), cageMat);
    hlHousing.position.set(side * 0.76, 1.14, -2.34);
    const hlLens = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.18), headlightMat);
    hlLens.position.set(side * 0.76, 1.14, -2.405);
    hlLens.rotation.y = Math.PI;
    const amber = new THREE.Mesh(roundedBox(0.08, 0.22, 0.06, 0.016, 2), amberMarkerMat);
    amber.position.set(side * 0.96, 1.14, -2.35);
    bodyGroup.add(hlHousing, hlLens, amber);
  }

  // Heavy steel overland winch bumper & winch drum
  const frontBumperBeam = new THREE.Mesh(roundedBox(2.14, 0.26, 0.34, 0.055, 3), cageMat);
  frontBumperBeam.position.set(0, 0.84, -2.42);
  frontBumperBeam.castShadow = true;
  const winchDrum = new THREE.Mesh(smoothCylinder(0.11, 0.11, 0.44, 22), metalMat);
  winchDrum.rotation.z = Math.PI / 2;
  winchDrum.position.set(0, 0.92, -2.48);
  const fairlead = new THREE.Mesh(roundedBox(0.34, 0.12, 0.08, 0.022, 2), aluminumMat);
  fairlead.position.set(0, 0.86, -2.6);
  bodyGroup.add(frontBumperBeam, winchDrum, fairlead);

  // Tubular front bull-bar hoop + fog pods + tow shackles
  const bbL = new THREE.Vector3(-0.98, 0.96, -2.5);
  const bbR = new THREE.Vector3(0.98, 0.96, -2.5);
  const bbTopL = new THREE.Vector3(-0.58, 1.38, -2.52);
  const bbTopR = new THREE.Vector3(0.58, 1.38, -2.52);
  addTubeBetween(bodyGroup, bbL, bbTopL, 0.05, cageMat);
  addTubeBetween(bodyGroup, bbR, bbTopR, 0.05, cageMat);
  addTubeBetween(bodyGroup, bbTopL, bbTopR, 0.05, cageMat);
  addTubeBetween(bodyGroup, bbTopL, new THREE.Vector3(-0.58, 1.24, -2.32), 0.04, cageMat);
  addTubeBetween(bodyGroup, bbTopR, new THREE.Vector3(0.58, 1.24, -2.32), 0.04, cageMat);

  const fogPodGeo = smoothCylinder(0.105, 0.09, 0.13, 22);
  fogPodGeo.rotateX(Math.PI / 2);
  const fogLensGeo = new THREE.CircleGeometry(0.085, 22);
  for (const fx of [-0.32, 0.32]) {
    const pod = new THREE.Mesh(fogPodGeo, cageMat);
    pod.position.set(fx, 1.12, -2.52);
    const lens = new THREE.Mesh(fogLensGeo, headlightMat);
    lens.position.set(fx, 1.12, -2.588);
    lens.rotation.y = Math.PI;
    bodyGroup.add(pod, lens);
  }
  for (const sx of [-0.66, 0.66]) {
    const shackle = new THREE.Mesh(smoothTorus(0.075, 0.022, 10, 22), fuelCanMat);
    shackle.position.set(sx, 0.78, -2.59);
    shackle.rotation.x = 0.25;
    bodyGroup.add(shackle);
  }

  // Raised passenger-side desert air intake snorkel climbing right A-pillar
  const snorkelCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(1.08, 1.38, -1.62),
    new THREE.Vector3(1.12, 1.48, -1.36),
    new THREE.Vector3(1.06, 1.98, -1.1),
    new THREE.Vector3(1.04, 2.48, -0.82),
  ]);
  const snorkelGeo = new THREE.TubeGeometry(snorkelCurve, 24, 0.068, 16, false);
  snorkelGeo.computeVertexNormals();
  const snorkelTube = new THREE.Mesh(snorkelGeo, claddingMat);
  snorkelTube.castShadow = true;
  const snorkelHead = new THREE.Mesh(roundedBox(0.18, 0.2, 0.22, 0.04, 3), claddingMat);
  snorkelHead.position.set(1.04, 2.55, -0.82);
  const snorkelIntakeGrid = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), aoCavityMat);
  snorkelIntakeGrid.position.set(1.04, 2.55, -0.935);
  snorkelIntakeGrid.rotation.y = Math.PI;
  bodyGroup.add(snorkelTube, snorkelHead, snorkelIntakeGrid);

  // 5. Full-Length Expedition Roof Cargo Rack + Gear Boxes + Jerry Cans + Floodlight Bar
  const rackY = 2.56;
  const rackTopY = 2.72;
  const rackHalfW = 0.9;
  const rackFrontZ = -0.88;
  const rackRearZ = 2.08;

  // Lower & upper perimeter rails
  for (const ry of [rackY, rackTopY]) {
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(-rackHalfW, ry, rackFrontZ),
      new THREE.Vector3(-rackHalfW, ry, rackRearZ),
      0.032,
      cageMat
    );
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(rackHalfW, ry, rackFrontZ),
      new THREE.Vector3(rackHalfW, ry, rackRearZ),
      0.032,
      cageMat
    );
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(-rackHalfW, ry, rackFrontZ),
      new THREE.Vector3(rackHalfW, ry, rackFrontZ),
      0.032,
      cageMat
    );
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(-rackHalfW, ry, rackRearZ),
      new THREE.Vector3(rackHalfW, ry, rackRearZ),
      0.032,
      cageMat
    );
  }
  // Vertical basket stanchions & crossbars
  for (const rz of [-0.88, -0.14, 0.6, 1.34, 2.08]) {
    for (const rx of [-rackHalfW, rackHalfW]) {
      addTubeBetween(
        bodyGroup,
        new THREE.Vector3(rx, 2.48, rz),
        new THREE.Vector3(rx, rackTopY, rz),
        0.028,
        cageMat
      );
    }
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(-rackHalfW, rackY, rz),
      new THREE.Vector3(rackHalfW, rackY, rz),
      0.024,
      cageMat
    );
  }

  // Front-facing Expedition LED Floodlight Bar mounted on the front roof rack brow
  const ledHousing = new THREE.Mesh(roundedBox(1.66, 0.14, 0.15, 0.032, 3), cageMat);
  ledHousing.position.set(0, rackTopY + 0.04, rackFrontZ - 0.06);
  const ledLens = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.09), ledBarMat);
  ledLens.position.set(0, rackTopY + 0.04, rackFrontZ - 0.14);
  ledLens.rotation.y = Math.PI;
  bodyGroup.add(ledHousing, ledLens);
  for (let d = -3; d <= 3; d++) {
    const div = new THREE.Mesh(roundedBox(0.018, 0.1, 0.02, 0.005, 2), cageMat);
    div.position.set(d * 0.21, rackTopY + 0.04, rackFrontZ - 0.143);
    bodyGroup.add(div);
  }

  // Expedition gear cases strapped onto roof rack
  const gearBox1 = new THREE.Mesh(roundedBox(0.84, 0.24, 1.08, 0.042, 3), gearCaseMat);
  gearBox1.position.set(-0.38, rackY + 0.12, 0.04);
  gearBox1.castShadow = true;
  const gearBox2 = new THREE.Mesh(roundedBox(0.76, 0.2, 0.88, 0.038, 3), claddingMat);
  gearBox2.position.set(0.44, rackY + 0.1, -0.04);
  gearBox2.castShadow = true;
  bodyGroup.add(gearBox1, gearBox2);

  // Twin steel jerry cans + recovery traction boards on rear section of roof rack
  for (const jx of [-0.52, -0.18]) {
    const can = new THREE.Mesh(roundedBox(0.24, 0.34, 0.42, 0.038, 3), fuelCanMat);
    can.position.set(jx, rackY + 0.17, 1.38);
    can.castShadow = true;
    const cap = new THREE.Mesh(smoothCylinder(0.036, 0.036, 0.06, 16), aluminumMat);
    cap.position.set(jx, rackY + 0.36, 1.28);
    bodyGroup.add(can, cap);
  }
  const recoveryBoard = new THREE.Mesh(roundedBox(0.56, 0.06, 1.12, 0.018, 2), accentMat);
  recoveryBoard.position.set(0.44, rackY + 0.05, 1.22);
  bodyGroup.add(recoveryBoard);

  // 6. Rear Vertical Taillights, Heavy Step Bumper & Twin Nitrous Exhaust Pipes
  for (const side of [-1, 1]) {
    const tailBezel = new THREE.Mesh(roundedBox(0.13, 0.56, 0.1, 0.028, 3), cageMat);
    tailBezel.position.set(side * 1.02, 1.36, 2.21);
    const tailLens = new THREE.Mesh(roundedBox(0.09, 0.46, 0.05, 0.015, 2), brakeLights);
    tailLens.position.set(side * 1.02, 1.36, 2.265);
    bodyGroup.add(tailBezel, tailLens);
  }

  const rearBumper = new THREE.Mesh(roundedBox(2.14, 0.22, 0.28, 0.048, 3), cageMat);
  rearBumper.position.set(0, 0.84, 2.26);
  rearBumper.castShadow = true;
  bodyGroup.add(rearBumper);

  const flames: THREE.Mesh[] = [];
  const flameGeo = new THREE.PlaneGeometry(0.48, 1.62, 1, 6);
  flameGeo.translate(0, 0.81, 0);
  flameGeo.rotateX(Math.PI / 2);
  const flameMat = createAnimatedFireMaterial('nitro');
  const backfireMat = createAnimatedFireMaterial('oil');

  for (const side of [-1, 1]) {
    const exA = new THREE.Vector3(side * 0.52, 0.72, 1.8);
    const exB = new THREE.Vector3(side * 0.62, 0.76, 2.44);
    addTubeBetween(bodyGroup, exA, exB, 0.088, metalMat, 18);

    const sootTip = new THREE.Mesh(smoothTorus(0.09, 0.025, 12, 24), sootMat);
    sootTip.position.set(side * 0.62, 0.76, 2.44);
    bodyGroup.add(sootTip);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(side * 0.62, 0.76, 2.44);
    flame.renderOrder = 3;
    flame.visible = false;
    const crossCard = new THREE.Mesh(flameGeo, flameMat);
    crossCard.rotation.z = Math.PI / 2;
    crossCard.renderOrder = 3;
    flame.add(crossCard);
    bodyGroup.add(flame);
    flames.push(flame);
  }

  // 7. Flared Wheel-Arch Cladding & Exposed Lifted Suspension Arms + Coil-Over Shocks
  for (const side of [-1, 1]) {
    const frontArch = createWheelArchCladding(0.76, 0.24, claddingMat);
    frontArch.position.set(side === -1 ? -1.28 : 1.04, 0.84, FRONT_Z);
    const rearArch = createWheelArchCladding(0.78, 0.24, claddingMat);
    rearArch.position.set(side === -1 ? -1.3 : 1.06, 0.86, REAR_Z);
    bodyGroup.add(frontArch, rearArch);

    // Front double wishbone arms & coil-over damper
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.56, 0.68, FRONT_Z - 0.18),
      new THREE.Vector3(side * (FRONT_TRACK_X - 0.12), FRONT_WHEEL_R - 0.02, FRONT_Z),
      0.044,
      metalMat
    );
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.56, 0.68, FRONT_Z + 0.18),
      new THREE.Vector3(side * (FRONT_TRACK_X - 0.12), FRONT_WHEEL_R - 0.02, FRONT_Z),
      0.044,
      metalMat
    );
    const fShockTop = new THREE.Vector3(side * 0.64, 1.3, FRONT_Z);
    const fShockBot = new THREE.Vector3(side * (FRONT_TRACK_X - 0.24), FRONT_WHEEL_R + 0.06, FRONT_Z);
    addTubeBetween(bodyGroup, fShockTop, fShockBot, 0.036, metalMat);
    addCoilSpringBetween(bodyGroup, fShockTop, fShockBot, 0.076, 0.019, 7, shockMat);

    // Rear heavy trailing arm & coil-over shock
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.64, 0.68, 0.72),
      new THREE.Vector3(side * (REAR_TRACK_X - 0.12), REAR_WHEEL_R, REAR_Z),
      0.052,
      metalMat
    );
    const rShockTop = new THREE.Vector3(side * 0.72, 1.38, REAR_Z - 0.06);
    const rShockBot = new THREE.Vector3(side * (REAR_TRACK_X - 0.24), REAR_WHEEL_R + 0.08, REAR_Z);
    addTubeBetween(bodyGroup, rShockTop, rShockBot, 0.04, metalMat);
    addCoilSpringBetween(bodyGroup, rShockTop, rShockBot, 0.086, 0.02, 7, shockMat);
  }

  // 8. Cockpit Interior Driver Silhouette & Detailed Turning Rally Dash (for isPlayer)
  const seat = new THREE.Mesh(roundedBox(0.68, 0.56, 0.26, 0.058, 3), cageMat);
  seat.position.set(-0.38, 1.44, -0.58);
  const driverTorso = new THREE.Mesh(
    smoothCapsule(0.21, 0.19, 10, 18),
    new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.7 })
  );
  driverTorso.scale.set(1.04, 1.0, 0.78);
  driverTorso.position.set(-0.38, 1.46, -0.76);
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 24, 18),
    new THREE.MeshPhysicalMaterial({ color: '#f8fafc', roughness: 0.18, clearcoat: 1 })
  );
  helmet.position.set(-0.38, 1.8, -0.76);
  const visor = new THREE.Mesh(
    roundedBox(0.3, 0.12, 0.17, 0.038, 3),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.12, metalness: 0.8 })
  );
  visor.position.set(-0.38, 1.81, -0.9);
  const coSeat = new THREE.Mesh(roundedBox(0.66, 0.54, 0.24, 0.056, 3), cageMat);
  coSeat.position.set(0.4, 1.44, -0.58);
  bodyGroup.add(seat, driverTorso, helmet, visor, coSeat);

  let steeringWheelPivot: THREE.Group | null = null;
  let rpmNeedlePivot: THREE.Group | null = null;
  let boostNeedlePivot: THREE.Group | null = null;
  let dashGaugeTex: THREE.CanvasTexture | null = null;
  const shiftLedMats: THREE.MeshStandardMaterial[] = [];

  if (isPlayer) {
    const dashMat = new THREE.MeshStandardMaterial({
      color: '#2e2925',
      map: textures.rustedSteelMap,
      normalMap: textures.rustedSteelNormal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: textures.rustedSteelRoughness,
      metalnessMap: textures.rustedSteelMetalness,
      aoMap: textures.rustedSteelAO,
      aoMapIntensity: 1.6,
      roughness: 1.0,
      metalness: 1.0,
    });
    const suedeMat = new THREE.MeshStandardMaterial({ color: '#171616', roughness: 0.96, metalness: 0.04 });
    const brushedMat = new THREE.MeshStandardMaterial({ color: '#a8a29e', roughness: 0.38, metalness: 0.84 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: '#221b17', roughness: 0.82, metalness: 0.08 });

    const dashCowl = new THREE.Mesh(roundedBox(1.76, 0.22, 0.3, 0.04, 3), dashMat);
    dashCowl.position.set(0, 1.5, -1.24);
    bodyGroup.add(dashCowl);

    const dashLip = new THREE.Mesh(roundedBox(1.78, 0.036, 0.24, 0.014, 2), suedeMat);
    dashLip.position.set(0, 1.61, -1.24);
    bodyGroup.add(dashLip);

    const podHousing = new THREE.Mesh(roundedBox(0.42, 0.175, 0.08, 0.022, 3), dashMat);
    podHousing.position.set(-0.38, 1.66, -1.16);
    podHousing.rotation.x = -0.22;
    bodyGroup.add(podHousing);

    dashGaugeTex = createVanDashGaugeTexture();
    const dialFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.38, 0.15),
      new THREE.MeshBasicMaterial({ map: dashGaugeTex })
    );
    dialFace.position.set(-0.38, 1.66, -1.115);
    dialFace.rotation.x = -0.22;
    bodyGroup.add(dialFace);

    const dialOrigin = new THREE.Group();
    dialOrigin.position.set(-0.38, 1.66, -1.11);
    dialOrigin.rotation.x = -0.22;
    bodyGroup.add(dialOrigin);

    rpmNeedlePivot = new THREE.Group();
    rpmNeedlePivot.position.set(-0.075, -0.005, 0);
    const rpmNeedle = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.046, 0.003), new THREE.MeshBasicMaterial({ color: '#ef4444' }));
    rpmNeedle.position.y = 0.019;
    rpmNeedlePivot.add(rpmNeedle);
    dialOrigin.add(rpmNeedlePivot);

    boostNeedlePivot = new THREE.Group();
    boostNeedlePivot.position.set(0.086, -0.012, 0);
    const boostNeedle = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.036, 0.003), new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
    boostNeedle.position.y = 0.014;
    boostNeedlePivot.add(boostNeedle);
    dialOrigin.add(boostNeedlePivot);

    const ledGeo = roundedBox(0.022, 0.012, 0.01, 0.003, 2);
    for (let l = 0; l < 5; l++) {
      const ledMat = new THREE.MeshStandardMaterial({
        color: '#27272a',
        emissive: l < 2 ? '#22c55e' : l < 4 ? '#f59e0b' : '#ef4444',
        emissiveIntensity: 0.15,
        roughness: 0.25,
      });
      const led = new THREE.Mesh(ledGeo, ledMat);
      led.position.set((l - 2) * 0.036, 0.068, 0.004);
      dialOrigin.add(led);
      shiftLedMats.push(ledMat);
    }

    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(-0.38, 1.48, -1.2),
      new THREE.Vector3(-0.38, 1.56, -0.98),
      0.025,
      cageMat,
      14
    );

    steeringWheelPivot = new THREE.Group();
    steeringWheelPivot.position.set(-0.38, 1.56, -0.96);
    steeringWheelPivot.rotation.x = 0.28;
    bodyGroup.add(steeringWheelPivot);

    const wheelRadius = 0.165;
    steeringWheelPivot.add(new THREE.Mesh(smoothTorus(wheelRadius, 0.021, 16, 40), suedeMat));
    const topMarker = new THREE.Mesh(
      smoothTorus(wheelRadius, 0.0235, 12, 16, 0.18),
      new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.45, metalness: 0.1 })
    );
    topMarker.rotation.z = Math.PI / 2 - 0.09;
    steeringWheelPivot.add(topMarker);

    const boss = new THREE.Mesh(smoothCylinder(0.042, 0.048, 0.055, 20), cageMat);
    boss.rotation.x = Math.PI / 2;
    boss.position.z = -0.026;
    const spokeL = new THREE.Mesh(roundedBox(wheelRadius - 0.025, 0.032, 0.01, 0.003, 2), brushedMat);
    spokeL.position.set(-(wheelRadius * 0.5), -0.012, -0.012);
    const spokeR = spokeL.clone();
    spokeR.position.x = wheelRadius * 0.5;
    const spokeB = new THREE.Mesh(roundedBox(0.036, wheelRadius - 0.025, 0.01, 0.003, 2), brushedMat);
    spokeB.position.set(0, -(wheelRadius * 0.5), -0.012);
    steeringWheelPivot.add(boss, spokeL, spokeR, spokeB);

    for (const side of [-1, 1]) {
      const hand = new THREE.Group();
      hand.position.set(side * (wheelRadius - 0.002), 0, 0.006);
      const palm = new THREE.Mesh(roundedBox(0.052, 0.072, 0.052, 0.016, 2), gloveMat);
      const wrist = new THREE.Mesh(smoothCapsule(0.028, 0.052, 8, 14), gloveMat);
      wrist.position.set(side * 0.024, -0.04, 0.046);
      wrist.rotation.set(Math.PI * 0.42, 0, side * -0.25);
      hand.add(palm, wrist);
      steeringWheelPivot.add(hand);
    }
  }

  // 9. Exact Spring-Inertia Whip Antenna Flagpole + Rear-Lit SSS Tattered Flag on rear roof corner
  const whipBasePos = new THREE.Vector3(-0.92, 2.56, 2.04);
  const whipBaseMount = new THREE.Group();
  whipBaseMount.position.copy(whipBasePos);
  bodyGroup.add(whipBaseMount);

  const mountCollar = new THREE.Mesh(smoothCylinder(0.064, 0.078, 0.13, 16), rustPatchMat);
  mountCollar.position.y = 0.055;
  whipBaseMount.add(mountCollar);
  addCoilSpringBetween(
    whipBaseMount,
    new THREE.Vector3(0, 0.07, 0),
    new THREE.Vector3(0, 0.26, 0),
    0.05,
    0.013,
    5,
    metalMat
  );

  const whipSegments: THREE.Group[] = [];
  const whipSegCount = 6;
  const whipSegLen = 0.42;
  const whipWeights = [0.45, 0.7, 0.95, 1.18, 1.38, 1.56];
  const whipWeightSum = whipWeights.reduce((a, b) => a + b, 0);
  let whipParent: THREE.Object3D = whipBaseMount;

  for (let s = 0; s < whipSegCount; s++) {
    const segPivot = new THREE.Group();
    segPivot.position.y = s === 0 ? 0.2 : whipSegLen;
    whipParent.add(segPivot);

    const t0 = s / whipSegCount;
    const t1 = (s + 1) / whipSegCount;
    const rBot = THREE.MathUtils.lerp(0.03, 0.011, t0);
    const rTop = THREE.MathUtils.lerp(0.03, 0.011, t1);
    const segGeo = smoothCylinder(rTop, rBot, whipSegLen + 0.03, 14);
    segGeo.translate(0, whipSegLen * 0.5, 0);
    const segMesh = new THREE.Mesh(segGeo, s < 2 ? rustPatchMat : cageMat);
    segMesh.castShadow = true;
    segPivot.add(segMesh);

    whipSegments.push(segPivot);
    whipParent = segPivot;
  }

  const flagAnchor = new THREE.Group();
  flagAnchor.position.y = whipSegLen;
  whipParent.add(flagAnchor);

  const hoistTopY = 0.02;
  const flagLen = 1.65;
  const flagH = 0.92;
  for (const gy of [hoistTopY - 0.04, hoistTopY - flagH * 0.48, hoistTopY - flagH + 0.04]) {
    const clamp = new THREE.Mesh(smoothCylinder(0.022, 0.022, 0.055, 14), metalMat);
    clamp.position.y = gy;
    flagAnchor.add(clamp);
  }
  const tipCap = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 14), metalMat);
  tipCap.position.y = 0.04;
  flagAnchor.add(tipCap);

  const flagGeo = new THREE.PlaneGeometry(flagLen, flagH, 16, 7);
  flagGeo.translate(flagLen * 0.5, hoistTopY - flagH * 0.5, 0);
  flagGeo.rotateY(-Math.PI / 2);

  const flagPos = flagGeo.attributes.position as THREE.BufferAttribute;
  const flagVertCount = flagPos.count;
  const flagRestY = new Float32Array(flagVertCount);
  const flagRestZ = new Float32Array(flagVertCount);
  const flagU = new Float32Array(flagVertCount);
  const flagNy = new Float32Array(flagVertCount);
  const flagColors = new Float32Array(flagVertCount * 3);

  for (let i = 0; i < flagVertCount; i++) {
    const y0 = flagPos.getY(i);
    let z0 = flagPos.getZ(i);
    const u = THREE.MathUtils.clamp(z0 / flagLen, 0, 1);
    const ny = THREE.MathUtils.clamp((y0 - (hoistTopY - flagH * 0.5)) / (flagH * 0.5), -1, 1);
    const notchDepth = u > 0.65 ? Math.max(0, 1 - Math.abs(ny) * 1.45) * ((u - 0.65) / 0.35) * 0.4 : 0;
    const ragged = u > 0.78 ? Math.sin(ny * 11.5) * 0.06 * ((u - 0.78) / 0.22) : 0;
    z0 = Math.max(0, z0 - notchDepth + ragged);
    const taper = 1 - u * 0.14;
    const yCenter = hoistTopY - flagH * 0.5;
    const yShaped = yCenter + (y0 - yCenter) * taper;
    flagPos.setY(i, yShaped);
    flagPos.setZ(i, z0);
    flagRestY[i] = yShaped;
    flagRestZ[i] = z0;
    flagU[i] = THREE.MathUtils.clamp(z0 / flagLen, 0, 1);
    flagNy[i] = ny;
    const grime = THREE.MathUtils.lerp(1.0, 0.64, Math.pow(flagU[i], 1.35)) - (ny < -0.5 ? 0.08 : 0);
    flagColors[i * 3] = grime;
    flagColors[i * 3 + 1] = grime * 0.96;
    flagColors[i * 3 + 2] = grime * 0.9;
  }
  flagGeo.setAttribute('color', new THREE.BufferAttribute(flagColors, 3));
  flagGeo.computeVertexNormals();

  const flagMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: livery.accent,
      map: textures.metalPaintMap,
      normalMap: textures.sandNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
      vertexColors: true,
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
  flagMesh.receiveShadow = true;
  flagAnchor.add(flagMesh);

  // 10. Four Oversized Off-Road Wheels (tire bottom flush at y=0)
  const frontLeftSteer = new THREE.Group();
  frontLeftSteer.position.set(-FRONT_TRACK_X, FRONT_WHEEL_R, FRONT_Z);
  const flWheel = createExpeditionWheelMesh(FRONT_WHEEL_R, FRONT_WHEEL_W, tireMat, rimMat, metalMat, accentMat);
  frontLeftSteer.add(flWheel);
  root.add(frontLeftSteer);

  const frontRightSteer = new THREE.Group();
  frontRightSteer.position.set(FRONT_TRACK_X, FRONT_WHEEL_R, FRONT_Z);
  const frWheel = createExpeditionWheelMesh(FRONT_WHEEL_R, FRONT_WHEEL_W, tireMat, rimMat, metalMat, accentMat);
  frontRightSteer.add(frWheel);
  root.add(frontRightSteer);

  const rearLeftSusp = new THREE.Group();
  rearLeftSusp.position.set(-REAR_TRACK_X, REAR_WHEEL_R, REAR_Z);
  const rlWheel = createExpeditionWheelMesh(REAR_WHEEL_R, REAR_WHEEL_W, tireMat, rimMat, metalMat, accentMat);
  rearLeftSusp.add(rlWheel);
  root.add(rearLeftSusp);

  const rearRightSusp = new THREE.Group();
  rearRightSusp.position.set(REAR_TRACK_X, REAR_WHEEL_R, REAR_Z);
  const rrWheel = createExpeditionWheelMesh(REAR_WHEEL_R, REAR_WHEEL_W, tireMat, rimMat, metalMat, accentMat);
  rearRightSusp.add(rrWheel);
  root.add(rearRightSusp);

  const wheels = [flWheel, frWheel, rlWheel, rrWheel];

  const setLivery = (next: BuggyLivery) => {
    bodyMat.color.set(next.body);
    bodyMatDark.color.set(next.body).multiplyScalar(0.82);
    accentMat.color.set(next.accent);
    flagMat.color.set(next.accent);
    flagSss.color.value.set(next.accent).lerp(new THREE.Color('#ffbe66'), 0.45);
    cageMat.color.set(next.cage);
    shockMat.color.set(next.shock);
    const prev = numberPlateTex;
    numberPlateTex = createNumberPlateTexture(next.number, next.body, next.accent);
    numberPlateMat.map = numberPlateTex;
    numberPlateMat.needsUpdate = true;
    prev.dispose();
  };

  const updateBodyColor = (hex: string) => {
    bodyMat.color.set(hex);
    bodyMatDark.color.set(hex).multiplyScalar(0.82);
  };

  const setBloomEnabled = (enabled: boolean) => {
    brakeLights.emissiveIntensity = enabled ? 1.6 : 0.75;
    headlightMat.emissiveIntensity = enabled ? (isPlayer ? 3.4 : 2.2) : 0.95;
    ledBarMat.emissiveIntensity = enabled ? (isPlayer ? 3.8 : 2.2) : 0.8;
    amberMarkerMat.emissiveIntensity = enabled ? 2.0 : 0.4;
    for (let l = 0; l < shiftLedMats.length; l++) {
      shiftLedMats[l].emissiveIntensity = enabled ? 0.12 : 0;
    }
  };

  let isCockpitView = false;
  const setCockpitView = (active: boolean) => {
    if (isCockpitView === active) return;
    isCockpitView = active;
    helmet.visible = !active;
    visor.visible = !active;
    driverTorso.visible = !active;
    seat.visible = !active;
    windshield.visible = !active;
    glassMat.opacity = active ? 0.0 : 0.85;
  };

  let frontSpinAngle = 0;
  let rearSpinAngle = 0;
  let poleBendX = 0;
  let poleVelX = 0;
  let poleBendZ = 0.22;
  let poleVelZ = 0;
  let flagPhase = Math.random() * Math.PI * 2;
  let prevGroundClearance = 0;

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
    burnoutActive = false,
    revActive = false,
    backfireIntensity = 0,
    revNormalized = 0,
  }) => {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    frontSpinAngle -= (speed * dt) / REAR_WHEEL_R;
    const rearLinearSpeed = burnoutActive ? Math.max(speed, 44) : speed;
    rearSpinAngle -= (rearLinearSpeed * dt) / REAR_WHEEL_R;
    wheels[0].rotation.x = frontSpinAngle;
    wheels[1].rotation.x = frontSpinAngle;
    wheels[2].rotation.x = rearSpinAngle;
    wheels[3].rotation.x = rearSpinAngle;

    frontLeftSteer.rotation.y = steerAngle;
    frontRightSteer.rotation.y = steerAngle;

    const maxDroop = 0.21;
    const droop = THREE.MathUtils.clamp(groundClearance * 0.45, 0, maxDroop);
    frontLeftSteer.position.y = FRONT_WHEEL_R - droop;
    frontRightSteer.position.y = FRONT_WHEEL_R - droop;
    rearLeftSusp.position.y = REAR_WHEEL_R - droop;
    rearRightSusp.position.y = REAR_WHEEL_R - droop;

    const tireStretchY = 1.0 + droop * 0.55;
    const tireScaleXZ = 1.0 - droop * 0.16;
    const impactSquash = Math.max(0, -bounce * 0.35);
    const scaleY = droop > 0.005 ? tireStretchY : 1.0 - impactSquash;
    const scaleXZ = droop > 0.005 ? tireScaleXZ : 1.0 + impactSquash * 0.4;
    frontLeftSteer.scale.set(scaleXZ, scaleY, scaleXZ);
    frontRightSteer.scale.set(scaleXZ, scaleY, scaleXZ);
    rearLeftSusp.scale.set(scaleXZ, scaleY, scaleXZ);
    rearRightSusp.scale.set(scaleXZ, scaleY, scaleXZ);

    bodyGroup.position.y = bounce;
    bodyGroup.rotation.x = pitch;
    bodyGroup.rotation.z = roll;

    if (steeringWheelPivot) {
      steeringWheelPivot.rotation.z = steerAngle * 4.2;
    }
    const stuntRev = revActive || burnoutActive ? revNormalized : 0;
    if (rpmNeedlePivot) {
      const revNorm = THREE.MathUtils.clamp(
        Math.max((speed / 54) * 0.88 + (isBoosting ? 0.24 : 0), stuntRev),
        0.05,
        1.0
      );
      const revOsc = Math.sin(time * (revActive ? 38 : 24)) * (revActive ? 0.032 : 0.015) * revNorm;
      const targetAngle = THREE.MathUtils.lerp(2.25, -2.25, revNorm + revOsc);
      rpmNeedlePivot.rotation.z = THREE.MathUtils.damp(rpmNeedlePivot.rotation.z, targetAngle, 16, safeDt);
    }
    if (boostNeedlePivot) {
      const boostTarget = isBoosting
        ? -2.0 + Math.sin(time * 36) * 0.12
        : THREE.MathUtils.lerp(2.0, -0.35, Math.min(1, Math.max(speed / 48, stuntRev * 0.85)));
      boostNeedlePivot.rotation.z = THREE.MathUtils.damp(boostNeedlePivot.rotation.z, boostTarget, 10, safeDt);
    }
    if (shiftLedMats.length > 0) {
      const revNorm = THREE.MathUtils.clamp(Math.max(speed / 52 + (isBoosting ? 0.35 : 0), stuntRev * 1.05), 0, 1.1);
      for (let l = 0; l < shiftLedMats.length; l++) {
        const thresh = 0.48 + l * 0.11;
        const lit = revNorm >= thresh;
        const flash = (isBoosting && Math.sin(time * 32) > 0) || (revActive && revNorm > 0.88 && Math.sin(time * 36) > 0);
        shiftLedMats[l].emissive.set(
          isBoosting && Math.sin(time * 32) > 0
            ? '#38bdf8'
            : l < 2
              ? '#22c55e'
              : l < 4
                ? '#f59e0b'
                : '#ef4444'
        );
        shiftLedMats[l].emissiveIntensity = lit || flash ? 2.6 : 0.12;
      }
    }

    // Exact spring-inertia whip antenna physics matching Redline Buggy & Trophy Truck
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
      const verticalRipple = Math.sin(u * 9.5 - flagPhase * 1.15 + ny * 1.4) * (0.045 + speedFactor * 0.06) * env;
      const sagY = -gravitySag * u * u;
      const foldZ = flagRestZ[i] - Math.abs(waveX) * 0.16 * u;
      flagPos.setX(i, waveX);
      flagPos.setY(i, flagRestY[i] + verticalRipple + sagY);
      flagPos.setZ(i, foldZ);
    }
    flagPos.needsUpdate = true;
    flagGeo.computeVertexNormals();

    brakeLights.emissiveIntensity = isBraking ? 5.6 : 1.6;

    const heightFactor = THREE.MathUtils.clamp(1 - groundClearance / 14, 0.14, 1);
    (shadowPlane.material as THREE.MeshBasicMaterial).opacity = 0.85 * heightFactor;
    shadowPlane.scale.setScalar(1 + Math.min(0.65, groundClearance * 0.06));
    shadowPlane.position.y = -groundClearance + 0.05;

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
        const flicker = 0.82 + Math.sin(time * 48 + i * 2.1) * 0.24 + Math.random() * 0.16;
        f.scale.set(0.95 + Math.random() * 0.22, 0.95 + Math.random() * 0.22, flicker * 1.48);
      } else if (showBackfire) {
        if (f.material !== backfireMat) {
          f.material = backfireMat;
          const cross = f.children[0] as THREE.Mesh | undefined;
          if (cross) cross.material = backfireMat;
        }
        f.visible = true;
        const popScale = backfireIntensity * (0.85 + Math.sin(time * 62 + i * 1.9) * 0.22);
        const w = 0.72 + popScale * 0.42;
        f.scale.set(w, w, 0.75 + popScale * 1.15);
      } else {
        f.visible = false;
      }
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
    dashGaugeTex?.dispose();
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
    cockpitEyeBase: new THREE.Vector3(-0.38, 1.84, -0.62),
    cockpitLookBase: new THREE.Vector3(-0.38, 1.68, -9.2),
    setLivery,
    updateBodyColor,
    setCockpitView,
    setBloomEnabled,
    updateVisuals,
    dispose,
  };
}
