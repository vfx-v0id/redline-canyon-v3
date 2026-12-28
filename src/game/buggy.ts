import * as THREE from 'three';
import type { BuggyLivery } from './types';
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

export interface BuggyRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontLeftSteer: THREE.Group;
  frontRightSteer: THREE.Group;
  wheels: THREE.Object3D[];
  flames: THREE.Mesh[];
  brakeLights: THREE.MeshStandardMaterial;
  shadowPlane: THREE.Mesh;
  bodyMaterials: THREE.MeshPhysicalMaterial[];
  accentMaterials: THREE.MeshStandardMaterial[];
  cageMaterial: THREE.MeshStandardMaterial;
  shockMaterial: THREE.MeshStandardMaterial;
  numberPlateMat: THREE.MeshStandardMaterial;
  numberPlateTex: THREE.CanvasTexture;
  cockpitEyeBase?: THREE.Vector3;
  cockpitLookBase?: THREE.Vector3;
  getLeanAngle?: () => number;
  setLivery: (livery: BuggyLivery) => void;
  updateBodyColor: (hex: string) => void;
  setCockpitView: (active: boolean) => void;
  setBloomEnabled: (enabled: boolean) => void;
  updateVisuals: (params: {
    dt: number;
    speed: number;
    steerAngle: number;
    pitch: number;
    roll: number;
    bounce: number;
    isBraking: boolean;
    isBoosting: boolean;
    groundClearance: number;
    time: number;
    latAccel?: number;
    burnoutActive?: boolean;
    revActive?: boolean;
    backfireIntensity?: number;
    revNormalized?: number;
  }) => void;
  dispose: () => void;
}

const FRONT_WHEEL_R = 0.56;
const REAR_WHEEL_R = 0.66;

function createWheelMesh(
  radius: number,
  width: number,
  tireMat: THREE.MeshStandardMaterial,
  rimMat: THREE.MeshStandardMaterial,
  hubMat: THREE.MeshStandardMaterial,
  accentMat: THREE.MeshStandardMaterial,
  lugCount = 14
): THREE.Group {
  const wheel = new THREE.Group();

  // Outer chunky tire carcass (smooth rounded LatheGeometry sidewalls & shoulders)
  const tireGeo = createChunkyTireGeometry(radius * 0.96, width, 0.55, 36);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  wheel.add(tire);

  // Procedural off-road knobby tread lugs arrayed around circumference (beveled edges)
  const lugGeo = roundedBox(width * 0.88, radius * 0.1, radius * 0.16, radius * 0.028, 2);
  const lugSideGeo = roundedBox(width * 0.98, radius * 0.08, radius * 0.11, radius * 0.024, 2);
  for (let i = 0; i < lugCount; i++) {
    const angle = (i / lugCount) * Math.PI * 2;
    const sinA = Math.sin(angle);
    const cosA = Math.cos(angle);
    const r = radius * 0.965;
    const lug = new THREE.Mesh(i % 2 === 0 ? lugGeo : lugSideGeo, tireMat);
    lug.position.set(i % 2 === 0 ? 0 : (i % 4 === 1 ? -0.025 : 0.025), cosA * r, sinA * r);
    lug.rotation.x = -angle;
    wheel.add(lug);
  }

  // Sidewall bead rings for sculpted Baja tire profile
  const ringGeo = smoothTorus(radius * 0.72, radius * 0.095, 14, 32);
  ringGeo.rotateY(Math.PI / 2);
  const ringL = new THREE.Mesh(ringGeo, tireMat);
  ringL.position.x = -width * 0.42;
  const ringR = ringL.clone();
  ringR.position.x = width * 0.42;
  wheel.add(ringL, ringR);

  // Recessed deep-dish dark alloy rim barrel (smooth Lathe profile)
  const rimGeo = createRoundedRimBarrelGeometry(radius * 0.56, width * 0.94, 32);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  wheel.add(rim);

  // Ventilated steel brake disc rotor tucked inside wheel dish
  const rotorGeo = smoothCylinder(radius * 0.41, radius * 0.41, 0.05, 24);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, hubMat);
  rotor.position.x = width * 0.16;
  wheel.add(rotor);

  // Painted beadlock ring + 8 real 3D beadlock bolts on outer face
  const lockGeo = smoothTorus(radius * 0.55, 0.036, 12, 32);
  lockGeo.rotateY(Math.PI / 2);
  const lockOut = new THREE.Mesh(lockGeo, accentMat);
  lockOut.position.x = width * 0.48;
  const lockIn = lockOut.clone();
  lockIn.position.x = -width * 0.48;
  wheel.add(lockOut, lockIn);

  const boltGeo = smoothCylinder(0.022, 0.022, 0.04, 10);
  boltGeo.rotateZ(Math.PI / 2);
  for (let b = 0; b < 8; b++) {
    const ba = (b / 8) * Math.PI * 2;
    const br = radius * 0.55;
    const boltOut = new THREE.Mesh(boltGeo, hubMat);
    boltOut.position.set(width * 0.5, Math.cos(ba) * br, Math.sin(ba) * br);
    const boltIn = new THREE.Mesh(boltGeo, hubMat);
    boltIn.position.set(-width * 0.5, Math.cos(ba) * br, Math.sin(ba) * br);
    wheel.add(boltOut, boltIn);
  }

  // Sculpted 6-spoke star alloy wheel + center locknut hub
  const spokeGeo = roundedBox(width * 1.0, radius * 0.96, 0.075, 0.022, 2);
  for (let s = 0; s < 3; s++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.rotation.x = (s * Math.PI) / 3;
    wheel.add(spoke);
  }

  const hubGeo = smoothCylinder(radius * 0.18, radius * 0.22, width * 1.12, 20);
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, hubMat);
  const nutGeo = smoothCylinder(radius * 0.09, radius * 0.09, width * 1.18, 12);
  nutGeo.rotateZ(Math.PI / 2);
  const nut = new THREE.Mesh(nutGeo, accentMat);
  wheel.add(hub, nut);

  return wheel;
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

function createDashGaugeTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Matte carbon/dark-steel backing
  ctx.fillStyle = '#12100e';
  ctx.fillRect(0, 0, w, h);

  // Subtle brushed horizontal grain
  ctx.strokeStyle = 'rgba(255,255,255,0.03)';
  ctx.lineWidth = 1;
  for (let y = 0; y < h; y += 4) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Primary tachometer dial (left-center)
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
    grad.addColorStop(0, '#1f1b18');
    grad.addColorStop(1, '#090807');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#524940';
    ctx.lineWidth = 5;
    ctx.stroke();

    const startA = Math.PI * 0.75;
    const sweep = Math.PI * 1.5;

    // Redline arc
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 12, startA + sweep * redFrom, startA + sweep);
    ctx.stroke();

    // Ticks & numerals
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

    ctx.fillStyle = 'rgba(254, 243, 199, 0.75)';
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

