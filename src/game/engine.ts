import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { AssetRegistry } from '../assets/AssetRegistry';
import { CanyonAudio, type RivalAudioSample } from './audio';
import {
  normalizeAudioVehicleType,
  resolveAudioZone,
  type AudioVehicleType,
  type AudioZone,
  type GuardrailMaterial,
} from './audioProfile';
import { batchStaticMeshes } from './batcher';
import { createBuggyRig, type BuggyRig } from './buggy';
import {
  CINEMA_FRAME_INTERVAL_MS,
  CINEMA_PACER_TOLERANCE_MS,
  blendCinemaGrade,
  createCinemaPacerState,
  getCinemaPreset,
  isMountainCinemaPreset,
  resetCinemaPacer,
  resolveCinemaPresetIdForMode,
  stepCinemaPacer,
} from './cinema';
import { normalizeHexColor } from './color';
import { createHighCoupeRig } from './coupeHigh';
import { createDesertBikeRig } from './desertBike';
import { createExpeditionVanRig } from './expeditionVan';
import { createTrophyTruckRig } from './trophyTruck';
import {
  classifyExhaustStunt,
  createBackfireState,
  resetBackfireState,
  stepBackfire,
  type ExhaustStuntMode,
} from './exhaustEffects';
import {
  createFpsTrackerState,
  recordRenderedFrameMetrics,
  resetFpsTrackerState,
  stepFpsReportWindow,
  type FpsStatsSnapshot,
} from './fpsMetrics';
import {
  buildRendererFallbackOrder,
  detectGpuInfoFromContext,
  isSoftwareGpuName,
  type GpuInfo,
} from './gpu';
import {
  HybridRtPass,
  StormDustMotes,
  computeSunScreenProjection,
  type SunScreenProjectionResult,
} from './hybridRt';
import {
  MOBILE_60FPS_DRS_DOWN_FPS,
  MOBILE_60FPS_DRS_MAX,
  MOBILE_60FPS_DRS_MIN,
  MOBILE_60FPS_DRS_STEP,
  MOBILE_60FPS_DRS_UP_FPS,
  buildGraphicsPresetPatch,
  classifyMobileTier,
  detectBrowserPlatform,
  probeMobileGpuRendererSync,
  readMobileHardwareSpecs,
  resolveEffectiveMobileTier,
  resolveRenderProfile,
  tryLockLandscapeOrientation,
  type DesktopEffectsSnapshot,
  type GraphicsPresetId,
  type MobileTier,
  type PlatformInfo,
  type RenderProfile,
} from './platform';
import {
  computeBarrelRollAngle,
  computeBarrelRollFlightDuration,
  computeRollPivotOffset,
  evaluateRampInteraction,
} from './rampPhysics';
import { createNametagSprite, type PlayerSyncData } from './multiplayer';
import {
  CANYON_SUN_DIR,
  CANYON_SUN_OFFSET,
  MAX_WATER_WAKES,
  STORM_SKY_GLSL,
  applyFresnelRim,
  applySubsurfaceScattering,
  atmosphereUniforms,
  createVolumetricSmokeMaterial,
  registerAtmosphereAndShadows,
  waterUniforms,
} from './sss';
import {
  TITLE_CUTSCENE_DURATION,
  TITLE_RAMP_L_X,
  TITLE_RAMP_R_X,
  buildTitleRampGroup,
  evaluateTitleCutscene,
} from './titleCutscene';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import {
  CUSTOM_LIVERY_ID,
  PLAYER_LIVERIES,
  resolvePlayerLivery,
  type BuggyLivery,
  type BuggyModelTier,
  type CameraMode,
  type GameMode,
  type GamePhase,
  type GameSettings,
  type HudCallout,
  type HudSnapshot,
  type RunSummary,
  type VehicleType,
} from './types';
import {
  FreeRoamWorld,
  freeRoamDriveHeight,
  freeRoamGroundHeight,
  freeRoamBiomeAt,
  isInsideOasisPool,
  isOnStoneBridge,
  oasisPoolDepthAt,
  oasisPoolSignedDist,
  resolveFreeRoamCollisions,
  OASIS_POOL,
} from './freeRoamWorld';
import {
  MountainPassWorld,
  MOUNTAIN_PASS_LANE_OFFSET,
  MOUNTAIN_PASS_LAKE_Y,
  MOUNTAIN_PASS_ROAD_HALF_WIDTH,
  MOUNTAIN_PASS_GUARDRAIL_OFFSET,
  MOUNTAIN_PASS_TUNNEL_HEIGHT,
  mountainPassCenterX,
  mountainPassCrossSection,
  mountainPassGroundHeight,
  mountainPassSlopeX,
  mountainPassTunnelAt,
  mountainPassTunnelCeilingAt,
  mountainPassWaterYAt,
  resolveMountainPassCollisions,
} from './mountainPassWorld';
import {
  CanyonWorld,
  ROAD_HALF_WIDTH,
  groundHeightAt,
  oasisBlendAt,
  roadHeightAt,
  trackCenterX,
  trackSlopeX,
  volcanicBlendAt,
  waterBasinAt,
} from './world';

const RIVAL_LIVERIES: BuggyLivery[] = [
  { id: 'r1', name: 'Rustjaw', body: '#8f341b', accent: '#f59e0b', cage: '#1c1917', shock: '#ef4444', number: '04' },
  { id: 'r2', name: 'Tarhound', body: '#1f2328', accent: '#dc2626', cage: '#0c0a09', shock: '#f97316', number: '13' },
  { id: 'r3', name: 'Warbone', body: '#d6cbb8', accent: '#7f1d1d', cage: '#292524', shock: '#facc15', number: '27' },
  { id: 'r4', name: 'Bloodiron', body: '#991b1b', accent: '#e7e5e4', cage: '#18181b', shock: '#fbbf24', number: '38' },
  { id: 'r5', name: 'Dunevolt', body: '#b45309', accent: '#fef08a', cage: '#1c1917', shock: '#38bdf8', number: '49' },
  { id: 'r6', name: 'Hazard', body: '#ca8a04', accent: '#18181b', cage: '#1c1917', shock: '#dc2626', number: '55' },
  { id: 'r7', name: 'Gritsteel', body: '#475569', accent: '#fb923c', cage: '#0f172a', shock: '#facc15', number: '66' },
  { id: 'r8', name: 'Petrol', body: '#155e75', accent: '#f97316', cage: '#0c0a09', shock: '#eab308', number: '72' },
  { id: 'r9', name: 'Ashviper', body: '#4d5239', accent: '#f8fafc', cage: '#1c1917', shock: '#ef4444', number: '84' },
  { id: 'r10', name: 'Scorch', body: '#7c2d12', accent: '#fbbf24', cage: '#18181b', shock: '#f97316', number: '99' },
];

const RIVAL_VEHICLE_POOL: VehicleType[] = [
  'trophy-truck',
  'trophy-truck',
  'trophy-truck',
  'desert-bike',
  'desert-bike',
  'desert-bike',
  'expedition-van',
  'expedition-van',
  'buggy',
  'buggy',
];

function getVehicleDimensions(vehicleType: VehicleType): { halfWidth: number; halfLength: number } {
  switch (vehicleType) {
    case 'trophy-truck':
      return { halfWidth: 1.28, halfLength: 2.45 };
    case 'expedition-van':
      return { halfWidth: 1.22, halfLength: 2.65 };
    case 'desert-bike':
      return { halfWidth: 0.54, halfLength: 1.35 };
    default:
      return { halfWidth: 1.15, halfLength: 2.3 };
  }
}

function getVehicleBarrelRollPivotY(vehicleType: VehicleType, modelTier: BuggyModelTier = 'low'): number {
  if (modelTier === 'high') return 0.94;
  switch (vehicleType) {
    case 'expedition-van':
      return 1.18;
    case 'trophy-truck':
      return 1.06;
    case 'desert-bike':
      return 0.78;
    default:
      return 0.94;
  }
}

function shuffleArray<T>(items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

const AI_BIKER_LIVERIES: BuggyLivery[] = [
  { id: 'b1', name: 'Alpine Ridge', body: '#3f5a45', accent: '#f97316', cage: '#1e2421', shock: '#eab308', number: '12' },
  { id: 'b2', name: 'Glacier Slate', body: '#475569', accent: '#38bdf8', cage: '#0f172a', shock: '#f8fafc', number: '24' },
  { id: 'b3', name: 'Canyon Ochre', body: '#b45309', accent: '#fef3c7', cage: '#1c1917', shock: '#ea580c', number: '37' },
  { id: 'b4', name: 'Burgundy Tour', body: '#7f1d1d', accent: '#e2e8f0', cage: '#18181b', shock: '#f59e0b', number: '48' },
  { id: 'b5', name: 'Nordic Navy', body: '#1e3a5f', accent: '#fbbf24', cage: '#0f172a', shock: '#38bdf8', number: '63' },
  { id: 'b6', name: 'Trail Sand', body: '#8a795d', accent: '#14532d', cage: '#292524', shock: '#f97316', number: '77' },
];

interface MountainPassAiBiker {
  rig: BuggyRig;
  z: number;
  laneOffset: number;
  direction: 1 | -1; // -1 = uphill (-Z, same lane), +1 = downhill (+Z, oncoming lane)
  speed: number;
  yaw: number;
  pitch: number;
  steerAngle: number;
  latAccel: number;
  bobPhase: number;
  passedBySoundPlayed: boolean;
  bumpCooldown: number;
}

const STORAGE_BEST_DIST = 'redline_canyon_best_dist_v1';
const STORAGE_BEST_SCORE = 'redline_canyon_best_score_v1';

interface BoulderEntity {
  group: THREE.Group;
  z: number;
  offsetX: number;
  radius: number;
  active: boolean;
  nearMissed: boolean;
}

interface RampEntity {
  group: THREE.Group;
  z: number;
  offsetX: number;
  halfW: number;
  halfLen: number;
  height: number;
  active: boolean;
}

interface BoostPadEntity {
  mesh: THREE.Mesh;
  z: number;
  offsetX: number;
  halfW: number;
  halfLen: number;
  active: boolean;
  triggered: boolean;
}

interface PickupEntity {
  group: THREE.Group;
  kind: 'nitro' | 'heart';
  z: number;
  offsetX: number;
  yOffset: number;
  active: boolean;
  spinPhase: number;
}

interface LateralChassisState {
  offsetX: number;
  velX: number;
  steerRack: number;
  steerAngle: number;
  headingOffset: number;
  yawRate: number;
  slipAngle: number;
  smoothedLatAccel: number;
  roll: number;
  rollVel: number;
}

interface RivalEntity extends LateralChassisState {
  rig: BuggyRig;
  vehicleType: VehicleType;
  halfWidth: number;
  halfLength: number;
  z: number;
  targetOffsetX: number;
  laneTimer: number;
  baseSpeed: number;
  speed: number;
  role: 'weaver' | 'cruiser' | 'charger';
  aggroCooldown: number;
  overtaken: boolean;
  nearMissed: boolean;
  bouncePhase: number;
  y: number;
  velY: number;
  isAirborne: boolean;
  pitch: number;
  boostTimer: number;
  speedBoost: number;
  seekTimer: number;
  likesJumps: boolean;
  barrelRollActive: boolean;
  barrelRollDir: -1 | 0 | 1;
  barrelRollAngle: number;
  barrelRollStartAngle: number;
  barrelRollProgress: number;
  barrelRollDuration: number;
  rampEdgeTilt: number;
  rampEdgeTiltDir: -1 | 0 | 1;
}

interface RemotePlayerEntry {
  id: string;
  username: string;
  modelTier: BuggyModelTier;
  vehicleType: VehicleType;
  liveryId: string;
  customColor?: string;
  rig: BuggyRig;
  nametag: THREE.Sprite;
  current: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    roll: number;
    speed: number;
    steerAngle: number;
    bounce: number;
    groundClearance: number;
  };
  target: PlayerSyncData;
  lastPacketTime: number;
}

interface DustParticle {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  seed: number;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  startScale: number;
  endScale: number;
  baseOpacity: number;
  isSplash: boolean;
}

const EdgeMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    uIntensity: { value: 0.0 },
    uVelocity: { value: new THREE.Vector2(0.0, 0.0) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uIntensity;
    uniform vec2 uVelocity;
    varying vec2 vUv;
    void main() {
      vec2 dir = vUv - vec2(0.5);
      float rad = length(dir);
      // Keep the focal center crisp while stretching smoothly toward the edges & dash velocity
      float edgeMask = smoothstep(0.18, 0.85, rad * 1.35 + abs(dir.x) * 0.55);
      vec2 blurVec = (dir * 0.048 + uVelocity * 0.022) * (uIntensity * edgeMask);
      if (dot(blurVec, blurVec) < 1e-7) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }

      // Lightweight 6-sample screen-space velocity/radial blur (single render pass, 6 taps total)
      vec3 c0 = texture2D(tDiffuse, vUv).rgb;
      vec3 c1 = texture2D(tDiffuse, clamp(vUv - blurVec * 0.20, 0.001, 0.999)).rgb;
      vec3 c2 = texture2D(tDiffuse, clamp(vUv - blurVec * 0.42, 0.001, 0.999)).rgb;
      vec3 c3 = texture2D(tDiffuse, clamp(vUv - blurVec * 0.65, 0.001, 0.999)).rgb;
      vec3 c4 = texture2D(tDiffuse, clamp(vUv - blurVec * 0.88, 0.001, 0.999)).rgb;
      vec3 c5 = texture2D(tDiffuse, clamp(vUv + blurVec * 0.16, 0.001, 0.999)).rgb;

      vec3 blurred = c0 * 0.26 + c1 * 0.22 + c2 * 0.18 + c3 * 0.14 + c4 * 0.09 + c5 * 0.11;
      // Subtle peripheral chromatic fringe reused from outer taps (zero extra texture fetches)
      float caMix = clamp(uIntensity * edgeMask * 0.22, 0.0, 0.22);
      blurred.r = mix(blurred.r, c4.r, caMix);
      blurred.b = mix(blurred.b, c5.b, caMix);
      gl_FragColor = vec4(blurred, 1.0);
    }
  `,
};

const CutsceneDoFShader = {
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 0.0 },
    uAspect: { value: 1.777 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uAspect;
    varying vec2 vUv;

    void main() {
      if (uStrength < 0.004) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }

      // Shallow cinema focus band across the center subject, softly defocusing foreground/sky/edges
      vec2 d = vUv - 0.5;
      float band = abs(d.y) * 1.18 + abs(d.x) * 0.62;
      float coc = smoothstep(0.18, 0.62, band) * uStrength;
      if (coc < 0.003) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }

      vec2 radius = vec2(coc * 0.011 / max(0.5, uAspect), coc * 0.011);
      vec3 acc = texture2D(tDiffuse, vUv).rgb * 0.16;
      acc += texture2D(tDiffuse, clamp(vUv + vec2(radius.x, 0.0), 0.001, 0.999)).rgb * 0.105;
      acc += texture2D(tDiffuse, clamp(vUv - vec2(radius.x, 0.0), 0.001, 0.999)).rgb * 0.105;
      acc += texture2D(tDiffuse, clamp(vUv + vec2(0.0, radius.y), 0.001, 0.999)).rgb * 0.105;
      acc += texture2D(tDiffuse, clamp(vUv - vec2(0.0, radius.y), 0.001, 0.999)).rgb * 0.105;
      acc += texture2D(tDiffuse, clamp(vUv + vec2(radius.x, radius.y) * 0.72, 0.001, 0.999)).rgb * 0.105;
      acc += texture2D(tDiffuse, clamp(vUv + vec2(-radius.x, radius.y) * 0.72, 0.001, 0.999)).rgb * 0.105;
      acc += texture2D(tDiffuse, clamp(vUv + vec2(radius.x, -radius.y) * 0.72, 0.001, 0.999)).rgb * 0.105;
      acc += texture2D(tDiffuse, clamp(vUv + vec2(-radius.x, -radius.y) * 0.72, 0.001, 0.999)).rgb * 0.105;
      gl_FragColor = vec4(acc, 1.0);
    }
  `,
};

const AcesFilmicShader = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1.08 / 0.6 },
    uContrast: { value: 1.12 },
    uSaturation: { value: 1.14 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uContrast;
    uniform float uSaturation;
    varying vec2 vUv;

    // ACES Input Matrix (sRGB/Rec.709 -> ACEScg)
    const mat3 ACES_INPUT = mat3(
      0.59719, 0.07600, 0.02840,
      0.35458, 0.90834, 0.13383,
      0.04823, 0.01566, 0.83777
    );
    // ACES Output Matrix (ACEScg -> sRGB/Rec.709)
    const mat3 ACES_OUTPUT = mat3(
       1.60475, -0.10208, -0.00327,
      -0.53108,  1.10813, -0.07276,
      -0.07367, -0.00605,  1.07602
    );

    vec3 rrtAndOdtFit(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 color = max(texel.rgb, vec3(0.0)) * uExposure;
      color = ACES_INPUT * color;
      color = rrtAndOdtFit(color);
      color = ACES_OUTPUT * color;
      color = clamp(color, 0.0, 1.0);
      const float pivot = 0.18;
      color = max(pivot * pow(max(color / pivot, vec3(0.0001)), vec3(uContrast)), vec3(0.0));
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(luma), color, uSaturation);
      gl_FragColor = vec4(clamp(color, 0.0, 1.0), texel.a);
    }
  `,
};

const CinemaGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.15 },
    uSaturation: { value: 1.25 },
    uVignette: { value: 1.25 },
    uHighlights: { value: new THREE.Vector3(1.08, 0.96, 0.82) },
    uMidtones: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
    uShadows: { value: new THREE.Vector3(0.9, 0.96, 1.06) },
    uProtectWarm: { value: 0.0 },
    uGodRayStrength: { value: 0.0 },
    uGodRayColor: { value: new THREE.Vector3(0.84, 0.94, 1.1) },
    uLightUv: { value: new THREE.Vector2(0.5, 0.5) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    uniform vec3 uHighlights;
    uniform vec3 uMidtones;
    uniform vec3 uShadows;
    uniform float uProtectWarm;
    uniform float uGodRayStrength;
    uniform vec3 uGodRayColor;
    uniform vec2 uLightUv;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = clamp(texel.rgb, 0.0, 1.0);

      // Protect glowing volcanic magma & fiery/nitro emissives under cool cobalt night grading
      float lumaPre = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float warmDominance = clamp((col.r - col.b) * 1.45, 0.0, 1.0);
      float brightEmissive = smoothstep(0.62, 0.98, max(col.r, max(col.g, col.b)));
      float warmMask = uProtectWarm * clamp(warmDominance * (0.45 + 0.55 * brightEmissive), 0.0, 0.92);

      // 3-way split-tone shadow, midtone & highlight grading
      float shadowT = 1.0 - smoothstep(0.0, 0.35, lumaPre);
      float highT = smoothstep(0.55, 1.0, lumaPre);
      float midT = 1.0 - shadowT - highT;
      vec3 gradeTint = uShadows * shadowT + uMidtones * midT + uHighlights * highT;
      gradeTint = mix(gradeTint, vec3(1.04, 0.99, 0.94), warmMask);
      col *= gradeTint;

      // Filmic contrast curve anchored around mid-gray
      col = clamp(0.45 + (col - 0.45) * uContrast, 0.0, 1.0);

      // Saturation adjustment
      float lumaPost = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lumaPost), col, uSaturation);

      // Additive cinematic god rays if enabled and hybrid RT pipeline is inactive
      if (uGodRayStrength > 0.01) {
        vec2 toLight = uLightUv - vUv;
        float distToLight = length(toLight);
        float radialEnvelope = 1.0 - smoothstep(0.12, 1.25, distToLight);
        float shaft = exp(-distToLight * 4.5) * 0.42 + (1.0 / (1.0 + distToLight * 8.0)) * 0.28;
        col += uGodRayColor * shaft * radialEnvelope * uGodRayStrength * 0.35;
      }

      // IMAX edge vignette
      vec2 d = vUv - vec2(0.5);
      float dist = length(d * vec2(1.08, 0.94));
      float vigStrength = max(0.0, uVignette - 1.0) * 1.18;
      float vig = clamp(1.0 - smoothstep(0.32, 0.88, dist) * vigStrength, 0.42, 1.0);
      col *= vig;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), texel.a);
    }
  `,
};

interface DebrisParticle {
  mesh: THREE.Mesh;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
}

// Reusable scratch vectors (zero per-frame GC allocations)
const _camTargetPos = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _cockpitEye = new THREE.Vector3();
const _cockpitLook = new THREE.Vector3();
const _skyPos = new THREE.Vector3();
const _orbitPos = new THREE.Vector3();
const _orbitPivot = new THREE.Vector3();
const _reflOrigin = new THREE.Vector3();
const _reflNormal = new THREE.Vector3(0, 1, 0);
const _reflView = new THREE.Vector3();
const _reflForward = new THREE.Vector3();
const _reflUp = new THREE.Vector3();
const _reflTarget = new THREE.Vector3();
const _reflRotMat = new THREE.Matrix4();
const _reflPlane = new THREE.Plane();
const _reflClipPlane = new THREE.Vector4();
const _reflQ = new THREE.Vector4();
const _reflBiasMat = new THREE.Matrix4().set(
  0.5, 0.0, 0.0, 0.5,
  0.0, 0.5, 0.0, 0.5,
  0.0, 0.0, 0.5, 0.5,
  0.0, 0.0, 0.0, 1.0
);

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return isSoftwareGpuName(gpu);
  } catch {
    return false;
  }
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onGameOver: (summary: RunSummary) => void;
  onTitleFade?: (opacity: number) => void;
  onFpsUpdate?: (stats: FpsStatsSnapshot) => void;
  onGpuInfoUpdate?: (info: GpuInfo) => void;
  onPlatformUpdate?: (info: {
    platform: PlatformInfo;
    autoTier: MobileTier;
    effectiveTier: MobileTier;
    profile: RenderProfile;
  }) => void;
}

export class CanyonGameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly platform: PlatformInfo;
  private autoMobileTier: MobileTier = 'high';
  private currentRenderProfile!: RenderProfile;
  private isSoftwareGl: boolean;
  private gpuInfo: GpuInfo | null = null;
  private isSwitchingGpu = false;
  private readonly audio = new CanyonAudio();

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private reflectionCamera = new THREE.PerspectiveCamera();
  private reflectionRT: THREE.WebGLRenderTarget | null = null;
  private composer: EffectComposer | null = null;
  private hybridRtPass: HybridRtPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private motionBlurPass: ShaderPass | null = null;
  private acesPass: ShaderPass | null = null;
  private cinemaPass: ShaderPass | null = null;
  private readonly cinemaPacer = createCinemaPacerState();
  private readonly sunProjResult: SunScreenProjectionResult = {
    uvX: 0.5,
    uvY: 0.5,
    visibility: 0,
    rayR: 1,
    rayG: 0.76,
    rayB: 0.42,
    volumetricR: 0.95,
    volumetricG: 0.66,
    volumetricB: 0.38,
    sunViewX: 0,
    sunViewY: 0.5,
    sunViewZ: -0.86,
  };
  private motionBlurStrength = 0;
  private readonly fpsTracker = createFpsTrackerState(performance.now());
  private dofPass: ShaderPass | null = null;
  private cutsceneDofStrength = 0;
  private csm: CSM | null = null;
  private lastCsmFov = 62;
  private skyMesh!: THREE.Mesh;
  private skyMat!: THREE.ShaderMaterial;
  private sunDiscMat!: THREE.MeshBasicMaterial;
  private sunHaloMat!: THREE.MeshBasicMaterial;
  private moonDiscMat!: THREE.MeshBasicMaterial;
  private moonHaloMat!: THREE.MeshBasicMaterial;
  private hemiLight: THREE.HemisphereLight | null = null;
  private fallbackSunLight: THREE.DirectionalLight | null = null;
  private headlightSpot: THREE.SpotLight | null = null;
  private headlightTarget: THREE.Object3D | null = null;
  private nitroLight: THREE.PointLight | null = null;
  private barrelLights: THREE.PointLight[] = [];
  private readonly barrelFirePositions: THREE.Vector3[] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  private farGround!: THREE.Mesh;
  private horizonGroup!: THREE.Group;
  private horizonMat!: THREE.MeshStandardMaterial;
  private horizonMatFar!: THREE.MeshStandardMaterial;
  private sunGroup!: THREE.Group;
  private textures!: ProceduralTextureSet;
  private world!: CanyonWorld;
  private playerRig!: BuggyRig;
  private titleStageGroup: THREE.Group | null = null;
  private titleCutsceneTime = 0;
  private titleLastLoopFade = -1;
  private titleLandSparkedL = false;
  private titleLandSparkedR = false;
  private titleDustAccumL = 0;
  private titleDustAccumR = 0;

  // Entity pools
  private rivals: RivalEntity[] = [];
  private remotePlayers = new Map<string, RemotePlayerEntry>();
  private boulders: BoulderEntity[] = [];
  private ramps: RampEntity[] = [];
  private boostPads: BoostPadEntity[] = [];
  private pickups: PickupEntity[] = [];
  private dustPool: DustParticle[] = [];
  private stormDustMotes: StormDustMotes | null = null;
  private debrisPool: DebrisParticle[] = [];
  private sparkPool: SparkParticle[] = [];
  private readonly entityFrustum = new THREE.Frustum();
  private readonly entityProjScreen = new THREE.Matrix4();
  private readonly entityCullSphere = new THREE.Sphere();

  // Shared geometries & materials for spawned objects
  private sharedBoulderGeo!: THREE.DodecahedronGeometry;
  private sharedBoulderMat!: THREE.MeshStandardMaterial;
  private sharedShadowGeo!: THREE.PlaneGeometry;
  private sharedShadowMat!: THREE.MeshBasicMaterial;
  private sharedRampGeo!: THREE.BufferGeometry;
  private sharedRampDeckGeo!: THREE.PlaneGeometry;
  private sharedRampSlatGeo!: THREE.BoxGeometry;
  private sharedRampRailGeo!: THREE.BoxGeometry;
  private sharedRampPoleGeo!: THREE.CylinderGeometry;
  private sharedRampFlagGeo!: THREE.BoxGeometry;
  private sharedRampBaseGeo!: THREE.CylinderGeometry;
  private sharedRampMat!: THREE.MeshStandardMaterial;
  private sharedRampSideMat!: THREE.MeshStandardMaterial;
  private sharedRampSlatMat!: THREE.MeshStandardMaterial;
  private sharedRampRailMat!: THREE.MeshStandardMaterial;
  private sharedRampPoleMat!: THREE.MeshStandardMaterial;
  private sharedRampFlagMat!: THREE.MeshStandardMaterial;
  private sharedBoostGeo!: THREE.PlaneGeometry;
  private sharedBoostMat!: THREE.MeshStandardMaterial;
  private sharedSmokeGeo!: THREE.PlaneGeometry;
  private sharedNitroBodyGeo!: THREE.CylinderGeometry;
  private sharedNitroBodyMat!: THREE.MeshStandardMaterial;
  private sharedNitroRingGeo!: THREE.TorusGeometry;
  private sharedNitroRingMat!: THREE.MeshBasicMaterial;
  private sharedHeartGeo!: THREE.ExtrudeGeometry;
  private sharedHeartMat!: THREE.MeshStandardMaterial;
  private sharedHeartRingGeo!: THREE.TorusGeometry;
  private sharedHeartRingMat!: THREE.MeshBasicMaterial;
  private sharedDebrisGeo!: THREE.BoxGeometry;
  private sharedDebrisMat!: THREE.MeshStandardMaterial;
  private sharedSparkGeo!: THREE.BoxGeometry;
  private sharedSparkMat!: THREE.MeshBasicMaterial;

  // Input state
  private keys = {
    left: false,
    right: false,
    up: false,
    down: false,
    boost: false,
    handbrake: false,
  };
  private touchSteer = 0; // -1, 0, +1
  private touchAccel = false;
  private touchBrake = false;
  private touchBoost = false;

  // Game settings & persistent high scores
  private settings: GameSettings;
  private bestDistance = 0;
  private bestScore = 0;

  // Runtime simulation state
  private phase: GamePhase = 'title';
  private currentMode: GameMode = 'normal';
  private freeRoamWorld: FreeRoamWorld | null = null;
  private mountainPassWorld: MountainPassWorld | null = null;
  private mpAiBikers: MountainPassAiBiker[] = [];
  private mpBikerSpawnTimer = 4.2;
  private mpBikerLiveryIdx = 0;
  private waterSplashTimer = 0;
  private simTime = 0;
  private elapsedRunTime = 0;
  private chunkSeedCounter = 10;
  private lastSpawnZ = -40;
  private hudEmitAccum = 0;
  // Rolling 30-frame FPS Dynamic Resolution Scaling (DRS) state for '60 FPS Mobile'
  private readonly drsFrameTimes = new Float32Array(30);
  private drsIndex = 0;
  private drsCount = 0;
  private drsScale = MOBILE_60FPS_DRS_MAX;
  private drsCooldown = 0;
  private desktopEffectsBackup: DesktopEffectsSnapshot | null = null;
  private rendererAntialias = true;
  private studioEnvTexture: THREE.Texture | null = null;
  private dustThrottleToggle = false;

  // Player physics state (heading-first rally bicycle model)
  private playerZ = 0;
  private playerOffsetX = 0; // Lateral offset from canyon centerline
  private playerWorldX = 0;
  private playerY = 0;
  private playerVelX = 0;
  private playerVelY = 0;
  private playerSpeed = 24;
  private topSpeed = 0;
  private steerRack = 0; // -1..1 progressive front wheel steering rack
  private headingOffset = 0; // Chassis heading angle vs canyon centerline (+ right, - left)
  private yawRate = 0; // Angular velocity of chassis heading (rad/s)
  private slipAngle = 0; // Difference between nose heading and actual travel direction
  private playerSteerAngle = 0;
  private playerYaw = 0;
  private playerPitch = 0;
  private playerRoll = 0;
  private rollVel = 0; // Second-order suspension roll velocity
  private pitchVel = 0; // Second-order suspension pitch velocity
  private freeVelX = 0; // World-space X momentum velocity (Mountain Pass inertia handling)
  private freeVelZ = 0; // World-space Z momentum velocity (Mountain Pass inertia handling)
  private freeYawRate = 0; // Angular yaw inertia rate (Mountain Pass)
  private smoothedLatAccel = 0; // Filtered lateral acceleration to eliminate body roll jitter
  private camRoll = 0; // Subtle banking roll for chase camera feel
  private headSwayX = 0; // Subtle driver helmet lateral G-force sway in cockpit view
  private headLookX = 0; // Look-into-apex offset in cockpit view
  private isAirborne = false;
  private currentAirTime = 0;
  private totalAirTime = 0;
  private barrelRollActive = false;
  private barrelRollDir: -1 | 0 | 1 = 0;
  private barrelRollAngle = 0;
  private barrelRollStartAngle = 0;
  private barrelRollProgress = 0;
  private barrelRollDuration = 0.9;
  private rampEdgeTilt = 0;
  private rampEdgeTiltDir: -1 | 0 | 1 = 0;

  // Gameplay stats
  private distance = 0;
  private score = 0;
  private nitro = 65;
  private isBoosting = false;
  private boostPadTimer = 0;
  private backfireState = createBackfireState();
  private exhaustStuntMode: ExhaustStuntMode = 'none';
  private backfireIntensity = 0;
  private revNormalized = 0;
  private integrity = 3;
  private readonly maxIntegrity = 3;
  private invulnTimer = 0;
  private combo = 1;
  private comboTimer = 0;
  private overtakes = 0;
  private shakeIntensity = 0;
  private scrapeSoundCooldown = 0;
  private prevBarrelRollAngle = 0;
  private vehicleScrapeHold = 0;
  private vehicleScrapeSpeed = 0;
  private guardrailScrapeHold = 0;
  private guardrailScrapeSpeed = 0;
  private guardrailScrapeMat: GuardrailMaterial = 'wood';
  private rivalPrevDistMap = new Map<string, number>();
  private prevPlayerInWater = false;
  private cutscenePrevDistL = -1;
  private cutscenePrevDistR = -1;
  private dustSpawnAccum = 0;
  private stormBlend = 0;
  private volcanicBlend = 0;
  private oasisBlend = 0;
  private nightBlend = 0;
  private readonly cDesertFog = new THREE.Color('#c7753e');
  private readonly cVolcFog = new THREE.Color('#2d100a');
  private readonly cVolcStormFog = new THREE.Color('#240906');
  private readonly cOasisFog = new THREE.Color('#dda96a');
  private readonly cNightFog = new THREE.Color('#10192b');
  private readonly cNightStormFog = new THREE.Color('#0c1220');
  private readonly cVolcNightFog = new THREE.Color('#3b1407');
  private readonly cVolcNightStormFog = new THREE.Color('#2b0c04');
  private readonly cDesertSunFog = new THREE.Color('#ffc16e').multiplyScalar(1.38);
  private readonly cVolcSunFog = new THREE.Color('#d93b14').multiplyScalar(1.32);
  private readonly cVolcStormSunFog = new THREE.Color('#9c220a').multiplyScalar(1.24);
  private readonly cOasisSunFog = new THREE.Color('#ffe09e').multiplyScalar(1.32);
  private readonly cNightSunFog = new THREE.Color('#3b5888').multiplyScalar(1.05);
  private readonly cVolcNightSunFog = new THREE.Color('#db4e14').multiplyScalar(1.22);
  private readonly cDesertBg = new THREE.Color('#cf7e42');
  private readonly cVolcBg = new THREE.Color('#260b07');
  private readonly cOasisBg = new THREE.Color('#e6b97a');
  private readonly cNightBg = new THREE.Color('#09101f');
  private readonly cVolcNightBg = new THREE.Color('#1f0a04');
  private readonly cDesertGround = new THREE.Color('#ba7039');
  private readonly cVolcGround = new THREE.Color('#1c1210');
  private readonly cOasisGround = new THREE.Color('#d4a86e');
  private readonly cNightGround = new THREE.Color('#1a2335');
  private readonly cVolcNightGround = new THREE.Color('#24120c');
  private readonly cHorizonNearDesert = new THREE.Color('#883f22');
  private readonly cHorizonNearVolc = new THREE.Color('#1f1515');
  private readonly cHorizonNearOasis = new THREE.Color('#b8834b');
  private readonly cHorizonNearNight = new THREE.Color('#111a2c');
  private readonly cHorizonNearVolcNight = new THREE.Color('#2e1108');
  private readonly cHorizonFarDesert = new THREE.Color('#6b301b');
  private readonly cHorizonFarVolc = new THREE.Color('#170e0f');
  private readonly cHorizonFarOasis = new THREE.Color('#9c6e3f');
  private readonly cHorizonFarNight = new THREE.Color('#0a101d');
  private readonly cHorizonFarVolcNight = new THREE.Color('#1e0a05');
  private readonly cSunLightDay = new THREE.Color('#ffcf87');
  private readonly cSunLightNight = new THREE.Color('#9ec2f5');
  private readonly cSunLightVolcNight = new THREE.Color('#ff8a4c');
  private readonly cHemiSkyDay = new THREE.Color('#526485');
  private readonly cHemiSkyNight = new THREE.Color('#3e5f99');
  private readonly cHemiSkyVolcNight = new THREE.Color('#7a3218');
  private readonly cHemiGroundDay = new THREE.Color('#0a0402');
  private readonly cHemiGroundNight = new THREE.Color('#0a101d');
  private readonly cHemiGroundVolcNight = new THREE.Color('#260b04');
  private readonly cFreeRoamFogDay = new THREE.Color('#a8d4ea');
  private readonly cFreeRoamFogVolc = new THREE.Color('#8c9aa8');
  private readonly cFreeRoamSunFogDay = new THREE.Color('#fff8e8');
  private readonly cFreeRoamSunFogVolc = new THREE.Color('#b8c4cf');
  private readonly cFreeRoamHemiSky = new THREE.Color('#8cc8ff');
  private readonly cFreeRoamHemiGround = new THREE.Color('#9e7348');
  private readonly cFreeRoamSunDay = new THREE.Color('#fff6e5');
  private readonly cNitroCyan = new THREE.Color('#22d3ee');
  private readonly cNitroGold = new THREE.Color('#ff9d2e');
  private readonly cBackfireOrange = new THREE.Color('#ff5e12');
  private readonly cTmpFog = new THREE.Color();
  private readonly cTmpSun = new THREE.Color();
  private readonly cTmpNight = new THREE.Color();
  private readonly cTmpBlizzard = new THREE.Color();
  private readonly cHeadlightDir = new THREE.Vector3(0, -0.11, -0.99);
  private readonly cHeadlightPos = new THREE.Vector3(0, 1.25, -1.9);
  private readonly cNitroOffset = new THREE.Vector3();
  private stormGustAccum = 0;
  private currentCallout: HudCallout | null = null;
  private calloutTimer = 0;
  private calloutIdCounter = 1;
  private webglError: string | null = null;

  // Camera smoothing & mouse-orbit state
  private camPos = new THREE.Vector3(0, 6, 12);
  private camLook = new THREE.Vector3(0, 2, -16);
  private camFov = 62;
  private isOrbitDragging = false;
  private orbitPointerId: number | null = null;
  private orbitLastX = 0;
  private orbitLastY = 0;
  private camOrbitYaw = 0;
  private camOrbitPitch = 0;
  private camOrbitBlend = 0;
  private camOrbitIdleTimer = 0;
  private camOrbitMoved = false;

  // Live 3D desert showroom orbit state (active when Ride/Vehicles is open on title screen)
  private showroomMode = false;
  private showroomAutoSpin = true;
  private showroomYaw = -0.68;
  private showroomPitch = 0.22;
  private showroomDist = 7.4;
  private showroomCamBlend = 0;

  // Loop & lifecycle handles
  private frameId = 0;
  private lastFrameMs = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private resizeRetryTimers: number[] = [];
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundWheel: (e: WheelEvent) => void;
  private boundVisibility: () => void;
  private boundViewportResize: () => void;
  private boundContextLost: (e: Event) => void;
  private boundContextRestored: () => void;

  constructor(container: HTMLElement, initialSettings: GameSettings, callbacks: EngineCallbacks) {
    this.container = container;
    this.settings = { ...initialSettings };
    if (!initialSettings.mobile60fps) {
      this.desktopEffectsBackup = {
        betterReflections: Boolean(initialSettings.betterReflections),
        foliage3d: Boolean(initialSettings.foliage3d),
        hybridRtPipeline: Boolean(initialSettings.hybridRtPipeline),
      };
    }
    this.stormBlend = initialSettings.sandstorm ? 1 : 0;
    this.nightBlend = initialSettings.timeOfDay === 'night' ? 1 : 0;
    this.callbacks = callbacks;
    this.platform = detectBrowserPlatform();
    this.isSoftwareGl = detectSoftwareWebGL();
    const initialGpuProbe = this.platform.isMobile
      ? probeMobileGpuRendererSync()
      : { isSoftwareGpu: this.isSoftwareGl };
    this.autoMobileTier = classifyMobileTier(
      readMobileHardwareSpecs(
        initialGpuProbe.rendererName,
        this.isSoftwareGl || initialGpuProbe.isSoftwareGpu
      )
    );
    this.currentRenderProfile = resolveRenderProfile({
      platform: this.platform,
      mobileTier: resolveEffectiveMobileTier(
        this.autoMobileTier,
        this.settings.mobileQualityOverride || 'auto'
      ),
      containerWidth: container.clientWidth || window.innerWidth,
      containerHeight: container.clientHeight || window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1,
      isSoftwareGl: this.isSoftwareGl,
      mobile60fps: Boolean(this.settings.mobile60fps),
    });
    this.audio.setMuted(initialSettings.muted);

    // Load persisted personal bests safely
    try {
      const savedDist = Number(localStorage.getItem(STORAGE_BEST_DIST) || '0');
      const savedScore = Number(localStorage.getItem(STORAGE_BEST_SCORE) || '0');
      if (Number.isFinite(savedDist)) this.bestDistance = savedDist;
      if (Number.isFinite(savedScore)) this.bestScore = savedScore;
    } catch {
      // ignore storage restrictions
    }

    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundWheel = this.handleWheel.bind(this);
    this.boundVisibility = this.handleVisibilityChange.bind(this);
    this.boundViewportResize = this.scheduleViewportResize.bind(this);
    this.boundContextLost = this.handleContextLost.bind(this);
    this.boundContextRestored = this.handleContextRestored.bind(this);

    const ok = this.initScene();
    if (!ok) {
      this.emitHud();
      return;
    }

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerUp);
    window.addEventListener('resize', this.boundViewportResize);
    window.addEventListener('orientationchange', this.boundViewportResize);
    window.visualViewport?.addEventListener('resize', this.boundViewportResize);
    document.addEventListener('fullscreenchange', this.boundViewportResize);
    document.addEventListener('webkitfullscreenchange', this.boundViewportResize);
    document.addEventListener('visibilitychange', this.boundVisibility);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    this.handleResize();

    this.emitHud();
    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
  }

  private createWebGLRendererWithFallback(
    useDedicatedGpu: boolean
  ): { renderer: THREE.WebGLRenderer; gpuInfo: GpuInfo } | null {
    const order = buildRendererFallbackOrder(useDedicatedGpu);
    const desiredPref = order[0];

    for (const pref of order) {
      try {
        const useAntialias = !this.isSoftwareGl && !this.isMobile60FpsActive();
        const opts: THREE.WebGLRendererParameters = {
          antialias: useAntialias,
        };
        if (pref !== 'default') {
          opts.powerPreference = pref;
        }
        const renderer = new THREE.WebGLRenderer(opts);
        const gl = renderer.getContext();
        if (!gl || gl.isContextLost()) {
          renderer.dispose();
          continue;
        }
        this.rendererAntialias = useAntialias;
        const isFallback = pref !== desiredPref;
        const reportedPref: WebGLPowerPreference = pref === 'default' ? 'low-power' : pref;
        const gpuInfo = detectGpuInfoFromContext(gl, reportedPref, isFallback);
        return { renderer, gpuInfo };
      } catch {
        // Automatically fall back to next safe WebGL powerPreference tier
      }
    }

    return null;
  }

  private initScene(precreated?: { renderer: THREE.WebGLRenderer; gpuInfo: GpuInfo }): boolean {
    const created =
      precreated ??
      this.createWebGLRendererWithFallback(
        this.platform.isMobile ? false : !!this.settings.useDedicatedGpu
      );
    if (!created) {
      this.webglError = 'WebGL is not available in this browser.';
      return false;
    }

    const renderer = created.renderer;
    this.gpuInfo = created.gpuInfo;
    this.isSoftwareGl = created.gpuInfo.isSoftware || this.isSoftwareGl;
    this.autoMobileTier = classifyMobileTier(
      readMobileHardwareSpecs(created.gpuInfo.rendererName, this.isSoftwareGl)
    );
    const effectiveTier = resolveEffectiveMobileTier(
      this.autoMobileTier,
      this.settings.mobileQualityOverride || 'auto'
    );
    const initialW = this.container.clientWidth || window.innerWidth;
    const initialH = this.container.clientHeight || window.innerHeight;
    this.currentRenderProfile = resolveRenderProfile({
      platform: this.platform,
      mobileTier: effectiveTier,
      containerWidth: initialW,
      containerHeight: initialH,
      devicePixelRatio: window.devicePixelRatio || 1,
      isSoftwareGl: this.isSoftwareGl,
      mobile60fps: Boolean(this.settings.mobile60fps),
    });

    const mobile60Initial = Boolean(
      this.settings.mobile60fps ||
      (this.currentRenderProfile.isMobile && this.currentRenderProfile.tier === 'low')
    );
    const targetInitPixelRatio = this.currentRenderProfile.pixelRatio;
    if (mobile60Initial) {
      this.drsScale = targetInitPixelRatio;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.setPixelRatio(targetInitPixelRatio);
    renderer.shadowMap.enabled = !this.isSoftwareGl && !mobile60Initial;
    renderer.shadowMap.autoUpdate = !this.isSoftwareGl && !mobile60Initial;
    renderer.shadowMap.needsUpdate = !this.isSoftwareGl && !mobile60Initial;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.info.autoReset = false;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointerdown', this.boundPointerDown);
    renderer.domElement.addEventListener('wheel', this.boundWheel, { passive: false });
    renderer.domElement.addEventListener('webglcontextlost', this.boundContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', this.boundContextRestored);

    this.container.innerHTML = '';
    this.container.appendChild(renderer.domElement);
    this.renderer = renderer;
    this.callbacks.onGpuInfoUpdate?.(created.gpuInfo);
    this.callbacks.onPlatformUpdate?.({
      platform: this.platform,
      autoTier: this.autoMobileTier,
      effectiveTier,
      profile: this.currentRenderProfile,
    });

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#cf7e42');
    scene.fog = new THREE.FogExp2('#c7753e', 0.0018);
    this.scene = scene;

    // Studio environment map for crisp metallic roll cage, rims & exhaust highlights
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.studioEnvTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = mobile60Initial ? null : this.studioEnvTexture;
    pmrem.dispose();

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.1, mobile60Initial ? 780 : 1100);

    // Off-screen planar reflection render target for desert water washes
    const reflSize = this.resolveReflectionResolution();
    this.reflectionRT = new THREE.WebGLRenderTarget(reflSize, reflSize, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthBuffer: true,
    });
    waterUniforms.tReflection.value = this.reflectionRT.texture;
    waterUniforms.hasReflection.value = 0;

    // Procedural textures
    this.textures = createProceduralTextures(renderer);
    waterUniforms.tSky.value = this.textures.skyMap;
    waterUniforms.causticsEnabled.value = this.settings.removeWaterPuddles ? 0 : 1;

    // Scorched Fury Road desert sky dome + seamless animated Mexico-style cloudy sandstorm skybox
    const skyGeo = new THREE.SphereGeometry(860, 32, 20);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uSkyNormal: { value: this.textures.skyMap },
        uStorm: atmosphereUniforms.storm,
        uVolcanic: atmosphereUniforms.volcanic,
        uNight: atmosphereUniforms.night,
        uFreeRoam: atmosphereUniforms.freeRoam,
        uMountainPass: atmosphereUniforms.mountainPass,
        uTime: atmosphereUniforms.time,
        uFogColor: atmosphereUniforms.fogColor,
        uSunFogColor: atmosphereUniforms.sunFogColor,
        uSunDir: { value: CANYON_SUN_DIR },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vSkyDir;
        void main() {
          vUv = uv;
          vSkyDir = normalize( position );
          gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
        }
      `,
      fragmentShader: `
        uniform sampler2D uSkyNormal;
        uniform float uStorm;
        uniform float uVolcanic;
        uniform float uNight;
        uniform float uFreeRoam;
        uniform float uMountainPass;
        uniform float uTime;
        uniform vec3 uFogColor;
        uniform vec3 uSunFogColor;
        uniform vec3 uSunDir;
        varying vec2 vUv;
        varying vec3 vSkyDir;
        ${STORM_SKY_GLSL}
        float frHash21( vec2 p ) {
          p = fract( p * vec2( 123.34, 456.21 ) );
          p += dot( p, p + 45.32 );
          return fract( p.x * p.y );
        }
        float frNoise( vec2 p ) {
          vec2 i = floor( p );
          vec2 f = fract( p );
          f = f * f * ( 3.0 - 2.0 * f );
          float a = frHash21( i );
          float b = frHash21( i + vec2( 1.0, 0.0 ) );
          float c = frHash21( i + vec2( 0.0, 1.0 ) );
          float d = frHash21( i + vec2( 1.0, 1.0 ) );
          return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
        }
        float frFbm( vec2 p ) {
          float v = 0.0;
          float amp = 0.5;
          mat2 rot = mat2( 0.80, -0.60, 0.60, 0.80 );
          for ( int i = 0; i < 4; i++ ) {
            v += amp * frNoise( p );
            p = rot * p * 2.04;
            amp *= 0.5;
          }
          return v;
        }
        vec3 evalFreeRoamBlueSky( vec3 dir, float time, vec3 sunDir, float volcanic ) {
          vec3 d = normalize( dir );
          float h = clamp( d.y, 0.0, 1.0 );
          vec3 zenithBlue = mix( vec3( 0.045, 0.30, 0.86 ), vec3( 0.24, 0.31, 0.40 ), volcanic );
          vec3 midBlue = mix( vec3( 0.19, 0.56, 0.92 ), vec3( 0.36, 0.44, 0.52 ), volcanic );
          vec3 horizonBlue = mix( vec3( 0.557, 0.792, 0.902 ), vec3( 0.52, 0.58, 0.65 ), volcanic );
          vec3 sky = mix( horizonBlue, midBlue, smoothstep( 0.0, 0.32, h ) );
          sky = mix( sky, zenithBlue, smoothstep( 0.26, 0.88, h ) );

          vec3 sDir = normalize( sunDir );
          float sunDot = max( dot( d, sDir ), 0.0 );
          float sunGlow = pow( sunDot, 16.0 ) * 0.28 + pow( sunDot, 260.0 ) * 1.45;
          sky += mix( vec3( 1.0, 0.97, 0.88 ), vec3( 0.82, 0.86, 0.90 ), volcanic ) * sunGlow * ( 1.0 - volcanic * 0.65 );

          // Layered drifting white cumulus & high wispy streaky cirrus clouds (Photos 2 & 4)
          if ( d.y > 0.01 ) {
            float invY = 1.0 / max( d.y + 0.14, 0.14 );
            vec2 uvCumulus = d.xz * invY * 0.62 + vec2( time * 0.011, time * 0.004 );
            float cBase = frFbm( uvCumulus );
            float cDetail = frFbm( uvCumulus * 2.35 - vec2( time * 0.007, -time * 0.005 ) );
            float cumulus = smoothstep( 0.48 - volcanic * 0.18, 0.78, cBase * 0.75 + cDetail * 0.34 );

            vec2 uvCirrus = d.xz * invY * vec2( 0.48, 1.45 ) + vec2( time * 0.008, -time * 0.003 );
            float cirrus = smoothstep( 0.54, 0.86, frFbm( uvCirrus ) ) * 0.52;

            float horizFade = smoothstep( 0.01, 0.16, d.y );
            float shade = clamp( ( cDetail - 0.35 ) * 0.95 + sunDot * 0.25, 0.0, 1.0 );
            vec3 cloudDark = mix( vec3( 0.72, 0.81, 0.91 ), vec3( 0.40, 0.46, 0.52 ), volcanic );
            vec3 cloudBright = mix( vec3( 1.00, 1.00, 0.99 ), vec3( 0.74, 0.78, 0.83 ), volcanic );
            vec3 cloudCol = mix( cloudDark, cloudBright, shade );

            float cAlpha = clamp( ( cumulus * 0.88 + cirrus * 0.55 ) * horizFade, 0.0, 0.96 );
            sky = mix( sky, cloudCol, cAlpha );
          }

          // Cool misty grey-blue atmospheric band along the volcanic horizon (Photo 3)
          float horizonMist = exp( -h * 8.5 ) * mix( 0.16, 0.52, volcanic );
          sky = mix( sky, mix( vec3( 0.64, 0.82, 0.92 ), vec3( 0.54, 0.60, 0.67 ), volcanic ), horizonMist );
          return sky;
        }
        vec3 evalMountainAtmosphericSky( vec3 dir, float time, vec3 sunDir ) {
          vec3 d = normalize( dir );
          vec3 sDir = normalize( sunDir );
          float mu = dot( d, sDir );
          float elev = max( d.y, 0.0 );

          // Physically inspired Rayleigh + Mie atmospheric optical air-mass scattering
          float zenithCos = clamp( d.y, 0.0, 1.0 );
          float opticalDepth = 1.0 / ( zenithCos + 0.11 );
          vec3 betaRayleigh = vec3( 0.068, 0.185, 0.46 ) * opticalDepth * 0.42;
          vec3 transmittance = exp( -betaRayleigh );
          float rayleighPhase = 0.75 * ( 1.0 + mu * mu );
          vec3 skyZenith = vec3( 0.065, 0.25, 0.72 );
          vec3 skyHorizon = vec3( 0.58, 0.78, 0.94 );
          vec3 rayleighCol = mix( skyHorizon, skyZenith, pow( zenithCos, 0.58 ) );
          rayleighCol = mix( rayleighCol, vec3( 0.22, 0.52, 0.88 ) * rayleighPhase, 0.24 ) * ( 0.62 + 0.38 * ( 1.0 - transmittance.b ) );

          // Mie forward scatter & crisp solar corona / halo
          float g = 0.78;
          float g2 = g * g;
          float miePhase = ( 1.0 - g2 ) / pow( max( 0.04, 1.0 + g2 - 2.0 * g * mu ), 1.5 );
          float mieAureole = clamp( miePhase * 0.045, 0.0, 1.6 );
          float sunDisc = pow( max( mu, 0.0 ), 340.0 ) * 2.2;
          vec3 sunTint = vec3( 1.0, 0.95, 0.84 );
          vec3 sky = rayleighCol + sunTint * ( mieAureole + sunDisc );

          // Subtle crisp horizon mountain valley haze
          float valleyMist = exp( -elev * 9.0 ) * 0.36;
          sky = mix( sky, vec3( 0.72, 0.85, 0.96 ), valleyMist );

          // Soft distant sunlit wispy cirrus sheen high overhead
          if ( d.y > 0.02 ) {
            float invY = 1.0 / max( d.y + 0.16, 0.16 );
            vec2 cirrusUv = d.xz * invY * vec2( 0.52, 1.15 ) + vec2( time * 0.008, -time * 0.003 );
            float c1 = frFbm( cirrusUv );
            float cMask = smoothstep( 0.52, 0.86, c1 ) * smoothstep( 0.02, 0.22, d.y ) * 0.42;
            sky = mix( sky, vec3( 0.96, 0.98, 1.0 ), cMask );
          }
          return sky;
        }
        float nightHash31( vec3 p ) {
          p = fract( p * 0.1031 );
          p += dot( p, p.yzx + 33.33 );
          return fract( ( p.x + p.y ) * p.z );
        }
        vec3 evalNightSky( vec3 dir, float time, vec3 moonDir, float storm, float volcanic ) {
          float h = clamp( dir.y, 0.0, 1.0 );
          vec3 baseHorizon = mix( vec3( 0.068, 0.105, 0.195 ), vec3( 0.032, 0.044, 0.075 ), storm );
          vec3 baseMid = mix( vec3( 0.022, 0.042, 0.102 ), vec3( 0.018, 0.026, 0.048 ), storm );
          vec3 baseZenith = mix( vec3( 0.008, 0.014, 0.038 ), vec3( 0.012, 0.018, 0.034 ), storm );

          // Volcanic caldera night: soot-dark zenith warming down into a fiery orange lava-lit horizon
          vec3 volcHorizon = mix( vec3( 0.42, 0.125, 0.028 ), vec3( 0.24, 0.068, 0.016 ), storm );
          vec3 volcMid = mix( vec3( 0.145, 0.042, 0.012 ), vec3( 0.095, 0.026, 0.010 ), storm );
          vec3 volcZenith = vec3( 0.026, 0.010, 0.008 );

          vec3 horizonCol = mix( baseHorizon, volcHorizon, volcanic );
          vec3 midCol = mix( baseMid, volcMid, volcanic );
          vec3 zenithCol = mix( baseZenith, volcZenith, volcanic );
          vec3 sky = mix( horizonCol, midCol, smoothstep( 0.0, 0.28, h ) );
          sky = mix( sky, zenithCol, smoothstep( 0.24, 0.85, h ) );

          // Match billowing dark storm clouds overhead during night sandstorms (leaves clear night & day untouched)
          if ( storm > 0.001 ) {
            vec3 sCloud = evalStormSky( dir, time, moonDir, uFogColor, uSunFogColor, volcanic );
            float sLuma = clamp( dot( sCloud, vec3( 0.299, 0.587, 0.114 ) ) * 1.45, 0.0, 1.0 );
            vec3 nDark = mix( vec3( 0.012, 0.018, 0.036 ), vec3( 0.026, 0.009, 0.007 ), volcanic );
            vec3 nLit = mix( vec3( 0.044, 0.062, 0.105 ), vec3( 0.30, 0.092, 0.022 ), volcanic );
            sky = mix( sky, mix( nDark, nLit, sLuma ), storm * 0.92 );
          }

          // Soft moonlight halo (cool silver in desert/oasis, warm smoky orange in volcanic caldera)
          float moonDot = clamp( dot( dir, normalize( moonDir ) ), 0.0, 1.0 );
          float moonGlow = pow( moonDot, 22.0 ) * 0.28 + pow( moonDot, 5.0 ) * 0.11;
          vec3 glowTint = mix( vec3( 0.42, 0.62, 0.96 ), vec3( 0.95, 0.42, 0.12 ), volcanic );
          sky += glowTint * moonGlow * ( 1.0 - storm * 0.65 );

          // Volcanic pulsing ember glow along the lower clouds/horizon
          if ( volcanic > 0.001 ) {
            float pulse = 0.88 + 0.12 * sin( time * 1.15 + dir.x * 4.0 );
            float lowAsh = exp( -h * 6.5 ) * pulse;
            sky += vec3( 0.36, 0.095, 0.018 ) * lowAsh * volcanic;
          }

          // Faint Milky Way diagonal band high overhead
          float bandCoord = dir.x * 0.68 + dir.y * 0.42 - dir.z * 0.58;
          float milkyBand = exp( -bandCoord * bandCoord * 12.0 ) * smoothstep( 0.05, 0.45, h );
          float milkyDust = nightHash31( floor( dir * 18.0 ) ) * 0.4 + 0.6;
          sky += vec3( 0.05, 0.075, 0.13 ) * milkyBand * milkyDust * ( 1.0 - storm ) * ( 1.0 - volcanic * 0.85 );

          // Crisp distortion-free twinkling starfield (dimmed by volcanic ash haze)
          float starVis = smoothstep( 0.04, 0.22, h ) * ( 1.0 - storm * 0.96 ) * ( 1.0 - volcanic * 0.62 ) * ( 1.0 - pow( moonDot, 10.0 ) * 0.75 );
          if ( starVis > 0.005 ) {
            vec3 cellA = floor( dir * 125.0 );
            float rA = nightHash31( cellA );
            if ( rA > 0.992 ) {
              vec3 centerA = normalize( cellA + 0.5 );
              float dA = length( dir - centerA ) * 125.0;
              float twinkleA = 0.68 + 0.32 * sin( time * 2.4 + rA * 900.0 );
              float coreA = smoothstep( 0.44, 0.04, dA );
              vec3 tintA = mix( vec3( 0.78, 0.88, 1.0 ), vec3( 1.0, 0.95, 0.86 ), fract( rA * 73.1 ) );
              sky += tintA * coreA * twinkleA * starVis * 1.15;
            }
            vec3 cellB = floor( dir * 210.0 + 17.3 );
            float rB = nightHash31( cellB );
            if ( rB > 0.986 ) {
              vec3 centerB = normalize( cellB + 0.5 - 17.3 );
              float dB = length( dir - centerB ) * 210.0;
              float twinkleB = 0.6 + 0.4 * sin( time * 3.1 + rB * 1400.0 );
              float coreB = smoothstep( 0.48, 0.06, dB );
              sky += vec3( 0.74, 0.84, 1.0 ) * coreB * twinkleB * starVis * 0.62;
            }
          }
          return sky;
        }
        void main() {
          vec3 col = texture2D( uSkyNormal, vUv ).rgb;
          if ( uMountainPass > 0.5 ) {
            col = evalMountainAtmosphericSky( vSkyDir, uTime, uSunDir );
            if ( uStorm > 0.001 ) {
              float bSwirl = frFbm( vSkyDir.xz * 2.1 + vec2( uTime * 0.09, uTime * 0.05 ) );
              vec3 blizzardSky = mix(
                uFogColor,
                uSunFogColor,
                smoothstep( 0.25, 0.82, bSwirl ) * 0.75 + smoothstep( 0.0, 0.55, vSkyDir.y ) * 0.18
              );
              col = mix( col, blizzardSky, uStorm * 0.94 );
            }
          } else if ( uFreeRoam > 0.5 ) {
            col = evalFreeRoamBlueSky( vSkyDir, uTime, uSunDir, uVolcanic );
            if ( uStorm > 0.001 ) {
              vec3 colStorm = evalStormSky( vSkyDir, uTime, uSunDir, uFogColor, uSunFogColor, uVolcanic );
              col = mix( col, colStorm, uStorm );
            }
          } else if ( uStorm > 0.001 || uVolcanic > 0.001 ) {
            vec3 colStorm = evalStormSky( vSkyDir, uTime, uSunDir, uFogColor, uSunFogColor, uVolcanic );
            float skyBlend = max( uStorm, uVolcanic * 0.88 );
            col = mix( col, colStorm, skyBlend );
          }
          if ( uNight > 0.001 ) {
            vec3 colNight = evalNightSky( vSkyDir, uTime, uSunDir, uStorm, uVolcanic );
            col = mix( col, colNight, uNight );
          }
          gl_FragColor = vec4( col, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMat.userData = { skipVolumetricFog: true };
    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMat);
    this.skyMesh.renderOrder = -10;
    scene.add(this.skyMesh);

    // Vast endless desert floor stretching seamlessly to the horizon (zero void seams)
    const farGroundGeo = new THREE.PlaneGeometry(2400, 2400);
    farGroundGeo.rotateX(-Math.PI / 2);
    const farSandMap = this.textures.sandMap.clone();
    farSandMap.wrapS = THREE.RepeatWrapping;
    farSandMap.wrapT = THREE.RepeatWrapping;
    farSandMap.repeat.set(90, 90);
    farSandMap.needsUpdate = true;
    const farSandNormal = this.textures.sandNormal.clone();
    farSandNormal.wrapS = THREE.RepeatWrapping;
    farSandNormal.wrapT = THREE.RepeatWrapping;
    farSandNormal.repeat.set(90, 90);
    farSandNormal.needsUpdate = true;
    const farGroundMat = new THREE.MeshStandardMaterial({
      map: farSandMap,
      normalMap: farSandNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      color: '#ba7039',
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.01,
    });
    this.farGround = new THREE.Mesh(farGroundGeo, farGroundMat);
    this.farGround.position.y = -64;
    this.farGround.receiveShadow = true;
    scene.add(this.farGround);

    // Large blazing desert sun positioned higher above the far canyon silhouettes (-Z horizon)
    this.sunGroup = new THREE.Group();
    this.sunDiscMat = new THREE.MeshBasicMaterial({
      map: this.textures.sunDiscMap,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.sunDiscMat.userData = { skipVolumetricFog: true };
    const sunDisc = new THREE.Mesh(new THREE.PlaneGeometry(340, 340), this.sunDiscMat);
    sunDisc.position.set(96, 136, -640);
    this.sunHaloMat = new THREE.MeshBasicMaterial({
      map: this.textures.sunDiscMap,
      transparent: true,
      opacity: 0.46,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.sunHaloMat.userData = { skipVolumetricFog: true };
    const sunHalo = new THREE.Mesh(new THREE.PlaneGeometry(660, 660), this.sunHaloMat);
    sunHalo.position.set(96, 136, -648);

    // Crescent moon + soft silver-blue halo at the exact same sky direction for Night mode
    this.moonDiscMat = new THREE.MeshBasicMaterial({
      map: this.textures.moonDiscMap,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.moonDiscMat.userData = { skipVolumetricFog: true };
    const moonDisc = new THREE.Mesh(new THREE.PlaneGeometry(250, 250), this.moonDiscMat);
    moonDisc.position.set(96, 146, -640);
    moonDisc.visible = false;

    this.moonHaloMat = new THREE.MeshBasicMaterial({
      map: this.textures.moonHaloMap,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.moonHaloMat.userData = { skipVolumetricFog: true };
    const moonHalo = new THREE.Mesh(new THREE.PlaneGeometry(540, 540), this.moonHaloMat);
    moonHalo.position.set(96, 146, -648);
    moonHalo.visible = false;

    this.sunGroup.add(sunHalo, sunDisc, moonHalo, moonDisc);
    scene.add(this.sunGroup);

    // Layered procedurally sculpted sandstone mesa & canyon ridge silhouette ring along the horizon
    this.horizonGroup = new THREE.Group();
    const hMesaGeo = new THREE.CylinderGeometry(34, 62, 74, 20, 8);
    {
      const p = hMesaGeo.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k);
        const y = p.getY(k);
        const z = p.getZ(k);
        const r = Math.hypot(x, z);
        if (r > 1) {
          const ang = Math.atan2(z, x);
          const ny = (y + 37) / 74;
          const sc = 1 + Math.sin(ang * 7 + ny * 1.3) * 0.14 + Math.sin(ny * 14) * 0.06;
          p.setXYZ(k, x * sc, y, z * sc);
        }
      }
      hMesaGeo.computeVertexNormals();
    }
    const hRidgeGeo = new THREE.CylinderGeometry(10, 58, 92, 18, 8);
    {
      const p = hRidgeGeo.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k);
        const y = p.getY(k);
        const z = p.getZ(k);
        const r = Math.hypot(x, z);
        if (r > 1) {
          const ang = Math.atan2(z, x);
          const ny = (y + 46) / 92;
          const sc = 1 + Math.cos(ang * 5 - ny * 2.1) * 0.22 + Math.sin(ang * 11) * 0.08;
          p.setXYZ(k, x * sc, y + Math.sin(ang * 3) * (ny > 0.7 ? 7 : 0), z * sc);
        }
      }
      hRidgeGeo.computeVertexNormals();
    }
    const hMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        color: '#883f22',
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.01,
        flatShading: true,
      }),
      { color: '#ffd085', intensity: 0.68, power: 3.0 }
    );
    applySubsurfaceScattering(hMat, {
      color: '#ff964d',
      intensity: 0.36,
      distortion: 0.4,
      power: 3.8,
      scale: 0.95,
      rim: 0.5,
      shadowMask: 0.4,
    });
    const hMatFar = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        color: '#6b301b',
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.01,
        flatShading: true,
      }),
      { color: '#ffd591', intensity: 0.72, power: 2.8 }
    );
    applySubsurfaceScattering(hMatFar, {
      color: '#ffaa5c',
      intensity: 0.42,
      distortion: 0.42,
      power: 3.2,
      scale: 1.0,
      rim: 0.55,
      shadowMask: 0.35,
    });
    this.horizonMat = hMat;
    this.horizonMatFar = hMatFar;
    const ridgeCount = 28;
    for (let i = 0; i < ridgeCount; i++) {
      const angle = (i / ridgeCount) * Math.PI * 2;
      const dist = 380 + (i % 3) * 58;
      const isMesa = i % 2 === 0;
      const m = new THREE.Mesh(isMesa ? hMesaGeo : hRidgeGeo, i % 3 === 0 ? hMatFar : hMat);
      const sx = 1.25 + ((i * 37) % 10) * 0.14;
      const sy = 0.65 + ((i * 53) % 10) * 0.11;
      const sz = 0.95 + ((i * 29) % 10) * 0.08;
      m.scale.set(sx, sy, sz);
      const halfH = isMesa ? 37 * sy : 46 * sy;
      m.position.set(Math.cos(angle) * dist, halfH - 12, Math.sin(angle) * dist);
      m.rotation.y = angle + Math.PI * 0.5;
      this.horizonGroup.add(m);
    }
    batchStaticMeshes(this.horizonGroup);
    this.horizonGroup.traverse((obj) => {
      if (obj === this.horizonGroup) return;
      obj.castShadow = false;
      obj.frustumCulled = true;
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
    });
    scene.add(this.horizonGroup);

    // High-contrast golden-hour lighting rig: ultra-low shadow ambient vs blazing elevated CSM sun
    const hemi = new THREE.HemisphereLight('#526485', '#0a0402', 0.04);
    this.hemiLight = hemi;
    scene.add(hemi);

    // Dynamic player headlight beam (permanently visible to avoid shader light-count churn; intensity=0 in Day mode)
    const headlightTarget = new THREE.Object3D();
    const headlightSpot = new THREE.SpotLight('#fff3d6', 0, 120, 0.64, 0.72, 1.0);
    headlightSpot.castShadow = false;
    headlightSpot.target = headlightTarget;
    this.headlightSpot = headlightSpot;
    this.headlightTarget = headlightTarget;
    scene.add(headlightSpot, headlightTarget);

    // Dynamic nitrous exhaust PointLight (activated ONLY in Night mode while boosting)
    const nitroLight = new THREE.PointLight('#22d3ee', 0, 28, 1.25);
    nitroLight.castShadow = false;
    this.nitroLight = nitroLight;
    scene.add(nitroLight);

    // 2 pooled flickering roadside barrel-fire PointLights (activated ONLY in Night mode)
    this.barrelLights = [];
    for (let i = 0; i < 2; i++) {
      const bl = new THREE.PointLight('#ff8224', 0, 30, 1.3);
      bl.castShadow = false;
      this.barrelLights.push(bl);
      scene.add(bl);
    }

    if (!this.isSoftwareGl) {
      // 3-cascade CSM: 0..26m @ 2048px (RTX hero clarity), 26..84m @ 1024px (mid), 84..240m @ 512px (far LOD)
      const csm = new CSM({
        maxFar: 240,
        cascades: 3,
        mode: 'custom',
        customSplitsCallback: (_cascades, _near, _far, target) => {
          target.push(0.11, 0.35, 1.0);
        },
        parent: scene,
        shadowMapSize: 2048,
        lightDirection: CANYON_SUN_DIR.clone().negate(),
        lightIntensity: 5.8,
        lightNear: 1,
        lightFar: 520,
        lightMargin: 150,
        camera: this.camera,
      });
      csm.fade = false;
      csm.updateFrustums();

      const mobile60Initial = Boolean(
        this.settings.mobile60fps ||
        (this.currentRenderProfile.isMobile && this.currentRenderProfile.tier === 'low')
      );
      for (let i = 0; i < csm.lights.length; i++) {
        const l = csm.lights[i];
        l.color.set('#ffcf87');
        l.shadow.mapSize.setScalar(i === 0 ? 2048 : i === 1 ? 1024 : 512);
        l.shadow.radius = i === 0 ? 1.4 : i === 1 ? 2.2 : 3.0;
        l.shadow.bias = i === 0 ? -0.00015 : i === 1 ? -0.0003 : -0.0006;
        l.shadow.normalBias = i === 0 ? 0.015 : i === 1 ? 0.028 : 0.045;
        l.castShadow = !this.isSoftwareGl && !mobile60Initial;
        l.visible = !mobile60Initial || i === 0;
      }
      this.csm = csm;
    } else {
      const sun = new THREE.DirectionalLight('#ffcf87', 5.8);
      sun.position.copy(CANYON_SUN_OFFSET);
      this.fallbackSunLight = sun;
      scene.add(sun);
    }

    // Pre-bake shared procedural world & 3D foliage geometries once before gameplay starts
    AssetRegistry.warmup();

    // Endless sandy canyon terrain
    const initialFoliage3d = this.resolveEffectiveFoliage3d();
    const initialMobile60 = this.isMobile60FpsActive();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.world = new CanyonWorld(this.textures);
    this.world.setBloomEnabled(this.settings.bloom !== false);
    this.world.setWaterPuddlesEnabled(!this.settings.removeWaterPuddles);
    this.world.setFoliage3dEnabled(initialFoliage3d);
    this.world.setMobile60FpsMode(initialMobile60, maxAniso);
    scene.add(this.world.group);

    // Free Roam 3,000m open-world sandbox
    this.freeRoamWorld = new FreeRoamWorld(this.textures, maxAniso, initialMobile60);
    this.freeRoamWorld.setFoliage3dEnabled(initialFoliage3d);
    this.freeRoamWorld.group.visible = false;
    scene.add(this.freeRoamWorld.group);

    // Mountain Pass endless coastal Perlin-noise alpine highway
    this.mountainPassWorld = new MountainPassWorld(this.textures, maxAniso, initialMobile60);
    this.mountainPassWorld.setBloomEnabled(this.settings.bloom !== false);
    this.mountainPassWorld.setFoliage3dEnabled(initialFoliage3d);
    this.mountainPassWorld.group.visible = false;
    scene.add(this.mountainPassWorld.group);

    // Player buggy (Low procedural buggy or High custom coupe)
    const playerLivery = resolvePlayerLivery(this.settings.liveryId, this.settings.customColor);
    this.playerRig = this.buildPlayerRig(playerLivery);
    scene.add(this.playerRig.root);

    // Shared props assets
    this.initSharedAssets();
    this.initParticlePools();
    this.initRivals();
    this.initTitleCutsceneStage();
    this.resetWorldEntities();

    // Place camera for first frame of title cutscene immediately
    this.playerWorldX = trackCenterX(0);
    this.playerY = roadHeightAt(0);
    this.stepTitleShowcase(0.016);
    this.camera.updateMatrixWorld();
    this.applyStormAtmosphere();

    registerAtmosphereAndShadows(scene, this.csm, [
      ...this.world.getAllMaterials(),
      ...(this.freeRoamWorld ? this.freeRoamWorld.getAllMaterials() : []),
      ...(this.mountainPassWorld ? this.mountainPassWorld.getAllMaterials() : []),
      this.sharedBoulderMat,
      this.sharedRampMat,
      this.sharedRampSideMat,
      this.sharedRampSlatMat,
      this.sharedRampRailMat,
      this.sharedRampPoleMat,
      this.sharedRampFlagMat,
      this.sharedBoostMat,
      this.sharedNitroBodyMat,
      this.sharedNitroRingMat,
      this.sharedHeartMat,
      this.sharedHeartRingMat,
      this.sharedDebrisMat,
      this.sharedSparkMat,
    ]);
    if (this.csm && !this.isMobile60FpsActive()) {
      this.csm.update();
    }

    if (!this.isSoftwareGl || this.isHybridRtActive()) {
      this.initPostComposer();
      this.applyToneMappingMode();
      this.applyRenderProfile();
      renderer.compile(scene, this.camera);
    } else {
      this.applyToneMappingMode();
      this.applyRenderProfile();
    }

    return true;
  }

  private isHybridRtActive(): boolean {
    return !this.platform.isMobile && !!this.settings.hybridRtPipeline;
  }

  private resolveReflectionResolution(): number {
    if (this.isHybridRtActive()) return 1024;
    return this.isSoftwareGl ? 256 : 512;
  }

  private initPostComposer(): void {
    if (!this.renderer || !this.scene || !this.camera || this.composer) return;
    const width = Math.max(1, this.currentRenderProfile?.width || 1280);
    const height = Math.max(1, this.currentRenderProfile?.height || 720);
    const dpr = this.renderer.getPixelRatio() || 1;
    const rtW = Math.max(1, Math.round(width * dpr));
    const rtH = Math.max(1, Math.round(height * dpr));

    const depthTexture = new THREE.DepthTexture(rtW, rtH);
    depthTexture.type = THREE.UnsignedIntType;
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;

    const composerRT = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      depthTexture,
    });
    composerRT.texture.name = 'EffectComposer.rt1';

    const composer = new EffectComposer(this.renderer, composerRT);
    const renderPass = new RenderPass(this.scene, this.camera);
    const hybridRtPass = new HybridRtPass();
    hybridRtPass.enabled = this.isHybridRtActive();

    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      this.settings.bloom !== false ? 0.52 : 0,
      0.42,
      1.05
    );
    const motionBlurPass = new ShaderPass(EdgeMotionBlurShader);
    const dofPass = new ShaderPass(CutsceneDoFShader);
    dofPass.uniforms.uAspect.value = this.camera.aspect || 1.777;
    const acesPass = new ShaderPass(AcesFilmicShader);
    acesPass.enabled =
      !this.settings.useCinemaPreset &&
      !!this.settings.toneMappingEnabled &&
      (this.settings.toneMappingMode || 'aces') === 'aces';
    const outputPass = new OutputPass();
    const cinemaPass = new ShaderPass(CinemaGradingShader);
    cinemaPass.enabled = !!this.settings.useCinemaPreset;

    composer.addPass(renderPass);
    composer.addPass(hybridRtPass);
    composer.addPass(bloomPass);
    composer.addPass(motionBlurPass);
    composer.addPass(dofPass);
    composer.addPass(acesPass);
    composer.addPass(outputPass);
    composer.addPass(cinemaPass);

    this.composer = composer;
    this.hybridRtPass = hybridRtPass;
    this.bloomPass = bloomPass;
    this.motionBlurPass = motionBlurPass;
    this.dofPass = dofPass;
    this.acesPass = acesPass;
    this.cinemaPass = cinemaPass;
  }

  private initSharedAssets(): void {
    this.sharedBoulderGeo = new THREE.DodecahedronGeometry(1.0, 1);
    this.sharedBoulderMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        map: this.textures.sandstoneMap,
        normalMap: this.textures.sandstoneNormal,
        normalScale: new THREE.Vector2(2.5, 2.5),
        roughnessMap: this.textures.sandstoneRoughness,
        color: '#d48252',
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.01,
        flatShading: true,
      }),
      { color: '#ffc97f', intensity: 0.68, power: 3.1 }
    );
    applySubsurfaceScattering(this.sharedBoulderMat, {
      color: '#ff8a48',
      intensity: 0.28,
      distortion: 0.36,
      power: 4.5,
      scale: 0.9,
      rim: 0.36,
      shadowMask: 0.9,
    });

    this.sharedShadowGeo = new THREE.PlaneGeometry(3.2, 3.2);
    this.sharedShadowGeo.rotateX(-Math.PI / 2);
    this.sharedShadowMat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.5,
    });

    // Wedge jump ramp geometry (slopes up toward -Z)
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(7.4, 0);
    shape.lineTo(7.4, 2.35);
    shape.closePath();
    const wedge = new THREE.ExtrudeGeometry(shape, { depth: 4.8, bevelEnabled: false });
    // Orient so width is along X, ramp climbs along -Z
    wedge.rotateY(Math.PI / 2);
    wedge.translate(-2.4, 0, 3.7);
    this.sharedRampGeo = wedge;
    this.sharedRampMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        map: this.textures.rampMap,
        emissive: '#ffffff',
        emissiveMap: this.textures.rampEmissiveMap,
        emissiveIntensity: 1.5,
        envMapIntensity: 0.02,
        roughness: 0.65,
        metalness: 0.12,
        toneMapped: false,
      }),
      { color: '#ffd088', intensity: 0.55, power: 3.0 }
    );
    this.sharedRampSideMat = new THREE.MeshStandardMaterial({
      color: '#6e4729',
      envMapIntensity: 0.01,
      roughness: 0.88,
    });
    const rampPitch = Math.atan2(2.35, 7.4);
    this.sharedRampDeckGeo = new THREE.PlaneGeometry(4.6, 7.65);
    this.sharedRampDeckGeo.rotateX(-Math.PI / 2 + rampPitch);
    this.sharedRampSlatGeo = new THREE.BoxGeometry(4.78, 0.07, 0.16);
    this.sharedRampRailGeo = new THREE.BoxGeometry(0.16, 0.26, 7.75);
    this.sharedRampPoleGeo = new THREE.CylinderGeometry(0.075, 0.09, 3.1, 8);
    this.sharedRampFlagGeo = new THREE.BoxGeometry(0.75, 0.52, 0.06);
    this.sharedRampBaseGeo = new THREE.CylinderGeometry(0.22, 0.26, 0.2, 8);
    this.sharedRampSlatMat = new THREE.MeshStandardMaterial({
      color: '#27272a',
      roughness: 0.6,
      metalness: 0.72,
    });
    this.sharedRampRailMat = new THREE.MeshStandardMaterial({
      color: '#b45309',
      roughness: 0.55,
      metalness: 0.58,
    });
    this.sharedRampPoleMat = new THREE.MeshStandardMaterial({
      color: '#1c1917',
      roughness: 0.65,
      metalness: 0.5,
    });
    this.sharedRampFlagMat = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#f59e0b',
      emissiveIntensity: 0.42,
    });

    this.sharedBoostGeo = new THREE.PlaneGeometry(4.4, 11.0);
    this.sharedBoostGeo.rotateX(-Math.PI / 2);
    this.sharedBoostMat = new THREE.MeshStandardMaterial({
      map: this.textures.boostPadMap,
      emissive: '#ffffff',
      emissiveMap: this.textures.boostPadEmissiveMap,
      emissiveIntensity: 2.8,
      transparent: true,
      depthWrite: false,
      roughness: 0.25,
      metalness: 0.2,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.sharedSmokeGeo = new THREE.PlaneGeometry(1, 1);

    // Pressurized high-detail Nitro canister lathe profile (domed ends & neck collar)
    const nitroPts = [
      new THREE.Vector2(0.0, -0.66),
      new THREE.Vector2(0.28, -0.64),
      new THREE.Vector2(0.42, -0.5),
      new THREE.Vector2(0.44, 0.36),
      new THREE.Vector2(0.32, 0.54),
      new THREE.Vector2(0.18, 0.58),
      new THREE.Vector2(0.18, 0.69),
      new THREE.Vector2(0.26, 0.72),
      new THREE.Vector2(0.0, 0.72),
    ];
    this.sharedNitroBodyGeo = new THREE.LatheGeometry(nitroPts, 16) as unknown as THREE.CylinderGeometry;
    this.sharedNitroBodyMat = new THREE.MeshStandardMaterial({
      color: '#0ea5e9',
      emissive: '#ffffff',
      emissiveMap: this.textures.nitroEmissiveMap,
      emissiveIntensity: 2.8,
      roughness: 0.18,
      metalness: 0.72,
      toneMapped: false,
    });
    this.sharedNitroRingGeo = new THREE.TorusGeometry(0.68, 0.075, 10, 24);
    this.sharedNitroRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#fbbf24').multiplyScalar(2.4),
      toneMapped: false,
    });

    // Small beveled 3D crimson heart pickup + warm rose-gold halo ring
    const heartShape = new THREE.Shape();
    heartShape.moveTo(0, 0.22);
    heartShape.bezierCurveTo(0.06, 0.44, 0.5, 0.44, 0.5, 0.1);
    heartShape.bezierCurveTo(0.5, -0.14, 0.24, -0.34, 0, -0.5);
    heartShape.bezierCurveTo(-0.24, -0.34, -0.5, -0.14, -0.5, 0.1);
    heartShape.bezierCurveTo(-0.5, 0.44, -0.06, 0.44, 0, 0.22);
    this.sharedHeartGeo = new THREE.ExtrudeGeometry(heartShape, {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.06,
      bevelSegments: 4,
      curveSegments: 16,
    });
    this.sharedHeartGeo.center();
    this.sharedHeartGeo.scale(0.84, 0.84, 0.84);
    this.sharedHeartMat = new THREE.MeshStandardMaterial({
      color: '#f43f5e',
      emissive: '#ef4444',
      emissiveIntensity: 1.9,
      roughness: 0.22,
      metalness: 0.34,
      toneMapped: false,
    });
    this.sharedHeartRingGeo = new THREE.TorusGeometry(0.62, 0.045, 8, 24);
    this.sharedHeartRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#fecdd3').multiplyScalar(2.1),
      toneMapped: false,
    });

    this.sharedDebrisGeo = new THREE.BoxGeometry(0.48, 0.42, 0.48);
    this.sharedDebrisMat = new THREE.MeshStandardMaterial({
      color: '#b45a33',
      roughness: 0.88,
      flatShading: true,
    });

    this.sharedSparkGeo = new THREE.BoxGeometry(0.055, 0.055, 0.5);
    this.sharedSparkMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffd166').multiplyScalar(3.2),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
  }

  private initParticlePools(): void {
    // Unified billowing volumetric smoke plume pool (procedural FBM + Beer-Lambert sun shading)
    for (let i = 0; i < 64; i++) {
      const mat = createVolumetricSmokeMaterial();
      const mesh = new THREE.Mesh(this.sharedSmokeGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 2;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.dustPool.push({
        mesh,
        mat,
        seed: i * 1.73,
        active: false,
        age: 0,
        life: 0.85,
        vx: 0,
        vy: 0,
        vz: 0,
        startScale: 2.8,
        endScale: 9.5,
        baseOpacity: 0.65,
        isSplash: false,
      });
    }

    // Rock/debris pool
    for (let i = 0; i < 36; i++) {
      const mesh = new THREE.Mesh(this.sharedDebrisGeo, this.sharedDebrisMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.debrisPool.push({
        mesh,
        active: false,
        age: 0,
        life: 0.85,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
      });
    }

    // Metallic contact spark streak pool
    for (let i = 0; i < 96; i++) {
      const mesh = new THREE.Mesh(this.sharedSparkGeo, this.sharedSparkMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.sparkPool.push({
        mesh,
        active: false,
        age: 0,
        life: 0.3,
        vx: 0,
        vy: 0,
        vz: 0,
      });
    }

    // Suspended sandstorm dust motes illuminated by night-mode headlights
    this.stormDustMotes = new StormDustMotes(680);
    this.scene.add(this.stormDustMotes.points);
  }

  private initRivals(): void {
    // Natural highway pack personalities: weavers change lanes often, chargers push pace, cruisers hold smooth arcs
    const roles: RivalEntity['role'][] = [
      'weaver',
      'cruiser',
      'charger',
      'weaver',
      'cruiser',
      'weaver',
      'charger',
      'cruiser',
      'weaver',
      'cruiser',
    ];
    const shuffledVehicleTypes = shuffleArray(RIVAL_VEHICLE_POOL);
    const shuffledLiveries = shuffleArray(RIVAL_LIVERIES);
    for (let i = 0; i < shuffledLiveries.length; i++) {
      const vehicleType = shuffledVehicleTypes[i % shuffledVehicleTypes.length];
      const dims = getVehicleDimensions(vehicleType);
      const rig = this.createVehicleRig('low', vehicleType, shuffledLiveries[i], false);
      rig.setBloomEnabled(this.settings.bloom);
      this.scene.add(rig.root);
      const spread = (ROAD_HALF_WIDTH - 3.5) * 0.85;
      const laneX = ((i % 5) / 4 - 0.5) * 2 * spread;
      const speedBias =
        vehicleType === 'trophy-truck'
          ? 1.1
          : vehicleType === 'expedition-van'
            ? -1.2
            : vehicleType === 'desert-bike'
              ? 0.5
              : 0;
      const baseSpeed = 23 + (i % 4) * 2.4 + speedBias;
      this.rivals.push({
        rig,
        vehicleType,
        halfWidth: dims.halfWidth,
        halfLength: dims.halfLength,
        z: -36 - i * 28,
        offsetX: laneX,
        velX: 0,
        steerRack: 0,
        steerAngle: 0,
        headingOffset: 0,
        yawRate: 0,
        slipAngle: 0,
        smoothedLatAccel: 0,
        roll: 0,
        rollVel: 0,
        targetOffsetX: laneX,
        laneTimer: 1.4 + (i % 4) * 0.65,
        baseSpeed,
        speed: baseSpeed,
        role: vehicleType === 'desert-bike' && i % 2 === 0 ? 'weaver' : roles[i % roles.length],
        aggroCooldown: 0,
        overtaken: false,
        nearMissed: false,
        bouncePhase: i * 1.4,
        y: 0,
        velY: 0,
        isAirborne: false,
        pitch: 0.012,
        boostTimer: 0,
        speedBoost: 0,
        seekTimer: 2.0 + (i % 4) * 1.4,
        likesJumps:
          vehicleType !== 'expedition-van' && (i % 10 === 1 || i % 10 === 4 || i % 10 === 8),
        barrelRollActive: false,
        barrelRollDir: 0,
        barrelRollAngle: 0,
        barrelRollStartAngle: 0,
        barrelRollProgress: 0,
        barrelRollDuration: 0.9,
        rampEdgeTilt: 0,
        rampEdgeTiltDir: 0,
      });
    }
  }

  private disposeInstancedChildren(group: THREE.Object3D | null): void {
    if (!group) return;
    group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        obj.dispose();
      }
    });
  }

  private clearDynamicEntities(): void {
    for (const b of this.boulders) this.scene.remove(b.group);
    this.boulders = [];
    for (const r of this.ramps) {
      this.scene.remove(r.group);
      this.disposeInstancedChildren(r.group);
    }
    this.ramps = [];
    for (const p of this.boostPads) this.scene.remove(p.mesh);
    this.boostPads = [];
    for (const pk of this.pickups) this.scene.remove(pk.group);
    this.pickups = [];
    for (const d of this.dustPool) {
      d.active = false;
      d.mesh.visible = false;
    }
    for (const db of this.debrisPool) {
      db.active = false;
      db.mesh.visible = false;
    }
    for (const sp of this.sparkPool) {
      sp.active = false;
      sp.mesh.visible = false;
    }
  }

  private resetWorldEntities(): void {
    this.clearDynamicEntities();
    this.lastSpawnZ = -48;

    // Reset 10-vehicle mixed rival pack (buggies, bikes, trophy trucks, trucks) in a freshly shuffled grid
    const isFreeRoam = this.currentMode === 'free-roam';
    const spread = (ROAD_HALF_WIDTH - 3.5) * 0.85;
    const gridSlots = shuffleArray(this.rivals.map((_, idx) => idx));
    for (let i = 0; i < this.rivals.length; i++) {
      const rv = this.rivals[i];
      const slot = gridSlots[i];
      rv.z = -34 - slot * 28;
      rv.offsetX = ((slot % 5) / 4 - 0.5) * 2 * spread + (Math.random() - 0.5) * 2.4;
      rv.offsetX = THREE.MathUtils.clamp(rv.offsetX, -ROAD_HALF_WIDTH + 3.2, ROAD_HALF_WIDTH - 3.2);
      rv.targetOffsetX = rv.offsetX;
      rv.velX = 0;
      rv.steerRack = 0;
      rv.steerAngle = 0;
      rv.headingOffset = 0;
      rv.yawRate = 0;
      rv.slipAngle = 0;
      rv.smoothedLatAccel = 0;
      rv.roll = 0;
      rv.rollVel = 0;
      rv.laneTimer = 1.2 + Math.random() * 1.8;
      const speedBias =
        rv.vehicleType === 'trophy-truck'
          ? 1.1
          : rv.vehicleType === 'expedition-van'
            ? -1.2
            : rv.vehicleType === 'desert-bike'
              ? 0.5
              : 0;
      rv.baseSpeed = 23 + (slot % 4) * 2.2 + speedBias;
      rv.speed = rv.baseSpeed;
      rv.aggroCooldown = 0;
      rv.overtaken = false;
      rv.nearMissed = false;
      const wx = trackCenterX(rv.z) + rv.offsetX;
      rv.y = roadHeightAt(rv.z);
      rv.velY = 0;
      rv.isAirborne = false;
      rv.pitch = 0.012;
      rv.boostTimer = 0;
      rv.speedBoost = 0;
      rv.seekTimer = 0.6 + Math.random() * 1.5;
      rv.barrelRollActive = false;
      rv.barrelRollDir = 0;
      rv.barrelRollAngle = 0;
      rv.barrelRollStartAngle = 0;
      rv.barrelRollProgress = 0;
      rv.barrelRollDuration = 0.9;
      rv.rampEdgeTilt = 0;
      rv.rampEdgeTiltDir = 0;
      rv.rig.shadowPlane.visible = true;
      rv.rig.root.position.set(wx, rv.y, rv.z);
      rv.rig.root.rotation.order = 'YXZ';
      rv.rig.root.rotation.set(0, Math.atan(trackSlopeX(rv.z)), 0);
      rv.rig.root.visible = !isFreeRoam && (this.phase !== 'title' || i < 2);
    }

    // Keep canyon road spotless during the title cutscene or free roam; seed full race highway for play
    if (this.phase !== 'title' && !isFreeRoam) {
      while (this.lastSpawnZ > this.playerZ - 360) {
        this.spawnNextSection();
      }
    }
  }

  private initTitleCutsceneStage(): void {
    const group = new THREE.Group();
    const rampAssets = {
      wedgeGeo: this.sharedRampGeo,
      deckGeo: this.sharedRampDeckGeo,
      slatGeo: this.sharedRampSlatGeo,
      railGeo: this.sharedRampRailGeo,
      poleGeo: this.sharedRampPoleGeo,
      flagGeo: this.sharedRampFlagGeo,
      baseGeo: this.sharedRampBaseGeo,
      deckMat: this.sharedRampMat,
      sideMat: this.sharedRampSideMat,
      slatMat: this.sharedRampSlatMat,
      railMat: this.sharedRampRailMat,
      poleMat: this.sharedRampPoleMat,
      flagMat: this.sharedRampFlagMat,
    };

    const rampZ = -24.0;
    const rampY = roadHeightAt(rampZ);
    const rampCx = trackCenterX(rampZ);

    const rampL = buildTitleRampGroup(rampAssets);
    rampL.position.set(rampCx + TITLE_RAMP_L_X, rampY, rampZ);
    group.add(rampL);

    const rampR = buildTitleRampGroup(rampAssets);
    rampR.position.set(rampCx + TITLE_RAMP_R_X, rampY, rampZ);
    group.add(rampR);

    batchStaticMeshes(group);
    group.traverse((obj) => {
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.frustumCulled = true;
      }
    });
    group.visible = this.phase === 'title';
    this.scene.add(group);
    this.titleStageGroup = group;
  }

  private spawnNextSection(): void {
    const gap = Math.max(28, 40 - Math.min(8, this.distance / 320));
    this.lastSpawnZ -= gap;
    const z = this.lastSpawnZ;
    const maxLane = ROAD_HALF_WIDTH - 3.5;
    const roll = Math.random();

    const inWaterDip = waterBasinAt(z).dipWeight > 0.15;
    const heartChanceEnd = this.integrity < this.maxIntegrity ? 0.88 : 0.80;
    if (roll < 0.25 && !inWaterDip) {
      // Open desert jump ramp (skip inside flooded water washes)
      const laneX = (Math.random() - 0.5) * (maxLane * 1.45);
      this.spawnRamp(z, laneX);
    } else if (roll < 0.46 && !inWaterDip) {
      // High-speed boost pad along an open stretch
      const laneX = (Math.random() - 0.5) * (maxLane * 1.5);
      this.spawnBoostPad(z, laneX);
    } else if (roll < 0.68 && !this.settings.unlimitedNitro) {
      // Nitro canister pickup floating cleanly over the highway
      const nitroX = (Math.random() - 0.5) * (maxLane * 1.6);
      this.spawnPickup('nitro', z, nitroX, 1.3);
    } else if (roll < heartChanceEnd) {
      // Small heart icon pickup restoring 1 armor/health point
      const heartX = (Math.random() - 0.5) * (maxLane * 1.6);
      this.spawnPickup('heart', z, heartX, 1.2);
    }
  }

  private spawnBoulder(z: number, offsetX: number, radius: number): void {
    const group = new THREE.Group();
    const rock = new THREE.Mesh(this.sharedBoulderGeo, this.sharedBoulderMat);
    rock.scale.set(radius * (0.95 + Math.random() * 0.3), radius * (0.72 + Math.random() * 0.28), radius * (0.95 + Math.random() * 0.3));
    rock.position.y = radius * 0.46;
    rock.rotation.set(Math.random() * 0.5, Math.random() * Math.PI * 2, Math.random() * 0.4);
    rock.castShadow = false;
    rock.receiveShadow = true;
    rock.matrixAutoUpdate = false;
    rock.updateMatrix();
    group.add(rock);

    const shadow = new THREE.Mesh(this.sharedShadowGeo, this.sharedShadowMat);
    shadow.position.y = 0.05;
    shadow.scale.setScalar(radius * 0.95);
    shadow.matrixAutoUpdate = false;
    shadow.updateMatrix();
    group.add(shadow);

    const wx = trackCenterX(z) + offsetX;
    group.position.set(wx, groundHeightAt(wx, z), z);
    group.matrixAutoUpdate = false;
    group.updateMatrix();
    this.scene.add(group);
    this.boulders.push({ group, z, offsetX, radius, active: true, nearMissed: false });
  }

  private spawnRamp(z: number, offsetX: number): void {
    const group = new THREE.Group();
    const wedge = new THREE.Mesh(this.sharedRampGeo, [this.sharedRampSideMat, this.sharedRampMat]);
    wedge.castShadow = false;
    wedge.receiveShadow = true;
    group.add(wedge);

    // Top deck chevron plane + steel ribbed tread slats & safety curb rails
    const rampPitch = Math.atan2(2.35, 7.4);
    const deck = new THREE.Mesh(this.sharedRampDeckGeo, this.sharedRampMat);
    deck.position.set(0, 1.21, 0);
    deck.receiveShadow = true;
    group.add(deck);

    for (let s = 0; s < 5; s++) {
      const t = (s + 0.5) / 5;
      const sz = THREE.MathUtils.lerp(3.2, -3.2, t);
      const sy = THREE.MathUtils.lerp(0.18, 2.22, t);
      const slat = new THREE.Mesh(this.sharedRampSlatGeo, this.sharedRampSlatMat);
      slat.position.set(0, sy, sz);
      slat.rotation.x = rampPitch;
      group.add(slat);
    }

    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(this.sharedRampRailGeo, this.sharedRampRailMat);
      rail.position.set(side * 2.46, 1.32, 0);
      rail.rotation.x = rampPitch;
      group.add(rail);
    }

    // Flanking amber flags with base brackets at ramp mouth
    for (const side of [-1, 1]) {
      const base = new THREE.Mesh(this.sharedRampBaseGeo, this.sharedRampPoleMat);
      base.position.set(side * 2.6, 0.1, 3.4);
      const pole = new THREE.Mesh(this.sharedRampPoleGeo, this.sharedRampPoleMat);
      pole.position.set(side * 2.6, 1.55, 3.4);
      const flag = new THREE.Mesh(this.sharedRampFlagGeo, this.sharedRampFlagMat);
      flag.position.set(side * 2.98, 2.75, 3.4);
      group.add(base, pole, flag);
    }

    const wx = trackCenterX(z) + offsetX;
    group.position.set(wx, roadHeightAt(z), z);
    group.rotation.y = Math.atan(trackSlopeX(z));
    batchStaticMeshes(group);
    group.traverse((obj) => {
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.frustumCulled = true;
      }
    });
    this.scene.add(group);
    this.ramps.push({ group, z, offsetX, halfW: 2.55, halfLen: 3.9, height: 2.35, active: true });
  }

  private spawnBoostPad(z: number, offsetX: number): void {
    const mesh = new THREE.Mesh(this.sharedBoostGeo, this.sharedBoostMat);
    const wx = trackCenterX(z) + offsetX;
    mesh.position.set(wx, roadHeightAt(z) + 0.08, z);
    mesh.rotation.y = Math.atan(trackSlopeX(z));
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.scene.add(mesh);
    this.boostPads.push({ mesh, z, offsetX, halfW: 2.35, halfLen: 5.5, active: true, triggered: false });
  }

  private spawnPickup(kind: 'nitro' | 'heart', z: number, offsetX: number, yOffset: number): void {
    const group = new THREE.Group();
    if (kind === 'nitro') {
      const body = new THREE.Mesh(this.sharedNitroBodyGeo, this.sharedNitroBodyMat);
      body.rotation.z = 0.22;
      body.matrixAutoUpdate = false;
      body.updateMatrix();
      const ringA = new THREE.Mesh(this.sharedNitroRingGeo, this.sharedNitroRingMat);
      ringA.rotation.x = Math.PI / 2;
      ringA.matrixAutoUpdate = false;
      ringA.updateMatrix();
      const ringB = new THREE.Mesh(this.sharedNitroRingGeo, this.sharedNitroRingMat);
      ringB.scale.setScalar(0.72);
      ringB.position.y = 0.22;
      ringB.rotation.z = 0.22;
      ringB.matrixAutoUpdate = false;
      ringB.updateMatrix();
      group.add(body, ringA, ringB);
    } else {
      const heart = new THREE.Mesh(this.sharedHeartGeo, this.sharedHeartMat);
      heart.matrixAutoUpdate = false;
      heart.updateMatrix();
      const ring = new THREE.Mesh(this.sharedHeartRingGeo, this.sharedHeartRingMat);
      ring.rotation.x = Math.PI / 2 - 0.32;
      ring.rotation.z = 0.25;
      ring.matrixAutoUpdate = false;
      ring.updateMatrix();
      group.add(heart, ring);
    }
    const wx = trackCenterX(z) + offsetX;
    group.position.set(wx, roadHeightAt(z) + yOffset, z);
    this.scene.add(group);
    this.pickups.push({
      group,
      kind,
      z,
      offsetX,
      yOffset,
      active: true,
      spinPhase: Math.random() * Math.PI * 2,
    });
  }

  private spawnDust(
    x: number,
    y: number,
    z: number,
    scale: number,
    vx: number,
    vy: number,
    vz: number,
    opacity = 0.52,
    isSplash = false
  ): void {
    if (this.isMobile60FpsActive() && !isSplash) {
      this.dustThrottleToggle = !this.dustThrottleToggle;
      if (this.dustThrottleToggle) return;
    }
    for (let i = 0; i < this.dustPool.length; i++) {
      const p = this.dustPool[i];
      if (!p.active) {
        p.active = true;
        p.age = 0;
        p.seed = Math.random() * 50.0;
        p.life = isSplash ? 0.44 + Math.random() * 0.24 : 0.72 + Math.random() * 0.42;
        p.vx = vx + (Math.random() - 0.5) * (isSplash ? 2.6 : 1.8);
        p.vy = vy + Math.random() * (isSplash ? 1.8 : 1.1);
        p.vz = vz + (Math.random() - 0.5) * 1.6;
        p.startScale = scale;
        p.endScale = scale * (isSplash ? 2.3 : 3.2);
        p.baseOpacity = opacity;
        p.isSplash = isSplash;
        p.mesh.position.set(x, y, z);
        p.mesh.scale.set(scale * 1.15, scale * 0.92, 1);
        p.mesh.quaternion.copy(this.camera.quaternion);
        p.mesh.visible = true;
        p.mat.uniforms.uAge.value = 0;
        p.mat.uniforms.uOpacity.value = 0;
        p.mat.uniforms.uSeed.value = p.seed;
        p.mat.uniforms.uIsSplash.value = isSplash ? 1.0 : 0.0;
        return;
      }
    }
  }

  private spawnDebrisBurst(x: number, y: number, z: number, count: number, colorHex: number): void {
    let spawned = 0;
    this.sharedDebrisMat.color.setHex(colorHex);
    for (let i = 0; i < this.debrisPool.length && spawned < count; i++) {
      const d = this.debrisPool[i];
      if (!d.active) {
        d.active = true;
        d.age = 0;
        d.life = 0.55 + Math.random() * 0.45;
        d.vx = (Math.random() - 0.5) * 18;
        d.vy = 5 + Math.random() * 11;
        d.vz = (Math.random() - 0.5) * 14;
        d.rx = (Math.random() - 0.5) * 14;
        d.ry = (Math.random() - 0.5) * 14;
        d.mesh.position.set(x, y, z);
        d.mesh.scale.setScalar(0.55 + Math.random() * 0.9);
        d.mesh.visible = true;
        spawned++;
      }
    }
  }

  private getVehicleHalfWidth(): number {
    switch (this.settings.vehicleType) {
      case 'trophy-truck':
        return 1.28;
      case 'expedition-van':
        return 1.22;
      case 'desert-bike':
        return 0.52;
      default:
        return 1.15;
    }
  }

  private spawnSparkBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    biasVx = 0,
    biasVz = 0,
    directional = false
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.sparkPool.length && spawned < count; i++) {
      const sp = this.sparkPool[i];
      if (!sp.active) {
        sp.active = true;
        sp.age = 0;
        sp.life = 0.16 + Math.random() * 0.22;
        sp.vx = biasVx + (Math.random() - 0.5) * (directional ? 10.5 : 14);
        sp.vy = (directional ? 1.6 : 2.5) + Math.random() * (directional ? 6.4 : 8.5);
        sp.vz = directional
          ? biasVz + (Math.random() - 0.5) * 10.5
          : biasVz + 2 + Math.random() * 10;
        sp.mesh.position.set(
          x + (Math.random() - 0.5) * 0.25,
          y + (Math.random() - 0.5) * 0.25,
          z + (Math.random() - 0.5) * 0.45
        );
        sp.mesh.scale.set(1, 1, 0.7 + Math.random() * 0.9);
        sp.mesh.lookAt(
          sp.mesh.position.x + sp.vx,
          sp.mesh.position.y + sp.vy,
          sp.mesh.position.z + sp.vz
        );
        sp.mesh.visible = true;
        spawned++;
      }
    }
  }

  /**
   * Shared heading-first rally bicycle + inertia + 2nd-order suspension roll + wall deflection physics
   * used identically by both the player vehicle and every rival vehicle.
   */
  private stepLateralChassis(
    state: LateralChassisState,
    steerInput: number,
    speed: number,
    isBoosting: boolean,
    isAirborne: boolean,
    sensitivity: number,
    dt: number
  ): { latAccel: number; hitWallSide: number; hitWallVel: number } {
    const prevVelX = state.velX;
    const groundGrip = isAirborne ? 0.14 : 1.0;

    // 1. Progressive front steering rack
    const rackRate = steerInput !== 0 ? 7.8 : 10.5;
    state.steerRack = THREE.MathUtils.damp(state.steerRack, steerInput, rackRate, dt);
    state.steerAngle = -state.steerRack * 0.46;

    // 2. Yaw inertia & self-aligning caster torque (scale steer torque down when stopped)
    const maxHeading = 0.56;
    const lowSpeedSteer = THREE.MathUtils.clamp(speed / 10, 0, 1);
    const speedFactor = THREE.MathUtils.clamp(speed / 36, 0.72, 1.3);
    const steerTorque = state.steerRack * (13.2 * sensitivity * speedFactor * lowSpeedSteer) * (isAirborne ? 0.25 : 1.0);
    const alignStiffness = steerInput === 0 || speed < 2 ? 15.2 : 10.2;
    const selfAlignTorque = -state.headingOffset * alignStiffness * (isAirborne ? 0.25 : 1.0);
    const yawDamping = steerInput === 0 || speed < 2 ? 7.6 : 7.2;
    const yawAccel = steerTorque + selfAlignTorque - state.yawRate * yawDamping;
    state.yawRate += yawAccel * dt;
    state.headingOffset += state.yawRate * dt;

    if (speed < 0.8) {
      state.yawRate = THREE.MathUtils.damp(state.yawRate, 0, 14, dt);
      state.headingOffset = THREE.MathUtils.damp(state.headingOffset, 0, 10, dt);
    }

    if (Math.abs(state.headingOffset) > maxHeading) {
      state.headingOffset = Math.sign(state.headingOffset) * maxHeading;
      if (Math.sign(state.yawRate) === Math.sign(state.headingOffset)) {
        state.yawRate *= 0.25;
      }
    }

    // 3. Sandy tire lateral grip pulling travel vector behind chassis nose
    const desiredVelX = Math.sin(state.headingOffset) * speed * 1.12;
    const tireGrip = (isBoosting ? 4.1 : 5.2) * groundGrip;
    state.velX = THREE.MathUtils.damp(state.velX, desiredVelX, tireGrip, dt);
    state.offsetX += state.velX * dt;

    const velAngle = Math.asin(THREE.MathUtils.clamp(state.velX / Math.max(speed, 12), -0.85, 0.85));
    state.slipAngle = THREE.MathUtils.clamp(state.headingOffset - velAngle, -0.5, 0.5);
    const rawLatAccel = THREE.MathUtils.clamp((state.velX - prevVelX) / Math.max(dt, 0.008), -42, 42);
    state.smoothedLatAccel = THREE.MathUtils.damp(state.smoothedLatAccel, rawLatAccel, 9.0, dt);
    const latAccel = state.smoothedLatAccel;

    // 4. Canyon wall glancing deflection
    let hitWallSide = 0;
    let hitWallVel = 0;
    const maxOffset = ROAD_HALF_WIDTH - 1.5;
    if (Math.abs(state.offsetX) > maxOffset) {
      hitWallSide = Math.sign(state.offsetX);
      hitWallVel = Math.abs(state.velX);
      state.offsetX = hitWallSide * maxOffset;
      state.velX = -hitWallSide * Math.max(3.5, Math.abs(state.velX) * 0.32);
      if (Math.sign(state.headingOffset) === hitWallSide) {
        state.headingOffset = -hitWallSide * 0.12;
        state.yawRate = -hitWallSide * 2.2;
      }
    }

    // 5. Critically damped 2nd-order suspension roll spring
    const targetRoll = THREE.MathUtils.clamp(latAccel * 0.0036 + state.slipAngle * 0.1, -0.14, 0.14);
    const rollStiffness = 38.0;
    const rollDamping = 12.2;
    const rollAccel = (targetRoll - state.roll) * rollStiffness - state.rollVel * rollDamping;
    state.rollVel += rollAccel * dt;
    state.roll = THREE.MathUtils.clamp(state.roll + state.rollVel * dt, -0.16, 0.16);

    return { latAccel, hitWallSide, hitWallVel };
  }

  private pushCallout(label: string, points: string, tone: HudCallout['tone']): void {
    this.currentCallout = {
      id: this.calloutIdCounter++,
      label,
      points,
      tone,
    };
    this.calloutTimer = 1.35;
  }

  public startGame(
    spawnConfig?: { x: number; y: number; z: number; speed?: number; distance?: number },
    mode?: GameMode
  ): void {
    this.audio.unlock();
    this.audio.playClick();
    if (this.platform.isMobile) {
      tryLockLandscapeOrientation();
    }
    this.phase = 'playing';
    this.currentMode = mode ?? 'normal';
    this.elapsedRunTime = 0;

    const isFreeRoam = this.currentMode === 'free-roam';
    const isMountainPass = this.currentMode === 'mountain-pass';
    if (this.camera) {
      this.camera.far = isMountainPass ? 2600 : 1100;
      this.camera.updateProjectionMatrix();
    }
    atmosphereUniforms.freeRoam.value = isFreeRoam || isMountainPass ? 1 : 0;
    atmosphereUniforms.mountainPass.value = isMountainPass ? 1 : 0;
    if (isMountainPass) {
      this.stormBlend = this.settings.sandstorm ? 1 : 0;
      this.volcanicBlend = 0;
      this.oasisBlend = 0;
    }
    this.world.group.visible = !isFreeRoam && !isMountainPass;
    if (this.farGround) this.farGround.visible = !isFreeRoam && !isMountainPass;
    if (this.horizonGroup) this.horizonGroup.visible = !isFreeRoam && !isMountainPass;
    if (this.freeRoamWorld) {
      this.freeRoamWorld.group.visible = isFreeRoam;
    }
    if (this.mountainPassWorld) {
      this.mountainPassWorld.group.visible = isMountainPass;
      if (isMountainPass) this.mountainPassWorld.reset();
    }

    if (spawnConfig) {
      this.playerZ = spawnConfig.z;
      this.playerWorldX = spawnConfig.x;
      this.playerOffsetX =
        spawnConfig.x - (isMountainPass ? mountainPassCenterX(spawnConfig.z) : trackCenterX(spawnConfig.z));
      this.playerY = spawnConfig.y;
      this.playerSpeed = spawnConfig.speed ?? (isFreeRoam || isMountainPass ? 0 : 24);
      this.distance = spawnConfig.distance ?? Math.abs(spawnConfig.z);
      this.lastSpawnZ = spawnConfig.z;
    } else if (isFreeRoam) {
      this.playerZ = 0;
      this.playerOffsetX = 0;
      this.playerWorldX = 0;
      this.playerY = freeRoamGroundHeight(0, 0);
      this.playerSpeed = 0;
      this.distance = 0;
      this.lastSpawnZ = 0;
    } else if (isMountainPass) {
      this.playerZ = 0;
      this.playerOffsetX = 0;
      this.playerWorldX = mountainPassCenterX(0);
      this.playerY = mountainPassGroundHeight(this.playerWorldX, 0);
      this.playerSpeed = 0;
      this.distance = 0;
      this.lastSpawnZ = 0;
    } else {
      this.playerZ = 0;
      this.playerOffsetX = 0;
      this.playerWorldX = trackCenterX(0);
      this.playerY = roadHeightAt(0);
      this.playerSpeed = 24;
      this.distance = 0;
      this.lastSpawnZ = 0;
    }
    this.topSpeed = this.playerSpeed;
    this.playerVelX = 0;
    this.playerVelY = 0;
    this.steerRack = 0;
    this.headingOffset = 0;
    this.yawRate = 0;
    this.slipAngle = 0;
    this.playerSteerAngle = 0;
    this.playerYaw = isFreeRoam
      ? 0
      : isMountainPass
        ? Math.atan(mountainPassSlopeX(this.playerZ))
        : Math.atan(trackSlopeX(this.playerZ));
    this.playerPitch = 0;
    this.playerRoll = 0;
    this.rollVel = 0;
    this.pitchVel = 0;
    this.freeVelX = 0;
    this.freeVelZ = 0;
    this.freeYawRate = 0;
    this.camRoll = 0;
    this.isAirborne = false;
    this.currentAirTime = 0;
    this.totalAirTime = 0;
    this.barrelRollActive = false;
    this.barrelRollDir = 0;
    this.barrelRollAngle = 0;
    this.barrelRollStartAngle = 0;
    this.barrelRollProgress = 0;
    this.barrelRollDuration = 0.9;
    this.rampEdgeTilt = 0;
    this.rampEdgeTiltDir = 0;
    this.score = 0;
    this.nitro = this.settings.unlimitedNitro ? 100 : 75;
    this.isBoosting = false;
    this.boostPadTimer = 0;
    this.integrity = this.maxIntegrity;
    this.invulnTimer = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.overtakes = 0;
    this.shakeIntensity = 0;
    this.scrapeSoundCooldown = 0;
    this.smoothedLatAccel = 0;
    this.currentCallout = null;
    this.calloutTimer = 0;
    this.chunkSeedCounter = 10;

    this.keys.left = false;
    this.keys.right = false;
    this.keys.up = false;
    this.keys.down = false;
    this.keys.boost = false;
    this.keys.handbrake = false;
    this.motionBlurStrength = 0;
    resetBackfireState(this.backfireState);
    this.exhaustStuntMode = 'none';
    this.backfireIntensity = 0;
    this.revNormalized = 0;
    this.touchSteer = 0;
    this.touchAccel = false;
    this.touchBrake = false;
    this.touchBoost = false;
    this.resetCameraOrbit();

    this.world.reset();
    this.resetWorldEntities();
    if (isFreeRoam || isMountainPass) {
      this.clearDynamicEntities();
      for (const rv of this.rivals) {
        rv.rig.root.visible = false;
      }
      this.clearMountainPassAiBikers();
      this.mpBikerSpawnTimer = 3.8;
      if (isMountainPass) {
        this.nitro = 0;
        this.isBoosting = false;
        if (this.mountainPassWorld) {
          this.mountainPassWorld.update(
            this.simTime,
            this.playerWorldX,
            this.playerZ,
            this.nightBlend,
            this.stormBlend,
            this.cHeadlightPos,
            this.cHeadlightDir,
            0.016
          );
        }
      }
    } else if (spawnConfig) {
      this.world.update(this.playerZ, () => this.chunkSeedCounter++, 0.016);
      while (this.lastSpawnZ > this.playerZ - 360) {
        this.spawnNextSection();
      }
    }
    if (this.titleStageGroup) this.titleStageGroup.visible = false;
    this.callbacks.onTitleFade?.(0);
    this.titleLastLoopFade = 0;
    this.playerRig.root.position.set(this.playerWorldX, this.playerY, this.playerZ);
    this.playerRig.root.rotation.order = 'YXZ';
    this.playerRig.root.rotation.set(0, this.playerYaw, 0);
    this.playerRig.root.visible = true;
    this.camPos.set(
      this.playerWorldX + Math.sin(this.playerYaw) * 10.6,
      this.playerY + 4.4,
      this.playerZ + Math.cos(this.playerYaw) * 10.6
    );
    this.camLook.set(
      this.playerWorldX - Math.sin(this.playerYaw) * 14,
      this.playerY + 1.4,
      this.playerZ - Math.cos(this.playerYaw) * 14
    );
    if (this.camera) {
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
    }
    for (const rv of this.rivals) {
      rv.rig.root.rotation.order = 'XYZ';
      rv.rig.root.visible = !isFreeRoam && !isMountainPass;
    }
    this.applyStormAtmosphere();
    this.audio.stopTitleCutsceneAudio();
    this.resetAudioTracking();
    this.audio.setPlayerVehicle(this.getEffectiveAudioVehicleType());
    this.audio.setZone(this.getActiveAudioZone());
    this.audio.setDrivingActive(true);
    this.lastFrameMs = performance.now();
    this.emitHud();
  }

  public pauseGame(): void {
    if (this.phase !== 'playing') return;
    this.audio.playClick();
    this.phase = 'paused';
    this.isOrbitDragging = false;
    this.orbitPointerId = null;
    if (this.renderer?.domElement) this.renderer.domElement.style.cursor = 'grab';
    this.resetAudioTracking();
    this.audio.setDrivingActive(false);
    this.emitHud();
  }

  public resumeGame(): void {
    if (this.phase !== 'paused') return;
    this.audio.unlock();
    this.audio.playClick();
    this.phase = 'playing';
    this.lastFrameMs = performance.now();
    this.audio.setPlayerVehicle(this.getEffectiveAudioVehicleType());
    this.audio.setZone(this.getActiveAudioZone());
    this.audio.setDrivingActive(true);
    this.emitHud();
  }

  public togglePause(): void {
    if (this.phase === 'playing') this.pauseGame();
    else if (this.phase === 'paused') this.resumeGame();
  }

  public setGameMode(mode: GameMode): void {
    this.currentMode = mode;
    const isFreeRoam = mode === 'free-roam';
    const isMountainPass = mode === 'mountain-pass';
    if (this.camera) {
      this.camera.far = isMountainPass ? 2600 : 1100;
      this.camera.updateProjectionMatrix();
    }
    atmosphereUniforms.freeRoam.value = isFreeRoam || isMountainPass ? 1 : 0;
    atmosphereUniforms.mountainPass.value = isMountainPass ? 1 : 0;
    if (isMountainPass) {
      this.stormBlend = this.settings.sandstorm ? 1 : 0;
      this.volcanicBlend = 0;
      this.oasisBlend = 0;
      this.isBoosting = false;
      this.keys.boost = false;
      this.touchBoost = false;
      this.mpBikerSpawnTimer = 3.8;
    } else {
      this.clearMountainPassAiBikers();
    }
    this.world.group.visible = !isFreeRoam && !isMountainPass;
    if (this.farGround) this.farGround.visible = !isFreeRoam && !isMountainPass;
    if (this.horizonGroup) this.horizonGroup.visible = !isFreeRoam && !isMountainPass;
    if (this.freeRoamWorld) {
      this.freeRoamWorld.group.visible = isFreeRoam;
    }
    if (this.mountainPassWorld) {
      this.mountainPassWorld.group.visible = isMountainPass;
    }
    if (isFreeRoam || isMountainPass) {
      this.clearDynamicEntities();
      for (const rv of this.rivals) {
        rv.rig.root.visible = false;
      }
      this.applyStormAtmosphere();
    }
    this.resetAudioTracking();
    this.audio.setZone(this.getActiveAudioZone());
    this.emitHud();
  }

  public quitToTitle(): void {
    this.audio.playClick();
    this.phase = 'title';
    this.currentMode = 'normal';
    if (this.camera) {
      this.camera.far = 1100;
      this.camera.updateProjectionMatrix();
    }
    atmosphereUniforms.freeRoam.value = 0;
    atmosphereUniforms.mountainPass.value = 0;
    this.titleCutsceneTime = 0;
    this.titleLandSparkedL = false;
    this.titleLandSparkedR = false;
    this.titleLastLoopFade = -1;
    this.resetCameraOrbit();
    this.resetAudioTracking();
    this.audio.setDrivingActive(false);
    this.clearRemotePlayers();
    this.clearMountainPassAiBikers();
    this.world.group.visible = true;
    if (this.farGround) this.farGround.visible = true;
    if (this.horizonGroup) this.horizonGroup.visible = true;
    if (this.freeRoamWorld) {
      this.freeRoamWorld.group.visible = false;
    }
    if (this.mountainPassWorld) {
      this.mountainPassWorld.group.visible = false;
    }
    this.playerZ = 0;
    this.playerOffsetX = 0;
    this.playerSpeed = 0;
    this.playerVelX = 0;
    this.playerVelY = 0;
    this.isAirborne = false;
    this.barrelRollActive = false;
    this.barrelRollDir = 0;
    this.barrelRollAngle = 0;
    this.barrelRollStartAngle = 0;
    this.barrelRollProgress = 0;
    this.rampEdgeTilt = 0;
    this.rampEdgeTiltDir = 0;
    this.playerRig.shadowPlane.visible = true;
    resetBackfireState(this.backfireState);
    this.exhaustStuntMode = 'none';
    this.backfireIntensity = 0;
    this.revNormalized = 0;
    this.playerRig.root.visible = true;
    if (this.titleStageGroup) this.titleStageGroup.visible = true;
    this.world.reset();
    this.resetWorldEntities();
    this.stepTitleShowcase(0.016);
    this.emitHud();
  }

  private createVehicleRig(
    modelTier: BuggyModelTier,
    vehicleType: VehicleType | undefined,
    livery: BuggyLivery,
    isPlayer: boolean
  ): BuggyRig {
    if (modelTier === 'high') {
      return createHighCoupeRig(livery, this.textures, isPlayer);
    }
    if (vehicleType === 'trophy-truck') {
      return createTrophyTruckRig(livery, this.textures, isPlayer);
    }
    if (vehicleType === 'expedition-van') {
      return createExpeditionVanRig(livery, this.textures, isPlayer);
    }
    if (vehicleType === 'desert-bike') {
      return createDesertBikeRig(livery, this.textures, isPlayer);
    }
    return createBuggyRig(livery, this.textures, isPlayer);
  }

  private buildPlayerRig(livery: BuggyLivery): BuggyRig {
    return this.createVehicleRig(this.settings.modelTier, this.settings.vehicleType, livery, true);
  }

  public setShowroomMode(active: boolean): void {
    this.showroomMode = active;
    if (active) {
      this.isOrbitDragging = false;
      this.orbitPointerId = null;
      this.showroomAutoSpin = true;
      this.showroomDist =
        this.settings.vehicleType === 'expedition-van'
          ? 8.5
          : this.settings.vehicleType === 'trophy-truck'
            ? 8.1
            : this.settings.vehicleType === 'desert-bike'
              ? 6.4
              : 7.3;
      if (this.renderer?.domElement) {
        this.renderer.domElement.style.cursor = 'grab';
      }
    } else {
      this.isOrbitDragging = false;
      this.orbitPointerId = null;
    }
  }

  public setShowroomAutoSpin(active: boolean): void {
    this.showroomAutoSpin = active;
  }

  public resetShowroomCamera(): void {
    this.showroomYaw = -0.68;
    this.showroomPitch = 0.22;
    this.showroomDist =
      this.settings.vehicleType === 'expedition-van'
        ? 8.5
        : this.settings.vehicleType === 'trophy-truck'
          ? 8.1
          : this.settings.vehicleType === 'desert-bike'
            ? 6.4
            : 7.3;
  }

  private applyCinemaGrade(): void {
    if (!this.renderer || !this.settings.useCinemaPreset) return;
    const preset = getCinemaPreset(this.settings.cinemaPreset);
    const grade = blendCinemaGrade(preset, this.nightBlend);
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = grade.exposure;
    if (this.cinemaPass) {
      this.cinemaPass.enabled = true;
      this.cinemaPass.uniforms.uContrast.value = preset.contrast;
      this.cinemaPass.uniforms.uSaturation.value = preset.saturation;
      this.cinemaPass.uniforms.uVignette.value = preset.vignette;
      this.cinemaPass.uniforms.uHighlights.value.set(
        grade.highlights.r,
        grade.highlights.g,
        grade.highlights.b
      );
      this.cinemaPass.uniforms.uShadows.value.set(
        grade.shadows.r,
        grade.shadows.g,
        grade.shadows.b
      );
      this.cinemaPass.uniforms.uProtectWarm.value =
        preset.protectWarmNightEmissives ? this.nightBlend : 0.0;
    }
  }

  private applyToneMappingMode(): void {
    if (!this.renderer) return;

    if (this.settings.useCinemaPreset) {
      if (this.acesPass) {
        this.acesPass.enabled = false;
      }
      this.applyCinemaGrade();
      return;
    }

    if (this.cinemaPass) {
      this.cinemaPass.enabled = false;
    }

    const enabled = !!this.settings.toneMappingEnabled;
    if (!enabled) {
      if (this.acesPass) {
        this.acesPass.enabled = false;
      }
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 0.92;
      return;
    }

    const mode = this.settings.toneMappingMode || 'aces';
    const useComposerAces = Boolean(
      this.acesPass &&
        this.composer &&
        !this.isMobile60FpsActive() &&
        (!this.isSoftwareGl || this.isHybridRtActive())
    );

    if (mode === 'aces') {
      if (useComposerAces && this.acesPass) {
        this.acesPass.enabled = true;
        this.renderer.toneMapping = THREE.NoToneMapping;
        this.renderer.toneMappingExposure = 1.0;
      } else {
        if (this.acesPass) this.acesPass.enabled = false;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.08;
      }
      return;
    }

    if (this.acesPass) {
      this.acesPass.enabled = false;
    }
    this.renderer.toneMappingExposure = 1.0;
    switch (mode) {
      case 'agx':
        this.renderer.toneMapping = THREE.AgXToneMapping;
        break;
      case 'neutral':
        this.renderer.toneMapping = THREE.NeutralToneMapping;
        break;
      case 'cineon':
        this.renderer.toneMapping = THREE.CineonToneMapping;
        break;
      case 'reinhard':
        this.renderer.toneMapping = THREE.ReinhardToneMapping;
        break;
      default:
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 0.92;
        break;
    }
  }

  private switchGpuPreference(useDedicatedGpu: boolean): void {
    if (this.disposed || this.isSwitchingGpu) return;
    this.isSwitchingGpu = true;
    try {
      // Create replacement WebGLRenderer BEFORE tearing down the active scene so failure never blanks the app
      const created = this.createWebGLRendererWithFallback(useDedicatedGpu);
      if (!created) {
        return;
      }

      const snap = {
        phase: this.phase,
        simTime: this.simTime,
        elapsedRunTime: this.elapsedRunTime,
        distance: this.distance,
        score: this.score,
        nitro: this.nitro,
        integrity: this.integrity,
        invulnTimer: this.invulnTimer,
        combo: this.combo,
        comboTimer: this.comboTimer,
        overtakes: this.overtakes,
        totalAirTime: this.totalAirTime,
        currentAirTime: this.currentAirTime,
        topSpeed: this.topSpeed,
        isAirborne: this.isAirborne,
        barrelRollActive: this.barrelRollActive,
        barrelRollDir: this.barrelRollDir,
        barrelRollAngle: this.barrelRollAngle,
        barrelRollStartAngle: this.barrelRollStartAngle,
        barrelRollProgress: this.barrelRollProgress,
        barrelRollDuration: this.barrelRollDuration,
        rampEdgeTilt: this.rampEdgeTilt,
        rampEdgeTiltDir: this.rampEdgeTiltDir,
        isBoosting: this.isBoosting,
        boostPadTimer: this.boostPadTimer,
        playerZ: this.playerZ,
        playerOffsetX: this.playerOffsetX,
        playerWorldX: this.playerWorldX,
        playerY: this.playerY,
        playerVelX: this.playerVelX,
        playerVelY: this.playerVelY,
        playerSpeed: this.playerSpeed,
        playerYaw: this.playerYaw,
        playerPitch: this.playerPitch,
        playerRoll: this.playerRoll,
        playerSteerAngle: this.playerSteerAngle,
        steerRack: this.steerRack,
        headingOffset: this.headingOffset,
        yawRate: this.yawRate,
        slipAngle: this.slipAngle,
        rollVel: this.rollVel,
        smoothedLatAccel: this.smoothedLatAccel,
        camRoll: this.camRoll,
        stormBlend: this.stormBlend,
        volcanicBlend: this.volcanicBlend,
        oasisBlend: this.oasisBlend,
        nightBlend: this.nightBlend,
        camPos: this.camPos.clone(),
        camLook: this.camLook.clone(),
        camFov: this.camFov,
        remoteSnapshots: Array.from(this.remotePlayers.values()).map((rp) => ({ ...rp.target })),
      };

      this.disposeSceneResources(true);
      this.webglError = null;
      this.initScene(created);

      // Restore live run state seamlessly across the renderer swap
      this.phase = snap.phase;
      this.simTime = snap.simTime;
      this.elapsedRunTime = snap.elapsedRunTime;
      this.distance = snap.distance;
      this.score = snap.score;
      this.nitro = snap.nitro;
      this.integrity = snap.integrity;
      this.invulnTimer = snap.invulnTimer;
      this.combo = snap.combo;
      this.comboTimer = snap.comboTimer;
      this.overtakes = snap.overtakes;
      this.totalAirTime = snap.totalAirTime;
      this.currentAirTime = snap.currentAirTime;
      this.topSpeed = snap.topSpeed;
      this.isAirborne = snap.isAirborne;
      this.barrelRollActive = snap.barrelRollActive;
      this.barrelRollDir = snap.barrelRollDir;
      this.barrelRollAngle = snap.barrelRollAngle;
      this.barrelRollStartAngle = snap.barrelRollStartAngle;
      this.barrelRollProgress = snap.barrelRollProgress;
      this.barrelRollDuration = snap.barrelRollDuration;
      this.rampEdgeTilt = snap.rampEdgeTilt;
      this.rampEdgeTiltDir = snap.rampEdgeTiltDir;
      this.isBoosting = snap.isBoosting;
      this.boostPadTimer = snap.boostPadTimer;
      this.playerZ = snap.playerZ;
      this.playerOffsetX = snap.playerOffsetX;
      this.playerWorldX = snap.playerWorldX;
      this.playerY = snap.playerY;
      this.playerVelX = snap.playerVelX;
      this.playerVelY = snap.playerVelY;
      this.playerSpeed = snap.playerSpeed;
      this.playerYaw = snap.playerYaw;
      this.playerPitch = snap.playerPitch;
      this.playerRoll = snap.playerRoll;
      this.playerSteerAngle = snap.playerSteerAngle;
      this.steerRack = snap.steerRack;
      this.headingOffset = snap.headingOffset;
      this.yawRate = snap.yawRate;
      this.slipAngle = snap.slipAngle;
      this.rollVel = snap.rollVel;
      this.smoothedLatAccel = snap.smoothedLatAccel;
      this.camRoll = snap.camRoll;
      this.stormBlend = snap.stormBlend;
      this.volcanicBlend = snap.volcanicBlend;
      this.oasisBlend = snap.oasisBlend;
      this.nightBlend = snap.nightBlend;
      this.camPos.copy(snap.camPos);
      this.camLook.copy(snap.camLook);
      this.camFov = snap.camFov;

      if (this.phase !== 'title') {
        if (this.titleStageGroup) this.titleStageGroup.visible = false;
        const isFreeRoam = this.currentMode === 'free-roam';
        const isMountainPass = this.currentMode === 'mountain-pass';
        this.world.group.visible = !isFreeRoam && !isMountainPass;
        if (this.farGround) this.farGround.visible = !isFreeRoam && !isMountainPass;
        if (this.horizonGroup) this.horizonGroup.visible = !isFreeRoam && !isMountainPass;
        if (this.freeRoamWorld) this.freeRoamWorld.group.visible = isFreeRoam;
        if (this.mountainPassWorld) this.mountainPassWorld.group.visible = isMountainPass;
        if (isMountainPass) {
          this.mountainPassWorld?.update(
            this.simTime,
            this.playerWorldX,
            this.playerZ,
            this.nightBlend,
            this.stormBlend,
            this.cHeadlightPos,
            this.cHeadlightDir,
            0.016
          );
        } else if (!isFreeRoam) {
          this.world.update(this.playerZ, () => this.chunkSeedCounter++, 0.016);
          this.lastSpawnZ = this.playerZ - 48;
          while (this.lastSpawnZ > this.playerZ - 360) {
            this.spawnNextSection();
          }
        }
        this.playerRig.root.position.set(this.playerWorldX, this.playerY, this.playerZ);
        this.playerRig.root.rotation.set(0, this.playerYaw, 0);
        this.playerRig.setCockpitView(this.settings.cameraMode === 'cockpit');
        this.camera.position.copy(this.camPos);
        this.camera.fov = this.camFov;
        this.camera.lookAt(this.camLook);
        this.camera.updateProjectionMatrix();
      }

      for (const remoteSnap of snap.remoteSnapshots) {
        this.updateRemotePlayer(remoteSnap);
      }

      this.handleResize();
      this.applyStormAtmosphere();
      resetFpsTrackerState(this.fpsTracker, performance.now());

      this.renderer.info.reset();
      if (this.composer && !this.isMobile60FpsActive() && (!this.isSoftwareGl || this.isHybridRtActive())) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
      this.emitHud();
    } finally {
      this.isSwitchingGpu = false;
    }
  }

  public updateSettings(partial: Partial<GameSettings>): void {
    const prevLivery = this.settings.liveryId;
    const prevCustomColor = this.settings.customColor;
    const prevModelTier = this.settings.modelTier;
    const prevVehicleType = this.settings.vehicleType ?? 'buggy';
    const prevShowFps = this.settings.showFps;
    const prevUseDedicatedGpu = !!this.settings.useDedicatedGpu;
    const prevMobileOverride = this.settings.mobileQualityOverride || 'auto';
    const prevMobile60Fps = Boolean(this.settings.mobile60fps);
    const prevUseCinemaPreset = !!this.settings.useCinemaPreset;
    const prevCinemaPreset = this.settings.cinemaPreset;

    if (partial.mobile60fps === true && !prevMobile60Fps) {
      this.desktopEffectsBackup = {
        betterReflections: Boolean(this.settings.betterReflections),
        foliage3d: Boolean(this.settings.foliage3d),
        hybridRtPipeline: Boolean(this.settings.hybridRtPipeline),
      };
    }

    const merged = { ...this.settings, ...partial };
    if (partial.mobile60fps === false && prevMobile60Fps) {
      const backup = this.desktopEffectsBackup;
      if (partial.betterReflections === undefined) {
        merged.betterReflections = backup?.betterReflections ?? true;
      }
      if (partial.foliage3d === undefined) {
        merged.foliage3d = backup?.foliage3d ?? true;
      }
      if (partial.hybridRtPipeline === undefined) {
        merged.hybridRtPipeline = backup?.hybridRtPipeline ?? Boolean(this.settings.hybridRtPipeline);
      }
    }
    // Enforce strict one-way mutual exclusivity inside the engine too
    if (partial.useCinemaPreset === true) {
      merged.useCinemaPreset = true;
      merged.toneMappingEnabled = false;
    } else if (partial.toneMappingEnabled === true) {
      merged.toneMappingEnabled = true;
      merged.useCinemaPreset = false;
    }
    this.settings = merged;
    if (!merged.mobile60fps) {
      this.desktopEffectsBackup = {
        betterReflections: Boolean(merged.betterReflections),
        foliage3d: Boolean(merged.foliage3d),
        hybridRtPipeline: Boolean(merged.hybridRtPipeline),
      };
    }

    if (
      !!this.settings.useCinemaPreset !== prevUseCinemaPreset ||
      this.settings.cinemaPreset !== prevCinemaPreset
    ) {
      resetCinemaPacer(this.cinemaPacer);
      resetFpsTrackerState(this.fpsTracker, performance.now());
    }

    if (partial.showFps && !prevShowFps) {
      resetFpsTrackerState(this.fpsTracker, performance.now());
      if (this.gpuInfo) {
        this.callbacks.onGpuInfoUpdate?.(this.gpuInfo);
      }
      this.applyRenderProfile();
    }
    const presetOrQualityChanged =
      (partial.mobileQualityOverride !== undefined &&
        partial.mobileQualityOverride !== prevMobileOverride) ||
      (partial.mobile60fps !== undefined && Boolean(partial.mobile60fps) !== prevMobile60Fps);
    if (presetOrQualityChanged) {
      if (this.settings.mobile60fps === false || (partial.mobile60fps === true && !prevMobile60Fps)) {
        this.drsScale = MOBILE_60FPS_DRS_MAX;
        this.drsCount = 0;
        this.drsIndex = 0;
        this.drsCooldown = 0;
      }
      this.applyRenderProfile();
      this.applyToneMappingMode();
      const wantAntialias = !this.isSoftwareGl && !this.isMobile60FpsActive();
      if (wantAntialias !== this.rendererAntialias && !this.isSwitchingGpu) {
        this.switchGpuPreference(this.platform.isMobile ? false : !!this.settings.useDedicatedGpu);
        return;
      }
      const activeMobile60 = this.isMobile60FpsActive();
      const maxAniso = this.renderer?.capabilities.getMaxAnisotropy() ?? 8;
      this.world?.setMobile60FpsMode(activeMobile60, maxAniso);
      this.freeRoamWorld?.setMobile60FpsMode(activeMobile60, maxAniso);
      this.mountainPassWorld?.setMobile60FpsMode(activeMobile60, maxAniso);
      if (activeMobile60) {
        waterUniforms.hasReflection.value = 0;
      }
    }
    if (
      !this.platform.isMobile &&
      partial.useDedicatedGpu !== undefined &&
      !!partial.useDedicatedGpu !== prevUseDedicatedGpu
    ) {
      this.switchGpuPreference(!!partial.useDedicatedGpu);
      return;
    }
    if (partial.muted !== undefined) {
      this.audio.setMuted(partial.muted);
    }
    if (
      partial.toneMappingEnabled !== undefined ||
      partial.toneMappingMode !== undefined ||
      partial.useCinemaPreset !== undefined ||
      partial.cinemaPreset !== undefined
    ) {
      this.applyToneMappingMode();
    }
    if (partial.timeOfDay !== undefined) {
      if (this.isSoftwareGl) {
        this.nightBlend = partial.timeOfDay === 'night' ? 1 : 0;
      }
      this.applyStormAtmosphere();
      this.applyToneMappingMode();
    }
    if (
      ((partial.modelTier && partial.modelTier !== prevModelTier) ||
        (partial.vehicleType && partial.vehicleType !== prevVehicleType)) &&
      this.scene
    ) {
      const nextLivery = resolvePlayerLivery(this.settings.liveryId, this.settings.customColor);
      this.resetAudioTracking();
      this.audio.setPlayerVehicle(this.getEffectiveAudioVehicleType());
      this.playerRig?.dispose();
      if (this.playerRig) {
        this.scene.remove(this.playerRig.root);
      }
      this.playerRig = this.buildPlayerRig(nextLivery);
      this.playerRig.root.position.set(this.playerWorldX, this.playerY, this.playerZ);
      this.playerRig.root.rotation.set(0, this.playerYaw, 0);
      this.scene.add(this.playerRig.root);
      registerAtmosphereAndShadows(this.playerRig.root, this.csm);
      this.playerRig.setCockpitView(
        this.phase !== 'title' && this.settings.cameraMode === 'cockpit'
      );
      this.playerRig.updateVisuals({
        dt: 0.016,
        speed: this.playerSpeed,
        steerAngle: this.playerSteerAngle,
        pitch: this.playerPitch,
        roll: this.playerRoll,
        bounce: 0,
        isBraking: false,
        isBoosting: this.isBoosting,
        groundClearance: Math.max(0, this.playerY - groundHeightAt(this.playerWorldX, this.playerZ)),
        time: this.simTime,
      });
    } else if (
      (partial.liveryId && partial.liveryId !== prevLivery) ||
      (this.settings.liveryId === CUSTOM_LIVERY_ID &&
        partial.customColor &&
        partial.customColor !== prevCustomColor)
    ) {
      if (
        this.settings.liveryId === CUSTOM_LIVERY_ID &&
        prevLivery === CUSTOM_LIVERY_ID &&
        partial.customColor
      ) {
        this.playerRig?.updateBodyColor(normalizeHexColor(partial.customColor));
      } else {
        const next = resolvePlayerLivery(this.settings.liveryId, this.settings.customColor);
        this.playerRig?.setLivery(next);
      }
    }
    if (partial.unlimitedNitro === true) {
      this.nitro = 100;
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        if (this.pickups[i].kind === 'nitro') {
          this.scene?.remove(this.pickups[i].group);
          this.pickups.splice(i, 1);
        }
      }
    }
    if (partial.sandstorm !== undefined) {
      if (this.currentMode !== 'mountain-pass' || this.phase !== 'playing') {
        this.stormBlend = partial.sandstorm ? 1 : 0;
      }
      this.applyStormAtmosphere();
    }
    if (partial.removeWaterPuddles !== undefined) {
      this.world?.setWaterPuddlesEnabled(!this.settings.removeWaterPuddles);
      waterUniforms.causticsEnabled.value = this.settings.removeWaterPuddles ? 0 : 1;
      if (this.settings.removeWaterPuddles) {
        waterUniforms.hasReflection.value = 0;
        const wakes = waterUniforms.wakes.value;
        for (let i = 0; i < MAX_WATER_WAKES; i++) wakes[i].set(0, 0, 0, 0);
      }
    }
    if (partial.betterReflections === false && !this.isHybridRtActive()) {
      waterUniforms.hasReflection.value = 0;
    }
    if (partial.hybridRtPipeline !== undefined || presetOrQualityChanged) {
      const active = this.isHybridRtActive();
      if (active && !this.composer) {
        this.initPostComposer();
        this.applyToneMappingMode();
        this.applyRenderProfile();
      }
      if (this.hybridRtPass) {
        this.hybridRtPass.enabled = active;
      }
      if (!active && (!this.settings.betterReflections || this.isMobile60FpsActive())) {
        waterUniforms.hasReflection.value = 0;
      }
      if (this.reflectionRT) {
        const targetReflSize = this.resolveReflectionResolution();
        if (
          this.reflectionRT.width !== targetReflSize ||
          this.reflectionRT.height !== targetReflSize
        ) {
          this.reflectionRT.setSize(targetReflSize, targetReflSize);
        }
      }
    }
    if (partial.bloom !== undefined) {
      if (this.bloomPass) {
        this.bloomPass.strength = partial.bloom ? 0.52 : 0;
      }
      if (this.sharedRampMat) this.sharedRampMat.emissiveIntensity = partial.bloom ? 1.5 : 0;
      if (this.sharedBoostMat) this.sharedBoostMat.emissiveIntensity = partial.bloom ? 2.8 : 0;
      if (this.sharedNitroBodyMat) this.sharedNitroBodyMat.emissiveIntensity = partial.bloom ? 2.8 : 0;
      this.world?.setBloomEnabled(partial.bloom);
      this.mountainPassWorld?.setBloomEnabled(partial.bloom);
      this.playerRig?.setBloomEnabled(partial.bloom);
      for (const rv of this.rivals) rv.rig.setBloomEnabled(partial.bloom);
      for (const rp of this.remotePlayers.values()) rp.rig.setBloomEnabled(partial.bloom);
      for (const b of this.mpAiBikers) b.rig.setBloomEnabled(partial.bloom);
    }
    if (
      partial.foliage3d !== undefined ||
      partial.mobileQualityOverride !== undefined ||
      partial.mobile60fps !== undefined
    ) {
      const effectiveFoliage3d = this.resolveEffectiveFoliage3d();
      this.world?.setFoliage3dEnabled(effectiveFoliage3d);
      this.freeRoamWorld?.setFoliage3dEnabled(effectiveFoliage3d);
      this.mountainPassWorld?.setFoliage3dEnabled(effectiveFoliage3d);
    }
    if (
      presetOrQualityChanged ||
      partial.foliage3d !== undefined ||
      partial.betterReflections !== undefined ||
      partial.hybridRtPipeline !== undefined
    ) {
      this.applyStormAtmosphere();
      if (this.currentMode === 'mountain-pass') {
        this.mountainPassWorld?.update(
          this.simTime,
          this.playerWorldX,
          this.playerZ,
          this.nightBlend,
          this.stormBlend,
          this.cHeadlightPos,
          this.cHeadlightDir,
          0
        );
      } else if (this.currentMode === 'free-roam') {
        this.freeRoamWorld?.update(0, this.simTime, undefined, undefined, this.playerWorldX, this.playerZ);
      } else if (this.camera) {
        this.updateActiveWorldFrustumCulling(this.camera);
      }
    }
    this.emitHud();
  }

  private isMobile60FpsActive(): boolean {
    return Boolean(
      this.settings.mobile60fps ||
      (this.currentRenderProfile?.isMobile && this.currentRenderProfile?.tier === 'low')
    );
  }

  public setMobile60FpsMode(enabled: boolean): void {
    this.applyGraphicsPreset(enabled ? 'mobile-60fps' : 'desktop');
  }

  public applyGraphicsPreset(preset: GraphicsPresetId): void {
    const desktopRestore =
      preset === 'desktop'
        ? this.desktopEffectsBackup ?? {
            betterReflections: true,
            foliage3d: true,
            hybridRtPipeline: Boolean(this.settings.hybridRtPipeline),
          }
        : undefined;
    this.updateSettings(buildGraphicsPresetPatch(preset, desktopRestore));
  }

  private resolveEffectiveFoliage3d(): boolean {
    return Boolean(this.settings.foliage3d);
  }

  private applyStormAtmosphere(): void {
    const isFreeRoam = this.currentMode === 'free-roam';
    const isMountainPass = this.currentMode === 'mountain-pass';
    const storm = this.stormBlend;
    const volcanic = isMountainPass ? 0 : this.volcanicBlend;
    const oasis = isMountainPass ? 0 : this.oasisBlend;
    const night = this.nightBlend;
    atmosphereUniforms.freeRoam.value = isFreeRoam || isMountainPass ? 1 : 0;
    atmosphereUniforms.mountainPass.value = isMountainPass ? 1 : 0;
    atmosphereUniforms.time.value = this.simTime;
    atmosphereUniforms.groundY.value = isMountainPass ? MOUNTAIN_PASS_LAKE_Y : this.playerY;
    atmosphereUniforms.storm.value = storm;
    atmosphereUniforms.snowBlend.value = isMountainPass ? storm : 0;
    const playerInTun =
      isMountainPass && mountainPassTunnelCeilingAt(this.playerWorldX, this.playerZ) !== null
        ? mountainPassTunnelAt(this.playerZ).blend
        : 0;
    atmosphereUniforms.inTunnel.value = playerInTun;
    atmosphereUniforms.volcanic.value = volcanic;
    atmosphereUniforms.night.value = night;
    atmosphereUniforms.playerPos.value.set(this.playerWorldX, this.playerY + 0.85, this.playerZ);

    if (isMountainPass) {
      waterUniforms.planeY.value = MOUNTAIN_PASS_LAKE_Y;
      // Glacial-blue Alpine Blizzard fog (#b8d8f8 day / #16263d dark moody night)
      this.cTmpFog.set('#96c5eb').lerp(this.cTmpSun.set('#b8d8f8'), storm);
      this.cTmpNight.copy(this.cNightFog).lerp(this.cTmpBlizzard.set('#16263d'), storm);
      atmosphereUniforms.fogColor.value.copy(this.cTmpFog).lerp(this.cTmpNight, night);

      this.cTmpFog.set('#eef6ff').lerp(this.cTmpSun.set('#dceeff'), storm);
      this.cTmpNight.copy(this.cNightSunFog).lerp(this.cTmpBlizzard.set('#213859'), storm);
      atmosphereUniforms.sunFogColor.value.copy(this.cTmpFog).lerp(this.cTmpNight, night);

      if (this.scene?.background instanceof THREE.Color) {
        this.scene.background.copy(atmosphereUniforms.fogColor.value);
      }
      if (this.scene) {
        const dayEnv = THREE.MathUtils.lerp(0.78, 0.48, storm);
        const nightEnv = THREE.MathUtils.lerp(0.24, 0.04, storm);
        this.scene.environmentIntensity = THREE.MathUtils.lerp(dayEnv, nightEnv, night);
      }
      if (this.scene?.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.copy(atmosphereUniforms.fogColor.value);
        const dayDens = THREE.MathUtils.lerp(0.00025, 0.0155, storm);
        const nightDens = THREE.MathUtils.lerp(0.00075, 0.0195, storm);
        this.scene.fog.density = THREE.MathUtils.lerp(dayDens, nightDens, night);
      }
      if (this.hemiLight) {
        this.cTmpFog.copy(this.cFreeRoamHemiSky).lerp(this.cTmpSun.set('#cde4fb'), storm);
        this.hemiLight.color.copy(this.cTmpFog).lerp(this.cHemiSkyNight, night);
        this.cTmpFog.set('#5a6b54').lerp(this.cTmpSun.set('#9bb4cc'), storm);
        this.hemiLight.groundColor.copy(this.cTmpFog).lerp(this.cHemiGroundNight, night);
        const dayHemi = THREE.MathUtils.lerp(0.96, 0.74, storm);
        const nightHemi = THREE.MathUtils.lerp(0.36, 0.08, storm);
        this.hemiLight.intensity = THREE.MathUtils.lerp(dayHemi, nightHemi, night);
      }
      const daySun = THREE.MathUtils.lerp(2.85, 1.15, storm);
      const nightSun = THREE.MathUtils.lerp(1.45, 0.16, storm);
      const mpSunIntensity = THREE.MathUtils.lerp(daySun, nightSun, night);
      this.cTmpFog.copy(this.cFreeRoamSunDay).lerp(this.cTmpSun.set('#dcebff'), storm);
      if (this.csm) {
        for (let i = 0; i < this.csm.lights.length; i++) {
          const l = this.csm.lights[i];
          l.color.copy(this.cTmpFog).lerp(this.cSunLightNight, night);
          l.intensity = mpSunIntensity;
        }
      } else if (this.fallbackSunLight) {
        this.fallbackSunLight.color.copy(this.cTmpFog).lerp(this.cSunLightNight, night);
        this.fallbackSunLight.intensity = mpSunIntensity;
      }
    } else if (isFreeRoam) {
      // Clear daylight: bright blue sky + cool misty grey-blue haze near volcano.
      // Sandstorm: blend seamlessly into the same dense desert/volcanic dust storm as Endless Race.
      // Night: blend seamlessly into starry night / moonlight / volcanic magma haze.
      atmosphereUniforms.fogColor.value.copy(this.cFreeRoamFogDay).lerp(this.cFreeRoamFogVolc, volcanic);
      if (storm > 0.001) {
        this.cTmpFog.copy(this.cVolcFog).lerp(this.cVolcStormFog, storm);
        this.cTmpNight.copy(this.cDesertFog).lerp(this.cTmpFog, volcanic).lerp(this.cOasisFog, oasis);
        atmosphereUniforms.fogColor.value.lerp(this.cTmpNight, storm);
      }
      if (night > 0.001) {
        this.cTmpFog.copy(this.cNightFog).lerp(this.cNightStormFog, storm);
        this.cTmpNight.copy(this.cVolcNightFog).lerp(this.cVolcNightStormFog, storm);
        this.cTmpFog.lerp(this.cTmpNight, volcanic);
        atmosphereUniforms.fogColor.value.lerp(this.cTmpFog, night);
      }
      atmosphereUniforms.sunFogColor.value.copy(this.cFreeRoamSunFogDay).lerp(this.cFreeRoamSunFogVolc, volcanic);
      if (storm > 0.001) {
        this.cTmpSun.copy(this.cVolcSunFog).lerp(this.cVolcStormSunFog, storm);
        this.cTmpNight.copy(this.cDesertSunFog).lerp(this.cTmpSun, volcanic).lerp(this.cOasisSunFog, oasis);
        atmosphereUniforms.sunFogColor.value.lerp(this.cTmpNight, storm);
      }
      if (night > 0.001) {
        this.cTmpNight.copy(this.cNightSunFog).lerp(this.cVolcNightSunFog, volcanic);
        atmosphereUniforms.sunFogColor.value.lerp(this.cTmpNight, night);
      }
      if (this.scene?.background instanceof THREE.Color) {
        this.scene.background.copy(atmosphereUniforms.fogColor.value);
      }
      if (this.scene) {
        this.scene.environmentIntensity = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(0.92, 0.72, storm),
          THREE.MathUtils.lerp(0.16, 0.28, volcanic),
          night
        );
      }
      if (this.scene?.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.copy(atmosphereUniforms.fogColor.value);
        this.scene.fog.density =
          THREE.MathUtils.lerp(0.00048 + volcanic * 0.00075, 0.028 + volcanic * 0.0012, storm) +
          night * 0.0012;
      }
      if (this.hemiLight) {
        this.cTmpNight.copy(this.cHemiSkyNight).lerp(this.cHemiSkyVolcNight, volcanic);
        this.hemiLight.color.copy(this.cFreeRoamHemiSky).lerp(this.cHemiSkyDay, storm).lerp(this.cTmpNight, night);
        this.cTmpNight.copy(this.cHemiGroundNight).lerp(this.cHemiGroundVolcNight, volcanic);
        this.hemiLight.groundColor.copy(this.cFreeRoamHemiGround).lerp(this.cHemiGroundDay, storm).lerp(this.cTmpNight, night);
        this.hemiLight.intensity = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(1.05, 0.22, storm),
          THREE.MathUtils.lerp(0.34, 0.52, volcanic),
          night
        );
      }
      const frSunIntensity = THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(3.6, 5.2, storm),
        THREE.MathUtils.lerp(1.45, 1.85, volcanic),
        night
      );
      this.cTmpNight.copy(this.cSunLightNight).lerp(this.cSunLightVolcNight, volcanic);
      if (this.csm) {
        for (let i = 0; i < this.csm.lights.length; i++) {
          const l = this.csm.lights[i];
          l.color.copy(this.cFreeRoamSunDay).lerp(this.cSunLightDay, storm).lerp(this.cTmpNight, night);
          l.intensity = frSunIntensity;
        }
      } else if (this.fallbackSunLight) {
        this.fallbackSunLight.color.copy(this.cFreeRoamSunDay).lerp(this.cSunLightDay, storm).lerp(this.cTmpNight, night);
        this.fallbackSunLight.intensity = frSunIntensity;
      }
    } else {
      // Shift volumetric fog & sandstorm haze to dark bloody brown/blackish-red inside volcanic zone
      this.cTmpFog.copy(this.cVolcFog).lerp(this.cVolcStormFog, storm);
      atmosphereUniforms.fogColor.value
        .copy(this.cDesertFog)
        .lerp(this.cTmpFog, volcanic)
        .lerp(this.cOasisFog, oasis);
      if (night > 0.001) {
        this.cTmpFog.copy(this.cNightFog).lerp(this.cNightStormFog, storm);
        this.cTmpNight.copy(this.cVolcNightFog).lerp(this.cVolcNightStormFog, storm);
        this.cTmpFog.lerp(this.cTmpNight, volcanic);
        atmosphereUniforms.fogColor.value.lerp(this.cTmpFog, night);
      }

      this.cTmpSun.copy(this.cVolcSunFog).lerp(this.cVolcStormSunFog, storm);
      atmosphereUniforms.sunFogColor.value
        .copy(this.cDesertSunFog)
        .lerp(this.cTmpSun, volcanic)
        .lerp(this.cOasisSunFog, oasis);
      if (night > 0.001) {
        this.cTmpNight.copy(this.cNightSunFog).lerp(this.cVolcNightSunFog, volcanic);
        atmosphereUniforms.sunFogColor.value.lerp(this.cTmpNight, night);
      }

      if (this.scene?.background instanceof THREE.Color) {
        this.cTmpNight.copy(this.cNightBg).lerp(this.cVolcNightBg, volcanic);
        this.scene.background
          .copy(this.cDesertBg)
          .lerp(this.cVolcBg, volcanic)
          .lerp(this.cOasisBg, oasis)
          .lerp(this.cTmpNight, night);
      }
      if (this.scene) {
        this.scene.environmentIntensity = THREE.MathUtils.lerp(
          1.0,
          THREE.MathUtils.lerp(0.16, 0.28, volcanic),
          night
        );
      }
      if (this.scene?.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.copy(atmosphereUniforms.fogColor.value);
        this.scene.fog.density =
          THREE.MathUtils.lerp(0.0018, 0.028, storm) + volcanic * 0.0012 + night * 0.0014;
      }
      if (this.farGround?.material instanceof THREE.MeshStandardMaterial) {
        this.cTmpNight.copy(this.cNightGround).lerp(this.cVolcNightGround, volcanic);
        this.farGround.material.color
          .copy(this.cDesertGround)
          .lerp(this.cVolcGround, volcanic)
          .lerp(this.cOasisGround, oasis)
          .lerp(this.cTmpNight, night);
      }
      if (this.horizonMat) {
        this.cTmpNight.copy(this.cHorizonNearNight).lerp(this.cHorizonNearVolcNight, volcanic);
        this.horizonMat.color
          .copy(this.cHorizonNearDesert)
          .lerp(this.cHorizonNearVolc, volcanic)
          .lerp(this.cHorizonNearOasis, oasis)
          .lerp(this.cTmpNight, night);
      }
      if (this.horizonMatFar) {
        this.cTmpNight.copy(this.cHorizonFarNight).lerp(this.cHorizonFarVolcNight, volcanic);
        this.horizonMatFar.color
          .copy(this.cHorizonFarDesert)
          .lerp(this.cHorizonFarVolc, volcanic)
          .lerp(this.cHorizonFarOasis, oasis)
          .lerp(this.cTmpNight, night);
      }
      this.world?.setAtmosphereTint(volcanic, night);

      // Swap golden sun rig <-> cool silver moonlight (or smoky amber glow in volcanic caldera night)
      if (this.hemiLight) {
        this.cTmpNight.copy(this.cHemiSkyNight).lerp(this.cHemiSkyVolcNight, volcanic);
        this.hemiLight.color.copy(this.cHemiSkyDay).lerp(this.cTmpNight, night);
        this.cTmpNight.copy(this.cHemiGroundNight).lerp(this.cHemiGroundVolcNight, volcanic);
        this.hemiLight.groundColor.copy(this.cHemiGroundDay).lerp(this.cTmpNight, night);
        this.hemiLight.intensity = THREE.MathUtils.lerp(
          0.04,
          THREE.MathUtils.lerp(0.34, 0.52, volcanic),
          night
        );
      }
      const sunIntensity = THREE.MathUtils.lerp(5.8, THREE.MathUtils.lerp(1.45, 1.85, volcanic), night);
      this.cTmpNight.copy(this.cSunLightNight).lerp(this.cSunLightVolcNight, volcanic);
      if (this.csm) {
        for (let i = 0; i < this.csm.lights.length; i++) {
          const l = this.csm.lights[i];
          l.color.copy(this.cSunLightDay).lerp(this.cTmpNight, night);
          l.intensity = sunIntensity;
        }
      } else if (this.fallbackSunLight) {
        this.fallbackSunLight.color.copy(this.cSunLightDay).lerp(this.cTmpNight, night);
        this.fallbackSunLight.intensity = sunIntensity;
      }
    }

    // Dynamic player headlight beam (always update world pose so Hybrid RT god rays & dust motes stay locked)
    if (this.playerRig) {
      this.cHeadlightDir.set(0, -0.11, -1).applyQuaternion(this.playerRig.root.quaternion).normalize();
      const px = this.playerRig.root.position.x;
      const py = this.playerRig.root.position.y + 1.25;
      const pz = this.playerRig.root.position.z;
      this.cHeadlightPos.set(
        px + this.cHeadlightDir.x * 1.9,
        py,
        pz + this.cHeadlightDir.z * 1.9
      );
      atmosphereUniforms.headlightPos.value.copy(this.cHeadlightPos);
      atmosphereUniforms.headlightDir.value.copy(this.cHeadlightDir);
      if (this.headlightSpot && this.headlightTarget) {
        if (night > 0.01) {
          const headPower = isMountainPass
            ? THREE.MathUtils.lerp(72, 195, storm)
            : THREE.MathUtils.lerp(62, 130, volcanic);
          this.headlightSpot.intensity = headPower * night;
          this.headlightSpot.angle = isMountainPass && storm > 0.05 ? 0.58 : 0.64;
          this.headlightSpot.position.copy(this.cHeadlightPos);
          this.headlightTarget.position.set(
            px + this.cHeadlightDir.x * 34,
            py + this.cHeadlightDir.y * 34 - 0.85,
            pz + this.cHeadlightDir.z * 34
          );
          this.headlightTarget.updateMatrixWorld();
        } else {
          this.headlightSpot.intensity = 0;
        }
      }
    }

    // Dynamic nitrous & exhaust backfire PointLight (ONLY active in Night mode)
    if (this.nitroLight && this.playerRig) {
      if (night > 0.01 && this.isBoosting) {
        this.cNitroOffset.set(0, 0.65, 3.05).applyQuaternion(this.playerRig.root.quaternion);
        this.nitroLight.position.set(
          this.playerRig.root.position.x + this.cNitroOffset.x,
          this.playerRig.root.position.y + this.cNitroOffset.y,
          this.playerRig.root.position.z + this.cNitroOffset.z
        );
        const flick = 0.5 + 0.5 * Math.sin(this.simTime * 34.0);
        this.nitroLight.color.copy(this.cNitroCyan).lerp(this.cNitroGold, flick * 0.42);
        this.nitroLight.intensity = (28 + flick * 16) * night;
      } else if (night > 0.01 && this.backfireIntensity > 0.04) {
        this.cNitroOffset.set(0, 0.72, 2.85).applyQuaternion(this.playerRig.root.quaternion);
        this.nitroLight.position.set(
          this.playerRig.root.position.x + this.cNitroOffset.x,
          this.playerRig.root.position.y + this.cNitroOffset.y,
          this.playerRig.root.position.z + this.cNitroOffset.z
        );
        this.nitroLight.color.copy(this.cBackfireOrange).lerp(this.cNitroGold, Math.min(1, this.backfireIntensity) * 0.55);
        this.nitroLight.intensity = (24 + this.backfireIntensity * 26) * night;
      } else {
        this.nitroLight.intensity = 0;
      }
    }

    // Dynamic flickering light spill from nearest flaming roadside barrels (ONLY active in Night mode)
    if (this.barrelLights.length > 0 && this.world) {
      if (night > 0.01) {
        const count = this.world.getNearestBarrelFires(
          this.playerWorldX,
          this.playerZ,
          this.barrelFirePositions,
          this.barrelLights.length
        );
        for (let i = 0; i < this.barrelLights.length; i++) {
          const bl = this.barrelLights[i];
          if (i < count) {
            bl.position.copy(this.barrelFirePositions[i]);
            const flicker =
              0.82 +
              0.18 * Math.sin(this.simTime * 11.5 + i * 2.9) +
              0.08 * Math.sin(this.simTime * 23.0 + i * 5.1);
            bl.intensity = 34 * flicker * night;
          } else {
            bl.intensity = 0;
          }
        }
      } else {
        for (let i = 0; i < this.barrelLights.length; i++) {
          this.barrelLights[i].intensity = 0;
        }
      }
    }

    const stormVolcFade = (1.0 - storm * 0.95) * (1.0 - volcanic * 0.72);
    const sunFade = isFreeRoam || isMountainPass ? 0 : stormVolcFade * (1.0 - night);
    if (this.sunDiscMat) {
      this.sunDiscMat.opacity = sunFade;
    }
    if (this.sunHaloMat) {
      this.sunHaloMat.opacity = 0.46 * sunFade;
    }
    const moonFade = stormVolcFade * night;
    if (this.moonDiscMat) {
      this.moonDiscMat.opacity = moonFade;
    }
    if (this.moonHaloMat) {
      this.moonHaloMat.opacity = 0.56 * moonFade;
    }
    if (this.sunGroup) {
      const children = this.sunGroup.children;
      if (children.length >= 4) {
        children[0].visible = sunFade > 0.005;
        children[1].visible = sunFade > 0.005;
        children[2].visible = moonFade > 0.005;
        children[3].visible = moonFade > 0.005;
      }
    }
  }

  public cycleCamera(): CameraMode {
    const order: CameraMode[] = ['chase', 'close', 'hood', 'cockpit'];
    const idx = order.indexOf(this.settings.cameraMode);
    const next = order[(idx + 1) % order.length];
    this.resetCameraOrbit();
    this.updateSettings({ cameraMode: next });
    return next;
  }

  private resetCameraOrbit(): void {
    this.isOrbitDragging = false;
    this.orbitPointerId = null;
    this.camOrbitYaw = 0;
    this.camOrbitPitch = 0;
    this.camOrbitBlend = 0;
    this.camOrbitIdleTimer = 0;
    this.camOrbitMoved = false;
    if (this.renderer?.domElement) {
      this.renderer.domElement.style.cursor = 'grab';
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    const inShowroom = this.phase === 'title' && this.showroomMode;
    if ((this.phase === 'title' && !inShowroom) || this.phase === 'paused' || this.phase === 'gameover') return;
    if (this.isOrbitDragging) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    this.isOrbitDragging = true;
    this.orbitPointerId = e.pointerId;
    this.orbitLastX = e.clientX;
    this.orbitLastY = e.clientY;
    this.camOrbitIdleTimer = 0;
    this.camOrbitMoved = false;
    if (this.renderer?.domElement) {
      this.renderer.domElement.style.cursor = 'grabbing';
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.isOrbitDragging || e.pointerId !== this.orbitPointerId) return;
    const dx = e.clientX - this.orbitLastX;
    const dy = e.clientY - this.orbitLastY;
    this.orbitLastX = e.clientX;
    this.orbitLastY = e.clientY;
    if (dx === 0 && dy === 0) return;

    if (this.phase === 'title' && this.showroomMode) {
      this.showroomYaw -= dx * 0.009;
      this.showroomPitch = THREE.MathUtils.clamp(this.showroomPitch + dy * 0.006, 0.04, 1.05);
      return;
    }

    // Dragging mouse/touch right-to-left (dx < 0) increases camOrbitYaw so camera revolves toward +X (right side)
    this.camOrbitYaw -= dx * 0.0075;
    // Unified Open World free-camera pitch across Free Roam, Mountain Pass, and Racing modes:
    // dragging/swiping down (dy > 0) dips camera low to tilt up toward mountain tops & canyon rims;
    // dragging/swiping up (dy < 0) lifts camera high to look down from above.
    this.camOrbitPitch = THREE.MathUtils.clamp(this.camOrbitPitch - dy * 0.005, -0.85, 1.15);
    this.camOrbitIdleTimer = 0;
    this.camOrbitMoved = true;
  }

  private handlePointerUp(e: PointerEvent): void {
    if (!this.isOrbitDragging || (this.orbitPointerId !== null && e.pointerId !== this.orbitPointerId)) return;
    this.isOrbitDragging = false;
    this.orbitPointerId = null;
    if (this.renderer?.domElement) {
      this.renderer.domElement.style.cursor = 'grab';
    }
  }

  private handleWheel(e: WheelEvent): void {
    if (!(this.phase === 'title' && this.showroomMode)) return;
    e.preventDefault();
    this.showroomDist = THREE.MathUtils.clamp(this.showroomDist + e.deltaY * 0.0045, 4.6, 11.8);
  }

  public setTouchControls(
    steer: number,
    boost: boolean,
    accelerate = false,
    brake = false
  ): void {
    this.touchSteer = steer;
    this.touchBoost = this.currentMode === 'mountain-pass' ? false : boost;
    this.touchAccel = accelerate;
    this.touchBrake = brake;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code) || e.key === ' ') {
      e.preventDefault();
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (this.phase === 'playing' || this.phase === 'paused') {
        this.togglePause();
      }
      return;
    }

    if (code === 'KeyM') {
      this.updateSettings({ muted: !this.settings.muted });
      return;
    }

    if (code === 'KeyC' && (this.phase === 'playing' || this.phase === 'paused')) {
      this.cycleCamera();
      return;
    }

    if (code === 'KeyR' && (this.phase === 'paused' || this.phase === 'gameover')) {
      this.startGame();
      return;
    }

    if (code === 'ArrowLeft' || code === 'KeyA') this.keys.left = true;
    if (code === 'ArrowRight' || code === 'KeyD') this.keys.right = true;
    if (code === 'ArrowUp' || code === 'KeyW') this.keys.up = true;
    if (code === 'ArrowDown' || code === 'KeyS') this.keys.down = true;
    if (code === 'KeyF' && this.currentMode !== 'mountain-pass') this.keys.boost = true;
    if (code === 'Space' || e.key === ' ') this.keys.handbrake = true;
  }

  private handleKeyUp(e: KeyboardEvent): void {
    const code = e.code;
    if (code === 'ArrowLeft' || code === 'KeyA') this.keys.left = false;
    if (code === 'ArrowRight' || code === 'KeyD') this.keys.right = false;
    if (code === 'ArrowUp' || code === 'KeyW') this.keys.up = false;
    if (code === 'ArrowDown' || code === 'KeyS') this.keys.down = false;
    if (code === 'KeyF') this.keys.boost = false;
    if (code === 'Space' || e.key === ' ') this.keys.handbrake = false;
  }

  private handleVisibilityChange(): void {
    if (document.hidden && this.phase === 'playing') {
      this.pauseGame();
    }
  }

  private handleContextLost(e: Event): void {
    e.preventDefault();
    this.webglError = 'Graphics context was interrupted.';
    this.emitHud();
  }

  private handleContextRestored(): void {
    this.webglError = null;
    this.emitHud();
  }

  private applyRenderProfile(): void {
    if (!this.renderer || !this.camera) return;
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(
      Math.ceil(rect.width),
      this.container.clientWidth,
      Math.ceil(window.innerWidth || 0)
    );
    const h = Math.max(
      Math.ceil(rect.height),
      this.container.clientHeight,
      Math.ceil(window.innerHeight || 0)
    );
    if (w <= 0 || h <= 0) return;

    const effectiveTier = resolveEffectiveMobileTier(
      this.autoMobileTier,
      this.settings.mobileQualityOverride || 'auto'
    );
    const profile = resolveRenderProfile({
      platform: this.platform,
      mobileTier: effectiveTier,
      containerWidth: w,
      containerHeight: h,
      devicePixelRatio: window.devicePixelRatio || 1,
      isSoftwareGl: this.isSoftwareGl,
      mobile60fps: Boolean(this.settings.mobile60fps),
    });
    this.currentRenderProfile = profile;
    const mobile60 = this.isMobile60FpsActive();
    const drsMax = Math.min(MOBILE_60FPS_DRS_MAX, profile.pixelRatio || MOBILE_60FPS_DRS_MAX);

    if (mobile60) {
      this.drsScale = Math.max(MOBILE_60FPS_DRS_MIN, Math.min(drsMax, this.drsScale));
      this.renderer.shadowMap.enabled = false;
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = false;
    } else {
      this.drsScale = MOBILE_60FPS_DRS_MAX;
      this.drsCount = 0;
      this.drsIndex = 0;
      this.drsCooldown = 0;
      this.renderer.shadowMap.enabled = !this.isSoftwareGl;
      this.renderer.shadowMap.autoUpdate = !this.isSoftwareGl;
      this.renderer.shadowMap.needsUpdate = !this.isSoftwareGl;
    }
    const targetPixelRatio = mobile60 ? this.drsScale : profile.pixelRatio;

    if (this.scene && this.studioEnvTexture) {
      const nextEnv = mobile60 ? null : this.studioEnvTexture;
      if (this.scene.environment !== nextEnv) {
        this.scene.environment = nextEnv;
      }
    }
    const targetFar = mobile60 ? 780 : 1100;
    if (this.camera.far !== targetFar) {
      this.camera.far = targetFar;
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(targetPixelRatio);
    this.renderer.setSize(profile.width, profile.height, false);
    if (this.composer) {
      this.composer.setPixelRatio(targetPixelRatio);
      this.composer.setSize(profile.width, profile.height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(profile.width, profile.height);
    }

    if (this.csm) {
      for (let i = 0; i < this.csm.lights.length; i++) {
        const l = this.csm.lights[i];
        if (mobile60) {
          l.castShadow = false;
          l.visible = i === 0;
        } else {
          l.castShadow = !this.isSoftwareGl;
          l.visible = true;
          const targetSize = profile.shadowMapSizes[i] ?? 512;
          if (l.shadow.mapSize.x !== targetSize || l.shadow.mapSize.y !== targetSize) {
            l.shadow.mapSize.setScalar(targetSize);
            l.shadow.map?.dispose();
            (l.shadow as unknown as { map: THREE.WebGLRenderTarget | null }).map = null;
          }
        }
      }
      if (!mobile60) {
        this.csm.updateFrustums();
        this.csm.update();
      }
    }

    this.callbacks.onPlatformUpdate?.({
      platform: this.platform,
      autoTier: this.autoMobileTier,
      effectiveTier,
      profile,
    });
  }

  private scheduleViewportResize(): void {
    this.handleResize();
    for (const id of this.resizeRetryTimers) window.clearTimeout(id);
    this.resizeRetryTimers = [120, 320].map((delay) =>
      window.setTimeout(() => {
        if (!this.disposed) this.handleResize();
      }, delay)
    );
  }

  private handleResize(): void {
    this.applyRenderProfile();
  }

  private triggerGameOver(): void {
    this.phase = 'gameover';
    this.isOrbitDragging = false;
    this.orbitPointerId = null;
    if (this.renderer?.domElement) this.renderer.domElement.style.cursor = 'grab';
    this.resetAudioTracking();
    this.audio.setDrivingActive(false);
    const finalDist = Math.floor(this.distance);
    const finalScore = Math.floor(this.score);
    const isNewBest = finalScore > this.bestScore || finalDist > this.bestDistance;

    if (finalDist > this.bestDistance) this.bestDistance = finalDist;
    if (finalScore > this.bestScore) this.bestScore = finalScore;

    try {
      localStorage.setItem(STORAGE_BEST_DIST, String(this.bestDistance));
      localStorage.setItem(STORAGE_BEST_SCORE, String(this.bestScore));
    } catch {
      // ignore storage failure
    }

    this.callbacks.onGameOver({
      distance: finalDist,
      bestDistance: this.bestDistance,
      score: finalScore,
      bestScore: this.bestScore,
      isNewBest,
      topSpeedKmh: Math.round(this.topSpeed * 3.6),
      overtakes: this.overtakes,
      airTime: Number(this.totalAirTime.toFixed(1)),
      elapsedTime: this.elapsedRunTime,
    });
    this.emitHud();
  }

  private stepFreeRoamSimulation(dt: number): void {
    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      if (this.calloutTimer <= 0) this.currentCallout = null;
    }

    // Controls
    let steerInput = 0;
    if (this.keys.left) steerInput -= 1;
    if (this.keys.right) steerInput += 1;
    if (this.touchSteer !== 0) steerInput = this.touchSteer;

    const handbraking = this.keys.handbrake && !this.isAirborne;
    const accelInput = this.keys.up || this.touchAccel;
    const brakeInput = this.keys.down || this.touchBrake;
    const stuntMode = classifyExhaustStunt(
      { up: accelInput, down: brakeInput, handbrake: this.keys.handbrake },
      this.isAirborne
    );
    this.exhaustStuntMode = stuntMode;
    const backfire = stepBackfire(this.backfireState, stuntMode, dt);
    this.backfireIntensity = backfire.intensity;
    this.revNormalized = backfire.revNormalized;

    const wantBoost =
      !handbraking &&
      stuntMode === 'none' &&
      (this.keys.boost || this.touchBoost) &&
      (this.settings.unlimitedNitro || this.nitro > 4);
    const wasBoosting = this.isBoosting;
    this.isBoosting = !handbraking && (wantBoost || this.boostPadTimer > 0);
    if (this.isBoosting && !wasBoosting) {
      this.audio.playBoost();
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.28);
    }

    if (backfire.fired && !this.isBoosting) {
      this.audio.playBackfire(backfire.intensity);
      this.shakeIntensity = Math.max(this.shakeIntensity, stuntMode === 'rev' ? 0.14 : 0.09);
      const exSin = Math.sin(this.playerYaw);
      const exCos = Math.cos(this.playerYaw);
      const exX = this.playerWorldX + exSin * 2.55;
      const exZ = this.playerZ + exCos * 2.55;
      this.spawnDust(
        exX,
        this.playerY + 0.72,
        exZ,
        stuntMode === 'rev' ? 1.55 : 1.3,
        exSin * 2.2,
        0.95,
        exCos * 3.4,
        0.48,
        false
      );
    }

    if (this.settings.unlimitedNitro) {
      this.nitro = 100;
    } else if (wantBoost) {
      this.nitro = Math.max(0, this.nitro - dt * 28);
    } else if (!this.isBoosting) {
      this.nitro = Math.min(100, this.nitro + dt * 4.5);
    }

    // Racing-mode progressive front steering rack + 360° Free Roam steering + Reverse
    // (Pressing A/D while stopped ONLY pivots the front tires — car never spins in place!)
    const rackRate = steerInput !== 0 ? 7.8 : 10.5;
    this.steerRack = THREE.MathUtils.damp(this.steerRack, steerInput, rackRate, dt);
    // Match Racing Mode wheel sign (line 2262): negative steerAngle turns front tires RIGHT (+steerInput), positive turns LEFT (-steerInput)
    this.playerSteerAngle = -this.steerRack * 0.46;

    const absSpeed = Math.abs(this.playerSpeed);
    const inReverse = this.playerSpeed < -0.1;
    const steerSign = inReverse ? 1 : -1;
    const movingFactor = absSpeed < 0.35 ? 0 : THREE.MathUtils.clamp(absSpeed / 8.5, 0, 1);
    const sens = this.settings.sensitivity;
    const baseTurnRate = (handbraking ? 3.2 : 2.35) * sens;
    const speedFactor = 1.0 / (1.0 + absSpeed * 0.022);
    const turnRate = baseTurnRate * speedFactor * movingFactor;
    this.playerYaw += this.steerRack * turnRate * steerSign * dt;

    // Racing-mode acceleration feel + Braking, Reverse & Nitro Auto-Accelerate
    // W + F: 100% max boosted speed (64 m/s) | F only: 85% boosted speed (54.4 m/s) | W only: normal speed (44 m/s)
    const normalMaxForward = 44.0;
    const boostMaxForward = 64.0;
    const maxReverse = -16.0;
    if (handbraking) {
      this.playerSpeed = THREE.MathUtils.damp(this.playerSpeed, 0, 9.5, dt);
      if (Math.abs(this.playerSpeed) < 0.08) this.playerSpeed = 0;
    } else if (stuntMode === 'burnout') {
      this.playerSpeed = THREE.MathUtils.damp(this.playerSpeed, 0, 12.0, dt);
      if (Math.abs(this.playerSpeed) < 0.08) this.playerSpeed = 0;
    } else if (this.isBoosting) {
      const targetBoostSpeed = accelInput ? boostMaxForward : boostMaxForward * 0.85;
      if (this.playerSpeed < 0) {
        this.playerSpeed += 38.0 * dt;
      } else if (this.playerSpeed < targetBoostSpeed) {
        this.playerSpeed = Math.min(targetBoostSpeed, this.playerSpeed + 29.0 * dt);
      } else {
        this.playerSpeed = THREE.MathUtils.damp(this.playerSpeed, targetBoostSpeed, 3.2, dt);
      }
    } else if (accelInput) {
      if (this.playerSpeed < 0) {
        this.playerSpeed += 32.0 * dt;
      } else if (this.playerSpeed < normalMaxForward) {
        this.playerSpeed = Math.min(normalMaxForward, this.playerSpeed + 19.5 * dt);
      } else {
        this.playerSpeed = THREE.MathUtils.damp(this.playerSpeed, normalMaxForward, 2.8, dt);
      }
    } else if (brakeInput) {
      if (this.playerSpeed > 0.5) {
        this.playerSpeed = Math.max(0, this.playerSpeed - 32.0 * dt);
      } else {
        this.playerSpeed = Math.max(maxReverse, this.playerSpeed - 15.0 * dt);
      }
    } else {
      this.playerSpeed = THREE.MathUtils.damp(this.playerSpeed, 0, 1.35, dt);
      if (Math.abs(this.playerSpeed) < 0.06) this.playerSpeed = 0;
    }
    if (this.playerSpeed > this.topSpeed) this.topSpeed = this.playerSpeed;

    // Heading-based translation: forward is (-sin(yaw), -cos(yaw))
    const fwdX = -Math.sin(this.playerYaw);
    const fwdZ = -Math.cos(this.playerYaw);
    const prevX = this.playerWorldX;
    const prevZ = this.playerZ;
    this.playerWorldX += fwdX * this.playerSpeed * dt;
    this.playerZ += fwdZ * this.playerSpeed * dt;
    const moveDelta = Math.hypot(this.playerWorldX - prevX, this.playerZ - prevZ);
    this.distance += moveDelta;

    // Solid exact-contour canyon cliffs, steep slopes (>0.72), bridge deck/under-arch piers & outer perimeter
    const colRes = resolveFreeRoamCollisions(
      this.playerWorldX,
      this.playerZ,
      prevX,
      prevZ,
      2.55,
      this.playerY
    );
    if (colRes.hit) {
      const dxPush = colRes.x - this.playerWorldX;
      const dzPush = colRes.z - this.playerZ;
      const pushDist = Math.hypot(dxPush, dzPush);
      if (colRes.hitKind === 'boundary' || pushDist <= 0.85) {
        this.playerWorldX = colRes.x;
        this.playerZ = colRes.z;
      } else {
        // Smooth, gradual dt-scaled outward pushback along surface normal so exiting the pool or clipping an edge never teleports sideways
        const maxStepPush = Math.max(0.85, 24.0 * dt);
        if (pushDist > maxStepPush) {
          const stepX = (dxPush / pushDist) * maxStepPush;
          const stepZ = (dzPush / pushDist) * maxStepPush;
          const normFallback = Math.hypot(colRes.nx, colRes.nz);
          if (normFallback > 0.5 && Math.abs(stepX * colRes.nx + stepZ * colRes.nz) < 0.01) {
            this.playerWorldX += colRes.nx * maxStepPush;
            this.playerZ += colRes.nz * maxStepPush;
          } else {
            this.playerWorldX += stepX;
            this.playerZ += stepZ;
          }
        } else {
          this.playerWorldX = colRes.x;
          this.playerZ = colRes.z;
        }
      }
      const moveLen = Math.hypot(fwdX, fwdZ) || 1;
      const intoDot = (fwdX * colRes.nx + fwdZ * colRes.nz) / moveLen;
      if (Math.abs(this.playerSpeed) > 6.5 && this.scrapeSoundCooldown <= 0) {
        this.audio.playGuardrailImpact('wood', Math.min(1.2, Math.abs(this.playerSpeed) / 20));
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.22);
        this.scrapeSoundCooldown = 0.35;
      }
      if (intoDot < -0.15 && this.playerSpeed > 0) {
        this.playerSpeed = Math.max(-4, Math.min(this.playerSpeed * 0.38, this.playerSpeed * (1 + intoDot * 0.85)));
      } else {
        this.playerSpeed *= 0.82;
      }
    }
    if (this.scrapeSoundCooldown > 0) this.scrapeSoundCooldown = Math.max(0, this.scrapeSoundCooldown - dt);

    // Four-wheel terrain elevation sampling strictly rotated by playerYaw (height-aware so car can pass UNDER the bridge arch!)
    const centerGroundY = freeRoamDriveHeight(this.playerWorldX, this.playerZ, this.playerY);
    const fDist = 1.85;
    const rDist = 1.12;
    const rightX = Math.cos(this.playerYaw);
    const rightZ = -Math.sin(this.playerYaw);
    const flY = freeRoamDriveHeight(
      this.playerWorldX + fwdX * fDist - rightX * rDist,
      this.playerZ + fwdZ * fDist - rightZ * rDist,
      this.playerY
    );
    const frY = freeRoamDriveHeight(
      this.playerWorldX + fwdX * fDist + rightX * rDist,
      this.playerZ + fwdZ * fDist + rightZ * rDist,
      this.playerY
    );
    const rlY = freeRoamDriveHeight(
      this.playerWorldX - fwdX * fDist - rightX * rDist,
      this.playerZ - fwdZ * fDist - rightZ * rDist,
      this.playerY
    );
    const rrY = freeRoamDriveHeight(
      this.playerWorldX - fwdX * fDist + rightX * rDist,
      this.playerZ - fwdZ * fDist + rightZ * rDist,
      this.playerY
    );
    const frontY = (flY + frY) * 0.5;
    const backY = (rlY + rrY) * 0.5;
    const rightSideY = (frY + rrY) * 0.5;
    const leftSideY = (flY + rlY) * 0.5;
    const avgWheelGroundY = (flY + frY + rlY + rrY) * 0.25;
    const groundY = Math.max(centerGroundY, avgWheelGroundY * 0.92 + centerGroundY * 0.08);

    // Full Oasis Pool water physics tuned for shallow window-sill water (~1.25–1.45m deep, easy to climb out!)
    const waterDepth = oasisPoolDepthAt(this.playerWorldX, this.playerZ);
    const frInWater = waterDepth > 0.03 && !this.isAirborne;
    if (frInWater && !this.prevPlayerInWater) {
      this.audio.playWaterEntrySplash(Math.max(4, Math.abs(this.playerSpeed)), waterDepth);
    }
    this.prevPlayerInWater = frInWater;
    if (frInWater) {
      const depthFactor = Math.min(1, waterDepth / 1.45);
      const speedAbs = Math.abs(this.playerSpeed);
      const dragRate = 0.16 + depthFactor * 0.34 + Math.min(0.18, speedAbs * 0.004);
      this.playerSpeed *= Math.max(0.25, 1.0 - dragRate * dt);
      this.waterSplashTimer += dt;
      const splashInterval = speedAbs > 18 ? 0.09 : 0.15;
      if (speedAbs > 2.8 && this.waterSplashTimer >= splashInterval) {
        this.waterSplashTimer = 0;
        const wF = 1.65;
        const wR = 1.05;
        const sprayScale = THREE.MathUtils.clamp(0.45 + (speedAbs / 30) * 0.75 + depthFactor * 0.25, 0.45, 1.25);
        const splashY = OASIS_POOL.waterY + 0.12;
        // Dynamic water splash sprays from ALL FOUR tires rotated strictly by playerYaw
        const wheels = [
          { x: this.playerWorldX + fwdX * wF - rightX * wR, z: this.playerZ + fwdZ * wF - rightZ * wR, side: -1 },
          { x: this.playerWorldX + fwdX * wF + rightX * wR, z: this.playerZ + fwdZ * wF + rightZ * wR, side: 1 },
          { x: this.playerWorldX - fwdX * wF - rightX * wR, z: this.playerZ - fwdZ * wF - rightZ * wR, side: -1 },
          { x: this.playerWorldX - fwdX * wF + rightX * wR, z: this.playerZ - fwdZ * wF + rightZ * wR, side: 1 },
        ];
        for (const w of wheels) {
          this.spawnDust(
            w.x,
            splashY,
            w.z,
            1.45 * sprayScale,
            rightX * w.side * (2.6 + depthFactor * 1.4) + (Math.random() - 0.5) * 1.2,
            2.1 + depthFactor * 1.4 + Math.random() * 0.8,
            rightZ * w.side * (2.6 + depthFactor * 1.4) - fwdZ * (speedAbs * 0.08),
            0.55 + Math.random() * 0.2,
            true
          );
        }
      }
    } else if (this.waterSplashTimer > 0) {
      this.waterSplashTimer = 0;
    }

    // Check Arched Stone Bridge deck
    const onBridge = isOnStoneBridge(this.playerWorldX, this.playerZ);

    // Vertical suspension & jumps
    if (this.isAirborne) {
      this.currentAirTime += dt;
      this.totalAirTime += dt;
      this.playerVelY -= 32.0 * dt;
      this.playerY += this.playerVelY * dt;
      if (this.playerY <= groundY) {
        this.playerY = groundY;
        const impact = Math.min(1.5, Math.abs(this.playerVelY) / 16);
        this.audio.playLand(impact);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.16 + impact * 0.22);
        this.spawnDust(this.playerWorldX - 1.2, groundY + 0.35, this.playerZ + 1.0, 1.0, -4, 1.6, 4, 0.65);
        this.spawnDust(this.playerWorldX + 1.2, groundY + 0.35, this.playerZ + 1.0, 1.0, 4, 1.6, 4, 0.65);
        if (this.currentAirTime >= 0.65) {
          const pts = Math.round(this.currentAirTime * 220);
          this.pushCallout('Big Air', `+${pts}`, 'sky');
        }
        this.isAirborne = false;
        this.currentAirTime = 0;
        this.playerVelY = 0;
      }
    } else {
      if (groundY < this.playerY - 0.75 && this.playerSpeed > 14.0) {
        this.isAirborne = true;
        this.playerVelY = Math.max(2.0, -this.playerPitch * this.playerSpeed * 0.4);
      } else {
        // Firmly track ground height; instantly clamp upward so car never phases into dunes or steep slopes
        if (this.playerY < groundY) {
          this.playerY = groundY;
        } else {
          this.playerY = THREE.MathUtils.damp(this.playerY, groundY, 28, dt);
        }
      }
    }

    // Pitch & Roll for right-handed YXZ Euler order strictly clamped to ±0.48 rad (~27°):
    // +pitch around local +X tilts forward (-Z) UP -> frontY > backY
    // +roll  around local +Z tilts right   (+X) UP -> rightSideY > leftSideY
    const rawPitch = Math.atan2(frontY - backY, fDist * 2);
    const rawRoll = Math.atan2(rightSideY - leftSideY, rDist * 2);
    const targetPitch = this.isAirborne
      ? THREE.MathUtils.clamp(this.playerVelY * 0.028, -0.32, 0.36)
      : THREE.MathUtils.clamp(rawPitch, -0.48, 0.48);
    const targetRoll = this.isAirborne
      ? 0
      : THREE.MathUtils.clamp(rawRoll, -0.48, 0.48);

    const maxTiltStep = 1.8 * dt;
    const dampedPitch = THREE.MathUtils.damp(this.playerPitch, targetPitch, 10, dt);
    const dampedRoll = THREE.MathUtils.damp(this.playerRoll, targetRoll, 9, dt);
    this.playerPitch = THREE.MathUtils.clamp(
      this.playerPitch + THREE.MathUtils.clamp(dampedPitch - this.playerPitch, -maxTiltStep, maxTiltStep),
      -0.48,
      0.48
    );
    this.playerRoll = THREE.MathUtils.clamp(
      this.playerRoll + THREE.MathUtils.clamp(dampedRoll - this.playerRoll, -maxTiltStep, maxTiltStep),
      -0.48,
      0.48
    );

    // Chassis bounce & shudder
    const stuntShudder =
      stuntMode === 'rev'
        ? Math.sin(this.simTime * 46.0) * 0.018 * (0.65 + this.revNormalized * 0.45)
        : stuntMode === 'burnout'
          ? Math.sin(this.simTime * 34.0) * 0.016
          : 0;
    const bounce = this.isAirborne
      ? 0
      : Math.sin(this.simTime * (8.5 + Math.abs(this.playerSpeed) * 0.08)) * 0.016 + stuntShudder;

    this.playerRig.root.position.set(this.playerWorldX, this.playerY + bounce, this.playerZ);
    this.playerRig.root.rotation.order = 'YXZ';
    this.playerRig.root.rotation.set(this.playerPitch, this.playerYaw, this.playerRoll);
    this.playerRig.root.visible = true;

    // Update FreeRoamWorld animations (downward waterfall, volumetric smoke plumes, lava glow)
    this.freeRoamWorld?.update(
      dt,
      this.simTime,
      onBridge,
      this.camera.quaternion,
      this.playerWorldX,
      this.playerZ
    );

    // Wheel visuals (pass 0 pitch/roll because root.rotation already applies terrain YXZ alignment)
    this.playerRig.updateVisuals({
      dt,
      speed: this.playerSpeed,
      steerAngle: this.playerSteerAngle,
      pitch: 0,
      roll: 0,
      bounce,
      isBraking: brakeInput,
      isBoosting: this.isBoosting,
      groundClearance: Math.max(0, this.playerY - groundY),
      time: this.simTime,
    });

    // Tire smoke & dust
    if (!this.isAirborne && (Math.abs(this.playerSpeed) > 4.0 || stuntMode !== 'none')) {
      const rearDist = 2.4;
      const rearX = this.playerWorldX - fwdX * rearDist;
      const rearZ = this.playerZ - fwdZ * rearDist;
      if (Math.random() < dt * (stuntMode !== 'none' ? 24 : 12)) {
        this.spawnDust(
          rearX,
          this.playerY + 0.45,
          rearZ,
          stuntMode !== 'none' ? 1.8 : 1.2,
          0,
          0.8,
          this.playerSpeed * 0.1,
          0.5,
          false
        );
      }
    }

    // Audio engine update (strictly isolated biome zone + surface + stunts + proximity rivals)
    const frSpeed = Math.abs(this.playerSpeed);
    const frThrottle = this.isBoosting || stuntMode !== 'none' ? 1 : accelInput ? 1 : 0;
    this.audio.updateEngine({
      speedRatio: frSpeed / 48,
      speedMps: frSpeed,
      throttle: frThrottle,
      isBraking: brakeInput,
      isBoosting: this.isBoosting,
      isAirborne: this.isAirborne,
      isHandbraking: handbraking,
      slipRatio: Math.min(1, Math.abs(this.slipAngle) / 0.45),
      stuntMode,
      revNormalized: this.revNormalized,
      blizzardBlend: this.stormBlend,
      angularRollSpeed: 0,
      inWater: frInWater,
      waterDepth,
      zone: this.getActiveAudioZone(),
      vehicleType: this.getEffectiveAudioVehicleType(),
    });
    this.updateProximityRivalsAudio(dt);
    this.stepScrapeAudio(dt);

    // Smoothly blend Sandstorm, Night, and biome atmosphere in Free Roam
    this.stormBlend = THREE.MathUtils.damp(this.stormBlend, this.settings.sandstorm ? 1 : 0, 3.5, dt);
    this.nightBlend = THREE.MathUtils.damp(
      this.nightBlend,
      this.settings.timeOfDay === 'night' ? 1 : 0,
      4.5,
      dt
    );
    const biome = freeRoamBiomeAt(this.playerWorldX, this.playerZ);
    this.volcanicBlend = THREE.MathUtils.damp(this.volcanicBlend, biome.volcanicBlend, 1.8, dt);
    this.oasisBlend = THREE.MathUtils.damp(this.oasisBlend, biome.oasisBlend, 1.8, dt);

    // Blowing sandstorm dust/ash gusts across the player's heading in Free Roam
    if (this.stormBlend > 0.05) {
      this.stormGustAccum += dt * (24 * this.stormBlend);
      while (this.stormGustAccum >= 1) {
        this.stormGustAccum -= 1;
        const lead = this.volcanicBlend > 0.1 ? -4.5 + Math.random() * 28.5 : 4 + Math.random() * 24;
        const lateral = (Math.random() - 0.5) * 26;
        const gx = this.playerWorldX + fwdX * lead + rightX * lateral;
        const gz = this.playerZ + fwdZ * lead + rightZ * lateral;
        const gy = freeRoamGroundHeight(gx, gz) + 0.6 + Math.random() * 3.6;
        const windSpeed = 16 + Math.random() * 14;
        this.spawnDust(
          gx,
          gy,
          gz,
          2.2 + Math.random() * 2.4,
          rightX * windSpeed,
          0.4 + Math.random() * 1.2,
          rightZ * windSpeed + fwdZ * (this.playerSpeed * 0.15),
          (this.volcanicBlend > 0.1 ? 0.34 : 0.26) * this.stormBlend
        );
      }
    }

    // Remote multiplayer players update & particles
    this.updateRemotePlayers(dt);
    this.updateParticles(dt);
    this.updateCamera(dt, false);

    this.applyStormAtmosphere();
    this.camera.updateMatrixWorld();
    if (this.csm && !this.isMobile60FpsActive()) {
      if (Math.abs(this.camera.fov - this.lastCsmFov) > 0.4) {
        this.lastCsmFov = this.camera.fov;
        this.csm.updateFrustums();
      }
      this.csm.update();
    }
    this.skyMesh.position.copy(this.camera.position);
    this.sunGroup.position.set(this.playerWorldX, 0, this.playerZ);
    this.emitHud();
  }

  private stepMountainPassSimulation(dt: number): void {
    this.currentCallout = null;
    this.calloutTimer = 0;

    let manualSteerInput = 0;
    if (this.keys.left) manualSteerInput -= 1;
    if (this.keys.right) manualSteerInput += 1;
    if (this.touchSteer !== 0) manualSteerInput = this.touchSteer;

    const handbraking = this.keys.handbrake && !this.isAirborne;
    const manualAccelInput = this.keys.up || this.touchAccel;
    const brakeInput = this.keys.down || this.touchBrake;
    const autoSteerEnabled = Boolean(this.settings.autoSteer);
    const autoSteerActive = autoSteerEnabled && !brakeInput && !handbraking;

    let steerInput = manualSteerInput;
    let accelInput = manualAccelInput;
    let autoCruiseTarget: number | null = null;

    // Mountain Pass speed cap: 65 km/h (18.05 m/s) when toggle ON, 95 km/h (26.38 m/s) normal speed when OFF
    const normalMaxForward = this.settings.speedCap65 ? 18.05 : 26.38;

    if (autoSteerActive) {
      accelInput = true;
      const curCs = mountainPassCrossSection(this.playerWorldX, this.playerZ);
      const speedNow = Math.hypot(this.freeVelX, this.freeVelZ);
      const lookAheadArc = THREE.MathUtils.clamp(9.0 + speedNow * 0.48, 10.5, 22.0);
      const lookAheadZ = this.playerZ - lookAheadArc / curCs.sec;
      const targetCs = mountainPassCrossSection(mountainPassCenterX(lookAheadZ), lookAheadZ);

      // Stay centered in the right uphill lane with generous guardrail & oncoming clearance
      let targetLanePerp = 2.6;

      // Gently glide toward the road center if a slower same-lane AI biker is directly ahead
      let bikerAhead = false;
      let oncomingClose = false;
      for (let i = 0; i < this.mpAiBikers.length; i++) {
        const b = this.mpAiBikers[i];
        const dz = b.z - this.playerZ;
        if (b.direction > 0 && dz < -1.5 && dz > -34 && b.laneOffset > 0.8) {
          bikerAhead = true;
        }
        if (b.direction < 0 && dz < 8 && dz > -48) {
          oncomingClose = true;
        }
      }
      if (bikerAhead && !oncomingClose) {
        targetLanePerp = 0.55;
      }

      const targetX = targetCs.centerX + targetCs.outNx * targetLanePerp;
      const targetZ = lookAheadZ + targetCs.outNz * targetLanePerp;
      const desiredYaw = Math.atan2(-(targetX - this.playerWorldX), -(targetZ - this.playerZ));
      const yawErr = Math.atan2(
        Math.sin(desiredYaw - this.playerYaw),
        Math.cos(desiredYaw - this.playerYaw)
      );

      // Cross-track correction keeps vehicle comfortably off guardrails and inner tunnel walls
      const lateralErr = targetLanePerp - curCs.perpDist;
      const edgeBias =
        curCs.perpDist > 3.7
          ? -THREE.MathUtils.clamp((curCs.perpDist - 3.7) * 0.42, 0, 0.65)
          : curCs.perpDist < -3.7
            ? THREE.MathUtils.clamp((-3.7 - curCs.perpDist) * 0.42, 0, 0.65)
            : 0;

      if (manualSteerInput === 0) {
        if (Math.abs(yawErr) > Math.PI * 0.55) {
          // If turned nearly downhill when enabled, steer smoothly back uphill
          steerInput = yawErr > 0 ? -1 : 1;
        } else {
          const latTerm = THREE.MathUtils.clamp(lateralErr * 0.14, -0.36, 0.36);
          steerInput = THREE.MathUtils.clamp(-yawErr * 2.55 + latTerm + edgeBias, -1, 1);
        }
      }

      // Measure upcoming road curvature to ease cornering speed smoothly without halting
      const slopeAhead1 = mountainPassSlopeX(this.playerZ - 14 / curCs.sec);
      const slopeAhead2 = mountainPassSlopeX(this.playerZ - 28 / curCs.sec);
      const curveSharpness = Math.max(
        Math.abs(slopeAhead1 - curCs.slopeX),
        Math.abs(slopeAhead2 - slopeAhead1)
      );
      const alignPenalty = THREE.MathUtils.clamp(Math.abs(yawErr) * 9.5, 0, normalMaxForward * 0.42);
      const curvePenalty = THREE.MathUtils.clamp(curveSharpness * 10.5, 0, normalMaxForward * 0.32);
      const minCruise = Math.min(normalMaxForward, Math.max(10.5, normalMaxForward * 0.65));
      autoCruiseTarget = Math.max(minCruise, normalMaxForward - Math.max(curvePenalty, alignPenalty));
    }

    const stuntMode = classifyExhaustStunt(
      { up: accelInput, down: brakeInput, handbrake: this.keys.handbrake },
      this.isAirborne
    );
    this.exhaustStuntMode = stuntMode;
    const backfire = stepBackfire(this.backfireState, stuntMode, dt);
    this.backfireIntensity = backfire.intensity;
    this.revNormalized = backfire.revNormalized;

    // Nitrous is completely disabled in Mountain Pass scenic cruising mode
    this.isBoosting = false;
    this.keys.boost = false;
    this.touchBoost = false;
    this.nitro = 0;

    if (backfire.fired) {
      this.audio.playBackfire(backfire.intensity);
      this.shakeIntensity = Math.max(this.shakeIntensity, stuntMode === 'rev' ? 0.14 : 0.09);
      const exSin = Math.sin(this.playerYaw);
      const exCos = Math.cos(this.playerYaw);
      this.spawnDust(
        this.playerWorldX + exSin * 2.4,
        this.playerY + 0.72,
        this.playerZ + exCos * 2.4,
        stuntMode === 'rev' ? 1.45 : 1.2,
        exSin * 2.2,
        0.95,
        exCos * 3.4,
        0.45,
        false
      );
    }

    // Progressive steering rack matching Racing / Free Roam (slightly crisper under Auto-Steer)
    const rackRate = autoSteerActive && manualSteerInput === 0 ? 11.2 : steerInput !== 0 ? 7.8 : 10.5;
    this.steerRack = THREE.MathUtils.damp(this.steerRack, steerInput, rackRate, dt);
    this.playerSteerAngle = -this.steerRack * 0.46;

    // World-space inertia momentum vector decomposed into chassis forward & right axes
    const prevVelX = this.freeVelX;
    const prevVelZ = this.freeVelZ;
    let fwdX = -Math.sin(this.playerYaw);
    let fwdZ = -Math.cos(this.playerYaw);
    let rightX = Math.cos(this.playerYaw);
    let rightZ = -Math.sin(this.playerYaw);

    let localFwd = this.freeVelX * fwdX + this.freeVelZ * fwdZ;
    let localLat = this.freeVelX * rightX + this.freeVelZ * rightZ;

    // Yaw inertia with progressive torque, caster damping, 360° turning & reverse steer inversion
    const absFwd = Math.abs(localFwd);
    const totalSpeed = Math.hypot(this.freeVelX, this.freeVelZ);
    const inReverse = localFwd < -0.15;
    const steerSign = inReverse ? 1 : -1;
    const movingFactor = totalSpeed < 0.35 ? 0 : THREE.MathUtils.clamp(totalSpeed / 8.5, 0, 1);
    const sens = autoSteerActive && manualSteerInput === 0 ? 1.18 : this.settings.sensitivity;
    const groundGrip = this.isAirborne ? 0.14 : 1.0;
    const baseTurnRate = (handbraking ? 3.25 : 2.38) * sens;
    const speedCurve = 1.0 / (1.0 + totalSpeed * 0.021);
    const targetYawRate = this.steerRack * baseTurnRate * speedCurve * movingFactor * steerSign;
    const yawGain = autoSteerActive && manualSteerInput === 0 ? 13.5 : handbraking ? 9.5 : 10.8;
    const yawAccel = (targetYawRate - this.freeYawRate) * yawGain * groundGrip;
    this.freeYawRate += yawAccel * dt;
    if (totalSpeed < 0.8 && steerInput === 0) {
      this.freeYawRate = THREE.MathUtils.damp(this.freeYawRate, 0, 14.0, dt);
    }
    this.playerYaw += this.freeYawRate * dt;
    this.yawRate = -this.freeYawRate;

    // Refresh chassis basis after yaw step
    fwdX = -Math.sin(this.playerYaw);
    fwdZ = -Math.cos(this.playerYaw);
    rightX = Math.cos(this.playerYaw);
    rightZ = -Math.sin(this.playerYaw);

    const maxReverse = -11.0;
    const targetMaxForward = autoCruiseTarget !== null ? autoCruiseTarget : normalMaxForward;
    if (handbraking) {
      localFwd = THREE.MathUtils.damp(localFwd, 0, 6.2, dt);
      if (Math.abs(localFwd) < 0.08) localFwd = 0;
    } else if (stuntMode === 'burnout') {
      localFwd = THREE.MathUtils.damp(localFwd, 0, 12.0, dt);
      if (Math.abs(localFwd) < 0.08) localFwd = 0;
    } else if (accelInput) {
      if (localFwd < 0) {
        localFwd += 26.0 * dt;
      } else if (localFwd < targetMaxForward) {
        const accelCurve = 1.0 - (localFwd / normalMaxForward) * 0.50;
        localFwd = Math.min(targetMaxForward, localFwd + 12.4 * accelCurve * dt);
      } else {
        localFwd = THREE.MathUtils.damp(localFwd, targetMaxForward, autoCruiseTarget !== null ? 3.2 : 4.8, dt);
      }
    } else if (brakeInput) {
      if (localFwd > 0.5) {
        localFwd = Math.max(0, localFwd - 24.0 * dt);
      } else {
        localFwd = Math.max(maxReverse, localFwd - 10.5 * dt);
      }
    } else {
      localFwd = THREE.MathUtils.damp(localFwd, 0, 1.05, dt);
      if (Math.abs(localFwd) < 0.06) localFwd = 0;
    }
    if (localFwd > normalMaxForward + 0.02) {
      localFwd = THREE.MathUtils.damp(localFwd, normalMaxForward, 5.2, dt);
    } else if (localFwd > normalMaxForward) {
      localFwd = normalMaxForward;
    }

    // Tire lateral grip allowing natural drift slip when cornering hard or pulling handbrake
    const tireGrip = (handbraking ? 1.8 : this.isBoosting ? 3.8 : 5.2) * groundGrip;
    localLat = THREE.MathUtils.damp(localLat, 0, tireGrip, dt);
    if (Math.abs(localLat) < 0.02 && totalSpeed < 0.4) localLat = 0;

    // Reconstruct world momentum velocity
    this.freeVelX = fwdX * localFwd + rightX * localLat;
    this.freeVelZ = fwdZ * localFwd + rightZ * localLat;
    this.playerSpeed = localFwd;
    if (this.playerSpeed > this.topSpeed) this.topSpeed = this.playerSpeed;

    // Compute true slip angle and filtered lateral acceleration for suspension lean & dirt bike banking
    if (totalSpeed > 1.5 && absFwd > 0.5) {
      this.slipAngle = THREE.MathUtils.clamp(Math.atan2(-localLat, Math.max(absFwd, 8.0)), -0.62, 0.62);
    } else {
      this.slipAngle = THREE.MathUtils.damp(this.slipAngle, 0, 10.0, dt);
    }
    const rawLatAccel = THREE.MathUtils.clamp(
      ((this.freeVelX - prevVelX) * rightX + (this.freeVelZ - prevVelZ) * rightZ) / Math.max(dt, 0.008),
      -42,
      42
    );
    this.smoothedLatAccel = THREE.MathUtils.damp(this.smoothedLatAccel, rawLatAccel, 9.0, dt);

    const prevX = this.playerWorldX;
    const prevZ = this.playerZ;
    this.playerWorldX += this.freeVelX * dt;
    this.playerZ += this.freeVelZ * dt;
    this.distance += Math.hypot(this.playerWorldX - prevX, this.playerZ - prevZ);

    // Tightened guardrail & tunnel-wall collision pushback sized to exact vehicle half-width
    const vehicleHalfW = this.getVehicleHalfWidth();
    const colRes = resolveMountainPassCollisions(
      this.playerWorldX,
      this.playerZ,
      prevX,
      prevZ,
      vehicleHalfW
    );
    if (colRes.hit) {
      this.playerWorldX = colRes.x;
      this.playerZ = colRes.z;
      const intoVel = this.freeVelX * colRes.nx + this.freeVelZ * colRes.nz;
      const impactSpeed = Math.hypot(this.freeVelX, this.freeVelZ);
      if (intoVel < 0) {
        // Cancel inward component with gentle metallic rebound + glancing slide friction
        this.freeVelX -= colRes.nx * intoVel * 1.22;
        this.freeVelZ -= colRes.nz * intoVel * 1.22;
        this.freeVelX *= 0.93;
        this.freeVelZ *= 0.93;
      } else {
        this.freeVelX *= 0.95;
        this.freeVelZ *= 0.95;
      }
      const postColFwd = this.freeVelX * fwdX + this.freeVelZ * fwdZ;
      if (postColFwd > normalMaxForward) {
        const excess = postColFwd - normalMaxForward;
        this.freeVelX -= fwdX * excess;
        this.freeVelZ -= fwdZ * excess;
        this.playerSpeed = normalMaxForward;
      } else {
        this.playerSpeed = postColFwd;
      }
      if (impactSpeed > 1.2) {
        this.guardrailScrapeHold = 0.16;
        this.guardrailScrapeSpeed = impactSpeed;
        this.guardrailScrapeMat = 'steel';
      }
      if (impactSpeed > 4.5 && this.scrapeSoundCooldown <= 0) {
        const contactX = colRes.x - colRes.nx * (vehicleHalfW * 0.85);
        const contactZ = colRes.z - colRes.nz * (vehicleHalfW * 0.85);
        const sparkCount = intoVel < -10 ? 15 : 9;
        this.spawnSparkBurst(
          contactX,
          this.playerY + 0.68,
          contactZ,
          sparkCount,
          -this.freeVelX * 0.35 + colRes.nx * 5.2,
          -this.freeVelZ * 0.35 + colRes.nz * 5.2,
          true
        );
        if (intoVel < -4.2) {
          this.audio.playGuardrailImpact('steel', Math.min(1.4, Math.abs(intoVel) / 11.5));
        }
        this.shakeIntensity = Math.max(this.shakeIntensity, intoVel < -10 ? 0.17 : 0.085);
        this.scrapeSoundCooldown = 0.11;
      }
    }
    if (this.scrapeSoundCooldown > 0) this.scrapeSoundCooldown = Math.max(0, this.scrapeSoundCooldown - dt);

    // 4-wheel road/slope suspension sampling aligned with playerYaw
    const centerGroundY = mountainPassGroundHeight(this.playerWorldX, this.playerZ);
    const fDist = 1.85;
    const rDist = 1.12;
    const flY = mountainPassGroundHeight(
      this.playerWorldX + fwdX * fDist - rightX * rDist,
      this.playerZ + fwdZ * fDist - rightZ * rDist
    );
    const frY = mountainPassGroundHeight(
      this.playerWorldX + fwdX * fDist + rightX * rDist,
      this.playerZ + fwdZ * fDist + rightZ * rDist
    );
    const rlY = mountainPassGroundHeight(
      this.playerWorldX - fwdX * fDist - rightX * rDist,
      this.playerZ - fwdZ * fDist - rightZ * rDist
    );
    const rrY = mountainPassGroundHeight(
      this.playerWorldX - fwdX * fDist + rightX * rDist,
      this.playerZ - fwdZ * fDist + rightZ * rDist
    );
    const frontY = (flY + frY) * 0.5;
    const backY = (rlY + rrY) * 0.5;
    const rightSideY = (frY + rrY) * 0.5;
    const leftSideY = (flY + rlY) * 0.5;
    const groundY = Math.max(centerGroundY, (flY + frY + rlY + rrY) * 0.25);

    if (this.isAirborne) {
      this.currentAirTime += dt;
      this.totalAirTime += dt;
      this.playerVelY -= 32.0 * dt;
      this.playerY += this.playerVelY * dt;
      if (this.playerY <= groundY) {
        this.playerY = groundY;
        const impact = Math.min(1.5, Math.abs(this.playerVelY) / 16);
        this.audio.playLand(impact);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.14 + impact * 0.18);
        this.isAirborne = false;
        this.currentAirTime = 0;
        this.playerVelY = 0;
      }
    } else {
      if (groundY < this.playerY - 0.85 && this.playerSpeed > 16.0) {
        this.isAirborne = true;
        this.playerVelY = Math.max(1.5, -this.playerPitch * this.playerSpeed * 0.35);
      } else if (this.playerY < groundY) {
        this.playerY = groundY;
      } else {
        this.playerY = THREE.MathUtils.damp(this.playerY, groundY, 28, dt);
      }
    }

    // 2nd-order critically damped suspension pitch & roll springs matching Racing Mode feel
    const rawPitch = Math.atan2(frontY - backY, fDist * 2);
    const rawRoll = Math.atan2(rightSideY - leftSideY, rDist * 2);
    const dynPitchBias = this.isBoosting
      ? 0.068
      : stuntMode === 'burnout'
        ? 0.022
        : stuntMode === 'rev'
          ? 0.028 * this.revNormalized
          : brakeInput && this.playerSpeed > 1.0
            ? -0.068
            : handbraking && this.playerSpeed > 1.0
              ? -0.052
              : accelInput && this.playerSpeed < normalMaxForward - 1.5
                ? 0.032
                : 0;
    const targetPitch = this.isAirborne
      ? THREE.MathUtils.clamp(this.playerVelY * 0.028, -0.32, 0.36)
      : THREE.MathUtils.clamp(
          rawPitch + dynPitchBias - Math.abs(this.freeYawRate) * 0.008,
          -0.45,
          0.45
        );
    const dynRoll = this.isAirborne
      ? 0
      : THREE.MathUtils.clamp(this.smoothedLatAccel * 0.0038 + this.slipAngle * 0.11, -0.15, 0.15);
    const targetRoll = this.isAirborne
      ? 0
      : THREE.MathUtils.clamp(rawRoll + dynRoll, -0.45, 0.45);

    const pitchStiffness = 32.0;
    const pitchDamping = 11.0;
    const pitchAccel = (targetPitch - this.playerPitch) * pitchStiffness - this.pitchVel * pitchDamping;
    this.pitchVel += pitchAccel * dt;
    this.playerPitch = THREE.MathUtils.clamp(this.playerPitch + this.pitchVel * dt, -0.45, 0.45);

    const rollStiffness = 38.0;
    const rollDamping = 12.2;
    const rollAccel = (targetRoll - this.playerRoll) * rollStiffness - this.rollVel * rollDamping;
    this.rollVel += rollAccel * dt;
    this.playerRoll = THREE.MathUtils.clamp(this.playerRoll + this.rollVel * dt, -0.45, 0.45);

    const stuntShudder =
      stuntMode === 'rev'
        ? Math.sin(this.simTime * 46.0) * 0.018 * (0.65 + this.revNormalized * 0.45)
        : stuntMode === 'burnout'
          ? Math.sin(this.simTime * 34.0) * 0.016
          : 0;
    const bounce = this.isAirborne
      ? 0
      : Math.sin(this.simTime * (8.5 + Math.abs(this.playerSpeed) * 0.08)) * 0.012 + stuntShudder;

    this.playerRig.root.position.set(this.playerWorldX, this.playerY + bounce, this.playerZ);
    this.playerRig.root.rotation.order = 'YXZ';
    this.playerRig.root.rotation.set(this.playerPitch, this.playerYaw, this.playerRoll);
    this.playerRig.root.visible = true;

    this.playerRig.updateVisuals({
      dt,
      speed: this.playerSpeed,
      steerAngle: this.playerSteerAngle,
      pitch: 0,
      roll: 0,
      bounce,
      latAccel: this.smoothedLatAccel,
      isBraking: brakeInput,
      isBoosting: this.isBoosting,
      groundClearance: Math.max(0, this.playerY - groundY),
      time: this.simTime,
    });

    const isHardDrifting =
      !this.isAirborne && Math.abs(this.slipAngle) > 0.16 && Math.abs(this.playerSpeed) > 10.0;
    if (
      !this.isAirborne &&
      (stuntMode !== 'none' || isHardDrifting || (handbraking && totalSpeed > 6.0)) &&
      Math.random() < dt * (stuntMode !== 'none' ? 20 : 14)
    ) {
      this.spawnDust(
        this.playerWorldX - fwdX * 2.2,
        this.playerY + 0.42,
        this.playerZ - fwdZ * 2.2,
        isHardDrifting ? 1.25 : 1.45,
        -this.freeVelX * 0.08,
        0.75,
        -this.freeVelZ * 0.08,
        isHardDrifting ? 0.34 : 0.42,
        false
      );
    }

    const mpAudioTun = mountainPassTunnelAt(this.playerZ);
    const mpBlizzardAudio =
      this.stormBlend * (1 - mpAudioTun.blend * 0.72);
    const mpSpeed = Math.abs(this.playerSpeed);
    const mpThrottle = stuntMode !== 'none' ? 1 : accelInput ? 1 : 0;
    this.audio.updateEngine({
      speedRatio: (mpSpeed / 26.38) * 0.85,
      speedMps: mpSpeed,
      throttle: mpThrottle,
      isBraking: brakeInput,
      isBoosting: this.isBoosting,
      isAirborne: this.isAirborne,
      isHandbraking: handbraking,
      slipRatio: Math.min(1, Math.abs(this.slipAngle) / 0.42),
      stuntMode,
      revNormalized: this.revNormalized,
      blizzardBlend: mpBlizzardAudio,
      angularRollSpeed: 0,
      zone: 'mountain_pass',
      vehicleType: this.getEffectiveAudioVehicleType(),
    });
    this.updateProximityRivalsAudio(dt);
    this.stepScrapeAudio(dt);

    // Smoothly blend Alpine Blizzard snow accumulation, glacial fog, and falling snow
    this.stormBlend = THREE.MathUtils.damp(
      this.stormBlend,
      this.settings.sandstorm ? 1 : 0,
      1.35,
      dt
    );
    this.nightBlend = THREE.MathUtils.damp(
      this.nightBlend,
      this.settings.timeOfDay === 'night' ? 1 : 0,
      4.5,
      dt
    );
    this.volcanicBlend = 0;
    this.oasisBlend = 0;

    // Sync headlight pose & tunnel shelter before updating Mountain Pass falling snow & god-ray cones
    this.cHeadlightDir.set(0, -0.11, -1).applyQuaternion(this.playerRig.root.quaternion).normalize();
    this.cHeadlightPos.set(
      this.playerRig.root.position.x + this.cHeadlightDir.x * 1.9,
      this.playerRig.root.position.y + 1.25,
      this.playerRig.root.position.z + this.cHeadlightDir.z * 1.9
    );
    atmosphereUniforms.snowBlend.value = this.stormBlend;
    atmosphereUniforms.inTunnel.value =
      mountainPassTunnelCeilingAt(this.playerWorldX, this.playerZ) !== null ? mpAudioTun.blend : 0;
    atmosphereUniforms.headlightPos.value.copy(this.cHeadlightPos);
    atmosphereUniforms.headlightDir.value.copy(this.cHeadlightDir);

    // Stream 3-tier LOD Mountain Pass terrain, lake water, vegetation, snowstorm, and volumetric cloud deck
    this.mountainPassWorld?.update(
      this.simTime,
      this.playerWorldX,
      this.playerZ,
      this.nightBlend,
      this.stormBlend,
      this.cHeadlightPos,
      this.cHeadlightDir,
      dt
    );

    // Update occasional passing AI adventure dirt bikers on the mountain highway
    this.updateMountainPassAiBikers(dt, vehicleHalfW);
    if (this.playerSpeed > normalMaxForward) {
      this.playerSpeed = normalMaxForward;
    }

    this.updateRemotePlayers(dt);
    this.updateParticles(dt);
    this.updateCamera(dt, false);

    this.applyStormAtmosphere();
    this.camera.updateMatrixWorld();
    if (this.csm && !this.isMobile60FpsActive()) {
      if (Math.abs(this.camera.fov - this.lastCsmFov) > 0.4) {
        this.lastCsmFov = this.camera.fov;
        this.csm.updateFrustums();
      }
      this.csm.update();
    }
    this.skyMesh.position.copy(this.camera.position);
    this.sunGroup.position.set(this.playerWorldX, 0, this.playerZ);
    this.emitHud();
  }

  private clearMountainPassAiBikers(): void {
    for (let i = 0; i < this.mpAiBikers.length; i++) {
      const b = this.mpAiBikers[i];
      this.scene?.remove(b.rig.root);
      b.rig.dispose();
    }
    this.mpAiBikers = [];
  }

  private spawnMountainPassAiBiker(): void {
    if (!this.scene || this.mpAiBikers.length >= 4) return;
    // Mostly oncoming riders in opposite (left) lane, occasionally riders cruising ahead in right lane
    const oncoming = Math.random() < 0.72;
    const direction: 1 | -1 = oncoming ? 1 : -1;
    const spawnDist = oncoming ? 165 + Math.random() * 115 : 85 + Math.random() * 75;
    const spawnZ = this.playerZ - spawnDist;
    const laneJitter = (Math.random() - 0.5) * 0.85;
    const laneOffset = (oncoming ? -MOUNTAIN_PASS_LANE_OFFSET : MOUNTAIN_PASS_LANE_OFFSET) + laneJitter;

    // Avoid spawning overlapping another rider in the same lane
    for (let i = 0; i < this.mpAiBikers.length; i++) {
      const other = this.mpAiBikers[i];
      if (other.direction === direction && Math.abs(other.z - spawnZ) < 55) return;
    }

    const livery = AI_BIKER_LIVERIES[this.mpBikerLiveryIdx % AI_BIKER_LIVERIES.length];
    this.mpBikerLiveryIdx++;
    const rig = createDesertBikeRig(livery, this.textures, false);
    rig.setBloomEnabled(this.settings.bloom !== false);

    const bx = mountainPassCenterX(spawnZ) + laneOffset;
    const by = mountainPassGroundHeight(bx, spawnZ);
    const slope = mountainPassSlopeX(spawnZ);
    const yaw = direction === -1 ? Math.atan2(slope, 1) : Math.atan2(-slope, -1);

    rig.root.position.set(bx, by, spawnZ);
    rig.root.rotation.order = 'YXZ';
    rig.root.rotation.set(0, yaw, 0);
    rig.root.visible = true;
    this.scene.add(rig.root);

    this.mpAiBikers.push({
      rig,
      z: spawnZ,
      laneOffset,
      direction,
      speed: oncoming ? 14.5 + Math.random() * 7.5 : 13.5 + Math.random() * 5.0,
      yaw,
      pitch: 0,
      steerAngle: 0,
      latAccel: 0,
      bobPhase: Math.random() * Math.PI * 2,
      passedBySoundPlayed: false,
      bumpCooldown: 0,
    });
  }

  private updateMountainPassAiBikers(dt: number, playerHalfW: number): void {
    this.mpBikerSpawnTimer -= dt;
    if (this.mpBikerSpawnTimer <= 0) {
      this.spawnMountainPassAiBiker();
      this.mpBikerSpawnTimer = 5.5 + Math.random() * 5.0;
    }

    const fwdX = -Math.sin(this.playerYaw);
    const fwdZ = -Math.cos(this.playerYaw);
    const rightX = Math.cos(this.playerYaw);
    const rightZ = -Math.sin(this.playerYaw);

    for (let i = this.mpAiBikers.length - 1; i >= 0; i--) {
      const b = this.mpAiBikers[i];
      b.z += b.direction * b.speed * dt;
      if (b.bumpCooldown > 0) b.bumpCooldown = Math.max(0, b.bumpCooldown - dt);

      // Despawn cleanly when far behind or far ahead of the player
      if (b.z > this.playerZ + 110 || b.z < this.playerZ - 360) {
        this.scene?.remove(b.rig.root);
        b.rig.dispose();
        this.mpAiBikers.splice(i, 1);
        continue;
      }

      const bx = mountainPassCenterX(b.z) + b.laneOffset;
      const by = mountainPassGroundHeight(bx, b.z);
      const slopeHere = mountainPassSlopeX(b.z);
      const slopeAhead = mountainPassSlopeX(b.z + b.direction * 14);
      const targetYaw =
        b.direction === -1 ? Math.atan2(slopeHere, 1) : Math.atan2(-slopeHere, -1);
      const aheadYaw =
        b.direction === -1 ? Math.atan2(slopeAhead, 1) : Math.atan2(-slopeAhead, -1);
      const yawDelta = Math.atan2(Math.sin(aheadYaw - targetYaw), Math.cos(aheadYaw - targetYaw));
      b.yaw = targetYaw;

      const byAhead = mountainPassGroundHeight(
        mountainPassCenterX(b.z + b.direction * 1.8) + b.laneOffset,
        b.z + b.direction * 1.8
      );
      const byBack = mountainPassGroundHeight(
        mountainPassCenterX(b.z - b.direction * 1.8) + b.laneOffset,
        b.z - b.direction * 1.8
      );
      const targetPitch = THREE.MathUtils.clamp(Math.atan2(byAhead - byBack, 3.6), -0.35, 0.35);
      b.pitch = THREE.MathUtils.damp(b.pitch, targetPitch, 9.0, dt);

      // Natural steering and lateral G lean into mountain curves
      const targetSteer = THREE.MathUtils.clamp(yawDelta * 2.8, -0.34, 0.34);
      const targetLatAccel = THREE.MathUtils.clamp(-yawDelta * b.speed * 1.9, -16, 16);
      b.steerAngle = THREE.MathUtils.damp(b.steerAngle, targetSteer, 7.5, dt);
      b.latAccel = THREE.MathUtils.damp(b.latAccel, targetLatAccel, 6.5, dt);

      const bounce = Math.sin(this.simTime * 7.5 + b.bobPhase) * 0.01;
      b.rig.root.position.set(bx, by + bounce, b.z);
      b.rig.root.rotation.order = 'YXZ';
      b.rig.root.rotation.set(b.pitch, b.yaw, 0);

      b.rig.updateVisuals({
        dt,
        speed: b.speed,
        steerAngle: b.steerAngle,
        pitch: 0,
        roll: 0,
        bounce,
        latAccel: b.latAccel,
        isBraking: false,
        isBoosting: false,
        groundClearance: 0,
        time: this.simTime + b.bobPhase,
      });

      const dx = bx - this.playerWorldX;
      const dz = b.z - this.playerZ;
      const dist = Math.hypot(dx, dz);
      if (!b.passedBySoundPlayed && dist < 14.5) {
        b.passedBySoundPlayed = true;
      }

      // Non-lethal gentle bump deflection if player brushes against an AI biker
      const minSepX = playerHalfW + 0.62;
      if (Math.abs(dx) < minSepX && Math.abs(dz) < 2.85 && b.bumpCooldown <= 0) {
        b.bumpCooldown = 0.45;
        const pushDir = dx >= 0 ? -1 : 1; // push player away from biker
        const sepX = (minSepX - Math.abs(dx)) * 0.6 + 0.35;
        this.playerWorldX += pushDir * sepX;
        const clampedBump = resolveMountainPassCollisions(
          this.playerWorldX,
          this.playerZ,
          this.playerWorldX - pushDir * sepX,
          this.playerZ,
          playerHalfW
        );
        if (clampedBump.hit) {
          this.playerWorldX = clampedBump.x;
          this.playerZ = clampedBump.z;
        }
        this.freeVelX += pushDir * 3.2;
        this.freeVelX *= 0.9;
        this.freeVelZ *= 0.9;
        this.playerSpeed = this.freeVelX * fwdX + this.freeVelZ * fwdZ;
        // Gently nudge biker back toward lane without throwing it off the cliff
        b.laneOffset = THREE.MathUtils.clamp(
          b.laneOffset - pushDir * 0.45,
          -(MOUNTAIN_PASS_ROAD_HALF_WIDTH - 1.45),
          MOUNTAIN_PASS_ROAD_HALF_WIDTH - 1.45
        );
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.085);
        this.audio.playVehicleImpact('desert-bike', Math.max(6, Math.abs(this.playerSpeed) * 0.5));
        this.vehicleScrapeHold = 0.14;
        this.vehicleScrapeSpeed = Math.max(5, Math.abs(this.playerSpeed) * 0.45);
      }
    }
  }

  private getEffectiveAudioVehicleType(): AudioVehicleType {
    if (this.settings.modelTier === 'high') {
      return 'buggy';
    }
    return normalizeAudioVehicleType(this.settings.vehicleType);
  }

  private getActiveAudioZone(): AudioZone {
    return resolveAudioZone({
      mode: this.currentMode,
      volcanicBlend: this.volcanicBlend,
      oasisBlend: this.oasisBlend,
    });
  }

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public playUiHover(): void {
    this.audio.playUiHover();
  }

  public playUiClick(): void {
    this.audio.playUiClick();
  }

  public playUiConfirm(): void {
    this.audio.playUiConfirm();
  }

  private resetAudioTracking(): void {
    this.prevBarrelRollAngle = this.barrelRollAngle;
    this.vehicleScrapeHold = 0;
    this.vehicleScrapeSpeed = 0;
    this.guardrailScrapeHold = 0;
    this.guardrailScrapeSpeed = 0;
    this.prevPlayerInWater = false;
    this.cutscenePrevDistL = -1;
    this.cutscenePrevDistR = -1;
    this.rivalPrevDistMap.clear();
    this.audio.updateVehicleScrape(false, 0);
    this.audio.updateGuardrailScrape(false, 0);
    this.audio.updateRivalsAudio([]);
  }

  private stepScrapeAudio(dt: number): void {
    if (this.vehicleScrapeHold > 0) {
      this.vehicleScrapeHold = Math.max(0, this.vehicleScrapeHold - dt);
    }
    if (this.guardrailScrapeHold > 0) {
      this.guardrailScrapeHold = Math.max(0, this.guardrailScrapeHold - dt);
    }
    this.audio.updateVehicleScrape(this.vehicleScrapeHold > 0, this.vehicleScrapeSpeed);
    this.audio.updateGuardrailScrape(
      this.guardrailScrapeHold > 0,
      this.guardrailScrapeSpeed,
      this.guardrailScrapeMat
    );
  }

  private updateProximityRivalsAudio(dt: number): void {
    if (this.phase !== 'playing') {
      this.rivalPrevDistMap.clear();
      this.audio.updateRivalsAudio([]);
      return;
    }

    const safeDt = Math.max(dt, 0.008);
    const rightX = Math.cos(this.playerYaw);
    const rightZ = -Math.sin(this.playerYaw);
    const samples: RivalAudioSample[] = [];
    const seenIds = new Set<string>();

    const pushSample = (
      id: string,
      vehicleType: AudioVehicleType,
      speedRatio: number,
      isBoosting: boolean,
      worldX: number,
      worldZ: number
    ) => {
      const dx = worldX - this.playerWorldX;
      const dz = worldZ - this.playerZ;
      const dist = Math.hypot(dx, dz);
      seenIds.add(id);
      const prevDist = this.rivalPrevDistMap.get(id);
      this.rivalPrevDistMap.set(id, dist);
      if (dist >= 45) return;
      const closingSpeed = prevDist !== undefined ? (prevDist - dist) / safeDt : 0;
      const relRightX = dx * rightX + dz * rightZ;
      samples.push({
        id,
        vehicleType,
        speedRatio: Math.max(0, Math.min(1.35, speedRatio)),
        isBoosting,
        relRightX,
        distance: dist,
        closingSpeed,
      });
    };

    if (this.currentMode === 'normal') {
      for (let i = 0; i < this.rivals.length; i++) {
        const rv = this.rivals[i];
        if (!rv.rig.root.visible) continue;
        const wx = trackCenterX(rv.z) + rv.offsetX;
        pushSample(
          `ai-rv-${i}`,
          normalizeAudioVehicleType(rv.vehicleType),
          Math.abs(rv.speed) / 48,
          rv.boostTimer > 0,
          wx,
          rv.z
        );
      }
    } else if (this.currentMode === 'mountain-pass') {
      for (let i = 0; i < this.mpAiBikers.length; i++) {
        const b = this.mpAiBikers[i];
        const bx = mountainPassCenterX(b.z) + b.laneOffset;
        pushSample(
          `mp-bike-${i}`,
          'desert-bike',
          Math.abs(b.speed) / 30,
          false,
          bx,
          b.z
        );
      }
    }

    for (const [id, entry] of this.remotePlayers.entries()) {
      const vType: AudioVehicleType =
        entry.modelTier === 'high' ? 'buggy' : normalizeAudioVehicleType(entry.vehicleType);
      pushSample(
        `peer-${id}`,
        vType,
        Math.abs(entry.current.speed) / 48,
        entry.target.isBoosting,
        entry.current.x,
        entry.current.z
      );
    }

    for (const key of Array.from(this.rivalPrevDistMap.keys())) {
      if (!seenIds.has(key)) this.rivalPrevDistMap.delete(key);
    }

    this.audio.updateRivalsAudio(samples);
  }

  private stepSimulation(dt: number): void {
    if (this.phase === 'paused' || this.phase === 'gameover') {
      // Keep gentle particles fading & sky still on paused/gameover
      return;
    }

    this.simTime += dt;

    if (this.phase === 'title') {
      this.stepTitleShowcase(dt);
      return;
    }

    if (this.currentMode === 'free-roam') {
      this.elapsedRunTime += dt;
      this.stepFreeRoamSimulation(dt);
      return;
    }

    if (this.currentMode === 'mountain-pass') {
      this.elapsedRunTime += dt;
      this.stepMountainPassSimulation(dt);
      return;
    }

    // Active racing simulation
    this.elapsedRunTime += dt;
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.boostPadTimer > 0) this.boostPadTimer = Math.max(0, this.boostPadTimer - dt);
    if (this.scrapeSoundCooldown > 0) this.scrapeSoundCooldown = Math.max(0, this.scrapeSoundCooldown - dt);
    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      if (this.calloutTimer <= 0) this.currentCallout = null;
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt * 0.24;
      if (this.comboTimer <= 0) {
        this.combo = 1;
        this.comboTimer = 0;
      }
    }

    // Controls
    let steerInput = 0;
    if (this.keys.left) steerInput -= 1;
    if (this.keys.right) steerInput += 1;
    if (this.touchSteer !== 0) steerInput = this.touchSteer;

    const handbraking = this.keys.handbrake && !this.isAirborne;
    const accelInput = this.keys.up || this.touchAccel;
    const brakeInput = this.keys.down || this.touchBrake;
    const stuntMode = classifyExhaustStunt(
      { up: accelInput, down: brakeInput, handbrake: this.keys.handbrake },
      this.isAirborne
    );
    this.exhaustStuntMode = stuntMode;
    const backfire = stepBackfire(this.backfireState, stuntMode, dt);
    this.backfireIntensity = backfire.intensity;
    this.revNormalized = backfire.revNormalized;

    const wantBoost =
      !handbraking &&
      stuntMode === 'none' &&
      (this.keys.boost || this.touchBoost) &&
      (this.settings.unlimitedNitro || this.nitro > 4);
    const wasBoosting = this.isBoosting;
    this.isBoosting = !handbraking && (wantBoost || this.boostPadTimer > 0);
    if (this.isBoosting && !wasBoosting) {
      this.audio.playBoost();
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.28);
    }

    if (backfire.fired && !this.isBoosting) {
      this.audio.playBackfire(backfire.intensity);
      this.shakeIntensity = Math.max(this.shakeIntensity, stuntMode === 'rev' ? 0.14 : 0.09);
      const exSin = Math.sin(this.playerYaw);
      const exCos = Math.cos(this.playerYaw);
      const exX = this.playerWorldX + exSin * 2.55;
      const exZ = this.playerZ + exCos * 2.55;
      this.spawnDust(
        exX,
        this.playerY + 0.72,
        exZ,
        stuntMode === 'rev' ? 1.55 : 1.3,
        exSin * 2.2,
        0.95,
        exCos * 3.4,
        0.48,
        false
      );
    }

    if (this.settings.unlimitedNitro) {
      this.nitro = 100;
    } else if (wantBoost && this.boostPadTimer <= 0) {
      this.nitro = Math.max(0, this.nitro - dt * 28);
    } else if (!this.isBoosting) {
      this.nitro = Math.min(100, this.nitro + dt * 3.8);
    }

    // Dynamic rally target speed that climbs steadily with distance (handbrake & burnout hold/slow to 0 km/h)
    const progression = Math.min(1, this.distance / 2400);
    const cruiseTarget = 32 + progression * 22;
    if (handbraking) {
      this.playerSpeed = Math.max(0, this.playerSpeed - 34.0 * dt);
      if (this.playerSpeed < 0.08) this.playerSpeed = 0;
    } else if (stuntMode === 'burnout') {
      this.playerSpeed = Math.max(0, this.playerSpeed - 22.0 * dt);
      if (this.playerSpeed < 0.08) this.playerSpeed = 0;
    } else {
      let targetSpeed = cruiseTarget;
      if (accelInput) targetSpeed += 8.5;
      if (brakeInput) targetSpeed -= 12.5;
      if (this.isBoosting) targetSpeed += 21.0;

      const clampedTarget = brakeInput ? Math.max(10, targetSpeed) : targetSpeed;
      const accelRate =
        clampedTarget > this.playerSpeed
          ? this.isBoosting
            ? 5.6
            : this.playerSpeed < 12
              ? 0.95
              : this.playerSpeed < 24
                ? 1.45
                : 2.3
          : 3.2;
      this.playerSpeed = THREE.MathUtils.damp(this.playerSpeed, clampedTarget, accelRate, dt);
    }
    if (this.playerSpeed > this.topSpeed) this.topSpeed = this.playerSpeed;

    // Move down canyon (-Z)
    const prevZ = this.playerZ;
    this.playerZ -= this.playerSpeed * dt;
    const distDelta = Math.abs(this.playerZ - prevZ);
    this.distance += distDelta;
    this.score += distDelta * (1.2 + (this.isBoosting ? 0.8 : 0)) * (1 + (this.combo - 1) * 0.25);

    // --- Real heading-first rally buggy steering & momentum physics (shared with all rivals) ---
    const playerChassis: LateralChassisState = {
      offsetX: this.playerOffsetX,
      velX: this.playerVelX,
      steerRack: this.steerRack,
      steerAngle: this.playerSteerAngle,
      headingOffset: this.headingOffset,
      yawRate: this.yawRate,
      slipAngle: this.slipAngle,
      smoothedLatAccel: this.smoothedLatAccel,
      roll: this.playerRoll,
      rollVel: this.rollVel,
    };
    const { latAccel, hitWallSide, hitWallVel } = this.stepLateralChassis(
      playerChassis,
      steerInput,
      this.playerSpeed,
      this.isBoosting,
      this.isAirborne,
      this.settings.sensitivity,
      dt
    );
    this.playerOffsetX = playerChassis.offsetX;
    this.playerVelX = playerChassis.velX;
    this.steerRack = playerChassis.steerRack;
    this.playerSteerAngle = playerChassis.steerAngle;
    this.headingOffset = playerChassis.headingOffset;
    this.yawRate = playerChassis.yawRate;
    this.slipAngle = playerChassis.slipAngle;
    this.smoothedLatAccel = playerChassis.smoothedLatAccel;
    this.playerRoll = playerChassis.roll;
    this.rollVel = playerChassis.rollVel;

    // Subtle tire scrub deceleration during hard sandy drifts
    if (!this.isAirborne && !handbraking && this.playerSpeed > 12 && Math.abs(this.slipAngle) > 0.14) {
      this.playerSpeed = Math.max(12, this.playerSpeed - Math.abs(this.slipAngle) * 2.8 * dt);
    }

    if (hitWallSide !== 0) {
      this.guardrailScrapeHold = 0.16;
      this.guardrailScrapeMat = 'wood';
      this.guardrailScrapeSpeed = Math.max(Math.abs(hitWallVel) * 2.2, Math.abs(this.playerSpeed) * 0.45);
      if (hitWallVel > 3.2 && this.scrapeSoundCooldown <= 0) {
        this.audio.playGuardrailImpact('wood', Math.min(1.4, hitWallVel / 8.5));
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.22);
        this.scrapeSoundCooldown = 0.16;
        this.spawnDebrisBurst(
          trackCenterX(this.playerZ) + hitWallSide * (ROAD_HALF_WIDTH + 0.4),
          this.playerY + 0.9,
          this.playerZ,
          5,
          0xd48c52
        );
      }
      if (!handbraking) {
        this.playerSpeed = Math.min(this.playerSpeed, Math.max(14, this.playerSpeed * 0.93));
      }
    }
    if (this.scrapeSoundCooldown > 0) this.scrapeSoundCooldown = Math.max(0, this.scrapeSoundCooldown - dt);

    const cx = trackCenterX(this.playerZ);
    this.playerWorldX = cx + this.playerOffsetX;
    const groundY = groundHeightAt(this.playerWorldX, this.playerZ);
    const vehicleDims = getVehicleDimensions(this.settings.vehicleType);
    const isPlayerBike =
      this.settings.vehicleType === 'desert-bike' && this.settings.modelTier !== 'high';

    // Evaluate ramp deck contact (full centered jump vs edge straddle barrel roll for 4-wheel vehicles)
    let onRampDeckY: number | null = null;
    let targetRampEdgeTilt = 0;
    let targetRampEdgeTiltDir: -1 | 0 | 1 = 0;
    if (!this.isAirborne) {
      for (let i = 0; i < this.ramps.length; i++) {
        const r = this.ramps[i];
        if (!r.active) continue;
        const contact = evaluateRampInteraction({
          playerZ: this.playerZ,
          playerOffsetX: this.playerOffsetX,
          vehicleHalfWidth: vehicleDims.halfWidth,
          rampZ: r.z,
          rampOffsetX: r.offsetX,
          rampHalfWidth: r.halfW,
          rampHalfLength: r.halfLen,
          rampHeight: r.height,
          allowBarrelRoll: !isPlayerBike,
        });
        if (contact.kind === 'none') continue;

        const deckWorldY = roadHeightAt(this.playerZ) + contact.deckOffsetY;
        if (contact.kind === 'center') {
          onRampDeckY = onRampDeckY === null ? deckWorldY : Math.max(onRampDeckY, deckWorldY);
          if (contact.shouldLaunch) {
            this.isAirborne = true;
            this.barrelRollActive = false;
            this.barrelRollDir = 0;
            this.barrelRollAngle = 0;
            this.barrelRollProgress = 0;
            this.currentAirTime = 0;
            this.playerVelY = 14.5 + this.playerSpeed * 0.14;
            this.playerY = Math.max(this.playerY, roadHeightAt(this.playerZ) + r.height * 0.65);
            this.audio.playJump();
            this.pushCallout('Launch', 'Airborne', 'sky');
            this.spawnDust(
              this.playerWorldX,
              roadHeightAt(this.playerZ) + 0.5,
              this.playerZ + 1.5,
              1.1,
              0,
              2.2,
              4.0,
              0.58
            );
            break;
          }
        } else {
          // Two wheels on ramp edge, two wheels on road beside it -> tilt up on ramp side, then barrel roll!
          const rollDir = contact.rollDir === 0 ? 1 : contact.rollDir;
          const rawTilt = Math.atan2(contact.deckOffsetY, vehicleDims.halfWidth * 2);
          targetRampEdgeTilt = rollDir * THREE.MathUtils.clamp(rawTilt, 0.08, 0.52);
          targetRampEdgeTiltDir = rollDir;

          if (contact.shouldLaunch) {
            const launchY = Math.max(this.playerY, roadHeightAt(this.playerZ) + contact.deckOffsetY * 0.52);
            const launchVelY = Math.max(17.2, 14.2 + this.playerSpeed * 0.15);
            const startAngle =
              Math.abs(this.rampEdgeTilt) > 0.05 && this.rampEdgeTiltDir === rollDir
                ? this.rampEdgeTilt
                : rollDir * 0.28;

            this.isAirborne = true;
            this.barrelRollActive = true;
            this.barrelRollDir = rollDir;
            this.barrelRollStartAngle = startAngle;
            this.barrelRollAngle = startAngle;
            this.barrelRollProgress = 0;
            this.barrelRollDuration = computeBarrelRollFlightDuration(
              launchVelY,
              Math.max(0, launchY - groundY),
              32.0
            );
            this.currentAirTime = 0;
            this.playerY = launchY;
            this.playerVelY = launchVelY;
            // Subtle peel kick toward the low road-side wheels as the ramp edge throws the car over
            this.playerVelX += -rollDir * 2.2;
            this.rampEdgeTilt = 0;
            this.rampEdgeTiltDir = 0;
            this.shakeIntensity = Math.max(this.shakeIntensity, 0.24);
            this.audio.playJump();
            this.pushCallout('Barrel Roll', 'Edge Launch', 'amber');
            // Burst dust from the launched ramp-side wheel & planted road-side pivot wheel
            const rampSideX = -rollDir * vehicleDims.halfWidth;
            this.spawnDust(
              this.playerWorldX - rampSideX,
              launchY + 0.4,
              this.playerZ + 0.8,
              1.35,
              -rollDir * 2.2,
              3.4,
              3.8,
              0.68
            );
            this.spawnDust(
              this.playerWorldX + rampSideX,
              groundY + 0.25,
              this.playerZ + 0.8,
              1.05,
              -rollDir * 1.4,
              1.4,
              3.2,
              0.55
            );
            break;
          }
        }
      }
    }

    // Vertical physics (ramps, jumps, barrel rolls, gravity)
    if (this.isAirborne) {
      this.currentAirTime += dt;
      this.totalAirTime += dt;
      this.playerVelY -= 32.0 * dt;
      this.playerY += this.playerVelY * dt;

      if (this.barrelRollActive && this.barrelRollDir !== 0) {
        this.barrelRollProgress = Math.min(
          1,
          this.barrelRollProgress + dt / Math.max(0.2, this.barrelRollDuration)
        );
        this.barrelRollAngle = computeBarrelRollAngle(
          this.barrelRollStartAngle,
          this.barrelRollDir,
          this.barrelRollProgress
        );
      }

      if (this.playerY <= groundY) {
        const landedBarrelRoll = this.barrelRollActive && this.barrelRollProgress >= 0.75;
        this.playerY = groundY;
        const impact = Math.min(1.5, Math.abs(this.playerVelY) / 16);
        this.audio.playLand(impact);
        this.shakeIntensity = Math.max(this.shakeIntensity, (landedBarrelRoll ? 0.24 : 0.16) + impact * 0.22);
        this.spawnDust(this.playerWorldX - 1.2, groundY + 0.35, this.playerZ + 1.0, 1.0, -4, 1.6, 4, 0.65);
        this.spawnDust(this.playerWorldX + 1.2, groundY + 0.35, this.playerZ + 1.0, 1.0, 4, 1.6, 4, 0.65);
        if (landedBarrelRoll) {
          this.combo = Math.min(5, this.combo + 1);
          this.comboTimer = 1;
          const pts = 350 * this.combo;
          this.score += pts;
          this.nitro = Math.min(100, this.nitro + 18);
          this.pushCallout('Barrel Roll', `+${pts}`, 'amber');
        } else if (this.currentAirTime >= 0.65) {
          const pts = Math.round(this.currentAirTime * 220 * this.combo);
          this.score += pts;
          this.nitro = Math.min(100, this.nitro + 12);
          this.pushCallout('Big Air', `+${pts}`, 'sky');
        }
        this.isAirborne = false;
        this.currentAirTime = 0;
        this.playerVelY = 0;
        this.barrelRollActive = false;
        this.barrelRollDir = 0;
        this.barrelRollAngle = 0;
        this.barrelRollStartAngle = 0;
        this.barrelRollProgress = 0;
        this.rampEdgeTilt = 0;
        this.rampEdgeTiltDir = 0;
        this.playerRoll = 0;
        this.rollVel = 0;
      }
    } else if (onRampDeckY !== null) {
      this.playerY = THREE.MathUtils.damp(this.playerY, Math.max(groundY, onRampDeckY), 32, dt);
      this.rampEdgeTilt = THREE.MathUtils.damp(this.rampEdgeTilt, 0, 22, dt);
      if (Math.abs(this.rampEdgeTilt) < 0.005) this.rampEdgeTiltDir = 0;
    } else {
      this.playerY = THREE.MathUtils.damp(this.playerY, groundY, 22, dt);
      this.rampEdgeTilt = THREE.MathUtils.damp(this.rampEdgeTilt, targetRampEdgeTilt, 24, dt);
      if (targetRampEdgeTiltDir !== 0) {
        this.rampEdgeTiltDir = targetRampEdgeTiltDir;
      } else if (Math.abs(this.rampEdgeTilt) < 0.008) {
        this.rampEdgeTilt = 0;
        this.rampEdgeTiltDir = 0;
      }
    }

    // Shallow desert water wash drag (water sits at bottom half of wheels, never submerging car)
    const waterInfo = waterBasinAt(this.playerZ);
    const inWater = !this.settings.removeWaterPuddles && !this.isAirborne && waterInfo.active && waterInfo.surfaceY - this.playerY > 0.04;
    if (inWater && !this.prevPlayerInWater) {
      this.audio.playWaterEntrySplash(
        Math.max(6, Math.abs(this.playerSpeed)),
        Math.max(0.18, waterInfo.surfaceY - this.playerY)
      );
    }
    this.prevPlayerInWater = inWater;
    if (inWater && !this.isBoosting && !handbraking) {
      this.playerSpeed = Math.min(this.playerSpeed, Math.max(15, this.playerSpeed * (1 - 0.16 * dt)));
    }

    // Buggy orientation: chassis rotates into the turn ahead of the tail, leaning via 2nd-order roll spring
    const trackYaw = Math.atan(trackSlopeX(this.playerZ));
    this.playerYaw = trackYaw - this.headingOffset;

    const roadGrade = THREE.MathUtils.clamp(
      (roadHeightAt(this.playerZ - 1.5) - roadHeightAt(this.playerZ + 1.5)) / 3.0,
      -0.25,
      0.25
    );
    const stuntPitchBias =
      stuntMode === 'burnout' ? 0.022 : stuntMode === 'rev' ? 0.028 * this.revNormalized : 0;
    const targetPitch = this.isAirborne
      ? THREE.MathUtils.clamp(this.playerVelY * 0.032, -0.34, 0.42)
      : onRampDeckY !== null
        ? 0.28
        : roadGrade +
          (this.isBoosting ? 0.075 : stuntMode !== 'none' ? stuntPitchBias : this.keys.down ? -0.068 : 0.01) -
          Math.abs(this.yawRate) * 0.008;
    this.playerPitch = THREE.MathUtils.damp(this.playerPitch, targetPitch, 8.5, dt);

    const stuntShudder =
      stuntMode === 'rev'
        ? Math.sin(this.simTime * 46.0) * 0.018 * (0.65 + this.revNormalized * 0.45)
        : stuntMode === 'burnout'
          ? Math.sin(this.simTime * 34.0) * 0.016
          : 0;
    const bounce = this.isAirborne
      ? 0
      : Math.sin(this.simTime * (8.5 + this.playerSpeed * 0.08)) * 0.016 + stuntShudder;

    const rootRollAngle = this.barrelRollActive ? this.barrelRollAngle : this.rampEdgeTilt;
    const pivotY = getVehicleBarrelRollPivotY(this.settings.vehicleType, this.settings.modelTier);
    const rollShift = computeRollPivotOffset({
      angle: rootRollAngle,
      pivotY,
      rollDir: this.barrelRollActive ? this.barrelRollDir : this.rampEdgeTiltDir,
      halfWidth: vehicleDims.halfWidth,
      isPreLaunch: !this.barrelRollActive,
      airBlend: this.barrelRollActive ? Math.min(1, this.barrelRollProgress * 4.5) : 0,
    });
    const cosYaw = Math.cos(this.playerYaw);
    const sinYaw = Math.sin(this.playerYaw);
    this.playerRig.root.position.set(
      this.playerWorldX + rollShift.shiftX * cosYaw,
      this.playerY + rollShift.shiftY,
      this.playerZ - rollShift.shiftX * sinYaw
    );
    this.playerRig.root.rotation.order = 'YXZ';
    this.playerRig.root.rotation.set(0, this.playerYaw, rootRollAngle);

    // Invulnerability blink visibility feedback after taking damage
    this.playerRig.root.visible =
      this.invulnTimer <= 0 || Math.floor(this.invulnTimer * 16) % 2 === 0;

    this.playerRig.updateVisuals({
      dt,
      speed: this.playerSpeed,
      steerAngle: this.playerSteerAngle,
      pitch: this.playerPitch,
      roll: this.barrelRollActive ? 0 : this.playerRoll,
      bounce,
      isBraking: this.keys.down || handbraking,
      isBoosting: this.isBoosting,
      groundClearance: Math.max(0, this.playerY - groundY),
      time: this.simTime,
      latAccel,
      burnoutActive: stuntMode === 'burnout',
      revActive: stuntMode === 'rev',
      backfireIntensity: this.backfireIntensity,
      revNormalized: this.revNormalized,
    });
    // Hide ground contact shadow while tilted/rolling so it never orbits overhead with the inverted roof
    this.playerRig.shadowPlane.visible = Math.abs(rootRollAngle) < 0.1;

    // Single wide billowing volumetric smoke plume centered behind rear tires (or heavy twin plumes during burnout)
    const driftFactor = Math.min(1, Math.abs(this.slipAngle) * 4.5);
    this.dustSpawnAccum += dt;
    const isBurnout = stuntMode === 'burnout';
    const dustInterval = inWater
      ? 0.055
      : isBurnout
        ? 0.036
        : this.isBoosting
          ? 0.065
          : handbraking
            ? 0.048
            : driftFactor > 0.25
              ? 0.068
              : 0.095;
    if (!this.isAirborne && (this.playerSpeed > 4.0 || isBurnout) && this.dustSpawnAccum >= dustInterval) {
      this.dustSpawnAccum = 0;
      const rearDist = 2.6;
      const sinY = Math.sin(this.playerYaw);
      const cosY = Math.cos(this.playerYaw);
      const rearCx = this.playerWorldX + sinY * rearDist;
      const rearCz = this.playerZ + cosY * rearDist;
      const kickVx = -this.playerVelX * 0.22 - this.slipAngle * 9;

      if (isBurnout && !inWater) {
        // Thick double rear-tire smoke billowing back from both spinning drive wheels even at 0 speed
        const rightX = cosY;
        const rightZ = -sinY;
        const halfTrack = 1.18;
        const backSpeed = 3.2 + this.playerSpeed * 0.14;
        const sideSpread = (Math.random() - 0.5) * 1.1;
        this.spawnDust(
          rearCx - rightX * halfTrack,
          this.playerY + 0.42,
          rearCz - rightZ * halfTrack,
          2.65 + Math.random() * 0.55,
          sinY * backSpeed - rightX * (0.9 + sideSpread),
          1.25 + Math.random() * 0.4,
          cosY * backSpeed - rightZ * 0.7,
          0.74,
          false
        );
        this.spawnDust(
          rearCx + rightX * halfTrack,
          this.playerY + 0.42,
          rearCz + rightZ * halfTrack,
          2.65 + Math.random() * 0.55,
          sinY * backSpeed + rightX * (0.9 - sideSpread),
          1.25 + Math.random() * 0.4,
          cosY * backSpeed + rightZ * 0.7,
          0.74,
          false
        );
      } else if (inWater) {
        const splashScale = 2.6 + Math.min(1.4, this.playerSpeed / 55);
        this.spawnDust(
          rearCx,
          waterInfo.surfaceY + 0.42,
          rearCz,
          splashScale,
          kickVx,
          2.2,
          this.playerSpeed * 0.11,
          0.62,
          true
        );
      } else {
        const speedNorm = Math.min(1, this.playerSpeed / 46);
        const plumeScale = (this.isBoosting ? 3.8 : 2.9) + driftFactor * 0.9 + speedNorm * 0.5 + (handbraking ? 0.65 : 0);
        const plumeOp = (this.isBoosting ? 0.64 : handbraking ? 0.68 : 0.48) + driftFactor * 0.14;
        this.spawnDust(
          rearCx,
          this.playerY + 0.58,
          rearCz,
          plumeScale,
          kickVx,
          0.72 + driftFactor * 0.45,
          this.playerSpeed * 0.08,
          plumeOp,
          false
        );
      }
    }

    // Update world chunks & spawning ahead
    this.world.update(this.playerZ, () => this.chunkSeedCounter++, dt);
    while (this.lastSpawnZ > this.playerZ - 360) {
      this.spawnNextSection();
    }

    this.updateRivals(dt);
    this.updateRemotePlayers(dt);
    this.updateObstaclesAndPickups(dt);
    this.updateParticles(dt);
    this.updateCamera(dt, false);

    // Update procedural combustion engine, isolated biome ambient, surface tires, stunts & proximity rivals
    const angularRollSpeed = this.barrelRollActive
      ? (this.barrelRollAngle - this.prevBarrelRollAngle) / Math.max(dt, 0.008)
      : 0;
    this.prevBarrelRollAngle = this.barrelRollAngle;
    const raceThrottle =
      this.isBoosting || stuntMode !== 'none' || accelInput
        ? 1
        : brakeInput || handbraking
          ? 0
          : 0.62;
    this.audio.updateEngine({
      speedRatio: this.playerSpeed / 48,
      speedMps: Math.abs(this.playerSpeed),
      throttle: raceThrottle,
      isBraking: brakeInput,
      isBoosting: this.isBoosting,
      isAirborne: this.isAirborne,
      isHandbraking: handbraking,
      slipRatio: Math.min(1, Math.abs(this.slipAngle) / 0.42),
      stuntMode,
      revNormalized: this.revNormalized,
      blizzardBlend: this.stormBlend,
      angularRollSpeed,
      inWater,
      waterDepth: Math.max(0, waterInfo.surfaceY - this.playerY),
      zone: this.getActiveAudioZone(),
      vehicleType: this.getEffectiveAudioVehicleType(),
    });
    this.updateProximityRivalsAudio(dt);
    this.stepScrapeAudio(dt);

    // Update CSM cascades + live volumetric dust uniforms + sky/ground/sun alignment
    this.stormBlend = THREE.MathUtils.damp(this.stormBlend, this.settings.sandstorm ? 1 : 0, 3.5, dt);
    this.nightBlend = THREE.MathUtils.damp(
      this.nightBlend,
      this.settings.timeOfDay === 'night' ? 1 : 0,
      4.5,
      dt
    );
    this.volcanicBlend = THREE.MathUtils.damp(this.volcanicBlend, volcanicBlendAt(this.playerZ), 2.2, dt);
    this.oasisBlend = THREE.MathUtils.damp(this.oasisBlend, oasisBlendAt(this.playerZ), 2.2, dt);
    if (this.stormBlend > 0.05) {
      this.stormGustAccum += dt * (24 * this.stormBlend);
      while (this.stormGustAccum >= 1) {
        this.stormGustAccum -= 1;
        // During volcanic sandstorm, sweep thick ash gusts past the car too (between chase cam & chassis)
        const gzLead = this.volcanicBlend > 0.1 ? -4.5 + Math.random() * 28.5 : 5 + Math.random() * 24;
        const gz = this.playerZ - gzLead;
        const gx = trackCenterX(gz) + this.playerOffsetX + (Math.random() - 0.5) * 24;
        const gy = groundHeightAt(gx, gz) + 0.6 + Math.random() * 3.6;
        this.spawnDust(
          gx,
          gy,
          gz,
          2.2 + Math.random() * 2.4,
          16 + Math.random() * 14,
          0.4 + Math.random() * 1.2,
          this.playerSpeed * 0.2,
          (this.volcanicBlend > 0.1 ? 0.34 : 0.26) * this.stormBlend
        );
      }
    }
    this.applyStormAtmosphere();
    this.camera.updateMatrixWorld();
    if (this.csm && !this.isMobile60FpsActive()) {
      if (Math.abs(this.camera.fov - this.lastCsmFov) > 0.4) {
        this.lastCsmFov = this.camera.fov;
        this.csm.updateFrustums();
      }
      this.csm.update();
    }
    this.skyMesh.position.copy(this.camera.position);
    this.farGround.position.set(this.playerWorldX, this.playerY - 64, this.playerZ - 180);
    this.horizonGroup.position.set(this.playerWorldX, 0, this.playerZ);
    this.sunGroup.position.set(this.playerWorldX, 0, this.playerZ);

    // Throttled HUD updates (~20 Hz) for crisp React performance
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private stepTitleShowcase(dt: number): void {
    // Advance seamless looping 4-beat twin-ramp 180° jump cutscene
    const prevTime = this.titleCutsceneTime;
    this.titleCutsceneTime = (this.titleCutsceneTime + dt) % TITLE_CUTSCENE_DURATION;
    if (this.titleCutsceneTime < prevTime) {
      this.titleLandSparkedL = false;
      this.titleLandSparkedR = false;
      this.titleDustAccumL = 0;
      this.titleDustAccumR = 0;
      for (const d of this.dustPool) {
        d.active = false;
        d.mesh.visible = false;
      }
      for (const sp of this.sparkPool) {
        sp.active = false;
        sp.mesh.visible = false;
      }
    }

    const frame = evaluateTitleCutscene(this.titleCutsceneTime);
    const stageCx = trackCenterX(0);
    const stageBaseY = roadHeightAt(0);

    if (this.titleStageGroup) {
      this.titleStageGroup.visible = true;
    }

    // Hero vehicle parked safely on the far right shoulder (live-updates when user changes model or paint!)
    const heroX = trackCenterX(frame.heroZ) + frame.heroOffsetX;
    const heroY = groundHeightAt(heroX, frame.heroZ);
    this.playerWorldX = heroX;
    this.playerY = heroY;
    this.playerZ = frame.heroZ;
    this.playerYaw = frame.heroYaw;
    this.playerSpeed = 0;
    this.playerRig.root.rotation.order = 'YXZ';
    this.playerRig.root.position.set(heroX, heroY, frame.heroZ);
    this.playerRig.root.rotation.set(0, frame.heroYaw, 0);
    this.playerRig.updateVisuals({
      dt,
      speed: 0,
      steerAngle: -0.22,
      pitch: 0.01,
      roll: 0,
      bounce: Math.sin(this.simTime * 2.4) * 0.008,
      isBraking: false,
      isBoosting: false,
      groundClearance: 0,
      time: this.simTime,
    });

    // Two stunt buggies charging & jumping over the twin ramps toward the camera
    const jumpers = [
      { state: frame.jumperL, rivalIdx: 0, isLeft: true },
      { state: frame.jumperR, rivalIdx: 1, isLeft: false },
    ];
    for (const { state, rivalIdx, isLeft } of jumpers) {
      const rv = this.rivals[rivalIdx];
      if (!rv) continue;
      const jx = trackCenterX(state.z) + state.offsetX;
      const groundY = groundHeightAt(jx, state.z);

      // Physical pitch & bumper clearance protection:
      // Computes exact vertical offsets for front bumper, front wheels & rear wheels given pitch angle.
      // Guarantees zero clipping through the terrain surface at any angle.
      const pitchP = state.pitch;
      const sinP = Math.sin(pitchP);
      const cosP = Math.cos(pitchP);
      const frontWheelDrop = 0.56 * (cosP - 1.0) - 1.42 * sinP;
      const rearWheelDrop = 0.66 * (cosP - 1.0) + 1.44 * sinP;
      const frontBumperDrop = 0.45 * cosP - 0.45 - 2.15 * sinP;
      const maxPenetration = Math.max(0, -frontWheelDrop, -rearWheelDrop, -frontBumperDrop);
      const jy = groundY + state.yOffset + maxPenetration;

      rv.rig.root.visible = true;
      rv.rig.root.rotation.order = 'YXZ';
      rv.rig.root.position.set(jx, jy, state.z);
      rv.rig.root.rotation.set(state.pitch, state.yaw, state.roll);
      rv.rig.updateVisuals({
        dt,
        speed: state.speed,
        steerAngle: 0,
        pitch: 0,
        roll: 0,
        bounce: state.bounce,
        isBraking: false,
        isBoosting: state.isBoosting,
        groundClearance: state.groundClearance,
        time: this.simTime,
      });

      if (state.emitDust) {
        if (isLeft) {
          this.titleDustAccumL += dt;
          if (this.titleDustAccumL >= 0.085) {
            this.titleDustAccumL = 0;
            this.spawnDust(jx, jy + 0.58, state.z - 2.6, 3.2, 0, 0.72, -3.5, 0.54, false);
          }
        } else {
          this.titleDustAccumR += dt;
          if (this.titleDustAccumR >= 0.085) {
            this.titleDustAccumR = 0;
            this.spawnDust(jx, jy + 0.58, state.z - 2.6, 3.2, 0, 0.72, -3.5, 0.54, false);
          }
        }
      }
    }

    // Hide remaining rivals during the focused 2-jumper + hero cutscene
    for (let i = 2; i < this.rivals.length; i++) {
      this.rivals[i].rig.root.visible = false;
    }

    // Thunderous opposite-side landing dust, spark bursts & synced landing audio
    if (!this.titleLandSparkedL && this.titleCutsceneTime >= 4.35) {
      this.titleLandSparkedL = true;
      const lx = trackCenterX(30) + frame.jumperL.offsetX;
      const ly = roadHeightAt(30);
      this.spawnSparkBurst(lx, ly + 0.35, 30, 14, 0, 6);
      this.spawnDust(lx, ly + 0.75, 29, 4.4, -1.8, 1.35, 3.2, 0.68, false);
      const lWater = waterBasinAt(30);
      const lDist = Math.hypot(lx - this.camera.position.x, 30 - this.camera.position.z);
      const lPan = THREE.MathUtils.clamp((lx - this.camera.position.x) / 14, -0.85, 0.85);
      this.audio.playTitleCutsceneLanding(
        lPan,
        lDist,
        !this.settings.removeWaterPuddles && lWater.active && lWater.surfaceY - ly > 0.04
      );
    }
    if (!this.titleLandSparkedR && this.titleCutsceneTime >= 4.55) {
      this.titleLandSparkedR = true;
      const rx = trackCenterX(30) + frame.jumperR.offsetX;
      const ry = roadHeightAt(30);
      this.spawnSparkBurst(rx, ry + 0.35, 30, 14, 0, 6);
      this.spawnDust(rx, ry + 0.75, 29, 4.4, 1.8, 1.35, 3.2, 0.68, false);
      const rWater = waterBasinAt(30);
      const rDist = Math.hypot(rx - this.camera.position.x, 30 - this.camera.position.z);
      const rPan = THREE.MathUtils.clamp((rx - this.camera.position.x) / 14, -0.85, 0.85);
      this.audio.playTitleCutsceneLanding(
        rPan,
        rDist,
        !this.settings.removeWaterPuddles && rWater.active && rWater.surfaceY - ry > 0.04
      );
    }

    this.updateParticles(dt);

    // Sweeping 180-degree speedometer camera arc with dynamic handheld pan shake & exact hero/track anchoring
    const tShake = this.simTime;
    const shakeAmp = frame.shake;
    const shakeX =
      shakeAmp > 0.005
        ? (Math.sin(tShake * 13.7) * 0.48 + Math.sin(tShake * 27.3 + 1.1) * 0.34 + Math.cos(tShake * 41.9) * 0.18) *
          shakeAmp *
          0.22
        : 0;
    const shakeY =
      shakeAmp > 0.005
        ? (Math.cos(tShake * 15.9 + 0.6) * 0.5 + Math.sin(tShake * 31.1 + 2.3) * 0.32 + Math.sin(tShake * 47.2) * 0.18) *
          shakeAmp *
          0.16
        : 0;
    const shakeRoll =
      shakeAmp > 0.005
        ? (Math.sin(tShake * 9.8 + 0.4) * 0.65 + Math.cos(tShake * 21.4) * 0.35) * shakeAmp * 0.018
        : 0;

    let rawCamX: number;
    let rawCamY: number;
    let rawCamZ: number;
    let rawLookX: number;
    let rawLookY: number;
    let rawLookZ: number;

    if (frame.isHeroShot) {
      rawCamX = heroX + frame.camOffsetX + shakeX;
      rawCamY = heroY + frame.camOffsetY + shakeY;
      rawCamZ = frame.heroZ + frame.camZ;
      rawLookX = heroX + frame.lookOffsetX + shakeX * 0.4;
      rawLookY = heroY + frame.lookOffsetY + shakeY * 0.35;
      rawLookZ = frame.heroZ + frame.lookZ;
    } else {
      rawCamZ = frame.camZ;
      rawLookZ = frame.lookZ;
      rawCamX = trackCenterX(rawCamZ) + frame.camOffsetX + shakeX;
      rawCamY = roadHeightAt(rawCamZ) + frame.camOffsetY + shakeY;
      rawLookX = trackCenterX(rawLookZ) + frame.lookOffsetX + shakeX * 0.4;
      rawLookY = roadHeightAt(rawLookZ) + frame.lookOffsetY + shakeY * 0.35;
    }

    // Guarantee camera always stays safely inside the canyon corridor and above the road/sand surface
    const camCorridorCenter = trackCenterX(rawCamZ);
    const maxCamOffset = ROAD_HALF_WIDTH - 2.6;
    const safeCamX = THREE.MathUtils.clamp(rawCamX, camCorridorCenter - maxCamOffset, camCorridorCenter + maxCamOffset);
    const safeCamY = Math.max(rawCamY, groundHeightAt(safeCamX, rawCamZ) + 0.52);

    // Smoothly blend live 3D desert camera onto the active hero vehicle when Ride/Vehicles showroom is open
    this.showroomCamBlend = THREE.MathUtils.damp(
      this.showroomCamBlend,
      this.showroomMode ? 1 : 0,
      this.showroomMode ? 5.5 : 4.5,
      dt
    );
    if (this.showroomCamBlend > 0.001) {
      if (this.showroomMode && this.showroomAutoSpin && !this.isOrbitDragging) {
        this.showroomYaw += 0.24 * dt;
      }
      const focusY =
        this.settings.vehicleType === 'expedition-van'
          ? 1.45
          : this.settings.vehicleType === 'trophy-truck'
            ? 1.24
            : this.settings.vehicleType === 'desert-bike'
              ? 1.05
              : 1.08;
      const orbitDist = this.showroomDist;
      const hCos = Math.cos(this.showroomPitch);
      const vSin = Math.sin(this.showroomPitch);
      const totalYaw = frame.heroYaw + this.showroomYaw;
      const sCamX = heroX + Math.sin(totalYaw) * orbitDist * hCos;
      const sCamZ = frame.heroZ + Math.cos(totalYaw) * orbitDist * hCos;
      const sCamY = Math.max(
        heroY + focusY + orbitDist * vSin,
        groundHeightAt(sCamX, sCamZ) + 0.58
      );
      const b = this.showroomCamBlend;
      const finalCamX = THREE.MathUtils.lerp(safeCamX, sCamX, b);
      const finalCamY = THREE.MathUtils.lerp(safeCamY, sCamY, b);
      const finalCamZ = THREE.MathUtils.lerp(rawCamZ, sCamZ, b);
      const finalLookX = THREE.MathUtils.lerp(rawLookX, heroX, b);
      const finalLookY = THREE.MathUtils.lerp(rawLookY, heroY + focusY, b);
      const finalLookZ = THREE.MathUtils.lerp(rawLookZ, frame.heroZ, b);

      this.camera.position.set(finalCamX, finalCamY, finalCamZ);
      this.camLook.set(finalLookX, finalLookY, finalLookZ);
      this.camera.lookAt(this.camLook);
      this.camera.rotation.z += (frame.camRoll + shakeRoll) * (1 - b);
      this.camera.fov = THREE.MathUtils.lerp(frame.camFov, 42, b);
      this.camera.updateProjectionMatrix();
      this.cutsceneDofStrength = THREE.MathUtils.damp(
        this.cutsceneDofStrength,
        this.showroomMode ? 0 : frame.dofStrength,
        6.0,
        dt
      );
    } else {
      this.camera.position.set(safeCamX, safeCamY, rawCamZ);
      this.camLook.set(rawLookX, rawLookY, rawLookZ);
      this.camera.lookAt(this.camLook);
      this.camera.rotation.z += frame.camRoll + shakeRoll;
      this.camera.fov = frame.camFov;
      this.camera.updateProjectionMatrix();
      this.cutsceneDofStrength = THREE.MathUtils.damp(this.cutsceneDofStrength, frame.dofStrength, 6.0, dt);
    }

    // Frame-accurate Title Screen cutscene audio synced to exact camera shot, parked hero & twin jumpers
    {
      const camX = this.camera.position.x;
      const camY = this.camera.position.y;
      const camZ = this.camera.position.z;
      const lookDx = this.camLook.x - camX;
      const lookDz = this.camLook.z - camZ;
      const lookLen = Math.hypot(lookDx, lookDz) || 1;
      const camRightX = -lookDz / lookLen;
      const camRightZ = lookDx / lookLen;
      const safeDt = Math.max(dt, 0.008);

      const hDx = heroX - camX;
      const hDz = frame.heroZ - camZ;
      const heroDist = Math.hypot(hDx, heroY - camY, hDz);
      const heroRelRightX = hDx * camRightX + hDz * camRightZ;

      const jLx = trackCenterX(frame.jumperL.z) + frame.jumperL.offsetX;
      const jLy = groundHeightAt(jLx, frame.jumperL.z) + frame.jumperL.yOffset;
      const lDx = jLx - camX;
      const lDz = frame.jumperL.z - camZ;
      const lDist = Math.hypot(lDx, jLy - camY, lDz);
      const lClosing = this.cutscenePrevDistL >= 0 ? (this.cutscenePrevDistL - lDist) / safeDt : 0;
      this.cutscenePrevDistL = lDist;

      const jRx = trackCenterX(frame.jumperR.z) + frame.jumperR.offsetX;
      const jRy = groundHeightAt(jRx, frame.jumperR.z) + frame.jumperR.yOffset;
      const rDx = jRx - camX;
      const rDz = frame.jumperR.z - camZ;
      const rDist = Math.hypot(rDx, jRy - camY, rDz);
      const rClosing = this.cutscenePrevDistR >= 0 ? (this.cutscenePrevDistR - rDist) / safeDt : 0;
      this.cutscenePrevDistR = rDist;

      this.audio.updateTitleCutsceneAudio({
        heroVehicleType: this.getEffectiveAudioVehicleType(),
        heroRelRightX,
        heroDistance: heroDist,
        isHeroShot: frame.isHeroShot || this.showroomMode,
        isRearFlagShot: this.titleCutsceneTime >= 9.05,
        loopFade: frame.loopFade,
        jumpers: [
          {
            id: 'cutscene-L',
            vehicleType: normalizeAudioVehicleType(this.rivals[0]?.vehicleType ?? 'trophy-truck'),
            speedRatio: frame.jumperL.speed / 44,
            isBoosting: frame.jumperL.isBoosting,
            isAirborne: frame.jumperL.isAirborne,
            relRightX: lDx * camRightX + lDz * camRightZ,
            distance: lDist,
            closingSpeed: lClosing,
          },
          {
            id: 'cutscene-R',
            vehicleType: normalizeAudioVehicleType(this.rivals[1]?.vehicleType ?? 'buggy'),
            speedRatio: frame.jumperR.speed / 44,
            isBoosting: frame.jumperR.isBoosting,
            isAirborne: frame.jumperR.isAirborne,
            relRightX: rDx * camRightX + rDz * camRightZ,
            distance: rDist,
            closingSpeed: rClosing,
          },
        ],
      });
    }

    // Update volumetric fog, CSM shadows, sky & horizon anchored to center stage
    this.stormBlend = THREE.MathUtils.damp(this.stormBlend, this.settings.sandstorm ? 1 : 0, 3.5, dt);
    this.nightBlend = THREE.MathUtils.damp(
      this.nightBlend,
      this.settings.timeOfDay === 'night' ? 1 : 0,
      4.5,
      dt
    );
    this.volcanicBlend = 0;
    this.oasisBlend = 0;
    this.applyStormAtmosphere();
    this.camera.updateMatrixWorld();
    if (this.csm && !this.isMobile60FpsActive()) {
      if (Math.abs(this.camera.fov - this.lastCsmFov) > 0.4) {
        this.lastCsmFov = this.camera.fov;
        this.csm.updateFrustums();
      }
      this.csm.update();
    }
    _skyPos.copy(this.camera.position);
    this.skyMesh.position.copy(_skyPos);
    this.farGround.position.set(stageCx, stageBaseY - 64, 0);
    this.horizonGroup.position.set(stageCx, 0, 0);
    this.sunGroup.position.set(stageCx, 0, 0);

    // Notify React fade overlay only when loop seam opacity actually changes
    if (Math.abs(frame.loopFade - this.titleLastLoopFade) > 0.015) {
      this.titleLastLoopFade = frame.loopFade;
      this.callbacks.onTitleFade?.(frame.loopFade);
    }
  }

  private updateRivals(dt: number): void {
    const isPlaying = this.phase === 'playing';
    const maxLane = ROAD_HALF_WIDTH - 2.6;

    // Step 1: Natural AI lane weaving/overtaking + identical heading-first vehicle physics
    let activeRampSeekers = 0;
    for (let i = 0; i < this.rivals.length; i++) {
      const rv = this.rivals[i];
      if (rv.aggroCooldown > 0) rv.aggroCooldown -= dt;
      if (rv.seekTimer > 0) rv.seekTimer -= dt;
      if (rv.boostTimer > 0) {
        rv.boostTimer = Math.max(0, rv.boostTimer - dt);
      }

      const targetBoost = rv.boostTimer > 0 ? 18.5 : 0;
      rv.speedBoost = THREE.MathUtils.damp(rv.speedBoost, targetBoost, rv.boostTimer > 0 ? 6 : 2.8, dt);

      let steeredToFeature = false;

      // Only a few daredevil rivals (max 2 out of 10) go for nearby jumps/boosts;
      // everyone else naturally steers around ramps ahead in their lane.
      if (!rv.isAirborne) {
        if (rv.likesJumps && rv.seekTimer <= 0 && activeRampSeekers < 2) {
          let bestDist = 46;
          let bestX: number | null = null;
          let bestIsRamp = false;

          for (let rIdx = 0; rIdx < this.ramps.length; rIdx++) {
            const r = this.ramps[rIdx];
            if (!r.active) continue;
            const dzAhead = rv.z - r.z; // positive when ramp is ahead (-Z)
            if (dzAhead > 3 && dzAhead < bestDist && Math.abs(r.offsetX - rv.offsetX) < 6.8) {
              bestDist = dzAhead;
              bestX = r.offsetX;
              bestIsRamp = true;
            }
          }
          for (let bIdx = 0; bIdx < this.boostPads.length; bIdx++) {
            const bp = this.boostPads[bIdx];
            if (!bp.active) continue;
            const dzAhead = rv.z - bp.z;
            if (dzAhead > 3 && dzAhead < bestDist && Math.abs(bp.offsetX - rv.offsetX) < 6.2) {
              bestDist = dzAhead;
              bestX = bp.offsetX;
              bestIsRamp = false;
            }
          }

          if (bestX !== null) {
            rv.targetOffsetX = THREE.MathUtils.clamp(bestX, -maxLane, maxLane);
            steeredToFeature = true;
            if (bestIsRamp) activeRampSeekers++;
          }
        } else {
          for (let rIdx = 0; rIdx < this.ramps.length; rIdx++) {
            const r = this.ramps[rIdx];
            if (!r.active) continue;
            const dzAhead = rv.z - r.z;
            const dxRamp = rv.offsetX - r.offsetX;
            if (dzAhead > 0 && dzAhead < 28 && Math.abs(dxRamp) < r.halfW + 2.0) {
              const evadeDir =
                r.offsetX > maxLane - 5.5 ? -1 : r.offsetX < -maxLane + 5.5 ? 1 : dxRamp >= 0 ? 1 : -1;
              rv.targetOffsetX = THREE.MathUtils.clamp(
                r.offsetX + evadeDir * (r.halfW + 3.8),
                -maxLane,
                maxLane
              );
              steeredToFeature = true;
              break;
            }
          }
        }
      }

      // Proactively steer around boulders (if any exist)
      if (!rv.isAirborne) {
        for (let bIdx = 0; bIdx < this.boulders.length; bIdx++) {
          const b = this.boulders[bIdx];
          if (!b.active) continue;
          const dzAhead = rv.z - b.z;
          if (dzAhead > -1 && dzAhead < 26 && Math.abs(rv.offsetX - b.offsetX) < b.radius + 3.2) {
            const evadeDir = rv.offsetX >= b.offsetX ? 1 : -1;
            rv.targetOffsetX = THREE.MathUtils.clamp(
              b.offsetX + evadeDir * (b.radius + 4.4),
              -maxLane,
              maxLane
            );
            steeredToFeature = true;
          }
        }
      }

      // Steer out from behind slower rivals directly ahead instead of plowing into them
      let speedCap = Infinity;
      if (!rv.isAirborne) {
        for (let j = 0; j < this.rivals.length; j++) {
          if (i === j) continue;
          const other = this.rivals[j];
          if (Math.abs(rv.y - other.y) > 2.2) continue;
          const dzAhead = rv.z - other.z; // positive when other is ahead
          const dx = rv.offsetX - other.offsetX;
          if (dzAhead > 3.5 && dzAhead < 22 && Math.abs(dx) < 3.6) {
            const passDir =
              rv.offsetX > maxLane - 4.5 ? -1 : rv.offsetX < -maxLane + 4.5 ? 1 : dx >= 0 ? 1 : -1;
            rv.targetOffsetX = THREE.MathUtils.clamp(other.offsetX + passDir * 5.2, -maxLane, maxLane);
            steeredToFeature = true;
            if (dzAhead < 9.5) {
              speedCap = Math.min(speedCap, other.baseSpeed + other.speedBoost + 0.5);
            }
          }
        }
      }

      // Periodically weave smoothly from side to side across the highway (never aiming at the player!)
      if (!steeredToFeature && !rv.isAirborne) {
        rv.laneTimer -= dt;
        if (rv.laneTimer <= 0) {
          if (rv.role === 'weaver') {
            rv.laneTimer = 1.5 + Math.random() * 1.4;
            const swingDir = rv.offsetX > 0 ? -1 : rv.offsetX < 0 ? 1 : Math.random() > 0.5 ? 1 : -1;
            const swingAmount = 3.5 + Math.random() * 5.5;
            rv.targetOffsetX = THREE.MathUtils.clamp(
              rv.offsetX + swingDir * swingAmount,
              -maxLane * 0.9,
              maxLane * 0.9
            );
          } else {
            rv.laneTimer = 2.2 + Math.random() * 2.2;
            rv.targetOffsetX = (Math.random() - 0.5) * (maxLane * 1.75);
          }
        }

        // Prevent AI lane changes from accidentally cutting into a nearby player lane
        if (isPlaying) {
          const dzPlayer = Math.abs(rv.z - this.playerZ);
          if (dzPlayer < 16) {
            const targetDx = rv.targetOffsetX - this.playerOffsetX;
            const curDx = rv.offsetX - this.playerOffsetX;
            if (Math.abs(targetDx) < 3.4 && Math.abs(curDx) >= 2.6) {
              const safeSide = curDx >= 0 ? 1 : -1;
              rv.targetOffsetX = THREE.MathUtils.clamp(
                this.playerOffsetX + safeSide * 4.4,
                -maxLane,
                maxLane
              );
            }
          }
        }
      }

      const desiredSpeed = Math.min(rv.baseSpeed + rv.speedBoost, speedCap);
      rv.speed = THREE.MathUtils.damp(
        rv.speed,
        desiredSpeed,
        desiredSpeed > rv.speed ? (rv.boostTimer > 0 ? 5.2 : 2.3) : 3.2,
        dt
      );
      if (!rv.isAirborne && Math.abs(rv.slipAngle) > 0.14) {
        rv.speed = Math.max(14, rv.speed - Math.abs(rv.slipAngle) * 2.8 * dt);
      }

      // Driver PD steering input into the shared heading-first rally bicycle + inertia + suspension model
      const errX = rv.targetOffsetX - rv.offsetX;
      const desiredHeading = THREE.MathUtils.clamp(errX * 0.085 - rv.velX * 0.042, -0.44, 0.44);
      const steerInput = rv.isAirborne
        ? 0
        : THREE.MathUtils.clamp((desiredHeading - rv.headingOffset) * 2.8 - rv.yawRate * 0.22, -1, 1);

      const { hitWallSide } = this.stepLateralChassis(
        rv,
        steerInput,
        rv.speed,
        rv.boostTimer > 0,
        rv.isAirborne,
        1.0,
        dt
      );
      if (hitWallSide !== 0) {
        rv.targetOffsetX = THREE.MathUtils.clamp(-hitWallSide * 2.4, -maxLane, maxLane);
      }

      rv.z -= rv.speed * dt;

      // Step 2: Interact with Boost Pads (trigger flames + speed surge without consuming player's pad!)
      const wxTemp = trackCenterX(rv.z) + rv.offsetX;
      const groundY = groundHeightAt(wxTemp, rv.z);
      const clearance = rv.y - groundY;

      if (!rv.isAirborne && clearance < 1.3) {
        for (let bIdx = 0; bIdx < this.boostPads.length; bIdx++) {
          const bp = this.boostPads[bIdx];
          if (!bp.active) continue;
          if (Math.abs(bp.z - rv.z) < bp.halfLen && Math.abs(bp.offsetX - rv.offsetX) < bp.halfW) {
            const wasBoosting = rv.boostTimer > 0.35;
            rv.boostTimer = 1.65;
            rv.seekTimer = 5.5 + Math.random() * 3.5;
            if (!wasBoosting && Math.abs(rv.z - this.playerZ) < 160) {
              this.spawnDust(wxTemp, groundY + 0.4, rv.z + 1.8, 1.0, 0, 1.4, 3.2, 0.52);
            }
          }
        }
      }

      // Step 3: Interact with Jump Ramps (identical physics to player: normal jump for centered hits & bikes,
      // edge-tilt + full 360° barrel roll for 4-wheel rival cars straddling the ramp edge — zero side teleporting)
      let onRampHeight: number | null = null;
      let targetRampEdgeTilt = 0;
      let targetRampEdgeTiltDir: -1 | 0 | 1 = 0;
      let targetPitch =
        (rv.boostTimer > 0 ? 0.068 : 0.012) - Math.abs(rv.yawRate) * 0.008;

      if (!rv.isAirborne) {
        for (let rIdx = 0; rIdx < this.ramps.length; rIdx++) {
          const r = this.ramps[rIdx];
          if (!r.active) continue;
          const contact = evaluateRampInteraction({
            playerZ: rv.z,
            playerOffsetX: rv.offsetX,
            vehicleHalfWidth: rv.halfWidth,
            rampZ: r.z,
            rampOffsetX: r.offsetX,
            rampHalfWidth: r.halfW,
            rampHalfLength: r.halfLen,
            rampHeight: r.height,
            allowBarrelRoll: rv.vehicleType !== 'desert-bike',
          });
          if (contact.kind === 'none') continue;

          const deckH = groundY + contact.deckOffsetY;
          if (contact.kind === 'center') {
            onRampHeight = onRampHeight === null ? deckH : Math.max(onRampHeight, deckH);
            targetPitch = 0.29;

            if (contact.shouldLaunch) {
              rv.isAirborne = true;
              rv.barrelRollActive = false;
              rv.barrelRollDir = 0;
              rv.barrelRollAngle = 0;
              rv.barrelRollProgress = 0;
              rv.y = Math.max(rv.y, groundY + r.height * 0.65);
              rv.velY = 14.5 + rv.speed * 0.14;
              rv.seekTimer = 6.0 + Math.random() * 4.0;
              if (Math.abs(rv.z - this.playerZ) < 170) {
                this.spawnDust(wxTemp, deckH + 0.35, rv.z + 1.2, 1.05, 0, 2.0, 3.4, 0.55);
              }
              break;
            }
          } else {
            const rollDir = contact.rollDir === 0 ? 1 : contact.rollDir;
            const rawTilt = Math.atan2(contact.deckOffsetY, rv.halfWidth * 2);
            targetRampEdgeTilt = rollDir * THREE.MathUtils.clamp(rawTilt, 0.08, 0.52);
            targetRampEdgeTiltDir = rollDir;
            targetPitch = 0.26;

            if (contact.shouldLaunch) {
              const launchY = Math.max(rv.y, groundY + contact.deckOffsetY * 0.52);
              const launchVelY = Math.max(17.2, 14.2 + rv.speed * 0.15);
              const startAngle =
                Math.abs(rv.rampEdgeTilt) > 0.05 && rv.rampEdgeTiltDir === rollDir
                  ? rv.rampEdgeTilt
                  : rollDir * 0.28;

              rv.isAirborne = true;
              rv.barrelRollActive = true;
              rv.barrelRollDir = rollDir;
              rv.barrelRollStartAngle = startAngle;
              rv.barrelRollAngle = startAngle;
              rv.barrelRollProgress = 0;
              rv.barrelRollDuration = computeBarrelRollFlightDuration(
                launchVelY,
                Math.max(0, launchY - groundY),
                32.0
              );
              rv.y = launchY;
              rv.velY = launchVelY;
              rv.velX += -rollDir * 2.2;
              rv.rampEdgeTilt = 0;
              rv.rampEdgeTiltDir = 0;
              rv.seekTimer = 6.0 + Math.random() * 4.0;
              if (Math.abs(rv.z - this.playerZ) < 170) {
                const rampSideX = -rollDir * rv.halfWidth;
                this.spawnDust(
                  wxTemp - rampSideX,
                  launchY + 0.4,
                  rv.z + 0.8,
                  1.3,
                  -rollDir * 2.0,
                  3.2,
                  3.6,
                  0.64
                );
                this.spawnDust(
                  wxTemp + rampSideX,
                  groundY + 0.25,
                  rv.z + 0.8,
                  1.0,
                  -rollDir * 1.2,
                  1.4,
                  3.0,
                  0.52
                );
              }
              break;
            }
          }
        }
      }

      // Step 4: Vertical gravity, barrel roll progression & landing physics
      if (rv.isAirborne) {
        rv.velY -= 32.0 * dt;
        rv.y += rv.velY * dt;
        targetPitch = THREE.MathUtils.clamp(rv.velY * 0.032, -0.34, 0.42);
        if (rv.barrelRollActive && rv.barrelRollDir !== 0) {
          rv.barrelRollProgress = Math.min(
            1,
            rv.barrelRollProgress + dt / Math.max(0.2, rv.barrelRollDuration)
          );
          rv.barrelRollAngle = computeBarrelRollAngle(
            rv.barrelRollStartAngle,
            rv.barrelRollDir,
            rv.barrelRollProgress
          );
        }
        if (rv.y <= groundY) {
          rv.y = groundY;
          rv.isAirborne = false;
          rv.barrelRollActive = false;
          rv.barrelRollDir = 0;
          rv.barrelRollAngle = 0;
          rv.barrelRollStartAngle = 0;
          rv.barrelRollProgress = 0;
          rv.rampEdgeTilt = 0;
          rv.rampEdgeTiltDir = 0;
          rv.roll = 0;
          rv.rollVel = 0;
          if (Math.abs(rv.z - this.playerZ) < 160) {
            this.spawnDust(wxTemp - 1.0, groundY + 0.35, rv.z, 1.15, -3.2, 1.2, 1.6, 0.52);
            this.spawnDust(wxTemp + 1.0, groundY + 0.35, rv.z, 1.15, 3.2, 1.2, 1.6, 0.52);
          }
          rv.velY = 0;
        }
      } else if (onRampHeight !== null) {
        rv.y = THREE.MathUtils.damp(rv.y, Math.max(groundY, onRampHeight), 32, dt);
        rv.rampEdgeTilt = THREE.MathUtils.damp(rv.rampEdgeTilt, 0, 22, dt);
        if (Math.abs(rv.rampEdgeTilt) < 0.005) rv.rampEdgeTiltDir = 0;
      } else {
        rv.y = THREE.MathUtils.damp(rv.y, groundY, 22, dt);
        rv.rampEdgeTilt = THREE.MathUtils.damp(rv.rampEdgeTilt, targetRampEdgeTilt, 24, dt);
        if (targetRampEdgeTiltDir !== 0) {
          rv.rampEdgeTiltDir = targetRampEdgeTiltDir;
        } else if (Math.abs(rv.rampEdgeTilt) < 0.008) {
          rv.rampEdgeTilt = 0;
          rv.rampEdgeTiltDir = 0;
        }
        const rvGrade = THREE.MathUtils.clamp((roadHeightAt(rv.z - 1.5) - roadHeightAt(rv.z + 1.5)) / 3.0, -0.25, 0.25);
        targetPitch += rvGrade;
      }
      rv.pitch = THREE.MathUtils.damp(rv.pitch, targetPitch, rv.isAirborne ? 7.5 : 8.5, dt);

      // Step 5: Solid boulder deflection for rivals (zero ghosting if any exist)
      for (let bIdx = 0; bIdx < this.boulders.length; bIdx++) {
        const b = this.boulders[bIdx];
        if (!b.active) continue;
        const bdz = Math.abs(b.z - rv.z);
        const bdx = rv.offsetX - b.offsetX;
        const minB = b.radius + rv.halfWidth + 0.35;
        if (bdz < b.radius + rv.halfLength + 0.1 && Math.abs(bdx) < minB && rv.y - groundY < b.radius * 1.3) {
          const dir = bdx >= 0 ? 1 : -1;
          rv.offsetX = THREE.MathUtils.clamp(b.offsetX + dir * (minB + 0.2), -maxLane, maxLane);
          rv.velX = dir * 4.5;
          rv.yawRate = -dir * 1.8;
          rv.targetOffsetX = rv.offsetX;
          rv.speedBoost = 0;
          rv.boostTimer = 0;
          if (Math.abs(rv.z - this.playerZ) < 150) {
            this.spawnDust(trackCenterX(b.z) + b.offsetX, groundY + 0.8, b.z, 0.9, dir * 3, 2, 1, 0.5);
          }
        }
      }
    }

    // Step 6: Hard 3D rival-to-rival collision & sparks (momentum transfer + metallic rub)
    for (let i = 0; i < this.rivals.length; i++) {
      const a = this.rivals[i];
      for (let j = i + 1; j < this.rivals.length; j++) {
        const b = this.rivals[j];
        if (Math.abs(a.y - b.y) > 2.05) continue;

        const minSepX = a.halfWidth + b.halfWidth + 0.38;
        const minSepZ = a.halfLength + b.halfLength + 0.18;
        const dx = a.offsetX - b.offsetX;
        const dz = a.z - b.z;
        const absDx = Math.abs(dx);
        const absDz = Math.abs(dz);

        if (absDx < minSepX && absDz < minSepZ) {
          const overlapX = minSepX - absDx;
          const overlapZ = minSepZ - absDz;

          // Emit metallic sparks at contact point when visible
          if (Math.abs(a.z - this.playerZ) < 120) {
            const cZ = (a.z + b.z) * 0.5;
            const cX = trackCenterX(cZ) + (a.offsetX + b.offsetX) * 0.5;
            const cY = Math.min(a.y, b.y) + 0.88;
            this.spawnSparkBurst(cX, cY, cZ, 5, (a.velX + b.velX) * 0.25, 3.0);
          }

          if (overlapX < overlapZ) {
            const signX = dx >= 0 ? 1 : -1;
            const pushX = overlapX * 0.52;
            a.offsetX = THREE.MathUtils.clamp(a.offsetX + signX * pushX, -maxLane, maxLane);
            b.offsetX = THREE.MathUtils.clamp(b.offsetX - signX * pushX, -maxLane, maxLane);
            a.velX += signX * 2.4;
            b.velX -= signX * 2.4;
            a.yawRate -= signX * 0.85;
            b.yawRate += signX * 0.85;
            a.targetOffsetX = THREE.MathUtils.clamp(a.offsetX + signX * 2.2, -maxLane, maxLane);
            b.targetOffsetX = THREE.MathUtils.clamp(b.offsetX - signX * 2.2, -maxLane, maxLane);
          } else {
            const aBehind = a.z > b.z;
            const trailing = aBehind ? a : b;
            const leading = aBehind ? b : a;
            trailing.z = leading.z + minSepZ;

            const leadTotal = leading.baseSpeed + leading.speedBoost;
            const trailTotal = trailing.baseSpeed + trailing.speedBoost;
            if (trailTotal > leadTotal) {
              trailing.speedBoost = Math.max(0, Math.min(trailing.speedBoost, leadTotal - trailing.baseSpeed - 1.2));
              leading.speedBoost = Math.min(20, leading.speedBoost + 2.0);
            }
            const passDir = trailing.offsetX >= leading.offsetX ? 1 : -1;
            trailing.targetOffsetX = THREE.MathUtils.clamp(
              leading.offsetX + passDir * 4.8,
              -maxLane,
              maxLane
            );
          }
        }
      }
    }

    // Step 7: Sync visual rigs, emit dust plumes, check player overtakes / sparks / rubbing / crashes & recycle pack
    for (let i = 0; i < this.rivals.length; i++) {
      const rv = this.rivals[i];
      const wx = trackCenterX(rv.z) + rv.offsetX;
      const groundY = groundHeightAt(wx, rv.z);
      const isBoosting = rv.boostTimer > 0;

      const rvYaw = Math.atan(trackSlopeX(rv.z)) - rv.headingOffset;
      const rvRootRoll = rv.barrelRollActive ? rv.barrelRollAngle : rv.rampEdgeTilt;
      const rvRollShift = computeRollPivotOffset({
        angle: rvRootRoll,
        pivotY: getVehicleBarrelRollPivotY(rv.vehicleType),
        rollDir: rv.barrelRollActive ? rv.barrelRollDir : rv.rampEdgeTiltDir,
        halfWidth: rv.halfWidth,
        isPreLaunch: !rv.barrelRollActive,
        airBlend: rv.barrelRollActive ? Math.min(1, rv.barrelRollProgress * 4.5) : 0,
      });
      const rvCosYaw = Math.cos(rvYaw);
      const rvSinYaw = Math.sin(rvYaw);
      rv.rig.root.position.set(
        wx + rvRollShift.shiftX * rvCosYaw,
        rv.y + rvRollShift.shiftY,
        rv.z - rvRollShift.shiftX * rvSinYaw
      );
      rv.rig.root.rotation.order = 'YXZ';
      rv.rig.root.rotation.set(0, rvYaw, rvRootRoll);
      rv.rig.updateVisuals({
        dt,
        speed: rv.speed,
        steerAngle: rv.steerAngle,
        pitch: rv.pitch,
        roll: rv.barrelRollActive ? 0 : rv.roll,
        bounce: rv.isAirborne ? 0 : Math.sin(this.simTime * (8.5 + rv.speed * 0.08) + rv.bouncePhase) * 0.016,
        isBraking: false,
        isBoosting,
        groundClearance: Math.max(0, rv.y - groundY),
        time: this.simTime,
        latAccel: rv.smoothedLatAccel,
      });
      rv.rig.shadowPlane.visible = Math.abs(rvRootRoll) < 0.1;

      // Heavy roaring wasteland dust plumes (or water splash spray in flooded washes)
      const rvDrift = Math.min(1, Math.abs(rv.slipAngle) * 4.5);
      const rvWater = waterBasinAt(rv.z);
      const rvInWater = !this.settings.removeWaterPuddles && !rv.isAirborne && rvWater.active && rvWater.surfaceY - rv.y > 0.04;
      const dustVisDist = this.stormBlend > 0.25 ? 36 : 85;
      if (
        !rv.isAirborne &&
        Math.abs(rv.z - this.playerZ) < dustVisDist &&
        Math.random() < dt * (rvInWater ? 14 : isBoosting ? 12 : rvDrift > 0.25 ? 11 : 8)
      ) {
        if (rvInWater) {
          this.spawnDust(
            wx,
            rvWater.surfaceY + 0.42,
            rv.z + 2.4,
            2.65,
            -rv.velX * 0.2,
            2.1,
            2.4,
            0.54,
            true
          );
        } else {
          this.spawnDust(
            wx,
            rv.y + 0.58,
            rv.z + 2.6,
            (isBoosting ? 3.5 : 2.8) + rvDrift * 0.75,
            -rv.velX * 0.2 - rv.slipAngle * 8,
            0.7 + rvDrift * 0.4,
            2.4,
            (isBoosting ? 0.52 : 0.42) + rvDrift * 0.12
          );
        }
      }

      if (isPlaying) {
        const dz = Math.abs(rv.z - this.playerZ);
        const dx = Math.abs(rv.offsetX - this.playerOffsetX);

        // Overtake bonus once player crosses ahead of rival
        if (!rv.overtaken && rv.z > this.playerZ + 2.2) {
          rv.overtaken = true;
          this.overtakes += 1;
          this.combo = Math.min(5, this.combo + 1);
          this.comboTimer = 1;
          const pts = 150 * this.combo;
          this.score += pts;
          this.nitro = Math.min(100, this.nitro + 10);
          if (dx < 5.0 && !rv.nearMissed) {
            rv.nearMissed = true;
            this.audio.playNearMiss();
            this.pushCallout('Close Pass', `+${pts}`, 'amber');
          } else {
            this.pushCallout('Overtake', `+${pts}`, 'emerald');
          }
        }

        // 3D contact check with rival vehicle (sized accurately per bike / buggy / truck / trophy truck)
        const playerDims = getVehicleDimensions(this.settings.vehicleType);
        const contactSepZ =
          playerDims.halfLength + rv.halfLength + (this.settings.noCollision ? 0.35 : -0.15);
        const contactSepX =
          playerDims.halfWidth + rv.halfWidth + (this.settings.noCollision ? 0.2 : 0.02);
        if (Math.abs(this.playerY - rv.y) < 1.95 && dz < contactSepZ && dx < contactSepX) {
          const contactZ = (this.playerZ + rv.z) * 0.5;
          const contactX = (this.playerWorldX + wx) * 0.5;
          const contactY = Math.min(this.playerY, rv.y) + 0.9;

          if (this.settings.noCollision) {
            // No Collision mode: zero crash damage — both cars rub past each other throwing bright sparks!
            const overlapX = contactSepX - dx;
            const overlapZ = contactSepZ - dz;
            const signX = this.playerOffsetX >= rv.offsetX ? 1 : -1;

            this.spawnSparkBurst(
              contactX,
              contactY,
              contactZ,
              9,
              signX * 3.5 + (this.playerVelX - rv.velX) * 0.35,
              4.0
            );
            const relImpactSpeed = Math.max(
              4,
              Math.abs(this.playerSpeed - rv.speed) + Math.abs(this.playerVelX - rv.velX)
            );
            this.vehicleScrapeHold = 0.16;
            this.vehicleScrapeSpeed = relImpactSpeed;
            if (this.scrapeSoundCooldown <= 0) {
              this.audio.playVehicleImpact(
                normalizeAudioVehicleType(rv.vehicleType),
                relImpactSpeed * 0.6
              );
              this.scrapeSoundCooldown = 0.14;
            }
            this.shakeIntensity = Math.max(this.shakeIntensity, 0.075);

            if (overlapX < overlapZ || dz < 2.85) {
              // Side-by-side rub: push panels cleanly apart and exchange gentle rub impulse
              this.playerOffsetX = THREE.MathUtils.clamp(
                this.playerOffsetX + signX * overlapX * 0.55,
                -ROAD_HALF_WIDTH + 1.5,
                ROAD_HALF_WIDTH - 1.5
              );
              rv.offsetX = THREE.MathUtils.clamp(
                rv.offsetX - signX * overlapX * 0.45,
                -maxLane,
                maxLane
              );
              const pVx = this.playerVelX;
              const rVx = rv.velX;
              this.playerVelX = THREE.MathUtils.lerp(pVx, rVx, 0.28) + signX * 2.2;
              rv.velX = THREE.MathUtils.lerp(rVx, pVx, 0.28) - signX * 2.2;
              this.yawRate += signX * 0.85;
              rv.yawRate -= signX * 0.85;
              rv.targetOffsetX = THREE.MathUtils.clamp(rv.offsetX - signX * 1.8, -maxLane, maxLane);
              if (!this.keys.handbrake) {
                this.playerSpeed = Math.min(this.playerSpeed, Math.max(16, this.playerSpeed * (1 - 0.14 * dt)));
              }
            } else {
              // Front-to-rear rub: glance smoothly around the bumper with sparks without halting or crashing
              if (this.playerZ > rv.z) {
                rv.z = this.playerZ - contactSepZ * 0.94;
                rv.speedBoost = Math.max(rv.speedBoost, Math.max(0, this.playerSpeed - rv.baseSpeed) * 0.45);
              } else {
                rv.z = this.playerZ + contactSepZ * 0.94;
              }
              this.playerVelX += signX * 3.4;
              rv.velX -= signX * 3.4;
              this.yawRate += signX * 0.7;
              rv.targetOffsetX = THREE.MathUtils.clamp(rv.offsetX - signX * 3.2, -maxLane, maxLane);
            }
          } else if (this.invulnTimer <= 0) {
            const relCrashSpeed =
              Math.abs(this.playerSpeed - rv.speed) + Math.abs(this.playerVelX - rv.velX) + 8;
            this.spawnSparkBurst(contactX, contactY, contactZ, 18, 0, 3.0);
            this.audio.playVehicleImpact(normalizeAudioVehicleType(rv.vehicleType), relCrashSpeed);
            this.applyDamage('Rival Crash', false);
            const pushDir = this.playerOffsetX >= rv.offsetX ? 1 : -1;
            this.playerVelX = pushDir * 14;
            this.yawRate -= pushDir * 2.6;
            rv.aggroCooldown = 1.6;
            rv.velX = -pushDir * 10;
            rv.offsetX = THREE.MathUtils.clamp(
              rv.offsetX - pushDir * 3.0,
              -ROAD_HALF_WIDTH + 2,
              ROAD_HALF_WIDTH - 2
            );
          }
        }
      }

      // Recycle rivals that fall behind player right back into the forward war-pack
      if (rv.z > this.playerZ + 40) {
        rv.z = this.playerZ - (155 + Math.random() * 145);
        rv.offsetX = (Math.random() - 0.5) * (maxLane * 1.8);
        rv.targetOffsetX = rv.offsetX;
        rv.velX = 0;
        rv.steerRack = 0;
        rv.steerAngle = 0;
        rv.headingOffset = 0;
        rv.yawRate = 0;
        rv.slipAngle = 0;
        rv.smoothedLatAccel = 0;
        rv.roll = 0;
        rv.rollVel = 0;
        rv.baseSpeed = 23 + Math.min(14, this.distance / 280) + Math.random() * 7;
        rv.speed = rv.baseSpeed;
        rv.y = roadHeightAt(rv.z);
        rv.velY = 0;
        rv.isAirborne = false;
        rv.barrelRollActive = false;
        rv.barrelRollDir = 0;
        rv.barrelRollAngle = 0;
        rv.barrelRollStartAngle = 0;
        rv.barrelRollProgress = 0;
        rv.barrelRollDuration = 0.9;
        rv.rampEdgeTilt = 0;
        rv.rampEdgeTiltDir = 0;
        rv.rig.shadowPlane.visible = true;
        rv.pitch = 0.012;
        rv.boostTimer = 0;
        rv.speedBoost = 0;
        rv.seekTimer = 0.6 + Math.random() * 1.6;
        rv.aggroCooldown = 0;
        rv.overtaken = false;
        rv.nearMissed = false;
      }
    }
  }

  private applyDamage(label: string, playGenericCrash = true): void {
    this.integrity = Math.max(0, this.integrity - 1);
    this.invulnTimer = 1.6;
    this.boostPadTimer = 0;
    this.isBoosting = false;
    this.combo = 1;
    this.comboTimer = 0;
    if (!this.keys.handbrake) {
      this.playerSpeed = Math.min(this.playerSpeed, Math.max(16, this.playerSpeed * 0.62));
    }
    this.shakeIntensity = 0.62;
    if (playGenericCrash) {
      this.audio.playCrash(true);
    }
    this.spawnDebrisBurst(this.playerWorldX, this.playerY + 1.0, this.playerZ - 1.2, 14, 0xd48252);
    this.pushCallout(label, '-1 Armor', 'red');
    this.emitHud();

    if (this.integrity <= 0) {
      this.triggerGameOver();
    }
  }

  private updateRemotePlayers(dt: number): void {
    const now = performance.now();
    const interpRate = 22.0;

    for (const [id, entry] of this.remotePlayers.entries()) {
      if (now - entry.lastPacketTime > 14000) {
        this.removeRemotePlayer(id);
        continue;
      }

      entry.current.x = THREE.MathUtils.damp(entry.current.x, entry.target.x, interpRate, dt);
      entry.current.y = THREE.MathUtils.damp(entry.current.y, entry.target.y, interpRate, dt);
      entry.current.z = THREE.MathUtils.damp(entry.current.z, entry.target.z, interpRate, dt);
      entry.current.yaw = THREE.MathUtils.damp(entry.current.yaw, entry.target.yaw, interpRate, dt);
      entry.current.pitch = THREE.MathUtils.damp(entry.current.pitch, entry.target.pitch, interpRate, dt);
      entry.current.roll = THREE.MathUtils.damp(entry.current.roll, entry.target.roll, interpRate, dt);
      entry.current.speed = THREE.MathUtils.damp(entry.current.speed, entry.target.speed, interpRate, dt);
      entry.current.steerAngle = THREE.MathUtils.damp(entry.current.steerAngle, entry.target.steerAngle, interpRate, dt);
      entry.current.bounce = THREE.MathUtils.damp(entry.current.bounce, entry.target.bounce, interpRate, dt);
      entry.current.groundClearance = THREE.MathUtils.damp(entry.current.groundClearance, entry.target.groundClearance, interpRate, dt);

      entry.rig.root.position.set(entry.current.x, entry.current.y, entry.current.z);
      entry.rig.root.rotation.order = 'YXZ';
      entry.rig.root.rotation.set(entry.current.pitch, entry.current.yaw, entry.current.roll);

      entry.nametag.position.set(entry.current.x, entry.current.y + 2.45, entry.current.z);

      entry.rig.updateVisuals({
        dt,
        speed: entry.current.speed,
        steerAngle: entry.current.steerAngle,
        pitch: entry.current.pitch,
        roll: entry.current.roll,
        bounce: entry.current.bounce,
        isBraking: entry.target.isBraking,
        isBoosting: entry.target.isBoosting,
        groundClearance: entry.current.groundClearance,
        time: this.simTime,
      });

      if (entry.target.isBoosting && Math.random() < dt * 12) {
        this.spawnDust(
          entry.current.x,
          entry.current.y + 0.52,
          entry.current.z + 2.4,
          3.2,
          0,
          0.85,
          entry.current.speed * 0.12,
          0.58,
          false
        );
      }

      if (this.phase === 'playing') {
        const dx = entry.current.x - this.playerWorldX;
        const dz = entry.current.z - this.playerZ;
        const dy = Math.abs(entry.current.y - this.playerY);
        if (dy < 1.8 && Math.abs(dx) < 2.4 && Math.abs(dz) < 4.4) {
          const cx = (entry.current.x + this.playerWorldX) * 0.5;
          const cz = (entry.current.z + this.playerZ) * 0.5;
          const cy = Math.max(entry.current.y, this.playerY) + 0.6;
          this.spawnSparkBurst(cx, cy, cz, 4, dx * 2, 2.5);
          const relSpeed = Math.max(5, Math.abs(this.playerSpeed - entry.current.speed) + 4);
          this.vehicleScrapeHold = 0.16;
          this.vehicleScrapeSpeed = relSpeed;
          if (this.scrapeSoundCooldown <= 0) {
            const peerVType: AudioVehicleType =
              entry.modelTier === 'high' ? 'buggy' : normalizeAudioVehicleType(entry.vehicleType);
            this.audio.playVehicleImpact(peerVType, relSpeed * 0.55);
            this.scrapeSoundCooldown = 0.22;
          }
        }
      }
    }
  }

  public updateRemotePlayer(data: PlayerSyncData): void {
    const remoteVehicleType: VehicleType =
      data.vehicleType === 'trophy-truck' ||
      data.vehicleType === 'expedition-van' ||
      data.vehicleType === 'desert-bike'
        ? data.vehicleType
        : 'buggy';
    const existing = this.remotePlayers.get(data.id);
    if (existing) {
      const liveryChanged =
        existing.liveryId !== data.liveryId || existing.customColor !== data.customColor;
      if (existing.modelTier !== data.modelTier || existing.vehicleType !== remoteVehicleType) {
        existing.rig.dispose();
        this.scene.remove(existing.rig.root);
        const livery =
          data.liveryId === CUSTOM_LIVERY_ID
            ? resolvePlayerLivery(data.liveryId, data.customColor)
            : PLAYER_LIVERIES.find((l) => l.id === data.liveryId) ||
              RIVAL_LIVERIES.find((l) => l.id === data.liveryId) ||
              PLAYER_LIVERIES[0];
        const newRig = this.createVehicleRig(data.modelTier, remoteVehicleType, livery, false);
        this.scene.add(newRig.root);
        registerAtmosphereAndShadows(newRig.root, this.csm);
        existing.rig = newRig;
        existing.modelTier = data.modelTier;
        existing.vehicleType = remoteVehicleType;
        existing.liveryId = data.liveryId;
        existing.customColor = data.customColor;
      } else if (liveryChanged) {
        if (
          data.liveryId === CUSTOM_LIVERY_ID &&
          existing.liveryId === CUSTOM_LIVERY_ID &&
          data.customColor
        ) {
          existing.rig.updateBodyColor(normalizeHexColor(data.customColor));
        } else {
          const livery =
            data.liveryId === CUSTOM_LIVERY_ID
              ? resolvePlayerLivery(data.liveryId, data.customColor)
              : PLAYER_LIVERIES.find((l) => l.id === data.liveryId) ||
                RIVAL_LIVERIES.find((l) => l.id === data.liveryId) ||
                PLAYER_LIVERIES[0];
          existing.rig.setLivery(livery);
        }
        existing.liveryId = data.liveryId;
        existing.customColor = data.customColor;
      }
      existing.target = { ...data };
      existing.lastPacketTime = performance.now();
      return;
    }

    const livery =
      data.liveryId === CUSTOM_LIVERY_ID
        ? resolvePlayerLivery(data.liveryId, data.customColor)
        : PLAYER_LIVERIES.find((l) => l.id === data.liveryId) ||
          RIVAL_LIVERIES.find((l) => l.id === data.liveryId) ||
          PLAYER_LIVERIES[0];

    const rig = this.createVehicleRig(data.modelTier, remoteVehicleType, livery, false);

    this.scene.add(rig.root);
    registerAtmosphereAndShadows(rig.root, this.csm);

    const nametag = createNametagSprite(data.username);
    this.scene.add(nametag);

    rig.root.position.set(data.x, data.y, data.z);
    rig.root.rotation.order = 'YXZ';
    rig.root.rotation.set(data.pitch, data.yaw, data.roll);
    nametag.position.set(data.x, data.y + 2.45, data.z);

    this.remotePlayers.set(data.id, {
      id: data.id,
      username: data.username,
      modelTier: data.modelTier,
      vehicleType: remoteVehicleType,
      liveryId: data.liveryId,
      customColor: data.customColor,
      rig,
      nametag,
      current: {
        x: data.x,
        y: data.y,
        z: data.z,
        yaw: data.yaw,
        pitch: data.pitch,
        roll: data.roll,
        speed: data.speed,
        steerAngle: data.steerAngle,
        bounce: data.bounce,
        groundClearance: data.groundClearance,
      },
      target: { ...data },
      lastPacketTime: performance.now(),
    });
  }

  public removeRemotePlayer(id: string): void {
    const entry = this.remotePlayers.get(id);
    if (!entry) return;
    entry.rig.dispose();
    this.scene.remove(entry.rig.root);
    if (entry.nametag.material instanceof THREE.SpriteMaterial && entry.nametag.material.map) {
      entry.nametag.material.map.dispose();
      entry.nametag.material.dispose();
    }
    this.scene.remove(entry.nametag);
    this.remotePlayers.delete(id);
  }

  public clearRemotePlayers(): void {
    for (const id of Array.from(this.remotePlayers.keys())) {
      this.removeRemotePlayer(id);
    }
  }

  public getLocalTransform(username: string): PlayerSyncData {
    const groundElev =
      this.currentMode === 'free-roam'
        ? freeRoamGroundHeight(this.playerWorldX, this.playerZ)
        : groundHeightAt(this.playerWorldX, this.playerZ);
    const clearance = Math.max(0, this.playerY - groundElev);
    return {
      id: 'local',
      username,
      modelTier: this.settings.modelTier,
      vehicleType: this.settings.vehicleType,
      liveryId: this.settings.liveryId,
      customColor:
        this.settings.liveryId === CUSTOM_LIVERY_ID
          ? normalizeHexColor(this.settings.customColor)
          : undefined,
      x: this.playerWorldX,
      y: this.playerY,
      z: this.playerZ,
      yaw: this.playerYaw,
      pitch: this.playerPitch,
      roll: this.barrelRollActive ? this.barrelRollAngle : this.rampEdgeTilt || this.playerRoll,
      speed: this.playerSpeed,
      steerAngle: this.playerSteerAngle,
      bounce: 0,
      groundClearance: clearance,
      isBoosting: this.isBoosting,
      isBraking: this.keys.handbrake || (this.keys.down && this.playerSpeed < 10),
    };
  }

  private updateObstaclesAndPickups(dt: number): void {
    const pZ = this.playerZ;
    const pOx = this.playerOffsetX;
    const groundY = groundHeightAt(this.playerWorldX, pZ);
    const clearance = this.playerY - groundY;

    // Boulders
    for (let i = this.boulders.length - 1; i >= 0; i--) {
      const b = this.boulders[i];
      if (!b.active) continue;
      const dz = Math.abs(b.z - pZ);
      const dx = Math.abs(b.offsetX - pOx);

      if (dz < b.radius + 1.75 && dx < b.radius + 1.1 && clearance < b.radius * 1.3) {
        if (this.settings.noCollision) {
          const pushDir = pOx >= b.offsetX ? 1 : -1;
          this.playerOffsetX = THREE.MathUtils.clamp(
            b.offsetX + pushDir * (b.radius + 1.3),
            -ROAD_HALF_WIDTH + 1.5,
            ROAD_HALF_WIDTH - 1.5
          );
          this.playerVelX = pushDir * 6.5;
          this.spawnSparkBurst(
            trackCenterX(b.z) + b.offsetX,
            groundY + 0.9,
            b.z,
            10,
            pushDir * 4,
            3
          );
          if (this.scrapeSoundCooldown <= 0) {
            this.audio.playScrape();
            this.scrapeSoundCooldown = 0.1;
          }
        } else if (this.invulnTimer <= 0) {
          b.active = false;
          this.scene.remove(b.group);
          this.applyDamage('Boulder Hit');
        }
      } else if (!b.nearMissed && b.z > pZ + 1.8 && b.z < pZ + 6.5 && dx < b.radius + 2.9 && clearance < 2.2) {
        b.nearMissed = true;
        this.combo = Math.min(5, this.combo + 1);
        this.comboTimer = 1;
        const pts = 100 * this.combo;
        this.score += pts;
        this.nitro = Math.min(100, this.nitro + 8);
        this.audio.playNearMiss();
        this.pushCallout('Near Miss', `+${pts}`, 'amber');
      }
    }

    // Jump Ramps are evaluated authoritatively inside the racing physics step (supporting straight & edge barrel-roll launches)

    // Boost Pads
    for (let i = 0; i < this.boostPads.length; i++) {
      const bp = this.boostPads[i];
      if (!bp.active || bp.triggered) continue;
      if (clearance < 1.2 && Math.abs(bp.z - pZ) < bp.halfLen && Math.abs(bp.offsetX - pOx) < bp.halfW) {
        bp.triggered = true;
        this.boostPadTimer = 1.65;
        this.nitro = Math.min(100, this.nitro + 22);
        this.audio.playBoost();
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.26);
        const pts = 120 * this.combo;
        this.score += pts;
        this.pushCallout('Boost Pad', `+${pts}`, 'sky');
      }
    }

    // Pickups (nitro canisters & heart health icons)
    for (let i = 0; i < this.pickups.length; i++) {
      const pk = this.pickups[i];
      if (!pk.active) continue;
      pk.spinPhase += dt * (pk.kind === 'nitro' ? 2.6 : 2.4);
      pk.group.rotation.y = pk.spinPhase;
      pk.group.position.y = roadHeightAt(pk.z) + pk.yOffset + Math.sin(pk.spinPhase * 1.4) * 0.22;
      if (pk.kind === 'heart') {
        const beat = 1 + Math.pow(Math.max(0, Math.sin(pk.spinPhase * 2.1)), 6) * 0.14;
        pk.group.scale.setScalar(beat);
      }

      const dz = Math.abs(pk.z - pZ);
      const dx = Math.abs(pk.offsetX - pOx);
      const dy = Math.abs(pk.group.position.y - (this.playerY + 1.1));
      if (dz < 2.6 && dx < 2.2 && dy < 2.6) {
        pk.active = false;
        this.scene.remove(pk.group);
        if (pk.kind === 'nitro') {
          this.nitro = Math.min(100, this.nitro + 34);
          this.score += 150 * this.combo;
          this.audio.playPickup();
          this.pushCallout('Nitro Cell', '+34% Boost', 'sky');
        } else {
          const healed = this.integrity < this.maxIntegrity;
          this.integrity = Math.min(this.maxIntegrity, this.integrity + 1);
          const pts = (healed ? 150 : 200) * this.combo;
          this.score += pts;
          this.audio.playHeal();
          this.pushCallout(healed ? 'Health Restored' : 'Full Health', healed ? '+1 Health' : `+${pts}`, 'emerald');
          this.emitHud();
        }
      }
    }

    this.prunePassedEntities();
  }

  private prunePassedEntities(): void {
    const cutoff = this.playerZ + 44;

    for (let i = this.boulders.length - 1; i >= 0; i--) {
      if (!this.boulders[i].active || this.boulders[i].z > cutoff) {
        if (this.boulders[i].active) this.scene.remove(this.boulders[i].group);
        this.boulders.splice(i, 1);
      }
    }
    for (let i = this.ramps.length - 1; i >= 0; i--) {
      if (!this.ramps[i].active || this.ramps[i].z > cutoff) {
        this.scene.remove(this.ramps[i].group);
        this.disposeInstancedChildren(this.ramps[i].group);
        this.ramps.splice(i, 1);
      }
    }
    for (let i = this.boostPads.length - 1; i >= 0; i--) {
      if (this.boostPads[i].z > cutoff) {
        this.scene.remove(this.boostPads[i].mesh);
        this.boostPads.splice(i, 1);
      }
    }
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      if (!this.pickups[i].active || this.pickups[i].z > cutoff) {
        if (this.pickups[i].active) this.scene.remove(this.pickups[i].group);
        this.pickups.splice(i, 1);
      }
    }
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < this.dustPool.length; i++) {
      const p = this.dustPool[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const t = p.age / p.life;
      if (p.isSplash) {
        p.vy -= 6.5 * dt;
      }
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, Math.pow(t, 0.78));
      p.mesh.scale.set(sc * 1.18, sc * 0.88, 1);
      p.mesh.quaternion.copy(this.camera.quaternion);

      // Smooth fade-in then long billowing decay (volumetric fog is handled directly in shader)
      const fadeIn = Math.min(1, t * 7.5);
      const fadeOut = (1 - t) * (1 - t);
      p.mat.uniforms.uAge.value = p.age;
      p.mat.uniforms.uOpacity.value = p.baseOpacity * fadeIn * fadeOut;
    }

    for (let i = 0; i < this.debrisPool.length; i++) {
      const d = this.debrisPool[i];
      if (!d.active) continue;
      d.age += dt;
      if (d.age >= d.life) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      d.vy -= 28 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
    }

    for (let i = 0; i < this.sparkPool.length; i++) {
      const sp = this.sparkPool[i];
      if (!sp.active) continue;
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.active = false;
        sp.mesh.visible = false;
        continue;
      }
      sp.vy -= 26 * dt;
      sp.mesh.position.x += sp.vx * dt;
      sp.mesh.position.y += sp.vy * dt;
      sp.mesh.position.z += sp.vz * dt;
      const gY =
        (this.currentMode === 'mountain-pass'
          ? mountainPassGroundHeight(sp.mesh.position.x, sp.mesh.position.z)
          : this.currentMode === 'free-roam'
            ? freeRoamDriveHeight(sp.mesh.position.x, sp.mesh.position.z, this.playerY)
            : groundHeightAt(sp.mesh.position.x, sp.mesh.position.z)) + 0.06;
      if (sp.mesh.position.y < gY) {
        sp.mesh.position.y = gY;
        sp.vy = Math.abs(sp.vy) * 0.42;
      }
      const fade = 1 - sp.age / sp.life;
      sp.mesh.scale.set(1, 1, Math.max(0.25, fade * 1.1));
      sp.mesh.lookAt(
        sp.mesh.position.x + sp.vx,
        sp.mesh.position.y + sp.vy,
        sp.mesh.position.z + sp.vz
      );
    }

    if (this.stormDustMotes && this.playerRig) {
      const px = this.playerRig.root.position.x;
      const py = this.playerRig.root.position.y;
      const pz = this.playerRig.root.position.z;
      this.cHeadlightDir.set(0, -0.11, -1).applyQuaternion(this.playerRig.root.quaternion).normalize();
      this.cHeadlightPos.set(
        px + this.cHeadlightDir.x * 1.9,
        py + 1.25,
        pz + this.cHeadlightDir.z * 1.9
      );
      this.stormDustMotes.update(
        dt,
        px,
        py,
        pz,
        this.currentMode === 'mountain-pass' ? 0 : this.stormBlend,
        this.nightBlend,
        this.volcanicBlend,
        this.cHeadlightPos,
        this.cHeadlightDir,
        this.nightBlend > 0.01 ? 1 : 0,
        this.currentRenderProfile?.pixelRatio || 1,
        this.simTime
      );
    }
  }

  private updateCamera(dt: number, isTitle: boolean): void {
    const px = this.playerWorldX;
    const py = this.playerY;
    const pz = this.playerZ;
    const slope = trackSlopeX(pz);

    // Update mouse-drag camera orbit & 4.5s auto-recenter when mouse stops moving
    const orbitActive = this.camOrbitMoved || Math.abs(this.camOrbitYaw) > 0.001 || Math.abs(this.camOrbitPitch) > 0.001;
    if (this.camOrbitMoved) {
      this.camOrbitIdleTimer = 0;
      this.camOrbitBlend = THREE.MathUtils.damp(this.camOrbitBlend, 1, 14, dt);
      this.camOrbitMoved = false;
    } else if (orbitActive || this.camOrbitBlend > 0.001) {
      this.camOrbitIdleTimer += dt;
      if (this.camOrbitIdleTimer >= 4.5) {
        // Wrap yaw to [-PI, +PI] so camera smoothly takes the shortest path back to default
        this.camOrbitYaw = Math.atan2(Math.sin(this.camOrbitYaw), Math.cos(this.camOrbitYaw));
        this.camOrbitYaw = THREE.MathUtils.damp(this.camOrbitYaw, 0, 3.4, dt);
        this.camOrbitPitch = THREE.MathUtils.damp(this.camOrbitPitch, 0, 3.4, dt);
        this.camOrbitBlend = THREE.MathUtils.damp(this.camOrbitBlend, 0, 3.4, dt);
        if (
          this.camOrbitBlend < 0.005 &&
          Math.abs(this.camOrbitYaw) < 0.005 &&
          Math.abs(this.camOrbitPitch) < 0.005
        ) {
          this.camOrbitYaw = 0;
          this.camOrbitPitch = 0;
          this.camOrbitBlend = 0;
          this.camOrbitIdleTimer = 0;
        }
      } else {
        this.camOrbitBlend = THREE.MathUtils.damp(this.camOrbitBlend, 1, 14, dt);
      }
    }

    const cockpitActive = !isTitle && this.settings.cameraMode === 'cockpit';
    this.playerRig.setCockpitView(cockpitActive);

    if (cockpitActive) {
      // Assetto Corsa-style driver eye POV locked cleanly to chassis frame so wheel & dash never lag/clip
      this.playerRig.root.updateMatrixWorld(true);
      const targetSway = THREE.MathUtils.clamp(-this.playerSteerAngle * 0.095, -0.055, 0.055);
      const targetLookX = THREE.MathUtils.clamp(-this.playerSteerAngle * 3.8 + this.headingOffset * 2.2, -2.4, 2.4);
      this.headSwayX = THREE.MathUtils.damp(this.headSwayX, targetSway, 9, dt);
      this.headLookX = THREE.MathUtils.damp(this.headLookX, targetLookX, 7.5, dt);

      const eyeBaseX = this.playerRig.cockpitEyeBase?.x ?? 0;
      const eyeBaseY = this.playerRig.cockpitEyeBase?.y ?? 1.56;
      const eyeBaseZ = this.playerRig.cockpitEyeBase?.z ?? 0.22;
      const lookBaseX = this.playerRig.cockpitLookBase?.x ?? 0;
      const lookBaseY = this.playerRig.cockpitLookBase?.y ?? 1.24;
      const lookBaseZ = this.playerRig.cockpitLookBase?.z ?? -14.0;
      _cockpitEye.set(eyeBaseX + this.headSwayX, eyeBaseY, eyeBaseZ);
      const lookYaw = THREE.MathUtils.clamp(this.camOrbitYaw, -1.45, 1.45) * this.camOrbitBlend;
      const lookPitch =
        THREE.MathUtils.clamp(this.camOrbitPitch, -0.78, 1.15) * this.camOrbitBlend;
      const relLookZ = lookBaseZ - eyeBaseZ;
      const dist = Math.abs(relLookZ);
      _cockpitLook.set(
        lookBaseX + this.headLookX - Math.sin(lookYaw) * dist,
        eyeBaseY + (lookBaseY - eyeBaseY) - Math.sin(lookPitch) * dist * 0.95,
        eyeBaseZ + Math.cos(lookYaw) * relLookZ
      );
      this.playerRig.bodyGroup.localToWorld(_cockpitEye);
      this.playerRig.bodyGroup.localToWorld(_cockpitLook);

      let shakeX = 0;
      let shakeY = 0;
      if (this.shakeIntensity > 0.005) {
        shakeX = (Math.random() - 0.5) * this.shakeIntensity * 0.45;
        shakeY = (Math.random() - 0.5) * this.shakeIntensity * 0.35;
        this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 8, dt);
      } else if (this.isBoosting) {
        shakeX = (Math.random() - 0.5) * 0.018;
        shakeY = (Math.random() - 0.5) * 0.016;
      }

      const isDesertBike =
        this.settings.vehicleType === 'desert-bike' && this.settings.modelTier !== 'high';
      const targetCamRoll = this.barrelRollActive
        ? -this.barrelRollAngle
        : isDesertBike && this.playerRig.getLeanAngle
          ? this.playerRig.getLeanAngle() * 0.75
          : -this.playerRoll * 0.62;
      this.camFov = THREE.MathUtils.damp(this.camFov, this.isBoosting ? 75 : 68, 5, dt);
      this.camRoll = this.barrelRollActive
        ? targetCamRoll
        : THREE.MathUtils.damp(this.camRoll, targetCamRoll, 8.5, dt);
      this.camPos.copy(_cockpitEye);
      this.camLook.copy(_cockpitLook);

      this.camera.position.set(_cockpitEye.x + shakeX, _cockpitEye.y + shakeY, _cockpitEye.z);
      this.camera.lookAt(_cockpitLook);
      this.camera.rotation.z += this.camRoll;
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
      return;
    }

    const roadCurY = roadHeightAt(pz);
    const trackCurX = trackCenterX(pz);
    const isFreeRoam = !isTitle && (this.currentMode === 'free-roam' || this.currentMode === 'mountain-pass');
    if (isTitle) {
      // Sweeping heroic three-quarter view showing buggy profile, roll cage, dust & canyon vista ahead
      const orbit = Math.sin(this.simTime * 0.25) * 2.2;
      _camTargetPos.set(px + 5.8 + orbit, py + 3.25, pz + 7.6);
      _camLookAt.set(px + (trackCenterX(pz - 12) - trackCurX) - 1.2, py + 1.65 + (roadHeightAt(pz - 12) - roadCurY) * 0.6, pz - 12);
      this.camFov = THREE.MathUtils.damp(this.camFov, 56, 4, dt);
      this.camRoll = THREE.MathUtils.damp(this.camRoll, 0, 6, dt);
    } else if (isFreeRoam) {
      const fwdX = -Math.sin(this.playerYaw);
      const fwdZ = -Math.cos(this.playerYaw);
      if (this.settings.cameraMode === 'hood') {
        const isDesertBike =
          this.settings.vehicleType === 'desert-bike' && this.settings.modelTier !== 'high';
        const trailDist = 7.0;
        const trailHeight = 3.0;
        const lookAheadDist = 14.0;
        const lookHeight = 1.45;
        const targetHoodRoll =
          isDesertBike && this.playerRig.getLeanAngle
            ? this.playerRig.getLeanAngle() * 0.75
            : -this.playerRoll * 0.25;
        _camTargetPos.set(
          px + Math.sin(this.playerYaw) * trailDist,
          py + trailHeight,
          pz + Math.cos(this.playerYaw) * trailDist
        );
        _camLookAt.set(
          px + fwdX * lookAheadDist,
          py + lookHeight,
          pz + fwdZ * lookAheadDist
        );
        this.camFov = THREE.MathUtils.damp(this.camFov, this.isBoosting ? 76 : 70, 5, dt);
        this.camRoll = THREE.MathUtils.damp(this.camRoll, targetHoodRoll, 8.5, dt);
      } else if (this.settings.cameraMode === 'close') {
        const trailDist = 8.2;
        const trailHeight = 3.6;
        _camTargetPos.set(
          px + Math.sin(this.playerYaw) * trailDist,
          py + trailHeight,
          pz + Math.cos(this.playerYaw) * trailDist
        );
        _camLookAt.set(
          px - Math.sin(this.playerYaw) * 12.0,
          py + 1.5,
          pz - Math.cos(this.playerYaw) * 12.0
        );
        this.camFov = THREE.MathUtils.damp(this.camFov, this.isBoosting ? 78 : 66, 5, dt);
        this.camRoll = THREE.MathUtils.damp(this.camRoll, 0, 6, dt);
      } else {
        const trailDist = 11.2;
        const trailHeight = 4.8;
        _camTargetPos.set(
          px + Math.sin(this.playerYaw) * trailDist,
          py + trailHeight,
          pz + Math.cos(this.playerYaw) * trailDist
        );
        _camLookAt.set(
          px - Math.sin(this.playerYaw) * 14.0,
          py + 1.6,
          pz - Math.cos(this.playerYaw) * 14.0
        );
        this.camFov = THREE.MathUtils.damp(
          this.camFov,
          this.isBoosting ? 76 : 62 + Math.min(8, Math.abs(this.playerSpeed) * 0.22),
          5,
          dt
        );
        this.camRoll = THREE.MathUtils.damp(this.camRoll, 0, 6, dt);
      }
    } else if (this.settings.cameraMode === 'hood') {
      const isDesertBike =
        this.settings.vehicleType === 'desert-bike' && this.settings.modelTier !== 'high';
      const trailDist = 7.0;
      const trailHeight = 3.0;
      const lookAheadDist = 14.0;
      const lookHeight = 1.45;
      const trailX = -Math.sin(this.headingOffset) * (trailDist * 0.65);
      const backX = trackCenterX(pz + trailDist) - trackCurX;
      const aheadX = trackCenterX(pz - lookAheadDist) - trackCurX;
      const backY = (roadHeightAt(pz + trailDist) - roadCurY) * 0.45;
      const aheadY = (roadHeightAt(pz - lookAheadDist) - roadCurY) * 0.7;
      _camTargetPos.set(px + backX + trailX, py + trailHeight + backY, pz + trailDist);
      _camLookAt.set(
        px + aheadX + Math.sin(this.headingOffset) * 4.2,
        py + lookHeight + aheadY,
        pz - lookAheadDist
      );
      const targetHoodRoll =
        isDesertBike && this.playerRig.getLeanAngle
          ? this.playerRig.getLeanAngle() * 0.75
          : -this.headingOffset * 0.06;
      this.camFov = THREE.MathUtils.damp(this.camFov, this.isBoosting ? 76 : 70, 5, dt);
      this.camRoll = THREE.MathUtils.damp(this.camRoll, targetHoodRoll, 8.5, dt);
    } else if (this.settings.cameraMode === 'close') {
      // Trail behind the buggy's heading angle & smoothly track sweeping canyon bends & dips
      const trailX = -Math.sin(this.headingOffset) * 2.8;
      const backX = trackCenterX(pz + 7.8) - trackCurX;
      const aheadX = trackCenterX(pz - 14) - trackCurX;
      const backY = (roadHeightAt(pz + 7.8) - roadCurY) * 0.5;
      const aheadY = (roadHeightAt(pz - 14) - roadCurY) * 0.72;
      _camTargetPos.set(px + backX + trailX, py + 3.6 + backY, pz + 7.8);
      _camLookAt.set(px + aheadX + Math.sin(this.headingOffset) * 5.2, py + 1.5 + aheadY, pz - 14);
      this.camFov = THREE.MathUtils.damp(this.camFov, this.isBoosting ? 78 : 66, 5, dt);
      this.camRoll = THREE.MathUtils.damp(this.camRoll, -this.headingOffset * 0.08, 6, dt);
    } else {
      // Wide dynamic chase cam following sweeping canyon bends & elevation swells
      const trailX = -Math.sin(this.headingOffset) * 4.2;
      const backX = trackCenterX(pz + 11.4) - trackCurX;
      const aheadX = trackCenterX(pz - 16) - trackCurX;
      const backY = (roadHeightAt(pz + 11.4) - roadCurY) * 0.5;
      const aheadY = (roadHeightAt(pz - 16) - roadCurY) * 0.72;
      _camTargetPos.set(px + backX + trailX, py + 4.9 + backY, pz + 11.4);
      _camLookAt.set(px + aheadX + Math.sin(this.headingOffset) * 7.2, py + 1.6 + aheadY, pz - 16);
      this.camFov = THREE.MathUtils.damp(this.camFov, this.isBoosting ? 76 : 62 + Math.min(8, (this.playerSpeed - 24) * 0.28), 5, dt);
      this.camRoll = THREE.MathUtils.damp(this.camRoll, -this.headingOffset * 0.075, 6, dt);
    }

    const sampleMapFloorPoint = (x: number, z: number): number => {
      if (this.currentMode === 'mountain-pass') {
        return Math.max(mountainPassGroundHeight(x, z), MOUNTAIN_PASS_LAKE_Y);
      }
      if (this.currentMode === 'free-roam') {
        const groundY = freeRoamDriveHeight(x, z, py);
        return isInsideOasisPool(x, z) || oasisPoolSignedDist(x, z) < 0.8
          ? Math.max(groundY, OASIS_POOL.waterY)
          : groundY;
      }
      const surfY = groundHeightAt(x, z);
      const waterY = this.world.getNearestWaterSurfaceY(z);
      return waterY !== null ? Math.max(surfY, waterY) : surfY;
    };

    // Sample center + 0.55m near-plane kernel so steep mountain/canyon slopes never clip the frustum
    const sampleCameraFloor = (x: number, z: number): number =>
      Math.max(
        sampleMapFloorPoint(x, z),
        sampleMapFloorPoint(x + 0.55, z),
        sampleMapFloorPoint(x - 0.55, z),
        sampleMapFloorPoint(x, z + 0.55),
        sampleMapFloorPoint(x, z - 0.55)
      );

    const isHoodCam = !isTitle && this.settings.cameraMode === 'hood';

    if (this.camOrbitBlend > 0.001) {
      const orbitRadius = isHoodCam
        ? 7.0
        : this.settings.cameraMode === 'close'
          ? 8.4
          : isTitle
            ? 9.6
            : 11.4;
      const baseOrbitYaw = isTitle
        ? Math.atan2(5.8 + Math.sin(this.simTime * 0.25) * 2.2, 7.6)
        : isFreeRoam
          ? this.playerYaw
          : 0;
      const baseOrbitPitch = isHoodCam
        ? 0.25
        : this.settings.cameraMode === 'close'
          ? 0.26
          : isTitle
            ? 0.22
            : 0.3;
      const yawTotal = baseOrbitYaw + this.camOrbitYaw;
      const freeOrbitAllowed = !isTitle;
      const pitchTotal = freeOrbitAllowed
        ? THREE.MathUtils.clamp(baseOrbitPitch + this.camOrbitPitch, -0.68, 1.15)
        : THREE.MathUtils.clamp(baseOrbitPitch + this.camOrbitPitch, 0.05, 0.78);
      const horiz = Math.cos(pitchTotal) * orbitRadius;
      const lookUpLift =
        freeOrbitAllowed && pitchTotal < 0 ? -Math.sin(pitchTotal) * orbitRadius * 1.35 : 0;
      const pivotHeight = isHoodCam ? 1.25 : 1.25;
      _orbitPivot.set(px, py + pivotHeight + lookUpLift, pz);
      _orbitPos.set(
        px + Math.sin(yawTotal) * horiz,
        py + pivotHeight + Math.sin(pitchTotal) * orbitRadius,
        pz + Math.cos(yawTotal) * horiz
      );

      if (!isTitle && this.currentMode === 'free-roam' && _orbitPos.y < py + 16) {
        const col = resolveFreeRoamCollisions(_orbitPos.x, _orbitPos.z, px, pz, 0.9, _orbitPos.y);
        if (col.hit) {
          _orbitPos.x = col.x;
          _orbitPos.z = col.z;
        }
      }

      const orbitFloorClearance = isHoodCam
        ? 0.65
        : this.currentMode === 'mountain-pass'
          ? 1.2
          : 0.72;
      const terrainFloor = sampleCameraFloor(_orbitPos.x, _orbitPos.z) + orbitFloorClearance;
      if (_orbitPos.y < terrainFloor) _orbitPos.y = terrainFloor;

      _camTargetPos.lerp(_orbitPos, this.camOrbitBlend);
      _camLookAt.lerp(_orbitPivot, this.camOrbitBlend);
      this.camRoll *= 1 - this.camOrbitBlend;
    }

    if (!isTitle) {
      const mpFloorMin = this.currentMode === 'mountain-pass' ? 1.2 : 0.72;
      const targetClearance = isHoodCam
        ? 0.65
        : this.camOrbitBlend > 0.01
          ? mpFloorMin
          : 1.45;
      const targetFloor = sampleCameraFloor(_camTargetPos.x, _camTargetPos.z) + targetClearance;
      if (_camTargetPos.y < targetFloor) _camTargetPos.y = targetFloor;
      // Also raise target slightly if a hill crest, canyon ridge, or water surface sits along the view arm
      if (this.camOrbitBlend < 0.25) {
        const midX = (px + _camTargetPos.x) * 0.5;
        const midZ = (pz + _camTargetPos.z) * 0.5;
        const midFloor = sampleCameraFloor(midX, midZ) + targetClearance;
        if (_camTargetPos.y < midFloor) _camTargetPos.y = midFloor;
      }
    }

    const baseDampX = isHoodCam ? 11.5 : 5.8;
    const dampX = THREE.MathUtils.lerp(baseDampX, 26, this.camOrbitBlend);
    const dampY = THREE.MathUtils.lerp(8.5, 24, this.camOrbitBlend);
    const dampZ = THREE.MathUtils.lerp(18, 28, this.camOrbitBlend);
    const dampLook = THREE.MathUtils.lerp(8.5, 26, this.camOrbitBlend);
    const dampPos = THREE.MathUtils.lerp(isFreeRoam ? 16 : dampX, 26, this.camOrbitBlend);

    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _camTargetPos.x, isFreeRoam ? dampPos : dampX, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _camTargetPos.y, dampY, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _camTargetPos.z, isFreeRoam ? dampPos : dampZ, dt);

    if (!isTitle) {
      if (this.currentMode === 'free-roam' && this.camPos.y < py + 16) {
        const col = resolveFreeRoamCollisions(this.camPos.x, this.camPos.z, px, pz, 0.9, this.camPos.y);
        if (col.hit) {
          this.camPos.x = col.x;
          this.camPos.z = col.z;
        }
      }
      const camGroundFloor =
        sampleCameraFloor(this.camPos.x, this.camPos.z) +
        (isHoodCam ? 0.65 : this.currentMode === 'mountain-pass' ? 1.2 : 0.72);
      if (this.camPos.y < camGroundFloor) this.camPos.y = camGroundFloor;
    }

    this.camLook.x = THREE.MathUtils.damp(this.camLook.x, _camLookAt.x, dampLook, dt);
    this.camLook.y = THREE.MathUtils.damp(this.camLook.y, _camLookAt.y, dampLook, dt);
    this.camLook.z = THREE.MathUtils.damp(this.camLook.z, _camLookAt.z, dampZ, dt);

    // Subtle impact / boost screen shake
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeIntensity > 0.005) {
      shakeX = (Math.random() - 0.5) * this.shakeIntensity;
      shakeY = (Math.random() - 0.5) * this.shakeIntensity * 0.8;
      this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 8, dt);
    } else if (this.isBoosting && !isTitle) {
      shakeX = (Math.random() - 0.5) * 0.09;
      shakeY = (Math.random() - 0.5) * 0.07;
    }

    const rawCamX = this.camPos.x + shakeX;
    let rawCamY = this.camPos.y + shakeY;
    const rawCamZ = this.camPos.z;
    if (!isTitle) {
      const hardFloor =
        sampleCameraFloor(rawCamX, rawCamZ) +
        (isHoodCam ? 0.65 : this.currentMode === 'mountain-pass' ? 1.2 : 0.45);
      if (rawCamY < hardFloor) rawCamY = hardFloor;
    }

    const barrelCamBank =
      this.barrelRollActive && this.barrelRollDir !== 0 && !isTitle
        ? -this.barrelRollDir * Math.sin(this.barrelRollProgress * Math.PI) * 0.11
        : 0;
    this.camera.position.set(rawCamX, rawCamY, rawCamZ);
    this.camera.lookAt(this.camLook);
    this.camera.rotation.z += this.camRoll + barrelCamBank;
    this.camera.fov = this.camFov;
    this.camera.updateProjectionMatrix();
  }

  private emitHud(): void {
    this.callbacks.onHudUpdate({
      phase: this.phase,
      distance: Math.floor(this.distance),
      bestDistance: Math.max(this.bestDistance, Math.floor(this.distance)),
      score: Math.floor(this.score),
      bestScore: Math.max(this.bestScore, Math.floor(this.score)),
      speedKmh:
        this.currentMode === 'mountain-pass'
          ? Math.min(this.settings.speedCap65 ? 65 : 95, Math.round(this.playerSpeed * 3.6))
          : Math.round(this.playerSpeed * 3.6),
      maxSpeedKmh:
        this.currentMode === 'mountain-pass'
          ? Math.min(95, Math.round(this.topSpeed * 3.6))
          : Math.round(this.topSpeed * 3.6),
      nitro: this.currentMode === 'mountain-pass' ? 0 : Math.round(this.nitro),
      unlimitedNitro: this.currentMode === 'mountain-pass' ? false : this.settings.unlimitedNitro,
      isBoosting: this.currentMode === 'mountain-pass' ? false : this.isBoosting,
      isHandbraking: this.keys.handbrake && !this.isAirborne,
      integrity: this.integrity,
      maxIntegrity: this.maxIntegrity,
      combo: this.combo,
      comboTimer: this.comboTimer,
      overtakes: this.overtakes,
      airTime: Number(this.totalAirTime.toFixed(1)),
      isAirborne: this.isAirborne,
      callout: this.currentCallout,
      elapsedTime: this.elapsedRunTime,
      cameraMode: this.settings.cameraMode,
      muted: this.settings.muted,
      webglError: this.webglError,
      gameMode: this.currentMode,
      autoSteer: Boolean(this.settings.autoSteer),
      playerWorldX: this.playerWorldX,
      playerWorldZ: this.playerZ,
      playerYaw: this.playerYaw,
    });
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private updateWaterWakes(): void {
    const wakes = waterUniforms.wakes.value;
    if (this.settings.removeWaterPuddles) {
      for (let i = 0; i < MAX_WATER_WAKES; i++) wakes[i].set(0, 0, 0, 0);
      return;
    }
    let slot = 0;

    if (this.currentMode === 'free-roam') {
      const depth = oasisPoolDepthAt(this.playerWorldX, this.playerZ);
      if (!this.isAirborne && depth > 0.03) {
        const speedAbs = Math.abs(this.playerSpeed);
        const strength =
          THREE.MathUtils.clamp(depth / 0.7, 0.25, 1.3) *
          THREE.MathUtils.clamp(speedAbs / 18, 0.25, 1.25);
        wakes[slot].set(this.playerWorldX, this.playerZ, speedAbs * 1.15 + 4, strength);
        slot++;
      }
      while (slot < MAX_WATER_WAKES) {
        wakes[slot].set(0, 0, 0, 0);
        slot++;
      }
      return;
    }

    if (this.currentMode === 'mountain-pass') {
      while (slot < MAX_WATER_WAKES) {
        wakes[slot].set(0, 0, 0, 0);
        slot++;
      }
      return;
    }

    const pWater = waterBasinAt(this.playerZ);
    if (!this.isAirborne && pWater.active && pWater.surfaceY - this.playerY > 0.02 && slot < MAX_WATER_WAKES) {
      const strength = THREE.MathUtils.clamp((pWater.surfaceY - this.playerY) / 0.24, 0.2, 1.0) *
        THREE.MathUtils.clamp(this.playerSpeed / 24, 0.35, 1.25);
      wakes[slot].set(this.playerWorldX, this.playerZ, this.playerSpeed, strength);
      slot++;
    }

    for (let i = 0; i < this.rivals.length && slot < MAX_WATER_WAKES; i++) {
      const rv = this.rivals[i];
      if (rv.isAirborne) continue;
      const rw = waterBasinAt(rv.z);
      if (rw.active && rw.surfaceY - rv.y > 0.02) {
        const wx = trackCenterX(rv.z) + rv.offsetX;
        const strength = THREE.MathUtils.clamp((rw.surfaceY - rv.y) / 0.24, 0.2, 1.0) *
          THREE.MathUtils.clamp(rv.speed / 24, 0.35, 1.2);
        wakes[slot].set(wx, rv.z, rv.speed, strength);
        slot++;
      }
    }

    while (slot < MAX_WATER_WAKES) {
      wakes[slot].set(0, 0, 0, 0);
      slot++;
    }
  }

  private renderWaterPlanarReflection(): void {
    const reflectionsRequested =
      Boolean(this.settings.betterReflections) || this.isHybridRtActive();
    if (
      this.isMobile60FpsActive() ||
      !reflectionsRequested ||
      this.settings.removeWaterPuddles ||
      !this.reflectionRT ||
      (this.currentRenderProfile.isMobile && !this.currentRenderProfile.fullVisualEffects)
    ) {
      waterUniforms.hasReflection.value = 0;
      return;
    }

    const planeY =
      this.currentMode === 'free-roam'
        ? (oasisPoolSignedDist(this.camera.position.x, this.camera.position.z) < 160
            ? OASIS_POOL.waterY
            : null)
        : this.currentMode === 'mountain-pass'
          ? MOUNTAIN_PASS_LAKE_Y
          : this.world.getNearestWaterSurfaceY(this.camera.position.z);
    if (planeY === null || this.camera.position.y <= planeY - 0.04) {
      waterUniforms.hasReflection.value = 0;
      return;
    }

    this.camera.updateMatrixWorld();
    const camPos = this.camera.position;
    _reflOrigin.set(camPos.x, planeY, camPos.z);

    _reflView.subVectors(_reflOrigin, camPos);
    _reflView.reflect(_reflNormal).negate().add(_reflOrigin);

    _reflRotMat.extractRotation(this.camera.matrixWorld);
    _reflForward.set(0, 0, -1).applyMatrix4(_reflRotMat).add(camPos);
    _reflTarget.subVectors(_reflOrigin, _reflForward);
    _reflTarget.reflect(_reflNormal).negate().add(_reflOrigin);

    _reflUp.set(0, 1, 0).applyMatrix4(_reflRotMat).reflect(_reflNormal);

    this.reflectionCamera.fov = this.camera.fov;
    this.reflectionCamera.aspect = this.camera.aspect;
    this.reflectionCamera.near = this.camera.near;
    this.reflectionCamera.far = this.camera.far;
    this.reflectionCamera.position.copy(_reflView);
    this.reflectionCamera.up.copy(_reflUp);
    this.reflectionCamera.lookAt(_reflTarget);
    this.reflectionCamera.updateMatrixWorld(true);
    this.reflectionCamera.projectionMatrix.copy(this.camera.projectionMatrix);
    this.reflectionCamera.projectionMatrix.elements[8] *= -1;
    this.reflectionCamera.projectionMatrix.elements[12] *= -1;

    // Oblique near-plane clipping (Lengyel) clips submerged riverbed geometry below planeY cleanly
    _reflPlane.setFromNormalAndCoplanarPoint(_reflNormal, _reflOrigin);
    _reflPlane.applyMatrix4(this.reflectionCamera.matrixWorldInverse);
    _reflClipPlane.set(_reflPlane.normal.x, _reflPlane.normal.y, _reflPlane.normal.z, _reflPlane.constant);
    const proj = this.reflectionCamera.projectionMatrix;
    _reflQ.x = (Math.sign(_reflClipPlane.x) + proj.elements[8]) / proj.elements[0];
    _reflQ.y = (Math.sign(_reflClipPlane.y) + proj.elements[9]) / proj.elements[5];
    _reflQ.z = -1.0;
    _reflQ.w = (1.0 + proj.elements[10]) / proj.elements[14];
    _reflClipPlane.multiplyScalar(2.0 / _reflClipPlane.dot(_reflQ));
    proj.elements[2] = _reflClipPlane.x;
    proj.elements[6] = _reflClipPlane.y;
    proj.elements[10] = _reflClipPlane.z + 1.0 - 0.002;
    proj.elements[14] = _reflClipPlane.w;

    waterUniforms.reflectionMatrix.value
      .copy(_reflBiasMat)
      .multiply(this.reflectionCamera.projectionMatrix)
      .multiply(this.reflectionCamera.matrixWorldInverse);
    waterUniforms.tReflection.value = this.reflectionRT.texture;
    waterUniforms.hasReflection.value = 1;
    waterUniforms.planeY.value = planeY;

    if (this.world.group.visible) this.world.setWaterVisible(false);
    if (this.freeRoamWorld?.group.visible) this.freeRoamWorld.setWaterVisible(false);
    if (this.mountainPassWorld?.group.visible) this.mountainPassWorld.setWaterVisible(false);
    this.skyMesh.position.copy(this.reflectionCamera.position);
    const prevTarget = this.renderer.getRenderTarget();
    const prevShadowAuto = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setRenderTarget(this.reflectionRT);
    this.renderer.state.buffers.depth.setMask(true);
    if (this.renderer.autoClear === false) this.renderer.clear();
    this.updateActiveWorldFrustumCulling(this.reflectionCamera);
    this.renderer.render(this.scene, this.reflectionCamera);
    this.renderer.shadowMap.autoUpdate = prevShadowAuto;
    this.renderer.setRenderTarget(prevTarget);
    this.skyMesh.position.copy(this.camera.position);
    if (this.world.group.visible) this.world.setWaterVisible(true);
    if (this.freeRoamWorld?.group.visible) this.freeRoamWorld.setWaterVisible(true);
    if (this.mountainPassWorld?.group.visible) this.mountainPassWorld.setWaterVisible(true);
  }

  private updateActiveWorldFrustumCulling(camera: THREE.Camera): void {
    if (this.world?.group.visible) {
      this.world.updateFrustumCulling(camera);
    }
    if (this.freeRoamWorld?.group.visible) {
      this.freeRoamWorld.updateFrustumCulling(camera);
    }
    if (this.mountainPassWorld?.group.visible) {
      this.mountainPassWorld.updateFrustumCulling(camera);
    }
    if (
      this.boulders.length === 0 &&
      this.ramps.length === 0 &&
      this.boostPads.length === 0 &&
      this.pickups.length === 0
    ) {
      return;
    }
    camera.updateMatrixWorld();
    this.entityProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.entityFrustum.setFromProjectionMatrix(this.entityProjScreen);
    const s = this.entityCullSphere;
    for (let i = 0; i < this.boulders.length; i++) {
      const b = this.boulders[i];
      if (!b.active) continue;
      s.set(b.group.position, b.radius * 1.8);
      b.group.visible = this.entityFrustum.intersectsSphere(s);
    }
    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      if (!r.active) continue;
      s.set(r.group.position, 6.2);
      r.group.visible = this.entityFrustum.intersectsSphere(s);
    }
    for (let i = 0; i < this.boostPads.length; i++) {
      const p = this.boostPads[i];
      if (!p.active) continue;
      s.set(p.mesh.position, 6.5);
      p.mesh.visible = this.entityFrustum.intersectsSphere(s);
    }
    for (let i = 0; i < this.pickups.length; i++) {
      const pk = this.pickups[i];
      if (!pk.active) continue;
      s.set(pk.group.position, 2.2);
      pk.group.visible = this.entityFrustum.intersectsSphere(s);
    }
  }

  private tick(): void {
    if (this.disposed) return;
    const t0 = performance.now();
    const now = t0;
    const rawDt = (now - this.lastFrameMs) / 1000;
    this.lastFrameMs = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    // Keep vehicle physics, steering, nitrous, audio, and HUD running unthrottled at full refresh rate
    this.stepSimulation(dt);

    // Strict constant-interval 24.00 FPS frame pacing (41.6667ms cadence) when Use Cinema Preset is ON
    if (this.settings.useCinemaPreset) {
      const pacing = stepCinemaPacer(
        this.cinemaPacer,
        now,
        CINEMA_FRAME_INTERVAL_MS,
        CINEMA_PACER_TOLERANCE_MS
      );
      if (!pacing.shouldRender) {
        this.scheduleNextFrame();
        return;
      }
    }

    const renderDt = this.settings.useCinemaPreset ? CINEMA_FRAME_INTERVAL_MS / 1000 : dt;

    if (this.settings.useCinemaPreset) {
      this.applyCinemaGrade();
    }

    this.renderer.info.reset();
    this.updateWaterWakes();
    this.renderWaterPlanarReflection();

    if (this.motionBlurPass) {
      let targetBlur = 0;
      if (this.settings.useCinemaPreset) {
        const preset = getCinemaPreset(this.settings.cinemaPreset);
        if (this.phase === 'playing') {
          const speedRatio = THREE.MathUtils.clamp(this.playerSpeed / 22, 0.25, 1.0);
          targetBlur = this.isBoosting ? preset.blurNitro : preset.blurNormal * speedRatio;
        } else {
          targetBlur = preset.blurNormal * 0.45;
        }
      } else if (this.settings.motionBlur && this.phase === 'playing') {
        const speedBlur = THREE.MathUtils.clamp((this.playerSpeed - 30) / 38, 0, 1);
        const boostBonus = this.isBoosting ? 0.55 : 0;
        targetBlur = THREE.MathUtils.clamp(speedBlur * 0.58 + boostBonus, 0, 1);
      }

      this.motionBlurStrength = THREE.MathUtils.damp(this.motionBlurStrength, targetBlur, 7.0, renderDt);
      const activeBlur = this.motionBlurStrength > 0.002;
      this.motionBlurPass.enabled = activeBlur;
      if (activeBlur) {
        this.motionBlurPass.uniforms.uIntensity.value = this.motionBlurStrength;
        const velX = THREE.MathUtils.clamp(-this.playerVelX / 22, -0.8, 0.8);
        const velY = THREE.MathUtils.clamp(-this.playerVelY / 28, -0.45, 0.45);
        this.motionBlurPass.uniforms.uVelocity.value.set(velX, velY);
      }
    }
    if (this.dofPass) {
      this.dofPass.uniforms.uAspect.value = this.camera.aspect || 1.777;
      this.dofPass.uniforms.uStrength.value = this.phase === 'title' ? this.cutsceneDofStrength : 0.0;
    }

    if (this.hybridRtPass) {
      const hybridActive = this.isHybridRtActive();
      this.hybridRtPass.enabled = hybridActive;
      if (hybridActive) {
        this.camera.updateMatrixWorld();
        const proj = computeSunScreenProjection(
          {
            lightWorldDir: CANYON_SUN_DIR,
            cameraPosition: this.camera.position,
            cameraMatrixWorldInverse: this.camera.matrixWorldInverse,
            cameraProjectionMatrix: this.camera.projectionMatrix,
            nightBlend: this.nightBlend,
            volcanicBlend: this.volcanicBlend,
            stormBlend: this.stormBlend,
          },
          this.sunProjResult
        );
        const u = this.hybridRtPass.uniforms;
        u.uNear.value = this.camera.near;
        u.uFar.value = this.camera.far;
        u.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad((this.camera.fov || 62) * 0.5));
        u.uAspect.value = this.camera.aspect || 1.777;
        u.uTime.value = this.simTime;
        u.uInvViewMatrix.value.copy(this.camera.matrixWorld);
        u.uLightUv.value.set(proj.uvX, proj.uvY);
        u.uLightVisibility.value = proj.visibility;
        u.uRayColor.value.set(proj.rayR, proj.rayG, proj.rayB);
        u.uVolumetricColor.value.set(proj.volumetricR, proj.volumetricG, proj.volumetricB);
        u.uSunViewDir.value.set(proj.sunViewX, proj.sunViewY, proj.sunViewZ);
        u.uHeadlightPos.value.copy(this.cHeadlightPos);
        u.uHeadlightDir.value.copy(this.cHeadlightDir);
        u.uHeadlightActive.value = this.nightBlend > 0.01 ? 1 : 0;
        u.uCockpit.value = this.phase !== 'title' && this.settings.cameraMode === 'cockpit' ? 1 : 0;
        u.uPuddlesEnabled.value = this.settings.removeWaterPuddles ? 0 : 1;
        u.uVolcanic.value = this.volcanicBlend;
        u.uNight.value = this.nightBlend;
        u.uStorm.value = this.stormBlend;
      }
    }

    this.updateActiveWorldFrustumCulling(this.camera);
    if (this.composer && !this.isMobile60FpsActive() && (!this.isSoftwareGl || this.isHybridRtActive())) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    const t1 = performance.now();
    const workMs = Math.max(0.1, t1 - t0);
    const drawCalls = this.renderer.info.render.calls;

    // Lightweight Dynamic Resolution Scaling (DRS) for '60 FPS Mobile':
    // Rolling 30-frame FPS average; dips < 52 FPS step pixel ratio down 0.1 (floor 0.75).
    if (this.isMobile60FpsActive() && !this.settings.useCinemaPreset && this.phase === 'playing') {
      this.drsFrameTimes[this.drsIndex] = Math.min(0.1, Math.max(0.001, rawDt));
      this.drsIndex = (this.drsIndex + 1) % 30;
      if (this.drsCount < 30) this.drsCount++;
      this.drsCooldown = Math.max(0, this.drsCooldown - dt);
      if (this.drsCount === 30 && this.drsCooldown <= 0) {
        let sum = 0;
        for (let i = 0; i < 30; i++) sum += this.drsFrameTimes[i];
        const avgFps = 30 / Math.max(0.001, sum);
        const drsMax = Math.min(
          MOBILE_60FPS_DRS_MAX,
          this.currentRenderProfile?.pixelRatio ?? MOBILE_60FPS_DRS_MAX
        );
        let nextScale = this.drsScale;
        if (avgFps < MOBILE_60FPS_DRS_DOWN_FPS && this.drsScale > MOBILE_60FPS_DRS_MIN + 0.001) {
          nextScale = Math.max(MOBILE_60FPS_DRS_MIN, Math.round((this.drsScale - MOBILE_60FPS_DRS_STEP) * 100) / 100);
          this.drsCooldown = 0.55;
        } else if (avgFps >= MOBILE_60FPS_DRS_UP_FPS && this.drsScale < drsMax - 0.001) {
          nextScale = Math.min(drsMax, Math.round((this.drsScale + MOBILE_60FPS_DRS_STEP) * 100) / 100);
          this.drsCooldown = 1.8;
        }
        if (nextScale !== this.drsScale) {
          this.drsScale = nextScale;
          this.renderer.setPixelRatio(this.drsScale);
          this.composer?.setPixelRatio(this.drsScale);
        }
      }
    }

    if (this.settings.showFps) {
      recordRenderedFrameMetrics(this.fpsTracker, workMs, drawCalls);
      const stats = stepFpsReportWindow(this.fpsTracker, t1, 250);
      if (stats) {
        this.callbacks.onFpsUpdate?.(stats);
      }
    } else if (this.fpsTracker.displayFrames !== 0 || this.fpsTracker.hasWorkSample) {
      resetFpsTrackerState(this.fpsTracker, t1);
    }

    this.scheduleNextFrame();
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('pointercancel', this.boundPointerUp);
    for (const id of this.resizeRetryTimers) window.clearTimeout(id);
    this.resizeRetryTimers = [];
    window.removeEventListener('resize', this.boundViewportResize);
    window.removeEventListener('orientationchange', this.boundViewportResize);
    window.visualViewport?.removeEventListener('resize', this.boundViewportResize);
    document.removeEventListener('fullscreenchange', this.boundViewportResize);
    document.removeEventListener('webkitfullscreenchange', this.boundViewportResize);
    document.removeEventListener('visibilitychange', this.boundVisibility);
    this.resizeObserver?.disconnect();
    this.audio.dispose();

    this.disposeSceneResources(false);
  }

  private disposeSceneResources(forceContextLoss: boolean): void {
    if (this.renderer) {
      this.renderer.domElement.removeEventListener('pointerdown', this.boundPointerDown);
      this.renderer.domElement.removeEventListener('wheel', this.boundWheel);
      this.renderer.domElement.removeEventListener('webglcontextlost', this.boundContextLost);
      this.renderer.domElement.removeEventListener('webglcontextrestored', this.boundContextRestored);
    }

    this.clearDynamicEntities();
    this.clearRemotePlayers();
    this.clearMountainPassAiBikers();
    this.playerRig?.dispose();
    for (const rv of this.rivals) rv.rig.dispose();
    this.rivals = [];
    this.disposeInstancedChildren(this.titleStageGroup);
    this.titleStageGroup = null;
    this.world?.dispose();
    this.freeRoamWorld?.dispose();
    this.mountainPassWorld?.dispose();
    AssetRegistry.dispose();
    this.textures?.dispose();
    if (this.studioEnvTexture) {
      this.studioEnvTexture.dispose();
      this.studioEnvTexture = null;
    }
    if (this.scene) {
      this.scene.environment = null;
    }

    this.sharedBoulderGeo?.dispose();
    this.sharedBoulderMat?.dispose();
    this.sharedShadowGeo?.dispose();
    this.sharedShadowMat?.dispose();
    this.sharedRampGeo?.dispose();
    this.sharedRampDeckGeo?.dispose();
    this.sharedRampSlatGeo?.dispose();
    this.sharedRampRailGeo?.dispose();
    this.sharedRampPoleGeo?.dispose();
    this.sharedRampFlagGeo?.dispose();
    this.sharedRampBaseGeo?.dispose();
    this.sharedRampMat?.dispose();
    this.sharedRampSideMat?.dispose();
    this.sharedRampSlatMat?.dispose();
    this.sharedRampRailMat?.dispose();
    this.sharedRampPoleMat?.dispose();
    this.sharedRampFlagMat?.dispose();
    this.sharedBoostGeo?.dispose();
    this.sharedBoostMat?.dispose();
    this.sharedSmokeGeo?.dispose();
    for (const d of this.dustPool) {
      d.mat.dispose();
    }
    this.dustPool = [];
    if (this.stormDustMotes) {
      this.stormDustMotes.dispose();
      this.stormDustMotes = null;
    }
    this.debrisPool = [];
    this.sparkPool = [];
    this.sharedNitroBodyGeo?.dispose();
    this.sharedNitroBodyMat?.dispose();
    this.sharedNitroRingGeo?.dispose();
    this.sharedNitroRingMat?.dispose();
    this.sharedHeartGeo?.dispose();
    this.sharedHeartMat?.dispose();
    this.sharedHeartRingGeo?.dispose();
    this.sharedHeartRingMat?.dispose();
    this.sharedDebrisGeo?.dispose();
    this.sharedDebrisMat?.dispose();
    this.sharedSparkGeo?.dispose();
    this.sharedSparkMat?.dispose();

    if (this.skyMesh) {
      this.skyMesh.geometry.dispose();
      (this.skyMesh.material as THREE.Material).dispose();
    }
    if (this.farGround) {
      this.farGround.geometry.dispose();
      const mat = this.farGround.material as THREE.MeshStandardMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
    if (this.horizonGroup) {
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      this.horizonGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (!disposedGeos.has(obj.geometry)) {
            disposedGeos.add(obj.geometry);
            obj.geometry.dispose();
          }
          const mat = obj.material as THREE.Material;
          if (!disposedMats.has(mat)) {
            disposedMats.add(mat);
            mat.dispose();
          }
        }
      });
    }
    if (this.sunGroup) {
      this.sunGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          (obj.material as THREE.Material).dispose();
        }
      });
    }

    if (this.headlightSpot) {
      this.headlightSpot.dispose();
      this.headlightSpot = null;
    }
    if (this.nitroLight) {
      this.nitroLight.dispose();
      this.nitroLight = null;
    }
    for (let i = 0; i < this.barrelLights.length; i++) {
      this.barrelLights[i].dispose();
    }
    this.barrelLights = [];
    this.headlightTarget = null;
    this.hemiLight = null;
    this.fallbackSunLight = null;

    if (this.csm) {
      this.csm.remove();
      this.csm.dispose();
      this.csm = null;
    }

    if (this.reflectionRT) {
      this.reflectionRT.dispose();
      this.reflectionRT = null;
    }
    waterUniforms.tReflection.value = null;
    waterUniforms.tSky.value = null;
    waterUniforms.hasReflection.value = 0;

    if (this.hybridRtPass) {
      this.hybridRtPass.dispose();
      this.hybridRtPass = null;
    }
    if (this.bloomPass) {
      this.bloomPass.dispose();
      this.bloomPass = null;
    }
    if (this.motionBlurPass) {
      this.motionBlurPass.dispose();
      this.motionBlurPass = null;
    }
    if (this.dofPass) {
      this.dofPass.dispose();
      this.dofPass = null;
    }
    if (this.acesPass) {
      this.acesPass.dispose();
      this.acesPass = null;
    }
    if (this.cinemaPass) {
      this.cinemaPass.dispose();
      this.cinemaPass = null;
    }
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }

    if (this.renderer) {
      this.renderer.dispose();
      if (forceContextLoss) {
        try {
          this.renderer.forceContextLoss();
        } catch {
          // ignore if browser already released the context
        }
      }
    }
  }
}
