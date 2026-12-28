/**
 * Space Attack 3JS — Tactical Hard-Surface Weapons, M-4 Limpet & KESTREL-9 Slate
 * Module: 1.3 3D Models / models-weapons.js
 *
 * Real-world proportioned military/tactical silhouettes with subtle grounded
 * sci-fi accents. All weapons have grip pivot at [0, 0, 0], point forward
 * along +Z (rotated Math.PI by weapons-system.js so shooter's right is local -X),
 * expose muzzleSocket (+ SOCKET_Muzzle alias), and ballistic weapons expose
 * ejectSocket (+ SOCKET_Eject alias) on the right receiver side (-X).
 *
 * Exports:
 *   - createWeaponModel(weaponId, materials)
 *   - createLimpetModel(materials)
 *   - createKestrelSlateModel(materials)
 */

import * as THREE from '../vendor/three.module.js';
import { DIMENSIONS, WEAPONS_BY_ID, PALETTE } from '../1.1 Universal Contracts/constants.js';
import { createMaterialsLib } from './materials-lib.js';
import { mergeStaticByMaterial } from './mesh-optimizer.js';

// ---------------------------------------------------------------------------
// 1. SHARED TACTICAL PBR MATERIAL CACHE (Zero Leaks, Lean Draw State)
// ---------------------------------------------------------------------------
const _tacticalMatCache = new WeakMap();

function getTacticalPalette(baseMat) {
  const key = baseMat && typeof baseMat === 'object' ? baseMat : null;
  if (key && _tacticalMatCache.has(key)) return _tacticalMatCache.get(key);

  const pal = {
    parkerized: new THREE.MeshStandardMaterial({
      color: 0x2c323a,
      roughness: 0.44,
      metalness: 0.78,
    }),
    gunmetal: new THREE.MeshStandardMaterial({
      color: 0x414852,
      roughness: 0.34,
      metalness: 0.85,
    }),
    bluedSteel: new THREE.MeshStandardMaterial({
      color: 0x1c2128,
      roughness: 0.30,
      metalness: 0.86,
    }),
    polymer: new THREE.MeshStandardMaterial({
      color: 0x23262b,
      roughness: 0.74,
      metalness: 0.08,
    }),
    polymerSlate: new THREE.MeshStandardMaterial({
      color: 0x464d57,
      roughness: 0.62,
      metalness: 0.14,
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: 0x181a1e,
      roughness: 0.90,
      metalness: 0.02,
    }),
    bronze: new THREE.MeshStandardMaterial({
      color: 0x7a6242,
      roughness: 0.36,
      metalness: 0.82,
    }),
    copper: new THREE.MeshStandardMaterial({
      color: 0x9b5a34,
      roughness: 0.34,
      metalness: 0.86,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xb99648,
      roughness: 0.28,
      metalness: 0.88,
    }),
    chrome: new THREE.MeshStandardMaterial({
      color: 0x9aa4b2,
      roughness: 0.22,
      metalness: 0.92,
    }),
    shellRed: new THREE.MeshStandardMaterial({
      color: 0x8f2424,
      roughness: 0.56,
      metalness: 0.08,
    }),
    recess: new THREE.MeshStandardMaterial({
      color: 0x0e1114,
      roughness: 0.88,
      metalness: 0.25,
    }),
    opticGlass: new THREE.MeshStandardMaterial({
      color: 0x0d5c75,
      emissive: 0x0891b2,
      emissiveIntensity: 0.42,
      roughness: 0.06,
      metalness: 0.92,
      transparent: true,
      opacity: 0.74,
    }),
    opticGlassAmber: new THREE.MeshStandardMaterial({
      color: 0x6b3e12,
      emissive: 0xd97706,
      emissiveIntensity: 0.32,
      roughness: 0.08,
      metalness: 0.90,
      transparent: true,
      opacity: 0.72,
    }),
    safetyRed: new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      emissive: 0xef4444,
      emissiveIntensity: 0.65,
      roughness: 0.35,
      metalness: 0.15,
    }),
    fiberGreen: new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x4ade80,
      emissiveIntensity: 1.1,
      roughness: 0.2,
      metalness: 0.1,
    }),
  };

  if (key) _tacticalMatCache.set(key, pal);
  return pal;
}

// ---------------------------------------------------------------------------
// 2. SOCKET & HARD-SURFACE GEOMETRY HELPERS
// ---------------------------------------------------------------------------
function addMuzzle(parent, x, y, z) {
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzleSocket';
  muzzle.position.set(x, y, z);
  const alias = new THREE.Object3D();
  alias.name = 'SOCKET_Muzzle';
  muzzle.add(alias);
  parent.add(muzzle);
  return muzzle;
}

function addEjectSocket(parent, x, y, z) {
  const eject = new THREE.Object3D();
  eject.name = 'ejectSocket';
  eject.position.set(x, y, z);
  // Orient eject socket outward to shooter's right (local -X when weapon rotated PI)
  const alias = new THREE.Object3D();
  alias.name = 'SOCKET_Eject';
  eject.add(alias);
  parent.add(eject);
  return eject;
}

/**
 * Chamfered octagonal receiver/shroud extrusion aligned along +Z.
 */
function makeBeveledBox(width, height, length, bevel = 0.008) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const b = Math.min(bevel, hw * 0.45, hh * 0.45);
  const s = new THREE.Shape();
  s.moveTo(-hw + b, -hh);
  s.lineTo(hw - b, -hh);
  s.lineTo(hw, -hh + b);
  s.lineTo(hw, hh - b);
  s.lineTo(hw - b, hh);
  s.lineTo(-hw + b, hh);
  s.lineTo(-hw, hh - b);
  s.lineTo(-hw, -hh + b);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: b * 0.55,
    bevelSize: b * 0.25,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -length * 0.5);
  return geo;
}

/**
 * Single-draw-call MIL-STD-1913 Picatinny sawtooth rail along +Z.
 * Width default 0.022m (~21.2mm real spec, slightly heroic for crisp silhouette).
 */
function makePicatinnyRailGeo(length, width = 0.024, baseH = 0.007, lugH = 0.0055, pitch = 0.020) {
  const half = length * 0.5;
  const lugCount = Math.max(2, Math.floor(length / pitch));
  const step = length / lugCount;
  const slot = step * 0.44;
  const lug = step - slot;

  // Profile in (Z -> shape X, Y -> shape Y), extruded along X (width), then rotated to +Z
  const s = new THREE.Shape();
  s.moveTo(-half, 0);
  s.lineTo(half, 0);
  s.lineTo(half, baseH);
  let cursor = half;
  for (let i = 0; i < lugCount; i++) {
    const x1 = cursor - lug * 0.1;
    const x2 = cursor - lug * 0.9;
    const x3 = cursor - lug;
    const x4 = cursor - step;
    s.lineTo(x1, baseH + lugH);
    s.lineTo(x2, baseH + lugH);
    s.lineTo(x3, baseH);
    if (i < lugCount - 1) s.lineTo(x4, baseH);
    cursor = x4;
  }
  s.lineTo(-half, baseH);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: width,
    bevelEnabled: false,
  });
  // Center width on X and map shape +X -> +Z
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/**
 * Single-draw-call curved tactical magazine (PMAG / AK / MP5 style) curving forward (+Z).
 */
function makeCurvedMagGeo(height = 0.18, depth = 0.056, width = 0.028, curveZ = 0.048) {
  const s = new THREE.Shape();
  s.moveTo(-depth * 0.5, 0);
  s.lineTo(depth * 0.5, 0);
  s.quadraticCurveTo(depth * 0.52 + curveZ * 0.55, -height * 0.52, depth * 0.46 + curveZ, -height);
  s.lineTo(-depth * 0.46 + curveZ, -height);
  s.quadraticCurveTo(-depth * 0.48 + curveZ * 0.52, -height * 0.52, -depth * 0.5, 0);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.002,
    bevelSegments: 1,
    curveSegments: 6,
  });
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/**
 * Ergonomic swept pistol grip profile (single draw call, bottom raked toward -Z).
 */
function makePistolGripGeo(height = 0.128, depth = 0.048, width = 0.032, rake = 0.038) {
  const s = new THREE.Shape();
  s.moveTo(-depth * 0.48, 0);
  s.lineTo(depth * 0.44, 0);
  // Front finger-groove edge
  s.lineTo(depth * 0.48 - rake * 0.3, -height * 0.28);
  s.lineTo(depth * 0.40 - rake * 0.55, -height * 0.58);
  s.lineTo(depth * 0.48 - rake, -height);
  // Rear flared butt + palm swell
  s.lineTo(-depth * 0.52 - rake, -height);
  s.quadraticCurveTo(-depth * 0.68 - rake * 0.45, -height * 0.48, -depth * 0.48, 0);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 1,
    curveSegments: 5,
  });
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/**
 * Contoured open trigger guard + curved trigger blade.
 */
