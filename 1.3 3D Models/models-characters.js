/**
 * Space Attack 3JS — Heroic Apex × Spellbreak Astronaut Character Models
 * Module: 1.3 3D Models / models-characters.js
 *
 * Stylized heroic ~1.80m–1.88m astronaut silhouettes blending Apex Legends
 * hard-surface armor craft with Spellbreak kinetic silhouettes & flowing cloth:
 *   - player (Vanguard Lead): Curved-dome gold/cyan-mirrored astronaut helmet,
 *     swept brow cowl, asymmetric high-collar flowing vanguard mantle/cape scarf
 *     (`userData.mantle`), V-taper armored cuirass w/ glowing cyan arc reactor
 *     core, twin fighter-style angled jetpack thrusters w/ glowing fins, rugged
 *     left-forearm grapple gauntlet w/ coiled cable drum.
 *   - knox (KNOX-1 Heavy Breacher): Gibraltar × Spellbreak tank! Massive layered
 *     amber-trimmed shoulder pauldrons, reinforced blast collar, bulky quad-cell
 *     backpack generator, heavy gauntlets & thick shin blast guards.
 *   - lyra (LYRA-2 Ace Interceptor): Valkyrie/Wraith × Spellbreak sleek aero!
 *     Swept winged jump-pack fins, sharp crested helmet fin, bright sky-blue
 *     visor stripe, twin slim flowing energy ribbons (`userData.mantle`).
 *   - orin (ORIN-3 Med-Tech Engineer): Lifeline/Newcastle support astronaut!
 *     Shoulder-mounted glowing emerald sensor dish, twin illuminated green
 *     nanite repair vials on backpack, crisp medic chevron chest plate, compact
 *     tactical headlamp & clean field stole (`userData.mantle`).
 *   - enemySoldier (Syndicate Raider): Menacing obsidian/indigo assault helmet
 *     w/ swept horned crimson/magenta visor, jagged aggressive shoulder spikes,
 *     glowing rib-vent chest core, industrial plasma-cell backpack.
 *
 * Preserves 100% of exports, bone/joint names & socket names.
 * Grounded strictly at y = 0.000. Forward axis = +Z. Zero negative scales.
 */

import * as THREE from '../vendor/three.module.js';
import { DIMENSIONS, PALETTE } from '../1.1 Universal Contracts/constants.js';
import { createMaterialsLib } from './materials-lib.js';

// ---------------------------------------------------------------------------
// 1. LAZY-CACHED SHARED HEROIC GEOMETRIES (Zero wasted VRAM)
// ---------------------------------------------------------------------------
let _sharedGeo = null;

/**
 * Builds a smooth curved, tapered cloth strip segment along local -Y/-Z for
 * crisp Spellbreak-style flowing mantles, capes, and energy ribbons.
 */
