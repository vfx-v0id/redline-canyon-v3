import * as THREE from 'three';

export const TITLE_CUTSCENE_DURATION = 10.65;
export const TITLE_RAMP_L_X = -5.6;
export const TITLE_RAMP_R_X = 4.4;
export const TITLE_HERO_OFFSET_X = 14.2;
export const TITLE_HERO_Z = 27.0;
export const TITLE_HERO_YAW = 0.42;

export interface TitleRampAssets {
  wedgeGeo: THREE.BufferGeometry;
  deckGeo: THREE.PlaneGeometry;
  slatGeo: THREE.BoxGeometry;
  railGeo: THREE.BoxGeometry;
  poleGeo: THREE.CylinderGeometry;
  flagGeo: THREE.BoxGeometry;
  baseGeo: THREE.CylinderGeometry;
  deckMat: THREE.MeshStandardMaterial;
  sideMat: THREE.MeshStandardMaterial;
  slatMat: THREE.MeshStandardMaterial;
  railMat: THREE.MeshStandardMaterial;
  poleMat: THREE.MeshStandardMaterial;
  flagMat: THREE.MeshStandardMaterial;
}

export interface TitleJumperState {
  offsetX: number;
  z: number;
  yOffset: number;
  yaw: number;
  pitch: number; // local +X tilts nose UP
  roll: number;
  speed: number;
  isBoosting: boolean;
  isAirborne: boolean;
  groundClearance: number;
  bounce: number; // suspension compression / bounce
  emitDust: boolean;
}

export interface TitleCutsceneFrame {
  jumperL: TitleJumperState;
  jumperR: TitleJumperState;
  heroOffsetX: number;
  heroZ: number;
  heroYaw: number;
  camOffsetX: number;
  camOffsetY: number;
  camZ: number;
  lookOffsetX: number;
  lookOffsetY: number;
  lookZ: number;
  camFov: number;
  camRoll: number;
  shake: number;
  dofStrength: number; // cutscene-only shallow depth-of-field (0 in-game)
  isHeroShot: boolean; // true when camera/look coordinates are relative to the parked hero vehicle
  loopFade: number; // 0 = clear, 1 = black dip between replays
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function heroLocalToOffset(lx: number, ly: number, lz: number): { x: number; y: number; z: number } {
  const c = Math.cos(TITLE_HERO_YAW);
  const s = Math.sin(TITLE_HERO_YAW);
  return {
    x: lx * c + lz * s,
    y: ly,
    z: -lx * s + lz * c,
  };
}

export function buildTitleRampGroup(a: TitleRampAssets): THREE.Group {
  const group = new THREE.Group();
  const wedge = new THREE.Mesh(a.wedgeGeo, [a.sideMat, a.deckMat]);
  wedge.castShadow = false;
  wedge.receiveShadow = true;
  group.add(wedge);

  const rampPitch = Math.atan2(2.35, 7.4);
  const deck = new THREE.Mesh(a.deckGeo, a.deckMat);
  deck.position.set(0, 1.21, 0);
  deck.receiveShadow = true;
  group.add(deck);

  for (let s = 0; s < 5; s++) {
    const t = (s + 0.5) / 5;
    const sz = lerp(3.2, -3.2, t);
    const sy = lerp(0.18, 2.22, t);
    const slat = new THREE.Mesh(a.slatGeo, a.slatMat);
    slat.position.set(0, sy, sz);
    slat.rotation.x = rampPitch;
    group.add(slat);
  }

  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(a.railGeo, a.railMat);
    rail.position.set(side * 2.46, 1.32, 0);
    rail.rotation.x = rampPitch;
    group.add(rail);
  }

  for (const side of [-1, 1]) {
    const base = new THREE.Mesh(a.baseGeo, a.poleMat);
    base.position.set(side * 2.6, 0.1, 3.4);
    const pole = new THREE.Mesh(a.poleGeo, a.poleMat);
    pole.position.set(side * 2.6, 1.55, 3.4);
    const flag = new THREE.Mesh(a.flagGeo, a.flagMat);
    flag.position.set(side * 2.98, 2.75, 3.4);
    group.add(base, pole, flag);
  }