function addErgonomicGrip(group, pal, {
  height = 0.128,
  depth = 0.048,
  width = 0.032,
  rake = 0.038,
  y = -0.002,
  z = -0.005,
  guardFrontZ = 0.072,
  guardBottomY = -0.044,
} = {}) {
  const grip = new THREE.Mesh(makePistolGripGeo(height, depth, width, rake), pal.polymer);
  grip.position.set(0, y, z);
  group.add(grip);

  // Subtle rubber side grip panels
  const panelGeo = new THREE.BoxGeometry(width + 0.008, height * 0.62, depth * 0.56);
  const panel = new THREE.Mesh(panelGeo, pal.rubber);
  panel.position.set(0, y - height * 0.52, z - rake * 0.48);
  panel.rotation.x = Math.atan2(rake, height);
  group.add(panel);

  // Open trigger guard (bottom bar + front strut)
  const guardBottom = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.008, guardFrontZ - z + 0.012), pal.bluedSteel);
  guardBottom.position.set(0, guardBottomY, (guardFrontZ + z) * 0.5);
  group.add(guardBottom);

  const guardFront = new THREE.Mesh(new THREE.BoxGeometry(0.016, Math.abs(guardBottomY - y) + 0.006, 0.009), pal.bluedSteel);
  guardFront.position.set(0, (guardBottomY + y) * 0.5, guardFrontZ + 0.003);
  guardFront.rotation.x = -0.18;
  group.add(guardFront);

  // Curved trigger blade inside guard
  const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.028, 0.009), pal.gunmetal);
  trigger.position.set(0, guardBottomY + 0.022, guardFrontZ - 0.026);
  trigger.rotation.x = 0.34;
  group.add(trigger);
}

/**
 * Right-side (-X) ejection port recess + bolt carrier + brass deflector hump.
 */
function addEjectionPort(group, pal, xSide, y, z, len = 0.072, h = 0.024) {
  const port = new THREE.Mesh(new THREE.BoxGeometry(0.008, h, len), pal.recess);
  port.position.set(xSide, y, z);
  group.add(port);

  // Visible machined bolt carrier inside port
  const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.006, h * 0.68, len * 0.58), pal.chrome);
  bolt.position.set(xSide + 0.002, y, z + len * 0.14);
  group.add(bolt);

  // Angled brass deflector behind port (authentic AR/scar detail)
  const deflector = new THREE.Mesh(new THREE.BoxGeometry(0.015, h * 0.85, 0.018), pal.parkerized);
  deflector.position.set(xSide - 0.004, y, z - len * 0.5 - 0.01);
  deflector.rotation.y = -0.35;
  group.add(deflector);
}

/**
 * EOTech EXPS3-inspired holographic sight (protective hood, tinted lens, reticle dot).
 */
function addHoloSight(group, pal, glow, y, z) {
  const mount = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.088), pal.bluedSteel);
  mount.position.set(0, y + 0.007, z);
  group.add(mount);

  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.018, 0.084), pal.polymer);
  housing.position.set(0, y + 0.022, z);
  group.add(housing);

  // Protective steel roll-hood (left, right, top — open sight window!)
  const sideGeo = new THREE.BoxGeometry(0.007, 0.042, 0.056);
  const sideL = new THREE.Mesh(sideGeo, pal.parkerized);
  sideL.position.set(0.021, y + 0.048, z - 0.006);
  group.add(sideL);
  const sideR = sideL.clone();
  sideR.position.x = -0.021;
  group.add(sideR);

  const hoodTop = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.007, 0.056), pal.parkerized);
  hoodTop.position.set(0, y + 0.068, z - 0.006);
  group.add(hoodTop);

  // Tinted AR glass window
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.034, 0.004), pal.opticGlass);
  glass.position.set(0, y + 0.048, z + 0.012);
  group.add(glass);

  // Micro reticle dot inside lens
  const dot = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.006), glow);
  dot.position.set(0, y + 0.048, z + 0.010);
  group.add(dot);
}

/**
 * Compact Aimpoint T-2 micro red-dot tube optic.
 */
function addMicroRedDot(group, pal, glow, y, z, riserH = 0.022) {
  const riser = new THREE.Mesh(new THREE.BoxGeometry(0.028, riserH, 0.042), pal.bluedSteel);
  riser.position.set(0, y + riserH * 0.5, z);
  group.add(riser);

  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.068, 10), pal.parkerized);
  tube.rotation.x = Math.PI / 2;
  tube.position.set(0, y + riserH + 0.015, z);
  group.add(tube);

  // Elevation & windage caps
  const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.010, 8), pal.bluedSteel);
  capTop.position.set(0, y + riserH + 0.032, z - 0.004);
  group.add(capTop);
  const capSide = capTop.clone();
  capSide.rotation.z = Math.PI / 2;
  capSide.position.set(-0.018, y + riserH + 0.015, z - 0.004);
  group.add(capSide);

  const lensF = new THREE.Mesh(new THREE.CircleGeometry(0.013, 10), pal.opticGlass);
  lensF.position.set(0, y + riserH + 0.015, z + 0.035);
  group.add(lensF);
  const lensR = new THREE.Mesh(new THREE.CircleGeometry(0.013, 10), pal.opticGlass);
  lensR.rotation.y = Math.PI;
  lensR.position.set(0, y + riserH + 0.015, z - 0.035);
  group.add(lensR);

  const dot = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 0.004), glow);
  dot.position.set(0, y + riserH + 0.015, z - 0.036);
  group.add(dot);
}

/**
 * Shared alias resolver for friendly names -> canonical constants.js IDs.
 */
function resolveWeaponId(id) {
  const aliasMap = {
    pistol: 'sentinel_9',
    rifle: 'arc_v_carbine',
    ar: 'arc_v_carbine',
    shotgun: 'breach_8_shotgun',
    smg: 'helix_smg',
    sniper: 'nova_dmr',
    dmr: 'nova_dmr',
    railgun: 'lancer_railgun',
    minigun: 'vortex_lmg',
    lmg: 'vortex_lmg',
    revolver: 'flare_burst',
    burst: 'flare_burst',
    plasma: 'ion_cutter',
    cutter: 'ion_cutter',
  };
  return aliasMap[id] || id || 'arc_v_carbine';
}

// ---------------------------------------------------------------------------
// 3. NINE REALISTIC, GROUNDED TACTICAL WEAPON BUILDERS
// ---------------------------------------------------------------------------

/**
 * 1. Sentinel-9 (Tactical Staccato/P226/M1911 Service Pistol + RMR + Comp)
 */
function buildSentinel9(group, pal, glow) {
  addErgonomicGrip(group, pal, {
    height: 0.132,
    depth: 0.052,
    width: 0.034,
    rake: 0.034,
    y: -0.002,
    z: -0.004,
    guardFrontZ: 0.068,
    guardBottomY: -0.036,
  });

  // Flared magwell & baseplate at bottom of grip
  const magBase = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.056), pal.gunmetal);
  magBase.position.set(0, -0.134, -0.038);
  magBase.rotation.x = 0.25;
  group.add(magBase);

  // Lower alloy frame with accessory dust-cover rail
  const frame = new THREE.Mesh(makeBeveledBox(0.036, 0.030, 0.215, 0.004), pal.polymerSlate);
  frame.position.set(0, 0.018, 0.088);
  group.add(frame);

  // Under-barrel compact tactical weapon light (Streamlight TLR-1 silhouette)
  const lightBody = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.026, 0.072), pal.bluedSteel);
  lightBody.position.set(0, -0.006, 0.142);
  group.add(lightBody);
  const lightBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.016, 10), pal.gunmetal);
  lightBezel.rotation.x = Math.PI / 2;
  lightBezel.position.set(0, -0.006, 0.184);
  group.add(lightBezel);
  const lightLens = new THREE.Mesh(new THREE.CircleGeometry(0.010, 10), pal.opticGlass);
  lightLens.position.set(0, -0.006, 0.193);
  group.add(lightLens);

  // Machined steel slide with chamfered upper shoulders
  const slide = new THREE.Mesh(makeBeveledBox(0.036, 0.044, 0.236, 0.007), pal.parkerized);
  slide.position.set(0, 0.055, 0.096);
  group.add(slide);

  // Rear & front cocking serrations
  const serrGeo = new THREE.BoxGeometry(0.039, 0.028, 0.005);
  for (let i = 0; i < 4; i++) {
    const sRear = new THREE.Mesh(serrGeo, pal.bluedSteel);
    sRear.position.set(0, 0.054, -0.002 + i * 0.012);
    group.add(sRear);
  }
  for (let i = 0; i < 3; i++) {
    const sFront = new THREE.Mesh(serrGeo, pal.bluedSteel);
    sFront.position.set(0, 0.054, 0.155 + i * 0.012);
    group.add(sFront);
  }

  // Right-side (-X) exposed ejection port + bronze/stainless barrel hood
  const port = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.020, 0.058), pal.recess);
  port.position.set(-0.016, 0.064, 0.092);
  group.add(port);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.018, 0.046), pal.bronze);
  hood.position.set(-0.006, 0.066, 0.096);
  group.add(hood);

  // Subtle Vanguard cyan fiber strip along slide side
  const accentL = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.005, 0.10), glow);
  accentL.position.set(0.019, 0.042, 0.095);
  group.add(accentL);
  const accentR = accentL.clone();
  accentR.position.x = -0.019;
  group.add(accentR);

  // Exposed barrel + ported muzzle compensator
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.011, 0.060, 10), pal.gunmetal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.056, 0.232);
  group.add(barrel);

  const comp = new THREE.Mesh(makeBeveledBox(0.030, 0.034, 0.044, 0.005), pal.bluedSteel);
  comp.position.set(0, 0.052, 0.258);
  group.add(comp);

  // Beavertail & spurred hammer
  const beavertail = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.016, 0.038), pal.polymerSlate);
  beavertail.position.set(0, 0.032, -0.024);
  beavertail.rotation.x = -0.25;
  group.add(beavertail);

  const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.026, 0.020), pal.gunmetal);
  hammer.position.set(0, 0.056, -0.026);
  hammer.rotation.x = -0.45;
  group.add(hammer);

  // Low-profile RMR micro reflex sight + front fiber iron sight
  const rmrBase = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.008, 0.048), pal.bluedSteel);
  rmrBase.position.set(0, 0.080, 0.034);
  group.add(rmrBase);
  const rmrHoodL = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.024, 0.032), pal.bluedSteel);
  rmrHoodL.position.set(0.014, 0.094, 0.030);
  group.add(rmrHoodL);
  const rmrHoodR = rmrHoodL.clone();
  rmrHoodR.position.x = -0.014;
  group.add(rmrHoodR);
  const rmrTop = new THREE.Mesh(new THREE.BoxGeometry(0.033, 0.005, 0.032), pal.bluedSteel);
  rmrTop.position.set(0, 0.106, 0.030);
  group.add(rmrTop);
  const rmrLens = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.020, 0.003), pal.opticGlass);
  rmrLens.position.set(0, 0.094, 0.042);
  group.add(rmrLens);
  const rmrDot = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 0.004), glow);
  rmrDot.position.set(0, 0.094, 0.041);
  group.add(rmrDot);

  const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.012, 0.014), pal.bluedSteel);
  frontSight.position.set(0, 0.082, 0.198);
  group.add(frontSight);
  const frontDot = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 0.004), pal.fiberGreen);
  frontDot.position.set(0, 0.085, 0.190);
  group.add(frontDot);

  const ejectSocket = addEjectSocket(group, -0.026, 0.064, 0.092);
  const muzzleSocket = addMuzzle(group, 0, 0.056, 0.288);
  return { muzzleSocket, ejectSocket, isBallistic: true };
}

