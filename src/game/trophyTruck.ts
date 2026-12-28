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

const FRONT_WHEEL_R = 0.64;
const REAR_WHEEL_R = 0.66;
const FRONT_WHEEL_W = 0.56;
const REAR_WHEEL_W = 0.62;
const FRONT_Z = -1.72;
const REAR_Z = 1.62;
const FRONT_TRACK_X = 1.38;
const REAR_TRACK_X = 1.42;

function createBajaWheelMesh(
  radius: number,
  width: number,
  tireMat: THREE.MeshStandardMaterial,
  rimMat: THREE.MeshStandardMaterial,
  hubMat: THREE.MeshStandardMaterial,
  accentMat: THREE.MeshStandardMaterial,
  lugCount = 16
): THREE.Group {
  const wheel = new THREE.Group();

  // Heavy deep-profile Baja carcass with rounded chunky sidewalls
  const tireGeo = createChunkyTireGeometry(radius * 0.955, width, 0.55, 36);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  wheel.add(tire);

  // Sculpted staggered beveled deep-tread off-road lugs + sidewall shoulder biters
  const lugGeo = roundedBox(width * 0.92, radius * 0.11, radius * 0.17, 0.018, 2);
  const lugSideGeo = roundedBox(width * 1.02, radius * 0.09, radius * 0.13, 0.016, 2);
  const shoulderGeo = roundedBox(0.06, radius * 0.14, radius * 0.09, 0.012, 2);
  for (let i = 0; i < lugCount; i++) {
    const angle = (i / lugCount) * Math.PI * 2;
    const sinA = Math.sin(angle);
    const cosA = Math.cos(angle);
    const r = radius * 0.96;
    const lug = new THREE.Mesh(i % 2 === 0 ? lugGeo : lugSideGeo, tireMat);
    lug.position.set(i % 2 === 0 ? 0 : i % 4 === 1 ? -0.025 : 0.025, cosA * r, sinA * r);
    lug.rotation.x = -angle;
    wheel.add(lug);

    if (i % 2 === 0) {
      const shR = radius * 0.84;
      for (const side of [-1, 1]) {
        const sh = new THREE.Mesh(shoulderGeo, tireMat);
        sh.position.set(side * (width * 0.49), cosA * shR, sinA * shR);
        sh.rotation.x = -angle;
        wheel.add(sh);
      }
    }
  }

  // Thick smooth sidewall bulge torus rings
  const ringGeo = smoothTorus(radius * 0.72, radius * 0.105, 14, 32);
  ringGeo.rotateY(Math.PI / 2);
  const ringL = new THREE.Mesh(ringGeo, tireMat);
  ringL.position.x = -width * 0.41;
  const ringR = ringL.clone();
  ringR.position.x = width * 0.41;
  wheel.add(ringL, ringR);

  // Recessed deep-dish dark alloy rim with rolled lip
  const rimGeo = createRoundedRimBarrelGeometry(radius * 0.55, width * 0.95, 32);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  wheel.add(rim);

  // Ventilated brake disc rotor + anodized caliper hint
  const rotorGeo = smoothCylinder(radius * 0.4, radius * 0.4, 0.055, 24);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, hubMat);
  rotor.position.x = width * 0.16;
  wheel.add(rotor);

  // Painted beadlock rings + 10 smooth 3D bolts per face
  const lockGeo = smoothTorus(radius * 0.54, 0.04, 12, 32);
  lockGeo.rotateY(Math.PI / 2);
  const lockOut = new THREE.Mesh(lockGeo, accentMat);
  lockOut.position.x = width * 0.49;
  const lockIn = lockOut.clone();
  lockIn.position.x = -width * 0.49;
  wheel.add(lockOut, lockIn);

  const boltGeo = smoothCylinder(0.022, 0.022, 0.042, 10);
  boltGeo.rotateZ(Math.PI / 2);
  for (let b = 0; b < 10; b++) {
    const ba = (b / 10) * Math.PI * 2;
    const br = radius * 0.54;
    const boltOut = new THREE.Mesh(boltGeo, hubMat);
    boltOut.position.set(width * 0.51, Math.cos(ba) * br, Math.sin(ba) * br);
    const boltIn = new THREE.Mesh(boltGeo, hubMat);
    boltIn.position.set(-width * 0.51, Math.cos(ba) * br, Math.sin(ba) * br);
    wheel.add(boltOut, boltIn);
  }

  // Heavy beveled 8-spoke Baja trophy rim spokes + center hub & locknut
  const spokeGeo = roundedBox(width * 1.0, radius * 0.94, 0.072, 0.014, 2);
  for (let s = 0; s < 4; s++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.rotation.x = (s * Math.PI) / 4;
    wheel.add(spoke);
  }

  const hubGeo = smoothCylinder(radius * 0.2, radius * 0.24, width * 1.12, 20);
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, hubMat);
  const nutGeo = smoothCylinder(radius * 0.095, radius * 0.095, width * 1.19, 12);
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

