/**
 * Space Attack 3JS — 1.4 Rigs & Animations / animator-vehicles.js
 * Zero-GC procedural animations for:
 *   - Viper-Mk4 Personal Fighter (banking, pitch/roll, wingtip tilt, thruster scaling, pad hover, gear tuck, canopy lift)
 *   - Syndicate Dart Enemy Fighter (aggressive banking, combat weave, pulsing engine glow)
 *   - Friendly Mothership (pulsing core cyan->amber->red, hyperdrive ring speed & glow scaling to 100%)
 *   - Enemy Mothership (1.5s hyperspace warp-in stretch/settle, rotating 4 shield gens, magenta core pulse, 4.0s death wobble)
 *
 * Coordinate convention: Y-up, right-handed, -Z forward, +X right, -X left.
 * Browser-native ES module (zero bundler, zero TypeScript).
 */

import * as THREE from '../vendor/three.module.js';
import { THREE_CONFIG, PALETTE, SHIP_POWER } from '../1.1 Universal Contracts/constants.js';

const TAU = Math.PI * 2;
const WARP_DURATION_SEC = 1.5;
const DEATH_DURATION_SEC = 4.0;

// Pre-allocated module-level color constants & scratch objects (ZERO GC!)
const _cCyan = new THREE.Color(PALETTE.vanguard.cyan);
const _cCyanBright = new THREE.Color('#a5f3fc');
const _cAmber = new THREE.Color(PALETTE.vanguard.amber);
const _cRed = new THREE.Color(PALETTE.syndicate.crimson);
const _cMagenta = new THREE.Color(PALETTE.syndicate.magenta);
const _cMagentaGlow = new THREE.Color(PALETTE.syndicate.magentaGlow);
const _cWhiteHot = new THREE.Color('#fff1f2');
const _cCanopyClosed = new THREE.Color(PALETTE.vanguard.visor);
const _cCanopyOpen = new THREE.Color(PALETTE.vanguard.cyanSoft);
const _cTmp = new THREE.Color();
const _cTmp2 = new THREE.Color();

