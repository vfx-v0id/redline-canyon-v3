import * as THREE from 'three';

export interface BatchKeyInput {
  geometryUuid: string;
  materialUuid: string;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  frustumCulled: boolean;
}

export interface BatchResult {
  batchedMeshCount: number;
  instancedMeshCount: number;
  drawCallsSaved: number;
}

interface MeshBucket {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  frustumCulled: boolean;
  meshes: THREE.Mesh[];
}

const _rootInv = new THREE.Matrix4();
const _localMat = new THREE.Matrix4();

export function makeBatchKey(input: BatchKeyInput): string {
  return [
    input.geometryUuid,
    input.materialUuid,
    input.castShadow ? 1 : 0,
    input.receiveShadow ? 1 : 0,
    input.renderOrder,
    input.frustumCulled ? 1 : 0,
  ].join('|');
}

function hasExcludedAncestor(node: THREE.Object3D, root: THREE.Object3D): boolean {
  let curr: THREE.Object3D | null = node;
  while (curr && curr !== root) {
    if (!curr.visible || curr.userData?.noBatch === true) {
      return true;
    }
    curr = curr.parent;
  }
  return false;
}

/**
 * Batches static descendant meshes that share the same geometry, single material,
 * shadow flags, render order, and frustum-culling setting into InstancedMesh objects.
 *
 * Preserves exact transforms (relative to `root`), materials, shadows, and visuals
 * while cutting draw calls substantially on scenes with repeated parts.
 */
export function batchStaticMeshes(root: THREE.Object3D): BatchResult {
  root.updateMatrixWorld(true);
  _rootInv.copy(root.matrixWorld).invert();

  const buckets = new Map<string, MeshBucket>();

  root.traverse((obj) => {
    if (obj === root) return;
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj instanceof THREE.InstancedMesh || obj instanceof THREE.SkinnedMesh) return;
    if (Array.isArray(obj.material)) return;
    if (obj.userData?.noBatch === true || obj.userData?.disposeGeo === true) return;
    if (hasExcludedAncestor(obj, root)) return;

    const key = makeBatchKey({
      geometryUuid: obj.geometry.uuid,
      materialUuid: obj.material.uuid,
      castShadow: obj.castShadow,
      receiveShadow: obj.receiveShadow,
      renderOrder: obj.renderOrder,
      frustumCulled: obj.frustumCulled,
    });

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        geometry: obj.geometry,
        material: obj.material,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        renderOrder: obj.renderOrder,
        frustumCulled: obj.frustumCulled,
        meshes: [],
      };
      buckets.set(key, bucket);
    }
    bucket.meshes.push(obj);
  });

  let batchedMeshCount = 0;
  let instancedMeshCount = 0;
  let drawCallsSaved = 0;
  const touchedParents = new Set<THREE.Object3D>();

  for (const bucket of buckets.values()) {
    const count = bucket.meshes.length;
    if (count < 2) continue;

    const inst = new THREE.InstancedMesh(bucket.geometry, bucket.material, count);
    inst.castShadow = bucket.castShadow;
    inst.receiveShadow = bucket.receiveShadow;
    inst.renderOrder = bucket.renderOrder;
    inst.frustumCulled = bucket.frustumCulled;
    inst.userData = { batched: true };
    inst.matrixAutoUpdate = false;
    inst.updateMatrix();

    for (let i = 0; i < count; i++) {
      const mesh = bucket.meshes[i];
      _localMat.multiplyMatrices(_rootInv, mesh.matrixWorld);
      inst.setMatrixAt(i, _localMat);

      if (mesh.parent) {
        touchedParents.add(mesh.parent);
        mesh.parent.remove(mesh);
      }
    }

    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.computeBoundingBox();
    root.add(inst);

    batchedMeshCount += count;
    instancedMeshCount += 1;
    drawCallsSaved += count - 1;
  }

  // Prune empty intermediate Group wrappers left behind to keep scene traversal lean.
  for (const parent of touchedParents) {
    let curr: THREE.Object3D | null = parent;
    while (curr && curr !== root && curr.children.length === 0) {
      const next: THREE.Object3D | null = curr.parent;
      if (next && curr instanceof THREE.Group && !curr.userData?.keepEmpty) {
        next.remove(curr);
      }
      curr = next;
    }
  }

  return { batchedMeshCount, instancedMeshCount, drawCallsSaved };
}