function createTruckDashGaugeTexture(): THREE.CanvasTexture {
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

/** Builds a sculpted flared Baja fiberglass fender arch extruded cleanly along the wheel profile. */
function createFlaredFenderMesh(
  lengthZ: number,
  archRadius: number,
  flareWidth: number,
  topHeight: number,
  side: -1 | 1,
  mat: THREE.Material,
  trimMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  const halfL = lengthZ * 0.5;
  shape.moveTo(-halfL, 0);
  shape.lineTo(-archRadius * 1.02, 0);
  shape.absarc(0, 0.04, archRadius, Math.PI, 0, true);
  shape.lineTo(halfL, 0);
  shape.lineTo(halfL * 0.94, topHeight * 0.72);
  shape.lineTo(archRadius * 0.76, topHeight);
  shape.lineTo(-archRadius * 0.76, topHeight);
  shape.lineTo(-halfL * 0.94, topHeight * 0.72);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: flareWidth,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 3,
    curveSegments: 16,
  });
  geo.computeVertexNormals();
  geo.rotateY(Math.PI / 2);
  const fender = new THREE.Mesh(geo, mat);
  fender.castShadow = true;
  fender.receiveShadow = true;
  fender.position.x = side === -1 ? -flareWidth : 0;
  g.add(fender);

  // Dark inner wheel-arch liner lip
  const lipGeo = smoothTorus(archRadius + 0.015, 0.036, 10, 28, Math.PI);
  lipGeo.rotateY(Math.PI / 2);
  const lip = new THREE.Mesh(lipGeo, trimMat);
  lip.position.set(side * (flareWidth + 0.01), 0.04, 0);
  g.add(lip);

  return g;
}