/**
 * 2. Arc-V Carbine (M4A1 / HK416 / SCAR-L Modular Assault Rifle)
 * Real ratios: 14.5" barrel feel, monolithic rail, EOTech EXPS3, angled curved PMAG, collapsible stock.
 */
function buildArcVCarbine(group, pal, glow) {
  addErgonomicGrip(group, pal, {
    height: 0.130,
    depth: 0.048,
    width: 0.032,
    rake: 0.040,
    y: -0.004,
    z: -0.004,
    guardFrontZ: 0.072,
    guardBottomY: -0.040,
  });

  // Forged lower receiver + flared magazine well
  const lower = new THREE.Mesh(makeBeveledBox(0.046, 0.052, 0.258, 0.005), pal.polymerSlate);
  lower.position.set(0, 0.018, 0.118);
  group.add(lower);

  const magwell = new THREE.Mesh(makeBeveledBox(0.048, 0.060, 0.082, 0.005), pal.parkerized);
  magwell.position.set(0, -0.006, 0.188);
  group.add(magwell);

  // Curved 30-rd PMAG with side reinforcement ribs
  const mag = new THREE.Mesh(makeCurvedMagGeo(0.185, 0.064, 0.030, 0.046), pal.polymer);
  mag.position.set(0, -0.022, 0.188);
  group.add(mag);
  const magPlate = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.012, 0.068), pal.rubber);
  magPlate.position.set(0, -0.208, 0.234);
  magPlate.rotation.x = -0.28;
  group.add(magPlate);

  // Monolithic upper receiver (slightly taller HK416/SCAR-L profile)
  const upper = new THREE.Mesh(makeBeveledBox(0.054, 0.066, 0.295, 0.008), pal.parkerized);
  upper.position.set(0, 0.072, 0.112);
  group.add(upper);

  // Right-side (-X) ejection port, chrome bolt carrier & brass deflector
  addEjectionPort(group, pal, -0.027, 0.074, 0.145, 0.078, 0.026);

  // Forward assist plunger & rear T-charging handle
  const fwdAssist = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.022, 8), pal.bluedSteel);
  fwdAssist.rotation.x = Math.PI / 2;
  fwdAssist.position.set(-0.028, 0.070, 0.054);
  group.add(fwdAssist);

  const chargeHandle = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.026), pal.gunmetal);
  chargeHandle.position.set(0, 0.102, -0.036);
  group.add(chargeHandle);

  // Free-floating octagonal ventilated M-LOK handguard
  const handguard = new THREE.Mesh(makeBeveledBox(0.048, 0.058, 0.290, 0.011), pal.gunmetal);
  handguard.position.set(0, 0.068, 0.398);
  group.add(handguard);

  // Side cooling vent slots (dark recessed bars)
  const ventGeo = new THREE.BoxGeometry(0.051, 0.011, 0.042);
  for (let i = 0; i < 4; i++) {
    const vent = new THREE.Mesh(ventGeo, pal.recess);
    vent.position.set(0, 0.068, 0.302 + i * 0.062);
    group.add(vent);
  }

  // Subtle tactical cyan charge/ammo status bar tucked along upper handguard
  const statusBar = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.005, 0.12), glow);
  statusBar.position.set(0, 0.088, 0.39);
  group.add(statusBar);

  // Side Picatinny mini rail (right side -X) + PEQ laser box
  const sideRail = new THREE.Mesh(makePicatinnyRailGeo(0.11, 0.015, 0.005, 0.004, 0.018), pal.bluedSteel);
  sideRail.rotation.z = Math.PI / 2;
  sideRail.position.set(-0.024, 0.068, 0.455);
  group.add(sideRail);

  const peq = new THREE.Mesh(makeBeveledBox(0.032, 0.024, 0.072, 0.004), pal.polymer);
  peq.position.set(0, 0.115, 0.468);
  group.add(peq);

  // Angled foregrip (AFG) under handguard
  const afg = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.042, 0.088), pal.polymer);
  afg.position.set(0, 0.020, 0.375);
  afg.rotation.x = 0.28;
  group.add(afg);

  // Continuous top MIL-STD-1913 sawtooth Picatinny rail
  const topRail = new THREE.Mesh(makePicatinnyRailGeo(0.555, 0.024, 0.007, 0.006, 0.022), pal.bluedSteel);
  topRail.position.set(0, 0.104, 0.258);
  group.add(topRail);

  // Gas block + exposed 14.5" barrel + dual-chamber muzzle brake
  const gasBlock = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.040, 0.030), pal.bluedSteel);
  gasBlock.position.set(0, 0.076, 0.562);
  group.add(gasBlock);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.185, 10), pal.bluedSteel);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.066, 0.605);
  group.add(barrel);

  // Dual-chamber tactical flash hider / muzzle brake
  const brake = new THREE.Mesh(makeBeveledBox(0.028, 0.030, 0.066, 0.005), pal.parkerized);
  brake.position.set(0, 0.066, 0.688);
  group.add(brake);
  const portGeo = new THREE.BoxGeometry(0.030, 0.012, 0.014);
  const bp1 = new THREE.Mesh(portGeo, pal.recess);
  bp1.position.set(0, 0.066, 0.676);
  group.add(bp1);
  const bp2 = bp1.clone();
  bp2.position.z = 0.699;
  group.add(bp2);

  // Collapsible tactical stock on cylindrical buffer tube
  const bufferTube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.215, 10), pal.parkerized);
  bufferTube.rotation.x = Math.PI / 2;
  bufferTube.position.set(0, 0.068, -0.140);
  group.add(bufferTube);

  const stockBody = new THREE.Mesh(makeBeveledBox(0.044, 0.098, 0.165, 0.007), pal.polymer);
  stockBody.position.set(0, 0.040, -0.220);
  group.add(stockBody);
  const stockCheek = new THREE.Mesh(makeBeveledBox(0.048, 0.038, 0.165, 0.006), pal.polymerSlate);
  stockCheek.position.set(0, 0.078, -0.220);
  group.add(stockCheek);
  const buttPad = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.122, 0.022), pal.rubber);
  buttPad.position.set(0, 0.038, -0.308);
  group.add(buttPad);

  // EOTech EXPS3 holographic sight + flip-up front iron sight
  addHoloSight(group, pal, glow, 0.114, 0.118);

  const flipFront = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.026, 0.024), pal.bluedSteel);
  flipFront.position.set(0, 0.124, 0.518);
  group.add(flipFront);

  const ejectSocket = addEjectSocket(group, -0.035, 0.074, 0.145);
  const muzzleSocket = addMuzzle(group, 0, 0.066, 0.726);
  return { muzzleSocket, ejectSocket, isBallistic: true };
}

