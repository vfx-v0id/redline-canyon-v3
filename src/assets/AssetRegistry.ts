import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  build3DGrassTuftGeo,
  buildAlpineTree3DAssets,
  buildSculpted3DPalmFrondGeo,
  buildVolumetric3DShrubGeo,
  safeMergeGeometries,
  type AlpineTree3DAssets,
} from '../game/foliage3d';

const MODELS_BASE_URL = './assets/models/';

function hash2d(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

function noise2d(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy, seed);
  const b = hash2d(ix + 1, iy, seed);
  const c = hash2d(ix, iy + 1, seed);
  const d = hash2d(ix + 1, iy + 1, seed);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, ux), THREE.MathUtils.lerp(c, d, ux), uy);
}

function fbm(x: number, y: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += (noise2d(x * freq, y * freq, seed + i * 17) - 0.5) * 2 * amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return sum;
}

function ridged(x: number, y: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise2d(x * freq, y * freq, seed + i * 29) * 2 - 1);
    sum += n * n * amp;
    freq *= 2.05;
    amp *= 0.5;
  }
  return sum;
}

function buildMesaLodGeo(radialSegs: number, heightSegs: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(11, 20, 44, radialSegs, heightSegs);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const cBase = new THREE.Color('#8f4024');
  const cBand = new THREE.Color('#c9703c');
  const cDark = new THREE.Color('#662917');
  const cTop = new THREE.Color('#d98d56');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const ny = (y + 22) / 44;

    if (r > 0.2) {
      const ang = Math.atan2(z, x);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const warp = fbm(ca * 2.2 + 5, sa * 2.2 + ny * 2.6, 3, 41);
      const ridge = ridged(ca * 2.8 - ny * 0.9, sa * 2.8 + ny * 2.1, 3, 89);
      const strataStep = Math.sin((ny + warp * 0.08) * Math.PI * 7.5) * 0.048;
      const talus = ny < 0.26 ? Math.pow(1 - ny / 0.26, 1.8) * 0.24 : 0;
      const scale = 1 + warp * 0.14 + (ridge - 0.5) * 0.16 + strataStep + talus;
      x *= scale;
      z *= scale;
      pos.setXYZ(i, x, y, z);
    }

    const colorWarp = fbm(x * 0.09, z * 0.09 + ny * 3.5, 2, 131);
    const strata = Math.sin((ny + colorWarp * 0.07) * 19.0) * 0.5 + 0.5;
    if (ny > 0.92) tmp.copy(cTop);
    else if (strata < 0.35) tmp.copy(cDark).lerp(cBase, strata / 0.35);
    else tmp.copy(cBase).lerp(cBand, (strata - 0.35) / 0.65);

    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildSpireLodGeo(radialSegs: number, heightSegs: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(2.6, 9.5, 36, radialSegs, heightSegs);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const cBase = new THREE.Color('#8c3c21');
  const cBand = new THREE.Color('#cc723e');
  const cDark = new THREE.Color('#5d2515');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const ny = (y + 18) / 36;

    if (r > 0.15) {
      const ang = Math.atan2(z, x);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const pinch = 1 - Math.exp(-Math.pow((ny - 0.72) / 0.13, 2)) * 0.28;
      const capFlare = ny > 0.78 && ny < 0.94 ? 1.24 : 1.0;
      const noise = fbm(ca * 2.4 + 3.1, sa * 2.4 + ny * 3.4, 3, 59);
      const ridge = ridged(ca * 3.0, sa * 3.0 + ny * 2.5, 3, 97);
      const ledges = Math.sin((ny + noise * 0.06) * Math.PI * 8.0) * 0.06;
      const scale = pinch * capFlare * (1 + noise * 0.15 + (ridge - 0.5) * 0.14 + ledges);
      x *= scale;
      z *= scale;
      pos.setXYZ(i, x, y, z);
    }

    const strata = Math.sin(ny * 22.0 + fbm(x * 0.12, z * 0.12, 2, 163) * 1.4) * 0.5 + 0.5;
    tmp.copy(strata < 0.4 ? cDark : cBase).lerp(cBand, strata);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildArchLodGeo(radialSegs: number, tubularSegs: number): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(34, 4.8, radialSegs, tubularSegs, Math.PI);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n1 = fbm(x * 0.08 + y * 0.05, z * 0.09 + y * 0.04, 3, 193);
    const n2 = ridged(x * 0.14 - z * 0.06, y * 0.12 + z * 0.09, 3, 227) - 0.5;
    pos.setXYZ(
      i,
      x + (n1 * 1.1 + n2 * 0.85),
      y + (n1 * 1.25 + n2 * 0.7),
      z + (n1 * 0.95 + n2 * 0.8)
    );
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildVolcanoLodGeo(radialSegs: number, heightSegs: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(16, 68, 92, radialSegs, heightSegs, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const cBase = new THREE.Color('#141216');
  const cMid = new THREE.Color('#241a18');
  const cScorch = new THREE.Color('#5c1c10');
  const cRim = new THREE.Color('#d93c0e');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const ny = (y + 46) / 92;

    if (r > 0.4) {
      const ang = Math.atan2(z, x);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const flare = 0.86 + Math.pow(1 - ny, 1.8) * 0.46;
      const ribs = ridged(ca * 3.1, sa * 3.1 + ny * 1.4, 3, 211);
      const gullies =
        Math.sin(ang * 9 + fbm(ca * 2, sa * 2, 2, 313) * 1.8) * 0.08 * (1 - ny * 0.45);
      const scale = flare * (0.9 + ribs * 0.24 + gullies);
      x *= scale;
      z *= scale;
      if (ny > 0.85) {
        y += Math.sin(ang * 5 + 0.6) * 4.2 + Math.cos(ang * 11) * 2.1;
      }
      pos.setXYZ(i, x, y, z);
    } else if (y > 40) {
      pos.setY(i, y - 14.0);
    }

    const lavaVein = ridged(x * 0.045, z * 0.045 + ny * 2.0, 2, 419);
    if (ny > 0.86) tmp.copy(cScorch).lerp(cRim, THREE.MathUtils.clamp((ny - 0.86) / 0.14, 0, 1));
    else if (ny > 0.6) tmp.copy(cMid).lerp(cScorch, (ny - 0.6) / 0.26);
    else tmp.copy(cBase).lerp(cMid, ny / 0.6);

    if (lavaVein > 0.72 && ny > 0.25) {
      tmp.lerp(cRim, (lavaVein - 0.72) * 2.2);
    }
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildRibbedCactusPart(
  rTop: number,
  rBot: number,
  height: number,
  radialSegs = 14
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(rTop, rBot, height, radialSegs, 5);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.05) {
      const ang = Math.atan2(z, x);
      const rib = 1 + Math.cos(ang * 9) * 0.14;
      const ny = (y + height * 0.5) / height;
      const cap = ny > 0.92 ? 1 - (ny - 0.92) * 3.5 : 1;
      pos.setXYZ(i, x * rib * cap, y, z * rib * cap);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/** Pre-merged saguaro cactus with 1 or 2 arms so every cactus is 1 instanced draw call. */
function buildMergedSaguaroGeo(twoArms: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = buildRibbedCactusPart(0.32, 0.4, 4.4);
  trunk.translate(0, 2.1, 0);
  parts.push(trunk);

  const armL = buildRibbedCactusPart(0.21, 0.26, 1.85);
  armL.rotateZ(0.55);
  armL.translate(-0.78, 2.4, 0);
  parts.push(armL);

  const armLUp = buildRibbedCactusPart(0.21, 0.26, 1.85);
  armLUp.scale(0.9, 0.75, 0.9);
  armLUp.translate(-1.12, 3.25, 0);
  parts.push(armLUp);

  if (twoArms) {
    const armR = buildRibbedCactusPart(0.21, 0.26, 1.85);
    armR.rotateZ(-0.55);
    armR.translate(0.76, 1.9, 0);
    parts.push(armR);

    const armRUp = buildRibbedCactusPart(0.21, 0.26, 1.85);
    armRUp.scale(0.85, 0.65, 0.85);
    armRUp.translate(1.08, 2.65, 0);
    parts.push(armRUp);
  }
  return safeMergeGeometries(parts);
}

function buildFarHorizonCanyonRingGeo(): {
  nearRingGeo: THREE.BufferGeometry;
  farRingGeo: THREE.BufferGeometry;
} {
  const hMesaGeo = new THREE.CylinderGeometry(34, 62, 74, 14, 5);
  {
    const p = hMesaGeo.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k);
      const y = p.getY(k);
      const z = p.getZ(k);
      if (Math.hypot(x, z) > 1) {
        const ang = Math.atan2(z, x);
        const ny = (y + 37) / 74;
        const sc = 1 + Math.sin(ang * 7 + ny * 1.3) * 0.14 + Math.sin(ny * 14) * 0.06;
        p.setXYZ(k, x * sc, y, z * sc);
      }
    }
    hMesaGeo.computeVertexNormals();
  }
  const hRidgeGeo = new THREE.CylinderGeometry(10, 58, 92, 12, 5);
  {
    const p = hRidgeGeo.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k);
      const y = p.getY(k);
      const z = p.getZ(k);
      if (Math.hypot(x, z) > 1) {
        const ang = Math.atan2(z, x);
        const ny = (y + 46) / 92;
        const sc = 1 + Math.cos(ang * 5 - ny * 2.1) * 0.22 + Math.sin(ang * 11) * 0.08;
        p.setXYZ(k, x * sc, y + Math.sin(ang * 3) * (ny > 0.7 ? 7 : 0), z * sc);
      }
    }
    hRidgeGeo.computeVertexNormals();
  }

  const nearParts: THREE.BufferGeometry[] = [];
  const farParts: THREE.BufferGeometry[] = [];
  const ridgeCount = 28;
  const dummy = new THREE.Object3D();

  for (let i = 0; i < ridgeCount; i++) {
    const angle = (i / ridgeCount) * Math.PI * 2;
    const dist = 380 + (i % 3) * 58;
    const isMesa = i % 2 === 0;
    const g = (isMesa ? hMesaGeo : hRidgeGeo).clone();
    const sx = 1.25 + ((i * 37) % 10) * 0.14;
    const sy = 0.65 + ((i * 53) % 10) * 0.11;
    const sz = 0.95 + ((i * 29) % 10) * 0.08;
    const halfH = isMesa ? 37 * sy : 46 * sy;

    dummy.scale.set(sx, sy, sz);
    dummy.position.set(Math.cos(angle) * dist, halfH - 12, Math.sin(angle) * dist);
    dummy.rotation.set(0, angle + Math.PI * 0.5, 0);
    dummy.updateMatrix();
    g.applyMatrix4(dummy.matrix);

    if (i % 3 === 0) farParts.push(g);
    else nearParts.push(g);
  }

  hMesaGeo.dispose();
  hRidgeGeo.dispose();
  return {
    nearRingGeo: safeMergeGeometries(nearParts),
    farRingGeo: safeMergeGeometries(farParts),
  };
}

/** Merged Distant-Horizons style low-poly alpine forest canopy cluster proxy for 250m+ chunks. */
function buildFarHorizonForestClusterGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.IcosahedronGeometry(2.3, 0);
  const pos = base.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const ny = THREE.MathUtils.clamp((y + 2.3) / 4.6, 0, 1);
    pos.setXYZ(i, x * 1.15, (y + 2.3) * 1.75 + 1.2, z * 1.15);
    const v = THREE.MathUtils.lerp(0.54, 1.0, ny);
    cols[i * 3] = v;
    cols[i * 3 + 1] = v;
    cols[i * 3 + 2] = v;
  }
  base.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  parts.push(base);
  return safeMergeGeometries(parts);
}

