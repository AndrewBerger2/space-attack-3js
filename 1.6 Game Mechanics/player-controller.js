/**
 * Space Attack 3JS — Player Controller (Fluid Interior + Zero-G EVA + Jetpack + 55m Left-Wrist Grapple)
 * Module: 1.6 Game Mechanics / player-controller.js
 *
 * Pass 2B Feel & Integration Upgrades:
 *  - Smooth exponential accel/decel curves (ZERO robotic instant stop/start!)
 *  - Coyote time (0.13s) & jump input buffer (0.14s) for buttery platforming
 *  - Crouch-slide momentum burst (Ctrl / C while sprinting) with jump-cancel sling
 *  - Smooth Apex/Quake air-strafe control + Pathfinder grapple momentum sling
 *  - Gentle wall/lip step-up (<= 0.35m) so low edges never snag your boots
 *  - Solid CollisionWorld.resolveSphere() + solid CollisionWorld.raycast() grapple latch
 *  - Pathfinder LEFT-wrist grapple strictly on KeyF — right-hand gun fires 100% simultaneously (even ADS!)
 *  - Exposes setCollisionWorld(cw) and getMotionTelemetry() for SpeedMotionBlur & CameraSystem!
 */

import * as THREE from '../vendor/three.module.js';
import { DIMENSIONS, PLAYER_PHYSICS, WORLD } from '../1.1 Universal Contracts/constants.js';
import { EVENTS } from '../1.1 Universal Contracts/event-bus.js';
import { buildHumanoidRig } from '../1.4 Rigs & Animations/rig-humanoid.js';
import { HumanoidAnimator, createDefaultAnimState } from '../1.4 Rigs & Animations/animator-humanoid.js';

const _vFwd = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vWish = new THREE.Vector3();
const _vToAnchor = new THREE.Vector3();
const _vWristWorld = new THREE.Vector3();
const _vJetL = new THREE.Vector3();
const _vJetR = new THREE.Vector3();
const _vJetDir = new THREE.Vector3(0, -1, 0);
const _vRayOrigin = new THREE.Vector3();
const _vRayDir = new THREE.Vector3();
const _vBestPoint = new THREE.Vector3();
const _vSphereCenter = new THREE.Vector3();
const _vStepProbe = new THREE.Vector3();
const _vStepVel = new THREE.Vector3();
const _vCamFwd = new THREE.Vector3();
const _vTanFwd = new THREE.Vector3();
const _vTanRight = new THREE.Vector3();
const _vMagOrigin = new THREE.Vector3();
const _vMagDir = new THREE.Vector3();
const _vMagBestNormal = new THREE.Vector3();
const _vMagBestPoint = new THREE.Vector3();
const _vMagCarry = new THREE.Vector3();
const _vMagWorldAnchor = new THREE.Vector3();
const _vUpWorld = new THREE.Vector3(0, 1, 0);

const MAG_CARDINAL_DIRS = [
  new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1),
];

const COYOTE_TIME_SEC = 0.13;
const JUMP_BUFFER_SEC = 0.14;
const STEP_UP_MAX_M = 0.35;
const SLIDE_MIN_SPEED = 7.4;
const SLIDE_BOOST_SPEED = 14.2;
const SLIDE_MAX_SEC = 0.92;
const SLIDE_COOLDOWN_SEC = 0.28;
const SLIDE_FRICTION = 2.15;
const GROUND_ACCEL_RATE = 13.5;
const GROUND_DECEL_RATE = 9.2;
const AIR_STRAFE_ACCEL = 20.0;
const AIR_DRAG_RATE = 0.42;

