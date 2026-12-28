/**
 * Space Attack 3JS — Grand Capital Ship & Mothership Models
 * Module: 1.3 3D Models / models-motherships.js
 *
 * Builds heroic, sculpted, non-boxy sci-fi capital ships inspired by Halo UNSC
 * Frigates, Star Wars Venator Star Destroyers, Homeworld Dreadnoughts, and
 * Star Citizen Idris carriers — engineered to stay lean for Radeon 880M GPUs
 * via shared geometries, cached materials, and InstancedMesh detail batches.
 *
 * Strictly zero negative scales, zero CDN URLs, imports Three.js strictly
 * from ../vendor/three.module.js.
 *
 * Exports:
 *   - ENEMY_VARIANT_ORDER = ['dread_carrier', 'rail_cruiser', 'hive_barge']
 *   - ENEMY_VARIANT_META
 *   - createFriendlyCarrier(materials)
 *   - createEnemyMothershipVariant(variantId, materials)
 */

import * as THREE from '../vendor/three.module.js';
import { WORLD, DIMENSIONS, PALETTE, SQUAD_BOTS } from '../1.1 Universal Contracts/constants.js';
import { createMaterialsLib } from './materials-lib.js';

export const ENEMY_VARIANT_ORDER = Object.freeze([
  'dread_carrier',
  'rail_cruiser',
  'hive_barge',
]);

export const ENEMY_VARIANT_META = Object.freeze({
  dread_carrier: Object.freeze({
    id: 'dread_carrier',
    name: 'Syndicate Dread-Carrier',
    length: 208,
    width: 148,
    height: 58,
    engineCount: 8,
    turretCount: 6,
    role: 'Flagship Scythe Carrier',
  }),
  rail_cruiser: Object.freeze({
    id: 'rail_cruiser',
    name: 'Obsidian Rail-Cruiser',
    length: 226,
    width: 116,
    height: 50,
    engineCount: 6,
    turretCount: 6,
    role: 'Spinal Siege Artillery',
  }),
  hive_barge: Object.freeze({
    id: 'hive_barge',
    name: 'Crimson Hive-Barge',
    length: 188,
    width: 158,
    height: 52,
    engineCount: 6,
    turretCount: 6,
    role: 'Hexagonal Assault Dreadnought',
  }),
});

// ---------------------------------------------------------------------------
// COLLIDER & SCULPTED GEOMETRY HELPERS
// ---------------------------------------------------------------------------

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
 * Ensures a 2D point loop is wound counter-clockwise so mirrored shapes
 * never flip face normals or require negative scale!
 */
function ensureCCW(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    area += x1 * y2 - x2 * y1;
  }
  return area >= 0 ? points : [...points].reverse();
}

function mirrorPointsX(points) {
  return ensureCCW(points.map(([x, y]) => [-x, y]));
}

/**
 * Creates a beveled ExtrudeGeometry from a 2D polygon loop centered along Z.
 * By default the shape lies in the XY plane and extrudes along Z (-depth/2..+depth/2).
 */
