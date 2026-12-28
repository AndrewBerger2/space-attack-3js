/**
 * Space Attack 3JS — Zero-Dependency Static Mesh Optimizer
 * Module: 1.3 3D Models / mesh-optimizer.js
 *
 * Pure ES module (imports ONLY ../vendor/three.module.js — zero CDN / utils).
 * Merges static leaf THREE.Mesh children that share the same material, shadow
 * flags, and renderOrder into a single BufferGeometry per bucket to slash
 * WebGL2 draw calls on integrated GPUs (Radeon 880M target).
 *
 * Exports:
 *   - mergeStaticByMaterial(rootGroup, opts)
 */

import * as THREE from '../vendor/three.module.js';

/**
 * Default protection matcher covering animated nodes, sockets, rig joints,
 * VFX shells, and interactive parts across all Space Attack 3JS models.
 * Word-safe for `arm`/`leg` so static props like `armoryStation` still merge.
 */
const DEFAULT_SKIP_RE =
  /SOCKET_|muzzle|eject|barrel|thruster|nozzle|plume|engine|canopy|shield|core|hyperdrive|turret|gen_|wingTip|stabilizer|aileron|flap|canard|mantle|hips|spine|chest|shoulder|upperArm|forearm|hand[LR]?$|thigh|shin|boot|jetpack|landingGear|gear[LRF]?$|ledRing|hudScreen|cockpit|grappleLauncher|(?:^|_)head(?:$|_|Mesh|Pivot|Group)|(?:^|_)arm[LR]?(?:$|_)|(?:^|_)leg[LR]?(?:$|_)/i;

const _invRoot = new THREE.Matrix4();
const _relMatrix = new THREE.Matrix4();

function buildSkipMatcher(skipNames, extraSkipNames) {
  const matchers = [];
  const addSpec = (spec) => {
    if (!spec) return;
    if (spec instanceof RegExp) {
      matchers.push((name) => spec.test(name));
    } else if (typeof spec === 'function') {
      matchers.push(spec);
    } else if (Array.isArray(spec)) {
      for (let i = 0; i < spec.length; i++) {
        const entry = spec[i];
        if (entry instanceof RegExp) {
          matchers.push((name) => entry.test(name));
        } else if (typeof entry === 'string' && entry.length > 0) {
          const lower = entry.toLowerCase();
          matchers.push((name) => name.toLowerCase().includes(lower));
        }
      }
    } else if (typeof spec === 'string' && spec.length > 0) {
      const lower = spec.toLowerCase();
      matchers.push((name) => name.toLowerCase().includes(lower));
    }
  };

  addSpec(skipNames !== undefined ? skipNames : DEFAULT_SKIP_RE);
  addSpec(extraSkipNames);

  return (name) => {
    if (!name) return false;
    for (let i = 0; i < matchers.length; i++) {
      if (matchers[i](name)) return true;
    }
    return false;
  };
}

function isProtectedInHierarchy(obj, rootGroup, isSkippedName) {
  let cur = obj;
  while (cur && cur !== rootGroup) {
    if (cur.visible === false) return true;
    if (cur.userData && cur.userData.noMerge === true) return true;
    if (cur.name && isSkippedName(cur.name)) return true;
    cur = cur.parent;
  }
  return false;
}

function countRenderableMeshes(rootGroup) {
  let count = 0;
  rootGroup.traverse((obj) => {
    if (obj.isMesh) count += 1;
  });
  return count;
}

function hasUsableAttr(geo, name, expectedItemSize) {
  const attr = geo.attributes && geo.attributes[name];
  return Boolean(
    attr &&
      !attr.isInterleavedBufferAttribute &&
      attr.array &&
      attr.itemSize === expectedItemSize &&
      attr.count > 0
  );
}

/**
 * Swaps vertices (i+1, i+2) for every triangle in a non-indexed BufferAttribute
 * so negative-determinant transforms preserve outward-facing winding order.
 */
function flipTriangleWinding(attr) {
  const arr = attr.array;
  const s = attr.itemSize;
  const triStride = s * 3;
  for (let i = 0; i + triStride <= arr.length; i += triStride) {
    for (let k = 0; k < s; k++) {
      const i1 = i + s + k;
      const i2 = i + s * 2 + k;
      const tmp = arr[i1];
      arr[i1] = arr[i2];
      arr[i2] = tmp;
    }
  }
  attr.needsUpdate = true;
}

/**
 * Merges an array of prepared non-indexed BufferGeometries into one geometry
 * sharing compatible position/normal/uv/color attributes.
 */
