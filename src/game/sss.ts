import * as THREE from 'three';
import type { CSM } from 'three/addons/csm/CSM.js';

/**
 * Single source of truth for the elevated wasteland sun positioned behind the far
 * canyon ridges (-Z horizon). Higher Y increases direct sun contrast on the canyon
 * floor and casts bold, unmistakable dark shadows diagonally across the highway.
 */
export const CANYON_SUN_OFFSET = new THREE.Vector3(14, 58, -84);
export const CANYON_SUN_DIR = CANYON_SUN_OFFSET.clone().normalize();

/**
 * Shared live uniforms read by all volumetric dust fog & Fresnel rim shaders (O(1) per frame).
 */
export const atmosphereUniforms = {
  time: { value: 0 },
  groundY: { value: 0 },
  fogColor: { value: new THREE.Color('#c7753e') },
  sunFogColor: { value: new THREE.Color('#ffc16e').multiplyScalar(1.38) },
  storm: { value: 0 },
  volcanic: { value: 0 },
  night: { value: 0 },
  freeRoam: { value: 0 },
  mountainPass: { value: 0 },
  snowBlend: { value: 0 },
  inTunnel: { value: 0 },
  headlightPos: { value: new THREE.Vector3() },
  headlightDir: { value: new THREE.Vector3(0, -0.11, -1) },
  playerPos: { value: new THREE.Vector3() },
};

export const MAX_WATER_WAKES = 4;

export const waterUniforms = {
  tReflection: { value: null as THREE.Texture | null },
  tSky: { value: null as THREE.Texture | null },
  reflectionMatrix: { value: new THREE.Matrix4() },
  hasReflection: { value: 0 },
  causticsEnabled: { value: 1 },
  planeY: { value: 0 },
  // vec4(worldX, worldZ, speedFactor, activeStrength)
  wakes: {
    value: [
      new THREE.Vector4(0, 0, 0, 0),
      new THREE.Vector4(0, 0, 0, 0),
      new THREE.Vector4(0, 0, 0, 0),
      new THREE.Vector4(0, 0, 0, 0),
    ],
  },
};

export interface SubsurfaceScatteringOptions {
  /** Tint of light transmitted or scattered inside the material */
  color: THREE.ColorRepresentation;
  /** Overall additive scatter strength */
  intensity?: number;
  /** Distortion of the backlit vector along the surface normal (0..1) */
  distortion?: number;
  /** Tightness exponent of the backlit transmission lobe */
  power?: number;
  /** Multiplier for the backlit transmission lobe */
  scale?: number;
  /** Grazing-edge warm wrap rim glow strength */
  rim?: number;
  /** Extra double-sided cloth thinness factor (makes backlit flags glow richly) */
  thin?: boolean;
  /** How strongly real-time shadows suppress SSS (1 = completely hidden in shadow, 0 = always active) */
  shadowMask?: number;
}

export interface FresnelRimOptions {
  /** Rim light tint (defaults to warm sunlit canyon amber-gold) */
  color?: THREE.ColorRepresentation;
  /** Rim highlight intensity */
  intensity?: number;
  /** Fresnel falloff exponent (higher = tighter edge highlight) */
  power?: number;
  /** When true, only steep cliff walls (not flat ground shadow surfaces) receive rim light */
  cliffOnly?: boolean;
}

export interface SssUniformHandle {
  color: { value: THREE.Color };
  intensity: { value: number };
}

interface StoredSssConfig {
  colorUniform: { value: THREE.Color };
  intensityUniform: { value: number };
  distortion: number;
  power: number;
  scale: number;
  rim: number;
  thinFlag: number;
  shadowMask: number;
}

interface StoredRimConfig {
  color: THREE.Color;
  intensity: number;
  power: number;
  cliffOnly: number;
}

export interface MicroDetailPbrOptions {
  normalStrength?: number;
  scaleA?: number;
  scaleB?: number;
  grainStrength?: number;
  windSwayStrength?: number;
}

export interface MountainSplatOptions {
  grassMap?: THREE.Texture;
  grassNormalMap?: THREE.Texture;
  grassRoughnessMap?: THREE.Texture;
  rockMap?: THREE.Texture;
  rockNormalMap?: THREE.Texture;
  rockRoughnessMap?: THREE.Texture;
}

export type SnowCoverMode = 'foliage' | 'road' | 'curb';

const sssConfigs = new WeakMap<THREE.Material, StoredSssConfig>();
const rimConfigs = new WeakMap<THREE.Material, StoredRimConfig>();
const microDetailConfigs = new WeakMap<THREE.Material, Required<MicroDetailPbrOptions>>();
const waterSurfaceMats = new WeakSet<THREE.Material>();
const bedCausticsMats = new WeakSet<THREE.Material>();
const mountainSplatConfigs = new WeakMap<THREE.Material, MountainSplatOptions>();
const snowCoverConfigs = new WeakMap<THREE.Material, SnowCoverMode>();

/**
 * Registers animated planar reflection, breeze/wake ripples, and surface caustic shimmer on water materials.
 */
export function applyWaterSurface<T extends THREE.MeshStandardMaterial>(material: T): T {
  waterSurfaceMats.add(material);
  return material;
}

/**
 * Registers seamless multi-layer mountain PBR splat mapping (2048x2048 alpine meadow grass,
 * tri-planar dark weathered granite/slate cliff rock, gravel shoulder, and wet coastal shoreline) in world space.
 */
export function applyMountainSplat<T extends THREE.MeshStandardMaterial>(
  material: T,
  options: MountainSplatOptions = {}
): T {
  mountainSplatConfigs.set(material, options);
  return material;
}

/**
 * Registers smooth snow accumulation (controlled by atmosphereUniforms.snowBlend)
 * for Mountain Pass Alpine Blizzard / Snowstorm mode.
 */
export function applySnowCover<T extends THREE.MeshStandardMaterial>(
  material: T,
  mode: SnowCoverMode
): T {
  snowCoverConfigs.set(material, mode);
  return material;
}

/**
 * Registers projected Voronoi water caustics + wet sand darkening on submerged terrain materials (requires `aWaterMask` vertex attribute).
 */
export function applyBedCaustics<T extends THREE.MeshStandardMaterial>(material: T): T {
  bedCausticsMats.add(material);
  return material;
}

/**
 * Registers world-space multi-scale micro-detail normal perturbation + high-frequency grain breakup
 * (and optional gentle height-weighted foliage wind sway) inside the unified atmosphere shader hook.
 */
export function applyMicroDetailPbr<T extends THREE.MeshStandardMaterial>(
  material: T,
  options: MicroDetailPbrOptions = {}
): T {
  microDetailConfigs.set(material, {
    normalStrength: options.normalStrength ?? 0.34,
    scaleA: options.scaleA ?? 0.24,
    scaleB: options.scaleB ?? 1.15,
    grainStrength: options.grainStrength ?? 0.085,
    windSwayStrength: options.windSwayStrength ?? 0.0,
  });
  return material;
}

/**
 * Registers shadow-aware Subsurface Scattering configuration on a material.
 * Activated cleanly alongside Fresnel Rim + Volumetric Dust Fog + CSM in registerAtmosphereAndShadows().
 */
export function applySubsurfaceScattering<T extends THREE.MeshStandardMaterial>(
  material: T,
  options: SubsurfaceScatteringOptions
): SssUniformHandle {
  const colorUniform = { value: new THREE.Color(options.color) };
  const intensityUniform = { value: options.intensity ?? 0.45 };

  sssConfigs.set(material, {
    colorUniform,
    intensityUniform,
    distortion: options.distortion ?? 0.35,
    power: options.power ?? 3.8,
    scale: options.scale ?? 1.25,
    rim: options.rim ?? 0.4,
    thinFlag: options.thin ? 1.0 : 0.0,
    shadowMask: options.shadowMask ?? (options.thin ? 0.28 : 0.9),
  });

  return { color: colorUniform, intensity: intensityUniform };
}

/**
 * Registers grazing-angle Fresnel rim lighting configuration on a material.
 */
export function applyFresnelRim<T extends THREE.MeshStandardMaterial>(
  material: T,
  options: FresnelRimOptions = {}
): T {
  rimConfigs.set(material, {
    color: new THREE.Color(options.color ?? '#ffd28a'),
    intensity: options.intensity ?? 0.68,
    power: options.power ?? 3.1,
    cliffOnly: options.cliffOnly ? 1.0 : 0.0,
  });
  return material;
}

export const STORM_SKY_GLSL = `
vec3 evalStormSky(
  vec3 rawDir,
  float t,
  vec3 sunDir,
  vec3 fogColor,
  vec3 sunFogColor,
  float volcanic
) {
  vec3 dir = normalize( rawDir );

  // Rich Mexico-style amber-ochre sky backdrop blending into dark volcanic ash-blood sky
  float elev = clamp( dir.y, 0.0, 1.0 );
  vec3 skyZenith = mix( vec3( 0.145, 0.028, 0.006 ), vec3( 0.028, 0.008, 0.008 ), volcanic );
  vec3 skyMid    = mix( vec3( 0.56,  0.165, 0.036 ), vec3( 0.24,  0.042, 0.016 ), volcanic );
  vec3 skyBase   = mix( skyMid, skyZenith, pow( smoothstep( 0.02, 0.72, elev ), 0.78 ) );

  // Wind-sheared multi-octave procedural storm / volcanic ash clouds (seamless in 3D dir)
  float invElev = 1.0 / max( 0.13, abs( dir.y ) + 0.13 );
  vec2 p = dir.xz * invElev * 2.1 + vec2( t * 0.055, t * 0.016 );

  vec2 warp = vec2(
    sin( p.x * 0.85 + p.y * 0.55 + t * 0.08 ),
    cos( p.y * 0.9 - p.x * 0.65 - t * 0.06 )
  ) * 0.65;
  p += warp;

  float cVal = 0.0;
  float cAmp = 0.52;
  vec2 q = p;
  for ( int i = 0; i < 5; i++ ) {
    float n = sin( q.x + sin( q.y * 1.15 ) ) * cos( q.y - cos( q.x * 0.92 ) );
    cVal += ( n * 0.5 + 0.5 ) * cAmp;
    q = mat2( 1.62, 1.18, -1.18, 1.62 ) * q + vec2( 2.37, -1.81 );
    cAmp *= 0.5;
  }

  float cloudBank = smoothstep( 0.24, 0.82, cVal );
  float cloudRidge = smoothstep( 0.52, 0.88, cVal );

  vec3 cloudDark  = mix( vec3( 0.095, 0.020, 0.005 ), vec3( 0.022, 0.006, 0.006 ), volcanic );
  vec3 cloudBody  = mix( vec3( 0.48,  0.145, 0.032 ), vec3( 0.16,  0.032, 0.015 ), volcanic );
  vec3 cloudLight = mix( vec3( 0.96,  0.46,  0.13 ),  vec3( 0.72,  0.145, 0.035 ), volcanic );

  vec3 cloudCol = mix( cloudDark, cloudBody, cloudBank );
  cloudCol = mix( cloudCol, cloudLight, cloudRidge * 0.78 );

  float sunDot = clamp( dot( dir, normalize( sunDir ) ), 0.0, 1.0 );
  float mie = pow( sunDot, 4.5 ) * 0.58 + pow( sunDot, 14.0 ) * 0.36;
  vec3 horizonDust = mix( fogColor, sunFogColor, clamp( mie, 0.0, 1.0 ) );

  vec3 skyWithClouds = mix( skyBase, cloudCol, 0.88 );
  skyWithClouds += sunFogColor * ( pow( sunDot, 5.0 ) * 0.18 );

  // Swirling wind-whipped sand/ash-haze veil rising from horizon smoothly into storm clouds
  float az = atan( dir.z, dir.x );
  float sandWisp = 0.5 + 0.5 * sin( az * 6.0 + t * 1.45 + dir.y * 16.0 );
  float dustVeil = smoothstep( 0.24, -0.02, dir.y + ( sandWisp - 0.5 ) * 0.035 );
  return mix( skyWithClouds, horizonDust, clamp( dustVeil, 0.0, 1.0 ) );
}
`;