function createBeveledSlab(points, depth, {
  bevelThickness = 0.8,
  bevelSize = 0.7,
  bevelSegments = 2,
  curveSegments = 1,
} = {}) {
  const ccw = ensureCCW(points);
  const shape = new THREE.Shape();
  shape.moveTo(ccw[0][0], ccw[0][1]);
  for (let i = 1; i < ccw.length; i++) {
    shape.lineTo(ccw[i][0], ccw[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelThickness > 0 && bevelSize > 0,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Horizontal beveled planform hull plate: pass [x, z] points (top-down XZ),
 * extrudes vertically along Y (-height/2..+height/2).
 */
function createPlanformHull(xzPoints, height, bevelOpts = {}) {
  // RotateX(+PI/2) maps shape (x, y) -> (x, 0, y) and extrusion z -> -y.
  // We then center along Y cleanly.
  const pts = xzPoints.map(([x, z]) => [x, z]);
  const geo = createBeveledSlab(pts, height, {
    bevelThickness: bevelOpts.bevelThickness !== undefined ? bevelOpts.bevelThickness : 1.1,
    bevelSize: bevelOpts.bevelSize !== undefined ? bevelOpts.bevelSize : 1.0,
    bevelSegments: bevelOpts.bevelSegments !== undefined ? bevelOpts.bevelSegments : 2,
    curveSegments: bevelOpts.curveSegments !== undefined ? bevelOpts.curveSegments : 1,
  });
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted LatheGeometry engine turbine bell oriented along local +Z exhaust.
 * Radius starts narrow at intake (z = -length*0.5) and flares smoothly to bell mouth.
 */
function createEngineBellGeo(radiusOuter = 4.6, length = 12.0, radialSegs = 14) {
  const half = length * 0.5;
  const pts = [
    new THREE.Vector2(radiusOuter * 0.58, -half),
    new THREE.Vector2(radiusOuter * 0.88, -half + length * 0.18),
    new THREE.Vector2(radiusOuter * 1.04, -half + length * 0.42),
    new THREE.Vector2(radiusOuter * 0.94, half - length * 0.28),
    new THREE.Vector2(radiusOuter * 1.08, half - length * 0.08),
    new THREE.Vector2(radiusOuter * 1.02, half),
    new THREE.Vector2(radiusOuter * 0.82, half),
    new THREE.Vector2(radiusOuter * 0.72, half - length * 0.24),
  ];
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.rotateX(Math.PI / 2); // Now axis runs along Z, bell mouth opens toward +Z
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a complete clustered thruster assembly (outer cowl bell, exhaust core,
 * glowing turbine ring, and additive plasma plume cone) returning the pulseable
 * meshes so mothership-flight.js can animate engine flare.
 *
 * @param {object} opts - { radius, length, exhaustDirZ: +1 | -1 }
 */
function buildEngineUnit(geoPool, mat, {
  radius = 4.6,
  length = 12.0,
  exhaustDirZ = 1,
  cowlMat,
  nozzleMat,
  glowMat,
  plumeMat,
  plumeLength = 18.0,
  name = 'engine',
}) {
  const unit = new THREE.Group();
  unit.name = name;

  const bellKey = `bell_${radius.toFixed(1)}_${length.toFixed(1)}`;
  if (!geoPool.has(bellKey)) geoPool.set(bellKey, createEngineBellGeo(radius, length, 14));
  const bell = new THREE.Mesh(geoPool.get(bellKey), nozzleMat || mat.nozzleHeat);
  unit.add(bell);

  const collarKey = `collar_${radius.toFixed(1)}`;
  if (!geoPool.has(collarKey)) {
    const c = new THREE.CylinderGeometry(radius * 0.96, radius * 1.06, length * 0.46, 10);
    c.rotateX(Math.PI / 2);
    geoPool.set(collarKey, c);
  }
  const collar = new THREE.Mesh(geoPool.get(collarKey), cowlMat || mat.shipArmorDark);
  collar.position.z = -length * 0.16;
  unit.add(collar);

  const coreKey = `coreDisc_${radius.toFixed(1)}`;
  if (!geoPool.has(coreKey)) {
    geoPool.set(coreKey, new THREE.CircleGeometry(radius * 0.78, 12));
  }
  const coreDisc = new THREE.Mesh(geoPool.get(coreKey), glowMat);
  coreDisc.position.z = length * 0.46;
  coreDisc.userData = {
    baseScale: [1, 1, 1],
    role: 'engine_core',
  };
  unit.add(coreDisc);

  const ringKey = `ring_${radius.toFixed(1)}`;
  if (!geoPool.has(ringKey)) {
    geoPool.set(ringKey, new THREE.TorusGeometry(radius * 0.84, Math.max(0.18, radius * 0.065), 6, 16));
  }
  const ring = new THREE.Mesh(geoPool.get(ringKey), glowMat);
  ring.position.z = length * 0.49;
  unit.add(ring);

  // Additive plasma exhaust plume cone pointing toward +Z in unit space
  const plumeKey = `plume_${radius.toFixed(1)}_${plumeLength.toFixed(1)}`;
  if (!geoPool.has(plumeKey)) {
    const p = new THREE.ConeGeometry(radius * 0.72, plumeLength, 10, 1, true);
    p.rotateX(Math.PI / 2); // Tip points +Z
    p.translate(0, 0, plumeLength * 0.5);
    geoPool.set(plumeKey, p);
  }
  const plume = new THREE.Mesh(geoPool.get(plumeKey), plumeMat);
  plume.position.z = length * 0.48;
  plume.userData = {
    baseScale: [1, 1, 1],
    baseOpacity: plumeMat.opacity !== undefined ? plumeMat.opacity : 0.9,
    role: 'engine_plume',
  };
  unit.add(plume);

  if (exhaustDirZ < 0) {
    unit.rotation.y = Math.PI;
  }

  return { unit, thrusterMeshes: [plume, coreDisc] };
}

/**
 * Helper to batch repeated identical transforms into a single lean InstancedMesh.
 */
function addInstancedBatch(parent, geo, material, transforms, name = 'instBatch') {
  if (!transforms.length) return null;
  const inst = new THREE.InstancedMesh(geo, material, transforms.length);
  inst.name = name;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < transforms.length; i++) {
    const t = transforms[i];
    dummy.position.set(t.pos[0], t.pos[1], t.pos[2]);
    if (t.rot) dummy.rotation.set(t.rot[0], t.rot[1], t.rot[2]);
    else dummy.rotation.set(0, 0, 0);
    if (t.scale) dummy.scale.set(t.scale[0], t.scale[1], t.scale[2]);
    else dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.computeBoundingSphere();
  parent.add(inst);
  return inst;
}

/**
 * Shared turret builder for all enemy capital variants.
 */
function buildPointDefenseTurret(geoPool, mat, id, pos, rotY = 0, scale = 1.0) {
  if (!geoPool.has('turretBase')) geoPool.set('turretBase', new THREE.CylinderGeometry(2.1, 2.8, 2.2, 8));
  if (!geoPool.has('turretHead')) geoPool.set('turretHead', createBeveledSlab([
    [-1.4, -0.75], [1.4, -0.75], [1.8, 0.25], [1.0, 0.9], [-1.0, 0.9], [-1.8, 0.25],
  ], 3.4, { bevelThickness: 0.28, bevelSize: 0.22, bevelSegments: 1 }));
  if (!geoPool.has('turretBarrel')) {
    const b = new THREE.CylinderGeometry(0.28, 0.36, 4.4, 6);
    b.rotateX(Math.PI / 2);
    geoPool.set('turretBarrel', b);
  }
  if (!geoPool.has('turretTip')) geoPool.set('turretTip', new THREE.BoxGeometry(0.55, 0.55, 0.6));

  const tGroup = new THREE.Group();
  tGroup.name = id;
  tGroup.position.set(pos[0], pos[1], pos[2]);
  tGroup.rotation.y = rotY;
  tGroup.scale.setScalar(scale);
  tGroup.userData = { targetType: 'turret', turretId: id };

  const base = new THREE.Mesh(geoPool.get('turretBase'), mat.metalDark);
  tGroup.add(base);

  const head = new THREE.Mesh(geoPool.get('turretHead'), mat.syndicateArmor);
  head.position.set(0, 1.85, 0.2);
  tGroup.add(head);

  const barL = new THREE.Mesh(geoPool.get('turretBarrel'), mat.titanium);
  barL.position.set(-0.72, 1.95, -2.5);
  tGroup.add(barL);
  const barR = barL.clone();
  barR.position.x = 0.72;
  tGroup.add(barR);

  const tipL = new THREE.Mesh(geoPool.get('turretTip'), mat.syndicateCrimson);
  tipL.position.set(-0.72, 1.95, -4.55);
  tGroup.add(tipL);
  const tipR = tipL.clone();
  tipR.position.x = 0.72;
  tGroup.add(tipR);

  return tGroup;
}

/**
 * Shared exposed central Enemy Core builder for all enemy capital variants.
 */
function buildEnemyCoreAssembly(mat, dim) {
  const coreObj = new THREE.Group();
  coreObj.name = 'enemyCore';
  coreObj.position.set(...dim.coreLocalOffset);
  coreObj.userData = {
    targetType: 'enemy_core',
    hp: dim.coreMaxHp,
    maxHp: dim.coreMaxHp,
    radius: dim.coreRadius,
  };

  const crystal = new THREE.Mesh(
    new THREE.IcosahedronGeometry(dim.coreRadius * 0.94, 0),
    mat.coreEnemy
  );
  crystal.scale.set(0.95, 1.4, 0.95);
  coreObj.add(crystal);

  const cageA = new THREE.Mesh(
    new THREE.TorusGeometry(dim.coreRadius * 1.42, 0.42, 8, 28),
    mat.syndicateMagenta
  );
  cageA.rotation.x = Math.PI * 0.34;
  coreObj.add(cageA);

  const cageB = new THREE.Mesh(
    new THREE.TorusGeometry(dim.coreRadius * 1.18, 0.24, 6, 24),
    mat.syndicateCrimson
  );
  cageB.rotation.y = Math.PI * 0.45;
  coreObj.add(cageB);

  const ringTop = new THREE.Mesh(
    new THREE.TorusGeometry(dim.coreRadius * 2.05, 0.46, 6, 24),
    mat.syndicateMagenta
  );
  ringTop.rotation.x = Math.PI / 2;
  ringTop.position.set(0, 14.5, 0);
  coreObj.add(ringTop);

  const ringBot = ringTop.clone();
  ringBot.position.set(0, -8.5, 0);
  coreObj.add(ringBot);

  return coreObj;
}

/**
 * Shared destructible Shield Generator pylon builder.
 */
function buildShieldGenerator(geoPool, mat, genDef, dim, accentMat = null) {
  if (!geoPool.has('genBase')) geoPool.set('genBase', new THREE.CylinderGeometry(3.4, 4.4, 2.2, 6));
  if (!geoPool.has('genPylon')) geoPool.set('genPylon', new THREE.CylinderGeometry(1.9, 3.1, 7.6, 6));
  if (!geoPool.has('genOrb')) geoPool.set('genOrb', new THREE.OctahedronGeometry(dim.shieldGenRadius * 0.78, 0));
  if (!geoPool.has('genRing')) geoPool.set('genRing', new THREE.TorusGeometry(dim.shieldGenRadius * 1.18, 0.36, 6, 18));
  if (!geoPool.has('genFin')) geoPool.set('genFin', new THREE.BoxGeometry(0.65, 5.2, 1.8));

  const glow = accentMat || mat.syndicateMagenta;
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

  const base = new THREE.Mesh(geoPool.get('genBase'), mat.metalDark);
  base.position.y = -4.6;
  genGroup.add(base);

  const pylon = new THREE.Mesh(geoPool.get('genPylon'), mat.syndicateSlate);
  pylon.position.y = -1.6;
  genGroup.add(pylon);

  for (let i = 0; i < 3; i++) {
    const a = (Math.PI * 2 * i) / 3;
    const fin = new THREE.Mesh(geoPool.get('genFin'), mat.syndicateArmor);
    fin.position.set(Math.cos(a) * 2.5, 0.2, Math.sin(a) * 2.5);
    fin.rotation.y = -a;
    genGroup.add(fin);
  }

  const orb = new THREE.Mesh(geoPool.get('genOrb'), glow);
  orb.position.y = 3.0;
  orb.name = `${genDef.id}_orb`;
  genGroup.add(orb);

  const ring = new THREE.Mesh(geoPool.get('genRing'), mat.syndicateCrimson);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 3.0;
  genGroup.add(ring);

  return genGroup;
}

// ===========================================================================
// 1. FRIENDLY CARRIER — VANGUARD AEGIS-CLASS CARRIER (~196m x 128m x 56m)
// ===========================================================================

/**
 * Builds the massive, heroic Vanguard Aegis-Class Carrier while keeping the
 * exact walkable internal hangar matching WORLD (X: -19..+19, Z: -22..+22,
 * Y: 0..9.5) and wide open +Z launch gate corridor!
 */
export function createFriendlyCarrier(materials = null) {
  const mat = materials || createMaterialsLib(THREE);
  const h = WORLD.hangar;
  const W = h.width;   // 38
  const L = h.length;  // 44
  const H = h.height;  // 9.5
  const gateW = h.launchGateWidth;  // 26
  const gateH = h.launchGateHeight; // 7.5

  const group = new THREE.Group();
  group.name = 'hangarRoot';
  group.userData = {
    shipClass: 'vanguard_aegis_carrier',
    length: 196,
    width: 128,
    height: 56,
  };

  const geoPool = new Map();
  const colliders = [];
  const solidBoxes = [];
  const solidSpheres = [];
  const grappleAnchors = [];
  const pads = [];
  const thrusterMeshes = [];
  const beaconMeshes = [];

  const pushSolid = (id, center, size, kind = 'solid', opts = null) => {
    const col = makeBoxCollider(id, center, size, kind, opts);
    solidBoxes.push(col);
    colliders.push(col);
    return col;
  };

  // ---------------------------------------------------------------------------
  // A. EXACT INTERNAL WALKABLE HANGAR (38 x 44 x 9.5 m)
  // ---------------------------------------------------------------------------
  const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(W + 2, 1.0, L + 2), mat.hangarFloor);
  floorMesh.position.set(0, -0.5, 0);
  floorMesh.receiveShadow = true;
  floorMesh.name = 'hangarFloor';
  group.add(floorMesh);
  pushSolid('hangar_floor', [0, -0.5, 0], [W + 2, 1.0, L + 2], 'solid', { tag: 'floor' });

  // Center runway strips leading from Armory (-18.5) to Launch Gate (+22)
  const runwayStripGeo = new THREE.PlaneGeometry(0.34, 35);
  runwayStripGeo.rotateX(-Math.PI / 2);
  const stripL = new THREE.Mesh(runwayStripGeo, mat.runwayStripe);
  stripL.position.set(-2.6, 0.02, 4.0);
  group.add(stripL);
  const stripR = stripL.clone();
  stripR.position.x = 2.6;
  group.add(stripR);

  // Glowing floor launch chevrons pointing toward +Z gate
  const chevShape = new THREE.Shape();
  chevShape.moveTo(-2.1, -0.6);
  chevShape.lineTo(0, 0.78);
  chevShape.lineTo(2.1, -0.6);
  chevShape.lineTo(1.55, -0.92);
  chevShape.lineTo(0, 0.16);
  chevShape.lineTo(-1.55, -0.92);
  chevShape.closePath();
  const chevGeo = new THREE.ShapeGeometry(chevShape);
  chevGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const isLead = i >= 4;
    const chev = new THREE.Mesh(chevGeo, isLead ? mat.vanguardAmber : mat.vanguardCyan);
    chev.position.set(0, 0.026, -6 + i * 5.2);
    chev.userData = { beaconPhase: i * 0.55, role: 'runway_chevron' };
    group.add(chev);
    beaconMeshes.push(chev);
  }

  // 4 Recessed Launch Pads (exact WORLD.launchPads)
  const botColorMap = new Map(SQUAD_BOTS.map((b) => [b.id, b.color]));
  const padBaseGeo = new THREE.CylinderGeometry(4.15, 4.45, 0.16, 12);
  const padRingGeo = new THREE.TorusGeometry(3.85, 0.13, 6, 20);
  padRingGeo.rotateX(Math.PI / 2);
  const padInnerGeo = new THREE.TorusGeometry(2.6, 0.06, 6, 16);
  padInnerGeo.rotateX(Math.PI / 2);
  const padBeaconGeo = new THREE.BoxGeometry(0.28, 0.24, 0.28);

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

    for (let c = 0; c < 4; c++) {
      const a = (Math.PI / 2) * c + Math.PI / 4;
      const b = new THREE.Mesh(padBeaconGeo, padGlow);
      b.position.set(Math.cos(a) * 4.05, 0.14, Math.sin(a) * 4.05);
      padGroup.add(b);
    }

    group.add(padGroup);
    pads.push({ ...padDef, object: padGroup });
  }

  // Hangar Side Walls & Ceiling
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

  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(W + 2, 1.2, L + 2), mat.vanguardSlateDeep);
  ceiling.position.set(0, H + 0.6, 0);
  group.add(ceiling);
  pushSolid('hangar_ceiling', [0, H + 0.6, 0], [W + 2, 1.2, L + 2], 'solid', { tag: 'ceiling' });

  // Structural arch ribs & overhead lighting (batched via InstancedMesh!)
  const pillarTransforms = [];
  const beamTransforms = [];
  const lightTransforms = [];
  for (const rz of [-18, -9, 0, 9, 18]) {
    pillarTransforms.push({ pos: [-W * 0.5 + 0.5, H * 0.5, rz] });
    pillarTransforms.push({ pos: [W * 0.5 - 0.5, H * 0.5, rz] });
    beamTransforms.push({ pos: [0, H - 0.45, rz] });
    lightTransforms.push({ pos: [0, H - 0.96, rz] });
  }
  addInstancedBatch(group, new THREE.BoxGeometry(1.4, H, 1.6), mat.vanguardSlate, pillarTransforms, 'hangarPillars');
  addInstancedBatch(group, new THREE.BoxGeometry(W, 0.9, 1.6), mat.vanguardSlate, beamTransforms, 'hangarBeams');
  addInstancedBatch(group, new THREE.BoxGeometry(12, 0.18, 0.36), mat.vanguardCyan, lightTransforms, 'hangarLights');

  // Overhead Hangar Gantry Cranes (2 industrial bridge cranes along Z: -2 and +14)
  const gantryBridgeGeo = new THREE.BoxGeometry(W - 3.6, 0.55, 1.15);
  const gantryRailGeo = new THREE.BoxGeometry(0.45, 0.42, L - 4);
  const gantryTrolleyGeo = new THREE.BoxGeometry(2.2, 0.72, 1.65);
  const gantryRailL = new THREE.Mesh(gantryRailGeo, mat.hazardTrim);
  gantryRailL.position.set(-W * 0.5 + 1.4, H - 1.2, 0);
  group.add(gantryRailL);
  const gantryRailR = gantryRailL.clone();
  gantryRailR.position.x = W * 0.5 - 1.4;
  group.add(gantryRailR);

  for (const [idx, gz] of [[0, -1.5], [1, 13.5]]) {
    const bridge = new THREE.Mesh(gantryBridgeGeo, mat.hazardTrim);
    bridge.position.set(0, H - 1.1, gz);
    group.add(bridge);
    const trolley = new THREE.Mesh(gantryTrolleyGeo, mat.vanguardSlate);
    trolley.position.set(idx === 0 ? -7.5 : 8.2, H - 1.48, gz);
    group.add(trolley);
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.25, 0.42), mat.vanguardAmber);
    beacon.position.set(trolley.position.x, H - 1.9, gz);
    beacon.userData = { beaconPhase: idx * 1.4, role: 'gantry_beacon' };
    group.add(beacon);
    beaconMeshes.push(beacon);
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

  // Open +Z Launch Gate Bulkhead Frame (wide open flight corridor!)
  const sideGateW = (W - gateW) * 0.5;
  const gateJambGeo = new THREE.BoxGeometry(sideGateW + 1.2, H + 1.0, 2.8);
  const jambL = new THREE.Mesh(gateJambGeo, mat.vanguardCeramicDark);
  jambL.position.set(-(gateW * 0.5 + sideGateW * 0.5 + 0.3), H * 0.5, h.launchGateZ);
  jambL.castShadow = true;
  group.add(jambL);
  pushSolid('gate_jamb_l', [jambL.position.x, H * 0.5, h.launchGateZ], [sideGateW + 1.2, H + 1.0, 2.8], 'solid', { tag: 'gate' });

  const jambR = jambL.clone();
  jambR.position.x = -jambL.position.x;
  group.add(jambR);
  pushSolid('gate_jamb_r', [jambR.position.x, H * 0.5, h.launchGateZ], [sideGateW + 1.2, H + 1.0, 2.8], 'solid', { tag: 'gate' });

  const lintelH = H - gateH;
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(gateW + 1.6, lintelH + 0.8, 3.0), mat.vanguardCeramicDark);
  lintel.position.set(0, gateH + lintelH * 0.5 + 0.2, h.launchGateZ);
  group.add(lintel);
  pushSolid('gate_lintel', [0, lintel.position.y, h.launchGateZ], [gateW + 1.6, lintelH + 0.8, 3.0], 'solid', { tag: 'gate' });

  // Glowing Launch Gate interior frame & hazard eyebrow
  const gateGlowTop = new THREE.Mesh(new THREE.BoxGeometry(gateW, 0.3, 0.42), mat.vanguardCyan);
  gateGlowTop.position.set(0, gateH + 0.14, h.launchGateZ - 1.45);
  group.add(gateGlowTop);
  const gateHazardTop = new THREE.Mesh(new THREE.BoxGeometry(gateW, 0.5, 0.25), mat.hazardTrim);
  gateHazardTop.position.set(0, gateH + 0.58, h.launchGateZ + 1.48);
  group.add(gateHazardTop);
  const gateGlowL = new THREE.Mesh(new THREE.BoxGeometry(0.3, gateH, 0.42), mat.vanguardAmber);
  gateGlowL.position.set(-gateW * 0.5 + 0.14, gateH * 0.5, h.launchGateZ - 1.45);
  group.add(gateGlowL);
  const gateGlowR = gateGlowL.clone();
  gateGlowR.position.x = gateW * 0.5 - 0.14;
  group.add(gateGlowR);

  // Flashing amber/cyan gate guide beacons along launch threshold
  const gateBeaconGeo = new THREE.BoxGeometry(0.45, 0.72, 0.45);
  for (let i = 0; i < 4; i++) {
    const m = i % 2 === 0 ? mat.vanguardAmber : mat.vanguardCyan;
    const bL = new THREE.Mesh(gateBeaconGeo, m);
    bL.position.set(-gateW * 0.5 - 0.32, 1.3 + i * 1.85, h.launchGateZ + 1.5);
    bL.userData = { beaconPhase: i * 0.45, role: 'gate_beacon' };
    group.add(bL);
    beaconMeshes.push(bL);

    const bR = new THREE.Mesh(gateBeaconGeo, m);
    bR.position.set(gateW * 0.5 + 0.32, 1.3 + i * 1.85, h.launchGateZ + 1.5);
    bR.userData = { beaconPhase: i * 0.45, role: 'gate_beacon' };
    group.add(bR);
    beaconMeshes.push(bR);
  }

  // Aft Bulkhead & Armored Core Viewport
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

  const aftTop = new THREE.Mesh(new THREE.BoxGeometry(16, 2.4, 2.2), mat.vanguardCeramicDark);
  aftTop.position.set(0, H - 1.2, aftZ);
  group.add(aftTop);
  pushSolid('aft_wall_top', [0, H - 1.2, aftZ], [16, 2.4, 2.2], 'solid', { tag: 'wall' });

  pushSolid('aft_viewport_glass', [0, (H - 2.4) * 0.5, aftZ], [14, H - 2.4, 0.8], 'glass', {
    tag: 'glass',
    isWall: true,
    blocksSight: false,
    blocksBullets: true,
    blocksMovement: true,
  });

  const viewFrameGeo = new THREE.BoxGeometry(14.4, 0.25, 0.4);
  const vfT = new THREE.Mesh(viewFrameGeo, mat.vanguardCyan);
  vfT.position.set(0, H - 2.4, aftZ + 1.0);
  group.add(vfT);
  const vfB = vfT.clone();
  vfB.position.y = 0.8;
  group.add(vfB);

  // Armory Kiosk (WORLD.armory.pos = [0, 0, -18.5])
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

  const kPostGeo = new THREE.BoxGeometry(0.45, aH, 0.55);
  const kpL = new THREE.Mesh(kPostGeo, mat.vanguardSlate);
  kpL.position.set(-aW * 0.46, aH * 0.5, -0.35);
  armoryGroup.add(kpL);
  const kpR = kpL.clone();
  kpR.position.x = aW * 0.46;
  armoryGroup.add(kpR);

  const kTrim = new THREE.Mesh(new THREE.BoxGeometry(aW - 0.8, 0.18, 0.16), mat.armoryGreen);
  kTrim.position.set(0, 1.06, aD * 0.36);
  armoryGroup.add(kTrim);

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

  // Tactical Cover Crates (WORLD.hangarCovers)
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
    crateGroup.add(cap);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(sx * 0.76, 0.10, sz * 1.08), mat.vanguardCyan);
    stripe.position.y = sy * 0.62;
    crateGroup.add(stripe);

    group.add(crateGroup);
    pushSolid(`cover_${idx}`, [cx, cy, cz], [sx, sy, sz], 'solid', { tag: 'cover' });
  });

  // ---------------------------------------------------------------------------
  // B. FRIENDLY CORE CHAMBER & HYPERDRIVE RING (exact WORLD positions)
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

  const coreBayFloor = new THREE.Mesh(new THREE.BoxGeometry(26, 0.9, 28), mat.vanguardSlateDeep);
  coreBayFloor.position.set(0, -0.45, -34);
  group.add(coreBayFloor);
  pushSolid('core_bay_floor', [0, -0.45, -34], [26, 0.9, 28], 'solid', { tag: 'floor' });
  group.add(friendlyCoreObj);

  // Rotating Hyperdrive Ring Assembly (WORLD.hyperdriveRingPos = [0, 4.0, -44])
  const hyperdriveRingObj = new THREE.Group();
  hyperdriveRingObj.name = 'hyperdriveRing';
  hyperdriveRingObj.position.set(...WORLD.hyperdriveRingPos);

  const hdR = WORLD.hyperdriveRingRadius; // 6.5
  hyperdriveRingObj.add(new THREE.Mesh(new THREE.TorusGeometry(hdR, 0.78, 10, 32), mat.vanguardCeramicDark));
  const innerGlowRing = new THREE.Mesh(new THREE.TorusGeometry(hdR - 0.85, 0.28, 8, 32), mat.hyperdriveGlow);
  innerGlowRing.name = 'hyperdriveGlowRing';
  hyperdriveRingObj.add(innerGlowRing);

  const finGeo = new THREE.BoxGeometry(1.15, 2.6, 1.65);
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * 2 * i) / 6;
    const fin = new THREE.Mesh(finGeo, mat.vanguardSlate);
    fin.position.set(Math.cos(a) * (hdR + 0.35), Math.sin(a) * (hdR + 0.35), 0);
    fin.rotation.z = a + Math.PI / 2;
    hyperdriveRingObj.add(fin);
  }
  const vortex = new THREE.Mesh(new THREE.RingGeometry(1.8, hdR - 1.0, 24), mat.holoWireCyan);
  vortex.name = 'hyperdriveVortex';
  hyperdriveRingObj.add(vortex);
  group.add(hyperdriveRingObj);

  // ---------------------------------------------------------------------------
  // C. GRAND EXTERIOR CAPITAL HULL (~196m L x 128m W x 56m H!)
  //    Inspired by UNSC Frigate + Star Wars Venator + Idris Carrier
  // ---------------------------------------------------------------------------
  const extGroup = new THREE.Group();
  extGroup.name = 'carrierExterior';
  group.add(extGroup);

  // 1) Lower Armored Keel Spine (sits cleanly BELOW Y = -1.2 so hangar & gate stay wide open!)
  const keelPts = [
    [-20, -68], [20, -68], [27, -28], [24, 18], [15, 58], [0, 74], [-15, 58], [-24, 18], [-27, -28],
  ];
  const keelGeo = createPlanformHull(keelPts, 6.2, { bevelThickness: 1.4, bevelSize: 1.6 });
  const keel = new THREE.Mesh(keelGeo, mat.shipArmorDark);
  keel.position.set(0, -5.2, 0);
  extGroup.add(keel);
  pushSolid('carrier_keel', [0, -5.2, 0], [44, 6.8, 128], 'solid', { tag: 'hull' });

  // Lower ventral fin & sensor radome spine
  const ventralFinGeo = createBeveledSlab([
    [-3.2, -10], [3.2, -10], [6.5, 0], [-6.5, 0],
  ], 76, { bevelThickness: 0.9, bevelSize: 0.7 });
  const ventralFin = new THREE.Mesh(ventralFinGeo, mat.vanguardSlateDeep);
  ventralFin.position.set(0, -8.8, -14);
  extGroup.add(ventralFin);

  const keelGlowStrip = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.7, 94), mat.vanguardCyan);
  keelGlowStrip.position.set(0, -10.8, -6);
  extGroup.add(keelGlowStrip);

  // 2) Twin Soaring Forward Bow Prows (Z: +16..+94, flanking |X| >= 20 so launch gate stays open!)
  const bowRightPts = [
    [19.5, 16], [38.0, 14], [43.0, 34], [32.0, 72], [23.5, 92], [18.5, 86], [20.5, 52],
  ];
  const bowGeoR = createPlanformHull(bowRightPts, 8.2, { bevelThickness: 1.2, bevelSize: 1.2 });
  const bowGeoL = createPlanformHull(mirrorPointsX(bowRightPts), 8.2, { bevelThickness: 1.2, bevelSize: 1.2 });

  const bowR = new THREE.Mesh(bowGeoR, mat.vanguardCeramic);
  bowR.position.set(0, 4.6, 0);
  bowR.castShadow = true;
  extGroup.add(bowR);
  pushSolid('carrier_bow_r', [28, 4.6, 52], [18, 9.5, 68], 'solid', { tag: 'hull' });

  const bowL = new THREE.Mesh(bowGeoL, mat.vanguardCeramic);
  bowL.position.set(0, 4.6, 0);
  bowL.castShadow = true;
  extGroup.add(bowL);
  pushSolid('carrier_bow_l', [-28, 4.6, 52], [18, 9.5, 68], 'solid', { tag: 'hull' });

  // Upper beveled bow armor cheeks (gives signature layered Venator/UNSC prow!)
  const bowCheekRightPts = [
    [22.5, 22], [35.0, 20], [37.5, 42], [28.0, 76], [21.5, 82], [22.0, 50],
  ];
  const bowCheekR = new THREE.Mesh(
    createPlanformHull(bowCheekRightPts, 3.4, { bevelThickness: 0.7, bevelSize: 0.8 }),
    mat.vanguardSlate
  );
  bowCheekR.position.set(0, 10.6, 0);
  extGroup.add(bowCheekR);

  const bowCheekL = new THREE.Mesh(
    createPlanformHull(mirrorPointsX(bowCheekRightPts), 3.4, { bevelThickness: 0.7, bevelSize: 0.8 }),
    mat.vanguardSlate
  );
  bowCheekL.position.set(0, 10.6, 0);
  extGroup.add(bowCheekL);

  // Recessed glowing cyan bow trench strips + flashing amber launch-canyon beacons!
  const trenchBowGeo = new THREE.BoxGeometry(0.95, 1.35, 58);
  const trenchBowR = new THREE.Mesh(trenchBowGeo, mat.vanguardCyan);
  trenchBowR.position.set(19.2, 5.0, 54);
  extGroup.add(trenchBowR);
  const trenchBowL = trenchBowR.clone();
  trenchBowL.position.x = -19.2;
  extGroup.add(trenchBowL);

  const outerTrenchR = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.9, 44), mat.vanguardCyan);
  outerTrenchR.position.set(36.8, 5.2, 46);
  outerTrenchR.rotation.y = -0.26;
  extGroup.add(outerTrenchR);
  const outerTrenchL = outerTrenchR.clone();
  outerTrenchL.position.x = -36.8;
  outerTrenchL.rotation.y = 0.26;
  extGroup.add(outerTrenchL);

  // Flashing canyon runway beacons guiding pilots out of +Z gate
  const canyonBeaconGeo = new THREE.BoxGeometry(0.6, 1.6, 1.2);
  for (let i = 0; i < 6; i++) {
    const bz = 29 + i * 10.5;
    const bx = 18.8 + i * 0.28;
    const m = i % 2 === 0 ? mat.vanguardAmber : mat.vanguardCyan;
    const bL = new THREE.Mesh(canyonBeaconGeo, m);
    bL.position.set(-bx, 2.2, bz);
    bL.userData = { beaconPhase: i * 0.5, role: 'canyon_beacon' };
    extGroup.add(bL);
    beaconMeshes.push(bL);

    const bR = new THREE.Mesh(canyonBeaconGeo, m);
    bR.position.set(bx, 2.2, bz);
    bR.userData = { beaconPhase: i * 0.5, role: 'canyon_beacon' };
    extGroup.add(bR);
    beaconMeshes.push(bR);
  }

  // Forward armored bow antenna booms
  const boomGeo = new THREE.CylinderGeometry(0.28, 0.55, 16, 6);
  boomGeo.rotateX(Math.PI / 2);
  const boomL = new THREE.Mesh(boomGeo, mat.titanium);
  boomL.position.set(-24, 9.2, 92);
  extGroup.add(boomL);
  const boomR = boomL.clone();
  boomR.position.x = 24;
  extGroup.add(boomR);

  // 3) Layered Dorsal Armor Deck Carapace (above hangar roof Y >= 11.2!)
  const dorsalPts = [
    [-26, -68], [26, -68], [34, -22], [32, 18], [22, 26], [-22, 26], [-32, 18], [-34, -22],
  ];
  const dorsalDeck = new THREE.Mesh(
    createPlanformHull(dorsalPts, 3.8, { bevelThickness: 1.0, bevelSize: 1.1 }),
    mat.vanguardCeramic
  );
  dorsalDeck.position.set(0, 12.6, 0);
  dorsalDeck.castShadow = true;
  extGroup.add(dorsalDeck);
  pushSolid('carrier_dorsal_deck', [0, 12.6, -18], [60, 4.4, 88], 'solid', { tag: 'hull' });

  // Secondary stepped spine deck
  const spinePts = [
    [-16, -60], [16, -60], [19, 10], [13, 22], [-13, 22], [-19, 10],
  ];
  const spineDeck = new THREE.Mesh(
    createPlanformHull(spinePts, 3.2, { bevelThickness: 0.8, bevelSize: 0.9 }),
    mat.vanguardCeramicDark
  );
  spineDeck.position.set(0, 16.0, 0);
  extGroup.add(spineDeck);

  // Instanced dorsal armor ribs (lean 1 draw call!)
  const ribTransforms = [];
  for (let rz = -52; rz <= 12; rz += 9) {
    ribTransforms.push({ pos: [0, 17.9, rz], scale: [1, 1, 1] });
  }
  addInstancedBatch(extGroup, new THREE.BoxGeometry(28, 0.95, 2.2), mat.shipArmorDark, ribTransforms, 'carrierDorsalRibs');

  // 4) Twin Massive Swept Armored Wing-Sponsons (Total wingspan 128m!)
  const wingRightPts = [
    [20, -56], [42, -58], [63, -24], [61, 2], [38, 24], [20, 26],
  ];
  const wingR = new THREE.Mesh(
    createPlanformHull(wingRightPts, 6.4, { bevelThickness: 1.3, bevelSize: 1.2 }),
    mat.vanguardCeramicDark
  );
  wingR.position.set(0, 4.5, 0);
  wingR.rotation.z = -0.04;
  wingR.castShadow = true;
  extGroup.add(wingR);
  pushSolid('carrier_wing_r', [42, 4.5, -18], [40, 7.2, 66], 'solid', { tag: 'hull' });

  const wingL = new THREE.Mesh(
    createPlanformHull(mirrorPointsX(wingRightPts), 6.4, { bevelThickness: 1.3, bevelSize: 1.2 }),
    mat.vanguardCeramicDark
  );
  wingL.position.set(0, 4.5, 0);
  wingL.rotation.z = 0.04;
  wingL.castShadow = true;
  extGroup.add(wingL);
  pushSolid('carrier_wing_l', [-42, 4.5, -18], [40, 7.2, 66], 'solid', { tag: 'hull' });

  // Upper wing armor cowlings & glowing cyan leading-edge strips
  const wingCapRightPts = [
    [28, -46], [46, -42], [54, -18], [46, 4], [28, 12],
  ];
  const wingCapR = new THREE.Mesh(
    createPlanformHull(wingCapRightPts, 2.8, { bevelThickness: 0.7, bevelSize: 0.7 }),
    mat.vanguardSlate
  );
  wingCapR.position.set(0, 9.0, 0);
  extGroup.add(wingCapR);

  const wingCapL = new THREE.Mesh(
    createPlanformHull(mirrorPointsX(wingCapRightPts), 2.8, { bevelThickness: 0.7, bevelSize: 0.7 }),
    mat.vanguardSlate
  );
  wingCapL.position.set(0, 9.0, 0);
  extGroup.add(wingCapL);

  // Wingtip sensor pods + nav beacons (amber port / cyan starboard)
  const podGeo = new THREE.CylinderGeometry(1.8, 2.3, 24, 8);
  podGeo.rotateX(Math.PI / 2);
  const wingPodL = new THREE.Mesh(podGeo, mat.vanguardSlateDeep);
  wingPodL.position.set(-62.5, 4.4, -13);
  extGroup.add(wingPodL);
  const wingPodR = wingPodL.clone();
  wingPodR.position.x = 62.5;
  extGroup.add(wingPodR);

  const navGeo = new THREE.SphereGeometry(0.95, 8, 8);
  const navL = new THREE.Mesh(navGeo, mat.vanguardAmber);
  navL.position.set(-62.5, 4.8, 0.2);
  navL.userData = { beaconPhase: 0.0, role: 'nav_beacon' };
  extGroup.add(navL);
  beaconMeshes.push(navL);
  const navR = new THREE.Mesh(navGeo, mat.vanguardCyan);
  navR.position.set(62.5, 4.8, 0.2);
  navR.userData = { beaconPhase: 1.57, role: 'nav_beacon' };
  extGroup.add(navR);
  beaconMeshes.push(navR);

  // 5) Heroic Dorsal Command Bridge Tower (Venator / Idris inspired!)
  const bridgeGroup = new THREE.Group();
  bridgeGroup.name = 'commandBridge';
  bridgeGroup.position.set(0, 17.5, -24);
  extGroup.add(bridgeGroup);

  // Sloped armored neck pedestal
  const neckGeo = createPlanformHull([
    [-9.5, -18], [9.5, -18], [7.8, 12], [-7.8, 12],
  ], 10.5, { bevelThickness: 1.0, bevelSize: 0.9 });
  const neck = new THREE.Mesh(neckGeo, mat.vanguardSlate);
  neck.position.set(0, 5.2, 0);
  neck.castShadow = true;
  bridgeGroup.add(neck);
  pushSolid('carrier_bridge_neck', [0, 22.7, -24], [18, 11, 28], 'solid', { tag: 'hull' });

  // Wide cantilevered command citadel head
  const headGeo = createPlanformHull([
    [-15, -11], [15, -11], [17, 4], [11, 11], [-11, 11], [-17, 4],
  ], 5.8, { bevelThickness: 0.9, bevelSize: 0.8 });
  const head = new THREE.Mesh(headGeo, mat.vanguardCeramic);
  head.position.set(0, 12.6, 2);
  head.castShadow = true;
  bridgeGroup.add(head);
  pushSolid('carrier_bridge_head', [0, 30.1, -22], [32, 6.2, 21], 'solid', { tag: 'hull' });

  // Glowing wrap-around bridge observation windows (instanced!)
  const winTransforms = [];
  for (let i = -5; i <= 5; i++) {
    winTransforms.push({ pos: [i * 2.1, 12.8, 13.6], scale: [1.5, 1.3, 0.6] });
  }
  addInstancedBatch(bridgeGroup, new THREE.BoxGeometry(1, 1, 1), mat.visorGlow, winTransforms, 'bridgeWindows');

  // Swept bridge stabilizer wings + masthead comms spire + rotating radar dish
  const bWingGeo = createPlanformHull([
    [13, -6], [28, -11], [27, -4], [13, 3],
  ], 1.4, { bevelThickness: 0.35, bevelSize: 0.35 });
  const bWingR = new THREE.Mesh(bWingGeo, mat.vanguardCeramicDark);
  bWingR.position.set(0, 13.5, 0);
  bridgeGroup.add(bWingR);
  const bWingL = new THREE.Mesh(createPlanformHull(mirrorPointsX([
    [13, -6], [28, -11], [27, -4], [13, 3],
  ]), 1.4, { bevelThickness: 0.35, bevelSize: 0.35 }), mat.vanguardCeramicDark);
  bWingL.position.set(0, 13.5, 0);
  bridgeGroup.add(bWingL);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.1, 11.5, 6), mat.titanium);
  mast.position.set(0, 20.5, -2.5);
  bridgeGroup.add(mast);

  const radarDish = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 1.2, 1.6, 10), mat.vanguardCeramicDark);
  radarDish.position.set(0, 18.0, 4.2);
  radarDish.rotation.x = 0.55;
  radarDish.name = 'bridgeRadarDish';
  bridgeGroup.add(radarDish);

  const topBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 8), mat.vanguardCyan);
  topBeacon.position.set(0, 26.6, -2.5);
  topBeacon.userData = { beaconPhase: 0.8, role: 'mast_beacon' };
  bridgeGroup.add(topBeacon);
  beaconMeshes.push(topBeacon);

  // Twin rear antenna spires
  const antGeo = new THREE.CylinderGeometry(0.16, 0.36, 9.0, 5);
  const antL = new THREE.Mesh(antGeo, mat.metalTrim);
  antL.position.set(-10, 19.6, -5);
  bridgeGroup.add(antL);
  const antR = antL.clone();
  antR.position.x = 10;
  bridgeGroup.add(antR);

  // 6) Aft Engineering Arch Frame framing the Hyperdrive Ring (Z: -38..-68)
  const archPillarGeo = new THREE.BoxGeometry(5.5, 22, 14);
  const archL = new THREE.Mesh(archPillarGeo, mat.vanguardSlate);
  archL.position.set(-16.5, 2.5, -52);
  extGroup.add(archL);
  pushSolid('carrier_aft_arch_l', [-16.5, 2.5, -52], [5.5, 22, 14], 'solid', { tag: 'hull' });
  const archR = archL.clone();
  archR.position.x = 16.5;
  extGroup.add(archR);
  pushSolid('carrier_aft_arch_r', [16.5, 2.5, -52], [5.5, 22, 14], 'solid', { tag: 'hull' });

  // 7) 6 Clustered Aft Engine Nacelles (massive heroic stern profile at Z = -68..-98!)
  const engineLayout = [
    { name: 'eng_outer_l', pos: [-34, 4.8, -68], radius: 5.8, length: 24, plume: 28 },
    { name: 'eng_outer_r', pos: [34, 4.8, -68], radius: 5.8, length: 24, plume: 28 },
    { name: 'eng_upper_l', pos: [-20, 10.6, -74], radius: 4.4, length: 20, plume: 22 },
    { name: 'eng_upper_r', pos: [20, 10.6, -74], radius: 4.4, length: 20, plume: 22 },
    { name: 'eng_lower_l', pos: [-16, -2.2, -74], radius: 4.2, length: 18, plume: 20 },
    { name: 'eng_lower_r', pos: [16, -2.2, -74], radius: 4.2, length: 18, plume: 20 },
  ];

  // Structural stern nacelle pods connecting wings to engine cluster
  const podPylonGeo = new THREE.BoxGeometry(11, 8.5, 26);
  const podPylonL = new THREE.Mesh(podPylonGeo, mat.vanguardSlateDeep);
  podPylonL.position.set(-28, 4.6, -54);
  extGroup.add(podPylonL);
  const podPylonR = podPylonL.clone();
  podPylonR.position.x = 28;
  extGroup.add(podPylonR);

  for (const cfg of engineLayout) {
    const built = buildEngineUnit(geoPool, mat, {
      radius: cfg.radius,
      length: cfg.length,
      exhaustDirZ: -1, // Exhaust blasts aft toward -Z!
      cowlMat: mat.vanguardSlateDeep,
      nozzleMat: mat.nozzleHeat,
      glowMat: mat.hyperdriveGlow,
      plumeMat: mat.thrusterCyan,
      plumeLength: cfg.plume,
      name: cfg.name,
    });
    built.unit.position.set(...cfg.pos);
    extGroup.add(built.unit);
    thrusterMeshes.push(...built.thrusterMeshes);
    pushSolid(cfg.name, cfg.pos, [cfg.radius * 2.0, cfg.radius * 2.0, cfg.length], 'solid', { tag: 'hull' });
  }

  // Broadside trench glow strips along wing flanks
  const flankGlowGeo = new THREE.BoxGeometry(0.85, 1.15, 42);
  const fgL = new THREE.Mesh(flankGlowGeo, mat.vanguardCyan);
  fgL.position.set(-48, 4.5, -24);
  fgL.rotation.y = 0.44;
  extGroup.add(fgL);
  const fgR = fgL.clone();
  fgR.position.x = 48;
  fgR.rotation.y = -0.44;
  extGroup.add(fgR);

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
    thrusterMeshes,
    beaconMeshes,
  };
}

