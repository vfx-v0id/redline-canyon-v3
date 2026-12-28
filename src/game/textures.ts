import * as THREE from 'three';
import { tileableFbm2D, tileableRidged2D } from './noise';

export interface ProceduralTextureSet {
  sandMap: THREE.CanvasTexture;
  sandNormal: THREE.CanvasTexture;
  sandRoughness: THREE.CanvasTexture;
  sandstoneMap: THREE.CanvasTexture;
  sandstoneNormal: THREE.CanvasTexture;
  sandstoneRoughness: THREE.CanvasTexture;
  metalPaintMap: THREE.CanvasTexture;
  metalPaintNormal: THREE.CanvasTexture;
  metalPaintRoughness: THREE.CanvasTexture;
  metalPaintMetalness: THREE.CanvasTexture;
  metalPaintAO: THREE.CanvasTexture;
  rustedSteelMap: THREE.CanvasTexture;
  rustedSteelNormal: THREE.CanvasTexture;
  rustedSteelRoughness: THREE.CanvasTexture;
  rustedSteelMetalness: THREE.CanvasTexture;
  rustedSteelAO: THREE.CanvasTexture;
  tireTreadMap: THREE.CanvasTexture;
  tireTreadNormal: THREE.CanvasTexture;
  tireTreadRoughness: THREE.CanvasTexture;
  tireTreadAO: THREE.CanvasTexture;
  rampMap: THREE.CanvasTexture;
  rampEmissiveMap: THREE.CanvasTexture;
  boostPadMap: THREE.CanvasTexture;
  boostPadEmissiveMap: THREE.CanvasTexture;
  headlightEmissiveMap: THREE.CanvasTexture;
  taillightEmissiveMap: THREE.CanvasTexture;
  nitroEmissiveMap: THREE.CanvasTexture;
  gasWindowEmissiveMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dustPuffMap: THREE.CanvasTexture;
  skyMap: THREE.CanvasTexture;
  sandstormSkyMap: THREE.CanvasTexture;
  sunDiscMap: THREE.CanvasTexture;
  moonDiscMap: THREE.CanvasTexture;
  moonHaloMap: THREE.CanvasTexture;
  asphaltMap: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  lavaMap: THREE.CanvasTexture;
  lavaNormal: THREE.CanvasTexture;
  lavaRoughness: THREE.CanvasTexture;
  lavaEmissiveMap: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function configureTexture(
  tex: THREE.CanvasTexture,
  anisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a seamless toroidal heightfield ([0..1] or arbitrary float scale) into
 * an OpenGL tangent-space RGB normal map using wrapped 3x3 Sobel gradients.
 */
function bakeNormalMapFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const out = img.data;

  const sample = (x: number, y: number): number => {
    const wx = (x + size) % size;
    const wy = (y + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      // 3x3 Sobel derivative (canvas +Y is down, UV +V is up -> ny = +dy)
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      out[idx] = THREE.MathUtils.clamp((nx * 0.5 + 0.5) * 255, 0, 255);
      out[idx + 1] = THREE.MathUtils.clamp((ny * 0.5 + 0.5) * 255, 0, 255);
      out[idx + 2] = THREE.MathUtils.clamp((nz * 0.5 + 0.5) * 255, 0, 255);
      out[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureTexture(new THREE.CanvasTexture(canvas), anisotropy, false, repeatX, repeatY);
}

function createGrayscaleTexture(
  data: Float32Array,
  size: number,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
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
  return configureTexture(new THREE.CanvasTexture(canvas), anisotropy, false, repeatX, repeatY);
}

function createSandTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const rand = seededRandom(4217);
  const imgData = cCtx.createImageData(size, size);
  const pixels = imgData.data;
  const heightField = new Float32Array(size * size);
  const roughField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const ny = v * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const nx = u * Math.PI * 2;
      const pIdx = y * size + x;
      const idx = pIdx * 4;

      // Seamless domain-warped fBM dune noise, wind ripples & sun-baked hardpan fissures
      const warp = tileableFbm2D(u, v, 4, 3, 41);
      const broad = tileableFbm2D(u, v, 3, 4, 107);
      const ridge = tileableRidged2D(u, v, 6, 3, 211) - 0.5;
      const mudCrackField = Math.abs(tileableFbm2D(u, v, 7, 3, 331));
      const crack = mudCrackField < 0.052 ? (0.052 - mudCrackField) / 0.052 : 0;
      const crackSharp = crack * crack;

      const wave1 = Math.sin(ny * 10 + warp * 3.8 + Math.sin(nx * 2) * 0.9);
      const wave2 = Math.sin(ny * 20 - warp * 2.1) * 0.36;
      const grain = (rand() - 0.5) * 0.3;
      const h = broad * 0.4 + ridge * 0.32 + wave1 * 0.25 + wave2 * 0.14 + grain - crackSharp * 0.92;

      heightField[pIdx] = h;
      // Matte sand in crevices/cracks, subtle quartz mineral glint on wind-swept crests
      const quartz = rand() > 0.986 ? -0.34 : 0;
      roughField[pIdx] = THREE.MathUtils.clamp(0.86 - wave1 * 0.08 + crackSharp * 0.14 + quartz, 0.52, 0.98);

      const shade = h * 36 - crackSharp * 32;
      pixels[idx] = THREE.MathUtils.clamp(218 + shade, 0, 255);
      pixels[idx + 1] = THREE.MathUtils.clamp(165 + shade * 0.85, 0, 255);
      pixels[idx + 2] = THREE.MathUtils.clamp(110 + shade * 0.68, 0, 255);
      pixels[idx + 3] = 255;
    }
  }
  cCtx.putImageData(imgData, 0, 0);

  // Stamp mineral pebbles directly into both albedo and heightfield so pebbles catch real directional light
  for (let i = 0; i < 3600; i++) {
    const px = Math.floor(rand() * size);
    const py = Math.floor(rand() * size);
    const r = 0.6 + rand() * 2.1;
    const light = rand() > 0.52;
    cCtx.fillStyle = light
      ? `rgba(250, 228, 192, ${0.24 + rand() * 0.28})`
      : `rgba(112, 62, 32, ${0.22 + rand() * 0.32})`;
    cCtx.beginPath();
    cCtx.arc(px, py, r, 0, Math.PI * 2);
    cCtx.fill();

    const pDelta = light ? 0.22 : -0.18;
    const ri = Math.ceil(r);
    for (let dy = -ri; dy <= ri; dy++) {
      for (let dx = -ri; dx <= ri; dx++) {
        if (dx * dx + dy * dy <= r * r) {
          const wx = (px + dx + size) % size;
          const wy = (py + dy + size) % size;
          heightField[wy * size + wx] += pDelta * (1 - Math.sqrt(dx * dx + dy * dy) / (r + 0.4));
        }
      }
    }
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(colorCanvas), anisotropy, true, 1, 1),
    normal: bakeNormalMapFromHeight(heightField, size, 2.2, anisotropy, 1, 1),
    roughness: createGrayscaleTexture(roughField, size, anisotropy, 1, 1),
  };
}

function createSandstoneTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const rand = seededRandom(8891);
  const imgData = ctx.createImageData(size, size);
  const p = imgData.data;
  const heightField = new Float32Array(size * size);
  const roughField = new Float32Array(size * size);

  const cDark = new THREE.Color('#6b2a19');
  const cMid = new THREE.Color('#b65a34');
  const cWarm = new THREE.Color('#df995e');
  const cTmp = new THREE.Color();

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const pIdx = y * size + x;
      const idx = pIdx * 4;

      const warp = tileableFbm2D(u, v, 4, 3, 307);
      const rockNoise = tileableFbm2D(u, v, 6, 3, 409);
      const fineGrit = tileableFbm2D(u, v, 14, 2, 677);

      // Multi-scale fracture crack networks (carved deep into both normals & albedo crevices)
      const cA = Math.abs(tileableFbm2D(u + warp * 0.08, v, 5, 3, 503));
      const cB = Math.abs(tileableFbm2D(u, v + warp * 0.08, 9, 3, 619));
      const crackA = cA < 0.068 ? (0.068 - cA) / 0.068 : 0;
      const crackB = cB < 0.045 ? (0.045 - cB) / 0.045 : 0;
      const ridgeCrev = tileableRidged2D(u, v, 5, 3, 503);
      const crev = Math.max(
        crackA * crackA * 1.15,
        crackB * crackB * 0.85,
        ridgeCrev < 0.24 ? (0.24 - ridgeCrev) * 2.8 : 0
      );

      // Stepped sedimentary strata ledges
      const strataRaw = Math.sin((v * 14 + warp * 0.48) * Math.PI * 2) * 0.5 + 0.5;
      const strataStep = Math.floor(strataRaw * 5) / 5 + (strataRaw * 5 - Math.floor(strataRaw * 5)) * 0.28;
      const t = THREE.MathUtils.clamp(strataStep * 0.68 + (rockNoise * 0.5 + 0.5) * 0.32, 0, 1);
      if (t < 0.45) {
        cTmp.copy(cDark).lerp(cMid, t / 0.45);
      } else {
        cTmp.copy(cMid).lerp(cWarm, (t - 0.45) / 0.55);
      }

      const darken = THREE.MathUtils.clamp(1 - crev * 0.58, 0.22, 1.0);
      p[idx] = THREE.MathUtils.clamp(cTmp.r * 255 * darken, 0, 255);
      p[idx + 1] = THREE.MathUtils.clamp(cTmp.g * 255 * darken, 0, 255);
      p[idx + 2] = THREE.MathUtils.clamp(cTmp.b * 255 * darken, 0, 255);
      p[idx + 3] = 255;

      // Deep cut heightfield for dramatic tangent-space rock cracks
      heightField[pIdx] =
        (strataStep - 0.5) * 0.85 +
        rockNoise * 0.48 +
        fineGrit * 0.16 -
        crev * 1.35;

      // Wind-polished mineral strata bands slightly smoother; deep cracks chalk matte
      roughField[pIdx] = THREE.MathUtils.clamp(
        0.72 + (1 - strataRaw) * 0.14 + crev * 0.26 + fineGrit * 0.08,
        0.58,
        0.99
      );
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Stamp sharp vertical cliff fracture seams right into both albedo & height buffer
  for (let i = 0; i < 64; i++) {
    let sx = rand() * size;
    let sy = rand() * size;
    const steps = 6 + Math.floor(rand() * 10);
    const width = 1.2 + rand() * 2.2;
    ctx.strokeStyle = `rgba(38, 16, 10, ${0.28 + rand() * 0.34})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    for (let s = 0; s < steps; s++) {
      const nx = sx + (rand() - 0.5) * 16;
      const ny = sy + 12 + rand() * 20;
      ctx.lineTo(nx, ny);
      const dist = Math.ceil(Math.hypot(nx - sx, ny - sy));
      for (let k = 0; k <= dist; k++) {
        const u = k / Math.max(1, dist);
        const cx = Math.floor(THREE.MathUtils.lerp(sx, nx, u));
        const cy = Math.floor(THREE.MathUtils.lerp(sy, ny, u));
        const wr = Math.ceil(width);
        for (let oy = -wr; oy <= wr; oy++) {
          for (let ox = -wr; ox <= wr; ox++) {
            const d = Math.hypot(ox, oy);
            if (d <= width) {
              const wx = (cx + ox + size) % size;
              const wy = (cy + oy + size) % size;
              const falloff = 1 - d / (width + 0.5);
              heightField[wy * size + wx] -= 0.78 * falloff;
              roughField[wy * size + wx] = Math.max(roughField[wy * size + wx], 0.96);
            }
          }
        }
      }
      sx = nx;
      sy = ny;
    }
    ctx.stroke();
  }

  for (let i = 0; i < 2800; i++) {
    const px = rand() * size;
    const py = rand() * size;
    ctx.fillStyle =
      rand() > 0.5
        ? `rgba(255, 220, 180, ${0.06 + rand() * 0.08})`
        : `rgba(40, 16, 10, ${0.08 + rand() * 0.14})`;
    ctx.fillRect(px, py, 1 + rand() * 3, 1 + rand() * 2);
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(canvas), anisotropy, true, 1, 1),
    normal: bakeNormalMapFromHeight(heightField, size, 3.6, anisotropy, 1, 1),
    roughness: createGrayscaleTexture(roughField, size, anisotropy, 1, 1),
  };
}

function createTireTreadTexture(anisotropy: number): {
  map: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  ao: THREE.CanvasTexture;
} {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const heightField = new Float32Array(size * size);
  const roughField = new Float32Array(size * size);
  const aoField = new Float32Array(size * size);

  ctx.fillStyle = '#1f1e1d';
  ctx.fillRect(0, 0, size, size);
  roughField.fill(0.95);
  aoField.fill(0.28); // deep occluded shadow inside dusty tread valleys

  // Knobby off-road chevron blocks with subtle canyon dust in grooves
  const rows = 10;
  const rowH = size / rows;
  for (let i = 0; i < rows; i++) {
    const y0 = Math.floor(i * rowH);
    const valleyEnd = Math.floor(y0 + rowH * 0.34);
    const lugEnd = Math.min(size, Math.floor(y0 + rowH * 0.9));

    // Dusty valley
    ctx.fillStyle = '#5c4636';
    ctx.fillRect(0, y0, size, valleyEnd - y0);

    // Raised rubber lugs
    ctx.fillStyle = '#252423';
    for (let x = 0; x < 4; x++) {
      const bx = Math.floor(x * (size / 4) + (i % 2 === 0 ? 6 : 18));
      ctx.fillRect(bx % size, valleyEnd, 42, lugEnd - valleyEnd);
      for (let py = valleyEnd; py < lugEnd; py++) {
        for (let ox = 0; ox < 42; ox++) {
          const wx = (bx + ox) % size;
          const idx = py * size + wx;
          heightField[idx] = 1.0;
          roughField[idx] = 0.68; // satin rubber lugs vs matte dusty grooves
          const edge = ox < 3 || ox > 38 || py - valleyEnd < 2 || lugEnd - py < 2;
          aoField[idx] = edge ? 0.62 : 1.0;
        }
      }
    }
    ctx.fillStyle = '#2e2c2a';
    ctx.fillRect(0, Math.floor(y0 + rowH * 0.42), size, Math.floor(rowH * 0.16));
  }

  const ao = createGrayscaleTexture(aoField, size, anisotropy, 2, 1);
  ao.channel = 0;
  return {
    map: configureTexture(new THREE.CanvasTexture(canvas), anisotropy, true, 2, 1),
    normal: bakeNormalMapFromHeight(heightField, size, 2.4, anisotropy, 2, 1),
    roughness: createGrayscaleTexture(roughField, size, anisotropy, 2, 1),
    ao,
  };
}

function createRampTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Weathered timber/steel ramp base
  ctx.fillStyle = '#4a3525';
  ctx.fillRect(0, 0, w, h);

  // Plank lines
  ctx.fillStyle = 'rgba(20, 12, 8, 0.35)';
  for (let y = 0; y < h; y += 32) {
    ctx.fillRect(0, y, w, 3);
  }

  // Painted edge hazard rails
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, 20, h);
  ctx.fillRect(w - 20, 0, 20, h);
  ctx.fillStyle = '#1c1917';
  for (let y = 0; y < h; y += 64) {
    ctx.fillRect(0, y, 20, 28);
    ctx.fillRect(w - 20, y + 32, 20, 28);
  }

  // High-visibility forward chevron arrows
  for (let i = 0; i < 4; i++) {
    const cy = 90 + i * 112;
    ctx.strokeStyle = i === 0 ? '#fef3c7' : '#f59e0b';
    ctx.lineWidth = 24;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(46, cy + 48);
    ctx.lineTo(w / 2, cy - 18);
    ctx.lineTo(w - 46, cy + 48);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createRampEmissiveTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  // Subtle glowing amber edge hazard strips
  ctx.fillStyle = '#7c2d12';
  for (let y = 0; y < h; y += 64) {
    ctx.fillRect(4, y + 6, 12, 24);
    ctx.fillRect(w - 16, y + 38, 12, 24);
  }

  // Luminous chevron arrows matching createRampTexture
  for (let i = 0; i < 4; i++) {
    const cy = 90 + i * 112;
    ctx.strokeStyle = i === 0 ? '#fffbeb' : '#fb923c';
    ctx.lineWidth = i === 0 ? 18 : 14;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(46, cy + 48);
    ctx.lineTo(w / 2, cy - 18);
    ctx.lineTo(w - 46, cy + 48);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createBoostPadEmissiveTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  // Outer energy rail borders
  const railGradL = ctx.createLinearGradient(12, 0, 38, 0);
  railGradL.addColorStop(0, '#000000');
  railGradL.addColorStop(0.5, '#38bdf8');
  railGradL.addColorStop(1, '#000000');
  ctx.fillStyle = railGradL;
  ctx.fillRect(12, 16, 26, h - 32);

  const railGradR = ctx.createLinearGradient(w - 38, 0, w - 12, 0);
  railGradR.addColorStop(0, '#000000');
  railGradR.addColorStop(0.5, '#38bdf8');
  railGradR.addColorStop(1, '#000000');
  ctx.fillStyle = railGradR;
  ctx.fillRect(w - 38, 16, 26, h - 32);

  // High-intensity cyan & gold plasma chevrons
  for (let i = 0; i < 4; i++) {
    const cy = 80 + i * 115;
    ctx.strokeStyle = i % 2 === 0 ? '#7dd3fc' : '#fde047';
    ctx.lineWidth = 28;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(42, cy + 52);
    ctx.lineTo(w / 2, cy - 16);
    ctx.lineTo(w - 42, cy + 52);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(54, cy + 48);
    ctx.lineTo(w / 2, cy - 8);
    ctx.lineTo(w - 54, cy + 48);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createHeadlightEmissiveTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.fillStyle = '#2a2216';
  ctx.fillRect(0, 0, size, size);

  const core = ctx.createRadialGradient(c, c, 4, c, c, size * 0.48);
  core.addColorStop(0.0, '#ffffff');
  core.addColorStop(0.32, '#fff7cc');
  core.addColorStop(0.65, '#fcd34d');
  core.addColorStop(0.88, '#92400e');
  core.addColorStop(1.0, '#1f160c');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.48, 0, Math.PI * 2);
  ctx.fill();

  // Concentric fresnel lens grooves & cross-rib filament
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 3;
  for (const r of [18, 34, 48]) {
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(c - 22, c - 4, 44, 8);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createTaillightEmissiveTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#180505';
  ctx.fillRect(0, 0, w, h);

  // Segmented twin horizontal LED rally brake bar clusters
  for (let i = 0; i < 8; i++) {
    const bx = 10 + i * 30;
    const isOuter = i === 0 || i === 7;
    ctx.fillStyle = isOuter ? '#fb923c' : '#ff3b3b';
    ctx.fillRect(bx, 10, 22, h - 20);
    ctx.fillStyle = isOuter ? '#fed7aa' : '#ffd1d1';
    ctx.fillRect(bx + 4, 22, 14, h - 44);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createNitroEmissiveTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#051525';
  ctx.fillRect(0, 0, w, h);

  // Glowing pressurized cyan plasma core gauge strips & vertical sight glass
  for (let y = 52; y <= 190; y += 34) {
    const band = ctx.createLinearGradient(0, y - 10, 0, y + 10);
    band.addColorStop(0, '#0284c7');
    band.addColorStop(0.5, '#e0f2fe');
    band.addColorStop(1, '#0284c7');
    ctx.fillStyle = band;
    ctx.fillRect(0, y - 8, w, 16);
  }

  ctx.fillStyle = '#bae6fd';
  ctx.fillRect(w * 0.44, 34, w * 0.12, 178);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createGasWindowEmissiveTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm tungsten convenience store interior glow behind mullion frames
  const glow = ctx.createLinearGradient(0, 0, 0, h);
  glow.addColorStop(0, '#fb923c');
  glow.addColorStop(0.5, '#fde68a');
  glow.addColorStop(1, '#b45309');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Dark steel window mullions & counter silhouette
  ctx.fillStyle = '#18100a';
  ctx.fillRect(0, 0, w, 10);
  ctx.fillRect(0, h - 14, w, 14);
  ctx.fillRect(w * 0.48, 0, 8, h);

  // Bright neon "OPEN" sign rectangle inside left pane
  ctx.strokeStyle = '#ff4d4d';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 28, 78, 36);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('OPEN', 63, 47);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBoostPadTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Subtle dark track plate
  const plateGrad = ctx.createLinearGradient(0, 0, w, 0);
  plateGrad.addColorStop(0, 'rgba(20, 12, 6, 0)');
  plateGrad.addColorStop(0.12, 'rgba(20, 12, 6, 0.72)');
  plateGrad.addColorStop(0.88, 'rgba(20, 12, 6, 0.72)');
  plateGrad.addColorStop(1, 'rgba(20, 12, 6, 0)');
  ctx.fillStyle = plateGrad;
  ctx.fillRect(0, 0, w, h);

  // Bright cyan-amber turbo chevrons
  for (let i = 0; i < 4; i++) {
    const cy = 80 + i * 115;
    ctx.strokeStyle = i % 2 === 0 ? '#38bdf8' : '#fbbf24';
    ctx.lineWidth = 26;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(42, cy + 52);
    ctx.lineTo(w / 2, cy - 16);
    ctx.lineTo(w - 42, cy + 52);
    ctx.stroke();

    ctx.strokeStyle = '#fefce8';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(54, cy + 48);
    ctx.lineTo(w / 2, cy - 8);
    ctx.lineTo(w - 54, cy + 48);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(26, 12, 4, 0.78)');
  grad.addColorStop(0.55, 'rgba(26, 12, 4, 0.42)');
  grad.addColorStop(0.85, 'rgba(26, 12, 4, 0.12)');
  grad.addColorStop(1, 'rgba(26, 12, 4, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createDustPuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  const rand = seededRandom(773);
  for (let i = 0; i < 6; i++) {
    const ox = size / 2 + (rand() - 0.5) * 32;
    const oy = size / 2 + (rand() - 0.5) * 32;
    const r = 24 + rand() * 24;
    const g = ctx.createRadialGradient(ox, oy, 2, ox, oy, r);
    g.addColorStop(0, 'rgba(244, 206, 160, 0.75)');
    g.addColorStop(0.55, 'rgba(218, 168, 114, 0.45)');
    g.addColorStop(1, 'rgba(218, 168, 114, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(ox, oy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSkyTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Sun-scorched Fury Road wasteland sky with blazing amber-rust horizon at y = 0.5
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#1e3547');
  grad.addColorStop(0.2, '#4a5c66');
  grad.addColorStop(0.36, '#a9744d');
  grad.addColorStop(0.465, '#f09f54');
  grad.addColorStop(0.505, '#e87e3a');
  grad.addColorStop(0.54, '#a84f29');
  grad.addColorStop(0.68, '#8a3e21');
  grad.addColorStop(1.0, '#5e2816');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Blazing low desert sun halo
  const sunX = w * 0.5;
  const sunY = h * 0.445;
  const sunGlow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 260);
  sunGlow.addColorStop(0, 'rgba(255, 248, 220, 0.98)');
  sunGlow.addColorStop(0.12, 'rgba(255, 198, 112, 0.82)');
  sunGlow.addColorStop(0.36, 'rgba(235, 122, 48, 0.36)');
  sunGlow.addColorStop(1, 'rgba(210, 88, 30, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, w, h);

  // Subtle wispy high-altitude desert clouds
  const rand = seededRandom(1204);
  for (let i = 0; i < 32; i++) {
    const cx = rand() * w;
    const cy = h * (0.14 + rand() * 0.28);
    const rw = 50 + rand() * 140;
    const rh = 6 + rand() * 18;
    const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, rw);
    cg.addColorStop(0, 'rgba(255, 240, 220, 0.28)');
    cg.addColorStop(0.6, 'rgba(248, 212, 175, 0.12)');
    cg.addColorStop(1, 'rgba(248, 212, 175, 0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, rh / rw);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, rw, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Seamless 360-degree orangish Mexico-style sandstorm skybox with dramatic layered desert storm clouds
 * filling the visible sky down to the #c7753e canyon dust horizon.
 */
function createSandstormSkyTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const px = img.data;

  const cZenith = new THREE.Color('#6b2a10'); // deep scorched Mexican burnt-umber zenith
  const cMid = new THREE.Color('#c96828'); // saturated Mexico amber-orange sky
  const cHorizon = new THREE.Color('#c7753e'); // matches volumetric dust fog horizon
  const cCloudDark = new THREE.Color('#4a1c0a'); // dark stormy cloud underbellies
  const cCloudWarm = new THREE.Color('#e2863b'); // dusty ochre cloud body
  const cCloudLight = new THREE.Color('#ffd38a'); // sunlit golden cloud ridges
  const tmp = new THREE.Color();

  for (let y = 0; y < h; y++) {
    const v = y / (h - 1); // 0 top .. 0.5 horizon .. 1 bottom
    for (let x = 0; x < w; x++) {
      const u = x / w;

      // Base warm Mexico-amber sky gradient
      if (v < 0.44) {
        const t = v / 0.44;
        tmp.copy(cZenith).lerp(cMid, Math.pow(t, 0.78));
      } else {
        const t = THREE.MathUtils.clamp((v - 0.44) / 0.08, 0, 1);
        tmp.copy(cMid).lerp(cHorizon, t);
      }

      // Wind-sheared billowing storm clouds visible across low-to-upper sky (down to ~2 deg above horizon)
      const windShear = (0.5 - v) * 0.24;
      const warp = tileableFbm2D(u * 3 + windShear, v * 2.2, 3, 3, 409) * 0.18;
      const cloudA = tileableFbm2D(u * 3 + warp + windShear, v * 3.4 - warp * 0.5, 5, 4, 719) * 0.5 + 0.5;
      const cloudB = tileableRidged2D(u * 4 - warp * 0.7, v * 4.2, 4, 3, 991);
      const cloudMix = THREE.MathUtils.clamp(cloudA * 0.62 + cloudB * 0.38, 0, 1);

      // Keep clouds crisp right down near the mesa skyline (only fade in the bottom 1.5 deg seam)
      const skyMask = THREE.MathUtils.smoothstep(v, 0.495, 0.455);
      const bankStrength = THREE.MathUtils.smoothstep(cloudMix, 0.3, 0.78) * skyMask;

      if (cloudMix > 0.55) {
        const lit = THREE.MathUtils.smoothstep(cloudMix, 0.55, 0.86);
        tmp.lerp(cCloudWarm, bankStrength * 0.45);
        tmp.lerp(cCloudLight, lit * 0.72 * skyMask);
      } else {
        const shade = THREE.MathUtils.smoothstep(0.55 - cloudMix, 0.0, 0.36);
        tmp.lerp(cCloudDark, shade * 0.68 * skyMask);
      }

      // Diffused warm solar haze behind the storm clouds (centered near u=0.5, v=0.41)
      const du = Math.min(Math.abs(u - 0.5), 1 - Math.abs(u - 0.5));
      const dv = v - 0.41;
      const sunD = Math.hypot(du * 2.2, dv * 1.6);
      const sunGlow = Math.exp(-sunD * 3.8) * 0.42;
      tmp.lerp(cCloudLight, sunGlow * skyMask);

      // Ground hemisphere locks cleanly to horizon dust color
      if (v > 0.495) {
        const gT = THREE.MathUtils.clamp((v - 0.495) / 0.04, 0, 1);
        tmp.lerp(cHorizon, gT);
      }

      const idx = (y * w + x) * 4;
      px[idx] = THREE.MathUtils.clamp(tmp.r * 255, 0, 255);
      px[idx + 1] = THREE.MathUtils.clamp(tmp.g * 255, 0, 255);
      px[idx + 2] = THREE.MathUtils.clamp(tmp.b * 255, 0, 255);
      px[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

export function createNumberPlateTexture(num: string, bgHex: string, fgHex: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = fgHex;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = bgHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, size - 16, size - 16);

  ctx.fillStyle = '#18181b';
  ctx.font = 'bold 68px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(num, size / 2, size / 2 + 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSunDiscTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Soft wide atmospheric wasteland haze halo
  const halo = ctx.createRadialGradient(c, c, size * 0.14, c, c, size * 0.5);
  halo.addColorStop(0.0, 'rgba(255, 224, 152, 0.92)');
  halo.addColorStop(0.28, 'rgba(255, 168, 76, 0.48)');
  halo.addColorStop(0.58, 'rgba(232, 102, 34, 0.18)');
  halo.addColorStop(1.0, 'rgba(210, 72, 20, 0.0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // Crisp glowing solar disc core
  const disc = ctx.createRadialGradient(c, c, 0, c, c, size * 0.22);
  disc.addColorStop(0.0, 'rgba(255, 253, 240, 1.0)');
  disc.addColorStop(0.76, 'rgba(255, 232, 168, 0.98)');
  disc.addColorStop(0.92, 'rgba(255, 178, 86, 0.85)');
  disc.addColorStop(1.0, 'rgba(255, 140, 48, 0.0)');
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.22, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createMoonDiscTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const radius = size * 0.24;

  // Faint earthshine disc on shadowed side
  ctx.clearRect(0, 0, size, size);
  const earthshine = ctx.createRadialGradient(c, c, radius * 0.2, c, c, radius);
  earthshine.addColorStop(0.0, 'rgba(30, 44, 72, 0.34)');
  earthshine.addColorStop(0.88, 'rgba(42, 62, 100, 0.24)');
  earthshine.addColorStop(1.0, 'rgba(110, 148, 210, 0.0)');
  ctx.fillStyle = earthshine;
  ctx.beginPath();
  ctx.arc(c, c, radius, 0, Math.PI * 2);
  ctx.fill();

  // Build luminous crescent moon on a dedicated layer
  const moonLayer = document.createElement('canvas');
  moonLayer.width = size;
  moonLayer.height = size;
  const mctx = moonLayer.getContext('2d')!;

  const discGrad = mctx.createRadialGradient(
    c - radius * 0.28,
    c - radius * 0.14,
    radius * 0.08,
    c,
    c,
    radius
  );
  discGrad.addColorStop(0.0, 'rgba(248, 252, 255, 1.0)');
  discGrad.addColorStop(0.62, 'rgba(220, 234, 252, 0.98)');
  discGrad.addColorStop(0.92, 'rgba(170, 198, 240, 0.92)');
  discGrad.addColorStop(1.0, 'rgba(140, 178, 230, 0.0)');
  mctx.fillStyle = discGrad;
  mctx.beginPath();
  mctx.arc(c, c, radius, 0, Math.PI * 2);
  mctx.fill();

  // Subtle lunar mare mottling inside the disc
  mctx.globalCompositeOperation = 'source-atop';
  const rand = seededRandom(4099);
  for (let i = 0; i < 24; i++) {
    const x = c - radius * 0.85 + rand() * radius * 1.4;
    const y = c - radius * 0.85 + rand() * radius * 1.7;
    const r = radius * (0.06 + rand() * 0.16);
    const crater = mctx.createRadialGradient(x, y, 0, x, y, r);
    crater.addColorStop(0.0, `rgba(125, 148, 185, ${0.08 + rand() * 0.12})`);
    crater.addColorStop(1.0, 'rgba(125, 148, 185, 0.0)');
    mctx.fillStyle = crater;
    mctx.beginPath();
    mctx.arc(x, y, r, 0, Math.PI * 2);
    mctx.fill();
  }

  // Carve crisp half-crescent shadow cutout
  mctx.globalCompositeOperation = 'destination-out';
  const cutX = c + radius * 0.56;
  const cutY = c - radius * 0.16;
  const cutGrad = mctx.createRadialGradient(cutX, cutY, radius * 0.72, cutX, cutY, radius * 0.98);
  cutGrad.addColorStop(0.0, 'rgba(0, 0, 0, 1.0)');
  cutGrad.addColorStop(0.92, 'rgba(0, 0, 0, 0.95)');
  cutGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  mctx.fillStyle = cutGrad;
  mctx.beginPath();
  mctx.arc(cutX, cutY, radius * 0.98, 0, Math.PI * 2);
  mctx.fill();

  // Soft outer rim glow around the lit crescent
  ctx.save();
  ctx.shadowColor = 'rgba(166, 206, 255, 0.85)';
  ctx.shadowBlur = 24;
  ctx.drawImage(moonLayer, 0, 0);
  ctx.restore();
  ctx.drawImage(moonLayer, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createMoonHaloTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);
  const halo = ctx.createRadialGradient(c, c, size * 0.06, c, c, size * 0.5);
  halo.addColorStop(0.0, 'rgba(205, 226, 255, 0.65)');
  halo.addColorStop(0.24, 'rgba(128, 168, 232, 0.30)');
  halo.addColorStop(0.55, 'rgba(64, 102, 174, 0.11)');
  halo.addColorStop(1.0, 'rgba(24, 48, 96, 0.0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Seamless PBR weathered vehicle paint with sharp paint / bare-chrome-edge / matte-rust split & AO map
function createWeatheredPaintTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  metalness: THREE.CanvasTexture;
  ao: THREE.CanvasTexture;
} {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;
  const cData = cCtx.createImageData(size, size);
  const cp = cData.data;

  const heightField = new Float32Array(size * size);
  const roughField = new Float32Array(size * size);
  const metalField = new Float32Array(size * size);
  const aoField = new Float32Array(size * size);
  aoField.fill(1.0);

  const rand = seededRandom(7331);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const pIdx = y * size + x;
      const idx = pIdx * 4;

      const fadeNoise = tileableFbm2D(u, v, 3, 3, 601);
      const rustBase = tileableFbm2D(u, v, 4, 4, 709) * 0.5 + 0.5;
      const rustRidge = tileableRidged2D(u, v, 6, 3, 811);
      const rustMask = rustBase * 0.65 + (1 - rustRidge) * 0.35;

      const streak = tileableFbm2D(u * 3.0, v * 0.5, 4, 2, 919);
      const grime = Math.max(0, streak - 0.12) * 0.48;

      // Intact painted clearcoat metal panel
      let r = 242 + fadeNoise * 14 - grime * 56;
      let g = 238 + fadeNoise * 12 - grime * 64;
      let b = 230 + fadeNoise * 10 - grime * 76;
      let rough = 0.24 + Math.max(0, fadeNoise) * 0.14 + grime * 0.38;
      let metal = 0.34 - grime * 0.16;
      let h = 0.55 + fadeNoise * 0.06;

      if (rustMask > 0.62) {
        // Heavily pitted oxidized iron rust (ultra-matte dielectric, zero chrome sheen!)
        const rt = THREE.MathUtils.clamp((rustMask - 0.62) / 0.22, 0, 1);
        const pitted = (rand() - 0.5) * 32;
        r = THREE.MathUtils.lerp(r, 146 + pitted, rt * 0.94);
        g = THREE.MathUtils.lerp(g, 66 + pitted * 0.48, rt * 0.94);
        b = THREE.MathUtils.lerp(b, 28 + pitted * 0.28, rt * 0.94);
        rough = THREE.MathUtils.lerp(rough, 0.97, rt);
        metal = THREE.MathUtils.lerp(metal, 0.05, rt);
        h = THREE.MathUtils.lerp(h, 0.14 + pitted * 0.006, rt);
      } else if (rustMask > 0.56) {
        // Exposed bare steel / bright chrome paint-chip lip ringing every rust patch!
        r = 232;
        g = 232;
        b = 236;
        rough = 0.16;
        metal = 0.96;
        h = 0.72;
      }

      const micro = (rand() - 0.5) * 8;
      cp[idx] = THREE.MathUtils.clamp(r + micro, 0, 255);
      cp[idx + 1] = THREE.MathUtils.clamp(g + micro * 0.9, 0, 255);
      cp[idx + 2] = THREE.MathUtils.clamp(b + micro * 0.8, 0, 255);
      cp[idx + 3] = 255;

      roughField[pIdx] = THREE.MathUtils.clamp(rough, 0.12, 0.99);
      metalField[pIdx] = THREE.MathUtils.clamp(metal, 0.02, 1.0);
      heightField[pIdx] = h;
      // Darken AO inside rust cavities, grime streaks & recessed panel margins
      const edgeDist = Math.min(u, 1 - u, v, 1 - v, Math.abs(u - 0.5), Math.abs(v - 0.5));
      const seamAO = edgeDist < 0.045 ? THREE.MathUtils.lerp(0.38, 1.0, edgeDist / 0.045) : 1.0;
      const rustAO = rustMask > 0.62 ? THREE.MathUtils.lerp(1.0, 0.48, THREE.MathUtils.clamp((rustMask - 0.62) / 0.22, 0, 1)) : 1.0;
      const grimeAO = 1.0 - grime * 0.42;
      aoField[pIdx] = THREE.MathUtils.clamp(seamAO * rustAO * grimeAO, 0.14, 1.0);
    }
  }
  cCtx.putImageData(cData, 0, 0);

  // Welded panel seams carved deeply into normal map + bare chrome scratches
  cCtx.strokeStyle = 'rgba(28, 16, 12, 0.58)';
  cCtx.lineWidth = 2;
  for (const pos of [0, 256]) {
    cCtx.beginPath();
    cCtx.moveTo(pos, 0);
    cCtx.lineTo(pos, size);
    cCtx.moveTo(0, pos);
    cCtx.lineTo(size, pos);
    cCtx.stroke();

    for (let k = 0; k < size; k++) {
      for (let w = -1; w <= 1; w++) {
        const px = (pos + w + size) % size;
        const py = (pos + w + size) % size;
        heightField[k * size + px] = 0.04;
        heightField[py * size + k] = 0.04;
        roughField[k * size + px] = 0.92;
        roughField[py * size + k] = 0.92;
        aoField[k * size + px] = 0.12; // deep dark seam crease
        aoField[py * size + k] = 0.12;
      }
    }
  }

  // Deep chrome-exposing rock scratches across paint
  for (let i = 0; i < 48; i++) {
    const sx = rand() * size;
    const sy = rand() * size;
    const len = 18 + rand() * 88;
    const ang = (rand() - 0.5) * 0.55;
    const isChromeScratch = rand() > 0.35;
    cCtx.strokeStyle = isChromeScratch ? 'rgba(232, 236, 240, 0.65)' : 'rgba(92, 38, 18, 0.52)';
    cCtx.lineWidth = 0.9 + rand() * 1.4;
    cCtx.beginPath();
    cCtx.moveTo(sx, sy);
    cCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    cCtx.stroke();

    const steps = Math.ceil(len);
    for (let s = 0; s <= steps; s++) {
      const wx = (Math.floor(sx + Math.cos(ang) * s) + size) % size;
      const wy = (Math.floor(sy + Math.sin(ang) * s) + size) % size;
      const pIdx = wy * size + wx;
      heightField[pIdx] = 0.28;
      if (isChromeScratch) {
        roughField[pIdx] = 0.14;
        metalField[pIdx] = 0.98;
      } else {
        roughField[pIdx] = 0.96;
        metalField[pIdx] = 0.06;
      }
    }
  }

  // Raised gleaming metal rivets along panel borders
  for (let k = 16; k < size; k += 32) {
    for (const s of [10, 246, 266, 502]) {
      cCtx.fillStyle = 'rgba(218, 214, 206, 0.85)';
      cCtx.beginPath();
      cCtx.arc(s, k, 2.8, 0, Math.PI * 2);
      cCtx.fill();

      for (let oy = -5; oy <= 5; oy++) {
        for (let ox = -5; ox <= 5; ox++) {
          const d = Math.hypot(ox, oy);
          const wx = (s + ox + size) % size;
          const wy = (k + oy + size) % size;
          const pIdx = wy * size + wx;
          if (d <= 3.1) {
            heightField[pIdx] = 1.25 - d * 0.22;
            roughField[pIdx] = 0.16;
            metalField[pIdx] = 0.98;
          } else if (d <= 5.2) {
            // Subtle contact AO shadow ring around every raised rivet head
            aoField[pIdx] = Math.min(aoField[pIdx], THREE.MathUtils.lerp(0.32, 1.0, (d - 3.1) / 2.1));
          }
        }
      }
    }
  }

  const ao = createGrayscaleTexture(aoField, size, anisotropy, 1, 1);
  ao.channel = 0;
  return {
    map: configureTexture(new THREE.CanvasTexture(cCanvas), anisotropy, true, 1, 1),
    normal: bakeNormalMapFromHeight(heightField, size, 2.6, anisotropy, 1, 1),
    roughness: createGrayscaleTexture(roughField, size, anisotropy, 1, 1),
    metalness: createGrayscaleTexture(metalField, size, anisotropy, 1, 1),
    ao,
  };
}

// High-contrast PBR steel textures splitting mirror-polished CHROME from pitted matte RUST
function createRustedSteelTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  metalness: THREE.CanvasTexture;
  ao: THREE.CanvasTexture;
} {
  const size = 256;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;
  const cData = cCtx.createImageData(size, size);
  const cp = cData.data;

  const heightField = new Float32Array(size * size);
  const roughField = new Float32Array(size * size);
  const metalField = new Float32Array(size * size);
  const aoField = new Float32Array(size * size);

  const rand = seededRandom(9941);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const pIdx = y * size + x;
      const idx = pIdx * 4;

      const n = tileableFbm2D(u, v, 4, 4, 1103) * 0.5 + 0.5;
      const ridge = tileableRidged2D(u, v, 6, 3, 1201);
      const pit = (rand() - 0.5) * 30;
      // Directional brushed chrome micro-streaks
      const brush = tileableFbm2D(u * 12, v * 1.2, 3, 2, 1307) * 0.14;

      // Crisp threshold splitting bright mirror chrome (0) vs heavy oxidized rust crust (1)
      const rt = THREE.MathUtils.clamp((n - 0.44) * 3.2, 0, 1);

      const chromeV = 224 + (ridge - 0.5) * 28 + brush * 120;
      const rustR = 148 + pit;
      const rustG = 62 + pit * 0.42;
      const rustB = 26 + pit * 0.25;

      cp[idx] = THREE.MathUtils.clamp(THREE.MathUtils.lerp(chromeV, rustR, rt), 0, 255);
      cp[idx + 1] = THREE.MathUtils.clamp(THREE.MathUtils.lerp(chromeV * 0.99, rustG, rt), 0, 255);
      cp[idx + 2] = THREE.MathUtils.clamp(THREE.MathUtils.lerp(chromeV * 0.98, rustB, rt), 0, 255);
      cp[idx + 3] = 255;

      // Sharp roughness split: mirror chrome (0.10) vs flat chalky rust (0.97)
      roughField[pIdx] = THREE.MathUtils.clamp(THREE.MathUtils.lerp(0.11, 0.97, rt) + brush * 0.25 * (1 - rt), 0.08, 0.99);
      // Sharp metalness split: pure conductor chrome (0.99) vs dielectric iron-oxide rust (0.05)
      metalField[pIdx] = THREE.MathUtils.clamp(THREE.MathUtils.lerp(0.99, 0.05, rt), 0.02, 1.0);
      // Heightfield: smooth raised brushed chrome vs deeply pitted corroded craters
      heightField[pIdx] = THREE.MathUtils.lerp(0.86 + brush * 0.35, 0.24 + pit * 0.011, rt);
      // Deep AO darkening in pitted corroded rust pockets vs clean bright raised chrome
      aoField[pIdx] = THREE.MathUtils.clamp(THREE.MathUtils.lerp(1.0, 0.36 + (pit < 0 ? pit * 0.008 : 0), rt), 0.18, 1.0);
    }
  }
  cCtx.putImageData(cData, 0, 0);

  const ao = createGrayscaleTexture(aoField, size, anisotropy, 1, 1);
  ao.channel = 0;
  return {
    map: configureTexture(new THREE.CanvasTexture(cCanvas), anisotropy, true, 1, 1),
    normal: bakeNormalMapFromHeight(heightField, size, 2.8, anisotropy, 1, 1),
    roughness: createGrayscaleTexture(roughField, size, anisotropy, 1, 1),
    metalness: createGrayscaleTexture(metalField, size, anisotropy, 1, 1),
    ao,
  };
}

// Seamless PBR dark volcanic asphalt / basalt stone textures with deep fissures and aggregate grain
function createVolcanicAsphaltTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRandom(5519);
  const imgData = ctx.createImageData(size, size);
  const px = imgData.data;
  const heightField = new Float32Array(size * size);
  const roughField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const pIdx = y * size + x;
      const idx = pIdx * 4;

      const warp = tileableFbm2D(u, v, 4, 3, 211);
      const broad = tileableFbm2D(u, v, 3, 4, 307);
      const grit = tileableFbm2D(u, v, 14, 2, 419);
      const ridge = tileableRidged2D(u + warp * 0.04, v - warp * 0.04, 6, 3, 521);

      // Deep cooling basalt & weathered asphalt crack veins
      const crackField = Math.abs(tileableFbm2D(u + warp * 0.07, v - warp * 0.06, 6, 3, 643));
      const crack = crackField < 0.048 ? (0.048 - crackField) / 0.048 : 0;
      const crackSharp = crack * crack;

      const grain = (rand() - 0.5) * 0.24;
      const h = broad * 0.35 + (ridge - 0.5) * 0.42 + grit * 0.28 + grain - crackSharp * 1.15;
      heightField[pIdx] = h;

      // Aggregate obsidian flecks slightly smoother than chalky ash/soot crevices
      const glint = rand() > 0.975 ? -0.32 : 0;
      roughField[pIdx] = THREE.MathUtils.clamp(
        0.78 + crackSharp * 0.2 - broad * 0.08 + grit * 0.08 + glint,
        0.42,
        0.99
      );

      // Very dark charcoal-black stone asphalt base (#161518 .. #2c2a2f) with subtle warm ash
      const base = 27 + h * 19 - crackSharp * 15;
      const warmAsh = Math.max(0, broad) * 9;
      px[idx] = THREE.MathUtils.clamp(base + warmAsh * 0.85, 8, 68);
      px[idx + 1] = THREE.MathUtils.clamp(base + warmAsh * 0.38, 8, 62);
      px[idx + 2] = THREE.MathUtils.clamp(base + 2 + warmAsh * 0.14, 9, 64);
      px[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Stamp mineral stone aggregate chips directly into albedo & heightfield
  for (let i = 0; i < 3200; i++) {
    const cx = Math.floor(rand() * size);
    const cy = Math.floor(rand() * size);
    const r = 0.6 + rand() * 1.9;
    const bright = rand() > 0.62;
    ctx.fillStyle = bright
      ? `rgba(88, 82, 78, ${0.18 + rand() * 0.24})`
      : `rgba(10, 9, 12, ${0.28 + rand() * 0.32})`;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    const pDelta = bright ? 0.24 : -0.2;
    const ri = Math.ceil(r);
    for (let dy = -ri; dy <= ri; dy++) {
      for (let dx = -ri; dx <= ri; dx++) {
        if (dx * dx + dy * dy <= r * r) {
          const wx = (cx + dx + size) % size;
          const wy = (cy + dy + size) % size;
          heightField[wy * size + wx] += pDelta * (1 - Math.sqrt(dx * dx + dy * dy) / (r + 0.4));
        }
      }
    }
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(canvas), anisotropy, true, 1, 1),
    normal: bakeNormalMapFromHeight(heightField, size, 3.0, anisotropy, 1, 1),
    roughness: createGrayscaleTexture(roughField, size, anisotropy, 1, 1),
  };
}

// Seamless PBR flowing molten lava texture set (albedo, normal, roughness, emissive)
function createLavaTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
} {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);
  const cp = cImg.data;

  const eCanvas = document.createElement('canvas');
  eCanvas.width = size;
  eCanvas.height = size;
  const eCtx = eCanvas.getContext('2d')!;
  const eImg = eCtx.createImageData(size, size);
  const ep = eImg.data;

  const heightField = new Float32Array(size * size);
  const roughField = new Float32Array(size * size);

  const cCrust = new THREE.Color('#140d0c');
  const cCooling = new THREE.Color('#4d1008');
  const cRed = new THREE.Color('#d92c0a');
  const cOrange = new THREE.Color('#ff6a0f');
  const cHot = new THREE.Color('#ffd35e');
  const tmp = new THREE.Color();

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const pIdx = y * size + x;
      const idx = pIdx * 4;

      // Flowing directional domain warp down V axis
      const warpX = tileableFbm2D(u * 2, v, 3, 3, 149) * 0.16;
      const warpY = tileableFbm2D(u, v * 2, 3, 3, 257) * 0.12;
      const flowA = tileableRidged2D(u + warpX, v + warpY, 5, 4, 389);
      const flowB = tileableFbm2D(u * 2 - warpY, v + warpX, 4, 3, 491) * 0.5 + 0.5;
      const veinField = Math.abs(tileableFbm2D(u + warpX * 1.1, v + warpY * 0.8, 5, 3, 613));
      const crackGlow = veinField < 0.12 ? 1.0 - veinField / 0.12 : 0.0;

      // Heat 0 = cooled black crust island, 1 = white-hot molten river core
      const heat = THREE.MathUtils.clamp(
        Math.pow(flowA, 1.35) * 0.72 + crackGlow * crackGlow * 0.65 + (flowB - 0.5) * 0.25,
        0,
        1
      );

      if (heat < 0.28) {
        tmp.copy(cCrust).lerp(cCooling, heat / 0.28);
      } else if (heat < 0.52) {
        tmp.copy(cCooling).lerp(cRed, (heat - 0.28) / 0.24);
      } else if (heat < 0.78) {
        tmp.copy(cRed).lerp(cOrange, (heat - 0.52) / 0.26);
      } else {
        tmp.copy(cOrange).lerp(cHot, (heat - 0.78) / 0.22);
      }

      cp[idx] = THREE.MathUtils.clamp(tmp.r * 255, 0, 255);
      cp[idx + 1] = THREE.MathUtils.clamp(tmp.g * 255, 0, 255);
      cp[idx + 2] = THREE.MathUtils.clamp(tmp.b * 255, 0, 255);
      cp[idx + 3] = 255;

      // Emissive map stays pitch black on cooled rock crust, blazing bright on molten channels
      const emitMask = THREE.MathUtils.smoothstep(heat, 0.24, 0.82);
      ep[idx] = THREE.MathUtils.clamp(tmp.r * 255 * emitMask, 0, 255);
      ep[idx + 1] = THREE.MathUtils.clamp(tmp.g * 255 * emitMask, 0, 255);
      ep[idx + 2] = THREE.MathUtils.clamp(tmp.b * 255 * emitMask, 0, 255);
      ep[idx + 3] = 255;

      // Raised cooled basalt crust islands vs recessed molten channels
      heightField[pIdx] = (1.0 - heat) * 1.1 + flowB * 0.25;
      // Glassy liquid lava vs rough matte cooled slag crust
      roughField[pIdx] = THREE.MathUtils.clamp(THREE.MathUtils.lerp(0.86, 0.16, emitMask), 0.12, 0.96);
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  eCtx.putImageData(eImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(cCanvas), anisotropy, true, 1, 1),
    normal: bakeNormalMapFromHeight(heightField, size, 2.8, anisotropy, 1, 1),
    roughness: createGrayscaleTexture(roughField, size, anisotropy, 1, 1),
    emissive: configureTexture(new THREE.CanvasTexture(eCanvas), anisotropy, true, 1, 1),
  };
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const sand = createSandTextures(anisotropy);
  const sandstone = createSandstoneTextures(anisotropy);
  const asphalt = createVolcanicAsphaltTextures(anisotropy);
  const lava = createLavaTextures(anisotropy);
  const metalPaint = createWeatheredPaintTextures(anisotropy);
  const rustedSteel = createRustedSteelTextures(anisotropy);
  const tireTread = createTireTreadTexture(anisotropy);
  const rampMap = createRampTexture(anisotropy);
  const rampEmissiveMap = createRampEmissiveTexture(anisotropy);
  const boostPadMap = createBoostPadTexture(anisotropy);
  const boostPadEmissiveMap = createBoostPadEmissiveTexture(anisotropy);
  const headlightEmissiveMap = createHeadlightEmissiveTexture();
  const taillightEmissiveMap = createTaillightEmissiveTexture();
  const nitroEmissiveMap = createNitroEmissiveTexture();
  const gasWindowEmissiveMap = createGasWindowEmissiveTexture();
  const contactShadowMap = createContactShadowTexture();
  const dustPuffMap = createDustPuffTexture();
  const skyMap = createSkyTexture();
  const sandstormSkyMap = createSandstormSkyTexture();
  const sunDiscMap = createSunDiscTexture();
  const moonDiscMap = createMoonDiscTexture();
  const moonHaloMap = createMoonHaloTexture();

  return {
    sandMap: sand.map,
    sandNormal: sand.normal,
    sandRoughness: sand.roughness,
    sandstoneMap: sandstone.map,
    sandstoneNormal: sandstone.normal,
    sandstoneRoughness: sandstone.roughness,
    metalPaintMap: metalPaint.map,
    metalPaintNormal: metalPaint.normal,
    metalPaintRoughness: metalPaint.roughness,
    metalPaintMetalness: metalPaint.metalness,
    metalPaintAO: metalPaint.ao,
    rustedSteelMap: rustedSteel.map,
    rustedSteelNormal: rustedSteel.normal,
    rustedSteelRoughness: rustedSteel.roughness,
    rustedSteelMetalness: rustedSteel.metalness,
    rustedSteelAO: rustedSteel.ao,
    tireTreadMap: tireTread.map,
    tireTreadNormal: tireTread.normal,
    tireTreadRoughness: tireTread.roughness,
    tireTreadAO: tireTread.ao,
    rampMap,
    rampEmissiveMap,
    boostPadMap,
    boostPadEmissiveMap,
    headlightEmissiveMap,
    taillightEmissiveMap,
    nitroEmissiveMap,
    gasWindowEmissiveMap,
    contactShadowMap,
    dustPuffMap,
    skyMap,
    sandstormSkyMap,
    sunDiscMap,
    moonDiscMap,
    moonHaloMap,
    asphaltMap: asphalt.map,
    asphaltNormal: asphalt.normal,
    asphaltRoughness: asphalt.roughness,
    lavaMap: lava.map,
    lavaNormal: lava.normal,
    lavaRoughness: lava.roughness,
    lavaEmissiveMap: lava.emissive,
    dispose: () => {
      sand.map.dispose();
      sand.normal.dispose();
      sand.roughness.dispose();
      sandstone.map.dispose();
      sandstone.normal.dispose();
      sandstone.roughness.dispose();
      asphalt.map.dispose();
      asphalt.normal.dispose();
      asphalt.roughness.dispose();
      lava.map.dispose();
      lava.normal.dispose();
      lava.roughness.dispose();
      lava.emissive.dispose();
      metalPaint.map.dispose();
      metalPaint.normal.dispose();
      metalPaint.roughness.dispose();
      metalPaint.metalness.dispose();
      metalPaint.ao.dispose();
      rustedSteel.map.dispose();
      rustedSteel.normal.dispose();
      rustedSteel.roughness.dispose();
      rustedSteel.metalness.dispose();
      rustedSteel.ao.dispose();
      tireTread.map.dispose();
      tireTread.normal.dispose();
      tireTread.roughness.dispose();
      tireTread.ao.dispose();
      rampMap.dispose();
      rampEmissiveMap.dispose();
      boostPadMap.dispose();
      boostPadEmissiveMap.dispose();
      headlightEmissiveMap.dispose();
      taillightEmissiveMap.dispose();
      nitroEmissiveMap.dispose();
      gasWindowEmissiveMap.dispose();
      contactShadowMap.dispose();
      dustPuffMap.dispose();
      skyMap.dispose();
      sandstormSkyMap.dispose();
      sunDiscMap.dispose();
      moonDiscMap.dispose();
      moonHaloMap.dispose();
    },
  };
}

/**
 * Lightweight texture subset for the isolated 3D Ride/Vehicles showroom so opening
 * the garage turntable stays instantaneous without baking terrain/sky/lava maps.
 */
export function createShowroomTextures(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const metalPaint = createWeatheredPaintTextures(anisotropy);
  const rustedSteel = createRustedSteelTextures(anisotropy);
  const tireTread = createTireTreadTexture(anisotropy);
  const headlightEmissiveMap = createHeadlightEmissiveTexture();
  const taillightEmissiveMap = createTaillightEmissiveTexture();
  const contactShadowMap = createContactShadowTexture();

  // Shared 2x2 neutral dummy texture for fields unused by createBuggyRig
  const stubCanvas = document.createElement('canvas');
  stubCanvas.width = 2;
  stubCanvas.height = 2;
  const sCtx = stubCanvas.getContext('2d')!;
  sCtx.fillStyle = '#8080ff';
  sCtx.fillRect(0, 0, 2, 2);
  const stubTex = new THREE.CanvasTexture(stubCanvas);
  stubTex.colorSpace = THREE.NoColorSpace;

  return {
    sandMap: stubTex,
    sandNormal: stubTex,
    sandRoughness: stubTex,
    sandstoneMap: stubTex,
    sandstoneNormal: stubTex,
    sandstoneRoughness: stubTex,
    metalPaintMap: metalPaint.map,
    metalPaintNormal: metalPaint.normal,
    metalPaintRoughness: metalPaint.roughness,
    metalPaintMetalness: metalPaint.metalness,
    metalPaintAO: metalPaint.ao,
    rustedSteelMap: rustedSteel.map,
    rustedSteelNormal: rustedSteel.normal,
    rustedSteelRoughness: rustedSteel.roughness,
    rustedSteelMetalness: rustedSteel.metalness,
    rustedSteelAO: rustedSteel.ao,
    tireTreadMap: tireTread.map,
    tireTreadNormal: tireTread.normal,
    tireTreadRoughness: tireTread.roughness,
    tireTreadAO: tireTread.ao,
    rampMap: stubTex,
    rampEmissiveMap: stubTex,
    boostPadMap: stubTex,
    boostPadEmissiveMap: stubTex,
    headlightEmissiveMap,
    taillightEmissiveMap,
    nitroEmissiveMap: stubTex,
    gasWindowEmissiveMap: stubTex,
    contactShadowMap,
    dustPuffMap: stubTex,
    skyMap: stubTex,
    sandstormSkyMap: stubTex,
    sunDiscMap: stubTex,
    moonDiscMap: stubTex,
    moonHaloMap: stubTex,
    asphaltMap: stubTex,
    asphaltNormal: stubTex,
    asphaltRoughness: stubTex,
    lavaMap: stubTex,
    lavaNormal: stubTex,
    lavaRoughness: stubTex,
    lavaEmissiveMap: stubTex,
    dispose: () => {
      metalPaint.map.dispose();
      metalPaint.normal.dispose();
      metalPaint.roughness.dispose();
      metalPaint.metalness.dispose();
      metalPaint.ao.dispose();
      rustedSteel.map.dispose();
      rustedSteel.normal.dispose();
      rustedSteel.roughness.dispose();
      rustedSteel.metalness.dispose();
      rustedSteel.ao.dispose();
      tireTread.map.dispose();
      tireTread.normal.dispose();
      tireTread.roughness.dispose();
      tireTread.ao.dispose();
      headlightEmissiveMap.dispose();
      taillightEmissiveMap.dispose();
      contactShadowMap.dispose();
      stubTex.dispose();
    },
  };
}