function buildClothSegmentGeo(topW, botW, length, curveDropZ, cupDepth, thickness = 0.012, segsX = 6, segsY = 6) {
  const geo = new THREE.BufferGeometry();
  const positions = [];
  const uvs = [];
  const indices = [];

  // Front & back skins for solid thin thickness without clipping holes
  for (let side = 0; side < 2; side++) {
    const sign = side === 0 ? 1 : -1;
    const zOffset = sign * thickness * 0.5;
    for (let iy = 0; iy <= segsY; iy++) {
      const v = iy / segsY;
      const w = THREE.MathUtils.lerp(topW, botW, v);
      const y = -v * length;
      // Graceful S-sweep backward (negative Z = behind character facing +Z)
      const zBase = -Math.pow(v, 1.35) * curveDropZ - Math.sin(v * Math.PI) * 0.022;
      for (let ix = 0; ix <= segsX; ix++) {
        const u = ix / segsX;
        const nx = (u - 0.5) * 2; // -1 .. +1
        const x = nx * (w * 0.5);
        // Subtle inward billowing cup + slight soft wave pleat across width
        const cup = (1 - nx * nx) * cupDepth * (0.35 + 0.65 * v);
        const pleat = Math.sin(nx * Math.PI * 1.5) * 0.009 * v;
        positions.push(x, y, zBase - cup + pleat + zOffset);
        uvs.push(u, v);
      }
    }
  }

  const row = segsX + 1;
  const sideVerts = (segsY + 1) * row;

  // Front skin triangles
  for (let iy = 0; iy < segsY; iy++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iy * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  // Back skin triangles (reversed winding)
  for (let iy = 0; iy < segsY; iy++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = sideVerts + iy * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  // Edge stitching (left, right, bottom hem)
  for (let iy = 0; iy < segsY; iy++) {
    const fL0 = iy * row;
    const fL1 = (iy + 1) * row;
    const bL0 = sideVerts + fL0;
    const bL1 = sideVerts + fL1;
    indices.push(fL0, bL0, fL1, fL1, bL0, bL1);

    const fR0 = iy * row + segsX;
    const fR1 = (iy + 1) * row + segsX;
    const bR0 = sideVerts + fR0;
    const bR1 = sideVerts + fR1;
    indices.push(fR0, fR1, bR0, fR1, bR1, bR0);
  }
  const botBase = segsY * row;
  for (let ix = 0; ix < segsX; ix++) {
    const f0 = botBase + ix;
    const f1 = f0 + 1;
    const b0 = sideVerts + f0;
    const b1 = sideVerts + f1;
    indices.push(f0, b0, f1, f1, b0, b1);
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper to create an extruded beveled shape centered neatly.
 */
function extrudeCentered(shape, depth, bevelThickness = 0.014, bevelSize = 0.012, bevelSegments = 2) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
  });
  g.center();
  return g;
}

function getSharedGeometries() {
  if (_sharedGeo) return _sharedGeo;

  // --- Sculpted Heroic V-Taper Chest Cuirass ---
  const chestShape = new THREE.Shape();
  chestShape.moveTo(-0.125, -0.155);
  chestShape.lineTo(0.125, -0.155);
  chestShape.lineTo(0.195, -0.025);
  chestShape.lineTo(0.222, 0.095);
  chestShape.lineTo(0.152, 0.198);
  chestShape.lineTo(0.072, 0.165); // Clean collarbone scoop
  chestShape.lineTo(-0.072, 0.165);
  chestShape.lineTo(-0.152, 0.198);
  chestShape.lineTo(-0.222, 0.095);
  chestShape.lineTo(-0.195, -0.025);
  chestShape.closePath();
  const chestCuirass = extrudeCentered(chestShape, 0.068, 0.022, 0.016, 3);

  // Sculpted pectoral wing overlay plate (Apex armored layering)
  const pecShape = new THREE.Shape();
  pecShape.moveTo(-0.115, -0.055);
  pecShape.lineTo(-0.035, -0.035);
  pecShape.lineTo(0.0, -0.065);
  pecShape.lineTo(0.035, -0.035);
  pecShape.lineTo(0.115, -0.055);
  pecShape.lineTo(0.175, 0.048);
  pecShape.lineTo(0.128, 0.105);
  pecShape.lineTo(0.048, 0.078);
  pecShape.lineTo(0.0, 0.052);
  pecShape.lineTo(-0.048, 0.078);
  pecShape.lineTo(-0.128, 0.105);
  pecShape.lineTo(-0.175, 0.048);
  pecShape.closePath();
  const pecOverlay = extrudeCentered(pecShape, 0.030, 0.014, 0.010, 2);

  // Athletic tapered ribcage undersuit core
  const ribShape = new THREE.Shape();
  ribShape.moveTo(-0.118, -0.145);
  ribShape.lineTo(0.118, -0.145);
  ribShape.lineTo(0.186, 0.045);
  ribShape.lineTo(0.205, 0.125);
  ribShape.lineTo(0.145, 0.188);
  ribShape.lineTo(-0.145, 0.188);
  ribShape.lineTo(-0.205, 0.125);
  ribShape.lineTo(-0.186, 0.045);
  ribShape.closePath();
  const ribCore = extrudeCentered(ribShape, 0.175, 0.026, 0.020, 2);

  // Sculpted angular pelvis / hip armor belt shell
  const pelvisShape = new THREE.Shape();
  pelvisShape.moveTo(-0.105, -0.075);
  pelvisShape.lineTo(0.105, -0.075);
  pelvisShape.lineTo(0.165, 0.035);
  pelvisShape.lineTo(0.155, 0.080);
  pelvisShape.lineTo(-0.155, 0.080);
  pelvisShape.lineTo(-0.165, 0.035);
  pelvisShape.closePath();
  const pelvis = extrudeCentered(pelvisShape, 0.170, 0.018, 0.014, 2);

  // Angled armored hip tasset plate
  const tassetShape = new THREE.Shape();
  tassetShape.moveTo(-0.068, 0.075);
  tassetShape.lineTo(0.068, 0.075);
  tassetShape.lineTo(0.090, -0.035);
  tassetShape.lineTo(0.0, -0.105);
  tassetShape.lineTo(-0.082, -0.035);
  tassetShape.closePath();
  const tasset = extrudeCentered(tassetShape, 0.022, 0.009, 0.007, 2);

  // Sculpted curved abdomen chevron plate
  const abShape = new THREE.Shape();
  abShape.moveTo(-0.085, -0.042);
  abShape.lineTo(0.085, -0.042);
  abShape.lineTo(0.118, 0.032);
  abShape.lineTo(0.0, 0.010);
  abShape.lineTo(-0.118, 0.032);
  abShape.closePath();
  const abPlate = extrudeCentered(abShape, 0.028, 0.008, 0.006, 2);

  // --- Swept Heroic Curved Shoulder Pauldrons ---
  // Sleek tapered Apex-style pauldron shell
  const pauldronShape = new THREE.Shape();
  pauldronShape.moveTo(-0.095, -0.075);
  pauldronShape.lineTo(0.075, -0.090);
  pauldronShape.lineTo(0.125, -0.010);
  pauldronShape.lineTo(0.092, 0.092);
  pauldronShape.lineTo(-0.025, 0.115);
  pauldronShape.lineTo(-0.105, 0.055);
  pauldronShape.closePath();
  const pauldron = extrudeCentered(pauldronShape, 0.145, 0.022, 0.016, 3);

  // Layered heavy rounded Gibraltar/Knox pauldron dome
  const heavyPauldron = new THREE.SphereGeometry(0.142, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);

  // Jagged aggressive Syndicate spike pauldron
  const spikePauldronShape = new THREE.Shape();
  spikePauldronShape.moveTo(-0.10, -0.075);
  spikePauldronShape.lineTo(0.085, -0.085);
  spikePauldronShape.lineTo(0.135, 0.025);
  spikePauldronShape.lineTo(0.185, 0.145); // Sharp outward blade spike!
  spikePauldronShape.lineTo(0.045, 0.115);
  spikePauldronShape.lineTo(-0.035, 0.155); // Secondary dorsal spike!
  spikePauldronShape.lineTo(-0.105, 0.055);
  spikePauldronShape.closePath();
  const spikePauldron = extrudeCentered(spikePauldronShape, 0.155, 0.016, 0.010, 2);

  // --- Sculpted Astronaut Dome Helmets (Lathe profiles) ---
  // Hero rounded-contour astronaut dome (classic space silhouette + sculpted rear taper)
  const astroDomePts = [
    new THREE.Vector2(0.0, 0.188),
    new THREE.Vector2(0.068, 0.182),
    new THREE.Vector2(0.122, 0.145),
    new THREE.Vector2(0.150, 0.082),
    new THREE.Vector2(0.154, 0.012),
    new THREE.Vector2(0.142, -0.052),
    new THREE.Vector2(0.118, -0.095),
    new THREE.Vector2(0.094, -0.116),
    new THREE.Vector2(0.0, -0.120),
  ];
  const astroDome = new THREE.LatheGeometry(astroDomePts, 20);

  // Heavy squared-off breacher helmet (Knox)
  const heavyDomePts = [
    new THREE.Vector2(0.0, 0.182),
    new THREE.Vector2(0.082, 0.175),
    new THREE.Vector2(0.138, 0.136),
    new THREE.Vector2(0.160, 0.070),
    new THREE.Vector2(0.162, -0.010),
    new THREE.Vector2(0.146, -0.075),
    new THREE.Vector2(0.122, -0.108),
    new THREE.Vector2(0.0, -0.115),
  ];
  const heavyDome = new THREE.LatheGeometry(heavyDomePts, 12);

  // Sleek aero helmet (Lyra)
  const aeroDomePts = [
    new THREE.Vector2(0.0, 0.185),
    new THREE.Vector2(0.058, 0.178),
    new THREE.Vector2(0.112, 0.138),
    new THREE.Vector2(0.140, 0.072),
    new THREE.Vector2(0.142, 0.005),
    new THREE.Vector2(0.128, -0.058),
    new THREE.Vector2(0.102, -0.102),
    new THREE.Vector2(0.0, -0.114),
  ];
  const aeroDome = new THREE.LatheGeometry(aeroDomePts, 20);

  // Menacing angular assault helmet (Syndicate Raider)
  const raiderDomePts = [
    new THREE.Vector2(0.0, 0.194),
    new THREE.Vector2(0.062, 0.182),
    new THREE.Vector2(0.118, 0.138),
    new THREE.Vector2(0.148, 0.068),
    new THREE.Vector2(0.146, -0.015),
    new THREE.Vector2(0.126, -0.076),
    new THREE.Vector2(0.095, -0.115),
    new THREE.Vector2(0.0, -0.122),
  ];
  const raiderDome = new THREE.LatheGeometry(raiderDomePts, 10);

  // Curved mirrored bubble visor (true astronaut dome bulge centered at +Z!)
  const domeVisor = new THREE.SphereGeometry(
    0.146,
    20,
    14,
    Math.PI * 0.12,
    Math.PI * 0.76,
    Math.PI * 0.24,
    Math.PI * 0.44
  );
  // Note: Three.js SphereGeometry centers phi=PI/2 directly on +Z (forward!)

  // Narrow aggressive slit/stripe visor wrap
  const visorStripe = new THREE.CylinderGeometry(
    0.151,
    0.144,
    0.044,
    18,
    1,
    true,
    -Math.PI * 0.36,
    Math.PI * 0.72
  );

  // Swept helmet brow cowl / visor hood
  const cowlShape = new THREE.Shape();
  cowlShape.moveTo(-0.145, 0.0);
  cowlShape.quadraticCurveTo(0.0, 0.082, 0.145, 0.0);
  cowlShape.lineTo(0.118, -0.036);
  cowlShape.quadraticCurveTo(0.0, 0.025, -0.118, -0.036);
  cowlShape.closePath();
  const browCowl = extrudeCentered(cowlShape, 0.095, 0.014, 0.010, 2);

  // Sculpted cheek cowl / breathing fairing
  const cheekShape = new THREE.Shape();
  cheekShape.moveTo(-0.048, 0.035);
  cheekShape.lineTo(0.056, 0.018);
  cheekShape.lineTo(0.044, -0.042);
  cheekShape.lineTo(-0.042, -0.032);
  cheekShape.closePath();
  const cheekCowl = extrudeCentered(cheekShape, 0.032, 0.010, 0.008, 2);

  // Swept Syndicate helmet horn / fin
  const hornShape = new THREE.Shape();
  hornShape.moveTo(-0.028, 0.0);
  hornShape.lineTo(0.022, 0.0);
  hornShape.lineTo(0.048, 0.105);
  hornShape.lineTo(0.092, 0.215);
  hornShape.lineTo(0.005, 0.125);
  hornShape.lineTo(-0.038, 0.032);
  hornShape.closePath();
  const horn = extrudeCentered(hornShape, 0.022, 0.006, 0.004, 1);

  // Sleek Lyra aero helmet crest fin
  const crestShape = new THREE.Shape();
  crestShape.moveTo(0.0, -0.055);
  crestShape.lineTo(0.145, 0.022);
  crestShape.lineTo(0.025, 0.145);
  crestShape.lineTo(-0.145, 0.195);
  crestShape.lineTo(-0.165, 0.068);
  crestShape.lineTo(-0.075, -0.042);
  crestShape.closePath();
  const aeroCrest = extrudeCentered(crestShape, 0.024, 0.006, 0.005, 2);

  // --- Swept Fighter / Valkyrie / Syndicate Jetpack Wing Fins ---
  const fighterFinShape = new THREE.Shape();
  fighterFinShape.moveTo(0.0, -0.09);
  fighterFinShape.lineTo(0.055, -0.06);
  fighterFinShape.lineTo(0.040, 0.145);
  fighterFinShape.lineTo(-0.165, 0.265);
  fighterFinShape.lineTo(-0.205, 0.205);
  fighterFinShape.lineTo(-0.055, 0.035);
  fighterFinShape.closePath();
  const fighterFin = extrudeCentered(fighterFinShape, 0.020, 0.006, 0.004, 2);

  const valkyrieWingShape = new THREE.Shape();
  valkyrieWingShape.moveTo(0.0, -0.085);
  valkyrieWingShape.lineTo(0.068, -0.045);
  valkyrieWingShape.lineTo(0.058, 0.095);
  valkyrieWingShape.lineTo(0.325, 0.255); // Dramatic swept wingtip!
  valkyrieWingShape.lineTo(0.365, 0.185);
  valkyrieWingShape.lineTo(0.175, -0.025);
  valkyrieWingShape.lineTo(0.085, -0.105);
  valkyrieWingShape.closePath();
  const valkyrieWing = extrudeCentered(valkyrieWingShape, 0.022, 0.007, 0.005, 2);

  // --- Contoured Limbs (Athletic Arm & Leg Shells) ---
  const bicepShape = new THREE.Shape();
  bicepShape.moveTo(-0.038, -0.095);
  bicepShape.lineTo(0.038, -0.095);
  bicepShape.lineTo(0.054, 0.025);
  bicepShape.lineTo(0.035, 0.095);
  bicepShape.lineTo(-0.035, 0.095);
  bicepShape.lineTo(-0.052, 0.025);
  bicepShape.closePath();
  const bicepPlate = extrudeCentered(bicepShape, 0.072, 0.012, 0.009, 2);

  const vambraceShape = new THREE.Shape();
  vambraceShape.moveTo(-0.034, -0.105);
  vambraceShape.lineTo(0.034, -0.105);
  vambraceShape.lineTo(0.048, 0.032);
  vambraceShape.lineTo(0.032, 0.095);
  vambraceShape.lineTo(-0.032, 0.095);
  vambraceShape.lineTo(-0.048, 0.032);
  vambraceShape.closePath();
  const vambrace = extrudeCentered(vambraceShape, 0.076, 0.012, 0.009, 2);

  const thighPlateShape = new THREE.Shape();
  thighPlateShape.moveTo(-0.048, -0.135);
  thighPlateShape.lineTo(0.048, -0.135);
  thighPlateShape.lineTo(0.072, 0.068);
  thighPlateShape.lineTo(0.036, 0.138);
  thighPlateShape.lineTo(-0.056, 0.115);
  thighPlateShape.lineTo(-0.068, 0.025);
  thighPlateShape.closePath();
  const thighPlate = extrudeCentered(thighPlateShape, 0.098, 0.016, 0.012, 2);

  // Faceted diamond knee shield
  const kneeShape = new THREE.Shape();
  kneeShape.moveTo(0.0, 0.072);
  kneeShape.lineTo(0.056, 0.022);
  kneeShape.lineTo(0.044, -0.058);
  kneeShape.lineTo(0.0, -0.074);
  kneeShape.lineTo(-0.044, -0.058);
  kneeShape.lineTo(-0.056, 0.022);
  kneeShape.closePath();
  const kneeShield = extrudeCentered(kneeShape, 0.056, 0.012, 0.010, 2);

  // Swept curved astronaut shin greave
  const greaveShape = new THREE.Shape();
  greaveShape.moveTo(-0.042, -0.142);
  greaveShape.lineTo(0.042, -0.142);
  greaveShape.lineTo(0.060, 0.045);
  greaveShape.lineTo(0.044, 0.148);
  greaveShape.lineTo(0.0, 0.168);
  greaveShape.lineTo(-0.044, 0.148);
  greaveShape.lineTo(-0.060, 0.045);
  greaveShape.closePath();
  const shinGreave = extrudeCentered(greaveShape, 0.068, 0.014, 0.011, 2);

  // Aerodynamic sculpted astronaut mag-boot upper profile
  const bootShape = new THREE.Shape();
  bootShape.moveTo(-0.105, -0.036); // Heel base
  bootShape.lineTo(0.162, -0.036);  // Toe sole tip
  bootShape.lineTo(0.172, -0.010);  // Sculpted toe bumper
  bootShape.lineTo(0.125, 0.026);   // Toe box dome
  bootShape.lineTo(0.025, 0.048);   // Instep arch
  bootShape.lineTo(-0.058, 0.060);  // Ankle cuff
  bootShape.lineTo(-0.112, 0.022);  // Heel spur
  bootShape.closePath();
  const bootUpper = extrudeCentered(bootShape, 0.104, 0.014, 0.011, 2);
  // Rotate so length runs along +Z (Shape X -> +Z)
  bootUpper.rotateY(-Math.PI / 2);

  // Gimbaled jetpack thruster bell (smooth lathe)
  const nozzlePts = [
    new THREE.Vector2(0.030, 0.068),
    new THREE.Vector2(0.040, 0.015),
    new THREE.Vector2(0.062, -0.072),
    new THREE.Vector2(0.048, -0.072),
    new THREE.Vector2(0.024, 0.018),
  ];
  const nozzle = new THREE.LatheGeometry(nozzlePts, 14);

  // Parabolic emerald sensor dish (ORIN-3)
  const dishPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.028, 0.008),
    new THREE.Vector2(0.056, 0.026),
    new THREE.Vector2(0.078, 0.052),
    new THREE.Vector2(0.072, 0.056),
    new THREE.Vector2(0.022, 0.014),
    new THREE.Vector2(0.0, 0.008),
  ];
  const sensorDish = new THREE.LatheGeometry(dishPts, 16);

  // Medic chevron emblem (ORIN-3)
  const chevShape = new THREE.Shape();
  chevShape.moveTo(0.0, -0.062);
  chevShape.lineTo(0.078, 0.028);
  chevShape.lineTo(0.054, 0.048);
  chevShape.lineTo(0.0, -0.016);
  chevShape.lineTo(-0.054, 0.048);
  chevShape.lineTo(-0.078, 0.028);
  chevShape.closePath();
  const medicChevron = extrudeCentered(chevShape, 0.016, 0.004, 0.003, 1);

  // High-collar Spellbreak vanguard mantle collar ring
  const mantleCollarGeo = new THREE.CylinderGeometry(0.155, 0.195, 0.115, 16, 1, true, Math.PI * 0.22, Math.PI * 1.56);

  // Sculpted asymmetric flowing cape segments (2-stage articulated wave chain!)
  const capeSegTop = buildClothSegmentGeo(0.28, 0.36, 0.34, 0.10, 0.042, 0.014, 7, 5);
  const capeSegBot = buildClothSegmentGeo(0.36, 0.24, 0.34, 0.14, 0.055, 0.011, 7, 5);
  const capeTrimBot = buildClothSegmentGeo(0.37, 0.25, 0.042, 0.022, 0.055, 0.013, 7, 2);

  // Slim flowing ace energy ribbons (LYRA-2)
  const ribbonTop = buildClothSegmentGeo(0.072, 0.095, 0.32, 0.12, 0.016, 0.008, 4, 5);
  const ribbonBot = buildClothSegmentGeo(0.095, 0.036, 0.38, 0.19, 0.022, 0.006, 4, 5);

  // Short crisp stole / sash (ORIN-3 & Syndicate Raider)
  const stoleTop = buildClothSegmentGeo(0.18, 0.24, 0.26, 0.07, 0.026, 0.010, 5, 4);
  const stoleBot = buildClothSegmentGeo(0.24, 0.13, 0.26, 0.11, 0.032, 0.008, 5, 4);

  // Heavy blast gorget collar (KNOX-1)
  const blastCollar = new THREE.TorusGeometry(0.168, 0.042, 8, 16, Math.PI * 1.38);

  // Stylized sculpted tapered fighter jetpack pod
  const podPts = [
    new THREE.Vector2(0.0, 0.185),
    new THREE.Vector2(0.055, 0.172),
    new THREE.Vector2(0.076, 0.115),
    new THREE.Vector2(0.082, 0.010),
    new THREE.Vector2(0.072, -0.105),
    new THREE.Vector2(0.048, -0.165),
    new THREE.Vector2(0.0, -0.175),
  ];
  const fighterPod = new THREE.LatheGeometry(podPts, 12);

  // Cylindrical containment vial / plasma cell
  const vialGlass = new THREE.CylinderGeometry(0.044, 0.044, 0.245, 14);
  const vialCap = new THREE.CylinderGeometry(0.052, 0.052, 0.036, 14);
  const vialBand = new THREE.TorusGeometry(0.049, 0.008, 6, 14);

  // Tapered athletic undersuit limb cores
  const abdomen = new THREE.CylinderGeometry(0.140, 0.120, 0.185, 12);
  const neck = new THREE.CylinderGeometry(0.058, 0.074, 0.100, 12);
  const neckRing = new THREE.TorusGeometry(0.104, 0.020, 10, 20);
  const belt = new THREE.CylinderGeometry(0.168, 0.160, 0.054, 14);
  const upperArmCore = new THREE.CylinderGeometry(0.056, 0.046, 0.235, 10);
  const elbowBall = new THREE.SphereGeometry(0.050, 10, 8);
  const forearmCore = new THREE.CylinderGeometry(0.046, 0.036, 0.220, 10);
  const wristSeal = new THREE.TorusGeometry(0.041, 0.009, 6, 12);
  const thighCore = new THREE.CylinderGeometry(0.086, 0.064, 0.370, 12);
  const shinCore = new THREE.CylinderGeometry(0.064, 0.048, 0.360, 12);
  const ankleBall = new THREE.SphereGeometry(0.052, 10, 8);

  // Articulated gloved hand
  const handPalm = new THREE.BoxGeometry(0.072, 0.044, 0.074);
  const handKnuckle = new THREE.CylinderGeometry(0.036, 0.036, 0.072, 8);
  const handFingers = new THREE.BoxGeometry(0.068, 0.034, 0.048);
  const handThumb = new THREE.BoxGeometry(0.024, 0.028, 0.050);

  // Arc reactor core & trim pips
  const coreBezel = new THREE.CylinderGeometry(0.054, 0.062, 0.028, 6);
  coreBezel.rotateX(Math.PI / 2);
  const coreRing = new THREE.TorusGeometry(0.044, 0.009, 8, 18);
  const coreDisc = new THREE.CylinderGeometry(0.036, 0.036, 0.018, 12);
  coreDisc.rotateX(Math.PI / 2);

  // Boot tread lugs (bottom exactly computed in buildLeg so y = 0.000!)
  const bootSole = new THREE.BoxGeometry(0.126, 0.022, 0.268);
  const bootLug = new THREE.BoxGeometry(0.128, 0.018, 0.044);

  // Grapple gauntlet details
  const grappleHousingShape = new THREE.Shape();
  grappleHousingShape.moveTo(-0.034, -0.028);
  grappleHousingShape.lineTo(0.034, -0.028);
  grappleHousingShape.lineTo(0.042, 0.016);
  grappleHousingShape.lineTo(0.018, 0.036);
  grappleHousingShape.lineTo(-0.018, 0.036);
  grappleHousingShape.lineTo(-0.042, 0.016);
  grappleHousingShape.closePath();
  const grappleHousing = extrudeCentered(grappleHousingShape, 0.172, 0.008, 0.006, 2);
  const grappleDrum = new THREE.CylinderGeometry(0.034, 0.034, 0.050, 12);
  const grappleCoil = new THREE.TorusGeometry(0.032, 0.007, 6, 12);
  const grappleBarrel = new THREE.CylinderGeometry(0.013, 0.019, 0.115, 8);
  const grappleProng = new THREE.ConeGeometry(0.014, 0.060, 4);

  // Shared minor bits
  const earRing = new THREE.TorusGeometry(0.040, 0.009, 8, 16);
  const earCap = new THREE.CylinderGeometry(0.038, 0.044, 0.028, 12);
  const trimBar = new THREE.BoxGeometry(0.018, 0.120, 0.016);
  const ribVent = new THREE.BoxGeometry(0.088, 0.018, 0.022);
  const pouch = new THREE.CylinderGeometry(0.030, 0.028, 0.105, 8);
  const lampRing = new THREE.TorusGeometry(0.024, 0.006, 6, 14);
  const lampLens = new THREE.CylinderGeometry(0.020, 0.020, 0.016, 12);
  lampLens.rotateX(Math.PI / 2);
  const plume = new THREE.ConeGeometry(0.045, 0.24, 10);
  const antenna = new THREE.CylinderGeometry(0.005, 0.010, 0.24, 6);
  const quadChassis = new THREE.BoxGeometry(0.320, 0.340, 0.160);
  const slimChassis = new THREE.BoxGeometry(0.210, 0.275, 0.110);
  const packCowl = new THREE.CylinderGeometry(0.115, 0.145, 0.090, 8);

  _sharedGeo = {
    chestCuirass,
    pecOverlay,
    ribCore,
    pelvis,
    tasset,
    abPlate,
    pauldron,
    heavyPauldron,
    spikePauldron,
    astroDome,
    heavyDome,
    aeroDome,
    raiderDome,
    domeVisor,
    visorStripe,
    browCowl,
    cheekCowl,
    horn,
    aeroCrest,
    fighterFin,
    valkyrieWing,
    bicepPlate,
    vambrace,
    thighPlate,
    kneeShield,
    shinGreave,
    bootUpper,
    nozzle,
    sensorDish,
    medicChevron,
    mantleCollarGeo,
    capeSegTop,
    capeSegBot,
    capeTrimBot,
    ribbonTop,
    ribbonBot,
    stoleTop,
    stoleBot,
    blastCollar,
    fighterPod,
    vialGlass,
    vialCap,
    vialBand,
    abdomen,
    neck,
    neckRing,
    belt,
    upperArmCore,
    elbowBall,
    forearmCore,
    wristSeal,
    thighCore,
    shinCore,
    ankleBall,
    handPalm,
    handKnuckle,
    handFingers,
    handThumb,
    coreBezel,
    coreRing,
    coreDisc,
    bootSole,
    bootLug,
    grappleHousing,
    grappleDrum,
    grappleCoil,
    grappleBarrel,
    grappleProng,
    earRing,
    earCap,
    trimBar,
    ribVent,
    pouch,
    lampRing,
    lampLens,
    plume,
    antenna,
    quadChassis,
    slimChassis,
    packCowl,
  };

  return _sharedGeo;
}