/**
 * 3. Breach-8 Scatter (Benelli M4 / M1014 Tactical Combat Shotgun)
 * Real ratios: 18.5" barrel, full-length 7-rd tube mag, perforated heat shield, side saddle, collapsible stock.
 */
function buildBreach8Shotgun(group, pal, glow) {
  addErgonomicGrip(group, pal, {
    height: 0.130,
    depth: 0.048,
    width: 0.034,
    rake: 0.044,
    y: -0.006,
    z: -0.006,
    guardFrontZ: 0.074,
    guardBottomY: -0.042,
  });

  // Heavy rounded-top shotgun receiver
  const receiver = new THREE.Mesh(makeBeveledBox(0.056, 0.078, 0.258, 0.012), pal.parkerized);
  receiver.position.set(0, 0.062, 0.138);
  group.add(receiver);

  // Right-side (-X) wide 12-ga ejection port + oversized tactical bolt handle
  addEjectionPort(group, pal, -0.028, 0.068, 0.150, 0.088, 0.028);
  const boltHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.032, 8), pal.chrome);
  boltHandle.rotation.z = Math.PI / 2;
  boltHandle.position.set(-0.042, 0.064, 0.172);
  group.add(boltHandle);

  // Left-side (+X) 4-shell side-saddle carrier with visible red/brass 12-ga hulls!
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.050, 0.128), pal.polymer);
  saddle.position.set(0.032, 0.060, 0.140);
  group.add(saddle);
  const hullGeo = new THREE.CylinderGeometry(0.010, 0.010, 0.048, 8);
  const brassGeo = new THREE.CylinderGeometry(0.0105, 0.0105, 0.014, 8);
  for (let i = 0; i < 4; i++) {
    const zPos = 0.095 + i * 0.030;
    const hull = new THREE.Mesh(hullGeo, pal.shellRed);
    hull.position.set(0.040, 0.066, zPos);
    group.add(hull);
    const cap = new THREE.Mesh(brassGeo, pal.brass);
    cap.position.set(0.040, 0.042, zPos);
    group.add(cap);
  }

  // Heavy cylindrical 12-ga barrel
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.420, 12), pal.bluedSteel);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.078, 0.452);
  group.add(barrel);

  // Perforated heat shield arch directly over top (+Y) of barrel
  const shield = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 0.285, 10, 1, false, Math.PI * 0.4, Math.PI * 1.2),
    pal.parkerized
  );
  shield.rotation.x = Math.PI / 2;
  shield.position.set(0, 0.080, 0.405);
  group.add(shield);
  for (let i = 0; i < 6; i++) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.010, 0.016), pal.recess);
    slot.position.set(0, 0.097, 0.295 + i * 0.042);
    group.add(slot);
  }

  // Full-length 7-round under-barrel magazine tube + barrel clamp
  const magTube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.375, 10), pal.gunmetal);
  magTube.rotation.x = Math.PI / 2;
  magTube.position.set(0, 0.036, 0.432);
  group.add(magTube);
  const tubeCap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.022, 10), pal.bluedSteel);
  tubeCap.rotation.x = Math.PI / 2;
  tubeCap.position.set(0, 0.036, 0.625);
  group.add(tubeCap);

  const clamp = new THREE.Mesh(makeBeveledBox(0.040, 0.082, 0.024, 0.004), pal.bluedSteel);
  clamp.position.set(0, 0.058, 0.568);
  group.add(clamp);

  // Ribbed tactical forend / pump grip (amber indicator stripe honors Breach-8 identity)
  const forend = new THREE.Mesh(makeBeveledBox(0.054, 0.054, 0.215, 0.010), pal.polymer);
  forend.position.set(0, 0.034, 0.388);
  group.add(forend);
  const ribGeo = new THREE.BoxGeometry(0.057, 0.040, 0.008);
  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(ribGeo, pal.rubber);
    rib.position.set(0, 0.033, 0.312 + i * 0.030);
    group.add(rib);
  }
  const amberStripe = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.007, 0.14), glow);
  amberStripe.position.set(0, 0.050, 0.388);
  group.add(amberStripe);

  // Aggressive toothed breacher muzzle standoff brake
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.022, 0.048, 8), pal.gunmetal);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.078, 0.662);
  group.add(muzzle);

  // Top Picatinny rail + low micro reflex sight + front blade post
  const rail = new THREE.Mesh(makePicatinnyRailGeo(0.21, 0.024, 0.007, 0.005, 0.020), pal.bluedSteel);
  rail.position.set(0, 0.098, 0.142);
  group.add(rail);
  addMicroRedDot(group, pal, glow, 0.109, 0.132, 0.012);

  const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.028, 0.020), pal.bluedSteel);
  frontPost.position.set(0, 0.104, 0.618);
  group.add(frontPost);

  // Benelli M4 collapsible skeleton stock
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.22, 10), pal.bluedSteel);
  tube.rotation.x = Math.PI / 2;
  tube.position.set(0, 0.056, -0.10);
  group.add(tube);
  const stockHead = new THREE.Mesh(makeBeveledBox(0.044, 0.052, 0.15, 0.008), pal.polymer);
  stockHead.position.set(0, 0.054, -0.205);
  group.add(stockHead);
  const stockStrut = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.022, 0.19), pal.polymerSlate);
  stockStrut.position.set(0, 0.008, -0.185);
  stockStrut.rotation.x = -0.16;
  group.add(stockStrut);
  const butt = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.128, 0.026), pal.rubber);
  butt.position.set(0, 0.024, -0.286);
  group.add(butt);

  const ejectSocket = addEjectSocket(group, -0.036, 0.068, 0.150);
  const muzzleSocket = addMuzzle(group, 0, 0.078, 0.692);
  return { muzzleSocket, ejectSocket, isBallistic: true };
}

/**
 * 4. Helix-12 SMG (HK MP7 / KRISS Vector Compact High-ROF PDW)
 */
function buildHelixSmg(group, pal, glow) {
  addErgonomicGrip(group, pal, {
    height: 0.125,
    depth: 0.044,
    width: 0.030,
    rake: 0.028,
    y: -0.002,
    z: -0.004,
    guardFrontZ: 0.066,
    guardBottomY: -0.036,
  });

  // Compact monolithic upper receiver
  const upper = new THREE.Mesh(makeBeveledBox(0.046, 0.064, 0.270, 0.007), pal.parkerized);
  upper.position.set(0, 0.068, 0.088);
  group.add(upper);

  // Super-V inspired angled recoil-mitigation lower shroud forward of grip
  const lowerShroud = new THREE.Mesh(makeBeveledBox(0.044, 0.088, 0.128, 0.006), pal.polymerSlate);
  lowerShroud.position.set(0, 0.002, 0.145);
  lowerShroud.rotation.x = 0.22;
  group.add(lowerShroud);

  // Right-side (-X) ejection port + charging tab
  addEjectionPort(group, pal, -0.024, 0.070, 0.095, 0.056, 0.022);
  const chargeTab = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.012, 0.024), pal.gunmetal);
  chargeTab.position.set(0.026, 0.080, 0.186);
  group.add(chargeTab);

  // Tall angled 42-rd stick magazine protruding cleanly downward
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.185, 0.042), pal.polymer);
  mag.position.set(0, -0.105, 0.122);
  mag.rotation.x = -0.14;
  group.add(mag);
  const magCap = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.012, 0.046), pal.gunmetal);
  magCap.position.set(0, -0.195, 0.135);
  magCap.rotation.x = -0.14;
  group.add(magCap);

  // Integrated vertical tactical foregrip
  const vfg = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.095, 8), pal.rubber);
  vfg.position.set(0, -0.028, 0.214);
  group.add(vfg);

  // Short suppressed / baffled SMG barrel with subtle teal cooling collars
  const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.023, 0.188, 12), pal.bluedSteel);
  suppressor.rotation.x = Math.PI / 2;
  suppressor.position.set(0, 0.064, 0.312);
  group.add(suppressor);

  // Signature twin teal micro thermal rings (grounded in suppressor baffle seams)
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.0235, 0.0035, 6, 14), glow);
  ring1.position.set(0, 0.064, 0.264);
  group.add(ring1);
  const ring2 = ring1.clone();
  ring2.position.z = 0.332;
  group.add(ring2);

  // Side micro laser illuminator box
  const laser = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.024, 0.064), pal.polymer);
  laser.position.set(-0.030, 0.062, 0.172);
  group.add(laser);

  // Continuous sawtooth top Picatinny rail + Aimpoint T-2 micro red-dot
  const rail = new THREE.Mesh(makePicatinnyRailGeo(0.258, 0.023, 0.007, 0.005, 0.020), pal.bluedSteel);
  rail.position.set(0, 0.100, 0.092);
  group.add(rail);
  addMicroRedDot(group, pal, glow, 0.110, 0.072, 0.020);

  // Collapsible MP7 twin-rod wire stock
  const rodGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.21, 8);
  rodGeo.rotateX(Math.PI / 2);
  const rodL = new THREE.Mesh(rodGeo, pal.gunmetal);
  rodL.position.set(0.024, 0.056, -0.112);
  group.add(rodL);
  const rodR = rodL.clone();
  rodR.position.x = -0.024;
  group.add(rodR);

  const butt = new THREE.Mesh(makeBeveledBox(0.044, 0.098, 0.024, 0.006), pal.rubber);
  butt.position.set(0, 0.040, -0.220);
  group.add(butt);

  const ejectSocket = addEjectSocket(group, -0.032, 0.070, 0.095);
  const muzzleSocket = addMuzzle(group, 0, 0.064, 0.416);
  return { muzzleSocket, ejectSocket, isBallistic: true };
}