const VOLUMETRIC_FOG_GLSL = `
  // Volumetric height-stratified & Mie sun-inscattered canyon dust fog
  vec3 volRay = vAtmosWorldPos - cameraPosition;
  float volDist = length( volRay );
  vec3 volDir = volRay / max( volDist, 0.0001 );
  float relY = vAtmosWorldPos.y - uVolGroundY;
  float camRelY = max( 0.0, cameraPosition.y - uVolGroundY );

  // Flowing dust bank turbulence wrapping canyon cliff skirts (intensifies & whips fast during Sandstorm)
  float stormWind = mix( 1.0, 5.2, uVolStorm );
  float swirlA = sin( vAtmosWorldPos.x * 0.045 + uVolTime * 0.38 * stormWind + vAtmosWorldPos.z * 0.024 );
  float swirlB = cos( vAtmosWorldPos.z * 0.031 - uVolTime * 0.26 * stormWind + vAtmosWorldPos.y * 0.14 );
  float swirlStorm = sin( ( vAtmosWorldPos.x - uVolTime * 18.0 ) * 0.14 + vAtmosWorldPos.z * 0.09 );
  float dustBillow = 0.84 + 0.28 * ( swirlA * 0.6 + swirlB * 0.4 ) + uVolStorm * 0.24 * swirlStorm;

  // Dense low-altitude dust stratum buries lower cliff walls while peaks emerge above
  float avgH = max( 0.0, 0.5 * ( max( 0.0, relY ) + camRelY ) );
  float heightScale = mix( 0.092, 0.042, uVolStorm );
  float heightDensity = exp( -avgH * heightScale ) * dustBillow;
  float cliffBaseWrap = exp( -max( 0.0, relY ) * mix( 0.135, 0.062, uVolStorm ) ) * smoothstep( mix( 20.0, 4.5, uVolStorm ), mix( 96.0, 24.0, uVolStorm ), volDist );

  // Normal mode stays exact (16m clear); Sandstorm ramps 5.5x dense sandy fog right from ~6m ahead of car nose
  float playerDist = length( vAtmosWorldPos - uVolPlayerPos );
  float nearClearNormal = max( 0.0, volDist - 16.0 );
  float stormClearDist = mix( 3.6, 1.35, uVolVolcanic );
  float nearClearStorm = max( 0.0, min( volDist, playerDist ) - stormClearDist );
  float distFactor = mix( nearClearNormal, nearClearStorm, uVolStorm );

  float densityBoost = mix( 1.0, 5.5, uVolStorm );
  float stormDistanceFill = distFactor * 0.044 * uVolStorm;
  float opticalDepth = distFactor * ( 0.0036 + 0.0128 * heightDensity ) * densityBoost + stormDistanceFill + cliffBaseWrap * mix( 0.72, 1.38, uVolStorm );
  float frOptDepth = max( 0.0, volDist - 120.0 ) * mix( 0.00055, 0.00145, uVolVolcanic );
  float frClearMask = uVolFreeRoam * ( 1.0 - uVolStorm );
  float volFog = clamp( 1.0 - exp( -mix( opticalDepth, frOptDepth, frClearMask ) ), 0.0, mix( mix( 0.95, 1.0, uVolStorm ), 0.78, frClearMask ) );
  // Softly haze the player vehicle inside volcanic sandstorm so it matches desert sandstorm concealment
  float volcStormVeil = uVolStorm * uVolVolcanic * smoothstep( 1.8, 7.2, volDist ) * 0.34;
  volFog = clamp( max( volFog, volcStormVeil ), 0.0, 1.0 );

  // Mountain Pass: crisp nearby alpine clarity fading seamlessly into mountain mist before +1400m/-600m horizon,
  // or into glacial-blue swirling Alpine Blizzard snowstorm (#b8d8f8 day / #16263d night) when storm is active
  float mpClearFog = clamp(
    smoothstep( 440.0, 1340.0, volDist ) * 0.98 +
    ( 1.0 - exp( -max( 0.0, volDist - 240.0 ) * 0.00095 ) ) * 0.42,
    0.0,
    0.99
  );
  float mpBlizzardSwirl = sin( ( vAtmosWorldPos.x - uVolTime * 22.0 ) * 0.095 + vAtmosWorldPos.z * 0.065 + vAtmosWorldPos.y * 0.08 );
  float mpBlizzardGust = 0.78 + 0.38 * ( swirlA * 0.45 + swirlStorm * 0.35 + mpBlizzardSwirl * 0.20 );
  float mpBlizzardDist = max( 0.0, volDist - mix( 6.5, 4.5, uVolNight ) );
  float mpBlizzardFog = clamp(
    ( 1.0 - exp( -mpBlizzardDist * ( mix( 0.0175, 0.023, uVolNight ) + 0.0105 * mpBlizzardGust ) * uVolStorm ) ) * 0.96,
    0.0,
    0.96
  );
  // Shelter the inside of Mountain Pass tunnels from blowing blizzard fog while keeping exterior portal view stormy
  float mpFragTun = uVolMountainPass * mpTunnelMask( vAtmosWorldPos.z );
  mpBlizzardFog *= ( 1.0 - mpFragTun * uInTunnel * 0.94 );
  float mpFog = max( mpClearFog, mpBlizzardFog * uVolStorm );
  volFog = mix( volFog, mpFog, uVolMountainPass );

  float sunDot = clamp( dot( volDir, normalize( uSssSunDir ) ), 0.0, 1.0 );
  float miePhase = pow( sunDot, 4.5 ) * 0.75 + pow( sunDot, 14.0 ) * 0.55;
  vec3 volDustCol = mix( uVolFogColor, uVolSunFogColor, clamp( miePhase, 0.0, 1.0 ) );
  vec3 mpClearCol = mix( uVolFogColor, uVolSunFogColor, clamp( miePhase * 0.35, 0.0, 0.35 ) );
  vec3 mpBlizzDay = mix( vec3( 0.722, 0.847, 0.973 ), vec3( 0.845, 0.925, 0.995 ), clamp( mpBlizzardGust * 0.62, 0.0, 1.0 ) );
  vec3 mpBlizzNight = mix( vec3( 0.055, 0.098, 0.168 ), vec3( 0.118, 0.192, 0.302 ), clamp( mpBlizzardGust * 0.55, 0.0, 1.0 ) );
  vec3 mpBlizzardCol = mix( mpBlizzDay, mpBlizzNight, uVolNight );
  vec3 mpFogTarget = mix( mpClearCol, mpBlizzardCol, uVolStorm );
  // Subtle glacial volumetric headlight cone glow in Night Blizzard fog
  float mpNightBeamMask = uVolMountainPass * uVolNight * uSnowBlend;
  if ( mpNightBeamMask > 0.005 ) {
    vec3 mpToFrag = vAtmosWorldPos - uHeadlightPos;
    float mpHeadDist = length( mpToFrag );
    vec3 mpHeadDir = normalize( uHeadlightDir );
    float mpHeadCos = dot( mpToFrag / max( mpHeadDist, 0.001 ), mpHeadDir );
    float mpCone = smoothstep( 0.82, 0.965, mpHeadCos );
    float mpRange = ( 1.0 - smoothstep( 16.0, 78.0, mpHeadDist ) ) * smoothstep( 0.8, 4.5, mpHeadDist );
    mpFogTarget += vec3( 0.36, 0.48, 0.62 ) * ( mpCone * mpRange * mpNightBeamMask * 0.85 );
  }
  volDustCol = mix( volDustCol, mpFogTarget, uVolMountainPass );
  // Volcanic night volumetric magma light spill glowing upward into low canyon haze
  float volcNightFactor = uVolVolcanic * uVolNight * ( 1.0 - uVolMountainPass );
  if ( volcNightFactor > 0.001 ) {
    float magmaSpillH = exp( -max( 0.0, relY ) * 0.115 );
    vec3 magmaSpillCol = mix( vec3( 0.42, 0.10, 0.025 ), vec3( 1.05, 0.34, 0.06 ), magmaSpillH );
    volDustCol = mix( volDustCol, magmaSpillCol, volcNightFactor * ( 0.35 + 0.52 * magmaSpillH ) );
    volFog = max( volFog, volcNightFactor * magmaSpillH * smoothstep( 12.0, 62.0, volDist ) * 0.42 );
  }
  if ( uVolStorm > 0.001 && uVolMountainPass < 0.5 ) {
    vec3 stormSkyMatch = evalStormSky( volDir, uVolTime, uSssSunDir, uVolFogColor, uVolSunFogColor, uVolVolcanic );
    if ( uVolNight > 0.001 ) {
      float cloudLuma = clamp( dot( stormSkyMatch, vec3( 0.299, 0.587, 0.114 ) ) * 1.45, 0.0, 1.0 );
      vec3 nightCloudDark = mix( vec3( 0.012, 0.018, 0.036 ), vec3( 0.026, 0.009, 0.007 ), uVolVolcanic );
      vec3 nightCloudLit = mix( vec3( 0.044, 0.062, 0.105 ), vec3( 0.30, 0.092, 0.022 ), uVolVolcanic );
      stormSkyMatch = mix( stormSkyMatch, mix( nightCloudDark, nightCloudLit, cloudLuma ), uVolNight );
    }
    float skyMatchT = uVolStorm * smoothstep( 16.0, 44.0, distFactor );
    volDustCol = mix( volDustCol, stormSkyMatch, skyMatchT );
  }
`;

const WATER_CAUSTICS_GLSL = `
float causticVoronoiCell( vec2 p, float t ) {
  vec2 n = floor( p );
  vec2 f = fract( p );
  float md1 = 8.0;
  float md2 = 8.0;
  for ( int j = -1; j <= 1; j++ ) {
    for ( int i = -1; i <= 1; i++ ) {
      vec2 g = vec2( float( i ), float( j ) );
      vec2 h = fract( sin( vec2(
        dot( n + g, vec2( 127.1, 311.7 ) ),
        dot( n + g, vec2( 269.5, 183.3 ) )
      ) ) * 43758.5453 );
      vec2 o = 0.5 + 0.42 * sin( t * 1.65 + 6.2831 * h );
      vec2 r = g + o - f;
      float d = dot( r, r );
      if ( d < md1 ) {
        md2 = md1;
        md1 = d;
      } else if ( d < md2 ) {
        md2 = d;
      }
    }
  }
  float edge = sqrt( max( 0.0, md2 ) ) - sqrt( max( 0.0, md1 ) );
  return pow( clamp( 1.0 - edge * 2.15, 0.0, 1.0 ), 3.2 );
}

float evalWaterCaustics( vec2 wp, float t ) {
  float warp = sin( wp.x * 0.55 + t * 0.9 ) * 0.16 + cos( wp.y * 0.48 - t * 0.8 ) * 0.16;
  vec2 p1 = wp * 0.46 + vec2( t * 0.14 + warp, -t * 0.10 );
  vec2 p2 = wp * 1.45 - vec2( t * 0.24, t * 0.29 - warp );
  float c1 = causticVoronoiCell( p1, t );
  float wave = pow( clamp( 0.5 + 0.5 * sin( p2.x + sin( p2.y + t * 1.35 ) ) * cos( p2.y - cos( p2.x - t * 1.15 ) ), 0.0, 1.0 ), 2.2 );
  return clamp( c1 * 0.82 + wave * 0.34, 0.0, 1.3 );
}
`;

