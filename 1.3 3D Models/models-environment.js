/**
 * Space Attack 3JS — Environment, Motherships & Stylized Asteroid Field
 * Module: 1.3 3D Models / models-environment.js
 *
 * Strictly follows WORLD & DIMENSIONS in 1.1 Universal Contracts/constants.js
 * and stays lean for Radeon 880M (low draw calls, shared geometries, InstancedMesh).
 *
 * Exports:
 *   - createFriendlyMothership(materials)
 *   - createEnemyMothership(materials)
 *   - createAsteroidField(materials, preset)
 *   - createFriendlyHangar (alias)
 *   - createAsteroidModel(radius, seed, materials)
 */

import * as THREE from '../vendor/three.module.js';
import { WORLD, DIMENSIONS, PALETTE, SQUAD_BOTS } from '../1.1 Universal Contracts/constants.js';
import { createMaterialsLib } from './materials-lib.js';

/**
 * Deterministic pseudo-random generator for reproducible sculpted rocks.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic 3D lattice value hash in [0, 1].
 */
function hash3(ix, iy, iz, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + Math.imul(seed, 1274126177);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Smooth 3D value noise for organic geological formations.
 */
function valueNoise3D(x, y, z, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return nxy0 + (nxy1 - nxy0) * uz;
}

/**
 * 4-octave fractal Brownian motion (multi-scale crags, strata & micro-ridge).
 */
function fbm3D(x, y, z, seed, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    val += amp * valueNoise3D(x * freq, y * freq, z * freq, seed + o * 1013);
    norm += amp;
    freq *= 2.07;
    amp *= 0.48;
  }
  return val / norm;
}

/**
 * Generates shared procedural basalt/regolith canvas maps (<= 512px, zero DOM safe).
 */
function createAsteroidSurfaceTextures() {
  if (typeof document === 'undefined' || !document.createElement) {
    return { albedoMap: null, bumpMap: null, roughnessMap: null };
  }

  const size = 256;
  const rng = mulberry32(94721);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  // Neutral high-value base so vertexColors drive rock tone crisply
  aCtx.fillStyle = '#dcdad6';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#e0e0e0';
  rCtx.fillRect(0, 0, size, size);

  // Subtle mineral speckles & porous pitting
  for (let i = 0; i < 1900; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 0.6 + rng() * 2.2;
    const bright = rng() > 0.48;
    aCtx.fillStyle = bright
      ? `rgba(255,252,245,${(0.05 + rng() * 0.14).toFixed(3)})`
      : `rgba(42,46,56,${(0.08 + rng() * 0.18).toFixed(3)})`;
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();

    const bv = bright ? Math.floor(148 + rng() * 72) : Math.floor(40 + rng() * 70);
    bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.34)`;
    bCtx.beginPath();
    bCtx.arc(x, y, rad * 1.1, 0, Math.PI * 2);
    bCtx.fill();

    const rv = bright ? Math.floor(170 + rng() * 65) : Math.floor(215 + rng() * 40);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.28)`;
    rCtx.beginPath();
    rCtx.arc(x, y, rad * 1.2, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Sedimentary fracture striations
  for (let i = 0; i < 38; i++) {
    const y = rng() * size;
    const h = 1 + rng() * 2.5;
    aCtx.fillStyle = rng() > 0.5 ? 'rgba(28,32,42,0.16)' : 'rgba(245,240,232,0.12)';
    aCtx.fillRect(0, y, size, h);
    bCtx.fillStyle = rng() > 0.5 ? 'rgba(35,35,35,0.28)' : 'rgba(215,215,215,0.20)';
    bCtx.fillRect(0, y, size, h);
  }

  // Micro impact craters (recessed center + pale ejecta rim)
  for (let i = 0; i < 24; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const cr = 5 + rng() * 14;
    const grad = bCtx.createRadialGradient(cx, cy, cr * 0.15, cx, cy, cr);
    grad.addColorStop(0.0, 'rgba(22,22,22,0.72)');
    grad.addColorStop(0.68, 'rgba(62,62,62,0.52)');
    grad.addColorStop(0.86, 'rgba(220,220,220,0.48)');
    grad.addColorStop(1.0, 'rgba(128,128,128,0)');
    bCtx.fillStyle = grad;
    bCtx.beginPath();
    bCtx.arc(cx, cy, cr, 0, Math.PI * 2);
    bCtx.fill();

    const agrad = aCtx.createRadialGradient(cx, cy, cr * 0.15, cx, cy, cr);
    agrad.addColorStop(0.0, 'rgba(32,34,44,0.45)');
    agrad.addColorStop(0.75, 'rgba(72,72,82,0.18)');
    agrad.addColorStop(0.9, 'rgba(245,240,234,0.24)');
    agrad.addColorStop(1.0, 'rgba(220,218,214,0)');
    aCtx.fillStyle = agrad;
    aCtx.beginPath();
    aCtx.arc(cx, cy, cr, 0, Math.PI * 2);
    aCtx.fill();
  }

  const setupTex = (canvas, isSrgb) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2.5, 2.5);
    if (isSrgb && 'SRGBColorSpace' in THREE) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedoMap: setupTex(albedoCanvas, true),
    bumpMap: setupTex(bumpCanvas, false),
    roughnessMap: setupTex(roughCanvas, false),
  };
}

/**
 * Generates a realistic multi-octave noise-displaced, cratered, fractured asteroid
 * geometry with baked vertex colors (dark basalt craters, warm slate sunlit ridges,
 * and optional subtle mineral vein highlights!).
 */