// ---------------------------------------------------------------------------
// 2. HERO-SPECIFIC SUPPLEMENTAL MATERIALS (Lazy-cached per library instance)
// ---------------------------------------------------------------------------
const _heroMatCache = new WeakMap();

function getHeroMats(mat) {
  if (_heroMatCache.has(mat)) return _heroMatCache.get(mat);

  const heroMats = {
    // Signature gold/cyan-mirrored dome astronaut visor (Vanguard Lead!)
    visorGoldCyan: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f5c542'),
      emissive: new THREE.Color('#0ea5e9'),
      emissiveIntensity: 0.48,
      roughness: 0.06,
      metalness: 0.96,
    }),
    // Secondary metallic gold bezel trim for hero visor ring & clasps
    goldTrim: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#d99b26'),
      emissive: new THREE.Color('#78350f'),
      emissiveIntensity: 0.12,
      roughness: 0.24,
      metalness: 0.90,
    }),
    // Deep teal-slate vanguard mantle fabric (Spellbreak cloth!)
    vanguardMantle: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#164e63'),
      emissive: new THREE.Color('#083344'),
      emissiveIntensity: 0.16,
      roughness: 0.82,
      metalness: 0.08,
      side: THREE.DoubleSide,
    }),
    // Sky-blue luminous ribbon cloth (LYRA-2)
    lyraRibbon: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0ea5e9'),
      emissive: new THREE.Color('#38bdf8'),
      emissiveIntensity: 0.85,
      roughness: 0.42,
      metalness: 0.14,
      side: THREE.DoubleSide,
    }),
    // Rugged charcoal-amber bastion cloth (KNOX-1)
    knoxMantle: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#332920'),
      emissive: new THREE.Color('#7c2d12'),
      emissiveIntensity: 0.10,
      roughness: 0.85,
      metalness: 0.10,
      side: THREE.DoubleSide,
    }),
    // Clean emerald-trimmed medical stole (ORIN-3)
    orinMantle: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0f3d3e'),
      emissive: new THREE.Color('#065f46'),
      emissiveIntensity: 0.16,
      roughness: 0.78,
      metalness: 0.08,
      side: THREE.DoubleSide,
    }),
    // Tattered obsidian-indigo Syndicate dorsal sash
    syndicateSash: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#231630'),
      emissive: new THREE.Color('#581c87'),
      emissiveIntensity: 0.24,
      roughness: 0.78,
      metalness: 0.14,
      side: THREE.DoubleSide,
    }),
    // Glowing emerald glass nanite repair vial (ORIN-3)
    naniteGreen: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#6ee7b7'),
      emissive: new THREE.Color('#10b981'),
      emissiveIntensity: 1.95,
      roughness: 0.12,
      metalness: 0.15,
      transparent: true,
      opacity: 0.90,
    }),
    // Bright sky-blue visor stripe (LYRA-2)
    skyStripe: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#7dd3fc'),
      emissive: new THREE.Color('#38bdf8'),
      emissiveIntensity: 2.1,
      roughness: 0.10,
      metalness: 0.25,
    }),
    // Warm-white compact tactical headlamp (ORIN-3)
    headlampBeam: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#fefce8'),
      emissive: new THREE.Color('#fef08a'),
      emissiveIntensity: 2.2,
      roughness: 0.12,
      metalness: 0.10,
    }),
    // High-intensity horned crimson/magenta visor (Syndicate Raider)
    raiderVisor: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#fb7185'),
      emissive: new THREE.Color('#ec4899'),
      emissiveIntensity: 1.95,
      roughness: 0.10,
      metalness: 0.80,
    }),
    // Amber blast glow (KNOX-1)
    knoxAmberGlow: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#fdba74'),
      emissive: new THREE.Color('#f97316'),
      emissiveIntensity: 1.85,
      roughness: 0.18,
      metalness: 0.15,
    }),
  };

  _heroMatCache.set(mat, heroMats);
  return heroMats;
}

// ---------------------------------------------------------------------------
// 3. HELPERS & VARIANT ARCHETYPES
// ---------------------------------------------------------------------------
function makeSocket(name, x = 0, y = 0, z = 0) {
  const s = new THREE.Object3D();
  s.name = name;
  s.position.set(x, y, z);
  return s;
}

function getVariantConfig(variant, mat, hMat) {
  switch (variant) {
    case 'knox':
      return {
        label: 'KNOX-1',
        height: DIMENSIONS.player.height * 1.03,
        primary: mat.vanguardCeramicDark,
        secondary: mat.vanguardSlate,
        rig: mat.tacticalPolymer,
        undersuit: mat.vanguardSlateDeep,
        accent: mat.botKnox,
        trimMat: hMat.goldTrim,
        glow: hMat.knoxAmberGlow,
        visor: hMat.knoxAmberGlow,
        plume: mat.thrusterCyan,
        mantleMat: hMat.knoxMantle,
        chestScale: [1.14, 1.05, 1.15],
        pelvisScale: [1.14, 1.04, 1.12],
        limbScale: 1.14,
        isEnemy: false,
        style: 'heavy',
      };
    case 'lyra':
      return {
        label: 'LYRA-2',
        height: DIMENSIONS.player.height * 0.99,
        primary: mat.matteCeramic,
        secondary: mat.vanguardSlate,
        rig: mat.tacticalPolymer,
        undersuit: mat.vanguardSlateDeep,
        accent: mat.botLyra,
        trimMat: mat.titanium,
        glow: hMat.skyStripe,
        visor: mat.visorGlow,
        plume: mat.thrusterCyan,
        mantleMat: hMat.lyraRibbon,
        chestScale: [0.90, 0.99, 0.92],
        pelvisScale: [0.91, 0.98, 0.92],
        limbScale: 0.90,
        isEnemy: false,
        style: 'aero',
      };
    case 'orin':
      return {
        label: 'ORIN-3',
        height: DIMENSIONS.player.height,
        primary: mat.matteCeramic,
        secondary: mat.vanguardSlate,
        rig: mat.tacticalOlive,
        undersuit: mat.vanguardSlateDeep,
        accent: mat.botOrin,
        trimMat: mat.titanium,
        glow: mat.getAccentGlow(PALETTE.bots.ORIN_3, 1.75),
        visor: mat.getAccentGlow(PALETTE.bots.ORIN_3, 1.25),
        plume: mat.thrusterCyan,
        mantleMat: hMat.orinMantle,
        chestScale: [1.01, 1.01, 1.04],
        pelvisScale: [1.02, 1.0, 1.02],
        limbScale: 1.0,
        isEnemy: false,
        style: 'engineer',
      };
    case 'enemySoldier':
    case 'enemy':
    case 'syndicate':
      return {
        label: 'SYNDICATE_RAIDER',
        height: DIMENSIONS.enemySoldier.height,
        primary: mat.syndicateObsidian,
        secondary: mat.syndicateIndigo,
        rig: mat.syndicateArmor,
        undersuit: mat.metalDark,
        accent: mat.syndicateIndigo,
        trimMat: mat.syndicateCrimson,
        glow: mat.syndicateMagenta,
        visor: hMat.raiderVisor,
        plume: mat.thrusterMagenta,
        mantleMat: hMat.syndicateSash,
        chestScale: [1.09, 1.05, 1.08],
        pelvisScale: [1.04, 1.02, 1.04],
        limbScale: 1.05,
        isEnemy: true,
        style: 'syndicate',
      };
    case 'player':
    default:
      return {
        label: 'VANGUARD_PLAYER',
        height: DIMENSIONS.player.height,
        primary: mat.matteCeramic,
        secondary: mat.vanguardSlate,
        rig: mat.tacticalPolymer,
        undersuit: mat.vanguardSlateDeep,
        accent: mat.vanguardCyan,
        trimMat: hMat.goldTrim,
        glow: mat.vanguardCyan,
        visor: hMat.visorGoldCyan,
        plume: mat.thrusterCyan,
        mantleMat: hMat.vanguardMantle,
        chestScale: [1.03, 1.02, 1.03],
        pelvisScale: [1.0, 1.0, 1.0],
        limbScale: 1.0,
        isEnemy: false,
        style: 'hero',
      };
  }
}