export interface BakedWorldAssets {
  mesaNearGeo: THREE.BufferGeometry;
  mesaMidGeo: THREE.BufferGeometry;
  spireNearGeo: THREE.BufferGeometry;
  spireMidGeo: THREE.BufferGeometry;
  archNearGeo: THREE.BufferGeometry;
  archMidGeo: THREE.BufferGeometry;
  volcanoNearGeo: THREE.BufferGeometry;
  volcanoMidGeo: THREE.BufferGeometry;
  saguaro1ArmGeo: THREE.BufferGeometry;
  saguaro2ArmGeo: THREE.BufferGeometry;
  palmFrond3dGeo: THREE.BufferGeometry;
  shrubDesert3dGeo: THREE.BufferGeometry;
  shrubOasis3dGeo: THREE.BufferGeometry;
  grassDesert3dGeo: THREE.BufferGeometry;
  grassOasis3dGeo: THREE.BufferGeometry;
  grassAlpine3dGeo: THREE.BufferGeometry;
  alpineTrees: AlpineTree3DAssets;
  farHorizonForestClusterGeo: THREE.BufferGeometry;
  farHorizonCanyonNearGeo: THREE.BufferGeometry;
  farHorizonCanyonFarGeo: THREE.BufferGeometry;
}

class AssetRegistryImpl {
  private baked: BakedWorldAssets | null = null;
  private gltfLoader: GLTFLoader | null = null;
  private readonly gltfCache = new Map<string, THREE.Group>();
  private readonly externalManifest = new Map<string, string>();

