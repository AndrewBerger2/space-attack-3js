/**
 * Space Attack 3JS — Movie-Grade Stylized Aerospace Spacecraft Models
 * Module: 1.3 3D Models / models-ships.js
 *
 * Canonical forward axis = +Z local.
 * Hero silhouettes inspired by 5th-gen stealth fighters (F-22 / F-35 / X-02):
 *   - Viper-Mk4: smooth lofted stealth-chine fuselage, crisp ogive RAM radome,
 *     recessed DSI side intakes w/ dark turbine fan blades, planform-aligned
 *     42° swept wings, recessed belly weapon bays, glowing wingtip formation
 *     lights & strobes, multi-rib smoked reflective canopy, rich 1P HOTAS +
 *     3-MFD cockpit coaming, sleeker 28° canted twin fins, dual-layer vectored
 *     petal nozzles, grounded hydraulic landing skids (y = 0).
 *   - Syndicate Dart: razor-sharp lofted obsidian/indigo stealth armor plates,
 *     glowing magenta seam slits, recessed intake tusks w/ dark turbine fans,
 *     aggressive forward-swept blade wings, notched multi-rib canopy, twin
 *     dorsal & ventral blade fins, dual vectored petal nozzles.
 *
 * TRUE SHIP-LOCKED EXHAUST:
 *   - Layered local-space plasma cones + Mach-diamond inner rings/cores are
 *     attached directly as children of thrusterL / thrusterR (Viper-Mk4) and
 *     thrusterC (Syndicate Dart), pointing strictly straight aft along -Z
 *     (userData.exhaustCone, userData.exhaustCore, userData.noMerge = true).
 *   - Zero detached world-space cones or sideways drift when banking/turning!
 *
 * Preserves ALL existing exports & socket names. Zero negative scales.
 */

import * as THREE from '../vendor/three.module.js';
import { DIMENSIONS, PALETTE, CAMERA } from '../1.1 Universal Contracts/constants.js';
import { createMaterialsLib } from './materials-lib.js';

function makeSocket(name, x = 0, y = 0, z = 0) {
  const s = new THREE.Object3D();
  s.name = name;
  s.position.set(x, y, z);
  return s;
}

/**
 * Helper: builds a beveled extruded plate lying in the XZ plane.
 * Shape coords [x, z] map directly to world [x, +z] with thickness along Y.
 */
function makeWingGeo(points, thickness = 0.12, bevel = 0.025) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, thickness * 0.5, 0);
  return geo;
}

/**
 * Helper: builds a clean vertical fin extruded along X from a [z, y] profile.
 */
function makeFinGeo(points, thickness = 0.08, bevel = 0.02) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.rotateY(-Math.PI / 2); // Shape +X -> world +Z!
  return geo;
}

/**
 * Sculpted tangent-ogive radar radome nose cone oriented along +Z.
 */
function makeOgiveNoseGeo(baseRadius = 0.90, length = 2.55, radialSegs = 16) {
  const pts = [];
  const stations = 9;
  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    const r = baseRadius * Math.pow(Math.max(0, 1 - t * t), 0.72);
    pts.push(new THREE.Vector2(Math.max(0.014, r), t * length));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * Builds a sleek closed lofted stealth-chine fuselage along +Z with smooth
 * blended shoulders, sharp lateral chines, and clean UVs + outward normals.
 * Each station: { z, hw, top, bot, chineY, deckW, botW, shoulderY }
 * Stations should be ordered ascending along Z (aft -> forward).
 */
function makeLoftedChineGeo(stations) {
  // 10-point symmetric CCW cross-section (viewed from +Z looking aft)
  const buildRing = (s) => {
    const cy = s.chineY !== undefined ? s.chineY : 0.0;
    const sy = s.shoulderY !== undefined ? s.shoulderY : s.top * 0.72;
    const dw = s.deckW !== undefined ? s.deckW : s.hw * 0.42;
    const bw = s.botW !== undefined ? s.botW : s.hw * 0.58;
    const sw = s.shoulderW !== undefined ? s.shoulderW : s.hw * 0.68;
    return [
      [s.hw, cy, s.z],            // 0: right sharp stealth chine
      [sw, sy, s.z],              // 1: right upper shoulder bevel
      [dw, s.top, s.z],           // 2: right dorsal deck corner
      [0.0, s.top * 1.04, s.z],   // 3: dorsal spine crest
      [-dw, s.top, s.z],          // 4: left dorsal deck corner
      [-sw, sy, s.z],             // 5: left upper shoulder bevel
      [-s.hw, cy, s.z],           // 6: left sharp stealth chine
      [-bw, s.bot * 0.94, s.z],   // 7: left lower belly bevel
      [0.0, s.bot, s.z],          // 8: belly keel center
      [bw, s.bot * 0.94, s.z],    // 9: right lower belly bevel
    ];
  };

  const ringLen = 10;
  const positions = [];
  const uvs = [];
  const indices = [];

  const zMin = stations[0].z;
  const zSpan = Math.max(0.001, stations[stations.length - 1].z - zMin);

  for (let i = 0; i < stations.length; i++) {
    const ring = buildRing(stations[i]);
    const v = (stations[i].z - zMin) / zSpan;
    for (let j = 0; j < ringLen; j++) {
      positions.push(ring[j][0], ring[j][1], ring[j][2]);
      uvs.push(j / ringLen, v);
    }
  }

  // Side quads (CCW outward winding verified: (+Y) x (+Z) = +X outward)
  for (let i = 0; i < stations.length - 1; i++) {
    const r0 = i * ringLen;
    const r1 = (i + 1) * ringLen;
    for (let j = 0; j < ringLen; j++) {
      const jn = (j + 1) % ringLen;
      const a = r0 + j;
      const b = r0 + jn;
      const c = r1 + jn;
      const d = r1 + j;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  // Aft end cap (normal facing -Z)
  const aftCenterIdx = positions.length / 3;
  const s0 = stations[0];
  positions.push(0, (s0.top + s0.bot) * 0.5, s0.z);
  uvs.push(0.5, 0.5);
  for (let j = 0; j < ringLen; j++) {
    const jn = (j + 1) % ringLen;
    indices.push(aftCenterIdx, jn, j);
  }

  // Forward end cap (normal facing +Z)
  const fwdCenterIdx = positions.length / 3;
  const sN = stations[stations.length - 1];
  const rLast = (stations.length - 1) * ringLen;
  positions.push(0, (sN.top + sN.bot) * 0.5, sN.z);
  uvs.push(0.5, 0.5);
  for (let j = 0; j < ringLen; j++) {
    const jn = (j + 1) % ringLen;
    indices.push(fwdCenterIdx, rLast + j, rLast + jn);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Recessed dark turbine compressor / stator fan disc with real angled blades
 * and central metallic spinner cone (mounts inside intake ducts & exhausts).
 */
function buildTurbineFan(mat, radius = 0.24, bladeCount = 10, depth = 0.08, glowMat = null) {
  const g = new THREE.Group();

  // Deep soot-charred backing plate
  const backDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 1.02, radius * 1.02, 0.04, 12).rotateX(Math.PI / 2),
    mat.exhaustInterior
  );
  backDisc.position.z = -depth * 0.5;
  g.add(backDisc);

  // Subtle recessed glow ring behind the fan blades (reads amazingly down dark ducts!)
  if (glowMat) {
    const backGlow = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.72, radius * 0.08, 6, 14),
      glowMat
    );
    backGlow.position.z = -depth * 0.28;
    g.add(backGlow);
  }

  // Angled radial compressor blades
  const bladeGeo = new THREE.BoxGeometry(radius * 0.88, radius * 0.16, 0.024);
  for (let i = 0; i < bladeCount; i++) {
    const a = (i / bladeCount) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.rotation.z = a;
    const blade = new THREE.Mesh(bladeGeo, i % 2 === 0 ? mat.metalDark : mat.panelMetal);
    blade.position.set(radius * 0.44, 0, 0);
    blade.rotation.x = 0.48;
    pivot.add(blade);
    g.add(pivot);
  }

  // Central machined metallic spinner cone
  const spinner = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 0.26, depth * 1.45, 10).rotateX(Math.PI / 2),
    mat.nozzleHeat
  );
  spinner.position.z = depth * 0.35;
  g.add(spinner);

  return g;
}

/**
 * Detailed dual-layer vectored stealth exhaust nozzle assembly facing -Z.
 * Built with outer sculpted collar, actuator ribs, overlapping outer armor +
 * inner heat-blued feather petals, dark turbine liner & stator fan, flameholder
 * cone, and recessed afterburner plasma injector ring.
 */