function mergePreparedGeometries(items, flags) {
  let totalVerts = 0;
  for (let i = 0; i < items.length; i++) {
    totalVerts += items[i].geo.attributes.position.count;
  }

  const posOut = new Float32Array(totalVerts * 3);
  const normOut = flags.hasNormal ? new Float32Array(totalVerts * 3) : null;
  const uvOut = flags.hasUv ? new Float32Array(totalVerts * 2) : null;
  const colOut = flags.colorSize > 0 ? new Float32Array(totalVerts * flags.colorSize) : null;

  let offset = 0;
  for (let i = 0; i < items.length; i++) {
    const g = items[i].geo;
    const pos = g.attributes.position;
    const vCount = pos.count;

    posOut.set(pos.array.subarray(0, vCount * 3), offset * 3);

    if (normOut) {
      const norm = g.attributes.normal;
      if (norm && norm.itemSize === 3 && norm.count >= vCount) {
        normOut.set(norm.array.subarray(0, vCount * 3), offset * 3);
      }
    }

    if (uvOut) {
      const uv = g.attributes.uv;
      if (uv && uv.itemSize === 2 && uv.count >= vCount) {
        uvOut.set(uv.array.subarray(0, vCount * 2), offset * 2);
      }
    }

    if (colOut) {
      const col = g.attributes.color;
      const cs = flags.colorSize;
      if (col && col.itemSize === cs && col.count >= vCount) {
        if (col.array instanceof Float32Array && !col.normalized) {
          colOut.set(col.array.subarray(0, vCount * cs), offset * cs);
        } else {
          const base = offset * cs;
          for (let v = 0; v < vCount; v++) {
            const dst = base + v * cs;
            colOut[dst] = col.getX(v);
            colOut[dst + 1] = col.getY(v);
            colOut[dst + 2] = col.getZ(v);
            if (cs === 4) colOut[dst + 3] = col.getW(v);
          }
        }
      }
    }

    offset += vCount;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
  if (normOut) merged.setAttribute('normal', new THREE.BufferAttribute(normOut, 3));
  if (uvOut) merged.setAttribute('uv', new THREE.BufferAttribute(uvOut, 2));
  if (colOut) merged.setAttribute('color', new THREE.BufferAttribute(colOut, flags.colorSize));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Walks `rootGroup` and merges static leaf THREE.Mesh children sharing the same
 * material, shadow flags, renderOrder, and color-attribute layout into 1 mesh
 * per bucket inside `rootGroup`'s local coordinate space.
 *
 * @param {THREE.Object3D} rootGroup
 * @param {object} [opts]
 * @param {RegExp|Array<string|RegExp>|Function} [opts.skipNames] - Overrides default skip matcher
 * @param {RegExp|Array<string|RegExp>|Function} [opts.extraSkipNames] - Extends active skip matcher
 * @param {string} [opts.namePrefix='mergedStatic'] - Prefix for merged mesh names
 * @param {boolean} [opts.disposeOriginals=false] - Dispose original geometries (enable only if unshared)
 * @param {boolean} [opts.matrixAutoUpdate=true] - Set false on permanently static merged groups
 * @returns {{ mergedMeshes: THREE.Mesh[], beforeCount: number, afterCount: number, savedDrawCalls: number }}
 */
export function mergeStaticByMaterial(rootGroup, opts = {}) {
  if (!rootGroup || typeof rootGroup.traverse !== 'function') {
    return { mergedMeshes: [], beforeCount: 0, afterCount: 0, savedDrawCalls: 0 };
  }

  rootGroup.updateMatrixWorld(true);
  const det = rootGroup.matrixWorld.determinant();
  if (!Number.isFinite(det) || Math.abs(det) < 1e-10) {
    const count = countRenderableMeshes(rootGroup);
    return { mergedMeshes: [], beforeCount: count, afterCount: count, savedDrawCalls: 0 };
  }
  _invRoot.copy(rootGroup.matrixWorld).invert();

  const beforeCount = countRenderableMeshes(rootGroup);
  const isSkippedName = buildSkipMatcher(opts.skipNames, opts.extraSkipNames);
  const namePrefix = opts.namePrefix || 'mergedStatic';
  const disposeOriginals = Boolean(opts.disposeOriginals);
  const matrixAutoUpdate = opts.matrixAutoUpdate !== false;

  // 1. Collect eligible static leaf meshes grouped by compatible material bucket
  const buckets = new Map();
  rootGroup.traverse((obj) => {
    if (!obj.isMesh || obj.isInstancedMesh || obj.isSkinnedMesh) return;
    if (Array.isArray(obj.material) || !obj.material) return;
    if (isProtectedInHierarchy(obj, rootGroup, isSkippedName)) return;

    const geo = obj.geometry;
    if (!geo || !hasUsableAttr(geo, 'position', 3)) return;
    if (geo.morphAttributes && Object.keys(geo.morphAttributes).length > 0) return;
    if (geo.drawRange && (geo.drawRange.start !== 0 || geo.drawRange.count !== Infinity)) return;

    const triVerts = geo.index ? geo.index.count : geo.attributes.position.count;
    if (triVerts <= 0 || triVerts % 3 !== 0) return;

    const colAttr = geo.attributes.color;
    const colorSize = colAttr && (colAttr.itemSize === 3 || colAttr.itemSize === 4) ? colAttr.itemSize : 0;
    const mat = obj.material;
    const key = [
      mat.uuid,
      obj.castShadow ? 1 : 0,
      obj.receiveShadow ? 1 : 0,
      obj.renderOrder || 0,
      colorSize,
    ].join('|');

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: mat,
        castShadow: Boolean(obj.castShadow),
        receiveShadow: Boolean(obj.receiveShadow),
        renderOrder: obj.renderOrder || 0,
        colorSize,
        meshes: [],
      };
      buckets.set(key, bucket);
    }
    bucket.meshes.push(obj);
  });

  // 2. Transform, normalize, merge, swap, and dispose temporary clones per bucket
  const mergedMeshes = [];
  let bucketIdx = 0;

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;

    let anyNormal = false;
    let anyUv = false;
    const prepared = [];

    for (let i = 0; i < bucket.meshes.length; i++) {
      const mesh = bucket.meshes[i];
      const cloned = mesh.geometry.clone();
      let g = cloned;
      if (cloned.index) {
        g = cloned.toNonIndexed();
        cloned.dispose();
      }

      _relMatrix.multiplyMatrices(_invRoot, mesh.matrixWorld);
      g.applyMatrix4(_relMatrix);

      if (_relMatrix.determinant() < 0) {
        flipTriangleWinding(g.attributes.position);
        if (hasUsableAttr(g, 'normal', 3)) flipTriangleWinding(g.attributes.normal);
        if (hasUsableAttr(g, 'uv', 2)) flipTriangleWinding(g.attributes.uv);
        if (bucket.colorSize > 0 && hasUsableAttr(g, 'color', bucket.colorSize)) {
          flipTriangleWinding(g.attributes.color);
        }
      }

      if (hasUsableAttr(g, 'normal', 3)) anyNormal = true;
      if (hasUsableAttr(g, 'uv', 2)) anyUv = true;
      prepared.push({ mesh, geo: g });
    }

    // Backfill normals on geometries missing them when the bucket uses normals
    if (anyNormal) {
      for (let i = 0; i < prepared.length; i++) {
        if (!hasUsableAttr(prepared[i].geo, 'normal', 3)) {
          prepared[i].geo.computeVertexNormals();
        }
      }
    }

    const mergedGeo = mergePreparedGeometries(prepared, {
      hasNormal: anyNormal,
      hasUv: anyUv,
      colorSize: bucket.colorSize,
    });

    const matLabel = bucket.material.name || bucket.material.type || 'mat';
    const mergedMesh = new THREE.Mesh(mergedGeo, bucket.material);
    mergedMesh.name = `${namePrefix}_${matLabel}_${bucketIdx++}`;
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.renderOrder = bucket.renderOrder;
    mergedMesh.matrixAutoUpdate = matrixAutoUpdate;
    mergedMesh.userData.isMergedStatic = true;
    mergedMesh.userData.noMerge = true;

    rootGroup.add(mergedMesh);
    mergedMeshes.push(mergedMesh);

    for (let i = 0; i < prepared.length; i++) {
      const { mesh, geo } = prepared[i];
      if (mesh.parent) mesh.parent.remove(mesh);
      geo.dispose();
      if (disposeOriginals && mesh.geometry) {
        mesh.geometry.dispose();
      }
    }
  }

  const afterCount = countRenderableMeshes(rootGroup);
  return {
    mergedMeshes,
    beforeCount,
    afterCount,
    savedDrawCalls: Math.max(0, beforeCount - afterCount),
  };
}

export default mergeStaticByMaterial;