  /** Registers an explicit relative ./assets/models/<slug>.glb asset when bundled. */
  public registerExternalGltf(slug: string, fileName: string): void {
    this.externalManifest.set(slug, `${MODELS_BASE_URL}${fileName}`);
  }

  /**
   * Loads an optional registered GLTF/GLB override from relative `./assets/models/`.
   * Never issues unguarded fetches for unbundled URLs so console stays clean of 404s.
   */
  public async loadRegisteredGltf(slug: string): Promise<THREE.Group | null> {
    const cached = this.gltfCache.get(slug);
    if (cached) return cached.clone();
    const url = this.externalManifest.get(slug);
    if (!url) return null;
    if (!this.gltfLoader) {
      this.gltfLoader = new GLTFLoader();
    }
    try {
      const gltf = await this.gltfLoader.loadAsync(url);
      this.gltfCache.set(slug, gltf.scene);
      return gltf.scene.clone();
    } catch {
      return null;
    }
  }

  /** Pre-bakes and caches all shared world & 3D foliage geometries ONCE before gameplay starts. */
  public warmup(): BakedWorldAssets {
    if (this.baked) return this.baked;

    const canyonRings = buildFarHorizonCanyonRingGeo();
    this.baked = {
      mesaNearGeo: buildMesaLodGeo(28, 14),
      mesaMidGeo: buildMesaLodGeo(12, 6),
      spireNearGeo: buildSpireLodGeo(22, 14),
      spireMidGeo: buildSpireLodGeo(10, 6),
      archNearGeo: buildArchLodGeo(14, 36),
      archMidGeo: buildArchLodGeo(8, 16),
      volcanoNearGeo: buildVolcanoLodGeo(34, 18),
      volcanoMidGeo: buildVolcanoLodGeo(14, 8),
      saguaro1ArmGeo: buildMergedSaguaroGeo(false),
      saguaro2ArmGeo: buildMergedSaguaroGeo(true),
      palmFrond3dGeo: buildSculpted3DPalmFrondGeo(),
      shrubDesert3dGeo: buildVolumetric3DShrubGeo('desert'),
      shrubOasis3dGeo: buildVolumetric3DShrubGeo('oasis'),
      grassDesert3dGeo: build3DGrassTuftGeo('desert'),
      grassOasis3dGeo: build3DGrassTuftGeo('oasis'),
      grassAlpine3dGeo: build3DGrassTuftGeo('alpine'),
      alpineTrees: buildAlpineTree3DAssets(),
      farHorizonForestClusterGeo: buildFarHorizonForestClusterGeo(),
      farHorizonCanyonNearGeo: canyonRings.nearRingGeo,
      farHorizonCanyonFarGeo: canyonRings.farRingGeo,
    };
    return this.baked;
  }