  // Face ramp mouth toward -Z so buggies coming from -Z climb toward +Z (toward camera)
  group.rotation.y = Math.PI;
  return group;
}

function evalJumper(
  t: number,
  laneX: number,
  launchTime: number,
  landTime: number,
  lateralDrift: number,
  phaseBias: number
): TitleJumperState {
  const rampLipZ = -20.3;
  const rampBaseZ = -27.7;
  const rampHeight = 2.35;

  if (t < launchTime) {
    const u = clamp01(t / launchTime);
    const z = lerp(-86, rampLipZ, u);
    let yOffset = 0;
    let pitch = 0.015;
    if (z > rampBaseZ) {
      const rt = clamp01((z - rampBaseZ) / (rampLipZ - rampBaseZ));
      yOffset = rt * rampHeight;
      pitch = Math.atan2(rampHeight, rampLipZ - rampBaseZ);
    }
    return {
      offsetX: laneX,
      z,
      yOffset,
      yaw: Math.PI + Math.sin(t * 2.2 + phaseBias) * 0.025,
      pitch,
      roll: Math.sin(t * 3.1 + phaseBias) * 0.03,
      speed: 38,
      isBoosting: u > 0.45,
      isAirborne: false,
      groundClearance: 0,
      bounce: 0,
      emitDust: true,
    };
  }

  if (t < landTime) {
    const rawU = clamp01((t - launchTime) / (landTime - launchTime));
    // Subtle slow-motion hang near the apex so the two buggies soar majestically overhead
    const u = rawU - Math.sin(rawU * Math.PI * 2) * 0.085;
    const z = lerp(rampLipZ, 30.0, u);
    const arcY = 4 * u * (1 - u) * 8.6 + lerp(rampHeight, 0, u);

    // Natural trophy-truck flight attitude:
    // Launches off ramp (+0.26), levels off at peak apex (0.0), dips gently into descent glide (-0.08),
    // then smoothly flares up (+0.05 rad) as it nears the ground so rear wheels touch down first!
    let pitch: number;
    if (u < 0.45) {
      pitch = lerp(0.26, 0.0, smoothstep(0, 1, u / 0.45));
    } else if (u < 0.76) {
      pitch = lerp(0.0, -0.08, smoothstep(0, 1, (u - 0.45) / (0.76 - 0.45)));
    } else {
      pitch = lerp(-0.08, 0.05, smoothstep(0, 1, (u - 0.76) / (1.0 - 0.76)));
    }

    const xDrift = Math.sin(u * Math.PI) * lateralDrift;
    return {
      offsetX: laneX + xDrift,
      z,
      yOffset: Math.max(0, arcY),
      yaw: Math.PI + Math.sign(lateralDrift) * -0.14 * Math.sin(u * Math.PI),
      pitch,
      roll: Math.sign(laneX) * Math.sin(u * Math.PI) * 0.16,
      speed: 44,
      isBoosting: rawU > 0.12 && rawU < 0.88,
      isAirborne: true,
      groundClearance: Math.max(0, arcY),
      bounce: 0,
      emitDust: false,
    };
  }

  // Opposite-side landing: realistic rear-wheel-first touchdown, front suspension compression & trophy-truck damping
  const postT = t - landTime;
  const z = 30.0 + postT * 36.0;

  // Rear wheels contact at postT=0 with pitch=+0.05.
  // Front wheels meet the ground at postT~0.07s, compressing front springs (pitch dips slightly to -0.025),
  // then settle smoothly to level (0.0).
  const settle = Math.exp(-postT * 6.0);
  const pitch = (Math.sin(postT * Math.PI * 3.2 - Math.PI * 0.12) * -0.05 + 0.05 * Math.exp(-postT * 14.0)) * settle;

  // Chassis sinks into suspension springs (negative bounce), absorbing the impact, then rebounds
  const impactCompression = Math.sin(postT * Math.PI * 2.8) * Math.exp(-postT * 5.5);
  const bounce = -impactCompression * 0.22;
  const yOffset = Math.max(0, impactCompression * 0.08);

  return {
    offsetX: laneX + Math.sin(clamp01(postT * 0.4) * Math.PI) * lateralDrift * 0.35,
    z,
    yOffset,
    yaw: Math.PI + Math.sin(postT * 1.8 + phaseBias) * 0.03,
    pitch,
    roll: Math.sin(postT * 4.5 + phaseBias) * 0.04 * settle,
    speed: 38,
    isBoosting: postT < 0.85,
    isAirborne: false,
    groundClearance: 0,
    bounce,
    emitDust: postT < 2.4,
  };
}

