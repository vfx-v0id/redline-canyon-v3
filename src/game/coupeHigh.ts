import * as THREE from 'three';
import type { BuggyRig } from './buggy';
import { tileableFbm2D, tileableRidged2D } from './noise';
import { applyFresnelRim, createAnimatedFireMaterial } from './sss';
import type { ProceduralTextureSet } from './textures';
import type { BuggyLivery } from './types';

// Full wasteland-scale 1980s BMW E24 6-Series coupe dimensions (matches buggy pack road presence)
const WHEEL_R = 0.52;
const WHEEL_W = 0.34;
const FRONT_Z = -1.72;
const REAR_Z = 1.7;
const TRACK_X = 1.14;

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function bakeNormals(height: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const out = img.data;
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx =
        at(x + 1, y - 1) +
        2 * at(x + 1, y) +
        at(x + 1, y + 1) -
        (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const dy =
        at(x - 1, y + 1) +
        2 * at(x, y + 1) +
        at(x + 1, y + 1) -
        (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1.0;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const idx = (y * size + x) * 4;
      out[idx] = THREE.MathUtils.clamp((nx * 0.5 + 0.5) * 255, 0, 255);
      out[idx + 1] = THREE.MathUtils.clamp((ny * 0.5 + 0.5) * 255, 0, 255);
      out[idx + 2] = THREE.MathUtils.clamp((nz * 0.5 + 0.5) * 255, 0, 255);
      out[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeGrayTex(data: Float32Array, size: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const out = img.data;
  for (let i = 0; i < size * size; i++) {
    const v = THREE.MathUtils.clamp(data[i] * 255, 0, 255);
    const idx = i * 4;
    out[idx] = v;
    out[idx + 1] = v;
    out[idx + 2] = v;
    out[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Weathered crimson-rust + tan-ochre primer + scraped silver bare-steel edge patina
 * inspired by the user's 1980s BMW E24 coupe reference.
 */
function createCoupeRustPatinaTextures() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;

  const hField = new Float32Array(size * size);
  const rField = new Float32Array(size * size);
  const mField = new Float32Array(size * size);
  const aoField = new Float32Array(size * size);

  const rand = seededRand(6359);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const pIdx = y * size + x;
      const idx = pIdx * 4;

      const rustMacro = tileableFbm2D(u, v, 3, 4, 173) * 0.5 + 0.5;
      const streak = tileableFbm2D(u * 4.5, v * 0.55, 4, 3, 257) * 0.5 + 0.5;
      const pit = tileableRidged2D(u, v, 8, 3, 389);
      const grain = (rand() - 0.5) * 20;

      const baseMix = THREE.MathUtils.clamp(rustMacro * 0.68 + streak * 0.32, 0, 1);
      let r = THREE.MathUtils.lerp(136, 186, baseMix) + grain;
      let g = THREE.MathUtils.lerp(42, 114, Math.pow(baseMix, 1.35)) + grain * 0.55;
      let b = THREE.MathUtils.lerp(24, 64, Math.pow(baseMix, 1.55)) + grain * 0.35;
      let rough = THREE.MathUtils.lerp(0.84, 0.96, 1 - pit);
      let metal = 0.08;
      let h = 0.36 + pit * 0.28 + grain * 0.004;
      let ao = THREE.MathUtils.lerp(0.58, 1.0, pit);

      if (rustMacro > 0.66) {
        const pt = THREE.MathUtils.clamp((rustMacro - 0.66) / 0.18, 0, 1);
        r = THREE.MathUtils.lerp(r, 202 + grain * 0.6, pt * 0.78);
        g = THREE.MathUtils.lerp(g, 142 + grain * 0.5, pt * 0.78);
        b = THREE.MathUtils.lerp(b, 86 + grain * 0.4, pt * 0.78);
        rough = THREE.MathUtils.lerp(rough, 0.88, pt);
      }

      if (streak < 0.3) {
        const dt = (0.3 - streak) / 0.3;
        r *= 1 - dt * 0.38;
        g *= 1 - dt * 0.46;
        b *= 1 - dt * 0.48;
        ao *= 1 - dt * 0.26;
      }

      if (pit > 0.84 && rustMacro < 0.46) {
        const st = THREE.MathUtils.clamp((pit - 0.84) / 0.14, 0, 1);
        r = THREE.MathUtils.lerp(r, 214, st);
        g = THREE.MathUtils.lerp(g, 218, st);
        b = THREE.MathUtils.lerp(b, 224, st);
        rough = THREE.MathUtils.lerp(rough, 0.22, st);
        metal = THREE.MathUtils.lerp(metal, 0.92, st);
        h = THREE.MathUtils.lerp(h, 0.75, st);
      }

      px[idx] = THREE.MathUtils.clamp(r, 0, 255);
      px[idx + 1] = THREE.MathUtils.clamp(g, 0, 255);
      px[idx + 2] = THREE.MathUtils.clamp(b, 0, 255);
      px[idx + 3] = 255;

      hField[pIdx] = h;
      rField[pIdx] = rough;
      mField[pIdx] = metal;
      aoField[pIdx] = ao;
    }
  }
  ctx.putImageData(img, 0, 0);

  for (let i = 0; i < 65; i++) {
    const sx = rand() * size;
    const sy = rand() * size;
    const len = 12 + rand() * 44;
    const ang = (rand() - 0.5) * 0.45;
    ctx.strokeStyle = rand() > 0.45 ? 'rgba(218, 222, 228, 0.48)' : 'rgba(62, 22, 12, 0.42)';
    ctx.lineWidth = 1.1 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const ao = makeGrayTex(aoField, size);
  ao.channel = 0;

  return {
    map,
    normal: bakeNormals(hField, size, 2.3),
    roughness: makeGrayTex(rField, size),
    metalness: makeGrayTex(mField, size),
    ao,
  };
}

function createLicensePlateTex(text: string): THREE.CanvasTexture {
  const w = 256;
  const h = 96;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#d4d4d0';
  ctx.fillRect(0, 0, w, h);

  const rand = seededRand(2001);
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(90, 62, 42, 0.16)' : 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 8, 1 + rand() * 4);
  }

  ctx.strokeStyle = '#40403c';
  ctx.lineWidth = 5;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  ctx.fillStyle = '#1c1917';
  ctx.font = 'bold 46px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createTaillightTex(): THREE.CanvasTexture {
  const w = 256;
  const h = 96;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#991b1b';
  ctx.fillRect(0, 0, w, h * 0.56);
  ctx.fillStyle = '#d97706';
  ctx.fillRect(0, h * 0.56, w, h * 0.44);

  ctx.fillStyle = '#1c1917';
  ctx.fillRect(0, h * 0.54, w, 4);
  for (let x = 0; x < w; x += 16) {
    ctx.fillStyle = 'rgba(18, 10, 8, 0.25)';
    ctx.fillRect(x, 0, 2, h);
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillRect(w * 0.15, h * 0.12, w * 0.24, h * 0.22);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createWeatheredGlassTex(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = 'rgba(84, 96, 106, 0.48)';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.18, size / 2, size / 2, size * 0.72);
  grad.addColorStop(0, 'rgba(30, 38, 44, 0.08)');
  grad.addColorStop(0.7, 'rgba(165, 174, 180, 0.32)');
  grad.addColorStop(1, 'rgba(215, 222, 226, 0.68)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const rand = seededRand(8812);
  ctx.strokeStyle = 'rgba(235, 240, 245, 0.38)';
  ctx.lineWidth = 1.1;
  for (const [ox, oy] of [
    [16, size - 16],
    [size - 18, size - 18],
  ]) {
    for (let r = 0; r < 8; r++) {
      let cx = ox;
      let cy = oy;
      const a = -Math.PI * 0.5 + (rand() - 0.5) * 1.8;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 5; s++) {
        cx += Math.cos(a + (rand() - 0.5) * 0.4) * (10 + rand() * 14);
        cy += Math.sin(a + (rand() - 0.5) * 0.4) * (10 + rand() * 14);
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCoupeDashTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 192;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#141312';
  ctx.fillRect(0, 0, w, h);

  const warnColors = ['#ef4444', '#f59e0b', '#22c55e', '#38bdf8', '#f59e0b', '#ef4444', '#22c55e', '#e5e7eb'];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 2; col++) {
      ctx.fillStyle = '#262423';
      ctx.fillRect(18 + col * 24, 34 + row * 28, 18, 20);
      ctx.fillStyle = warnColors[row * 2 + col];
      ctx.globalAlpha = 0.55;
      ctx.fillRect(21 + col * 24, 38 + row * 28, 12, 12);
      ctx.globalAlpha = 1;
    }
  }

  const drawDial = (cx: number, cy: number, r: number, ticks: number, redFrom: number, label: string) => {
    ctx.fillStyle = '#090909';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#52525b';
    ctx.lineWidth = 4;
    ctx.stroke();

    const startA = Math.PI * 0.78;
    const sweep = Math.PI * 1.44;
    for (let i = 0; i <= ticks; i++) {
      const t = i / ticks;
      const a = startA + sweep * t;
      const major = i % 2 === 0;
      ctx.strokeStyle = t >= redFrom ? '#ef4444' : '#e5e7eb';
      ctx.lineWidth = major ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - (major ? 18 : 12)), cy + Math.sin(a) * (r - (major ? 18 : 12)));
      ctx.lineTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4));
      ctx.stroke();
    }
    ctx.fillStyle = '#a1a1aa';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, cy + r * 0.44);
  };

  drawDial(128, 102, 46, 10, 0.85, 'FUEL');
  drawDial(264, 98, 72, 16, 0.85, 'KM/H');
  drawDial(422, 98, 72, 16, 0.75, 'RPM');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 20-fin Style-5 turbine alloy wheel built in +X outer-face orientation.
 * `outerSign = -1` mirrors the outer spoke/hub face to -X (left side) cleanly without breaking wheel rotation axis.
 */
function createTurbineWheel(
  outerSign: -1 | 1,
  tireMat: THREE.MeshStandardMaterial,
  dustSidewallMat: THREE.MeshStandardMaterial,
  alloyMat: THREE.MeshStandardMaterial,
  barrelMat: THREE.MeshStandardMaterial,
  rotorMat: THREE.MeshStandardMaterial
): THREE.Group {
  const wheel = new THREE.Group();

  // Tire tread carcass
  const tireGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, WHEEL_W, 28, 1, false);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  wheel.add(tire);

  // Chalk-dusted outer & inner sidewall rings
  const dustSideGeo = new THREE.RingGeometry(WHEEL_R * 0.71, WHEEL_R * 0.99, 28);
  dustSideGeo.rotateY(Math.PI / 2);
  const dustOut = new THREE.Mesh(dustSideGeo, dustSidewallMat);
  dustOut.position.x = outerSign * (WHEEL_W * 0.504);
  const dustIn = new THREE.Mesh(dustSideGeo, dustSidewallMat);
  dustIn.position.x = -outerSign * (WHEEL_W * 0.504);
  wheel.add(dustOut, dustIn);

  // Outer alloy lip & recessed dark wheel barrel
  const lipGeo = new THREE.TorusGeometry(WHEEL_R * 0.7, 0.024, 8, 28);
  lipGeo.rotateY(Math.PI / 2);
  const lipOut = new THREE.Mesh(lipGeo, alloyMat);
  lipOut.position.x = outerSign * (WHEEL_W * 0.48);
  const barrelGeo = new THREE.CylinderGeometry(WHEEL_R * 0.68, WHEEL_R * 0.68, WHEEL_W * 0.92, 24);
  barrelGeo.rotateZ(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, barrelMat);
  const rotorGeo = new THREE.CylinderGeometry(WHEEL_R * 0.48, WHEEL_R * 0.48, 0.045, 16);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = outerSign * (WHEEL_W * 0.14);
  wheel.add(lipOut, barrel, rotor);

  // 20 radiating turbine alloy spokes facing strictly outward (`outerSign`)
  const spokeCount = 20;
  const spokeGeo = new THREE.BoxGeometry(0.036, WHEEL_R * 0.46, 0.02);
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const midR = WHEEL_R * 0.45;
    const spoke = new THREE.Mesh(spokeGeo, alloyMat);
    spoke.position.set(outerSign * (WHEEL_W * 0.45), Math.cos(a) * midR, Math.sin(a) * midR);
    spoke.rotation.x = -a;
    wheel.add(spoke);
  }

  // Stepped alloy center hub cap facing outward
  const capRingGeo = new THREE.CylinderGeometry(WHEEL_R * 0.24, WHEEL_R * 0.26, 0.055, 18);
  capRingGeo.rotateZ(Math.PI / 2);
  const capRing = new THREE.Mesh(capRingGeo, alloyMat);
  capRing.position.x = outerSign * (WHEEL_W * 0.46);
  const capCenterGeo = new THREE.CylinderGeometry(WHEEL_R * 0.13, WHEEL_R * 0.14, 0.07, 14);
  capCenterGeo.rotateZ(Math.PI / 2);
  const capCenter = new THREE.Mesh(capCenterGeo, barrelMat);
  capCenter.position.x = outerSign * (WHEEL_W * 0.475);
  wheel.add(capRing, capCenter);

  return wheel;
}