  public get(): BakedWorldAssets {
    return this.warmup();
  }

  public dispose(): void {
    if (this.baked) {
      this.baked.mesaNearGeo.dispose();
      this.baked.mesaMidGeo.dispose();
      this.baked.spireNearGeo.dispose();
      this.baked.spireMidGeo.dispose();
      this.baked.archNearGeo.dispose();
      this.baked.archMidGeo.dispose();
      this.baked.volcanoNearGeo.dispose();
      this.baked.volcanoMidGeo.dispose();
      this.baked.saguaro1ArmGeo.dispose();
      this.baked.saguaro2ArmGeo.dispose();
      this.baked.palmFrond3dGeo.dispose();
      this.baked.shrubDesert3dGeo.dispose();
      this.baked.shrubOasis3dGeo.dispose();
      this.baked.grassDesert3dGeo.dispose();
      this.baked.grassOasis3dGeo.dispose();
      this.baked.grassAlpine3dGeo.dispose();
      this.baked.alpineTrees.coniferTrunkGeo.dispose();
      this.baked.alpineTrees.coniferCanopyGeo.dispose();
      this.baked.alpineTrees.coniferCanopyMidGeo.dispose();
      this.baked.alpineTrees.broadleafTrunkGeo.dispose();
      this.baked.alpineTrees.broadleafCanopyGeo.dispose();
      this.baked.alpineTrees.broadleafCanopyMidGeo.dispose();
      this.baked.alpineTrees.lowPolyTrunkGeo.dispose();
      this.baked.alpineTrees.lowPolyCanopyGeo.dispose();
      this.baked.farHorizonForestClusterGeo.dispose();
      this.baked.farHorizonCanyonNearGeo.dispose();
      this.baked.farHorizonCanyonFarGeo.dispose();
      this.baked = null;
    }
    for (const scene of this.gltfCache.values()) {
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            for (const m of obj.material) m.dispose();
          } else {
            obj.material?.dispose();
          }
        }
      });
    }
    this.gltfCache.clear();
  }
}

export const AssetRegistry = new AssetRegistryImpl();
