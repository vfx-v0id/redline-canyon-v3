import * as THREE from 'three';

export interface FreeRoamTextureSet {
  terrainDetailMap: THREE.CanvasTexture;
  terrainDetailNormal: THREE.CanvasTexture;
  terrainRoughnessMap: THREE.CanvasTexture;
  terrainAoMap: THREE.CanvasTexture;
  cliffMap: THREE.CanvasTexture;
  cliffNormal: THREE.CanvasTexture;
  cliffRoughnessMap: THREE.CanvasTexture;
  cliffAoMap: THREE.CanvasTexture;
  basaltMap: THREE.CanvasTexture;
  basaltNormal: THREE.CanvasTexture;
  basaltRoughnessMap: THREE.CanvasTexture;
  basaltAoMap: THREE.CanvasTexture;
  lavaMap: THREE.CanvasTexture;
  lavaEmissiveMap: THREE.CanvasTexture;
  masonryMap: THREE.CanvasTexture;
  masonryNormal: THREE.CanvasTexture;
  masonryRoughnessMap: THREE.CanvasTexture;
  masonryAoMap: THREE.CanvasTexture;
  waterNormalTex: THREE.CanvasTexture;
  waterfallStreakMap: THREE.CanvasTexture;
  foamSplashMap: THREE.CanvasTexture;
  shrubCardMap: THREE.CanvasTexture;
  grassTuftMap: THREE.CanvasTexture;
  oasisLeafMap: THREE.CanvasTexture;
  dispose: () => void;
}