// ===========================================================================
// 2. ENEMY MOTHERSHIP VARIANTS (188–226m GRAND SYNDICATE CAPITAL SHIPS!)
//    Local orientation: prow/boarding bay faces -Z (toward Friendly Carrier),
//    stern/engines blast toward +Z (matches existing ai-and-waves.js contract!).
// ===========================================================================

function finalizeEnemyReturn(variantId, group, hullParts, solidSpheres, coreObj, shieldGenerators, shieldBubbleAnchor, turrets, thrusterMeshes, beaconMeshes) {
  const meta = ENEMY_VARIANT_META[variantId] || ENEMY_VARIANT_META.dread_carrier;
  const grappleAnchors = shieldGenerators.map((g) => ({
    id: `ship_grapple_${g.id}`,
    pos: [g.pos[0], g.pos[1] + 3.0, g.pos[2]],
    radius: DIMENSIONS.enemyMothership.shieldGenRadius,
  }));

  return {
    variantId,
    variantName: meta.name,
    group,
    hullParts,
    solidSpheres,
    coreObj,
    shieldGenerators,
    shieldBubbleAnchor,
    turrets,
    grappleAnchors,
    thrusterMeshes,
    beaconMeshes,
    anchorPos: [...WORLD.enemyMothershipAnchor],
    facingYaw: WORLD.enemyMothershipFacingYaw,
  };
}

