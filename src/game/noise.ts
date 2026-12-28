// Fast deterministic 2D value noise, fBM, ridged multifractal noise, and seamless tileable noise.
// Zero per-call heap allocations so terrain chunk recycling and startup texture synthesis stay instant.

function hash2D(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth 2D value noise in range [-1, 1] */
export function valueNoise2D(x: number, y: number, seed = 17): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);

  const n00 = hash2D(ix, iy, seed);
  const n10 = hash2D(ix + 1, iy, seed);
  const n01 = hash2D(ix, iy + 1, seed);
  const n11 = hash2D(ix + 1, iy + 1, seed);

  const nx0 = lerp(n00, n10, fx);
  const nx1 = lerp(n01, n11, fx);
  return lerp(nx0, nx1, fy) * 2 - 1;
}

/** Periodic 2D value noise wrapped cleanly over integer period [0, period) for seamless textures */
function tileableValueNoise2D(x: number, y: number, period: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);

  const x0 = ((ix % period) + period) % period;
  const y0 = ((iy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;

  const n00 = hash2D(x0, y0, seed);
  const n10 = hash2D(x1, y0, seed);
  const n01 = hash2D(x0, y1, seed);
  const n11 = hash2D(x1, y1, seed);

  const nx0 = lerp(n00, n10, fx);
  const nx1 = lerp(n01, n11, fx);
  return lerp(nx0, nx1, fy) * 2 - 1;
}

/** Multi-octave fractal Brownian motion in roughly [-1, 1] */
export function fbm2D(
  x: number,
  y: number,
  octaves = 4,
  seed = 17,
  lacunarity = 2.04,
  gain = 0.5
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, y * freq, seed + i * 31) * amp;
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}

/** Sharp canyon-style ridged multifractal noise in [0, 1] */
export function ridgedFbm2D(
  x: number,
  y: number,
  octaves = 4,
  seed = 73,
  lacunarity = 2.1,
  gain = 0.5
): number {
  let sum = 0;
  let amp = 0.55;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, y * freq, seed + i * 47);
    const r = 1 - Math.abs(n);
    sum += r * r * amp;
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}

/** Seamless tileable multi-octave fBM over normalized UVs u,v in [0, 1] */
export function tileableFbm2D(
  u: number,
  v: number,
  basePeriod = 4,
  octaves = 4,
  seed = 101
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += tileableValueNoise2D(u * period, v * period, period, seed + i * 53) * amp;
    norm += amp;
    period *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

/** Seamless tileable ridged noise over normalized UVs u,v in [0, 1] in [0, 1] */
export function tileableRidged2D(
  u: number,
  v: number,
  basePeriod = 4,
  octaves = 3,
  seed = 211
): number {
  let sum = 0;
  let amp = 0.55;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i++) {
    const n = tileableValueNoise2D(u * period, v * period, period, seed + i * 67);
    const r = 1 - Math.abs(n);
    sum += r * r * amp;
    norm += amp;
    period *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}