/**
 * 5. Nova-4 Marksman (Barrett M82 / Mk 14 EBR Anti-Materiel DMR)
 * Real ratios: 29" fluted heavy barrel feel, tank muzzle brake, big LPVO sniper scope, folded bipod.
 */
function buildNovaDmr(group, pal, glow) {
  addErgonomicGrip(group, pal, {
    height: 0.130,
    depth: 0.048,
    width: 0.032,
    rake: 0.036,
    y: -0.004,
    z: -0.004,
    guardFrontZ: 0.074,
    guardBottomY: -0.040,
  });

  // Heavy machined marksman receiver & lower chassis
  const lower = new THREE.Mesh(makeBeveledBox(0.048, 0.048, 0.340, 0.006), pal.polymerSlate);
  lower.position.set(0, 0.020, 0.150);
  group.add(lower);

  const upper = new THREE.Mesh(makeBeveledBox(0.052, 0.064, 0.355, 0.007), pal.parkerized);
  upper.position.set(0, 0.070, 0.155);
  group.add(upper);

  // Right-side (-X) ejection port + heavy knurled charging handle
  addEjectionPort(group, pal, -0.027, 0.072, 0.145, 0.088, 0.026);
  const boltKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.008, 0.036, 8), pal.bluedSteel);
  boltKnob.rotation.z = Math.PI / 2;
  boltKnob.position.set(-0.040, 0.070, 0.095);
  group.add(boltKnob);

  // Boxy straight .308 / .50 style marksman magazine
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.128, 0.078), pal.polymer);
  mag.position.set(0, -0.052, 0.195);
  group.add(mag);
  const magPlate = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.010, 0.082), pal.gunmetal);
  magPlate.position.set(0, -0.116, 0.195);
  group.add(magPlate);

  // Extended rigid aluminum chassis shroud with cooling slots
  const chassis = new THREE.Mesh(makeBeveledBox(0.048, 0.056, 0.285, 0.008), pal.gunmetal);
  chassis.position.set(0, 0.064, 0.455);
  group.add(chassis);
  const slotGeo = new THREE.BoxGeometry(0.052, 0.012, 0.046);
  for (let i = 0; i < 4; i++) {
    const slot = new THREE.Mesh(slotGeo, pal.recess);
    slot.position.set(0, 0.064, 0.356 + i * 0.066);
    group.add(slot);
  }

  // Extra-long fluted heavy precision barrel + subtle blue rangefinder strip
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.019, 0.49, 10), pal.bluedSteel);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.072, 0.675);
  group.add(barrel);

  // Longitudinal barrel fluting ribs
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 2) * i + Math.PI / 4;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.005, 0.27), pal.gunmetal);
    rib.position.set(Math.cos(a) * 0.0155, 0.072 + Math.sin(a) * 0.0155, 0.725);
    group.add(rib);
  }

  // Iconic Barrett M82 dual-chamber rectangular reactive muzzle brake
  const brake = new THREE.Mesh(makeBeveledBox(0.046, 0.038, 0.088, 0.006), pal.parkerized);
  brake.position.set(0, 0.072, 0.905);
  group.add(brake);
  const bPort = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.018, 0.018), pal.recess);
  bPort.position.set(0, 0.072, 0.888);
  group.add(bPort);
  const bPort2 = bPort.clone();
  bPort2.position.z = 0.918;
  group.add(bPort2);

  // Folded tactical twin-leg bipod attached under forward chassis
  const bipodMount = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.020, 0.036), pal.bluedSteel);
  bipodMount.position.set(0, 0.028, 0.562);
  group.add(bipodMount);
  const legGeo = new THREE.CylinderGeometry(0.008, 0.007, 0.195, 8);
  legGeo.rotateX(Math.PI / 2);
  const footGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.018, 8);
  footGeo.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(legGeo, pal.parkerized);
    leg.position.set(side * 0.030, 0.020, 0.468);
    leg.rotation.y = side * 0.06;
    group.add(leg);
    const foot = new THREE.Mesh(footGeo, pal.rubber);
    foot.position.set(side * 0.036, 0.020, 0.370);
    group.add(foot);
  }

  // Sloped 27-MOA full-length top Picatinny rail
  const topRail = new THREE.Mesh(makePicatinnyRailGeo(0.585, 0.024, 0.008, 0.006, 0.022), pal.bluedSteel);
  topRail.position.set(0, 0.101, 0.278);
  group.add(topRail);

  // Prominent magnified sniper scope (dual rings, knurled turrets, sunshade bell, coated glass)
  const ringGeo = new THREE.BoxGeometry(0.038, 0.042, 0.022);
  const ringB = new THREE.Mesh(ringGeo, pal.bluedSteel);
  ringB.position.set(0, 0.130, 0.095);
  group.add(ringB);
  const ringF = ringB.clone();
  ringF.position.z = 0.215;
  group.add(ringF);

  const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.265, 12), pal.parkerized);
  scopeTube.rotation.x = Math.PI / 2;
  scopeTube.position.set(0, 0.156, 0.155);
  group.add(scopeTube);

  const eyepiece = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.022, 0.072, 12), pal.bluedSteel);
  eyepiece.rotation.x = Math.PI / 2;
  eyepiece.position.set(0, 0.156, 0.008);
  group.add(eyepiece);

  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.022, 0.105, 12), pal.parkerized);
  bell.rotation.x = Math.PI / 2;
  bell.position.set(0, 0.156, 0.312);
  group.add(bell);

  // Elevation & windage adjustment turrets
  const turretTop = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.024, 10), pal.gunmetal);
  turretTop.position.set(0, 0.180, 0.155);
  group.add(turretTop);
  const turretSide = turretTop.clone();
  turretSide.rotation.z = Math.PI / 2;
  turretSide.position.set(-0.024, 0.156, 0.155);
  group.add(turretSide);

  const lensF = new THREE.Mesh(new THREE.CircleGeometry(0.027, 12), pal.opticGlass);
  lensF.position.set(0, 0.156, 0.366);
  group.add(lensF);
  const lensR = new THREE.Mesh(new THREE.CircleGeometry(0.021, 12), pal.opticGlass);
  lensR.rotation.y = Math.PI;
  lensR.position.set(0, 0.156, -0.029);
  group.add(lensR);

  // Subtle accent strip along chassis
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.005, 0.18), glow);
  strip.position.set(0, 0.044, 0.44);
  group.add(strip);

  // Precision skeletal DMR stock + elevated adjustable cheek rest
  const stockRodT = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.020, 0.285), pal.parkerized);
  stockRodT.position.set(0, 0.072, -0.158);
  group.add(stockRodT);
  const stockRodB = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.016, 0.275), pal.parkerized);
  stockRodB.position.set(0, 0.006, -0.155);
  group.add(stockRodB);
  const cheek = new THREE.Mesh(makeBeveledBox(0.042, 0.030, 0.145, 0.006), pal.rubber);
  cheek.position.set(0, 0.094, -0.175);
  group.add(cheek);
  const butt = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.132, 0.028), pal.rubber);
  butt.position.set(0, 0.038, -0.305);
  group.add(butt);

  const ejectSocket = addEjectSocket(group, -0.036, 0.072, 0.145);
  const muzzleSocket = addMuzzle(group, 0, 0.072, 0.956);
  return { muzzleSocket, ejectSocket, isBallistic: true };
}

/**
 * 6. Lancer-7 Railgun (Grounded Military Electromagnetic Accelerator Prototype)
 */