/**
 * Helper: shared hollow Core Chamber enclosure shell so boarding paths from
 * the front docking bay (-Z) and side hangars (±X) work reliably on all variants.
 */
function buildHollowCoreChamberShell(group, mat, pushHull, {
  width = 36,
  deckY = 13.5,
  keelY = -7.0,
  sideOpenStartZ = -3,
  sideOpenEndZ = 15,
  deckColor = null,
}) {
  const upperMat = deckColor || mat.syndicateObsidian;
  const upper = new THREE.Mesh(new THREE.BoxGeometry(width, 4.0, 118), upperMat);
  upper.position.set(0, deckY, 8);
  upper.castShadow = true;
  upper.receiveShadow = true;
  group.add(upper);
  pushHull('core_deck_upper', [0, deckY, 8], [width, 4.0, 118]);

  const lower = new THREE.Mesh(new THREE.BoxGeometry(width, 3.2, 108), mat.syndicateObsidian);
  lower.position.set(0, keelY, 16);
  lower.receiveShadow = true;
  group.add(lower);
  pushHull('core_keel_lower', [0, keelY, 16], [width, 3.2, 108]);

  const aftSpine = new THREE.Mesh(new THREE.BoxGeometry(width, deckY - keelY, 54), mat.syndicateObsidian);
  aftSpine.position.set(0, (deckY + keelY) * 0.5, 42);
  group.add(aftSpine);
  pushHull('core_spine_aft', [0, (deckY + keelY) * 0.5, 42], [width, deckY - keelY, 54]);

  // Fore side walls leaving Z: sideOpenStartZ..sideOpenEndZ open for side boarding!
  const foreLen = Math.max(12, sideOpenStartZ - (-56));
  const foreCenterZ = -56 + foreLen * 0.5;
  const wallH = deckY - keelY - 1.2;
  const wallY = (deckY + keelY) * 0.5;
  const wallGeo = new THREE.BoxGeometry(3.2, wallH, foreLen);
  const wx = width * 0.5 - 1.6;

  const wL = new THREE.Mesh(wallGeo, mat.syndicateObsidian);
  wL.position.set(-wx, wallY, foreCenterZ);
  group.add(wL);
  pushHull('core_wall_fl', [-wx, wallY, foreCenterZ], [3.2, wallH, foreLen]);

  const wR = wL.clone();
  wR.position.x = wx;
  group.add(wR);
  pushHull('core_wall_fr', [wx, wallY, foreCenterZ], [3.2, wallH, foreLen]);

  // Illuminated boarding deck floor strips leading from front ramp (-Z) to Core
  const guideGeo = new THREE.BoxGeometry(1.1, 0.25, 48);
  const gL = new THREE.Mesh(guideGeo, mat.syndicateMagenta);
  gL.position.set(-6.5, keelY + 1.7, -30);
  group.add(gL);
  const gR = gL.clone();
  gR.position.x = 6.5;
  group.add(gR);

  // Side hangar tunnel framing bars
  const tunnelLen = sideOpenEndZ - sideOpenStartZ;
  const tunnelMidZ = (sideOpenStartZ + sideOpenEndZ) * 0.5;
  const barGeo = new THREE.BoxGeometry(1.8, 0.9, tunnelLen + 1);
  for (const sx of [-1, 1]) {
    const topBar = new THREE.Mesh(barGeo, mat.syndicateCrimson);
    topBar.position.set(sx * (wx + 22), 8.2, tunnelMidZ);
    group.add(topBar);
    const botBar = topBar.clone();
    botBar.position.y = -3.8;
    group.add(botBar);
  }
}