export function createTrophyTruckRig(
  livery: BuggyLivery,
  textures: ProceduralTextureSet,
  isPlayer: boolean
): BuggyRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Exact 5-layer PBR material pipeline matching createBuggyRig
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
      clearcoat: 0.38,
      clearcoatRoughness: 0.36,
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
  const fuelCellMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#b91c1c',
      map: textures.metalPaintMap,
      normalMap: textures.metalPaintNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: textures.metalPaintRoughness,
      aoMap: textures.metalPaintAO,
      aoMapIntensity: 1.4,
      roughness: 0.52,
      metalness: 0.3,
    }),
    { color: '#fca5a5', intensity: 0.45, power: 2.8 }
  );

  // Soft radial contact shadow grounded beneath trophy truck
  const shadowGeo = new THREE.PlaneGeometry(4.2, 6.0);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.62,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.y = 0.04;
  root.add(shadowPlane);

  // 1. Heavy Armored Steel Ladder Frame & Underbody AO Tub
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(roundedBox(0.18, 0.24, 4.35, 0.028, 2), cageMat);
    rail.position.set(side * 0.56, 0.72, -0.02);
    rail.castShadow = true;
    rail.receiveShadow = true;
    bodyGroup.add(rail);

    // Side rock-slider nerf bar protecting the lower cab flanks
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 1.12, 0.68, -0.92),
      new THREE.Vector3(side * 1.16, 0.68, 0.85),
      0.055,
      cageMat
    );
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.64, 0.68, -0.78),
      new THREE.Vector3(side * 1.12, 0.68, -0.78),
      0.04,
      cageMat
    );
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.64, 0.68, 0.72),
      new THREE.Vector3(side * 1.14, 0.68, 0.72),
      0.04,
      cageMat
    );
  }
  const underbodyFloor = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.14, 2.55), aoCavityMat);
  underbodyFloor.position.set(0, 0.66, -0.18);
  bodyGroup.add(underbodyFloor);

  const frontCross = new THREE.Mesh(roundedBox(1.36, 0.22, 0.28, 0.032, 2), cageMat);
  frontCross.position.set(0, 0.76, -2.02);
  const rearCross = new THREE.Mesh(roundedBox(1.52, 0.22, 0.28, 0.032, 2), cageMat);
  rearCross.position.set(0, 0.78, 2.15);
  bodyGroup.add(frontCross, rearCross);

  // Angled heavy-duty aluminum front skid plate protecting engine & steering rack
  const skidMain = new THREE.Mesh(roundedBox(1.42, 0.08, 0.92, 0.024, 3), aluminumMat);
  skidMain.position.set(0, 0.62, -2.14);
  skidMain.rotation.x = -0.52;
  skidMain.castShadow = true;
  const skidWingGeo = roundedBox(0.18, 0.07, 0.76, 0.02, 2);
  const skidL = new THREE.Mesh(skidWingGeo, aluminumMat);
  skidL.position.set(-0.74, 0.66, -2.08);
  skidL.rotation.set(-0.48, 0, -0.22);
  const skidR = skidL.clone();
  skidR.position.x = 0.74;
  skidR.rotation.z = 0.22;
  bodyGroup.add(skidMain, skidL, skidR);

  // 2. Wide-Body Baja Trophy Silhouette: Muscular Vented Hood & Flared Fenders
  // Front clip main hood deck
  const hoodBase = new THREE.Mesh(roundedBox(1.86, 0.26, 1.56, 0.06, 3), bodyMat);
  hoodBase.position.set(0, 1.38, -1.56);
  hoodBase.rotation.x = 0.09;
  hoodBase.castShadow = true;
  hoodBase.receiveShadow = true;
  bodyGroup.add(hoodBase);

  // Raised muscular center power dome on hood
  const powerDome = new THREE.Mesh(roundedBox(0.92, 0.14, 1.24, 0.042, 3), bodyMatDark);
  powerDome.position.set(0, 1.52, -1.48);
  powerDome.rotation.x = 0.09;
  powerDome.castShadow = true;
  bodyGroup.add(powerDome);

  // Hood center racing stripe + recessed twin heat-extractor louver vents
  const hoodStripe = new THREE.Mesh(roundedBox(0.38, 0.035, 1.26, 0.01, 2), accentMat);
  hoodStripe.position.set(0, 1.59, -1.48);
  hoodStripe.rotation.x = 0.09;
  bodyGroup.add(hoodStripe);

  for (const side of [-1, 1]) {
    const ventFrame = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.56), aoCavityMat);
    ventFrame.position.set(side * 0.6, 1.51, -1.58);
    ventFrame.rotation.x = 0.09;
    bodyGroup.add(ventFrame);
    for (let lv = 0; lv < 3; lv++) {
      const slat = new THREE.Mesh(roundedBox(0.24, 0.028, 0.09, 0.008, 2), cageMat);
      slat.position.set(side * 0.6, 1.535 - lv * 0.014, -1.73 + lv * 0.15);
      slat.rotation.x = 0.34;
      bodyGroup.add(slat);
    }
    // Hood pin fasteners near nose
    const pin = new THREE.Mesh(smoothCylinder(0.035, 0.035, 0.04, 16), aluminumMat);
    pin.position.set(side * 0.52, 1.44, -2.18);
    bodyGroup.add(pin);
  }

  // Number plate decal on hood & doors
  let numberPlateTex = createNumberPlateTexture(livery.number, livery.body, livery.accent);
  const numberPlateMat = new THREE.MeshStandardMaterial({
    map: numberPlateTex,
    roughness: 0.4,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const hoodPlateGeo = new THREE.PlaneGeometry(0.64, 0.56);
  hoodPlateGeo.rotateX(-Math.PI / 2 + 0.09);
  const hoodPlate = new THREE.Mesh(hoodPlateGeo, numberPlateMat);
  hoodPlate.position.set(0, 1.615, -1.42);
  bodyGroup.add(hoodPlate);

  // Flared sculpted fiberglass front fenders framing oversized front Baja tires
  for (const side of [-1, 1]) {
    const fFender = createFlaredFenderMesh(1.72, 0.78, 0.56, 0.96, side as -1 | 1, bodyMat, cageMat);
    fFender.position.set(side * 0.92, 0.68, FRONT_Z);
    bodyGroup.add(fFender);

    // Flared sculpted rear quarter bedside fenders framing rear tires
    const rFender = createFlaredFenderMesh(1.88, 0.82, 0.58, 1.02, side as -1 | 1, bodyMat, cageMat);
    rFender.position.set(side * 0.96, 0.68, REAR_Z);
    bodyGroup.add(rFender);

    // Side accent rally stripe running along front fender -> door -> rear quarter
    const sideStripe = new THREE.Mesh(roundedBox(0.04, 0.18, 3.2, 0.012, 2), accentMat);
    sideStripe.position.set(side * 1.18, 1.12, -0.05);
    bodyGroup.add(sideStripe);

    // Number plate on each door
    const doorPlateGeo = new THREE.PlaneGeometry(0.72, 0.58);
    const doorPlate = new THREE.Mesh(doorPlateGeo, numberPlateMat);
    doorPlate.position.set(side * 1.165, 1.18, -0.04);
    doorPlate.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    bodyGroup.add(doorPlate);
  }

  // Aggressive recessed front grille fascia + functional dual headlights
  const grilleRecess = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.42, 0.16), aoCavityMat);
  grilleRecess.position.set(0, 1.12, -2.32);
  bodyGroup.add(grilleRecess);

  const grilleFrame = new THREE.Mesh(roundedBox(1.88, 0.08, 0.12, 0.02, 2), cageMat);
  grilleFrame.position.set(0, 1.32, -2.36);
  const grilleBot = new THREE.Mesh(roundedBox(1.88, 0.08, 0.12, 0.02, 2), cageMat);
  grilleBot.position.set(0, 0.92, -2.36);
  bodyGroup.add(grilleFrame, grilleBot);

  // Horizontal billet grille bars
  for (let g = 0; g < 3; g++) {
    const bar = new THREE.Mesh(roundedBox(1.06, 0.036, 0.06, 0.01, 2), metalMat);
    bar.position.set(0, 1.03 + g * 0.09, -2.36);
    bodyGroup.add(bar);
  }

  // Functional dual rectangular/beveled rally headlights (sync with Night Mode god rays)
  const hlBezelGeo = roundedBox(0.36, 0.24, 0.12, 0.028, 2);
  const hlLensGeo = new THREE.PlaneGeometry(0.28, 0.16);
  for (const side of [-1, 1]) {
    const bezel = new THREE.Mesh(hlBezelGeo, cageMat);
    bezel.position.set(side * 0.72, 1.14, -2.36);
    const lens = new THREE.Mesh(hlLensGeo, headlightMat);
    lens.position.set(side * 0.72, 1.14, -2.425);
    lens.rotation.y = Math.PI;
    const amber = new THREE.Mesh(roundedBox(0.08, 0.16, 0.05, 0.016, 2), amberMarkerMat);
    amber.position.set(side * 0.93, 1.14, -2.39);
    bodyGroup.add(bezel, lens, amber);
  }

  // 3. Aggressive Tubular Steel Front Bull-Bar + Bumper Fog Pods + Tow Shackles
  const bBotL = new THREE.Vector3(-0.96, 0.84, -2.48);
  const bBotR = new THREE.Vector3(0.96, 0.84, -2.48);
  const bMidL = new THREE.Vector3(-1.08, 1.04, -2.52);
  const bMidR = new THREE.Vector3(1.08, 1.04, -2.52);
  const bTopL = new THREE.Vector3(-0.62, 1.38, -2.52);
  const bTopR = new THREE.Vector3(0.62, 1.38, -2.52);
  addTubeBetween(bodyGroup, bBotL, bBotR, 0.062, cageMat);
  addTubeBetween(bodyGroup, bMidL, bMidR, 0.052, cageMat);
  addTubeBetween(bodyGroup, bTopL, bTopR, 0.05, cageMat);
  addTubeBetween(bodyGroup, bBotL, bTopL, 0.05, cageMat);
  addTubeBetween(bodyGroup, bBotR, bTopR, 0.05, cageMat);
  addTubeBetween(bodyGroup, bBotL, bMidL, 0.048, cageMat);
  addTubeBetween(bodyGroup, bBotR, bMidR, 0.048, cageMat);
  addTubeBetween(bodyGroup, bTopL, new THREE.Vector3(-0.62, 1.24, -2.28), 0.044, cageMat);
  addTubeBetween(bodyGroup, bTopR, new THREE.Vector3(0.62, 1.24, -2.28), 0.044, cageMat);
  addTubeBetween(bodyGroup, bMidL, new THREE.Vector3(-1.12, 0.94, -2.14), 0.046, cageMat);
  addTubeBetween(bodyGroup, bMidR, new THREE.Vector3(1.12, 0.94, -2.14), 0.046, cageMat);

  // Twin auxiliary bull-bar Baja fog pods
  const fogPodGeo = smoothCylinder(0.11, 0.095, 0.14, 22);
  fogPodGeo.rotateX(Math.PI / 2);
  const fogLensGeo = new THREE.CircleGeometry(0.088, 22);
  for (const fx of [-0.28, 0.28]) {
    const pod = new THREE.Mesh(fogPodGeo, cageMat);
    pod.position.set(fx, 1.18, -2.52);
    const lens = new THREE.Mesh(fogLensGeo, headlightMat);
    lens.position.set(fx, 1.18, -2.592);
    lens.rotation.y = Math.PI;
    bodyGroup.add(pod, lens);
  }
  // Red D-ring tow shackles
  for (const sx of [-0.62, 0.62]) {
    const shackle = new THREE.Mesh(smoothTorus(0.075, 0.022, 10, 22), fuelCellMat);
    shackle.position.set(sx, 0.78, -2.56);
    shackle.rotation.x = 0.25;
    bodyGroup.add(shackle);
  }

  // 4. Armored Rally Cabin, Sloped Windshield, External Roll Cage, Side Mirrors & Roof LED Bar
  // Lower wide cab doors & body shell
  const cabLower = new THREE.Mesh(roundedBox(2.22, 0.66, 1.56, 0.07, 3), bodyMat);
  cabLower.position.set(0, 1.08, -0.06);
  cabLower.castShadow = true;
  cabLower.receiveShadow = true;
  bodyGroup.add(cabLower);

  // Interior cabin dark recess liner
  const cabInteriorAO = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.56, 1.38), aoCavityMat);
  cabInteriorAO.position.set(0, 1.18, -0.06);
  bodyGroup.add(cabInteriorAO);

  // Cab roof panel + painted roof air scoop
  const roof = new THREE.Mesh(roundedBox(1.92, 0.1, 1.34, 0.036, 3), bodyMat);
  roof.position.set(0, 2.08, 0.06);
  roof.castShadow = true;
  roof.receiveShadow = true;
  bodyGroup.add(roof);

  const roofScoop = new THREE.Mesh(roundedBox(0.68, 0.15, 0.62, 0.042, 3), bodyMatDark);
  roofScoop.position.set(0, 2.16, 0.16);
  roofScoop.castShadow = true;
  const scoopHole = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.08, 0.08), aoCavityMat);
  scoopHole.position.set(0, 2.15, -0.14);
  bodyGroup.add(roofScoop, scoopHole);

  const underRoofAO = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.03, 1.24), aoCavityMat);
  underRoofAO.position.set(0, 2.02, 0.06);
  bodyGroup.add(underRoofAO);

  // Sloped armored windshield + tinted sun-strip banner
  const windshield = new THREE.Mesh(roundedBox(1.76, 0.78, 0.06, 0.018, 2), glassMat);
  windshield.position.set(0, 1.72, -0.78);
  windshield.rotation.x = -0.52;
  bodyGroup.add(windshield);

  const sunBanner = new THREE.Mesh(roundedBox(1.78, 0.14, 0.07, 0.016, 2), accentMat);
  sunBanner.position.set(0, 2.0, -0.61);
  sunBanner.rotation.x = -0.52;
  bodyGroup.add(sunBanner);

  // Side aero rally wing mirrors mounted on A-pillar bases
  for (const side of [-1, 1]) {
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 1.06, 1.44, -0.64),
      new THREE.Vector3(side * 1.36, 1.54, -0.6),
      0.025,
      cageMat
    );
    const mirrorHousing = new THREE.Mesh(roundedBox(0.24, 0.18, 0.12, 0.034, 3), cageMat);
    mirrorHousing.position.set(side * 1.4, 1.56, -0.6);
    mirrorHousing.castShadow = true;
    const mirrorFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.18, 0.12),
      new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.12, metalness: 0.94 })
    );
    mirrorFace.position.set(side * 1.4, 1.56, -0.538);
    bodyGroup.add(mirrorHousing, mirrorFace);

    // Side window safety net bars
    for (let nb = 0; nb < 3; nb++) {
      addTubeBetween(
        bodyGroup,
        new THREE.Vector3(side * 0.98, 1.48 + nb * 0.16, -0.56),
        new THREE.Vector3(side * 0.98, 1.48 + nb * 0.16, 0.56),
        0.013,
        cageMat,
        12
      );
    }
  }

  // External tubular A-pillar, roof halo, B-pillar & rear space-frame roll cage
  const aFLBot = new THREE.Vector3(-0.98, 1.38, -0.96);
  const aFRBot = new THREE.Vector3(0.98, 1.38, -0.96);
  const aFLTop = new THREE.Vector3(-0.96, 2.08, -0.56);
  const aFRTop = new THREE.Vector3(0.96, 2.08, -0.56);
  const rRLTop = new THREE.Vector3(-0.96, 2.08, 0.72);
  const rRRTop = new THREE.Vector3(0.96, 2.08, 0.72);
  const bMLBot = new THREE.Vector3(-1.02, 1.24, 0.72);
  const bMRBot = new THREE.Vector3(1.02, 1.24, 0.72);
  const rearLBot = new THREE.Vector3(-1.0, 1.26, 2.28);
  const rearRBot = new THREE.Vector3(1.0, 1.26, 2.28);
  const rearLMid = new THREE.Vector3(-0.88, 1.72, 1.48);
  const rearRMid = new THREE.Vector3(0.88, 1.72, 1.48);
  const shockArchL = new THREE.Vector3(-0.78, 1.62, 1.56);
  const shockArchR = new THREE.Vector3(0.78, 1.62, 1.56);

  // External A-pillars, halo rails, B-pillars
  addTubeBetween(bodyGroup, aFLBot, aFLTop, 0.058, cageMat);
  addTubeBetween(bodyGroup, aFRBot, aFRTop, 0.058, cageMat);
  addTubeBetween(bodyGroup, aFLTop, rRLTop, 0.058, cageMat);
  addTubeBetween(bodyGroup, aFRTop, rRRTop, 0.058, cageMat);
  addTubeBetween(bodyGroup, aFLTop, aFRTop, 0.054, cageMat);
  addTubeBetween(bodyGroup, rRLTop, rRRTop, 0.056, cageMat);
  addTubeBetween(bodyGroup, rRLTop, bMLBot, 0.058, cageMat);
  addTubeBetween(bodyGroup, rRRTop, bMRBot, 0.058, cageMat);

  // Exposed rear bed space-frame sweeping downward to rear bumper
  addTubeBetween(bodyGroup, rRLTop, rearLMid, 0.056, cageMat);
  addTubeBetween(bodyGroup, rRRTop, rearRMid, 0.056, cageMat);
  addTubeBetween(bodyGroup, rearLMid, rearLBot, 0.056, cageMat);
  addTubeBetween(bodyGroup, rearRMid, rearRBot, 0.056, cageMat);
  addTubeBetween(bodyGroup, bMLBot, rearLBot, 0.05, cageMat);
  addTubeBetween(bodyGroup, bMRBot, rearRBot, 0.05, cageMat);
  addTubeBetween(bodyGroup, rearLMid, rearRMid, 0.048, cageMat);
  addTubeBetween(bodyGroup, rearLBot, rearRBot, 0.056, cageMat);
  // Diagonal X-brace behind cab
  addTubeBetween(bodyGroup, rRLTop, bMRBot, 0.04, cageMat);
  addTubeBetween(bodyGroup, rRRTop, bMLBot, 0.04, cageMat);
  // Diagonal rear shock-tower kicker bars
  addTubeBetween(bodyGroup, rRLTop, shockArchL, 0.046, cageMat);
  addTubeBetween(bodyGroup, rRRTop, shockArchR, 0.046, cageMat);
  addTubeBetween(bodyGroup, shockArchL, rearLBot, 0.044, cageMat);
  addTubeBetween(bodyGroup, shockArchR, rearRBot, 0.044, cageMat);

  // Center sightline guard bar (hidden in cockpit view)
  const centerSightBars: THREE.Object3D[] = [];
  const centerBar = addTubeBetween(
    bodyGroup,
    new THREE.Vector3(0, 1.42, -0.96),
    new THREE.Vector3(0, 2.06, -0.58),
    0.02,
    cageMat
  );
  centerSightBars.push(centerBar);

  // Roof-mounted multi-cell LED Rally Light Bar
  const ledBarHousing = new THREE.Mesh(roundedBox(1.76, 0.14, 0.16, 0.032, 3), cageMat);
  ledBarHousing.position.set(0, 2.22, -0.52);
  ledBarHousing.castShadow = true;
  bodyGroup.add(ledBarHousing);
  const ledStrip = new THREE.Mesh(new THREE.PlaneGeometry(1.64, 0.09), ledBarMat);
  ledStrip.position.set(0, 2.22, -0.605);
  ledStrip.rotation.y = Math.PI;
  bodyGroup.add(ledStrip);
  for (const lx of [-0.74, 0.74]) {
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(lx, 2.08, -0.54),
      new THREE.Vector3(lx, 2.2, -0.52),
      0.026,
      cageMat
    );
  }
  // Vertical cell dividers across the LED bar
  for (let d = -3; d <= 3; d++) {
    const div = new THREE.Mesh(roundedBox(0.018, 0.1, 0.02, 0.005, 2), cageMat);
    div.position.set(d * 0.22, 2.22, -0.608);
    bodyGroup.add(div);
  }

  // 5. Open Rear Tubular Cage Bed: Dual Angled Full-Size Spare Tires, Fuel Cell & Twin Shock Reservoir Towers
  const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.08, 1.66), aoCavityMat);
  bedFloor.position.set(0, 0.88, 1.5);
  bodyGroup.add(bedFloor);

  // Armored red racing fuel cell tucked right behind cab
  const fuelCell = new THREE.Mesh(roundedBox(1.26, 0.42, 0.46, 0.05, 3), fuelCellMat);
  fuelCell.position.set(0, 1.12, 0.98);
  fuelCell.castShadow = true;
  const fuelCap = new THREE.Mesh(smoothCylinder(0.08, 0.08, 0.08, 18), aluminumMat);
  fuelCap.position.set(-0.36, 1.35, 0.98);
  bodyGroup.add(fuelCell, fuelCap);

  // Dual angled full-size spare Baja tires mounted side-by-side inside the rear space-frame cage
  for (const side of [-1, 1]) {
    const spare = createBajaWheelMesh(0.56, 0.4, tireMat, rimMat, metalMat, accentMat, 14);
    spare.position.set(side * 0.48, 1.34, 1.72);
    spare.rotation.order = 'YXZ';
    spare.rotation.y = Math.PI / 2;
    spare.rotation.z = 0.56;
    spare.scale.setScalar(0.92);
    bodyGroup.add(spare);
  }

  // Twin shock reservoir towers + nitrogen bypass canisters mounted on the rear cage bed
  for (const side of [-1, 1]) {
    const towerTop = new THREE.Vector3(side * 0.78, 1.62, 1.56);
    const towerBot = new THREE.Vector3(side * 0.82, 0.86, 1.56);
    addTubeBetween(bodyGroup, towerBot, towerTop, 0.055, cageMat);

    // Dual bypass nitrogen reservoir canister
    const canister = new THREE.Mesh(smoothCylinder(0.068, 0.068, 0.44, 20), shockMat);
    canister.position.set(side * 0.89, 1.48, 1.46);
    canister.rotation.z = side * -0.14;
    canister.castShadow = true;
    const capTop = new THREE.Mesh(smoothCylinder(0.072, 0.072, 0.045, 20), aluminumMat);
    capTop.position.set(side * 0.92, 1.7, 1.46);
    capTop.rotation.z = side * -0.14;
    const capBot = new THREE.Mesh(smoothCylinder(0.072, 0.072, 0.045, 20), aluminumMat);
    capBot.position.set(side * 0.86, 1.26, 1.46);
    capBot.rotation.z = side * -0.14;
    bodyGroup.add(canister, capTop, capBot);
  }

  // Rear heavy bumper + wide LED brake/chase bar + lower aluminum diffuser
  const rearBarHousing = new THREE.Mesh(roundedBox(1.78, 0.16, 0.12, 0.03, 3), cageMat);
  rearBarHousing.position.set(0, 1.46, 2.26);
  const rearBrakeBar = new THREE.Mesh(roundedBox(1.66, 0.09, 0.05, 0.015, 2), brakeLights);
  rearBrakeBar.position.set(0, 1.46, 2.33);
  bodyGroup.add(rearBarHousing, rearBrakeBar);

  // Corner vertical tail brake pods
  for (const side of [-1, 1]) {
    const pod = new THREE.Mesh(roundedBox(0.14, 0.34, 0.12, 0.028, 3), cageMat);
    pod.position.set(side * 0.96, 1.18, 2.32);
    const lens = new THREE.Mesh(roundedBox(0.09, 0.26, 0.05, 0.015, 2), brakeLights);
    lens.position.set(side * 0.96, 1.18, 2.385);
    bodyGroup.add(pod, lens);
  }

  // Rear tubular steel bumper & aluminum skid/diffuser fins
  addTubeBetween(
    bodyGroup,
    new THREE.Vector3(-1.08, 0.84, 2.38),
    new THREE.Vector3(1.08, 0.84, 2.38),
    0.068,
    cageMat
  );
  const rearDiffuser = new THREE.Mesh(roundedBox(1.56, 0.065, 0.44, 0.018, 2), aluminumMat);
  rearDiffuser.position.set(0, 0.66, 2.24);
  rearDiffuser.rotation.x = 0.28;
  bodyGroup.add(rearDiffuser);
  for (const fx of [-0.52, -0.18, 0.18, 0.52]) {
    const fin = new THREE.Mesh(roundedBox(0.036, 0.2, 0.38, 0.01, 2), cageMat);
    fin.position.set(fx, 0.72, 2.26);
    fin.rotation.x = 0.26;
    bodyGroup.add(fin);
  }

  // 6. Twin Rear Exhaust Pipes + Soot Tips + HDR Nitrous Flames
  const flames: THREE.Mesh[] = [];
  const flameGeo = new THREE.PlaneGeometry(0.5, 1.65, 1, 6);
  flameGeo.translate(0, 0.825, 0);
  flameGeo.rotateX(Math.PI / 2);
  const flameMat = createAnimatedFireMaterial('nitro');
  const backfireMat = createAnimatedFireMaterial('oil');

  for (const side of [-1, 1]) {
    const exA = new THREE.Vector3(side * 0.52, 0.96, 1.82);
    const exB = new THREE.Vector3(side * 0.62, 1.02, 2.44);
    addTubeBetween(bodyGroup, exA, exB, 0.092, metalMat, 18);

    const sootTip = new THREE.Mesh(smoothTorus(0.094, 0.026, 12, 24), sootMat);
    sootTip.position.set(side * 0.62, 1.02, 2.44);
    bodyGroup.add(sootTip);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(side * 0.62, 1.02, 2.44);
    flame.renderOrder = 3;
    flame.visible = false;
    const crossCard = new THREE.Mesh(flameGeo, flameMat);
    crossCard.rotation.z = Math.PI / 2;
    crossCard.renderOrder = 3;
    flame.add(crossCard);
    bodyGroup.add(flame);
    flames.push(flame);
  }

  // 7. Exposed Wishbone Suspension Arms, Trailing Arms & Dual-Rate Coil-Over Shocks
  for (const side of [-1, 1]) {
    // Front lower & upper tubular double wishbone A-arms
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.58, 0.68, FRONT_Z - 0.2),
      new THREE.Vector3(side * (FRONT_TRACK_X - 0.1), FRONT_WHEEL_R - 0.04, FRONT_Z),
      0.048,
      metalMat
    );
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.58, 0.68, FRONT_Z + 0.2),
      new THREE.Vector3(side * (FRONT_TRACK_X - 0.1), FRONT_WHEEL_R - 0.04, FRONT_Z),
      0.048,
      metalMat
    );
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.64, 0.96, FRONT_Z - 0.16),
      new THREE.Vector3(side * (FRONT_TRACK_X - 0.14), FRONT_WHEEL_R + 0.22, FRONT_Z),
      0.036,
      cageMat
    );
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.64, 0.96, FRONT_Z + 0.16),
      new THREE.Vector3(side * (FRONT_TRACK_X - 0.14), FRONT_WHEEL_R + 0.22, FRONT_Z),
      0.036,
      cageMat
    );
    const fShockTop = new THREE.Vector3(side * 0.72, 1.38, FRONT_Z);
    const fShockBot = new THREE.Vector3(side * (FRONT_TRACK_X - 0.26), FRONT_WHEEL_R + 0.06, FRONT_Z);
    addTubeBetween(bodyGroup, fShockTop, fShockBot, 0.038, metalMat);
    addCoilSpringBetween(bodyGroup, fShockTop, fShockBot, 0.082, 0.02, 7, shockMat);

    // Rear thick desert trailing arm + 4-link upper bar + heavy coil-over bypass shock
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.68, 0.68, 0.64),
      new THREE.Vector3(side * (REAR_TRACK_X - 0.12), REAR_WHEEL_R - 0.02, REAR_Z),
      0.058,
      metalMat
    );
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.62, 0.96, 0.76),
      new THREE.Vector3(side * (REAR_TRACK_X - 0.22), REAR_WHEEL_R + 0.22, REAR_Z),
      0.04,
      cageMat
    );
    const rShockTop = new THREE.Vector3(side * 0.8, 1.6, REAR_Z - 0.06);
    const rShockBot = new THREE.Vector3(side * (REAR_TRACK_X - 0.28), REAR_WHEEL_R + 0.08, REAR_Z);
    addTubeBetween(bodyGroup, rShockTop, rShockBot, 0.044, metalMat);
    addCoilSpringBetween(bodyGroup, rShockTop, rShockBot, 0.094, 0.022, 8, shockMat);
  }

  // 8. Cockpit Interior Driver Silhouette & Detailed Turning Rally Dash (for isPlayer)
  const seat = new THREE.Mesh(roundedBox(0.72, 0.58, 0.26, 0.06, 3), cageMat);
  seat.position.set(-0.36, 1.32, 0.18);
  const driverTorso = new THREE.Mesh(
    smoothCapsule(0.22, 0.2, 10, 18),
    new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.7 })
  );
  driverTorso.scale.set(1.04, 1.0, 0.78);
  driverTorso.position.set(-0.36, 1.34, -0.02);
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.21, 24, 18),
    new THREE.MeshPhysicalMaterial({ color: '#f8fafc', roughness: 0.18, clearcoat: 1 })
  );
  helmet.position.set(-0.36, 1.68, -0.02);
  const visor = new THREE.Mesh(
    roundedBox(0.32, 0.13, 0.18, 0.04, 3),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.12, metalness: 0.8 })
  );
  visor.position.set(-0.36, 1.69, -0.16);
  // Co-driver seat
  const coSeat = new THREE.Mesh(roundedBox(0.7, 0.56, 0.24, 0.058, 3), cageMat);
  coSeat.position.set(0.42, 1.32, 0.18);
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

    const dashCowl = new THREE.Mesh(roundedBox(1.78, 0.22, 0.32, 0.04, 3), dashMat);
    dashCowl.position.set(0, 1.36, -0.66);
    bodyGroup.add(dashCowl);

    const dashLip = new THREE.Mesh(roundedBox(1.8, 0.036, 0.26, 0.014, 2), suedeMat);
    dashLip.position.set(0, 1.47, -0.66);
    bodyGroup.add(dashLip);

    const podHousing = new THREE.Mesh(roundedBox(0.44, 0.18, 0.08, 0.022, 3), dashMat);
    podHousing.position.set(-0.36, 1.52, -0.56);
    podHousing.rotation.x = -0.22;
    bodyGroup.add(podHousing);

    dashGaugeTex = createTruckDashGaugeTexture();
    const dialFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.39, 0.155),
      new THREE.MeshBasicMaterial({ map: dashGaugeTex })
    );
    dialFace.position.set(-0.36, 1.52, -0.515);
    dialFace.rotation.x = -0.22;
    bodyGroup.add(dialFace);

    const dialOrigin = new THREE.Group();
    dialOrigin.position.set(-0.36, 1.52, -0.51);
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
      new THREE.Vector3(-0.36, 1.33, -0.62),
      new THREE.Vector3(-0.36, 1.42, -0.36),
      0.026,
      cageMat,
      14
    );

    steeringWheelPivot = new THREE.Group();
    steeringWheelPivot.position.set(-0.36, 1.42, -0.34);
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

  // 9. Exact Spring-Inertia Whip Antenna Flagpole + Rear-Lit SSS Tattered Flag (mounted on rear cage)
  const whipBasePos = new THREE.Vector3(-0.98, 1.3, 2.24);
  const whipBaseMount = new THREE.Group();
  whipBaseMount.position.copy(whipBasePos);
  bodyGroup.add(whipBaseMount);

  const mountCollar = new THREE.Mesh(smoothCylinder(0.068, 0.082, 0.14, 16), rustPatchMat);
  mountCollar.position.y = 0.06;
  whipBaseMount.add(mountCollar);
  addCoilSpringBetween(
    whipBaseMount,
    new THREE.Vector3(0, 0.08, 0),
    new THREE.Vector3(0, 0.28, 0),
    0.052,
    0.014,
    5,
    metalMat
  );

  const whipSegments: THREE.Group[] = [];
  const whipSegCount = 6;
  const whipSegLen = 0.52;
  const whipWeights = [0.45, 0.7, 0.95, 1.18, 1.38, 1.56];
  const whipWeightSum = whipWeights.reduce((a, b) => a + b, 0);
  let whipParent: THREE.Object3D = whipBaseMount;

  for (let s = 0; s < whipSegCount; s++) {
    const segPivot = new THREE.Group();
    segPivot.position.y = s === 0 ? 0.22 : whipSegLen;
    whipParent.add(segPivot);

    const t0 = s / whipSegCount;
    const t1 = (s + 1) / whipSegCount;
    const rBot = THREE.MathUtils.lerp(0.032, 0.012, t0);
    const rTop = THREE.MathUtils.lerp(0.032, 0.012, t1);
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
  const flagLen = 1.72;
  const flagH = 0.96;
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
    const notchDepth = u > 0.65 ? Math.max(0, 1 - Math.abs(ny) * 1.45) * ((u - 0.65) / 0.35) * 0.42 : 0;
    const ragged = u > 0.78 ? Math.sin(ny * 11.5) * 0.065 * ((u - 0.78) / 0.22) : 0;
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

  // 10. Four Oversized Baja Wheels (front inside steer pivots, tire bottom flush on ground y=0)
  const frontLeftSteer = new THREE.Group();
  frontLeftSteer.position.set(-FRONT_TRACK_X, FRONT_WHEEL_R, FRONT_Z);
  const flWheel = createBajaWheelMesh(FRONT_WHEEL_R, FRONT_WHEEL_W, tireMat, rimMat, metalMat, accentMat);
  frontLeftSteer.add(flWheel);
  root.add(frontLeftSteer);

  const frontRightSteer = new THREE.Group();
  frontRightSteer.position.set(FRONT_TRACK_X, FRONT_WHEEL_R, FRONT_Z);
  const frWheel = createBajaWheelMesh(FRONT_WHEEL_R, FRONT_WHEEL_W, tireMat, rimMat, metalMat, accentMat);
  frontRightSteer.add(frWheel);
  root.add(frontRightSteer);

  const rearLeftSusp = new THREE.Group();
  rearLeftSusp.position.set(-REAR_TRACK_X, REAR_WHEEL_R, REAR_Z);
  const rlWheel = createBajaWheelMesh(REAR_WHEEL_R, REAR_WHEEL_W, tireMat, rimMat, metalMat, accentMat);
  rearLeftSusp.add(rlWheel);
  root.add(rearLeftSusp);

  const rearRightSusp = new THREE.Group();
  rearRightSusp.position.set(REAR_TRACK_X, REAR_WHEEL_R, REAR_Z);
  const rrWheel = createBajaWheelMesh(REAR_WHEEL_R, REAR_WHEEL_W, tireMat, rimMat, metalMat, accentMat);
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
    for (let i = 0; i < centerSightBars.length; i++) {
      centerSightBars[i].visible = !active;
    }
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

    const maxDroop = 0.22;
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

    // Exact spring-inertia whip antenna physics matching Redline Buggy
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
    cockpitEyeBase: new THREE.Vector3(-0.36, 1.72, 0.14),
    cockpitLookBase: new THREE.Vector3(-0.36, 1.56, -8.5),
    setLivery,
    updateBodyColor,
    setCockpitView,
    setBloomEnabled,
    updateVisuals,
    dispose,
  };
}