function buildLancerRailgun(group, pal, glow) {
  addErgonomicGrip(group, pal, {
    height: 0.134,
    depth: 0.050,
    width: 0.034,
    rake: 0.038,
    y: -0.006,
    z: -0.004,
    guardFrontZ: 0.076,
    guardBottomY: -0.044,
  });

  // Heavy reinforced breech chassis
  const breech = new THREE.Mesh(makeBeveledBox(0.088, 0.118, 0.340, 0.010), pal.parkerized);
  breech.position.set(0, 0.068, 0.135);
  group.add(breech);

  // Side armor cheek plates with recessed bolts
  const plateGeo = makeBeveledBox(0.018, 0.082, 0.250, 0.005);
  const plateL = new THREE.Mesh(plateGeo, pal.polymerSlate);
  plateL.position.set(0.048, 0.068, 0.145);
  group.add(plateL);
  const plateR = plateL.clone();
  plateR.position.x = -0.048;
  group.add(plateR);

  // Underslung high-voltage pulse-forming capacitor bank + copper busbars!
  const capGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.205, 10);
  capGeo.rotateX(Math.PI / 2);
  const capL = new THREE.Mesh(capGeo, pal.gunmetal);
  capL.position.set(0.030, -0.016, 0.195);
  group.add(capL);
  const capR = capL.clone();
  capR.position.x = -0.030;
  group.add(capR);

  const busGeo = new THREE.BoxGeometry(0.012, 0.036, 0.220);
  const busL = new THREE.Mesh(busGeo, pal.copper);
  busL.position.set(0.056, 0.036, 0.235);
  group.add(busL);
  const busR = busL.clone();
  busR.position.x = -0.056;
  group.add(busR);

  // Twin parallel heavy electromagnetic accelerator rails (upper + lower)
  const railGeo = makeBeveledBox(0.046, 0.032, 0.625, 0.005);
  const topRail = new THREE.Mesh(railGeo, pal.gunmetal);
  topRail.position.set(0, 0.104, 0.595);
  group.add(topRail);
  const botRail = new THREE.Mesh(railGeo, pal.gunmetal);
  botRail.position.set(0, 0.030, 0.595);
  group.add(botRail);

  // Inner copper conductive rail faces
  const condGeo = new THREE.BoxGeometry(0.030, 0.008, 0.600);
  const condT = new THREE.Mesh(condGeo, pal.copper);
  condT.position.set(0, 0.086, 0.588);
  group.add(condT);
  const condB = condT.clone();
  condB.position.y = 0.048;
  group.add(condB);

  // Thin focused electromagnetic arc filament suspended between rails
  const arcCore = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, 0.585), glow);
  arcCore.position.set(0, 0.067, 0.585);
  group.add(arcCore);

  // 4 bolted heavy structural tie-rod clamping yokes (prevents rail spread)
  const yokeGeo = makeBeveledBox(0.072, 0.112, 0.028, 0.006);
  const boltGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.078, 6);
  boltGeo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const zPos = 0.365 + i * 0.155;
    const yoke = new THREE.Mesh(yokeGeo, pal.bluedSteel);
    yoke.position.set(0, 0.067, zPos);
    group.add(yoke);
    const bolt = new THREE.Mesh(boltGeo, pal.chrome);
    bolt.position.set(0, 0.067, zPos);
    group.add(bolt);
  }

  // Top tactical rail + armored digital ballistic rangefinder scope
  const picRail = new THREE.Mesh(makePicatinnyRailGeo(0.28, 0.024, 0.007, 0.005, 0.020), pal.bluedSteel);
  picRail.position.set(0, 0.128, 0.135);
  group.add(picRail);

  const optic = new THREE.Mesh(makeBeveledBox(0.048, 0.046, 0.155, 0.007), pal.parkerized);
  optic.position.set(0, 0.160, 0.135);
  group.add(optic);
  const opticGlass = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.028, 0.004), pal.opticGlass);
  opticGlass.position.set(0, 0.160, 0.214);
  group.add(opticGlass);
  const chargeStrip = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.010, 0.11), glow);
  chargeStrip.position.set(-0.025, 0.160, 0.130);
  group.add(chargeStrip);

  // Heavy recoil-absorbing stock + hydraulic piston
  const stock = new THREE.Mesh(makeBeveledBox(0.068, 0.118, 0.255, 0.008), pal.polymer);
  stock.position.set(0, 0.050, -0.165);
  group.add(stock);
  const recoilPiston = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.24, 10), pal.chrome);
  recoilPiston.rotation.x = Math.PI / 2;
  recoilPiston.position.set(0, 0.088, -0.125);
  group.add(recoilPiston);
  const butt = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.134, 0.028), pal.rubber);
  butt.position.set(0, 0.048, -0.296);
  group.add(butt);

  const muzzleSocket = addMuzzle(group, 0, 0.067, 0.935);
  return { muzzleSocket, ejectSocket: null, isBallistic: false };
}

/**
 * 7. Vortex-60 LMG (M134 Minigun — 6-Barrel Rotary Cluster + Shroud + Ammo Chute + Drum)
 * Preserves exact userData.barrelCluster node for spin-up animation!
 */
function buildVortexLmg(group, pal, glow) {
  addErgonomicGrip(group, pal, {
    height: 0.134,
    depth: 0.050,
    width: 0.036,
    rake: 0.034,
    y: -0.008,
    z: -0.012,
    guardFrontZ: 0.064,
    guardBottomY: -0.046,
  });

  // Heavy M134 cylindrical rotor housing
  const rotorHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.102, 0.295, 12), pal.parkerized);
  rotorHousing.rotation.x = Math.PI / 2;
  rotorHousing.position.set(0, 0.036, 0.145);
  group.add(rotorHousing);

  // Side electric drive motor cylinder (classic M134 silhouette!)
  const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.235, 10), pal.gunmetal);
  motor.rotation.x = Math.PI / 2;
  motor.position.set(-0.088, 0.086, 0.118);
  group.add(motor);

  // Upper receiver feed shroud
  const feedShroud = new THREE.Mesh(makeBeveledBox(0.145, 0.082, 0.215, 0.012), pal.polymerSlate);
  feedShroud.position.set(0, 0.112, 0.118);
  group.add(feedShroud);

  // Perforated open-air cooling jacket cage (rings + ribs so spinning barrels stay clearly visible)
  const jacketRingGeo = new THREE.TorusGeometry(0.088, 0.009, 6, 14);
  for (const jz of [0.300, 0.405, 0.505]) {
    const jRing = new THREE.Mesh(jacketRingGeo, pal.bluedSteel);
    jRing.position.set(0, 0.036, jz);
    group.add(jRing);
  }
  const ribGeo = new THREE.BoxGeometry(0.012, 0.010, 0.215);
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * 2 * i) / 6 + Math.PI / 6;
    const jRib = new THREE.Mesh(ribGeo, pal.parkerized);
    jRib.position.set(Math.cos(a) * 0.088, 0.036 + Math.sin(a) * 0.088, 0.402);
    jRib.rotation.z = a;
    group.add(jRib);
  }

  // Chainsaw-style top carry handle with ribbed rubber grip
  const postF = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.056, 0.028), pal.bluedSteel);
  postF.position.set(0, 0.172, 0.228);
  group.add(postF);
  const postB = postF.clone();
  postB.position.z = 0.028;
  group.add(postB);
  const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.248, 8), pal.rubber);
  handleBar.rotation.x = Math.PI / 2;
  handleBar.position.set(0, 0.200, 0.128);
  group.add(handleBar);

  // SPINNING 6-BARREL CLUSTER (exposed on userData.barrelCluster)
  const barrelCluster = new THREE.Group();
  barrelCluster.name = 'barrelCluster';
  barrelCluster.position.set(0, 0.036, 0.310);
  group.add(barrelCluster);

  const barrelGeo = new THREE.CylinderGeometry(0.0135, 0.0145, 0.590, 8);
  barrelGeo.rotateX(Math.PI / 2);
  const boreGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.014, 6);
  boreGeo.rotateX(Math.PI / 2);
  const clusterRadius = 0.052;
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * 2 * i) / 6;
    const bx = Math.cos(a) * clusterRadius;
    const by = Math.sin(a) * clusterRadius;
    const b = new THREE.Mesh(barrelGeo, pal.gunmetal);
    b.position.set(bx, by, 0.285);
    barrelCluster.add(b);
    const bore = new THREE.Mesh(boreGeo, pal.recess);
    bore.position.set(bx, by, 0.578);
    barrelCluster.add(bore);
  }

  // Barrel clamp discs (rear, mid, muzzle)
  const discGeo = new THREE.CylinderGeometry(0.076, 0.076, 0.024, 12);
  discGeo.rotateX(Math.PI / 2);
  for (const dz of [0.195, 0.390, 0.540]) {
    const disc = new THREE.Mesh(discGeo, pal.bluedSteel);
    disc.position.set(0, 0, dz);
    barrelCluster.add(disc);
  }

  // Subtle heated thermal collar accent around muzzle clamp
  const glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.007, 6, 14), glow);
  glowRing.position.set(0, 0, 0.556);
  barrelCluster.add(glowRing);

  // Oversized underslung / left-side cylindrical ammo drum (+X side)
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.155, 14), pal.polymer);
  drum.rotation.z = Math.PI / 2;
  drum.position.set(0.078, -0.095, 0.155);
  group.add(drum);
  const drumHub = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.165, 10), pal.gunmetal);
  drumHub.rotation.z = Math.PI / 2;
  drumHub.position.set(0.078, -0.095, 0.155);
  group.add(drumHub);

  // Brass-linked ammo chute curving from drum (+X) into upper feed tray
  const chute = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.145, 0.072), pal.parkerized);
  chute.position.set(0.088, 0.024, 0.148);
  chute.rotation.z = 0.24;
  group.add(chute);
  const brassBand = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.020, 0.062), pal.brass);
  for (let i = 0; i < 3; i++) {
    const bb = brassBand.clone();
    bb.position.set(0.088 + (i - 1) * 0.006, 0.005 + i * 0.028, 0.148);
    bb.rotation.z = 0.24;
    group.add(bb);
  }

  // Right-side (-X) spent-casing ejection chute stub
  const ejectChute = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.042, 0.056), pal.bluedSteel);
  ejectChute.position.set(-0.092, 0.024, 0.155);
  ejectChute.rotation.z = 0.35;
  group.add(ejectChute);

  group.userData.barrelCluster = barrelCluster;
  const ejectSocket = addEjectSocket(group, -0.118, 0.018, 0.155);
  const muzzleSocket = addMuzzle(group, 0, 0.036, 0.915);
  return { muzzleSocket, ejectSocket, isBallistic: true };
}