/**
 * Articulated armored gloved hand (palm, rounded knuckle guard, curled fingers, thumb).
 */
function buildGlovedHand(geo, cfg, mat, sideSign) {
  const g = new THREE.Group();
  const palm = new THREE.Mesh(geo.handPalm, cfg.undersuit);
  palm.position.set(0, 0, 0.020);
  g.add(palm);

  const knuckle = new THREE.Mesh(geo.handKnuckle, cfg.secondary);
  knuckle.rotation.z = Math.PI / 2;
  knuckle.scale.set(0.55, 1.0, 0.72);
  knuckle.position.set(0, 0.018, 0.044);
  g.add(knuckle);

  const fingers = new THREE.Mesh(geo.handFingers, mat.tacticalPolymer);
  fingers.position.set(0, -0.008, 0.068);
  fingers.rotation.x = 0.30;
  g.add(fingers);

  const thumb = new THREE.Mesh(geo.handThumb, mat.tacticalPolymer);
  thumb.position.set(-sideSign * 0.036, -0.014, 0.038);
  thumb.rotation.set(0.20, -sideSign * 0.42, 0);
  g.add(thumb);
  return g;
}

// ---------------------------------------------------------------------------
// 4. MAIN EXPORT: createCharacterModel(variant, materials)
// ---------------------------------------------------------------------------
/**
 * Builds an iconic Apex Legends × Spellbreak astronaut character model with
 * exact hierarchical bones, canonical sockets, and flowing `userData.mantle`.
 *
 * @param {'player'|'knox'|'lyra'|'orin'|'enemySoldier'} [variant='player']
 * @param {object} [materials] - Dictionary from createMaterialsLib()
 * @returns {THREE.Group} Character root group (feet at y = 0.000, forward = +Z)
 */
