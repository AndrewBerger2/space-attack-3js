/**
 * Space Attack 3JS — Capital Ship Flight & Rigid-Body Hangar Physics
 * Module: 1.6 Game Mechanics / mothership-flight.js
 *
 * Drives majestic, slow capital-ship motion for BOTH factions:
 *   1. Friendly Vanguard Aegis-Class Carrier:
 *      - Graceful sweeping orbital cruise (~1.8–2.6 m/s), subtle ±1.8° roll bank,
 *        ±3.0 m altitude bob, soft ±9.5° heading yaw sweep around +Z so battle
 *        sightlines remain cleanly framed and well clear of the asteroid belt.
 *      - Computes EXACT per-frame rigid-body frame delta (matrixDelta, quatDelta,
 *        deltaPos, deltaYaw) so entities inside the hangar (player, parked ships,
 *        interior bots, stuck M-4 Limpets) are carried with ZERO slipping, ZERO
 *        jitter, and ZERO wall clipping.
 *      - Animates bridgeRadarDish, thrusterMeshes[], and beaconMeshes[].
 *   2. Enemy Syndicate Capital Ships (Dread-Carrier / Rail-Cruiser / Hive-Barge):
 *      - Respects 1.5s hyperspace warp-in & 4.0s dying wobble (never overwrites
 *        warp/death animations).
 *      - Flies a distant, collision-free broadside stand-off orbit (~5.0–8.5 m/s,
 *        295–360 m orbit band, hard minimum >= 285 m from the moving Friendly Carrier)
 *        with ±3.5° banking, gentle altitude sweep, and pulsing thruster banks / beacons.
 *
 * Coordinate convention: Y-up, right-handed.
 *   - Friendly Carrier forward / launch gate: local +Z (aft/engines: -Z).
 *   - Enemy Mothership prow / boarding bay: local -Z (aft/engines: +Z).
 *
 * Strictly zero-GC scratch vectors/quaternions/matrices throughout.
 * Imports Three.js strictly from ../vendor/three.module.js.
 */

import * as THREE from '../vendor/three.module.js';
import { WORLD } from '../1.1 Universal Contracts/constants.js';

const DEG2RAD = Math.PI / 180;
const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Flight Tuning Constants
// ---------------------------------------------------------------------------
const FRIENDLY_TUNING = Object.freeze({
  orbitRadiusX: 44.0,           // Sweeps X in [-44, +44] m (well clear of Arc A/B flank rocks!)
  orbitRadiusZ: 28.0,           // Sweeps Z in [-56, 0] m (majestic, well clear of Z=+23..104 belt!)
  baseOmega: 0.052,             // rad/s (~121s full orbit => ~1.8–2.5 m/s stately baseline)
  omegaModAmp: 0.008,           // Gentle thrust modulation (~1.5–2.9 m/s cruise band)
  omegaModFreq: 0.12,           // rad/s
  bobAmpY: 3.0,                 // ±3.0 m vertical bob
  bobFreq: 0.18,                // rad/s
  yawSweepMaxRad: 9.5 * DEG2RAD,  // Soft ±9.5° heading sweep around +Z
  rollBankMaxRad: 1.8 * DEG2RAD,  // Subtle ±1.8° banking roll
  pitchMaxRad: 0.55 * DEG2RAD,    // Gentle ±0.55° pitch breathing
  startupRampSec: 3.0,          // Smooth ease-in from spawn pose (0,0,0)
  radarSpinRadPerSec: 1.15,     // Dorsal bridge radar dish sweep
  defaultBoundsPadY: 0.15,      // Epsilon so floor contact (y=0) never flickers into EVA
});

const ENEMY_TUNING = Object.freeze({
  minStandOff: 285.0,           // Hard minimum horizontal stand-off from Friendly Carrier (m)
  minOrbitBand: 295.0,          // Lower edge of normal broadside orbit band (m)
  maxStandOff: 360.0,           // Outer orbit envelope (m)
  baseStandOff: 332.0,          // Nominal orbit radius (m; aligns cleanly with anchor at 340 m!)
  standOffBobAmp: 24.0,         // Gently shifts 308..356 m (strictly inside 295..360 m band!)
  standOffBobFreq: 0.14,        // rad/s
  minSpeed: 5.0,                // Minimum tactical cruise speed (m/s)
  maxSpeed: 8.5,                // Maximum tactical cruise speed (m/s)
  nominalSpeed: 6.75,           // Center cruise speed (m/s)
  speedModAmp: 1.25,            // Slow speed undulation (m/s)
  speedModFreq: 0.20,           // rad/s
  accelRate: 2.2,               // Smooth capital inertia damping (1/s)
  sectorHalfAngleRad: 44 * DEG2RAD, // Sweeps broad ±88° vista across Friendly +Z gate (clear of Arc A/B!)
  sectorOmega: 0.026,           // rad/s (slow, menacing distant broadside passes)
  baseAltOffsetY: 18.0,         // Rides grandly above Friendly hangar sightline (matches anchor Y=18)
  altBobAmp: 10.5,              // Gentle vertical sweep (m)
  altBobFreq: 0.16,             // rad/s
  broadsideBiasRad: 30 * DEG2RAD, // Angled broadside menace toward player
  maxBankRad: 3.5 * DEG2RAD,    // ±3.5° banking roll
  maxPitchRad: 1.4 * DEG2RAD,   // Subtle ±1.4° pitch tilt
  yawTurnRate: 0.55,            // Heavy capital rudder inertia (1/s)
  rollDampRate: 1.8,
  pitchDampRate: 1.8,
  // Hero asteroid belt keep-out envelope (models-environment.js Arc A/B: x in [-150,160], z in [-35,250])
  beltSafeHalfX: 175.0,
  beltSafeMaxZ: 268.0,
});