function buildVectoredNozzle(mat, accentMat, outerR = 0.44, length = 0.78, petalCount = 12, outerCollarMat = null) {
  const group = new THREE.Group();
  const collarMat = outerCollarMat || mat.shipArmorDark;

  // Outer aerodynamic collar fairing
  const collarPts = [
    new THREE.Vector2(outerR * 1.09, length * 0.48),
    new THREE.Vector2(outerR * 1.05, length * 0.16),
    new THREE.Vector2(outerR * 0.96, length * 0.02),
    new THREE.Vector2(outerR * 0.85, length * 0.02),
    new THREE.Vector2(outerR * 0.90, length * 0.48),
  ];
  const collarGeo = new THREE.LatheGeometry(collarPts, 16);
  collarGeo.rotateX(Math.PI / 2);
  const collar = new THREE.Mesh(collarGeo, collarMat);
  group.add(collar);

  // Subtle metallic actuator ring & axial petal control ribs
  const actRing = new THREE.Mesh(
    new THREE.TorusGeometry(outerR * 1.03, 0.022, 6, 16),
    mat.titanium
  );
  actRing.position.z = length * 0.10;
  group.add(actRing);

  const actRibGeo = new THREE.BoxGeometry(0.032, 0.055, length * 0.36);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const pivot = new THREE.Group();
    pivot.rotation.z = a;
    const rib = new THREE.Mesh(actRibGeo, mat.panelMetal);
    rib.position.set(0, outerR * 1.00, length * 0.04);
    pivot.add(rib);
    group.add(pivot);
  }

  // Dual-layer overlapping vectored feather petals (outer dark + inner heat-blued)
  const outerPetalGeo = new THREE.BoxGeometry(outerR * 0.48, 0.038, length * 0.56);
  const innerPetalGeo = new THREE.BoxGeometry(outerR * 0.44, 0.032, length * 0.62);
  for (let i = 0; i < petalCount; i++) {
    const a = (i / petalCount) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.rotation.z = a;
    const isOuter = i % 2 === 0;
    const petal = new THREE.Mesh(
      isOuter ? outerPetalGeo : innerPetalGeo,
      isOuter ? mat.panelMetal : mat.nozzleHeat
    );
    petal.position.set(0, outerR * (isOuter ? 0.87 : 0.81), -length * (isOuter ? 0.20 : 0.24));
    petal.rotation.x = isOuter ? 0.16 : 0.20; // crisp converging nozzle profile
    pivot.add(petal);
    group.add(pivot);
  }

  // Dark soot-charred inner exhaust liner barrel
  const linerGeo = new THREE.CylinderGeometry(outerR * 0.77, outerR * 0.65, length * 0.74, 14, 1, true);
  linerGeo.rotateX(Math.PI / 2);
  const liner = new THREE.Mesh(linerGeo, mat.exhaustInterior);
  liner.position.z = -length * 0.04;
  group.add(liner);

  // Recessed turbine stator fan & flameholder bullet cone
  const statorFan = buildTurbineFan(mat, outerR * 0.68, 10, 0.10, null);
  statorFan.position.z = length * 0.22;
  statorFan.rotation.y = Math.PI; // spinner points aft (-Z)
  group.add(statorFan);

  // Inner afterburner plasma injector ring + subtle hot throat rim
  const abRing = new THREE.Mesh(
    new THREE.TorusGeometry(outerR * 0.56, 0.038, 6, 16),
    accentMat
  );
  abRing.position.z = length * 0.10;
  group.add(abRing);

  const lipRing = new THREE.Mesh(
    new THREE.TorusGeometry(outerR * 0.72, 0.018, 6, 16),
    mat.nozzleHeat
  );
  lipRing.position.z = -length * 0.36;
  group.add(lipRing);

  return group;
}

/**
 * Adds a recessed ventral/lateral RCS attitude thruster block with twin ports.
 */
function makeRcsPod(mat, width = 0.22, height = 0.085, length = 0.32) {
  const g = new THREE.Group();
  const housing = new THREE.Mesh(new THREE.BoxGeometry(width, height, length), mat.panelMetal);
  g.add(housing);
  const portGeo = new THREE.CylinderGeometry(0.024, 0.032, 0.036, 6);
  const portF = new THREE.Mesh(portGeo, mat.exhaustInterior);
  portF.position.set(0, -height * 0.44, length * 0.24);
  g.add(portF);
  const portB = portF.clone();
  portB.position.z = -length * 0.24;
  g.add(portB);
  return g;
}

/**
 * Shared unit-length local-space exhaust geometries (base strictly at z = 0,
 * apex strictly straight aft at z = -1.0) so scaling Z stretches cleanly along
 * the nozzle axis with zero detachment or sideways drift!
 */
let _unitOuterConeGeo = null;
let _unitMidConeGeo = null;
let _unitCoreConeGeo = null;
let _machDiamondGeo = null;
let _machRingGeo = null;

function getLocalExhaustGeos() {
  if (!_unitOuterConeGeo) {
    _unitOuterConeGeo = new THREE.ConeGeometry(0.32, 1.0, 14, 1, true);
    _unitOuterConeGeo.rotateX(-Math.PI / 2);
    _unitOuterConeGeo.translate(0, 0, -0.5);
  }
  if (!_unitMidConeGeo) {
    _unitMidConeGeo = new THREE.ConeGeometry(0.22, 0.84, 12, 1, true);
    _unitMidConeGeo.rotateX(-Math.PI / 2);
    _unitMidConeGeo.translate(0, 0, -0.42);
  }
  if (!_unitCoreConeGeo) {
    _unitCoreConeGeo = new THREE.ConeGeometry(0.15, 1.0, 10, 1, false);
    _unitCoreConeGeo.rotateX(-Math.PI / 2);
    _unitCoreConeGeo.translate(0, 0, -0.5);
  }
  if (!_machDiamondGeo) {
    _machDiamondGeo = new THREE.OctahedronGeometry(0.13, 0);
    _machDiamondGeo.scale(1.0, 1.0, 0.58);
  }
  if (!_machRingGeo) {
    _machRingGeo = new THREE.TorusGeometry(0.175, 0.018, 6, 14);
  }
  return {
    outer: _unitOuterConeGeo,
    mid: _unitMidConeGeo,
    core: _unitCoreConeGeo,
    diamond: _machDiamondGeo,
    ring: _machRingGeo,
  };
}

/**
 * Builds a layered ship-locked local-space plasma exhaust assembly pointing
 * strictly straight aft along -Z. Marked with userData.exhaustCone,
 * userData.exhaustCore, and userData.noMerge = true so mesh mergers never
 * collapse it and ship-system.js drives its scale/color directly!
 *
 * NOTE: Deliberately avoids "plume" in child .name so ship-system.js keeps
 * our layered cones & Mach-diamond rings visible!
 */
function buildLocalExhaustPair(outerColorHex, coreColorHex, midColorHex, offsetX = 0, radiusMult = 1.0, initLen = 1.45, nameSuffix = '') {
  const geos = getLocalExhaustGeos();

  const outerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(outerColorHex),
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const midMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(midColorHex),
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const coreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(coreColorHex),
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const machMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ffffff'),
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(coreColorHex),
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Outer translucent plasma cone (base at z=0, apex straight aft at z=-1)
  const cone = new THREE.Mesh(geos.outer, outerMat);
  cone.name = `exhaustCone${nameSuffix}`;
  cone.position.set(offsetX, 0, 0);
  cone.rotation.set(0, 0, 0);
  cone.scale.set(radiusMult, radiusMult, initLen);
  cone.userData.exhaustCone = true;
  cone.userData.noMerge = true;

  // Inner mid-plasma volumetric sheath (child of cone -> scales seamlessly!)
  const midCone = new THREE.Mesh(geos.mid, midMat);
  midCone.name = `exhaustSheath${nameSuffix}`;
  midCone.userData.exhaustCone = true;
  midCone.userData.noMerge = true;
  cone.add(midCone);

  // Hot white-plasma inner core cone (base at z=0, apex straight aft at z=-1)
  const core = new THREE.Mesh(geos.core, coreMat);
  core.name = `exhaustCore${nameSuffix}`;
  core.position.set(offsetX, 0, 0);
  core.rotation.set(0, 0, 0);
  core.scale.set(radiusMult * 0.78, radiusMult * 0.78, initLen * 0.68);
  core.userData.exhaustCore = true;
  core.userData.noMerge = true;

  // Mach-diamond shock cones + coaxial compression rings inside core!
  const machStations = [
    { z: -0.20, dScale: 1.05, rScale: 1.08 },
    { z: -0.45, dScale: 0.82, rScale: 0.86 },
    { z: -0.70, dScale: 0.56, rScale: 0.62 },
  ];
  for (let i = 0; i < machStations.length; i++) {
    const st = machStations[i];
    const diamond = new THREE.Mesh(geos.diamond, machMat);
    diamond.name = `machDiamond${nameSuffix}_${i + 1}`;
    diamond.position.set(0, 0, st.z);
    diamond.scale.set(st.dScale, st.dScale, st.dScale);
    diamond.userData.exhaustCore = true;
    diamond.userData.noMerge = true;
    core.add(diamond);

    const ring = new THREE.Mesh(geos.ring, ringMat);
    ring.name = `machRing${nameSuffix}_${i + 1}`;
    ring.position.set(0, 0, st.z + 0.03);
    ring.scale.set(st.rScale, st.rScale, 1.0);
    ring.userData.exhaustCore = true;
    ring.userData.noMerge = true;
    core.add(ring);
  }

  return { cone, core };
}

/**
 * Factory: Viper-Mk4 Personal Stealth Interceptor (6.4 x 7.2 x 2.35 m).
 * Includes full 1P HOTAS + 3-MFD cockpit interior, multi-rib reflective canopy,
 * recessed DSI intakes w/ turbine fans, belly weapon bays, glowing wingtip
 * formation strobes, sleeker 28° canted twin tails, dual-layer vectored petal
 * nozzles w/ ship-locked Mach-diamond exhaust, and hydraulic landing skids.
 */