/**
 * 8. Flare-3 Burst (S&W Model 500 / Rhino Heavy Tactical Revolver)
 * Fluted cylinder, visible brass rims, full underlug, vented hexagonal barrel, spurred hammer.
 */
function buildFlareBurst(group, pal, glow) {
  addErgonomicGrip(group, pal, {
    height: 0.138,
    depth: 0.050,
    width: 0.034,
    rake: 0.046,
    y: -0.006,
    z: -0.008,
    guardFrontZ: 0.068,
    guardBottomY: -0.040,
  });

  // Extra-large X-Frame window housing (top strap + front crane + rear frame)
  const topStrap = new THREE.Mesh(makeBeveledBox(0.042, 0.024, 0.158, 0.005), pal.parkerized);
  topStrap.position.set(0, 0.106, 0.088);
  group.add(topStrap);

  const rearFrame = new THREE.Mesh(makeBeveledBox(0.044, 0.082, 0.070, 0.006), pal.parkerized);
  rearFrame.position.set(0, 0.058, 0.022);
  group.add(rearFrame);

  const lowerFrame = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.024, 0.125), pal.parkerized);
  lowerFrame.position.set(0, 0.018, 0.095);
  group.add(lowerFrame);

  // Oversized 6-chamber fluted revolving cylinder + recessed flute ribs + rear brass rims
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.076, 12), pal.gunmetal);
  cyl.rotation.x = Math.PI / 2;
  cyl.position.set(0, 0.064, 0.096);
  group.add(cyl);

  const fluteGeo = new THREE.BoxGeometry(0.010, 0.008, 0.054);
  const rimGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.006, 8);
  rimGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * 2 * i) / 6;
    const flute = new THREE.Mesh(fluteGeo, pal.recess);
    flute.position.set(Math.cos(a) * 0.036, 0.064 + Math.sin(a) * 0.036, 0.092);
    flute.rotation.z = a;
    group.add(flute);

    const rim = new THREE.Mesh(rimGeo, pal.brass);
    rim.position.set(Math.cos(a) * 0.021, 0.064 + Math.sin(a) * 0.021, 0.056);
    group.add(rim);
  }

  // Heavy slab-sided vented barrel + full-length ejector underlug
  const barrel = new THREE.Mesh(makeBeveledBox(0.038, 0.044, 0.228, 0.007), pal.parkerized);
  barrel.position.set(0, 0.088, 0.264);
  group.add(barrel);

  const underlug = new THREE.Mesh(makeBeveledBox(0.030, 0.030, 0.214, 0.006), pal.gunmetal);
  underlug.position.set(0, 0.056, 0.258);
  group.add(underlug);

  // Side ventilated barrel slots
  const ventGeo = new THREE.BoxGeometry(0.041, 0.010, 0.028);
  for (let i = 0; i < 3; i++) {
    const v = new THREE.Mesh(ventGeo, pal.recess);
    v.position.set(0, 0.092, 0.198 + i * 0.048);
    group.add(v);
  }

  // Top ventilated rib + subtle amber fiber accent line
  const topRib = new THREE.Mesh(makePicatinnyRailGeo(0.20, 0.020, 0.005, 0.004, 0.020), pal.bluedSteel);
  topRib.position.set(0, 0.112, 0.242);
  group.add(topRib);

  const fiberBar = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.024), glow);
  fiberBar.position.set(0, 0.124, 0.352);
  group.add(fiberBar);

  // Ported muzzle compensator
  const comp = new THREE.Mesh(makeBeveledBox(0.040, 0.068, 0.038, 0.006), pal.bluedSteel);
  comp.position.set(0, 0.074, 0.388);
  group.add(comp);

  // Exposed spurred hammer + rear adjustable notch sight
  const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.038, 0.026), pal.gunmetal);
  hammer.position.set(0, 0.096, -0.018);
  hammer.rotation.x = -0.48;
  group.add(hammer);

  const rearSight = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.012, 0.022), pal.bluedSteel);
  rearSight.position.set(0, 0.120, 0.024);
  group.add(rearSight);

  const ejectSocket = addEjectSocket(group, -0.044, 0.064, 0.096);
  const muzzleSocket = addMuzzle(group, 0, 0.088, 0.415);
  return { muzzleSocket, ejectSocket, isBallistic: true };
}

/**
 * 9. Ion-X Cutter (Industrial Plasma Breaching Carbine — Pressurized Core & Tungsten Cage)
 */
function buildIonCutter(group, pal, glow) {
  addErgonomicGrip(group, pal, {
    height: 0.132,
    depth: 0.048,
    width: 0.034,
    rake: 0.036,
    y: -0.006,
    z: -0.004,
    guardFrontZ: 0.072,
    guardBottomY: -0.042,
  });

  // Heavy chamfered industrial housing receiver
  const body = new THREE.Mesh(makeBeveledBox(0.096, 0.118, 0.295, 0.012), pal.parkerized);
  body.position.set(0, 0.068, 0.118);
  group.add(body);

  // Heat-sink cooling fins at rear of receiver
  const finGeo = new THREE.BoxGeometry(0.104, 0.009, 0.068);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(finGeo, pal.bluedSteel);
    fin.position.set(0, 0.032 + i * 0.024, 0.048);
    group.add(fin);
  }

  // Exposed pressurized magenta plasma containment core inside protective cage
  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.048, 1), glow);
  orb.position.set(0, 0.074, 0.328);
  group.add(orb);

  // Copper arc electrodes framing containment orb
  const elecGeo = new THREE.CylinderGeometry(0.012, 0.016, 0.026, 8);
  const eTop = new THREE.Mesh(elecGeo, pal.copper);
  eTop.position.set(0, 0.134, 0.328);
  group.add(eTop);
  const eBot = eTop.clone();
  eBot.position.y = 0.014;
  group.add(eBot);

  // Twin flared tungsten focusing prongs
  const prongGeo = makeBeveledBox(0.028, 0.044, 0.268, 0.005);
  const prongL = new THREE.Mesh(prongGeo, pal.gunmetal);
  prongL.position.set(0.074, 0.074, 0.405);
  prongL.rotation.y = -0.10;
  group.add(prongL);
  const prongR = new THREE.Mesh(prongGeo, pal.gunmetal);
  prongR.position.set(-0.074, 0.074, 0.405);
  prongR.rotation.y = 0.10;
  group.add(prongR);

  // Top/bottom radiator focusing rails
  const radGeo = new THREE.BoxGeometry(0.032, 0.016, 0.225);
  const radT = new THREE.Mesh(radGeo, glow);
  radT.position.set(0, 0.146, 0.382);
  group.add(radT);
  const radB = radT.clone();
  radB.position.y = 0.002;
  group.add(radB);

  // Left-side (+X) pressurized coolant canister + mounting bands
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.205, 10), pal.polymerSlate);
  tank.rotation.x = Math.PI / 2;
  tank.position.set(0.072, 0.016, 0.145);
  group.add(tank);
  const bandGeo = new THREE.TorusGeometry(0.033, 0.005, 6, 12);
  const band1 = new THREE.Mesh(bandGeo, pal.bluedSteel);
  band1.position.set(0.072, 0.016, 0.095);
  group.add(band1);
  const band2 = band1.clone();
  band2.position.z = 0.195;
  group.add(band2);

  // Top Picatinny rail + compact holographic sight
  const rail = new THREE.Mesh(makePicatinnyRailGeo(0.22, 0.024, 0.007, 0.005, 0.020), pal.bluedSteel);
  rail.position.set(0, 0.130, 0.118);
  group.add(rail);
  addHoloSight(group, pal, glow, 0.140, 0.105);

  // Stubby heavy industrial shoulder stock + rubber recoil pad
  const stock = new THREE.Mesh(makeBeveledBox(0.066, 0.108, 0.195, 0.008), pal.polymer);
  stock.position.set(0, 0.052, -0.125);
  group.add(stock);
  const butt = new THREE.Mesh(new THREE.BoxGeometry(0.070, 0.124, 0.026), pal.rubber);
  butt.position.set(0, 0.050, -0.228);
  group.add(butt);

  // Lower vertical foregrip for zero-G breaching control
  const vfg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.092, 8), pal.rubber);
  vfg.position.set(0, -0.026, 0.215);
  group.add(vfg);

  const muzzleSocket = addMuzzle(group, 0, 0.074, 0.562);
  return { muzzleSocket, ejectSocket: null, isBallistic: false };
}

// ---------------------------------------------------------------------------
// 4. PUBLIC FACTORIES (Exact Existing Export Names & Contracts!)
// ---------------------------------------------------------------------------