// ---------------------------------------------------------------------------
// VARIANT 1: SYNDICATE DREAD-CARRIER (208m L x 148m W x 58m H)
// ---------------------------------------------------------------------------
function buildDreadCarrier(mat) {
  const dim = DIMENSIONS.enemyMothership;
  const geoPool = new Map();
  const group = new THREE.Group();
  group.name = 'mothershipRoot';
  group.userData = { isEnemy: true, shipType: 'dread_carrier', variantName: ENEMY_VARIANT_META.dread_carrier.name, dimensions: dim };

  const hullParts = [];
  const solidSpheres = [];
  const thrusterMeshes = [];
  const beaconMeshes = [];
  const pushHull = (id, center, size, opts = null) => {
    hullParts.push(makeBoxCollider(id, center, size, 'enemy_hull', { tag: 'enemy_hull', ...(opts || {}) }));
  };

  buildHollowCoreChamberShell(group, mat, pushHull, {
    width: 36, deckY: 13.5, keelY: -7.0, sideOpenStartZ: -3, sideOpenEndZ: 15,
  });

  // Curved Twin Scythe Prow Mandibles (sweeping Z: -30..-112!)
  const scytheRightPts = [
    [16, -26], [38, -28], [50, -54], [44, -84], [27, -110], [18, -106], [28, -76], [26, -48],
  ];
  const scytheR = new THREE.Mesh(
    createPlanformHull(scytheRightPts, 10.5, { bevelThickness: 1.8, bevelSize: 1.6 }),
    mat.syndicateArmor
  );
  scytheR.position.set(0, 1.5, 0);
  scytheR.castShadow = true;
  group.add(scytheR);
  pushHull('dread_scythe_r', [33, 1.5, -68], [26, 12, 78]);

  const scytheL = new THREE.Mesh(
    createPlanformHull(mirrorPointsX(scytheRightPts), 10.5, { bevelThickness: 1.8, bevelSize: 1.6 }),
    mat.syndicateArmor
  );
  scytheL.position.set(0, 1.5, 0);
  scytheL.castShadow = true;
  group.add(scytheL);
  pushHull('dread_scythe_l', [-33, 1.5, -68], [26, 12, 78]);

  // Glowing magenta scythe inner blade edges
  const bladeEdgeGeo = new THREE.BoxGeometry(1.4, 2.2, 54);
  const bEdgeR = new THREE.Mesh(bladeEdgeGeo, mat.syndicateMagenta);
  bEdgeR.position.set(22.5, 1.8, -74);
  bEdgeR.rotation.y = 0.14;
  group.add(bEdgeR);
  const bEdgeL = bEdgeR.clone();
  bEdgeL.position.x = -22.5;
  bEdgeL.rotation.y = -0.14;
  group.add(bEdgeL);

  // Broad Swept Hangar Wings (split around Z: -3..+15 side hangar openings!)
  const foreWingRightPts = [
    [18, -48], [52, -46], [73, -18], [68, -4], [18, -4],
  ];
  const foreWingR = new THREE.Mesh(
    createPlanformHull(foreWingRightPts, 11.5, { bevelThickness: 1.6, bevelSize: 1.5 }),
    mat.syndicateIndigo
  );
  foreWingR.position.set(0, 4.0, 0);
  group.add(foreWingR);
  pushHull('dread_wing_fore_r', [43, 4.0, -26], [48, 12.5, 42]);

  const foreWingL = new THREE.Mesh(
    createPlanformHull(mirrorPointsX(foreWingRightPts), 11.5, { bevelThickness: 1.6, bevelSize: 1.5 }),
    mat.syndicateIndigo
  );
  foreWingL.position.set(0, 4.0, 0);
  group.add(foreWingL);
  pushHull('dread_wing_fore_l', [-43, 4.0, -26], [48, 12.5, 42]);

  const aftWingRightPts = [
    [18, 16], [72, 16], [74, 48], [58, 76], [18, 78],
  ];
  const aftWingR = new THREE.Mesh(
    createPlanformHull(aftWingRightPts, 12.2, { bevelThickness: 1.6, bevelSize: 1.5 }),
    mat.syndicateIndigo
  );
  aftWingR.position.set(0, 4.2, 0);
  group.add(aftWingR);
  pushHull('dread_wing_aft_r', [44, 4.2, 46], [52, 13, 58]);

  const aftWingL = new THREE.Mesh(
    createPlanformHull(mirrorPointsX(aftWingRightPts), 12.2, { bevelThickness: 1.6, bevelSize: 1.5 }),
    mat.syndicateIndigo
  );
  aftWingL.position.set(0, 4.2, 0);
  group.add(aftWingL);
  pushHull('dread_wing_aft_l', [-44, 4.2, 46], [52, 13, 58]);

  // Side hangar tunnel roof & floor slabs (Z: -3..+15, clear 12m opening!)
  const sbRoofGeo = new THREE.BoxGeometry(36, 3.2, 18);
  const sbFloorGeo = new THREE.BoxGeometry(36, 2.8, 18);
  for (const sx of [-1, 1]) {
    const r = new THREE.Mesh(sbRoofGeo, mat.syndicateObsidian);
    r.position.set(sx * 36, 10.2, 6);
    group.add(r);
    pushHull(`dread_sbroof_${sx > 0 ? 'r' : 'l'}`, [sx * 36, 10.2, 6], [36, 3.2, 18]);
    const f = new THREE.Mesh(sbFloorGeo, mat.metalDark);
    f.position.set(sx * 36, -5.2, 6);
    group.add(f);
    pushHull(`dread_sbfloor_${sx > 0 ? 'r' : 'l'}`, [sx * 36, -5.2, 6], [36, 2.8, 18]);
  }

  // Glowing magenta flank trench ribs (instanced!)
  const trenchTransforms = [];
  for (const sx of [-1, 1]) {
    trenchTransforms.push({ pos: [sx * 60, 4.6, -24], rot: [0, sx * 0.42, 0], scale: [1, 1, 1.0] });
    trenchTransforms.push({ pos: [sx * 64, 4.8, 46], rot: [0, sx * -0.14, 0], scale: [1, 1, 1.4] });
  }
  addInstancedBatch(group, new THREE.BoxGeometry(2.0, 2.2, 34), mat.syndicateMagenta, trenchTransforms, 'dreadTrenches');

  // Towering Dorsal Citadel Bridge (height up to Y = +40!)
  const citBase = new THREE.Mesh(createPlanformHull([
    [-16, 12], [16, 12], [20, 44], [12, 62], [-12, 62], [-20, 44],
  ], 14, { bevelThickness: 1.4, bevelSize: 1.2 }), mat.syndicateArmor);
  citBase.position.set(0, 21.0, 0);
  group.add(citBase);
  pushHull('dread_cit_base', [0, 21.0, 36], [34, 15, 48]);

  const citCrown = new THREE.Mesh(createPlanformHull([
    [-11, 22], [11, 22], [14, 40], [8, 50], [-8, 50], [-14, 40],
  ], 10, { bevelThickness: 1.1, bevelSize: 0.9 }), mat.syndicateIndigo);
  citCrown.position.set(0, 33.0, 0);
  group.add(citCrown);
  pushHull('dread_cit_crown', [0, 33.0, 36], [24, 11, 28]);

  const bridgeSlit = new THREE.Mesh(new THREE.BoxGeometry(16, 2.6, 2.0), mat.syndicateCrimson);
  bridgeSlit.position.set(0, 33.8, 21.4);
  group.add(bridgeSlit);

  // Twin swept dorsal citadel horns
  const hornGeo = new THREE.ConeGeometry(4.6, 26, 4);
  const hornL = new THREE.Mesh(hornGeo, mat.syndicateObsidian);
  hornL.position.set(-18, 28, 38);
  hornL.rotation.set(0.32, 0, 0.28);
  group.add(hornL);
  const hornR = hornL.clone();
  hornR.position.x = 18;
  hornR.rotation.z = -0.28;
  group.add(hornR);

  // Front Docking Bay Ramp & Arch (exact dimensions.dockingBayLocalOffset)
  const [dbX, dbY, dbZ] = dim.dockingBayLocalOffset;
  const [dbW, dbH] = dim.dockingBaySize;
  const dockFloor = new THREE.Mesh(new THREE.BoxGeometry(dbW + 4, 1.8, 36), mat.metalDark);
  dockFloor.position.set(dbX, dbY - dbH * 0.5, dbZ + 12);
  group.add(dockFloor);
  pushHull('dread_dock_floor', [dbX, dbY - dbH * 0.5, dbZ + 12], [dbW + 4, 1.8, 36]);

  const dockRamp = new THREE.Mesh(new THREE.BoxGeometry(dbW + 4, 1.8, 16), mat.metalDark);
  dockRamp.position.set(dbX, -9.2, -40);
  dockRamp.rotation.x = -0.52;
  group.add(dockRamp);
  pushHull('dread_dock_ramp', [dbX, -9.2, -40], [dbW + 4, 1.8, 16], { rotation: [-0.52, 0, 0] });

  const dockArch = new THREE.Mesh(new THREE.BoxGeometry(dbW + 8, 2.4, 4.5), mat.syndicateMagenta);
  dockArch.position.set(dbX, dbY + dbH * 0.45, dbZ - 6);
  group.add(dockArch);
  beaconMeshes.push(dockArch);

  // 8 Aft Plasma Engines (twin quad-bank clusters!)
  const engXs = [-46, -30, -14, 14, 30, 46];
  const engConfigs = [
    ...engXs.map((ex, i) => ({
      name: `dread_eng_${i}`,
      pos: [ex, 4.2, 82],
      radius: Math.abs(ex) === 30 ? 6.4 : 5.2,
      length: 18,
      plume: 28,
    })),
    { name: 'dread_eng_top_l', pos: [-22, 13.0, 78], radius: 4.4, length: 16, plume: 22 },
    { name: 'dread_eng_top_r', pos: [22, 13.0, 78], radius: 4.4, length: 16, plume: 22 },
  ];
  for (const cfg of engConfigs) {
    const built = buildEngineUnit(geoPool, mat, {
      radius: cfg.radius,
      length: cfg.length,
      exhaustDirZ: 1,
      cowlMat: mat.syndicateObsidian,
      nozzleMat: mat.nozzleHeat,
      glowMat: mat.syndicateMagenta,
      plumeMat: mat.thrusterMagenta,
      plumeLength: cfg.plume,
      name: cfg.name,
    });
    built.unit.position.set(...cfg.pos);
    group.add(built.unit);
    thrusterMeshes.push(...built.thrusterMeshes);
  }

  // Exposed Core
  const coreObj = buildEnemyCoreAssembly(mat, dim);
  group.add(coreObj);
  solidSpheres.push(makeSphereCollider('enemy_core_sphere', [...dim.coreLocalOffset], dim.coreRadius, {
    tag: 'enemy_core', isWall: false, blocksSight: false,
  }));

  // 4 Destructible Shield Generators (placed prominently on swept wings!)
  const genDefs = [
    { id: 'gen_fl', label: 'GEN-ALPHA', pos: [-44, 13.5, -30] },
    { id: 'gen_fr', label: 'GEN-BETA',  pos: [44, 13.5, -30] },
    { id: 'gen_al', label: 'GEN-GAMMA', pos: [-48, 13.8, 44] },
    { id: 'gen_ar', label: 'GEN-DELTA', pos: [48, 13.8, 44] },
  ];
  const shieldGenerators = [];
  for (const gDef of genDefs) {
    const obj = buildShieldGenerator(geoPool, mat, gDef, dim, mat.syndicateMagenta);
    group.add(obj);
    shieldGenerators.push({ id: gDef.id, label: gDef.label, pos: [...gDef.pos], object: obj });
    solidSpheres.push(makeSphereCollider(gDef.id, [gDef.pos[0], gDef.pos[1] + 3.0, gDef.pos[2]], dim.shieldGenRadius, {
      tag: 'shield_gen', isWall: false, blocksSight: false,
    }));
  }

  // 6 Point-Defense Turrets
  const turretDefs = [
    { pos: [-26, 15.8, -44], rot: 0.2 },
    { pos: [26, 15.8, -44], rot: -0.2 },
    { pos: [-56, 11.2, -18], rot: Math.PI * 0.35 },
    { pos: [56, 11.2, -18], rot: -Math.PI * 0.35 },
    { pos: [-56, 11.4, 34], rot: Math.PI * 0.65 },
    { pos: [56, 11.4, 34], rot: -Math.PI * 0.65 },
  ];
  const turrets = turretDefs.map((td, idx) => {
    const tObj = buildPointDefenseTurret(geoPool, mat, `turret_${idx}`, td.pos, td.rot, 1.2);
    group.add(tObj);
    return { id: `turret_${idx}`, pos: [...td.pos], object: tObj };
  });

  // Translucent Hex Shield Dome
  const domeGeo = new THREE.IcosahedronGeometry(1, 2);
  domeGeo.scale(84, 48, 116);
  const shieldBubbleAnchor = new THREE.Mesh(domeGeo, mat.shieldEnemy);
  shieldBubbleAnchor.name = 'enemyShieldDome';
  shieldBubbleAnchor.position.set(0, 6, -4);
  group.add(shieldBubbleAnchor);

  return finalizeEnemyReturn('dread_carrier', group, hullParts, solidSpheres, coreObj, shieldGenerators, shieldBubbleAnchor, turrets, thrusterMeshes, beaconMeshes);
}