const WATER_RIPPLES_GLSL = `
vec3 evalWaterRipples( vec2 wp, float t, vec4 wakes[4] ) {
  float w = sin( wp.x * 0.35 + wp.y * 0.28 + t * 0.7 ) * 0.45;
  vec2 grad = vec2( 0.0 );
  float foam = 0.0;

  // 4 overlapping breeze & capillary wave trains with analytical derivatives
  float p1 = dot( wp, vec2( 0.82, 0.57 ) ) * 2.1 + t * 2.4 + w;
  float c1 = cos( p1 );
  grad += vec2( 0.82, 0.57 ) * ( c1 * 0.16 );

  float p2 = dot( wp, vec2( -0.64, 0.77 ) ) * 3.1 - t * 2.9 - w * 0.8;
  float c2 = cos( p2 );
  grad += vec2( -0.64, 0.77 ) * ( c2 * 0.14 );

  float p3 = dot( wp, vec2( 0.31, -0.95 ) ) * 5.4 + t * 3.7;
  float c3 = cos( p3 );
  grad += vec2( 0.31, -0.95 ) * ( c3 * 0.11 );

  float p4 = dot( wp, vec2( -0.91, -0.41 ) ) * 8.2 - t * 4.6;
  float c4 = cos( p4 );
  grad += vec2( -0.91, -0.41 ) * ( c4 * 0.08 );

  // Dynamic concentric tire rings & Kelvin V-wakes trailing vehicles in water
  for ( int i = 0; i < 4; i++ ) {
    float strength = wakes[i].w;
    if ( strength < 0.01 ) continue;
    vec2 d = wp - wakes[i].xy;
    float back = max( 0.0, d.y + 1.2 );
    float forwardFade = smoothstep( -3.6, -0.6, d.y ) * exp( -back * 0.075 );

    // Left & right wheel-track concentric ring ripples
    vec2 dL = d - vec2( -1.18, 0.4 );
    vec2 dR = d - vec2( 1.18, 0.4 );
    float rL = length( dL ) + 0.001;
    float rR = length( dR ) + 0.001;
    float envL = exp( -rL * 0.24 ) * strength;
    float envR = exp( -rR * 0.24 ) * strength;
    float phL = rL * 4.6 - t * 13.5;
    float phR = rR * 4.6 - t * 13.5;
    grad += ( dL / rL ) * ( cos( phL ) * envL * 0.48 );
    grad += ( dR / rR ) * ( cos( phR ) * envR * 0.48 );
    foam += ( smoothstep( 0.45, 0.98, sin( phL ) ) * envL + smoothstep( 0.45, 0.98, sin( phR ) ) * envR ) * 0.35;

    // Spreading V-wake crests behind moving chassis
    float wakeLine = abs( abs( d.x ) - ( 1.05 + back * 0.36 ) );
    float vCrest = exp( -( wakeLine * wakeLine ) * 1.45 ) * forwardFade * strength;
    float sgnX = d.x >= 0.0 ? 1.0 : -1.0;
    grad.x += sgnX * vCrest * sin( back * 2.2 - t * 10.0 ) * 0.52;
    grad.y += vCrest * cos( back * 2.2 - t * 10.0 ) * 0.36;
    foam += vCrest * 0.65;
  }

  return vec3( grad, clamp( foam, 0.0, 1.0 ) );
}
`;

/**
 * Attaches CSM shadows (when enabled), Subsurface Scattering, Fresnel Rim Light,
 * and height-stratified Volumetric Canyon Dust Fog uniformly across every material in `root`.
 */