/**
 * Factory: Builds any of the 9 personal weapons in constants.js.
 *
 * @param {string} weaponId - Canonical ID from constants.js (or friendly alias)
 * @param {object} [materials] - Dictionary from createMaterialsLib()
 * @returns {THREE.Group} Weapon group with grip at [0,0,0], facing +Z, muzzleSocket & ejectSocket
 */
export function createWeaponModel(weaponId = 'arc_v_carbine', materials = null) {
  const mat = materials || createMaterialsLib(THREE);
  const pal = getTacticalPalette(mat);
  const id = resolveWeaponId(weaponId);
  const def = WEAPONS_BY_ID[id] || WEAPONS_BY_ID.arc_v_carbine;
  const glow = mat.getAccentGlow(def.color || PALETTE.vanguard.cyan, 1.45);

  const group = new THREE.Group();
  group.name = `weapon_${id}`;
  group.userData = {
    weaponId: id,
    slot: def.slot,
    color: def.color,
    forwardAxis: '+Z',
  };

  let result;
  switch (id) {
    case 'sentinel_9':
      result = buildSentinel9(group, pal, glow);
      break;
    case 'breach_8_shotgun':
      result = buildBreach8Shotgun(group, pal, glow);
      break;
    case 'helix_smg':
      result = buildHelixSmg(group, pal, glow);
      break;
    case 'nova_dmr':
      result = buildNovaDmr(group, pal, glow);
      break;
    case 'lancer_railgun':
      result = buildLancerRailgun(group, pal, glow);
      break;
    case 'vortex_lmg':
      result = buildVortexLmg(group, pal, glow);
      break;
    case 'flare_burst':
      result = buildFlareBurst(group, pal, glow);
      break;
    case 'ion_cutter':
      result = buildIonCutter(group, pal, glow);
      break;
    case 'arc_v_carbine':
    default:
      result = buildArcVCarbine(group, pal, glow);
      break;
  }

  // Disable shadow-pass cost on tiny weapon micro-details (keep only major silhouettes)
  const _sz = new THREE.Vector3();
  group.traverse((obj) => {
    if (obj.isMesh) {
      const m = obj.material;
      const isGlow = Boolean(m && (m.emissiveIntensity > 0.45 || m.isMeshBasicMaterial));
      if (isGlow) {
        obj.castShadow = false;
        return;
      }
      const g = obj.geometry;
      if (g) {
        if (!g.boundingBox) g.computeBoundingBox();
        if (g.boundingBox) {
          g.boundingBox.getSize(_sz);
          const maxDim = Math.max(_sz.x, _sz.y, _sz.z);
          obj.castShadow = maxDim >= 0.16;
          return;
        }
      }
      obj.castShadow = false;
    }
  });

  // Protect animated/socket nodes before static per-material batching
  if (result.muzzleSocket) result.muzzleSocket.userData.noMerge = true;
  if (result.ejectSocket) result.ejectSocket.userData.noMerge = true;
  if (group.userData.barrelCluster) group.userData.barrelCluster.userData.noMerge = true;
  const ledRingRef = group.getObjectByName('ledRing');
  if (ledRingRef) ledRingRef.userData.noMerge = true;

  mergeStaticByMaterial(group, {
    namePrefix: `weaponStatic_${id}`,
    extraSkipNames: ['barrelCluster', 'ledRing', 'ejectSocket', 'muzzleSocket'],
  });

  group.userData.muzzleSocket = result.muzzleSocket;
  group.userData.isBallistic = Boolean(result.isBallistic);
  if (result.ejectSocket) {
    group.userData.ejectSocket = result.ejectSocket;
  }
  return group;
}

/**
 * Factory: M-4 "Limpet" Magnetic Breaching Charge (0.36 x 0.36 x 0.18 m).
 * Includes pulsing `ledRing` child node per types.md.
 */
export function createLimpetModel(materials = null) {
  const mat = materials || createMaterialsLib(THREE);
  const pal = getTacticalPalette(mat);
  const { width, height } = DIMENSIONS.limpet;

  const root = new THREE.Group();
  root.name = 'limpetRoot';
  root.userData = { targetType: 'limpet', width, height };

  // Heavy hexagonal armored blast housing
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(width * 0.42, width * 0.49, height * 0.56, 6),
    pal.parkerized
  );
  base.position.y = height * 0.28;
  base.castShadow = true;
  root.add(base);

  // Upper beveled ceramic-slate armor dome with recessed hex bolts
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(width * 0.26, width * 0.36, height * 0.36, 6),
    pal.polymerSlate
  );
  cap.position.y = height * 0.70;
  cap.castShadow = true;
  root.add(cap);

  // 4 articulated magnetic clamp feet with rubberized deck pads
  const armGeo = new THREE.BoxGeometry(0.044, 0.046, 0.105);
  const padGeo = new THREE.BoxGeometry(0.058, 0.020, 0.058);
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 2) * i + Math.PI / 4;
    const arm = new THREE.Mesh(armGeo, pal.gunmetal);
    arm.position.set(Math.cos(a) * width * 0.44, 0.054, Math.sin(a) * width * 0.44);
    arm.rotation.y = -a + Math.PI / 2;
    arm.rotation.x = 0.22;
    root.add(arm);

    const pad = new THREE.Mesh(padGeo, pal.rubber);
    pad.position.set(Math.cos(a) * width * 0.50, 0.012, Math.sin(a) * width * 0.50);
    pad.rotation.y = -a + Math.PI / 2;
    root.add(pad);
  }

  // Dual steel tactical carry/throw grip handles
  const handleGeo = new THREE.BoxGeometry(0.014, 0.018, 0.095);
  for (const side of [-1, 1]) {
    const handle = new THREE.Mesh(handleGeo, pal.bluedSteel);
    handle.position.set(side * width * 0.26, height * 0.88, 0);
    root.add(handle);
  }

  // Recessed central detonator dial & armed status beacon
  const dialRing = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.022, 12), pal.bluedSteel);
  dialRing.position.y = height * 0.90;
  root.add(dialRing);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.028, 8), mat.vanguardAmber);
  core.position.y = height * 0.94;
  root.add(core);

  // Pulsing LED warning ring (animated amber -> crimson in game loop)
  const ledRingMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.vanguard.amberGlow),
    transparent: true,
    opacity: 0.95,
  });
  const ledRing = new THREE.Mesh(
    new THREE.TorusGeometry(DIMENSIONS.limpet.armRingRadius * 0.78, 0.018, 6, 18),
    ledRingMat
  );
  ledRing.name = 'ledRing';
  ledRing.userData.noMerge = true;
  ledRing.rotation.x = Math.PI / 2;
  ledRing.position.y = height * 0.58;
  root.add(ledRing);

  root.userData.ledRing = ledRing;
  return root;
}

/**
 * Factory: KESTREL-9 Ruggedized Military Field Tablet (Nett Warrior EUD silhouette).
 */
export function createKestrelSlateModel(materials = null) {
  const mat = materials || createMaterialsLib(THREE);
  const pal = getTacticalPalette(mat);
  const root = new THREE.Group();
  root.name = 'kestrelSlate';

  // Ruggedized polymer chassis
  const chassis = new THREE.Mesh(makeBeveledBox(0.285, 0.022, 0.195, 0.010), pal.polymer);
  root.add(chassis);

  // Raised protective screen bezel frame
  const bezel = new THREE.Mesh(makeBeveledBox(0.264, 0.010, 0.172, 0.006), pal.parkerized);
  bezel.position.y = 0.011;
  root.add(bezel);

  // 4 reinforced rubber corner bumpers
  const bumperGeo = new THREE.BoxGeometry(0.036, 0.028, 0.036);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const b = new THREE.Mesh(bumperGeo, pal.rubber);
      b.position.set(sx * 0.132, 0.002, sz * 0.088);
      root.add(b);
    }
  }

  // Recessed illuminated tactical glass screen
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.232, 0.140), mat.cockpitDisplay);
  screen.rotation.x = -Math.PI / 2;
  screen.position.y = 0.0175;
  root.add(screen);

  // Physical side navigation buttons & subtle status LEDs
  const btnGeo = new THREE.BoxGeometry(0.010, 0.006, 0.022);
  for (let i = 0; i < 3; i++) {
    const btn = new THREE.Mesh(btnGeo, pal.gunmetal);
    btn.position.set(-0.125, 0.017, -0.042 + i * 0.042);
    root.add(btn);
  }
  const statusLed = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.004, 0.008), mat.vanguardCyan);
  statusLed.position.set(0.118, 0.018, -0.072);
  root.add(statusLed);

  // Encrypted stub comms antenna
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.007, 0.068, 8), pal.bluedSteel);
  antenna.rotation.x = Math.PI / 2;
  antenna.position.set(0.092, 0.002, -0.128);
  root.add(antenna);

  // Subtle top/bottom cyan holographic rim accents
  const holoRim = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.003, 0.006), mat.vanguardCyan);
  holoRim.position.set(0, 0.0185, 0.076);
  root.add(holoRim);
  const holoRimBack = holoRim.clone();
  holoRimBack.position.z = -0.076;
  root.add(holoRimBack);

  return root;
}
