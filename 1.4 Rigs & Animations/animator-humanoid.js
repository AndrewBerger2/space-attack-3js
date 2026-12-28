/**
 * Space Attack 3JS — 1.4 Rigs & Animations / animator-humanoid.js
 * Expressive, stylized, zero-GC procedural humanoid animator for Space Attack 3JS.
 * Drives Idle, Walk/Sprint/Strafe, Crouch, Jump/Fall, Full Jetpack Suite, EVA Zero-G,
 * Pathfinder Left-Arm Grapple Drag IK (keeping RIGHT arm 100% aim-locked!),
 * Hip/ADS Aim, Spring Recoil/Climb, Reload, Weapon Swap, Limpet Throw,
 * KESTREL-9 Raise/Inspect Pose, Hit Flinch, and Death Ragdoll-Spin.
 *
 * Coordinate convention: Y-up, right-handed, -Z forward, +X right, -X left.
 * Browser-native ES module (zero bundler, zero TypeScript).
 */

import * as THREE from '../vendor/three.module.js';
import { THREE_CONFIG } from '../1.1 Universal Contracts/constants.js';

const DEG2RAD = Math.PI / 180;
const TAU = Math.PI * 2;

const ANIM_BONES = [
  'hips',
  'spine',
  'chest',
  'head',
  'shoulderL',
  'shoulderR',
  'upperArmL',
  'upperArmR',
  'forearmL',
  'forearmR',
  'handL',
  'handR',
  'thighL',
  'thighR',
  'shinL',
  'shinR',
  'bootL',
  'bootR',
  'jetpack',
];

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function dampAlpha(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Allocates a reusable default state object matching HumanoidAnimator.update(dt, state).
 * Callers can allocate once and mutate fields every frame for zero GC.
 */
export function createDefaultAnimState() {
  return {
    // Locomotion
    speed: 0,
    velocityX: 0,
    velocityY: 0,
    velocityZ: 0,
    moveForward: 0,   // -1..1
    moveRight: 0,     // -1..1
    isSprinting: false,
    isCrouching: false,
    isSliding: false,
    isGrounded: true,
    isJumping: false,
    landingImpact01: 0, // 0..1 squash impulse on touchdown

    // Jetpack & EVA
    isJetpacking: false,
    isFlying: false,
    isEVA: false,
    thrustH: 0,       // 0..1 (or -1..1) horizontal thrust magnitude
    thrustV: 0,       // -1..1 vertical thrust (+1 climb, 0 hover, -1 descend)
    jetpackFuelPct: 1,

    // Aiming & Combat
    aimPitch: 0,      // radians (+up, -down)
    aimYawOffset: 0,  // radians (+left, -right)
    isADS: false,
    isTwoHanded: true,

    // Left-Arm Pathfinder Grapple
    isGrappling: false,
    grappleAnchorWorld: null, // THREE.Vector3 | {x,y,z} | [x,y,z]
    grappleTension: 1.0,

    // Weapon Actions
    isFiring: false,
    recoilKick: 0,
    isReloading: false,
    reloadProgress: 0,
    weaponSwapProgress: 0,

    // Tactical Actions
    limpetThrowProgress: 0,
    slateOpen: false,

    // Impact / Death
    hitFlinch: 0,
    isDead: false,
    deathTime: 0,

    // Optional external clock (seconds)
    time: null,
  };
}

/**
 * Zero-GC procedural animator bound to a HumanoidRig produced by buildHumanoidRig().
 */
export class HumanoidAnimator {
  /**
   * @param {import('./rig-humanoid.js').HumanoidRig} rig
   */
  constructor(rig) {
    this.rig = rig;
    this.time = 0;

    // Locomotion / cycle phases
    this._stridePhase = 0;
    this._evaPhase = 0;
    this._hoverPhase = 0;
    this._winchPhase = 0;

    // Smooth blend weights (0..1)
    this._moveBlend = 0;
    this._sprintBlend = 0;
    this._crouchBlend = 0;
    this._slideBlend = 0;
    this._airBlend = 0;
    this._jetBlend = 0;
    this._flyBlend = 0;
    this._evaBlend = 0;
    this._grappleBlend = 0;
    this._adsBlend = 0;
    this._reloadBlend = 0;
    this._slateBlend = 0;
    this._deathBlend = 0;

    // Landing squash-and-stretch damped spring (zero-GC!)
    this._landPos = 0;
    this._landVel = 0;
    this._lastLandingImpact = 0;
    this._prevVelY = 0;

    // One-shot / transition timers
    this._wasJetpacking = false;
    this._jetLiftTimer = 0;
    this._jumpLaunchTimer = 0;
    this._wasGrounded = true;
    this._reloadAutoPhase = 0;
    this._swapTimer = 0;
    this._swapDuration = 0.42;
    this._limpetTimer = 0;
    this._limpetDuration = 0.48;
    this._deathTimer = 0;
    this._deathSpinAngle = 0;
    this._flameScale = 0;

    // Recoil kickback & muzzle climb damped springs
    this._recoilPos = 0;
    this._recoilVel = 0;
    this._climbPos = 0;
    this._climbVel = 0;
    this._lastRecoilKick = 0;

    // Hit flinch damped spring
    this._flinchPos = 0;
    this._flinchVel = 0;
    this._flinchDirX = 1;
    this._lastHitFlinch = 0;

    // Pre-allocated target euler offsets & current smoothed euler offsets (zero-GC!)
    this._target = Object.create(null);
    this._current = Object.create(null);
    for (let i = 0; i < ANIM_BONES.length; i++) {
      const name = ANIM_BONES[i];
      this._target[name] = { x: 0, y: 0, z: 0 };
      this._current[name] = { x: 0, y: 0, z: 0 };
    }

    // Pre-allocated hip/hand positional offsets
    this._hipOffset = { x: 0, y: 0, z: 0 };
    this._hipOffsetTarget = { x: 0, y: 0, z: 0 };
    this._handROffset = { x: 0, y: 0, z: 0 };
    this._handROffsetTarget = { x: 0, y: 0, z: 0 };

    // Pre-allocated Three.js scratch math objects (NEVER allocate in update()!)
    this._eTmp = new THREE.Euler(0, 0, 0, 'YXZ');
    this._qDelta = new THREE.Quaternion();
    this._qTmp1 = new THREE.Quaternion();
    this._qTmp2 = new THREE.Quaternion();
    this._qParentInv = new THREE.Quaternion();
    this._qTargetLocal = new THREE.Quaternion();
    this._qArmRestLocal = new THREE.Quaternion();
    this._qForearmBend = new THREE.Quaternion();
    this._vOriginWorld = new THREE.Vector3();
    this._vAnchorWorld = new THREE.Vector3();
    this._vDirWorld = new THREE.Vector3();
    this._vDirLocal = new THREE.Vector3();
    this._vBoneRestDir = new THREE.Vector3();
    this._vDown = new THREE.Vector3(0, -1, 0);
    this._vTmp = new THREE.Vector3();
    this._vAxisX = new THREE.Vector3(1, 0, 0);
  }

  // -------------------------------------------------------------------------
  // IMPULSE TRIGGERS (Call on events for crisp procedural punch)
  // -------------------------------------------------------------------------
  triggerRecoil(kickStrength = 1.0, climbStrength = 1.0) {
    this._recoilVel += 8.5 * kickStrength;
    this._climbVel += 4.6 * climbStrength;
  }

  triggerWeaponSwap(durationSec = 0.42) {
    this._swapDuration = Math.max(0.18, durationSec);
    this._swapTimer = this._swapDuration;
  }

  triggerLimpetThrow(durationSec = 0.48) {
    this._limpetDuration = Math.max(0.24, durationSec);
    this._limpetTimer = this._limpetDuration;
  }

  triggerHitFlinch(strength = 1.0, dirX = 0) {
    this._flinchVel += 9.5 * clamp(strength, 0.2, 2.0);
    this._flinchDirX = dirX >= 0 ? 1 : -1;
  }

  triggerJump() {
    this._jumpLaunchTimer = 0.24;
  }

  triggerLandingSquash(impact01 = 0.65) {
    const k = clamp(impact01, 0.1, 1.0);
    this._landVel += 6.2 * k;
  }

  reset() {
    this._moveBlend = 0;
    this._sprintBlend = 0;
    this._crouchBlend = 0;
    this._slideBlend = 0;
    this._airBlend = 0;
    this._jetBlend = 0;
    this._flyBlend = 0;
    this._evaBlend = 0;
    this._grappleBlend = 0;
    this._adsBlend = 0;
    this._reloadBlend = 0;
    this._slateBlend = 0;
    this._deathBlend = 0;
    this._landPos = 0;
    this._landVel = 0;
    this._lastLandingImpact = 0;
    this._prevVelY = 0;
    this._jetLiftTimer = 0;
    this._jumpLaunchTimer = 0;
    this._swapTimer = 0;
    this._limpetTimer = 0;
    this._deathTimer = 0;
    this._deathSpinAngle = 0;
    this._recoilPos = 0;
    this._recoilVel = 0;
    this._climbPos = 0;
    this._climbVel = 0;
    this._flinchPos = 0;
    this._flinchVel = 0;
    this._flameScale = 0;
    for (let i = 0; i < ANIM_BONES.length; i++) {
      const k = ANIM_BONES[i];
      this._current[k].x = 0;
      this._current[k].y = 0;
      this._current[k].z = 0;
      this._target[k].x = 0;
      this._target[k].y = 0;
      this._target[k].z = 0;
    }
    this._hipOffset.x = 0; this._hipOffset.y = 0; this._hipOffset.z = 0;
    this._handROffset.x = 0; this._handROffset.y = 0; this._handROffset.z = 0;
    this.rig.resetToRestPose();
  }

  // -------------------------------------------------------------------------
  // MAIN UPDATE (ZERO GC!)
  // -------------------------------------------------------------------------
  /**
   * Advances procedural humanoid animation and writes directly to rig bone transforms.
   * @param {number} rawDt
   * @param {object} [state]
   */
  update(rawDt, state) {
    const dt = clamp(rawDt || 0, 0, THREE_CONFIG.maxDelta);
    const s = state || _EMPTY_STATE;
    const rig = this.rig;

    if (typeof s.time === 'number') this.time = s.time;
    else this.time += dt;
    const t = this.time;

    // Extract inputs without allocating
    const speed = s.speed || 0;
    const velY = s.velocityY || 0;
    const moveFwd = clamp(s.moveForward !== undefined ? s.moveForward : (speed > 0.2 ? 1 : 0), -1, 1);
    const moveRight = clamp(s.moveRight || 0, -1, 1);
    const isSprinting = !!s.isSprinting && speed > 4.0;
    const isSliding = !!s.isSliding && !s.isEVA && !isDead;
    const isCrouching = !!s.isCrouching && !s.isEVA && !s.isJetpacking && !isSliding;
    const isEVA = !!s.isEVA;
    const isJetpacking = !!s.isJetpacking;
    const isFlying = !!s.isFlying || (isJetpacking && (Math.abs(s.thrustH || 0) > 0.25 || speed > 5.5));
    const isGrounded = s.isGrounded !== undefined ? !!s.isGrounded : (!isEVA && !isJetpacking);
    const thrustH = clamp(Math.abs(s.thrustH !== undefined ? s.thrustH : (isFlying ? speed / 12 : 0)), 0, 1.4);
    const thrustV = clamp(s.thrustV !== undefined ? s.thrustV : (isJetpacking ? velY / 8 : 0), -1, 1);
    const aimPitch = clamp(s.aimPitch || 0, -1.25, 1.25);
    const aimYawOffset = clamp(s.aimYawOffset || 0, -0.85, 0.85);
    const isADS = !!s.isADS;
    const isTwoHanded = s.isTwoHanded !== undefined ? !!s.isTwoHanded : true;
    const isDead = !!s.isDead;
    const slateOpen = !!s.slateOpen && !isDead;

    const hasGrappleAnchor = !!s.isGrappling && !!s.grappleAnchorWorld && !isDead;
    const grappleTension = clamp(s.grappleTension !== undefined ? s.grappleTension : 1.0, 0, 1.25);

    // State transition detectors
    if (isJetpacking && !this._wasJetpacking) this._jetLiftTimer = 0.28;
    this._wasJetpacking = isJetpacking;
    if (this._jetLiftTimer > 0) this._jetLiftTimer = Math.max(0, this._jetLiftTimer - dt);

    if ((!isGrounded && this._wasGrounded && velY > 1.5) || s.isJumping) {
      this._jumpLaunchTimer = Math.max(this._jumpLaunchTimer, 0.22);
    }
    // Auto-detect crisp touchdown OR accept explicit landingImpact01 (0..1)
    const extLand = clamp(s.landingImpact01 || 0, 0, 1);
    if (extLand > this._lastLandingImpact + 0.08) {
      this.triggerLandingSquash(extLand);
    } else if (isGrounded && !this._wasGrounded && !isEVA && this._prevVelY < -3.2) {
      this.triggerLandingSquash(clamp((-this._prevVelY - 2.0) / 14.0, 0.22, 1.0));
    }
    this._lastLandingImpact = extLand;
    this._prevVelY = velY;
    this._wasGrounded = isGrounded;
    if (this._jumpLaunchTimer > 0) this._jumpLaunchTimer = Math.max(0, this._jumpLaunchTimer - dt);

    // External impulse detection (if caller drives recoilKick / hitFlinch continuously)
    const extRecoil = s.recoilKick || 0;
    if (extRecoil > this._lastRecoilKick + 0.05) {
      this.triggerRecoil(extRecoil, extRecoil * 0.9);
    }
    this._lastRecoilKick = extRecoil;

    const extFlinch = s.hitFlinch || 0;
    if (extFlinch > this._lastHitFlinch + 0.05) {
      this.triggerHitFlinch(extFlinch, (Math.sin(t * 37.3) >= 0 ? 1 : -1));
    }
    this._lastHitFlinch = extFlinch;

    // Update damped springs (recoil kickback, muzzle climb, hit flinch)
    this._stepSprings(dt, !!s.isFiring);

    // Smooth blend weights
    const moveTarget = (!isDead && isGrounded && !isEVA && !isJetpacking && !isSliding && speed > 0.22)
      ? clamp(speed / 6.8, 0, 1)
      : 0;
    this._moveBlend = lerp(this._moveBlend, moveTarget, dampAlpha(12, dt));
    this._sprintBlend = lerp(this._sprintBlend, isSprinting && isGrounded && !isEVA && !isJetpacking && !isSliding ? 1 : 0, dampAlpha(10, dt));
    this._crouchBlend = lerp(this._crouchBlend, isCrouching && isGrounded ? 1 : 0, dampAlpha(12, dt));
    this._slideBlend = lerp(this._slideBlend, isSliding ? 1 : 0, dampAlpha(isSliding ? 16 : 9, dt));
    this._airBlend = lerp(this._airBlend, (!isGrounded && !isEVA && !isJetpacking && !isDead) ? 1 : 0, dampAlpha(10, dt));
    this._jetBlend = lerp(this._jetBlend, (isJetpacking && !isDead) ? 1 : 0, dampAlpha(11, dt));
    this._flyBlend = lerp(this._flyBlend, (isFlying && !isDead) ? 1 : 0, dampAlpha(8, dt));
    this._evaBlend = lerp(this._evaBlend, (isEVA && !isDead) ? 1 : 0, dampAlpha(6, dt));
    this._grappleBlend = lerp(this._grappleBlend, hasGrappleAnchor ? 1 : 0, dampAlpha(hasGrappleAnchor ? 16 : 9, dt));
    this._adsBlend = lerp(this._adsBlend, (isADS && !isDead && !slateOpen) ? 1 : 0, dampAlpha(14, dt));
    this._reloadBlend = lerp(this._reloadBlend, (s.isReloading && !isDead) ? 1 : 0, dampAlpha(14, dt));
    this._slateBlend = lerp(this._slateBlend, slateOpen ? 1 : 0, dampAlpha(11, dt));
    this._deathBlend = lerp(this._deathBlend, isDead ? 1 : 0, dampAlpha(isDead ? 7 : 12, dt));

    // Advance one-shot timers
    if (s.isReloading) {
      if (s.reloadProgress > 0 && s.reloadProgress <= 1) {
        this._reloadAutoPhase = s.reloadProgress;
      } else {
        this._reloadAutoPhase = (this._reloadAutoPhase + dt * 0.62) % 1;
      }
    } else {
      this._reloadAutoPhase = 0;
    }

    if (this._swapTimer > 0) this._swapTimer = Math.max(0, this._swapTimer - dt);
    const swapProg = s.weaponSwapProgress > 0
      ? clamp(s.weaponSwapProgress, 0, 1)
      : (this._swapTimer > 0 ? 1 - this._swapTimer / this._swapDuration : 0);

    if (this._limpetTimer > 0) this._limpetTimer = Math.max(0, this._limpetTimer - dt);
    const limpetProg = s.limpetThrowProgress > 0
      ? clamp(s.limpetThrowProgress, 0, 1)
      : (this._limpetTimer > 0 ? 1 - this._limpetTimer / this._limpetDuration : 0);

    // Advance locomotion / ambient cycle phases
    const strideRate = lerp(8.6, 13.8, this._sprintBlend) * clamp(0.6 + speed / 10.5, 0.55, 1.55);
    if (this._moveBlend > 0.02) {
      const dirSign = moveFwd < -0.2 ? -1 : 1;
      this._stridePhase = (this._stridePhase + dt * strideRate * dirSign) % TAU;
    }
    this._evaPhase = (this._evaPhase + dt * 1.45) % TAU;
    this._hoverPhase = (this._hoverPhase + dt * 3.1) % TAU;
    this._winchPhase = (this._winchPhase + dt * 28.0) % TAU;

    // Reset target frame accumulators
    const T = this._target;
    for (let i = 0; i < ANIM_BONES.length; i++) {
      const tb = T[ANIM_BONES[i]];
      tb.x = 0; tb.y = 0; tb.z = 0;
    }
    this._hipOffsetTarget.x = 0;
    this._hipOffsetTarget.y = 0;
    this._hipOffsetTarget.z = 0;
    this._handROffsetTarget.x = 0;
    this._handROffsetTarget.y = 0;
    this._handROffsetTarget.z = 0;

    // -----------------------------------------------------------------------
    // LAYER 1: IDLE BREATHING & SUBTLE HEROIC SWAY
    // -----------------------------------------------------------------------
    const breath = Math.sin(t * 2.15);
    const breathSlow = Math.sin(t * 1.07 + 0.6);
    const idleWeight = 1 - clamp(this._deathBlend, 0, 1);
    const adsSteady = 1 - this._adsBlend * 0.65;

    this._hipOffsetTarget.y += breath * 0.011 * idleWeight * adsSteady;
    this._hipOffsetTarget.x += breathSlow * 0.012 * idleWeight * (1 - this._moveBlend) * adsSteady;

    T.hips.z += breathSlow * 0.022 * idleWeight * (1 - this._moveBlend) * adsSteady;
    T.spine.x += (-0.04 + breath * 0.018) * idleWeight;
    T.chest.x += (breath * 0.022) * idleWeight;
    T.head.x += (-breath * 0.014) * idleWeight;
    T.shoulderL.z += (-0.025 + breath * 0.015) * idleWeight;
    T.shoulderR.z += (0.025 - breath * 0.015) * idleWeight;

    // Combat ready leg stance (subtle athletic bend)
    T.thighL.x += 0.06 * idleWeight;
    T.shinL.x += -0.10 * idleWeight;
    T.bootL.x += 0.04 * idleWeight;
    T.thighR.x += -0.05 * idleWeight;
    T.shinR.x += -0.08 * idleWeight;
    T.bootR.x += 0.12 * idleWeight;

    // Left arm default heroic guard / relaxed hang
    if (!rig.isPreBentWeaponArm) {
      T.upperArmL.x += 0.12 * idleWeight;
      T.upperArmL.z += -0.14 * idleWeight;
      T.forearmL.x += 0.34 * idleWeight;
      T.forearmL.z += 0.06 * idleWeight;
    } else {
      T.upperArmL.x += (0.04 + breath * 0.015) * idleWeight;
      T.upperArmL.z += -0.05 * idleWeight;
    }

    // -----------------------------------------------------------------------
    // LAYER 2: WALK / SPRINT / STRAFE LEG CYCLE + COUNTER-SWING
    // -----------------------------------------------------------------------
    if (this._moveBlend > 0.005) {
      const m = this._moveBlend;
      const sp = this._sprintBlend;
      const ph = this._stridePhase;
      const sinP = Math.sin(ph);
      const cosP = Math.cos(ph);

      // Forward/back vs strafe direction mix
      const absF = Math.abs(moveFwd);
      const absR = Math.abs(moveRight);
      const dirNorm = Math.max(0.001, Math.hypot(absF, absR));
      const fRatio = absF / dirNorm;
      const rRatio = absR / dirNorm;

      const legSwingAmp = lerp(0.54, 0.88, sp) * (0.45 + 0.55 * fRatio);
      const strafeAmp = lerp(0.28, 0.42, sp) * rRatio * (moveRight >= 0 ? 1 : -1);

      const swingL = sinP * legSwingAmp;
      const swingR = -sinP * legSwingAmp;

      // Knee bend (always <= 0 backward in -Z forward convention!)
      const liftL = Math.max(0, cosP);
      const liftR = Math.max(0, -cosP);
      const kneeAmp = lerp(0.68, 1.18, sp);

      T.thighL.x += swingL * m;
      T.shinL.x += -(liftL * kneeAmp + Math.max(0, -swingL) * 0.28) * m;
      T.bootL.x += (liftL * 0.32 - swingL * 0.22) * m;

      T.thighR.x += swingR * m;
      T.shinR.x += -(liftR * kneeAmp + Math.max(0, -swingR) * 0.28) * m;
      T.bootR.x += (liftR * 0.32 - swingR * 0.22) * m;

      // Lateral strafe leg abduction & hip sway
      T.thighL.z += (-sinP * strafeAmp * 0.65 - 0.04) * m;
      T.thighR.z += (sinP * strafeAmp * 0.65 + 0.04) * m;
      T.hips.z += (-moveRight * lerp(0.06, 0.14, sp) + cosP * 0.025) * m;

      // Hip vertical double-bounce & athletic yaw twist
      const bobAmp = lerp(0.042, 0.082, sp);
      this._hipOffsetTarget.y += (Math.abs(sinP) * bobAmp - bobAmp * 0.35) * m;
      T.hips.y += -sinP * lerp(0.08, 0.16, sp) * m;

      // Torso forward lean & counter-twist (opposite hips.y!)
      const sprintLean = lerp(0.08, 0.28, sp) * (moveFwd < -0.15 ? -0.55 : 1.0);
      T.spine.x += -sprintLean * m;
      T.chest.x += -sprintLean * 0.45 * m;
      T.spine.y += sinP * lerp(0.09, 0.20, sp) * m;
      T.chest.y += sinP * lerp(0.06, 0.13, sp) * m;

      // Left arm energetic counter-swing (suppressed later if grappling/slate/reloading/throwing!)
      T.upperArmL.x += (-swingL * lerp(0.55, 0.95, sp)) * m;
      T.forearmL.x += lerp(0.28, 0.65, sp) * m;
    }

    // -----------------------------------------------------------------------
    // LAYER 3: CROUCH TUCK + CROUCH-SLIDE MOMENTUM POSE + LANDING SQUASH
    // -----------------------------------------------------------------------
    if (this._crouchBlend > 0.005) {
      const c = this._crouchBlend;
      this._hipOffsetTarget.y -= 0.34 * c;
      this._hipOffsetTarget.z += 0.08 * c;
      T.thighL.x += 0.84 * c;
      T.shinL.x += -1.42 * c;
      T.bootL.x += 0.56 * c;
      T.thighR.x += 0.72 * c;
      T.shinR.x += -1.32 * c;
      T.bootR.x += 0.58 * c;
      T.spine.x += -0.22 * c;
      T.chest.x += -0.10 * c;
      T.head.x += 0.24 * c;
    }

    if (this._slideBlend > 0.005) {
      const sl = this._slideBlend;
      // Low athletic Apex/Titanfall-style knee slide: pelvis dropped, torso leaned back, right gun locked!
      this._hipOffsetTarget.y -= 0.56 * sl;
      this._hipOffsetTarget.z += 0.14 * sl;
      T.hips.x += 0.38 * sl;
      T.hips.z += -0.14 * sl;
      T.spine.x += 0.28 * sl;
      T.chest.x += 0.14 * sl;
      T.head.x += -0.36 * sl;
      // Lead leg extended low forward, trailing leg tucked under hip
      T.thighL.x += 1.08 * sl;
      T.shinL.x += -0.22 * sl;
      T.bootL.x += -0.28 * sl;
      T.thighR.x += 0.48 * sl;
      T.shinR.x += -1.48 * sl;
      T.bootR.x += 0.72 * sl;
      // Left stabilizer arm swept back-out for crisp balance silhouette
      if (this._grappleBlend < 0.25) {
        T.upperArmL.x += -0.45 * sl;
        T.upperArmL.z += -0.52 * sl;
        T.forearmL.x += 0.32 * sl;
      }
    }

    if (Math.abs(this._landPos) > 0.002) {
      const lq = this._landPos;
      this._hipOffsetTarget.y -= 0.24 * lq;
      T.thighL.x += 0.42 * lq;
      T.shinL.x += -0.76 * lq;
      T.bootL.x += 0.34 * lq;
      T.thighR.x += 0.38 * lq;
      T.shinR.x += -0.70 * lq;
      T.bootR.x += 0.32 * lq;
      T.spine.x += -0.18 * lq;
      T.head.x += 0.14 * lq;
    }

    // -----------------------------------------------------------------------
    // LAYER 4: JUMP LAUNCH / AIRBORNE / FALL
    // -----------------------------------------------------------------------
    if (this._airBlend > 0.005) {
      const a = this._airBlend;
      const launchNorm = this._jumpLaunchTimer / 0.24;
      const rising = clamp(velY / 6.0, -1, 1);

      if (launchNorm > 0.01) {
        // Explosive upward tuck
        T.thighL.x += 0.65 * launchNorm * a;
        T.shinL.x += -0.95 * launchNorm * a;
        T.thighR.x += -0.28 * launchNorm * a;
        T.shinR.x += -0.45 * launchNorm * a;
        T.spine.x += 0.10 * launchNorm * a;
      } else if (rising >= 0) {
        // Rising jump arc
        T.thighL.x += 0.42 * a;
        T.shinL.x += -0.78 * a;
        T.thighR.x += -0.18 * a;
        T.shinR.x += -0.35 * a;
        T.bootL.x += -0.25 * a;
        T.bootR.x += -0.35 * a;
      } else {
        // Controlled descent / brace for landing
        const fall = Math.abs(rising);
        T.thighL.x += (0.28 + 0.22 * fall) * a;
        T.shinL.x += (-0.52 - 0.35 * fall) * a;
        T.thighR.x += (0.22 + 0.18 * fall) * a;
        T.shinR.x += (-0.48 - 0.32 * fall) * a;
        T.upperArmL.z += (-0.28 * fall) * a;
        T.spine.x += (-0.12 * fall) * a;
      }
    }

    // -----------------------------------------------------------------------
    // LAYER 5: FULL JETPACK SUITE
    // (Lift-Off, Vertical Climb, Horizontal Cruise/Forward Fly/Strafe Bank, Hover, Descent)
    // -----------------------------------------------------------------------
    if (this._jetBlend > 0.005) {
      const j = this._jetBlend;
      const f = this._flyBlend;
      const liftSurge = this._jetLiftTimer / 0.28;
      const hoverBob = Math.sin(this._hoverPhase);
      const climb = Math.max(0, thrustV);
      const descend = Math.max(0, -thrustV);

      // Base hover bob & stabilization flare
      this._hipOffsetTarget.y += (hoverBob * 0.045 + liftSurge * 0.08) * j;

      // Lift-off surge
      T.spine.x += (0.14 * liftSurge) * j;
      T.thighL.x += (0.55 * liftSurge) * j;
      T.shinL.x += (-0.85 * liftSurge) * j;
      T.thighR.x += (0.20 * liftSurge) * j;
      T.shinR.x += (-0.55 * liftSurge) * j;

      // Vertical climb
      T.spine.x += (0.12 * climb) * j * (1 - f * 0.7);
      T.thighL.x += (0.34 * climb) * j * (1 - f);
      T.shinL.x += (-0.62 * climb) * j * (1 - f);
      T.thighR.x += (-0.22 * climb) * j * (1 - f);
      T.shinR.x += (-0.28 * climb) * j * (1 - f);
      T.bootL.x += (-0.45 * climb) * j;
      T.bootR.x += (-0.45 * climb) * j;

      // Hover stabilization (mild legs apart & steady micro-kick)
      const hoverW = (1 - f) * (1 - clamp(climb + descend, 0, 1)) * j;
      T.thighL.z += -0.10 * hoverW;
      T.thighR.z += 0.10 * hoverW;
      T.thighL.x += (0.16 + hoverBob * 0.08) * hoverW;
      T.shinL.x += -0.34 * hoverW;
      T.thighR.x += (-0.08 - hoverBob * 0.08) * hoverW;
      T.shinR.x += -0.24 * hoverW;
      T.upperArmL.z += -0.24 * hoverW;

      // Controlled Descent flare
      T.spine.x += (0.14 * descend) * j;
      T.thighL.x += (0.28 * descend) * j;
      T.shinL.x += (-0.46 * descend) * j;
      T.thighR.x += (0.28 * descend) * j;
      T.shinR.x += (-0.46 * descend) * j;
      T.thighL.z += -0.16 * descend * j;
      T.thighR.z += 0.16 * descend * j;

      // Horizontal Cruise / Forward Fly / Strafe Bank (heroic angled jet flight!)
      const flyAmt = f * j;
      const forwardLean = (0.36 + thrustH * 0.22) * (moveFwd < -0.2 ? -0.35 : 1.0);
      T.hips.x += -forwardLean * 0.55 * flyAmt;
      T.spine.x += -forwardLean * 0.45 * flyAmt;
      T.chest.x += -0.14 * flyAmt;
      T.head.x += (forwardLean * 0.72) * flyAmt;

      // Swept-back streamlined jet legs
      T.thighL.x += (-0.36 - thrustH * 0.18 + hoverBob * 0.04) * flyAmt;
      T.shinL.x += (-0.28 - thrustH * 0.08) * flyAmt;
      T.bootL.x += -0.45 * flyAmt;
      T.thighR.x += (-0.28 - thrustH * 0.16 - hoverBob * 0.04) * flyAmt;
      T.shinR.x += (-0.38 - thrustH * 0.08) * flyAmt;
      T.bootR.x += -0.45 * flyAmt;

      // Dynamic banking roll while strafing in flight!
      const bankRoll = -moveRight * (0.26 + thrustH * 0.12);
      T.hips.z += bankRoll * j;
      T.spine.z += bankRoll * 0.32 * j;

      // Slight jetpack tilt jitter under full thrust
      T.jetpack.x += (0.04 + thrustH * 0.05 + liftSurge * 0.08) * j;
    }

    // -----------------------------------------------------------------------
    // LAYER 6: EVA ZERO-G FLOAT & ROLL
    // -----------------------------------------------------------------------
    if (this._evaBlend > 0.005) {
      const e = this._evaBlend;
      const ep = this._evaPhase;
      const driftY = Math.sin(ep) * 0.065;
      const driftX = Math.sin(ep * 0.73 + 1.1) * 0.04;
      const driftR = Math.cos(ep * 0.55) * 0.08;

      this._hipOffsetTarget.y += driftY * e;
      this._hipOffsetTarget.x += driftX * e;

      // Weightless pitch & roll responding to thrust inputs
      T.hips.x += (-moveFwd * 0.24 - thrustV * 0.16 + Math.sin(ep * 0.65) * 0.06) * e;
      T.hips.z += (-moveRight * 0.28 + driftR) * e;
      T.spine.x += (-moveFwd * 0.12 + Math.cos(ep * 0.8) * 0.05) * e;
      T.spine.z += (-moveRight * 0.10) * e;

      // Soft asynchronous floating leg drift
      T.thighL.x += (0.12 + Math.sin(ep * 0.9) * 0.16 - moveFwd * 0.22) * e;
      T.shinL.x += (-0.34 + Math.cos(ep * 0.9) * 0.12) * e;
      T.thighL.z += -0.14 * e;
      T.thighR.x += (-0.06 + Math.sin(ep * 0.9 + 2.3) * 0.16 - moveFwd * 0.22) * e;
      T.shinR.x += (-0.28 + Math.cos(ep * 0.9 + 2.3) * 0.12) * e;
      T.thighR.z += 0.14 * e;
      T.bootL.x += -0.30 * e;
      T.bootR.x += -0.26 * e;

      // Relaxed left balance drift
      T.upperArmL.z += (-0.22 + Math.sin(ep * 0.7) * 0.06) * e;
    }

    // -----------------------------------------------------------------------
    // LAYER 7: PATHFINDER GRAPPLE — HEROIC 10°-18° TORSO LEAN
    // (World-space LEFT-ARM IK executes cleanly after axial bone world matrices update!)
    // -----------------------------------------------------------------------
    if (this._grappleBlend > 0.005) {
      const g = this._grappleBlend;
      const leanRad = lerp(10, 18, clamp(grappleTension, 0, 1)) * DEG2RAD;
      T.spine.x += -leanRad * 0.62 * g;
      T.chest.x += -leanRad * 0.38 * g;
      T.shoulderL.x += 0.28 * g;
      T.shoulderL.y += -0.18 * g;
      // Legs trail heroically behind during grapple drag!
      T.thighL.x += -0.38 * g;
      T.shinL.x += -0.32 * g;
      T.thighR.x += -0.18 * g;
      T.shinR.x += -0.58 * g;
    }

    // -----------------------------------------------------------------------
    // LAYER 8: RIGHT-ARM AIM LOCK (HIP / ADS + RECOIL + WEAPON SWAP)
    // Counter-compensates torso pitch so RIGHT gun hand stays 100% locked onto camera aim!
    // -----------------------------------------------------------------------
    const totalTorsoPitchX = T.hips.x + T.spine.x + T.chest.x;
    const totalTorsoYawY = T.hips.y + T.spine.y + T.chest.y;

    // Upper torso gently tracks aimYawOffset & aimPitch fraction (natural silhouette)
    T.spine.y += aimYawOffset * 0.35 * idleWeight;
    T.chest.y += aimYawOffset * 0.45 * idleWeight;
    T.head.y += aimYawOffset * 0.20 * idleWeight;

    // Head looks directly at aim pitch (minus torso lean!)
    T.head.x += (aimPitch - (T.hips.x + T.spine.x + T.chest.x)) * idleWeight;

    // Base weapon-ready shoulder/arm pose (forward along -Z = +PI/2 on upperArmR!)
    const ads = this._adsBlend;
    const swapDip = this._computeSwapCurve(swapProg);
    const recoilPitch = this._climbPos * 0.22;
    const recoilBackZ = this._recoilPos * 0.085;

    // Right arm cancels out torso lean and adds exact camera aimPitch!
    // Supports BOTH straight-hanging rest arms (base raise +1.36 rad) and pre-bent tactical arms (0.0 rad)!
    const baseRaiseR = rig.isPreBentWeaponArm ? 0.0 : 1.36;
    const baseForearmR = rig.isPreBentWeaponArm ? 0.0 : lerp(0.18, 0.08, ads);
    const rightAimCompensation = aimPitch - totalTorsoPitchX;
    T.upperArmR.x += (baseRaiseR + rightAimCompensation + recoilPitch + lerp(0, 0.10, ads) - swapDip * 0.85) * idleWeight;
    T.upperArmR.y += (-totalTorsoYawY * 0.4 + lerp(0.04, 0.18, ads) - swapDip * 0.22) * idleWeight;
    T.upperArmR.z += lerp(-0.06, -0.02, ads) * idleWeight;

    T.forearmR.x += (baseForearmR + recoilPitch * 0.45 + swapDip * 0.35) * idleWeight;
    T.forearmR.y += lerp(0.04, 0.12, ads) * idleWeight;

    T.handR.x += (-0.04 + recoilPitch * 0.35 - swapDip * 0.25) * idleWeight;
    T.shoulderR.x += recoilPitch * 0.18 * idleWeight;

    // Subtle chest/shoulder kickback on heavy recoil
    T.chest.x += (this._recoilPos * 0.09) * idleWeight;

    // Weapon slide-back offset (local +Z moves toward shoulder in -Z forward)
    this._handROffsetTarget.z += (recoilBackZ + ads * 0.035) * (rig.forwardSign === 1 ? -1 : 1) * idleWeight;
    this._handROffsetTarget.y += (ads * 0.068 - swapDip * 0.08) * idleWeight;
    this._handROffsetTarget.x += (-ads * 0.085) * idleWeight;
    // Crisp ADS shoulder tuck & subtle cheek-weld head tilt
    T.shoulderR.x += -0.12 * ads * idleWeight;
    T.shoulderR.z += -0.09 * ads * idleWeight;
    T.head.z += 0.10 * ads * idleWeight;

    // Optional two-handed support pose on LEFT arm (ONLY when free of grapple/slate/reload/limpet!)
    const leftHandFree =
      (1 - this._grappleBlend) *
      (1 - this._slateBlend) *
      (1 - this._reloadBlend) *
      (limpetProg > 0.001 && limpetProg < 0.999 ? 0 : 1) *
      idleWeight;

    if (isTwoHanded && leftHandFree > 0.02) {
      const supportW = leftHandFree * lerp(0.55, 0.95, Math.max(ads, 1 - this._moveBlend * 0.6));
      const baseSupportL = rig.isPreBentWeaponArm ? 0.08 : 1.18;
      T.upperArmL.x = lerp(T.upperArmL.x, baseSupportL + rightAimCompensation * 0.85, supportW);
      T.upperArmL.y = lerp(T.upperArmL.y, -0.46 - totalTorsoYawY * 0.25, supportW);
      T.upperArmL.z = lerp(T.upperArmL.z, 0.18, supportW);
      T.forearmL.x = lerp(T.forearmL.x, rig.isPreBentWeaponArm ? 0.0 : 0.32, supportW);
      T.forearmL.y = lerp(T.forearmL.y, -0.25, supportW);
      T.handL.y = lerp(T.handL.y, 0.10, supportW);
    }

    // -----------------------------------------------------------------------
    // LAYER 9: RELOAD CHOREOGRAPHY (Drop Mag -> Seat Mag -> Rack Bolt)
    // -----------------------------------------------------------------------
    if (this._reloadBlend > 0.005) {
      const rw = this._reloadBlend;
      const p = this._reloadAutoPhase;

      // Weapon cants inward slightly and dips for tactical reload
      const cant = Math.sin(clamp(p / 0.85, 0, 1) * Math.PI);
      T.upperArmR.x += -0.32 * cant * rw;
      T.forearmR.y += 0.38 * cant * rw;
      T.handR.z += -0.45 * cant * rw;

      if (this._grappleBlend < 0.25) {
        if (p < 0.30) {
          const u = p / 0.30;
          T.upperArmL.x = lerp(T.upperArmL.x, 0.65, u * rw);
          T.upperArmL.y = lerp(T.upperArmL.y, -0.42, u * rw);
          T.forearmL.x = lerp(T.forearmL.x, 0.85, u * rw);
        } else if (p < 0.65) {
          const u = Math.sin(((p - 0.30) / 0.35) * Math.PI);
          T.upperArmL.x = lerp(T.upperArmL.x, 1.08 + u * 0.22, rw);
          T.upperArmL.y = lerp(T.upperArmL.y, -0.58, rw);
          T.forearmL.x = lerp(T.forearmL.x, 0.55 + u * 0.28, rw);
        } else {
          const u = Math.sin(((p - 0.65) / 0.35) * Math.PI);
          T.upperArmL.x = lerp(T.upperArmL.x, 1.24 - u * 0.14, rw);
          T.upperArmL.y = lerp(T.upperArmL.y, -0.46, rw);
          T.forearmL.x = lerp(T.forearmL.x, 0.42 + u * 0.35, rw);
        }
      }
    }

    // -----------------------------------------------------------------------
    // LAYER 10: M-4 "LIMPET" THROW / PLANT (LEFT ARM IMPULSE — Right gun keeps aiming!)
    // -----------------------------------------------------------------------
    if (limpetProg > 0.001 && limpetProg < 0.999 && this._grappleBlend < 0.25 && !isDead) {
      let tossAngle = 0;
      let torsoTwist = 0;
      if (limpetProg < 0.28) {
        const u = limpetProg / 0.28;
        tossAngle = lerp(0.4, -0.95, u);
        torsoTwist = u * 0.28;
      } else if (limpetProg < 0.60) {
        const u = (limpetProg - 0.28) / 0.32;
        const whip = 1 - Math.pow(1 - u, 3);
        tossAngle = lerp(-0.95, 1.85, whip);
        torsoTwist = lerp(0.28, -0.24, whip);
      } else {
        const u = (limpetProg - 0.60) / 0.40;
        tossAngle = lerp(1.85, 0.25, u);
        torsoTwist = lerp(-0.24, 0, u);
      }
      T.upperArmL.x = tossAngle;
      T.upperArmL.y = -0.18;
      T.upperArmL.z = -0.20;
      T.forearmL.x = lerp(0.65, 0.18, clamp((limpetProg - 0.25) * 2.5, 0, 1));
      T.spine.y += torsoTwist;
      T.chest.y += torsoTwist * 0.65;
    }

    // -----------------------------------------------------------------------
    // LAYER 11: KESTREL-9 TACTICAL SLATE RAISE / INSPECT POSE
    // -----------------------------------------------------------------------
    if (this._slateBlend > 0.005) {
      const sw = this._slateBlend;
      // Raise left wrist slate smoothly in front of chest/visor!
      T.upperArmL.x = lerp(T.upperArmL.x, 0.98, sw);
      T.upperArmL.y = lerp(T.upperArmL.y, -0.52, sw);
      T.upperArmL.z = lerp(T.upperArmL.z, 0.14, sw);
      T.forearmL.x = lerp(T.forearmL.x, 0.92, sw);
      T.forearmL.y = lerp(T.forearmL.y, 0.62, sw);
      T.handL.x = lerp(T.handL.x, -0.18, sw);
      T.handL.y = lerp(T.handL.y, 0.22, sw);

      // Head angles subtly down-left toward the glowing slate
      T.head.x = lerp(T.head.x, -0.34, sw);
      T.head.y = lerp(T.head.y, 0.20, sw);

      // Relax right gun arm to tactical low-ready while checking KESTREL-9
      T.upperArmR.x = lerp(T.upperArmR.x, 0.72, sw * 0.85);
      T.forearmR.x = lerp(T.forearmR.x, 0.56, sw * 0.85);
    }

    // -----------------------------------------------------------------------
    // LAYER 12: HIT FLINCH IMPULSE
    // -----------------------------------------------------------------------
    if (Math.abs(this._flinchPos) > 0.002) {
      const fl = this._flinchPos;
      T.spine.x += fl * 0.26;
      T.chest.x += fl * 0.20;
      T.spine.y += fl * 0.22 * this._flinchDirX;
      T.head.x += fl * 0.24;
      T.shoulderL.z += -fl * 0.14;
      T.shoulderR.z += fl * 0.14;
    }

    // -----------------------------------------------------------------------
    // LAYER 13: DEATH RAGDOLL-SPIN / COLLAPSE DRIFT
    // -----------------------------------------------------------------------
    if (this._deathBlend > 0.005) {
      const d = this._deathBlend;
      this._deathTimer = s.deathTime > 0 ? s.deathTime : (this._deathTimer + dt);
      const dtDeath = this._deathTimer;

      if (isEVA) {
        // Slow dramatic zero-G tumble spin
        this._deathSpinAngle += dt * (1.75 * Math.exp(-dtDeath * 0.35) + 0.35);
        T.hips.x = lerp(T.hips.x, this._deathSpinAngle * 0.7, d);
        T.hips.y = lerp(T.hips.y, this._deathSpinAngle * 0.45, d);
        T.hips.z = lerp(T.hips.z, Math.sin(dtDeath * 1.4) * 0.65, d);
        T.upperArmL.x = lerp(T.upperArmL.x, 0.45 + Math.sin(dtDeath * 2.1) * 0.35, d);
        T.upperArmL.z = lerp(T.upperArmL.z, -1.15, d);
        T.upperArmR.x = lerp(T.upperArmR.x, 0.62, d);
        T.upperArmR.z = lerp(T.upperArmR.z, 0.95, d);
        T.thighL.x = lerp(T.thighL.x, 0.35, d);
        T.shinL.x = lerp(T.shinL.x, -0.65, d);
        T.thighR.x = lerp(T.thighR.x, -0.25, d);
        T.shinR.x = lerp(T.shinR.x, -0.42, d);
      } else {
        // Grounded crumple-backward impact fall
        const fallEase = 1 - Math.exp(-dtDeath * 5.2);
        this._hipOffsetTarget.y = lerp(this._hipOffsetTarget.y, -0.78 * fallEase, d);
        T.hips.x = lerp(T.hips.x, 1.42 * fallEase, d);
        T.hips.z = lerp(T.hips.z, 0.28 * fallEase, d);
        T.spine.x = lerp(T.spine.x, 0.22 * fallEase, d);
        T.head.x = lerp(T.head.x, 0.35 * fallEase, d);
        T.upperArmL.x = lerp(T.upperArmL.x, -0.25 * fallEase, d);
        T.upperArmL.z = lerp(T.upperArmL.z, -1.18 * fallEase, d);
        T.upperArmR.x = lerp(T.upperArmR.x, -0.15 * fallEase, d);
        T.upperArmR.z = lerp(T.upperArmR.z, 0.92 * fallEase, d);
        T.thighL.x = lerp(T.thighL.x, 0.22 * fallEase, d);
        T.shinL.x = lerp(T.shinL.x, -0.35 * fallEase, d);
        T.thighR.x = lerp(T.thighR.x, 0.10 * fallEase, d);
        T.shinR.x = lerp(T.shinR.x, -0.22 * fallEase, d);
      }
    } else {
      this._deathTimer = 0;
      this._deathSpinAngle = 0;
    }

    // -----------------------------------------------------------------------
    // APPLY SMOOTHED EULER OFFSETS ON TOP OF CACHED REST QUATERNIONS (ZERO GC)
    // -----------------------------------------------------------------------
    const pitchSign = rig.forwardSign === 1 ? -1 : 1;
    const smoothRate = isDead ? 9 : 18;
    const smoothA = dampAlpha(smoothRate, dt);
    const armRateA = dampAlpha(26, dt); // Snappy weapon aim response!

    for (let i = 0; i < ANIM_BONES.length; i++) {
      const name = ANIM_BONES[i];
      const bone = rig.bones[name];
      if (!bone) continue;
      const cur = this._current[name];
      const tgt = this._target[name];
      const a = (name === 'upperArmR' || name === 'forearmR' || name === 'handR') ? armRateA : smoothA;

      cur.x = lerp(cur.x, tgt.x, a);
      cur.y = lerp(cur.y, tgt.y, a);
      cur.z = lerp(cur.z, tgt.z, a);

      this._eTmp.set(cur.x * pitchSign, cur.y, cur.z, 'YXZ');
      this._qDelta.setFromEuler(this._eTmp);
      bone.quaternion.copy(rig.restQuat[name]).multiply(this._qDelta);
    }

    // Apply smoothed hip & right-hand position offsets relative to cached restPos
    this._hipOffset.x = lerp(this._hipOffset.x, this._hipOffsetTarget.x, smoothA);
    this._hipOffset.y = lerp(this._hipOffset.y, this._hipOffsetTarget.y, smoothA);
    this._hipOffset.z = lerp(this._hipOffset.z, this._hipOffsetTarget.z, smoothA);
    if (rig.hips && rig.restPos.hips) {
      rig.hips.position.set(
        rig.restPos.hips.x + this._hipOffset.x,
        rig.restPos.hips.y + this._hipOffset.y,
        rig.restPos.hips.z + this._hipOffset.z
      );
    }

    this._handROffset.x = lerp(this._handROffset.x, this._handROffsetTarget.x, armRateA);
    this._handROffset.y = lerp(this._handROffset.y, this._handROffsetTarget.y, armRateA);
    this._handROffset.z = lerp(this._handROffset.z, this._handROffsetTarget.z, armRateA);
    if (rig.handR && rig.restPos.handR) {
      rig.handR.position.set(
        rig.restPos.handR.x + this._handROffset.x,
        rig.restPos.handR.y + this._handROffset.y,
        rig.restPos.handR.z + this._handROffset.z
      );
    }

    // -----------------------------------------------------------------------
    // LAYER 14: PATHFINDER WORLD-SPACE LEFT-ARM GRAPPLE DRAG IK
    // Runs AFTER torso/shoulder transforms are written so anchor lock is EXACT!
    // STRICTLY touches upperArmL & forearmL — RIGHT arm stays 100% locked on aim!
    // -----------------------------------------------------------------------
    if (this._grappleBlend > 0.005 && s.grappleAnchorWorld) {
      this._applyLeftArmGrappleIK(s.grappleAnchorWorld, this._grappleBlend, grappleTension, pitchSign);
    }

    // -----------------------------------------------------------------------
    // LAYER 15: JETPACK NOZZLE FLAME SCALING
    // -----------------------------------------------------------------------
    this._updateJetpackFlames(dt, isJetpacking && !isDead, thrustH, thrustV, s.jetpackFuelPct);
  }

  // -------------------------------------------------------------------------
  // INTERNAL HELPERS (ZERO GC)
  // -------------------------------------------------------------------------
  _stepSprings(dt, isFiring) {
    // Recoil kickback spring
    const kR = 190;
    const dR = 18;
    this._recoilVel += (-kR * this._recoilPos - dR * this._recoilVel) * dt;
    this._recoilPos = clamp(this._recoilPos + this._recoilVel * dt, -0.25, 1.35);

    // Muzzle climb spring
    const kC = 140;
    const dC = 14;
    this._climbVel += (-kC * this._climbPos - dC * this._climbVel) * dt;
    this._climbPos = clamp(this._climbPos + this._climbVel * dt, -0.2, 1.45);

    // Micro-kick vibration while holding trigger on auto weapons
    if (isFiring && this._recoilPos < 0.08) {
      this._recoilVel += 1.4;
      this._climbVel += 0.65;
    }

    // Hit flinch spring
    const kF = 160;
    const dF = 14;
    this._flinchVel += (-kF * this._flinchPos - dF * this._flinchVel) * dt;
    this._flinchPos = clamp(this._flinchPos + this._flinchVel * dt, -0.45, 1.25);

    // Landing squash-and-stretch spring (crisp dip, soft heroic rebound!)
    const kL = 135;
    const dL = 15;
    this._landVel += (-kL * this._landPos - dL * this._landVel) * dt;
    this._landPos = clamp(this._landPos + this._landVel * dt, -0.18, 1.15);
  }

  _computeSwapCurve(prog) {
    if (prog <= 0 || prog >= 1) return 0;
    // Fast dip down (0..0.42), crisp rise with slight heroic snap (0.42..1.0)
    if (prog < 0.42) {
      const u = prog / 0.42;
      return u * u;
    }
    const u = (prog - 0.42) / 0.58;
    return Math.max(0, 1 - u * u * (3 - 2 * u));
  }

  _applyLeftArmGrappleIK(anchor, blend, tension, pitchSign) {
    const rig = this.rig;
    const upperArmL = rig.upperArmL;
    const forearmL = rig.forearmL;
    if (!upperArmL || !upperArmL.parent) return;

    // Extract anchor coords without allocating (accepts Vector3, {x,y,z}, or [x,y,z])
    if (Array.isArray(anchor)) {
      this._vAnchorWorld.set(anchor[0], anchor[1], anchor[2]);
    } else {
      this._vAnchorWorld.set(anchor.x, anchor.y, anchor.z);
    }

    // Ensure torso/shoulderL world matrices reflect this frame's heroic 10°-18° lean
    rig.root.updateMatrixWorld(true);

    upperArmL.getWorldPosition(this._vOriginWorld);
    this._vDirWorld.subVectors(this._vAnchorWorld, this._vOriginWorld);
    const distSq = this._vDirWorld.lengthSq();
    if (distSq < 0.0001) return;
    this._vDirWorld.divideScalar(Math.sqrt(distSq));

    // Convert desired world-space reach direction into upperArmL's parent local space
    upperArmL.parent.getWorldQuaternion(this._qTmp1);
    this._qParentInv.copy(this._qTmp1).invert();
    this._vDirLocal.copy(this._vDirWorld).applyQuaternion(this._qParentInv).normalize();

    // Compute bone rest axis in parent local space (exact vector from rig-humanoid.js,
    // supporting straight-hanging arms AND pre-bent tactical arms like models-characters.js!)
    if (rig.leftArmRestAxisLocal) {
      this._vBoneRestDir.copy(rig.leftArmRestAxisLocal);
    } else {
      this._vBoneRestDir.copy(this._vDown).applyQuaternion(rig.restQuat.upperArmL).normalize();
    }
    this._qDelta.setFromUnitVectors(this._vBoneRestDir, this._vDirLocal);
    this._qTargetLocal.copy(this._qDelta).multiply(rig.restQuat.upperArmL);

    // Smoothly blend LEFT upper arm onto world-space grapple target
    upperArmL.quaternion.slerp(this._qTargetLocal, blend);

    // Lock forearmL nearly straight toward anchor with slight winch-tension bend & micro-vibration
    if (forearmL) {
      const bendRad = (lerp(18, 6, clamp(tension, 0, 1)) * DEG2RAD + Math.sin(this._winchPhase) * 0.015) * pitchSign;
      this._eTmp.set(bendRad, 0, 0, 'YXZ');
      this._qForearmBend.setFromEuler(this._eTmp);
      this._qTmp2.copy(rig.restQuat.forearmL).multiply(this._qForearmBend);
      forearmL.quaternion.slerp(this._qTmp2, blend);
    }
  }

  _updateJetpackFlames(dt, active, thrustH, thrustV, fuelPct) {
    const rig = this.rig;
    const fL = rig.jetpackFlameL;
    const fR = rig.jetpackFlameR;
    if (!fL && !fR) return;

    const fuelOk = fuelPct === undefined ? 1 : clamp(fuelPct * 4, 0, 1);
    const liftBoost = (this._jetLiftTimer / 0.28) * 0.75;
    const thrustPower = clamp(0.45 + thrustH * 0.55 + Math.max(0, thrustV) * 0.50 + liftBoost, 0.25, 2.0);
    const targetScale = active ? thrustPower * fuelOk : 0;
    this._flameScale = lerp(this._flameScale, targetScale, dampAlpha(active ? 22 : 16, dt));

    const flicker = 0.88 + Math.sin(this.time * 52.0) * 0.12;
    const sY = this._flameScale * flicker;
    const sXZ = clamp(0.55 + this._flameScale * 0.45, 0.0, 1.35);
    const visible = this._flameScale > 0.03;

    if (fL) {
      fL.visible = visible;
      if (visible) {
        const rs = rig.restScale.nozzleFlameL || rig.restScale.jetpackFlameL;
        if (rs) fL.scale.set(rs.x * sXZ, rs.y * sY, rs.z * sXZ);
        else fL.scale.set(sXZ, sY, sXZ);
      }
    }
    if (fR) {
      fR.visible = visible;
      if (visible) {
        const rs = rig.restScale.nozzleFlameR || rig.restScale.jetpackFlameR;
        if (rs) fR.scale.set(rs.x * sXZ, rs.y * sY, rs.z * sXZ);
        else fR.scale.set(sXZ, sY, sXZ);
      }
    }
  }
}

const _EMPTY_STATE = Object.freeze({});