function addPartTube(
  parent: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
  segs = 8
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, segs);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(mesh);
  return mesh;
}

/**
 * Creates a tapered trapezoidal glass pane in XY plane (bottomW at -halfH, topW at +halfH).
 */
function createTrapezoidGlassGeo(bottomW: number, topW: number, height: number): THREE.ShapeGeometry {
  const halfH = height * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-bottomW * 0.5, -halfH);
  s.lineTo(bottomW * 0.5, -halfH);
  s.lineTo(topW * 0.5, halfH);
  s.lineTo(-topW * 0.5, halfH);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

export function createHighCoupeRig(
  livery: BuggyLivery,
  textures: ProceduralTextureSet,
  isPlayer: boolean
): BuggyRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const patina = createCoupeRustPatinaTextures();
  const plateTex = createLicensePlateTex('AK-2001');
  const tailTex = createTaillightTex();
  const glassTex = createWeatheredGlassTex();
  const dashTex = isPlayer ? createCoupeDashTexture() : null;

  const paintMat = applyFresnelRim(
    new THREE.MeshPhysicalMaterial({
      color: livery.id === 'custom' ? livery.body : '#ffffff',
      map: patina.map,
      normalMap: patina.normal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: patina.roughness,
      metalnessMap: patina.metalness,
      aoMap: patina.ao,
      aoMapIntensity: 1.55,
      envMapIntensity: 0.44,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: livery.id === 'custom' ? 0.36 : 0.16,
      clearcoatRoughness: livery.id === 'custom' ? 0.36 : 0.58,
    }),
    { color: '#ffd58e', intensity: 0.66, power: 2.8 }
  );

  const bareSteelMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#d4d8dd',
      map: textures.rustedSteelMap,
      normalMap: textures.rustedSteelNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.28,
      metalness: 0.88,
      envMapIntensity: 0.78,
    }),
    { color: '#ffe5b8', intensity: 0.72, power: 2.7 }
  );

  const rubberMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#1e1d1c',
      roughness: 0.84,
      metalness: 0.08,
      envMapIntensity: 0.26,
    }),
    { color: '#ffd394', intensity: 0.48, power: 3.1 }
  );

  const grilleDarkMat = new THREE.MeshStandardMaterial({
    color: '#11100f',
    roughness: 0.88,
    metalness: 0.18,
  });

  const chromeMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#e5e7eb',
      roughness: 0.18,
      metalness: 0.94,
      envMapIntensity: 0.95,
    }),
    { color: '#ffffff', intensity: 0.65, power: 2.8 }
  );

  const underRustMat = new THREE.MeshStandardMaterial({
    color: '#6b331d',
    map: patina.map,
    normalMap: patina.normal,
    roughness: 0.94,
    metalness: 0.12,
    envMapIntensity: 0.18,
  });

  const aoCavityMat = new THREE.MeshStandardMaterial({
    color: '#0b0705',
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.04,
  });

  const tireMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#5a5856',
      map: textures.tireTreadMap,
      normalMap: textures.tireTreadNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.18,
    }),
    { color: '#ffcf8a', intensity: 0.52, power: 3.0 }
  );

  const dustSidewallMat = new THREE.MeshStandardMaterial({
    color: '#9c9893',
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.18,
    side: THREE.DoubleSide,
  });

  const alloyWheelMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: '#b4b8bd',
      roughness: 0.34,
      metalness: 0.78,
      envMapIntensity: 0.65,
    }),
    { color: '#ffe5b5', intensity: 0.6, power: 2.9 }
  );

  const glassMat = new THREE.MeshPhysicalMaterial({
    map: glassTex,
    color: '#cad3da',
    roughness: 0.24,
    metalness: 0.12,
    clearcoat: 0.9,
    transparent: true,
    opacity: 0.64,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: '#fef3c7',
    emissiveMap: textures.headlightEmissiveMap,
    emissiveIntensity: isPlayer ? 3.2 : 2.1,
    roughness: 0.12,
    toneMapped: false,
  });

  const amberTurnMat = new THREE.MeshStandardMaterial({
    color: '#ea580c',
    emissive: '#f97316',
    emissiveIntensity: 1.45,
    roughness: 0.24,
    metalness: 0.1,
    toneMapped: false,
  });

  const brakeLights = new THREE.MeshStandardMaterial({
    map: tailTex,
    color: '#ffffff',
    emissive: '#dc2626',
    emissiveMap: textures.taillightEmissiveMap,
    emissiveIntensity: 1.4,
    roughness: 0.25,
    toneMapped: false,
  });

  const plateMat = new THREE.MeshStandardMaterial({
    map: plateTex,
    roughness: 0.58,
    metalness: 0.22,
  });

  // Ground contact shadow matching full buggy footprint
  const shadowGeo = new THREE.PlaneGeometry(4.2, 6.2);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.68,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.y = 0.04;
  root.add(shadowPlane);

  // --- 1. Sculpted E24 Side Flanks with Generous Circular Wheel-Arch Cutouts (Zero Tire Clipping!) ---
  const archR = 0.64; // Clears 0.52m tire even at full +-26 deg front steering lock!
  const sideShape = new THREE.Shape();
  sideShape.moveTo(-2.62, 0.31);
  sideShape.lineTo(-2.36, 0.32);
  sideShape.absarc(FRONT_Z, WHEEL_R, archR, Math.PI * 1.08, -Math.PI * 0.08, true);
  sideShape.lineTo(1.06, 0.32);
  sideShape.absarc(REAR_Z, WHEEL_R, archR, Math.PI * 1.08, -Math.PI * 0.08, true);
  sideShape.lineTo(2.34, 0.37);
  sideShape.lineTo(2.6, 0.53);
  sideShape.lineTo(2.6, 1.07);
  sideShape.lineTo(1.68, 1.09);
  sideShape.lineTo(-0.94, 1.06);
  sideShape.lineTo(-2.56, 0.94);
  sideShape.lineTo(-2.62, 0.64);
  sideShape.closePath();

  // Thin outer body flank skins positioned cleanly OUTBOARD of wheel wells (x = +-1.12 to +-1.17)
  // Wait: at x = +-0.98..1.14 they cover ONLY outside the archR=0.64 circular cutout,
  // while the inner tub sits safely inboard at x = +-0.70 so steering tires NEVER intersect body panels!
  const flankGeo = new THREE.ExtrudeGeometry(sideShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  flankGeo.rotateY(-Math.PI / 2);

  // Flank L: extruded from x=-1.02 to x=-1.14; Flank R: extruded from x=+1.14 to x=+1.02
  const flankL = new THREE.Mesh(flankGeo, paintMat);
  flankL.position.set(-1.02, 0, 0);
  flankL.castShadow = true;
  flankL.receiveShadow = true;

  const flankR = new THREE.Mesh(flankGeo, paintMat);
  flankR.position.set(1.14, 0, 0);
  flankR.castShadow = true;
  flankR.receiveShadow = true;
  bodyGroup.add(flankL, flankR);

  // Inner dark wheel-well tubs recessed far inboard at x = +-0.71 (zero tire contact!) + flared arch lips
  const archLipGeo = new THREE.TorusGeometry(archR + 0.015, 0.032, 8, 22, Math.PI * 1.08);
  archLipGeo.rotateY(Math.PI / 2);
  const wellBackGeo = new THREE.CircleGeometry(archR, 20, -Math.PI * 0.1, Math.PI * 1.2);
  wellBackGeo.rotateY(Math.PI / 2);
  const wellArchDrumGeo = new THREE.CylinderGeometry(
    archR,
    archR,
    0.44,
    20,
    1,
    true,
    -Math.PI * 0.56,
    Math.PI * 1.12
  );
  wellArchDrumGeo.rotateZ(Math.PI / 2);

  for (const side of [-1, 1]) {
    for (const wz of [FRONT_Z, REAR_Z]) {
      const lip = new THREE.Mesh(archLipGeo, bareSteelMat);
      lip.position.set(side * 1.17, WHEEL_R, wz);
      lip.rotation.x = -Math.PI * 0.04;

      const wellDrum = new THREE.Mesh(wellArchDrumGeo, aoCavityMat);
      wellDrum.position.set(side * 0.92, WHEEL_R, wz);

      const wellInnerWall = new THREE.Mesh(wellBackGeo, aoCavityMat);
      wellInnerWall.position.set(side * 0.71, WHEEL_R, wz);
      if (side === -1) wellInnerWall.rotation.y = Math.PI;

      bodyGroup.add(lip, wellDrum, wellInnerWall);
    }

    // Mid-body black rub strip, vertical bare-steel door edges, rocker trim & door handle
    const rub = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.068, 2.34), rubberMat);
    rub.position.set(side * 1.175, 0.74, -0.02);
    const doorEdgeFront = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.7, 0.035), bareSteelMat);
    doorEdgeFront.position.set(side * 1.172, 0.71, -0.94);
    const doorEdgeRear = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.7, 0.035), bareSteelMat);
    doorEdgeRear.position.set(side * 1.172, 0.71, 0.68);
    const rockerTrim = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 2.12), bareSteelMat);
    rockerTrim.position.set(side * 1.17, 0.34, -0.02);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.05, 0.17), rubberMat);
    handle.position.set(side * 1.18, 0.91, 0.5);
    bodyGroup.add(rub, doorEdgeFront, doorEdgeRear, rockerTrim, handle);

    // Side wing mirrors mounted neatly on door front corners
    const mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.06), rubberMat);
    mirrorArm.position.set(side * 1.2, 1.12, -0.72);
    const mirrorHousing = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.11, 0.13), rubberMat);
    mirrorHousing.position.set(side * 1.3, 1.15, -0.71);
    const mirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.085), chromeMat);
    mirrorGlass.position.set(side * 1.3, 1.15, -0.642);
    bodyGroup.add(mirrorArm, mirrorHousing, mirrorGlass);
  }

  // --- 2. Long Sculpted Hood, Cabin Floor & Shark-Nose Front Fascia ---
  // Narrower inboard floor pan (width 1.40 so it stays completely inside x = +-0.70 wheel wells!)
  const floorPan = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 4.7), aoCavityMat);
  floorPan.position.set(0, 0.36, -0.02);
  bodyGroup.add(floorPan);

  // Hood spanning cleanly between flanks & meeting windshield base at z = -0.94, y = 1.04
  const hood = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.14, 1.72), paintMat);
  hood.position.set(0, 1.0, -1.75);
  hood.rotation.x = 0.065;
  hood.castShadow = true;
  hood.receiveShadow = true;
  const hoodSpine = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.036, 1.7), bareSteelMat);
  hoodSpine.position.set(0, 1.078, -1.75);
  hoodSpine.rotation.x = 0.065;
  const hoodLip = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.048, 0.07), bareSteelMat);
  hoodLip.position.set(0, 0.945, -2.57);
  bodyGroup.add(hood, hoodSpine, hoodLip);

  // Twin black louvered cowl vents at base of windshield
  for (const side of [-0.44, 0.44]) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.026, 0.13), grilleDarkMat);
    vent.position.set(side, 1.075, -0.99);
    vent.rotation.x = 0.065;
    bodyGroup.add(vent);
  }

  // Forward-slanted shark-nose upper grille fascia
  const grilleRecess = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.29, 0.14), grilleDarkMat);
  grilleRecess.position.set(0, 0.82, -2.55);
  grilleRecess.rotation.x = 0.15;
  bodyGroup.add(grilleRecess);

  for (let s = 0; s < 4; s++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.018, 0.035), rubberMat);
    slat.position.set(0, 0.73 + s * 0.056, -2.6);
    bodyGroup.add(slat);
  }

  // Twin signature BMW center kidney grilles
  for (const kx of [-0.09, 0.09]) {
    const kFrame = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.3, 0.065), chromeMat);
    kFrame.position.set(kx, 0.83, -2.61);
    kFrame.rotation.x = 0.15;
    const kInner = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.245, 0.07), grilleDarkMat);
    kInner.position.set(kx, 0.83, -2.612);
    kInner.rotation.x = 0.15;
    bodyGroup.add(kFrame, kInner);
    for (let v = -1; v <= 1; v++) {
      const kBar = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.24, 0.075), chromeMat);
      kBar.position.set(kx + v * 0.03, 0.83, -2.615);
      kBar.rotation.x = 0.15;
      bodyGroup.add(kBar);
    }
  }

  // Quad twin round headlights + amber wrap-around corner indicators
  const hlRimGeo = new THREE.TorusGeometry(0.115, 0.02, 8, 18);
  const hlLensGeo = new THREE.CircleGeometry(0.106, 16);
  for (const side of [-1, 1]) {
    for (const hx of [0.55, 0.8]) {
      const rim = new THREE.Mesh(hlRimGeo, chromeMat);
      rim.position.set(side * hx, 0.82, -2.605);
      const lens = new THREE.Mesh(hlLensGeo, headlightMat);
      lens.position.set(side * hx, 0.82, -2.61);
      lens.rotation.y = Math.PI;
      bodyGroup.add(rim, lens);
    }
    const turnLens = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.28), amberTurnMat);
    turnLens.position.set(side * 1.09, 0.81, -2.48);
    bodyGroup.add(turnLens);
  }

  // Ribbed black wrap-around front bumper + chrome top accent
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.145, 0.22), rubberMat);
  frontBumper.position.set(0, 0.61, -2.67);
  frontBumper.castShadow = true;
  const frontBumperChrome = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.034, 0.23), chromeMat);
  frontBumperChrome.position.set(0, 0.66, -2.672);
  bodyGroup.add(frontBumper, frontBumperChrome);
  for (const side of [-1, 1]) {
    const sideBumpF = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.135, 0.5), rubberMat);
    sideBumpF.position.set(side * 1.16, 0.61, -2.46);
    bodyGroup.add(sideBumpF);
  }

  // Deep front chin air dam / lower valance with cooling intake, fog lights & AK-2001 plate
  const chinDam = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.26, 0.19), paintMat);
  chinDam.position.set(0, 0.43, -2.63);
  chinDam.rotation.x = -0.14;
  chinDam.castShadow = true;
  const chinScrape = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.042, 0.2), bareSteelMat);
  chinScrape.position.set(0, 0.31, -2.64);
  const chinVent = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.105, 0.205), grilleDarkMat);
  chinVent.position.set(0, 0.42, -2.635);
  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.165, 0.035), plateMat);
  frontPlate.position.set(0, 0.43, -2.735);
  bodyGroup.add(chinDam, chinScrape, chinVent, frontPlate);
  for (const side of [-1, 1]) {
    const fog = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.045), headlightMat);
    fog.position.set(side * 0.74, 0.43, -2.715);
    bodyGroup.add(fog);
  }

  // --- 3. Roof, Properly Sloped Windshield & Rear Glass (Zero X-Crossing!), Hofmeister Kink ---
  // Roof panel: z = -0.26 to +1.08 (length 1.34), y = 1.62, width 1.66 (x = +-0.83)
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.07, 1.36), paintMat);
  roof.position.set(0, 1.62, 0.41);
  roof.castShadow = true;
  roof.receiveShadow = true;
  const sunroofSeam = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.018, 0.52), aoCavityMat);
  sunroofSeam.position.set(0, 1.655, 0.18);
  const roofTrimL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.036, 1.38), bareSteelMat);
  roofTrimL.position.set(-0.83, 1.63, 0.41);
  const roofTrimR = roofTrimL.clone();
  roofTrimR.position.x = 0.83;
  bodyGroup.add(roof, sunroofSeam, roofTrimL, roofTrimR);

  // Front Windshield: bottom at (z=-0.94, y=1.04) -> top at (z=-0.26, y=1.62)
  // dz = +0.68, dy = +0.58 => length = 0.894, POSITIVE rotation.x = +atan2(0.68, 0.58)
  const wsLen = Math.hypot(0.68, 0.58);
  const windshieldGeo = createTrapezoidGlassGeo(1.94, 1.62, wsLen);
  const windshield = new THREE.Mesh(windshieldGeo, glassMat);
  windshield.position.set(0, 1.33, -0.6);
  windshield.rotation.x = Math.atan2(0.68, 0.58);
  bodyGroup.add(windshield);

  // Rear Window: top at (z=+1.08, y=1.62) -> bottom at (z=+1.68, y=1.06)
  // dz = -0.60, dy = +0.56 => length = 0.821, NEGATIVE rotation.x = -atan2(0.60, 0.56)
  const rwLen = Math.hypot(0.6, 0.56);
  const rearWinGeo = createTrapezoidGlassGeo(1.96, 1.62, rwLen);
  const rearWin = new THREE.Mesh(rearWinGeo, glassMat);
  rearWin.position.set(0, 1.34, 1.38);
  rearWin.rotation.x = -Math.atan2(0.6, 0.56);
  bodyGroup.add(rearWin);

  // A-pillars, C-pillars, B-pillars, Hofmeister Kink, Side Windows & Windshield Wipers
  for (const side of [-1, 1]) {
    addPartTube(
      bodyGroup,
      new THREE.Vector3(side * 0.99, 1.04, -0.94),
      new THREE.Vector3(side * 0.82, 1.62, -0.26),
      0.042,
      bareSteelMat,
      6
    );
    addPartTube(
      bodyGroup,
      new THREE.Vector3(side * 0.82, 1.62, 1.08),
      new THREE.Vector3(side * 0.99, 1.06, 1.68),
      0.056,
      paintMat,
      6
    );
    addPartTube(
      bodyGroup,
      new THREE.Vector3(side * 0.92, 1.06, 0.45),
      new THREE.Vector3(side * 0.83, 1.61, 0.45),
      0.026,
      bareSteelMat,
      6
    );
    addPartTube(
      bodyGroup,
      new THREE.Vector3(side * 0.99, 1.06, 1.44),
      new THREE.Vector3(side * 0.9, 1.24, 1.32),
      0.024,
      bareSteelMat,
      6
    );

    const sideWinShape = new THREE.Shape();
    sideWinShape.moveTo(-0.9, 1.06);
    sideWinShape.lineTo(1.44, 1.06);
    sideWinShape.lineTo(1.32, 1.24);
    sideWinShape.lineTo(1.64, 1.06);
    sideWinShape.lineTo(1.06, 1.6);
    sideWinShape.lineTo(-0.26, 1.6);
    sideWinShape.closePath();
    const sideWinGeo = new THREE.ShapeGeometry(sideWinShape);
    sideWinGeo.rotateY(-Math.PI / 2);
    const sideWin = new THREE.Mesh(sideWinGeo, glassMat);
    sideWin.position.x = side * 0.92;
    bodyGroup.add(sideWin);

    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.022, 0.026), rubberMat);
    wiper.position.set(side * 0.34 - 0.07, 1.08, -0.89);
    wiper.rotation.y = 0.14;
    wiper.rotation.z = -0.06;
    bodyGroup.add(wiper);
  }

  // --- 4. Rear Trunk Deck, Lip Spoiler, Wide Taillights & Ribbed Rear Bumper ---
  const trunkDeck = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.14, 0.94), paintMat);
  trunkDeck.position.set(0, 1.02, 2.13);
  trunkDeck.castShadow = true;
  trunkDeck.receiveShadow = true;

  const trunkLipSpoiler = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.1, 0.17), rubberMat);
  trunkLipSpoiler.position.set(0, 1.12, 2.54);
  trunkLipSpoiler.rotation.x = 0.18;
  trunkLipSpoiler.castShadow = true;

  const rearPanel = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.4, 0.12), paintMat);
  rearPanel.position.set(0, 0.85, 2.57);

  const rearPlateBay = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.24, 0.048), underRustMat);
  rearPlateBay.position.set(0, 0.83, 2.615);
  const rearPlate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.165, 0.036), plateMat);
  rearPlate.position.set(0, 0.83, 2.645);

  const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.24, 0.06), brakeLights);
  tlL.position.set(-0.74, 0.85, 2.625);
  const tlR = tlL.clone();
  tlR.position.x = 0.74;

  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.165, 0.24), rubberMat);
  rearBumper.position.set(0, 0.61, 2.68);
  rearBumper.castShadow = true;
  bodyGroup.add(trunkDeck, trunkLipSpoiler, rearPanel, rearPlateBay, rearPlate, tlL, tlR, rearBumper);

  for (let r = 0; r < 3; r++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(2.43, 0.017, 0.25), aoCavityMat);
    rib.position.set(0, 0.56 + r * 0.048, 2.682);
    bodyGroup.add(rib);
  }
  for (const side of [-1, 1]) {
    const sideBumpR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.155, 0.56), rubberMat);
    sideBumpR.position.set(side * 1.17, 0.61, 2.44);
    bodyGroup.add(sideBumpR);
  }

  // --- 5. Visible Underbody Mechanicals (Differential, Axle Shafts, Muffler & Exhausts) ---
  const diffPumpkin = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), underRustMat);
  diffPumpkin.position.set(0, 0.4, REAR_Z);
  diffPumpkin.castShadow = true;
  const mufflerBox = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.19, 0.48), underRustMat);
  mufflerBox.position.set(-0.22, 0.4, 2.18);
  mufflerBox.rotation.y = 0.12;
  bodyGroup.add(diffPumpkin, mufflerBox);

  for (const side of [-1, 1]) {
    addPartTube(
      bodyGroup,
      new THREE.Vector3(0, 0.4, REAR_Z),
      new THREE.Vector3(side * (TRACK_X - 0.16), WHEEL_R, REAR_Z),
      0.042,
      underRustMat,
      8
    );
    addPartTube(
      bodyGroup,
      new THREE.Vector3(side * 0.54, 0.72, REAR_Z - 0.12),
      new THREE.Vector3(side * (TRACK_X - 0.22), WHEEL_R + 0.05, REAR_Z),
      0.032,
      bareSteelMat,
      6
    );
    addPartTube(
      bodyGroup,
      new THREE.Vector3(side * 0.5, 0.68, FRONT_Z),
      new THREE.Vector3(side * (TRACK_X - 0.22), WHEEL_R + 0.03, FRONT_Z),
      0.032,
      bareSteelMat,
      6
    );
  }

  addPartTube(
    bodyGroup,
    new THREE.Vector3(0.06, 0.39, 2.24),
    new THREE.Vector3(0.45, 0.43, 2.68),
    0.055,
    underRustMat,
    10
  );
  const flames: THREE.Mesh[] = [];
  const flameGeo = new THREE.PlaneGeometry(0.48, 1.65, 1, 6);
  flameGeo.translate(0, 0.825, 0);
  flameGeo.rotateX(Math.PI / 2);
  const flameMat = createAnimatedFireMaterial('nitro');
  const backfireMat = createAnimatedFireMaterial('oil');
  for (const fx of [-0.38, 0.45]) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(fx, 0.43, 2.68);
    flame.renderOrder = 3;
    flame.visible = false;
    const crossCard = new THREE.Mesh(flameGeo, flameMat);
    crossCard.rotation.z = Math.PI / 2;
    crossCard.renderOrder = 3;
    flame.add(crossCard);
    bodyGroup.add(flame);
    flames.push(flame);
  }

  // --- 6. Full Left-Hand-Drive Cockpit Interior ---
  const interiorMat = new THREE.MeshStandardMaterial({
    color: '#23201e',
    roughness: 0.88,
    metalness: 0.08,
  });
  const seatMat = new THREE.MeshStandardMaterial({
    color: '#3b332e',
    roughness: 0.85,
    metalness: 0.06,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: '#171514',
    roughness: 0.72,
    metalness: 0.08,
  });

  const dashUpper = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.16, 0.44), interiorMat);
  dashUpper.position.set(0, 0.98, -0.68);
  const dashLower = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.28, 0.32), aoCavityMat);
  dashLower.position.set(0, 0.77, -0.73);
  bodyGroup.add(dashUpper, dashLower);

  const centerTunnel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 1.64), interiorMat);
  centerTunnel.position.set(0, 0.52, 0.02);
  const centerStack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.26), interiorMat);
  centerStack.position.set(0.02, 0.88, -0.62);
  centerStack.rotation.y = 0.14;
  bodyGroup.add(centerTunnel, centerStack);

  for (let k = -1; k <= 1; k++) {
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.028, 12), leatherMat);
    dial.rotation.x = Math.PI / 2;
    dial.position.set(0.02 + k * 0.085, 0.97, -0.485);
    const dialRing = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 6, 14), chromeMat);
    dialRing.position.set(0.02 + k * 0.085, 0.97, -0.48);
    bodyGroup.add(dial, dialRing);
  }

  const shiftBoot = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.08, 0.15, 8), leatherMat);
  shiftBoot.position.set(0, 0.7, -0.26);
  const shiftCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.018, 10), amberTurnMat);
  shiftCollar.position.set(0, 0.785, -0.26);
  const shiftKnob = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 10), leatherMat);
  shiftKnob.position.set(0, 0.815, -0.26);
  const handbrake = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.044, 0.28), leatherMat);
  handbrake.position.set(0, 0.67, 0.05);
  handbrake.rotation.x = -0.18;
  bodyGroup.add(shiftBoot, shiftCollar, shiftKnob, handbrake);

  const driverSeatParts: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    const sx = side * 0.44;
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.14, 0.56), seatMat);
    cushion.position.set(sx, 0.55, 0.18);
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.64, 0.16), seatMat);
    backrest.position.set(sx, 0.86, 0.42);
    backrest.rotation.x = 0.18;
    const hrPost = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 6), chromeMat);
    hrPost.position.set(sx, 1.19, 0.48);
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.21, 0.12), seatMat);
    headrest.position.set(sx, 1.31, 0.49);
    bodyGroup.add(cushion, backrest, hrPost, headrest);
    if (side === -1) {
      driverSeatParts.push(cushion, backrest, hrPost, headrest);
    }
  }

  let speedoNeedlePivot: THREE.Group | null = null;
  let tachNeedlePivot: THREE.Group | null = null;
  let steeringWheelPivot: THREE.Group | null = null;
  let crossPivot: THREE.Group | null = null;

  const binnacleX = -0.44;
  const binnacleHood = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.2, 0.16), interiorMat);
  binnacleHood.position.set(binnacleX, 1.12, -0.64);
  binnacleHood.rotation.x = -0.14;
  bodyGroup.add(binnacleHood);

  if (dashTex) {
    const dialFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.48, 0.172),
      new THREE.MeshBasicMaterial({ map: dashTex })
    );
    dialFace.position.set(binnacleX, 1.118, -0.555);
    dialFace.rotation.x = -0.14;
    bodyGroup.add(dialFace);

    const needleMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    speedoNeedlePivot = new THREE.Group();
    speedoNeedlePivot.position.set(binnacleX + 0.005, 1.114, -0.548);
    speedoNeedlePivot.rotation.x = -0.14;
    const sn = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.052, 0.003), needleMat);
    sn.position.y = 0.022;
    speedoNeedlePivot.add(sn);

    tachNeedlePivot = new THREE.Group();
    tachNeedlePivot.position.set(binnacleX + 0.15, 1.114, -0.548);
    tachNeedlePivot.rotation.x = -0.14;
    const tn = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.052, 0.003), needleMat);
    tn.position.y = 0.022;
    tachNeedlePivot.add(tn);
    bodyGroup.add(speedoNeedlePivot, tachNeedlePivot);
  }

  addPartTube(
    bodyGroup,
    new THREE.Vector3(binnacleX, 1.01, -0.62),
    new THREE.Vector3(binnacleX, 1.08, -0.38),
    0.026,
    leatherMat,
    8
  );
  steeringWheelPivot = new THREE.Group();
  steeringWheelPivot.position.set(binnacleX, 1.08, -0.35);
  steeringWheelPivot.rotation.x = 0.24;
  bodyGroup.add(steeringWheelPivot);

  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.022, 12, 32), leatherMat);
  const swPad = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.11, 0.028), interiorMat);
  swPad.position.z = -0.014;
  const swBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.014, 8), chromeMat);
  swBadge.rotation.x = Math.PI / 2;
  swBadge.position.z = 0.003;
  steeringWheelPivot.add(swRim, swPad, swBadge);

  for (const [sx, sy, rot] of [
    [-0.1, 0.038, -0.35],
    [0.1, 0.038, 0.35],
    [-0.09, -0.08, 0.72],
    [0.09, -0.08, -0.72],
  ]) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.028, 0.016), interiorMat);
    sp.position.set(sx, sy, -0.012);
    sp.rotation.z = rot;
    steeringWheelPivot.add(sp);
  }

  addPartTube(
    bodyGroup,
    new THREE.Vector3(0, 1.58, -0.34),
    new THREE.Vector3(0, 1.48, -0.38),
    0.011,
    leatherMat
  );
  const rvMirror = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.068, 0.026), leatherMat);
  rvMirror.position.set(0, 1.46, -0.38);
  const rvGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.235, 0.052), chromeMat);
  rvGlass.position.set(0, 1.46, -0.365);
  bodyGroup.add(rvMirror, rvGlass);

  crossPivot = new THREE.Group();
  crossPivot.position.set(0, 1.43, -0.38);
  const cordL = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.14, 4), leatherMat);
  cordL.position.set(-0.014, -0.068, 0);
  cordL.rotation.z = -0.18;
  const cordR = cordL.clone();
  cordR.position.x = 0.014;
  cordR.rotation.z = 0.18;
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.092, 0.012), bareSteelMat);
  crossV.position.y = -0.17;
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.015, 0.012), bareSteelMat);
  crossH.position.y = -0.148;
  crossPivot.add(cordL, cordR, crossV, crossH);
  bodyGroup.add(crossPivot);

  // --- 7. Four 20-Fin Turbine Alloy Wheels (Outer Faces Strictly Outward, Zero Body Clipping) ---
  const frontLeftSteer = new THREE.Group();
  frontLeftSteer.position.set(-TRACK_X, WHEEL_R, FRONT_Z);
  const flWheel = createTurbineWheel(-1, tireMat, dustSidewallMat, alloyWheelMat, grilleDarkMat, bareSteelMat);
  frontLeftSteer.add(flWheel);
  root.add(frontLeftSteer);

  const frontRightSteer = new THREE.Group();
  frontRightSteer.position.set(TRACK_X, WHEEL_R, FRONT_Z);
  const frWheel = createTurbineWheel(1, tireMat, dustSidewallMat, alloyWheelMat, grilleDarkMat, bareSteelMat);
  frontRightSteer.add(frWheel);
  root.add(frontRightSteer);

  const rearLeftSusp = new THREE.Group();
  rearLeftSusp.position.set(-TRACK_X, WHEEL_R, REAR_Z);
  const rlWheel = createTurbineWheel(-1, tireMat, dustSidewallMat, alloyWheelMat, grilleDarkMat, bareSteelMat);
  rearLeftSusp.add(rlWheel);
  root.add(rearLeftSusp);

  const rearRightSusp = new THREE.Group();
  rearRightSusp.position.set(TRACK_X, WHEEL_R, REAR_Z);
  const rrWheel = createTurbineWheel(1, tireMat, dustSidewallMat, alloyWheelMat, grilleDarkMat, bareSteelMat);
  rearRightSusp.add(rrWheel);
  root.add(rearRightSusp);

  const wheels = [flWheel, frWheel, rlWheel, rrWheel];

  let isCockpitView = false;
  const setCockpitView = (active: boolean) => {
    if (isCockpitView === active) return;
    isCockpitView = active;
    for (let i = 0; i < driverSeatParts.length; i++) {
      driverSeatParts[i].visible = !active;
    }
    windshield.visible = !active;
    glassMat.opacity = active ? 0.0 : 0.64;
  };

  let frontSpinAngle = 0;
  let rearSpinAngle = 0;
  let crossSwing = 0;
  let crossVel = 0;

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
    frontSpinAngle -= (speed * dt) / WHEEL_R;
    const rearLinearSpeed = burnoutActive ? Math.max(speed, 44) : speed;
    rearSpinAngle -= (rearLinearSpeed * dt) / WHEEL_R;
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
    // When airborne (groundClearance > 0), suspension extends down and tires stretch vertically.
    // On ground contact, droop returns to 0 and tires return to normal shape.
    const maxDroop = 0.18;
    const droop = THREE.MathUtils.clamp(groundClearance * 0.42, 0, maxDroop);
    frontLeftSteer.position.y = WHEEL_R - droop;
    frontRightSteer.position.y = WHEEL_R - droop;
    rearLeftSusp.position.y = WHEEL_R - droop;
    rearRightSusp.position.y = WHEEL_R - droop;

    const tireStretchY = 1.0 + droop * 0.5;
    const tireScaleXZ = 1.0 - droop * 0.15;
    const impactSquash = Math.max(0, -bounce * 0.3);
    const scaleY = droop > 0.005 ? tireStretchY : 1.0 - impactSquash;
    const scaleXZ = droop > 0.005 ? tireScaleXZ : 1.0 + impactSquash * 0.35;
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
    if (speedoNeedlePivot) {
      const spdNorm = THREE.MathUtils.clamp((speed / 65) * 0.92, 0.05, 1.0);
      speedoNeedlePivot.rotation.z = THREE.MathUtils.damp(
        speedoNeedlePivot.rotation.z,
        THREE.MathUtils.lerp(2.1, -2.1, spdNorm),
        12,
        safeDt
      );
    }
    const stuntRev = revActive || burnoutActive ? revNormalized : 0;
    if (tachNeedlePivot) {
      const revNorm = THREE.MathUtils.clamp(
        Math.max((speed / 54) * 0.85 + (isBoosting ? 0.25 : 0), stuntRev),
        0.08,
        1.0
      );
      tachNeedlePivot.rotation.z = THREE.MathUtils.damp(
        tachNeedlePivot.rotation.z,
        THREE.MathUtils.lerp(2.1, -2.1, revNorm + Math.sin(time * (revActive ? 38 : 22)) * (revActive ? 0.032 : 0.015)),
        16,
        safeDt
      );
    }
    if (crossPivot) {
      const targetSwing = THREE.MathUtils.clamp(
        latAccel !== undefined ? -latAccel * 0.018 : steerAngle * 0.8,
        -0.55,
        0.55
      );
      crossVel += ((targetSwing - crossSwing) * 28 - crossVel * 3.8) * safeDt;
      crossSwing = THREE.MathUtils.clamp(crossSwing + crossVel * safeDt, -0.65, 0.65);
      crossPivot.rotation.z = crossSwing;
      crossPivot.rotation.x = THREE.MathUtils.clamp(pitch * 1.4, -0.35, 0.35);
    }

    brakeLights.emissiveIntensity = isBraking ? 5.2 : 1.4;

    const heightFactor = THREE.MathUtils.clamp(1 - groundClearance / 14, 0.14, 1);
    (shadowPlane.material as THREE.MeshBasicMaterial).opacity = 0.82 * heightFactor;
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
    patina.map.dispose();
    patina.normal.dispose();
    patina.roughness.dispose();
    patina.metalness.dispose();
    patina.ao.dispose();
    plateTex.dispose();
    tailTex.dispose();
    glassTex.dispose();
    dashTex?.dispose();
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
    bodyMaterials: [paintMat],
    accentMaterials: [rubberMat],
    cageMaterial: bareSteelMat,
    shockMaterial: underRustMat,
    numberPlateMat: plateMat,
    numberPlateTex: plateTex,
    cockpitEyeBase: new THREE.Vector3(-0.44, 1.33, 0.08),
    cockpitLookBase: new THREE.Vector3(-0.44, 1.12, -14.0),
    setLivery: (next: BuggyLivery) => {
      if (next.id === 'custom') {
        paintMat.color.set(next.body);
        paintMat.clearcoat = 0.36;
        paintMat.clearcoatRoughness = 0.36;
      } else {
        paintMat.color.set('#ffffff');
        paintMat.clearcoat = 0.16;
        paintMat.clearcoatRoughness = 0.58;
      }
    },
    updateBodyColor: (hex: string) => {
      paintMat.color.set(hex);
      paintMat.clearcoat = 0.36;
      paintMat.clearcoatRoughness = 0.36;
    },
    setCockpitView,
    setBloomEnabled: (enabled: boolean) => {
      brakeLights.emissiveIntensity = enabled ? 1.4 : 0.75;
    },
    updateVisuals,
    dispose,
  };
}