export function createPersonalShipModel(materials = null, accentColor = PALETTE.vanguard.cyan) {
  const mat = materials || createMaterialsLib(THREE);
  const accentMat = mat.getAccentGlow(accentColor, 1.55);
  const accentArmor = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentColor),
    emissive: new THREE.Color(accentColor),
    emissiveIntensity: 0.22,
    roughness: 0.34,
    metalness: 0.38,
  });
  const navRed = mat.getAccentGlow('#ef4444', 1.8);
  const navGreen = mat.getAccentGlow('#22c55e', 1.8);
  const strobeWhite = mat.getAccentGlow('#f0f9ff', 2.0);
  const cautionAmber = mat.getAccentGlow('#f59e0b', 1.5);

  // Richer reflective smoked aerospace canopy glass (cloned so enemy glass untouched)
  const viperCanopyMat = mat.canopyGlass && mat.canopyGlass.clone
    ? mat.canopyGlass.clone()
    : mat.canopyGlass;
  if (viperCanopyMat && viperCanopyMat.isMeshStandardMaterial) {
    viperCanopyMat.color.set('#164e63');
    viperCanopyMat.emissive.set('#0e7490');
    viperCanopyMat.emissiveIntensity = 0.26;
    viperCanopyMat.roughness = 0.05;
    viperCanopyMat.metalness = 0.94;
    viperCanopyMat.opacity = 0.42;
  }

  const root = new THREE.Group();
  root.name = 'root';
  root.userData = {
    shipType: 'viper_mk4',
    forwardAxis: '+Z',
    dimensions: DIMENSIONS.viperMk4,
    accentColor,
  };

  // ---------------------------------------------------------------------------
  // 1. SLEEK LOFTED BLENDED STEALTH-CHINE FUSELAGE (F-22 / F-35 lines)
  // ---------------------------------------------------------------------------
  const mainBodyGeo = makeLoftedChineGeo([
    { z: -2.62, hw: 1.24, top: 1.22, bot: 0.56, chineY: 0.84, deckW: 0.88, botW: 0.96, shoulderY: 1.12, shoulderW: 1.10 },
    { z: -1.78, hw: 1.44, top: 1.32, bot: 0.52, chineY: 0.82, deckW: 0.72, botW: 0.98, shoulderY: 1.16, shoulderW: 1.16 },
    { z: -0.60, hw: 1.52, top: 1.30, bot: 0.50, chineY: 0.80, deckW: 0.62, botW: 0.98, shoulderY: 1.14, shoulderW: 1.12 },
    { z:  0.42, hw: 1.42, top: 1.24, bot: 0.52, chineY: 0.80, deckW: 0.58, botW: 0.88, shoulderY: 1.10, shoulderW: 1.00 },
    { z:  1.12, hw: 1.18, top: 1.10, bot: 0.58, chineY: 0.80, deckW: 0.52, botW: 0.72, shoulderY: 1.00, shoulderW: 0.84 },
    { z:  1.65, hw: 0.92, top: 0.96, bot: 0.64, chineY: 0.79, deckW: 0.42, botW: 0.54, shoulderY: 0.90, shoulderW: 0.66 },
  ]);
  const mainBody = new THREE.Mesh(mainBodyGeo, mat.vanguardCeramic);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  root.add(mainBody);

  // Subtle dark twin-engine nacelle humps sculpted over aft deck
  const humpGeo = makeLoftedChineGeo([
    { z: -2.60, hw: 0.46, top: 1.42, bot: 0.96, chineY: 1.14, deckW: 0.28, botW: 0.40, shoulderY: 1.34, shoulderW: 0.38 },
    { z: -1.70, hw: 0.48, top: 1.48, bot: 0.98, chineY: 1.16, deckW: 0.30, botW: 0.42, shoulderY: 1.38, shoulderW: 0.40 },
    { z: -0.78, hw: 0.36, top: 1.34, bot: 1.00, chineY: 1.14, deckW: 0.20, botW: 0.30, shoulderY: 1.26, shoulderW: 0.28 },
  ]);
  const humpL = new THREE.Mesh(humpGeo, mat.shipArmor);
  humpL.position.x = -0.66;
  humpL.castShadow = true;
  root.add(humpL);
  const humpR = new THREE.Mesh(humpGeo, mat.shipArmor);
  humpR.position.x = 0.66;
  humpR.castShadow = true;
  root.add(humpR);

  // Central dorsal spine avionics ridge, refueling hatch & subtle panel trim strips
  const spineGeo = makeLoftedChineGeo([
    { z: -2.62, hw: 0.28, top: 1.46, bot: 1.18, chineY: 1.32, deckW: 0.16, botW: 0.26, shoulderY: 1.42, shoulderW: 0.22 },
    { z: -1.55, hw: 0.36, top: 1.56, bot: 1.22, chineY: 1.36, deckW: 0.22, botW: 0.32, shoulderY: 1.50, shoulderW: 0.28 },
    { z: -0.92, hw: 0.44, top: 1.50, bot: 1.22, chineY: 1.34, deckW: 0.28, botW: 0.38, shoulderY: 1.45, shoulderW: 0.36 },
  ]);
  const spine = new THREE.Mesh(spineGeo, mat.vanguardCeramicDark);
  spine.castShadow = true;
  root.add(spine);

  const refuelHatch = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.036, 0.42), mat.panelMetal);
  refuelHatch.position.set(0, 1.57, -1.52);
  root.add(refuelHatch);
  const refuelTrim = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.018, 0.045), cautionAmber);
  refuelTrim.position.set(0, 1.575, -1.30);
  root.add(refuelTrim);
  const spineStripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.038, 1.05), accentArmor);
  spineStripe.position.set(0, 1.52, -2.18);
  root.add(spineStripe);
  const spineGlowSlit = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.025, 0.92), accentMat);
  spineGlowSlit.position.set(0, 1.545, -2.18);
  root.add(spineGlowSlit);

  // Dorsal panel trim strips & aft decoy flare dispensers
  const dorsalTrimGeo = new THREE.BoxGeometry(0.055, 0.022, 1.42);
  const dtL = new THREE.Mesh(dorsalTrimGeo, mat.shipArmorDark);
  dtL.position.set(-0.42, 1.46, -1.78);
  dtL.rotation.y = 0.04;
  root.add(dtL);
  const dtR = new THREE.Mesh(dorsalTrimGeo, mat.shipArmorDark);
  dtR.position.set(0.42, 1.46, -1.78);
  dtR.rotation.y = -0.04;
  root.add(dtR);

  // Aft dorsal white anti-collision strobe light
  const tailStrobe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, 0.14), strobeWhite);
  tailStrobe.position.set(0, 1.48, -2.56);
  root.add(tailStrobe);

  // Forward sculpted cockpit cheek shoulders (blending canopy into fuselage chines)
  const cheekGeo = new THREE.BoxGeometry(0.40, 0.28, 1.55);
  const cheekL = new THREE.Mesh(cheekGeo, mat.shipArmor);
  cheekL.position.set(-0.70, 1.08, 0.56);
  cheekL.rotation.set(0.10, -0.20, 0.26);
  cheekL.castShadow = true;
  root.add(cheekL);
  const cheekR = new THREE.Mesh(cheekGeo, mat.shipArmor);
  cheekR.position.set(0.70, 1.08, 0.56);
  cheekR.rotation.set(0.10, 0.20, -0.26);
  cheekR.castShadow = true;
  root.add(cheekR);

  // ---------------------------------------------------------------------------
  // 2. CRISPER OGIVE RADOME NOSE + BLENDED CHINES + CHIN EOTS SENSOR
  // ---------------------------------------------------------------------------
  const noseGeo = makeOgiveNoseGeo(0.88, 2.55, 16);
  noseGeo.scale(1.12, 0.40, 1.0);
  const nose = new THREE.Mesh(noseGeo, mat.vanguardCeramic);
  nose.position.set(0, 0.80, 1.08);
  nose.rotation.x = 0.025;
  nose.castShadow = true;
  root.add(nose);

  // Crisp dark stealth RAM radar radome tip
  const radomeGeo = makeOgiveNoseGeo(0.43, 0.86, 14);
  radomeGeo.scale(1.10, 0.40, 1.0);
  const radome = new THREE.Mesh(radomeGeo, mat.shipArmorDark);
  radome.position.set(0, 0.78, 2.86);
  radome.rotation.x = 0.025;
  root.add(radome);

  // Metallic radome collar seam ring
  const radomeCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.016, 6, 16).scale(1.10, 0.42, 1.0),
    mat.panelMetal
  );
  radomeCollar.position.set(0, 0.785, 2.85);
  root.add(radomeCollar);

  // Fine brushed-titanium pitot probe
  const pitot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.017, 0.30, 6).rotateX(Math.PI / 2),
    mat.titanium
  );
  pitot.position.set(0, 0.76, 3.80);
  root.add(pitot);

  // Matte anti-glare dorsal strip & crisp forward accent trim line
  const glareStrip = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.032, 1.44), mat.tacticalPolymer);
  glareStrip.position.set(0, 1.05, 1.54);
  glareStrip.rotation.x = 0.145;
  root.add(glareStrip);

  const noseAccent = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 1.58), accentMat);
  noseAccent.position.set(0, 0.995, 2.02);
  noseAccent.rotation.x = 0.135;
  root.add(noseAccent);

  // Chin Electro-Optical Targeting System (EOTS) stealth sapphire prism pod
  const eotsHousing = new THREE.Mesh(
    new THREE.ConeGeometry(0.13, 0.32, 4).rotateX(Math.PI / 2).scale(1.15, 0.68, 1.0),
    mat.shipArmorDark
  );
  eotsHousing.position.set(0, 0.56, 2.28);
  root.add(eotsHousing);
  const eotsLens = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.068, 0).scale(1.0, 0.72, 1.25),
    viperCanopyMat
  );
  eotsLens.position.set(0, 0.55, 2.40);
  root.add(eotsLens);

  // Razor-sharp blended forward LERX chines (joining radome to side intakes)
  const chineR = makeWingGeo([
    [0.44, 2.66],
    [1.22, 1.24],
    [1.56, 0.24],
    [0.78, 0.24],
  ], 0.065, 0.018);
  const chineMeshR = new THREE.Mesh(chineR, mat.vanguardCeramicDark);
  chineMeshR.position.set(0, 0.79, 0);
  root.add(chineMeshR);

  const chineL = makeWingGeo([
    [-0.44, 2.66],
    [-0.78, 0.24],
    [-1.56, 0.24],
    [-1.22, 1.24],
  ], 0.065, 0.018);
  const chineMeshL = new THREE.Mesh(chineL, mat.vanguardCeramicDark);
  chineMeshL.position.set(0, 0.79, 0);
  root.add(chineMeshL);

  // Subtle glowing chine marker strip along forward shoulders
  const chineTrimGeo = new THREE.BoxGeometry(0.032, 0.018, 0.92);
  const ctL = new THREE.Mesh(chineTrimGeo, accentMat);
  ctL.position.set(-1.12, 0.85, 1.38);
  ctL.rotation.set(0.04, 0.44, 0);
  root.add(ctL);
  const ctR = new THREE.Mesh(chineTrimGeo, accentMat);
  ctR.position.set(1.12, 0.85, 1.38);
  ctR.rotation.set(0.04, -0.44, 0);
  root.add(ctR);

  // ---------------------------------------------------------------------------
  // 3. DEEPER RECESSED DSI SIDE INTAKES WITH DARK TURBINE FAN DEPTH
  // ---------------------------------------------------------------------------
  function buildIntake(sideSign) {
    const g = new THREE.Group();

    // Outer swept caret cowl fairing (sculpted chamfer look)
    const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.62, 3.22), mat.vanguardSlate);
    cowl.position.set(sideSign * 1.28, 0.80, -0.82);
    cowl.rotation.z = sideSign * -0.14;
    cowl.castShadow = true;
    g.add(cowl);

    // Side RAM trim panel strip along outer nacelle cheek
    const cheekTrim = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 2.35), mat.shipArmorDark);
    cheekTrim.position.set(sideSign * 1.66, 0.82, -0.78);
    cheekTrim.rotation.z = sideSign * -0.14;
    g.add(cheekTrim);

    // Caret-swept overhanging upper intake lip (F-22 stealth bite)
    const upperLip = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.085, 0.72), mat.shipArmor);
    upperLip.position.set(sideSign * 1.26, 1.10, 0.90);
    upperLip.rotation.set(0.10, sideSign * -0.24, sideSign * -0.14);
    g.add(upperLip);

    // Outer intake cheek lip & beveled lower chin scoop
    const sideLip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.58, 0.66), mat.shipArmor);
    sideLip.position.set(sideSign * 1.64, 0.80, 0.84);
    sideLip.rotation.set(0.08, sideSign * -0.16, sideSign * -0.14);
    g.add(sideLip);

    const lowerLip = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.075, 0.52), mat.shipArmorDark);
    lowerLip.position.set(sideSign * 1.26, 0.51, 0.82);
    lowerLip.rotation.set(-0.08, sideSign * -0.18, sideSign * -0.14);
    g.add(lowerLip);

    // Deep recessed matte-dark S-duct tunnel cavity
    const ductInner = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.48, 0.92), mat.exhaustInterior);
    ductInner.position.set(sideSign * 1.26, 0.79, 0.46);
    ductInner.rotation.z = sideSign * -0.14;
    g.add(ductInner);

    // Real angled dark turbine compressor fan recessed deep inside intake!
    const intakeFan = buildTurbineFan(mat, 0.24, 10, 0.09, accentMat);
    intakeFan.position.set(sideSign * 1.28, 0.79, 0.34);
    intakeFan.rotation.z = sideSign * -0.14;
    g.add(intakeFan);

    // DSI compression bump + vertical swept splitter plate vane
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.48, 0.48), mat.panelMetal);
    splitter.position.set(sideSign * 0.96, 0.79, 0.92);
    splitter.rotation.y = sideSign * 0.16;
    g.add(splitter);

    const dsiBump = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 8).scale(0.62, 0.96, 1.72),
      mat.shipArmorDark
    );
    dsiBump.position.set(sideSign * 0.92, 0.80, 1.00);
    g.add(dsiBump);

    // Recessed dorsal engine bypass louver vents with slatted ribs
    const ventBay = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.042, 0.48), mat.exhaustInterior);
    ventBay.position.set(sideSign * 1.28, 1.125, -0.34);
    ventBay.rotation.z = sideSign * -0.14;
    g.add(ventBay);
    for (let k = -1; k <= 1; k++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.02, 0.05), mat.panelMetal);
      slat.position.set(sideSign * 1.28, 1.14, -0.34 + k * 0.13);
      slat.rotation.set(0.32, 0, sideSign * -0.14);
      g.add(slat);
    }

    return g;
  }
  root.add(buildIntake(-1));
  root.add(buildIntake(1));

  // ---------------------------------------------------------------------------
  // 4. RECESSED BELLY WEAPON BAYS (stealth door seams + recessed lip frames)
  // ---------------------------------------------------------------------------
  const bellyBayGroup = new THREE.Group();
  bellyBayGroup.name = 'bellyWeaponBays';
  for (const bx of [-0.46, 0.46]) {
    // Dark recessed bay pocket trim frame
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.036, 1.88), mat.exhaustInterior);
    frame.position.set(bx, 0.50, -0.45);
    bellyBayGroup.add(frame);

    // Twin closed saw-tooth stealth bay doors slightly inset
    const doorGeo = new THREE.BoxGeometry(0.28, 0.028, 1.80);
    const doorL = new THREE.Mesh(doorGeo, mat.vanguardCeramicDark);
    doorL.position.set(bx - 0.15, 0.495, -0.45);
    bellyBayGroup.add(doorL);
    const doorR = new THREE.Mesh(doorGeo, mat.vanguardCeramicDark);
    doorR.position.set(bx + 0.15, 0.495, -0.45);
    bellyBayGroup.add(doorR);

    // Subtle metallic hinge strip & hazard stencil tick
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.032, 1.78), mat.panelMetal);
    seam.position.set(bx, 0.49, -0.45);
    bellyBayGroup.add(seam);
  }
  root.add(bellyBayGroup);

  // ---------------------------------------------------------------------------
  // 5. PLANFORM-ALIGNED SWEPT WINGS + PANEL TRIM + PYLONS + GLOWING STROBES
  // (Total span = 6.40 m: x from -3.20 to +3.20)
  // ---------------------------------------------------------------------------
  const wingRGeo = makeWingGeo([
    [1.24, 0.64],
    [3.12, -1.32],
    [3.12, -2.02],
    [1.18, -2.54],
  ], 0.125, 0.030);
  const wingR = new THREE.Mesh(wingRGeo, mat.shipArmor);
  wingR.position.set(0, 0.74, 0);
  wingR.rotation.z = -0.045;
  wingR.castShadow = true;
  wingR.receiveShadow = true;
  root.add(wingR);

  const wingLGeo = makeWingGeo([
    [-1.24, 0.64],
    [-1.18, -2.54],
    [-3.12, -2.02],
    [-3.12, -1.32],
  ], 0.125, 0.030);
  const wingL = new THREE.Mesh(wingLGeo, mat.shipArmor);
  wingL.position.set(0, 0.74, 0);
  wingL.rotation.z = 0.045;
  wingL.castShadow = true;
  wingL.receiveShadow = true;
  root.add(wingL);

  // Leading-edge dark RAM slat trim & trailing-edge flaperons + actuator pods
  const leSlatGeo = new THREE.BoxGeometry(2.60, 0.072, 0.14);
  const slatL = new THREE.Mesh(leSlatGeo, mat.shipArmorDark);
  slatL.position.set(-2.16, 0.72, -0.32);
  slatL.rotation.set(0, 0.79, 0.045);
  root.add(slatL);
  const slatR = new THREE.Mesh(leSlatGeo, mat.shipArmorDark);
  slatR.position.set(2.16, 0.72, -0.32);
  slatR.rotation.set(0, -0.79, -0.045);
  root.add(slatR);

  const flapGeo = new THREE.BoxGeometry(1.56, 0.068, 0.25);
  const flapL = new THREE.Mesh(flapGeo, mat.panelMetal);
  flapL.position.set(-2.12, 0.68, -2.26);
  flapL.rotation.set(0, -0.24, 0.045);
  root.add(flapL);
  const flapR = new THREE.Mesh(flapGeo, mat.panelMetal);
  flapR.position.set(2.12, 0.68, -2.26);
  flapR.rotation.set(0, 0.24, -0.045);
  root.add(flapR);

  // Crisp subtle squadron livery chevrons & wing-root panel trim strips
  const stripeGeo = new THREE.BoxGeometry(1.50, 0.024, 0.20);
  const wsL = new THREE.Mesh(stripeGeo, accentArmor);
  wsL.position.set(-2.14, 0.80, -1.24);
  wsL.rotation.set(0, 0.78, 0.045);
  root.add(wsL);
  const wsR = new THREE.Mesh(stripeGeo, accentArmor);
  wsR.position.set(2.14, 0.80, -1.24);
  wsR.rotation.set(0, -0.78, -0.045);
  root.add(wsR);

  const rootTrimGeo = new THREE.BoxGeometry(0.14, 0.022, 2.05);
  const rtL = new THREE.Mesh(rootTrimGeo, mat.vanguardCeramicDark);
  rtL.position.set(-1.58, 0.83, -1.04);
  rtL.rotation.z = 0.045;
  root.add(rtL);
  const rtR = new THREE.Mesh(rootTrimGeo, mat.vanguardCeramicDark);
  rtR.position.set(1.58, 0.83, -1.04);
  rtR.rotation.z = -0.045;
  root.add(rtR);

  // Flaperon hydraulic actuator fairings under wings
  const fairGeo = new THREE.BoxGeometry(0.08, 0.08, 0.44);
  for (const fx of [-2.42, -1.78, 1.78, 2.42]) {
    const fairing = new THREE.Mesh(fairGeo, mat.shipArmorDark);
    fairing.position.set(fx, 0.61, -2.08);
    root.add(fairing);
  }

  // Wingtip launch rails (named wingTipL / wingTipR for animator-vehicles.js & pass4-polish.js!)
  function buildWingtipRail(sideSign, name, navMat) {
    const railGroup = new THREE.Group();
    railGroup.name = name;
    railGroup.position.set(sideSign * 3.16, 0.61, -1.68);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 1.54), mat.panelMetal);
    railGroup.add(rail);

    const missileBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.048, 1.24, 10).rotateX(Math.PI / 2),
      mat.matteCeramic
    );
    missileBody.position.set(sideSign * 0.078, 0.0, 0.08);
    railGroup.add(missileBody);

    const seekerTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.048, 0.20, 10).rotateX(Math.PI / 2),
      mat.shipArmorDark
    );
    seekerTip.position.set(sideSign * 0.078, 0.0, 0.80);
    railGroup.add(seekerTip);

    // Subtle cruciform missile tail fins
    const mFinGeo = new THREE.BoxGeometry(0.18, 0.018, 0.16);
    const mfH = new THREE.Mesh(mFinGeo, mat.shipArmorDark);
    mfH.position.set(sideSign * 0.078, 0.0, -0.44);
    railGroup.add(mfH);
    const mfV = new THREE.Mesh(mFinGeo, mat.shipArmorDark);
    mfV.rotation.z = Math.PI / 2;
    mfV.position.set(sideSign * 0.078, 0.0, -0.44);
    railGroup.add(mfV);

    // Colored nav beacon + crisp white anti-collision wingtip formation strobe!
    const navBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.056, 0.18), navMat);
    navBeacon.position.set(0, 0.075, 0.44);
    railGroup.add(navBeacon);

    const formationStrobe = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.048, 0.12), strobeWhite);
    formationStrobe.position.set(0, 0.072, -0.52);
    railGroup.add(formationStrobe);

    // Subtle glowing wingtip edge formation strip
    const tipGlow = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.036, 0.82), accentMat);
    tipGlow.position.set(sideSign * 0.056, 0.0, -0.06);
    railGroup.add(tipGlow);

    return railGroup;
  }
  root.add(buildWingtipRail(-1, 'wingTipL', navRed));
  root.add(buildWingtipRail(1, 'wingTipR', navGreen));

  // Underwing low-profile stealth weapon / sensor pylons + ordnance
  for (const px of [-2.22, -1.72, 1.72, 2.22]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.23, 0.76), mat.shipArmorDark);
    pylon.position.set(px, 0.56, -1.32);
    root.add(pylon);
    const pod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.054, 0.054, 1.02, 8).rotateX(Math.PI / 2),
      Math.abs(px) > 1.9 ? mat.vanguardCeramicDark : mat.tacticalPolymer
    );
    pod.position.set(px, 0.41, -1.24);
    root.add(pod);
    const podNose = new THREE.Mesh(
      new THREE.ConeGeometry(0.054, 0.18, 8).rotateX(Math.PI / 2),
      mat.panelMetal
    );
    podNose.position.set(px, 0.41, -0.64);
    root.add(podNose);
  }

  // ---------------------------------------------------------------------------
  // 6. SLEEKER TWIN OUTWARD-CANTED FINS (28° / 0.49 rad) + STABILATORS
  // ---------------------------------------------------------------------------
  const tailGeo = makeFinGeo([
    [-2.62, 0.0],
    [-1.34, 0.0],
    [-2.20, 1.24],
    [-2.86, 1.24],
  ], 0.070, 0.020);

  const tailL = new THREE.Mesh(tailGeo, mat.vanguardSlate);
  tailL.position.set(-1.04, 1.08, 0);
  tailL.rotation.z = 0.49;
  tailL.castShadow = true;
  root.add(tailL);

  const tailR = new THREE.Mesh(tailGeo, mat.vanguardSlate);
  tailR.position.set(1.04, 1.08, 0);
  tailR.rotation.z = -0.49;
  tailR.castShadow = true;
  root.add(tailR);

  // Leading-edge dark RAM cuffs + crisp glowing fin tip trim
  const finEdgeGeo = new THREE.BoxGeometry(0.088, 1.28, 0.085);
  const feL = new THREE.Mesh(finEdgeGeo, mat.shipArmorDark);
  feL.position.set(-1.32, 1.62, -1.78);
  feL.rotation.set(-0.62, 0, 0.49);
  root.add(feL);
  const feR = new THREE.Mesh(finEdgeGeo, mat.shipArmorDark);
  feR.position.set(1.32, 1.62, -1.78);
  feR.rotation.set(-0.62, 0, -0.49);
  root.add(feR);

  // Tail root fairings & twin formation beacon caps
  const tailRootGeo = new THREE.BoxGeometry(0.24, 0.22, 1.48);
  const trL = new THREE.Mesh(tailRootGeo, mat.shipArmorDark);
  trL.position.set(-1.02, 1.13, -2.02);
  root.add(trL);
  const trR = trL.clone();
  trR.position.x = 1.02;
  root.add(trR);

  const tailBeaconGeo = new THREE.BoxGeometry(0.068, 0.062, 0.18);
  const tbL = new THREE.Mesh(tailBeaconGeo, navRed);
  tbL.position.set(-1.64, 2.20, -2.52);
  root.add(tbL);
  const tbR = new THREE.Mesh(tailBeaconGeo, navGreen);
  tbR.position.set(1.64, 2.20, -2.52);
  root.add(tbR);

  // All-moving horizontal stabilators with root pivot cuffs
  const elevRGeo = makeWingGeo([
    [1.10, -2.42],
    [2.26, -3.06],
    [2.26, -3.42],
    [1.10, -3.52],
  ], 0.072, 0.018);
  const elevR = new THREE.Mesh(elevRGeo, mat.shipArmorDark);
  elevR.position.set(0, 0.80, 0);
  elevR.castShadow = true;
  root.add(elevR);

  const elevLGeo = makeWingGeo([
    [-1.10, -2.42],
    [-1.10, -3.52],
    [-2.26, -3.42],
    [-2.26, -3.06],
  ], 0.072, 0.018);
  const elevL = new THREE.Mesh(elevLGeo, mat.shipArmorDark);
  elevL.position.set(0, 0.80, 0);
  elevL.castShadow = true;
  root.add(elevL);

  const elevTipTrimGeo = new THREE.BoxGeometry(0.04, 0.032, 0.36);
  const etL = new THREE.Mesh(elevTipTrimGeo, mat.panelMetal);
  etL.position.set(-2.26, 0.82, -3.24);
  root.add(etL);
  const etR = new THREE.Mesh(elevTipTrimGeo, mat.panelMetal);
  etR.position.set(2.26, 0.82, -3.24);
  root.add(etR);

  // ---------------------------------------------------------------------------
  // 7. RICHER 1P COCKPIT INTERIOR (Sculpted coaming, 3 MFDs, HOTAS, caution pips)
  // Visible cleanly from cockpitSeat = [0, 1.38, -0.55] facing +Z!
  // ---------------------------------------------------------------------------
  const cockpitInterior = new THREE.Group();
  cockpitInterior.name = 'cockpitInterior';
  root.add(cockpitInterior);

  // Matte-carbon recessed cockpit tub floor & angled armored side consoles
  const tub = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.16, 1.92), mat.tacticalPolymer);
  tub.position.set(0, 1.02, -0.35);
  cockpitInterior.add(tub);

  const consoleSideGeo = new THREE.BoxGeometry(0.22, 0.24, 1.50);
  const consoleL = new THREE.Mesh(consoleSideGeo, mat.tacticalPolymer);
  consoleL.position.set(-0.46, 1.12, -0.26);
  cockpitInterior.add(consoleL);
  const consoleR = consoleL.clone();
  consoleR.position.x = 0.46;
  cockpitInterior.add(consoleR);

  // Subtle backlit console switch strips along left/right cockpit sidewalls
  const stripGeo = new THREE.BoxGeometry(0.09, 0.016, 0.56);
  const stripL = new THREE.Mesh(stripGeo, accentArmor);
  stripL.position.set(-0.44, 1.246, -0.44);
  cockpitInterior.add(stripL);
  const stripR = new THREE.Mesh(stripGeo, accentArmor);
  stripR.position.set(0.44, 1.246, -0.44);
  cockpitInterior.add(stripR);

  // Sculpted wrap-around instrument coaming / anti-glare shield
  const glareShield = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.11, 0.46), mat.tacticalPolymer);
  glareShield.position.set(0, 1.385, 0.47);
  glareShield.rotation.x = 0.18;
  cockpitInterior.add(glareShield);
  const glareLip = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.044, 6, 16, Math.PI), mat.tacticalPolymer);
  glareLip.position.set(0, 1.305, 0.28);
  cockpitInterior.add(glareLip);

  // Tiny eyebrow master-caution & status annunciator pips facing pilot
  const pipGeo = new THREE.BoxGeometry(0.06, 0.022, 0.02);
  const pipWarn = new THREE.Mesh(pipGeo, cautionAmber);
  pipWarn.position.set(-0.24, 1.36, 0.26);
  cockpitInterior.add(pipWarn);
  const pipReady = new THREE.Mesh(pipGeo, navGreen);
  pipReady.position.set(0.24, 1.36, 0.26);
  cockpitInterior.add(pipReady);
  const pipLock = new THREE.Mesh(pipGeo, accentMat);
  pipLock.position.set(0.0, 1.365, 0.255);
  cockpitInterior.add(pipLock);

  // Dashboard housing backing block
  const dashBase = new THREE.Mesh(new THREE.BoxGeometry(1.00, 0.28, 0.34), mat.vanguardSlateDeep);
  dashBase.position.set(0, 1.18, 0.42);
  dashBase.rotation.x = -0.22;
  cockpitInterior.add(dashBase);

  // 3 ANGLED MFD SCREENS facing backward toward pilot eye at [0, 1.38, -0.55]
  const mfdBezelGeo = new THREE.BoxGeometry(0.32, 0.21, 0.032);
  const mfdCenterBezel = new THREE.Mesh(mfdBezelGeo, mat.metalDark);
  mfdCenterBezel.position.set(0, 1.21, 0.25);
  mfdCenterBezel.rotation.x = -0.34;
  cockpitInterior.add(mfdCenterBezel);

  const hudScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.18), mat.cockpitDisplay);
  hudScreen.position.set(0, 1.216, 0.231);
  hudScreen.rotation.order = 'YXZ';
  hudScreen.rotation.y = Math.PI;
  hudScreen.rotation.x = -0.34;
  cockpitInterior.add(hudScreen);

  const mfdLeftGroup = new THREE.Group();
  mfdLeftGroup.position.set(-0.33, 1.20, 0.20);
  mfdLeftGroup.rotation.order = 'YXZ';
  mfdLeftGroup.rotation.y = Math.PI - 0.36;
  mfdLeftGroup.rotation.x = -0.28;
  mfdLeftGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.19, 0.032), mat.metalDark));
  const mfdLeftScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.16), mat.mfdLeft);
  mfdLeftScreen.position.z = 0.018;
  mfdLeftGroup.add(mfdLeftScreen);
  cockpitInterior.add(mfdLeftGroup);

  const mfdRightGroup = new THREE.Group();
  mfdRightGroup.position.set(0.33, 1.20, 0.20);
  mfdRightGroup.rotation.order = 'YXZ';
  mfdRightGroup.rotation.y = Math.PI + 0.36;
  mfdRightGroup.rotation.x = -0.28;
  mfdRightGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.19, 0.032), mat.metalDark));
  const mfdRightScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.16), mat.mfdRight);
  mfdRightScreen.position.z = 0.018;
  mfdRightGroup.add(mfdRightScreen);
  cockpitInterior.add(mfdRightGroup);

  // Holographic wide-angle combiner glass + gun-sight reticle above glare shield
  const combinerFrame = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.020, 0.028), mat.metalDark);
  combinerFrame.position.set(0, 1.435, 0.48);
  cockpitInterior.add(combinerFrame);
  const combinerPostL = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.15, 0.018), mat.metalDark);
  combinerPostL.position.set(-0.16, 1.50, 0.49);
  combinerPostL.rotation.x = 0.16;
  cockpitInterior.add(combinerPostL);
  const combinerPostR = combinerPostL.clone();
  combinerPostR.position.x = 0.16;
  cockpitInterior.add(combinerPostR);

  const combinerPane = new THREE.Mesh(new THREE.PlaneGeometry(0.30, 0.18), mat.holoCyan);
  combinerPane.position.set(0, 1.50, 0.49);
  combinerPane.rotation.y = Math.PI;
  combinerPane.rotation.x = 0.16;
  cockpitInterior.add(combinerPane);
  const holoSight = new THREE.Mesh(new THREE.RingGeometry(0.055, 0.064, 18), mat.holoCyan);
  holoSight.position.set(0, 1.49, 0.48);
  holoSight.rotation.y = Math.PI;
  cockpitInterior.add(holoSight);
  const holoPip = new THREE.Mesh(new THREE.CircleGeometry(0.009, 8), mat.holoCyan);
  holoPip.position.set(0, 1.49, 0.48);
  holoPip.rotation.y = Math.PI;
  cockpitInterior.add(holoPip);

  // Left HOTAS Twin Split Throttle Quadrant
  const throttleTrack = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.32), mat.metalDark);
  throttleTrack.position.set(-0.44, 1.24, -0.02);
  cockpitInterior.add(throttleTrack);
  const throttleGripL = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.10, 0.09), mat.panelMetal);
  throttleGripL.position.set(-0.47, 1.30, 0.02);
  throttleGripL.rotation.x = -0.18;
  cockpitInterior.add(throttleGripL);
  const throttleGripR = throttleGripL.clone();
  throttleGripR.position.x = -0.41;
  cockpitInterior.add(throttleGripR);

  // Right Side-Stick Flight Controller
  const stickBase = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.06, 10), mat.metalDark);
  stickBase.position.set(0.42, 1.24, 0.02);
  cockpitInterior.add(stickBase);
  const stickGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.036, 0.20, 8), mat.tacticalPolymer);
  stickGrip.position.set(0.42, 1.34, 0.00);
  stickGrip.rotation.x = -0.14;
  cockpitInterior.add(stickGrip);
  const stickHead = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.07), mat.panelMetal);
  stickHead.position.set(0.42, 1.43, -0.01);
  cockpitInterior.add(stickHead);

  // Ejection seat back, shoulder bolsters, contoured headrest & hazard pull loop
  const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.58, 0.14), mat.tacticalPolymer);
  seatBack.position.set(0, 1.30, -1.04);
  seatBack.rotation.x = -0.20;
  cockpitInterior.add(seatBack);
  const bolsterGeo = new THREE.BoxGeometry(0.08, 0.44, 0.18);
  const bL = new THREE.Mesh(bolsterGeo, mat.vanguardSlateDeep);
  bL.position.set(-0.26, 1.34, -0.96);
  bL.rotation.x = -0.20;
  cockpitInterior.add(bL);
  const bR = bL.clone();
  bR.position.x = 0.26;
  cockpitInterior.add(bR);
  const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.20, 0.14), mat.vanguardSlateDeep);
  headrest.position.set(0, 1.62, -1.10);
  headrest.rotation.x = -0.18;
  cockpitInterior.add(headrest);
  const ejectLoop = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 6, 12), mat.hazardTrim);
  ejectLoop.position.set(0, 1.15, -0.22);
  ejectLoop.rotation.x = Math.PI / 2;
  cockpitInterior.add(ejectLoop);

  // ---------------------------------------------------------------------------
  // 8. CRISP MULTI-RIB FRAMED REFLECTIVE SMOKED GLASS CANOPY
  // ---------------------------------------------------------------------------
  const canopyGeo = new THREE.SphereGeometry(0.68, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54);
  canopyGeo.scale(0.84, 0.90, 2.30);
  const canopy = new THREE.Mesh(canopyGeo, viperCanopyMat);
  canopy.position.set(0, 1.24, -0.28);
  canopy.name = 'canopyGlass';
  root.add(canopy);

  // Perimeter canopy sill rails & metallic latch trim
  const sillGeo = new THREE.BoxGeometry(0.085, 0.072, 2.38);
  const sillL = new THREE.Mesh(sillGeo, mat.vanguardSlateDeep);
  sillL.position.set(-0.56, 1.24, -0.28);
  root.add(sillL);
  const sillR = sillL.clone();
  sillR.position.x = 0.56;
  root.add(sillR);

  // Multi-rib canopy frame arches: forward windscreen bow, mid rib & aft arch
  const archFwd = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.032, 6, 16, Math.PI), mat.vanguardSlateDeep);
  archFwd.position.set(0, 1.24, 0.36);
  archFwd.rotation.x = -0.34;
  root.add(archFwd);

  const archMid = new THREE.Mesh(new THREE.TorusGeometry(0.555, 0.024, 6, 16, Math.PI), mat.panelMetal);
  archMid.position.set(0, 1.26, -0.30);
  archMid.rotation.x = 0.04;
  root.add(archMid);

  const archAft = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.038, 6, 16, Math.PI), mat.vanguardSlateDeep);
  archAft.position.set(0, 1.26, -0.96);
  archAft.rotation.x = 0.24;
  root.add(archAft);

  // Sculpted forward A-pillars & central dorsal canopy ridge rib
  const pillarGeo = new THREE.BoxGeometry(0.042, 0.72, 0.042);
  const pillarL = new THREE.Mesh(pillarGeo, mat.vanguardSlateDeep);
  pillarL.position.set(-0.42, 1.46, 0.58);
  pillarL.rotation.set(0.66, 0.14, -0.26);
  root.add(pillarL);
  const pillarR = new THREE.Mesh(pillarGeo, mat.vanguardSlateDeep);
  pillarR.position.set(0.42, 1.46, 0.58);
  pillarR.rotation.set(0.66, -0.14, 0.26);
  root.add(pillarR);

  const canopySpineRib = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.032, 1.18), mat.vanguardSlateDeep);
  canopySpineRib.position.set(0, 1.83, -0.38);
  canopySpineRib.rotation.x = -0.06;
  root.add(canopySpineRib);

  // ---------------------------------------------------------------------------
  // 9. VENTRAL & LATERAL RCS THRUSTER PODS
  // ---------------------------------------------------------------------------
  const rcsFL = makeRcsPod(mat);
  rcsFL.position.set(-0.92, 0.60, 1.16);
  root.add(rcsFL);
  const rcsFR = makeRcsPod(mat);
  rcsFR.position.set(0.92, 0.60, 1.16);
  root.add(rcsFR);
  const rcsAL = makeRcsPod(mat, 0.26, 0.085, 0.36);
  rcsAL.position.set(-1.38, 0.58, -1.96);
  root.add(rcsAL);
  const rcsAR = makeRcsPod(mat, 0.26, 0.085, 0.36);
  rcsAR.position.set(1.38, 0.58, -1.96);
  root.add(rcsAR);

  // ---------------------------------------------------------------------------
  // 10. TWIN NOSE BLASTERS (exact muzzle offsets from DIMENSIONS.viperMk4!)
  // ---------------------------------------------------------------------------
  const [mLx, mLy, mLz] = DIMENSIONS.viperMk4.muzzleLeft;
  const [mRx, mRy, mRz] = DIMENSIONS.viperMk4.muzzleRight;
  const gunFairingGeo = new THREE.BoxGeometry(0.20, 0.20, 1.42);
  const barrelGeo = new THREE.CylinderGeometry(0.035, 0.047, 1.28, 8).rotateX(Math.PI / 2);
  const muzzleShroudGeo = new THREE.CylinderGeometry(0.068, 0.072, 0.20, 8).rotateX(Math.PI / 2);

  for (const [mx, my, mz] of [[mLx, mLy, mLz], [mRx, mRy, mRz]]) {
    const pod = new THREE.Mesh(gunFairingGeo, mat.shipArmorDark);
    pod.position.set(mx, my, mz - 1.32);
    root.add(pod);
    const b1 = new THREE.Mesh(barrelGeo, mat.titanium);
    b1.position.set(mx, my + 0.025, mz - 0.56);
    root.add(b1);
    const b2 = new THREE.Mesh(barrelGeo, mat.panelMetal);
    b2.position.set(mx, my - 0.035, mz - 0.62);
    root.add(b2);
    const shroud = new THREE.Mesh(muzzleShroudGeo, mat.metalDark);
    shroud.position.set(mx, my, mz - 0.12);
    root.add(shroud);
  }

  const muzzleLeft = makeSocket('muzzleLeft', mLx, mLy, mLz);
  muzzleLeft.add(makeSocket('SOCKET_Muzzle_L'));
  root.add(muzzleLeft);

  const muzzleRight = makeSocket('muzzleRight', mRx, mRy, mRz);
  muzzleRight.add(makeSocket('SOCKET_Muzzle_R'));
  root.add(muzzleRight);

  // ---------------------------------------------------------------------------
  // 11. DUAL VECTORED PETAL NOZZLES & TRUE SHIP-LOCKED STRAIGHT-AFT EXHAUST
  // ---------------------------------------------------------------------------
  function addThruster(x, y, z, name, alias) {
    const nozzle = buildVectoredNozzle(mat, accentMat, 0.45, 0.80, 12, mat.shipArmorDark);
    nozzle.position.set(x, y, z);
    root.add(nozzle);

    // Nozzle exit plane sits straight aft at z - 0.34
    const socket = makeSocket(name, x, y, z - 0.34);
    socket.userData.noMerge = true;
    socket.add(makeSocket(alias));

    // True ship-locked local-space plasma cones + Mach-diamond rings pointing strictly -Z!
    const { cone, core } = buildLocalExhaustPair(
      accentColor,
      '#e0f7ff',
      '#67e8f9',
      0,
      1.0,
      1.35,
      ''
    );
    socket.add(cone);
    socket.add(core);
    socket.userData.exhaustCone = cone;
    socket.userData.exhaustCore = core;

    root.add(socket);
    return socket;
  }

  const thrusterL = addThruster(-0.82, 0.84, -2.62, 'thrusterL', 'SOCKET_Thruster_L');
  const thrusterR = addThruster(0.82, 0.84, -2.62, 'thrusterR', 'SOCKET_Thruster_R');

  // ---------------------------------------------------------------------------
  // 12. DETAILED LANDING SKIDS WITH HYDRAULIC STRUTS (Grounded strictly at y = 0!)
  // ---------------------------------------------------------------------------
  const landingGear = new THREE.Group();
  landingGear.name = 'landingGear';
  root.add(landingGear);

  for (const sx of [-1.18, 1.18]) {
    const skid = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.08, 2.28), mat.metalDark);
    skid.position.set(sx, 0.04, 0.10);
    landingGear.add(skid);

    const skiTip = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.06, 0.30), mat.hazardTrim);
    skiTip.position.set(sx, 0.08, 1.32);
    skiTip.rotation.x = -0.32;
    landingGear.add(skiTip);

    const fStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.56, 8), mat.panelMetal);
    fStrut.position.set(sx, 0.32, 0.78);
    fStrut.rotation.x = 0.16;
    landingGear.add(fStrut);

    const bStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.058, 0.56, 8), mat.panelMetal);
    bStrut.position.set(sx, 0.32, -0.58);
    bStrut.rotation.x = -0.16;
    landingGear.add(bStrut);

    const pistonF = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.44, 6), mat.titanium);
    pistonF.position.set(sx, 0.28, 0.62);
    pistonF.rotation.x = -0.38;
    landingGear.add(pistonF);

    const pistonB = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.44, 6), mat.titanium);
    pistonB.position.set(sx, 0.28, -0.42);
    pistonB.rotation.x = 0.38;
    landingGear.add(pistonB);

    const bayDoor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 1.65), mat.shipArmorDark);
    bayDoor.position.set(sx, 0.56, 0.10);
    landingGear.add(bayDoor);
  }

  // ---------------------------------------------------------------------------
  // 13. CAMERA SOCKETS & TRANSLUCENT HEX SHIELD BUBBLE
  // ---------------------------------------------------------------------------
  const [cX, cY, cZ] = DIMENSIONS.viperMk4.cockpitOffset;
  const cockpitSeat = makeSocket('cockpitSeat', cX, cY, cZ);
  cockpitSeat.add(makeSocket('SOCKET_Cockpit_Eye'));
  root.add(cockpitSeat);

  const chasePivot = makeSocket('SOCKET_Chase_Pivot', CAMERA.shipTps.x, CAMERA.shipTps.y, CAMERA.shipTps.z);
  root.add(chasePivot);

  const shieldGeo = new THREE.IcosahedronGeometry(3.85, 2);
  shieldGeo.scale(1.02, 0.58, 1.15);
  const shieldBubble = new THREE.Mesh(shieldGeo, mat.shieldFriendly);
  shieldBubble.name = 'shieldBubble';
  shieldBubble.position.set(0, 0.95, 0.0);
  shieldBubble.visible = false;
  root.add(shieldBubble);

  root.userData.sockets = {
    cockpitSeat,
    chasePivot,
    muzzleLeft,
    muzzleRight,
    thrusterL,
    thrusterR,
    shieldBubble,
  };

  return root;
}

