import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

export interface SunScreenProjectionInput {
  lightWorldDir: THREE.Vector3;
  cameraPosition: THREE.Vector3;
  cameraMatrixWorldInverse: THREE.Matrix4;
  cameraProjectionMatrix: THREE.Matrix4;
  nightBlend: number;
  volcanicBlend: number;
  stormBlend: number;
}

export interface SunScreenProjectionResult {
  uvX: number;
  uvY: number;
  visibility: number;
  rayR: number;
  rayG: number;
  rayB: number;
  volumetricR: number;
  volumetricG: number;
  volumetricB: number;
  sunViewX: number;
  sunViewY: number;
  sunViewZ: number;
}

const _projVec = new THREE.Vector3();
const _viewDir = new THREE.Vector3();
const _rotOnlyMat = new THREE.Matrix4();

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Pure projection & biome-calibrated lighting solver for the Hybrid RT pass.
 * Projects an infinitely distant directional light (sun/moon) into screen UV [0..1]
 * without allocating per-frame objects.
 */
export function computeSunScreenProjection(
  input: SunScreenProjectionInput,
  out?: SunScreenProjectionResult
): SunScreenProjectionResult {
  const night = clamp01(input.nightBlend);
  const volcanic = clamp01(input.volcanicBlend);
  const storm = clamp01(input.stormBlend);

  _projVec.copy(input.lightWorldDir).normalize().multiplyScalar(600).add(input.cameraPosition);
  _projVec.applyMatrix4(input.cameraMatrixWorldInverse);

  const inFrontStrength = smoothstep(80, -90, _projVec.z);

  _projVec.applyMatrix4(input.cameraProjectionMatrix);
  const uvX = _projVec.x * 0.5 + 0.5;
  const uvY = _projVec.y * 0.5 + 0.5;

  const dx = Math.abs(uvX - 0.5);
  const dy = Math.abs(uvY - 0.5);
  const radialOut = Math.max(dx, dy);
  const screenFade = 1 - smoothstep(0.65, 1.45, radialOut);
  // Sandstorm heavily veils distant sun/moon god rays so storm haze stays realistic
  const stormRayAtten = 1 - storm * 0.72;
  const visibility = clamp01(inFrontStrength * screenFade * stormRayAtten);

  _rotOnlyMat.extractRotation(input.cameraMatrixWorldInverse);
  _viewDir.copy(input.lightWorldDir).normalize().applyMatrix4(_rotOnlyMat).normalize();

  let rayR = lerp(1.0, 0.42, night);
  let rayG = lerp(0.76, 0.62, night);
  let rayB = lerp(0.42, 0.96, night);

  rayR = lerp(rayR, lerp(1.0, 0.95, night), volcanic * 0.55);
  rayG = lerp(rayG, lerp(0.56, 0.46, night), volcanic * 0.55);
  rayB = lerp(rayB, lerp(0.28, 0.24, night), volcanic * 0.55);

  const stormDamp = 1 - storm * 0.42;
  rayR *= stormDamp;
  rayG *= stormDamp;
  rayB *= stormDamp;

  let volR = lerp(0.95, 0.22, night);
  let volG = lerp(0.66, 0.36, night);
  let volB = lerp(0.38, 0.68, night);

  volR = lerp(volR, 0.92, volcanic * 0.5);
  volG = lerp(volG, 0.44, volcanic * 0.5);
  volB = lerp(volB, 0.22, volcanic * 0.5);

  if (out) {
    out.uvX = uvX;
    out.uvY = uvY;
    out.visibility = visibility;
    out.rayR = rayR;
    out.rayG = rayG;
    out.rayB = rayB;
    out.volumetricR = volR;
    out.volumetricG = volG;
    out.volumetricB = volB;
    out.sunViewX = _viewDir.x;
    out.sunViewY = _viewDir.y;
    out.sunViewZ = _viewDir.z;
    return out;
  }

  return {
    uvX,
    uvY,
    visibility,
    rayR,
    rayG,
    rayB,
    volumetricR: volR,
    volumetricG: volG,
    volumetricB: volB,
    sunViewX: _viewDir.x,
    sunViewY: _viewDir.y,
    sunViewZ: _viewDir.z,
  };
}