function createRealisticAsteroidGeo(radius = 1, detail = 3, seed = 42, opts = null) {
  const o = opts || {};
  const rng = mulberry32(seed);
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;

  // Triaxial elongation for authentic geological silhouette diversity
  const stretchX = o.stretchX ?? (0.76 + rng() * 0.56);
  const stretchY = o.stretchY ?? (0.58 + rng() * 0.44);
  const stretchZ = o.stretchZ ?? (0.74 + rng() * 0.58);
  const cragginess = o.cragginess ?? (0.28 + rng() * 0.16);
  const veinChance = o.mineralVeins ?? (rng() > 0.68 ? 1.0 : 0.0);
  const iceShard = Boolean(o.iceShard);

  // Randomize crater basins (smooth recessed bowls + raised ejecta rims)
  const craterCount = iceShard ? 2 : (4 + Math.floor(rng() * 4));
  const craters = [];
  for (let c = 0; c < craterCount; c++) {
    const u = rng() * 2 - 1;
    const th = rng() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    craters.push({
      dx: s * Math.cos(th),
      dy: u,
      dz: s * Math.sin(th),
      rad: 0.24 + rng() * 0.30,
      depth: 0.11 + rng() * 0.14,
    });
  }

  // Randomize planar fracture cleavage slices so rocks look sheared, not blobby!
  const planeCount = iceShard ? 4 : (2 + Math.floor(rng() * 2));
  const planes = [];
  for (let p = 0; p < planeCount; p++) {
    const u = rng() * 2 - 1;
    const th = rng() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    planes.push({
      nx: s * Math.cos(th),
      ny: u,
      nz: s * Math.sin(th),
      dist: iceShard ? (0.56 + rng() * 0.26) : (0.68 + rng() * 0.28),
      softness: iceShard ? 0.12 : 0.22,
    });
  }

  // Color palette per rock type (basalt / weathered slate / ochre regolith / ice-crystal ore)
  const cShadow = new THREE.Color(iceShard ? '#102438' : '#1b1f2c');
  const cMid = new THREE.Color(iceShard ? '#2c5a7a' : (seed % 3 === 0 ? '#504b4a' : '#404759'));
  const cRidge = new THREE.Color(iceShard ? '#8bd5f5' : (seed % 2 === 0 ? '#948f86' : '#858fa3'));
  const cVein = new THREE.Color(iceShard ? '#7dd3fc' : '#38bdf8');
  const cWarm = new THREE.Color('#8e7b6b');
  const tmpColor = new THREE.Color();

  const colors = new Float32Array(pos.count * 3);
  const freqs = iceShard ? 2.4 : 1.75;

  for (let i = 0; i < pos.count; i++) {
    const ox = pos.getX(i);
    const oy = pos.getY(i);
    const oz = pos.getZ(i);
    const len = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1;
    const nx = ox / len;
    const ny = oy / len;
    const nz = oz / len;

    // Multi-octave 3D noise + ridged absolute fold for crisp geological edges
    const nBase = fbm3D(nx * freqs + 3.1, ny * freqs - 1.7, nz * freqs + 5.2, seed, 4);
    const nRidgeRaw = fbm3D(nx * 2.8 - 2.3, ny * 2.8 + 4.1, nz * 2.8 - 1.2, seed + 517, 3);
    const nRidge = 1.0 - Math.abs(nRidgeRaw * 2.0 - 1.0);
    const strata = Math.sin(ny * (iceShard ? 4.5 : 8.5) + nBase * 3.8) * 0.04;

    let disp = 1.0 + (nBase - 0.5) * (cragginess * 1.45) + (nRidge - 0.5) * (cragginess * 0.85) + strata;

    // Apply crater recesses + ejecta rim ridges
    let craterDark = 0;
    for (let c = 0; c < craters.length; c++) {
      const cr = craters[c];
      const dot = nx * cr.dx + ny * cr.dy + nz * cr.dz;
      const dist = Math.sqrt(Math.max(0, 2 - 2 * dot)); // chord dist
      if (dist < cr.rad * 1.28) {
        const t = dist / cr.rad;
        if (t < 1.0) {
          // Smooth parabolic bowl
          const bowl = (1 - t * t);
          disp -= bowl * cr.depth;
          craterDark = Math.max(craterDark, bowl * 0.88);
        } else {
          // Subtle raised rim
          const rimT = 1.0 - (t - 1.0) / 0.28;
          disp += rimT * rimT * cr.depth * 0.28;
        }
      }
    }

    // Apply cleavage fracture flattening planes
    let fractureMask = 0;
    for (let p = 0; p < planes.length; p++) {
      const pl = planes[p];
      const proj = (nx * pl.nx + ny * pl.ny + nz * pl.nz) * disp;
      if (proj > pl.dist) {
        const excess = proj - pl.dist;
        disp -= excess * (1.0 - pl.softness);
        fractureMask = Math.max(fractureMask, Math.min(1, excess * 4.5));
      }
    }

    disp = Math.max(0.46, Math.min(1.42, disp));
    pos.setXYZ(
      i,
      nx * radius * disp * stretchX,
      ny * radius * disp * stretchY,
      nz * radius * disp * stretchZ
    );

    // Vertex color shading from elevation, craters, sunlit bias, warm strata & ore veins
    const heightT = Math.max(0, Math.min(1, (disp - 0.68) / 0.52));
    tmpColor.copy(cShadow).lerp(cMid, Math.min(1, heightT * 1.25));
    tmpColor.lerp(cRidge, Math.pow(Math.max(0, heightT), 1.75) * 0.88 + fractureMask * 0.18);

    // Subtle warm sunlit upper-left geological dust tint matching key sun
    const sunBias = Math.max(0, -nx * 0.46 + ny * 0.56 + nz * 0.69);
    if (!iceShard && sunBias > 0.25) {
      tmpColor.lerp(cWarm, (sunBias - 0.25) * 0.24);
    }

    // Darken deep craters for dramatic baked AO feel
    if (craterDark > 0) {
      tmpColor.lerp(cShadow, craterDark * 0.72);
    }

    // Occasional thin mineral vein / crystalline ice seam
    if (veinChance > 0.5 || iceShard) {
      const vn = Math.abs(fbm3D(nx * 4.2 + 8.0, ny * 4.2 - 3.1, nz * 4.2 + 2.4, seed + 991, 2) - 0.5);
      if (vn < (iceShard ? 0.11 : 0.038)) {
        const veinStrength = (1 - vn / (iceShard ? 0.11 : 0.038)) * (iceShard ? 0.65 : 0.48);
        tmpColor.lerp(cVein, veinStrength);
      }
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Legacy-compatible sculpted rock helper (now routes to realistic multi-octave noise rocks).
 */
function createSculptedAsteroidGeo(radius = 1, detail = 2, seed = 42) {
  return createRealisticAsteroidGeo(radius, detail, seed);
}

/**
 * Lightweight zero-dependency BufferGeometry merger for static wreckage meshes.
 * Preserves position, normal, and uv attributes and converts indexed geometries cleanly.
 */
function mergeSimpleGeometries(geoms) {
  const nonIndexed = geoms.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let vOffset = 0;
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    positions.set(p.array, vOffset * 3);
    normals.set(n.array, vOffset * 3);
    if (u) uvs.set(u.array, vOffset * 2);
    vOffset += p.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Helper: builds a rich box collider descriptor (compatible with both legacy
 * min/max consumers and CollisionWorld.addBoxCenterSize / addLocalBox).
 */
function makeBoxCollider(id, center, size, kind = 'solid', opts = null) {
  const [cx, cy, cz] = center;
  const [sx, sy, sz] = size;
  const o = opts || {};
  const col = {
    id,
    kind,
    tag: o.tag || kind,
    center: [cx, cy, cz],
    size: [sx, sy, sz],
    min: [cx - sx * 0.5, cy - sy * 0.5, cz - sz * 0.5],
    max: [cx + sx * 0.5, cy + sy * 0.5, cz + sz * 0.5],
    isWall: o.isWall !== undefined ? o.isWall : true,
    blocksSight: o.blocksSight !== undefined ? o.blocksSight : true,
    blocksBullets: o.blocksBullets !== undefined ? o.blocksBullets : true,
    blocksMovement: o.blocksMovement !== undefined ? o.blocksMovement : true,
  };
  if (o.rotation) {
    col.rotation = [o.rotation[0], o.rotation[1], o.rotation[2]];
  }
  return col;
}

/**
 * Helper: builds a sphere collider descriptor matching visual radii.
 */
function makeSphereCollider(id, center, radius, opts = null) {
  const o = opts || {};
  return {
    id,
    kind: 'sphere',
    tag: o.tag || 'sphere',
    center: [center[0], center[1], center[2]],
    radius,
    isWall: o.isWall !== undefined ? o.isWall : true,
    blocksSight: o.blocksSight !== undefined ? o.blocksSight : true,
    blocksBullets: o.blocksBullets !== undefined ? o.blocksBullets : true,
    blocksMovement: o.blocksMovement !== undefined ? o.blocksMovement : true,
  };
}

/**
 * Builds the walkable Friendly Mothership Hangar (38 x 44 x 9.5 m),
 * 4 Launch Pads, Armory Kiosk, 5 grapple trusses, Friendly Core chamber,
 * rotating Hyperdrive Ring, and exterior capital hull shell.
 */
export function createFriendlyMothership(materials = null) {
  const mat = materials || createMaterialsLib(THREE);
  const h = WORLD.hangar;
  const W = h.width;   // 38
  const L = h.length;  // 44
  const H = h.height;  // 9.5
  const gateW = h.launchGateWidth;  // 26
  const gateH = h.launchGateHeight; // 7.5

  const group = new THREE.Group();
  group.name = 'hangarRoot';

  const colliders = [];
  const solidBoxes = [];
  const solidSpheres = [];
  const grappleAnchors = [];
  const pads = [];

  const pushSolid = (id, center, size, kind = 'solid', opts = null) => {
    const col = makeBoxCollider(id, center, size, kind, opts);
    solidBoxes.push(col);
    colliders.push(col);
    return col;
  };

  // ---------------------------------------------------------------------------
  // 1. HANGAR FLOOR, RUNWAY STRIPES & CHEVRON GUIDE LIGHTS
  // ---------------------------------------------------------------------------
  const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(W + 2, 1.0, L + 2), mat.hangarFloor);
  floorMesh.position.set(0, -0.5, 0);
  floorMesh.receiveShadow = true;
  floorMesh.name = 'hangarFloor';
  group.add(floorMesh);
  pushSolid('hangar_floor', [0, -0.5, 0], [W + 2, 1.0, L + 2], 'solid', { tag: 'floor' });

  // Center runway strip leading from Armory (-18.5) toward Launch Gate (+22)
  const runwayStripGeo = new THREE.PlaneGeometry(0.32, 34);
  runwayStripGeo.rotateX(-Math.PI / 2);
  const stripL = new THREE.Mesh(runwayStripGeo, mat.runwayStripe);
  stripL.position.set(-2.6, 0.02, 4.0);
  group.add(stripL);
  const stripR = stripL.clone();
  stripR.position.x = 2.6;
  group.add(stripR);

  // Glowing launch chevrons pointing toward +Z gate
  const chevShape = new THREE.Shape();
  chevShape.moveTo(-2.0, -0.6);
  chevShape.lineTo(0, 0.7);
  chevShape.lineTo(2.0, -0.6);
  chevShape.lineTo(1.5, -0.9);
  chevShape.lineTo(0, 0.15);
  chevShape.lineTo(-1.5, -0.9);
  chevShape.closePath();
  const chevGeo = new THREE.ShapeGeometry(chevShape);
  chevGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const chev = new THREE.Mesh(chevGeo, i === 4 ? mat.vanguardAmber : mat.vanguardCyan);
    chev.position.set(0, 0.025, -4 + i * 6.0);
    group.add(chev);
  }

  // ---------------------------------------------------------------------------
  // 2. 4 RECESSED LAUNCH PADS (exact positions from WORLD.launchPads)
  // ---------------------------------------------------------------------------
  const botColorMap = new Map(SQUAD_BOTS.map((b) => [b.id, b.color]));
  const padBaseGeo = new THREE.CylinderGeometry(4.1, 4.4, 0.16, 12);
  const padRingGeo = new THREE.TorusGeometry(3.85, 0.12, 6, 20);
  padRingGeo.rotateX(Math.PI / 2);
  const padInnerGeo = new THREE.TorusGeometry(2.6, 0.06, 6, 16);
  padInnerGeo.rotateX(Math.PI / 2);

  for (const padDef of WORLD.launchPads) {
    const padGroup = new THREE.Group();
    padGroup.name = padDef.id;
    padGroup.position.set(padDef.pos[0], padDef.pos[1], padDef.pos[2]);
    padGroup.userData = { padId: padDef.id, ownerId: padDef.ownerId, label: padDef.label };

    const accentHex = padDef.ownerId === 'player'
      ? PALETTE.vanguard.cyan
      : (botColorMap.get(padDef.ownerId) || PALETTE.vanguard.cyan);
    const padGlow = mat.getAccentGlow(accentHex, 1.45);

    const base = new THREE.Mesh(padBaseGeo, mat.vanguardSlateDeep);
    base.position.y = 0.02;
    base.receiveShadow = true;
    padGroup.add(base);

    const outerRing = new THREE.Mesh(padRingGeo, padGlow);
    outerRing.position.y = 0.09;
    padGroup.add(outerRing);

    const innerRing = new THREE.Mesh(padInnerGeo, mat.vanguardAmber);
    innerRing.position.y = 0.10;
    padGroup.add(innerRing);

    // Corner guide beacons around pad
    const beaconGeo = new THREE.BoxGeometry(0.28, 0.22, 0.28);
    for (let c = 0; c < 4; c++) {
      const a = (Math.PI / 2) * c + Math.PI / 4;
      const b = new THREE.Mesh(beaconGeo, padGlow);
      b.position.set(Math.cos(a) * 4.05, 0.14, Math.sin(a) * 4.05);
      padGroup.add(b);
    }

    group.add(padGroup);
    pads.push({ ...padDef, object: padGroup });
  }

  // ---------------------------------------------------------------------------
  // 3. SIDE WALLS, CEILING, STRUCTURAL RIBS & 5 GRAPPLE TRUSSES
  // ---------------------------------------------------------------------------
  const wallGeo = new THREE.BoxGeometry(1.4, H, L + 2);
  const wallL = new THREE.Mesh(wallGeo, mat.hangarWall);
  wallL.position.set(-W * 0.5 - 0.7, H * 0.5, 0);
  wallL.receiveShadow = true;
  group.add(wallL);
  pushSolid('wall_l', [-W * 0.5 - 0.7, H * 0.5, 0], [1.4, H, L + 2], 'solid', { tag: 'wall' });

  const wallR = wallL.clone();
  wallR.position.x = W * 0.5 + 0.7;
  group.add(wallR);
  pushSolid('wall_r', [W * 0.5 + 0.7, H * 0.5, 0], [1.4, H, L + 2], 'solid', { tag: 'wall' });

  // Hangar ceiling deck (slightly recessed ribs frame bright overhead skylight strips)
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(W + 2, 1.2, L + 2), mat.vanguardSlateDeep);
  ceiling.position.set(0, H + 0.6, 0);
  group.add(ceiling);
  pushSolid('hangar_ceiling', [0, H + 0.6, 0], [W + 2, 1.2, L + 2], 'solid', { tag: 'ceiling' });

  // Structural arch ribs along Z
  const pillarGeo = new THREE.BoxGeometry(1.4, H, 1.6);
  const beamGeo = new THREE.BoxGeometry(W, 0.9, 1.6);
  const lightStripGeo = new THREE.BoxGeometry(12, 0.18, 0.36);
  for (const rz of [-18, -9, 0, 9, 18]) {
    const pL = new THREE.Mesh(pillarGeo, mat.vanguardSlate);
    pL.position.set(-W * 0.5 + 0.5, H * 0.5, rz);
    pL.castShadow = true;
    group.add(pL);

    const pR = pL.clone();
    pR.position.x = W * 0.5 - 0.5;
    group.add(pR);

    const topBeam = new THREE.Mesh(beamGeo, mat.vanguardSlate);
    topBeam.position.set(0, H - 0.45, rz);
    group.add(topBeam);

    const strip = new THREE.Mesh(lightStripGeo, mat.vanguardCyan);
    strip.position.set(0, H - 0.95, rz);
    group.add(strip);
  }

  // 5 Interior Grappleable Trusses matching WORLD.interiorGrapplePoints
  const trussRingGeo = new THREE.TorusGeometry(0.62, 0.11, 6, 12);
  const trussBarGeo = new THREE.BoxGeometry(0.45, 0.55, 4.2);
  for (const gp of WORLD.interiorGrapplePoints) {
    const anchor = new THREE.Group();
    anchor.name = gp.id;
    anchor.position.set(gp.pos[0], gp.pos[1], gp.pos[2]);
    anchor.userData = { targetType: 'grapple_anchor', anchorId: gp.id, radius: gp.radius };

    const bar = new THREE.Mesh(trussBarGeo, mat.metalTrim);
    bar.position.y = 0.35;
    anchor.add(bar);

    const ring = new THREE.Mesh(trussRingGeo, mat.vanguardAmber);
    ring.rotation.y = Math.PI / 2;
    anchor.add(ring);

    group.add(anchor);
    grappleAnchors.push({ id: gp.id, pos: [...gp.pos], radius: gp.radius, object: anchor });
  }

  // ---------------------------------------------------------------------------
  // 4. LAUNCH GATE FRAME (open Z = +22 bulkhead framing deep space!)
  // ---------------------------------------------------------------------------
  const sideGateW = (W - gateW) * 0.5; // 6m wide each jamb
  const gateJambGeo = new THREE.BoxGeometry(sideGateW + 1.2, H + 1.0, 2.6);

  const jambL = new THREE.Mesh(gateJambGeo, mat.vanguardCeramicDark);
  jambL.position.set(-(gateW * 0.5 + sideGateW * 0.5 + 0.3), H * 0.5, h.launchGateZ);
  jambL.castShadow = true;
  group.add(jambL);
  pushSolid('gate_jamb_l', [jambL.position.x, H * 0.5, h.launchGateZ], [sideGateW + 1.2, H + 1.0, 2.6], 'solid', { tag: 'gate' });

  const jambR = jambL.clone();
  jambR.position.x = -jambL.position.x;
  group.add(jambR);
  pushSolid('gate_jamb_r', [jambR.position.x, H * 0.5, h.launchGateZ], [sideGateW + 1.2, H + 1.0, 2.6], 'solid', { tag: 'gate' });

  const lintelH = H - gateH; // 2m tall lintel
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(gateW + 1.6, lintelH + 0.8, 2.8), mat.vanguardCeramicDark);
  lintel.position.set(0, gateH + lintelH * 0.5 + 0.2, h.launchGateZ);
  group.add(lintel);
  pushSolid('gate_lintel', [0, lintel.position.y, h.launchGateZ], [gateW + 1.6, lintelH + 0.8, 2.8], 'solid', { tag: 'gate' });

  // Glowing Launch Gate frame trim
  const gateGlowTop = new THREE.Mesh(new THREE.BoxGeometry(gateW, 0.28, 0.4), mat.vanguardCyan);
  gateGlowTop.position.set(0, gateH + 0.14, h.launchGateZ - 1.35);
  group.add(gateGlowTop);
  const gateGlowL = new THREE.Mesh(new THREE.BoxGeometry(0.28, gateH, 0.4), mat.vanguardAmber);
  gateGlowL.position.set(-gateW * 0.5 + 0.14, gateH * 0.5, h.launchGateZ - 1.35);
  group.add(gateGlowL);
  const gateGlowR = gateGlowL.clone();
  gateGlowR.position.x = gateW * 0.5 - 0.14;
  group.add(gateGlowR);

  // Exterior gate chevron lights pointing outward toward the Enemy Mothership
  for (let i = 0; i < 4; i++) {
    const markerL = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.55, 0.35), mat.vanguardAmber);
    markerL.position.set(-gateW * 0.5 - 0.3, 1.4 + i * 1.8, h.launchGateZ + 1.35);
    group.add(markerL);
    const markerR = markerL.clone();
    markerR.position.x = gateW * 0.5 + 0.3;
    group.add(markerR);
  }

  // ---------------------------------------------------------------------------
  // 5. AFT BULKHEAD (with armored viewport arch framing the Friendly Core!)
  // ---------------------------------------------------------------------------
  const aftZ = -L * 0.5;
  const aftSideW = 12;
  const aftWallGeo = new THREE.BoxGeometry(aftSideW, H, 2.0);
  const aftL = new THREE.Mesh(aftWallGeo, mat.hangarWall);
  aftL.position.set(-(W * 0.5 - aftSideW * 0.5), H * 0.5, aftZ);
  group.add(aftL);
  pushSolid('aft_wall_l', [aftL.position.x, H * 0.5, aftZ], [aftSideW, H, 2.0], 'solid', { tag: 'wall' });
  const aftR = aftL.clone();
  aftR.position.x = W * 0.5 - aftSideW * 0.5;
  group.add(aftR);
  pushSolid('aft_wall_r', [aftR.position.x, H * 0.5, aftZ], [aftSideW, H, 2.0], 'solid', { tag: 'wall' });

  // Upper lintel above the core viewport window (leaves center view wide open to -Z core!)
  const aftTop = new THREE.Mesh(new THREE.BoxGeometry(16, 2.4, 2.2), mat.vanguardCeramicDark);
  aftTop.position.set(0, H - 1.2, aftZ);
  group.add(aftTop);
  pushSolid('aft_wall_top', [0, H - 1.2, aftZ], [16, 2.4, 2.2], 'solid', { tag: 'wall' });

  // Armored transparent viewport barrier (stops movement & bullets, keeps Friendly Core visible!)
  pushSolid('aft_viewport_glass', [0, (H - 2.4) * 0.5, aftZ], [14, H - 2.4, 0.8], 'glass', {
    tag: 'glass',
    isWall: true,
    blocksSight: false,
    blocksBullets: true,
    blocksMovement: true,
  });

  // Subtle glowing viewport frame looking into the Friendly Core chamber
  const viewFrameGeo = new THREE.BoxGeometry(14.4, 0.25, 0.4);
  const vfT = new THREE.Mesh(viewFrameGeo, mat.vanguardCyan);
  vfT.position.set(0, H - 2.4, aftZ + 1.0);
  group.add(vfT);
  const vfB = vfT.clone();
  vfB.position.y = 0.8;
  group.add(vfB);

  // ---------------------------------------------------------------------------
  // 6. ARMORY KIOSK (WORLD.armory.pos = [0, 0, -18.5])
  // ---------------------------------------------------------------------------
  const armoryGroup = new THREE.Group();
  armoryGroup.name = 'armoryStation';
  armoryGroup.position.set(...WORLD.armory.pos);

  const [aW, aH, aD] = WORLD.armory.size;
  const kioskBase = new THREE.Mesh(new THREE.BoxGeometry(aW, 1.05, aD * 0.72), mat.vanguardSlateDeep);
  kioskBase.position.set(0, 0.525, 0);
  kioskBase.castShadow = true;
  kioskBase.receiveShadow = true;
  armoryGroup.add(kioskBase);

  const kioskCanopy = new THREE.Mesh(new THREE.BoxGeometry(aW + 0.6, 0.34, aD * 0.85), mat.vanguardCeramicDark);
  kioskCanopy.position.set(0, aH - 0.17, -0.15);
  armoryGroup.add(kioskCanopy);

  // Twin side support pillars
  const kPostGeo = new THREE.BoxGeometry(0.45, aH, 0.55);
  const kpL = new THREE.Mesh(kPostGeo, mat.vanguardSlate);
  kpL.position.set(-aW * 0.46, aH * 0.5, -0.35);
  armoryGroup.add(kpL);
  const kpR = kpL.clone();
  kpR.position.x = aW * 0.46;
  armoryGroup.add(kpR);

  // Glowing emerald refill strip
  const kTrim = new THREE.Mesh(new THREE.BoxGeometry(aW - 0.8, 0.18, 0.16), mat.armoryGreen);
  kTrim.position.set(0, 1.06, aD * 0.36);
  armoryGroup.add(kTrim);

  // Holographic gun-rack silhouettes hovering above counter!
  const holoBack = new THREE.Mesh(new THREE.PlaneGeometry(aW - 1.4, 1.55), mat.holoCyan);
  holoBack.position.set(0, 2.02, -0.35);
  armoryGroup.add(holoBack);

  const holoRifleGeo = new THREE.BoxGeometry(1.1, 0.28, 0.14);
  for (let i = -1; i <= 1; i++) {
    const hGun = new THREE.Mesh(holoRifleGeo, mat.holoWireCyan);
    hGun.position.set(i * 1.8, 2.02, 0.1);
    hGun.rotation.z = 0.08;
    armoryGroup.add(hGun);
  }

  group.add(armoryGroup);
  const [ax, , az] = WORLD.armory.pos;
  pushSolid('armory_kiosk', [ax, 0.525, az], [aW, 1.05, aD * 0.72], 'solid', { tag: 'armory' });
  pushSolid('armory_pillar_l', [ax - aW * 0.46, aH * 0.5, az - 0.35], [0.45, aH, 0.55], 'solid', { tag: 'armory' });
  pushSolid('armory_pillar_r', [ax + aW * 0.46, aH * 0.5, az - 0.35], [0.45, aH, 0.55], 'solid', { tag: 'armory' });
  pushSolid('armory_canopy', [ax, aH - 0.17, az - 0.15], [aW + 0.6, 0.34, aD * 0.85], 'solid', { tag: 'armory' });

  // ---------------------------------------------------------------------------
  // 7. TACTICAL COVER CRATES (WORLD.hangarCovers)
  // ---------------------------------------------------------------------------
  WORLD.hangarCovers.forEach((cov, idx) => {
    const [cx, cy, cz] = cov.pos;
    const [sx, sy, sz] = cov.size;

    const crateGroup = new THREE.Group();
    crateGroup.position.set(cx, 0, cz);

    const body = new THREE.Mesh(new THREE.BoxGeometry(sx, sy * 0.86, sz), mat.vanguardSlate);
    body.position.y = sy * 0.43;
    body.castShadow = true;
    body.receiveShadow = true;
    crateGroup.add(body);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(sx * 0.94, sy * 0.22, sz * 1.06), mat.vanguardCeramicDark);
    cap.position.y = sy * 0.89;
    cap.castShadow = true;
    crateGroup.add(cap);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(sx * 0.76, 0.10, sz * 1.08), mat.vanguardCyan);
    stripe.position.y = sy * 0.62;
    crateGroup.add(stripe);

    group.add(crateGroup);
    pushSolid(`cover_${idx}`, [cx, cy, cz], [sx, sy, sz], 'solid', { tag: 'cover' });
  });

  // ---------------------------------------------------------------------------
  // 8. FRIENDLY CORE CRYSTAL CHAMBER (WORLD.friendlyCorePos = [0, 3.2, -32])
  // ---------------------------------------------------------------------------
  const friendlyCoreObj = new THREE.Group();
  friendlyCoreObj.name = 'friendlyCore';
  friendlyCoreObj.position.set(...WORLD.friendlyCorePos);
  friendlyCoreObj.userData = { targetType: 'friendly_core', radius: WORLD.friendlyCoreRadius };

  const coreCrystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(WORLD.friendlyCoreRadius * 0.76, 0),
    mat.coreFriendly
  );
  coreCrystal.scale.set(0.85, 1.38, 0.85);
  coreCrystal.name = 'friendlyCoreCrystal';
  friendlyCoreObj.add(coreCrystal);

  const coreRingA = new THREE.Mesh(
    new THREE.TorusGeometry(WORLD.friendlyCoreRadius * 1.15, 0.18, 8, 24),
    mat.vanguardCeramic
  );
  coreRingA.rotation.x = Math.PI * 0.35;
  coreRingA.name = 'friendlyCoreRingA';
  friendlyCoreObj.add(coreRingA);

  const coreRingB = new THREE.Mesh(
    new THREE.TorusGeometry(WORLD.friendlyCoreRadius * 0.98, 0.10, 6, 24),
    mat.vanguardCyan
  );
  coreRingB.rotation.y = Math.PI * 0.4;
  coreRingB.name = 'friendlyCoreRingB';
  friendlyCoreObj.add(coreRingB);

  // Pedestal floor underneath core chamber
  const corePed = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 6.2, 1.0, 12), mat.vanguardSlateDeep);
  corePed.position.set(0, -WORLD.friendlyCorePos[1] + 0.2, 0);
  friendlyCoreObj.add(corePed);
  pushSolid('friendly_core_pedestal', [WORLD.friendlyCorePos[0], 0.2, WORLD.friendlyCorePos[2]], [10.4, 1.0, 10.4], 'solid', { tag: 'structure' });
  pushSolid('friendly_core_housing', [...WORLD.friendlyCorePos], [4.6, 6.0, 4.6], 'solid', {
    tag: 'friendly_core',
    isWall: false,
    blocksSight: false,
    blocksBullets: true,
    blocksMovement: true,
  });
  solidSpheres.push(makeSphereCollider('friendly_core_sphere', [...WORLD.friendlyCorePos], WORLD.friendlyCoreRadius, {
    tag: 'friendly_core',
    isWall: false,
    blocksSight: false,
  }));

  // Connecting side engineering struts bridging hangar (-22) to aft core (-32)
  const coreBayFloor = new THREE.Mesh(new THREE.BoxGeometry(22, 0.8, 20), mat.vanguardSlateDeep);
  coreBayFloor.position.set(0, -0.4, -32);
  group.add(coreBayFloor);
  pushSolid('core_bay_floor', [0, -0.4, -32], [22, 0.8, 20], 'solid', { tag: 'floor' });

  group.add(friendlyCoreObj);

  // ---------------------------------------------------------------------------
  // 9. HYPERDRIVE RING ASSEMBLY (WORLD.hyperdriveRingPos = [0, 4.0, -44])
  // ---------------------------------------------------------------------------
  const hyperdriveRingObj = new THREE.Group();
  hyperdriveRingObj.name = 'hyperdriveRing';
  hyperdriveRingObj.position.set(...WORLD.hyperdriveRingPos);

  const hdR = WORLD.hyperdriveRingRadius; // 6.5
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(hdR, 0.72, 10, 28), mat.vanguardCeramicDark);
  hyperdriveRingObj.add(outerRing);

  const innerGlowRing = new THREE.Mesh(new THREE.TorusGeometry(hdR - 0.85, 0.26, 8, 28), mat.hyperdriveGlow);
  innerGlowRing.name = 'hyperdriveGlowRing';
  hyperdriveRingObj.add(innerGlowRing);

  // 6 armored clamp fins around the Hyperdrive Ring
  const finGeo = new THREE.BoxGeometry(1.1, 2.2, 1.45);
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * 2 * i) / 6;
    const fin = new THREE.Mesh(finGeo, mat.vanguardSlate);
    fin.position.set(Math.cos(a) * (hdR + 0.25), Math.sin(a) * (hdR + 0.25), 0);
    fin.rotation.z = a + Math.PI / 2;
    hyperdriveRingObj.add(fin);
  }

  // Subtle spinning energy vortex disc
  const vortex = new THREE.Mesh(new THREE.RingGeometry(1.8, hdR - 1.0, 24), mat.holoWireCyan);
  vortex.name = 'hyperdriveVortex';
  hyperdriveRingObj.add(vortex);

  group.add(hyperdriveRingObj);

  // ---------------------------------------------------------------------------
  // 10. EXTERIOR CAPITAL HULL SHELL (so flying outside looks heroic & solid!)
  // ---------------------------------------------------------------------------
  const hullWingGeo = new THREE.BoxGeometry(15, 4.2, 54);
  const hullWingL = new THREE.Mesh(hullWingGeo, mat.vanguardCeramicDark);
  hullWingL.position.set(-27, 4.5, -10);
  hullWingL.rotation.z = -0.14;
  group.add(hullWingL);
  pushSolid('hull_wing_l', [-27, 4.5, -10], [15, 4.2, 54], 'solid', { tag: 'hull', rotation: [0, 0, -0.14] });
  const hullWingR = hullWingL.clone();
  hullWingR.position.x = 27;
  hullWingR.rotation.z = 0.14;
  group.add(hullWingR);
  pushSolid('hull_wing_r', [27, 4.5, -10], [15, 4.2, 54], 'solid', { tag: 'hull', rotation: [0, 0, 0.14] });

  // Exterior engine glow nacelles flanking the aft Hyperdrive
  const nacGeo = new THREE.CylinderGeometry(3.4, 4.2, 24, 10);
  nacGeo.rotateX(Math.PI / 2);
  const nacL = new THREE.Mesh(nacGeo, mat.vanguardSlate);
  nacL.position.set(-19, 4.5, -34);
  group.add(nacL);
  pushSolid('nacelle_l', [-19, 4.5, -34], [7.6, 7.6, 24], 'solid', { tag: 'hull' });
  const nacR = nacL.clone();
  nacR.position.x = 19;
  group.add(nacR);
  pushSolid('nacelle_r', [19, 4.5, -34], [7.6, 7.6, 24], 'solid', { tag: 'hull' });

  const nacGlowGeo = new THREE.CircleGeometry(3.2, 12);
  nacGlowGeo.rotateY(Math.PI);
  const ngL = new THREE.Mesh(nacGlowGeo, mat.hyperdriveGlow);
  ngL.position.set(-19, 4.5, -46.2);
  group.add(ngL);
  const ngR = ngL.clone();
  ngR.position.x = 19;
  group.add(ngR);

  // Forward armored bow fins framing the launch gate
  const bowFinGeo = new THREE.BoxGeometry(3.2, 14, 16);
  const bowL = new THREE.Mesh(bowFinGeo, mat.vanguardCeramic);
  bowL.position.set(-21.5, 5.2, 18);
  bowL.rotation.z = 0.15;
  group.add(bowL);
  pushSolid('bow_fin_l', [-21.5, 5.2, 18], [3.2, 14, 16], 'solid', { tag: 'hull', rotation: [0, 0, 0.15] });
  const bowR = bowL.clone();
  bowR.position.x = 21.5;
  bowR.rotation.z = -0.15;
  group.add(bowR);
  pushSolid('bow_fin_r', [21.5, 5.2, 18], [3.2, 14, 16], 'solid', { tag: 'hull', rotation: [0, 0, -0.15] });

  const gravityBounds = {
    minX: h.minX,
    maxX: h.maxX,
    minY: h.floorY,
    maxY: h.ceilingY,
    minZ: h.minZ,
    maxZ: h.maxZ,
  };

  return {
    group,
    colliders,
    solidBoxes,
    solidSpheres,
    gravityBounds,
    armoryPos: [...WORLD.armory.pos],
    friendlyCoreObj,
    hyperdriveRingObj,
    grappleAnchors,
    pads,
  };
}