export function createBuggyRig(
  livery: BuggyLivery,
  textures: ProceduralTextureSet,
  isPlayer: boolean
): BuggyRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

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
  const shockMat = new THREE.MeshStandardMaterial({
    color: livery.shock,
    map: textures.metalPaintMap,
    envMapIntensity: 0.48,
    roughness: 0.55,
    metalness: 0.35,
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
      normalScale: new THREE.Vector2(1.6, 1.6),
      roughnessMap: textures.tireTreadRoughness,
      aoMap: textures.tireTreadAO,
      aoMapIntensity: 1.65,
      envMapIntensity: 0.2,
      color: '#ebd7be', // dusty desert sand baked onto tire rubber
      roughness: 1.0,
      metalness: 0.02,
    }),
    { color: '#ffcf8a', intensity: 0.58, power: 3.0 }
  );
  const rimMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#524942',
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
    color: '#18242e',
    roughness: 0.1,
    metalness: 0.2,
    clearcoat: 1.0,
    opacity: 0.86,
    transparent: true,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: '#fef3c7',
    emissiveMap: textures.headlightEmissiveMap,
    emissiveIntensity: isPlayer ? 3.2 : 2.1,
    roughness: 0.1,
    toneMapped: false,
  });
  const brakeLights = new THREE.MeshStandardMaterial({
    color: '#dc2626',
    emissive: '#ef4444',
    emissiveMap: textures.taillightEmissiveMap,
    emissiveIntensity: 1.5,
    roughness: 0.2,
    toneMapped: false,
  });

  // Soft radial contact shadow grounded beneath buggy
  const shadowGeo = new THREE.PlaneGeometry(3.8, 5.2);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.56,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.y = 0.04;
  root.add(shadowPlane);

  // 1. Primary sculpted lower tub & skid plate (ExtrudeGeometry with bevel)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.92, -1.9);
  hullShape.lineTo(0.92, -1.9);
  hullShape.lineTo(0.84, 1.45);
  hullShape.lineTo(0.56, 2.08);
  hullShape.lineTo(-0.56, 2.08);
  hullShape.lineTo(-0.84, 1.45);
  hullShape.closePath();
  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 3,
  });
  hullGeo.computeVertexNormals();
  hullGeo.rotateX(-Math.PI / 2);
  const hull = new THREE.Mesh(hullGeo, cageMat);
  hull.position.set(0, 0.56, 0.02);
  hull.castShadow = true;
  hull.receiveShadow = true;
  bodyGroup.add(hull);

  // Painted tapered upper hood & nose cone
  const hoodGeo = roundedBox(1.18, 0.3, 1.55, 0.058, 3);
  const hood = new THREE.Mesh(hoodGeo, bodyMat);
  hood.position.set(0, 1.06, -1.16);
  hood.rotation.x = 0.14;
  hood.castShadow = true;
  hood.receiveShadow = true;
  bodyGroup.add(hood);

  // Center hood racing stripe
  const stripeGeo = roundedBox(0.32, 0.04, 1.58, 0.014, 2);
  const stripe = new THREE.Mesh(stripeGeo, accentMat);
  stripe.position.set(0, 1.21, -1.16);
  stripe.rotation.x = 0.14;
  bodyGroup.add(stripe);

  // Number plate decal on hood
  let numberPlateTex = createNumberPlateTexture(livery.number, livery.body, livery.accent);
  const numberPlateMat = new THREE.MeshStandardMaterial({
    map: numberPlateTex,
    roughness: 0.4,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const hoodPlateGeo = new THREE.PlaneGeometry(0.58, 0.52);
  hoodPlateGeo.rotateX(-Math.PI / 2 + 0.14);
  const hoodPlate = new THREE.Mesh(hoodPlateGeo, numberPlateMat);
  hoodPlate.position.set(0, 1.24, -1.04);
  bodyGroup.add(hoodPlate);

  // Rear engine bay panels, cooling louvers, side fuel tanks & exposed V8 blower
  const sidePodShape = new THREE.Shape();
  sidePodShape.moveTo(-1.05, -0.22);
  sidePodShape.lineTo(1.12, -0.22);
  sidePodShape.lineTo(1.06, 0.24);
  sidePodShape.lineTo(-0.88, 0.2);
  sidePodShape.closePath();
  const sidePodGeo = new THREE.ExtrudeGeometry(sidePodShape, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.035,
    bevelSegments: 3,
  });
  sidePodGeo.computeVertexNormals();
  sidePodGeo.rotateY(Math.PI / 2);
  const sidePodL = new THREE.Mesh(sidePodGeo, bodyMat);
  sidePodL.position.set(-1.12, 0.94, 0.36);
  sidePodL.castShadow = true;
  const sidePodR = sidePodL.clone();
  sidePodR.position.x = 0.76;
  bodyGroup.add(sidePodL, sidePodR);

  // Recessed side-pod louver cooling slats & armored rivet strips
  const louverGeo = roundedBox(0.06, 0.045, 0.36, 0.012, 2);
  for (const side of [-1, 1]) {
    for (let lv = 0; lv < 4; lv++) {
      const slat = new THREE.Mesh(louverGeo, cageMat);
      slat.position.set(side * 1.15, 0.85 + lv * 0.075, 0.88);
      slat.rotation.z = side * -0.28;
      bodyGroup.add(slat);
    }
    // Side cylindrical reserve fuel drum + steel mounting straps
    const tankGeo = smoothCylinder(0.14, 0.14, 0.78, 24);
    tankGeo.rotateX(Math.PI / 2);
    const tank = new THREE.Mesh(tankGeo, metalMat);
    tank.position.set(side * 1.06, 1.24, 0.82);
    bodyGroup.add(tank);
    for (const sz of [0.62, 1.02]) {
      const strap = new THREE.Mesh(smoothTorus(0.15, 0.018, 10, 22), cageMat);
      strap.position.set(side * 1.06, 1.24, sz);
      bodyGroup.add(strap);
    }
  }

  // Side accent armor plates
  const trimGeo = roundedBox(0.05, 0.15, 1.56, 0.016, 2);
  const trimL = new THREE.Mesh(trimGeo, accentMat);
  trimL.position.set(-1.16, 0.98, 0.18);
  const trimR = trimL.clone();
  trimR.position.x = 1.16;
  bodyGroup.add(trimL, trimR);

  // Riveted front angled skid plate under nose
  const skidGeo = roundedBox(1.18, 0.07, 0.72, 0.022, 3);
  const skidPlate = new THREE.Mesh(skidGeo, metalMat);
  skidPlate.position.set(0, 0.55, -1.94);
  skidPlate.rotation.x = -0.48;
  bodyGroup.add(skidPlate);

  // Rear deck housing + cooling radiator grille
  const rearDeckGeo = roundedBox(1.42, 0.52, 1.18, 0.07, 3);
  const rearDeck = new THREE.Mesh(rearDeckGeo, bodyMatDark);
  rearDeck.position.set(0, 1.12, 1.18);
  rearDeck.rotation.x = -0.06;
  rearDeck.castShadow = true;
  rearDeck.receiveShadow = true;
  bodyGroup.add(rearDeck);

  // Exposed V8 engine block, supercharger blower, butterfly intake valves & curved header pipes
  const engineBlock = new THREE.Mesh(roundedBox(0.88, 0.34, 0.76, 0.036, 3), metalMat);
  engineBlock.position.set(0, 1.38, 1.16);
  engineBlock.castShadow = true;
  bodyGroup.add(engineBlock);
  const blowerBody = new THREE.Mesh(roundedBox(0.58, 0.24, 0.56, 0.032, 3), cageMat);
  blowerBody.position.set(0, 1.61, 1.12);
  blowerBody.castShadow = true;
  bodyGroup.add(blowerBody);
  // Ribbed blower cooling fins
  const finGeo = roundedBox(0.64, 0.03, 0.52, 0.008, 2);
  for (let f = 0; f < 3; f++) {
    const fin = new THREE.Mesh(finGeo, metalMat);
    fin.position.set(0, 1.54 + f * 0.07, 1.12);
    bodyGroup.add(fin);
  }
  // Twin intake scoop trumpets & crimson butterfly flaps
  const intakeBase = new THREE.Mesh(roundedBox(0.52, 0.16, 0.44, 0.028, 3), metalMat);
  intakeBase.position.set(0, 1.78, 1.06);
  bodyGroup.add(intakeBase);
  const flapGeo = smoothCylinder(0.085, 0.085, 0.05, 18);
  flapGeo.rotateX(Math.PI / 2);
  const flapMat = new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.35, metalness: 0.65 });
  for (const fx of [-0.14, 0.14]) {
    const flap = new THREE.Mesh(flapGeo, flapMat);
    flap.position.set(fx, 1.78, 0.84);
    bodyGroup.add(flap);
  }
  // Swept tubular exhaust header manifolds flanking the engine block
  for (const side of [-1, 1]) {
    const headerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.42, 1.44, 0.9),
      new THREE.Vector3(side * 0.68, 1.38, 1.18),
      new THREE.Vector3(side * 0.64, 1.16, 1.56),
      new THREE.Vector3(side * 0.48, 1.04, 1.82),
    ]);
    const headerGeo = new THREE.TubeGeometry(headerCurve, 20, 0.052, 14, false);
    headerGeo.computeVertexNormals();
    const headerMesh = new THREE.Mesh(headerGeo, metalMat);
    headerMesh.castShadow = true;
    bodyGroup.add(headerMesh);
  }

  // Rear cooling fan shroud tucked behind engine block
  const shroudRing = new THREE.Mesh(smoothTorus(0.28, 0.035, 12, 28), cageMat);
  shroudRing.position.set(0, 1.16, 1.78);
  bodyGroup.add(shroudRing);
  const fanBladeGeo = roundedBox(0.48, 0.07, 0.02, 0.008, 2);
  for (let fb = 0; fb < 3; fb++) {
    const blade = new THREE.Mesh(fanBladeGeo, accentMat);
    blade.position.set(0, 1.16, 1.77);
    blade.rotation.z = (fb * Math.PI) / 3;
    bodyGroup.add(blade);
  }

  // 2. Sculpted roof canopy & angled tinted windshield with wiper frame
  const roof = new THREE.Mesh(roundedBox(1.34, 0.08, 1.34, 0.028, 3), bodyMat);
  roof.position.set(0, 1.88, 0.12);
  roof.castShadow = true;
  roof.receiveShadow = true;
  bodyGroup.add(roof);
  // Roof vent scoop
  const roofScoop = new THREE.Mesh(roundedBox(0.46, 0.12, 0.5, 0.032, 3), bodyMatDark);
  roofScoop.position.set(0, 1.95, 0.18);
  bodyGroup.add(roofScoop);

  const windshield = new THREE.Mesh(roundedBox(1.22, 0.64, 0.06, 0.018, 2), glassMat);
  windshield.position.set(0, 1.54, -0.68);
  windshield.rotation.x = -0.58;
  bodyGroup.add(windshield);

  // Protective welded rebar bars across windshield + twin wiper arms
  const centerSightBars: THREE.Object3D[] = [];
  for (let b = -2; b <= 2; b++) {
    const bar = new THREE.Mesh(smoothCylinder(0.015, 0.015, 0.66, 12), rustPatchMat);
    bar.position.set(b * 0.23, 1.54, -0.718);
    bar.rotation.x = -0.58;
    bodyGroup.add(bar);
    if (b === 0) centerSightBars.push(bar);
  }
  const crossBar = new THREE.Mesh(smoothCylinder(0.016, 0.016, 1.24, 12), rustPatchMat);
  crossBar.rotation.z = Math.PI / 2;
  crossBar.position.set(0, 1.54, -0.722);
  bodyGroup.add(crossBar);
  centerSightBars.push(crossBar);

  // Welded scrap-metal rust armor patches with corner rivets (heavily-used look)
  const patchHood = new THREE.Mesh(roundedBox(0.38, 0.035, 0.42, 0.01, 2), rustPatchMat);
  patchHood.position.set(0.32, 1.21, -1.52);
  patchHood.rotation.set(0.14, 0.16, 0);
  const patchRoof = new THREE.Mesh(roundedBox(0.46, 0.035, 0.38, 0.01, 2), rustPatchMat);
  patchRoof.position.set(-0.34, 1.925, 0.42);
  patchRoof.rotation.y = -0.12;
  bodyGroup.add(patchHood, patchRoof);

  // Rear deck strapped rusted steel jerry can
  const jerryCan = new THREE.Mesh(roundedBox(0.24, 0.38, 0.34, 0.035, 3), rustPatchMat);
  jerryCan.position.set(0.76, 1.44, 1.38);
  jerryCan.rotation.y = 0.08;
  const jerryCap = new THREE.Mesh(smoothCylinder(0.04, 0.04, 0.08, 12), metalMat);
  jerryCap.position.set(0.76, 1.65, 1.34);
  bodyGroup.add(jerryCan, jerryCap);

  // (Wheel-arch mudguards are mounted below as unsprung cycle fenders directly over the wheels
  //  so they maintain constant clearance and never clip into tires when steering, rolling, or bouncing.)

  // Hanging weathered tow strap loop on front bull-bar
  const towStrap = new THREE.Mesh(
    smoothTorus(0.11, 0.025, 10, 22),
    new THREE.MeshStandardMaterial({ color: '#b45309', roughness: 0.94 })
  );
  towStrap.position.set(-0.48, 0.74, -2.06);
  towStrap.rotation.x = 0.25;
  bodyGroup.add(towStrap);

  // Soot-stained exhaust tip rings on rear pipes
  for (const side of [-1, 1]) {
    const sootTip = new THREE.Mesh(smoothTorus(0.086, 0.024, 12, 24), sootMat);
    sootTip.position.set(side * 0.54, 1.08, 2.08);
    bodyGroup.add(sootTip);
  }

  // Cockpit interior seat & helmeted driver silhouette
  const seat = new THREE.Mesh(roundedBox(0.7, 0.56, 0.24, 0.05, 3), cageMat);
  seat.position.set(0, 1.24, 0.24);
  const driverTorso = new THREE.Mesh(
    smoothCapsule(0.21, 0.16, 8, 16),
    new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.7 })
  );
  driverTorso.scale.set(1.08, 0.9, 0.8);
  driverTorso.position.set(0, 1.24, 0.02);
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.21, 24, 18),
    new THREE.MeshPhysicalMaterial({ color: '#f8fafc', roughness: 0.18, clearcoat: 1 })
  );
  helmet.position.set(0, 1.57, 0.0);
  const visor = new THREE.Mesh(
    roundedBox(0.32, 0.13, 0.18, 0.04, 3),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.12, metalness: 0.8 })
  );
  visor.position.set(0, 1.58, -0.14);
  bodyGroup.add(seat, driverTorso, helmet, visor);

  // Recessed dark cavity ambient occlusion liners so panel seams, underbody, engine bay,
  // wheel-well pockets, and interior overhangs hold crisp shadowed depth under harsh sunlight
  const underbodyAO = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.05, 3.24), aoCavityMat);
  underbodyAO.position.set(0, 0.47, 0.02);
  const engineCavityAO = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.04, 0.96), aoCavityMat);
  engineCavityAO.position.set(0, 1.375, 1.16);
  const blowerSeamAO = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.035, 0.62), aoCavityMat);
  blowerSeamAO.position.set(0, 1.505, 1.12);
  const cowlSeamAO = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.055, 0.24), aoCavityMat);
  cowlSeamAO.position.set(0, 1.245, -0.58);
  cowlSeamAO.rotation.x = 0.14;
  const underRoofAO = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.025, 1.22), aoCavityMat);
  underRoofAO.position.set(0, 1.832, 0.12);
  const diffuserAO = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.12, 0.26), aoCavityMat);
  diffuserAO.position.set(0, 0.61, 1.86);
  const sidePodGapGeo = new THREE.BoxGeometry(0.1, 0.18, 1.66);
  const sidePodGapL = new THREE.Mesh(sidePodGapGeo, aoCavityMat);
  sidePodGapL.position.set(-0.96, 0.78, 0.26);
  const sidePodGapR = sidePodGapL.clone();
  sidePodGapR.position.x = 0.96;
  const frontWellPocketGeo = new THREE.BoxGeometry(0.14, 0.46, 0.96);
  const frontWellL = new THREE.Mesh(frontWellPocketGeo, aoCavityMat);
  frontWellL.position.set(-0.88, 0.86, -1.42);
  const frontWellR = frontWellL.clone();
  frontWellR.position.x = 0.88;
  const rearWellPocketGeo = new THREE.BoxGeometry(0.14, 0.52, 1.04);
  const rearWellL = new THREE.Mesh(rearWellPocketGeo, aoCavityMat);
  rearWellL.position.set(-0.92, 0.9, 1.44);
  const rearWellR = rearWellL.clone();
  rearWellR.position.x = 0.92;
  bodyGroup.add(
    underbodyAO,
    engineCavityAO,
    blowerSeamAO,
    cowlSeamAO,
    underRoofAO,
    diffuserAO,
    sidePodGapL,
    sidePodGapR,
    frontWellL,
    frontWellR,
    rearWellL,
    rearWellR
  );

  // Detailed Assetto Corsa-style interior cockpit & turning rally steering wheel (player buggy)
  let steeringWheelPivot: THREE.Group | null = null;
  let wheelStripeMat: THREE.MeshStandardMaterial | null = null;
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
    const footwellAO = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 0.36), aoCavityMat);
    footwellAO.position.set(0, 1.04, -0.56);
    bodyGroup.add(footwellAO);
    const suedeMat = new THREE.MeshStandardMaterial({
      color: '#171616',
      roughness: 0.96,
      metalness: 0.04,
    });
    const brushedMat = new THREE.MeshStandardMaterial({
      color: '#a8a29e',
      roughness: 0.38,
      metalness: 0.84,
    });
    const gloveMat = new THREE.MeshStandardMaterial({
      color: '#221b17',
      roughness: 0.82,
      metalness: 0.08,
    });

    // Welded steel dashboard cowl spanning between the A-pillars
    const dashCowl = new THREE.Mesh(roundedBox(1.22, 0.2, 0.28, 0.036, 3), dashMat);
    dashCowl.position.set(0, 1.22, -0.62);
    dashCowl.rotation.x = 0.08;
    bodyGroup.add(dashCowl);

    // Matte anti-glare upper dash lip
    const dashLip = new THREE.Mesh(roundedBox(1.24, 0.035, 0.24, 0.014, 2), suedeMat);
    dashLip.position.set(0, 1.325, -0.62);
    bodyGroup.add(dashLip);

    // Angled rally instrument pod directly behind steering wheel
    const podHousing = new THREE.Mesh(roundedBox(0.42, 0.175, 0.08, 0.022, 3), dashMat);
    podHousing.position.set(0, 1.365, -0.54);
    podHousing.rotation.x = -0.22;
    bodyGroup.add(podHousing);

    // Top sun hood visor over gauges
    const podVisor = new THREE.Mesh(roundedBox(0.44, 0.022, 0.12, 0.008, 2), suedeMat);
    podVisor.position.set(0, 1.45, -0.52);
    podVisor.rotation.x = -0.05;
    bodyGroup.add(podVisor);

    // High-contrast analog tachometer + boost dial face
    dashGaugeTex = createDashGaugeTexture();
    const dialFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.38, 0.15),
      new THREE.MeshBasicMaterial({ map: dashGaugeTex })
    );
    dialFace.position.set(0, 1.365, -0.496);
    dialFace.rotation.x = -0.22;
    bodyGroup.add(dialFace);

    // Live rotating RPM needle (positioned over left dial center)
    const dialOrigin = new THREE.Group();
    dialOrigin.position.set(0, 1.365, -0.49);
    dialOrigin.rotation.x = -0.22;
    bodyGroup.add(dialOrigin);

    const needleMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    rpmNeedlePivot = new THREE.Group();
    rpmNeedlePivot.position.set(-0.075, -0.005, 0);
    const rpmNeedle = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.046, 0.003), needleMat);
    rpmNeedle.position.y = 0.019;
    const rpmPin = new THREE.Mesh(smoothCylinder(0.008, 0.008, 0.006, 12), brushedMat);
    rpmPin.rotation.x = Math.PI / 2;
    rpmNeedlePivot.add(rpmNeedle, rpmPin);
    dialOrigin.add(rpmNeedlePivot);

    // Live rotating boost/nitro needle (right dial center)
    boostNeedlePivot = new THREE.Group();
    boostNeedlePivot.position.set(0.086, -0.012, 0);
    const boostNeedle = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.036, 0.003), new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
    boostNeedle.position.y = 0.014;
    const boostPin = new THREE.Mesh(smoothCylinder(0.007, 0.007, 0.006, 12), brushedMat);
    boostPin.rotation.x = Math.PI / 2;
    boostNeedlePivot.add(boostNeedle, boostPin);
    dialOrigin.add(boostNeedlePivot);

    // 5-LED racing shift light strip along top edge of instrument cluster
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

    // Passenger-side grab handle & toggle switch bank on dash
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(0.28, 1.24, -0.47),
      new THREE.Vector3(0.54, 1.24, -0.47),
      0.016,
      rustPatchMat
    );
    const switchColors = ['#ef4444', '#f59e0b', '#38bdf8', '#d6d3d1'];
    for (let sw = 0; sw < 4; sw++) {
      const swBody = new THREE.Mesh(
        smoothCylinder(0.008, 0.01, 0.026, 10),
        new THREE.MeshStandardMaterial({ color: switchColors[sw], roughness: 0.35, metalness: 0.6 })
      );
      swBody.rotation.x = Math.PI / 2 + 0.2;
      swBody.position.set(-0.46 + sw * 0.048, 1.25, -0.47);
      bodyGroup.add(swBody);
    }

    // Angled steel steering column shaft connecting dash to deep-dish hub
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(0, 1.18, -0.6),
      new THREE.Vector3(0, 1.275, -0.36),
      0.026,
      cageMat,
      16
    );

    // Steering wheel pivot oriented perpendicular to column facing the driver
    steeringWheelPivot = new THREE.Group();
    steeringWheelPivot.position.set(0, 1.28, -0.34);
    steeringWheelPivot.rotation.x = 0.28;
    bodyGroup.add(steeringWheelPivot);

    const wheelRadius = 0.165;
    const rimMesh = new THREE.Mesh(
      smoothTorus(wheelRadius, 0.021, 16, 40),
      suedeMat
    );
    steeringWheelPivot.add(rimMesh);

    // Bright 12-o'clock centering stripe wrapped around top of wheel rim
    wheelStripeMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      roughness: 0.45,
      metalness: 0.1,
    });
    const topMarker = new THREE.Mesh(
      smoothTorus(wheelRadius, 0.0235, 14, 14, 0.18),
      wheelStripeMat
    );
    topMarker.rotation.z = Math.PI / 2 - 0.09;
    steeringWheelPivot.add(topMarker);

    // Deep-dish center hub boss & 6 hex fasteners
    const boss = new THREE.Mesh(smoothCylinder(0.042, 0.048, 0.055, 20), cageMat);
    boss.rotation.x = Math.PI / 2;
    boss.position.z = -0.026;
    const hornCap = new THREE.Mesh(smoothCylinder(0.036, 0.036, 0.012, 20), brushedMat);
    hornCap.rotation.x = Math.PI / 2;
    hornCap.position.z = 0.004;
    steeringWheelPivot.add(boss, hornCap);

    // 3 sculpted brushed-metal rally spokes (9 o'clock, 3 o'clock, 6 o'clock)
    const spokeL = new THREE.Mesh(roundedBox(wheelRadius - 0.025, 0.032, 0.01, 0.004, 2), brushedMat);
    spokeL.position.set(-(wheelRadius * 0.5), -0.012, -0.012);
    spokeL.rotation.z = 0.08;
    const spokeR = spokeL.clone();
    spokeR.position.x = wheelRadius * 0.5;
    spokeR.rotation.z = -0.08;
    const spokeB = new THREE.Mesh(roundedBox(0.036, wheelRadius - 0.025, 0.01, 0.004, 2), brushedMat);
    spokeB.position.set(0, -(wheelRadius * 0.5), -0.012);
    steeringWheelPivot.add(spokeL, spokeR, spokeB);

    // Twin anodized rally shift paddles tucked behind the horizontal spokes
    for (const side of [-1, 1]) {
      const paddle = new THREE.Mesh(roundedBox(0.038, 0.095, 0.008, 0.003, 2), rustPatchMat);
      paddle.position.set(side * 0.095, 0.015, -0.048);
      steeringWheelPivot.add(paddle);
    }

    // Driver gloved hands firmly gripping the wheel rim at 9-and-3 (rotate with wheel!)
    for (const side of [-1, 1]) {
      const hand = new THREE.Group();
      hand.position.set(side * (wheelRadius - 0.002), 0.0, 0.006);
      const palm = new THREE.Mesh(roundedBox(0.052, 0.072, 0.052, 0.018, 2), gloveMat);
      palm.rotation.z = side * -0.14;
      const thumb = new THREE.Mesh(smoothCapsule(0.011, 0.018, 6, 10), gloveMat);
      thumb.position.set(side * -0.028, 0.016, 0.018);
      thumb.rotation.z = side * 0.55;
      const wrist = new THREE.Mesh(smoothCapsule(0.028, 0.045, 6, 12), gloveMat);
      wrist.position.set(side * 0.024, -0.04, 0.046);
      wrist.rotation.set(Math.PI * 0.42, 0, side * -0.25);
      const knuckle = new THREE.Mesh(roundedBox(0.054, 0.018, 0.016, 0.006, 2), brushedMat);
      knuckle.position.set(side * 0.004, 0.016, 0.026);
      hand.add(palm, thumb, wrist, knuckle);
      steeringWheelPivot.add(hand);
    }

    // Interior rearview mirror suspended from upper front roll-cage bar
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(0, 1.86, -0.46),
      new THREE.Vector3(0, 1.77, -0.44),
      0.01,
      cageMat
    );
    const mirrorFrame = new THREE.Mesh(roundedBox(0.24, 0.068, 0.022, 0.008, 2), cageMat);
    mirrorFrame.position.set(0, 1.755, -0.435);
    const mirrorGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.215, 0.048),
      new THREE.MeshStandardMaterial({ color: '#785a3f', roughness: 0.14, metalness: 0.92 })
    );
    mirrorGlass.position.set(0, 1.755, -0.422);
    bodyGroup.add(mirrorFrame, mirrorGlass);
  }

  // 3. Tubular steel Baja roll cage
  const pFLBase = new THREE.Vector3(-0.62, 1.18, -0.82);
  const pFRBase = new THREE.Vector3(0.62, 1.18, -0.82);
  const pFLTop = new THREE.Vector3(-0.6, 1.86, -0.46);
  const pFRTop = new THREE.Vector3(0.6, 1.86, -0.46);
  const pRLTop = new THREE.Vector3(-0.6, 1.86, 0.76);
  const pRRTop = new THREE.Vector3(0.6, 1.86, 0.76);
  const pRLBase = new THREE.Vector3(-0.74, 1.22, 1.66);
  const pRRBase = new THREE.Vector3(0.74, 1.22, 1.66);
  const pMLBase = new THREE.Vector3(-0.82, 1.04, 0.62);
  const pMRBase = new THREE.Vector3(0.82, 1.04, 0.62);

  addTubeBetween(bodyGroup, pFLBase, pFLTop, 0.055, cageMat);
  addTubeBetween(bodyGroup, pFRBase, pFRTop, 0.055, cageMat);
  addTubeBetween(bodyGroup, pFLTop, pRLTop, 0.055, cageMat);
  addTubeBetween(bodyGroup, pFRTop, pRRTop, 0.055, cageMat);
  addTubeBetween(bodyGroup, pFLTop, pFRTop, 0.05, cageMat);
  addTubeBetween(bodyGroup, pRLTop, pRRTop, 0.05, cageMat);
  addTubeBetween(bodyGroup, pRLTop, pRLBase, 0.055, cageMat);
  addTubeBetween(bodyGroup, pRRTop, pRRBase, 0.055, cageMat);
  addTubeBetween(bodyGroup, pRLTop, pMLBase, 0.048, cageMat);
  addTubeBetween(bodyGroup, pRRTop, pMRBase, 0.048, cageMat);
  addTubeBetween(bodyGroup, pRLBase, pRRBase, 0.052, cageMat);

  // Diagonal rear cross-braces
  addTubeBetween(bodyGroup, pRLTop, pRRBase, 0.036, cageMat);
  addTubeBetween(bodyGroup, pRRTop, pRLBase, 0.036, cageMat);

  // Front bull-bar bumper + Mad Max ramming spikes
  const bL = new THREE.Vector3(-0.78, 0.86, -2.02);
  const bR = new THREE.Vector3(0.78, 0.86, -2.02);
  const bTL = new THREE.Vector3(-0.56, 1.18, -2.0);
  const bTR = new THREE.Vector3(0.56, 1.18, -2.0);
  addTubeBetween(bodyGroup, bL, bR, 0.055, cageMat);
  addTubeBetween(bodyGroup, bL, bTL, 0.048, cageMat);
  addTubeBetween(bodyGroup, bR, bTR, 0.048, cageMat);
  addTubeBetween(bodyGroup, bTL, bTR, 0.048, cageMat);
  addTubeBetween(bodyGroup, bTL, pFLBase, 0.042, cageMat);
  addTubeBetween(bodyGroup, bTR, pFRBase, 0.042, cageMat);

  const spikeGeo = new THREE.ConeGeometry(0.068, 0.56, 12);
  spikeGeo.computeVertexNormals();
  spikeGeo.rotateX(-Math.PI / 2);
  for (let i = -2; i <= 2; i++) {
    const spike = new THREE.Mesh(spikeGeo, metalMat);
    spike.position.set(i * 0.34, 0.88, -2.26);
    spike.scale.setScalar(i === 0 ? 1.15 : 0.92);
    bodyGroup.add(spike);
  }

  // Side fender ram spikes
  const sideSpikeGeo = new THREE.ConeGeometry(0.052, 0.38, 12);
  sideSpikeGeo.computeVertexNormals();
  for (const side of [-1, 1]) {
    const s1 = new THREE.Mesh(sideSpikeGeo, metalMat);
    s1.position.set(side * 1.24, 0.98, 0.0);
    s1.rotation.z = side * -Math.PI * 0.5;
    const s2 = new THREE.Mesh(sideSpikeGeo, metalMat);
    s2.position.set(side * 1.24, 0.98, 0.72);
    s2.rotation.z = side * -Math.PI * 0.5;
    bodyGroup.add(s1, s2);
  }

  // Rear protective bumper bar + wasteland whip antenna
  addTubeBetween(
    bodyGroup,
    new THREE.Vector3(-0.88, 0.78, 2.02),
    new THREE.Vector3(0.88, 0.78, 2.02),
    0.058,
    cageMat
  );
  // Flexible multi-segment tapered wasteland whip antenna + large tattered waving war-flag
  const whipBasePos = new THREE.Vector3(-0.74, 1.24, 1.64);
  const whipBaseMount = new THREE.Group();
  whipBaseMount.position.copy(whipBasePos);
  bodyGroup.add(whipBaseMount);

  // Heavy-duty steel mounting bracket + coiled base spring
  const mountCollar = new THREE.Mesh(smoothCylinder(0.068, 0.082, 0.14, 18), rustPatchMat);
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

  // 6 chained pivot segments forming a ~3.2m tall flexible fiberglass/steel whip pole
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

  // Flag anchor mounted solidly at the tip of the final whip segment
  const flagAnchor = new THREE.Group();
  flagAnchor.position.y = whipSegLen;
  whipParent.add(flagAnchor);

  // Metal hoist collars clamping the cloth onto the pole tip
  const hoistTopY = 0.02;
  const flagLen = 1.72;
  const flagH = 0.96;
  for (const gy of [hoistTopY - 0.04, hoistTopY - flagH * 0.48, hoistTopY - flagH + 0.04]) {
    const clamp = new THREE.Mesh(smoothCylinder(0.022, 0.022, 0.055, 14), metalMat);
    clamp.position.y = gy;
    flagAnchor.add(clamp);
  }
  const tipCap = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 12), metalMat);
  tipCap.position.y = 0.04;
  flagAnchor.add(tipCap);

  // Large subdivided tattered cloth wasteland war-flag (streams along +Z behind the pole tip)
  const flagSegX = 16;
  const flagSegY = 7;
  const flagGeo = new THREE.PlaneGeometry(flagLen, flagH, flagSegX, flagSegY);
  // Shift hoist edge (x=0) to origin, align top edge slightly above pole tip, then rotate so length runs +Z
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

    // Sculpt a war-torn swallowtail V-notch and gentle pennant taper along the trailing edge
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

    // Subtle dust/soot weathering gradient toward the tattered trailing edge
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

  // 4. Individual round Baja rally roof light pods & brake bar
  const lightBarMount = new THREE.Mesh(roundedBox(1.22, 0.06, 0.1, 0.018, 2), cageMat);
  lightBarMount.position.set(0, 1.93, -0.44);
  bodyGroup.add(lightBarMount);
  const podGeo = smoothCylinder(0.105, 0.085, 0.14, 22);
  podGeo.rotateX(Math.PI / 2);
  const lensGeo = new THREE.CircleGeometry(0.088, 22);
  for (let p = -1.5; p <= 1.5; p += 1) {
    const pod = new THREE.Mesh(podGeo, cageMat);
    pod.position.set(p * 0.28, 2.02, -0.44);
    const lens = new THREE.Mesh(lensGeo, headlightMat);
    lens.position.set(p * 0.28, 2.02, -0.512);
    lens.rotation.y = Math.PI;
    bodyGroup.add(pod, lens);
  }

  const fogGeo = smoothCylinder(0.11, 0.11, 0.12, 22);
  fogGeo.rotateX(Math.PI / 2);
  const fogL = new THREE.Mesh(fogGeo, headlightMat);
  fogL.position.set(-0.34, 1.04, -2.01);
  const fogR = fogL.clone();
  fogR.position.x = 0.34;
  bodyGroup.add(fogL, fogR);

  // Rear wide brake light bar + armored lower diffuser strake fins
  const brakeBarHousing = new THREE.Mesh(roundedBox(1.38, 0.15, 0.12, 0.028, 3), cageMat);
  brakeBarHousing.position.set(0, 1.38, 1.78);
  const brakeBar = new THREE.Mesh(roundedBox(1.26, 0.09, 0.05, 0.014, 2), brakeLights);
  brakeBar.position.set(0, 1.38, 1.84);
  bodyGroup.add(brakeBarHousing, brakeBar);

  const diffuserPlate = new THREE.Mesh(roundedBox(1.32, 0.06, 0.42, 0.016, 2), cageMat);
  diffuserPlate.position.set(0, 0.62, 1.98);
  diffuserPlate.rotation.x = 0.24;
  bodyGroup.add(diffuserPlate);
  for (const fx of [-0.46, -0.15, 0.15, 0.46]) {
    const fin = new THREE.Mesh(roundedBox(0.035, 0.2, 0.38, 0.01, 2), metalMat);
    fin.position.set(fx, 0.68, 2.0);
    fin.rotation.x = 0.22;
    bodyGroup.add(fin);
  }

  // 5. Rear Baja spoiler wing
  const wingBlade = new THREE.Mesh(roundedBox(1.94, 0.07, 0.44, 0.024, 3), bodyMat);
  wingBlade.position.set(0, 1.96, 1.56);
  wingBlade.rotation.x = 0.22;
  wingBlade.castShadow = true;
  const wingEndGeo = roundedBox(0.06, 0.32, 0.56, 0.02, 3);
  const wingEndL = new THREE.Mesh(wingEndGeo, accentMat);
  wingEndL.position.set(-0.98, 1.98, 1.56);
  wingEndL.rotation.x = 0.14;
  wingEndL.castShadow = true;
  const wingEndR = wingEndL.clone();
  wingEndR.position.x = 0.98;
  addTubeBetween(
    bodyGroup,
    new THREE.Vector3(-0.56, 1.44, 1.48),
    new THREE.Vector3(-0.56, 1.94, 1.58),
    0.036,
    cageMat
  );
  addTubeBetween(
    bodyGroup,
    new THREE.Vector3(0.56, 1.44, 1.48),
    new THREE.Vector3(0.56, 1.94, 1.58),
    0.036,
    cageMat
  );
  const underSpoilerAO = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.02, 0.4), aoCavityMat);
  underSpoilerAO.position.set(0, 1.918, 1.56);
  underSpoilerAO.rotation.x = 0.22;
  bodyGroup.add(wingBlade, wingEndL, wingEndR, underSpoilerAO);

  // Diagonal mounted spare tire at rear
  const spareWheel = createWheelMesh(0.46, 0.3, tireMat, rimMat, metalMat, accentMat);
  spareWheel.position.set(0, 1.36, 1.72);
  spareWheel.rotation.order = 'YXZ';
  spareWheel.rotation.y = Math.PI / 2;
  spareWheel.rotation.z = 0.52;
  spareWheel.scale.setScalar(0.88);
  bodyGroup.add(spareWheel);

  // 6. Twin chrome exhaust pipes + animated shaking HDR nitrous fire jets
  const flames: THREE.Mesh[] = [];
  const flameGeo = new THREE.PlaneGeometry(0.46, 1.55, 1, 6);
  // Pin uv.y=0 at exhaust tip and orient flame licking backwards along +Z
  flameGeo.translate(0, 0.775, 0);
  flameGeo.rotateX(Math.PI / 2);
  const flameMat = createAnimatedFireMaterial('nitro');
  const backfireMat = createAnimatedFireMaterial('oil');

  for (const side of [-1, 1]) {
    const exA = new THREE.Vector3(side * 0.44, 1.02, 1.55);
    const exB = new THREE.Vector3(side * 0.54, 1.08, 2.08);
    addTubeBetween(bodyGroup, exA, exB, 0.085, metalMat, 18);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(side * 0.54, 1.08, 2.08);
    flame.renderOrder = 3;
    flame.visible = false;
    // Crossed perpendicular flame card for full volumetric thickness from any angle
    const crossCard = new THREE.Mesh(flameGeo, flameMat);
    crossCard.rotation.z = Math.PI / 2;
    crossCard.renderOrder = 3;
    flame.add(crossCard);
    bodyGroup.add(flame);
    flames.push(flame);
  }

  // 7. Exposed wishbone suspension & coil-over shocks
  const frontZ = -1.42;
  const rearZ = 1.44;
  const frontTrackX = 1.28;
  const rearTrackX = 1.38;

  for (const side of [-1, 1]) {
    // Front double wishbone + chrome shock damper + helical coil-over spring
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.54, 0.64, frontZ - 0.16),
      new THREE.Vector3(side * frontTrackX, FRONT_WHEEL_R, frontZ),
      0.042,
      metalMat
    );
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.54, 0.64, frontZ + 0.18),
      new THREE.Vector3(side * frontTrackX, FRONT_WHEEL_R, frontZ),
      0.042,
      metalMat
    );
    const fShockTop = new THREE.Vector3(side * 0.62, 1.18, frontZ);
    const fShockBot = new THREE.Vector3(side * (frontTrackX - 0.24), FRONT_WHEEL_R + 0.08, frontZ);
    addTubeBetween(bodyGroup, fShockTop, fShockBot, 0.032, metalMat);
    addCoilSpringBetween(bodyGroup, fShockTop, fShockBot, 0.072, 0.018, 6, shockMat);

    // Rear trailing arm + chrome damper + heavy-duty helical coil-over spring
    addTubeBetween(
      bodyGroup,
      new THREE.Vector3(side * 0.62, 0.66, 0.85),
      new THREE.Vector3(side * rearTrackX, REAR_WHEEL_R, rearZ),
      0.05,
      metalMat
    );
    const rShockTop = new THREE.Vector3(side * 0.72, 1.36, rearZ - 0.08);
    const rShockBot = new THREE.Vector3(side * (rearTrackX - 0.24), REAR_WHEEL_R + 0.12, rearZ);
    addTubeBetween(bodyGroup, rShockTop, rShockBot, 0.038, metalMat);
    addCoilSpringBetween(bodyGroup, rShockTop, rShockBot, 0.084, 0.02, 7, shockMat);
  }

  // 8. Four oversized knobby wheels (front ones inside steer pivots) + solid 3D beveled cycle fenders
  const createSolidCycleFenderGeo = (
    innerClearRadius: number,
    shellThickness: number,
    width: number,
    arcSpan: number
  ): THREE.BufferGeometry => {
    const bevelSize = 0.012;
    const bevelThickness = 0.016;
    const innerR = innerClearRadius + bevelSize;
    const outerR = innerR + Math.max(0.016, shellThickness - bevelSize * 2);
    const halfArc = arcSpan * 0.5;
    const aStart = Math.PI * 0.5 - halfArc;
    const aEnd = Math.PI * 0.5 + halfArc;

    const profile = new THREE.Shape();
    profile.absarc(0, 0, outerR, aStart, aEnd, false);
    profile.absarc(0, 0, innerR, aEnd, aStart, true);
    profile.closePath();

    const coreDepth = Math.max(0.04, width - bevelThickness * 2);
    const geo = new THREE.ExtrudeGeometry(profile, {
      depth: coreDepth,
      bevelEnabled: true,
      bevelThickness,
      bevelSize,
      bevelSegments: 3,
      curveSegments: 28,
    });
    geo.translate(0, 0, -coreDepth * 0.5);
    geo.rotateY(Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  };

  const fenderMat = rustPatchMat.clone();
  fenderMat.side = THREE.FrontSide;
  const frontFenderGeo = createSolidCycleFenderGeo(FRONT_WHEEL_R + 0.14, 0.06, 0.6, Math.PI * 0.58);
  const rearFenderGeo = createSolidCycleFenderGeo(REAR_WHEEL_R + 0.14, 0.064, 0.72, Math.PI * 0.58);

  const frontLeftSteer = new THREE.Group();
  frontLeftSteer.position.set(-frontTrackX, FRONT_WHEEL_R, frontZ);
  const flWheel = createWheelMesh(FRONT_WHEEL_R, 0.52, tireMat, rimMat, metalMat, accentMat);
  const flFender = new THREE.Mesh(frontFenderGeo, fenderMat);
  flFender.position.set(0, 0.06, 0);
  flFender.castShadow = true;
  flFender.receiveShadow = true;
  frontLeftSteer.add(flWheel, flFender);
  addTubeBetween(frontLeftSteer, new THREE.Vector3(0.28, 0.02, 0.04), new THREE.Vector3(0.22, FRONT_WHEEL_R + 0.2, 0.14), 0.024, cageMat, 12);
  addTubeBetween(frontLeftSteer, new THREE.Vector3(0.28, 0.02, -0.04), new THREE.Vector3(0.22, FRONT_WHEEL_R + 0.2, -0.14), 0.024, cageMat, 12);
  root.add(frontLeftSteer);

  const frontRightSteer = new THREE.Group();
  frontRightSteer.position.set(frontTrackX, FRONT_WHEEL_R, frontZ);
  const frWheel = createWheelMesh(FRONT_WHEEL_R, 0.52, tireMat, rimMat, metalMat, accentMat);
  const frFender = new THREE.Mesh(frontFenderGeo, fenderMat);
  frFender.position.set(0, 0.06, 0);
  frFender.castShadow = true;
  frFender.receiveShadow = true;
  frontRightSteer.add(frWheel, frFender);
  addTubeBetween(frontRightSteer, new THREE.Vector3(-0.28, 0.02, 0.04), new THREE.Vector3(-0.22, FRONT_WHEEL_R + 0.2, 0.14), 0.024, cageMat, 12);
  addTubeBetween(frontRightSteer, new THREE.Vector3(-0.28, 0.02, -0.04), new THREE.Vector3(-0.22, FRONT_WHEEL_R + 0.2, -0.14), 0.024, cageMat, 12);
  root.add(frontRightSteer);

  const rearLeftSusp = new THREE.Group();
  rearLeftSusp.position.set(-rearTrackX, REAR_WHEEL_R, rearZ);
  const rlWheel = createWheelMesh(REAR_WHEEL_R, 0.64, tireMat, rimMat, metalMat, accentMat);
  const rlFender = new THREE.Mesh(rearFenderGeo, fenderMat);
  rlFender.position.set(0, 0.07, 0);
  rlFender.castShadow = true;
  rlFender.receiveShadow = true;
  addTubeBetween(rearLeftSusp, new THREE.Vector3(0.34, 0.04, 0.05), new THREE.Vector3(0.28, REAR_WHEEL_R + 0.2, 0.2), 0.026, cageMat, 12);
  addTubeBetween(rearLeftSusp, new THREE.Vector3(0.34, 0.04, -0.05), new THREE.Vector3(0.28, REAR_WHEEL_R + 0.2, -0.2), 0.026, cageMat, 12);
  rearLeftSusp.add(rlWheel, rlFender);
  root.add(rearLeftSusp);

  const rearRightSusp = new THREE.Group();
  rearRightSusp.position.set(rearTrackX, REAR_WHEEL_R, rearZ);
  const rrWheel = createWheelMesh(REAR_WHEEL_R, 0.64, tireMat, rimMat, metalMat, accentMat);
  const rrFender = new THREE.Mesh(rearFenderGeo, fenderMat);
  rrFender.position.set(0, 0.07, 0);
  rrFender.castShadow = true;
  rrFender.receiveShadow = true;
  addTubeBetween(rearRightSusp, new THREE.Vector3(-0.34, 0.04, 0.05), new THREE.Vector3(-0.28, REAR_WHEEL_R + 0.2, 0.2), 0.026, cageMat, 12);
  addTubeBetween(rearRightSusp, new THREE.Vector3(-0.34, 0.04, -0.05), new THREE.Vector3(-0.28, REAR_WHEEL_R + 0.2, -0.2), 0.026, cageMat, 12);
  rearRightSusp.add(rrWheel, rrFender);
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
    brakeLights.emissiveIntensity = enabled ? 1.5 : 0.75;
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
    glassMat.opacity = active ? 0.0 : 0.86;
    for (let i = 0; i < centerSightBars.length; i++) {
      centerSightBars[i].visible = !active;
    }
  };

  let frontSpinAngle = 0;
  let rearSpinAngle = 0;
  // 2nd-order damped spring-pendulum state for flexible whip antenna & waving flag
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
    // During burnout, rear drive wheels spin furiously even when the vehicle is held stationary
    const rearLinearSpeed = burnoutActive ? Math.max(speed, 44) : speed;
    rearSpinAngle -= (rearLinearSpeed * dt) / REAR_WHEEL_R;
    if (wheels.length >= 4) {
      wheels[0].rotation.x = frontSpinAngle;
      wheels[1].rotation.x = frontSpinAngle;
      wheels[2].rotation.x = rearSpinAngle;
      wheels[3].rotation.x = rearSpinAngle;
    } else {
      for (let i = 0; i < wheels.length; i++) {
        wheels[i].rotation.x = frontSpinAngle;
      }
    }

    frontLeftSteer.rotation.y = steerAngle;
    frontRightSteer.rotation.y = steerAngle;

    // Physical suspension droop & vertical tire stretch:
    // When airborne (groundClearance > 0), suspension arms extend down by up to 20cm and tires stretch elongated.
    // As the vehicle touches down, suspension compresses smoothly and tires return to normal shape.
    const maxDroop = 0.20;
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

    // Cockpit steering wheel, analog needles & shift lights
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
      const boostTarget = isBoosting ? -2.0 + Math.sin(time * 36) * 0.12 : THREE.MathUtils.lerp(2.0, -0.35, Math.min(1, Math.max(speed / 48, stuntRev * 0.85)));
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

    // Flexible whip antenna physics:
    // Turning LEFT => steerAngle > 0, latAccel < 0 => inertia bends pole RIGHT (+X => negative rotation.z)
    const latInertia =
      latAccel !== undefined
        ? -latAccel * 0.022 + steerAngle * 0.28
        : steerAngle * 1.45 - roll * 1.2;
    const roadRippleX = Math.sin(time * (11 + speed * 0.18)) * Math.min(0.08, speed * 0.0018);
    const targetBendX = THREE.MathUtils.clamp(latInertia + roadRippleX, -1.05, 1.05);

    // Forward speed bends pole backward (+Z => positive rotation.x); braking rebounds forward
    const landKick = prevGroundClearance > 0.35 && groundClearance <= 0.08 ? 0.28 : 0;
    prevGroundClearance = groundClearance;
    const windDrag =
      speed * 0.02 + (isBoosting ? 0.38 : 0) - (isBraking ? 0.52 : 0) - pitch * 1.35 + landKick;
    const targetBendZ = THREE.MathUtils.clamp(windDrag, -0.32, 1.02);

    // Slightly underdamped spring gives lively whip snap & natural oscillation on straightening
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

    // Keep flag trailing horizontally behind the buggy even when the whip bends sharply
    flagAnchor.rotation.x = -poleBendZ * 0.72;
    flagAnchor.rotation.z = poleBendX * 0.28;

    // Traveling cloth-wave simulation across subdivided flag vertices
    flagPhase += safeDt * (7.2 + speed * 0.34 + (isBoosting ? 12.5 : 0));
    const speedFactor = Math.min(1, speed / 34);
    const waveAmpBase = 0.055 + speedFactor * 0.24 + (isBoosting ? 0.14 : 0);
    const gravitySag = THREE.MathUtils.clamp(1 - speed / 22, 0, 1) * 0.38;
    const whipTrailX = poleBendX * 0.26 - poleVelX * 0.055;

    for (let i = 0; i < flagVertCount; i++) {
      const u = flagU[i];
      if (u <= 0.001) continue; // pinned hoist edge stays locked flush onto the pole tip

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
      // Preserve apparent fabric length on deep bends
      const foldZ = flagRestZ[i] - Math.abs(waveX) * 0.16 * u;

      flagPos.setX(i, waveX);
      flagPos.setY(i, flagRestY[i] + verticalRipple + sagY);
      flagPos.setZ(i, foldZ);
    }
    flagPos.needsUpdate = true;
    flagGeo.computeVertexNormals();

    brakeLights.emissiveIntensity = isBraking ? 5.6 : 1.5;

    // Deep dark contact shadow right under chassis/wheels blending cleanly into 4x darker CSM shadow
    const heightFactor = THREE.MathUtils.clamp(1 - groundClearance / 14, 0.14, 1);
    (shadowPlane.material as THREE.MeshBasicMaterial).opacity = 0.82 * heightFactor;
    shadowPlane.scale.setScalar(1 + Math.min(0.65, groundClearance * 0.06));
    shadowPlane.position.y = -groundClearance + 0.05;

    // Nitro jets (cyan/gold) OR fiery orange exhaust backfire pops (burnout / engine rev)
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
        f.scale.set(0.95 + Math.random() * 0.22, 0.95 + Math.random() * 0.22, flicker * 1.45);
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
    setLivery,
    updateBodyColor,
    setCockpitView,
    setBloomEnabled,
    updateVisuals,
    dispose,
  };
}
