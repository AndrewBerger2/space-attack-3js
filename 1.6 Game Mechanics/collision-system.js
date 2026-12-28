/**
 * Space Attack 3JS — Unified Collision & Spatial Physics System
 * Module: 1.6 Game Mechanics / collision-system.js
 *
 * Zero-GC scratch-vector spatial engine providing:
 *   - Static world AABBs (hangar floor/walls/ceiling, launch gate frame, covers, armory, core)
 *   - Dynamic oriented local boxes attached to moving/rotating THREE.Object3D parents
 *     (Enemy Mothership hull slabs, prow mandibles, flank wings, citadel, angled wings)
 *   - Static & dynamic spheres (asteroids, shield generators, cores)
 *   - Smooth multi-iteration sliding push-out (preserves tangential velocity, zero snag/jitter)
 *   - Fast accurate raycast returning { hit, distance, point, normal, collider, meta, isWall }
 *   - Instant hasLineOfSight(a, b, opts) occlusion test for AI bots & enemies
 *
 * Import Three.js strictly from ../vendor/three.module.js.
 */

import * as THREE from '../vendor/three.module.js';

// ---------------------------------------------------------------------------
// Module-level zero-GC scratch math objects
// ---------------------------------------------------------------------------
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
const _localOrigin = new THREE.Vector3();
const _localEnd = new THREE.Vector3();
const _localDir = new THREE.Vector3();
const _partOrigin = new THREE.Vector3();
const _partEnd = new THREE.Vector3();
const _partDir = new THREE.Vector3();
const _hitNormal = new THREE.Vector3();
const _bestNormal = new THREE.Vector3();
const _pushVec = new THREE.Vector3();
const _velVec = new THREE.Vector3();
const _quatTmp = new THREE.Quaternion();
const _eulerTmp = new THREE.Euler();
const _scaleOne = new THREE.Vector3(1, 1, 1);
const _identityParent = new THREE.Object3D();
_identityParent.updateMatrixWorld(true);

const EPS = 1e-6;

// ---------------------------------------------------------------------------
// Lightweight input readers (accept THREE.Vector3, {x,y,z}, or [x,y,z])
// ---------------------------------------------------------------------------
function readVec3(src, out) {
  if (Array.isArray(src)) {
    out.set(src[0] || 0, src[1] || 0, src[2] || 0);
  } else {
    out.set(src.x || 0, src.y || 0, src.z || 0);
  }
  return out;
}

function writeVec3(dst, x, y, z) {
  if (Array.isArray(dst)) {
    dst[0] = x;
    dst[1] = y;
    dst[2] = z;
  } else {
    dst.x = x;
    dst.y = y;
    dst.z = z;
  }
}

function getVecX(v) { return Array.isArray(v) ? v[0] : v.x; }
function getVecY(v) { return Array.isArray(v) ? v[1] : v.y; }
function getVecZ(v) { return Array.isArray(v) ? v[2] : v.z; }

// ---------------------------------------------------------------------------
// Metadata & filter helpers
// ---------------------------------------------------------------------------
let _nextColliderId = 1;

function buildTagsSet(meta) {
  const tags = new Set();
  if (!meta) return tags;
  if (typeof meta.tag === 'string' && meta.tag.length > 0) tags.add(meta.tag);
  if (typeof meta.kind === 'string' && meta.kind.length > 0) tags.add(meta.kind);
  if (meta.tags) {
    if (meta.tags instanceof Set) {
      meta.tags.forEach((t) => tags.add(t));
    } else if (Array.isArray(meta.tags)) {
      for (let i = 0; i < meta.tags.length; i++) {
        if (meta.tags[i]) tags.add(meta.tags[i]);
      }
    }
  }
  return tags;
}

function normalizeMeta(meta, defaultOwner = null) {
  const m = meta || {};
  const id = m.id !== undefined ? m.id : `col_${_nextColliderId++}`;
  const isWall = m.isWall !== undefined ? !!m.isWall : true;
  const blocksSight = m.blocksSight !== undefined ? !!m.blocksSight : true;
  const blocksBullets = m.blocksBullets !== undefined ? !!m.blocksBullets : true;
  const blocksMovement = m.blocksMovement !== undefined ? !!m.blocksMovement : true;
  const owner = m.owner !== undefined ? m.owner : defaultOwner;
  const tags = buildTagsSet(m);

  return {
    id,
    meta: m,
    tag: m.tag || m.kind || '',
    tags,
    isWall,
    blocksSight,
    blocksBullets,
    blocksMovement,
    owner,
    active: true,
  };
}

function matchesTagSet(colTags, queryTags) {
  if (!queryTags) return false;
  if (queryTags instanceof Set) {
    for (const t of queryTags) {
      if (colTags.has(t)) return true;
    }
    return false;
  }
  if (Array.isArray(queryTags)) {
    for (let i = 0; i < queryTags.length; i++) {
      if (colTags.has(queryTags[i])) return true;
    }
    return false;
  }
  if (typeof queryTags === 'string') {
    return colTags.has(queryTags);
  }
  return false;
}

function matchesFilter(col, opts, defaultChannel = null) {
  if (!col.active) return false;

  const channel = (opts && opts.channel) || defaultChannel;
  if (channel === 'movement' && !col.blocksMovement) return false;
  if (channel === 'bullet' && !col.blocksBullets) return false;
  if (channel === 'sight' && !col.blocksSight) return false;

  if (!opts) return true;

  if (opts.ignoreObject) {
    const ign = opts.ignoreObject;
    if (col.owner === ign || col.parentObj === ign || col.meta.object === ign) {
      return false;
    }
  }

  if (opts.ignoreObjects) {
    const list = opts.ignoreObjects;
    if (list instanceof Set) {
      if (list.has(col.owner) || list.has(col.parentObj) || list.has(col.meta.object)) return false;
    } else if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) {
        const ign = list[i];
        if (col.owner === ign || col.parentObj === ign || col.meta.object === ign) return false;
      }
    }
  }

  if (opts.ignoreTags && matchesTagSet(col.tags, opts.ignoreTags)) {
    return false;
  }

  if (opts.includeTags && !matchesTagSet(col.tags, opts.includeTags)) {
    return false;
  }

  if (opts.filter && !opts.filter(col)) {
    return false;
  }

  return true;
}