/** Deterministic integer hash for seamless periodic noise. */
function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function fade(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Tileable value noise on [0, 1) x [0, 1) with integer frequency `period`. */
function tileNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const a = hash2(ix, iy, period, seed);
  const b = hash2(ix + 1, iy, period, seed);
  const c = hash2(ix, iy + 1, period, seed);
  const d = hash2(ix + 1, iy + 1, period, seed);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

function tileFbm(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number,
  anisoY = 1
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    const py = Math.max(2, Math.round(p * anisoY));
    const n = tileNoise(u, (v * py) / p, p, seed + o * 31);
    sum += n * amp;
    norm += amp;
    p *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

function clamp255(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  anisotropy: number,
  wrapS: THREE.Wrapping = THREE.RepeatWrapping,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

/** Converts a seamless float heightfield [0..1] into a tangent-space normal map CanvasTexture. */
function buildNormalMapFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
  repeatX: number,
  repeatY: number,
  anisotropy: number
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const sample = (x: number, y: number) =>
    height[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hU = sample(x, y - 1);
      const hD = sample(x, y + 1);
      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * size + x) * 4;
      data[idx] = clamp255((dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = clamp255((dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = clamp255((invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureTexture(canvas, false, repeatX, repeatY, anisotropy);
}

/** Builds a seamless grayscale roughness map & cavity AO map (channel 0) from a procedural heightfield. */
function buildRoughnessAndAoMapsFromHeight(
  height: Float32Array,
  size: number,
  minRough: number,
  maxRough: number,
  aoContrast: number,
  repeatX: number,
  repeatY: number,
  anisotropy: number
): { roughnessMap: THREE.CanvasTexture; aoMap: THREE.CanvasTexture } {
  const [rC, rCtx] = makeCanvas(size, size);
  const [aC, aCtx] = makeCanvas(size, size);
  const rImg = rCtx.createImageData(size, size);
  const aImg = aCtx.createImageData(size, size);
  const sample = (x: number, y: number) =>
    height[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const h = sample(x, y);
      // Compare against wide neighborhood to darken crevices/troughs (AO) and polish ridges slightly
      const avg =
        (sample(x - 3, y) +
          sample(x + 3, y) +
          sample(x, y - 3) +
          sample(x, y + 3) +
          sample(x - 7, y - 7) +
          sample(x + 7, y + 7) +
          sample(x - 7, y + 7) +
          sample(x + 7, y - 7)) *
        0.125;
      const cavity = Math.max(0, avg - h);
      const rough = Math.max(
        minRough,
        Math.min(maxRough, maxRough - (h - 0.3) * (maxRough - minRough) * 0.9 + cavity * 0.22)
      );
      const ao = Math.max(0.32, Math.min(1.0, 1.0 - cavity * aoContrast - (1 - h) * 0.14));
      const idx = (y * size + x) * 4;
      const rv = clamp255(rough * 255);
      const av = clamp255(ao * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
      aImg.data[idx] = av;
      aImg.data[idx + 1] = av;
      aImg.data[idx + 2] = av;
      aImg.data[idx + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);
  aCtx.putImageData(aImg, 0, 0);
  const roughnessMap = configureTexture(rC, false, repeatX, repeatY, anisotropy);
  const aoMap = configureTexture(aC, false, repeatX, repeatY, anisotropy);
  aoMap.channel = 0; // Sample primary uv attribute without duplicating uv1 buffers
  return { roughnessMap, aoMap };
}

/**
 * Generates crisp, seamless 512x512 procedural PBR maps for Free Roam:
 * matte desert sand/dry grass grain, stratified canyon sandstone cliffs,
 * porous charcoal volcanic basalt, braided molten lava, weathered stone masonry,
 * scrolling white waterfall streaks, and cutout foliage sprites.
 */
export function createFreeRoamTextures(
  maxAnisotropy = 8,
  baseWaterNormal?: THREE.Texture,
  textureSize = 512
): FreeRoamTextureSet {
  const all: THREE.CanvasTexture[] = [];
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));

  // 1. Neutral high-detail terrain micro-grain & dry grass/sand ripple map (tinted smoothly via vertex colors)
  const SIZE = Math.max(256, Math.min(1024, Math.floor(textureSize)));
  const terrH = new Float32Array(SIZE * SIZE);
  const [terrC, terrCtx] = makeCanvas(SIZE, SIZE);
  const terrImg = terrCtx.createImageData(SIZE, SIZE);
  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE;
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const f1 = tileFbm(u, v, 8, 4, 17);
      const ripple = 0.5 + 0.5 * Math.sin((u * 12 + f1 * 1.9 + v * 2) * Math.PI * 2);
      const pebbles = tileFbm(u, v, 32, 2, 103);
      const grit = hash2(x, y, SIZE, 411);
      const h = f1 * 0.45 + ripple * 0.2 + pebbles * 0.25 + grit * 0.1;
      terrH[y * SIZE + x] = h;
      const luma = 188 + (h - 0.5) * 95 + (grit - 0.5) * 26;
      const warm = (f1 - 0.5) * 14;
      const idx = (y * SIZE + x) * 4;
      terrImg.data[idx] = clamp255(luma + warm);
      terrImg.data[idx + 1] = clamp255(luma + warm * 0.3);
      terrImg.data[idx + 2] = clamp255(luma - warm * 0.7);
      terrImg.data[idx + 3] = 255;
    }
  }
  terrCtx.putImageData(terrImg, 0, 0);
  const terrainDetailMap = configureTexture(terrC, true, 9, 9, aniso);
  const terrainDetailNormal = buildNormalMapFromHeight(terrH, SIZE, 5.4, 9, 9, aniso);
  const { roughnessMap: terrainRoughnessMap, aoMap: terrainAoMap } =
    buildRoughnessAndAoMapsFromHeight(terrH, SIZE, 0.72, 0.98, 2.2, 9, 9, aniso);
  all.push(terrainDetailMap, terrainDetailNormal, terrainRoughnessMap, terrainAoMap);

  // 2. Natural Weathered Red-Orange Sandstone Cliff Strata (irregular ledges, varnish streaks, fractures — zero barcode stripes)
  const cliffH = new Float32Array(SIZE * SIZE);
  const [cliffC, cliffCtx] = makeCanvas(SIZE, SIZE);
  const cliffImg = cliffCtx.createImageData(SIZE, SIZE);
  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE;
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      // Multi-scale irregular warp breaks up horizontal repetition completely
      const macroWarp = tileFbm(u, v, 3, 4, 73) * 0.24;
      const microWarp = tileFbm(u, v, 10, 3, 137) * 0.065;
      const strataCoord = v + macroWarp + microWarp;

      // Broad irregular sedimentary shelves rather than uniform sine stripes
      const broadShelf = tileFbm(u * 0.5, strataCoord * 2.5, 4, 3, 191, 2.2);
      const midLedge = tileFbm(u, strataCoord * 5.0, 6, 3, 241, 2.5);
      const ledgeEdge = Math.max(0, Math.min(1, (broadShelf - 0.38) * 2.4));

      // Vertical weathering fractures & dark desert varnish streaks
      const crackNoise = tileFbm(u, v, 12, 3, 211, 0.32);
      const crackMask = crackNoise < 0.27 ? Math.pow((0.27 - crackNoise) / 0.27, 1.5) : 0;
      const varnish = tileFbm(u, v * 0.4, 8, 3, 277, 0.25);
      const varnishMask = varnish > 0.62 ? (varnish - 0.62) / 0.38 : 0;

      // Coarse sandstone grain & mineral speckles
      const grain = tileFbm(u, v, 28, 3, 307);
      const grit = hash2(x, y, SIZE, 389);
      const h =
        broadShelf * 0.36 +
        midLedge * 0.22 +
        grain * 0.28 +
        grit * 0.06 -
        crackMask * 0.52 +
        0.16;
      cliffH[y * SIZE + x] = Math.max(0, Math.min(1, h));

      // Patchy mineral hues: terracotta, burnt sienna, muted ochre, dark iron crevice shading
      const ochrePatch = tileFbm(u, v, 5, 3, 419);
      let r = 148 + ledgeEdge * 44 + (midLedge - 0.5) * 38 + ochrePatch * 26;
      let g = 74 + ledgeEdge * 26 + (midLedge - 0.5) * 24 + ochrePatch * 20;
      let b = 48 + ledgeEdge * 14 + (midLedge - 0.5) * 16 + ochrePatch * 10;

      // Darken deep cracks and mineral varnish streaks subtly
      const dark = Math.min(0.58, crackMask * 0.52 + varnishMask * 0.26);
      r = r * (1 - dark) + (grain - 0.5) * 24;
      g = g * (1 - dark) + (grain - 0.5) * 16;
      b = b * (1 - dark) + (grain - 0.5) * 12;

      const idx = (y * SIZE + x) * 4;
      cliffImg.data[idx] = clamp255(r);
      cliffImg.data[idx + 1] = clamp255(g);
      cliffImg.data[idx + 2] = clamp255(b);
      cliffImg.data[idx + 3] = 255;
    }
  }
  cliffCtx.putImageData(cliffImg, 0, 0);
  const cliffMap = configureTexture(cliffC, true, 1.5, 1.5, aniso);
  const cliffNormal = buildNormalMapFromHeight(cliffH, SIZE, 7.6, 1.5, 1.5, aniso);
  const { roughnessMap: cliffRoughnessMap, aoMap: cliffAoMap } =
    buildRoughnessAndAoMapsFromHeight(cliffH, SIZE, 0.74, 0.99, 2.6, 1.5, 1.5, aniso);
  all.push(cliffMap, cliffNormal, cliffRoughnessMap, cliffAoMap);

  // 3. Porous Matte Charcoal-Black Volcanic Basalt (Photo 3)
  const basH = new Float32Array(SIZE * SIZE);
  const [basC, basCtx] = makeCanvas(SIZE, SIZE);
  const basImg = basCtx.createImageData(SIZE, SIZE);
  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE;
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const macro = tileFbm(u, v, 8, 4, 521);
      const pores = tileFbm(u, v, 36, 2, 619);
      const pit = pores < 0.3 ? (0.3 - pores) * 1.4 : 0;
      const grit = hash2(x, y, SIZE, 709);
      const h = Math.max(0, Math.min(1, macro * 0.55 + pores * 0.35 - pit + grit * 0.08));
      basH[y * SIZE + x] = h;
      const base = 34 + h * 34 - pit * 18;
      const idx = (y * SIZE + x) * 4;
      basImg.data[idx] = clamp255(base + 3);
      basImg.data[idx + 1] = clamp255(base + 1);
      basImg.data[idx + 2] = clamp255(base);
      basImg.data[idx + 3] = 255;
    }
  }
  basCtx.putImageData(basImg, 0, 0);
  const basaltMap = configureTexture(basC, true, 4, 4, aniso);
  const basaltNormal = buildNormalMapFromHeight(basH, SIZE, 6.2, 4, 4, aniso);
  const { roughnessMap: basaltRoughnessMap, aoMap: basaltAoMap } =
    buildRoughnessAndAoMapsFromHeight(basH, SIZE, 0.68, 0.98, 2.8, 4, 4, aniso);
  all.push(basaltMap, basaltNormal, basaltRoughnessMap, basaltAoMap);

  // 4. Braided Molten Lava Rivers Texture (Photo 3: bright orange-gold veins on dark cooled crust)
  const [lavaC, lavaCtx] = makeCanvas(SIZE, SIZE);
  const [lavaEmC, lavaEmCtx] = makeCanvas(SIZE, SIZE);
  const lavaImg = lavaCtx.createImageData(SIZE, SIZE);
  const lavaEmImg = lavaEmCtx.createImageData(SIZE, SIZE);
  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE;
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const warp = tileFbm(u, v, 4, 3, 809) * 0.22;
      const ridgeA = Math.abs(Math.sin((u * 3 + warp * 4) * Math.PI * 2));
      const ridgeB = Math.abs(Math.sin((u * 5 - warp * 5 + v * 1) * Math.PI * 2));
      const crust = tileFbm(u, v, 10, 3, 919);
      const vein = Math.max(
        Math.pow(1 - Math.min(1, ridgeA * 1.45), 2.4),
        Math.pow(1 - Math.min(1, ridgeB * 1.6), 3.0) * 0.85
      );
      const heat = Math.max(0, Math.min(1, vein * 1.25 - crust * 0.32 + 0.14));
      const idx = (y * SIZE + x) * 4;

      // Albedo (dark crust + bright orange core)
      lavaImg.data[idx] = clamp255(28 + heat * 227);
      lavaImg.data[idx + 1] = clamp255(18 + Math.pow(heat, 1.3) * 185);
      lavaImg.data[idx + 2] = clamp255(16 + Math.pow(heat, 2.8) * 95);
      lavaImg.data[idx + 3] = 255;

      // Emissive map (#ff6a00 to #ffd166)
      lavaEmImg.data[idx] = clamp255(Math.pow(heat, 0.72) * 255);
      lavaEmImg.data[idx + 1] = clamp255(Math.pow(heat, 1.45) * 208);
      lavaEmImg.data[idx + 2] = clamp255(Math.pow(heat, 3.2) * 102);
      lavaEmImg.data[idx + 3] = 255;
    }
  }
  lavaCtx.putImageData(lavaImg, 0, 0);
  lavaEmCtx.putImageData(lavaEmImg, 0, 0);
  const lavaMap = configureTexture(lavaC, true, 1, 3, aniso);
  const lavaEmissiveMap = configureTexture(lavaEmC, true, 1, 3, aniso);
  all.push(lavaMap, lavaEmissiveMap);

  // 5. Weathered Sandstone Masonry Blocks (Arched Stone Bridge)
  const masH = new Float32Array(SIZE * SIZE);
  const [masC, masCtx] = makeCanvas(SIZE, SIZE);
  const masImg = masCtx.createImageData(SIZE, SIZE);
  const rows = 8;
  const cols = 4;
  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE;
    const rowF = v * rows;
    const rowIdx = Math.floor(rowF);
    const localV = rowF - rowIdx;
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const offsetU = (rowIdx % 2 === 1 ? 0.5 : 0) / cols;
      const colF = (u + offsetU) * cols;
      const colIdx = Math.floor(colF);
      const localU = colF - colIdx;

      const mortar = Math.min(localU, 1 - localU) < 0.045 || Math.min(localV, 1 - localV) < 0.075;
      const blockTint = hash2(colIdx, rowIdx, cols * rows, 1117);
      const stoneGrain = tileFbm(u, v, 18, 3, 1213);
      const h = mortar ? 0.14 : 0.62 + stoneGrain * 0.28 + (blockTint - 0.5) * 0.14;
      masH[y * SIZE + x] = h;

      const mShade = mortar ? 0.52 : 0.88 + blockTint * 0.22;
      const idx = (y * SIZE + x) * 4;
      masImg.data[idx] = clamp255((172 + (stoneGrain - 0.5) * 32) * mShade);
      masImg.data[idx + 1] = clamp255((128 + (stoneGrain - 0.5) * 24) * mShade);
      masImg.data[idx + 2] = clamp255((92 + (stoneGrain - 0.5) * 18) * mShade);
      masImg.data[idx + 3] = 255;
    }
  }
  masCtx.putImageData(masImg, 0, 0);
  const masonryMap = configureTexture(masC, true, 3, 1.5, aniso);
  const masonryNormal = buildNormalMapFromHeight(masH, SIZE, 5.6, 3, 1.5, aniso);
  const { roughnessMap: masonryRoughnessMap, aoMap: masonryAoMap } =
    buildRoughnessAndAoMapsFromHeight(masH, SIZE, 0.7, 0.96, 2.4, 3, 1.5, aniso);
  all.push(masonryMap, masonryNormal, masonryRoughnessMap, masonryAoMap);

  // 6. Water Normal Map (reusing existing racing map normal texture clone if supplied)
  const waterNormalTex = (baseWaterNormal
    ? baseWaterNormal.clone()
    : buildNormalMapFromHeight(terrH, SIZE, 2.2, 8, 8, aniso)) as THREE.CanvasTexture;
  waterNormalTex.wrapS = THREE.RepeatWrapping;
  waterNormalTex.wrapT = THREE.RepeatWrapping;
  waterNormalTex.repeat.set(7, 7);
  waterNormalTex.generateMipmaps = true;
  waterNormalTex.minFilter = THREE.LinearMipmapLinearFilter;
  waterNormalTex.magFilter = THREE.LinearFilter;
  waterNormalTex.anisotropy = aniso;
  waterNormalTex.needsUpdate = true;
  all.push(waterNormalTex);

  // 7. Scrolling Frothy White Waterfall Streak Ribbon (Photo 1)
  const wfW = 256;
  const wfH = 512;
  const [wfC, wfCtx] = makeCanvas(wfW, wfH);
  const wfImg = wfCtx.createImageData(wfW, wfH);
  for (let y = 0; y < wfH; y++) {
    const v = y / wfH;
    for (let x = 0; x < wfW; x++) {
      const u = x / wfW;
      const edgeFade = Math.sin(u * Math.PI);
      const streakA = tileFbm(u, v, 8, 3, 1409, 0.25);
      const streakB = tileFbm(u * 2, v, 16, 2, 1511, 0.18);
      const foam = Math.min(1, Math.max(0, (streakA * 0.65 + streakB * 0.55 - 0.18) * 1.45));
      const alpha = Math.pow(edgeFade, 0.72) * (0.48 + foam * 0.52);
      const idx = (y * wfW + x) * 4;
      wfImg.data[idx] = clamp255(198 + foam * 57);
      wfImg.data[idx + 1] = clamp255(232 + foam * 23);
      wfImg.data[idx + 2] = clamp255(242 + foam * 13);
      wfImg.data[idx + 3] = clamp255(alpha * 255);
    }
  }
  wfCtx.putImageData(wfImg, 0, 0);
  const waterfallStreakMap = configureTexture(
    wfC,
    true,
    1,
    1.8,
    aniso,
    THREE.ClampToEdgeWrapping,
    THREE.RepeatWrapping
  );
  all.push(waterfallStreakMap);

  // 8. Soft Churning White Foam Splash Disc
  const fS = 256;
  const [foamC, foamCtx] = makeCanvas(fS, fS);
  const foamGrad = foamCtx.createRadialGradient(fS / 2, fS / 2, 8, fS / 2, fS / 2, fS / 2);
  foamGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  foamGrad.addColorStop(0.45, 'rgba(220, 248, 255, 0.72)');
  foamGrad.addColorStop(0.75, 'rgba(180, 236, 248, 0.30)');
  foamGrad.addColorStop(1.0, 'rgba(180, 236, 248, 0.0)');
  foamCtx.fillStyle = foamGrad;
  foamCtx.fillRect(0, 0, fS, fS);
  const foamSplashMap = configureTexture(
    foamC,
    true,
    1,
    1,
    aniso,
    THREE.ClampToEdgeWrapping,
    THREE.ClampToEdgeWrapping
  );
  all.push(foamSplashMap);

  // 9. Olive-Green Desert Shrub / Sagebrush Cutout Card (Photo 4)
  const sS = 256;
  const [shrubC, shrubCtx] = makeCanvas(sS, sS);
  shrubCtx.clearRect(0, 0, sS, sS);
  const drawLeafCluster = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    palette: string[],
    count: number,
    seedBase: number
  ) => {
    for (let i = 0; i < count; i++) {
      const a = hash2(i, 1, 200, seedBase) * Math.PI * 2;
      const rad = Math.sqrt(hash2(i, 2, 200, seedBase));
      const lx = cx + Math.cos(a) * rx * rad;
      const ly = cy + Math.sin(a) * ry * rad;
      const lr = 7 + hash2(i, 3, 200, seedBase) * 16;
      const col = palette[Math.floor(hash2(i, 4, 200, seedBase) * palette.length)];
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(
        lx,
        ly,
        lr,
        lr * (0.58 + hash2(i, 5, 200, seedBase) * 0.45),
        hash2(i, 6, 200, seedBase) * Math.PI,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  };
  // Stems
  shrubCtx.strokeStyle = '#5a4e36';
  shrubCtx.lineWidth = 4;
  for (let i = 0; i < 9; i++) {
    shrubCtx.beginPath();
    shrubCtx.moveTo(sS / 2, sS - 6);
    const tx = 48 + (i / 8) * (sS - 96);
    const ty = 85 + hash2(i, 9, 20, 1777) * 85;
    shrubCtx.quadraticCurveTo(sS / 2 + (tx - sS / 2) * 0.35, sS * 0.72, tx, ty);
    shrubCtx.stroke();
  }
  drawLeafCluster(
    shrubCtx,
    sS / 2,
    sS * 0.56,
    92,
    74,
    ['#4f5f2e', '#617238', '#708245', '#829356', '#3d4c24'],
    130,
    1811
  );
  const shrubCardMap = configureTexture(
    shrubC,
    true,
    1,
    1,
    aniso,
    THREE.ClampToEdgeWrapping,
    THREE.ClampToEdgeWrapping
  );
  all.push(shrubCardMap);

  // 10. Golden Dry Valley Grass Tuft Card (Photo 2)
  const [gTuftC, gTuftCtx] = makeCanvas(sS, sS);
  gTuftCtx.clearRect(0, 0, sS, sS);
  const grassCols = ['#b58228', '#c99738', '#dfb24a', '#9c6d1f', '#a67d34'];
  for (let i = 0; i < 42; i++) {
    const startX = sS * 0.25 + hash2(i, 1, 80, 1901) * sS * 0.5;
    const spread = (startX - sS * 0.5) * 1.9 + (hash2(i, 2, 80, 1901) - 0.5) * 44;
    const topY = 24 + hash2(i, 3, 80, 1901) * 110;
    gTuftCtx.strokeStyle = grassCols[i % grassCols.length];
    gTuftCtx.lineWidth = 3 + hash2(i, 4, 80, 1901) * 3.5;
    gTuftCtx.lineCap = 'round';
    gTuftCtx.beginPath();
    gTuftCtx.moveTo(startX, sS - 4);
    gTuftCtx.quadraticCurveTo(startX + spread * 0.45, sS * 0.58, startX + spread, topY);
    gTuftCtx.stroke();
  }
  const grassTuftMap = configureTexture(
    gTuftC,
    true,
    1,
    1,
    aniso,
    THREE.ClampToEdgeWrapping,
    THREE.ClampToEdgeWrapping
  );
  all.push(grassTuftMap);

  // 11. Lush Oasis Emerald Foliage Cluster Card (Photo 1)
  const [oasisC, oasisCtx] = makeCanvas(sS, sS);
  oasisCtx.clearRect(0, 0, sS, sS);
  drawLeafCluster(
    oasisCtx,
    sS / 2,
    sS * 0.52,
    98,
    84,
    ['#1b5e2a', '#247333', '#2e8b3d', '#3fa048', '#154720'],
    150,
    2017
  );
  const oasisLeafMap = configureTexture(
    oasisC,
    true,
    1,
    1,
    aniso,
    THREE.ClampToEdgeWrapping,
    THREE.ClampToEdgeWrapping
  );
  all.push(oasisLeafMap);

  return {
    terrainDetailMap,
    terrainDetailNormal,
    terrainRoughnessMap,
    terrainAoMap,
    cliffMap,
    cliffNormal,
    cliffRoughnessMap,
    cliffAoMap,
    basaltMap,
    basaltNormal,
    basaltRoughnessMap,
    basaltAoMap,
    lavaMap,
    lavaEmissiveMap,
    masonryMap,
    masonryNormal,
    masonryRoughnessMap,
    masonryAoMap,
    waterNormalTex,
    waterfallStreakMap,
    foamSplashMap,
    shrubCardMap,
    grassTuftMap,
    oasisLeafMap,
    dispose: () => {
      for (const t of all) t.dispose();
    },
  };
}