/**
 * Builds the imposing 84 x 156 x 42 m Syndicate Enemy Dreadnought Mothership!
 * Caller places `group` at WORLD.enemyMothershipAnchor with rotation.y = enemyMothershipFacingYaw.
 */
export function createEnemyMothership(materials = null) {
  const mat = materials || createMaterialsLib(THREE);
  const dim = DIMENSIONS.enemyMothership;

  const group = new THREE.Group();
  group.name = 'mothershipRoot';
  group.userData = {
    isEnemy: true,
    shipType: 'syndicate_dreadnought',
    dimensions: dim,
  };

  // Exact local-space solid colliders in enemyMs.group coordinates
  const hullParts = [];
  const solidSpheres = [];
  const pushHull = (id, center, size, opts = null) => {
    const col = makeBoxCollider(id, center, size, 'enemy_hull', { tag: 'enemy_hull', ...(opts || {}) });
    hullParts.push(col);
    return col;
  };

  // ---------------------------------------------------------------------------
  // 1. LAYERED BEVELED DREADNOUGHT HULL (84 x 156 x 42 m dramatic silhouette)
  //    Hollow navigable interior: front docking ramp (-Z) & twin side hangars
  //    (Z: -2..+14) lead straight into the exposed central Core Chamber!
  // ---------------------------------------------------------------------------
  // Upper armor deck slab (blocks top-down shots from cheesing the Core!)
  const deckUpper = new THREE.Mesh(new THREE.BoxGeometry(34, 4.0, 128), mat.syndicateObsidian);
  deckUpper.position.set(0, 13.0, 4);
  deckUpper.castShadow = true;
  deckUpper.receiveShadow = true;
  group.add(deckUpper);
  pushHull('dread_deck_upper', [0, 13.0, 4], [34, 4.0, 128]);

  // Lower keel armor slab beneath the Core Chamber
  const keelLower = new THREE.Mesh(new THREE.BoxGeometry(34, 3.0, 104), mat.syndicateObsidian);
  keelLower.position.set(0, -6.5, 16);
  keelLower.receiveShadow = true;
  group.add(keelLower);
  pushHull('dread_keel_lower', [0, -6.5, 16], [34, 3.0, 104]);

  // Solid aft spine engine bulkhead (blocks rear-entry shots into the Core)
  const spineAft = new THREE.Mesh(new THREE.BoxGeometry(34, 16.0, 54), mat.syndicateObsidian);
  spineAft.position.set(0, 3.0, 41);
  spineAft.castShadow = true;
  spineAft.receiveShadow = true;
  group.add(spineAft);
  pushHull('dread_spine_aft', [0, 3.0, 41], [34, 16.0, 54]);

  // Port & Starboard fore chamber armor walls (Z: -60..-2; leaves Z: -2..+14 open for side hangars!)
  const coreWallGeo = new THREE.BoxGeometry(3.0, 16.0, 58);
  const coreWallFL = new THREE.Mesh(coreWallGeo, mat.syndicateObsidian);
  coreWallFL.position.set(-15.5, 3.0, -31);
  coreWallFL.castShadow = true;
  coreWallFL.receiveShadow = true;
  group.add(coreWallFL);
  pushHull('dread_core_wall_fl', [-15.5, 3.0, -31], [3.0, 16.0, 58]);

  const coreWallFR = coreWallFL.clone();
  coreWallFR.position.x = 15.5;
  group.add(coreWallFR);
  pushHull('dread_core_wall_fr', [15.5, 3.0, -31], [3.0, 16.0, 58]);

  // Twin sweeping outer armored flank wings — split cleanly around Z: -2..+14 side hangar cutouts!
  const flankForeR = new THREE.Mesh(new THREE.BoxGeometry(26, 13.0, 44), mat.syndicateIndigo);
  flankForeR.position.set(27.0, 4.0, -24);
  flankForeR.castShadow = true;
  flankForeR.receiveShadow = true;
  group.add(flankForeR);
  pushHull('dread_flank_fore_r', [27.0, 4.0, -24], [26, 13.0, 44]);

  const flankForeL = flankForeR.clone();
  flankForeL.position.x = -27.0;
  group.add(flankForeL);
  pushHull('dread_flank_fore_l', [-27.0, 4.0, -24], [26, 13.0, 44]);

  const flankAftR = new THREE.Mesh(new THREE.BoxGeometry(25, 13.0, 52), mat.syndicateIndigo);
  flankAftR.position.set(26.5, 4.0, 40);
  flankAftR.castShadow = true;
  flankAftR.receiveShadow = true;
  group.add(flankAftR);
  pushHull('dread_flank_aft_r', [26.5, 4.0, 40], [25, 13.0, 52]);

  const flankAftL = flankAftR.clone();
  flankAftL.position.x = -26.5;
  group.add(flankAftL);
  pushHull('dread_flank_aft_l', [-26.5, 4.0, 40], [25, 13.0, 52]);

  // Side hangar tunnel roof & floor slabs (Z: -2..+14, Y opening: -3.75..+8.0 = 11.75m clear!)
  const sbRoofGeo = new THREE.BoxGeometry(26, 3.0, 16);
  const sbRoofR = new THREE.Mesh(sbRoofGeo, mat.syndicateIndigo);
  sbRoofR.position.set(27.0, 9.5, 6);
  group.add(sbRoofR);
  pushHull('dread_sidebay_roof_r', [27.0, 9.5, 6], [26, 3.0, 16]);

  const sbRoofL = sbRoofR.clone();
  sbRoofL.position.x = -27.0;
  group.add(sbRoofL);
  pushHull('dread_sidebay_roof_l', [-27.0, 9.5, 6], [26, 3.0, 16]);

  const sbFloorGeo = new THREE.BoxGeometry(26, 2.5, 16);
  const sbFloorR = new THREE.Mesh(sbFloorGeo, mat.metalDark);
  sbFloorR.position.set(27.0, -5.0, 6);
  group.add(sbFloorR);
  pushHull('dread_sidebay_floor_r', [27.0, -5.0, 6], [26, 2.5, 16]);

  const sbFloorL = sbFloorR.clone();
  sbFloorL.position.x = -27.0;
  group.add(sbFloorL);
  pushHull('dread_sidebay_floor_l', [-27.0, -5.0, 6], [26, 2.5, 16]);

  // Twin forward-facing Syndicate prow mandibles framing the docking ramp cavity!
  const prowGeo = new THREE.BoxGeometry(16, 16, 46);
  const prowL = new THREE.Mesh(prowGeo, mat.syndicateObsidian);
  prowL.position.set(-22, -2, -55);
  prowL.rotation.y = 0.08;
  group.add(prowL);
  pushHull('dread_prow_l', [-22, -2, -55], [16, 16, 46], { rotation: [0, 0.08, 0] });

  const prowR = prowL.clone();
  prowR.position.x = 22;
  prowR.rotation.y = -0.08;
  group.add(prowR);
  pushHull('dread_prow_r', [22, -2, -55], [16, 16, 46], { rotation: [0, -0.08, 0] });

  // Glowing magenta flank slash ribs (reads dramatically from 150m away!)
  const ribForeGeo = new THREE.BoxGeometry(2.2, 2.4, 42);
  const ribAftGeo = new THREE.BoxGeometry(2.2, 2.4, 48);
  const ribFL = new THREE.Mesh(ribForeGeo, mat.syndicateMagenta);
  ribFL.position.set(-40.2, 4.5, -24);
  group.add(ribFL);
  const ribFR = ribFL.clone();
  ribFR.position.x = 40.2;
  group.add(ribFR);
  const ribAL = new THREE.Mesh(ribAftGeo, mat.syndicateMagenta);
  ribAL.position.set(-39.2, 4.5, 40);
  group.add(ribAL);
  const ribAR = ribAL.clone();
  ribAR.position.x = 39.2;
  group.add(ribAR);

  // Twin side hangar bay glowing arch frames (hollow so you see right into the Core bay!)
  const bayBarGeo = new THREE.BoxGeometry(1.6, 0.9, 16.2);
  const sideBayTopL = new THREE.Mesh(bayBarGeo, mat.syndicateCrimson);
  sideBayTopL.position.set(-39.8, 7.6, 6);
  group.add(sideBayTopL);
  const sideBayBotL = sideBayTopL.clone();
  sideBayBotL.position.y = -3.4;
  group.add(sideBayBotL);
  const sideBayTopR = sideBayTopL.clone();
  sideBayTopR.position.x = 39.8;
  group.add(sideBayTopR);
  const sideBayBotR = sideBayBotL.clone();
  sideBayBotR.position.x = 39.8;
  group.add(sideBayBotR);

  // Towering dorsal command spire / citadel bridge (gives dramatic 42m height!)
  const towerBase = new THREE.Mesh(new THREE.BoxGeometry(22, 16, 36), mat.syndicateObsidian);
  towerBase.position.set(0, 18, 28);
  group.add(towerBase);
  pushHull('dread_tower_base', [0, 18, 28], [22, 16, 36]);

  const towerTop = new THREE.Mesh(new THREE.BoxGeometry(14, 10, 18), mat.syndicateIndigo);
  towerTop.position.set(0, 29, 32);
  group.add(towerTop);
  pushHull('dread_tower_top', [0, 29, 32], [14, 10, 18]);

  const bridgeEye = new THREE.Mesh(new THREE.BoxGeometry(11, 2.6, 2.0), mat.syndicateCrimson);
  bridgeEye.position.set(0, 30, 22.8);
  group.add(bridgeEye);

  // Twin swept dorsal horns
  const hornGeo = new THREE.ConeGeometry(4.0, 20, 4);
  const hornL = new THREE.Mesh(hornGeo, mat.syndicateObsidian);
  hornL.position.set(-14, 24, 34);
  hornL.rotation.set(0.35, 0, 0.25);
  group.add(hornL);
  pushHull('dread_horn_l', [-14, 24, 34], [5.5, 18, 5.5], { rotation: [0.35, 0, 0.25] });

  const hornR = hornL.clone();
  hornR.position.x = 14;
  hornR.rotation.z = -0.25;
  group.add(hornR);
  pushHull('dread_horn_r', [14, 24, 34], [5.5, 18, 5.5], { rotation: [0.35, 0, -0.25] });

  // Docking bay ramp opening at dockingBayLocalOffset [0, -6.0, -66.0]
  const [dbX, dbY, dbZ] = dim.dockingBayLocalOffset;
  const [dbW, dbH] = dim.dockingBaySize;
  const bayFloor = new THREE.Mesh(new THREE.BoxGeometry(dbW, 1.4, 32), mat.metalDark);
  bayFloor.position.set(dbX, dbY - dbH * 0.5, dbZ + 10);
  group.add(bayFloor);
  pushHull('dread_dock_floor', [dbX, dbY - dbH * 0.5, dbZ + 10], [dbW, 1.4, 32]);

  // Connecting angled ramp from docking bay floor up into the Core Chamber keel
  const bayRamp = new THREE.Mesh(new THREE.BoxGeometry(dbW, 1.6, 12), mat.metalDark);
  bayRamp.position.set(dbX, -8.5, -39);
  bayRamp.rotation.x = -0.55;
  group.add(bayRamp);
  pushHull('dread_dock_ramp', [dbX, -8.5, -39], [dbW, 1.6, 12], { rotation: [-0.55, 0, 0] });

  const bayArchTop = new THREE.Mesh(new THREE.BoxGeometry(dbW + 4, 2.2, 4), mat.syndicateMagenta);
  bayArchTop.position.set(dbX, dbY + dbH * 0.45, dbZ - 4);
  group.add(bayArchTop);
  pushHull('dread_dock_arch_top', [dbX, dbY + dbH * 0.45, dbZ - 4], [dbW + 4, 2.2, 4]);

  // Massive aft engines (6 glowing crimson/magenta drive bells at Z = +72)
  const aftBellGeo = new THREE.CylinderGeometry(5.5, 7.2, 8, 10);
  aftBellGeo.rotateX(Math.PI / 2);
  const aftGlowGeo = new THREE.CircleGeometry(5.2, 12);
  for (const ex of [-20, 0, 20]) {
    const bell = new THREE.Mesh(aftBellGeo, mat.metalDark);
    bell.position.set(ex, 4, 72);
    group.add(bell);
    const glow = new THREE.Mesh(aftGlowGeo, mat.syndicateMagenta);
    glow.position.set(ex, 4, 76.2);
    group.add(glow);
  }

  // ---------------------------------------------------------------------------
  // 2. EXPOSED CENTRAL ENEMY CORE (dim.coreLocalOffset = [0, 2.0, -8.0])
  // ---------------------------------------------------------------------------
  const coreObj = new THREE.Group();
  coreObj.name = 'enemyCore';
  coreObj.position.set(...dim.coreLocalOffset);
  coreObj.userData = {
    targetType: 'enemy_core',
    hp: dim.coreMaxHp,
    maxHp: dim.coreMaxHp,
    radius: dim.coreRadius,
  };

  const coreCrystal = new THREE.Mesh(
    new THREE.IcosahedronGeometry(dim.coreRadius * 0.92, 0),
    mat.coreEnemy
  );
  coreCrystal.scale.set(0.95, 1.35, 0.95);
  coreObj.add(coreCrystal);

  const coreCageA = new THREE.Mesh(
    new THREE.TorusGeometry(dim.coreRadius * 1.35, 0.35, 8, 24),
    mat.syndicateMagenta
  );
  coreCageA.rotation.x = Math.PI * 0.32;
  coreObj.add(coreCageA);

  const coreCageB = new THREE.Mesh(
    new THREE.TorusGeometry(dim.coreRadius * 1.15, 0.22, 6, 24),
    mat.syndicateCrimson
  );
  coreCageB.rotation.y = Math.PI * 0.45;
  coreObj.add(coreCageB);

  // Outer glowing core beacon collar on dorsal & ventral faces so it reads clearly!
  const coreHaloTop = new THREE.Mesh(
    new THREE.TorusGeometry(dim.coreRadius * 1.9, 0.42, 6, 24),
    mat.syndicateMagenta
  );
  coreHaloTop.rotation.x = Math.PI / 2;
  coreHaloTop.position.set(0, 14, 0);
  coreObj.add(coreHaloTop);

  group.add(coreObj);
  solidSpheres.push(makeSphereCollider('enemy_core_sphere', [...dim.coreLocalOffset], dim.coreRadius, {
    tag: 'enemy_core',
    isWall: false,
    blocksSight: false,
  }));

  // ---------------------------------------------------------------------------
  // 3. 4 DESTRUCTIBLE OUTER SHIELD GENERATORS (exact dim.shieldGenOffsets)
  // ---------------------------------------------------------------------------
  const shieldGenerators = [];
  const genPylonGeo = new THREE.CylinderGeometry(1.8, 3.0, 7.5, 6);
  const genOrbGeo = new THREE.OctahedronGeometry(dim.shieldGenRadius * 0.72, 0);
  const genRingGeo = new THREE.TorusGeometry(dim.shieldGenRadius * 1.05, 0.32, 6, 16);

  for (const genDef of dim.shieldGenOffsets) {
    const genGroup = new THREE.Group();
    genGroup.name = genDef.id;
    genGroup.position.set(...genDef.pos);
    genGroup.userData = {
      targetType: 'shield_gen',
      genId: genDef.id,
      label: genDef.label,
      hp: dim.shieldGenMaxHp,
      maxHp: dim.shieldGenMaxHp,
      radius: dim.shieldGenRadius,
    };

    const pylon = new THREE.Mesh(genPylonGeo, mat.syndicateSlate);
    pylon.position.y = -2.2;
    genGroup.add(pylon);

    const orb = new THREE.Mesh(genOrbGeo, mat.syndicateMagenta);
    orb.position.y = 2.6;
    orb.name = `${genDef.id}_orb`;
    genGroup.add(orb);

    const ring = new THREE.Mesh(genRingGeo, mat.syndicateCrimson);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 2.6;
    genGroup.add(ring);

    group.add(genGroup);
    shieldGenerators.push({
      id: genDef.id,
      label: genDef.label,
      pos: [...genDef.pos],
      object: genGroup,
    });
    solidSpheres.push(makeSphereCollider(
      genDef.id,
      [genDef.pos[0], genDef.pos[1] + 2.6, genDef.pos[2]],
      dim.shieldGenRadius,
      {
        tag: 'shield_gen',
        isWall: false,
        blocksSight: false,
      }
    ));
  }

  // ---------------------------------------------------------------------------
  // 4. 4 POINT-DEFENSE TURRETS (dim.turretOffsets)
  // ---------------------------------------------------------------------------
  const turrets = [];
  const turretBaseGeo = new THREE.CylinderGeometry(1.8, 2.4, 2.0, 8);
  const turretHeadGeo = new THREE.BoxGeometry(2.4, 1.5, 3.0);
  const turretBarrelGeo = new THREE.CylinderGeometry(0.28, 0.34, 3.6, 6);
  turretBarrelGeo.rotateX(Math.PI / 2);

  dim.turretOffsets.forEach((off, idx) => {
    const tGroup = new THREE.Group();
    tGroup.name = `turret_${idx}`;
    tGroup.position.set(...off);
    tGroup.userData = { targetType: 'turret', turretId: `turret_${idx}` };

    const tBase = new THREE.Mesh(turretBaseGeo, mat.metalDark);
    tGroup.add(tBase);

    const head = new THREE.Mesh(turretHeadGeo, mat.syndicateIndigo);
    head.position.y = 1.6;
    tGroup.add(head);

    const barrelL = new THREE.Mesh(turretBarrelGeo, mat.syndicateCrimson);
    barrelL.position.set(-0.65, 1.65, -2.2);
    tGroup.add(barrelL);
    const barrelR = barrelL.clone();
    barrelR.position.x = 0.65;
    tGroup.add(barrelR);

    group.add(tGroup);
    turrets.push({ id: `turret_${idx}`, pos: [...off], object: tGroup });
  });

  // ---------------------------------------------------------------------------
  // 5. EXTERIOR TRANSLUCENT HEX SHIELD DOME
  // ---------------------------------------------------------------------------
  const domeGeo = new THREE.IcosahedronGeometry(1, 2);
  domeGeo.scale(dim.width * 0.62, dim.height * 0.85, dim.length * 0.56);
  const shieldBubbleAnchor = new THREE.Mesh(domeGeo, mat.shieldEnemy);
  shieldBubbleAnchor.name = 'enemyShieldDome';
  shieldBubbleAnchor.position.set(0, 6, 4);
  group.add(shieldBubbleAnchor);

  // Exterior grapple struts around the dreadnought flanks for heroic boarding!
  const grappleAnchors = dim.shieldGenOffsets.map((g) => ({
    id: `ship_grapple_${g.id}`,
    pos: [g.pos[0], g.pos[1] + 2.6, g.pos[2]],
    radius: dim.shieldGenRadius,
  }));

  return {
    group,
    hullParts,
    solidSpheres,
    coreObj,
    shieldGenerators,
    shieldBubbleAnchor,
    turrets,
    grappleAnchors,
    anchorPos: [...WORLD.enemyMothershipAnchor],
    facingYaw: WORLD.enemyMothershipFacingYaw,
  };
}