/**
 * Factory: Syndicate Dart Stealth-Delta Interceptor (5.8 x 6.6 x 1.95 m).
 * Razor-sharp menace: layered dark obsidian/indigo stealth armor plates,
 * crisp glowing magenta seam slits, recessed intake tusks w/ turbine fan depth,
 * aggressive forward-swept blade wings, notched multi-rib canopy, and twin
 * vectored petal nozzles w/ ship-locked Mach-diamond straight-aft exhaust!
 */
export function createEnemyFighterModel(materials = null) {
  const mat = materials || createMaterialsLib(THREE);
  const strobeMagenta = mat.getAccentGlow('#f472b6', 1.95);
  const strobeCrimson = mat.getAccentGlow('#fb7185', 1.8);

  const root = new THREE.Group();
  root.name = 'root';
  root.userData = {
    shipType: 'syndicate_dart',
    forwardAxis: '+Z',
    isEnemy: true,
    dimensions: DIMENSIONS.syndicateDart,
  };

  // ---------------------------------------------------------------------------
  // 1. RAZOR-SHARP LOFTED STEALTH FUSELAGE + LAYERED ARMOR CARAPACE
  // ---------------------------------------------------------------------------
  const fuseGeo = makeLoftedChineGeo([
    { z: -2.52, hw: 0.98, top: 0.36, bot: -0.22, chineY: 0.06, deckW: 0.54, botW: 0.68, shoulderY: 0.28, shoulderW: 0.78 },
    { z: -1.62, hw: 1.24, top: 0.44, bot: -0.24, chineY: 0.06, deckW: 0.48, botW: 0.76, shoulderY: 0.34, shoulderW: 0.88 },
    { z: -0.45, hw: 1.32, top: 0.46, bot: -0.26, chineY: 0.05, deckW: 0.46, botW: 0.78, shoulderY: 0.36, shoulderW: 0.90 },
    { z:  0.52, hw: 1.12, top: 0.40, bot: -0.22, chineY: 0.05, deckW: 0.40, botW: 0.64, shoulderY: 0.31, shoulderW: 0.76 },
    { z:  1.32, hw: 0.80, top: 0.28, bot: -0.15, chineY: 0.04, deckW: 0.30, botW: 0.46, shoulderY: 0.22, shoulderW: 0.54 },
  ]);
  const fuse = new THREE.Mesh(fuseGeo, mat.syndicateArmor);
  fuse.castShadow = true;
  fuse.receiveShadow = true;
  root.add(fuse);

  // Layered dorsal obsidian carapace plates (stepped stealth silhouette!)
  const carapaceGeo = makeWingGeo([
    [0.0, 0.88],
    [0.62, -0.35],
    [0.48, -2.18],
    [0.0, -2.46],
    [-0.48, -2.18],
    [-0.62, -0.35],
  ], 0.12, 0.024);
  const carapace = new THREE.Mesh(carapaceGeo, mat.syndicateObsidian);
  carapace.position.set(0, 0.40, 0);
  carapace.castShadow = true;
  root.add(carapace);

  // Razor dorsal spine ridge & glowing magenta seam slits slicing lengthwise!
  const spineRidge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 2.38), mat.syndicateIndigo);
  spineRidge.position.set(0, 0.54, -1.16);
  root.add(spineRidge);
  const spineVane = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.14, 2.18), mat.syndicateMagenta);
  spineVane.position.set(0, 0.58, -1.22);
  root.add(spineVane);

  // Crisp glowing magenta dorsal seam slits flanking the carapace
  const seamSlitGeo = new THREE.BoxGeometry(0.032, 0.024, 1.56);
  const slitL = new THREE.Mesh(seamSlitGeo, mat.syndicateMagenta);
  slitL.position.set(-0.44, 0.495, -1.12);
  slitL.rotation.y = 0.08;
  root.add(slitL);
  const slitR = new THREE.Mesh(seamSlitGeo, mat.syndicateMagenta);
  slitR.position.set(0.44, 0.495, -1.12);
  slitR.rotation.y = -0.08;
  root.add(slitR);

  // Recessed ventral weapon bay seam under belly
  const bellyPocket = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.036, 1.62), mat.exhaustInterior);
  bellyPocket.position.set(0, -0.25, -0.58);
  root.add(bellyPocket);
  const bellySlit = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.028, 1.48), mat.syndicateCrimson);
  bellySlit.position.set(0, -0.265, -0.58);
  root.add(bellySlit);

  // ---------------------------------------------------------------------------
  // 2. SCULPTED STEALTH NEEDLE RADOME + CHIN SENSOR
  // ---------------------------------------------------------------------------
  const noseGeo = makeOgiveNoseGeo(0.76, 2.82, 12);
  noseGeo.scale(1.16, 0.36, 1.0);
  const nose = new THREE.Mesh(noseGeo, mat.syndicateObsidian);
  nose.position.set(0, 0.05, 0.72);
  nose.castShadow = true;
  root.add(nose);

  const noseTip = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.86, 4).rotateX(Math.PI / 2).scale(1.25, 0.42, 1.0),
    mat.metalDark
  );
  noseTip.position.set(0, 0.04, 3.34);
  root.add(noseTip);

  // Crisp glowing magenta nose seam line leading forward into needle tip
  const noseSeam = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.022, 1.88), mat.syndicateMagenta);
  noseSeam.position.set(0, 0.21, 1.86);
  noseSeam.rotation.x = 0.085;
  root.add(noseSeam);

  // Chin plasma targeting prism sensor
  const chinSensor = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.075, 0).scale(1.1, 0.55, 1.5),
    mat.syndicateCrimson
  );
  chinSensor.position.set(0, -0.13, 2.15);
  root.add(chinSensor);

  // ---------------------------------------------------------------------------
  // 3. NOTCHED DARK STEALTH CANOPY WITH MULTI-RIB OBSIDIAN FRAME
  // ---------------------------------------------------------------------------
  const canopyGeo = new THREE.SphereGeometry(0.46, 12, 8);
  canopyGeo.scale(0.84, 0.58, 1.92);
  const canopy = new THREE.Mesh(canopyGeo, mat.canopyGlassEnemy);
  canopy.position.set(0, 0.41, 0.36);
  root.add(canopy);

  // Angular canopy notch ribs + central spine bar + aft brow collar
  const ribGeo = new THREE.BoxGeometry(0.052, 0.34, 0.048);
  const ribL = new THREE.Mesh(ribGeo, mat.syndicateObsidian);
  ribL.position.set(-0.27, 0.43, 0.78);
  ribL.rotation.set(0.72, 0, -0.28);
  root.add(ribL);
  const ribR = new THREE.Mesh(ribGeo, mat.syndicateObsidian);
  ribR.position.set(0.27, 0.43, 0.78);
  ribR.rotation.set(0.72, 0, 0.28);
  root.add(ribR);

  const archMid = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.026, 6, 12, Math.PI), mat.syndicateObsidian);
  archMid.position.set(0, 0.42, 0.22);
  root.add(archMid);

  const centerBar = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.032, 0.88), mat.syndicateObsidian);
  centerBar.position.set(0, 0.67, 0.42);
  centerBar.rotation.x = 0.08;
  root.add(centerBar);

  // ---------------------------------------------------------------------------
  // 4. RECESSED INTAKE TUSKS WITH DARK TURBINE FAN DEPTH
  // ---------------------------------------------------------------------------
  function buildIntakeTusk(sideSign) {
    const g = new THREE.Group();
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.42, 2.52), mat.syndicateIndigo);
    housing.position.set(sideSign * 1.04, 0.02, -0.22);
    housing.rotation.z = sideSign * 0.14;
    housing.castShadow = true;
    g.add(housing);

    // Layered obsidian armor brow plate along tusk top edge
    const browPlate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 1.98), mat.syndicateObsidian);
    browPlate.position.set(sideSign * 1.04, 0.24, -0.10);
    browPlate.rotation.z = sideSign * 0.14;
    g.add(browPlate);

    // Razor-sharp forward-projecting tusk fang blade
    const tuskTip = new THREE.Mesh(
      makeWingGeo([
        [sideSign * 0.78, 0.88],
        [sideSign * 1.28, 1.72],
        [sideSign * 1.36, 0.56],
        [sideSign * 0.78, 0.44],
      ], 0.095, 0.02),
      mat.syndicateObsidian
    );
    tuskTip.position.set(0, 0.08, 0);
    g.add(tuskTip);

    // Subtle glowing magenta seam slit along intake cheek
    const cheekSlit = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.036, 1.44), mat.syndicateMagenta);
    cheekSlit.position.set(sideSign * 1.34, 0.06, -0.16);
    cheekSlit.rotation.z = sideSign * 0.14;
    g.add(cheekSlit);

    // Deep dark recessed duct + angled turbine fan blades!
    const duct = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.28, 0.62), mat.exhaustInterior);
    duct.position.set(sideSign * 1.04, 0.02, 0.80);
    duct.rotation.z = sideSign * 0.14;
    g.add(duct);

    const fan = buildTurbineFan(mat, 0.145, 8, 0.07, mat.syndicateCrimson);
    fan.position.set(sideSign * 1.04, 0.02, 0.72);
    fan.rotation.z = sideSign * 0.14;
    g.add(fan);

    // Thin crimson plasma intake splitter vane
    const plasmaVane = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.036, 0.05), mat.syndicateCrimson);
    plasmaVane.position.set(sideSign * 1.04, 0.02, 0.96);
    g.add(plasmaVane);
    return g;
  }
  root.add(buildIntakeTusk(-1));
  root.add(buildIntakeTusk(1));

  // ---------------------------------------------------------------------------
  // 5. AGGRESSIVE FORWARD-SWEPT BLADE WINGS + LAYERED ARMOR + STROBES
  // (Total span = 5.80m!)
  // ---------------------------------------------------------------------------
  const fwdWingR = makeWingGeo([
    [0.72, 0.44],
    [2.90, 2.48],
    [2.48, 0.90],
    [1.64, -0.62],
    [0.74, -2.04],
  ], 0.105, 0.024);
  const wingR = new THREE.Mesh(fwdWingR, mat.syndicateArmor);
  wingR.position.set(0, 0.02, 0);
  wingR.rotation.z = -0.075;
  wingR.castShadow = true;
  root.add(wingR);

  const fwdWingL = makeWingGeo([
    [-0.72, 0.44],
    [-0.74, -2.04],
    [-1.64, -0.62],
    [-2.48, 0.90],
    [-2.90, 2.48],
  ], 0.105, 0.024);
  const wingL = new THREE.Mesh(fwdWingL, mat.syndicateArmor);
  wingL.position.set(0, 0.02, 0);
  wingL.rotation.z = 0.075;
  wingL.castShadow = true;
  root.add(wingL);

  // Layered stepped dark obsidian armor doubler plates on wings
  const plateR = makeWingGeo([
    [0.98, 0.16],
    [2.16, 1.18],
    [1.82, -0.10],
    [1.04, -1.24],
  ], 0.048, 0.015);
  const pMeshR = new THREE.Mesh(plateR, mat.syndicateObsidian);
  pMeshR.position.set(0, 0.08, 0);
  pMeshR.rotation.z = -0.075;
  root.add(pMeshR);

  const plateL = makeWingGeo([
    [-0.98, 0.16],
    [-1.04, -1.24],
    [-1.82, -0.10],
    [-2.16, 1.18],
  ], 0.048, 0.015);
  const pMeshL = new THREE.Mesh(plateL, mat.syndicateObsidian);
  pMeshL.position.set(0, 0.08, 0);
  pMeshL.rotation.z = 0.075;
  root.add(pMeshL);

  // Glowing magenta plasma blade rails aligned strictly along forward-swept leading edges & wingtip blades
  const bladeOuterGeo = new THREE.BoxGeometry(0.068, 0.072, 1.66);
  const bladeOuterL = new THREE.Mesh(bladeOuterGeo, mat.syndicateMagenta);
  bladeOuterL.position.set(-2.68, -0.18, 1.69);
  bladeOuterL.rotation.set(0, -0.26, 0.075);
  root.add(bladeOuterL);
  const bladeOuterR = new THREE.Mesh(bladeOuterGeo, mat.syndicateMagenta);
  bladeOuterR.position.set(2.68, -0.18, 1.69);
  bladeOuterR.rotation.set(0, 0.26, -0.075);
  root.add(bladeOuterR);

  const bladeLeadGeo = new THREE.BoxGeometry(0.044, 0.056, 2.24);
  const bladeLeadL = new THREE.Mesh(bladeLeadGeo, mat.syndicateCrimson);
  bladeLeadL.position.set(-2.06, -0.135, 1.70);
  bladeLeadL.rotation.set(0, -0.818, 0.075);
  root.add(bladeLeadL);
  const bladeLeadR = new THREE.Mesh(bladeLeadGeo, mat.syndicateCrimson);
  bladeLeadR.position.set(2.06, -0.135, 1.70);
  bladeLeadR.rotation.set(0, 0.818, -0.075);
  root.add(bladeLeadR);

  // Crisp glowing wingtip formation strobes on forward blade tips
  const tipStrobeGeo = new THREE.BoxGeometry(0.075, 0.055, 0.18);
  const tsL = new THREE.Mesh(tipStrobeGeo, strobeMagenta);
  tsL.position.set(-2.88, -0.195, 2.42);
  root.add(tsL);
  const tsR = new THREE.Mesh(tipStrobeGeo, strobeCrimson);
  tsR.position.set(2.88, -0.195, 2.42);
  root.add(tsR);

  // ---------------------------------------------------------------------------
  // 6. TWIN OUTWARD-CANTED DORSAL & VENTRAL BLADE FINS
  // ---------------------------------------------------------------------------
  const dorsalFinGeo = makeFinGeo([
    [-2.48, 0.0],
    [-1.20, 0.0],
    [-2.08, 1.06],
    [-2.68, 1.06],
  ], 0.062, 0.015);
  const finL = new THREE.Mesh(dorsalFinGeo, mat.syndicateIndigo);
  finL.position.set(-0.74, 0.24, 0);
  finL.rotation.z = 0.56;
  root.add(finL);
  const finR = new THREE.Mesh(dorsalFinGeo, mat.syndicateIndigo);
  finR.position.set(0.74, 0.24, 0);
  finR.rotation.z = -0.56;
  root.add(finR);

  // Glowing magenta fin tip caps
  const finTipGeo = new THREE.BoxGeometry(0.048, 0.042, 0.56);
  const ftL = new THREE.Mesh(finTipGeo, strobeMagenta);
  ftL.position.set(-1.32, 1.14, -2.38);
  ftL.rotation.z = 0.56;
  root.add(ftL);
  const ftR = new THREE.Mesh(finTipGeo, strobeMagenta);
  ftR.position.set(1.32, 1.14, -2.38);
  ftR.rotation.z = -0.56;
  root.add(ftR);

  const ventralFinGeo = makeFinGeo([
    [-2.36, 0.0],
    [-1.12, 0.0],
    [-1.94, -0.72],
    [-2.52, -0.72],
  ], 0.056, 0.015);
  const vFinL = new THREE.Mesh(ventralFinGeo, mat.syndicateObsidian);
  vFinL.position.set(-0.62, -0.18, 0);
  vFinL.rotation.z = -0.46;
  root.add(vFinL);
  const vFinR = new THREE.Mesh(ventralFinGeo, mat.syndicateObsidian);
  vFinR.position.set(0.62, -0.18, 0);
  vFinR.rotation.z = 0.46;
  root.add(vFinR);

  // ---------------------------------------------------------------------------
  // 7. TWIN VECTORED PETAL NOZZLES + SHIP-LOCKED STRAIGHT-AFT EXHAUST (thrusterC)
  // ---------------------------------------------------------------------------
  const nozL = buildVectoredNozzle(mat, mat.syndicateMagenta, 0.36, 0.70, 10, mat.syndicateObsidian);
  nozL.position.set(-0.46, 0.06, -2.55);
  root.add(nozL);
  const nozR = buildVectoredNozzle(mat, mat.syndicateMagenta, 0.36, 0.70, 10, mat.syndicateObsidian);
  nozR.position.set(0.46, 0.06, -2.55);
  root.add(nozR);

  // thrusterC sits strictly at the twin nozzle exit plane!
  // Both layered cones + Mach-diamond rings point strictly straight aft (-Z)!
  const thrusterC = makeSocket('thrusterC', 0, 0.06, -2.88);
  thrusterC.userData.noMerge = true;

  const exL = buildLocalExhaustPair('#ec4899', '#fff1f2', '#f472b6', -0.46, 0.86, 2.25, 'L');
  const exR = buildLocalExhaustPair('#ec4899', '#fff1f2', '#f472b6',  0.46, 0.86, 2.25, 'R');
  // Also set primary semantic names on left/right so lookups find them cleanly
  thrusterC.add(exL.cone);
  thrusterC.add(exL.core);
  thrusterC.add(exR.cone);
  thrusterC.add(exR.core);
  thrusterC.userData.exhaustCone = [exL.cone, exR.cone];
  thrusterC.userData.exhaustCore = [exL.core, exR.core];
  root.add(thrusterC);

  // Nose blaster socket matching DIMENSIONS.syndicateDart.muzzleOffset
  const [mx, my, mz] = DIMENSIONS.syndicateDart.muzzleOffset;
  const muzzleSocket = makeSocket('muzzleSocket', mx, my, mz);
  muzzleSocket.add(makeSocket('SOCKET_Muzzle'));
  root.add(muzzleSocket);

  // Translucent enemy hex shield bubble
  const shieldGeo = new THREE.IcosahedronGeometry(3.45, 2);
  shieldGeo.scale(1.0, 0.56, 1.15);
  const shieldBubble = new THREE.Mesh(shieldGeo, mat.shieldEnemy);
  shieldBubble.name = 'shieldBubble';
  shieldBubble.visible = false;
  root.add(shieldBubble);

  root.userData.sockets = { muzzleSocket, thrusterC, shieldBubble };
  return root;
}

// Convenient aliases matching types.md
export const createViperModel = createPersonalShipModel;
export const createSyndicateDartModel = createEnemyFighterModel;
