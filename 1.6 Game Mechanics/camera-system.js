/**
 * Space Attack 3JS — Dual Camera System (On-Foot 3P/1P + Ship 3P/1P + ADS Zoom + Feel)
 * Module: 1.6 Game Mechanics / camera-system.js
 *
 * Pass 2B Feel & Integration Upgrades:
 *  - Hold RMB (Mouse2) = ADS Zoom: tighter FOV, lower look sensitivity (0.56x), tighter right-shoulder framing
 *  - Damped walk/sprint head-bob, landing dip spring, lateral strafe roll tilt (±1.8°), crouch/slide height dip
 *  - Smooth dynamic FOV punch for sprint / jetpack / crouch-slide / grapple sling / ship boost
 *  - Solid anti-clip camera pull-in via CollisionWorld.raycast() (never clips behind hangar walls or Dreadnought hulls!)
 *  - Preserves & extends: addRecoil(), getAimPoint(), toggleView()/toggleMode(), swapShoulder(), setShipMode()
 */

import * as THREE from '../vendor/three.module.js';
import { CAMERA, THREE_CONFIG, WORLD } from '../1.1 Universal Contracts/constants.js';

const DEG2RAD = Math.PI / 180;
const _vFwd = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vUp = new THREE.Vector3();
const _vDesired = new THREE.Vector3();
const _vPivot = new THREE.Vector3();
const _vTarget = new THREE.Vector3();
const _vWorldUp = new THREE.Vector3(0, 1, 0);
const _vDelta = new THREE.Vector3();
const _vRayDir = new THREE.Vector3();
const _vCamPos = new THREE.Vector3();
const _vCamFwd = new THREE.Vector3();
const _vCamRight = new THREE.Vector3();
const _vCamUp = new THREE.Vector3();

// Cosmetic/translucent meshes that must NEVER swallow crosshair aim or bullet rays
const COSMETIC_RAY_IGNORE_RE = /shieldBubble|enemyShieldDome|exhaustCone|exhaustCore|machRing|machDiamond|jetpackFlame|thrusterFlame/i;

function isRayObjectVisible(obj) {
  let curr = obj;
  while (curr) {
    if (curr.visible === false) return false;
    curr = curr.parent;
  }
  return true;
}

function isCosmeticRayIgnore(obj) {
  let curr = obj;
  while (curr) {
    if (curr.name && COSMETIC_RAY_IGNORE_RE.test(curr.name)) return true;
    curr = curr.parent;
  }
  return false;
}

function pickFirstValidRayHit(hits, minDist = 0.25) {
  if (!hits || hits.length === 0) return null;
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (!h || h.distance <= minDist) continue;
    if (!isRayObjectVisible(h.object)) continue;
    if (isCosmeticRayIgnore(h.object)) continue;
    return h;
  }
  return null;
}

// Per-weapon optical zoom profile (base FOV is 68°).
const SNIPER_SCOPE_IDS = new Set(['nova_dmr', 'lancer_railgun']);
const WEAPON_ADS_PROFILES = Object.freeze({
  lancer_railgun:   { targetFov: 24, sensMult: 0.30, zoomLabel: '6.0×', swayDeg: 0.10, isSniper: true },
  nova_dmr:         { targetFov: 28, sensMult: 0.34, zoomLabel: '4.5×', swayDeg: 0.13, isSniper: true },
  arc_v_carbine:    { targetFov: 50, sensMult: 0.56, zoomLabel: '1.5×', swayDeg: 0.02, isSniper: false },
  flare_burst:      { targetFov: 49, sensMult: 0.55, zoomLabel: '1.6×', swayDeg: 0.02, isSniper: false },
  vortex_lmg:       { targetFov: 51, sensMult: 0.58, zoomLabel: '1.4×', swayDeg: 0.02, isSniper: false },
  helix_smg:        { targetFov: 54, sensMult: 0.62, zoomLabel: '1.2×', swayDeg: 0.01, isSniper: false },
  breach_8_shotgun: { targetFov: 55, sensMult: 0.64, zoomLabel: '1.2×', swayDeg: 0.01, isSniper: false },
  sentinel_9:       { targetFov: 53, sensMult: 0.60, zoomLabel: '1.3×', swayDeg: 0.01, isSniper: false },
  ion_cutter:       { targetFov: 52, sensMult: 0.58, zoomLabel: '1.3×', swayDeg: 0.01, isSniper: false },
});

const DEFAULT_ADS_PROFILE = Object.freeze({
  targetFov: 52, sensMult: 0.56, zoomLabel: '1.3×', swayDeg: 0.01, isSniper: false,
});