/** WeakMap stores per-vehicle persistent animation state & cached child refs (auto-GC on disposal!). */
const _stateCache = new WeakMap();

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function dampAlpha(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

function findFirst(root, names) {
  for (let i = 0; i < names.length; i++) {
    const obj = root.getObjectByName(names[i]);
    if (obj) return obj;
  }
  return null;
}

function cacheMat(obj) {
  if (!obj) return null;
  if (obj.material && obj.material.isMaterial) return obj.material;
  let found = null;
  obj.traverse((child) => {
    if (!found && child.isMesh && child.material && child.material.isMaterial) {
      found = child.material;
    }
  });
  return found;
}

function setEmissive(mat, color, intensity) {
  if (!mat) return;
  if (mat.emissive && mat.emissive.isColor) {
    mat.emissive.copy(color);
    if (typeof mat.emissiveIntensity === 'number') {
      mat.emissiveIntensity = intensity;
    }
  } else if (mat.uniforms && mat.uniforms.uEmissive && mat.uniforms.uEmissive.value) {
    mat.uniforms.uEmissive.value.copy(color);
    if (mat.uniforms.uEmissiveIntensity) {
      mat.uniforms.uEmissiveIntensity.value = intensity;
    }
  } else if (mat.color && mat.color.isColor) {
    mat.color.copy(color);
  }
}

function setShieldOpacity(mat, opacity) {
  if (!mat) return;
  if (mat.uniforms && mat.uniforms.uOpacity) {
    mat.uniforms.uOpacity.value = opacity;
  } else if (typeof mat.opacity === 'number') {
    mat.opacity = opacity;
  }
}

export function resetVehicleAnimState(obj) {
  if (obj) _stateCache.delete(obj);
}

// ---------------------------------------------------------------------------
// 1. PERSONAL SHIP: VIPER-MK4
// ---------------------------------------------------------------------------
function getPersonalShipCache(shipObj) {
  let c = _stateCache.get(shipObj);
  if (c) return c;

  const visualRoot = findFirst(shipObj, ['hullVisual', 'hull', 'modelRoot', 'body']) || shipObj;
  const thrusterL = findFirst(shipObj, ['thrusterL', 'thrusterFlameL', 'engineGlowL', 'engineL']);
  const thrusterR = findFirst(shipObj, ['thrusterR', 'thrusterFlameR', 'engineGlowR', 'engineR']);
  const wingTipL = findFirst(shipObj, ['wingTipL', 'stabilizerL', 'aileronL', 'flapL', 'canardL']);
  const wingTipR = findFirst(shipObj, ['wingTipR', 'stabilizerR', 'aileronR', 'flapR', 'canardR']);
  const gearGroup = findFirst(shipObj, ['landingGear', 'gearGroup', 'gear']);
  const gearL = findFirst(shipObj, ['gearL', 'landingGearL']);
  const gearR = findFirst(shipObj, ['gearR', 'landingGearR']);
  const gearF = findFirst(shipObj, ['gearF', 'landingGearF', 'gearFront']);
  const canopy = findFirst(shipObj, ['canopyPivot', 'canopy', 'cockpitCanopy', 'canopyGlass']);
  const shieldBubble = findFirst(shipObj, ['shieldBubble', 'shield']);

  c = {
    time: 0,
    visualRoot,
    baseVisualRotX: visualRoot.rotation.x,
    baseVisualRotY: visualRoot.rotation.y,
    baseVisualRotZ: visualRoot.rotation.z,
    baseVisualPosY: visualRoot.position.y,

    thrusterL,
    thrusterR,
    thrusterLBaseScale: thrusterL ? thrusterL.scale.clone() : null,
    thrusterRBaseScale: thrusterR ? thrusterR.scale.clone() : null,
    thrusterLMat: cacheMat(thrusterL),
    thrusterRMat: cacheMat(thrusterR),

    wingTipL,
    wingTipR,
    wingTipLBaseX: wingTipL ? wingTipL.rotation.x : 0,
    wingTipRBaseX: wingTipR ? wingTipR.rotation.x : 0,
    wingTipLBaseZ: wingTipL ? wingTipL.rotation.z : 0,
    wingTipRBaseZ: wingTipR ? wingTipR.rotation.z : 0,

    gearGroup,
    gearL, gearR, gearF,
    gearBasePosY: gearGroup ? gearGroup.position.y : 0,
    gearLBaseX: gearL ? gearL.rotation.x : 0,
    gearRBaseX: gearR ? gearR.rotation.x : 0,
    gearFBaseX: gearF ? gearF.rotation.x : 0,

    canopy,
    canopyBaseRotX: canopy ? canopy.rotation.x : 0,
    canopyBasePosY: canopy ? canopy.position.y : 0,
    canopyIsDirectGlass: !!(canopy && canopy.name === 'canopyGlass'),
    canopyMat: cacheMat(canopy),

    shieldBubble,
    shieldMat: cacheMat(shieldBubble),

    // Smoothed dynamic states
    bankRoll: 0,
    pitchTilt: 0,
    yawTrim: 0,
    plumeScale: 0.35,
    gearDeploy: 1,
    canopyOpenAmt: 0,
    shieldFlash: 0,
    hoverOffset: 0,
  };

  _stateCache.set(shipObj, c);
  return c;
}

/**
 * Animates a Viper-Mk4 fighter (dynamic banking, thruster plume power scaling,
 * wingtip stabilizer tilt, landing gear tuck, canopy lift/tint, and pad hover bob).
 *
 * @param {THREE.Object3D} shipObj
 * @param {number} rawDt
 * @param {object} [state]
 */
export function animatePersonalShip(shipObj, rawDt, state) {
  if (!shipObj) return;
  const dt = clamp(rawDt || 0, 0, THREE_CONFIG.maxDelta);
  const s = state || _EMPTY;
  const c = getPersonalShipCache(shipObj);
  c.time += dt;

  const isLanded = !!s.isLanded || !!s.isDocked || !!s.onPad;
  const isOccupied = s.isOccupied !== undefined ? !!s.isOccupied : !isLanded;
  const isBoosting = !!s.isBoosting || !!s.boosting;
  const speed = s.speed || 0;
  const throttle = clamp(
    s.throttle !== undefined ? s.throttle : (isLanded ? 0.08 : clamp(speed / 38, 0.25, 1.0)),
    0,
    1.6
  );

  // Normalize powerSpeed (10..80 -> 0..1, default balanced 34)
  const rawPSpd = s.powerSpeed !== undefined
    ? s.powerSpeed
    : (s.pSpd !== undefined ? s.pSpd : 34);
  const pSpdNorm = clamp((rawPSpd - SHIP_POWER.MIN) / (SHIP_POWER.MAX - SHIP_POWER.MIN), 0, 1);

  const turnInput = clamp(s.turnRate !== undefined ? s.turnRate : (s.steer || 0), -1.5, 1.5);
  const strafeInput = clamp(s.strafeInput || s.moveRight || 0, -1, 1);
  const pitchInput = clamp(s.pitchInput || s.pitchRate || 0, -1.5, 1.5);
  const rollOverride = s.rollInput !== undefined ? clamp(s.rollInput, -1, 1) : 0;

  // Dynamic bank/pitch/yaw response (zero fight against root transform when visualRoot is separate!)
  const targetRoll = isLanded
    ? 0
    : clamp(-turnInput * 0.52 - strafeInput * 0.42 - rollOverride * 0.65, -0.88, 0.88);
  const targetPitch = isLanded
    ? 0
    : clamp(pitchInput * 0.26 + (isBoosting ? 0.06 : 0), -0.38, 0.38);
  const targetYaw = isLanded ? 0 : clamp(-turnInput * 0.10, -0.18, 0.18);

  const resp = dampAlpha(isLanded ? 8 : 11, dt);
  c.bankRoll = lerp(c.bankRoll, targetRoll, resp);
  c.pitchTilt = lerp(c.pitchTilt, targetPitch, resp);
  c.yawTrim = lerp(c.yawTrim, targetYaw, resp);

  // Subtle hover bob on launch pad (idle engine hum!)
  const targetHover = isLanded
    ? Math.sin(c.time * 2.4) * 0.065 + (isOccupied ? 0.14 : 0.02)
    : 0;
  c.hoverOffset = lerp(c.hoverOffset, targetHover, dampAlpha(7, dt));

  if (c.visualRoot !== shipObj) {
    c.visualRoot.rotation.set(
      c.baseVisualRotX + c.pitchTilt,
      c.baseVisualRotY + c.yawTrim,
      c.baseVisualRotZ + c.bankRoll
    );
    c.visualRoot.position.y = c.baseVisualPosY + c.hoverOffset;
  } else if (isLanded) {
    // When no separate visualRoot exists, only apply subtle pad hover micro-tilt to avoid fighting physics root rotation
    c.visualRoot.rotation.z = lerp(c.visualRoot.rotation.z, Math.sin(c.time * 1.7) * 0.014, dampAlpha(6, dt));
  }

  // Wingtip stabilizer / aileron tilt reacting dynamically to roll & pitch
  const aileronDeflect = c.bankRoll * 0.55;
  const elevDeflect = c.pitchTilt * 0.5;
  if (c.wingTipL) {
    c.wingTipL.rotation.x = c.wingTipLBaseX + elevDeflect + aileronDeflect;
    c.wingTipL.rotation.z = c.wingTipLBaseZ + (isBoosting ? 0.22 : 0) + (isLanded ? 0.18 : 0);
  }
  if (c.wingTipR) {
    c.wingTipR.rotation.x = c.wingTipRBaseX + elevDeflect - aileronDeflect;
    c.wingTipR.rotation.z = c.wingTipRBaseZ - (isBoosting ? 0.22 : 0) - (isLanded ? 0.18 : 0);
  }

  // Glowing thruster plume scaling based on throttle + boost + powerSpeed!
  const boostBonus = isBoosting ? 0.95 : 0;
  const powerScale = 0.72 + pSpdNorm * 0.68; // 0.72x at P_spd=10 -> 1.40x at P_spd=80
  const targetPlume = (isLanded && !isOccupied ? 0.12 : clamp(0.28 + throttle * 0.85 + boostBonus, 0.2, 2.2)) * powerScale;
  c.plumeScale = lerp(c.plumeScale, targetPlume, dampAlpha(18, dt));

  const flicker = 0.90 + Math.sin(c.time * 46.0) * 0.10;
  const plumeLen = c.plumeScale * flicker;
  const plumeRad = clamp(0.68 + c.plumeScale * 0.28, 0.45, 1.38);

  if (c.thrusterL && c.thrusterLBaseScale) {
    c.thrusterL.scale.set(
      c.thrusterLBaseScale.x * plumeRad,
      c.thrusterLBaseScale.y * plumeRad,
      c.thrusterLBaseScale.z * plumeLen
    );
  }
  if (c.thrusterR && c.thrusterRBaseScale) {
    c.thrusterR.scale.set(
      c.thrusterRBaseScale.x * plumeRad,
      c.thrusterRBaseScale.y * plumeRad,
      c.thrusterRBaseScale.z * plumeLen
    );
  }

  // Thruster emissive shifts cyan -> blazing bright cyan/amber under boost & high P_spd
  _cTmp.copy(_cCyan).lerp(_cCyanBright, clamp(pSpdNorm * 0.6 + (isBoosting ? 0.45 : 0), 0, 1));
  const thrusterIntensity = 1.0 + c.plumeScale * 1.45;
  setEmissive(c.thrusterLMat, _cTmp, thrusterIntensity);
  setEmissive(c.thrusterRMat, _cTmp, thrusterIntensity);

  // Landing gear smoothly tucks when airborne, deploys on pad
  const targetGear = isLanded ? 1 : 0;
  c.gearDeploy = lerp(c.gearDeploy, targetGear, dampAlpha(6.5, dt));
  if (c.gearGroup) {
    c.gearGroup.position.y = c.gearBasePosY + (1 - c.gearDeploy) * 0.42;
    c.gearGroup.visible = c.gearDeploy > 0.06;
  }
  const gearFold = (1 - c.gearDeploy) * 1.35;
  if (c.gearL) c.gearL.rotation.x = c.gearLBaseX + gearFold;
  if (c.gearR) c.gearR.rotation.x = c.gearRBaseX + gearFold;
  if (c.gearF) c.gearF.rotation.x = c.gearFBaseX - gearFold;

  // Canopy lift & emissive tint when exiting / boarding / parked
  const canopyTarget = (s.exiting || s.canopyOpen || (isLanded && !isOccupied)) ? 1 : 0;
  c.canopyOpenAmt = lerp(c.canopyOpenAmt, canopyTarget, dampAlpha(6, dt));
  if (c.canopy) {
    if (c.canopyIsDirectGlass) {
      c.canopy.position.y = c.canopyBasePosY + c.canopyOpenAmt * 0.42;
      c.canopy.rotation.x = c.canopyBaseRotX - c.canopyOpenAmt * 0.16;
    } else {
      c.canopy.rotation.x = c.canopyBaseRotX - c.canopyOpenAmt * 0.72;
    }
  }
  if (c.canopyMat) {
    _cTmp2.copy(_cCanopyClosed).lerp(_cCanopyOpen, c.canopyOpenAmt);
    setEmissive(c.canopyMat, _cTmp2, 0.45 + c.canopyOpenAmt * 0.85);
  }

  // Shield bubble flash on hit
  if (s.shieldHit) c.shieldFlash = 1.0;
  if (c.shieldFlash > 0) c.shieldFlash = Math.max(0, c.shieldFlash - dt * 2.8);
  if (c.shieldBubble) {
    const showShield = c.shieldFlash > 0.03 || !!s.showShield;
    c.shieldBubble.visible = showShield;
    if (showShield && c.shieldMat) {
      setShieldOpacity(c.shieldMat, Math.max(s.showShield ? 0.24 : 0, c.shieldFlash * 0.65));
    }
  }
}

// ---------------------------------------------------------------------------
// 2. ENEMY FIGHTER: SYNDICATE DART
// ---------------------------------------------------------------------------
function getEnemyFighterCache(fighterObj) {
  let c = _stateCache.get(fighterObj);
  if (c) return c;

  const visualRoot = findFirst(fighterObj, ['hullVisual', 'hull', 'modelRoot', 'body']) || fighterObj;
  const thrusterC = findFirst(fighterObj, ['thrusterC', 'thruster', 'engineGlow', 'thrusterFlame']);
  const shieldBubble = findFirst(fighterObj, ['shieldBubble', 'shield']);

  c = {
    time: Math.random() * TAU, // Offset phase once at creation for organic swarm feel
    visualRoot,
    baseRotX: visualRoot.rotation.x,
    baseRotZ: visualRoot.rotation.z,
    thrusterC,
    thrusterBaseScale: thrusterC ? thrusterC.scale.clone() : null,
    thrusterMat: cacheMat(thrusterC),
    shieldBubble,
    shieldMat: cacheMat(shieldBubble),
    bankRoll: 0,
    pitchTilt: 0,
    shieldFlash: 0,
  };
  _stateCache.set(fighterObj, c);
  return c;
}

/**
 * Animates a Syndicate Dart enemy fighter (aggressive roll/bank, combat weave,
 * pulsing crimson/magenta engine glow, hit shield shimmer).
 *
 * @param {THREE.Object3D} fighterObj
 * @param {number} rawDt
 * @param {object} [state]
 */
export function animateEnemyFighter(fighterObj, rawDt, state) {
  if (!fighterObj) return;
  const dt = clamp(rawDt || 0, 0, THREE_CONFIG.maxDelta);
  const s = state || _EMPTY;
  const c = getEnemyFighterCache(fighterObj);
  c.time += dt;

  const turnInput = clamp(s.turnRate !== undefined ? s.turnRate : (s.bank || 0), -1.8, 1.8);
  const pitchInput = clamp(s.pitchInput || 0, -1.2, 1.2);
  const isAttacking = !!s.isAttacking;

  // Aggressive banking + razor-like combat weave
  const weave = Math.sin(c.time * (isAttacking ? 5.2 : 2.6)) * (isAttacking ? 0.14 : 0.06);
  const targetRoll = clamp(-turnInput * 0.72 + weave, -1.1, 1.1);
  const targetPitch = clamp(pitchInput * 0.30, -0.42, 0.42);

  c.bankRoll = lerp(c.bankRoll, targetRoll, dampAlpha(12, dt));
  c.pitchTilt = lerp(c.pitchTilt, targetPitch, dampAlpha(12, dt));

  if (c.visualRoot !== fighterObj) {
    c.visualRoot.rotation.z = c.baseRotZ + c.bankRoll;
    c.visualRoot.rotation.x = c.baseRotX + c.pitchTilt;
  }

  // Pulsing magenta/crimson engine plume
  const throttle = clamp(s.throttle !== undefined ? s.throttle : (isAttacking ? 1.25 : 0.85), 0.25, 1.6);
  const pulse = 0.82 + Math.sin(c.time * 34.0) * 0.18 + (isAttacking ? 0.25 : 0);
  if (c.thrusterC && c.thrusterBaseScale) {
    const len = throttle * pulse;
    const rad = 0.82 + pulse * 0.18;
    c.thrusterC.scale.set(
      c.thrusterBaseScale.x * rad,
      c.thrusterBaseScale.y * rad,
      c.thrusterBaseScale.z * len
    );
  }
  _cTmp.copy(_cMagenta).lerp(_cRed, 0.35 + Math.sin(c.time * 18.0) * 0.25);
  setEmissive(c.thrusterMat, _cTmp, 1.3 + pulse * 1.1);

  if (s.shieldHit) c.shieldFlash = 1.0;
  if (c.shieldFlash > 0) c.shieldFlash = Math.max(0, c.shieldFlash - dt * 3.0);
  if (c.shieldBubble) {
    c.shieldBubble.visible = c.shieldFlash > 0.03;
    if (c.shieldBubble.visible && c.shieldMat) {
      setShieldOpacity(c.shieldMat, c.shieldFlash * 0.55);
    }
  }
}

// ---------------------------------------------------------------------------
// 3. FRIENDLY MOTHERSHIP (Core Color-Shift Pulse + Hyperdrive Ring Acceleration)
// ---------------------------------------------------------------------------
function getFriendlyMsCache(msObj) {
  let c = _stateCache.get(msObj);
  if (c) return c;

  const core = findFirst(msObj, ['friendlyCore', 'core', 'coreCrystal']);
  const coreRingA = findFirst(msObj, ['friendlyCoreRingA']);
  const coreRingB = findFirst(msObj, ['friendlyCoreRingB']);
  const ring = findFirst(msObj, ['hyperdriveRing', 'hyperdrive', 'ring']);
  const ringGlow = findFirst(msObj, ['hyperdriveGlowRing']);
  const ringVortex = findFirst(msObj, ['hyperdriveVortex']);
  const ringInner = findFirst(msObj, ['hyperdriveRingInner', 'ringInner', 'innerRing']);
  const coreLight = findFirst(msObj, ['coreLight', 'friendlyCoreLight']);

  c = {
    time: 0,
    core,
    coreRingA,
    coreRingB,
    coreBaseScale: core ? core.scale.clone() : null,
    coreMat: cacheMat(core),
    coreLight: (coreLight && coreLight.isLight) ? coreLight : null,
    ring,
    ringMat: cacheMat(ringGlow || ring),
    vortexMat: cacheMat(ringVortex),
    ringVortex,
    ringInner,
    ringAngle: 0,
    ringSpeed: 0.25,
    smoothedHd: 0,
  };
  _stateCache.set(msObj, c);
  return c;
}

/**
 * Animates the Friendly Mothership:
 *   - Pulsing Friendly Core crystal color-shifting cyan -> amber -> crimson when HP drops!
 *   - Hyperdrive Ring spinning faster & glowing brighter cyan as repair hits 100%!
 *
 * @param {THREE.Object3D} msObj
 * @param {number} rawDt
 * @param {number} [hyperdrivePct=0]  0..100 repair percentage
 * @param {number} [coreHpPct=1]      0..1 core HP fraction (values >1 treated as 0..100)
 */
export function animateFriendlyMothership(msObj, rawDt, hyperdrivePct = 0, coreHpPct = 1) {
  if (!msObj) return;
  const dt = clamp(rawDt || 0, 0, THREE_CONFIG.maxDelta);
  const c = getFriendlyMsCache(msObj);
  c.time += dt;

  const hdNorm = clamp((Number(hyperdrivePct) || 0) / 100, 0, 1);
  const rawHp = coreHpPct === undefined ? 1 : Number(coreHpPct);
  const hpNorm = clamp(rawHp > 1.001 ? rawHp / 100 : rawHp, 0, 1);

  // Friendly Core crystal pulse + cyan -> amber -> red health color shift
  if (c.core) {
    const pulseRate = lerp(6.8, 2.2, hpNorm); // Faster urgent heartbeat when damaged!
    const pulse = 0.5 + 0.5 * Math.sin(c.time * pulseRate);

    c.core.rotation.y += dt * lerp(1.35, 0.42, hpNorm);
    if (c.coreRingA) c.coreRingA.rotation.z += dt * lerp(2.6, 0.85, hpNorm);
    if (c.coreRingB) c.coreRingB.rotation.x -= dt * lerp(2.1, 0.65, hpNorm);
    if (c.coreBaseScale) {
      const s = 1.0 + pulse * lerp(0.14, 0.06, hpNorm);
      c.core.scale.set(c.coreBaseScale.x * s, c.coreBaseScale.y * s, c.coreBaseScale.z * s);
    }

    if (hpNorm >= 0.55) {
      // Healthy cyan -> hint of amber approaching 55%
      const u = (1 - hpNorm) / 0.45;
      _cTmp.copy(_cCyan).lerp(_cAmber, u * 0.45);
    } else if (hpNorm >= 0.25) {
      // Warning amber -> red
      const u = (0.55 - hpNorm) / 0.30;
      _cTmp.copy(_cAmber).lerp(_cRed, u);
    } else {
      // Critical flashing red
      _cTmp.copy(_cRed).lerp(_cWhiteHot, pulse * 0.25);
    }

    const emissiveInt = lerp(0.95, 2.2, pulse) + (1 - hpNorm) * 0.65;
    setEmissive(c.coreMat, _cTmp, emissiveInt);
    if (c.coreLight) {
      c.coreLight.color.copy(_cTmp);
      c.coreLight.intensity = lerp(1.4, 3.2, pulse);
    }
  }

  // Hyperdrive Ring spins dramatically faster & glows brighter cyan as repair hits 100%!
  if (c.ring) {
    c.smoothedHd = lerp(c.smoothedHd, hdNorm, dampAlpha(4.5, dt));
    const hdCurve = c.smoothedHd * c.smoothedHd;
    const targetSpeed = 0.28 + hdCurve * 6.4; // 0.28 rad/s idle -> 6.68 rad/s charged!
    c.ringSpeed = lerp(c.ringSpeed, targetSpeed, dampAlpha(5.0, dt));
    c.ringAngle = (c.ringAngle + c.ringSpeed * dt) % TAU;

    c.ring.rotation.z = c.ringAngle;
    if (c.ringInner) {
      c.ringInner.rotation.z = -c.ringAngle * 1.45;
    }

    const hdPulse = 0.5 + 0.5 * Math.sin(c.time * (2.5 + c.smoothedHd * 8.0));
    _cTmp2.copy(_cCyan).lerp(_cCyanBright, c.smoothedHd * 0.75 + (hdNorm >= 0.99 ? hdPulse * 0.25 : 0));
    setEmissive(c.ringMat, _cTmp2, 0.35 + c.smoothedHd * 2.4 + hdPulse * (0.25 + c.smoothedHd * 0.55));
    if (c.ringVortex) {
      c.ringVortex.rotation.z = -c.ringAngle * 2.2;
      if (c.vortexMat && typeof c.vortexMat.opacity === 'number') {
        c.vortexMat.opacity = 0.14 + c.smoothedHd * 0.55;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 4. ENEMY MOTHERSHIP (1.5s Warp-In, Rotating Shield Gens, Core Pulse, 4.0s Death Shake)
// ---------------------------------------------------------------------------
function getEnemyMsCache(emsObj) {
  let c = _stateCache.get(emsObj);
  if (c) return c;

  const gens = [
    findFirst(emsObj, ['gen_fl']),
    findFirst(emsObj, ['gen_fr']),
    findFirst(emsObj, ['gen_al']),
    findFirst(emsObj, ['gen_ar']),
  ];
  const core = findFirst(emsObj, ['enemyCore', 'core']);
  const shieldDome = findFirst(emsObj, ['enemyShieldDome', 'shieldDome', 'shield']);
  const hullAnchor = findFirst(emsObj, ['hullVisual', 'hull', 'modelRoot']) || emsObj;

  c = {
    time: 0,
    basePos: emsObj.position.clone(),
    baseRot: emsObj.rotation.clone(),
    baseScale: emsObj.scale.clone(),
    basePosCaptured: true,
    hullAnchor,

    // Warp-in (1.5s stretch/settle!)
    warpStarted: false,
    warpElapsed: 0,
    warpDone: false,

    // Death (4.0s violent chain-reaction wobble/shake!)
    deathElapsed: 0,
    deathComplete: false,

    gens,
    genMats: gens.map((g) => {
      if (!g) return null;
      const orb = g.getObjectByName(`${g.name}_orb`);
      return cacheMat(orb || g);
    }),
    genAngles: [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5],

    core,
    coreBaseScale: core ? core.scale.clone() : null,
    coreMat: cacheMat(core),

    shieldDome,
    shieldMat: cacheMat(shieldDome),
  };
  _stateCache.set(emsObj, c);
  return c;
}

/**
 * Animates the Syndicate Enemy Mothership:
 *   - 1.5s hyperspace warp-in longitudinal stretch, snap deceleration, and settle
 *   - Rotating 4 destructible shield generators (halts & dims when destroyed)
 *   - Pulsing magenta/crimson core reactor (faster when shield dome drops!)
 *   - 4.0s violent chain-reaction death wobble/shake + listing roll + strobe!
 *
 * @param {THREE.Object3D} emsObj
 * @param {number} rawDt
 * @param {object} [state]
 * @returns {{ warpComplete: boolean, deathComplete: boolean }}
 */
export function animateEnemyMothership(emsObj, rawDt, state) {
  if (!emsObj) return { warpComplete: true, deathComplete: false };
  const dt = clamp(rawDt || 0, 0, THREE_CONFIG.maxDelta);
  const s = state || _EMPTY;
  const c = getEnemyMsCache(emsObj);
  c.time += dt;

  // Allow caller to update anchor position cleanly once warp is finished
  if (s.anchorPos) {
    if (Array.isArray(s.anchorPos)) c.basePos.set(s.anchorPos[0], s.anchorPos[1], s.anchorPos[2]);
    else c.basePos.set(s.anchorPos.x, s.anchorPos.y, s.anchorPos.z);
  }

  // Trigger replay of warp-in if requested
  if (s.triggerWarp) {
    c.warpStarted = true;
    c.warpElapsed = 0;
    c.warpDone = false;
  }

  // Auto-start 1.5s warp-in unless explicitly skipped
  if (!c.warpStarted && !s.skipWarp) {
    c.warpStarted = true;
    c.warpElapsed = 0;
    c.warpDone = false;
  } else if (s.skipWarp && !c.warpDone) {
    c.warpDone = true;
    emsObj.scale.copy(c.baseScale);
    emsObj.position.copy(c.basePos);
  }

  const isDying = !!s.isDying || !!s.dying || (typeof s.coreHp === 'number' && s.coreHp <= 0);
  const coreHpPct = typeof s.coreHpPct === 'number'
    ? clamp(s.coreHpPct, 0, 1)
    : (typeof s.coreHp === 'number' && s.coreMaxHp > 0 ? clamp(s.coreHp / s.coreMaxHp, 0, 1) : 1);

  const shieldActive = s.shieldActive !== undefined
    ? !!s.shieldActive
    : (typeof s.shieldGensRemaining === 'number' ? s.shieldGensRemaining > 0 : true);

  // -------------------------------------------------------------------------
  // A. 1.5s HYPERSPACE WARP-IN STRETCH & SETTLE
  // -------------------------------------------------------------------------
  let offsetX = 0;
  let offsetY = 0;
  let offsetZ = 0;
  let rotShakeX = 0;
  let rotShakeY = 0;
  let rotShakeZ = 0;
  let sx = 1;
  let sy = 1;
  let sz = 1;

  if (!c.warpDone) {
    if (typeof s.warpProgress === 'number') {
      c.warpElapsed = clamp(s.warpProgress, 0, 1) * WARP_DURATION_SEC;
    } else {
      c.warpElapsed = Math.min(WARP_DURATION_SEC, c.warpElapsed + dt);
    }
    const u = clamp(c.warpElapsed / WARP_DURATION_SEC, 0, 1);

    if (u < 0.55) {
      // Streak in from deep space with dramatic longitudinal hyper-stretch!
      const p = u / 0.55;
      const easeOut = 1 - Math.pow(1 - p, 3);
      offsetZ = lerp(190, 0, easeOut);
      sz = lerp(4.6, 1.35, easeOut);
      const pinch = lerp(0.32, 0.88, easeOut);
      sx = pinch;
      sy = pinch;
    } else if (u < 0.82) {
      // Snap deceleration squash & slight overshoot!
      const p = (u - 0.55) / 0.27;
      const bump = Math.sin(p * Math.PI);
      sz = lerp(1.35, 1.0, p) - bump * 0.20;
      const flare = lerp(0.88, 1.0, p) + bump * 0.14;
      sx = flare;
      sy = flare;
      offsetZ = -bump * 4.5;
      rotShakeZ = Math.sin(p * Math.PI * 3) * 0.03 * (1 - p);
    } else {
      // Elastic settle into exact (1, 1, 1)
      const p = (u - 0.82) / 0.18;
      const damp = Math.exp(-p * 5.0) * Math.cos(p * Math.PI * 2.5);
      sz = 1.0 - damp * 0.05;
      sx = 1.0 + damp * 0.03;
      sy = 1.0 + damp * 0.03;
    }

    if (u >= 1) {
      c.warpDone = true;
    }
  } else {
    // Subtle ominous capital-ship hover drift while intact
    if (!isDying) {
      offsetY = Math.sin(c.time * 0.65) * 0.75;
      rotShakeZ = Math.sin(c.time * 0.42) * 0.012;
    }
  }

  // -------------------------------------------------------------------------
  // B. 4.0s VIOLENT CHAIN-REACTION DEATH WOBBLE / SHAKE
  // -------------------------------------------------------------------------
  if (isDying) {
    c.deathElapsed = typeof s.deathTime === 'number'
      ? clamp(s.deathTime, 0, DEATH_DURATION_SEC)
      : Math.min(DEATH_DURATION_SEC, c.deathElapsed + dt);

    const d = clamp(c.deathElapsed / DEATH_DURATION_SEC, 0, 1);
    const amp = (0.65 + d * d * 4.6); // Escalating violent tremor!
    const t = c.time;

    offsetX += (Math.sin(t * 31.7) * 0.6 + Math.sin(t * 53.3) * 0.4) * amp;
    offsetY += (Math.cos(t * 27.1) * 0.55 + Math.sin(t * 43.9) * 0.45) * amp - d * d * 12.0;
    offsetZ += (Math.sin(t * 23.5) * 0.45) * amp;

    // Dramatic crippled list/roll + shuddering pitch
    rotShakeZ += d * 0.34 + Math.sin(t * 19.3) * (0.03 + d * 0.08);
    rotShakeX += d * 0.16 + Math.cos(t * 17.1) * (0.025 + d * 0.06);
    rotShakeY += Math.sin(t * 13.7) * (0.015 + d * 0.04);

    // Final compression flare just before explosion at 4.0s
    if (d > 0.80) {
      const fin = (d - 0.80) / 0.20;
      const swell = 1.0 + Math.sin(fin * Math.PI) * 0.08 - fin * 0.12;
      sx *= swell;
      sy *= swell;
      sz *= swell;
    }

    if (c.deathElapsed >= DEATH_DURATION_SEC) {
      c.deathComplete = true;
    }
  } else {
    c.deathElapsed = 0;
    c.deathComplete = false;
  }

  // Apply root transform cleanly
  emsObj.position.set(
    c.basePos.x + offsetX,
    c.basePos.y + offsetY,
    c.basePos.z + offsetZ
  );
  emsObj.rotation.set(
    c.baseRot.x + rotShakeX,
    c.baseRot.y + rotShakeY,
    c.baseRot.z + rotShakeZ
  );
  emsObj.scale.set(
    c.baseScale.x * sx,
    c.baseScale.y * sy,
    c.baseScale.z * sz
  );

  // -------------------------------------------------------------------------
  // C. ROTATING 4 SHIELD GENERATORS
  // -------------------------------------------------------------------------
  for (let i = 0; i < c.gens.length; i++) {
    const gen = c.gens[i];
    if (!gen) continue;
    const isDestroyed =
      (gen.userData && (gen.userData.destroyed || (typeof gen.userData.hp === 'number' && gen.userData.hp <= 0))) ||
      isDying;

    if (!isDestroyed) {
      c.genAngles[i] = (c.genAngles[i] + dt * (1.85 + i * 0.14)) % TAU;
      gen.rotation.y = c.genAngles[i];
      const genPulse = 0.75 + Math.sin(c.time * 5.0 + i * 1.4) * 0.25;
      setEmissive(c.genMats[i], _cMagenta, 1.15 + genPulse * 0.85);
    } else {
      // Smoothly tilt damaged pylon & dim glow
      gen.rotation.z = lerp(gen.rotation.z, 0.35 * (i % 2 === 0 ? 1 : -1), dampAlpha(4, dt));
      setEmissive(c.genMats[i], _cRed, 0.15 + Math.max(0, Math.sin(c.time * 14 + i) * 0.15));
    }
  }

  // -------------------------------------------------------------------------
  // D. PULSING MAGENTA CORE (Heartbeats faster when unshielded or dying!)
  // -------------------------------------------------------------------------
  if (c.core) {
    const coreRate = isDying ? 22.0 : (shieldActive ? 3.1 : 6.8);
    const pulse = 0.5 + 0.5 * Math.sin(c.time * coreRate);
    c.core.rotation.y -= dt * (isDying ? 4.8 : (shieldActive ? 0.65 : 1.75));
    c.core.rotation.x = Math.sin(c.time * 1.4) * (isDying ? 0.25 : 0.06);

    if (c.coreBaseScale) {
      const sCore = isDying
        ? 1.0 + pulse * 0.35
        : 1.0 + pulse * (shieldActive ? 0.07 : 0.16);
      c.core.scale.set(c.coreBaseScale.x * sCore, c.coreBaseScale.y * sCore, c.coreBaseScale.z * sCore);
    }

    if (isDying) {
      _cTmp.copy(_cRed).lerp(_cWhiteHot, pulse > 0.65 ? 0.9 : 0.2);
      setEmissive(c.coreMat, _cTmp, 2.2 + pulse * 3.8);
    } else {
      _cTmp.copy(_cMagenta).lerp(shieldActive ? _cMagentaGlow : _cRed, (1 - coreHpPct) * 0.7 + (shieldActive ? 0 : 0.35));
      setEmissive(c.coreMat, _cTmp, (shieldActive ? 1.2 : 1.85) + pulse * 1.45);
    }
  }

  // -------------------------------------------------------------------------
  // E. OUTER SHIELD DOME SHIMMER
  // -------------------------------------------------------------------------
  if (c.shieldDome) {
    const showDome = shieldActive && !isDying;
    c.shieldDome.visible = showDome;
    if (showDome) {
      c.shieldDome.rotation.y += dt * 0.16;
      if (c.shieldMat) {
        setShieldOpacity(c.shieldMat, 0.26 + Math.sin(c.time * 2.8) * 0.06);
      }
    }
  }

  // Persist handy flags on userData for Game Mechanics / VFX listeners
  emsObj.userData.warpComplete = c.warpDone;
  emsObj.userData.deathComplete = c.deathComplete;

  return {
    warpComplete: c.warpDone,
    deathComplete: c.deathComplete,
  };
}

const _EMPTY = Object.freeze({});