export function createCharacterModel(variant = 'player', materials = null) {
  const mat = materials || createMaterialsLib(THREE);
  const hMat = getHeroMats(mat);
  const geo = getSharedGeometries();
  const cfg = getVariantConfig(variant, mat, hMat);

  const root = new THREE.Group();
  root.name = 'root';
  root.userData = {
    variant,
    label: cfg.label,
    isEnemy: cfg.isEnemy,
    forwardAxis: '+Z',
    height: cfg.height,
  };

  const scaleFactor = cfg.height / DIMENSIONS.player.height;

  // Eye-height 1P camera pivot + canonical 3P shoulder sockets (+Z forward -> behind is -Z)
  const cameraPivot = makeSocket('cameraPivot', 0, DIMENSIONS.player.eyeHeight, 0);
  cameraPivot.add(makeSocket('SOCKET_Cam_1P_Eye'));
  root.add(cameraPivot);

  const cam3PRight = makeSocket(
    'SOCKET_Cam_3P_RightShoulder',
    DIMENSIONS.player.tpsOffset[0],
    DIMENSIONS.player.tpsOffset[1],
    DIMENSIONS.player.tpsOffset[2]
  );
  const cam3PLeft = makeSocket(
    'SOCKET_Cam_3P_LeftShoulder',
    DIMENSIONS.player.tpsOffsetLeft[0],
    DIMENSIONS.player.tpsOffsetLeft[1],
    DIMENSIONS.player.tpsOffsetLeft[2]
  );
  root.add(cam3PRight);
  root.add(cam3PLeft);

  // ---------------------------------------------------------------------------
  // 1. HIPS / SCULPTED PELVIS / ANGLED TASSETS (world y = 0.90)
  // ---------------------------------------------------------------------------
  const hips = new THREE.Group();
  hips.name = 'hips';
  hips.position.set(0, 0.90, 0);
  root.add(hips);

  const pelvisMesh = new THREE.Mesh(geo.pelvis, cfg.undersuit);
  pelvisMesh.scale.set(...cfg.pelvisScale);
  pelvisMesh.castShadow = true;
  pelvisMesh.receiveShadow = true;
  hips.add(pelvisMesh);

  // Contoured curved belt ring + sculpted front buckle emblem
  const belt = new THREE.Mesh(geo.belt, cfg.rig);
  belt.position.set(0, 0.052, 0);
  belt.scale.set(cfg.pelvisScale[0] * 1.02, 1.0, cfg.pelvisScale[2] * 0.68);
  hips.add(belt);

  const buckle = new THREE.Mesh(geo.coreBezel, cfg.trimMat);
  buckle.position.set(0, 0.052, 0.112 * cfg.pelvisScale[2]);
  buckle.scale.set(0.85, 0.58, 0.72);
  hips.add(buckle);

  const buckleGlow = new THREE.Mesh(geo.coreDisc, cfg.glow);
  buckleGlow.position.set(0, 0.052, 0.125 * cfg.pelvisScale[2]);
  buckleGlow.scale.set(0.55, 0.35, 0.5);
  hips.add(buckleGlow);

  // Cylindrical belt power cells / canisters along rear-hips
  for (const sx of [-1, 1]) {
    const cell = new THREE.Mesh(geo.pouch, cfg.secondary);
    cell.position.set(sx * 0.105 * cfg.pelvisScale[0], 0.048, -0.108 * cfg.pelvisScale[2]);
    cell.rotation.z = sx * 0.12;
    hips.add(cell);

    const cellCap = new THREE.Mesh(geo.vialBand, cfg.glow);
    cellCap.position.set(sx * 0.105 * cfg.pelvisScale[0], 0.092, -0.108 * cfg.pelvisScale[2]);
    cellCap.rotation.x = Math.PI / 2;
    cellCap.scale.set(0.62, 0.62, 0.62);
    hips.add(cellCap);
  }

  // Sculpted angular armor tassets flaring dynamically over outer hips
  const tassetScale = cfg.style === 'heavy' ? [1.28, 1.24, 1.25]
    : cfg.style === 'syndicate' ? [1.15, 1.32, 1.0]
      : cfg.style === 'aero' ? [0.88, 1.05, 0.90]
        : [1.0, 1.0, 1.0];
  for (const sx of [-1, 1]) {
    const tasset = new THREE.Mesh(geo.tasset, cfg.style === 'heavy' ? cfg.accent : cfg.primary);
    tasset.position.set(sx * 0.172 * cfg.pelvisScale[0], -0.025, 0.012);
    tasset.rotation.set(0.08, sx * Math.PI * 0.48, sx * -0.22);
    tasset.scale.set(...tassetScale);
    tasset.castShadow = false;
    hips.add(tasset);

    // Subtle luminous edge accent on tasset
    const tStrip = new THREE.Mesh(geo.trimBar, cfg.glow);
    tStrip.position.set(sx * 0.194 * cfg.pelvisScale[0], -0.030, 0.015);
    tStrip.rotation.z = sx * -0.22;
    tStrip.scale.set(0.55, 0.72, 0.55);
    hips.add(tStrip);
  }

  // ---------------------------------------------------------------------------
  // 2. SPINE / ATHLETIC TAPERED ABDOMEN (world y = 0.98)
  // ---------------------------------------------------------------------------
  const spine = new THREE.Group();
  spine.name = 'spine';
  spine.position.set(0, 0.08, 0);
  hips.add(spine);

  const abdomen = new THREE.Mesh(geo.abdomen, cfg.undersuit);
  abdomen.position.set(0, 0.085, 0);
  abdomen.scale.set(cfg.chestScale[0] * 1.02, 1.0, cfg.chestScale[2] * 0.72);
  abdomen.castShadow = true;
  spine.add(abdomen);

  // Stacked curved armor chevron abdominal plates (heroic muscular taper!)
  for (let i = 0; i < 2; i++) {
    const ab = new THREE.Mesh(geo.abPlate, cfg.secondary);
    ab.position.set(0, 0.055 + i * 0.068, 0.098 * cfg.chestScale[2]);
    ab.scale.set(cfg.chestScale[0] * (0.94 + i * 0.08), 1.0, 1.0);
    ab.castShadow = false;
    spine.add(ab);
  }

  // ---------------------------------------------------------------------------
  // 3. CHEST / HEROIC V-TORSO CUIRASS & ARC REACTOR CORE (world y = 1.14)
  // ---------------------------------------------------------------------------
  const chest = new THREE.Group();
  chest.name = 'chest';
  chest.position.set(0, 0.16, 0);
  spine.add(chest);

  const ribCore = new THREE.Mesh(geo.ribCore, cfg.undersuit);
  ribCore.position.set(0, 0.148, 0);
  ribCore.scale.set(...cfg.chestScale);
  ribCore.castShadow = true;
  ribCore.receiveShadow = true;
  chest.add(ribCore);

  // Main beveled ceramic V-torso cuirass (front & sculpted rear carapace)
  const chestPlate = new THREE.Mesh(geo.chestCuirass, cfg.primary);
  chestPlate.name = 'chestPlate';
  chestPlate.position.set(0, 0.155, 0.098 * cfg.chestScale[2]);
  chestPlate.scale.set(...cfg.chestScale);
  chestPlate.castShadow = true;
  chestPlate.receiveShadow = true;
  chest.add(chestPlate);

  // Layered pectoral armor plate for iconic Apex hard-surface depth
  const pecOverlay = new THREE.Mesh(geo.pecOverlay, cfg.secondary);
  pecOverlay.position.set(0, 0.215, 0.132 * cfg.chestScale[2]);
  pecOverlay.scale.set(...cfg.chestScale);
  pecOverlay.castShadow = false;
  chest.add(pecOverlay);

  const backPlate = new THREE.Mesh(geo.chestCuirass, cfg.secondary);
  backPlate.position.set(0, 0.155, -0.092 * cfg.chestScale[2]);
  backPlate.scale.set(cfg.chestScale[0] * 0.96, cfg.chestScale[1], cfg.chestScale[2] * 0.85);
  chest.add(backPlate);

  // Signature Chest Centerpiece per Hero Archetype
  if (cfg.style === 'engineer') {
    // ORIN-3: Clean crisp glowing emerald medic chevron emblem!
    const chevBacking = new THREE.Mesh(geo.medicChevron, cfg.secondary);
    chevBacking.position.set(0, 0.210, 0.155 * cfg.chestScale[2]);
    chevBacking.scale.set(1.22, 1.22, 1.0);
    chest.add(chevBacking);

    const chevGlow = new THREE.Mesh(geo.medicChevron, cfg.glow);
    chevGlow.position.set(0, 0.210, 0.165 * cfg.chestScale[2]);
    chest.add(chevGlow);

    const corePip = new THREE.Mesh(geo.coreDisc, cfg.glow);
    corePip.position.set(0, 0.258, 0.164 * cfg.chestScale[2]);
    corePip.scale.set(0.55, 0.55, 0.65);
    chest.add(corePip);
  } else if (cfg.style === 'syndicate') {
    // SYNDICATE RAIDER: Glowing rib-vent chest core!
    const furnace = new THREE.Mesh(geo.coreBezel, mat.metalDark);
    furnace.position.set(0, 0.215, 0.155 * cfg.chestScale[2]);
    furnace.scale.set(0.92, 1.18, 0.9);
    chest.add(furnace);

    const furnaceCore = new THREE.Mesh(geo.coreDisc, cfg.glow);
    furnaceCore.position.set(0, 0.215, 0.168 * cfg.chestScale[2]);
    furnaceCore.scale.set(0.75, 1.08, 0.8);
    chest.add(furnaceCore);

    for (const sx of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const rib = new THREE.Mesh(geo.ribVent, cfg.glow);
        rib.position.set(
          sx * (0.095 + i * 0.008) * cfg.chestScale[0],
          0.190 - i * 0.036,
          0.148 * cfg.chestScale[2]
        );
        rib.rotation.set(0, sx * -0.32, sx * -0.28);
        chest.add(rib);
      }
    }
  } else {
    // VANGUARD LEAD (cyan arc core), KNOX-1 (heavy amber core), LYRA-2 (sleek sky core)
    const coreScale = cfg.style === 'heavy' ? 1.24 : cfg.style === 'aero' ? 0.86 : 1.06;
    const bezel = new THREE.Mesh(geo.coreBezel, cfg.trimMat);
    bezel.position.set(0, 0.215, 0.150 * cfg.chestScale[2]);
    bezel.scale.set(coreScale, coreScale, 1.0);
    chest.add(bezel);

    const ring = new THREE.Mesh(geo.coreRing, mat.titanium);
    ring.position.set(0, 0.215, 0.164 * cfg.chestScale[2]);
    ring.scale.set(coreScale, coreScale, 1.0);
    chest.add(ring);

    const disc = new THREE.Mesh(geo.coreDisc, cfg.glow);
    disc.position.set(0, 0.215, 0.165 * cfg.chestScale[2]);
    disc.scale.set(coreScale * 0.96, coreScale * 0.96, 1.0);
    chest.add(disc);

    // Swept luminous collarbone accents framing the arc reactor
    for (const sx of [-1, 1]) {
      const strip = new THREE.Mesh(geo.trimBar, cfg.glow);
      strip.position.set(sx * 0.118 * cfg.chestScale[0], 0.252, 0.146 * cfg.chestScale[2]);
      strip.rotation.set(0.18, sx * -0.25, sx * 0.72);
      strip.scale.set(0.75, 0.82, 0.70);
      chest.add(strip);
    }

    // KNOX-1 bonus heavy hazard chevron trim on lower cuirass
    if (cfg.style === 'heavy') {
      const hazBand = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.042, 0.032), mat.hazardTrim);
      hazBand.position.set(0, 0.055, 0.155 * cfg.chestScale[2]);
      chest.add(hazBand);
    }
  }

  // Astronaut xEMU metal helmet locking ring
  const neckRing = new THREE.Mesh(geo.neckRing, cfg.style === 'hero' ? cfg.trimMat : mat.titanium);
  neckRing.position.set(0, 0.348, 0.0);
  neckRing.rotation.x = Math.PI / 2;
  chest.add(neckRing);

  // KNOX-1 Reinforced Blast Visor Collar (Gorget)
  if (cfg.style === 'heavy') {
    const gorget = new THREE.Mesh(geo.blastCollar, cfg.accent);
    gorget.position.set(0, 0.392, -0.018);
    gorget.rotation.set(Math.PI / 2 + 0.14, 0, Math.PI * 0.81);
    gorget.castShadow = false;
    chest.add(gorget);

    const gorgetTrim = new THREE.Mesh(geo.blastCollar, cfg.glow);
    gorgetTrim.position.set(0, 0.422, -0.015);
    gorgetTrim.rotation.set(Math.PI / 2 + 0.14, 0, Math.PI * 0.81);
    gorgetTrim.scale.set(1.02, 1.02, 0.25);
    chest.add(gorgetTrim);
  }

  // ---------------------------------------------------------------------------
  // 3B. SIGNATURE SPELLBREAK FLOWING MANTLE / SCARF / RIBBONS (`userData.mantle`)
  // ---------------------------------------------------------------------------
  const mantlePivot = new THREE.Group();
  mantlePivot.name = 'mantlePivot';
  const mantleSegments = [];

  if (cfg.style === 'hero') {
    // Vanguard Lead: High sweeping collar + asymmetric flowing cape draped off left shoulder!
    const highCollar = new THREE.Mesh(geo.mantleCollarGeo, cfg.mantleMat);
    highCollar.position.set(0, 0.375, -0.02);
    highCollar.rotation.y = Math.PI * 0.0;
    highCollar.castShadow = false;
    chest.add(highCollar);

    const collarTrim = new THREE.Mesh(new THREE.TorusGeometry(0.158, 0.011, 6, 16, Math.PI * 1.48), cfg.glow);
    collarTrim.position.set(0, 0.432, -0.02);
    collarTrim.rotation.set(Math.PI / 2, 0, Math.PI * 0.76);
    chest.add(collarTrim);

    // Draped asymmetric flowing vanguard mantle angled over left rear shoulder
    mantlePivot.position.set(-0.105, 0.348, -0.145);
    mantlePivot.rotation.set(0.10, 0.24, -0.12);
    chest.add(mantlePivot);

    const segTop = new THREE.Mesh(geo.capeSegTop, cfg.mantleMat);
    segTop.castShadow = true;
    mantlePivot.add(segTop);
    mantleSegments.push(mantlePivot);

    const midPivot = new THREE.Group();
    midPivot.name = 'mantleMid';
    midPivot.position.set(0, -0.32, -0.095);
    midPivot.rotation.set(0.06, 0.0, 0.0);
    mantlePivot.add(midPivot);

    const segBot = new THREE.Mesh(geo.capeSegBot, cfg.mantleMat);
    segBot.castShadow = false;
    midPivot.add(segBot);

    // Glowing cyan rune hem stripe!
    const hemTrim = new THREE.Mesh(geo.capeTrimBot, cfg.glow);
    hemTrim.position.set(0, -0.305, -0.128);
    midPivot.add(hemTrim);
    mantleSegments.push(midPivot);
  } else if (cfg.style === 'aero') {
    // LYRA-2: Twin slim flowing sky-blue energy ribbons flanking winged jump-pack!
    mantlePivot.position.set(0, 0.335, -0.145);
    chest.add(mantlePivot);

    for (const sx of [-1, 1]) {
      const rPivot = new THREE.Group();
      rPivot.name = sx < 0 ? 'ribbonL' : 'ribbonR';
      rPivot.position.set(sx * 0.145, 0, 0.0);
      rPivot.rotation.set(0.16, sx * -0.26, sx * 0.16);
      mantlePivot.add(rPivot);

      const topMesh = new THREE.Mesh(geo.ribbonTop, cfg.mantleMat);
      rPivot.add(topMesh);
      mantleSegments.push(rPivot);

      const tipPivot = new THREE.Group();
      tipPivot.position.set(0, -0.30, -0.115);
      tipPivot.rotation.set(0.08, sx * -0.08, 0);
      rPivot.add(tipPivot);

      const botMesh = new THREE.Mesh(geo.ribbonBot, cfg.glow);
      tipPivot.add(botMesh);
      mantleSegments.push(tipPivot);
    }
  } else if (cfg.style === 'heavy') {
    // KNOX-1: Heavy bastion waist armor surcoat cape tucked cleanly below pack
    mantlePivot.position.set(0, 0.02, -0.128);
    mantlePivot.rotation.set(0.08, 0, 0);
    hips.add(mantlePivot);

    const kTop = new THREE.Mesh(geo.stoleTop, cfg.mantleMat);
    kTop.scale.set(1.25, 0.95, 1.0);
    kTop.castShadow = false;
    mantlePivot.add(kTop);
    mantleSegments.push(mantlePivot);

    const kTip = new THREE.Group();
    kTip.position.set(0, -0.23, -0.065);
    mantlePivot.add(kTip);

    const kBot = new THREE.Mesh(geo.stoleBot, cfg.mantleMat);
    kBot.scale.set(1.25, 0.95, 1.0);
    kTip.add(kBot);

    const kTrim = new THREE.Mesh(geo.capeTrimBot, cfg.glow);
    kTrim.position.set(0, -0.21, -0.095);
    kTrim.scale.set(0.82, 0.72, 0.9);
    kTip.add(kTrim);
    mantleSegments.push(kTip);
  } else if (cfg.style === 'engineer') {
    // ORIN-3: Clean asymmetric emerald-hemmed medic field stole
    mantlePivot.position.set(0.085, 0.34, -0.145);
    mantlePivot.rotation.set(0.10, -0.22, 0.12);
    chest.add(mantlePivot);

    const oTop = new THREE.Mesh(geo.stoleTop, cfg.mantleMat);
    oTop.scale.set(0.88, 1.0, 1.0);
    mantlePivot.add(oTop);
    mantleSegments.push(mantlePivot);

    const oTip = new THREE.Group();
    oTip.position.set(0, -0.24, -0.068);
    mantlePivot.add(oTip);

    const oBot = new THREE.Mesh(geo.stoleBot, cfg.mantleMat);
    oBot.scale.set(0.88, 1.0, 1.0);
    oTip.add(oBot);
    mantleSegments.push(oTip);
  } else {
    // SYNDICATE RAIDER: Sharp crimson-trimmed dorsal sash below plasma backpack
    mantlePivot.position.set(0, 0.03, -0.125);
    mantlePivot.rotation.set(0.12, 0, 0);
    hips.add(mantlePivot);

    const sTop = new THREE.Mesh(geo.stoleTop, cfg.mantleMat);
    mantlePivot.add(sTop);
    mantleSegments.push(mantlePivot);

    const sTip = new THREE.Group();
    sTip.position.set(0, -0.24, -0.068);
    mantlePivot.add(sTip);

    const sBot = new THREE.Mesh(geo.stoleBot, cfg.mantleMat);
    sTip.add(sBot);

    const sTrim = new THREE.Mesh(geo.capeTrimBot, cfg.glow);
    sTrim.position.set(0, -0.225, -0.10);
    sTrim.scale.set(0.68, 0.68, 0.85);
    sTip.add(sTrim);
    mantleSegments.push(sTip);
  }

  root.userData.mantle = mantlePivot;
  root.userData.mantleSegments = mantleSegments;

  // ---------------------------------------------------------------------------
  // 4. HEAD & ICONIC ASTRONAUT DOME HELMET (world y = 1.56, crown ~1.80m)
  // ---------------------------------------------------------------------------
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.42, 0.0);
  chest.add(head);

  const neck = new THREE.Mesh(geo.neck, cfg.undersuit);
  neck.position.set(0, -0.045, 0);
  head.add(neck);

  // Pick silhouette dome shell per archetype
  const domeGeo = cfg.style === 'heavy' ? geo.heavyDome
    : cfg.style === 'aero' ? geo.aeroDome
      : cfg.style === 'syndicate' ? geo.raiderDome
        : geo.astroDome;

  const helmMesh = new THREE.Mesh(domeGeo, cfg.primary);
  helmMesh.position.set(0, 0.072, -0.008);
  helmMesh.scale.set(0.98, 0.98, 1.05);
  helmMesh.castShadow = true;
  head.add(helmMesh);

  // Iconic full curved mirrored astronaut dome visor!
  const visor = new THREE.Mesh(geo.domeVisor, cfg.visor);
  visor.position.set(0, 0.072, 0.014);
  visor.scale.set(cfg.style === 'heavy' ? 1.04 : 0.98, cfg.style === 'heavy' ? 0.92 : 1.0, 1.06);
  head.add(visor);

  // Swept protective brow cowl framing the dome visor
  const browCowl = new THREE.Mesh(geo.browCowl, cfg.secondary);
  browCowl.position.set(0, 0.145, 0.095);
  browCowl.rotation.x = 0.28;
  head.add(browCowl);

  // Sculpted flanking cheek cowls (Apex astronaut signature jawline!)
  for (const sx of [-1, 1]) {
    const cheek = new THREE.Mesh(geo.cheekCowl, cfg.primary);
    cheek.position.set(sx * 0.112, 0.012, 0.082);
    cheek.rotation.set(0.18, sx * -0.58, sx * 0.12);
    head.add(cheek);

    // Side comms ear pod + glowing telemetry ring
    const ear = new THREE.Mesh(geo.earCap, mat.tacticalPolymer);
    ear.position.set(sx * 0.142, 0.056, -0.010);
    ear.rotation.z = Math.PI / 2;
    head.add(ear);

    const earGlow = new THREE.Mesh(geo.earRing, cfg.glow);
    earGlow.position.set(sx * 0.156, 0.056, -0.010);
    earGlow.rotation.y = Math.PI / 2;
    head.add(earGlow);
  }

  // Archetype-defining helmet flair
  if (cfg.style === 'hero') {
    // Vanguard Lead: Crisp gold dome visor bezel rim + cyan crown accent fin
    const visorRim = new THREE.Mesh(geo.earRing, hMat.goldTrim);
    visorRim.position.set(0, 0.072, 0.088);
    visorRim.scale.set(2.95, 2.55, 1.2);
    head.add(visorRim);

    const crownStrip = new THREE.Mesh(geo.trimBar, cfg.glow);
    crownStrip.position.set(0, 0.212, -0.025);
    crownStrip.rotation.x = Math.PI / 2 + 0.18;
    crownStrip.scale.set(1.15, 1.35, 0.85);
    head.add(crownStrip);
  } else if (cfg.style === 'aero') {
    // LYRA-2: Bright glowing sky-blue visor stripe + sharp aero helmet crest fin!
    const stripe = new THREE.Mesh(geo.visorStripe, hMat.skyStripe);
    stripe.position.set(0, 0.092, 0.015);
    stripe.scale.set(0.99, 0.56, 1.07);
    head.add(stripe);

    const crest = new THREE.Mesh(geo.aeroCrest, cfg.accent);
    crest.position.set(0, 0.228, -0.048);
    crest.rotation.y = Math.PI / 2;
    crest.castShadow = false;
    head.add(crest);

    const crestEdge = new THREE.Mesh(geo.trimBar, cfg.glow);
    crestEdge.position.set(0, 0.268, 0.008);
    crestEdge.rotation.x = -0.68;
    crestEdge.scale.set(0.75, 1.25, 0.72);
    head.add(crestEdge);
  } else if (cfg.style === 'heavy') {
    // KNOX-1: Heavy amber brow hood plate & twin cheek blast filters
    const hood = new THREE.Mesh(geo.browCowl, cfg.accent);
    hood.position.set(0, 0.162, 0.098);
    hood.rotation.x = 0.42;
    hood.scale.set(1.14, 1.18, 1.22);
    head.add(hood);

    for (const sx of [-1, 1]) {
      const vent = new THREE.Mesh(geo.vialCap, mat.metalDark);
      vent.position.set(sx * 0.088, -0.022, 0.132);
      vent.rotation.set(Math.PI / 2 - 0.15, 0, sx * -0.35);
      vent.scale.set(0.62, 0.72, 0.62);
      head.add(vent);
    }
  } else if (cfg.style === 'engineer') {
    // ORIN-3: Compact tactical brow headlamp + clean emerald crown stripe + comms antenna
    const lampHousing = new THREE.Mesh(geo.lampRing, mat.titanium);
    lampHousing.position.set(0.068, 0.184, 0.118);
    lampHousing.rotation.set(-0.18, 0.36, 0);
    head.add(lampHousing);

    const lampLens = new THREE.Mesh(geo.lampLens, hMat.headlampBeam);
    lampLens.position.set(0.072, 0.186, 0.125);
    lampLens.rotation.set(-0.18, 0.36, 0);
    head.add(lampLens);

    const ant = new THREE.Mesh(geo.antenna, mat.titanium);
    ant.position.set(-0.145, 0.228, -0.055);
    ant.rotation.z = 0.12;
    head.add(ant);

    const antTip = new THREE.Mesh(geo.coreDisc, cfg.glow);
    antTip.position.set(-0.160, 0.348, -0.055);
    antTip.scale.set(0.36, 0.36, 0.85);
    head.add(antTip);
  } else if (cfg.style === 'syndicate') {
    // SYNDICATE RAIDER: Menacing swept horned crimson/magenta visor!
    const hornStripe = new THREE.Mesh(geo.visorStripe, cfg.glow);
    hornStripe.position.set(0, 0.082, 0.018);
    hornStripe.scale.set(1.04, 0.72, 1.09);
    head.add(hornStripe);

    // Dual swept aggressive horns (zero negative scale: exact mirror via rotation!)
    const hornL = new THREE.Mesh(geo.horn, cfg.glow);
    hornL.position.set(-0.112, 0.195, 0.048);
    hornL.rotation.set(-0.22, Math.PI - 0.24, -0.18);
    hornL.castShadow = false;
    head.add(hornL);

    const hornR = new THREE.Mesh(geo.horn, cfg.glow);
    hornR.position.set(0.112, 0.195, 0.048);
    hornR.rotation.set(-0.22, 0.24, -0.18);
    hornR.castShadow = false;
    head.add(hornR);

    // Sharp chin blade
    const chinSpike = new THREE.Mesh(geo.grappleProng, cfg.primary);
    chinSpike.position.set(0, -0.025, 0.148);
    chinSpike.rotation.x = Math.PI * 0.72;
    chinSpike.scale.set(1.4, 1.15, 1.2);
    head.add(chinSpike);
  }

  // ---------------------------------------------------------------------------
  // 5. ARCHETYPE JETPACKS (Twin Fighter Pods / Quad-Cell / Winged / Nanite Vials / Plasma Cells)
  // ---------------------------------------------------------------------------
  const jetpack = new THREE.Group();
  jetpack.name = 'jetpack';
  jetpack.position.set(0, 0.172, -0.172 * cfg.chestScale[2]);
  chest.add(jetpack);

  if (cfg.style === 'heavy') {
    // KNOX-1: Bulky armored quad-cell backpack generator!
    const coreBox = new THREE.Mesh(geo.quadChassis, cfg.secondary);
    coreBox.castShadow = true;
    jetpack.add(coreBox);

    const cowl = new THREE.Mesh(geo.packCowl, cfg.accent);
    cowl.position.set(0, 0.175, 0.0);
    cowl.scale.set(1.25, 0.9, 0.75);
    jetpack.add(cowl);

    // 2×2 array of glowing amber containment generator cells
    for (const cx of [-0.088, 0.088]) {
      for (const cy of [-0.068, 0.085]) {
        const cell = new THREE.Mesh(geo.vialGlass, cfg.glow);
        cell.position.set(cx, cy, -0.088);
        cell.scale.set(1.12, 0.44, 1.12);
        jetpack.add(cell);

        const capT = new THREE.Mesh(geo.vialCap, mat.titanium);
        capT.position.set(cx, cy + 0.056, -0.088);
        capT.scale.set(1.04, 0.62, 1.04);
        jetpack.add(capT);

        const capB = new THREE.Mesh(geo.vialCap, mat.titanium);
        capB.position.set(cx, cy - 0.056, -0.088);
        capB.scale.set(1.04, 0.62, 1.04);
        jetpack.add(capB);
      }
    }
  } else if (cfg.style === 'engineer') {
    // ORIN-3: Twin illuminated green nanite repair canisters + shoulder emerald sensor dish!
    const chassis = new THREE.Mesh(geo.slimChassis, cfg.secondary);
    chassis.castShadow = true;
    jetpack.add(chassis);

    for (const sx of [-1, 1]) {
      const vial = new THREE.Mesh(geo.vialGlass, hMat.naniteGreen);
      vial.position.set(sx * 0.118, 0.015, -0.036);
      vial.castShadow = false;
      jetpack.add(vial);

      const capT = new THREE.Mesh(geo.vialCap, mat.titanium);
      capT.position.set(sx * 0.118, 0.145, -0.036);
      jetpack.add(capT);

      const capB = new THREE.Mesh(geo.vialCap, mat.titanium);
      capB.position.set(sx * 0.118, -0.115, -0.036);
      jetpack.add(capB);

      const band = new THREE.Mesh(geo.vialBand, cfg.primary);
      band.position.set(sx * 0.118, 0.015, -0.036);
      band.rotation.x = Math.PI / 2;
      jetpack.add(band);
    }

    // Shoulder-mounted glowing emerald sensor dish on articulated arm!
    const dishBoom = new THREE.Mesh(geo.antenna, mat.titanium);
    dishBoom.position.set(0.165, 0.235, 0.025);
    dishBoom.rotation.z = -0.34;
    dishBoom.scale.set(1.9, 0.72, 1.9);
    jetpack.add(dishBoom);

    const dishPivot = new THREE.Group();
    dishPivot.name = 'medicSensorDish';
    dishPivot.position.set(0.215, 0.345, 0.055);
    dishPivot.rotation.set(Math.PI * 0.36, -0.22, -0.18);
    jetpack.add(dishPivot);

    const dish = new THREE.Mesh(geo.sensorDish, cfg.primary);
    dish.castShadow = false;
    dishPivot.add(dish);

    const dishCore = new THREE.Mesh(geo.coreDisc, cfg.glow);
    dishCore.rotation.x = Math.PI / 2;
    dishCore.position.set(0, 0.056, 0);
    dishCore.scale.set(0.65, 0.65, 1.25);
    dishPivot.add(dishCore);

    const dishRing = new THREE.Mesh(geo.earRing, cfg.glow);
    dishRing.rotation.x = Math.PI / 2;
    dishRing.position.set(0, 0.050, 0);
    dishRing.scale.set(1.95, 1.95, 0.75);
    dishPivot.add(dishRing);
  } else if (cfg.style === 'aero') {
    // LYRA-2: Sleek compact core + dramatic swept Valkyrie winged aero jump-pack fins!
    const chassis = new THREE.Mesh(geo.slimChassis, cfg.secondary);
    chassis.scale.set(0.92, 0.92, 0.85);
    chassis.castShadow = true;
    jetpack.add(chassis);

    const spineGlow = new THREE.Mesh(geo.trimBar, cfg.glow);
    spineGlow.position.set(0, 0.01, -0.064);
    spineGlow.scale.set(1.15, 1.85, 0.75);
    jetpack.add(spineGlow);

    // Swept Valkyrie aero wings (mirrored cleanly: outward +/-X, swept back -Z, tilted up +Y!)
    const wingL = new THREE.Mesh(geo.valkyrieWing, cfg.primary);
    wingL.position.set(-0.21, 0.145, -0.055);
    wingL.rotation.set(0.06, Math.PI - 0.28, 0.16);
    wingL.castShadow = false;
    jetpack.add(wingL);

    const wingEdgeL = new THREE.Mesh(geo.trimBar, cfg.glow);
    wingEdgeL.position.set(-0.26, 0.22, -0.095);
    wingEdgeL.rotation.set(0, -0.28, 1.06);
    wingEdgeL.scale.set(0.72, 2.35, 0.82);
    jetpack.add(wingEdgeL);

    const wingR = new THREE.Mesh(geo.valkyrieWing, cfg.primary);
    wingR.position.set(0.21, 0.145, -0.055);
    wingR.rotation.set(0.06, 0.28, 0.16);
    wingR.castShadow = false;
    jetpack.add(wingR);

    const wingEdgeR = new THREE.Mesh(geo.trimBar, cfg.glow);
    wingEdgeR.position.set(0.26, 0.22, -0.095);
    wingEdgeR.rotation.set(0, 0.28, -1.06);
    wingEdgeR.scale.set(0.72, 2.35, 0.82);
    jetpack.add(wingEdgeR);
  } else if (cfg.style === 'syndicate') {
    // SYNDICATE RAIDER: Industrial plasma-cell backpack with glowing crimson/magenta tubes!
    const coreBox = new THREE.Mesh(geo.slimChassis, mat.metalDark);
    coreBox.scale.set(1.22, 1.15, 1.18);
    coreBox.castShadow = true;
    jetpack.add(coreBox);

    for (const sx of [-1, 1]) {
      const tube = new THREE.Mesh(geo.vialGlass, cfg.glow);
      tube.position.set(sx * 0.118, 0.025, -0.052);
      tube.rotation.z = sx * -0.12;
      tube.scale.set(0.92, 0.98, 0.92);
      jetpack.add(tube);

      const capT = new THREE.Mesh(geo.vialCap, cfg.secondary);
      capT.position.set(sx * 0.132, 0.148, -0.052);
      capT.rotation.z = sx * -0.12;
      jetpack.add(capT);

      const capB = new THREE.Mesh(geo.vialCap, cfg.secondary);
      capB.position.set(sx * 0.104, -0.095, -0.052);
      capB.rotation.z = sx * -0.12;
      jetpack.add(capB);
    }

    // Jagged twin-tail dorsal blade fins swept cleanly backward (-Z) & outward
    const finL = new THREE.Mesh(geo.fighterFin, cfg.secondary);
    finL.position.set(-0.20, 0.14, -0.105);
    finL.rotation.set(0.0, -Math.PI / 2 - 0.24, -0.10);
    finL.scale.set(1.15, 1.18, 1.0);
    jetpack.add(finL);

    const finR = new THREE.Mesh(geo.fighterFin, cfg.secondary);
    finR.position.set(0.20, 0.14, -0.105);
    finR.rotation.set(0.0, -Math.PI / 2 + 0.24, -0.10);
    finR.scale.set(1.15, 1.18, 1.0);
    jetpack.add(finR);
  } else {
    // VANGUARD LEAD: Twin sleek fighter-style angled jetpack thrusters w/ glowing fins!
    const coreBox = new THREE.Mesh(geo.slimChassis, cfg.secondary);
    coreBox.castShadow = true;
    jetpack.add(coreBox);

    const spineGlow = new THREE.Mesh(geo.trimBar, cfg.glow);
    spineGlow.position.set(0, 0.015, -0.062);
    spineGlow.scale.set(1.35, 1.95, 0.72);
    jetpack.add(spineGlow);

    for (const sx of [-1, 1]) {
      const pod = new THREE.Mesh(geo.fighterPod, cfg.primary);
      pod.position.set(sx * 0.128, 0.018, -0.032);
      pod.rotation.set(0.10, 0, sx * -0.18);
      pod.castShadow = false;
      jetpack.add(pod);

      const podBand = new THREE.Mesh(geo.vialBand, hMat.goldTrim);
      podBand.position.set(sx * 0.128, 0.045, -0.032);
      podBand.rotation.set(Math.PI / 2 + 0.10, 0, sx * -0.18);
      podBand.scale.set(1.52, 1.52, 1.25);
      jetpack.add(podBand);
    }

    // Swept glowing twin-tail fighter fins on outer pods (swept cleanly backward -Z & outward)
    const finL = new THREE.Mesh(geo.fighterFin, cfg.secondary);
    finL.position.set(-0.195, 0.135, -0.108);
    finL.rotation.set(0.0, -Math.PI / 2 - 0.26, -0.08);
    jetpack.add(finL);
    const finGlowL = new THREE.Mesh(geo.trimBar, cfg.glow);
    finGlowL.position.set(-0.222, 0.215, -0.155);
    finGlowL.rotation.set(-0.52, -0.26, 0.08);
    finGlowL.scale.set(0.62, 1.42, 0.78);
    jetpack.add(finGlowL);

    const finR = new THREE.Mesh(geo.fighterFin, cfg.secondary);
    finR.position.set(0.195, 0.135, -0.108);
    finR.rotation.set(0.0, -Math.PI / 2 + 0.26, -0.08);
    jetpack.add(finR);
    const finGlowR = new THREE.Mesh(geo.trimBar, cfg.glow);
    finGlowR.position.set(0.222, 0.215, -0.155);
    finGlowR.rotation.set(-0.52, 0.26, -0.08);
    finGlowR.scale.set(0.62, 1.42, 0.78);
    jetpack.add(finGlowR);
  }

  // Twin gimbaled vectored thruster nozzles + canonical nozzle sockets + plumes
  const nozzleSpreadX = cfg.style === 'heavy' ? 0.132 : cfg.style === 'aero' ? 0.108 : 0.128;
  const nozzleL = new THREE.Mesh(geo.nozzle, mat.nozzleHeat);
  nozzleL.position.set(-nozzleSpreadX, -0.188, -0.036);
  nozzleL.rotation.set(0.24, 0, -0.12);
  jetpack.add(nozzleL);

  const nozzleR = new THREE.Mesh(geo.nozzle, mat.nozzleHeat);
  nozzleR.position.set(nozzleSpreadX, -0.188, -0.036);
  nozzleR.rotation.set(0.24, 0, 0.12);
  jetpack.add(nozzleR);

  const jetpackL = makeSocket('jetpackL', -(nozzleSpreadX + 0.005), -0.248, -0.058);
  jetpackL.add(makeSocket('SOCKET_Jetpack_Nozzle_L'));
  const plumeL = new THREE.Mesh(geo.plume, cfg.plume);
  plumeL.rotation.x = Math.PI + 0.24;
  plumeL.position.set(0, -0.085, -0.020);
  plumeL.scale.set(0.86, 0.58, 0.86);
  plumeL.name = 'jetPlumeL';
  jetpackL.add(plumeL);
  jetpack.add(jetpackL);

  const jetpackR = makeSocket('jetpackR', nozzleSpreadX + 0.005, -0.248, -0.058);
  jetpackR.add(makeSocket('SOCKET_Jetpack_Nozzle_R'));
  const plumeR = new THREE.Mesh(geo.plume, cfg.plume);
  plumeR.rotation.x = Math.PI + 0.24;
  plumeR.position.set(0, -0.085, -0.020);
  plumeR.scale.set(0.86, 0.58, 0.86);
  plumeR.name = 'jetPlumeR';
  jetpackR.add(plumeR);
  jetpack.add(jetpackR);

  // ---------------------------------------------------------------------------
  // 6. LEFT ARM CHAIN + RUGGED LEFT-FOREARM GRAPPLE GAUNTLET
  // ---------------------------------------------------------------------------
  const shoulderL = new THREE.Group();
  shoulderL.name = 'shoulderL';
  shoulderL.position.set(-0.228 * cfg.chestScale[0], 0.252, 0.0);
  chest.add(shoulderL);

  buildPauldron(shoulderL, geo, cfg, -1);

  const upperArmL = new THREE.Group();
  upperArmL.name = 'upperArmL';
  upperArmL.position.set(-0.062, -0.02, 0.0);
  shoulderL.add(upperArmL);

  const upperMeshL = new THREE.Mesh(geo.upperArmCore, cfg.undersuit);
  upperMeshL.position.set(0.0, -0.12, 0.025);
  upperMeshL.rotation.x = -0.22;
  upperMeshL.scale.set(cfg.limbScale, 1.0, cfg.limbScale);
  upperMeshL.castShadow = true;
  upperArmL.add(upperMeshL);

  const bicepL = new THREE.Mesh(geo.bicepPlate, cfg.primary);
  bicepL.position.set(-0.030 * cfg.limbScale, -0.115, 0.025);
  bicepL.rotation.set(-0.22, -Math.PI * 0.45, 0.08);
  bicepL.scale.set(cfg.limbScale, 1.0, cfg.limbScale);
  bicepL.castShadow = false;
  upperArmL.add(bicepL);

  const forearmL = new THREE.Group();
  forearmL.name = 'forearmL';
  forearmL.position.set(0.01, -0.25, 0.05);
  upperArmL.add(forearmL);

  const elbowL = new THREE.Mesh(geo.elbowBall, cfg.secondary);
  elbowL.scale.setScalar(cfg.limbScale);
  forearmL.add(elbowL);

  const foreMeshL = new THREE.Mesh(geo.forearmCore, cfg.undersuit);
  foreMeshL.position.set(0.01, -0.055, 0.105);
  foreMeshL.rotation.x = -1.10;
  foreMeshL.scale.set(cfg.limbScale, 1.0, cfg.limbScale);
  foreMeshL.castShadow = true;
  forearmL.add(foreMeshL);

  const foreArmorL = new THREE.Mesh(geo.vambrace, cfg.style === 'heavy' ? cfg.accent : cfg.primary);
  foreArmorL.position.set(0.004, -0.044, 0.10);
  foreArmorL.rotation.x = -1.10;
  foreArmorL.scale.set(cfg.limbScale * (cfg.style === 'heavy' ? 1.18 : 1.0), 1.0, cfg.limbScale);
  foreArmorL.castShadow = false;
  forearmL.add(foreArmorL);

  const wristSealL = new THREE.Mesh(geo.wristSeal, cfg.trimMat);
  wristSealL.position.set(0.018, -0.098, 0.185);
  wristSealL.rotation.x = 0.45;
  forearmL.add(wristSealL);

  // Rugged Left-Forearm Grapple Gauntlet w/ Exposed Coiled Cable Drum
  const grappleMesh = new THREE.Group();
  grappleMesh.name = 'grappleLauncherMesh';
  grappleMesh.position.set(-0.028 * cfg.limbScale, -0.012, 0.125);
  forearmL.add(grappleMesh);

  const gBody = new THREE.Mesh(geo.grappleHousing, mat.metalDark);
  grappleMesh.add(gBody);

  const gCowl = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.016, 0.068), cfg.accent);
  gCowl.position.set(0, 0.032, 0.028);
  grappleMesh.add(gCowl);

  const gDrum = new THREE.Mesh(geo.grappleDrum, mat.titanium);
  gDrum.position.set(-0.040, -0.006, -0.022);
  gDrum.rotation.z = Math.PI / 2;
  grappleMesh.add(gDrum);

  const gCoil = new THREE.Mesh(geo.grappleCoil, cfg.glow);
  gCoil.position.set(-0.042, -0.006, -0.022);
  gCoil.rotation.y = Math.PI / 2;
  grappleMesh.add(gCoil);

  const gBarrel = new THREE.Mesh(geo.grappleBarrel, cfg.glow);
  gBarrel.rotation.x = Math.PI / 2;
  gBarrel.position.set(0, 0.008, 0.118);
  grappleMesh.add(gBarrel);

  for (const px of [-0.018, 0.018]) {
    const prong = new THREE.Mesh(geo.grappleProng, mat.titanium);
    prong.rotation.x = Math.PI / 2;
    prong.position.set(px, 0.008, 0.180);
    grappleMesh.add(prong);
  }

  const handL = new THREE.Group();
  handL.name = 'handL';
  handL.position.set(0.02, -0.11, 0.20);
  forearmL.add(handL);
  handL.add(buildGlovedHand(geo, cfg, mat, -1));

  // Canonical left-wrist grapple & slate sockets
  const leftWristSocket = makeSocket('leftWristSocket', 0, 0, 0);
  leftWristSocket.add(makeSocket('SOCKET_Grapple_Anchor', -0.02, 0.08, 0.15));
  leftWristSocket.add(makeSocket('SOCKET_Grapple_Launcher', -0.02, 0.08, 0.0));
  leftWristSocket.add(makeSocket('SOCKET_TacticalSlate_Hold', 0.04, 0.06, -0.04));
  handL.add(leftWristSocket);

  // ---------------------------------------------------------------------------
  // 7. RIGHT ARM CHAIN + RIGHT-HAND WEAPON SOCKET
  // ---------------------------------------------------------------------------
  const shoulderR = new THREE.Group();
  shoulderR.name = 'shoulderR';
  shoulderR.position.set(0.228 * cfg.chestScale[0], 0.252, 0.0);
  chest.add(shoulderR);

  buildPauldron(shoulderR, geo, cfg, 1);

  const upperArmR = new THREE.Group();
  upperArmR.name = 'upperArmR';
  upperArmR.position.set(0.062, -0.02, 0.0);
  shoulderR.add(upperArmR);

  const upperMeshR = new THREE.Mesh(geo.upperArmCore, cfg.undersuit);
  upperMeshR.position.set(0.0, -0.12, 0.025);
  upperMeshR.rotation.x = -0.22;
  upperMeshR.scale.set(cfg.limbScale, 1.0, cfg.limbScale);
  upperMeshR.castShadow = true;
  upperArmR.add(upperMeshR);

  const bicepR = new THREE.Mesh(geo.bicepPlate, cfg.primary);
  bicepR.position.set(0.030 * cfg.limbScale, -0.115, 0.025);
  bicepR.rotation.set(-0.22, Math.PI * 0.45, -0.08);
  bicepR.scale.set(cfg.limbScale, 1.0, cfg.limbScale);
  bicepR.castShadow = false;
  upperArmR.add(bicepR);

  const forearmR = new THREE.Group();
  forearmR.name = 'forearmR';
  forearmR.position.set(-0.01, -0.25, 0.05);
  upperArmR.add(forearmR);

  const elbowR = new THREE.Mesh(geo.elbowBall, cfg.secondary);
  elbowR.scale.setScalar(cfg.limbScale);
  forearmR.add(elbowR);

  const foreMeshR = new THREE.Mesh(geo.forearmCore, cfg.undersuit);
  foreMeshR.position.set(-0.01, -0.055, 0.105);
  foreMeshR.rotation.x = -1.10;
  foreMeshR.scale.set(cfg.limbScale, 1.0, cfg.limbScale);
  foreMeshR.castShadow = true;
  forearmR.add(foreMeshR);

  const foreArmorR = new THREE.Mesh(geo.vambrace, cfg.style === 'heavy' ? cfg.accent : cfg.primary);
  foreArmorR.position.set(-0.004, -0.044, 0.10);
  foreArmorR.rotation.x = -1.10;
  foreArmorR.scale.set(cfg.limbScale * (cfg.style === 'heavy' ? 1.18 : 1.0), 1.0, cfg.limbScale);
  foreArmorR.castShadow = false;
  forearmR.add(foreArmorR);

  const wristSealR = new THREE.Mesh(geo.wristSeal, cfg.trimMat);
  wristSealR.position.set(-0.018, -0.098, 0.185);
  wristSealR.rotation.x = 0.45;
  forearmR.add(wristSealR);

  const handR = new THREE.Group();
  handR.name = 'handR';
  handR.position.set(-0.02, -0.11, 0.20);
  forearmR.add(handR);
  handR.add(buildGlovedHand(geo, cfg, mat, 1));

  // Canonical right-hand weapon socket
  const rightHandSocket = makeSocket('rightHandSocket', 0, 0, 0);
  rightHandSocket.add(makeSocket('SOCKET_Weapon_R', 0, 0, 0));
  handR.add(rightHandSocket);

  // ---------------------------------------------------------------------------
  // 8. ATHLETIC SCULPTED LEGS & GROUNDED ASTRONAUT MAG-BOOTS (y = 0.000!)
  // ---------------------------------------------------------------------------
  function buildLeg(sideSign, suffix) {
    const thigh = new THREE.Group();
    thigh.name = `thigh${suffix}`;
    thigh.position.set(sideSign * 0.128 * cfg.pelvisScale[0], -0.02, 0.0); // world y = 0.88

    const thighMesh = new THREE.Mesh(geo.thighCore, cfg.undersuit);
    thighMesh.position.set(0, -0.19, 0);
    thighMesh.scale.set(cfg.limbScale, 1.0, cfg.limbScale);
    thighMesh.castShadow = true;
    thigh.add(thighMesh);

    const thighPlate = new THREE.Mesh(geo.thighPlate, cfg.primary);
    thighPlate.position.set(sideSign * 0.044 * cfg.limbScale, -0.185, 0.014);
    thighPlate.rotation.y = sideSign * 0.26;
    thighPlate.scale.set(cfg.limbScale, 1.0, cfg.limbScale);
    thighPlate.castShadow = false;
    thigh.add(thighPlate);

    // Side utility canister on left thigh / sleek side holster cell on right thigh
    const sidePod = new THREE.Mesh(geo.pouch, cfg.rig);
    sidePod.position.set(sideSign * 0.098 * cfg.limbScale, -0.145, 0.010);
    sidePod.scale.set(sideSign > 0 ? 1.15 : 0.95, sideSign > 0 ? 1.45 : 1.0, 0.95);
    thigh.add(sidePod);

    const shin = new THREE.Group();
    shin.name = `shin${suffix}`;
    shin.position.set(0, -0.40, 0.0); // world y = 0.48
    thigh.add(shin);

    const knee = new THREE.Mesh(geo.kneeShield, cfg.accent);
    knee.position.set(0, 0.008, 0.068 * cfg.limbScale);
    knee.scale.set(cfg.style === 'heavy' ? 1.32 : cfg.limbScale, cfg.style === 'heavy' ? 1.25 : 1.0, cfg.limbScale);
    knee.castShadow = false;
    shin.add(knee);

    const shinMesh = new THREE.Mesh(geo.shinCore, cfg.undersuit);
    shinMesh.position.set(0, -0.19, -0.006);
    shinMesh.scale.set(cfg.limbScale, 1.0, cfg.limbScale);
    shinMesh.castShadow = true;
    shin.add(shinMesh);

    const greave = new THREE.Mesh(geo.shinGreave, cfg.style === 'heavy' ? cfg.primary : cfg.secondary);
    greave.position.set(0, -0.185, 0.048 * cfg.limbScale);
    greave.scale.set(
      cfg.style === 'heavy' ? 1.38 : cfg.limbScale,
      cfg.style === 'heavy' ? 1.08 : 1.0,
      cfg.style === 'heavy' ? 1.35 : cfg.limbScale
    );
    greave.castShadow = false;
    shin.add(greave);

    // Subtle luminous greave trim line
    const greaveGlow = new THREE.Mesh(geo.trimBar, cfg.glow);
    greaveGlow.position.set(sideSign * 0.056 * cfg.limbScale, -0.185, 0.054 * cfg.limbScale);
    greaveGlow.scale.set(0.50, 1.15, 0.55);
    shin.add(greaveGlow);

    // KNOX-1 heavy shin blast guard overlay
    if (cfg.style === 'heavy') {
      const blastGuard = new THREE.Mesh(geo.shinGreave, cfg.accent);
      blastGuard.position.set(0, -0.175, 0.088);
      blastGuard.scale.set(1.22, 0.85, 0.65);
      shin.add(blastGuard);
    }

    // Dynamic sculpted astronaut mag-boot strictly grounded at world y = 0.000!
    const boot = new THREE.Group();
    boot.name = `boot${suffix}`;
    boot.position.set(0, -0.39, 0.0); // world y = 0.090
    shin.add(boot);

    const ankle = new THREE.Mesh(geo.ankleBall, cfg.secondary);
    ankle.position.set(0, 0.005, 0.0);
    boot.add(ankle);

    const upper = new THREE.Mesh(geo.bootUpper, cfg.primary);
    upper.position.set(0, -0.025, 0.046);
    upper.scale.set(cfg.style === 'heavy' ? 1.14 : 1.0, 1.0, 1.0);
    upper.castShadow = true;
    upper.receiveShadow = true;
    boot.add(upper);

    // Boot sole (height 0.022, y = -0.070 -> bottom -0.081)
    const sole = new THREE.Mesh(geo.bootSole, mat.tacticalPolymer);
    sole.position.set(0, -0.070, 0.056);
    sole.scale.set(cfg.style === 'heavy' ? 1.12 : 1.0, 1.0, 1.0);
    boot.add(sole);

    // Deep tread lugs (height 0.018, center y = -0.081 -> bottom EXACTLY -0.090 -> world y = 0.000!)
    for (const lz of [-0.045, 0.052, 0.148]) {
      const lug = new THREE.Mesh(geo.bootLug, mat.metalDark);
      lug.position.set(0, -0.081, lz);
      lug.scale.set(cfg.style === 'heavy' ? 1.12 : 1.0, 1.0, 1.0);
      boot.add(lug);
    }

    return thigh;
  }

  const thighL = buildLeg(-1, 'L');
  const thighR = buildLeg(1, 'R');
  hips.add(thighL);
  hips.add(thighR);

  // Uniform variant scale keeps boots strictly grounded at y = 0.000!
  if (Math.abs(scaleFactor - 1.0) > 0.001) {
    root.scale.setScalar(scaleFactor);
  }

  // Ergonomic bone & socket map
  root.userData.sockets = {
    cameraPivot,
    SOCKET_Cam_3P_RightShoulder: cam3PRight,
    SOCKET_Cam_3P_LeftShoulder: cam3PLeft,
    torso: spine,
    spine,
    chest,
    head,
    shoulderL,
    shoulderR,
    armL: upperArmL,
    armR: upperArmR,
    upperArmL,
    upperArmR,
    forearmL,
    forearmR,
    handL,
    handR,
    legL: thighL,
    legR: thighR,
    thighL,
    thighR,
    shinL: thighL.getObjectByName('shinL'),
    shinR: thighR.getObjectByName('shinR'),
    bootL: thighL.getObjectByName('bootL'),
    bootR: thighR.getObjectByName('bootR'),
    leftWristSocket,
    rightHandSocket,
    jetpackL,
    jetpackR,
  };

  return root;
}