export const HybridRtShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uNear: { value: 0.1 },
    uFar: { value: 1100.0 },
    uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(62 * 0.5)) },
    uAspect: { value: 16 / 9 },
    uTime: { value: 0 },
    uInvViewMatrix: { value: new THREE.Matrix4() },
    uLightUv: { value: new THREE.Vector2(0.55, 0.65) },
    uLightVisibility: { value: 1.0 },
    uRayColor: { value: new THREE.Vector3(1.0, 0.76, 0.42) },
    uVolumetricColor: { value: new THREE.Vector3(0.95, 0.66, 0.38) },
    uSunViewDir: { value: new THREE.Vector3(0.14, 0.55, -0.82) },
    uHeadlightPos: { value: new THREE.Vector3(0, 1.25, -1.9) },
    uHeadlightDir: { value: new THREE.Vector3(0, -0.11, -0.99) },
    uHeadlightActive: { value: 0.0 },
    uCockpit: { value: 0.0 },
    uPuddlesEnabled: { value: 1.0 },
    uVolcanic: { value: 0.0 },
    uNight: { value: 0.0 },
    uStorm: { value: 0.0 },
    uMountainPass: { value: 0.0 },
    uGodRayTint: { value: new THREE.Vector3(1.0, 0.76, 0.42) },
    uGodRayBoost: { value: 1.0 },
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
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uNear;
    uniform float uFar;
    uniform float uTanHalfFov;
    uniform float uAspect;
    uniform float uTime;
    uniform mat4 uInvViewMatrix;
    uniform vec2 uLightUv;
    uniform float uLightVisibility;
    uniform vec3 uRayColor;
    uniform vec3 uVolumetricColor;
    uniform vec3 uSunViewDir;
    uniform vec3 uHeadlightPos;
    uniform vec3 uHeadlightDir;
    uniform float uHeadlightActive;
    uniform float uCockpit;
    uniform float uPuddlesEnabled;
    uniform float uVolcanic;
    uniform float uNight;
    uniform float uStorm;
    uniform float uMountainPass;
    uniform vec3 uGodRayTint;
    uniform float uGodRayBoost;
    varying vec2 vUv;

    float ign(vec2 p) {
      vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
      return fract(magic.z * fract(dot(p, magic.xy)));
    }

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float noise2(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
        mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float fbm2(vec2 p) {
      float v = 0.0;
      float a = 0.52;
      mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 3; i++) {
        v += a * noise2(p);
        p = rot * p * 2.02 + vec2(11.3, 5.7);
        a *= 0.5;
      }
      return v;
    }

    float depthToViewZ(float depth) {
      float zNdc = depth * 2.0 - 1.0;
      return (-2.0 * uNear * uFar) / max(0.0001, (uFar + uNear) - zNdc * (uFar - uNear));
    }

    vec3 reconstructViewPos(vec2 uv, float depth) {
      float viewZ = depthToViewZ(depth);
      float dist = -viewZ;
      vec2 ndc = uv * 2.0 - 1.0;
      return vec3(
        ndc.x * uTanHalfFov * uAspect * dist,
        ndc.y * uTanHalfFov * dist,
        viewZ
      );
    }

    vec2 projectViewToUv(vec3 vp) {
      float invDist = 1.0 / max(0.05, -vp.z);
      float xNdc = (vp.x * invDist) / max(0.001, uTanHalfFov * uAspect);
      float yNdc = (vp.y * invDist) / max(0.001, uTanHalfFov);
      return vec2(xNdc, yNdc) * 0.5 + 0.5;
    }

    vec3 reconstructNormal(vec2 uv, vec3 pC, vec2 texel) {
      float dR = texture2D(tDepth, uv + vec2(texel.x, 0.0)).r;
      float dL = texture2D(tDepth, uv - vec2(texel.x, 0.0)).r;
      float dU = texture2D(tDepth, uv + vec2(0.0, texel.y)).r;
      float dD = texture2D(tDepth, uv - vec2(0.0, texel.y)).r;

      vec3 pR = reconstructViewPos(uv + vec2(texel.x, 0.0), dR);
      vec3 pL = reconstructViewPos(uv - vec2(texel.x, 0.0), dL);
      vec3 pU = reconstructViewPos(uv + vec2(0.0, texel.y), dU);
      vec3 pD = reconstructViewPos(uv - vec2(0.0, texel.y), dD);

      vec3 dx = abs(pR.z - pC.z) < abs(pC.z - pL.z) ? (pR - pC) : (pC - pL);
      vec3 dy = abs(pU.z - pC.z) < abs(pC.z - pD.z) ? (pU - pC) : (pC - pD);
      vec3 n = cross(dx, dy);
      float len = length(n);
      return len > 1e-6 ? n / len : vec3(0.0, 1.0, 0.0);
    }

    // Evaluates irregular, intermittent world-space road puddle patches (x = puddle core, y = damp perimeter)
    vec2 evalWorldPuddle(vec2 xz) {
      vec2 warp = vec2(
        fbm2(xz * 0.14 + vec2(3.1, 7.4)),
        fbm2(xz * 0.14 + vec2(17.9, 2.6))
      ) - 0.5;
      vec2 warped = xz + warp * 5.2;

      // Sparse interval clustering along the canyon track + multi-lobe organic shape
      float intervalGate = smoothstep(0.46, 0.64, fbm2(warped * vec2(0.042, 0.022) + vec2(5.2, 1.9)));
      float localPool = fbm2(warped * 0.24 + vec2(1.7, 9.3));
      float detailCut = fbm2(xz * 0.72 + vec2(4.2, 8.1));

      float shape = intervalGate * localPool * (0.78 + 0.35 * detailCut);
      float core = smoothstep(0.37, 0.44, shape);
      float wetHalo = smoothstep(0.31, 0.42, shape);
      return vec2(core, wetHalo);
    }

    float evalCreviceWater(vec2 uv, vec2 texel, vec3 baseColor, vec2 xz) {
      vec3 cR = texture2D(tDiffuse, uv + vec2(texel.x * 2.0, 0.0)).rgb;
      vec3 cL = texture2D(tDiffuse, uv - vec2(texel.x * 2.0, 0.0)).rgb;
      vec3 cU = texture2D(tDiffuse, uv + vec2(0.0, texel.y * 2.0)).rgb;
      vec3 cD = texture2D(tDiffuse, uv - vec2(0.0, texel.y * 2.0)).rgb;

      float lC = dot(baseColor, vec3(0.2126, 0.7152, 0.0722));
      float lAvg = 0.25 * (
        dot(cR, vec3(0.2126, 0.7152, 0.0722)) +
        dot(cL, vec3(0.2126, 0.7152, 0.0722)) +
        dot(cU, vec3(0.2126, 0.7152, 0.0722)) +
        dot(cD, vec3(0.2126, 0.7152, 0.0722))
      );
      // Dark recessed cracks/crevices vs brighter surrounding sandstone/basalt tiles
      float isDarkCrack = 1.0 - smoothstep(0.05, 0.36, lC);
      float localDepression = smoothstep(0.008, 0.055, lAvg - lC);
      // Restrict crevice pooling to intermittent damp zones so desert sand & basalt stay rough everywhere else
      float dampPatch = smoothstep(0.45, 0.68, fbm2(xz * 0.048 + vec2(8.3, 14.1)));
      return clamp(localDepression * isDarkCrack * dampPatch, 0.0, 1.0);
    }

    float evalTwinHeadlightShaft(vec3 wp, vec3 hlPos, vec3 hlDir, vec3 hlRight, float time) {
      vec3 hlUp = normalize(cross(hlRight, hlDir));
      float total = 0.0;
      for (int h = 0; h < 2; h++) {
        float side = h == 0 ? -1.0 : 1.0;
        vec3 origin = hlPos + hlRight * (side * 0.74);
        // Slightly toe each rally lamp outward so Chase & Cockpit views show distinct twin shafts
        vec3 beamDir = normalize(hlDir + hlRight * (side * 0.095));
        vec3 beamRight = normalize(cross(beamDir, vec3(0.0, 1.0, 0.0)));
        vec3 rel = wp - origin;
        float fwd = dot(rel, beamDir);
        if (fwd <= 0.5 || fwd >= 64.0) continue;

        float distSq = dot(rel, rel);
        float cosTheta = fwd / sqrt(max(0.001, distSq));
        // Focused ~17 deg half-angle beam with bright core & crisp volumetric edges
        float cone = smoothstep(0.954, 0.992, cosTheta);
        if (cone <= 0.001) continue;

        float core = pow(clamp((cosTheta - 0.972) / 0.028, 0.0, 1.0), 1.9);
        float startFade = smoothstep(0.5, 2.8, fwd);
        float endFade = 1.0 - smoothstep(26.0, 62.0, fwd);
        float distAtten = (1.0 / (1.0 + distSq * 0.0042)) * startFade * endFade;

        // Radial crepuscular god-ray spokes + billowing smoke clouds inside each beam
        float rx = dot(rel, beamRight);
        float ry = dot(rel, hlUp);
        float rayAngle = atan(ry, rx);
        float spokePhase = rayAngle * 6.0 + fbm2(vec2(rayAngle * 1.8, fwd * 0.09 - time * 1.15)) * 4.2;
        float raySpokes = 0.30 + 0.70 * pow(0.5 + 0.5 * sin(spokePhase), 1.5);
        float smokeEddy = fbm2(wp.xz * 0.14 + vec2(-time * 1.9, time * 0.55));
        float wispMod = 0.35 + 1.35 * smoothstep(0.22, 0.82, smokeEddy);

        total += (cone * 0.42 + core * 0.88) * distAtten * raySpokes * wispMod;
      }
      return total;
    }

    void main() {
      vec4 baseTex = texture2D(tDiffuse, vUv);
      vec3 color = baseTex.rgb;

      float depth = texture2D(tDepth, vUv).r;
      float rawViewDist = -depthToViewZ(depth);
      bool isSky = rawViewDist > uFar * 0.72 || depth >= 0.99997;

      vec2 fragPx = vUv * uResolution;
      float jitter = ign(fragPx + fract(uTime) * 19.37);
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));

      vec3 viewPos = reconstructViewPos(vUv, min(depth, 0.99995));
      float viewDist = -viewPos.z;
      vec3 viewDir = normalize(viewPos);
      vec3 worldPos = (uInvViewMatrix * vec4(viewPos, 1.0)).xyz;
      vec3 camWorldPos = uInvViewMatrix[3].xyz;
      vec3 worldViewDir = normalize(worldPos - camWorldPos);

      // Distance attenuation inside thick sandstorm so distant reflections/GI never pierce fog clearly
      float stormFogVeil = clamp(uStorm * smoothstep(6.0, 78.0, viewDist) * 0.88, 0.0, 0.94);

      // Never apply interior SSR or strong specular GI inside the cockpit volume
      bool insideCockpit = (uCockpit > 0.5 && viewDist < 4.6) || (viewDist < 1.35);

      // ------------------------------------------------------------------
      // 1. Screen-Space Global Illumination (SSGI) + Contact Micro-AO
      // ------------------------------------------------------------------
      vec3 viewN = vec3(0.0, 1.0, 0.0);
      vec3 worldN = vec3(0.0, 1.0, 0.0);

      if (!isSky && viewDist < 320.0) {
        viewN = reconstructNormal(vUv, viewPos, texel);
        worldN = normalize((uInvViewMatrix * vec4(viewN, 0.0)).xyz);

        vec3 giAccum = vec3(0.0);
        float aoAccum = 0.0;
        float distFade = (1.0 - smoothstep(140.0, 310.0, viewDist)) * (1.0 - stormFogVeil * 0.65);
        float cockpitGiScale = insideCockpit ? 0.0 : 1.0;
        float baseRadius = clamp(0.018 + 2.4 / max(viewDist, 6.0), 0.014, 0.070);

        const float GOLDEN_ANGLE = 2.39996323;
        for (int i = 0; i < 8; i++) {
          float fi = float(i);
          float angle = fi * GOLDEN_ANGLE + jitter * 6.2831853;
          float rad = baseRadius * sqrt((fi + 0.45) / 8.0);
          vec2 sampleUv = vUv + vec2(cos(angle) / uAspect, sin(angle)) * rad;

          if (sampleUv.x <= 0.002 || sampleUv.x >= 0.998 || sampleUv.y <= 0.002 || sampleUv.y >= 0.998) {
            continue;
          }

          float sDepth = texture2D(tDepth, sampleUv).r;
          vec3 sPos = reconstructViewPos(sampleUv, min(sDepth, 0.99995));
          vec3 delta = sPos - viewPos;
          float dLen = length(delta);

          if (dLen > 0.06 && dLen < 26.0) {
            vec3 dir = delta / dLen;
            float nDot = max(dot(viewN, dir), 0.0);
            float rangeAtten = 1.0 - smoothstep(2.0, 24.0, dLen);

            if (-sPos.z <= uFar * 0.72 && sDepth < 0.99997) {
              aoAccum += nDot * rangeAtten;
              vec3 sCol = texture2D(tDiffuse, sampleUv).rgb;
              float sLuma = dot(sCol, vec3(0.2126, 0.7152, 0.0722));
              vec3 bounceCol = sCol / max(1.0, sLuma * 0.68);
              giAccum += bounceCol * nDot * rangeAtten;
            } else {
              giAccum += uVolumetricColor * 0.16 * nDot;
            }
          } else if (-sPos.z > uFar * 0.72 || sDepth >= 0.99997) {
            giAccum += uVolumetricColor * 0.12;
          }
        }

        float ao = 1.0 - clamp((aoAccum / 8.0) * 0.42 * distFade, 0.0, 0.34);
        vec3 indirectBounce = (giAccum / 8.0) * (0.30 + 0.12 * uVolcanic) * distFade * cockpitGiScale;
        color = color * ao + indirectBounce * (0.52 + 0.48 * clamp(color, 0.0, 1.0));

        // ------------------------------------------------------------------
        // 2. Localized Water Puddle & Crevice Reflections (Zero Glassy Sand/Obsidian/Cockpit/Tires!)
        // ------------------------------------------------------------------
        if (!insideCockpit && uPuddlesEnabled > 0.5 && viewDist < 145.0) {
          // Strictly restrict ground puddles & crevice water to flat upward terrain/road pixels
          // Rough canyon walls, rubber tires, and sandy/basalt slopes have low worldN.y and stay matte
          float flatGround = smoothstep(0.80, 0.96, worldN.y);

          if (flatGround > 0.02) {
            vec2 puddleData = evalWorldPuddle(worldPos.xz);
            float puddleCore = puddleData.x * flatGround;
            float wetHalo = puddleData.y * flatGround;

            float creviceWater = 0.0;
            if (viewDist < 62.0 && puddleCore < 0.95) {
              creviceWater = evalCreviceWater(vUv, texel, baseTex.rgb, worldPos.xz) * flatGround;
            }

            // Darken damp sand/basalt halo slightly around puddles & inside wet crevices
            float dampAmount = max(wetHalo, creviceWater * 0.65);
            color *= 1.0 - dampAmount * 0.28 * (1.0 - stormFogVeil);

            float waterMask = clamp(max(puddleCore, creviceWater * 0.85), 0.0, 1.0);
            float distFadeRefl = (1.0 - smoothstep(55.0, 140.0, viewDist)) * (1.0 - stormFogVeil);

            if (waterMask > 0.04 && distFadeRefl > 0.02) {
              // Calm pooled water flattens micro-ripples so reflections inside puddles & cracks stay crisp
              // Note: uInvViewMatrix is camera->world, so row 1 maps world up (0,1,0) into view space
              vec3 viewUp = normalize(vec3(
                uInvViewMatrix[0][1],
                uInvViewMatrix[1][1],
                uInvViewMatrix[2][1]
              ));
              vec3 reflN = normalize(mix(viewN, viewUp, waterMask * 0.88));
              vec3 V = -viewDir;
              float NdotV = clamp(dot(reflN, V), 0.0, 1.0);
              float fresnel = clamp(0.14 + 0.86 * pow(1.0 - NdotV, 3.0), 0.0, 1.0);
              float ssrMask = waterMask * fresnel * 0.78 * distFadeRefl;

              vec3 reflDir = normalize(reflect(viewDir, reflN));
              vec3 hitColor = vec3(0.0);
              float hitWeight = 0.0;
              float stepSize = 1.5;
              vec3 rayPos = viewPos + reflN * 0.14 + reflDir * (0.55 + jitter * 0.55);

              for (int s = 0; s < 10; s++) {
                rayPos += reflDir * stepSize;
                stepSize *= 1.32;
                if (rayPos.z >= -0.25) break;

                vec2 rUv = projectViewToUv(rayPos);
                if (rUv.x < 0.01 || rUv.x > 0.99 || rUv.y < 0.01 || rUv.y > 0.99) {
                  break;
                }

                float sceneDepth = texture2D(tDepth, rUv).r;
                if (-depthToViewZ(sceneDepth) <= uFar * 0.72 && sceneDepth < 0.99997) {
                  float sceneZ = depthToViewZ(sceneDepth);
                  float thickness = (-rayPos.z) - (-sceneZ);
                  if (thickness > 0.0 && thickness < 6.5) {
                    vec3 midPos = rayPos - reflDir * (stepSize * 0.42);
                    vec2 midUv = clamp(projectViewToUv(midPos), 0.005, 0.995);
                    float midDepth = texture2D(tDepth, midUv).r;
                    float midZ = depthToViewZ(midDepth);
                    vec2 finalUv = ((-midPos.z) > (-midZ) && -midZ <= uFar * 0.72) ? midUv : rUv;

                    hitColor = texture2D(tDiffuse, finalUv).rgb;
                    float edgeFade = smoothstep(0.0, 0.12, min(min(finalUv.x, 1.0 - finalUv.x), min(finalUv.y, 1.0 - finalUv.y)));
                    hitWeight = edgeFade;
                    break;
                  }
                }
              }

              if (hitWeight > 0.001) {
                color = mix(color, max(hitColor, color * 0.8), ssrMask * hitWeight);
              } else if (reflDir.y > 0.01) {
                float skyGloss = smoothstep(0.01, 0.42, reflDir.y) * ssrMask * 0.55;
                color += uVolumetricColor * skyGloss;
              }
            }
          }
        }
      }

      // ------------------------------------------------------------------
      // 3. Enhanced Volumetric Lighting + Volumetric Sandstorm Smoke
      // ------------------------------------------------------------------
      float sunAlign = max(dot(viewDir, normalize(uSunViewDir)), 0.0);
      float miePhase = pow(sunAlign, 4.0) * 0.68 + pow(sunAlign, 1.6) * 0.24;
      float opticalDepth = isSky
        ? 0.24 * (1.0 - smoothstep(0.05, 0.45, max(viewDir.y, 0.0)))
        : smoothstep(16.0, 290.0, viewDist) * 0.26;
      float volStrength = opticalDepth * (0.14 + miePhase * (0.34 + 0.12 * uNight)) * (0.35 + 0.65 * uLightVisibility) * (1.0 - uStorm * 0.45);
      color += uVolumetricColor * clamp(volStrength, 0.0, 0.34);

      // True world-space volumetric billowing sandstorm / Alpine Blizzard snow smoke in RT mode
      if (uStorm > 0.01) {
        float maxStormDist = isSky ? 110.0 : min(viewDist, 110.0);
        if (maxStormDist > 2.2) {
          const int STORM_STEPS = 8;
          float smokeAccum = 0.0;
          float stepDist = (maxStormDist - 2.0) / float(STORM_STEPS);
          float windMul = mix(1.0, 1.85, uMountainPass);
          for (int i = 0; i < STORM_STEPS; i++) {
            float d = 2.0 + (float(i) + jitter) * stepDist;
            vec3 wp = camWorldPos + worldViewDir * d;
            float swirl = fbm2(wp.xz * 0.048 + vec2(-uTime * 1.75 * windMul, uTime * 0.52 * windMul) + wp.y * 0.10);
            float fineWisp = fbm2(wp.xz * 0.13 + vec2(-uTime * 2.4 * windMul, -uTime * 0.35));
            float density = mix(swirl, fineWisp, 0.38);
            float heightAtten = exp(-max(0.0, wp.y - camWorldPos.y + 1.2) * mix(0.045, 0.025, uMountainPass));
            smokeAccum += density * heightAtten * stepDist * 0.017;
          }
          float smokeAlpha = clamp((1.0 - exp(-smokeAccum * uStorm * 2.35)) * uStorm, 0.0, 0.84);
          vec3 daySmokeTint = mix(vec3(0.78, 0.49, 0.25), vec3(0.44, 0.15, 0.07), uVolcanic);
          vec3 nightSmokeTint = mix(vec3(0.062, 0.082, 0.132), vec3(0.17, 0.055, 0.03), uVolcanic);
          daySmokeTint = mix(daySmokeTint, vec3(0.84, 0.90, 0.97), uMountainPass);
          nightSmokeTint = mix(nightSmokeTint, vec3(0.14, 0.21, 0.34), uMountainPass);
          vec3 stormSmokeColor = mix(daySmokeTint, nightSmokeTint, uNight) + uVolumetricColor * (0.16 * miePhase * (1.0 - uNight));
          color = mix(color, stormSmokeColor, smokeAlpha);
        }
      }

      // ------------------------------------------------------------------
      // 4. Sun/Moon & Alpine Cinema Crepuscular God Rays (Properly Occluded)
      // ------------------------------------------------------------------
      if (uLightVisibility > 0.01) {
        vec2 toLight = uLightUv - vUv;
        float distToLight = length(toLight);
        float radialEnvelope = 1.0 - smoothstep(0.18, 1.32, distToLight);

        if (radialEnvelope > 0.01) {
          const int GODRAY_SAMPLES = 16;
          vec2 deltaUv = toLight * (0.86 / float(GODRAY_SAMPLES));
          vec2 rayUv = vUv + deltaUv * jitter;
          float illuminationDecay = 1.0;
          vec3 rayAccum = vec3(0.0);
          vec3 activeRayColor = mix(uRayColor, uGodRayTint, uMountainPass);

          for (int i = 0; i < GODRAY_SAMPLES; i++) {
            rayUv += deltaUv;
            if (rayUv.x < 0.0 || rayUv.x > 1.0 || rayUv.y < 0.0 || rayUv.y > 1.0) {
              illuminationDecay *= 0.88;
              continue;
            }
            float rDepth = texture2D(tDepth, rayUv).r;
            float rViewDist = -depthToViewZ(rDepth);
            float skyOpen = max(smoothstep(uFar * 0.56, uFar * 0.74, rViewDist), step(0.99997, rDepth));
            if (skyOpen > 0.005) {
              vec3 skyTap = texture2D(tDiffuse, rayUv).rgb;
              float skyLuma = clamp(dot(skyTap, vec3(0.2126, 0.7152, 0.0722)), 0.15, 2.0);
              rayAccum += mix(activeRayColor, max(skyTap, activeRayColor * 0.72), 0.32) * skyOpen * skyLuma * illuminationDecay;
            }
            illuminationDecay *= 0.915;
          }

          float shaftPower = (0.26 + 0.12 * (1.0 - uNight)) * uLightVisibility * radialEnvelope * (1.0 - uStorm * 0.65) * uGodRayBoost;
          float terrainMask = isSky ? 0.52 : smoothstep(8.0, 52.0, viewDist);
          color += (rayAccum / float(GODRAY_SAMPLES)) * shaftPower * terrainMask;
        }
      }

      // ------------------------------------------------------------------
      // 5. Night-Mode Sandstorm / Blizzard Twin Headlight Volumetric God Rays
      // ------------------------------------------------------------------
      float hlRayPower = uHeadlightActive * uNight * (0.14 + 0.95 * uStorm);
      if (hlRayPower > 0.01) {
        float maxBeamDist = isSky ? 64.0 : min(viewDist, 64.0);
        if (maxBeamDist > 1.4) {
          vec3 hlDir = normalize(uHeadlightDir);
          vec3 hlRight = normalize(cross(hlDir, vec3(0.0, 1.0, 0.0)));
          const int HL_STEPS = 16;
          float startD = uCockpit > 0.5 ? 1.5 : 2.2;
          float span = max(0.5, maxBeamDist - startD);
          float stepD = span / float(HL_STEPS);

          float shaftSum = 0.0;
          for (int i = 0; i < HL_STEPS; i++) {
            float d = startD + (float(i) + jitter) * stepD;
            vec3 wp = camWorldPos + worldViewDir * d;
            float sampleVal = evalTwinHeadlightShaft(wp, uHeadlightPos, hlDir, hlRight, uTime);
            shaftSum += sampleVal * stepD;
          }

          vec3 hlBeamColor = mix(vec3(1.0, 0.84, 0.56), vec3(1.0, 0.74, 0.44), uVolcanic);
          hlBeamColor = mix(hlBeamColor, vec3(0.90, 0.95, 1.0), uMountainPass);
          float beamEnergy = (1.0 - exp(-shaftSum * 0.032 * hlRayPower)) * 0.64;
          vec3 headlightGodRays = hlBeamColor * beamEnergy;
          color += headlightGodRays;
        }
      }

      gl_FragColor = vec4(max(color, vec3(0.0)), baseTex.a);
    }
  `,
};

export class HybridRtPass extends Pass {
  public readonly material: THREE.ShaderMaterial;
  public readonly uniforms: typeof HybridRtShader.uniforms;
  private readonly fsQuad: FullScreenQuad;

  constructor() {
    super();
    this.uniforms = THREE.UniformsUtils.clone(HybridRtShader.uniforms);
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: HybridRtShader.vertexShader,
      fragmentShader: HybridRtShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.material);
    this.needsSwap = true;
  }

  public override setSize(width: number, height: number): void {
    this.uniforms.uResolution.value.set(Math.max(1, width), Math.max(1, height));
    if (height > 0) {
      this.uniforms.uAspect.value = width / height;
    }
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget
  ): void {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.tDepth.value = readBuffer.depthTexture ?? null;

    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) renderer.clear();
    }
    this.fsQuad.render(renderer);
  }

  public override dispose(): void {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}

/**
 * Suspended sandstorm dust motes wrapping seamlessly around the player vehicle.
 * Particles caught inside the buggy's night-mode headlight beams ignite with
 * warm HDR emissive sparkle, pairing with volumetric smoke and headlight god rays.
 */
export class StormDustMotes {
  public readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly positions: Float32Array;
  private readonly driftSpeeds: Float32Array;
  private readonly count: number;

  private static readonly BOX_W = 28;
  private static readonly BOX_H = 4.6;
  private static readonly BOX_D = 48;

  constructor(count = 680) {
    this.count = count;
    this.positions = new Float32Array(count * 3);
    this.driftSpeeds = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const seeds = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      this.positions[i * 3 + 0] = (Math.random() - 0.5) * StormDustMotes.BOX_W;
      this.positions[i * 3 + 1] = 0.18 + Math.random() * StormDustMotes.BOX_H;
      this.positions[i * 3 + 2] = (Math.random() - 0.5) * StormDustMotes.BOX_D;

      // Crosswind canyon gust + light turbulent flutter
      this.driftSpeeds[i * 3 + 0] = 8.5 + Math.random() * 10.5;
      this.driftSpeeds[i * 3 + 1] = (Math.random() - 0.42) * 1.4;
      this.driftSpeeds[i * 3 + 2] = (Math.random() - 0.5) * 3.2;

      sizes[i] = 0.24 + Math.pow(Math.random(), 1.45) * 0.58;
      seeds[i] = Math.random();
    }

    this.geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', posAttr);
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uStorm: { value: 0 },
        uNight: { value: 0 },
        uVolcanic: { value: 0 },
        uMountainPass: { value: 0 },
        uHeadlightPos: { value: new THREE.Vector3() },
        uHeadlightDir: { value: new THREE.Vector3(0, -0.11, -0.99) },
        uHeadlightActive: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uMountainPass;
        varying float vSeed;
        varying float vViewDist;
        varying vec3 vWorldPos;

        void main() {
          vSeed = aSeed;
          vec3 pos = position;
          pos.y += sin(uTime * 2.4 + aSeed * 31.4) * 0.22;
          vec4 wp = modelMatrix * vec4(pos, 1.0);
          vWorldPos = wp.xyz;
          vec4 mv = viewMatrix * wp;
          vViewDist = -mv.z;
          float scaleBoost = mix(1.0, 1.18, uMountainPass);
          gl_PointSize = clamp(aSize * scaleBoost * uPixelRatio * (240.0 / max(1.0, vViewDist)), 1.8, 26.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uStorm;
        uniform float uNight;
        uniform float uVolcanic;
        uniform float uMountainPass;
        uniform vec3 uHeadlightPos;
        uniform vec3 uHeadlightDir;
        uniform float uHeadlightActive;
        varying float vSeed;
        varying float vViewDist;
        varying vec3 vWorldPos;

        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          // Diagonal wind-streaked snow flake elongation in Alpine Blizzard mode
          vec2 shaped = mix(p, vec2((p.x + p.y * 0.45) * 0.72, p.y * 1.45), uMountainPass);
          float r2 = dot(shaped, shaped);
          if (r2 > 1.0) discard;

          float softGlow = exp(-r2 * mix(3.4, 2.8, uMountainPass));
          float core = exp(-r2 * 9.5);

          // Ambient sandstorm dust vs crystalline blizzard snow crystals
          vec3 dayDust = mix(vec3(0.92, 0.72, 0.48), vec3(0.76, 0.36, 0.18), uVolcanic);
          vec3 nightDust = mix(vec3(0.20, 0.28, 0.42), vec3(0.45, 0.18, 0.10), uVolcanic);
          dayDust = mix(dayDust, vec3(0.94, 0.97, 1.0), uMountainPass);
          nightDust = mix(nightDust, vec3(0.55, 0.70, 0.92), uMountainPass);
          vec3 dustColor = mix(dayDust, nightDust, uNight);

          // Emissive illumination when caught in the twin diverging night headlight beams
          vec3 hlDir = normalize(uHeadlightDir);
          vec3 hlRight = normalize(cross(hlDir, vec3(0.0, 1.0, 0.0)));
          float beamHit = 0.0;
          for (int h = 0; h < 2; h++) {
            float side = h == 0 ? -1.0 : 1.0;
            vec3 origin = uHeadlightPos + hlRight * (side * 0.74);
            vec3 beamDir = normalize(hlDir + hlRight * (side * 0.095));
            vec3 rel = vWorldPos - origin;
            float fwd = dot(rel, beamDir);
            if (fwd > 0.4 && fwd < 58.0) {
              float distSq = dot(rel, rel);
              float cosT = fwd / sqrt(max(0.001, distSq));
              float cone = smoothstep(0.89, 0.985, cosT);
              float falloff = 1.0 / (1.0 + distSq * 0.0038);
              beamHit = max(beamHit, cone * falloff);
            }
          }

          float glint = 0.65 + 0.55 * sin(uTime * 5.6 + vSeed * 43.0);
          float emissiveCatch = beamHit * uHeadlightActive * uNight * (1.1 + 2.8 * smoothstep(0.30, 0.92, vSeed)) * glint;
          vec3 beamGlowColor = mix(vec3(1.0, 0.90, 0.62), vec3(1.0, 0.78, 0.46), uVolcanic);
          beamGlowColor = mix(beamGlowColor, vec3(0.95, 0.98, 1.0), uMountainPass);

          vec3 finalCol = dustColor + beamGlowColor * emissiveCatch * (0.85 + 1.65 * core);
          float distFade = smoothstep(1.0, 2.8, vViewDist) * (1.0 - smoothstep(30.0, 52.0, vViewDist));
          float baseAlpha = mix(mix(0.24, 0.09, uNight), mix(0.62, 0.36, uNight), uMountainPass);
          float alpha = softGlow * distFade * uStorm * mix(baseAlpha, 0.98, clamp(emissiveCatch, 0.0, 1.0));

          if (alpha < 0.005) discard;
          gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.96));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.visible = false;
  }

  public update(
    dt: number,
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    stormBlend: number,
    nightBlend: number,
    volcanicBlend: number,
    headlightPos: THREE.Vector3,
    headlightDir: THREE.Vector3,
    headlightActive: number,
    pixelRatio: number,
    simTime: number,
    isMountainPass = false
  ): void {
    const visible = stormBlend > 0.02;
    this.points.visible = visible;
    if (!visible) return;

    const halfW = StormDustMotes.BOX_W * 0.5;
    const minX = anchorX - halfW;
    const minY = anchorY + 0.12;
    const minZ = anchorZ - StormDustMotes.BOX_D * 0.78;
    const w = StormDustMotes.BOX_W;
    const h = StormDustMotes.BOX_H;
    const d = StormDustMotes.BOX_D;
    const mpMul = isMountainPass ? 1.55 : 1.0;

    for (let i = 0; i < this.count; i++) {
      const idx = i * 3;
      let px = this.positions[idx + 0] + this.driftSpeeds[idx + 0] * mpMul * dt;
      let py =
        this.positions[idx + 1] +
        (isMountainPass ? this.driftSpeeds[idx + 1] - 2.9 : this.driftSpeeds[idx + 1]) * dt;
      let pz =
        this.positions[idx + 2] +
        (this.driftSpeeds[idx + 2] + (isMountainPass ? 4.8 : 0)) * dt;

      // Seamless toroidal wrap inside moving volume around the player vehicle
      px = minX + ((((px - minX) % w) + w) % w);
      py = minY + ((((py - minY) % h) + h) % h);
      pz = minZ + ((((pz - minZ) % d) + d) % d);

      this.positions[idx + 0] = px;
      this.positions[idx + 1] = py;
      this.positions[idx + 2] = pz;
    }

    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    const u = this.material.uniforms;
    u.uTime.value = simTime;
    u.uPixelRatio.value = pixelRatio;
    u.uStorm.value = stormBlend;
    u.uNight.value = nightBlend;
    u.uVolcanic.value = volcanicBlend;
    u.uMountainPass.value = isMountainPass ? 1.0 : 0.0;
    u.uHeadlightPos.value.copy(headlightPos);
    u.uHeadlightDir.value.copy(headlightDir);
    u.uHeadlightActive.value = headlightActive;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