export function registerAtmosphereAndShadows(
  root: THREE.Object3D,
  csm: CSM | null,
  extraMaterials: THREE.Material[] = []
): void {
  const seen = new Set<THREE.Material>();

  const attachMaterial = (mat: THREE.Material) => {
    if (seen.has(mat)) return;
    seen.add(mat);
    if (mat.userData?.skipVolumetricFog) return;

    if (mat instanceof THREE.MeshBasicMaterial) {
      mat.fog = false;
      const isAdditive = mat.blending === THREE.AdditiveBlending;
      const isTransparent = mat.transparent;
      const basicTag = `basic_${isAdditive ? 'add' : isTransparent ? 'alpha' : 'solid'}_volfog2`;

      mat.customProgramCacheKey = () => basicTag;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uSssSunDir = { value: CANYON_SUN_DIR };
        shader.uniforms.uVolTime = atmosphereUniforms.time;
        shader.uniforms.uVolGroundY = atmosphereUniforms.groundY;
        shader.uniforms.uVolFogColor = atmosphereUniforms.fogColor;
        shader.uniforms.uVolSunFogColor = atmosphereUniforms.sunFogColor;
        shader.uniforms.uVolStorm = atmosphereUniforms.storm;
        shader.uniforms.uVolVolcanic = atmosphereUniforms.volcanic;
        shader.uniforms.uVolNight = atmosphereUniforms.night;
        shader.uniforms.uVolFreeRoam = atmosphereUniforms.freeRoam;
        shader.uniforms.uVolMountainPass = atmosphereUniforms.mountainPass;
        shader.uniforms.uSnowBlend = atmosphereUniforms.snowBlend;
        shader.uniforms.uInTunnel = atmosphereUniforms.inTunnel;
        shader.uniforms.uHeadlightPos = atmosphereUniforms.headlightPos;
        shader.uniforms.uHeadlightDir = atmosphereUniforms.headlightDir;
        shader.uniforms.uVolPlayerPos = atmosphereUniforms.playerPos;

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
varying vec3 vAtmosWorldPos;`
          )
          .replace(
            '#include <worldpos_vertex>',
            `#include <worldpos_vertex>
vec4 atmosWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  atmosWp = instanceMatrix * atmosWp;
#endif
atmosWp = modelMatrix * atmosWp;
vAtmosWorldPos = atmosWp.xyz;`
          );

        const basicFogAction = isAdditive
          ? `outgoingLight *= ( 1.0 - volFog );`
          : isTransparent
            ? `outgoingLight = mix( outgoingLight, volDustCol, volFog );
  diffuseColor.a *= ( 1.0 - smoothstep( 0.12, 0.88, volFog ) );`
            : `outgoingLight = mix( outgoingLight, volDustCol, volFog );`;

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
uniform vec3 uSssSunDir;
uniform float uVolTime;
uniform float uVolGroundY;
uniform vec3 uVolFogColor;
uniform vec3 uVolSunFogColor;
uniform float uVolStorm;
uniform float uVolVolcanic;
uniform float uVolNight;
uniform float uVolFreeRoam;
uniform float uVolMountainPass;
uniform float uSnowBlend;
uniform float uInTunnel;
uniform vec3 uHeadlightPos;
uniform vec3 uHeadlightDir;
uniform vec3 uVolPlayerPos;
varying vec3 vAtmosWorldPos;
${STORM_SKY_GLSL}
float mpTunnelMask( float wz ) {
  if ( wz > -876.0 ) return 0.0;
  float offset = -880.0 - wz;
  float cycleIdx = max( 0.0, floor( ( offset + 40.0 ) / 2240.0 ) );
  float zStart = -880.0 - cycleIdx * 2240.0;
  float zEnd = zStart - 500.0;
  float dStart = zStart - wz;
  float dEnd = wz - zEnd;
  return clamp( smoothstep( -1.5, 11.0, dStart ) * smoothstep( -1.5, 11.0, dEnd ), 0.0, 1.0 );
}`
          )
          .replace(
            '#include <opaque_fragment>',
            `{
${VOLUMETRIC_FOG_GLSL}
  ${basicFogAction}
}
#include <opaque_fragment>`
          );
      };
      mat.needsUpdate = true;
      return;
    }

    if (!(mat instanceof THREE.MeshStandardMaterial)) return;

    // Volumetric height-stratified fog is handled in linear HDR inside our shader hook
    mat.fog = false;

    let csmCompile: ((shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) => void) | null = null;
    if (csm) {
      csm.setupMaterial(mat);
      csmCompile = mat.onBeforeCompile;
    }

    const sss = sssConfigs.get(mat);
    const rim = rimConfigs.get(mat);
    const micro = microDetailConfigs.get(mat);
    const isWater = waterSurfaceMats.has(mat);
    const hasBedCaustics = bedCausticsMats.has(mat);
    const mountainSplat = mountainSplatConfigs.get(mat);
    const isMountainSplat = Boolean(mountainSplat);
    const hasMpRockTex = Boolean(mountainSplat?.rockMap);
    const snowMode = snowCoverConfigs.get(mat);
    const tag = `${csm ? 'csm' : 'std'}_${sss ? (sss.thinFlag > 0.5 ? 'ssst' : 'sss') : 'nosss'}_${rim ? 'rim' : 'norim'}_${micro ? `md${micro.windSwayStrength > 0 ? 'w' : ''}` : 'nomd'}_${isWater ? 'water' : hasBedCaustics ? 'caustics' : isMountainSplat ? (hasMpRockTex ? 'mpsplat2k' : 'mpsplat') : 'stdsurf'}_${snowMode ?? 'nosnow'}_volfog7`;

    mat.customProgramCacheKey = () => tag;
    mat.onBeforeCompile = (shader, renderer) => {
      if (csmCompile) {
        csmCompile.call(mat, shader, renderer);
      }

      shader.uniforms.uSssSunDir = { value: CANYON_SUN_DIR };
      shader.uniforms.uVolTime = atmosphereUniforms.time;
      shader.uniforms.uVolGroundY = atmosphereUniforms.groundY;
      shader.uniforms.uVolFogColor = atmosphereUniforms.fogColor;
      shader.uniforms.uVolSunFogColor = atmosphereUniforms.sunFogColor;
      shader.uniforms.uVolStorm = atmosphereUniforms.storm;
      shader.uniforms.uVolVolcanic = atmosphereUniforms.volcanic;
      shader.uniforms.uVolNight = atmosphereUniforms.night;
      shader.uniforms.uVolFreeRoam = atmosphereUniforms.freeRoam;
      shader.uniforms.uVolMountainPass = atmosphereUniforms.mountainPass;
      shader.uniforms.uSnowBlend = atmosphereUniforms.snowBlend;
      shader.uniforms.uInTunnel = atmosphereUniforms.inTunnel;
      shader.uniforms.uHeadlightPos = atmosphereUniforms.headlightPos;
      shader.uniforms.uHeadlightDir = atmosphereUniforms.headlightDir;
      shader.uniforms.uVolPlayerPos = atmosphereUniforms.playerPos;

      if (mountainSplat) {
        shader.uniforms.uMpGrassMap = { value: mountainSplat.grassMap ?? null };
        shader.uniforms.uMpGrassNormal = { value: mountainSplat.grassNormalMap ?? null };
        shader.uniforms.uMpGrassRoughness = { value: mountainSplat.grassRoughnessMap ?? null };
        shader.uniforms.uHasMpGrassTex = { value: mountainSplat.grassMap ? 1.0 : 0.0 };
        shader.uniforms.uMpRockMap = { value: mountainSplat.rockMap ?? null };
        shader.uniforms.uMpRockNormal = { value: mountainSplat.rockNormalMap ?? null };
        shader.uniforms.uMpRockRoughness = { value: mountainSplat.rockRoughnessMap ?? null };
        shader.uniforms.uHasMpRockTex = { value: mountainSplat.rockMap ? 1.0 : 0.0 };
      }

      if (isWater) {
        shader.uniforms.uWaterReflTex = waterUniforms.tReflection;
        shader.uniforms.uWaterSkyTex = waterUniforms.tSky;
        shader.uniforms.uWaterReflMatrix = waterUniforms.reflectionMatrix;
        shader.uniforms.uHasWaterRefl = waterUniforms.hasReflection;
        shader.uniforms.uWaterWakes = waterUniforms.wakes;
      }

      if (hasBedCaustics) {
        shader.uniforms.uBedCausticsEnabled = waterUniforms.causticsEnabled;
      }

      if (sss) {
        shader.uniforms.uSssColor = sss.colorUniform;
        shader.uniforms.uSssIntensity = sss.intensityUniform;
        shader.uniforms.uSssDistortion = { value: sss.distortion };
        shader.uniforms.uSssPower = { value: sss.power };
        shader.uniforms.uSssScale = { value: sss.scale };
        shader.uniforms.uSssRim = { value: sss.rim };
        shader.uniforms.uSssThin = { value: sss.thinFlag };
        shader.uniforms.uSssShadowMask = { value: sss.shadowMask };
      }

      if (rim) {
        shader.uniforms.uRimColor = { value: rim.color };
        shader.uniforms.uRimIntensity = { value: rim.intensity };
        shader.uniforms.uRimPower = { value: rim.power };
        shader.uniforms.uRimCliffOnly = { value: rim.cliffOnly };
      }

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vAtmosWorldPos;
varying vec3 vAtmosWorldNormal;
${micro && micro.windSwayStrength > 0.001 ? 'uniform float uVolTime;' : ''}
${isWater ? 'uniform mat4 uWaterReflMatrix;\nvarying vec4 vWaterReflCoord;' : ''}
${hasBedCaustics ? 'attribute float aWaterMask;\nvarying float vWaterMask;' : ''}`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
vec4 atmosWp = vec4( transformed, 1.0 );
vec3 atmosLocalN = objectNormal;
#ifdef USE_INSTANCING
  atmosWp = instanceMatrix * atmosWp;
  atmosLocalN = mat3( instanceMatrix ) * atmosLocalN;
#endif
atmosWp = modelMatrix * atmosWp;
vAtmosWorldPos = atmosWp.xyz;
vAtmosWorldNormal = normalize( mat3( modelMatrix ) * atmosLocalN );
${isWater ? 'vWaterReflCoord = uWaterReflMatrix * atmosWp;' : ''}
${hasBedCaustics ? 'vWaterMask = aWaterMask;' : ''}`
        );

      const sssBlock = sss
        ? `
  // Shadow-masked subsurface scattering
  vec3 sssH = normalize( atmosL + atmosN * uSssDistortion );
  float sssVdotH = clamp( dot( atmosV, -sssH ), 0.0, 1.0 );
  float sssBack = pow( sssVdotH, uSssPower ) * uSssScale;
  float sssSunAlign = clamp( dot( atmosV, -atmosL ), 0.0, 1.0 );
  float sssThrough = mix( 0.0, pow( sssSunAlign, 2.2 ) * ( 0.45 + 0.55 * abs( dot( atmosN, atmosL ) ) ), uSssThin );
  float sssWrap = clamp( ( dot( atmosN, atmosL ) + 0.5 ) / 1.5, 0.0, 1.0 );
  float sssSssFresnel = pow( 1.0 - clamp( abs( dot( atmosN, atmosV ) ), 0.0, 1.0 ), 2.6 );
  float sssRimGlow = sssSssFresnel * ( 0.35 + 0.65 * sssWrap ) * uSssRim;
  float sssLightVis = mix( 1.0, atmosDirectLit, uSssShadowMask );
  vec3 sssTint = mix( uSssColor, uSssColor * ( diffuseColor.rgb * 1.35 + vec3( 0.22 ) ), 0.5 );
  float sssNightScale = mix( 1.0, mix( 0.14, 0.42, uVolVolcanic ), uVolNight );
  outgoingLight += sssTint * ( sssBack + sssThrough + sssRimGlow ) * uSssIntensity * sssLightVis * sssNightScale;`
        : '';

      const rimBlock = rim
        ? `
  // Crisp HDR Fresnel rim light carving bold golden-hour, cool moonlit, or fiery volcanic-night edges
  float rimNdotV = clamp( abs( dot( atmosN, atmosV ) ), 0.0, 1.0 );
  float rimBase = pow( 1.0 - rimNdotV, uRimPower );
  float rimSharp = mix( rimBase, smoothstep( 0.08, 0.88, rimBase ), 0.45 );
  float rimSunMask = 0.34 + 0.66 * pow( clamp( dot( atmosN, atmosL ) * 0.5 + 0.5, 0.0, 1.0 ), 1.15 );
  float rimTopBoost = 0.72 + 0.28 * clamp( atmosN.y, 0.0, 1.0 );
  float rimCliffFactor = mix( 1.0, ( 1.0 - smoothstep( 0.68, 0.92, abs( atmosN.y ) ) ) * mix( 0.28, 1.0, atmosDirectLit ), uRimCliffOnly );
  vec3 nightRimTint = mix( vec3( 0.45, 0.62, 0.96 ), vec3( 1.05, 0.36, 0.09 ), uVolVolcanic );
  vec3 effectiveRimCol = mix( uRimColor, nightRimTint, uVolNight );
  float effectiveRimGain = mix( 2.15, mix( 0.62, 1.95, uVolVolcanic ), uVolNight );
  outgoingLight += effectiveRimCol * ( rimSharp * rimSunMask * rimTopBoost * rimCliffFactor * uRimIntensity * effectiveRimGain );`
        : '';

      const causticsBedBlock = hasBedCaustics
        ? `
  if ( uBedCausticsEnabled > 0.5 && vWaterMask > 0.005 ) {
    float cMain = evalWaterCaustics( vAtmosWorldPos.xz, uVolTime );
    float cShift = evalWaterCaustics( vAtmosWorldPos.xz + vec2( 0.08, -0.05 ), uVolTime );
    float cCool = evalWaterCaustics( vAtmosWorldPos.xz - vec2( 0.06, 0.07 ), uVolTime );
    vec3 causticRgb = vec3( cShift * 1.18, cMain * 1.04, cCool * 0.84 );
    float sunMask = 0.22 + 0.78 * atmosDirectLit;
    outgoingLight *= mix( 1.0, 0.58, vWaterMask * 0.85 );
    outgoingLight += causticRgb * ( vWaterMask * sunMask * 0.82 );
  }`
        : '';

      const waterComposeBlock = isWater
        ? `
  vec3 waterSurfN = normalize( vec3( -waterRipData.x * 0.58, 1.0, -waterRipData.y * 0.58 ) );
  vec3 reflSample;
  if ( uHasWaterRefl > 0.5 ) {
    vec2 reflUv = vWaterReflCoord.xy / max( vWaterReflCoord.w, 0.0001 );
    vec2 sampleUv = clamp( reflUv + waterRipData.xy * 0.045, vec2( 0.002 ), vec2( 0.998 ) );
    reflSample = texture2D( uWaterReflTex, sampleUv ).rgb;
  } else {
    // Fast parallax inverted skybox reflection (zero extra scene render pass)
    vec3 reflRay = reflect( -atmosV, waterSurfN );
    vec3 parallaxRay = normalize( vec3(
      reflRay.x + ( vAtmosWorldPos.x - cameraPosition.x ) * 0.0026 + waterRipData.x * 0.065,
      max( 0.025, abs( reflRay.y ) ),
      reflRay.z + ( vAtmosWorldPos.z - cameraPosition.z ) * 0.0026 + waterRipData.y * 0.065
    ) );
    float skyU = fract( atan( parallaxRay.z, -parallaxRay.x ) / 6.2831853 );
    float skyV = clamp( 1.0 - acos( clamp( parallaxRay.y, -1.0, 1.0 ) ) / 3.14159265, 0.02, 0.98 );
    vec3 skyNormRefl = texture2D( uWaterSkyTex, vec2( skyU, skyV ) ).rgb;
    float reflSunDot = clamp( dot( parallaxRay, atmosL ), 0.0, 1.0 );
    skyNormRefl += vec3( 1.0, 0.84, 0.52 ) * ( pow( reflSunDot, 36.0 ) * 0.95 + pow( reflSunDot, 6.0 ) * 0.24 );
    // Crisp blue sky reflection with soft white cloud streaks in Free Roam
    vec3 frSkyRefl = mix( vec3( 0.55, 0.79, 0.92 ), vec3( 0.07, 0.42, 0.94 ), pow( clamp( parallaxRay.y, 0.0, 1.0 ), 0.62 ) );
    float frCloudN = 0.5 + 0.5 * sin( parallaxRay.x * 9.0 + uVolTime * 0.08 ) * cos( parallaxRay.z * 7.5 - uVolTime * 0.05 );
    frSkyRefl = mix( frSkyRefl, vec3( 0.96, 0.98, 1.0 ), smoothstep( 0.62, 0.92, frCloudN ) * 0.55 );
    frSkyRefl += vec3( 1.0, 0.95, 0.85 ) * pow( reflSunDot, 28.0 ) * 0.65;
    skyNormRefl = mix( skyNormRefl, frSkyRefl, uVolFreeRoam );
    vec3 nightSkyRefl = vec3( 0.025, 0.048, 0.105 ) + vec3( 0.58, 0.74, 1.0 ) * ( pow( reflSunDot, 42.0 ) * 0.55 + pow( reflSunDot, 6.0 ) * 0.08 );
    skyNormRefl = mix( skyNormRefl, nightSkyRefl, uVolNight );
    float horizonRim = smoothstep( 0.16, 0.01, parallaxRay.y );
    skyNormRefl = mix( skyNormRefl, volDustCol * 0.88, horizonRim * 0.62 );
    reflSample = skyNormRefl;
    if ( uVolStorm > 0.001 && uVolMountainPass < 0.5 ) {
      vec3 stormRefl = evalStormSky( parallaxRay, uVolTime, uSssSunDir, uVolFogColor, uVolSunFogColor, uVolVolcanic );
      if ( uVolNight > 0.001 ) {
        float reflLuma = clamp( dot( stormRefl, vec3( 0.299, 0.587, 0.114 ) ) * 1.45, 0.0, 1.0 );
        vec3 nDark = mix( vec3( 0.012, 0.018, 0.036 ), vec3( 0.026, 0.009, 0.007 ), uVolVolcanic );
        vec3 nLit = mix( vec3( 0.044, 0.062, 0.105 ), vec3( 0.30, 0.092, 0.022 ), uVolVolcanic );
        stormRefl = mix( stormRefl, mix( nDark, nLit, reflLuma ), uVolNight );
      }
      reflSample = mix( skyNormRefl, stormRefl, uVolStorm );
    }
  }
  float waterNdotV = clamp( dot( waterSurfN, atmosV ), 0.0, 1.0 );
  float waterFresnel = 0.16 + 0.84 * pow( 1.0 - waterNdotV, 3.2 );
  float waterSunSpec = pow( clamp( dot( reflect( -atmosV, waterSurfN ), atmosL ), 0.0, 1.0 ), 84.0 ) * atmosDirectLit * mix( 1.4, 0.75, uVolNight );
  float waterCaustic = evalWaterCaustics( vAtmosWorldPos.xz + waterRipData.xy * 0.16, uVolTime );
  vec3 waterDeepRace = mix( vec3( 0.08, 0.16, 0.17 ), vec3( 0.015, 0.032, 0.062 ), uVolNight );
  vec3 waterDeepOasis = mix( vec3( 0.07, 0.44, 0.54 ), vec3( 0.02, 0.08, 0.14 ), uVolNight );
  vec3 waterDeepCol = mix( waterDeepRace, waterDeepOasis, uVolFreeRoam );
  vec3 waterSpecCol = mix( vec3( 1.0, 0.90, 0.68 ), vec3( 0.66, 0.80, 1.0 ), uVolNight );
  vec3 waterCol = mix( outgoingLight * mix( 0.65, 0.48, uVolFreeRoam ) + waterDeepCol, reflSample, waterFresnel * mix( 1.0, 0.72, uVolFreeRoam ) );
  waterCol += waterSpecCol * ( waterCaustic * mix( 0.16, 0.34, uVolFreeRoam ) * ( 0.32 + 0.68 * atmosDirectLit ) * ( 1.0 - waterFresnel * 0.45 ) * mix( 1.0, 0.32, uVolNight ) + waterSunSpec );
  waterCol = mix( waterCol, mix( vec3( 0.92, 0.95, 0.96 ), vec3( 0.56, 0.68, 0.85 ), uVolNight ), clamp( waterRipData.z * 0.68, 0.0, 0.68 ) );
  outgoingLight = waterCol;
  diffuseColor.a = clamp( mix( 0.42, 0.68, uVolFreeRoam ) + waterFresnel * 0.36 + waterRipData.z * 0.34, 0.42, 0.94 );`
        : '';

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform vec3 uSssSunDir;
uniform float uVolTime;
uniform float uVolGroundY;
uniform vec3 uVolFogColor;
uniform vec3 uVolSunFogColor;
uniform float uVolStorm;
uniform float uVolVolcanic;
uniform float uVolNight;
uniform float uVolFreeRoam;
uniform float uVolMountainPass;
uniform float uSnowBlend;
uniform float uInTunnel;
uniform vec3 uHeadlightPos;
uniform vec3 uHeadlightDir;
uniform vec3 uVolPlayerPos;
varying vec3 vAtmosWorldPos;
varying vec3 vAtmosWorldNormal;
${snowMode === 'road' ? 'varying vec2 vSnowRoadUv;' : ''}
${STORM_SKY_GLSL}
float mpTunnelMask( float wz ) {
  if ( wz > -876.0 ) return 0.0;
  float offset = -880.0 - wz;
  float cycleIdx = max( 0.0, floor( ( offset + 40.0 ) / 2240.0 ) );
  float zStart = -880.0 - cycleIdx * 2240.0;
  float zEnd = zStart - 500.0;
  float dStart = zStart - wz;
  float dEnd = wz - zEnd;
  return clamp( smoothstep( -1.5, 11.0, dStart ) * smoothstep( -1.5, 11.0, dEnd ), 0.0, 1.0 );
}
${isWater || hasBedCaustics ? WATER_CAUSTICS_GLSL : ''}
${isWater ? `uniform sampler2D uWaterReflTex;
uniform sampler2D uWaterSkyTex;
uniform float uHasWaterRefl;
uniform vec4 uWaterWakes[4];
varying vec4 vWaterReflCoord;
${WATER_RIPPLES_GLSL}` : ''}
${hasBedCaustics ? 'uniform float uBedCausticsEnabled;\nvarying float vWaterMask;' : ''}
${isMountainSplat ? `uniform sampler2D uMpGrassMap;
uniform sampler2D uMpGrassNormal;
uniform sampler2D uMpGrassRoughness;
uniform float uHasMpGrassTex;
uniform sampler2D uMpRockMap;
uniform sampler2D uMpRockNormal;
uniform sampler2D uMpRockRoughness;
uniform float uHasMpRockTex;
float mpHash( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453123 );
}
float mpSmoothNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( mpHash( i ), mpHash( i + vec2( 1.0, 0.0 ) ), u.x ),
    mix( mpHash( i + vec2( 0.0, 1.0 ) ), mpHash( i + vec2( 1.0, 1.0 ) ), u.x ),
    u.y
  );
}
vec3 mpSampleTriColor( sampler2D tex, vec3 wp, vec3 w, float sc ) {
  vec3 tx = texture2D( tex, wp.zy * sc ).rgb;
  vec3 ty = texture2D( tex, wp.xz * sc ).rgb;
  vec3 tz = texture2D( tex, wp.xy * sc ).rgb;
  return tx * w.x + ty * w.y + tz * w.z;
}
float mpSampleTriGreen( sampler2D tex, vec3 wp, vec3 w, float sc ) {
  float tx = texture2D( tex, wp.zy * sc ).g;
  float ty = texture2D( tex, wp.xz * sc ).g;
  float tz = texture2D( tex, wp.xy * sc ).g;
  return tx * w.x + ty * w.y + tz * w.z;
}
vec3 mpSampleTriWorldNormalDelta( sampler2D tex, vec3 wp, vec3 wn, vec3 w, float sc, float strength ) {
  vec3 tX = ( texture2D( tex, wp.zy * sc ).xyz * 2.0 - 1.0 ) * strength;
  vec3 tY = ( texture2D( tex, wp.xz * sc ).xyz * 2.0 - 1.0 ) * strength;
  vec3 tZ = ( texture2D( tex, wp.xy * sc ).xyz * 2.0 - 1.0 ) * strength;
  vec3 sgn = vec3( wn.x < 0.0 ? -1.0 : 1.0, wn.y < 0.0 ? -1.0 : 1.0, wn.z < 0.0 ? -1.0 : 1.0 );
  vec3 dX = vec3( 0.0, tX.y, tX.x * sgn.x );
  vec3 dY = vec3( tY.x * sgn.y, 0.0, tY.y );
  vec3 dZ = vec3( tZ.x, tZ.y * sgn.z, 0.0 );
  return dX * w.x + dY * w.y + dZ * w.z;
}` : ''}
${sss ? `uniform vec3 uSssColor;
uniform float uSssIntensity;
uniform float uSssDistortion;
uniform float uSssPower;
uniform float uSssScale;
uniform float uSssRim;
uniform float uSssThin;
uniform float uSssShadowMask;` : ''}
${rim ? `uniform vec3 uRimColor;
uniform float uRimIntensity;
uniform float uRimPower;
uniform float uRimCliffOnly;` : ''}`
        );

      if (isMountainSplat) {
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#ifdef USE_COLOR
    vec3 mpSplatAttr = vColor.rgb;
  #else
    vec3 mpSplatAttr = vec3( 1.0, 0.65, 0.0 );
  #endif
  float mpRockBlend = 0.0;
  float mpWetBand = 0.0;
  vec3 mpTriW = vec3( 0.0, 1.0, 0.0 );
  vec3 mpWn = normalize( vAtmosWorldNormal );
  {
    float spSlope = 1.0 - clamp( abs( mpWn.y ), 0.0, 1.0 );
    float spShoulder = clamp( mpSplatAttr.b, 0.0, 1.0 );
    float spGrassHint = clamp( mpSplatAttr.g, 0.0, 1.0 );
    vec3 spWp3 = vAtmosWorldPos;
    float spFbm = mpSmoothNoise( spWp3.xz * 0.031 ) * 0.55
                + mpSmoothNoise( spWp3.zy * 0.047 + vec2( 3.1, 7.4 ) ) * 0.25
                + mpSmoothNoise( spWp3.xz * 0.115 + vec2( 5.3, 2.7 ) ) * 0.20;
    float spMacro = mpSmoothNoise( spWp3.xz * 0.0085 + vec2( 1.7, 9.2 ) );

    // Sharp world-space triplanar weights eliminating vertical UV stretching on every slope
    vec3 nAbs = pow( max( abs( mpWn ) - vec3( 0.12 ), vec3( 0.0001 ) ), vec3( 4.0 ) );
    mpTriW = nAbs / max( nAbs.x + nAbs.y + nAbs.z, 0.0001 );

    // Dual-scale world-space triplanar sampling of 2048x2048 alpine meadow grass (kills tiling & vertical stretch)
    vec3 grassTexCol = vec3( 0.15, 0.28, 0.11 );
    if ( uHasMpGrassTex > 0.5 ) {
      vec3 gNear = mpSampleTriColor( uMpGrassMap, spWp3, mpTriW, 0.048 );
      vec3 gFar = mpSampleTriColor( uMpGrassMap, spWp3 + vec3( 19.3, 7.1, 13.7 ), mpTriW, 0.015 );
      grassTexCol = mix( gNear, gFar, 0.42 );
    } else {
      #ifdef USE_MAP
        vec3 gNear = mpSampleTriColor( map, spWp3, mpTriW, 0.048 );
        vec3 gFar = mpSampleTriColor( map, spWp3 + vec3( 19.3, 7.1, 13.7 ), mpTriW, 0.015 );
        grassTexCol = mix( gNear, gFar, 0.42 );
      #endif
    }
    grassTexCol *= mix( vec3( 0.78, 0.88, 0.74 ), vec3( 1.12, 1.06, 0.88 ), spFbm * 0.65 + spMacro * 0.35 );

    // Dual-scale world-space triplanar sampling of 2048x2048 craggy dark weathered granite/slate rock
    vec3 rockCol = vec3( 0.20, 0.21, 0.23 );
    if ( uHasMpRockTex > 0.5 ) {
      vec3 rNear = mpSampleTriColor( uMpRockMap, spWp3, mpTriW, 0.038 );
      vec3 rFar = mpSampleTriColor( uMpRockMap, spWp3 + vec3( 31.7, 11.3, 23.1 ), mpTriW, 0.012 );
      rockCol = mix( rNear, rFar, 0.46 );
    }
    // Natural granite strata & mossy warm-iron mineral breakup (world Y only, never vertical curtains)
    float strataBand = sin( spWp3.y * 0.28 + spFbm * 3.6 + spMacro * 2.4 ) * 0.5 + 0.5;
    float highAltRock = smoothstep( 105.0, 220.0, spWp3.y );
    rockCol *= mix( vec3( 0.86, 0.89, 0.94 ), vec3( 1.12, 1.07, 1.00 ), strataBand * 0.45 + spFbm * 0.35 + highAltRock * 0.20 );
    vec3 screeCol = rockCol * vec3( 1.10, 1.04, 0.96 );

    float rockWeight = smoothstep( 0.20, 0.44, spSlope + ( spFbm - 0.5 ) * 0.16 );
    rockWeight = max( rockWeight, highAltRock * 0.80 );
    float grassWeight = ( 1.0 - rockWeight ) * spGrassHint * ( 1.0 - smoothstep( 0.35, 0.88, spShoulder ) );
    float screeWeight = clamp( spShoulder * 0.92 + ( 1.0 - grassWeight ) * ( 1.0 - rockWeight ) * 0.25, 0.0, 1.0 );
    float wSum = max( 0.001, rockWeight + grassWeight + screeWeight );
    vec3 splatCol = ( rockCol * rockWeight + grassTexCol * grassWeight + screeCol * screeWeight ) / wSum;
    mpRockBlend = clamp( ( rockWeight + screeWeight * 0.72 ) / wSum, 0.0, 1.0 );

    // Darken wet coastal stone shoreline near low lake water surface
    mpWetBand = 1.0 - smoothstep( -0.35, 1.15, spWp3.y );
    splatCol *= mix( 1.0, 0.48, mpWetBand );

    // Subtle high-altitude snow dusting near very tall alpine crests only
    float peakSnow = smoothstep( 185.0, 255.0, spWp3.y + ( spMacro - 0.5 ) * 36.0 ) * smoothstep( 0.32, 0.78, mpWn.y );
    splatCol = mix( splatCol, vec3( 0.80, 0.85, 0.90 ), peakSnow * 0.58 );

    // Smooth crisp white Alpine Blizzard snow accumulation across grass slopes, rocky cliffs, and shoulders
    float mpSnowBase = max( uSnowBlend, uVolStorm * 0.5 );
    float mpSnowTop = smoothstep( 0.14, 0.58, mpWn.y );
    float mpCliffFrost = smoothstep( 0.25, 0.85, spFbm ) * 0.52;
    float mpSnowMask = mpSnowBase * clamp(
      mix( mpCliffFrost, 0.96, mpSnowTop ) + spShoulder * 0.42 + ( spMacro - 0.5 ) * 0.18,
      0.0,
      1.0
    );
    vec3 mpSnowAlbedo = mix( vec3( 0.82, 0.89, 0.97 ), vec3( 0.94, 0.97, 1.0 ), smoothstep( 0.35, 0.88, mpWn.y ) * 0.65 + spFbm * 0.35 );
    splatCol = mix( splatCol, mpSnowAlbedo, mpSnowMask * 0.92 );
    diffuseColor.rgb = splatCol;
  }`
          )
          .replace(
            '#include <normal_fragment_maps>',
            `{
  // Pure world-space triplanar normal mapping (completely skips planar UV normal map to prevent vertical cliff stretching)
  vec3 triWorldDelta = vec3( 0.0 );
  if ( uHasMpGrassTex > 0.5 && mpRockBlend < 0.98 ) {
    triWorldDelta += mpSampleTriWorldNormalDelta( uMpGrassNormal, vAtmosWorldPos, mpWn, mpTriW, 0.048, 0.72 ) * ( 1.0 - mpRockBlend );
  }
  if ( uHasMpRockTex > 0.5 && mpRockBlend > 0.02 ) {
    vec3 rDNear = mpSampleTriWorldNormalDelta( uMpRockNormal, vAtmosWorldPos, mpWn, mpTriW, 0.038, 0.92 );
    vec3 rDFar = mpSampleTriWorldNormalDelta( uMpRockNormal, vAtmosWorldPos + vec3( 31.7, 11.3, 23.1 ), mpWn, mpTriW, 0.012, 0.58 );
    triWorldDelta += ( rDNear * 0.64 + rDFar * 0.36 ) * mpRockBlend;
  }
  vec3 mpViewDelta = ( viewMatrix * vec4( triWorldDelta, 0.0 ) ).xyz;
  normal = normalize( normal + mpViewDelta );
}`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
  {
    float mpGrassR = roughness;
    float mpRockR = roughness;
    if ( uHasMpGrassTex > 0.5 ) {
      mpGrassR = mpSampleTriGreen( uMpGrassRoughness, vAtmosWorldPos, mpTriW, 0.048 ) * roughness;
    }
    if ( uHasMpRockTex > 0.5 ) {
      mpRockR = mpSampleTriGreen( uMpRockRoughness, vAtmosWorldPos, mpTriW, 0.038 ) * roughness;
    }
    roughnessFactor = mix( mpGrassR, mpRockR, mpRockBlend );
    roughnessFactor = mix( roughnessFactor, 0.28, mpWetBand );
    roughnessFactor = mix( roughnessFactor, 0.72, uSnowBlend * 0.68 );
  }`
          );
      }

      if (snowMode === 'road') {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
varying vec2 vSnowRoadUv;`
          )
          .replace(
            '#include <uv_vertex>',
            `#include <uv_vertex>
vSnowRoadUv = uv;`
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
  if ( uSnowBlend > 0.002 ) {
    float mpRoadTun = uVolMountainPass * mpTunnelMask( vAtmosWorldPos.z );
    float rSnowEff = uSnowBlend * ( 1.0 - mpRoadTun );
    if ( rSnowEff > 0.002 ) {
      float rAcross = vSnowRoadUv.x;
      float rCenter = abs( rAcross - 0.5 );
      // Procedural frost breakup
      float rNoise = sin( vAtmosWorldPos.x * 0.72 + vAtmosWorldPos.z * 0.41 ) * 0.5 + 0.5;
      float rFine = fract( sin( dot( floor( vAtmosWorldPos.xz * 2.2 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
      // Drifted snow shoulders along outer road edges + subtle slushy median ridge
      float edgeSnow = smoothstep( 0.33, 0.48, rCenter + ( rNoise - 0.5 ) * 0.08 );
      float centerRidge = ( 1.0 - smoothstep( 0.0, 0.095, rCenter ) ) * ( 0.36 + 0.28 * rNoise );
      // Subtle dark cleared tire ruts per lane (u ~ 0.19/0.31 and 0.69/0.81) leaving faint icy frost between
      float tireL1 = exp( -pow( ( rAcross - 0.19 ) / 0.042, 2.0 ) );
      float tireL2 = exp( -pow( ( rAcross - 0.31 ) / 0.042, 2.0 ) );
      float tireR1 = exp( -pow( ( rAcross - 0.69 ) / 0.042, 2.0 ) );
      float tireR2 = exp( -pow( ( rAcross - 0.81 ) / 0.042, 2.0 ) );
      float tireTrackClear = clamp( tireL1 + tireL2 + tireR1 + tireR2, 0.0, 1.0 );
      float asphaltFrost = ( 0.26 + 0.20 * rNoise + 0.10 * rFine ) * ( 1.0 - tireTrackClear * 0.76 );
      float roadSnowAmt = clamp( max( edgeSnow * 0.94, max( centerRidge * 0.58, asphaltFrost ) ), 0.0, 1.0 ) * rSnowEff;
      vec3 snowRoadCol = mix( vec3( 0.78, 0.85, 0.94 ), vec3( 0.92, 0.96, 1.0 ), edgeSnow * 0.65 + rNoise * 0.35 );
      diffuseColor.rgb = mix( diffuseColor.rgb, snowRoadCol, roadSnowAmt );
    }
  }`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
  if ( uSnowBlend > 0.002 ) {
    float rSnowEffR = uSnowBlend * ( 1.0 - uVolMountainPass * mpTunnelMask( vAtmosWorldPos.z ) );
    if ( rSnowEffR > 0.002 ) {
      float rAcrossR = vSnowRoadUv.x;
      float edgeR = smoothstep( 0.34, 0.48, abs( rAcrossR - 0.5 ) );
      // Glossy cold tire ruts, soft matte snow shoulders
      roughnessFactor = mix( roughnessFactor, mix( 0.36, 0.86, edgeR ), rSnowEffR * 0.65 );
    }
  }`
          );
      } else if (snowMode === 'foliage') {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
  if ( uSnowBlend > 0.002 ) {
    vec3 fWn = normalize( vAtmosWorldNormal );
    float fNoise = sin( vAtmosWorldPos.x * 1.15 + vAtmosWorldPos.y * 0.85 + vAtmosWorldPos.z * 0.95 ) * 0.5 + 0.5;
    float topFrost = smoothstep( -0.18, 0.58, fWn.y + ( fNoise - 0.4 ) * 0.28 );
    float folSnow = uSnowBlend * clamp( 0.32 + topFrost * 0.66, 0.0, 0.92 );
    vec3 pineSnowCol = mix( vec3( 0.76, 0.84, 0.94 ), vec3( 0.93, 0.97, 1.0 ), fNoise * 0.45 + topFrost * 0.55 );
    diffuseColor.rgb = mix( diffuseColor.rgb, pineSnowCol, folSnow );
  }`
        );
      } else if (snowMode === 'curb') {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
  if ( uSnowBlend > 0.002 ) {
    float mpCurbTun = uVolMountainPass * mpTunnelMask( vAtmosWorldPos.z );
    vec3 cWn = normalize( vAtmosWorldNormal );
    float cSnow = uSnowBlend * ( 1.0 - mpCurbTun ) * smoothstep( 0.25, 0.72, cWn.y ) * 0.82;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.88, 0.93, 0.99 ), cSnow );
  }`
        );
      }

      if (isWater) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
vec3 waterRipData = evalWaterRipples( vAtmosWorldPos.xz, uVolTime, uWaterWakes );
vec3 waterRippleViewDelta = ( viewMatrix * vec4( waterRipData.x, 0.0, waterRipData.y, 0.0 ) ).xyz;
normal = normalize( normal + waterRippleViewDelta * 0.62 );`
        );
      }

      if (micro) {
        if (micro.windSwayStrength > 0.001) {
          shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
  {
    float swayH = clamp( transformed.y, 0.0, 2.5 );
    float swayPhase = uVolTime * 1.85 + position.x * 0.7 + position.z * 0.5;
    #ifdef USE_INSTANCING
      swayPhase += instanceMatrix[3][0] * 0.14 + instanceMatrix[3][2] * 0.11;
    #endif
    transformed.x += sin( swayPhase ) * ${micro.windSwayStrength.toFixed(4)} * swayH;
    transformed.z += cos( swayPhase * 0.83 ) * ${(micro.windSwayStrength * 0.65).toFixed(4)} * swayH;
  }`
          );
        }
        if (micro.grainStrength > 0.001) {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <map_fragment>',
            `#include <map_fragment>
  {
    vec2 mdUvA = vAtmosWorldPos.xz * ${micro.scaleA.toFixed(4)};
    vec2 mdUvB = mat2( 0.8, -0.6, 0.6, 0.8 ) * vAtmosWorldPos.xz * ${micro.scaleB.toFixed(4)};
    float mdBreakA = sin( mdUvA.x + cos( mdUvA.y * 1.37 ) ) * cos( mdUvA.y - sin( mdUvA.x * 0.91 ) );
    float mdBreakB = fract( sin( dot( floor( mdUvB * 3.0 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) * 2.0 - 1.0;
    float mdGrain = ( mdBreakA * 0.58 + mdBreakB * 0.42 ) * ${micro.grainStrength.toFixed(4)};
    float mdFade = 1.0 - smoothstep( 65.0, 320.0, length( vAtmosWorldPos - cameraPosition ) );
    diffuseColor.rgb *= 1.0 + mdGrain * ( 0.35 + 0.65 * mdFade );
  }`
          );
        }
        if (micro.normalStrength > 0.001) {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <normal_fragment_maps>',
            `#include <normal_fragment_maps>
  {
    float mdDistFade = 1.0 - smoothstep( 35.0, 220.0, length( vAtmosWorldPos - cameraPosition ) );
    if ( mdDistFade > 0.01 ) {
      vec2 rnA = vAtmosWorldPos.xz * ${(micro.scaleA * 3.1).toFixed(4)};
      vec2 rnB = mat2( 0.6, 0.8, -0.8, 0.6 ) * ( vAtmosWorldPos.xz + vec2( vAtmosWorldPos.y * 0.65 ) ) * ${(micro.scaleB * 2.4).toFixed(4)};
      float dhx = cos( rnA.x + sin( rnA.y * 1.45 ) * 1.2 ) * 0.55 + cos( rnB.x * 1.3 + rnB.y * 0.8 ) * 0.45;
      float dhz = sin( rnA.y * 1.15 - cos( rnA.x * 0.95 ) ) * 0.55 - sin( rnB.y * 1.4 - rnB.x * 0.7 ) * 0.45;
      vec3 worldBump = vec3( dhx, 0.0, dhz ) * ${(micro.normalStrength).toFixed(4)} * mdDistFade;
      vec3 viewBump = ( viewMatrix * vec4( worldBump, 0.0 ) ).xyz;
      normal = normalize( normal + viewBump );
    }
  }`
          );
        }
      }

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
  vec3 atmosL = normalize( uSssSunDir );
  vec3 atmosV = normalize( cameraPosition - vAtmosWorldPos );
  vec3 atmosN = normalize( vAtmosWorldNormal );
  if ( !gl_FrontFacing ) atmosN = -atmosN;

  // Deepen shadow contrast 4x in racing mode; keep crisp balanced daylight shadows in Free Roam
  float atmosDirectLit = clamp( length( reflectedLight.directDiffuse ) * 2.8, 0.0, 1.0 );
  ${isWater ? '' : `float atmosSunFacing = smoothstep( -0.1, 0.2, dot( atmosN, atmosL ) );
  float atmosShadowFloor = mix( mix( 0.44, 0.16, atmosSunFacing ), mix( 0.66, 0.48, atmosSunFacing ), uVolFreeRoam * ( 1.0 - max( uVolNight, uVolStorm ) ) );
  outgoingLight *= mix( atmosShadowFloor, 1.0, atmosDirectLit );`}

  ${sssBlock}
  ${rimBlock}
  ${causticsBedBlock}

  // Night Blizzard: illuminate snow-dusted road shoulders, asphalt frost, pines & cliffs primarily inside headlight god-ray beams
  float mpSurfBeamMask = uVolMountainPass * uVolNight * uSnowBlend;
  if ( mpSurfBeamMask > 0.005 ) {
    vec3 bToFrag = vAtmosWorldPos - uHeadlightPos;
    float bDist = length( bToFrag );
    vec3 bDir = normalize( uHeadlightDir );
    float bCos = dot( bToFrag / max( bDist, 0.001 ), bDir );
    float bCone = smoothstep( 0.78, 0.955, bCos );
    float bAtten = ( 1.0 - smoothstep( 12.0, 92.0, bDist ) ) * smoothstep( 0.5, 2.8, bDist );
    float bFace = 0.35 + 0.65 * max( 0.0, dot( atmosN, -bToFrag / max( bDist, 0.001 ) ) );
    outgoingLight += diffuseColor.rgb * vec3( 1.08, 1.04, 0.94 ) * ( bCone * bAtten * bFace * mpSurfBeamMask * 1.45 );
  }