/**
 * Helper to construct archetype-specific shoulder pauldrons with ZERO negative scales.
 */
function buildPauldron(shoulderGroup, geo, cfg, sideSign) {
  if (cfg.style === 'heavy') {
    // KNOX-1: Massive layered rounded heavy pauldrons w/ glowing amber blast trim!
    const outerDome = new THREE.Mesh(geo.heavyPauldron, cfg.primary);
    outerDome.position.set(sideSign * 0.075, 0.015, 0);
    outerDome.rotation.z = sideSign * -0.58;
    outerDome.scale.set(1.16, 1.05, 1.18);
    outerDome.castShadow = true;
    shoulderGroup.add(outerDome);

    const innerCap = new THREE.Mesh(geo.heavyPauldron, cfg.accent);
    innerCap.position.set(sideSign * 0.048, 0.045, 0);
    innerCap.rotation.z = sideSign * -0.45;
    innerCap.scale.set(1.06, 0.90, 1.08);
    shoulderGroup.add(innerCap);

    const amberRim = new THREE.Mesh(geo.vialBand, cfg.glow);
    amberRim.position.set(sideSign * 0.118, -0.025, 0);
    amberRim.rotation.set(Math.PI / 2, sideSign * 0.58, 0);
    amberRim.scale.set(2.55, 2.55, 1.65);
    shoulderGroup.add(amberRim);
  } else if (cfg.style === 'syndicate') {
    // SYNDICATE RAIDER: Jagged aggressive spike pauldrons w/ crimson/magenta trim!
    const spk = new THREE.Mesh(geo.spikePauldron, cfg.primary);
    spk.position.set(sideSign * 0.072, 0.038, 0);
    spk.rotation.set(0, sideSign > 0 ? 0 : Math.PI, sideSign * -0.18);
    spk.scale.set(1.08, 1.12, 1.06);
    spk.castShadow = false;
    shoulderGroup.add(spk);

    const edgeGlow = new THREE.Mesh(geo.trimBar, cfg.glow);
    edgeGlow.position.set(sideSign * 0.132, 0.105, 0);
    edgeGlow.rotation.z = sideSign * -0.52;
    edgeGlow.scale.set(0.75, 1.25, 0.95);
    shoulderGroup.add(edgeGlow);
  } else if (cfg.style === 'aero') {
    // LYRA-2: Sleek agile swept crescent shoulder shells (exact outward mirror!)
    const p = new THREE.Mesh(geo.pauldron, cfg.accent);
    p.position.set(sideSign * 0.052, 0.028, 0);
    p.rotation.set(0, sideSign > 0 ? 0 : Math.PI, -0.34);
    p.scale.set(0.92, 0.88, 0.94);
    p.castShadow = false;
    shoulderGroup.add(p);

    const stripe = new THREE.Mesh(geo.trimBar, cfg.glow);
    stripe.position.set(sideSign * 0.088, 0.052, 0);
    stripe.rotation.z = sideSign * -0.45;
    stripe.scale.set(0.62, 0.72, 0.82);
    shoulderGroup.add(stripe);
  } else {
    // VANGUARD LEAD & ORIN-3: Sleek layered contoured hero pauldrons (exact outward mirror!)
    const p = new THREE.Mesh(geo.pauldron, cfg.style === 'hero' ? cfg.primary : cfg.accent);
    p.position.set(sideSign * 0.062, 0.030, 0);
    p.rotation.set(0, sideSign > 0 ? 0 : Math.PI, -0.28);
    p.scale.set(1.04, 1.0, 1.02);
    p.castShadow = false;
    shoulderGroup.add(p);

    const trim = new THREE.Mesh(geo.trimBar, cfg.style === 'hero' ? cfg.accent : cfg.glow);
    trim.position.set(sideSign * 0.098, 0.048, 0);
    trim.rotation.z = sideSign * -0.38;
    trim.scale.set(0.75, 0.82, 1.25);
    shoulderGroup.add(trim);
  }
}

/**
 * Convenience alias matching types.md exports.
 */
export function createEnemySoldierModel(materials = null) {
  return createCharacterModel('enemySoldier', materials);
}