/**
 * Asymmetric organic flanking grapple monolith positions!
 * NO artificial straight center corridor between the two ships:
 *   - Upper-Left high sweeping ridge arc (w1 -> w2 -> w3 -> Enemy flank)
 *   - Lower-Right deep trench arc (e1 -> e2 -> e3 -> e4 -> Enemy flank)
 *   - Cross-field drifting spire (hi) & low keel boulder (low)
 * Every link chains comfortably within the 55m Pathfinder grapple range!
 */
const FLANK_GRAPPLE_MONOLITHS = Object.freeze([
  // Gate-frame mooring hardpoints (physically mounted on Launch Gate frame)
  Object.freeze({ id: 'rock_gate_l', pos: Object.freeze([-11.5, 7.2, 23]), radius: 1.1, isGatePylon: true }),
  Object.freeze({ id: 'rock_gate_r', pos: Object.freeze([11.5, 7.2, 23]), radius: 1.1, isGatePylon: true }),

  // Sweeping Left-Upper Ridge Arc
  Object.freeze({ id: 'rock_w1', pos: Object.freeze([-23.5, 11.0, 38.0]), radius: 4.1, proto: 0 }),
  Object.freeze({ id: 'rock_w2', pos: Object.freeze([-41.0, 22.5, 59.0]), radius: 5.2, proto: 2 }),
  Object.freeze({ id: 'rock_w3', pos: Object.freeze([-51.0, 16.0, 88.0]), radius: 4.6, proto: 1 }),

  // High asymmetric drifting monolith spire (cross-arc connector, <= 50m to BOTH flanks!)
  Object.freeze({ id: 'rock_hi', pos: Object.freeze([-4.5, 27.0, 66.0]), radius: 3.9, proto: 3 }),

  // Sweeping Right-Lower Trench Arc
  Object.freeze({ id: 'rock_e1', pos: Object.freeze([21.5, -2.5, 40.0]), radius: 4.3, proto: 1 }),
  Object.freeze({ id: 'rock_e2', pos: Object.freeze([39.5, 5.5, 64.0]), radius: 5.0, proto: 3 }),
  Object.freeze({ id: 'rock_e3', pos: Object.freeze([54.5, -4.5, 92.0]), radius: 4.8, proto: 0 }),
  Object.freeze({ id: 'rock_e4', pos: Object.freeze([56.0, 19.5, 122.0]), radius: 4.0, proto: 4 }),

  // Low asymmetric debris anchor below sightline
  Object.freeze({ id: 'rock_low', pos: Object.freeze([10.5, -11.5, 56.0]), radius: 3.4, proto: 2 }),
]);