${VOLUMETRIC_FOG_GLSL}
  ${waterComposeBlock}
  outgoingLight = mix( outgoingLight, volDustCol, volFog );
}
#include <opaque_fragment>`
      );
    };

    mat.needsUpdate = true;
  };

  for (const m of extraMaterials) {
    if (m) attachMaterial(m);
  }

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material;
    if (Array.isArray(mat)) {
      for (const m of mat) attachMaterial(m);
    } else if (mat) {
      attachMaterial(mat);
    }
  });
}

/**
 * Custom procedural FBM volumetric tire/dust smoke ShaderMaterial.
 * Replaces small circular puff sprites with wide billowing, directional sun-lit volumetric plumes
 * that merge seamlessly into one cohesive wake and melt into canyon fog / sandstorm.
 */
export function createVolumetricSmokeMaterial(): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uAge: { value: 0 },
      uOpacity: { value: 0 },
      uSeed: { value: 0 },
      uIsSplash: { value: 0 },
      uSssSunDir: { value: CANYON_SUN_DIR },
      uVolTime: atmosphereUniforms.time,
      uVolGroundY: atmosphereUniforms.groundY,
      uVolFogColor: atmosphereUniforms.fogColor,
      uVolSunFogColor: atmosphereUniforms.sunFogColor,
      uVolStorm: atmosphereUniforms.storm,
      uVolVolcanic: atmosphereUniforms.volcanic,
      uVolNight: atmosphereUniforms.night,
      uVolFreeRoam: atmosphereUniforms.freeRoam,
      uVolMountainPass: atmosphereUniforms.mountainPass,
      uSnowBlend: atmosphereUniforms.snowBlend,
      uInTunnel: atmosphereUniforms.inTunnel,
      uHeadlightPos: atmosphereUniforms.headlightPos,
      uHeadlightDir: atmosphereUniforms.headlightDir,
      uVolPlayerPos: atmosphereUniforms.playerPos,
    },
    vertexShader: `
      varying vec2 vSmokeUv;
      varying vec3 vAtmosWorldPos;
      varying vec3 vSmokeCenter;
      void main() {
        vSmokeUv = uv;
        vSmokeCenter = ( modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
        vec4 wp = modelMatrix * vec4( position, 1.0 );
        vAtmosWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uAge;
      uniform float uOpacity;
      uniform float uSeed;
      uniform float uIsSplash;
      uniform vec3 uSssSunDir;
      uniform float uVolTime;
      uniform float uVolGroundY;
      uniform vec3 uVolFogColor;
      uniform vec3 uVolSunFogColor;
      uniform float uVolStorm;
      uniform float uVolVolcanic;
      uniform float uVolNight;
      uniform float uVolFreeRoam;
      uniform float uVolMountainPass;
      uniform float uSnowBlend;
      uniform float uInTunnel;
      uniform vec3 uHeadlightPos;
      uniform vec3 uHeadlightDir;
      uniform vec3 uVolPlayerPos;
      varying vec2 vSmokeUv;
      varying vec3 vAtmosWorldPos;
      varying vec3 vSmokeCenter;

      ${STORM_SKY_GLSL}
      float mpTunnelMask( float wz ) {
        if ( wz > -876.0 ) return 0.0;
        float offset = -880.0 - wz;
        float cycleIdx = max( 0.0, floor( ( offset + 40.0 ) / 2240.0 ) );
        float zStart = -880.0 - cycleIdx * 2240.0;
        float zEnd = zStart - 500.0;
        float dStart = zStart - wz;
        float dEnd = wz - zEnd;
        return clamp( smoothstep( -1.5, 11.0, dStart ) * smoothstep( -1.5, 11.0, dEnd ), 0.0, 1.0 );
      }

      float smokeHash( vec2 p ) {
        return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
      }

      float smokeNoise( vec2 p ) {
        vec2 i = floor( p );
        vec2 f = fract( p );
        vec2 u = f * f * ( 3.0 - 2.0 * f );
        return mix(
          mix( smokeHash( i ), smokeHash( i + vec2( 1.0, 0.0 ) ), u.x ),
          mix( smokeHash( i + vec2( 0.0, 1.0 ) ), smokeHash( i + vec2( 1.0, 1.0 ) ), u.x ),
          u.y
        );
      }

      float smokeFbm( vec2 p ) {
        float val = 0.0;
        float amp = 0.54;
        for ( int i = 0; i < 4; i++ ) {
          val += amp * smokeNoise( p );
          p = mat2( 1.6, 1.2, -1.2, 1.6 ) * p + vec2( 1.7, 9.2 );
          amp *= 0.5;
        }
        return val;
      }

      void main() {
        vec2 centered = vSmokeUv - 0.5;
        // Slightly wider ground-hugging plume footprint instead of a uniform circle
        vec2 shapeCoord = centered * vec2( 1.9, 2.25 );
        float baseDist = length( shapeCoord );
        if ( baseDist > 1.15 ) discard;

        // Billowing outward turbulent curl animated over puff lifetime
        vec2 fbmUv = centered * 3.4 + vec2( uSeed * 7.3, uSeed * 3.9 - uAge * 1.15 );
        float n1 = smokeFbm( fbmUv );
        float n2 = smokeFbm( fbmUv * 1.85 + vec2( n1 * 1.35, uAge * 0.7 ) );
        float cloudDetail = n1 * 0.62 + n2 * 0.38;

        // Erode edge organically so smoke has wispy billowing tufts, zero circle outline
        float radialFalloff = 1.0 - smoothstep( 0.14, 0.98, baseDist + ( cloudDetail - 0.5 ) * 0.52 );
        float softDensity = smoothstep( 0.04, 0.78, radialFalloff * ( 0.58 + cloudDetail * 0.85 ) );
        float alpha = softDensity * uOpacity;
        if ( alpha < 0.008 ) discard;

        // Volumetric 3D shading: Beer-Lambert top-sun highlight + warm subsurface scatter + shadowed belly
        vec3 sunDir = normalize( uSssSunDir );
        vec3 viewToCam = normalize( cameraPosition - vSmokeCenter );
        vec3 localRadial = vAtmosWorldPos - vSmokeCenter;
        vec3 volN = normalize( localRadial + viewToCam * 0.45 + vec3( 0.0, 0.38, 0.0 ) );

        float sunLit = clamp( dot( volN, sunDir ) * 0.5 + 0.5, 0.0, 1.0 );
        float topCrest = smoothstep( -0.35, 0.55, centered.y + ( n2 - 0.5 ) * 0.32 );
        float lightMix = clamp( sunLit * 0.55 + topCrest * 0.45, 0.0, 1.0 );

        float forwardScatter = pow( clamp( dot( normalize( vAtmosWorldPos - cameraPosition ), sunDir ), 0.0, 1.0 ), 3.0 );
        float rimScatter = ( 1.0 - softDensity ) * ( 0.35 + 0.65 * forwardScatter );

        // Desert sandy orange smoke blends smoothly to volcanic charcoal or Alpine Blizzard snow
        vec3 dustShadow = mix( vec3( 0.34, 0.17, 0.09 ), vec3( 0.022, 0.020, 0.025 ), uVolVolcanic );
        vec3 dustLit = mix( vec3( 0.96, 0.68, 0.40 ), vec3( 0.108, 0.100, 0.114 ), uVolVolcanic );
        vec3 dustShadowNight = mix( vec3( 0.032, 0.048, 0.088 ), vec3( 0.055, 0.020, 0.012 ), uVolVolcanic );
        vec3 dustLitNight = mix( vec3( 0.125, 0.168, 0.255 ), vec3( 0.28, 0.092, 0.032 ), uVolVolcanic );
        dustShadow = mix( dustShadow, dustShadowNight, uVolNight );
        dustLit = mix( dustLit, dustLitNight, uVolNight );

        vec3 snowShadow = mix( vec3( 0.54, 0.66, 0.80 ), vec3( 0.14, 0.20, 0.32 ), uVolNight );
        vec3 snowLit = mix( vec3( 0.95, 0.98, 1.0 ), vec3( 0.44, 0.56, 0.74 ), uVolNight );
        float mpBlizzardSmoke = uVolMountainPass * uVolStorm;
        dustShadow = mix( dustShadow, snowShadow, mpBlizzardSmoke );
        dustLit = mix( dustLit, snowLit, mpBlizzardSmoke );

        vec3 splashShadow = mix( vec3( 0.45, 0.58, 0.64 ), vec3( 0.08, 0.13, 0.22 ), uVolNight );
        vec3 splashLit = mix( vec3( 0.94, 0.98, 1.0 ), vec3( 0.28, 0.38, 0.55 ), uVolNight );

        vec3 baseShadow = mix( dustShadow, splashShadow, uIsSplash );
        vec3 baseLit = mix( dustLit, splashLit, uIsSplash );
        vec3 smokeCol = mix( baseShadow, baseLit, lightMix );
        vec3 dustRimDay = mix( vec3( 1.0, 0.72, 0.38 ), vec3( 0.22, 0.075, 0.045 ), uVolVolcanic );
        vec3 dustRimNight = mix( vec3( 0.22, 0.34, 0.58 ), vec3( 0.56, 0.19, 0.05 ), uVolVolcanic );
        vec3 dustRim = mix( dustRimDay, dustRimNight, uVolNight );
        dustRim = mix( dustRim, mix( vec3( 0.92, 0.97, 1.0 ), vec3( 0.42, 0.58, 0.82 ), uVolNight ), mpBlizzardSmoke );
        smokeCol += mix( dustRim, mix( vec3( 0.92, 0.97, 1.0 ), vec3( 0.36, 0.48, 0.68 ), uVolNight ), uIsSplash ) * ( rimScatter * 0.42 );

        ${VOLUMETRIC_FOG_GLSL}
        smokeCol = mix( smokeCol, volDustCol, volFog );
        float finalAlpha = alpha * ( 1.0 - smoothstep( mix( 0.15, 0.32, uVolStorm * uVolVolcanic ), 0.94, volFog ) );
        if ( finalAlpha < 0.008 ) discard;

        gl_FragColor = vec4( smokeCol, finalAlpha );
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  mat.userData = { skipVolumetricFog: true };
  return mat;
}

/**
 * Animated, slightly shaking volumetric HDR fire shader used identically for
 * oil-drum braziers (mode='oil') and vehicle nitrous exhaust jets (mode='nitro').
 */
export function createAnimatedFireMaterial(mode: 'oil' | 'nitro'): THREE.ShaderMaterial {
  const isNitro = mode === 'nitro';
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSssSunDir: { value: CANYON_SUN_DIR },
      uVolTime: atmosphereUniforms.time,
      uVolGroundY: atmosphereUniforms.groundY,
      uVolFogColor: atmosphereUniforms.fogColor,
      uVolSunFogColor: atmosphereUniforms.sunFogColor,
      uVolStorm: atmosphereUniforms.storm,
      uVolVolcanic: atmosphereUniforms.volcanic,
      uVolNight: atmosphereUniforms.night,
      uVolFreeRoam: atmosphereUniforms.freeRoam,
      uVolMountainPass: atmosphereUniforms.mountainPass,
      uSnowBlend: atmosphereUniforms.snowBlend,
      uInTunnel: atmosphereUniforms.inTunnel,
      uHeadlightPos: atmosphereUniforms.headlightPos,
      uHeadlightDir: atmosphereUniforms.headlightDir,
      uVolPlayerPos: atmosphereUniforms.playerPos,
      uIsNitro: { value: isNitro ? 1.0 : 0.0 },
      uHeatShift: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uVolTime;
      uniform float uIsNitro;
      varying vec2 vFireUv;
      varying vec3 vAtmosWorldPos;
      void main() {
        vFireUv = uv;
        vec4 localOrigin = vec4( 0.0, 0.0, 0.0, 1.0 );
        #ifdef USE_INSTANCING
          localOrigin = instanceMatrix * localOrigin;
        #endif
        vec3 origin = ( modelMatrix * localOrigin ).xyz;
        float phase = fract( sin( dot( origin.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) * 6.2831;
        float freq = mix( 9.5, 22.0, uIsNitro );
        float swayAmp = mix( 0.16, 0.085, uIsNitro ) * ( uv.y * uv.y );
        vec3 pos = position;
        // Organic tip shake while base stays pinned solidly to drum / exhaust tip
        pos.x += ( sin( uVolTime * freq + uv.y * 5.0 + phase ) * 0.72 + sin( uVolTime * ( freq * 1.9 ) + phase * 1.7 ) * 0.28 ) * swayAmp;
        pos.z += cos( uVolTime * ( freq * 1.15 ) + uv.y * 4.2 + phase ) * swayAmp * 0.65;
        float stretch = 1.0 + sin( uVolTime * ( freq * 1.4 ) + phase * 2.1 ) * mix( 0.09, 0.16, uIsNitro ) * uv.y;
        pos.y *= mix( stretch, 1.0, uIsNitro );
        pos.z *= mix( 1.0, stretch, uIsNitro );

        vec4 wp = vec4( pos, 1.0 );
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vAtmosWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSssSunDir;
      uniform float uVolTime;
      uniform float uVolGroundY;
      uniform vec3 uVolFogColor;
      uniform vec3 uVolSunFogColor;
      uniform float uVolStorm;
      uniform float uVolVolcanic;
      uniform float uVolNight;
      uniform float uVolFreeRoam;
      uniform float uVolMountainPass;
      uniform float uSnowBlend;
      uniform float uInTunnel;
      uniform vec3 uHeadlightPos;
      uniform vec3 uHeadlightDir;
      uniform vec3 uVolPlayerPos;
      uniform float uIsNitro;
      uniform float uHeatShift;
      varying vec2 vFireUv;
      varying vec3 vAtmosWorldPos;

      ${STORM_SKY_GLSL}
      float mpTunnelMask( float wz ) {
        if ( wz > -876.0 ) return 0.0;
        float offset = -880.0 - wz;
        float cycleIdx = max( 0.0, floor( ( offset + 40.0 ) / 2240.0 ) );
        float zStart = -880.0 - cycleIdx * 2240.0;
        float zEnd = zStart - 500.0;
        float dStart = zStart - wz;
        float dEnd = wz - zEnd;
        return clamp( smoothstep( -1.5, 11.0, dStart ) * smoothstep( -1.5, 11.0, dEnd ), 0.0, 1.0 );
      }

      float fireHash( vec2 p ) {
        return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
      }

      float fireNoise( vec2 p ) {
        vec2 i = floor( p );
        vec2 f = fract( p );
        vec2 u = f * f * ( 3.0 - 2.0 * f );
        return mix(
          mix( fireHash( i ), fireHash( i + vec2( 1.0, 0.0 ) ), u.x ),
          mix( fireHash( i + vec2( 0.0, 1.0 ) ), fireHash( i + vec2( 1.0, 1.0 ) ), u.x ),
          u.y
        );
      }

      float fireFbm( vec2 p ) {
        float val = 0.0;
        float amp = 0.56;
        for ( int i = 0; i < 4; i++ ) {
          val += amp * fireNoise( p );
          p = mat2( 1.6, 1.2, -1.2, 1.6 ) * p + vec2( 2.1, 7.3 );
          amp *= 0.5;
        }
        return val;
      }

      void main() {
        float v = clamp( vFireUv.y, 0.0, 1.0 );
        float u = ( vFireUv.x - 0.5 ) * 2.0;

        float scrollSpeed = mix( 2.8, 7.6, uIsNitro );
        vec2 noiseUv = vec2( u * mix( 1.8, 1.5, uIsNitro ), v * mix( 2.6, 3.0, uIsNitro ) - uVolTime * scrollSpeed );
        float n1 = fireFbm( noiseUv );
        float n2 = fireFbm( noiseUv * 2.0 + vec2( n1 * 1.15, -uVolTime * scrollSpeed * 0.7 ) );
        float turb = n1 * 0.6 + n2 * 0.4;

        // Tapered flickering tongue silhouette (rounded hot base, licking torn tips)
        float halfWidth = mix( 0.88, 0.14, pow( v, 0.82 ) ) * ( 0.74 + turb * 0.58 );
        float dx = abs( u + ( turb - 0.5 ) * 0.36 * v );
        float widthMask = 1.0 - smoothstep( halfWidth * 0.25, halfWidth, dx );
        float baseSoft = smoothstep( 0.0, mix( 0.12, 0.06, uIsNitro ), v );
        float tipErode = 1.0 - smoothstep( 0.38, 1.0, v + ( 0.5 - turb ) * 0.42 );
        float flame = widthMask * baseSoft * tipErode;
        if ( flame < 0.01 ) discard;

        // HDR > 1.0 emission ramps for rich UnrealBloomPass glow
        float core = pow( clamp( flame * ( 1.0 - v * 0.55 ), 0.0, 1.0 ), 1.7 );

        // Oil drum palette: white-hot yellow core -> roaring orange-amber -> crimson tips
        vec3 oilTip = vec3( 1.15, 0.18, 0.02 );
        vec3 oilMid = vec3( 2.85, 0.92, 0.12 );
        vec3 oilCore = vec3( 4.1, 3.25, 1.35 );
        vec3 oilCol = mix( oilTip, oilMid, smoothstep( 0.05, 0.55, flame ) );
        oilCol = mix( oilCol, oilCore, smoothstep( 0.35, 0.92, core ) );

        // Nitro palette: electric sky-cyan / gold flare using the same shaking fire texture
        vec3 nitroEdge = mix( vec3( 0.22, 1.65, 3.55 ), vec3( 3.25, 1.35, 0.18 ), uHeatShift );
        vec3 nitroCore = mix( vec3( 2.4, 4.2, 4.8 ), vec3( 4.5, 3.8, 1.75 ), uHeatShift * 0.65 );
        vec3 nitroCol = mix( nitroEdge, nitroCore, smoothstep( 0.28, 0.9, core ) );

        vec3 fireCol = mix( oilCol, nitroCol, uIsNitro ) * ( 0.85 + turb * 0.35 ) * mix( 1.0, 1.28, uVolNight );

        ${VOLUMETRIC_FOG_GLSL}
        float fogFade = 1.0 - smoothstep( 0.08, 0.92, volFog );
        float alpha = clamp( flame * 1.18, 0.0, 1.0 ) * fogFade;
        if ( alpha < 0.01 ) discard;

        gl_FragColor = vec4( fireCol * alpha, alpha );
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  mat.userData = { skipVolumetricFog: true };
  return mat;
}