// ---------------------------------------------------------------------------
// Module-level zero-GC math helpers
// ---------------------------------------------------------------------------
const _vTmp0 = new THREE.Vector3();
const _vTmp1 = new THREE.Vector3();
const _vTmp2 = new THREE.Vector3();
const _vCarryPos = new THREE.Vector3();
const _vCarryVel = new THREE.Vector3();
const _vEnemyDesired = new THREE.Vector3();
const _vEnemyToTarget = new THREE.Vector3();
const _vEnemyRel = new THREE.Vector3();
const _vEnemyRight = new THREE.Vector3();
const _vEnemyRefPos = new THREE.Vector3();
const _eTmp = new THREE.Euler(0, 0, 0, 'YXZ');
const _qInvTmp = new THREE.Quaternion();

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function dampAlpha(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

function angleDiff(from, to) {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

function smoothAngle(from, to, rate, dt) {
  return from + angleDiff(from, to) * dampAlpha(rate, dt);
}

function readVec3(src, out) {
  if (Array.isArray(src)) {
    out.set(src[0] || 0, src[1] || 0, src[2] || 0);
  } else {
    out.set(src.x || 0, src.y || 0, src.z || 0);
  }
  return out;
}

function writeVec3(dst, v) {
  if (Array.isArray(dst)) {
    dst[0] = v.x;
    dst[1] = v.y;
    dst[2] = v.z;
  } else {
    dst.x = v.x;
    dst.y = v.y;
    dst.z = v.z;
  }
}

function cacheBaseScale(mesh) {
  if (!mesh.userData) mesh.userData = {};
  if (!mesh.userData._mfBaseScale) {
    const bs = mesh.userData.baseScale;
    if (Array.isArray(bs) && bs.length === 3) {
      mesh.userData._mfBaseScale = [bs[0], bs[1], bs[2]];
    } else {
      mesh.userData._mfBaseScale = [mesh.scale.x, mesh.scale.y, mesh.scale.z];
    }
  }
  return mesh.userData._mfBaseScale;
}

/**
 * Pulses thruster plume cones & turbine cores cleanly around their base scale
 * without mutating shared materials.
 */
function pulseThrusters(thrusterMeshes, timeSec, thrustRatio, flickerFreq = 9.0, pulseAmp = 0.24) {
  if (!thrusterMeshes || thrusterMeshes.length === 0) return;
  const clampedThrust = clamp(thrustRatio, 0.2, 1.8);
  for (let i = 0; i < thrusterMeshes.length; i++) {
    const mesh = thrusterMeshes[i];
    if (!mesh) continue;
    const bs = cacheBaseScale(mesh);
    const role = mesh.userData && mesh.userData.role;
    const wave = Math.sin(timeSec * flickerFreq + i * 1.37) * 0.5
      + Math.sin(timeSec * (flickerFreq * 2.13) + i * 0.71) * 0.5;
    if (role === 'engine_plume') {
      const lenScale = 0.88 + 0.28 * clampedThrust + wave * pulseAmp;
      const radScale = 0.94 + 0.08 * clampedThrust + wave * 0.06;
      mesh.scale.set(bs[0] * radScale, bs[1] * radScale, bs[2] * lenScale);
    } else if (role === 'engine_core') {
      const s = 0.92 + 0.14 * clampedThrust + wave * 0.08;
      mesh.scale.set(bs[0] * s, bs[1] * s, bs[2]);
    } else {
      const s = 0.92 + 0.12 * clampedThrust + wave * 0.10;
      mesh.scale.set(bs[0] * s, bs[1] * s, bs[2] * s);
    }
  }
}

/**
 * Animates launch-gate strobes, runway chevrons, canyon guides, rail coils, and
 * navigation beacons using per-mesh scale modulation (safe for shared materials!).
 */
function pulseBeacons(beaconMeshes, timeSec, speedSec = 4.2) {
  if (!beaconMeshes || beaconMeshes.length === 0) return;
  for (let i = 0; i < beaconMeshes.length; i++) {
    const mesh = beaconMeshes[i];
    if (!mesh) continue;
    const bs = cacheBaseScale(mesh);
    const phase = (mesh.userData && typeof mesh.userData.beaconPhase === 'number')
      ? mesh.userData.beaconPhase
      : i * 0.55;
    const role = mesh.userData && mesh.userData.role;

    if (role === 'runway_chevron') {
      const wave = 0.5 + 0.5 * Math.sin(timeSec * speedSec - phase * 2.2);
      const pulse = 0.88 + wave * 0.18;
      mesh.scale.set(bs[0] * pulse, bs[1], bs[2] * (0.9 + wave * 0.22));
    } else if (role === 'gate_beacon' || role === 'canyon_beacon' || role === 'gantry_beacon') {
      const strobe = Math.pow(0.5 + 0.5 * Math.sin(timeSec * (speedSec * 1.45) - phase * 1.8), 3);
      const s = 0.78 + strobe * 0.42;
      mesh.scale.set(bs[0] * s, bs[1] * (0.85 + strobe * 0.28), bs[2] * s);
    } else if (role === 'rail_coil') {
      const charge = 0.5 + 0.5 * Math.sin(timeSec * 3.6 - phase * 1.9);
      mesh.scale.set(bs[0], bs[1] * (0.84 + charge * 0.42), bs[2] * (0.9 + charge * 0.28));
    } else {
      const blink = 0.75 + 0.45 * (0.5 + 0.5 * Math.sin(timeSec * 3.1 + phase));
      mesh.scale.set(bs[0] * blink, bs[1] * blink, bs[2] * blink);
    }
  }
}

// ---------------------------------------------------------------------------
// MothershipFlightController
// ---------------------------------------------------------------------------
export class MothershipFlightController {
  /**
   * @param {object} [friendlyMs] Optional return object from createFriendlyCarrier()
   */
  constructor(friendlyMs = null) {
    this.friendlyMs = null;
    this.friendlyGroup = null;
    this.bridgeRadarDish = null;
    this.thrusterMeshes = [];
    this.beaconMeshes = [];
    this.gravityBounds = {
      minX: WORLD.hangar.minX,
      maxX: WORLD.hangar.maxX,
      minY: WORLD.hangar.floorY,
      maxY: WORLD.hangar.ceilingY,
      minZ: WORLD.hangar.minZ,
      maxZ: WORLD.hangar.maxZ,
    };

    // Flight phase & telemetry (zero-GC pre-allocated objects)
    this._elapsed = 0;
    this._cruisePhase = 0;
    this._bobPhase = 0;
    this._hasDelta = false;
    this._initialized = false;

    this._prevPos = new THREE.Vector3();
    this._currPos = new THREE.Vector3();
    this._prevQuat = new THREE.Quaternion();
    this._currQuat = new THREE.Quaternion();
    this._prevYaw = 0;
    this._currYaw = 0;
    this._currRoll = 0;
    this._currPitch = 0;

    this._prevMat = new THREE.Matrix4();
    this._prevInvMat = new THREE.Matrix4();
    this._currMat = new THREE.Matrix4();
    this._currInvMat = new THREE.Matrix4();
    this._deltaMat = new THREE.Matrix4();
    this._deltaQuat = new THREE.Quaternion();
    this._deltaPos = new THREE.Vector3();
    this._deltaYaw = 0;

    this._friendlyVel = new THREE.Vector3();
    this._friendlySpeed = 0;

    // Reusable transform snapshot object (returned by getFriendlyTransform)
    this._transformOut = {
      position: this._currPos,
      rotation: new THREE.Euler(0, 0, 0, 'YXZ'),
      quaternion: this._currQuat,
      velocity: this._friendlyVel,
      speed: 0,
      deltaPos: this._deltaPos,
      deltaYaw: 0,
      deltaQuat: this._deltaQuat,
      matrixWorld: this._currMat,
      matrixWorldInverse: this._currInvMat,
    };

    // Per-enemy tactical orbit state stored in WeakMap (auto-GC on disposal!)
    this._enemyStates = new WeakMap();
    this._activeEnemyCount = 0;
    this._enemyVelOut = new THREE.Vector3();
    this._enemyResultOut = { velocity: this._enemyVelOut, speed: 0 };

    // Reusable getState() snapshot
    this._stateOut = {
      elapsed: 0,
      cruisePhase: 0,
      friendlyPosition: this._currPos,
      friendlyVelocity: this._friendlyVel,
      friendlySpeed: 0,
      friendlyYaw: 0,
      friendlyRoll: 0,
      friendlyPitch: 0,
      deltaPos: this._deltaPos,
      deltaYaw: 0,
      hasDelta: false,
      activeEnemyCount: 0,
    };

    if (friendlyMs) {
      this.attachFriendly(friendlyMs);
    }
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  /**
   * Attaches the Friendly Carrier (accepts either the full createFriendlyCarrier()
   * descriptor or a raw THREE.Group).
   */
  attachFriendly(friendlyMs) {
    if (!friendlyMs) {
      this.friendlyMs = null;
      this.friendlyGroup = null;
      this.bridgeRadarDish = null;
      this.thrusterMeshes = [];
      this.beaconMeshes = [];
      return this;
    }

    const isRawGroup = !!(friendlyMs.isObject3D || friendlyMs.isGroup);
    this.friendlyMs = isRawGroup ? { group: friendlyMs } : friendlyMs;
    this.friendlyGroup = this.friendlyMs.group || null;

    if (this.friendlyMs.gravityBounds) {
      const gb = this.friendlyMs.gravityBounds;
      this.gravityBounds.minX = gb.minX;
      this.gravityBounds.maxX = gb.maxX;
      this.gravityBounds.minY = gb.minY;
      this.gravityBounds.maxY = gb.maxY;
      this.gravityBounds.minZ = gb.minZ;
      this.gravityBounds.maxZ = gb.maxZ;
    }

    this.thrusterMeshes = Array.isArray(this.friendlyMs.thrusterMeshes)
      ? this.friendlyMs.thrusterMeshes
      : [];
    this.beaconMeshes = Array.isArray(this.friendlyMs.beaconMeshes)
      ? this.friendlyMs.beaconMeshes
      : [];

    this.bridgeRadarDish = this.friendlyMs.bridgeRadarDish
      || (this.friendlyGroup ? this.friendlyGroup.getObjectByName('bridgeRadarDish') : null);

    // Pre-cache base scales so repeated pulses never accumulate drift
    for (let i = 0; i < this.thrusterMeshes.length; i++) {
      if (this.thrusterMeshes[i]) cacheBaseScale(this.thrusterMeshes[i]);
    }
    for (let i = 0; i < this.beaconMeshes.length; i++) {
      if (this.beaconMeshes[i]) cacheBaseScale(this.beaconMeshes[i]);
    }

    this._syncMatricesFromGroup();
    this._snapshotPrev();
    this._initialized = true;
    return this;
  }

  /**
   * Resets carrier flight state, deltas, velocities, and enemy tracking cleanly
   * to the match-start pose at (0, 0, 0) facing +Z.
   */
  reset() {
    this._elapsed = 0;
    this._cruisePhase = 0;
    this._bobPhase = 0;
    this._hasDelta = false;
    this._activeEnemyCount = 0;

    this._prevPos.set(0, 0, 0);
    this._currPos.set(0, 0, 0);
    this._prevQuat.identity();
    this._currQuat.identity();
    this._prevYaw = 0;
    this._currYaw = 0;
    this._currRoll = 0;
    this._currPitch = 0;

    this._deltaPos.set(0, 0, 0);
    this._deltaYaw = 0;
    this._deltaQuat.identity();
    this._deltaMat.identity();
    this._prevMat.identity();
    this._prevInvMat.identity();
    this._currMat.identity();
    this._currInvMat.identity();

    this._friendlyVel.set(0, 0, 0);
    this._friendlySpeed = 0;
    this._transformOut.rotation.set(0, 0, 0, 'YXZ');
    this._transformOut.speed = 0;
    this._transformOut.deltaYaw = 0;

    this._enemyStates = new WeakMap();
    this._enemyVelOut.set(0, 0, 0);
    this._enemyResultOut.speed = 0;

    if (this.friendlyGroup) {
      this.friendlyGroup.position.set(0, 0, 0);
      this.friendlyGroup.rotation.order = 'YXZ';
      this.friendlyGroup.rotation.set(0, 0, 0);
      this.friendlyGroup.quaternion.identity();
      this.friendlyGroup.updateMatrixWorld(true);
      this._syncMatricesFromGroup();
      this._snapshotPrev();
    }

    return this;
  }

  // -------------------------------------------------------------------------
  // Internal transform helpers
  // -------------------------------------------------------------------------
  _syncMatricesFromGroup() {
    if (!this.friendlyGroup) return;
    this.friendlyGroup.updateMatrixWorld(true);
    this._currPos.copy(this.friendlyGroup.position);
    this._currQuat.copy(this.friendlyGroup.quaternion);
    _eTmp.setFromQuaternion(this._currQuat, 'YXZ');
    this._currYaw = _eTmp.y;
    this._currPitch = _eTmp.x;
    this._currRoll = _eTmp.z;
    this._currMat.copy(this.friendlyGroup.matrixWorld);
    this._currInvMat.copy(this._currMat).invert();
  }

  _snapshotPrev() {
    this._prevPos.copy(this._currPos);
    this._prevQuat.copy(this._currQuat);
    this._prevYaw = this._currYaw;
    this._prevMat.copy(this._currMat);
    this._prevInvMat.copy(this._currInvMat);
  }

  // -------------------------------------------------------------------------
  // Friendly Carrier Majestic Cruise Update
  // -------------------------------------------------------------------------

  /**
   * Advances the Friendly Carrier along its slow sweeping orbital cruise,
   * updates radar/thrusters/beacons, and records exact per-frame rigid-body
   * delta matrices for zero-slip hangar carry.
   *
   * Optionally accepts ctx = { enemyMsGroup, enemyMeta, isWarpingIn, isDying }
   * to drive an active enemy mothership in the same call.
   *
   * @param {number} dt Delta time in seconds
   * @param {number} [t] Elapsed scene time in seconds
   * @param {object} [ctx] Optional context object
   */
  update(dt, t = undefined, ctx = null) {
    const safeDt = (typeof dt === 'number' && dt > 0) ? Math.min(dt, 0.1) : 0;
    const visualTime = typeof t === 'number' ? t : this._elapsed + safeDt;

    if (!this.friendlyGroup) {
      this._hasDelta = false;
      this._friendlyVel.set(0, 0, 0);
      this._friendlySpeed = 0;
      return this.getState();
    }

    if (!this._initialized) {
      this._syncMatricesFromGroup();
      this._snapshotPrev();
      this._initialized = true;
    }

    if (safeDt <= 1e-6) {
      this._hasDelta = false;
      this._deltaPos.set(0, 0, 0);
      this._deltaYaw = 0;
      this._deltaQuat.identity();
      this._deltaMat.identity();
      return this.getState();
    }

    // 1. Capture previous frame transform before moving the carrier
    this._snapshotPrev();

    // 2. Advance majestic slow orbital cruise phases
    this._elapsed += safeDt;
    const omega = FRIENDLY_TUNING.baseOmega
      + FRIENDLY_TUNING.omegaModAmp * Math.sin(this._elapsed * FRIENDLY_TUNING.omegaModFreq);
    this._cruisePhase += safeDt * omega;
    this._bobPhase += safeDt * FRIENDLY_TUNING.bobFreq;

    const rampRaw = clamp(this._elapsed / FRIENDLY_TUNING.startupRampSec, 0, 1);
    const ramp = rampRaw * rampRaw * (3 - 2 * rampRaw); // Smoothstep

    const sinC = Math.sin(this._cruisePhase);
    const cosC = Math.cos(this._cruisePhase);

    // Sweeping orbital pose starting cleanly at (0, 0, 0) facing +Z
    const nextX = FRIENDLY_TUNING.orbitRadiusX * sinC;
    const nextZ = FRIENDLY_TUNING.orbitRadiusZ * (cosC - 1.0);
    const nextY = FRIENDLY_TUNING.bobAmpY * Math.sin(this._bobPhase);

    // Soft ±11.5° heading sweep around +Z, subtle ±2.0° roll bank into lateral turn,
    // gentle ±0.65° pitch breathing matching vertical climb/descent
    const nextYaw = FRIENDLY_TUNING.yawSweepMaxRad * sinC * ramp;
    const nextRoll = -FRIENDLY_TUNING.rollBankMaxRad * cosC * ramp;
    const nextPitch = -FRIENDLY_TUNING.pitchMaxRad * Math.cos(this._bobPhase) * ramp;

    // 3. Apply transform directly to friendlyMs.group and force matrixWorld sync
    this._currPos.set(nextX, nextY, nextZ);
    _eTmp.set(nextPitch, nextYaw, nextRoll, 'YXZ');
    this._currQuat.setFromEuler(_eTmp);

    this.friendlyGroup.position.copy(this._currPos);
    this.friendlyGroup.rotation.order = 'YXZ';
    this.friendlyGroup.rotation.set(nextPitch, nextYaw, nextRoll);
    this.friendlyGroup.updateMatrixWorld(true);

    this._currYaw = nextYaw;
    this._currRoll = nextRoll;
    this._currPitch = nextPitch;
    this._currMat.copy(this.friendlyGroup.matrixWorld);
    this._currInvMat.copy(this._currMat).invert();

    // 4. Compute EXACT rigid-body frame delta: deltaMat = currMat * prevInvMat
    this._deltaMat.multiplyMatrices(this._currMat, this._prevInvMat);
    _qInvTmp.copy(this._prevQuat).invert();
    this._deltaQuat.multiplyQuaternions(this._currQuat, _qInvTmp).normalize();
    this._deltaPos.subVectors(this._currPos, this._prevPos);
    this._deltaYaw = angleDiff(this._prevYaw, this._currYaw);
    this._hasDelta = true;

    // 5. Instantaneous carrier velocity & speed (m/s)
    const invDt = 1.0 / safeDt;
    this._friendlyVel.copy(this._deltaPos).multiplyScalar(invDt);
    this._friendlySpeed = this._friendlyVel.length();

    // Sync reusable transform snapshot
    this._transformOut.rotation.set(nextPitch, nextYaw, nextRoll, 'YXZ');
    this._transformOut.speed = this._friendlySpeed;
    this._transformOut.deltaYaw = this._deltaYaw;

    // 6. Animate carrier sub-assemblies (radar dish, engine plumes, gate strobes)
    if (this.bridgeRadarDish) {
      this.bridgeRadarDish.rotation.y += safeDt * FRIENDLY_TUNING.radarSpinRadPerSec;
    }
    const thrustRatio = clamp(this._friendlySpeed / 2.25, 0.72, 1.32);
    pulseThrusters(this.thrusterMeshes, visualTime, thrustRatio, 8.5, 0.16);
    pulseBeacons(this.beaconMeshes, visualTime, 4.4);

    // 7. Optional inline enemy mothership update when caller supplies ctx
    if (ctx && ctx.enemyMsGroup) {
      this.updateEnemyShip(
        ctx.enemyMsGroup,
        ctx.enemyMeta || ctx.enemyMs || null,
        safeDt,
        visualTime,
        ctx.friendlyPos || this._currPos,
        !!ctx.isWarpingIn,
        !!ctx.isDying
      );
    }

    return this.getState();
  }

  // -------------------------------------------------------------------------
  // Hangar Rigid-Body Carry & Coordinate Space Helpers
  // -------------------------------------------------------------------------

  /**
   * Carries ANY hangar-bound entity (player, parked Viper-Mk4, interior bot,
   * stuck M-4 Limpet) along the Friendly Carrier's EXACT rigid-body frame delta
   * (translation + yaw + subtle roll/pitch) with ZERO slipping, jitter, or wall clipping!
   *
   * @param {THREE.Vector3|{x:number,y:number,z:number}|number[]} targetPos
   * @param {THREE.Vector3|{x:number,y:number,z:number}|number[]|null} [targetVel]
   * @param {{yaw?:number,value?:number,rotation?:{y:number}}|null} [yawRefOrNull]
   * @param {boolean} [isInsideHangar=true]
   * @returns {boolean} true if a carry delta was applied
   */
  applyHangarCarry(targetPos, targetVel = null, yawRefOrNull = null, isInsideHangar = true) {
    if (!isInsideHangar || !this._hasDelta || !targetPos) return false;

    readVec3(targetPos, _vCarryPos);
    _vCarryPos.applyMatrix4(this._deltaMat);
    writeVec3(targetPos, _vCarryPos);

    if (targetVel) {
      readVec3(targetVel, _vCarryVel);
      _vCarryVel.applyQuaternion(this._deltaQuat);
      writeVec3(targetVel, _vCarryVel);
    }

    if (yawRefOrNull && Math.abs(this._deltaYaw) > 1e-8) {
      if (typeof yawRefOrNull.yaw === 'number') {
        yawRefOrNull.yaw += this._deltaYaw;
      } else if (typeof yawRefOrNull.value === 'number') {
        yawRefOrNull.value += this._deltaYaw;
      } else if (yawRefOrNull.rotation && typeof yawRefOrNull.rotation.y === 'number') {
        yawRefOrNull.rotation.y += this._deltaYaw;
      }
    }

    return true;
  }

  /**
   * Transforms a world-space point into the moving Friendly Carrier's local frame
   * and tests whether it lies inside gravityBounds (with optional margin).
   *
   * @param {THREE.Vector3|{x:number,y:number,z:number}|number[]} worldPos
   * @param {number} [margin=0]
   * @returns {boolean}
   */
  isPointInFriendlyHangar(worldPos, margin = 0) {
    if (!worldPos) return false;
    const local = this.worldToLocal(worldPos, _vTmp0);
    const gb = this.gravityBounds;
    const padY = FRIENDLY_TUNING.defaultBoundsPadY + margin;
    return (
      local.x >= gb.minX - margin && local.x <= gb.maxX + margin &&
      local.y >= gb.minY - padY && local.y <= gb.maxY + padY &&
      local.z >= gb.minZ - margin && local.z <= gb.maxZ + margin
    );
  }

  /**
   * Converts a point from Friendly Carrier local space to world space.
   * @param {THREE.Vector3|{x:number,y:number,z:number}|number[]} localVec
   * @param {THREE.Vector3} [out]
   * @returns {THREE.Vector3}
   */
  localToWorld(localVec, out = _vTmp1) {
    readVec3(localVec, out);
    if (this.friendlyGroup) {
      out.applyMatrix4(this._currMat);
    }
    return out;
  }

  /**
   * Converts a point from world space into Friendly Carrier local space.
   * @param {THREE.Vector3|{x:number,y:number,z:number}|number[]} worldVec
   * @param {THREE.Vector3} [out]
   * @returns {THREE.Vector3}
   */
  worldToLocal(worldVec, out = _vTmp1) {
    readVec3(worldVec, out);
    if (this.friendlyGroup) {
      out.applyMatrix4(this._currInvMat);
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Friendly Telemetry Getters
  // -------------------------------------------------------------------------
  getDeltaPos() { return this._deltaPos; }
  getDeltaYaw() { return this._deltaYaw; }
  getDeltaQuat() { return this._deltaQuat; }
  getFriendlyVelocity() { return this._friendlyVel; }
  getFriendlySpeed() { return this._friendlySpeed; }
  getFriendlyPosition() { return this._currPos; }
  getFriendlyTransform() { return this._transformOut; }

  // -------------------------------------------------------------------------
  // Enemy Mothership Tactical Capital Flight
  // -------------------------------------------------------------------------

  _getOrCreateEnemyState(enemyMsGroup, friendlyRefPos) {
    let st = this._enemyStates.get(enemyMsGroup);
    if (!st) {
      // Seed sector angle directly from the ship's current position so transition
      // out of warp-in is 100% seamless with zero teleport snap!
      const dx = enemyMsGroup.position.x - friendlyRefPos.x;
      const dz = enemyMsGroup.position.z - friendlyRefPos.z;
      const dist = Math.hypot(dx, dz);
      const currAngle = Math.atan2(dx, dz);
      const normSin = clamp(currAngle / ENEMY_TUNING.sectorHalfAngleRad, -1, 1);

      st = {
        phase: Math.asin(normSin),
        dirSign: 1,
        standOffPhase: 0,
        altPhase: 0,
        speedPhase: 0,
        currentRadius: clamp(dist || ENEMY_TUNING.baseStandOff, ENEMY_TUNING.minOrbitBand, ENEMY_TUNING.maxStandOff),
        velocity: new THREE.Vector3(),
        speed: 0,
        yaw: enemyMsGroup.rotation.y || 0,
        roll: 0,
        pitch: 0,
        initialized: true,
        wasWarpingOrDying: false,
      };
      this._enemyStates.set(enemyMsGroup, st);
      this._activeEnemyCount++;
    }
    return st;
  }

  /**
   * Drives a Syndicate Enemy Mothership in slow, menacing distant broadside stand-off
   * flight (~5.0–8.5 m/s, 295–360 m orbit band, hard min >= 285 m from the moving Friendly Carrier).
   * Respects warp-in (1.5s) and death wobble (4.0s) animations untouched!
   *
   * @param {THREE.Object3D} enemyMsGroup
   * @param {object} [enemyMeta] Return object from createEnemyMothershipVariant()
   * @param {number} dt Delta time in seconds
   * @param {number} [t] Elapsed scene time in seconds
   * @param {THREE.Vector3|{x:number,y:number,z:number}|number[]|null} [friendlyPos]
   * @param {boolean} [isWarpingIn=false]
   * @param {boolean} [isDying=false]
   * @returns {{ velocity: THREE.Vector3, speed: number }} Zero-GC reused object!
   */
  updateEnemyShip(
    enemyMsGroup,
    enemyMeta = null,
    dt = 0,
    t = 0,
    friendlyPos = null,
    isWarpingIn = false,
    isDying = false
  ) {
    if (!enemyMsGroup) {
      this._enemyVelOut.set(0, 0, 0);
      this._enemyResultOut.speed = 0;
      return this._enemyResultOut;
    }

    const refPos = friendlyPos ? readVec3(friendlyPos, _vEnemyRefPos) : this._currPos;
    const st = this._getOrCreateEnemyState(enemyMsGroup, refPos);
    const thrusters = enemyMeta && Array.isArray(enemyMeta.thrusterMeshes)
      ? enemyMeta.thrusterMeshes
      : null;
    const beacons = enemyMeta && Array.isArray(enemyMeta.beaconMeshes)
      ? enemyMeta.beaconMeshes
      : null;

    // Respect hyperspace warp-in & dying wobble — do NOT overwrite transforms!
    if (isWarpingIn || isDying) {
      st.wasWarpingOrDying = true;
      st.velocity.set(0, 0, 0);
      st.speed = 0;
      if (thrusters) {
        pulseThrusters(thrusters, t, isWarpingIn ? 1.65 : 0.45, isDying ? 18.0 : 14.0, isDying ? 0.35 : 0.28);
      }
      if (beacons) {
        pulseBeacons(beacons, t, isDying ? 9.0 : 5.5);
      }
      this._enemyVelOut.set(0, 0, 0);
      this._enemyResultOut.speed = 0;
      return this._enemyResultOut;
    }

    const safeDt = (typeof dt === 'number' && dt > 0) ? Math.min(dt, 0.1) : 0;
    if (safeDt <= 1e-6) {
      this._enemyVelOut.copy(st.velocity);
      this._enemyResultOut.speed = st.speed;
      return this._enemyResultOut;
    }

    // Smooth handoff immediately after warp-in finishes: re-seed phase from live pose
    if (st.wasWarpingOrDying) {
      st.wasWarpingOrDying = false;
      const dx = enemyMsGroup.position.x - refPos.x;
      const dz = enemyMsGroup.position.z - refPos.z;
      const currAngle = Math.atan2(dx, dz);
      st.phase = Math.asin(clamp(currAngle / ENEMY_TUNING.sectorHalfAngleRad, -1, 1));
      st.yaw = enemyMsGroup.rotation.y || 0;
      st.roll = 0;
      st.pitch = 0;
      st.velocity.set(0, 0, 0);
      st.speed = 0;
    }

    // 1. Advance broadside stand-off orbit phases
    st.phase += safeDt * ENEMY_TUNING.sectorOmega * st.dirSign;
    st.standOffPhase += safeDt * ENEMY_TUNING.standOffBobFreq;
    st.altPhase += safeDt * ENEMY_TUNING.altBobFreq;
    st.speedPhase += safeDt * ENEMY_TUNING.speedModFreq;

    const targetRadius = clamp(
      ENEMY_TUNING.baseStandOff + ENEMY_TUNING.standOffBobAmp * Math.sin(st.standOffPhase),
      ENEMY_TUNING.minOrbitBand,
      ENEMY_TUNING.maxStandOff
    );
    const orbitAngle = ENEMY_TUNING.sectorHalfAngleRad * Math.sin(st.phase);
    const desiredAltY = refPos.y + ENEMY_TUNING.baseAltOffsetY
      + ENEMY_TUNING.altBobAmp * Math.sin(st.altPhase);

    _vEnemyDesired.set(
      refPos.x + Math.sin(orbitAngle) * targetRadius,
      desiredAltY,
      refPos.z + Math.cos(orbitAngle) * targetRadius
    );

    // Keep desired broadside waypoint clear of the central hero asteroid belt
    if (Math.abs(_vEnemyDesired.x) < ENEMY_TUNING.beltSafeHalfX && _vEnemyDesired.z < ENEMY_TUNING.beltSafeMaxZ) {
      _vEnemyDesired.z = ENEMY_TUNING.beltSafeMaxZ;
    }

    // 2. Smooth velocity steering clamped strictly inside [5.0, 8.5] m/s band
    _vEnemyToTarget.subVectors(_vEnemyDesired, enemyMsGroup.position);
    const distToGoal = _vEnemyToTarget.length();
    const targetSpeed = clamp(
      ENEMY_TUNING.nominalSpeed + ENEMY_TUNING.speedModAmp * Math.sin(st.speedPhase),
      ENEMY_TUNING.minSpeed,
      ENEMY_TUNING.maxSpeed
    );

    if (distToGoal > 0.05) {
      _vEnemyToTarget.multiplyScalar(1.0 / distToGoal);
    } else {
      // Fallback tangent along broadside arc so ship never stalls dead
      const cosP = Math.cos(st.phase) >= 0 ? 1 : -1;
      _vEnemyToTarget.set(Math.cos(orbitAngle) * cosP, 0, -Math.sin(orbitAngle) * cosP).normalize();
    }

    _vTmp2.copy(_vEnemyToTarget).multiplyScalar(targetSpeed);
    const blend = dampAlpha(ENEMY_TUNING.accelRate, safeDt);
    st.velocity.lerp(_vTmp2, blend);

    // Enforce minimum/maximum cruise speed smoothly
    let spd = st.velocity.length();
    if (spd > ENEMY_TUNING.maxSpeed) {
      st.velocity.multiplyScalar(ENEMY_TUNING.maxSpeed / spd);
      spd = ENEMY_TUNING.maxSpeed;
    } else if (spd < ENEMY_TUNING.minSpeed && distToGoal > 2.0) {
      st.velocity.copy(_vEnemyToTarget).multiplyScalar(Math.min(targetSpeed, ENEMY_TUNING.maxSpeed));
      spd = st.velocity.length();
    }

    // 3. Move ship & enforce hard stand-off safety ring (>= 285 m, never rams Friendly Carrier!)
    enemyMsGroup.position.addScaledVector(st.velocity, safeDt);

    // Soft keep-out nudge so the Enemy Mothership hull never drifts into the hero asteroid arcs
    if (
      Math.abs(enemyMsGroup.position.x) < ENEMY_TUNING.beltSafeHalfX &&
      enemyMsGroup.position.z < ENEMY_TUNING.beltSafeMaxZ
    ) {
      const zPush = Math.min(ENEMY_TUNING.beltSafeMaxZ - enemyMsGroup.position.z, 18.0 * safeDt);
      enemyMsGroup.position.z += zPush;
    }

    _vEnemyRel.subVectors(enemyMsGroup.position, refPos);
    const horizDist = Math.hypot(_vEnemyRel.x, _vEnemyRel.z);
    if (horizDist < ENEMY_TUNING.minStandOff) {
      if (horizDist > 1e-4) {
        const push = ENEMY_TUNING.minStandOff / horizDist;
        enemyMsGroup.position.x = refPos.x + _vEnemyRel.x * push;
        enemyMsGroup.position.z = refPos.z + _vEnemyRel.z * push;
      } else {
        enemyMsGroup.position.set(refPos.x, desiredAltY, refPos.z + ENEMY_TUNING.minStandOff);
      }
    } else if (horizDist > ENEMY_TUNING.maxStandOff + 25.0) {
      // Gently reel in if Friendly Carrier drifted far away
      const pull = (ENEMY_TUNING.maxStandOff + 25.0) / horizDist;
      enemyMsGroup.position.x = refPos.x + _vEnemyRel.x * pull;
      enemyMsGroup.position.z = refPos.z + _vEnemyRel.z * pull;
    }

    // 4. Menacing broadside orientation (local -Z faces Friendly Carrier ± broadside bias!)
    const vxToFriendly = refPos.x - enemyMsGroup.position.x;
    const vzToFriendly = refPos.z - enemyMsGroup.position.z;
    const faceFriendlyYaw = Math.atan2(-vxToFriendly, -vzToFriendly);

    // Angle slightly into its sweep direction so flanks & glowing trenches shine heroically!
    const sweepSign = Math.cos(st.phase) * st.dirSign >= 0 ? 1 : -1;
    const desiredYaw = faceFriendlyYaw + sweepSign * ENEMY_TUNING.broadsideBiasRad;

    const prevYaw = st.yaw;
    st.yaw = smoothAngle(st.yaw, desiredYaw, ENEMY_TUNING.yawTurnRate, safeDt);
    const yawRate = angleDiff(prevYaw, st.yaw) / safeDt;

    // Project velocity onto ship's local right vector (+X when facing -Z => -sin/cos rotated)
    _vEnemyRight.set(Math.cos(st.yaw), 0, -Math.sin(st.yaw));
    const latVel = st.velocity.dot(_vEnemyRight);

    const desiredRoll = clamp(
      (-latVel * 0.0085) + (yawRate * 0.14),
      -ENEMY_TUNING.maxBankRad,
      ENEMY_TUNING.maxBankRad
    );
    const desiredPitch = clamp(
      st.velocity.y * 0.0075,
      -ENEMY_TUNING.maxPitchRad,
      ENEMY_TUNING.maxPitchRad
    );

    st.roll += (desiredRoll - st.roll) * dampAlpha(ENEMY_TUNING.rollDampRate, safeDt);
    st.pitch += (desiredPitch - st.pitch) * dampAlpha(ENEMY_TUNING.pitchDampRate, safeDt);
    st.speed = spd;

    enemyMsGroup.rotation.order = 'YXZ';
    enemyMsGroup.rotation.set(st.pitch, st.yaw, st.roll);
    enemyMsGroup.updateMatrixWorld(true);

    // 5. Pulse huge enemy thruster banks & accent beacons
    const thrustRatio = clamp(spd / ENEMY_TUNING.nominalSpeed, 0.78, 1.48);
    pulseThrusters(thrusters, t, thrustRatio, 9.6, 0.24);
    pulseBeacons(beacons, t, 3.8);

    // Zero-GC return snapshot
    this._enemyVelOut.copy(st.velocity);
    this._enemyResultOut.speed = st.speed;
    return this._enemyResultOut;
  }

  // -------------------------------------------------------------------------
  // State Snapshot
  // -------------------------------------------------------------------------
  getState() {
    this._stateOut.elapsed = this._elapsed;
    this._stateOut.cruisePhase = this._cruisePhase;
    this._stateOut.friendlySpeed = this._friendlySpeed;
    this._stateOut.friendlyYaw = this._currYaw;
    this._stateOut.friendlyRoll = this._currRoll;
    this._stateOut.friendlyPitch = this._currPitch;
    this._stateOut.deltaYaw = this._deltaYaw;
    this._stateOut.hasDelta = this._hasDelta;
    this._stateOut.activeEnemyCount = this._activeEnemyCount;
    return this._stateOut;
  }
}

export default MothershipFlightController;