// ---------------------------------------------------------------------------
// VARIANT 2: OBSIDIAN RAIL-CRUISER (226m L x 116m W x 50m H)
// ---------------------------------------------------------------------------
function buildRailCruiser(mat) {
  const dim = DIMENSIONS.enemyMothership;
  const geoPool = new Map();
  const violetCoilMat = mat.getAccentGlow('#a855f7', 1.95);
  const group = new THREE.Group();
  group.name = 'mothershipRoot';
  group.userData = { isEnemy: true, shipType: 'rail_cruiser', variantName: ENEMY_VARIANT_META.rail_cruiser.name, dimensions: dim };

  const hullParts = [];
  const solidSpheres = [];
  const thrusterMeshes = [];
  const beaconMeshes = [];
  const pushHull = (id, center, size, opts = null) => {
    hullParts.push(makeBoxCollider(id, center, size, 'enemy_hull', { tag: 'enemy_hull', ...(opts || {}) }));
  };

  buildHollowCoreChamberShell(group, mat, pushHull, {
    width: 34, deckY: 13.0, keelY: -7.0, sideOpenStartZ: -4, sideOpenEndZ: 14, deckColor: mat.syndicateArmor,
  });

  // Twin Razor-Long Spinal Rail-Cannon Barrels (Z: -20..-128!)
  const railRightPts = [
    [9.5, -18], [21.5, -20], [19.0, -76], [14.5, -126], [8.5, -124], [8.5, -62],
  ];
  const railR = new THREE.Mesh(
    createPlanformHull(railRightPts, 8.8, { bevelThickness: 1.3, bevelSize: 1.1 }),
    mat.syndicateObsidian
  );
  railR.position.set(0, 6.2, 0);
  group.add(railR);
  pushHull('rail_barrel_r', [14.5, 6.2, -74], [11.5, 10, 104]);

  const railL = new THREE.Mesh(
    createPlanformHull(mirrorPointsX(railRightPts), 8.8, { bevelThickness: 1.3, bevelSize: 1.1 }),
    mat.syndicateObsidian
  );
  railL.position.set(0, 6.2, 0);
  group.add(railL);
  pushHull('rail_barrel_l', [-14.5, 6.2, -74], [11.5, 10, 104]);

  // 7 Pulsing Violet/Magenta Magnetic Capacitor Coils spanning the twin rails!
  const coilGeo = new THREE.BoxGeometry(17.5, 2.2, 3.0);
  for (let i = 0; i < 7; i++) {
    const cz = -30 - i * 14.5;
    const coil = new THREE.Mesh(coilGeo, i % 2 === 0 ? violetCoilMat : mat.syndicateMagenta);
    coil.position.set(0, 6.6, cz);
    coil.userData = { beaconPhase: i * 0.45, baseScale: [1, 1, 1], role: 'rail_coil' };
    group.add(coil);
    beaconMeshes.push(coil);
  }
  const muzzleCore = new THREE.Mesh(new THREE.BoxGeometry(12, 5.2, 2.4), mat.thrusterMagenta);
  muzzleCore.position.set(0, 6.2, -125);
  muzzleCore.userData = { baseScale: [1, 1, 1], role: 'rail_muzzle' };
  group.add(muzzleCore);
  thrusterMeshes.push(muzzleCore);

  // Sharp Angled Stealth Armor Cheeks (split cleanly around side launch trenches!)
  const cheekForePts = [
    [17, -46], [38, -28], [46, -4], [17, -4],
  ];
  const cheekFR = new THREE.Mesh(
    createPlanformHull(cheekForePts, 11.0, { bevelThickness: 1.8, bevelSize: 1.4 }),
    mat.syndicateIndigo
  );
  cheekFR.position.set(0, 2.5, 0);
  cheekFR.rotation.z = -0.18;
  group.add(cheekFR);
  pushHull('rail_cheek_fr', [31, 2.5, -24], [28, 12, 42], { rotation: [0, 0, -0.18] });

  const cheekFL = new THREE.Mesh(
    createPlanformHull(mirrorPointsX(cheekForePts), 11.0, { bevelThickness: 1.8, bevelSize: 1.4 }),
    mat.syndicateIndigo
  );
  cheekFL.position.set(0, 2.5, 0);
  cheekFL.rotation.z = 0.18;
  group.add(cheekFL);
  pushHull('rail_cheek_fl', [-31, 2.5, -24], [28, 12, 42], { rotation: [0, 0, 0.18] });

  // Aft flanking thruster pod wings (reaches X = ±58!)
  const cheekAftPts = [
    [17, 15], [56, 20], [58, 68], [42, 82], [17, 78],
  ];
  const cheekAR = new THREE.Mesh(
    createPlanformHull(cheekAftPts, 12.6, { bevelThickness: 1.5, bevelSize: 1.5 }),
    mat.syndicateArmor
  );
  cheekAR.position.set(0, 3.0, 0);
  group.add(cheekAR);
  pushHull('rail_wing_aft_r', [38, 3.0, 48], [38, 13.5, 62]);

  const cheekAL = new THREE.Mesh(
    createPlanformHull(mirrorPointsX(cheekAftPts), 12.6, { bevelThickness: 1.5, bevelSize: 1.5 }),
    mat.syndicateArmor
  );
  cheekAL.position.set(0, 3.0, 0);
  group.add(cheekAL);
  pushHull('rail_wing_aft_l', [-38, 3.0, 48], [38, 13.5, 62]);

  // Glowing side trench strips along stealth armor bevels
  const railEdgeGeo = new THREE.BoxGeometry(1.1, 1.4, 48);
  const reR = new THREE.Mesh(railEdgeGeo, violetCoilMat);
  reR.position.set(57.2, 3.6, 44);
  group.add(reR);
  const reL = reR.clone();
  reL.position.x = -57.2;
  group.add(reL);

  // Tiered Rear Bridge Mast with Knife-Edge Stabilizer Fin
  const mastBase = new THREE.Mesh(createPlanformHull([
    [-12, 22], [12, 22], [15, 60], [-15, 60],
  ], 10, { bevelThickness: 1.1, bevelSize: 1.0 }), mat.syndicateObsidian);
  mastBase.position.set(0, 19.5, 0);
  group.add(mastBase);
  pushHull('rail_mast_base', [0, 19.5, 41], [28, 11, 38]);

  const mastUpper = new THREE.Mesh(createPlanformHull([
    [-7.5, 32], [7.5, 32], [9.5, 56], [-9.5, 56],
  ], 9, { bevelThickness: 0.9, bevelSize: 0.8 }), mat.syndicateIndigo);
  mastUpper.position.set(0, 28.5, 0);
  group.add(mastUpper);

  const knifeFin = new THREE.Mesh(createBeveledSlab([
    [-1.4, -4], [1.4, -4], [0.8, 14], [-0.8, 14],
  ], 24, { bevelThickness: 0.45, bevelSize: 0.35 }), mat.syndicateArmor);
  knifeFin.position.set(0, 24.5, 68);
  knifeFin.rotation.x = -0.35;
  group.add(knifeFin);

  const bridgeVisor = new THREE.Mesh(new THREE.BoxGeometry(12, 2.1, 1.8), violetCoilMat);
  bridgeVisor.position.set(0, 29.4, 31.2);
  group.add(bridgeVisor);

  // Under-barrel boarding ramp tucked beneath the spinal rail canyon
  const [dbX, dbY, dbZ] = dim.dockingBayLocalOffset;
  const [dbW, dbH] = dim.dockingBaySize;
  const dockFloor = new THREE.Mesh(new THREE.BoxGeometry(dbW, 1.8, 42), mat.metalDark);
  dockFloor.position.set(dbX, dbY - dbH * 0.5, dbZ + 14);
  group.add(dockFloor);
  pushHull('rail_dock_floor', [dbX, dbY - dbH * 0.5, dbZ + 14], [dbW, 1.8, 42]);

  const dockRamp = new THREE.Mesh(new THREE.BoxGeometry(dbW, 1.8, 16), mat.metalDark);
  dockRamp.position.set(dbX, -9.2, -40);
  dockRamp.rotation.x = -0.52;
  group.add(dockRamp);
  pushHull('rail_dock_ramp', [dbX, -9.2, -40], [dbW, 1.8, 16], { rotation: [-0.52, 0, 0] });

  // 6 Aft Thruster Pods (2 gigantic flanking pod engines + 4 stern core cluster)
  const engConfigs = [
    { name: 'rail_eng_flank_l', pos: [-44, 3.2, 82], radius: 7.2, length: 22, plume: 32 },
    { name: 'rail_eng_flank_r', pos: [44, 3.2, 82], radius: 7.2, length: 22, plume: 32 },
    { name: 'rail_eng_core_ul', pos: [-14, 8.2, 84], radius: 4.5, length: 16, plume: 22 },
    { name: 'rail_eng_core_ur', pos: [14, 8.2, 84], radius: 4.5, length: 16, plume: 22 },
    { name: 'rail_eng_core_ll', pos: [-14, -2.0, 84], radius: 4.5, length: 16, plume: 22 },
    { name: 'rail_eng_core_lr', pos: [14, -2.0, 84], radius: 4.5, length: 16, plume: 22 },
  ];
  for (const cfg of engConfigs) {
    const built = buildEngineUnit(geoPool, mat, {
      radius: cfg.radius,
      length: cfg.length,
      exhaustDirZ: 1,
      cowlMat: mat.syndicateObsidian,
      nozzleMat: mat.nozzleHeat,
      glowMat: violetCoilMat,
      plumeMat: mat.thrusterMagenta,
      plumeLength: cfg.plume,
      name: cfg.name,
    });
    built.unit.position.set(...cfg.pos);
    group.add(built.unit);
    thrusterMeshes.push(...built.thrusterMeshes);
  }

  const coreObj = buildEnemyCoreAssembly(mat, dim);
  group.add(coreObj);
  solidSpheres.push(makeSphereCollider('enemy_core_sphere', [...dim.coreLocalOffset], dim.coreRadius, {
    tag: 'enemy_core', isWall: false, blocksSight: false,
  }));

  const genDefs = [
    { id: 'gen_fl', label: 'GEN-ALPHA', pos: [-30, 12.2, -26] },
    { id: 'gen_fr', label: 'GEN-BETA',  pos: [30, 12.2, -26] },
    { id: 'gen_al', label: 'GEN-GAMMA', pos: [-40, 13.8, 46] },
    { id: 'gen_ar', label: 'GEN-DELTA', pos: [40, 13.8, 46] },
  ];
  const shieldGenerators = [];
  for (const gDef of genDefs) {
    const obj = buildShieldGenerator(geoPool, mat, gDef, dim, violetCoilMat);
    group.add(obj);
    shieldGenerators.push({ id: gDef.id, label: gDef.label, pos: [...gDef.pos], object: obj });
    solidSpheres.push(makeSphereCollider(gDef.id, [gDef.pos[0], gDef.pos[1] + 3.0, gDef.pos[2]], dim.shieldGenRadius, {
      tag: 'shield_gen', isWall: false, blocksSight: false,
    }));
  }

  const turretDefs = [
    { pos: [-16, 13.4, -76], rot: 0.08 },
    { pos: [16, 13.4, -76], rot: -0.08 },
    { pos: [-36, 11.4, -18], rot: Math.PI * 0.35 },
    { pos: [36, 11.4, -18], rot: -Math.PI * 0.35 },
    { pos: [-48, 11.8, 32], rot: Math.PI * 0.6 },
    { pos: [48, 11.8, 32], rot: -Math.PI * 0.6 },
  ];
  const turrets = turretDefs.map((td, idx) => {
    const tObj = buildPointDefenseTurret(geoPool, mat, `turret_${idx}`, td.pos, td.rot, 1.2);
    group.add(tObj);
    return { id: `turret_${idx}`, pos: [...td.pos], object: tObj };
  });

  const domeGeo = new THREE.IcosahedronGeometry(1, 2);
  domeGeo.scale(68, 44, 126);
  const shieldBubbleAnchor = new THREE.Mesh(domeGeo, mat.shieldEnemy);
  shieldBubbleAnchor.name = 'enemyShieldDome';
  shieldBubbleAnchor.position.set(0, 6, -14);
  group.add(shieldBubbleAnchor);

  return finalizeEnemyReturn('rail_cruiser', group, hullParts, solidSpheres, coreObj, shieldGenerators, shieldBubbleAnchor, turrets, thrusterMeshes, beaconMeshes);
}