/**
 * Single realistic sculpted noise-displaced asteroid model (utility export matching types.md).
 */
export function createAsteroidModel(radius = 3.0, seed = 101, materials = null) {
  const mat = materials || createMaterialsLib(THREE);
  const geo = createRealisticAsteroidGeo(radius, 3, seed, { mineralVeins: seed % 3 === 0 ? 1 : 0 });
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.14,
    flatShading: false,
  });
  const mesh = new THREE.Mesh(geo, rockMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (mat && mat._unused) mesh.userData.ref = true;
  return mesh;
}

/**
 * Checks if a world position clears both Mothership hulls and the immediate launch sightline.
 */
function isClearOfShips(x, y, z, pad = 6) {
  // Friendly Mothership hangar + exterior wings + aft hyperdrive
  if (x > -39 - pad && x < 39 + pad && y > -14 - pad && y < 20 + pad && z > -58 - pad && z < 32 + pad) {
    return false;
  }
  // Enemy Dreadnought hull + shield gens + dorsal bridge spire
  if (x > -52 - pad && x < 52 + pad && y > -16 - pad && y < 44 + pad && z > 66 - pad && z < 242 + pad) {
    return false;
  }
  return true;
}

/**
 * Builds the overhauled Space Debris & Realistic Asteroid Field:
 *   - 6 distinct seeded multi-octave noise-displaced rocky & crystalline prototypes
 *   - Sweeping asymmetric 3D orbital arcs, diagonal ridges & high-low clusters
 *   - NO straight artificial corridor between the two ships!
 *   - Twisted broken frigate wreckage (ripped hull ribs, girder trusses, antenna masts)
 *   - 9 natural flanking grapple monoliths + 2 gate mooring pylons with subtle
 *     mineral/beacon glints (no giant cartoonish floating cyan rings!)
 *   - Tumbling pebble/gravel clouds hugging the arcs
 *   - Ultra-lean draw calls (<= 9 DC total for the ENTIRE space field!)
 *
 * @param {object} [materials]
 * @param {object} [preset] - Graphics preset from spec-budget.js / constants.js
 */