// Mechanical Magnetic Boots (Mag-Boots)
const MAG_BODY_MID_Y = 0.88;
const MAG_LOCK_DIST_M = 1.15;
const MAG_STICK_OFFSET_M = 0.02;
const MAG_PULL_RATE = 14.0;
const MAG_NORMAL_DAMP = 10.5;
const MAG_RELOCK_COOLDOWN_SEC = 0.20;
const MAG_BREAKAWAY_HOLD_SEC = 0.14;
const MAG_JUMP_KICK_SPEED = 7.6;
const MAG_SURFACE_ALIGN_MAX_RAD = 0.24;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function dampAlpha(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

export class PlayerController {
  /**
   * @param {THREE.Group} characterModel - from createCharacterModel('player', materials)
   * @param {object} deps
   */
  constructor(characterModel, deps = {}) {
    this.eventBus = deps.eventBus || null;
    this.audioSynth = deps.audioSynth || null;
    this.vfxPool = deps.vfxPool || null;
    this.scene = deps.scene || null;
    this.collisionWorld = deps.collisionWorld || null;
    this._hangarCheckFn = deps.hangarCheckFn || null;
    this._armoryLocalFn = deps.armoryLocalFn || null;
    this._mantleTime = 0;

    // Root container positioned at player's feet; model rotated PI so +Z-facing mesh matches camera -Z!
    this.root = new THREE.Group();
    this.root.name = 'playerEntityRoot';
    this.root.rotation.order = 'YXZ';

    this.model = characterModel;
    this.model.rotation.y = Math.PI;
    this.root.add(this.model);

    this.rig = buildHumanoidRig(this.model);
    this.animator = new HumanoidAnimator(this.rig);
    this.animState = createDefaultAnimState();

    // Physical state
    this.position = new THREE.Vector3(...WORLD.playerSpawn);
    this.velocity = new THREE.Vector3();
    this.root.position.copy(this.position);

    this.isEva = false;
    this.evaAssist = true; // Z toggles ASSIST <-> DRIFT
    this.isGrounded = true;
    this.isCrouching = false;
    this.isSliding = false;
    this.inShip = false;

    // Mechanical Magnetic Boots (Mag-Boots) state
    this.isMagLocked = false;
    this.magNormal = new THREE.Vector3(0, 1, 0);
    this._magUp = new THREE.Vector3(0, 1, 0);
    this._magTargetNormal = new THREE.Vector3(0, 1, 0);
    this._magLastNormal = new THREE.Vector3(0, 1, 0);
    this._magPoint = new THREE.Vector3();
    this._magCooldown = 0;
    this._magHoldJumpTimer = 0;
    this._magTargetObj = null;
    this._magLocalPos = new THREE.Vector3();
    this._magPrevAnchorValid = false;
    this._magTiltX = 0;
    this._magTiltZ = 0;

    // Feel timers (coyote time, jump buffer, crouch-slide, landing squash)
    this._coyoteTimer = COYOTE_TIME_SEC;
    this._jumpBufferTimer = 0;
    this._slideTimer = 0;
    this._slideCooldown = 0;
    this._slideDirX = 0;
    this._slideDirZ = 1;
    this._landingImpact01 = 0;
    this._lastYaw = WORLD.playerSpawnYaw;
    this._turnRate = 0;
    this._lateralSpeed = 0;
    this._prevJumpHeld = false;

    // Vitals
    this.hp = PLAYER_PHYSICS.maxHp;
    this.maxHp = PLAYER_PHYSICS.maxHp;
    this.shield = PLAYER_PHYSICS.maxShield;
    this.maxShield = PLAYER_PHYSICS.maxShield;
    this._shieldDelay = 0;
    this.alive = true;
    this.respawnTimer = 0;
    this.hitFlash = 0;

    // Jetpack (slow deliberate refill!)
    this.jetpackFuel = PLAYER_PHYSICS.jetpackMaxFuel;
    this.jetpackDelay = 0;
    this.jetpackActive = false;
    this.jetpackBoost = false;
    this._plumeTimer = 0;

    // Left-wrist Pathfinder grapple (55m range, strictly KeyF!)
    this.grappleActive = false;
    this.grappleAnchor = new THREE.Vector3();
    this.grappleTargetObj = null;
    this.grappleLocalOffset = new THREE.Vector3();
    this.grappleCooldown = 0;
    this.grappleTension = 0.85;
    this._grappleTimeout = 0;
    this._grappleSlingBonus = 0;
    this._raycaster = new THREE.Raycaster();

    // Interaction state
    this.nearArmory = false;
    this.nearShip = false;
    this._armoryCooldown = 0;

    // Pre-allocated telemetry object (zero GC!)
    this._telemetry = {
      speed: 0,
      lateralSpeed: 0,
      isBoost: false,
      isGrappling: false,
      isSliding: false,
      turnRate: 0,
      isEVA: false,
      isMagLocked: false,
      magNormal: new THREE.Vector3(0, 1, 0),
    };

    if (this.scene) {
      this.scene.add(this.root);
    }
  }

  /**
   * Attaches the unified CollisionWorld for solid sliding resolution & grapple raycasts.
   */
  setCollisionWorld(cw) {
    this.collisionWorld = cw || null;
  }

  /**
   * Attaches a dynamic hangar containment check (e.g. mothershipFlight.isPointInFriendlyHangar)
   * so pressurized interior vs zero-G EVA stays accurate even while the Friendly Carrier flies!
   */
  setHangarCheck(fn, worldToLocalFn = null) {
    this._hangarCheckFn = typeof fn === 'function' ? fn : null;
    this._armoryLocalFn = typeof worldToLocalFn === 'function' ? worldToLocalFn : null;
  }

  /**
   * Zero-GC motion telemetry for SpeedMotionBlur & CameraSystem synchronization.
   */
  getMotionTelemetry() {
    const t = this._telemetry;
    t.speed = this.velocity.length();
    t.lateralSpeed = this._lateralSpeed;
    t.isBoost = Boolean(this.jetpackBoost || this._grappleSlingBonus > 0.25);
    t.isGrappling = this.grappleActive;
    t.isSliding = this.isSliding;
    t.turnRate = this._turnRate;
    t.isEVA = this.isEva;
    t.isMagLocked = this.isMagLocked;
    t.magNormal.copy(this._magUp);
    return t;
  }

  _detachMagBoots(cooldownSec = 0) {
    this.isMagLocked = false;
    this._magTargetObj = null;
    this._magPrevAnchorValid = false;
    this._magHoldJumpTimer = 0;
    if (cooldownSec > 0) {
      this._magCooldown = Math.max(this._magCooldown, cooldownSec);
    }
  }

  /**
   * Lean zero-GC probe against CollisionWorld for nearby solid surfaces
   * (Mothership decks, hull armor, walls, ramps, ceilings, covers, asteroids!).
   * Returns { clearance, distance, point, normal, parentObj } or null.
   */
  _probeMagSurface(wishDir, velDir) {
    const cw = this.collisionWorld;
    if (!cw) return null;

    const r = DIMENSIONS.player.radius;
    const probeOpts = { ignoreTags: ['player'], ignoreInside: true };
    _vMagOrigin.set(this.position.x, this.position.y + MAG_BODY_MID_Y, this.position.z);

    let bestClearance = MAG_LOCK_DIST_M + 0.001;
    let bestDist = Infinity;
    let bestObj = null;
    let found = false;

    const testDir = (dir, maxRange) => {
      if (!dir) return;
      const lenSq = dir.lengthSq();
      if (lenSq < 1e-4) return;
      const invLen = 1 / Math.sqrt(lenSq);
      _vMagDir.set(dir.x * invLen, dir.y * invLen, dir.z * invLen);

      const hit = cw.raycast(_vMagOrigin, _vMagDir, maxRange, probeOpts);
      if (!hit || !hit.hit || !hit.normal || !hit.point) return;
      // Ignore backfaces / grazing rays pointing away from the probe
      if (hit.normal.dot(_vMagDir) > -0.08) return;

      // Ignore surface if player is actively moving fast away from it
      const awaySpd = this.velocity.dot(hit.normal);
      if (!this.isMagLocked && awaySpd > 3.6) return;

      const absNy = Math.abs(hit.normal.y);
      const halfSpan = r + absNy * (MAG_BODY_MID_Y - r);
      const clearance = hit.distance - halfSpan;
      if (clearance > MAG_LOCK_DIST_M) return;

      if (clearance < bestClearance) {
        bestClearance = clearance;
        bestDist = hit.distance;
        _vMagBestNormal.copy(hit.normal);
        _vMagBestPoint.copy(hit.point);
        bestObj = (hit.collider && hit.collider.parentObj) || (hit.meta && hit.meta.object) || null;
        found = true;
      }
    };

    const maxProbe = MAG_LOCK_DIST_M + MAG_BODY_MID_Y + 0.12;

    if (this.isMagLocked) {
      // 1. Primary probe directly beneath boots along current -magUp
      _vRayDir.copy(this._magUp).negate();
      testDir(_vRayDir, maxProbe);

      // 2. Deliberate forward transition probe when actively walking into a wall / slope / ceiling corner!
      if (wishDir && wishDir.lengthSq() > 0.04) {
        const fwdMax = r + 0.72;
        const hitFwd = cw.raycast(_vMagOrigin, wishDir, fwdMax, probeOpts);
        if (hitFwd && hitFwd.hit && hitFwd.normal && hitFwd.point && hitFwd.normal.dot(wishDir) < -0.25) {
          const absNy = Math.abs(hitFwd.normal.y);
          const halfSpan = r + absNy * (MAG_BODY_MID_Y - r);
          const clearance = hitFwd.distance - halfSpan;
          // Transition seamlessly onto upcoming wall/ramp/ceiling when within ~0.42m of toes
          if (clearance <= 0.42 && hitFwd.normal.dot(this._magTargetNormal) < 0.85) {
            bestClearance = clearance;
            bestDist = hitFwd.distance;
            _vMagBestNormal.copy(hitFwd.normal);
            _vMagBestPoint.copy(hitFwd.point);
            bestObj = (hitFwd.collider && hitFwd.collider.parentObj) || (hitFwd.meta && hitFwd.meta.object) || null;
            found = true;
          }
        }
      }
    } else {
      // Unlocked proximity scan: -magUp, movement wish, velocity, last normal, then cardinal ring
      _vRayDir.copy(this._magUp).negate();
      testDir(_vRayDir, maxProbe);
      if (wishDir && wishDir.lengthSq() > 0.04) testDir(wishDir, maxProbe);
      if (velDir && velDir.lengthSq() > 0.04) testDir(velDir, maxProbe);
      if (this._magLastNormal.lengthSq() > 0.5) {
        _vRayDir.copy(this._magLastNormal).negate();
        testDir(_vRayDir, maxProbe);
      }
      for (let i = 0; i < MAG_CARDINAL_DIRS.length; i++) {
        testDir(MAG_CARDINAL_DIRS[i], maxProbe);
      }
    }

    if (!found) return null;
    return {
      clearance: bestClearance,
      distance: bestDist,
      normal: _vMagBestNormal,
      point: _vMagBestPoint,
      parentObj: bestObj,
    };
  }

  /**
   * Computes camera-relative movement axes projected strictly tangent to `_magUp`
   * so WASD walks cleanly up walls, across inverted ceilings, over asteroids & Dreadnought hulls!
   */
  _buildTangentBasis(yaw, pitch, outFwd, outRight) {
    const up = this._magUp;
    const cosP = Math.cos(pitch);
    _vCamFwd.set(-Math.sin(yaw) * cosP, Math.sin(pitch), -Math.cos(yaw) * cosP);
    outRight.set(Math.cos(yaw), 0, -Math.sin(yaw));

    // Project camera right onto tangent plane (fallback to cross(up, camFwd))
    outRight.addScaledVector(up, -outRight.dot(up));
    if (outRight.lengthSq() < 1e-4) {
      outRight.crossVectors(up, _vCamFwd);
    }
    if (outRight.lengthSq() < 1e-4) {
      outRight.set(1, 0, 0).addScaledVector(up, -up.x);
    }
    outRight.normalize();

    // Project camera forward onto tangent plane (when staring straight into a wall,
    // cross(up, outRight) smoothly walks straight UP the wall!)
    outFwd.copy(_vCamFwd).addScaledVector(up, -_vCamFwd.dot(up));
    if (outFwd.lengthSq() < 0.06) {
      outFwd.crossVectors(up, outRight);
      if (outFwd.lengthSq() < 1e-4) {
        outFwd.set(0, 1, 0).addScaledVector(up, -up.y);
      }
    }
    outFwd.normalize();
  }

  reset() {
    this.position.set(...WORLD.playerSpawn);
    this.velocity.set(0, 0, 0);
    this.root.position.copy(this.position);
    this.root.visible = true;
    this.isEva = false;
    this.evaAssist = true;
    this.isGrounded = true;
    this.isCrouching = false;
    this.isSliding = false;
    this.inShip = false;

    this._detachMagBoots(0);
    this._magUp.set(0, 1, 0);
    this._magTargetNormal.set(0, 1, 0);
    this._magLastNormal.set(0, 1, 0);
    this.magNormal.set(0, 1, 0);
    this._magCooldown = 0;
    this._magTiltX = 0;
    this._magTiltZ = 0;
    this.root.rotation.set(0, WORLD.playerSpawnYaw, 0);

    this._coyoteTimer = COYOTE_TIME_SEC;
    this._jumpBufferTimer = 0;
    this._slideTimer = 0;
    this._slideCooldown = 0;
    this._landingImpact01 = 0;
    this._lastYaw = WORLD.playerSpawnYaw;
    this._turnRate = 0;
    this._lateralSpeed = 0;
    this._prevJumpHeld = false;
    this._grappleSlingBonus = 0;

    this.hp = this.maxHp;
    this.shield = this.maxShield;
    this._shieldDelay = 0;
    this.alive = true;
    this.respawnTimer = 0;
    this.hitFlash = 0;

    this.jetpackFuel = PLAYER_PHYSICS.jetpackMaxFuel;
    this.jetpackDelay = 0;
    this.jetpackActive = false;
    this.jetpackBoost = false;

    this.releaseGrapple('reset');
    this.grappleCooldown = 0;

    if (this.audioSynth) {
      this.audioSynth.setEvaMuffled(false);
      this.audioSynth.setJetpackThrust(0, false);
    }
  }

  toggleEvaAssist() {
    this.evaAssist = !this.evaAssist;
    return this.evaAssist;
  }

  setInShip(inShip, exitPos = null) {
    this.inShip = Boolean(inShip);
    this.root.visible = !this.inShip;
    if (this.inShip) {
      this.releaseGrapple('board_ship');
      this._detachMagBoots(0);
      this.jetpackActive = false;
      this.isSliding = false;
      if (this.audioSynth) this.audioSynth.setJetpackThrust(0, false);
    } else if (exitPos) {
      this.position.copy(exitPos);
      this.velocity.set(0, 0, 0);
      this.root.position.copy(this.position);
      this._updateEvaState();
    }
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.PLAYER_MODE_CHANGED, {
        mode: this.inShip ? 'ship' : (this.isEva ? 'eva' : 'interior'),
      });
    }
  }

  getEyePosition(out = new THREE.Vector3()) {
    const heightOffset = this.isSliding
      ? 1.02
      : (this.isCrouching ? 1.25 : DIMENSIONS.player.eyeHeight);
    return out.set(
      this.position.x,
      this.position.y + heightOffset,
      this.position.z
    );
  }

  applyRecoilKick(force, aimDir) {
    if (!aimDir) return;
    // Noticeable zero-G kickback when firing heavy guns in space!
    const mult = this.isEva ? 1.0 : 0.08;
    this.velocity.addScaledVector(aimDir, -force * mult);
  }

  takeDamage(amount, source = 'enemy') {
    if (!this.alive || this.inShip || amount <= 0) return false;
    let remaining = amount;
    this._shieldDelay = PLAYER_PHYSICS.shieldRegenDelaySec;
    this.hitFlash = 1.0;

    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, remaining);
      this.shield -= absorbed;
      remaining -= absorbed;
      if (this.shield <= 0 && this.audioSynth) {
        this.audioSynth.playShieldBreak();
      }
    }
    if (remaining > 0) {
      this.hp = Math.max(0, this.hp - remaining);
    }

    if (this.eventBus) {
      this.eventBus.emit(EVENTS.PLAYER_DAMAGED, {
        amount,
        hp: this.hp,
        shield: this.shield,
        source,
      });
    }

    if (this.hp <= 0) {
      this.alive = false;
      this.respawnTimer = 3.0;
      this.isSliding = false;
      this._detachMagBoots(0);
      this.releaseGrapple('death');
      if (this.audioSynth) this.audioSynth.setJetpackThrust(0, false);
      if (this.eventBus) {
        this.eventBus.emit(EVENTS.PLAYER_DIED, { cause: source });
      }
      return true;
    }
    return false;
  }

  heal(amountHp, amountShield = 0) {
    if (!this.alive) return;
    this.hp = Math.min(this.maxHp, this.hp + amountHp);
    this.shield = Math.min(this.maxShield, this.shield + amountShield);
  }

  /**
   * Pathfinder Left-Wrist Grappling Hook (55m max range, KeyF!).
   * Prioritizes solid CollisionWorld.raycast() hits on trusses, walls, covers,
   * asteroids, Enemy Dreadnought armor, shield gens, and cores!
   */
  tryGrapple(camera, grappleTargets = [], pointAnchors = []) {
    if (!this.alive || this.inShip || this.grappleActive || this.grappleCooldown > 0) return false;

    const maxRange = PLAYER_PHYSICS.grappleMaxRange;
    camera.getWorldPosition(_vRayOrigin);
    camera.getWorldDirection(_vRayDir);

    let bestDist = maxRange;
    let found = false;
    let bestObj = null;

    // 1. Solid CollisionWorld raycast (walls, trusses, covers, Dreadnought armor, asteroids!)
    if (this.collisionWorld) {
      const cwHit = this.collisionWorld.raycast(_vRayOrigin, _vRayDir, maxRange, {
        ignoreTags: ['player'],
        ignoreInside: true,
      });
      if (cwHit.hit && cwHit.distance >= 1.4 && cwHit.distance <= bestDist) {
        bestDist = cwHit.distance;
        _vBestPoint.copy(cwHit.point);
        bestObj = (cwHit.collider && cwHit.collider.parentObj) || (cwHit.meta && cwHit.meta.object) || null;
        found = true;
      }
    }

    // 2. Mesh raycast fallback / refinement for grapple targets not inside CollisionWorld
    if (grappleTargets.length > 0) {
      this._raycaster.set(_vRayOrigin, _vRayDir);
      this._raycaster.near = 1.4;
      this._raycaster.far = bestDist;
      const hits = this._raycaster.intersectObjects(grappleTargets, true);
      if (hits.length > 0 && hits[0].distance < bestDist) {
        bestDist = hits[0].distance;
        _vBestPoint.copy(hits[0].point);
        bestObj = hits[0].object;
        found = true;
      }
    }

    // 3. Generous aim-assist cone for beacon asteroids & interior trusses
    const assistCos = Math.cos((PLAYER_PHYSICS.grappleAimAssistDeg + 3.8) * Math.PI / 180);
    for (let i = 0; i < pointAnchors.length; i++) {
      const a = pointAnchors[i];
      if (!a || !a.pos) continue;
      _vToAnchor.set(a.pos[0], a.pos[1], a.pos[2]).sub(_vRayOrigin);
      const d = _vToAnchor.length();
      if (d < 2.2 || d > maxRange) continue;
      const dot = _vToAnchor.dot(_vRayDir) / d;
      if (dot >= assistCos && d < bestDist + 6) {
        if (!found || dot > 0.992) {
          bestDist = d;
          _vBestPoint.set(a.pos[0], a.pos[1], a.pos[2]);
          bestObj = a.object || null;
          found = true;
        }
      }
    }

    if (!found) {
      if (this.audioSynth) this.audioSynth.playEmptyClick();
      return false;
    }

    this.grappleActive = true;
    this.isSliding = false;
    this._detachMagBoots(MAG_RELOCK_COOLDOWN_SEC);
    this.grappleAnchor.copy(_vBestPoint);
    this.grappleTargetObj = bestObj;
    if (bestObj && bestObj.worldToLocal) {
      this.grappleLocalOffset.copy(_vBestPoint);
      bestObj.worldToLocal(this.grappleLocalOffset);
    }
    this._grappleTimeout = 3.2;
    this.grappleTension = 0.9;
    this.isGrounded = false;
    this._coyoteTimer = 0;

    if (this.audioSynth) {
      this.audioSynth.playGrappleLaunch();
      this.audioSynth.playGrappleLatch();
    }
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.GRAPPLE_ATTACHED, {
        targetPos: [_vBestPoint.x, _vBestPoint.y, _vBestPoint.z],
        distance: bestDist,
      });
    }
    return true;
  }

  releaseGrapple(reason = 'manual') {
    if (!this.grappleActive) return;
    this.grappleActive = false;
    this.grappleTargetObj = null;
    this.grappleCooldown = PLAYER_PHYSICS.grappleCooldownSec;

    // Smooth Pathfinder momentum sling on release!
    if (reason !== 'reset' && reason !== 'death' && reason !== 'board_ship') {
      const spd = this.velocity.length();
      if (spd > 5.0) {
        this._grappleSlingBonus = Math.min(1.0, spd / 22.0);
        // Forward momentum boost when player manually releases KeyF mid-swing!
        if (reason === 'key_release' || reason === 'manual') {
          this.velocity.multiplyScalar(1.16);
          const capped = this.velocity.length();
          const slingCap = PLAYER_PHYSICS.grappleReelSpeed * 1.48;
          if (capped > slingCap) this.velocity.multiplyScalar(slingCap / capped);
        }
        // Gentle upward sling pop indoors so players clear rails/crates heroically
        if (!this.isEva && this.velocity.y < 5.5) {
          this.velocity.y = Math.max(this.velocity.y + 3.4, 4.6);
        }
      }
    }

    if (reason === 'jump_sling' || reason === 'key_release' || reason === 'manual') {
      this._detachMagBoots(MAG_RELOCK_COOLDOWN_SEC);
    }

    if (this.vfxPool) this.vfxPool.updateGrappleTether(false);
    if (this.audioSynth && reason !== 'reset') {
      this.audioSynth.playGrappleDetach();
    }
    if (this.eventBus && reason !== 'reset') {
      this.eventBus.emit(EVENTS.GRAPPLE_RELEASED, { reason });
    }
  }

  _updateEvaState() {
    let inside = false;
    if (this._hangarCheckFn) {
      inside = Boolean(this._hangarCheckFn(this.position));
    } else {
      const h = WORLD.hangar;
      inside =
        this.position.z <= h.launchGateZ + 0.5 &&
        this.position.z >= h.minZ - 2.0 &&
        Math.abs(this.position.x) <= h.maxX + 1.5 &&
        this.position.y >= h.floorY - 1.5 &&
        this.position.y <= h.ceilingY + 1.0;
    }

    const nextEva = !inside;
    if (nextEva !== this.isEva) {
      this.isEva = nextEva;
      if (nextEva) this.isSliding = false;
      if (this.audioSynth) this.audioSynth.setEvaMuffled(this.isEva);
      if (this.eventBus) {
        this.eventBus.emit(EVENTS.PLAYER_MODE_CHANGED, {
          mode: this.isEva ? 'eva' : 'interior',
        });
      }
    }
  }

  update(dt, input, cameraSys, context = {}) {
    const delta = Math.max(0, Math.min(dt || 0, 0.05));
    this.hitFlash = Math.max(0, this.hitFlash - delta * 3.5);
    this._landingImpact01 = Math.max(0, this._landingImpact01 - delta * 3.8);
    this._grappleSlingBonus = Math.max(0, this._grappleSlingBonus - delta * 0.85);
    if (this.grappleCooldown > 0) this.grappleCooldown = Math.max(0, this.grappleCooldown - delta);
    if (this._armoryCooldown > 0) this._armoryCooldown = Math.max(0, this._armoryCooldown - delta);
    if (this._slideCooldown > 0) this._slideCooldown = Math.max(0, this._slideCooldown - delta);
    if (this._magCooldown > 0) this._magCooldown = Math.max(0, this._magCooldown - delta);

    // Handle respawn countdown
    if (!this.alive) {
      this.respawnTimer -= delta;
      this.animator.update(delta, { isDead: true, deathTime: 3.0 - this.respawnTimer });
      if (this.respawnTimer <= 0) {
        this.reset();
        cameraSys.reset(WORLD.playerSpawnYaw, 0);
        if (this.eventBus) {
          this.eventBus.emit(EVENTS.PLAYER_RESPAWNED, { pos: [...WORLD.playerSpawn] });
        }
      }
      return;
    }

    if (this.inShip) {
      return;
    }

    // Track camera yaw turn rate for SpeedMotionBlur
    const yaw = cameraSys.yaw;
    let dYaw = yaw - this._lastYaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    this._turnRate = delta > 1e-4 ? clamp(dYaw / delta, -12, 12) : 0;
    this._lastYaw = yaw;

    // Shield regen
    if (this._shieldDelay > 0) {
      this._shieldDelay -= delta;
    } else if (this.shield < this.maxShield) {
      this.shield = Math.min(this.maxShield, this.shield + PLAYER_PHYSICS.shieldRegenPerSec * delta);
    }

    // Movement basis from camera yaw (ignore pitch indoors, use full 3D forward in EVA!)
    const pitch = cameraSys.pitch;
    _vRight.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();

    const moveF = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const moveR = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const moveU = (input.jump ? 1 : 0) - (input.crouch ? 1 : 0);
    const isADS = Boolean(context.isADS || input.ads);

    // Track jump input edge & buffer (0.14s!)
    const jumpPressed = Boolean(input.jumpPressed || (input.jump && !this._prevJumpHeld));
    this._prevJumpHeld = Boolean(input.jump);
    if (jumpPressed) {
      this._jumpBufferTimer = JUMP_BUFFER_SEC;
    } else if (this._jumpBufferTimer > 0) {
      this._jumpBufferTimer = Math.max(0, this._jumpBufferTimer - delta);
    }

    // Carry player smoothly if mag-locked to a moving Mothership / Dreadnought!
    if (this.isMagLocked && this._magTargetObj && this._magTargetObj.parent && this._magPrevAnchorValid) {
      _vMagWorldAnchor.copy(this._magLocalPos);
      this._magTargetObj.localToWorld(_vMagWorldAnchor);
      _vMagCarry.subVectors(_vMagWorldAnchor, this._magPoint);
      if (_vMagCarry.lengthSq() < 4.0) {
        this.position.add(_vMagCarry);
        this._magPoint.copy(_vMagWorldAnchor);
      }
    }

    // Build initial wish direction for magnetic surface probe
    const cosPInit = Math.cos(pitch);
    _vCamFwd.set(-Math.sin(yaw) * cosPInit, Math.sin(pitch), -Math.cos(yaw) * cosPInit);
    _vWish.set(0, 0, 0).addScaledVector(_vCamFwd, moveF).addScaledVector(_vRight, moveR);
    if (_vWish.lengthSq() > 0.001) _vWish.normalize();

    // Active break-away check: holding Space continuously in EVA / non-floor surface lifts cleanly off!
    const onWallOrEvaSurface = this.isEva || this._magUp.y < 0.85;
    if (this.isMagLocked && onWallOrEvaSurface && input.jump && !jumpPressed) {
      this._magHoldJumpTimer += delta;
    } else {
      this._magHoldJumpTimer = 0;
    }
    const wantsJetpackBreakaway = Boolean(
      this.grappleActive ||
      (this.isEva && input.jump && (this._magHoldJumpTimer > MAG_BREAKAWAY_HOLD_SEC || !this.isMagLocked)) ||
      (onWallOrEvaSurface && this._magHoldJumpTimer > MAG_BREAKAWAY_HOLD_SEC)
    );

    // Probe nearby solid surfaces for Mechanical Magnetic Boots (zero-GC raycast!)
    let magProbeHit = null;
    if (this.collisionWorld && !wantsJetpackBreakaway && !this.grappleActive && this._magCooldown <= 0) {
      magProbeHit = this._probeMagSurface(_vWish, this.velocity);
      if (magProbeHit) {
        this.isMagLocked = true;
        this.isGrounded = true;
        this._magTargetNormal.copy(magProbeHit.normal);
        this._magLastNormal.copy(magProbeHit.normal);
        this._magPoint.copy(magProbeHit.point);
        if (magProbeHit.parentObj && magProbeHit.parentObj.worldToLocal) {
          this._magTargetObj = magProbeHit.parentObj;
          this._magLocalPos.copy(magProbeHit.point);
          magProbeHit.parentObj.worldToLocal(this._magLocalPos);
          this._magPrevAnchorValid = true;
        } else {
          this._magTargetObj = null;
          this._magPrevAnchorValid = false;
        }
      } else {
        this._detachMagBoots(0);
      }
    } else if (wantsJetpackBreakaway || this.grappleActive) {
      this._detachMagBoots(wantsJetpackBreakaway && !this.grappleActive ? MAG_RELOCK_COOLDOWN_SEC : 0);
    }

    // Exponentially damp magUp normal (silky smooth, never snappy/nauseating!)
    if (this.isMagLocked) {
      const nAlpha = dampAlpha(MAG_NORMAL_DAMP, delta);
      this._magUp.lerp(this._magTargetNormal, nAlpha);
      if (this._magUp.lengthSq() > 1e-6) this._magUp.normalize();
      else this._magUp.set(0, 1, 0);
    } else {
      // Gentle upright recovery in EVA / mid-air
      const recAlpha = dampAlpha(3.4, delta);
      this._magUp.lerp(_vUpWorld, recAlpha);
      if (this._magUp.lengthSq() > 1e-6) this._magUp.normalize();
      else this._magUp.set(0, 1, 0);
      this._magTargetNormal.copy(this._magUp);
    }
    this.magNormal.copy(this._magUp);

    // Update coyote timer (0.13s grace after leaving a ledge!)
    if (this.isGrounded) {
      this._coyoteTimer = COYOTE_TIME_SEC;
    } else if (this._coyoteTimer > 0) {
      this._coyoteTimer = Math.max(0, this._coyoteTimer - delta);
    }

    if (this.isMagLocked) {
      // Project WASD movement strictly tangent to current magnetic surface!
      this._buildTangentBasis(yaw, pitch, _vTanFwd, _vTanRight);
      _vFwd.copy(_vTanFwd);
      _vRight.copy(_vTanRight);
    } else if (this.isEva) {
      const cosP = Math.cos(pitch);
      _vFwd.set(-Math.sin(yaw) * cosP, Math.sin(pitch), -Math.cos(yaw) * cosP).normalize();
    } else {
      _vFwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
    }

    _vWish.set(0, 0, 0);
    _vWish.addScaledVector(_vFwd, moveF);
    _vWish.addScaledVector(_vRight, moveR);
    if (this.isEva && !this.isMagLocked && moveU !== 0) _vWish.y += moveU;
    if (_vWish.lengthSq() > 0.001) _vWish.normalize();

    const horizSpeed = this.isMagLocked
      ? Math.sqrt(Math.max(0, this.velocity.lengthSq() - Math.pow(this.velocity.dot(this._magUp), 2)))
      : Math.hypot(this.velocity.x, this.velocity.z);
    const wantsCrouch = Boolean(input.crouch);
    const isStandardFloorMag = this.isMagLocked && !this.isEva && this._magUp.y > 0.85;

    // Crouch-slide entry & decay (Titanfall/Apex crisp momentum burst!)
    if (!this.isEva && this.isGrounded && !this.grappleActive && (!this.isMagLocked || isStandardFloorMag)) {
      if (wantsCrouch && !this.isSliding && this._slideCooldown <= 0 && (input.sprint || horizSpeed > SLIDE_MIN_SPEED) && moveF > 0) {
        this.isSliding = true;
        this._slideTimer = SLIDE_MAX_SEC;
        this._slideDirX = horizSpeed > 1.0 ? this.velocity.x / horizSpeed : _vFwd.x;
        this._slideDirZ = horizSpeed > 1.0 ? this.velocity.z / horizSpeed : _vFwd.z;
        const burst = Math.max(horizSpeed * 1.12, SLIDE_BOOST_SPEED);
        this.velocity.x = this._slideDirX * burst;
        this.velocity.z = this._slideDirZ * burst;
      } else if (this.isSliding) {
        this._slideTimer -= delta;
        if (!wantsCrouch || this._slideTimer <= 0 || horizSpeed < 3.6) {
          this.isSliding = false;
          this._slideCooldown = SLIDE_COOLDOWN_SEC;
        }
      }
    } else if (this.isSliding && (!this.isGrounded || this.isEva || !isStandardFloorMag)) {
      this.isSliding = false;
    }

    this.isCrouching = !this.isEva && wantsCrouch && this.isGrounded && !this.isSliding;

    // Track lateral strafe speed (signed: +right, -left) for camera tilt!
    const rawLateral = this.velocity.x * _vRight.x + this.velocity.y * _vRight.y + this.velocity.z * _vRight.z;
    this._lateralSpeed += (rawLateral - this._lateralSpeed) * dampAlpha(12, delta);

    // Jetpack logic (slow deliberate refill!)
    let usingJetpack = false;
    let usingBoost = false;

    if (this.isMagLocked && (this.isEva || this._magUp.y <= 0.85)) {
      // === MAGNETIC BOOTS SURFACE LOCOMOTION (walls, ceilings, asteroids, Dreadnought hulls!) ===
      const sprinting = input.sprint && moveF > 0 && !isADS && !this.isCrouching;
      const targetSpd = this.isCrouching
        ? PLAYER_PHYSICS.crouchSpeed
        : (isADS ? PLAYER_PHYSICS.walkSpeed * 0.68 : (sprinting ? PLAYER_PHYSICS.sprintSpeed : PLAYER_PHYSICS.walkSpeed));

      const hasInput = _vWish.lengthSq() > 0.01;
      const rate = hasInput ? GROUND_ACCEL_RATE : GROUND_DECEL_RATE;
      const blend = dampAlpha(rate, delta);

      // Project velocity strictly onto current surface tangent plane
      const vn = this.velocity.dot(this._magUp);
      const tx = this.velocity.x - this._magUp.x * vn;
      const ty = this.velocity.y - this._magUp.y * vn;
      const tz = this.velocity.z - this._magUp.z * vn;

      let ntx = tx + (_vWish.x * targetSpd - tx) * blend;
      let nty = ty + (_vWish.y * targetSpd - ty) * blend;
      let ntz = tz + (_vWish.z * targetSpd - tz) * blend;
      if (!hasInput && Math.hypot(ntx, nty, ntz) < 0.03) {
        ntx = 0; nty = 0; ntz = 0;
      }

      // Gentle magnetic pull toward surface (`stickRadius`) so boots cling over curves & asteroids!
      let normalPull = 0;
      if (magProbeHit) {
        const n = this._magTargetNormal;
        const absNy = Math.abs(n.y);
        const stickDist = (n.y < -0.25)
          ? (DIMENSIONS.player.radius + absNy * 0.62)
          : (DIMENSIONS.player.radius + absNy * (MAG_BODY_MID_Y - DIMENSIONS.player.radius) + MAG_STICK_OFFSET_M);
        const err = magProbeHit.distance - stickDist;
        // Clamp pull speed smoothly so transitions are firm yet buttery, never jarring
        normalPull = clamp(-err * MAG_PULL_RATE, -10.0, 4.0);
      }

      this.velocity.set(
        ntx + this._magUp.x * normalPull,
        nty + this._magUp.y * normalPull,
        ntz + this._magUp.z * normalPull
      );

      // Clean kick-off Jump along `magUp` normal with 0.20s re-lock cooldown!
      if (this._jumpBufferTimer > 0 && this._coyoteTimer > 0 && !this.grappleActive) {
        const kickSpd = Math.max(PLAYER_PHYSICS.jumpSpeed, MAG_JUMP_KICK_SPEED);
        this.velocity.set(
          ntx + this._magUp.x * kickSpd,
          nty + this._magUp.y * kickSpd,
          ntz + this._magUp.z * kickSpd
        );
        this._detachMagBoots(MAG_RELOCK_COOLDOWN_SEC);
        this.isGrounded = false;
        this._coyoteTimer = 0;
        this._jumpBufferTimer = 0;
        this.animator.triggerJump();
      }
    } else if (this.isEva) {
      // Zero-G EVA flight with silky exponential accel/decel curves
      const thrusting = _vWish.lengthSq() > 0.01;
      const wantsBoost = thrusting && input.sprint && !isADS;
      const hasFuel = this.jetpackFuel > 0.5;
      const maxSpd = PLAYER_PHYSICS.evaMaxSpeed * (wantsBoost && hasFuel ? PLAYER_PHYSICS.evaBoostMult : (isADS ? 0.72 : 1.0));

      if (thrusting) {
        const accelBase = hasFuel
          ? PLAYER_PHYSICS.evaAccel * (wantsBoost ? PLAYER_PHYSICS.evaBoostMult : 1.0)
          : 7.2; // Emergency thrusters so player is NEVER stranded in space!
        const resp = dampAlpha(this.evaAssist ? 3.8 : 2.1, delta);
        this.velocity.x += (_vWish.x * maxSpd - this.velocity.x) * resp * clamp(accelBase / 22.0, 0.4, 1.8);
        this.velocity.y += (_vWish.y * maxSpd - this.velocity.y) * resp * clamp(accelBase / 22.0, 0.4, 1.8);
        this.velocity.z += (_vWish.z * maxSpd - this.velocity.z) * resp * clamp(accelBase / 22.0, 0.4, 1.8);

        if (hasFuel && (wantsBoost || Math.abs(moveU) > 0.1)) {
          usingJetpack = true;
          usingBoost = wantsBoost;
          const drain = wantsBoost
            ? PLAYER_PHYSICS.jetpackBurnHorizontal * 1.15
            : PLAYER_PHYSICS.jetpackBurnHorizontal * 0.5;
          this.jetpackFuel = Math.max(0, this.jetpackFuel - drain * delta);
          this.jetpackDelay = PLAYER_PHYSICS.jetpackRefillDelaySec;
        }
      } else {
        // ASSIST (crisp smooth inertial damping) vs DRIFT (true zero-G momentum!)
        const dragRate = this.evaAssist ? 2.6 : PLAYER_PHYSICS.evaDrag * 0.45;
        this.velocity.multiplyScalar(Math.exp(-dragRate * delta));
      }

      if (!this.grappleActive && this.velocity.length() > maxSpd * 1.15) {
        this.velocity.multiplyScalar(Math.exp(-2.8 * delta));
      }
      this.isGrounded = false;
    } else {
      // Interior Hangar Gravity Movement — buttery accel/decel curves!
      const sprinting = input.sprint && moveF > 0 && !isADS && !this.isCrouching;
      const targetSpd = this.isCrouching
        ? PLAYER_PHYSICS.crouchSpeed
        : (isADS ? PLAYER_PHYSICS.walkSpeed * 0.68 : (sprinting ? PLAYER_PHYSICS.sprintSpeed : PLAYER_PHYSICS.walkSpeed));

      if (this.isGrounded) {
        if (this.isSliding) {
          // Low-friction slide momentum curve with subtle steering nudge!
          const decay = Math.exp(-SLIDE_FRICTION * delta);
          this.velocity.x = this.velocity.x * decay + _vRight.x * moveR * 5.2 * delta;
          this.velocity.z = this.velocity.z * decay + _vRight.z * moveR * 5.2 * delta;
        } else {
          const wishX = _vWish.x * targetSpd;
          const wishZ = _vWish.z * targetSpd;
          const hasInput = _vWish.lengthSq() > 0.01;
          const rate = hasInput ? GROUND_ACCEL_RATE : GROUND_DECEL_RATE;
          const blend = dampAlpha(rate, delta);
          this.velocity.x += (wishX - this.velocity.x) * blend;
          this.velocity.z += (wishZ - this.velocity.z) * blend;
          // Kill tiny floating-point creep cleanly
          if (!hasInput && Math.hypot(this.velocity.x, this.velocity.z) < 0.03) {
            this.velocity.x = 0;
            this.velocity.z = 0;
          }
        }
      } else {
        // Smooth Apex/Quake air-strafe: steer cleanly without killing grapple/slide momentum!
        if (_vWish.lengthSq() > 0.01) {
          const proj = this.velocity.x * _vWish.x + this.velocity.z * _vWish.z;
          const airCap = Math.max(PLAYER_PHYSICS.sprintSpeed, horizSpeed);
          const addSpeed = airCap - proj;
          if (addSpeed > 0) {
            const accel = Math.min(addSpeed, AIR_STRAFE_ACCEL * delta);
            this.velocity.x += _vWish.x * accel;
            this.velocity.z += _vWish.z * accel;
          }
        }
        // Very light air drag preserves slings & slide-hops!
        const airDamp = Math.exp(-AIR_DRAG_RATE * delta);
        this.velocity.x *= airDamp;
        this.velocity.z *= airDamp;
      }

      // Jump execution with COYOTE TIME (0.13s) + JUMP BUFFER (0.14s)!
      if (this._jumpBufferTimer > 0 && this._coyoteTimer > 0 && !this.grappleActive) {
        const wasSliding = this.isSliding;
        this.velocity.y = wasSliding ? PLAYER_PHYSICS.jumpSpeed * 1.08 : PLAYER_PHYSICS.jumpSpeed;
        if (wasSliding) {
          // Slide-hop preserves momentum & adds a slight forward burst!
          this.velocity.x += this._slideDirX * 1.65;
          this.velocity.z += this._slideDirZ * 1.65;
          this.isSliding = false;
        }
        this.isGrounded = false;
        this._coyoteTimer = 0;
        this._jumpBufferTimer = 0;
        this._detachMagBoots(MAG_RELOCK_COOLDOWN_SEC);
        this.animator.triggerJump();
      } else if (this._jumpBufferTimer > 0 && this.grappleActive) {
        // Jump-cancel grapple for heroic Pathfinder sling boost!
        this._jumpBufferTimer = 0;
        this.velocity.y = Math.max(this.velocity.y, PLAYER_PHYSICS.jumpSpeed * 1.12);
        this.releaseGrapple('jump_sling');
      }

      // Interior Jetpack climb when holding Space airborne (after initial jump rise!)
      if (!this.isGrounded && input.jump && this._coyoteTimer <= 0 && this.velocity.y < 8.5 && this.jetpackFuel > 0.5) {
        usingJetpack = true;
        usingBoost = input.sprint;
        this.velocity.y += PLAYER_PHYSICS.jetpackThrustUp * delta;
        this.velocity.y = Math.min(this.velocity.y, 12.0);
        this.jetpackFuel = Math.max(0, this.jetpackFuel - PLAYER_PHYSICS.jetpackBurnVertical * delta);
        this.jetpackDelay = PLAYER_PHYSICS.jetpackRefillDelaySec;
      }

      this.velocity.y -= PLAYER_PHYSICS.interiorGravity * delta;
    }

    // Left-Wrist Grappling Hook pull physics (KeyF — silky Pathfinder momentum sling!)
    if (this.grappleActive) {
      this._grappleTimeout -= delta;
      if (this.grappleTargetObj && this.grappleTargetObj.parent) {
        this.grappleAnchor.copy(this.grappleLocalOffset);
        this.grappleTargetObj.localToWorld(this.grappleAnchor);
      }

      _vToAnchor.subVectors(this.grappleAnchor, this.position);
      _vToAnchor.y -= 1.05; // pull toward chest / left wrist
      const dist = _vToAnchor.length();
      if (dist <= PLAYER_PHYSICS.grappleReleaseDistance || this._grappleTimeout <= 0) {
        this.releaseGrapple(dist <= PLAYER_PHYSICS.grappleReleaseDistance ? 'arrived' : 'timeout');
      } else {
        _vToAnchor.multiplyScalar(1 / dist);
        // Add subtle strafe-curve steering while swinging on grapple (feels AMAZING!)
        this.velocity.addScaledVector(_vToAnchor, PLAYER_PHYSICS.grapplePullAccel * delta);
        if (moveR !== 0) {
          this.velocity.addScaledVector(_vRight, moveR * 11.5 * delta);
        }
        const spd = this.velocity.length();
        const cap = PLAYER_PHYSICS.grappleReelSpeed * 1.32;
        if (spd > cap) this.velocity.multiplyScalar(cap / spd);
        this.grappleTension = clamp(0.6 + dist / PLAYER_PHYSICS.grappleMaxRange, 0.5, 1.0);
        this.isGrounded = false;
      }
    }

    // Slow deliberate jetpack recharge after delay
    if (!usingJetpack) {
      if (this.jetpackDelay > 0) {
        this.jetpackDelay = Math.max(0, this.jetpackDelay - delta);
      } else if (this.jetpackFuel < PLAYER_PHYSICS.jetpackMaxFuel) {
        this.jetpackFuel = Math.min(
          PLAYER_PHYSICS.jetpackMaxFuel,
          this.jetpackFuel + PLAYER_PHYSICS.jetpackRefillRate * delta
        );
      }
    }

    this.jetpackActive = usingJetpack;
    this.jetpackBoost = usingBoost;
    if (this.audioSynth) {
      this.audioSynth.setJetpackThrust(usingJetpack ? (usingBoost ? 1.0 : 0.65) : 0, usingBoost);
    }

    // Capture pre-step downward velocity for crisp landing squash & camera dip!
    const wasGrounded = this.isGrounded;
    const preVelY = this.velocity.y;

    // Integrate position
    this.position.addScaledVector(this.velocity, delta);

    // Resolve collisions (CollisionWorld primary, fallback legacy AABB!)
    if (this.collisionWorld) {
      this._resolveWithCollisionWorld();
    } else {
      this._resolveCollisions(context.covers || []);
    }

    // Touchdown landing feel trigger (camera dip spring + humanoid squash!)
    if (this.isGrounded && !wasGrounded && !this.isEva && preVelY < -3.4) {
      const impact = clamp((-preVelY - 2.4) / 14.0, 0.18, 1.0);
      this._landingImpact01 = impact;
      if (cameraSys.addLandingDip) {
        cameraSys.addLandingDip(impact);
      }
    }

    // Transition Interior <-> Zero-G EVA when flying past open +Z launch gate!
    this._updateEvaState();

    // Update entity transform (model faces +Z, camera looks down -Z -> yaw directly aligns!)
    // Subtle clamped surface tilt when mag-locked to walls/slopes; recovers upright in EVA!
    let targetTiltX = 0;
    let targetTiltZ = 0;
    if (this.isMagLocked && this._magUp.y < 0.99 && this._magUp.y > -0.85) {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const localUpX = this._magUp.x * cosY - this._magUp.z * sinY;
      const localUpZ = this._magUp.x * sinY + this._magUp.z * cosY;
      targetTiltX = clamp(localUpZ * 0.28, -MAG_SURFACE_ALIGN_MAX_RAD, MAG_SURFACE_ALIGN_MAX_RAD);
      targetTiltZ = clamp(-localUpX * 0.28, -MAG_SURFACE_ALIGN_MAX_RAD, MAG_SURFACE_ALIGN_MAX_RAD);
    }
    const tiltAlpha = dampAlpha(8.0, delta);
    this._magTiltX += (targetTiltX - this._magTiltX) * tiltAlpha;
    this._magTiltZ += (targetTiltZ - this._magTiltZ) * tiltAlpha;
    this.root.position.copy(this.position);
    this.root.rotation.set(this._magTiltX, yaw, this._magTiltZ);

    // Proximity checks (Armory in carrier local space if flying! & Player's Viper-Mk4)
    let armDist;
    if (this._armoryLocalFn) {
      const lp = this._armoryLocalFn(this.position);
      armDist = Math.hypot(lp.x - WORLD.armory.pos[0], lp.z - WORLD.armory.pos[2]);
    } else {
      armDist = Math.hypot(
        this.position.x - WORLD.armory.pos[0],
        this.position.z - WORLD.armory.pos[2]
      );
    }
    this.nearArmory = !this.isEva && armDist <= WORLD.armory.radius + 1.2;
    if (this.nearArmory && this._armoryCooldown <= 0) {
      this._armoryCooldown = 2.0;
      this.hp = this.maxHp;
      this.shield = this.maxShield;
      if (context.onArmoryResupply) context.onArmoryResupply();
    }

    if (context.playerShipPos) {
      this.nearShip = this.position.distanceTo(context.playerShipPos) <= PLAYER_PHYSICS.interactRange + 1.2;
    } else {
      this.nearShip = false;
    }

    // Jetpack plume VFX
    if (usingJetpack && this.vfxPool) {
      this._plumeTimer -= delta;
      if (this._plumeTimer <= 0) {
        this._plumeTimer = 0.035;
        this.rig.getSocketWorldPosition('SOCKET_Jetpack_Nozzle_L', _vJetL);
        this.rig.getSocketWorldPosition('SOCKET_Jetpack_Nozzle_R', _vJetR);
        this.vfxPool.spawnJetpackPlume(_vJetL, _vJetDir, usingBoost ? 1.3 : 0.85);
        this.vfxPool.spawnJetpackPlume(_vJetR, _vJetDir, usingBoost ? 1.3 : 0.85);
      }
    }

    // Update animated cyan grapple tether strictly from LEFT wrist anchor socket!
    if (this.grappleActive && this.vfxPool) {
      this.rig.getSocketWorldPosition('SOCKET_Grapple_Anchor', _vWristWorld);
      this.vfxPool.updateGrappleTether(true, _vWristWorld, this.grappleAnchor, this.grappleTension);
    }

    // Drive procedural HumanoidAnimator (right arm stays 100% locked while left arm grapples!)
    const s = this.animState;
    s.speed = Math.hypot(this.velocity.x, this.velocity.z);
    s.velocityX = this.velocity.x;
    s.velocityY = this.velocity.y;
    s.velocityZ = this.velocity.z;
    s.moveForward = moveF;
    s.moveRight = moveR;
    s.isSprinting = input.sprint && moveF > 0 && !isADS;
    s.isCrouching = this.isCrouching;
    s.isSliding = this.isSliding;
    s.isGrounded = this.isGrounded;
    s.landingImpact01 = this._landingImpact01;
    s.isJetpacking = usingJetpack;
    s.isFlying = this.isEva && s.speed > 2;
    s.isEVA = this.isEva;
    s.thrustH = Math.hypot(moveF, moveR);
    s.thrustV = moveU;
    s.jetpackFuelPct = this.jetpackFuel / PLAYER_PHYSICS.jetpackMaxFuel;
    s.aimPitch = pitch;
    s.isADS = isADS;
    s.isGrappling = this.grappleActive;
    s.grappleAnchorWorld = this.grappleActive ? this.grappleAnchor : null;
    s.grappleTension = this.grappleTension;
    s.isFiring = Boolean(context.isFiring);
    s.recoilKick = context.recoilKick || 0;
    s.isReloading = Boolean(context.isReloading);
    s.slateOpen = Boolean(context.slateOpen);
    s.hitFlinch = this.hitFlash;
    s.isDead = false;
    this.animator.update(delta, s);

    // Hide character body & head in 1P mode so camera never clips helmet
    const showBody = cameraSys.mode === 'tps';
    this.root.visible = showBody;
    if (this.rig && this.rig.bones && this.rig.bones.head) {
      this.rig.bones.head.visible = showBody;
    }

    // Gentle Spellbreak-style flowing mantle / cape sway driven by speed, jetpack & grapple!
    const mantle = this.model && this.model.userData ? this.model.userData.mantle : null;
    if (Array.isArray(mantle) && mantle.length > 0 && showBody) {
      this._mantleTime += delta * (1.0 + clamp(s.speed / 12.0, 0, 1.8) + (usingJetpack ? 1.4 : 0));
      const energy = clamp(s.speed / 14.0, 0, 1.0)
        + (usingJetpack ? 0.65 : 0)
        + (this.grappleActive ? 0.55 : 0)
        + (this.isSliding ? 0.45 : 0);
      const liftAngle = clamp(energy * 0.48, 0.04, 0.92);
      for (let i = 0; i < mantle.length; i++) {
        const seg = mantle[i];
        if (!seg || !seg.rotation) continue;
        const flutter = Math.sin(this._mantleTime * 5.2 - i * 0.9) * (0.045 + energy * 0.09);
        const sideSway = clamp(this._lateralSpeed * 0.032, -0.22, 0.22) + Math.cos(this._mantleTime * 3.1 - i * 0.6) * 0.04;
        seg.rotation.x = 0.08 + liftAngle * (i === 0 ? 0.8 : 0.45) + flutter;
        seg.rotation.z = (i === 0 ? -0.10 : 0) + sideSway * (i === 0 ? 0.7 : 1.0);
      }
    }

    // FOV punch for boost / grapple sling / crouch-slide / sprint
    const fovBonus = this.grappleActive
      ? 12
      : (this._grappleSlingBonus > 0.25
        ? 9 * this._grappleSlingBonus
        : (usingBoost
          ? 10
          : (this.isSliding
            ? 7.5
            : (input.sprint && moveF > 0 && !this.isEva && !isADS ? 5 : 0))));
    cameraSys.setFovBonus(fovBonus);
  }

  /**
   * Solid multi-sphere body collision using CollisionWorld.resolveSphere(),
   * with gentle step-up over tiny floor lips (<= 0.35m) so boots never snag!
   */
  _resolveWithCollisionWorld() {
    const r = DIMENSIONS.player.radius;
    const cw = this.collisionWorld;
    const opts = { ignoreTags: ['player'], iterations: 4 };
    let grounded = false;

    // 1. Lower torso / boot sphere (with gentle step-up check!)
    _vSphereCenter.set(this.position.x, this.position.y + r, this.position.z);
    const lowRes = cw.resolveSphere(_vSphereCenter, r, null, opts);
    if (lowRes.hit) {
      let stepped = false;
      // If hit is mostly horizontal while indoors on foot (and NOT mag-walking a wall!), try gentle step-up <= 0.35m
      if (!this.isEva && (!this.isMagLocked || this._magUp.y > 0.85) && Math.abs(lowRes.normal.y) < 0.45 && Math.hypot(this.velocity.x, this.velocity.z) > 0.4) {
        _vStepProbe.set(this.position.x, this.position.y + r + STEP_UP_MAX_M, this.position.z);
        _vStepVel.set(0, 0, 0);
        const stepCheck = cw.resolveSphere(_vStepProbe, r * 0.92, _vStepVel, opts);
        if (!stepCheck.hit) {
          this.position.y += STEP_UP_MAX_M * 0.85;
          stepped = true;
          grounded = true;
        }
      }

      if (!stepped) {
        // Apply normal sliding resolution with velocity projection!
        _vSphereCenter.set(this.position.x, this.position.y + r, this.position.z);
        const res = cw.resolveSphere(_vSphereCenter, r, this.velocity, opts);
        this.position.x = _vSphereCenter.x;
        this.position.y = _vSphereCenter.y - r;
        this.position.z = _vSphereCenter.z;
        for (let i = 0; i < res.hits.length; i++) {
          if (res.hits[i].normal.y > 0.55) {
            grounded = true;
          }
        }
      }
    }

    // 2. Upper chest/head sphere (prevents head clipping through ceilings, decks, or Dreadnought hulls!)
    const upperY = this.isSliding ? 0.72 : (this.isCrouching ? 0.96 : 1.38);
    _vSphereCenter.set(this.position.x, this.position.y + upperY, this.position.z);
    const hiRes = cw.resolveSphere(_vSphereCenter, r * 0.96, this.velocity, opts);
    if (hiRes.hit) {
      this.position.x = _vSphereCenter.x;
      this.position.y = _vSphereCenter.y - upperY;
      this.position.z = _vSphereCenter.z;
    }

    // 3. Hangar floor safety probe (in carrier local space if flying!) so ground contact feels rock solid!
    if (this.isMagLocked) {
      this.isGrounded = true;
    } else if (!this.isEva) {
      const h = WORLD.hangar;
      if (this._armoryLocalFn) {
        const lp = this._armoryLocalFn(this.position);
        if (lp.z <= h.launchGateZ + 0.5 && lp.y <= h.floorY + 0.08 && this.velocity.y <= 0.15) {
          grounded = true;
        }
      } else if (this.position.z <= h.launchGateZ + 0.5 && this.position.y <= h.floorY + 0.06 && this.velocity.y <= 0.1) {
        this.position.y = Math.max(this.position.y, h.floorY);
        if (this.velocity.y < 0) this.velocity.y = 0;
        grounded = true;
      }
      this.isGrounded = grounded;
    } else {
      this.isGrounded = false;
    }

    // Soft outer space sphere clamp so player stays near the action
    const distSq = this.position.lengthSq();
    const maxR = WORLD.playBoundsRadius;
    if (distSq > maxR * maxR) {
      this.position.setLength(maxR);
      this.velocity.multiplyScalar(-0.2);
    }
  }

  /**
   * Legacy fallback collision if CollisionWorld hasn't been bound yet.
   */
  _resolveCollisions(covers) {
    const h = WORLD.hangar;
    const r = DIMENSIONS.player.radius;

    // Inside hangar bounds (open +Z launch gate lets you walk/fly straight into space!)
    if (this.position.z < h.launchGateZ + 0.3 && this.position.y <= h.ceilingY + 0.5) {
      // Floor
      if (this.position.y < h.floorY) {
        this.position.y = h.floorY;
        if (this.velocity.y < 0) this.velocity.y = 0;
        this.isGrounded = true;
      } else if (this.position.y > h.floorY + 0.08) {
        this.isGrounded = false;
      }

      // Ceiling
      const headH = DIMENSIONS.player.height;
      if (this.position.y + headH > h.ceilingY) {
        this.position.y = h.ceilingY - headH;
        if (this.velocity.y > 0) this.velocity.y = 0;
      }

      // Left / right / rear bulkheads
      if (this.position.x < h.minX + r) { this.position.x = h.minX + r; this.velocity.x = Math.max(0, this.velocity.x); }
      if (this.position.x > h.maxX - r) { this.position.x = h.maxX - r; this.velocity.x = Math.min(0, this.velocity.x); }
      if (this.position.z < h.minZ + r) { this.position.z = h.minZ + r; this.velocity.z = Math.max(0, this.velocity.z); }

      // Launch gate side walls outside the central 26m opening
      if (this.position.z > h.launchGateZ - r - 0.5 && Math.abs(this.position.x) > h.launchGateWidth * 0.5 - r) {
        this.position.z = h.launchGateZ - r - 0.5;
        this.velocity.z = Math.min(0, this.velocity.z);
      }

      // Hangar tactical cover crates (with gentle step-up <= 0.35m)
      for (let i = 0; i < covers.length; i++) {
        const c = covers[i];
        const minX = c.pos[0] - c.size[0] * 0.5 - r;
        const maxX = c.pos[0] + c.size[0] * 0.5 + r;
        const topY = c.pos[1] + c.size[1] * 0.5;
        const minZ = c.pos[2] - c.size[2] * 0.5 - r;
        const maxZ = c.pos[2] + c.size[2] * 0.5 + r;

        if (this.position.x > minX && this.position.x < maxX && this.position.z > minZ && this.position.z < maxZ) {
          if (this.position.y >= topY - STEP_UP_MAX_M && this.velocity.y <= 0) {
            this.position.y = topY;
            this.velocity.y = 0;
            this.isGrounded = true;
          } else if (this.position.y < topY - 0.2) {
            const dxL = this.position.x - minX;
            const dxR = maxX - this.position.x;
            const dzB = this.position.z - minZ;
            const dzF = maxZ - this.position.z;
            const m = Math.min(dxL, dxR, dzB, dzF);
            if (m === dxL) { this.position.x = minX; this.velocity.x = Math.min(0, this.velocity.x); }
            else if (m === dxR) { this.position.x = maxX; this.velocity.x = Math.max(0, this.velocity.x); }
            else if (m === dzB) { this.position.z = minZ; this.velocity.z = Math.min(0, this.velocity.z); }
            else { this.position.z = maxZ; this.velocity.z = Math.max(0, this.velocity.z); }
          }
        }
      }
    }

    // Soft outer space sphere clamp so player stays near the action
    const distSq = this.position.lengthSq();
    const maxR = WORLD.playBoundsRadius;
    if (distSq > maxR * maxR) {
      this.position.setLength(maxR);
      this.velocity.multiplyScalar(-0.2);
    }
  }
}
