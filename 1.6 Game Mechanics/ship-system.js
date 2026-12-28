/**
 * Space Attack 3JS — Viper-Mk4 Personal Ships & Live 100-pt Power Triangle
 * Module: 1.6 Game Mechanics / ship-system.js
 *
 * Pass 4A — True Star Wars Battlefront II Starfighter Flight:
 *  - NO sideways strafing (A/D do NOT translate left/right!) and NO backwards reversing!
 *  - W smoothly increases forward throttle (minForwardSpeed = 14 m/s -> cruiseSpeed = 58 m/s * powerSpeedMult)
 *  - Shift Afterburner surges smoothly to ~96 m/s * powerSpeedMult
 *  - S brakes smoothly down to minForwardSpeed (never < 0 reverse!)
 *  - A/D cleanly roll/bank (±rollRate) while subtly carving yaw into the turn
 *  - Mouse X/Y smoothly steer pitch & yaw with natural auto-banking into turns
 *  - Ship-locked local-space exhaustCone & exhaustCore inside thrusterL/thrusterR (ZERO detached world cones!)
 *  - Solid CollisionWorld hull collision on all 4 ships & solid raycast blocking for twin weak nose guns
 */

import * as THREE from '../vendor/three.module.js';
import {
  DIMENSIONS,
  PALETTE,
  SHIP_FRONT_GUN,
  SHIP_POWER,
  WORLD,
  computeShipStats,
} from '../1.1 Universal Contracts/constants.js';
import { EVENTS } from '../1.1 Universal Contracts/event-bus.js';
import { createPersonalShipModel } from '../1.3 3D Models/models-ships.js';
import { mergeStaticByMaterial } from '../1.3 3D Models/mesh-optimizer.js';
import { animatePersonalShip } from '../1.4 Rigs & Animations/animator-vehicles.js';

const _vFwd = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vDesiredVel = new THREE.Vector3();
const _vMuzzle = new THREE.Vector3();
const _vAim = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vEndPos = new THREE.Vector3();
const _vNormal = new THREE.Vector3(0, 1, 0);
const _cBoostCore = new THREE.Color('#f0f9ff');
const _cBoostOuter = new THREE.Color('#67e8f9');
const _cIdleOuter = new THREE.Color();

// BF2 starfighter flight tuning constants
const BF2_FLIGHT = Object.freeze({
  minForwardSpeed: 14.0,     // m/s minimum forward patrol speed (never < 0!)
  baseCruiseSpeed: 58.0,     // m/s cruise speed at speedMult = 1.0
  baseBoostSpeed: 96.0,      // m/s afterburner speed at speedMult = 1.0
  throttleAccelRate: 0.85,   // 1/s when holding W
  throttleBrakeRate: 1.05,   // 1/s when holding S
  rollAngleMaxRad: 1.08,     // ~62 deg max bank angle
  keyRollTargetRad: 0.88,    // ~50 deg A/D crisp fighter roll
  carveYawRateRad: 0.78,     // Subtle yaw carve into A/D bank turn
  mouseYawSens: 0.0021,      // Smooth yaw aim-steering
  mousePitchSens: 0.0018,    // Smooth pitch aim-steering
  pitchLimitRad: 1.22,       // ~70 deg pitch limit
  takeoffRampSec: 0.45,      // Smooth launch spool from pad
  outerArenaRadius: 480.0,   // Wide flight envelope around distant enemy motherships
});

// Shared unit-length local exhaust geometries (base at z=0, apex straight aft at z=-1!)
let _sharedExhaustOuterGeo = null;
let _sharedExhaustCoreGeo = null;

function getExhaustGeos() {
  if (!_sharedExhaustOuterGeo) {
    _sharedExhaustOuterGeo = new THREE.ConeGeometry(0.30, 1.0, 12, 1, true);
    _sharedExhaustOuterGeo.rotateX(-Math.PI / 2);
    _sharedExhaustOuterGeo.translate(0, 0, -0.5);
  }
  if (!_sharedExhaustCoreGeo) {
    _sharedExhaustCoreGeo = new THREE.ConeGeometry(0.16, 1.0, 10, 1, false);
    _sharedExhaustCoreGeo.rotateX(-Math.PI / 2);
    _sharedExhaustCoreGeo.translate(0, 0, -0.5);
  }
  return { outer: _sharedExhaustOuterGeo, core: _sharedExhaustCoreGeo };
}