export function createAsteroidField(materials = null, preset = null) {
  const mat = materials || createMaterialsLib(THREE);
  const beltCount = Math.max(16, Number(preset?.asteroidCount) || 44);
  const pebbleCount = beltCount >= 48 ? 220 : (beltCount >= 28 ? 150 : 95);

  const group = new THREE.Group();
  group.name = 'asteroidField';
  const grappleAnchors = [];
  const solidSpheres = [];
  const instancedMeshes = [];
  const disposableGeos = [];
  const disposableMats = [];

  // Shared procedural basalt/regolith surface textures (<= 256px, crisp micro-detail!)
  const rockTex = createAsteroidSurfaceTextures();

  // Realistic PBR rock material driven by baked vertex colors + subtle bump/roughness maps
  const basaltRockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    map: rockTex.albedoMap || null,
    bumpMap: rockTex.bumpMap || null,
    bumpScale: 0.14,
    roughnessMap: rockTex.roughnessMap || null,
    roughness: 0.88,
    metalness: 0.12,
  });
  const iceShardMat = new THREE.MeshStandardMaterial({
    color: 0xdff6ff,
    vertexColors: true,
    bumpMap: rockTex.bumpMap || null,
    bumpScale: 0.08,
    roughness: 0.34,
    metalness: 0.35,
    emissive: new THREE.Color('#0c4a6e'),
    emissiveIntensity: 0.32,
  });
  const wreckArmorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#4a5464'),
    roughness: 0.56,
    metalness: 0.72,
    side: THREE.DoubleSide,
  });
  const wreckTrussMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2a313e'),
    roughness: 0.48,
    metalness: 0.82,
  });
  const beaconGlintMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#67e8f9'),
  });
  const beaconAmberMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#f59e0b'),
  });
  disposableMats.push(basaltRockMat, iceShardMat, wreckArmorMat, wreckTrussMat, beaconGlintMat, beaconAmberMat);

  // ---------------------------------------------------------------------------
  // 1. 6 DISTINCT SEEDED REALISTIC ASTEROID PROTOTYPES
  // ---------------------------------------------------------------------------
  const protoConfigs = [
    { seed: 311, detail: 3, stretchX: 1.18, stretchY: 0.74, stretchZ: 0.96, cragginess: 0.34, mineralVeins: 1 }, // Jagged crag
    { seed: 523, detail: 3, stretchX: 1.32, stretchY: 0.56, stretchZ: 0.88, cragginess: 0.30, mineralVeins: 0 }, // Layered flat slab
    { seed: 769, detail: 3, stretchX: 0.92, stretchY: 0.96, stretchZ: 1.14, cragginess: 0.32, mineralVeins: 0 }, // Cratered ovoid monolith
    { seed: 941, detail: 3, stretchX: 0.80, stretchY: 1.24, stretchZ: 0.86, cragginess: 0.38, mineralVeins: 1 }, // Tall spire boulder
    { seed: 1187, detail: 2, stretchX: 0.68, stretchY: 1.34, stretchZ: 0.72, cragginess: 0.40, iceShard: true },  // Crystalline ice-blue shard
    { seed: 1423, detail: 1, stretchX: 1.15, stretchY: 0.70, stretchZ: 0.92, cragginess: 0.36, mineralVeins: 0 }, // Low-poly tumbling pebble
  ];
  const protoGeos = protoConfigs.map((cfg) => {
    const g = createRealisticAsteroidGeo(1.0, cfg.detail, cfg.seed, cfg);
    disposableGeos.push(g);
    return g;
  });

  // Collect transforms per prototype [0..5] so each prototype = EXACTLY 1 InstancedMesh DC!
  const protoTransforms = protoGeos.map(() => []);
  const rng = mulberry32(202607);
  const dummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();

  function addProtoInstance(protoIdx, x, y, z, sx, sy, sz, rx, ry, rz, tintHex = null) {
    protoTransforms[protoIdx].push({ x, y, z, sx, sy, sz, rx, ry, rz, tintHex });
  }

  // Geometry collectors for merged wreckage + subtle mining beacons (just 3 DC total!)
  const armorParts = [];
  const trussParts = [];
  const cyanPipParts = [];
  const amberPipParts = [];

  const pushTransformed = (arr, geo, pos, rot, scale = null) => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
    const sc = scale ? new THREE.Vector3(scale[0], scale[1], scale[2]) : new THREE.Vector3(1, 1, 1);
    m.compose(new THREE.Vector3(pos[0], pos[1], pos[2]), q, sc);
    geo.applyMatrix4(m);
    arr.push(geo);
  };

  // ---------------------------------------------------------------------------
  // 2. NATURAL FLANK GRAPPLE MONOLITHS + SUBTLE MINERAL/BEACON GLINTS
  // ---------------------------------------------------------------------------
  FLANK_GRAPPLE_MONOLITHS.forEach((aDef, idx) => {
    const anchor = new THREE.Group();
    anchor.name = aDef.id;
    anchor.position.set(aDef.pos[0], aDef.pos[1], aDef.pos[2]);
    anchor.userData = { targetType: 'grapple_anchor', anchorId: aDef.id, radius: aDef.radius };
    group.add(anchor);

    const [ax, ay, az] = aDef.pos;

    if (aDef.isGatePylon) {
      // Realistic industrial mooring/grapple bulkhead clamp bolted onto the launch gate
      const side = ax < 0 ? -1 : 1;
      pushTransformed(trussParts, new THREE.BoxGeometry(1.5, 0.72, 1.3), [ax, ay, az], [0, 0, side * 0.22]);
      pushTransformed(armorParts, new THREE.BoxGeometry(1.85, 0.44, 1.6), [ax + side * 0.15, ay + 0.34, az], [0, 0, 0]);
      pushTransformed(cyanPipParts, new THREE.SphereGeometry(0.18, 6, 6), [ax - side * 0.55, ay, az + 0.62], [0, 0, 0]);
      pushTransformed(amberPipParts, new THREE.SphereGeometry(0.14, 6, 6), [ax + side * 0.55, ay - 0.18, az + 0.62], [0, 0, 0]);

      solidSpheres.push(makeSphereCollider(aDef.id, [...aDef.pos], aDef.radius * 0.78, {
        tag: 'gate_pylon',
        isWall: true,
        blocksSight: false,
      }));
    } else {
      const pIdx = aDef.proto ?? (idx % 4);
      const r = aDef.radius;
      const sx = r * (0.94 + rng() * 0.16);
      const sy = r * (0.88 + rng() * 0.18);
      const sz = r * (0.94 + rng() * 0.16);
      const rx = (rng() - 0.5) * 1.4;
      const ry = rng() * Math.PI * 2;
      const rz = (rng() - 0.5) * 1.4;
      addProtoInstance(pIdx, ax, ay, az, sx, sy, sz, rx, ry, rz, '#f4f2ee');

      // Subtle embedded mineral ore crystal cluster + compact survey anchor spike facing toward player!
      const toCenter = new THREE.Vector3(-ax * 0.35, -ay * 0.15, 22 - az).normalize();
      const spikePos = [
        ax + toCenter.x * (r * 0.88),
        ay + toCenter.y * (r * 0.88),
        az + toCenter.z * (r * 0.88),
      ];
      // Tiny metal anchor pylon driven into rock face
      pushTransformed(
        trussParts,
        new THREE.CylinderGeometry(0.08, 0.22, 1.35, 5),
        spikePos,
        [rx * 0.4 + 0.5, ry * 0.3, rz * 0.4]
      );
      // Crisp tiny glowing mineral/beacon glint (NO giant floating cartoon ring!)
      pushTransformed(
        cyanPipParts,
        new THREE.OctahedronGeometry(0.32, 0),
        [
          spikePos[0] + toCenter.x * 0.45,
          spikePos[1] + toCenter.y * 0.45 + 0.28,
          spikePos[2] + toCenter.z * 0.45,
        ],
        [idx * 0.7, idx * 1.3, 0.2]
      );
      // Secondary embedded crystal shard on opposite ridge
      pushTransformed(
        cyanPipParts,
        new THREE.OctahedronGeometry(0.24, 0),
        [ax - toCenter.x * (r * 0.45), ay + r * 0.62, az + toCenter.z * 0.25],
        [0.4, idx * 0.9, 0.6],
        [0.7, 1.8, 0.7]
      );

      // Exact matching solid sphere collider!
      const approxR = ((sx + sy + sz) / 3) * 0.88;
      solidSpheres.push(makeSphereCollider(aDef.id, [...aDef.pos], approxR, {
        tag: 'asteroid',
        isWall: true,
        blocksSight: true,
      }));
    }

    grappleAnchors.push({ id: aDef.id, pos: [...aDef.pos], radius: aDef.radius, object: anchor });
  });

  // ---------------------------------------------------------------------------
  // 3. SWEEPING ASYMMETRIC 3D ORBITAL ARCS & DIAGONAL DEBRIS BELTS
  // ---------------------------------------------------------------------------
  const registerBeltRock = (x, y, z, baseScale, protoIdx = null, tintHex = null, minPad = 6) => {
    if (!isClearOfShips(x, y, z, minPad)) return false;

    const pIdx = protoIdx !== null ? protoIdx : Math.floor(rng() * 5);
    const sx = baseScale * (0.82 + rng() * 0.42);
    const sy = baseScale * (0.72 + rng() * 0.44);
    const sz = baseScale * (0.82 + rng() * 0.42);
    addProtoInstance(
      pIdx, x, y, z, sx, sy, sz,
      rng() * Math.PI * 2, rng() * Math.PI * 2, rng() * Math.PI * 2,
      tintHex
    );

    const avgR = ((sx + sy + sz) / 3) * (pIdx === 4 ? 0.76 : 0.88);
    solidSpheres.push(makeSphereCollider(`belt_${pIdx}_${solidSpheres.length}`, [x, y, z], avgR, {
      tag: 'asteroid',
      isWall: true,
      blocksSight: true,
    }));
    return true;
  };

  // Arc A: Dense sweeping Left-Upper Diagonal Ridge ([-125, +46, -28] -> [-56, +22, 68] -> [+22, +52, 235])
  const arcACount = Math.round(beltCount * 0.42);
  for (let i = 0; i < arcACount; i++) {
    const t = i / Math.max(1, arcACount - 1);
    const curveX = -128 + t * 150 + Math.sin(t * Math.PI) * -28;
    const curveY = 48 - Math.sin(t * Math.PI) * 24 + (rng() - 0.5) * 24;
    const curveZ = -35 + t * 270;
    const spread = 14 + t * 22;
    const x = curveX + (rng() - 0.5) * spread;
    const y = curveY + (rng() - 0.5) * 18;
    const z = curveZ + (rng() - 0.5) * spread;
    const sc = (rng() > 0.82) ? (8.5 + rng() * 8.5) : (2.8 + rng() * 6.2);
    const pIdx = rng() > 0.84 ? 4 : Math.floor(rng() * 4);
    const tint = pIdx === 4 ? '#c4ecff' : (rng() > 0.5 ? '#eae4dc' : '#c8cdd6');
    registerBeltRock(x, y, z, sc, pIdx, tint, 9);
  }

  // Arc B: Lower-Right Deep Trench Shelf ([145, -42, 18] -> [66, -16, 102] -> [28, -46, 250])
  const arcBCount = Math.round(beltCount * 0.36);
  for (let i = 0; i < arcBCount; i++) {
    const t = i / Math.max(1, arcBCount - 1);
    const curveX = 148 - t * 118 + Math.sin(t * Math.PI) * 22;
    const curveY = -44 + Math.sin(t * Math.PI) * 26 + (rng() - 0.5) * 20;
    const curveZ = 10 + t * 240;
    const spread = 16 + t * 24;
    const x = curveX + (rng() - 0.5) * spread;
    const y = curveY + (rng() - 0.5) * 16;
    const z = curveZ + (rng() - 0.5) * spread;
    const sc = (rng() > 0.80) ? (9.0 + rng() * 9.5) : (2.4 + rng() * 6.0);
    const pIdx = rng() > 0.80 ? 4 : Math.floor(rng() * 4);
    const tint = pIdx === 4 ? '#b6e6ff' : (rng() > 0.5 ? '#d9d3cb' : '#bfc7d4');
    registerBeltRock(x, y, z, sc, pIdx, tint, 9);
  }

  // Arc C: High-low far background crags & behind-hangar drifters (depth -110..+280m)
  const arcCCount = Math.max(6, beltCount - arcACount - arcBCount);
  for (let i = 0; i < arcCCount; i++) {
    const side = rng() > 0.45 ? -1 : 1;
    const x = side * (62 + rng() * 145);
    const y = (rng() - 0.42) * 125;
    const z = -95 + rng() * 355;
    const sc = 4.2 + rng() * 11.5;
    const pIdx = rng() > 0.78 ? 4 : Math.floor(rng() * 4);
    registerBeltRock(x, y, z, sc, pIdx, pIdx === 4 ? '#d2f0ff' : '#cfd3dc', 12);
  }

  // ---------------------------------------------------------------------------
  // 4. TUMBLING PEBBLE & GRAVEL CLOUDS (InstancedMesh proto 5 — zero physics!)
  // ---------------------------------------------------------------------------
  for (let i = 0; i < pebbleCount; i++) {
    // Cluster 65% near hero grapple arcs & wreckage, 35% loosely drifting across flanks
    let px = 0;
    let py = 0;
    let pz = 0;
    if (i < pebbleCount * 0.65) {
      const anchor = FLANK_GRAPPLE_MONOLITHS[2 + (i % (FLANK_GRAPPLE_MONOLITHS.length - 2))];
      const rad = anchor.radius + 2.2 + rng() * 13.0;
      const th = rng() * Math.PI * 2;
      const ph = (rng() - 0.5) * Math.PI * 0.85;
      px = anchor.pos[0] + Math.cos(th) * Math.cos(ph) * rad;
      py = anchor.pos[1] + Math.sin(ph) * rad * 0.75;
      pz = anchor.pos[2] + Math.sin(th) * Math.cos(ph) * rad;
    } else {
      const t = rng();
      const leftBias = rng() > 0.5 ? -1 : 1;
      px = leftBias * (22 + rng() * 110);
      py = (leftBias < 0 ? 18 : -16) + (rng() - 0.5) * 44;
      pz = -20 + t * 220;
    }
    if (!isClearOfShips(px, py, pz, 2)) continue;
    const sc = 0.22 + rng() * 0.88;
    addProtoInstance(
      5, px, py, pz,
      sc * (0.7 + rng() * 0.6), sc * (0.6 + rng() * 0.5), sc * (0.7 + rng() * 0.6),
      rng() * Math.PI * 2, rng() * Math.PI * 2, rng() * Math.PI * 2,
      rng() > 0.5 ? '#c7cbd4' : '#a9a29b'
    );
  }

  // Build InstancedMeshes for all 6 prototypes (only 6 draw calls for ALL rocks & pebbles!)
  const protoNames = [
    'asteroids_crag',
    'asteroids_slab',
    'asteroids_monolith',
    'asteroids_spire',
    'asteroids_ice_shards',
    'asteroids_pebbles',
  ];
  protoGeos.forEach((geo, pIdx) => {
    const items = protoTransforms[pIdx];
    if (!items.length) return;
    const useMat = pIdx === 4 ? iceShardMat : basaltRockMat;
    const inst = new THREE.InstancedMesh(geo, useMat, items.length);
    inst.name = protoNames[pIdx];
    inst.frustumCulled = false;
    inst.castShadow = pIdx < 4;
    inst.receiveShadow = pIdx < 5;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx, it.ry, it.rz);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      if (it.tintHex) {
        tmpCol.set(it.tintHex);
      } else {
        const lum = 0.82 + (i % 5) * 0.06;
        tmpCol.setRGB(lum, lum * 0.99, lum * 1.01);
      }
      inst.setColorAt(i, tmpCol);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
    instancedMeshes.push(inst);
  });

  // ---------------------------------------------------------------------------
  // 5. TWISTED FLOATING SHIP WRECKAGE (3 storytelling clusters, just 3 DC!)
  // ---------------------------------------------------------------------------
  // Cluster 1: Torn Frigate Hull Ribs & Spine Beam (port-upper debris arc)
  const w1 = [-34, 6, 56];
  pushTransformed(trussParts, new THREE.BoxGeometry(0.9, 1.2, 22), w1, [0.22, -0.45, 0.36]);
  for (let r = -2; r <= 2; r++) {
    const rz = r * 3.8;
    const ang = r * 0.14;
    pushTransformed(
      armorParts,
      new THREE.BoxGeometry(7.2, 0.52, 1.4),
      [w1[0] + Math.sin(ang) * 2.5, w1[1] + r * 0.85, w1[2] + rz * 0.88],
      [0.24, -0.45 + ang, 0.38 + (r % 2) * 0.25]
    );
  }
  pushTransformed(armorParts, new THREE.BoxGeometry(8.5, 0.4, 5.2), [w1[0] - 4.2, w1[1] + 2.8, w1[2] - 2.6], [0.55, 0.32, -0.68]);
  pushTransformed(amberPipParts, new THREE.SphereGeometry(0.32, 6, 6), [w1[0] + 2.1, w1[1] + 1.4, w1[2] - 6.8], [0, 0, 0]);
  solidSpheres.push(makeSphereCollider('wreck_frigate_rib', w1, 5.2, { tag: 'wreckage', isWall: true, blocksSight: false }));

  // Cluster 2: Shattered Girder Truss & Bent Antenna Mast (starboard-lower arc, clear of dreadnought!)
  const w2 = [52, -10, 78];
  pushTransformed(trussParts, new THREE.BoxGeometry(0.6, 0.6, 18), w2, [-0.18, 0.52, -0.25]);
  pushTransformed(trussParts, new THREE.BoxGeometry(0.6, 0.6, 18), [w2[0] + 2.8, w2[1] - 0.8, w2[2] + 0.5], [-0.18, 0.52, -0.25]);
  for (let b = -2; b <= 2; b++) {
    pushTransformed(
      trussParts,
      new THREE.BoxGeometry(3.2, 0.38, 0.38),
      [w2[0] + 1.4, w2[1] - 0.4 + b * 0.4, w2[2] + b * 3.1],
      [-0.18, 0.52, b * 0.2]
    );
  }
  pushTransformed(trussParts, new THREE.CylinderGeometry(0.12, 0.28, 12.5, 5), [w2[0] - 2.8, w2[1] + 4.2, w2[2] - 3.2], [0.65, 0.4, 0.9]);
  pushTransformed(armorParts, new THREE.BoxGeometry(6.8, 0.35, 3.8), [w2[0] + 4.8, w2[1] + 2.2, w2[2] - 5.2], [-0.4, -0.7, 0.55]);
  pushTransformed(amberPipParts, new THREE.SphereGeometry(0.28, 6, 6), [w2[0] - 5.8, w2[1] + 7.2, w2[2] - 4.4], [0, 0, 0]);
  solidSpheres.push(makeSphereCollider('wreck_girder_mast', w2, 4.8, { tag: 'wreckage', isWall: true, blocksSight: false }));

  // Cluster 3: Ripped Capital Armor Plates & Drifting Hazard Buoy (outer starboard & port flanks!)
  const w3 = [62, 28, 108];
  pushTransformed(armorParts, new THREE.BoxGeometry(9.4, 0.55, 6.2), w3, [0.48, -0.35, 0.72]);
  pushTransformed(armorParts, new THREE.BoxGeometry(5.5, 0.45, 4.1), [w3[0] + 5.8, w3[1] - 3.4, w3[2] - 4.0], [-0.7, 0.45, -0.25]);
  pushTransformed(trussParts, new THREE.BoxGeometry(0.55, 3.8, 0.55), [w3[0] - 5.5, w3[1] - 2.1, w3[2] - 2.5], [0.3, 0.2, 0.4]);
  pushTransformed(amberPipParts, new THREE.SphereGeometry(0.30, 6, 6), [w3[0] - 6.1, w3[1] - 0.3, w3[2] - 2.0], [0, 0, 0]);

  const w4 = [-58, -14, 114];
  pushTransformed(armorParts, new THREE.BoxGeometry(8.2, 0.5, 4.8), w4, [-0.52, 0.65, -0.4]);
  pushTransformed(trussParts, new THREE.BoxGeometry(0.65, 0.65, 11.5), [w4[0] + 2.4, w4[1] + 1.8, w4[2] + 1.2], [0.22, -0.8, 0.3]);
  pushTransformed(amberPipParts, new THREE.SphereGeometry(0.28, 6, 6), [w4[0] - 3.2, w4[1] + 1.6, w4[2] - 1.5], [0, 0, 0]);

  if (armorParts.length) {
    const mergedArmor = mergeSimpleGeometries(armorParts);
    disposableGeos.push(mergedArmor);
    const armorMesh = new THREE.Mesh(mergedArmor, wreckArmorMat);
    armorMesh.name = 'wreckageArmorPlates';
    armorMesh.castShadow = true;
    armorMesh.receiveShadow = true;
    group.add(armorMesh);
  }
  if (trussParts.length) {
    const mergedTruss = mergeSimpleGeometries(trussParts);
    disposableGeos.push(mergedTruss);
    const trussMesh = new THREE.Mesh(mergedTruss, wreckTrussMat);
    trussMesh.name = 'wreckageTrussesAndSpikes';
    trussMesh.castShadow = true;
    trussMesh.receiveShadow = true;
    group.add(trussMesh);
  }
  if (cyanPipParts.length) {
    const mergedCyan = mergeSimpleGeometries(cyanPipParts);
    disposableGeos.push(mergedCyan);
    const cyanMesh = new THREE.Mesh(mergedCyan, beaconGlintMat);
    cyanMesh.name = 'asteroidMineralGlints';
    group.add(cyanMesh);
  }
  if (amberPipParts.length) {
    const mergedAmber = mergeSimpleGeometries(amberPipParts);
    disposableGeos.push(mergedAmber);
    const amberMesh = new THREE.Mesh(mergedAmber, beaconAmberMat);
    amberMesh.name = 'wreckageHazardBeacons';
    group.add(amberMesh);
  }

  return {
    group,
    grappleAnchors,
    solidSpheres,
    instancedMeshes,
    dispose() {
      for (const g of disposableGeos) g.dispose();
      for (const m of disposableMats) m.dispose();
      if (rockTex.albedoMap) rockTex.albedoMap.dispose();
      if (rockTex.bumpMap) rockTex.bumpMap.dispose();
      if (rockTex.roughnessMap) rockTex.roughnessMap.dispose();
    },
  };
}

// Convenient alias matching types.md
export const createFriendlyHangar = createFriendlyMothership;