// ---------------------------------------------------------------------------
// VARIANT 3: CRIMSON HIVE-BARGE (188m L x 158m W x 52m H)
// ---------------------------------------------------------------------------
function buildHiveBarge(mat) {
  const dim = DIMENSIONS.enemyMothership;
  const geoPool = new Map();
  const group = new THREE.Group();
  group.name = 'mothershipRoot';
  group.userData = { isEnemy: true, shipType: 'hive_barge', variantName: ENEMY_VARIANT_META.hive_barge.name, dimensions: dim };

  const hullParts = [];
  const solidSpheres = [];
  const thrusterMeshes = [];
  const beaconMeshes = [];
  const pushHull = (id, center, size, opts = null) => {
    hullParts.push(makeBoxCollider(id, center, size, 'enemy_hull', { tag: 'enemy_hull', ...(opts || {}) }));
  };

  buildHollowCoreChamberShell(group, mat, pushHull, {
    width: 40, deckY: 14.0, keelY: -7.5, sideOpenStartZ: -8, sideOpenEndZ: 12,
  });

  // Broad Beveled Hexagonal Upper & Lower Industrial Carapace Bulkheads
  const hexTopPts = [
    [-26, -74], [26, -74], [52, -32], [52, 34], [30, 74], [-30, 74], [-52, 34], [-52, -32],
  ];
  const hexArmorRoof = new THREE.Mesh(
    createPlanformHull(hexTopPts, 5.2, { bevelThickness: 1.8, bevelSize: 1.8 }),
    mat.syndicateArmor
  );
  hexArmorRoof.position.set(0, 15.2, 0);
  group.add(hexArmorRoof);
  pushHull('hive_hex_roof', [0, 15.2, 0], [92, 6.0, 138]);

  // Ribbed industrial blast armor collars spanning the hex roof (instanced!)
  const ribTransforms = [];
  for (let rz = -56; rz <= 56; rz += 18) {
    ribTransforms.push({ pos: [0, 18.8, rz] });
  }
  addInstancedBatch(group, new THREE.BoxGeometry(74, 2.4, 4.4), mat.metalDark, ribTransforms, 'hiveBlastRibs');

  // 4 Massive External Armored Carrier Pods cantilevered on heavy truss pylons!
  const podHexPts = [
    [-12, -26], [12, -26], [18, -12], [18, 12], [12, 26], [-12, 26], [-18, 12], [-18, -12],
  ];
  const podGeo = createPlanformHull(podHexPts, 15.5, { bevelThickness: 1.8, bevelSize: 1.6 });
  const podSlitGeo = new THREE.BoxGeometry(1.6, 5.0, 34);
  const pylonGeo = new THREE.BoxGeometry(26, 7.5, 16);

  const podCoords = [
    { id: 'pod_fl', pos: [-59, 3.0, -34], side: -1 },
    { id: 'pod_fr', pos: [59, 3.0, -34], side: 1 },
    { id: 'pod_al', pos: [-59, 3.0, 36], side: -1 },
    { id: 'pod_ar', pos: [59, 3.0, 36], side: 1 },
  ];
  for (const p of podCoords) {
    const pod = new THREE.Mesh(podGeo, mat.syndicateIndigo);
    pod.position.set(...p.pos);
    pod.castShadow = true;
    group.add(pod);
    pushHull(`hive_${p.id}`, p.pos, [34, 17, 50]);

    const pylon = new THREE.Mesh(pylonGeo, mat.metalDark);
    pylon.position.set(p.side * 34, 3.2, p.pos[2]);
    group.add(pylon);
    pushHull(`hive_pylon_${p.id}`, [p.side * 34, 3.2, p.pos[2]], [24, 8, 16]);

    // Pulsing crimson hangar launch slit on outboard face of every pod
    const slit = new THREE.Mesh(podSlitGeo, mat.syndicateCrimson);
    slit.position.set(p.pos[0] + p.side * 19.2, 3.2, p.pos[2]);
    slit.userData = { beaconPhase: p.pos[2] * 0.04, role: 'pod_beacon' };
    group.add(slit);
    beaconMeshes.push(slit);
  }

  // Heavy Siege Ramming Prow Jaw flanking the Crimson Core Atrium (-Z!)
  const jawGeo = createBeveledSlab([
    [-12, -8], [12, -8], [18, 6], [-18, 6],
  ], 18, { bevelThickness: 1.4, bevelSize: 1.2 });
  const jawL = new THREE.Mesh(jawGeo, mat.syndicateObsidian);
  jawL.position.set(-34, 3.0, -76);
  group.add(jawL);
  pushHull('hive_jaw_l', [-34, 3.0, -76], [28, 16, 20]);
  const jawR = jawL.clone();
  jawR.position.x = 34;
  group.add(jawR);
  pushHull('hive_jaw_r', [34, 3.0, -76], [28, 16, 20]);

  const mawGlowTop = new THREE.Mesh(new THREE.BoxGeometry(36, 2.4, 3.2), mat.syndicateCrimson);
  mawGlowTop.position.set(0, 12.2, -78);
  group.add(mawGlowTop);
  beaconMeshes.push(mawGlowTop);

  // Fortress Rear Citadel with Twin Industrial Radiator Spires
  const fort = new THREE.Mesh(createPlanformHull([
    [-22, 18], [22, 18], [28, 48], [16, 66], [-16, 66], [-28, 48],
  ], 13, { bevelThickness: 1.4, bevelSize: 1.3 }), mat.syndicateObsidian);
  fort.position.set(0, 23.0, 0);
  group.add(fort);
  pushHull('hive_citadel', [0, 23.0, 42], [48, 14, 44]);

  const spireGeo = new THREE.CylinderGeometry(2.6, 4.2, 22, 6);
  const spireL = new THREE.Mesh(spireGeo, mat.metalDark);
  spireL.position.set(-16, 28, 52);
  group.add(spireL);
  const spireR = spireL.clone();
  spireR.position.x = 16;
  group.add(spireR);

  const fortVisor = new THREE.Mesh(new THREE.BoxGeometry(26, 3.0, 2.2), mat.syndicateCrimson);
  fortVisor.position.set(0, 25.0, 17.2);
  group.add(fortVisor);

  // Front Siege Boarding Ramp
  const [dbX, dbY, dbZ] = dim.dockingBayLocalOffset;
  const [dbW, dbH] = dim.dockingBaySize;
  const dockFloor = new THREE.Mesh(new THREE.BoxGeometry(dbW + 8, 1.8, 38), mat.metalDark);
  dockFloor.position.set(dbX, dbY - dbH * 0.5, dbZ + 12);
  group.add(dockFloor);
  pushHull('hive_dock_floor', [dbX, dbY - dbH * 0.5, dbZ + 12], [dbW + 8, 1.8, 38]);

  const dockRamp = new THREE.Mesh(new THREE.BoxGeometry(dbW + 8, 1.8, 16), mat.metalDark);
  dockRamp.position.set(dbX, -9.2, -40);
  dockRamp.rotation.x = -0.52;
  group.add(dockRamp);
  pushHull('hive_dock_ramp', [dbX, -9.2, -40], [dbW + 8, 1.8, 16], { rotation: [-0.52, 0, 0] });

  // Massive Quad Industrial Thruster Banks + 2 Center Boosters!
  const engConfigs = [
    { name: 'hive_eng_ul', pos: [-34, 8.2, 82], radius: 7.4, length: 20, plume: 30 },
    { name: 'hive_eng_ur', pos: [34, 8.2, 82], radius: 7.4, length: 20, plume: 30 },
    { name: 'hive_eng_ll', pos: [-34, -6.2, 82], radius: 7.4, length: 20, plume: 30 },
    { name: 'hive_eng_lr', pos: [34, -6.2, 82], radius: 7.4, length: 20, plume: 30 },
    { name: 'hive_eng_cl', pos: [-12, 2.0, 84], radius: 5.8, length: 18, plume: 24 },
    { name: 'hive_eng_cr', pos: [12, 2.0, 84], radius: 5.8, length: 18, plume: 24 },
  ];
  for (const cfg of engConfigs) {
    const built = buildEngineUnit(geoPool, mat, {
      radius: cfg.radius,
      length: cfg.length,
      exhaustDirZ: 1,
      cowlMat: mat.metalDark,
      nozzleMat: mat.nozzleHeat,
      glowMat: mat.syndicateCrimson,
      plumeMat: mat.thrusterMagenta,
      plumeLength: cfg.plume,
      name: cfg.name,
    });
    built.unit.position.set(...cfg.pos);
    group.add(built.unit);
    thrusterMeshes.push(...built.thrusterMeshes);
  }

  const coreObj = buildEnemyCoreAssembly(mat, dim);
  group.add(coreObj);
  solidSpheres.push(makeSphereCollider('enemy_core_sphere', [...dim.coreLocalOffset], dim.coreRadius, {
    tag: 'enemy_core', isWall: false, blocksSight: false,
  }));

  // 4 Destructible Shield Generators mounted heroically on the 4 Carrier Pod crowns!
  const genDefs = [
    { id: 'gen_fl', label: 'GEN-ALPHA', pos: [-59, 14.5, -34] },
    { id: 'gen_fr', label: 'GEN-BETA',  pos: [59, 14.5, -34] },
    { id: 'gen_al', label: 'GEN-GAMMA', pos: [-59, 14.5, 36] },
    { id: 'gen_ar', label: 'GEN-DELTA', pos: [59, 14.5, 36] },
  ];
  const shieldGenerators = [];
  for (const gDef of genDefs) {
    const obj = buildShieldGenerator(geoPool, mat, gDef, dim, mat.syndicateCrimson);
    group.add(obj);
    shieldGenerators.push({ id: gDef.id, label: gDef.label, pos: [...gDef.pos], object: obj });
    solidSpheres.push(makeSphereCollider(gDef.id, [gDef.pos[0], gDef.pos[1] + 3.0, gDef.pos[2]], dim.shieldGenRadius, {
      tag: 'shield_gen', isWall: false, blocksSight: false,
    }));
  }

  const turretDefs = [
    { pos: [-28, 12.2, -74], rot: 0.15 },
    { pos: [28, 12.2, -74], rot: -0.15 },
    { pos: [-46, 18.8, -12], rot: Math.PI * 0.45 },
    { pos: [46, 18.8, -12], rot: -Math.PI * 0.45 },
    { pos: [-46, 18.8, 22], rot: Math.PI * 0.55 },
    { pos: [46, 18.8, 22], rot: -Math.PI * 0.55 },
  ];
  const turrets = turretDefs.map((td, idx) => {
    const tObj = buildPointDefenseTurret(geoPool, mat, `turret_${idx}`, td.pos, td.rot, 1.25);
    group.add(tObj);
    return { id: `turret_${idx}`, pos: [...td.pos], object: tObj };
  });

  const domeGeo = new THREE.IcosahedronGeometry(1, 2);
  domeGeo.scale(88, 46, 108);
  const shieldBubbleAnchor = new THREE.Mesh(domeGeo, mat.shieldEnemy);
  shieldBubbleAnchor.name = 'enemyShieldDome';
  shieldBubbleAnchor.position.set(0, 6, 0);
  group.add(shieldBubbleAnchor);

  return finalizeEnemyReturn('hive_barge', group, hullParts, solidSpheres, coreObj, shieldGenerators, shieldBubbleAnchor, turrets, thrusterMeshes, beaconMeshes);
}

/**
 * Factory creating any of the 3 colossal Syndicate capital ship variants.
 * Falls back cleanly to 'dread_carrier' for unknown IDs.
 *
 * @param {'dread_carrier'|'rail_cruiser'|'hive_barge'} variantId
 * @param {object} [materials]
 */
export function createEnemyMothershipVariant(variantId = 'dread_carrier', materials = null) {
  const mat = materials || createMaterialsLib(THREE);
  switch (variantId) {
    case 'rail_cruiser':
      return buildRailCruiser(mat);
    case 'hive_barge':
      return buildHiveBarge(mat);
    case 'dread_carrier':
    default:
      return buildDreadCarrier(mat);
  }
}