export function evaluateTitleCutscene(tRaw: number): TitleCutsceneFrame {
  const t = ((tRaw % TITLE_CUTSCENE_DURATION) + TITLE_CUTSCENE_DURATION) % TITLE_CUTSCENE_DURATION;

  // Both jumpers stay in the central lanes (-5.6 and +4.4), 12m clear of the parked hero car (+16.4)
  const jumperL = evalJumper(t, TITLE_RAMP_L_X, 1.72, 4.35, 1.1, 0.0);
  const jumperR = evalJumper(t, TITLE_RAMP_R_X, 1.84, 4.55, -1.1, 1.7);

  let camOffsetX = 0;
  let camOffsetY = 1.6;
  let camZ = 6.2;
  let lookOffsetX = -0.6;
  let lookOffsetY = 2.1;
  let lookZ = -24.0;
  let camFov = 60;
  let camRoll = 0;
  let shake = 0;
  let dofStrength = 0.25;
  let isHeroShot = false;

  if (t < 1.75) {
    // Beat 1: Low road-center shot staring downrange at the twin ramps
    const u = smoothstep(0, 1.75, t);
    camOffsetX = lerp(-0.6, -0.8, u);
    camOffsetY = lerp(1.55, 1.72, u);
    camZ = lerp(6.8, 5.4, u);
    lookOffsetX = -0.6;
    lookOffsetY = lerp(2.2, 2.8, u);
    lookZ = lerp(-28.0, -20.5, u);
    camFov = lerp(60, 62, u);
    shake = 0.08 + u * 0.08;
    dofStrength = 0.26;
  } else if (t < 4.45) {
    // Beat 2: Sweeping 180-degree upward speedometer arc tracking both soaring buggies overhead
    const u = clamp01((t - 1.75) / (4.45 - 1.75));
    const arc = smoothstep(0, 1, u);
    const theta = arc * Math.PI;
    const midY = (jumperL.yOffset + jumperR.yOffset) * 0.5;
    const midZ = (jumperL.z + jumperR.z) * 0.5;

    camOffsetX = -0.8 - Math.sin(theta) * 6.4 - arc * 1.4;
    camOffsetY = 1.72 + Math.sin(theta) * 7.6 + arc * 0.95;
    camZ = 5.4 + arc * 7.2 - Math.sin(theta) * 5.2;

    lookOffsetX = lerp(-0.6, -0.4, arc);
    lookOffsetY = Math.max(1.8, midY + 1.15);
    lookZ = lerp(-18.0, 29.0, arc) * 0.55 + midZ * 0.45;

    camFov = 62 + Math.sin(theta) * 11;
    camRoll = -Math.sin(theta) * 0.14;
    shake = 0.16 + Math.sin(theta) * 0.18;
    dofStrength = 0.48;
  } else if (t < 5.85) {
    // Beat 3: Opposite-side (+Z) landing punch as both buggies roar down the center road
    const u = smoothstep(4.45, 5.85, t);
    const landImpact1 = Math.exp(-Math.pow((t - 4.42) * 5.5, 2));
    const landImpact2 = Math.exp(-Math.pow((t - 4.6) * 5.5, 2));
    shake = 0.1 + (landImpact1 + landImpact2) * 0.48;

    camOffsetX = lerp(-2.2, 2.2, u);
    camOffsetY = lerp(2.67, 2.15, u);
    camZ = lerp(12.6, 15.6, u);
    lookOffsetX = lerp(-0.4, 3.8, u);
    lookOffsetY = lerp(2.1, 1.5, u);
    lookZ = lerp(31.0, 32.0, u);
    camFov = lerp(62, 58, u);
    camRoll = lerp(0, -0.02, u);
    dofStrength = 0.36;
  } else if (t < 7.45) {
    // Close-Up Shot 1: Low macro slider outside the front-left tire, rim & wishbone suspension
    const u = smoothstep(5.85, 7.45, t);
    const cam = heroLocalToOffset(lerp(-4.35, -3.95, u), lerp(0.92, 0.8, u), lerp(-3.05, -0.85, u));
    const look = heroLocalToOffset(-1.18, 0.56, lerp(-1.55, -1.38, u));
    camOffsetX = cam.x;
    camOffsetY = cam.y;
    camZ = cam.z;
    lookOffsetX = look.x;
    lookOffsetY = look.y;
    lookZ = look.z;
    camFov = 42;
    camRoll = 0.02;
    shake = 0.1;
    dofStrength = 0.78;
    isHeroShot = true;
  } else if (t < 9.05) {
    // Close-Up Shot 2: Clean exterior glide framing the hood, glowing headlights, and side mirror
    const u = smoothstep(7.45, 9.05, t);
    const cam = heroLocalToOffset(lerp(-3.35, -4.15, u), lerp(1.9, 1.56, u), lerp(-4.75, -1.15, u));
    const look = heroLocalToOffset(lerp(-0.15, -0.85, u), lerp(1.04, 1.18, u), lerp(-1.85, -0.7, u));
    camOffsetX = cam.x;
    camOffsetY = cam.y;
    camZ = cam.z;
    lookOffsetX = look.x;
    lookOffsetY = look.y;
    lookZ = look.z;
    camFov = 44;
    camRoll = -0.025;
    shake = 0.09;
    dofStrength = 0.75;
    isHeroShot = true;
  } else {
    // Close-Up Shot 3: Rear wing, fluttering flag & tail profile reveal against the golden sky
    const u = smoothstep(9.05, TITLE_CUTSCENE_DURATION, t);
    const cam = heroLocalToOffset(lerp(-4.65, -6.15, u), lerp(2.72, 2.42, u), lerp(3.45, 5.2, u));
    const look = heroLocalToOffset(lerp(-0.15, 0.0, u), lerp(2.18, 1.88, u), lerp(1.45, 0.5, u));
    camOffsetX = cam.x;
    camOffsetY = cam.y;
    camZ = cam.z;
    lookOffsetX = look.x;
    lookOffsetY = look.y;
    lookZ = look.z;
    camFov = lerp(46, 52, u);
    camRoll = lerp(0.02, 0, u);
    shake = 0.08;
    dofStrength = 0.65;
    isHeroShot = true;
  }

  // Soft black fade dip cleanly bridging loop seam
  const fadeOut = smoothstep(TITLE_CUTSCENE_DURATION - 0.45, TITLE_CUTSCENE_DURATION, t);
  const fadeIn = 1.0 - smoothstep(0.0, 0.38, t);
  const loopFade = Math.max(fadeOut, fadeIn);

  return {
    jumperL,
    jumperR,
    heroOffsetX: TITLE_HERO_OFFSET_X,
    heroZ: TITLE_HERO_Z,
    heroYaw: TITLE_HERO_YAW,
    camOffsetX,
    camOffsetY,
    camZ,
    lookOffsetX,
    lookOffsetY,
    lookZ,
    camFov,
    camRoll,
    shake,
    dofStrength,
    isHeroShot,
    loopFade,
  };
}