function ensureLocalExhaust(thruster, accentColor) {
  if (!thruster) return null;
  thruster.userData.noMerge = true;

  // Hide legacy shared-material plume mesh so only our per-ship local cones render
  for (let i = 0; i < thruster.children.length; i++) {
    const ch = thruster.children[i];
    if (ch && ch.isMesh && /plume/i.test(ch.name) && ch.name !== 'exhaustCone' && ch.name !== 'exhaustCore') {
      ch.visible = false;
    }
  }

  let cone = thruster.getObjectByName('exhaustCone');
  let core = thruster.getObjectByName('exhaustCore');
  const geos = getExhaustGeos();

  if (!cone) {
    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(accentColor || PALETTE.vanguard.cyan),
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    cone = new THREE.Mesh(geos.outer, outerMat);
    cone.name = 'exhaustCone';
    cone.position.set(0, 0, 0);
    cone.rotation.set(0, 0, 0);
    cone.userData.noMerge = true;
    thruster.add(cone);
  }

  if (!core) {
    const coreMat = new THREE.MeshBasicMaterial({
      color: _cBoostCore.clone(),
      transparent: true,
      opacity: 0.90,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    core = new THREE.Mesh(geos.core, coreMat);
    core.name = 'exhaustCore';
    core.position.set(0, 0, 0);
    core.rotation.set(0, 0, 0);
    core.userData.noMerge = true;
    thruster.add(core);
  }

  return {
    cone,
    core,
    baseColor: new THREE.Color(accentColor || PALETTE.vanguard.cyan),
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function dampAlpha(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

function isBlockingSolidHit(cwHit) {
  if (!cwHit || !cwHit.hit) return false;
  const m = cwHit.meta;
  if (m && (m.targetType === 'enemy_core' || m.targetType === 'shield_gen' || m.targetType === 'dart' || m.targetType === 'soldier' || m.targetType === 'turret' || m.targetType === 'limpet')) {
    return false;
  }
  return Boolean(cwHit.isWall !== false);
}

export class ShipSystem {
  constructor(deps = {}) {
    this.scene = deps.scene || null;
    this.materials = deps.materials || null;
    this.vfxPool = deps.vfxPool || null;
    this.audioSynth = deps.audioSynth || null;
    this.eventBus = deps.eventBus || null;
    this.gadgetSystem = deps.gadgetSystem || null;
    this.collisionWorld = deps.collisionWorld || null;

    // 100-pt Power Triangle state
    this.power = computeShipStats(34, 33, 33);

    // BF2 Starfighter flight envelope & live telemetry
    this.minSpeed = BF2_FLIGHT.minForwardSpeed;
    this.cruiseSpeed = BF2_FLIGHT.baseCruiseSpeed;
    this.maxSpeed = BF2_FLIGHT.baseCruiseSpeed;
    this.boostSpeed = BF2_FLIGHT.baseBoostSpeed;
    this.throttle01 = 0;
    this.speed = 0;
    this.isBoosting = false;
    this.boosting = false; // Backward-compat alias for main.js/HUD
    this._boost01 = 0;
    this._takeoffBlend = 0;
    this._smoothMouseDx = 0;
    this._smoothMouseDy = 0;
    this._animTime = 0;
    this._syncSpeedEnvelope();

    // 4 Viper-Mk4 ships matching launchPads
    this.ships = [];
    const colors = [
      PALETTE.vanguard.cyan,
      PALETTE.bots.KNOX_1,
      PALETTE.bots.LYRA_2,
      PALETTE.bots.ORIN_3,
    ];

    WORLD.launchPads.forEach((pad, idx) => {
      // Logical root faces -Z so chase cam looks straight over the nose; visual rotated PI!
      const root = new THREE.Group();
      root.name = `viper_${pad.id}`;
      root.position.set(pad.pos[0], pad.pos[1] + 0.35, pad.pos[2]);
      root.rotation.order = 'YXZ';
      root.rotation.y = Math.PI; // Nose faces +Z straight out the launch gate!

      const accentColor = colors[idx] || PALETTE.vanguard.cyan;
      const visual = createPersonalShipModel(this.materials, accentColor);
      visual.rotation.y = Math.PI;
      root.add(visual);

      const cockpitAnchor = visual.getObjectByName('cockpitSeat');
      const muzzleLeft = visual.getObjectByName('muzzleLeft');
      const muzzleRight = visual.getObjectByName('muzzleRight');
      const thrusterL = visual.getObjectByName('thrusterL') || visual.getObjectByName('nozzleL') || null;
      const thrusterR = visual.getObjectByName('thrusterR') || visual.getObjectByName('nozzleR') || null;

      // Mark animated anchors non-mergeable before static material merge!
      [cockpitAnchor, muzzleLeft, muzzleRight, thrusterL, thrusterR].forEach((n) => {
        if (n) n.userData.noMerge = true;
      });
      mergeStaticByMaterial(visual, {
        namePrefix: `viperStatic_${pad.id}`,
        extraSkipNames: /cockpit|canopy|muzzle|thruster|nozzle|plume|exhaust|machDiamond|machRing|led|hud|shield|gear|wingTip|stabilizer|aileron|flap|canard/i,
      });

      // Attach dedicated ship-locked local-space exhaust cones straight aft inside thrusterL/R!
      const exhaustL = ensureLocalExhaust(thrusterL, accentColor);
      const exhaustR = ensureLocalExhaust(thrusterR, accentColor);

      if (this.scene) this.scene.add(root);

      this.ships.push({
        id: pad.id,
        ownerId: pad.ownerId,
        accentColor,
        root,
        visual,
        cockpitAnchor,
        muzzleLeft,
        muzzleRight,
        thrusterL,
        thrusterR,
        exhaustL,
        exhaustR,
        padPos: new THREE.Vector3(pad.pos[0], pad.pos[1] + 0.35, pad.pos[2]),
        velocity: new THREE.Vector3(),
        yaw: Math.PI, // Facing +Z out launch gate
        pitch: 0,
        bank: 0,
        bankVel: 0,
        isLanded: true,
        isOccupied: false,
      });
    });

    this.playerShip = this.ships[0];
    this.piloted = false;

    // Player ship vitals & guns
    this.hull = this.power.maxHull;
    this.maxHull = this.power.maxHull;
    this.shield = this.power.maxShield;
    this.maxShield = this.power.maxShield;
    this._shieldDelay = 0;

    this.gunHeat = 0;
    this.overheated = false;
    this._fireCooldown = 0;
    this._muzzleToggle = false;
    this._shipColliders = [];
    this._raycaster = new THREE.Raycaster();
  }

  _syncSpeedEnvelope() {
    const speedMult = this.power.maxSpeed / Math.max(1, SHIP_POWER.baseSpeed);
    this.minSpeed = BF2_FLIGHT.minForwardSpeed;
    this.cruiseSpeed = Number((BF2_FLIGHT.baseCruiseSpeed * speedMult).toFixed(2));
    this.maxSpeed = this.cruiseSpeed;
    this.boostSpeed = Number((BF2_FLIGHT.baseBoostSpeed * speedMult).toFixed(2));
  }

  getPowerStats() {
    return {
      ...this.power,
      minSpeed: this.minSpeed,
      cruiseSpeed: this.cruiseSpeed,
      maxSpeed: this.maxSpeed,
      boostSpeed: this.boostSpeed,
      throttle01: this.throttle01,
      isBoosting: this.isBoosting,
      speed: this.speed,
    };
  }

  getState() {
    return {
      piloted: this.piloted,
      speed: this.speed,
      throttle01: this.throttle01,
      isBoosting: this.isBoosting,
      boosting: this.boosting,
      minSpeed: this.minSpeed,
      maxSpeed: this.maxSpeed,
      cruiseSpeed: this.cruiseSpeed,
      boostSpeed: this.boostSpeed,
      hull: this.hull,
      maxHull: this.maxHull,
      shield: this.shield,
      maxShield: this.maxShield,
      gunHeat: this.gunHeat,
      overheated: this.overheated,
      power: { ...this.power },
    };
  }

  /**
   * Attaches the unified CollisionWorld for solid hull bounce/slide, nose-gun wall blocking,
   * and registers solid dynamic collision spheres on ALL 4 Viper-Mk4 ships (Pads 1–4)!
   */
  setCollisionWorld(cw) {
    if (this.collisionWorld && this._shipColliders.length > 0) {
      for (const col of this._shipColliders) {
        this.collisionWorld.removeCollider(col);
      }
      this._shipColliders.length = 0;
    }
    this.collisionWorld = cw || null;
    if (!this.collisionWorld) return;

    const r = DIMENSIONS.viperMk4.collisionRadius || 3.1;
    for (const s of this.ships) {
      const col = this.collisionWorld.addDynamicSphere(s.root, [0, 1.15, 0], r, {
        id: `ship_col_${s.id}`,
        tag: s.ownerId === 'player' ? 'player_ship' : 'ship',
        owner: s.root,
        blocksMovement: true,
        blocksBullets: false,
        blocksSight: false,
      });
      this._shipColliders.push(col);
    }
  }

  reset() {
    this.piloted = false;
    this.power = computeShipStats(34, 33, 33);
    this._syncSpeedEnvelope();
    this.maxHull = this.power.maxHull;
    this.hull = this.maxHull;
    this.maxShield = this.power.maxShield;
    this.shield = this.maxShield;
    this._shieldDelay = 0;
    this.gunHeat = 0;
    this.overheated = false;
    this._fireCooldown = 0;
    this.throttle01 = 0;
    this.speed = 0;
    this.isBoosting = false;
    this.boosting = false;
    this._boost01 = 0;
    this._takeoffBlend = 0;
    this._smoothMouseDx = 0;
    this._smoothMouseDy = 0;

    for (const s of this.ships) {
      s.root.position.copy(s.padPos);
      s.root.rotation.set(0, Math.PI, 0, 'YXZ');
      s.velocity.set(0, 0, 0);
      s.yaw = Math.PI;
      s.pitch = 0;
      s.bank = 0;
      s.bankVel = 0;
      s.isLanded = true;
      s.isOccupied = false;
      this._updateLocalExhaust(s, 0, 0, 34, true, false);
    }
  }

  setPower(rawSpd, rawShd, rawGun) {
    const prevMaxShield = this.maxShield;
    this.power = computeShipStats(rawSpd, rawShd, rawGun);
    this._syncSpeedEnvelope();
    this.maxShield = this.power.maxShield;
    this.maxHull = this.power.maxHull;
    if (this.maxShield > prevMaxShield) {
      this.shield = Math.min(this.maxShield, this.shield + (this.maxShield - prevMaxShield) * 0.65);
    } else {
      this.shield = Math.min(this.maxShield, this.shield);
    }
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.SHIP_POWER_CHANGED, { ...this.power });
    }
    return this.power;
  }

  nudgePower(statKey, delta) {
    let { pSpd, pShd, pGun } = this.power;
    const half = Math.round(delta / 2);
    if (statKey === 'spd') {
      pSpd += delta;
      pShd -= half;
      pGun -= (delta - half);
    } else if (statKey === 'shd') {
      pShd += delta;
      pSpd -= half;
      pGun -= (delta - half);
    } else if (statKey === 'gun') {
      pGun += delta;
      pSpd -= half;
      pShd -= (delta - half);
    }
    return this.setPower(pSpd, pShd, pGun);
  }

  applyPreset(presetId) {
    const preset = SHIP_POWER.presets.find((p) => p.id === presetId);
    if (!preset) return this.power;
    return this.setPower(preset.pSpd, preset.pShd, preset.pGun);
  }

  boardPlayerShip() {
    this.piloted = true;
    const s = this.playerShip;
    s.isOccupied = true;
    s.isLanded = false;
    this.throttle01 = 0.25;
    this.speed = Math.max(0, s.velocity.length());
    this._takeoffBlend = 0;
    this._boost01 = 0;
    this.isBoosting = false;
    this.boosting = false;
    this._smoothMouseDx = 0;
    this._smoothMouseDy = 0;
    if (this.audioSynth) this.audioSynth.setEvaMuffled(false);
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.SHIP_ENTERED, { shipId: s.id, padId: 'pad_1' });
    }
    return s;
  }

  exitPlayerShip() {
    if (!this.piloted) return null;
    this.piloted = false;
    const s = this.playerShip;
    s.isOccupied = false;
    this.throttle01 = 0;
    this.isBoosting = false;
    this.boosting = false;
    this._boost01 = 0;
    this._takeoffBlend = 0;
    this._smoothMouseDx = 0;
    this._smoothMouseDy = 0;

    // Land gently if close to floor inside hangar
    if (s.root.position.z < WORLD.hangar.launchGateZ && s.root.position.y < 3.0) {
      s.root.position.y = 0.35;
      s.velocity.set(0, 0, 0);
      this.speed = 0;
      s.pitch = 0;
      s.bank = 0;
      s.bankVel = 0;
      s.isLanded = true;
    }

    // Spawn player beside cockpit port wing safely
    _vRight.set(Math.cos(s.yaw), 0, -Math.sin(s.yaw)).normalize();
    const exitPos = s.root.position.clone().addScaledVector(_vRight, -3.8);
    if (exitPos.z < WORLD.hangar.launchGateZ) {
      exitPos.y = Math.max(0, exitPos.y - 0.3);
      exitPos.x = clamp(exitPos.x, WORLD.hangar.minX + 1.5, WORLD.hangar.maxX - 1.5);
    }

    if (this.eventBus) {
      this.eventBus.emit(EVENTS.SHIP_EXITED, {
        shipId: s.id,
        pos: [exitPos.x, exitPos.y, exitPos.z],
      });
    }
    return exitPos;
  }

  takeDamage(amount) {
    if (!this.piloted || amount <= 0) return false;
    this._shieldDelay = this.power.shieldRegenDelaySec;
    let rem = amount;
    if (this.shield > 0) {
      const abs = Math.min(this.shield, rem);
      this.shield -= abs;
      rem -= abs;
      if (this.shield <= 0 && this.audioSynth) this.audioSynth.playShieldBreak();
    }
    if (rem > 0) {
      this.hull = Math.max(0, this.hull - rem);
    }
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.SHIP_DAMAGED, { amount, hull: this.hull, shield: this.shield });
    }
    // Emergency eject at 0 hull (repair back on pad!)
    if (this.hull <= 0) {
      this.hull = Math.round(this.maxHull * 0.4);
      this.shield = Math.round(this.maxShield * 0.25);
      return true;
    }
    return false;
  }

  update(dt, input, cameraSys, ctx = {}) {
    const delta = Math.max(0, Math.min(dt || 0, 0.05));
    this._animTime += delta;
    this._syncSpeedEnvelope();

    // Shield regen
    if (this._shieldDelay > 0) {
      this._shieldDelay -= delta;
    } else if (this.shield < this.maxShield) {
      this.shield = Math.min(this.maxShield, this.shield + this.power.shieldRegenPerSec * delta);
    }

    // Gun capacitor cooling (scaled by P_gun)
    if (this._fireCooldown > 0) this._fireCooldown = Math.max(0, this._fireCooldown - delta);
    const coolRate = SHIP_FRONT_GUN.coolRatePerSec * this.power.gunCoolMult;
    this.gunHeat = Math.max(0, this.gunHeat - coolRate * delta);
    if (this.overheated && this.gunHeat <= 22) this.overheated = false;

    const s = this.playerShip;

    if (this.piloted) {
      const turnMult = this.power.turnRateRad / 2.2;
      const mouseDx = Number(input.mouseDx) || 0;
      const mouseDy = Number(input.mouseDy) || 0;

      // Smooth mouse deltas so pitch/yaw & auto-bank feel silky like Star Wars Battlefront II
      const mAlpha = dampAlpha(18.0, delta);
      this._smoothMouseDx += (mouseDx - this._smoothMouseDx) * mAlpha;
      this._smoothMouseDy += (mouseDy - this._smoothMouseDy) * mAlpha;

      // A/D roll/bank input (+1 = roll LEFT, -1 = roll RIGHT) — NO sideways strafing!
      const rollIn = (input.left ? 1 : 0) - (input.right ? 1 : 0);

      // Mouse X/Y aim-steers yaw & pitch + subtle carved yaw from A/D banking
      s.yaw -= mouseDx * BF2_FLIGHT.mouseYawSens * turnMult;
      s.yaw += rollIn * BF2_FLIGHT.carveYawRateRad * turnMult * delta;
      s.pitch = clamp(
        s.pitch - mouseDy * BF2_FLIGHT.mousePitchSens * turnMult,
        -BF2_FLIGHT.pitchLimitRad,
        BF2_FLIGHT.pitchLimitRad
      );

      // W increases forward throttle smoothly, S brakes down to minForwardSpeed (NEVER reverses!)
      const throttleUp = Boolean(input.forward);
      const braking = Boolean(input.back);
      if (throttleUp) {
        this.throttle01 = clamp(this.throttle01 + BF2_FLIGHT.throttleAccelRate * delta, 0, 1);
      } else if (braking) {
        this.throttle01 = clamp(this.throttle01 - BF2_FLIGHT.throttleBrakeRate * delta, 0, 1);
      }

      // Shift Afterburner surges smoothly to ~96 m/s * powerSpeedMult
      this.isBoosting = Boolean(input.sprint && !braking);
      this.boosting = this.isBoosting;
      if (this.isBoosting) {
        this.throttle01 = clamp(this.throttle01 + 0.55 * delta, 0, 1);
      }
      this._boost01 += ((this.isBoosting ? 1 : 0) - this._boost01) * dampAlpha(5.2, delta);

      // Smooth takeoff ramp from launch pad so frame 1 doesn't jerk instantaneously
      this._takeoffBlend = Math.min(1, this._takeoffBlend + delta / BF2_FLIGHT.takeoffRampSec);
      const minSpdNow = this.minSpeed * this._takeoffBlend;

      // Pure forward speed envelope strictly in [minSpeed, boostSpeed] (never < 0!)
      const baseTarget = this.minSpeed + (this.cruiseSpeed - this.minSpeed) * this.throttle01;
      const targetSpeed = baseTarget + (this.boostSpeed - baseTarget) * this._boost01;
      const spdRate = this.isBoosting ? 3.5 : (braking ? 3.8 : 2.5);
      this.speed += (targetSpeed - this.speed) * dampAlpha(spdRate, delta);
      this.speed = clamp(this.speed, minSpdNow, this.boostSpeed * 1.04);

      // Spring-damped banking: crisp A/D roll + natural automatic bank into horizontal mouse turns!
      const autoBank = clamp(-this._smoothMouseDx * 0.032, -0.62, 0.62);
      const targetBank = clamp(
        rollIn * BF2_FLIGHT.keyRollTargetRad + autoBank,
        -BF2_FLIGHT.rollAngleMaxRad,
        BF2_FLIGHT.rollAngleMaxRad
      );
      const kB = rollIn !== 0 ? 52.0 : 40.0;
      const dB = 10.5;
      s.bankVel += (kB * (targetBank - s.bank) - dB * s.bankVel) * delta;
      s.bank = clamp(s.bank + s.bankVel * delta, -1.16, 1.16);

      // Apply orientation & compute pure forward thrust vector (ZERO sideways strafing!)
      s.root.rotation.set(s.pitch, s.yaw, s.bank, 'YXZ');
      _vFwd.set(0, 0, -1).applyQuaternion(s.root.quaternion).normalize();

      // Carve velocity cleanly along the nose direction with silky high-speed turn inertia
      _vDesiredVel.copy(_vFwd).multiplyScalar(this.speed);
      s.velocity.lerp(_vDesiredVel, dampAlpha(6.8, delta));
      if (s.velocity.dot(_vFwd) < 0) {
        s.velocity.copy(_vDesiredVel);
      }

      s.root.position.addScaledVector(s.velocity, delta);

      // Solid CollisionWorld hull collision (bounce/slide off Mothership walls, Dreadnought armor & asteroids!)
      const shipRadius = DIMENSIONS.viperMk4.collisionRadius || 3.1;
      if (this.collisionWorld) {
        const res = this.collisionWorld.resolveSphere(s.root.position, shipRadius, s.velocity, {
          ignoreTags: ['player_ship'],
          bounce: 0.28,
          iterations: 4,
        });
        if (res.hit && this.vfxPool) {
          const hitSpd = s.velocity.length();
          if (hitSpd > 8.0 && res.hits.length > 0 && cameraSys.addShake) {
            cameraSys.addShake(clamp(hitSpd / 55, 0.14, 0.55));
            if (this.vfxPool.spawnImpactSpark) {
              this.vfxPool.spawnImpactSpark(res.hits[0].point, res.normal, '#38bdf8');
            }
          }
        }
      } else {
        // Fallback hangar box bounds
        const h = WORLD.hangar;
        if (s.root.position.z < h.launchGateZ - 1.5) {
          s.root.position.x = clamp(s.root.position.x, h.minX + 3.2, h.maxX - 3.2);
          s.root.position.y = clamp(s.root.position.y, 0.55, h.ceilingY - 2.6);
          s.root.position.z = Math.max(s.root.position.z, h.minZ + 3.6);
        }
      }

      // Outer arena soft bounds (large enough to circle distant Enemy Motherships!)
      const maxR = Math.max(WORLD.playBoundsRadius, BF2_FLIGHT.outerArenaRadius);
      if (s.root.position.lengthSq() > maxR * maxR) {
        s.root.position.setLength(maxR);
        // Gently turn velocity inward instead of reversing
        s.velocity.multiplyScalar(0.5);
      }

      // Sync camera yaw/pitch so exiting ship feels seamless
      const speedNorm = clamp((this.speed - this.minSpeed) / Math.max(1, this.cruiseSpeed - this.minSpeed), 0, 1);
      cameraSys.yaw = s.yaw;
      cameraSys.pitch = s.pitch;
      cameraSys.setFovBonus(this._boost01 * 14.5 + speedNorm * 5.0);

      // Twin nose cannons (weak vs cores: 0.5x coreMult!)
      if (input.firing && !this.overheated && this._fireCooldown <= 0) {
        this._fireShipGuns(cameraSys, ctx.targetables || [], ctx.onHitEntity);
      }

      animatePersonalShip(s.visual, delta, {
        isLanded: false,
        isOccupied: true,
        isBoosting: this.isBoosting,
        speed: this.speed,
        throttle: this.throttle01,
        powerSpeed: this.power.pSpd,
        strafeInput: -rollIn,
        rollInput: rollIn,
        pitchInput: clamp(-this._smoothMouseDy * 0.035, -1.0, 1.0),
        turnRate: clamp(-this._smoothMouseDx * 0.04, -1.2, 1.2),
        shieldPct: this.shield / Math.max(1, this.maxShield),
      });

      // Ship-locked local-space exhaust cones straight aft inside thrusterL/thrusterR!
      // (Replaces detached world-space vfxPool.spawnAfterburnerCone!)
      this._updateLocalExhaust(s, this.throttle01, this._boost01, this.power.pSpd, false, true);
    } else {
      this.isBoosting = false;
      this.boosting = false;
      this._boost01 = 0;

      // Idle parked ships gently hover on their pads with subtle pilot-light exhaust
      for (const ship of this.ships) {
        animatePersonalShip(ship.visual, delta, {
          isLanded: ship.isLanded,
          isOccupied: ship.isOccupied,
          speed: ship.velocity.length(),
          throttle: 0,
          powerSpeed: 34,
        });
        this._updateLocalExhaust(ship, 0, 0, 34, ship.isLanded, ship.isOccupied);
      }
    }
  }

  /**
   * Scales and tints ship-locked local-space exhaustCone & exhaustCore strictly along
   * each nozzle's straight-aft (-Z) local axis — zero world-space drift ever!
   */
  _updateLocalExhaust(ship, throttle01, boost01, powerSpeed, isLanded, isOccupied) {
    // Keep thruster sockets un-distorted so animatePersonalShip never double-scales plumes
    if (ship.thrusterL) ship.thrusterL.scale.set(1, 1, 1);
    if (ship.thrusterR) ship.thrusterR.scale.set(1, 1, 1);

    // Gracefully attach local cones lazily if missing
    if (ship.thrusterL && !ship.exhaustL) {
      ship.exhaustL = ensureLocalExhaust(ship.thrusterL, ship.accentColor);
    }
    if (ship.thrusterR && !ship.exhaustR) {
      ship.exhaustR = ensureLocalExhaust(ship.thrusterR, ship.accentColor);
    }

    const pSpdNorm = clamp((powerSpeed - SHIP_POWER.MIN) / (SHIP_POWER.MAX - SHIP_POWER.MIN), 0, 1);
    const powerMult = 0.75 + pSpdNorm * 0.65;
    const t = this._animTime;

    const pairs = [
      { ex: ship.exhaustL, phase: 0.0 },
      { ex: ship.exhaustR, phase: 1.7 },
    ];

    for (let i = 0; i < pairs.length; i++) {
      const ex = pairs[i].ex;
      if (!ex || !ex.cone || !ex.core) continue;

      const flicker = 0.94 + Math.sin(t * 44.0 + pairs[i].phase) * 0.06;
      let outerLen;
      let outerRad;
      let outerOpacity;
      let coreOpacity;

      if (isLanded && !isOccupied) {
        // Calm docked idle pilot glow
        outerLen = 0.42 * flicker;
        outerRad = 0.56;
        outerOpacity = 0.24;
        coreOpacity = 0.36;
      } else {
        outerLen = (1.15 + throttle01 * 2.15 + boost01 * 2.85) * powerMult * flicker;
        outerRad = clamp(0.76 + throttle01 * 0.24 + boost01 * 0.34, 0.65, 1.48) * (0.90 + pSpdNorm * 0.16);
        outerOpacity = clamp(0.34 + throttle01 * 0.30 + boost01 * 0.26, 0.20, 0.90);
        coreOpacity = clamp(0.48 + throttle01 * 0.28 + boost01 * 0.24, 0.24, 0.98);
      }

      const coreLen = outerLen * (0.64 + boost01 * 0.12);
      const coreRad = outerRad * (0.68 + boost01 * 0.15);

      ex.cone.scale.set(outerRad, outerRad, outerLen);
      ex.core.scale.set(coreRad, coreRad, coreLen);

      if (ex.cone.material) {
        _cIdleOuter.copy(ex.baseColor).lerp(_cBoostOuter, clamp(boost01 * 0.85 + pSpdNorm * 0.25, 0, 1));
        ex.cone.material.color.copy(_cIdleOuter);
        ex.cone.material.opacity = outerOpacity;
      }
      if (ex.core.material) {
        ex.core.material.color.copy(_cBoostCore);
        ex.core.material.opacity = coreOpacity;
      }
    }
  }

  _fireShipGuns(cameraSys, targetables, onHitEntity) {
    const s = this.playerShip;
    this._fireCooldown = 1 / this.power.gunFireRate;
    this.gunHeat = Math.min(100, this.gunHeat + SHIP_FRONT_GUN.heatPerShot * this.power.gunHeatMult);
    if (this.gunHeat >= 100) this.overheated = true;

    this._muzzleToggle = !this._muzzleToggle;
    const muzzleObj = this._muzzleToggle ? s.muzzleLeft : s.muzzleRight;
    if (muzzleObj) {
      muzzleObj.getWorldPosition(_vMuzzle);
    } else {
      _vMuzzle.copy(s.root.position);
    }

    cameraSys.getAimPoint(targetables, SHIP_FRONT_GUN.range, _vAim);
    _vDir.subVectors(_vAim, _vMuzzle).normalize();

    if (this.vfxPool) {
      this.vfxPool.spawnMuzzleFlash(_vMuzzle, _vDir, SHIP_FRONT_GUN.color, 1.15);
    }
    if (this.audioSynth) {
      this.audioSynth.playWeaponShot('ship_front_gun');
    }

    // 1. Solid CollisionWorld raycast blocking (walls, armor, asteroids!)
    let wallDist = SHIP_FRONT_GUN.range;
    let wallHit = null;
    if (this.collisionWorld) {
      const cwRes = this.collisionWorld.raycast(_vMuzzle, _vDir, SHIP_FRONT_GUN.range, {
        ignoreTags: ['player_ship'],
        channel: 'bullet',
        ignoreInside: true,
      });
      if (isBlockingSolidHit(cwRes)) {
        wallDist = cwRes.distance;
        wallHit = cwRes;
      }
    }

    // 2. Damageable targetables raycast
    this._raycaster.set(_vMuzzle, _vDir);
    this._raycaster.near = 0.5;
    this._raycaster.far = SHIP_FRONT_GUN.range;
    const hits = targetables.length > 0 ? this._raycaster.intersectObjects(targetables, true) : [];
    const entityHit = hits.length > 0 ? hits[0] : null;
    const entityDist = entityHit ? entityHit.distance : Infinity;

    if (wallHit && wallDist < entityDist - 0.12) {
      _vEndPos.copy(wallHit.point);
      if (wallHit.normal) _vNormal.copy(wallHit.normal);
      else _vNormal.set(0, 1, 0);
      if (this.vfxPool) {
        this.vfxPool.spawnImpactSpark(_vEndPos, _vNormal, SHIP_FRONT_GUN.color);
        if (this.vfxPool.spawnDebrisChips) {
          this.vfxPool.spawnDebrisChips(_vEndPos, _vNormal, '#7c8ca6', 5);
        }
      }
    } else if (entityHit) {
      _vEndPos.copy(entityHit.point);
      if (entityHit.face) {
        _vNormal.copy(entityHit.face.normal).transformDirection(entityHit.object.matrixWorld).normalize();
      } else {
        _vNormal.set(0, 1, 0);
      }
      if (this.vfxPool) {
        this.vfxPool.spawnImpactSpark(_vEndPos, _vNormal, SHIP_FRONT_GUN.color);
      }
      let meta = null;
      let obj = entityHit.object;
      while (obj) {
        if (obj.userData && obj.userData.targetType) {
          meta = obj.userData;
          break;
        }
        obj = obj.parent;
      }
      if (meta && onHitEntity) {
        const pingMult = this.gadgetSystem
          ? this.gadgetSystem.getDamageMultiplier(meta.targetId || meta.genId || meta.enemyId || meta.targetType)
          : 1.0;
        let dmg = this.power.gunDamage * pingMult;
        if (meta.targetType === 'enemy_core') dmg *= SHIP_FRONT_GUN.coreMult; // Strictly 0.5x!
        if (meta.targetType === 'shield_gen') dmg *= SHIP_FRONT_GUN.shieldMult;

        const res = onHitEntity(meta, dmg, _vEndPos, _vNormal, SHIP_FRONT_GUN);
        if (res && res.hit) {
          if (this.audioSynth) this.audioSynth.playHitmarker(res.isCrit || res.isKill);
          if (this.eventBus) {
            this.eventBus.emit(EVENTS.HIT_MARKER, {
              isKill: Boolean(res.isKill),
              isCrit: Boolean(res.isCrit),
              isShield: Boolean(res.isShield),
            });
          }
        }
      }
    } else {
      _vEndPos.copy(_vMuzzle).addScaledVector(_vDir, SHIP_FRONT_GUN.range);
    }

    if (this.vfxPool) {
      this.vfxPool.spawnTracer(_vMuzzle, _vEndPos, SHIP_FRONT_GUN.color, 0.14, 0.14);
    }
  }
}