// ---------------------------------------------------------------------------
// Analytic slab & sphere math (zero allocation)
// ---------------------------------------------------------------------------

/**
 * Ray vs Axis-Aligned Box slab test using parametric u in [0, 1] along segment
 * (ox,oy,oz) + u*(dx,dy,dz).
 * Stores normal into outNormal. Returns parametric u in [0, 1] or -1 on miss.
 */
function intersectRayAABB(
  ox, oy, oz,
  dx, dy, dz,
  minX, minY, minZ,
  maxX, maxY, maxZ,
  outNormal,
  ignoreInside = false
) {
  let tMin = 0.0;
  let tMax = 1.0;
  let nx = 0, ny = 0, nz = 0;

  // X slab
  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return -1;
  } else {
    const invD = 1.0 / dx;
    let t1 = (minX - ox) * invD;
    let t2 = (maxX - ox) * invD;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1; t1 = t2; t2 = tmp;
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nx = sign; ny = 0; nz = 0;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  // Y slab
  if (Math.abs(dy) < 1e-8) {
    if (oy < minY || oy > maxY) return -1;
  } else {
    const invD = 1.0 / dy;
    let t1 = (minY - oy) * invD;
    let t2 = (maxY - oy) * invD;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1; t1 = t2; t2 = tmp;
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nx = 0; ny = sign; nz = 0;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  // Z slab
  if (Math.abs(dz) < 1e-8) {
    if (oz < minZ || oz > maxZ) return -1;
  } else {
    const invD = 1.0 / dz;
    let t1 = (minZ - oz) * invD;
    let t2 = (maxZ - oz) * invD;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1; t1 = t2; t2 = tmp;
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nx = 0; ny = 0; nz = sign;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  // Origin strictly inside box?
  const inside = ox >= minX && ox <= maxX && oy >= minY && oy <= maxY && oz >= minZ && oz <= maxZ;
  if (inside) {
    if (ignoreInside) return -1;
    // Choose nearest face normal pointing outward
    const dMinX = ox - minX, dMaxX = maxX - ox;
    const dMinY = oy - minY, dMaxY = maxY - oy;
    const dMinZ = oz - minZ, dMaxZ = maxZ - oz;
    let best = dMinX; nx = -1; ny = 0; nz = 0;
    if (dMaxX < best) { best = dMaxX; nx = 1; ny = 0; nz = 0; }
    if (dMinY < best) { best = dMinY; nx = 0; ny = -1; nz = 0; }
    if (dMaxY < best) { best = dMaxY; nx = 0; ny = 1; nz = 0; }
    if (dMinZ < best) { best = dMinZ; nx = 0; ny = 0; nz = -1; }
    if (dMaxZ < best) { nx = 0; ny = 0; nz = 1; }
    outNormal.set(nx, ny, nz);
    return 0;
  }

  if (tMin < 0 || tMin > 1.0) return -1;
  outNormal.set(nx, ny, nz);
  return tMin;
}

/**
 * Ray vs Sphere test along segment (ox,oy,oz) + u*(dx,dy,dz), u in [0, 1].
 * Returns parametric u or -1 on miss.
 */
function intersectRaySphere(
  ox, oy, oz,
  dx, dy, dz,
  cx, cy, cz,
  radiusSq,
  outNormal,
  ignoreInside = false
) {
  const fx = ox - cx;
  const fy = oy - cy;
  const fz = oz - cz;
  const a = dx * dx + dy * dy + dz * dz;
  if (a < 1e-12) return -1;
  const b = 2.0 * (fx * dx + fy * dy + fz * dz);
  const c = (fx * fx + fy * fy + fz * fz) - radiusSq;

  if (c <= 0) {
    if (ignoreInside) return -1;
    const len = Math.sqrt(fx * fx + fy * fy + fz * fz);
    if (len > EPS) {
      outNormal.set(fx / len, fy / len, fz / len);
    } else {
      outNormal.set(0, 1, 0);
    }
    return 0;
  }

  const disc = b * b - 4.0 * a * c;
  if (disc < 0) return -1;

  const t = (-b - Math.sqrt(disc)) / (2.0 * a);
  if (t < 0 || t > 1.0) return -1;

  const hx = fx + dx * t;
  const hy = fy + dy * t;
  const hz = fz + dz * t;
  const len = Math.sqrt(hx * hx + hy * hy + hz * hz);
  if (len > EPS) {
    outNormal.set(hx / len, hy / len, hz / len);
  } else {
    outNormal.set(0, 1, 0);
  }
  return t;
}

/**
 * Closest-point push-out for sphere (sx,sy,sz,r) vs AABB (min..max).
 * Writes push vector (dx,dy,dz) and outward unit normal into outPush & outNormal.
 * Returns penetration depth (> 0 if colliding, 0 if separated).
 */
function resolveSphereAABB(
  sx, sy, sz, radius,
  minX, minY, minZ,
  maxX, maxY, maxZ,
  outPush,
  outNormal
) {
  const cx = sx < minX ? minX : (sx > maxX ? maxX : sx);
  const cy = sy < minY ? minY : (sy > maxY ? maxY : sy);
  const cz = sz < minZ ? minZ : (sz > maxZ ? maxZ : sz);

  const dx = sx - cx;
  const dy = sy - cy;
  const dz = sz - cz;
  const distSq = dx * dx + dy * dy + dz * dz;

  if (distSq > radius * radius) return 0;

  if (distSq > 1e-10) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    const nz = dz / dist;
    const depth = radius - dist;
    outNormal.set(nx, ny, nz);
    outPush.set(nx * depth, ny * depth, nz * depth);
    return depth;
  }

  // Sphere center is strictly inside the box — push out via nearest face!
  const dMinX = sx - minX;
  const dMaxX = maxX - sx;
  const dMinY = sy - minY;
  const dMaxY = maxY - sy;
  const dMinZ = sz - minZ;
  const dMaxZ = maxZ - sz;

  let minDist = dMinX;
  let nx = -1, ny = 0, nz = 0;

  if (dMaxX < minDist) { minDist = dMaxX; nx = 1; ny = 0; nz = 0; }
  if (dMinY < minDist) { minDist = dMinY; nx = 0; ny = -1; nz = 0; }
  if (dMaxY < minDist) { minDist = dMaxY; nx = 0; ny = 1; nz = 0; }
  if (dMinZ < minDist) { minDist = dMinZ; nx = 0; ny = 0; nz = -1; }
  if (dMaxZ < minDist) { minDist = dMaxZ; nx = 0; ny = 0; nz = 1; }

  const depth = minDist + radius;
  outNormal.set(nx, ny, nz);
  outPush.set(nx * depth, ny * depth, nz * depth);
  return depth;
}

// ---------------------------------------------------------------------------
// CollisionWorld
// ---------------------------------------------------------------------------
export class CollisionWorld {
  constructor() {
    /** @type {Array<object>} */
    this.boxes = [];
    /** @type {Array<object>} */
    this.localBoxes = [];
    /** @type {Array<object>} */
    this.spheres = [];
    /** @type {Array<object>} */
    this.dynamicSpheres = [];

    /**
     * Cached inverse & normal matrices per dynamic parent THREE.Object3D.
     * Snapshots matrixWorld elements so transforms refresh cleanly with zero GC.
     * @type {Map<THREE.Object3D, object>}
     */
    this._parentCache = new Map();
  }

  // -------------------------------------------------------------------------
  // Parent transform cache
  // -------------------------------------------------------------------------
  _getOrCreateCache(parentObj) {
    let entry = this._parentCache.get(parentObj);
    if (!entry) {
      entry = {
        obj: parentObj,
        worldMat: new THREE.Matrix4(),
        invMat: new THREE.Matrix4(),
        normMat: new THREE.Matrix3(),
        snap: new Float64Array(16),
        hasSnap: false,
        avgScale: 1.0,
      };
      this._parentCache.set(parentObj, entry);
    }
    return entry;
  }

  _syncCacheEntry(entry, forceUpdateWorld = false) {
    const obj = entry.obj;
    if (forceUpdateWorld && obj.updateWorldMatrix) {
      obj.updateWorldMatrix(true, false);
    } else if (obj.matrixAutoUpdate || obj.matrixWorldNeedsUpdate) {
      obj.updateMatrixWorld(false);
    }

    const els = obj.matrixWorld.elements;
    let dirty = !entry.hasSnap;
    if (!dirty) {
      const snap = entry.snap;
      for (let i = 0; i < 16; i++) {
        if (Math.abs(els[i] - snap[i]) > 1e-7) {
          dirty = true;
          break;
        }
      }
    }

    if (dirty) {
      entry.worldMat.copy(obj.matrixWorld);
      entry.invMat.copy(entry.worldMat).invert();
      entry.normMat.getNormalMatrix(entry.worldMat);
      for (let i = 0; i < 16; i++) {
        entry.snap[i] = els[i];
      }
      entry.hasSnap = true;
      // Approximate scale factor for local sphere radius conversion
      const sx = Math.hypot(els[0], els[1], els[2]);
      const sy = Math.hypot(els[4], els[5], els[6]);
      const sz = Math.hypot(els[8], els[9], els[10]);
      entry.avgScale = (sx + sy + sz) / 3 || 1.0;
    }

    return entry;
  }

  /**
   * Explicitly synchronizes cached world/inverse matrices for all dynamic parents.
   * Queries also auto-sync lazily if a parent's matrixWorld changes mid-frame.
   */
  syncTransforms(forceUpdateWorld = false) {
    this._parentCache.forEach((entry) => {
      this._syncCacheEntry(entry, forceUpdateWorld);
    });
  }

  // -------------------------------------------------------------------------
  // Collider registration
  // -------------------------------------------------------------------------

  /**
   * Adds a static world-space AABB collider defined by min & max corners.
   */
  addBox(min, max, meta = {}) {
    const ax = getVecX(min), ay = getVecY(min), az = getVecZ(min);
    const bx = getVecX(max), by = getVecY(max), bz = getVecZ(max);

    const minX = ax < bx ? ax : bx;
    const minY = ay < by ? ay : by;
    const minZ = az < bz ? az : bz;
    const maxX = ax > bx ? ax : bx;
    const maxY = ay > by ? ay : by;
    const maxZ = az > bz ? az : bz;

    const base = normalizeMeta(meta, null);
    const col = {
      ...base,
      type: 'box',
      parentObj: null,
      minX, minY, minZ,
      maxX, maxY, maxZ,
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
      center: [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5],
      half: [(maxX - minX) * 0.5, (maxY - minY) * 0.5, (maxZ - minZ) * 0.5],
    };

    this.boxes.push(col);
    return col;
  }

  /**
   * Adds a static world-space AABB collider defined by center & full size.
   */
  addBoxCenterSize(center, size, meta = {}) {
    const cx = getVecX(center), cy = getVecY(center), cz = getVecZ(center);
    const hx = Math.abs(getVecX(size)) * 0.5;
    const hy = Math.abs(getVecY(size)) * 0.5;
    const hz = Math.abs(getVecZ(size)) * 0.5;
    return this.addBox(
      [cx - hx, cy - hy, cz - hz],
      [cx + hx, cy + hy, cz + hz],
      meta
    );
  }

  /**
   * Adds a dynamic oriented box collider in parentObj's local coordinate frame.
   * Supports optional part-local rotation (`meta.rotation = [rx, ry, rz]` Euler XYZ
   * or `meta.quaternion = [x,y,z,w] / THREE.Quaternion`) for tilted wings/mandibles!
   */
  addLocalBox(parentObj, localCenter, localSize, meta = {}) {
    const hasRotMeta = !!(meta && (
      meta.quaternion ||
      (meta.rotation && (
        Math.abs(getVecX(meta.rotation)) > 1e-5 ||
        Math.abs(getVecY(meta.rotation)) > 1e-5 ||
        Math.abs(getVecZ(meta.rotation)) > 1e-5
      ))
    ));
    if (!parentObj && !hasRotMeta) {
      return this.addBoxCenterSize(localCenter, localSize, meta);
    }
    const effectiveParent = parentObj || _identityParent;

    const cx = getVecX(localCenter), cy = getVecY(localCenter), cz = getVecZ(localCenter);
    const hx = Math.abs(getVecX(localSize)) * 0.5;
    const hy = Math.abs(getVecY(localSize)) * 0.5;
    const hz = Math.abs(getVecZ(localSize)) * 0.5;

    const base = normalizeMeta(meta, parentObj || null);
    const cache = this._getOrCreateCache(effectiveParent);

    let hasPartRot = false;
    let partMat = null;
    let partInvMat = null;
    let partNormMat = null;

    const rot = meta && meta.rotation;
    const quat = meta && meta.quaternion;
    const hasNonZeroEuler = rot && (
      Math.abs(getVecX(rot)) > 1e-5 ||
      Math.abs(getVecY(rot)) > 1e-5 ||
      Math.abs(getVecZ(rot)) > 1e-5
    );

    if (hasNonZeroEuler || quat) {
      hasPartRot = true;
      partMat = new THREE.Matrix4();
      partInvMat = new THREE.Matrix4();
      partNormMat = new THREE.Matrix3();
      if (quat) {
        if (Array.isArray(quat)) {
          _quatTmp.set(quat[0], quat[1], quat[2], quat[3]);
        } else {
          _quatTmp.copy(quat);
        }
      } else {
        _eulerTmp.set(getVecX(rot), getVecY(rot), getVecZ(rot), 'XYZ');
        _quatTmp.setFromEuler(_eulerTmp);
      }
      _v0.set(cx, cy, cz);
      partMat.compose(_v0, _quatTmp, _scaleOne);
      partInvMat.copy(partMat).invert();
      partNormMat.getNormalMatrix(partMat);
    }

    const col = {
      ...base,
      type: 'localBox',
      parentObj: effectiveParent,
      _cache: cache,
      cx, cy, cz,
      hx, hy, hz,
      minX: cx - hx, minY: cy - hy, minZ: cz - hz,
      maxX: cx + hx, maxY: cy + hy, maxZ: cz + hz,
      hasPartRot,
      partMat,
      partInvMat,
      partNormMat,
    };

    this.localBoxes.push(col);
    return col;
  }

  /**
   * Convenience: registers a dynamic local box using local min/max bounds.
   */
  addLocalBoxMinMax(parentObj, localMin, localMax, meta = {}) {
    const ax = getVecX(localMin), ay = getVecY(localMin), az = getVecZ(localMin);
    const bx = getVecX(localMax), by = getVecY(localMax), bz = getVecZ(localMax);
    return this.addLocalBox(
      parentObj,
      [(ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5],
      [Math.abs(bx - ax), Math.abs(by - ay), Math.abs(bz - az)],
      meta
    );
  }

  /**
   * Adds a static world-space sphere collider (e.g., asteroids).
   */
  addSphere(center, radius, meta = {}) {
    const cx = getVecX(center), cy = getVecY(center), cz = getVecZ(center);
    const r = Math.max(0.01, Number(radius) || 0.5);
    const base = normalizeMeta(meta, null);
    const col = {
      ...base,
      type: 'sphere',
      parentObj: null,
      cx, cy, cz,
      radius: r,
      radiusSq: r * r,
    };
    this.spheres.push(col);
    return col;
  }

  /**
   * Adds a dynamic sphere collider attached to a moving/rotating parentObj
   * (e.g., Enemy Mothership Shield Generators or Core).
   */
  addDynamicSphere(parentObj, localCenter, radius, meta = {}) {
    if (!parentObj) {
      return this.addSphere(localCenter, radius, meta);
    }
    const lx = getVecX(localCenter), ly = getVecY(localCenter), lz = getVecZ(localCenter);
    const r = Math.max(0.01, Number(radius) || 0.5);
    const base = normalizeMeta(meta, parentObj);
    const cache = this._getOrCreateCache(parentObj);
    const col = {
      ...base,
      type: 'dynamicSphere',
      parentObj,
      _cache: cache,
      lx, ly, lz,
      radius: r,
      radiusSq: r * r,
      cx: lx, cy: ly, cz: lz,
    };
    this.dynamicSpheres.push(col);
    return col;
  }

  /**
   * Helper: bulk-registers an array of environment collider descriptors
   * (such as `friendlyMs.solidBoxes`, `enemyMs.hullParts`, or `asteroids.solidSpheres`).
   */
  addFromDescriptors(list, parentObj = null, defaultMeta = {}) {
    if (!Array.isArray(list)) return [];
    const added = [];
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (!d) continue;
      const merged = { ...defaultMeta, ...d, id: d.id };
      if (d.radius !== undefined && (d.center || d.pos)) {
        const c = d.center || d.pos;
        added.push(parentObj
          ? this.addDynamicSphere(parentObj, c, d.radius, merged)
          : this.addSphere(c, d.radius, merged));
      } else if (d.center && d.size) {
        added.push(parentObj
          ? this.addLocalBox(parentObj, d.center, d.size, merged)
          : (d.rotation || d.quaternion
            ? this.addLocalBox(defaultMeta.owner || null, d.center, d.size, merged)
            : this.addBoxCenterSize(d.center, d.size, merged)));
      } else if (d.min && d.max) {
        added.push(parentObj
          ? this.addLocalBoxMinMax(parentObj, d.min, d.max, merged)
          : this.addBox(d.min, d.max, merged));
      }
    }
    return added;
  }

  // -------------------------------------------------------------------------
  // Removal & cleanup
  // -------------------------------------------------------------------------
  removeCollider(col) {
    if (!col) return false;
    col.active = false;
    const arr = col.type === 'box'
      ? this.boxes
      : col.type === 'localBox'
        ? this.localBoxes
        : col.type === 'sphere'
          ? this.spheres
          : this.dynamicSpheres;
    const idx = arr.indexOf(col);
    if (idx !== -1) {
      arr.splice(idx, 1);
      return true;
    }
    return false;
  }

  /**
   * Removes all colliders owned by or parented to ownerObj.
   * Useful when destroying an Enemy Mothership or individual Shield Generator.
   */
  removeByOwner(ownerObj) {
    if (!ownerObj) return 0;
    let removed = 0;

    const prune = (arr) => {
      for (let i = arr.length - 1; i >= 0; i--) {
        const c = arr[i];
        if (c.owner === ownerObj || c.parentObj === ownerObj || c.meta.object === ownerObj) {
          c.active = false;
          arr.splice(i, 1);
          removed++;
        }
      }
    };

    prune(this.boxes);
    prune(this.localBoxes);
    prune(this.spheres);
    prune(this.dynamicSpheres);

    // Prune unused cache entry
    if (this._parentCache.has(ownerObj)) {
      let stillUsed = false;
      for (let i = 0; i < this.localBoxes.length; i++) {
        if (this.localBoxes[i].parentObj === ownerObj) { stillUsed = true; break; }
      }
      if (!stillUsed) {
        for (let i = 0; i < this.dynamicSpheres.length; i++) {
          if (this.dynamicSpheres[i].parentObj === ownerObj) { stillUsed = true; break; }
        }
      }
      if (!stillUsed) this._parentCache.delete(ownerObj);
    }

    return removed;
  }

  removeByTag(tag) {
    let removed = 0;
    const prune = (arr) => {
      for (let i = arr.length - 1; i >= 0; i--) {
        if (arr[i].tags.has(tag)) {
          arr[i].active = false;
          arr.splice(i, 1);
          removed++;
        }
      }
    };
    prune(this.boxes);
    prune(this.localBoxes);
    prune(this.spheres);
    prune(this.dynamicSpheres);
    return removed;
  }

  clear() {
    this.boxes.length = 0;
    this.localBoxes.length = 0;
    this.spheres.length = 0;
    this.dynamicSpheres.length = 0;
    this._parentCache.clear();
  }

  count() {
    return this.boxes.length + this.localBoxes.length + this.spheres.length + this.dynamicSpheres.length;
  }

  // -------------------------------------------------------------------------
  // Sphere resolution with silky multi-iteration sliding push-out
  // -------------------------------------------------------------------------

  /**
   * Resolves a sphere (pos, radius) against all active solid colliders.
   * Mutates `pos` directly (and `vel` if provided) to slide cleanly along surfaces
   * while preserving tangential velocity with zero snagging or jitter.
   *
   * @param {THREE.Vector3|{x,y,z}|number[]} pos
   * @param {number} radius
   * @param {THREE.Vector3|{x,y,z}|number[]|null} [vel=null]
   * @param {object|null} [opts=null] - { iterations, bounce, ignoreTags, includeTags, ignoreObject, filter, channel }
   * @returns {{ hit: boolean, normal: THREE.Vector3, meta: object|null, collider: object|null, hits: Array<object> }}
   */
  resolveSphere(pos, radius, vel = null, opts = null) {
    const iterations = (opts && opts.iterations) || 4;
    const bounce = (opts && opts.bounce) || 0;
    const hits = [];
    const seenColliders = new Set();

    let px = getVecX(pos);
    let py = getVecY(pos);
    let pz = getVecZ(pos);
    let hasVel = vel !== null && vel !== undefined;
    if (hasVel) readVec3(vel, _velVec);

    let anyHit = false;
    let primaryCollider = null;
    let primaryMeta = null;
    let primaryDepth = 0;
    _bestNormal.set(0, 1, 0);

    // Track synced parents within this call so we don't resync repeatedly
    const r = Math.max(0.01, radius);
    const syncedParents = this.localBoxes.length > 0 || this.dynamicSpheres.length > 0;
    if (syncedParents) {
      this._parentCache.forEach((entry) => this._syncCacheEntry(entry, false));
    }

    for (let iter = 0; iter < iterations; iter++) {
      let iterHit = false;

      // 1. Static AABBs
      for (let i = 0; i < this.boxes.length; i++) {
        const col = this.boxes[i];
        if (!matchesFilter(col, opts, 'movement')) continue;

        // Quick broadphase reject
        if (
          px + r < col.minX || px - r > col.maxX ||
          py + r < col.minY || py - r > col.maxY ||
          pz + r < col.minZ || pz - r > col.maxZ
        ) continue;

        const depth = resolveSphereAABB(
          px, py, pz, r,
          col.minX, col.minY, col.minZ,
          col.maxX, col.maxY, col.maxZ,
          _pushVec,
          _hitNormal
        );

        if (depth > 1e-6) {
          px += _pushVec.x;
          py += _pushVec.y;
          pz += _pushVec.z;
          iterHit = true;
          anyHit = true;

          if (hasVel) {
            const vn = _velVec.dot(_hitNormal);
            if (vn < 0) {
              _velVec.addScaledVector(_hitNormal, -(1 + bounce) * vn);
            }
          }

          if (depth > primaryDepth || !primaryCollider) {
            primaryDepth = depth;
            primaryCollider = col;
            primaryMeta = col.meta;
            _bestNormal.copy(_hitNormal);
          }

          if (!seenColliders.has(col)) {
            seenColliders.add(col);
            hits.push({
              collider: col,
              meta: col.meta,
              normal: _hitNormal.clone(),
              depth,
              point: new THREE.Vector3(px - _hitNormal.x * r, py - _hitNormal.y * r, pz - _hitNormal.z * r),
            });
          }
        }
      }

      // 2. Dynamic oriented local boxes (Enemy Mothership hull slabs, wings, prow, etc.)
      for (let i = 0; i < this.localBoxes.length; i++) {
        const col = this.localBoxes[i];
        if (!matchesFilter(col, opts, 'movement')) continue;

        const entry = col._cache;
        const localR = r / (entry.avgScale || 1.0);

        // Transform world sphere center into parent local space
        _v0.set(px, py, pz).applyMatrix4(entry.invMat);

        let depth = 0;
        if (col.hasPartRot) {
          // Transform into part-local space (centered at 0,0,0)
          _v1.copy(_v0).applyMatrix4(col.partInvMat);
          if (
            _v1.x + localR < -col.hx || _v1.x - localR > col.hx ||
            _v1.y + localR < -col.hy || _v1.y - localR > col.hy ||
            _v1.z + localR < -col.hz || _v1.z - localR > col.hz
          ) continue;

          depth = resolveSphereAABB(
            _v1.x, _v1.y, _v1.z, localR,
            -col.hx, -col.hy, -col.hz,
            col.hx, col.hy, col.hz,
            _pushVec,
            _hitNormal
          );

          if (depth > 1e-6) {
            // Transform push & normal back: part -> parent -> world
            _pushVec.applyMatrix3(col.partNormMat); // pure rotation preserves length
            _hitNormal.applyMatrix3(col.partNormMat);
            _pushVec.applyMatrix3(entry.normMat);
            _hitNormal.applyMatrix3(entry.normMat).normalize();
            // Scale push accurately back to world depth
            const worldDepth = depth * (entry.avgScale || 1.0);
            const pushLen = _pushVec.length();
            if (pushLen > 1e-8) {
              _pushVec.multiplyScalar(worldDepth / pushLen);
            } else {
              _pushVec.copy(_hitNormal).multiplyScalar(worldDepth);
            }
            depth = worldDepth;
          }
        } else {
          if (
            _v0.x + localR < col.minX || _v0.x - localR > col.maxX ||
            _v0.y + localR < col.minY || _v0.y - localR > col.maxY ||
            _v0.z + localR < col.minZ || _v0.z - localR > col.maxZ
          ) continue;

          depth = resolveSphereAABB(
            _v0.x, _v0.y, _v0.z, localR,
            col.minX, col.minY, col.minZ,
            col.maxX, col.maxY, col.maxZ,
            _pushVec,
            _hitNormal
          );

          if (depth > 1e-6) {
            _hitNormal.applyMatrix3(entry.normMat).normalize();
            const worldDepth = depth * (entry.avgScale || 1.0);
            _pushVec.copy(_hitNormal).multiplyScalar(worldDepth);
            depth = worldDepth;
          }
        }

        if (depth > 1e-6) {
          px += _pushVec.x;
          py += _pushVec.y;
          pz += _pushVec.z;
          iterHit = true;
          anyHit = true;

          if (hasVel) {
            const vn = _velVec.dot(_hitNormal);
            if (vn < 0) {
              _velVec.addScaledVector(_hitNormal, -(1 + bounce) * vn);
            }
          }

          if (depth > primaryDepth || !primaryCollider) {
            primaryDepth = depth;
            primaryCollider = col;
            primaryMeta = col.meta;
            _bestNormal.copy(_hitNormal);
          }

          if (!seenColliders.has(col)) {
            seenColliders.add(col);
            hits.push({
              collider: col,
              meta: col.meta,
              normal: _hitNormal.clone(),
              depth,
              point: new THREE.Vector3(px - _hitNormal.x * r, py - _hitNormal.y * r, pz - _hitNormal.z * r),
            });
          }
        }
      }

      // 3. Static spheres (Asteroids)
      for (let i = 0; i < this.spheres.length; i++) {
        const col = this.spheres[i];
        if (!matchesFilter(col, opts, 'movement')) continue;

        const sumR = r + col.radius;
        const dx = px - col.cx;
        const dy = py - col.cy;
        const dz = pz - col.cz;
        const distSq = dx * dx + dy * dy + dz * dz;

        if (distSq >= sumR * sumR) continue;

        let nx = 0, ny = 1, nz = 0, depth = sumR;
        if (distSq > 1e-10) {
          const dist = Math.sqrt(distSq);
          nx = dx / dist; ny = dy / dist; nz = dz / dist;
          depth = sumR - dist;
        }
        _hitNormal.set(nx, ny, nz);
        px += nx * depth;
        py += ny * depth;
        pz += nz * depth;
        iterHit = true;
        anyHit = true;

        if (hasVel) {
          const vn = _velVec.dot(_hitNormal);
          if (vn < 0) {
            _velVec.addScaledVector(_hitNormal, -(1 + bounce) * vn);
          }
        }

        if (depth > primaryDepth || !primaryCollider) {
          primaryDepth = depth;
          primaryCollider = col;
          primaryMeta = col.meta;
          _bestNormal.copy(_hitNormal);
        }

        if (!seenColliders.has(col)) {
          seenColliders.add(col);
          hits.push({
            collider: col,
            meta: col.meta,
            normal: _hitNormal.clone(),
            depth,
            point: new THREE.Vector3(col.cx + nx * col.radius, col.cy + ny * col.radius, col.cz + nz * col.radius),
          });
        }
      }

      // 4. Dynamic spheres (Shield Generators / Cores on moving ships)
      for (let i = 0; i < this.dynamicSpheres.length; i++) {
        const col = this.dynamicSpheres[i];
        if (!matchesFilter(col, opts, 'movement')) continue;

        const entry = col._cache;
        _v2.set(col.lx, col.ly, col.lz).applyMatrix4(entry.worldMat);
        const worldR = col.radius * (entry.avgScale || 1.0);
        const sumR = r + worldR;
        const dx = px - _v2.x;
        const dy = py - _v2.y;
        const dz = pz - _v2.z;
        const distSq = dx * dx + dy * dy + dz * dz;

        if (distSq >= sumR * sumR) continue;

        let nx = 0, ny = 1, nz = 0, depth = sumR;
        if (distSq > 1e-10) {
          const dist = Math.sqrt(distSq);
          nx = dx / dist; ny = dy / dist; nz = dz / dist;
          depth = sumR - dist;
        }
        _hitNormal.set(nx, ny, nz);
        px += nx * depth;
        py += ny * depth;
        pz += nz * depth;
        iterHit = true;
        anyHit = true;

        if (hasVel) {
          const vn = _velVec.dot(_hitNormal);
          if (vn < 0) {
            _velVec.addScaledVector(_hitNormal, -(1 + bounce) * vn);
          }
        }

        if (depth > primaryDepth || !primaryCollider) {
          primaryDepth = depth;
          primaryCollider = col;
          primaryMeta = col.meta;
          _bestNormal.copy(_hitNormal);
        }

        if (!seenColliders.has(col)) {
          seenColliders.add(col);
          hits.push({
            collider: col,
            meta: col.meta,
            normal: _hitNormal.clone(),
            depth,
            point: new THREE.Vector3(_v2.x + nx * worldR, _v2.y + ny * worldR, _v2.z + nz * worldR),
          });
        }
      }

      if (!iterHit) break;
    }

    if (anyHit) {
      writeVec3(pos, px, py, pz);
      if (hasVel) writeVec3(vel, _velVec.x, _velVec.y, _velVec.z);
    }

    return {
      hit: anyHit,
      normal: anyHit ? _bestNormal.clone() : new THREE.Vector3(0, 1, 0),
      meta: primaryMeta,
      collider: primaryCollider,
      hits,
    };
  }

  // -------------------------------------------------------------------------
  // Fast exact raycast
  // -------------------------------------------------------------------------

  /**
   * Raycasts against all active colliders matching `opts`.
   *
   * @param {THREE.Vector3|{x,y,z}|number[]} origin
   * @param {THREE.Vector3|{x,y,z}|number[]} dir
   * @param {number} [maxDist=500]
   * @param {object|null} [opts=null] - { ignoreTags, includeTags, ignoreObject, ignoreObjects, filter, channel, ignoreInside }
   * @returns {{ hit: boolean, distance: number, point: THREE.Vector3|null, normal: THREE.Vector3|null, collider: object|null, meta: object|null, isWall: boolean }}
   */
  raycast(origin, dir, maxDist = 500, opts = null) {
    readVec3(origin, _v3);
    readVec3(dir, _v4);
    const dirLen = _v4.length();
    if (dirLen < 1e-8 || maxDist <= 0) {
      return { hit: false, distance: maxDist, point: null, normal: null, collider: null, meta: null, isWall: false };
    }
    _v4.multiplyScalar(1.0 / dirLen); // unit world direction

    const ox = _v3.x, oy = _v3.y, oz = _v3.z;
    const dx = _v4.x * maxDist, dy = _v4.y * maxDist, dz = _v4.z * maxDist;
    const endX = ox + dx, endY = oy + dy, endZ = oz + dz;
    const ignoreInside = !!(opts && opts.ignoreInside);

    if (this.localBoxes.length > 0 || this.dynamicSpheres.length > 0) {
      this._parentCache.forEach((entry) => this._syncCacheEntry(entry, false));
    }

    let bestU = 1.000001;
    let bestCol = null;
    _bestNormal.set(0, 1, 0);

    // 1. Static AABBs
    for (let i = 0; i < this.boxes.length; i++) {
      const col = this.boxes[i];
      if (!matchesFilter(col, opts, null)) continue;

      const u = intersectRayAABB(
        ox, oy, oz, dx, dy, dz,
        col.minX, col.minY, col.minZ,
        col.maxX, col.maxY, col.maxZ,
        _hitNormal,
        ignoreInside
      );
      if (u >= 0 && u < bestU) {
        bestU = u;
        bestCol = col;
        _bestNormal.copy(_hitNormal);
      }
    }

    // 2. Dynamic oriented local boxes
    for (let i = 0; i < this.localBoxes.length; i++) {
      const col = this.localBoxes[i];
      if (!matchesFilter(col, opts, null)) continue;

      const entry = col._cache;
      _localOrigin.set(ox, oy, oz).applyMatrix4(entry.invMat);
      _localEnd.set(endX, endY, endZ).applyMatrix4(entry.invMat);

      let u = -1;
      if (col.hasPartRot) {
        _partOrigin.copy(_localOrigin).applyMatrix4(col.partInvMat);
        _partEnd.copy(_localEnd).applyMatrix4(col.partInvMat);
        _partDir.subVectors(_partEnd, _partOrigin);
        u = intersectRayAABB(
          _partOrigin.x, _partOrigin.y, _partOrigin.z,
          _partDir.x, _partDir.y, _partDir.z,
          -col.hx, -col.hy, -col.hz,
          col.hx, col.hy, col.hz,
          _hitNormal,
          ignoreInside
        );
        if (u >= 0 && u < bestU) {
          _hitNormal.applyMatrix3(col.partNormMat);
          _hitNormal.applyMatrix3(entry.normMat).normalize();
          bestU = u;
          bestCol = col;
          _bestNormal.copy(_hitNormal);
        }
      } else {
        _localDir.subVectors(_localEnd, _localOrigin);
        u = intersectRayAABB(
          _localOrigin.x, _localOrigin.y, _localOrigin.z,
          _localDir.x, _localDir.y, _localDir.z,
          col.minX, col.minY, col.minZ,
          col.maxX, col.maxY, col.maxZ,
          _hitNormal,
          ignoreInside
        );
        if (u >= 0 && u < bestU) {
          _hitNormal.applyMatrix3(entry.normMat).normalize();
          bestU = u;
          bestCol = col;
          _bestNormal.copy(_hitNormal);
        }
      }
    }

    // 3. Static spheres
    for (let i = 0; i < this.spheres.length; i++) {
      const col = this.spheres[i];
      if (!matchesFilter(col, opts, null)) continue;

      const u = intersectRaySphere(
        ox, oy, oz, dx, dy, dz,
        col.cx, col.cy, col.cz,
        col.radiusSq,
        _hitNormal,
        ignoreInside
      );
      if (u >= 0 && u < bestU) {
        bestU = u;
        bestCol = col;
        _bestNormal.copy(_hitNormal);
      }
    }

    // 4. Dynamic spheres
    for (let i = 0; i < this.dynamicSpheres.length; i++) {
      const col = this.dynamicSpheres[i];
      if (!matchesFilter(col, opts, null)) continue;

      const entry = col._cache;
      _v5.set(col.lx, col.ly, col.lz).applyMatrix4(entry.worldMat);
      const worldR = col.radius * (entry.avgScale || 1.0);
      const u = intersectRaySphere(
        ox, oy, oz, dx, dy, dz,
        _v5.x, _v5.y, _v5.z,
        worldR * worldR,
        _hitNormal,
        ignoreInside
      );
      if (u >= 0 && u < bestU) {
        bestU = u;
        bestCol = col;
        _bestNormal.copy(_hitNormal);
      }
    }

    if (!bestCol || bestU > 1.0) {
      return {
        hit: false,
        distance: maxDist,
        point: null,
        normal: null,
        collider: null,
        meta: null,
        isWall: false,
      };
    }

    const distance = bestU * maxDist;
    return {
      hit: true,
      distance,
      point: new THREE.Vector3(ox + dx * bestU, oy + dy * bestU, oz + dz * bestU),
      normal: _bestNormal.clone(),
      collider: bestCol,
      meta: bestCol.meta,
      isWall: bestCol.isWall,
    };
  }

  // -------------------------------------------------------------------------
  // Instant Line-of-Sight occlusion check
  // -------------------------------------------------------------------------

  /**
   * Returns true if segment a -> b is unobstructed by any sight-blocking collider.
   * Early-outs on the very first occluder for maximum AI performance (zero GC!).
   *
   * @param {THREE.Vector3|{x,y,z}|number[]} a
   * @param {THREE.Vector3|{x,y,z}|number[]} b
   * @param {object|null} [opts=null] - { margin, ignoreTags, includeTags, ignoreObject, filter }
   * @returns {boolean}
   */
  hasLineOfSight(a, b, opts = null) {
    readVec3(a, _v3);
    readVec3(b, _v4);
    const fullDx = _v4.x - _v3.x;
    const fullDy = _v4.y - _v3.y;
    const fullDz = _v4.z - _v3.z;
    const dist = Math.hypot(fullDx, fullDy, fullDz);
    if (dist < 1e-4) return true;

    const margin = (opts && opts.margin !== undefined) ? opts.margin : 0.08;
    const clampedDist = Math.max(0.01, dist - margin);
    const scale = clampedDist / dist;
    const ox = _v3.x, oy = _v3.y, oz = _v3.z;
    const dx = fullDx * scale, dy = fullDy * scale, dz = fullDz * scale;
    const endX = ox + dx, endY = oy + dy, endZ = oz + dz;

    if (this.localBoxes.length > 0 || this.dynamicSpheres.length > 0) {
      this._parentCache.forEach((entry) => this._syncCacheEntry(entry, false));
    }

    // 1. Static AABBs
    for (let i = 0; i < this.boxes.length; i++) {
      const col = this.boxes[i];
      if (!matchesFilter(col, opts, 'sight')) continue;
      if (intersectRayAABB(
        ox, oy, oz, dx, dy, dz,
        col.minX, col.minY, col.minZ,
        col.maxX, col.maxY, col.maxZ,
        _hitNormal,
        false
      ) >= 0) return false;
    }

    // 2. Dynamic oriented local boxes
    for (let i = 0; i < this.localBoxes.length; i++) {
      const col = this.localBoxes[i];
      if (!matchesFilter(col, opts, 'sight')) continue;

      const entry = col._cache;
      _localOrigin.set(ox, oy, oz).applyMatrix4(entry.invMat);
      _localEnd.set(endX, endY, endZ).applyMatrix4(entry.invMat);

      if (col.hasPartRot) {
        _partOrigin.copy(_localOrigin).applyMatrix4(col.partInvMat);
        _partEnd.copy(_localEnd).applyMatrix4(col.partInvMat);
        _partDir.subVectors(_partEnd, _partOrigin);
        if (intersectRayAABB(
          _partOrigin.x, _partOrigin.y, _partOrigin.z,
          _partDir.x, _partDir.y, _partDir.z,
          -col.hx, -col.hy, -col.hz,
          col.hx, col.hy, col.hz,
          _hitNormal,
          false
        ) >= 0) return false;
      } else {
        _localDir.subVectors(_localEnd, _localOrigin);
        if (intersectRayAABB(
          _localOrigin.x, _localOrigin.y, _localOrigin.z,
          _localDir.x, _localDir.y, _localDir.z,
          col.minX, col.minY, col.minZ,
          col.maxX, col.maxY, col.maxZ,
          _hitNormal,
          false
        ) >= 0) return false;
      }
    }

    // 3. Static spheres
    for (let i = 0; i < this.spheres.length; i++) {
      const col = this.spheres[i];
      if (!matchesFilter(col, opts, 'sight')) continue;
      if (intersectRaySphere(
        ox, oy, oz, dx, dy, dz,
        col.cx, col.cy, col.cz,
        col.radiusSq,
        _hitNormal,
        false
      ) >= 0) return false;
    }

    // 4. Dynamic spheres
    for (let i = 0; i < this.dynamicSpheres.length; i++) {
      const col = this.dynamicSpheres[i];
      if (!matchesFilter(col, opts, 'sight')) continue;
      const entry = col._cache;
      _v5.set(col.lx, col.ly, col.lz).applyMatrix4(entry.worldMat);
      const worldR = col.radius * (entry.avgScale || 1.0);
      if (intersectRaySphere(
        ox, oy, oz, dx, dy, dz,
        _v5.x, _v5.y, _v5.z,
        worldR * worldR,
        _hitNormal,
        false
      ) >= 0) return false;
    }

    return true;
  }

  /**
   * Diagnostic summary for HUD/testing.
   */
  getDebugSummary() {
    return {
      boxes: this.boxes.length,
      localBoxes: this.localBoxes.length,
      spheres: this.spheres.length,
      dynamicSpheres: this.dynamicSpheres.length,
      parents: this._parentCache.size,
      total: this.count(),
    };
  }
}

export default CollisionWorld;