const VIEWMODEL_OFFSETS = Object.freeze({
  sentinel_9:       [0.24, -0.20, -0.42, 0.92],
  arc_v_carbine:    [0.26, -0.22, -0.46, 0.90],
  breach_8_shotgun: [0.26, -0.23, -0.45, 0.92],
  helix_smg:        [0.24, -0.21, -0.42, 0.92],
  nova_dmr:         [0.26, -0.22, -0.48, 0.88],
  lancer_railgun:   [0.27, -0.23, -0.50, 0.86],
  vortex_lmg:       [0.28, -0.25, -0.48, 0.88],
  flare_burst:      [0.26, -0.22, -0.46, 0.90],
  ion_cutter:       [0.26, -0.22, -0.44, 0.90],
});

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function dampAlpha(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

export class CameraSystem {
  /**
   * @param {THREE.PerspectiveCamera} camera
   * @param {object} [opts]
   */
  constructor(camera, opts = {}) {
    this.camera = camera;
    this.camera.rotation.order = 'YXZ';
    this.collisionWorld = opts.collisionWorld || null;
    this.audioSynth = opts.audioSynth || null;

    // Core modes
    this.mode = 'tps';       // 'tps' | 'fps'
    this.shoulder = 'right'; // 'right' | 'left'
    this._shoulderBlend = 1.0; // +1 right, -1 left
    this.inShipMode = false;

    // ADS (RMB hold) & Sniper Scope state
    this.isAds = false;
    this._prevAdsAudio = false;
    this._adsBlend = 0;
    this.activeWeaponId = 'arc_v_carbine';
    this._scopeBreathTime = 0;
    this._swayYawDeg = 0;
    this._swayPitchDeg = 0;
    this._rangeMeters = -1;
    this._rangeLabel = '';

    // 1P camera-space weapon viewmodel mount
    this._viewmodelGroup = new THREE.Group();
    this._viewmodelGroup.name = 'fpsViewmodelMount';
    this._viewmodelGroup.visible = false;
    this.camera.add(this._viewmodelGroup);
    this._activeVmMesh = null;
    this._activeVmId = null;
    this._vmKickZ = 0;
    this._vmKickPitch = 0;
    this._vmLastRecoilCounter = 0;
    this._vmSwayX = 0;
    this._vmSwayY = 0;
    this._vmReloadTilt = 0;
    this._vmModels = new Map();

    // Reusable scope snapshot (zero-GC)
    this._scopeState = {
      isAds: false,
      adsBlend: 0,
      isSniperWeapon: false,
      scopeOverlayActive: false,
      opticOverlayActive: false,
      zoomLabel: '1.5×',
      rangeMeters: -1,
      rangeLabel: '',
      swayX: 0,
      swayY: 0,
      weaponId: 'arc_v_carbine',
    };

    // Player aim Euler (decoupled from recoil!)
    this.yaw = WORLD.playerSpawnYaw;
    this.pitch = 0;

    // Spring-damped recoil offset (degrees)
    this._recPitch = 0;
    this._recYaw = 0;
    this._recPitchTarget = 0;
    this._recYawTarget = 0;
    this._recRecoverRate = 10.0;
    this._recSnapRate = 28.0;

    // Camera position smoothing
    this._currentPos = new THREE.Vector3(0, 2.2, -18);
    this._initialized = false;

    // Feel springs & bob state (zero-GC!)
    this._bobPhase = 0;
    this._bobAmp = 0;
    this._rollRad = 0;
    this._heightDip = 0;
    this._landDip = 0;
    this._landDipVel = 0;

    // Dynamic FOV
    this._currentFov = THREE_CONFIG.fov;
    this._fovBonusTarget = 0;

    // Micro screen shake
    this._shakeStrength = 0;
    this._shakeTime = 0;

    // Raycaster for 3P muzzle convergence
    this._raycaster = new THREE.Raycaster();
    this._aimNdc = new THREE.Vector2(0, 0);
  }

  /**
   * Attaches the unified CollisionWorld for solid 3P anti-clip raycasting.
   */
  setCollisionWorld(cw) {
    this.collisionWorld = cw || null;
  }

  /**
   * Attaches AudioSynth so RMB scope toggle clicks play crisply on enter/exit.
   */
  setAudioSynth(audioSynth) {
    this.audioSynth = audioSynth || null;
  }

  /**
   * Syncs active weapon ID so ADS zoom, sensitivity & optical scope match the weapon!
   */
  setWeaponId(weaponId) {
    if (weaponId && weaponId !== this.activeWeaponId) {
      this.activeWeaponId = weaponId;
    }
  }

  /**
   * Registers or swaps the 1P camera-space weapon viewmodel mesh.
   */
  setViewmodelMesh(weaponId, mesh) {
    if (!mesh) return;
    if (this._activeVmId === weaponId && this._activeVmMesh === mesh) return;
    if (this._activeVmMesh && this._activeVmMesh.parent === this._viewmodelGroup) {
      this._viewmodelGroup.remove(this._activeVmMesh);
    }
    this._activeVmId = weaponId;
    this._activeVmMesh = mesh;
    this._viewmodelGroup.add(mesh);
  }

  isSniperWeapon() {
    return SNIPER_SCOPE_IDS.has(this.activeWeaponId);
  }

  getScopeState() {
    const prof = WEAPON_ADS_PROFILES[this.activeWeaponId] || DEFAULT_ADS_PROFILE;
    const isSniper = prof.isSniper;
    const scopeOverlayActive = !this.inShipMode && isSniper && this._adsBlend > 0.42;
    const opticOverlayActive = !this.inShipMode && !isSniper && this._adsBlend > 0.42;
    const s = this._scopeState;
    s.isAds = this.isAds && !this.inShipMode;
    s.adsBlend = this._adsBlend;
    s.isSniperWeapon = isSniper;
    s.scopeOverlayActive = scopeOverlayActive;
    s.opticOverlayActive = opticOverlayActive;
    s.zoomLabel = prof.zoomLabel;
    s.rangeMeters = this._rangeMeters;
    s.rangeLabel = this._rangeLabel;
    s.swayX = this._swayYawDeg;
    s.swayY = this._swayPitchDeg;
    s.weaponId = this.activeWeaponId;
    return s;
  }

  reset(yaw = WORLD.playerSpawnYaw, pitch = 0) {
    this.yaw = yaw;
    this.pitch = pitch;
    this.isAds = false;
    this._prevAdsAudio = false;
    this._adsBlend = 0;
    this._scopeBreathTime = 0;
    this._swayYawDeg = 0;
    this._swayPitchDeg = 0;
    this._rangeMeters = -1;
    this._rangeLabel = '';
    this._vmKickZ = 0;
    this._vmKickPitch = 0;
    this._vmSwayX = 0;
    this._vmSwayY = 0;
    this._vmReloadTilt = 0;
    this._recPitch = 0;
    this._recYaw = 0;
    this._recPitchTarget = 0;
    this._recYawTarget = 0;
    this._shakeStrength = 0;
    this._fovBonusTarget = 0;
    this._bobPhase = 0;
    this._bobAmp = 0;
    this._rollRad = 0;
    this._heightDip = 0;
    this._landDip = 0;
    this._landDipVel = 0;
    this._initialized = false;
  }

  /**
   * Sets Aim Down Sights (hold RMB) state cleanly & plays optical toggle SFX on transitions.
   */
  setAds(active) {
    const next = Boolean(active) && !this.inShipMode;
    if (next !== this._prevAdsAudio) {
      this._prevAdsAudio = next;
      if (this.audioSynth && typeof this.audioSynth.playScopeToggle === 'function') {
        this.audioSynth.playScopeToggle(next);
      }
    }
    this.isAds = next;
    return this.isAds;
  }

  /**
   * Returns smooth look sensitivity multiplier:
   *  - Sniper/DMR (`nova_dmr` / `lancer_railgun`): drops to ~0.30–0.34x while scoped!
   *  - Other 7 weapons: drops to ~0.56–0.64x while holding ADS!
   */
  getLookSensitivityMultiplier() {
    const prof = WEAPON_ADS_PROFILES[this.activeWeaponId] || DEFAULT_ADS_PROFILE;
    return 1.0 - this._adsBlend * (1.0 - prof.sensMult);
  }

  /**
   * Sets ship camera mode flag cleanly (also inferred from ctx.inShip in update).
   */
  setShipMode(enabled) {
    this.inShipMode = Boolean(enabled);
    if (this.inShipMode) {
      this.isAds = false;
      this._prevAdsAudio = false;
    }
  }

  /**
   * Triggers a crisp damped touchdown landing dip on the camera.
   */
  addLandingDip(impact01 = 0.65) {
    const k = clamp(impact01, 0.1, 1.0);
    this._landDipVel += 3.4 * k;
  }

  applyLookDelta(dx, dy, sensitivity = CAMERA.defaultMouseSensitivity, invertY = false) {
    const effSens = sensitivity * this.getLookSensitivityMultiplier();
    this.yaw -= dx * effSens;
    const sign = invertY ? 1 : -1;
    this.pitch = clamp(
      this.pitch + dy * effSens * sign,
      CAMERA.pitchMinRad,
      CAMERA.pitchMaxRad
    );
    // Feed crisp mouse lag sway into the 1P weapon viewmodel!
    this._vmSwayX = clamp(this._vmSwayX - dx * 0.00055, -0.045, 0.045);
    this._vmSwayY = clamp(this._vmSwayY + dy * 0.00048, -0.036, 0.036);
  }

  toggleMode() {
    this.mode = this.mode === 'tps' ? 'fps' : 'tps';
    return this.mode;
  }

  toggleView() {
    return this.toggleMode();
  }

  setMode(mode) {
    this.mode = mode === 'fps' ? 'fps' : 'tps';
    return this.mode;
  }

  swapShoulder() {
    this.shoulder = this.shoulder === 'right' ? 'left' : 'right';
    return this.shoulder;
  }

  /**
   * Spring-damped weapon recoil impulse (in degrees), decoupled from raw mouse aim.
   */
  addRecoil(pitchDeg, yawDeg = 0, snappiness = 26, recovery = 9.5) {
    this._recPitchTarget = clamp(this._recPitchTarget + pitchDeg, -6, 16);
    this._recYawTarget = clamp(this._recYawTarget + yawDeg, -8, 8);
    this._recSnapRate = snappiness;
    this._recRecoverRate = recovery;
  }

  addShake(amount = 0.25) {
    this._shakeStrength = Math.min(1.6, Math.max(this._shakeStrength, amount));
  }

  setFovBonus(bonusDeg) {
    this._fovBonusTarget = clamp(bonusDeg, -18, 22);
  }

  /**
   * Effective forward vector INCLUDING active visual recoil & scoped breathing sway.
   */
  getEffectiveForward(out = new THREE.Vector3()) {
    const effYaw = this.yaw + (this._recYaw + this._swayYawDeg) * DEG2RAD;
    const effPitch = clamp(
      this.pitch + (this._recPitch + this._swayPitchDeg) * DEG2RAD,
      CAMERA.pitchMinRad,
      CAMERA.pitchMaxRad
    );
    const cosP = Math.cos(effPitch);
    return out.set(
      -Math.sin(effYaw) * cosP,
      Math.sin(effPitch),
      -Math.cos(effYaw) * cosP
    ).normalize();
  }

  /**
   * Horizontal right vector perpendicular to yaw.
   */
  getRightVector(out = new THREE.Vector3()) {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();
  }

  /**
   * Computes exact world-space point beneath screen center crosshair for muzzle convergence.
   * Always refreshes camera.matrixWorld first and skips hidden/cosmetic bubble meshes.
   */
  getAimPoint(rayTargets = [], maxDist = 620, out = new THREE.Vector3()) {
    const cam = this.camera;
    cam.updateMatrixWorld(true);
    this._raycaster.setFromCamera(this._aimNdc, cam);
    this._raycaster.near = 0.25;
    this._raycaster.far = maxDist;

    let bestDist = maxDist;
    let found = false;

    if (rayTargets && rayTargets.length > 0) {
      const hits = this._raycaster.intersectObjects(rayTargets, true);
      const valid = pickFirstValidRayHit(hits, 0.9);
      if (valid) {
        bestDist = valid.distance;
        out.copy(valid.point);
        found = true;
      }
    }

    // Also respect solid CollisionWorld walls/armor so aim point never looks through walls!
    if (this.collisionWorld) {
      const cwHit = this.collisionWorld.raycast(
        this._raycaster.ray.origin,
        this._raycaster.ray.direction,
        bestDist,
        { ignoreTags: ['player'], channel: 'bullet', ignoreInside: true }
      );
      if (cwHit.hit && cwHit.isWall !== false && cwHit.distance > 0.9 && cwHit.distance < bestDist) {
        out.copy(cwHit.point);
        found = true;
      }
    }

    if (!found) {
      out.copy(this._raycaster.ray.origin).addScaledVector(this._raycaster.ray.direction, maxDist);
    }
    return out;
  }

  /**
   * Returns the active camera-side muzzle world position:
   *  - Sniper Scope mode: subtle lower-center optic offset from the camera
   *  - 1P EYE mode: real 1P viewmodel `muzzleSocket` (updated matrixWorld!)
   *  - 3P / Ship mode: returns null (caller uses 3P rig weapon muzzleSocket)
   */
  getActiveMuzzleWorldPos(out = new THREE.Vector3()) {
    if (this.inShipMode) return null;
    this.camera.updateMatrixWorld(true);

    const prof = WEAPON_ADS_PROFILES[this.activeWeaponId] || DEFAULT_ADS_PROFILE;
    const scopeOverlayActive = prof.isSniper && this._adsBlend > 0.42;

    if (scopeOverlayActive) {
      this.camera.getWorldPosition(_vCamPos);
      this.camera.getWorldDirection(_vCamFwd).normalize();
      _vCamRight.crossVectors(_vCamFwd, _vWorldUp);
      if (_vCamRight.lengthSq() < 1e-6) _vCamRight.set(1, 0, 0);
      else _vCamRight.normalize();
      _vCamUp.crossVectors(_vCamRight, _vCamFwd).normalize();
      return out.copy(_vCamPos)
        .addScaledVector(_vCamRight, 0.03)
        .addScaledVector(_vCamUp, -0.068)
        .addScaledVector(_vCamFwd, 0.62);
    }

    if (this.mode === 'fps' && this._activeVmMesh && this._viewmodelGroup.visible) {
      const sock = this._activeVmMesh.userData?.muzzleSocket
        || this._activeVmMesh.getObjectByName('muzzleSocket');
      if (sock) {
        sock.getWorldPosition(out);
        return out;
      }
    }

    return null;
  }

  /**
   * Returns the active 1P viewmodel `ejectSocket` world position if in 1P EYE mode.
   */
  getActiveEjectWorldPos(out = new THREE.Vector3()) {
    if (this.inShipMode || this.mode !== 'fps' || !this._activeVmMesh || !this._viewmodelGroup.visible) {
      return null;
    }
    this.camera.updateMatrixWorld(true);
    const sock = this._activeVmMesh.userData?.ejectSocket
      || this._activeVmMesh.getObjectByName('ejectSocket');
    if (!sock) return null;
    sock.getWorldPosition(out);
    return out;
  }

  /**
   * Updates recoil springs, ADS blend, head-bob, roll tilt, landing dip, shake, FOV and active camera transform.
   */
  update(dt, ctx = {}) {
    const delta = Math.max(0, Math.min(dt || 0, 0.05));

    // Sync ADS & weapon state if caller passes it in ctx
    if (ctx.weaponId) {
      this.activeWeaponId = ctx.weaponId;
    }
    if (ctx.inShip !== undefined) {
      this.inShipMode = Boolean(ctx.inShip);
    }
    if (ctx.isADS !== undefined) {
      this.setAds(ctx.isADS);
    }

    const adsProfile = WEAPON_ADS_PROFILES[this.activeWeaponId] || DEFAULT_ADS_PROFILE;

    // 1. Decay recoil springs (snappy kick up, smooth return down)
    const snapA = dampAlpha(this._recSnapRate, delta);
    const recA = dampAlpha(this._recRecoverRate, delta);
    this._recPitch += (this._recPitchTarget - this._recPitch) * snapA;
    this._recYaw += (this._recYawTarget - this._recYaw) * snapA;
    this._recPitchTarget += (0 - this._recPitchTarget) * recA;
    this._recYawTarget += (0 - this._recYawTarget) * recA;
    if (Math.abs(this._recPitch) < 0.002 && Math.abs(this._recPitchTarget) < 0.002) {
      this._recPitch = 0;
      this._recPitchTarget = 0;
    }

    // 2. Smooth shoulder swap & ADS zoom blends
    const targetShoulder = this.shoulder === 'right' ? 1 : -1;
    this._shoulderBlend += (targetShoulder - this._shoulderBlend) * dampAlpha(CAMERA.smoothFactorShoulder, delta);
    const adsTarget = (this.isAds && !this.inShipMode) ? 1 : 0;
    this._adsBlend += (adsTarget - this._adsBlend) * dampAlpha(adsProfile.isSniper ? 11.5 : 15.0, delta);

    // 2B. Subtle breathing sway when scoped with Sniper/DMR
    if (adsProfile.isSniper && this._adsBlend > 0.15 && !this.inShipMode) {
      this._scopeBreathTime += delta;
      const swayAmt = adsProfile.swayDeg * this._adsBlend;
      this._swayYawDeg = Math.sin(this._scopeBreathTime * 0.92) * swayAmt * 0.72;
      this._swayPitchDeg = Math.cos(this._scopeBreathTime * 1.48) * swayAmt;
    } else {
      this._swayYawDeg *= Math.exp(-12 * delta);
      this._swayPitchDeg *= Math.exp(-12 * delta);
    }

    // 3. Landing dip damped spring
    const kL = 115;
    const dL = 14;
    this._landDipVel += (-kL * this._landDip - dL * this._landDipVel) * delta;
    this._landDip = clamp(this._landDip + this._landDipVel * delta, -0.14, 0.42);

    // 4. Crouch / slide smooth height dip
    const targetDip = ctx.isSliding ? 0.56 : (ctx.isCrouching ? 0.36 : 0.0);
    this._heightDip += (targetDip - this._heightDip) * dampAlpha(13.0, delta);

    // 5. Lateral strafe roll tilt (±1.8°) — suppressed in ship mode
    const latSpd = ctx.lateralSpeed !== undefined ? ctx.lateralSpeed : 0;
    const maxRollRad = 1.8 * DEG2RAD;
    const targetRoll = (!this.inShipMode && !ctx.isEva)
      ? clamp(-latSpd / 10.5, -1, 1) * maxRollRad * (1 - this._adsBlend * 0.45)
      : 0;
    this._rollRad += (targetRoll - this._rollRad) * dampAlpha(10.5, delta);

    // 6. Subtle walk/sprint head-bob (suppressed in air, EVA, slide, ADS!)
    const hSpeed = ctx.speed !== undefined ? ctx.speed : 0;
    const bobActive = !this.inShipMode && !ctx.isEva && ctx.isGrounded !== false && !ctx.isSliding && hSpeed > 0.6;
    const targetBob = bobActive
      ? clamp(hSpeed / 10.8, 0.15, 1.0) * (this.mode === 'fps' ? 0.052 : 0.032) * (1 - this._adsBlend * 0.72)
      : 0;
    this._bobAmp += (targetBob - this._bobAmp) * dampAlpha(10.0, delta);
    if (bobActive) {
      const freq = hSpeed > 8.0 ? 12.2 : 8.6;
      this._bobPhase += delta * freq;
    }

    // 7. Decay micro screen shake
    this._shakeTime += delta * 42;
    this._shakeStrength = Math.max(0, this._shakeStrength - delta * 2.8);

    // 8. Camera placement
    if (ctx.inShip && ctx.ship) {
      this._updateShipCamera(delta, ctx.ship);
    } else if (ctx.playerPos) {
      this._updateOnFootCamera(delta, ctx.playerPos, Boolean(ctx.isEva), ctx.covers || []);
    }

    // 9. Apply micro screen shake offset
    if (this._shakeStrength > 0.001) {
      const s = this._shakeStrength * 0.22;
      this.camera.position.x += Math.sin(this._shakeTime * 1.13) * s;
      this.camera.position.y += Math.cos(this._shakeTime * 1.47) * s;
    }

    // 10. Smooth dynamic FOV punch + weapon-specific ADS / deep Sniper Scope zoom!
    const baseFov = ctx.inShip ? THREE_CONFIG.fovShipBase : THREE_CONFIG.fov;
    const adsFovCut = this.inShipMode ? 0 : (baseFov - adsProfile.targetFov) * this._adsBlend;
    const targetFov = clamp(
      baseFov + this._fovBonusTarget * (1 - this._adsBlend * 0.85) - adsFovCut,
      20,
      96
    );
    this._currentFov += (targetFov - this._currentFov) * dampAlpha(adsProfile.isSniper ? 11.5 : 13.0, delta);
    if (Math.abs(this.camera.fov - this._currentFov) > 0.04) {
      this.camera.fov = this._currentFov;
      this.camera.updateProjectionMatrix();
    }

    // 11. Live optical rangefinder when scoped with Sniper/DMR (650m covers full Dreadnought battlefield!)
    if (!this.inShipMode && adsProfile.isSniper && this._adsBlend > 0.35) {
      this._updateRangefinder(ctx.targetables || []);
    } else {
      this._rangeMeters = -1;
      this._rangeLabel = '';
    }

    // 12. Update crisp 1P camera-space weapon viewmodel (hidden in 3P, ship, or sniper scope glass!)
    this._updateViewmodel(delta, ctx, adsProfile);
    this.camera.updateMatrixWorld(true);
  }

  _updateRangefinder(targetables) {
    const MAX_RANGE = 650;
    this.camera.updateMatrixWorld(true);
    this._raycaster.setFromCamera(this._aimNdc, this.camera);
    this._raycaster.near = 0.5;
    this._raycaster.far = MAX_RANGE;
    let bestDist = Infinity;
    let label = '';

    if (targetables && targetables.length > 0) {
      const hits = this._raycaster.intersectObjects(targetables, true);
      const valid = pickFirstValidRayHit(hits, 0.5);
      if (valid) {
        bestDist = valid.distance;
        let obj = valid.object;
        while (obj) {
          if (obj.userData && obj.userData.targetType) {
            const t = obj.userData.targetType;
            label = t === 'enemy_core' ? 'CORE'
              : t === 'shield_gen' ? 'SHLD GEN'
                : t === 'turret' ? 'TURRET'
                  : t === 'dart' ? 'DART'
                    : t === 'soldier' ? 'RAIDER'
                      : t === 'limpet' ? 'LIMPET'
                        : '';
            break;
          }
          obj = obj.parent;
        }
      }
    }

    if (this.collisionWorld) {
      const cwHit = this.collisionWorld.raycast(
        this._raycaster.ray.origin,
        this._raycaster.ray.direction,
        Math.min(MAX_RANGE, bestDist),
        { ignoreTags: ['player'], channel: 'bullet', ignoreInside: true }
      );
      if (cwHit.hit && cwHit.isWall !== false && cwHit.distance > 0.5 && cwHit.distance < bestDist) {
        bestDist = cwHit.distance;
        if (cwHit.meta && cwHit.meta.tag === 'asteroid') label = 'ASTEROID';
        else if (cwHit.meta && cwHit.meta.tag === 'enemy_hull') label = 'HULL';
        else label = '';
      }
    }

    if (bestDist < MAX_RANGE) {
      this._rangeMeters = bestDist;
      this._rangeLabel = label;
    } else {
      this._rangeMeters = -1;
      this._rangeLabel = 'NO LOCK';
    }
  }

  _updateViewmodel(dt, ctx, adsProfile) {
    const showVm = this.mode === 'fps'
      && !this.inShipMode
      && Boolean(this._activeVmMesh)
      && !(adsProfile.isSniper && this._adsBlend > 0.42);

    this._viewmodelGroup.visible = showVm;
    if (!showVm) return;

    // Trigger crisp recoil kickback whenever weapon fires
    const kickCount = ctx.recoilKick || 0;
    if (kickCount > this._vmLastRecoilCounter) {
      this._vmLastRecoilCounter = kickCount;
      this._vmKickZ = Math.min(0.11, this._vmKickZ + (adsProfile.isSniper ? 0.085 : 0.048));
      this._vmKickPitch = Math.min(0.18, this._vmKickPitch + (adsProfile.isSniper ? 0.11 : 0.052));
    }

    // Smooth decay of kick & mouse lag sway
    this._vmKickZ *= Math.exp(-16 * dt);
    this._vmKickPitch *= Math.exp(-14 * dt);
    this._vmSwayX *= Math.exp(-10 * dt);
    this._vmSwayY *= Math.exp(-10 * dt);

    const targetReload = ctx.isReloading ? 1.0 : 0.0;
    this._vmReloadTilt += (targetReload - this._vmReloadTilt) * dampAlpha(10, dt);

    const off = VIEWMODEL_OFFSETS[this.activeWeaponId] || VIEWMODEL_OFFSETS.arc_v_carbine;
    const adsPull = adsProfile.isSniper ? 0 : this._adsBlend;
    const bobX = Math.cos(this._bobPhase) * this._bobAmp * 0.22 * (1 - adsPull * 0.75);
    const bobY = Math.abs(Math.sin(this._bobPhase)) * this._bobAmp * 0.26 * (1 - adsPull * 0.75);

    const tx = off[0] + (0.04 - off[0]) * adsPull * 0.72 + this._vmSwayX + bobX;
    const ty = off[1] + (-0.135 - off[1]) * adsPull * 0.72 + this._vmSwayY - bobY - this._vmReloadTilt * 0.16;
    const tz = off[2] + this._vmKickZ + adsPull * 0.055;

    this._viewmodelGroup.position.set(tx, ty, tz);
    this._viewmodelGroup.rotation.set(
      this._vmKickPitch - this._vmReloadTilt * 0.42,
      this._vmSwayX * 1.4 - this._vmReloadTilt * 0.22,
      -this._vmSwayX * 1.8 - this._vmReloadTilt * 0.35 + this._rollRad * 0.85
    );
    const s = off[3];
    this._viewmodelGroup.scale.set(s, s, s);
  }

  _updateOnFootCamera(dt, playerPos, isEva, covers) {
    const effYaw = this.yaw + (this._recYaw + this._swayYawDeg) * DEG2RAD;
    const effPitch = clamp(
      this.pitch + (this._recPitch + this._swayPitchDeg) * DEG2RAD,
      CAMERA.pitchMinRad,
      CAMERA.pitchMaxRad
    );

    this.getEffectiveForward(_vFwd);
    this.getRightVector(_vRight);

    const bobY = Math.sin(this._bobPhase * 2.0) * this._bobAmp;
    const bobX = Math.cos(this._bobPhase) * this._bobAmp * 0.55;
    const yFeelOffset = -this._heightDip - this._landDip + bobY;

    if (this.mode === 'fps') {
      _vDesired.set(
        playerPos.x + _vFwd.x * 0.14 + _vRight.x * bobX,
        playerPos.y + CAMERA.onFootFps.y + yFeelOffset,
        playerPos.z + _vFwd.z * 0.14 + _vRight.z * bobX
      );
      this.camera.position.copy(_vDesired);
      this.camera.rotation.set(effPitch, effYaw, this._rollRad, 'YXZ');
      this._currentPos.copy(_vDesired);
      this._initialized = true;
      return;
    }

    // 3rd-person over-the-shoulder (tightens smoothly when holding RMB ADS!)
    const shoulderBase = CAMERA.onFootTpsRight.x + (0.50 - CAMERA.onFootTpsRight.x) * this._adsBlend;
    const shoulderOffset = shoulderBase * this._shoulderBlend;
    const pivotY = playerPos.y + CAMERA.onFootTpsRight.y + yFeelOffset - this._adsBlend * 0.07;
    const backDistBase = Math.abs(CAMERA.onFootTpsRight.z);
    const backDist = backDistBase + (1.68 - backDistBase) * this._adsBlend;

    _vPivot.set(playerPos.x, pivotY, playerPos.z);
    _vDesired.copy(_vPivot)
      .addScaledVector(_vRight, shoulderOffset + bobX)
      .addScaledVector(_vFwd, -backDist);

    // Subtle lift when pitching down so player sees feet/pads nicely
    if (effPitch < 0) _vDesired.y -= effPitch * 0.45 * (1 - this._adsBlend * 0.5);

    // Solid anti-clip raycast via CollisionWorld (pulls smoothly inside walls, covers, & Dreadnought hulls!)
    if (this.collisionWorld) {
      _vRayDir.subVectors(_vDesired, _vPivot);
      const segLen = _vRayDir.length();
      if (segLen > 0.05) {
        _vRayDir.multiplyScalar(1 / segLen);
        const hit = this.collisionWorld.raycast(_vPivot, _vRayDir, segLen, {
          ignoreTags: ['player'],
          channel: 'sight',
          ignoreInside: true,
        });
        if (hit.hit) {
          const safeDist = Math.max(0.32, hit.distance - CAMERA.collisionMargin);
          _vDesired.copy(_vPivot).addScaledVector(_vRayDir, safeDist);
        }
      }
    }

    // Secondary hangar bounds clamp fallback (ONLY when CollisionWorld isn't attached, so flying carriers never pin camera!)
    if (!isEva && !this.collisionWorld) {
      const h = WORLD.hangar;
      const m = CAMERA.collisionMargin;
      _vDesired.y = clamp(_vDesired.y, h.floorY + 0.42, h.ceilingY - m);
      if (_vDesired.z < h.launchGateZ - 0.5) {
        _vDesired.x = clamp(_vDesired.x, h.minX + m, h.maxX - m);
        _vDesired.z = Math.max(_vDesired.z, h.minZ + m);
      }

      // Legacy cover box pull-in fallback
      for (let i = 0; i < covers.length; i++) {
        const c = covers[i];
        const minX = c.pos[0] - c.size[0] * 0.5 - m;
        const maxX = c.pos[0] + c.size[0] * 0.5 + m;
        const minY = c.pos[1] - c.size[1] * 0.5 - m;
        const maxY = c.pos[1] + c.size[1] * 0.5 + m;
        const minZ = c.pos[2] - c.size[2] * 0.5 - m;
        const maxZ = c.pos[2] + c.size[2] * 0.5 + m;
        if (
          _vDesired.x > minX && _vDesired.x < maxX &&
          _vDesired.y > minY && _vDesired.y < maxY &&
          _vDesired.z > minZ && _vDesired.z < maxZ
        ) {
          _vDesired.lerp(_vPivot, 0.55);
        }
      }
    }

    if (!this._initialized) {
      this._currentPos.copy(_vDesired);
      this._initialized = true;
    } else {
      const posRate = CAMERA.smoothFactorPos + this._adsBlend * 6.0;
      this._currentPos.lerp(_vDesired, dampAlpha(posRate, dt));
    }

    this.camera.position.copy(this._currentPos);
    this.camera.up.set(0, 1, 0);
    this.camera.rotation.set(effPitch, effYaw, this._rollRad, 'YXZ');
  }

  _updateShipCamera(dt, ship) {
    const root = ship.root;
    // Ship logical forward is -Z of root (visual mesh inside root is rotated PI around Y!)
    _vFwd.set(0, 0, -1).applyQuaternion(root.quaternion).normalize();
    _vUp.set(0, 1, 0).applyQuaternion(root.quaternion).normalize();
    _vRight.crossVectors(_vFwd, _vUp).normalize();

    if (this.mode === 'fps') {
      // 1P Cockpit view sitting right behind the glowing cockpitDisplay dashboard
      const seat = ship.cockpitAnchor || null;
      if (seat) {
        seat.getWorldPosition(_vDesired);
      } else {
        _vDesired.copy(root.position)
          .addScaledVector(_vUp, CAMERA.shipFps.y)
          .addScaledVector(_vFwd, -CAMERA.shipFps.z);
      }
      this.camera.position.copy(_vDesired);
      _vTarget.copy(_vDesired).addScaledVector(_vFwd, 80);
      this.camera.up.copy(_vUp);
      this.camera.lookAt(_vTarget);
      this._currentPos.copy(_vDesired);
      return;
    }

    // 3P Chase cam directly behind Viper-Mk4 nose
    const chaseDist = Math.abs(CAMERA.shipTps.z);
    const chaseUp = CAMERA.shipTps.y;
    _vPivot.copy(root.position).addScaledVector(_vUp, 1.4);
    _vDesired.copy(root.position)
      .addScaledVector(_vFwd, -chaseDist)
      .addScaledVector(_vUp, chaseUp);

    // Solid anti-clip pull-in behind hangar walls / Dreadnought hull / asteroids
    if (this.collisionWorld) {
      _vRayDir.subVectors(_vDesired, _vPivot);
      const segLen = _vRayDir.length();
      if (segLen > 0.2) {
        _vRayDir.multiplyScalar(1 / segLen);
        const hit = this.collisionWorld.raycast(_vPivot, _vRayDir, segLen, {
          ignoreTags: ['player_ship'],
          channel: 'sight',
          ignoreInside: true,
        });
        if (hit.hit) {
          const safeDist = Math.max(2.2, hit.distance - 0.8);
          _vDesired.copy(_vPivot).addScaledVector(_vRayDir, safeDist);
        }
      }
    }

    if (!this._initialized) {
      this._currentPos.copy(_vDesired);
      this._initialized = true;
    } else {
      this._currentPos.lerp(_vDesired, dampAlpha(10.5, dt));
    }

    this.camera.position.copy(this._currentPos);
    _vTarget.copy(root.position).addScaledVector(_vFwd, 45).addScaledVector(_vUp, 1.0);
    // Gentle horizon-friendly up blending so dogfighting feels heroic & never dizzy
    _vDelta.copy(_vWorldUp).lerp(_vUp, 0.55).normalize();
    this.camera.up.copy(_vDelta);
    this.camera.lookAt(_vTarget);
  }
}
