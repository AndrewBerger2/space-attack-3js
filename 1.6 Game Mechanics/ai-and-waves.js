/**
 * Space Attack 3JS — Squad Bots, Enemy Mothership Hyperspace Waves & Match Objectives
 * Module: 1.6 Game Mechanics / ai-and-waves.js
 *
 * Pass 2A Upgrade:
 *  - Fair, dodgeable, realistic enemy combat:
 *      * Real 3D angular spread cones (Soldiers 7°–12°, Darts 7.5°–13.5°, Turrets 6.5°–10.5°)
 *      * Dynamic target-speed evasion penalty (up to 2.4x wider spread while sprinting,
 *        strafing, jetpacking, grappling, or boosting in Viper-Mk4!)
 *      * Burst-fire cadence + readable cooldown pauses + first-shot reaction delay
 *      * Pre-shot telegraph charge flash before heavy/burst volleys
 *      * Suppression (+6° spread spike decaying over 1.8s on hit) + hit flinch
 *      * Optional collisionWorld integration (hasLineOfSight, raycast, resolveSphere)
 *        with built-in hangar/cover AABB fallback so nobody shoots or walks through walls!
 *      * Actual ray-vs-hitbox resolution: bullets that miss visibly deal ZERO damage!
 *  - Smart, active, role-specialized AI Squad (KNOX-1, LYRA-2, ORIN-3):
 *      * KNOX-1 (Breacher): flanks out the gate w/ jetpack bursts, hammers outer Shield Gens,
 *        plants warning-labeled friendly Breacher charges against exposed Enemy Core!
 *      * LYRA-2 (Interceptor): aggressively chases & orbits Syndicate Darts in 3D space
 *        with predictive lead aiming & rapid cyan burst fire!
 *      * ORIN-3 (Defender/Engineer): holds hangar cover near Friendly Core, rapidly kills
 *        boarders, repairs Friendly Core (+4 HP/s) when safe, prioritizes Recon Ping &
 *        player-targeted threats!
 *      * Smooth steering acceleration, strafe dodging, facing lerp, bot separation,
 *        zero wall clipping, crisp callout toasts, bright tracers, live status strings.
 *  - 100% backward-compatible public API for main.js & ui-kestrel.js.
 */

import * as THREE from '../vendor/three.module.js';
import {
  DIMENSIONS,
  ENEMY_TYPES,
  MATCH,
  SQUAD_BOTS,
  WAVES,
  WORLD,
} from '../1.1 Universal Contracts/constants.js';
import { EVENTS } from '../1.1 Universal Contracts/event-bus.js';
import { createCharacterModel, createEnemySoldierModel } from '../1.3 3D Models/models-characters.js';
import { createEnemyFighterModel } from '../1.3 3D Models/models-ships.js';
import {
  ENEMY_VARIANT_ORDER,
  createEnemyMothershipVariant,
} from '../1.3 3D Models/models-motherships.js';
import { mergeStaticByMaterial } from '../1.3 3D Models/mesh-optimizer.js';
import { createWeaponModel } from '../1.3 3D Models/models-weapons.js';
import { buildHumanoidRig } from '../1.4 Rigs & Animations/rig-humanoid.js';
import { HumanoidAnimator } from '../1.4 Rigs & Animations/animator-humanoid.js';
import {
  animateEnemyFighter,
  animateEnemyMothership,
  animateFriendlyMothership,
} from '../1.4 Rigs & Animations/animator-vehicles.js';

const DEG2RAD = Math.PI / 180;

// Zero-GC scratch vectors & quaternions
const _vTmp = new THREE.Vector3();
const _vTmp2 = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vTarget = new THREE.Vector3();
const _vStart = new THREE.Vector3();
const _vEnd = new THREE.Vector3();
const _vLook = new THREE.Vector3();
const _vBasisU = new THREE.Vector3();
const _vBasisV = new THREE.Vector3();
const _vSpreadDir = new THREE.Vector3();
const _vClosest = new THREE.Vector3();
const _vCore = new THREE.Vector3();
const _vSep = new THREE.Vector3();
const _vDesired = new THREE.Vector3();
const _vJetL = new THREE.Vector3();
const _vJetR = new THREE.Vector3();
const _vJetDir = new THREE.Vector3(0, -1, 0);
const _vAimPos = new THREE.Vector3();
const _vOrinAnchor = new THREE.Vector3(0, 0, -14);
const _vWorldUp = new THREE.Vector3(0, 1, 0);
const _vAltUp = new THREE.Vector3(1, 0, 0);
const _vFriendlyPos = new THREE.Vector3();
const _vFriendlyLocal = new THREE.Vector3();
const _vGateWorld = new THREE.Vector3();
const _vRayOrigin = new THREE.Vector3();
const _vRayDir = new THREE.Vector3();
const _vLaunchDir = new THREE.Vector3();
const _vDown = new THREE.Vector3(0, -1, 0);
const _qEnemy = new THREE.Quaternion();

// Physical launch bay coordinates in each Enemy Mothership variant's local space
// (prow / open front boarding bay faces local -Z; twin side hangar exits face ±X)
const ENEMY_HANGAR_BAYS = Object.freeze({
  dread_carrier: Object.freeze({
    frontBay: Object.freeze([0, -4.2, -70]),
    frontSpreadX: 6.5,
    sideLeft: Object.freeze([-56, 2.5, 6]),
    sideRight: Object.freeze([56, 2.5, 6]),
    sideSpreadZ: 5.0,
  }),
  rail_cruiser: Object.freeze({
    frontBay: Object.freeze([0, -4.5, -72]),
    frontSpreadX: 5.5,
    sideLeft: Object.freeze([-49, 2.5, 5]),
    sideRight: Object.freeze([49, 2.5, 5]),
    sideSpreadZ: 4.5,
  }),
  hive_barge: Object.freeze({
    frontBay: Object.freeze([0, -4.2, -74]),
    frontSpreadX: 7.5,
    sideLeft: Object.freeze([-58, 3.0, 2]),
    sideRight: Object.freeze([58, 3.0, 2]),
    sideSpreadZ: 5.5,
  }),
});

// Shared geometry/material cache for KNOX-1's friendly Breacher charge beacon
const _breachGeo = new THREE.OctahedronGeometry(0.95, 0);
const _breachRingGeo = new THREE.RingGeometry(1.15, 1.55, 18);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function randRange(lo, hi) {
  return lo + Math.random() * (hi - lo);
}

function randInt(lo, hi) {
  return Math.floor(lo + Math.random() * (hi - lo + 1));
}

function angleDiff(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function smoothAngle(from, to, rate, dt) {
  return from + angleDiff(from, to) * (1 - Math.exp(-rate * dt));
}

/**
 * Samples a realistic 3D shot direction inside an angular cone around `dir`.
 * Uses exponent 0.70 so shots cluster softly instead of pinning the cone rim.
 */
function applySpreadCone(dir, spreadDeg, out) {
  if (spreadDeg <= 0.01) return out.copy(dir).normalize();
  const ref = Math.abs(dir.y) > 0.92 ? _vAltUp : _vWorldUp;
  _vBasisU.crossVectors(dir, ref).normalize();
  _vBasisV.crossVectors(dir, _vBasisU).normalize();

  const halfConeRad = clamp(spreadDeg, 0, 42) * DEG2RAD;
  const r = Math.tan(halfConeRad) * Math.pow(Math.random(), 0.70);
  const theta = Math.random() * Math.PI * 2;

  out.copy(dir)
    .addScaledVector(_vBasisU, Math.cos(theta) * r)
    .addScaledVector(_vBasisV, Math.sin(theta) * r)
    .normalize();
  return out;
}

/**
 * Exact slab intersection between segment [p0 -> p1] and an axis-aligned box.
 * Returns normalized t in [0, 1] or -1 if no intersection.
 */
function segmentIntersectsAABB(p0, p1, minX, maxX, minY, maxY, minZ, maxZ) {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;

  let tmin = 0.0;
  let tmax = 1.0;

  if (Math.abs(dx) < 1e-6) {
    if (p0.x < minX || p0.x > maxX) return -1;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - p0.x) * inv;
    let t2 = (maxX - p0.x) * inv;
    if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  if (Math.abs(dy) < 1e-6) {
    if (p0.y < minY || p0.y > maxY) return -1;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - p0.y) * inv;
    let t2 = (maxY - p0.y) * inv;
    if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  if (Math.abs(dz) < 1e-6) {
    if (p0.z < minZ || p0.z > maxZ) return -1;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - p0.z) * inv;
    let t2 = (maxZ - p0.z) * inv;
    if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  return tmin >= 0 && tmin <= 1 ? tmin : -1;
}

/**
 * Closest point on segment [a, b] to point pt, returning distance.
 */
function distPointToSegment(pt, a, b, outClosest = _vClosest) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const lenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (lenSq > 1e-6) {
    t = clamp(
      ((pt.x - a.x) * abx + (pt.y - a.y) * aby + (pt.z - a.z) * abz) / lenSq,
      0,
      1
    );
  }
  outClosest.set(a.x + abx * t, a.y + aby * t, a.z + abz * t);
  return pt.distanceTo(outClosest);
}

/**
 * Resolves a sphere (pos, radius) against hangar interior walls, floor, ceiling,
 * launch gate side panels, and tactical cover crates (slides cleanly!).
 */
function resolveHangarFallback(pos, radius, isBotInEva = false) {
  const h = WORLD.hangar;
  if (isBotInEva && pos.z >= h.launchGateZ + 0.2) return false;
  if (pos.z < h.launchGateZ + 0.5 && pos.y <= h.ceilingY + 0.5) {
    let collided = false;
    if (pos.y < h.floorY) {
      pos.y = h.floorY;
      collided = true;
    }
    if (pos.x < h.minX + radius) { pos.x = h.minX + radius; collided = true; }
    if (pos.x > h.maxX - radius) { pos.x = h.maxX - radius; collided = true; }
    if (pos.z < h.minZ + radius) { pos.z = h.minZ + radius; collided = true; }

    // Launch gate side walls outside the central 26m opening
    const halfGate = h.launchGateWidth * 0.5 - radius;
    if (pos.z > h.launchGateZ - radius - 0.5 && Math.abs(pos.x) > halfGate) {
      pos.z = h.launchGateZ - radius - 0.5;
      collided = true;
    }

    // Hangar tactical cover crates (slide around them cleanly)
    const covers = WORLD.hangarCovers;
    for (let i = 0; i < covers.length; i++) {
      const c = covers[i];
      const topY = c.pos[1] + c.size[1] * 0.5;
      if (pos.y >= topY - 0.25) continue; // Jumping/flying over cover
      const minX = c.pos[0] - c.size[0] * 0.5 - radius;
      const maxX = c.pos[0] + c.size[0] * 0.5 + radius;
      const minZ = c.pos[2] - c.size[2] * 0.5 - radius;
      const maxZ = c.pos[2] + c.size[2] * 0.5 + radius;
      if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ) {
        const dxL = pos.x - minX;
        const dxR = maxX - pos.x;
        const dzB = pos.z - minZ;
        const dzF = maxZ - pos.z;
        const m = Math.min(dxL, dxR, dzB, dzF);
        if (m === dxL) pos.x = minX;
        else if (m === dxR) pos.x = maxX;
        else if (m === dzB) pos.z = minZ;
        else pos.z = maxZ;
        collided = true;
      }
    }
    return collided;
  }
  return false;
}

export class AiAndWavesSystem {
  constructor(deps = {}) {
    this.scene = deps.scene || null;
    this.materials = deps.materials || null;
    this.vfxPool = deps.vfxPool || null;
    this.audioSynth = deps.audioSynth || null;
    this.eventBus = deps.eventBus || null;
    this.friendlyMs = deps.friendlyMs || null;
    this.cameraSys = deps.cameraSys || null;
    this.collisionWorld = deps.collisionWorld || null;
    this.gadgetSystem = deps.gadgetSystem || null;
    this.onCallout = typeof deps.onCallout === 'function' ? deps.onCallout : null;
    this.onEnemyMsReplaced = typeof deps.onEnemyMsReplaced === 'function' ? deps.onEnemyMsReplaced : null;
    this.onFighterSpawned = typeof deps.onFighterSpawned === 'function' ? deps.onFighterSpawned : null;
    this.onFighterDestroyed = typeof deps.onFighterDestroyed === 'function' ? deps.onFighterDestroyed : null;
    this.onPlayerDamaged = typeof deps.onPlayerDamaged === 'function' ? deps.onPlayerDamaged : null;
    this.polish = deps.polish || null;
    this.preset = deps.preset || { maxFighters: 6, maxSoldiers: 10 };
    this._variantIndex = 0;

    // Match objectives
    this.friendlyCoreHp = MATCH.friendlyCoreHp;
    this.friendlyCoreMaxHp = MATCH.friendlyCoreHp;
    this.hyperdrivePct = 0;
    this.score = 0;
    this.kills = 0;
    this.enemyCoresDestroyed = 0;

    // Wave state
    this.wave = 0;
    this.waveTimer = MATCH.wave1DelaySec;
    this.waveTelegraphed = false;
    this.announcement = '';
    this.announceTimer = 0;

    // Tactical AI coordination state
    this._playerFocusTarget = null; // { targetType, targetId, timer }
    this._pingFallbackTimer = 0;
    this._friendlyCharges = []; // KNOX-1 warning-labeled Breacher charges
    this._chargeSeq = 0;
    this._orinRepairBank = 0;
    this._calloutLast = new Map();

    // Listen for Recon Ping even if gadgetSystem isn't directly injected
    if (this.eventBus) {
      this._unsubGadget = this.eventBus.on(EVENTS.GADGET_USED, (p) => {
        if (p && p.gadgetId === 'recon_ping') {
          this._pingFallbackTimer = p.durationSec || 9.0;
          this._emitCallout('orin_3', 'ORIN-3', 'Ping received — locking priority targets!', 5.0);
        }
      });
    }

    // Enemy Mothership (rotates dread_carrier -> rail_cruiser -> hive_barge across waves!)
    this.enemyMsData = null;
    this.enemyMsGroup = null;
    this.shieldGens = [];
    this.turrets = [];

    this.mothership = {
      active: false,
      warpTimer: 0,
      deathTimer: 0,
      dying: false,
      coreHp: DIMENSIONS.enemyMothership.coreMaxHp,
      coreMaxHp: DIMENSIONS.enemyMothership.coreMaxHp,
      shieldActive: true,
      respawnCooldown: 0,
      deployTimer: 0,
      variantId: ENEMY_VARIANT_ORDER[0],
      variantName: 'Syndicate Dread-Carrier',
    };

    this._buildEnemyMothership(ENEMY_VARIANT_ORDER[0], false);

    // Dynamic enemy pools
    this.soldiers = [];
    this.darts = [];
    this._enemySeq = 0;
    this._bayToggle = 0;

    // 3 AI Teammates (KNOX-1, LYRA-2, ORIN-3)
    this.bots = [];
    this._buildSquadBots();
  }

  _buildEnemyMothership(variantId, notifyReplace = true) {
    const prevGroup = this.enemyMsGroup;
    if (prevGroup) {
      if (this.onEnemyMsReplaced) this.onEnemyMsReplaced(prevGroup, null);
      if (prevGroup.parent) prevGroup.parent.remove(prevGroup);
    }

    const data = createEnemyMothershipVariant(variantId, this.materials);

    // Protect animated / targetable / thruster / beacon nodes from static merge!
    const protect = (obj) => {
      if (!obj) return;
      obj.userData = obj.userData || {};
      obj.userData.noMerge = true;
    };
    protect(data.coreObj);
    protect(data.shieldBubbleAnchor);
    if (Array.isArray(data.thrusterMeshes)) data.thrusterMeshes.forEach(protect);
    if (Array.isArray(data.beaconMeshes)) data.beaconMeshes.forEach(protect);
    if (Array.isArray(data.shieldGenerators)) data.shieldGenerators.forEach((g) => protect(g.object));
    if (Array.isArray(data.turrets)) data.turrets.forEach((t) => protect(t.object));

    mergeStaticByMaterial(data.group, {
      namePrefix: `enemyStatic_${data.variantId}`,
      extraSkipNames: /enemyCore|enemyShieldDome|turret_|gen_|eng_|thruster|plume|beacon|rail_coil|canyon/i,
    });

    this.enemyMsData = data;
    this.enemyMsGroup = data.group;
    this.enemyMsGroup.position.set(...WORLD.enemyMothershipAnchor);
    this.enemyMsGroup.rotation.set(0, 0, 0);
    this.enemyMsGroup.visible = false;
    if (this.scene) this.scene.add(this.enemyMsGroup);

    this.mothership.variantId = data.variantId || variantId;
    this.mothership.variantName = data.variantName || 'Syndicate Dreadnought';

    // Tag Enemy Core for raycasting & Limpets!
    if (data.coreObj) {
      data.coreObj.userData = {
        ...data.coreObj.userData,
        targetType: 'enemy_core',
        targetId: 'enemy_core',
      };
      data.coreObj.traverse((c) => {
        if (c.isMesh) c.userData = { targetType: 'enemy_core', targetId: 'enemy_core' };
      });
    }

    // Tag Shield Generators
    this.shieldGens = data.shieldGenerators.map((g) => {
      g.object.traverse((c) => {
        if (c.isMesh) c.userData = { targetType: 'shield_gen', genId: g.id, targetId: g.id };
      });
      return {
        id: g.id,
        label: g.label,
        object: g.object,
        hp: DIMENSIONS.enemyMothership.shieldGenMaxHp,
        maxHp: DIMENSIONS.enemyMothership.shieldGenMaxHp,
        alive: true,
      };
    });

    // Tag Turrets
    this.turrets = data.turrets.map((t) => {
      t.object.traverse((c) => {
        if (c.isMesh) c.userData = { targetType: 'turret', targetId: t.id };
      });
      return {
        id: t.id,
        object: t.object,
        hp: ENEMY_TYPES.turret.hp,
        maxHp: ENEMY_TYPES.turret.hp,
        alive: true,
        baseSpreadDeg: randRange(6.5, 10.5),
        suppressionDeg: 0,
        suppressionTimer: 0,
        fireTimer: randRange(1.2, 2.4),
        burstRemaining: 0,
        telegraphTimer: 0,
        hasAcquiredTarget: false,
        reactionTimer: 0,
        stunTimer: 0,
      };
    });

    if (notifyReplace && this.onEnemyMsReplaced) {
      this.onEnemyMsReplaced(prevGroup, this.enemyMsGroup);
    }
  }

  /**
   * Inject optional collision world providing hasLineOfSight(), raycast(), resolveSphere().
   */
  setCollisionWorld(cw) {
    this.collisionWorld = cw || null;
  }

  /**
   * Inject optional gadget system for live Recon Ping priority targeting.
   */
  setGadgetSystem(gs) {
    this.gadgetSystem = gs || null;
  }

  /**
   * Inject performance preset (respects maxFighters / maxSoldiers caps at 60 FPS).
   */
  setPreset(preset) {
    if (preset && typeof preset === 'object') {
      this.preset = preset;
    }
  }

  _getEnemyCaps() {
    const p = this.preset;
    const maxFighters = Number.isFinite(p?.maxFighters) ? Math.max(1, p.maxFighters) : 6;
    const maxSoldiers = Number.isFinite(p?.maxSoldiers) ? Math.max(1, p.maxSoldiers) : 10;
    return { maxFighters, maxSoldiers };
  }

  _getEnemyHangarBays() {
    return ENEMY_HANGAR_BAYS[this.mothership.variantId] || ENEMY_HANGAR_BAYS.dread_carrier;
  }

  _getFriendlyPos(out) {
    if (this.friendlyMs && this.friendlyMs.group) {
      return out.copy(this.friendlyMs.group.position);
    }
    return out.set(0, 0, 0);
  }

  _friendlyLocalToWorld(x, y, z, out) {
    out.set(x, y, z);
    if (this.friendlyMs && this.friendlyMs.group) {
      this.friendlyMs.group.updateMatrixWorld(false);
      this.friendlyMs.group.localToWorld(out);
    }
    return out;
  }

  _worldToFriendlyLocal(worldPos, out) {
    out.copy(worldPos);
    if (this.friendlyMs && this.friendlyMs.group) {
      this.friendlyMs.group.updateMatrixWorld(false);
      this.friendlyMs.group.worldToLocal(out);
    }
    return out;
  }

  /**
   * Convenience snapshot including live status, HP, and mode for KESTREL-9 SQUAD tab.
   */
  getSquadSnapshot() {
    return this.bots.map((b) => ({
      id: b.id,
      callsign: b.callsign,
      role: b.role,
      color: b.color,
      order: b.order,
      hp: Math.ceil(b.hp),
      maxHp: b.maxHp,
      alive: b.alive,
      mode: b.mode,
      status: b.status,
    }));
  }

  _buildSquadBots() {
    const variantMap = { knox_1: 'knox', lyra_2: 'lyra', orin_3: 'orin' };
    const spawnOffsets = [
      new THREE.Vector3(-4.5, 0, -4.0),
      new THREE.Vector3(5.2, 0, 2.0),
      new THREE.Vector3(0.0, 0, -11.5),
    ];

    SQUAD_BOTS.forEach((def, idx) => {
      const root = new THREE.Group();
      root.name = `bot_${def.id}`;
      root.position.copy(spawnOffsets[idx]);

      const model = createCharacterModel(variantMap[def.id] || 'player', this.materials);
      model.rotation.y = Math.PI;
      root.add(model);

      const rig = buildHumanoidRig(model);
      const gun = createWeaponModel(def.weaponId, this.materials);
      gun.rotation.y = Math.PI;
      rig.attachWeapon(gun);

      const animator = new HumanoidAnimator(rig);
      if (this.scene) this.scene.add(root);

      this.bots.push({
        id: def.id,
        callsign: def.callsign,
        role: def.role,
        color: def.color,
        order: def.defaultOrder,
        hp: def.maxHp,
        maxHp: def.maxHp,
        alive: true,
        respawnTimer: 0,
        root,
        rig,
        animator,
        homePos: spawnOffsets[idx].clone(),
        // Fluid steering & combat state
        velocity: new THREE.Vector3(),
        facingYaw: Math.PI,
        strafeDir: idx % 2 === 0 ? 1 : -1,
        strafeTimer: randRange(1.2, 2.6),
        jetpackActive: false,
        plumeTimer: 0,
        mode: 'interior',
        magGrounded: true,
        magNormal: new THREE.Vector3(0, 1, 0),
        status: def.id === 'knox_1'
          ? 'Ready to breach'
          : (def.id === 'lyra_2' ? 'Scanning launch corridor' : 'Guarding Vanguard Core'),
        targetId: null,
        fireTimer: randRange(0.25, 0.7),
        burstRemaining: 0,
        breachChargeCooldown: 4.5,
        patrolPhase: idx * 2.1,
        hitFlinch: 0,
      });
    });
  }

  reset() {
    // Clear dynamic enemies
    for (const s of this.soldiers) {
      if (s.root.parent) s.root.parent.remove(s.root);
    }
    this.soldiers = [];
    for (const d of this.darts) {
      if (this.onFighterDestroyed) this.onFighterDestroyed(d.visual || d.root, d);
      else if (this.polish) this.polish.unregisterShipTrail(d.visual || d.root);
      if (d.root.parent) d.root.parent.remove(d.root);
    }
    this.darts = [];

    // Clear friendly Breacher charges
    for (const ch of this._friendlyCharges) {
      if (ch.mesh && ch.mesh.parent) ch.mesh.parent.remove(ch.mesh);
    }
    this._friendlyCharges = [];

    this.friendlyCoreHp = MATCH.friendlyCoreHp;
    this.hyperdrivePct = 0;
    this.score = 0;
    this.kills = 0;
    this.enemyCoresDestroyed = 0;

    this.wave = 0;
    this.waveTimer = MATCH.wave1DelaySec;
    this.waveTelegraphed = false;
    this.announcement = 'HYPERSPACE SENSORS ONLINE — BRACE FOR CONTACT';
    this.announceTimer = 4.2;

    this._playerFocusTarget = null;
    this._pingFallbackTimer = 0;
    this._orinRepairBank = 0;
    this._calloutLast.clear();

    // Reset enemy mothership back to Wave 1 Dread-Carrier variant
    this._variantIndex = 0;
    if (this.mothership.variantId !== ENEMY_VARIANT_ORDER[0]) {
      this._buildEnemyMothership(ENEMY_VARIANT_ORDER[0], true);
    }
    this.enemyMsGroup.visible = false;
    this.enemyMsGroup.position.set(...WORLD.enemyMothershipAnchor);
    this.enemyMsGroup.rotation.set(0, 0, 0);
    this.mothership.active = false;
    this.mothership.dying = false;
    this.mothership.warpTimer = 0;
    this.mothership.deathTimer = 0;
    this.mothership.coreHp = DIMENSIONS.enemyMothership.coreMaxHp;
    this.mothership.shieldActive = true;
    this.mothership.respawnCooldown = 0;
    this.mothership.deployTimer = 0;
    this._bayToggle = 0;

    for (const g of this.shieldGens) {
      g.alive = true;
      g.hp = g.maxHp;
      g.object.visible = true;
    }
    for (const t of this.turrets) {
      t.alive = true;
      t.hp = t.maxHp;
      t.object.visible = true;
      t.stunTimer = 0;
      t.suppressionDeg = 0;
      t.suppressionTimer = 0;
      t.burstRemaining = 0;
      t.telegraphTimer = 0;
      t.hasAcquiredTarget = false;
      t.reactionTimer = 0;
    }
    if (this.enemyMsData.shieldBubbleAnchor) {
      this.enemyMsData.shieldBubbleAnchor.visible = true;
    }

    // Reset bots
    SQUAD_BOTS.forEach((def, idx) => {
      const b = this.bots[idx];
      if (!b) return;
      b.order = def.defaultOrder;
      b.hp = b.maxHp;
      b.alive = true;
      b.respawnTimer = 0;
      b.root.position.copy(b.homePos);
      b.root.rotation.y = Math.PI;
      b.root.visible = true;
      b.velocity.set(0, 0, 0);
      b.facingYaw = Math.PI;
      b.jetpackActive = false;
      b.mode = 'interior';
      b.magGrounded = true;
      b.magNormal.set(0, 1, 0);
      b.targetId = null;
      b.burstRemaining = 0;
      b.fireTimer = randRange(0.25, 0.7);
      b.breachChargeCooldown = 4.5;
      b.hitFlinch = 0;
      b.status = def.id === 'knox_1'
        ? 'Ready to breach'
        : (def.id === 'lyra_2' ? 'Scanning launch corridor' : 'Guarding Vanguard Core');
    });
  }

  _emitCallout(botId, callsign, text, minIntervalSec = 5.0) {
    const now = performance.now() * 0.001;
    const key = `${botId}:${text}`;
    const last = this._calloutLast.get(key) || -999;
    if (now - last < minIntervalSec) return;
    this._calloutLast.set(key, now);

    if (this.eventBus) {
      this.eventBus.emit(EVENTS.SQUAD_CALLOUT, { botId, callsign, text });
    }
    if (this.onCallout) {
      this.onCallout(callsign, text, botId);
    }
  }

  setSquadOrder(botId, order) {
    const b = this.bots.find((x) => x.id === botId);
    if (!b) return false;
    b.order = order;
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.SQUAD_ORDER_CHANGED, { botId, order });
    }
    this._emitCallout(botId, b.callsign, `Copy — switching to ${order}.`, 0.4);
    return true;
  }

  getShieldGensRemaining() {
    return this.shieldGens.filter((g) => g.alive).length;
  }

  getDamageableTargets() {
    const list = [];
    for (const s of this.soldiers) {
      if (s.alive) list.push(s.root);
    }
    for (const d of this.darts) {
      if (d.alive) list.push(d.root);
    }
    if (this.mothership.active && !this.mothership.dying) {
      for (const g of this.shieldGens) {
        if (g.alive) list.push(g.object);
      }
      for (const t of this.turrets) {
        if (t.alive) list.push(t.object);
      }
      if (this.enemyMsData.coreObj) list.push(this.enemyMsData.coreObj);
    }
    return list;
  }

  getCoreWorldPosition(out = new THREE.Vector3()) {
    if (this.enemyMsData.coreObj) {
      return this.enemyMsData.coreObj.getWorldPosition(out);
    }
    return out.set(...WORLD.enemyMothershipAnchor);
  }

  // -------------------------------------------------------------------------
  // LINE OF SIGHT, SHOT RAYCASTING & EVASION SPREAD HELPERS
  // -------------------------------------------------------------------------

  _fallbackHasLOS(from, to) {
    const h = WORLD.hangar;
    const covers = WORLD.hangarCovers;

    // 1. Tactical cover crates inside the hangar
    for (let i = 0; i < covers.length; i++) {
      const c = covers[i];
      const hw = c.size[0] * 0.5;
      const hh = c.size[1] * 0.5;
      const hd = c.size[2] * 0.5;
      const t = segmentIntersectsAABB(
        from, to,
        c.pos[0] - hw, c.pos[0] + hw,
        c.pos[1] - hh, c.pos[1] + hh,
        c.pos[2] - hd, c.pos[2] + hd
      );
      if (t >= 0 && t <= 0.995) return false;
    }

    // 2. Hangar launch-gate bulkhead (blocks shots outside central 26m x 7.5m opening!)
    const fromIn = from.z < h.launchGateZ - 0.1;
    const toIn = to.z < h.launchGateZ - 0.1;
    if (fromIn !== toIn) {
      const dz = to.z - from.z;
      if (Math.abs(dz) > 1e-5) {
        const t = (h.launchGateZ - from.z) / dz;
        if (t >= 0 && t <= 1) {
          const ix = from.x + (to.x - from.x) * t;
          const iy = from.y + (to.y - from.y) * t;
          const halfGate = h.launchGateWidth * 0.5;
          if (Math.abs(ix) > halfGate || iy > h.launchGateHeight || iy < h.floorY - 0.5) {
            return false;
          }
        }
      }
    }

    // 3. Hangar side bulkheads (left/right/rear) when crossing from exterior into interior
    const minY = h.floorY;
    const maxY = h.ceilingY;
    const checkWall = (p0, p1) => {
      // Left wall x = minX
      if ((p0.x > h.minX && p1.x <= h.minX) || (p0.x <= h.minX && p1.x > h.minX)) {
        const t = (h.minX - p0.x) / (p1.x - p0.x);
        const iy = p0.y + (p1.y - p0.y) * t;
        const iz = p0.z + (p1.z - p0.z) * t;
        if (iz >= h.minZ && iz <= h.launchGateZ && iy >= minY && iy <= maxY) return false;
      }
      // Right wall x = maxX
      if ((p0.x < h.maxX && p1.x >= h.maxX) || (p0.x >= h.maxX && p1.x < h.maxX)) {
        const t = (h.maxX - p0.x) / (p1.x - p0.x);
        const iy = p0.y + (p1.y - p0.y) * t;
        const iz = p0.z + (p1.z - p0.z) * t;
        if (iz >= h.minZ && iz <= h.launchGateZ && iy >= minY && iy <= maxY) return false;
      }
      // Rear bulkhead z = minZ
      if ((p0.z > h.minZ && p1.z <= h.minZ) || (p0.z <= h.minZ && p1.z > h.minZ)) {
        const t = (h.minZ - p0.z) / (p1.z - p0.z);
        const ix = p0.x + (p1.x - p0.x) * t;
        const iy = p0.y + (p1.y - p0.y) * t;
        if (ix >= h.minX && ix <= h.maxX && iy >= minY && iy <= maxY) return false;
      }
      return true;
    };
    if (!checkWall(from, to)) return false;

    return true;
  }

  _hasLineOfSight(from, to) {
    if (this.collisionWorld && typeof this.collisionWorld.hasLineOfSight === 'function') {
      return this.collisionWorld.hasLineOfSight(from, to);
    }
    return this._fallbackHasLOS(from, to);
  }

  /**
   * Raycasts a shot against collisionWorld (if provided) and hangar covers/walls.
   * Returns hit distance (<= maxDist) and writes hitPoint into `outHit`.
   */
  _raycastEnvironment(origin, dir, maxDist, outHit) {
    let bestDist = maxDist;
    let hitWall = false;

    if (this.collisionWorld && typeof this.collisionWorld.raycast === 'function') {
      const hit = this.collisionWorld.raycast(origin, dir, maxDist);
      if (hit && (hit.hit === undefined || hit.hit === true)) {
        const d = typeof hit.distance === 'number'
          ? hit.distance
          : (hit.point ? origin.distanceTo(hit.point) : maxDist);
        if (d > 0.05 && d < bestDist) {
          bestDist = d;
          if (hit.point) outHit.copy(hit.point);
          else outHit.copy(origin).addScaledVector(dir, d);
          hitWall = true;
        }
      }
    }

    // Fallback check against hangar covers & floor & bulkhead walls
    _vTmp2.copy(origin).addScaledVector(dir, bestDist);
    const covers = WORLD.hangarCovers;
    let bestT = 1.0;
    for (let i = 0; i < covers.length; i++) {
      const c = covers[i];
      const hw = c.size[0] * 0.5;
      const hh = c.size[1] * 0.5;
      const hd = c.size[2] * 0.5;
      const t = segmentIntersectsAABB(
        origin, _vTmp2,
        c.pos[0] - hw, c.pos[0] + hw,
        c.pos[1] - hh, c.pos[1] + hh,
        c.pos[2] - hd, c.pos[2] + hd
      );
      if (t >= 0 && t < bestT) {
        bestT = t;
        hitWall = true;
      }
    }
    const h = WORLD.hangar;
    // Floor hit inside hangar
    if (origin.y > h.floorY + 0.05 && _vTmp2.y < h.floorY && origin.z < h.launchGateZ + 0.5) {
      const t = (h.floorY - origin.y) / (_vTmp2.y - origin.y);
      if (t >= 0 && t < bestT) {
        const ix = origin.x + (_vTmp2.x - origin.x) * t;
        const iz = origin.z + (_vTmp2.z - origin.z) * t;
        if (ix >= h.minX && ix <= h.maxX && iz >= h.minZ && iz <= h.launchGateZ) {
          bestT = t;
          hitWall = true;
        }
      }
    }
    // Hangar side walls / launch gate side panels
    if (hitWall || origin.z < h.launchGateZ + 0.5 || _vTmp2.z < h.launchGateZ + 0.5) {
      const segDx = _vTmp2.x - origin.x;
      const segDz = _vTmp2.z - origin.z;
      const checkPlaneZ = (zPlane, checkGateOpening) => {
        if (Math.abs(segDz) < 1e-5) return;
        const t = (zPlane - origin.z) / segDz;
        if (t < 0 || t >= bestT) return;
        const ix = origin.x + segDx * t;
        const iy = origin.y + (_vTmp2.y - origin.y) * t;
        if (checkGateOpening) {
          const halfGate = h.launchGateWidth * 0.5;
          if (Math.abs(ix) <= halfGate && iy <= h.launchGateHeight && iy >= h.floorY) return;
        }
        if (Math.abs(ix) <= h.maxX + 2 && iy >= h.floorY - 0.5 && iy <= h.ceilingY + 2) {
          bestT = t;
          hitWall = true;
        }
      };
      const checkPlaneX = (xPlane) => {
        if (Math.abs(segDx) < 1e-5) return;
        const t = (xPlane - origin.x) / segDx;
        if (t < 0 || t >= bestT) return;
        const iz = origin.z + segDz * t;
        const iy = origin.y + (_vTmp2.y - origin.y) * t;
        if (iz >= h.minZ && iz <= h.launchGateZ && iy >= h.floorY - 0.5 && iy <= h.ceilingY + 0.5) {
          bestT = t;
          hitWall = true;
        }
      };
      checkPlaneZ(h.launchGateZ, true);
      checkPlaneZ(h.minZ, false);
      checkPlaneX(h.minX);
      checkPlaneX(h.maxX);
    }

    if (hitWall && bestT < 1.0) {
      bestDist *= bestT;
      outHit.copy(origin).addScaledVector(dir, bestDist);
    } else if (!hitWall) {
      outHit.copy(_vTmp2);
    }
    return { hitWall, distance: bestDist };
  }

  /**
   * Computes evasion spread multiplier (1.0x .. 2.4x) from target speed & movement state!
   * Moving fast, strafing, jetpacking, grappling, or boosting genuinely saves your life!
   */
  _getTargetEvasionMult(player, shipSys) {
    if (shipSys && shipSys.piloted && shipSys.playerShip) {
      const speed = shipSys.playerShip.velocity ? shipSys.playerShip.velocity.length() : 0;
      let mult = 1.0 + clamp(speed / 36.0, 0, 1.0) * 0.95;
      if (shipSys.boosting) mult += 0.55;
      return clamp(mult, 1.0, 2.4);
    }
    if (player && player.velocity) {
      const speed = player.velocity.length();
      let mult = 1.0 + clamp(speed / 12.0, 0, 1.0) * 0.72;
      if (player.jetpackActive) mult += 0.35;
      if (player.jetpackBoost) mult += 0.25;
      if (player.grappleActive) mult += 0.60;
      if (player.isEva && speed > 5.0) mult += 0.20;
      return clamp(mult, 1.0, 2.4);
    }
    return 1.0;
  }

  /**
   * Fires a fair, spread-perturbed enemy shot with wall raycast & real hitbox check.
   */
  _fireEnemyProjectile({
    origin,
    targetCenter,
    maxRange,
    spreadDeg,
    color,
    tracerWidth,
    tracerLife,
    damage,
    hitboxRadius,
    sourceLabel,
    player,
    shipSys,
    onBotTarget,
  }) {
    _vDir.subVectors(targetCenter, origin);
    const distToTarget = _vDir.length();
    if (distToTarget < 0.05) return false;
    _vDir.multiplyScalar(1 / distToTarget);

    // Apply realistic 3D angular spread cone!
    applySpreadCone(_vDir, spreadDeg, _vSpreadDir);

    // Raycast against environment walls & covers (never shoots through cover!)
    const ray = this._raycastEnvironment(origin, _vSpreadDir, Math.min(maxRange, distToTarget + 10), _vEnd);

    let hitPlayer = false;
    const targetDistAlong = distPointToSegment(targetCenter, origin, _vEnd, _vClosest);
    if (targetDistAlong <= hitboxRadius) {
      const closestDist = origin.distanceTo(_vClosest);
      if (closestDist <= ray.distance + 0.15) {
        _vEnd.copy(_vClosest);
        hitPlayer = true;
      }
    }

    if (this.vfxPool) {
      this.vfxPool.spawnMuzzleFlash(origin, _vSpreadDir, color, 0.72);
      this.vfxPool.spawnTracer(origin, _vEnd, color, tracerWidth, tracerLife);
      if (ray.hitWall && !hitPlayer) {
        this.vfxPool.spawnImpactSpark(_vEnd, null, color);
      }
    }

    if (hitPlayer) {
      if (onBotTarget) {
        this._damageBot(onBotTarget, damage * 0.55);
      } else if (shipSys && shipSys.piloted) {
        shipSys.takeDamage(damage);
        if (this.onPlayerDamaged) this.onPlayerDamaged(origin, damage, sourceLabel);
      } else if (player && player.alive) {
        player.takeDamage(damage, sourceLabel);
        if (this.onPlayerDamaged) this.onPlayerDamaged(origin, damage, sourceLabel);
      }
    }
    return hitPlayer;
  }

  // -------------------------------------------------------------------------
  // DAMAGE, SUPPRESSION & MATCH OBJECTIVES
  // -------------------------------------------------------------------------

  damageEntity(meta, rawDamage, hitPos = null, opts = null) {
    if (!meta || rawDamage <= 0) return { hit: false };
    const tType = meta.targetType;
    const id = meta.targetId || meta.genId || meta.enemyId;
    const isBot = Boolean(opts && opts.source === 'bot');
    const sourceBot = isBot ? opts.bot : null;

    // Remember what the player is actively shooting so ORIN-3 helps focus-fire!
    if (!isBot && (tType === 'soldier' || tType === 'dart' || tType === 'turret' || tType === 'shield_gen')) {
      this._playerFocusTarget = { targetType: tType, targetId: id, timer: 6.0 };
    }

    if (tType === 'soldier') {
      const s = this.soldiers.find((x) => x.id === id && x.alive);
      if (!s) return { hit: false };
      let dmg = rawDamage;
      const isShield = s.shield > 0;
      if (s.shield > 0) {
        const abs = Math.min(s.shield, dmg);
        s.shield -= abs;
        dmg -= abs;
      }
      s.hp -= dmg;
      s.hitFlash = 1.0;
      // Suppression: hitting an enemy spikes their spread (+6° decaying over 1.8s) & delays shots!
      s.suppressionDeg = Math.min(18.0, s.suppressionDeg + (isBot ? 3.5 : 6.0));
      s.suppressionTimer = 1.8;
      s.fireTimer += isBot ? 0.06 : 0.14;
      s.telegraphTimer = Math.max(0, s.telegraphTimer);

      if (s.hp <= 0) {
        s.alive = false;
        this.kills++;
        this.score += MATCH.killScoreSoldier;
        if (this.vfxPool) this.vfxPool.spawnExplosion(s.root.position, 2.2, '#ec4899');
        if (s.root.parent) s.root.parent.remove(s.root);
        if (sourceBot) {
          this._emitCallout(sourceBot.id, sourceBot.callsign, `Raider neutralized!`, 4.5);
        }
        if (this.eventBus) {
          this.eventBus.emit(EVENTS.ENEMY_KILLED, {
            enemyId: s.id,
            enemyType: 'soldier',
            killer: sourceBot ? sourceBot.callsign : 'YOU',
            killerColor: sourceBot ? sourceBot.color : '#22d3ee',
            victim: 'RAIDER',
            isPlayerKill: !sourceBot,
            pos: [s.root.position.x, s.root.position.y, s.root.position.z],
            score: MATCH.killScoreSoldier,
          });
        }
        return { hit: true, isKill: true, isCrit: false, isShield, damageDealt: Math.round(rawDamage) };
      }
      return { hit: true, isKill: false, isCrit: false, isShield, damageDealt: Math.round(rawDamage) };
    }

    if (tType === 'dart') {
      const d = this.darts.find((x) => x.id === id && x.alive);
      if (!d) return { hit: false };
      let dmg = rawDamage;
      const isShield = d.shield > 0;
      if (d.shield > 0) {
        const abs = Math.min(d.shield, dmg);
        d.shield -= abs;
        dmg -= abs;
      }
      d.hp -= dmg;
      // Suppression widens Dart gun spread & forces slight break-away wobble!
      d.suppressionDeg = Math.min(18.0, d.suppressionDeg + (isBot ? 3.0 : 6.0));
      d.suppressionTimer = 1.8;
      d.fireTimer += isBot ? 0.05 : 0.12;

      if (d.hp <= 0) {
        d.alive = false;
        this.kills++;
        this.score += MATCH.killScoreDart;
        if (this.vfxPool) this.vfxPool.spawnExplosion(d.root.position, 5.5, '#f59e0b');
        if (this.cameraSys && this.cameraSys.camera.position.distanceTo(d.root.position) < 90) {
          this.cameraSys.addShake(0.32);
        }
        if (this.onFighterDestroyed) this.onFighterDestroyed(d.visual || d.root, d);
        else if (this.polish) this.polish.unregisterShipTrail(d.visual || d.root);
        if (d.root.parent) d.root.parent.remove(d.root);
        if (sourceBot) {
          this._emitCallout(sourceBot.id, sourceBot.callsign, `Bogey splashed!`, 2.5);
        }
        if (this.eventBus) {
          this.eventBus.emit(EVENTS.ENEMY_KILLED, {
            enemyId: d.id,
            enemyType: 'dart',
            killer: sourceBot ? sourceBot.callsign : 'YOU',
            killerColor: sourceBot ? sourceBot.color : '#22d3ee',
            victim: 'DART',
            isPlayerKill: !sourceBot,
            pos: [d.root.position.x, d.root.position.y, d.root.position.z],
            score: MATCH.killScoreDart,
          });
        }
        return { hit: true, isKill: true, isCrit: true, isShield, damageDealt: Math.round(rawDamage) };
      }
      return { hit: true, isKill: false, isCrit: false, isShield, damageDealt: Math.round(rawDamage) };
    }

    if (tType === 'turret') {
      const t = this.turrets.find((x) => x.id === id && x.alive);
      if (!t) return { hit: false };
      t.hp -= rawDamage;
      t.suppressionDeg = Math.min(15.0, t.suppressionDeg + (isBot ? 3.0 : 6.0));
      t.suppressionTimer = 1.8;
      if (t.hp <= 0) {
        t.alive = false;
        t.object.visible = false;
        t.object.getWorldPosition(_vTmp);
        if (this.vfxPool) this.vfxPool.spawnExplosion(_vTmp, 4.5, '#ec4899');
        this.score += 200;
        if (sourceBot) {
          this._emitCallout(sourceBot.id, sourceBot.callsign, `Turret offline!`, 4.0);
        }
        if (this.eventBus) {
          this.eventBus.emit(EVENTS.ENEMY_KILLED, {
            enemyId: t.id,
            enemyType: 'turret',
            killer: sourceBot ? sourceBot.callsign : 'YOU',
            killerColor: sourceBot ? sourceBot.color : '#22d3ee',
            victim: 'TURRET',
            isPlayerKill: !sourceBot,
            pos: [_vTmp.x, _vTmp.y, _vTmp.z],
            score: 200,
          });
        }
        return { hit: true, isKill: true, isCrit: false, isShield: false, damageDealt: Math.round(rawDamage) };
      }
      return { hit: true, isKill: false, isCrit: false, isShield: false, damageDealt: Math.round(rawDamage) };
    }

    if (tType === 'shield_gen') {
      const g = this.shieldGens.find((x) => x.id === id && x.alive);
      if (!g) return { hit: false };
      g.hp -= rawDamage;
      if (g.hp <= 0) {
        g.alive = false;
        g.object.visible = false;
        g.object.getWorldPosition(_vTmp);
        if (this.vfxPool) this.vfxPool.spawnExplosion(_vTmp, 7.5, '#c026d3');
        if (this.audioSynth) this.audioSynth.playShieldBreak();
        if (this.cameraSys) this.cameraSys.addShake(0.6);
        this.score += MATCH.killScoreGen;

        const remaining = this.getShieldGensRemaining();
        if (sourceBot) {
          this._emitCallout(sourceBot.id, sourceBot.callsign, remaining === 0 ? 'All shields shattered — hit the Core!' : 'Shield gen down!', 1.0);
        }
        if (this.eventBus) {
          this.eventBus.emit(EVENTS.ENEMY_SHIELD_GEN_DESTROYED, { genId: g.id, remaining });
          this.eventBus.emit(EVENTS.ENEMY_KILLED, {
            enemyId: g.id,
            enemyType: 'shield_gen',
            killer: sourceBot ? sourceBot.callsign : 'YOU',
            killerColor: sourceBot ? sourceBot.color : '#22d3ee',
            victim: g.label || g.id.toUpperCase(),
            isPlayerKill: !sourceBot,
            pos: [_vTmp.x, _vTmp.y, _vTmp.z],
            score: MATCH.killScoreGen,
          });
        }
        if (remaining === 0) {
          this.mothership.shieldActive = false;
          if (this.enemyMsData.shieldBubbleAnchor) {
            this.enemyMsData.shieldBubbleAnchor.visible = false;
          }
          this._announce('SYNDICATE SHIELDS DOWN — BREACH THE CORE!');
          if (this.eventBus) {
            this.eventBus.emit(EVENTS.ENEMY_MOTHERSHIP_SHIELD_DOWN);
          }
        } else {
          this._announce(`${g.label} DESTROYED · ${remaining} SHIELD GEN${remaining === 1 ? '' : 'S'} LEFT`);
        }
        return { hit: true, isKill: true, isCrit: true, isShield: true, damageDealt: Math.round(rawDamage) };
      }
      return { hit: true, isKill: false, isCrit: false, isShield: true, damageDealt: Math.round(rawDamage) };
    }

    if (tType === 'enemy_core' && this.mothership.active && !this.mothership.dying) {
      // Shields dampen core damage heavily (0.30x) until all 4 outer generators fall!
      const shieldFactor = this.mothership.shieldActive ? 0.30 : 1.0;
      const finalDmg = rawDamage * shieldFactor;
      this.mothership.coreHp = Math.max(0, this.mothership.coreHp - finalDmg);
      if (this.eventBus) {
        this.eventBus.emit(EVENTS.ENEMY_CORE_DAMAGED, {
          amount: finalDmg,
          hp: this.mothership.coreHp,
          maxHp: this.mothership.coreMaxHp,
        });
      }
      if (this.mothership.coreHp <= 0) {
        this.mothership.dying = true;
        this.mothership.deathTimer = 4.0; // Dramatic 4.0s chain-reaction explosion!
        this.enemyCoresDestroyed++;
        this.score += MATCH.mothershipBonusScore;
        this.hyperdrivePct = Math.min(100, this.hyperdrivePct + MATCH.enemyCoreKillRepairBonus);
        this._announce(`ENEMY CORE DESTROYED! +${MATCH.enemyCoreKillRepairBonus}% HYPERDRIVE SURGE!`);
        if (this.cameraSys) this.cameraSys.addShake(1.4);
        if (sourceBot) {
          this._emitCallout(sourceBot.id, sourceBot.callsign, 'BOOM! Enemy Core cracked!', 1.0);
        }
        if (this.eventBus) {
          this.eventBus.emit(EVENTS.ENEMY_CORE_DESTROYED, {
            bonusRepairPct: MATCH.enemyCoreKillRepairBonus,
            score: this.score,
          });
          this.eventBus.emit(EVENTS.ENEMY_KILLED, {
            enemyId: 'enemy_core',
            enemyType: 'core',
            killer: sourceBot ? sourceBot.callsign : 'YOU',
            killerColor: sourceBot ? sourceBot.color : '#22d3ee',
            victim: `${this.mothership.variantName.toUpperCase()} CORE`,
            isPlayerKill: !sourceBot,
            score: MATCH.mothershipBonusScore,
          });
        }
        return { hit: true, isKill: true, isCrit: true, isShield: false, damageDealt: Math.round(finalDmg) };
      }
      return { hit: true, isKill: false, isCrit: !this.mothership.shieldActive, isShield: this.mothership.shieldActive, damageDealt: Math.round(finalDmg) };
    }

    return { hit: false };
  }

  _damageBot(b, amount) {
    if (!b || !b.alive || amount <= 0) return;
    b.hp = Math.max(0, b.hp - amount);
    b.hitFlinch = 0.85;
    if (b.hp <= 0) {
      b.alive = false;
      b.respawnTimer = 6.5;
      b.root.visible = false;
      b.status = 'Respawning (6s)';
      this._emitCallout(b.id, b.callsign, 'Suit breached — falling back to pad!', 2.0);
    }
  }

  applyLimpetBlast(blastPos, info) {
    const r = info.blastRadius;
    const rSq = r * r;

    for (const s of this.soldiers) {
      if (!s.alive) continue;
      if (s.root.position.distanceToSquared(blastPos) <= rSq) {
        this.damageEntity({ targetType: 'soldier', targetId: s.id }, info.rawDamage, s.root.position);
      }
    }
    for (const d of this.darts) {
      if (!d.alive) continue;
      if (d.root.position.distanceToSquared(blastPos) <= rSq * 1.4) {
        this.damageEntity({ targetType: 'dart', targetId: d.id }, info.rawDamage, d.root.position);
      }
    }
    if (this.mothership.active && !this.mothership.dying) {
      for (const g of this.shieldGens) {
        if (!g.alive) continue;
        g.object.getWorldPosition(_vTmp);
        if (_vTmp.distanceTo(blastPos) <= r + DIMENSIONS.enemyMothership.shieldGenRadius) {
          this.damageEntity({ targetType: 'shield_gen', genId: g.id }, info.shieldDamage, _vTmp);
        }
      }
      for (const t of this.turrets) {
        if (!t.alive) continue;
        t.object.getWorldPosition(_vTmp);
        if (_vTmp.distanceTo(blastPos) <= r + 3.0) {
          this.damageEntity({ targetType: 'turret', targetId: t.id }, info.rawDamage, _vTmp);
        }
      }
      this.getCoreWorldPosition(_vTmp);
      if (_vTmp.distanceTo(blastPos) <= r + DIMENSIONS.enemyMothership.coreRadius + 4.0) {
        this.damageEntity({ targetType: 'enemy_core', targetId: 'enemy_core' }, info.coreDamage, _vTmp);
      }
    }
  }

  damageFriendlyCore(amount) {
    if (this.friendlyCoreHp <= 0 || amount <= 0) return;
    this.friendlyCoreHp = Math.max(0, this.friendlyCoreHp - amount);
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.FRIENDLY_CORE_DAMAGED, {
        amount,
        hp: this.friendlyCoreHp,
        maxHp: this.friendlyCoreMaxHp,
      });
    }
  }

  repairFriendlyCore(amount) {
    this.friendlyCoreHp = Math.min(this.friendlyCoreMaxHp, this.friendlyCoreHp + amount);
  }

  _announce(text) {
    this.announcement = text;
    this.announceTimer = 4.6;
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.ANNOUNCEMENT, { text });
    }
  }

  // -------------------------------------------------------------------------
  // WAVES & PHYSICAL HANGAR DEPLOYMENTS (FIX #1 & FIX #4)
  // -------------------------------------------------------------------------

  _pruneDeadEnemies() {
    for (let i = this.darts.length - 1; i >= 0; i--) {
      if (!this.darts[i].alive) this.darts.splice(i, 1);
    }
    for (let i = this.soldiers.length - 1; i >= 0; i--) {
      if (!this.soldiers[i].alive) this.soldiers.splice(i, 1);
    }
  }

  _countAliveDarts() {
    let n = 0;
    for (let i = 0; i < this.darts.length; i++) if (this.darts[i].alive) n++;
    return n;
  }

  _countAliveSoldiers() {
    let n = 0;
    for (let i = 0; i < this.soldiers.length; i++) if (this.soldiers[i].alive) n++;
    return n;
  }

  /**
   * Deploys reinforcements straight off the ACTIVE Enemy Mothership's hangars
   * while strictly respecting preset.maxFighters / preset.maxSoldiers.
   */
  _deployFromEnemyHangars(dartDesired, soldierDesired) {
    if (!this.mothership.active || this.mothership.dying || this.mothership.coreHp <= 0) {
      return { dartsSpawned: 0, soldiersSpawned: 0 };
    }
    this._pruneDeadEnemies();
    const { maxFighters, maxSoldiers } = this._getEnemyCaps();
    const aliveDarts = this._countAliveDarts();
    const aliveSoldiers = this._countAliveSoldiers();

    const dartBudget = Math.max(0, Math.min(dartDesired, maxFighters - aliveDarts));
    const soldierBudget = Math.max(0, Math.min(soldierDesired, maxSoldiers - aliveSoldiers));

    let dartsSpawned = 0;
    for (let i = 0; i < dartBudget; i++) {
      if (this._spawnDart(i)) dartsSpawned++;
    }
    let soldiersSpawned = 0;
    for (let i = 0; i < soldierBudget; i++) {
      if (this._spawnSoldier(i)) soldiersSpawned++;
    }
    return { dartsSpawned, soldiersSpawned };
  }

  _spawnWave() {
    // FIX #4: NEVER replace, retreat, or despawn an alive Enemy Mothership!
    // Only warp in the next variant when no Mothership is currently active.
    const spawningNewMothership = !this.mothership.active && !this.mothership.dying;
    if (spawningNewMothership) {
      this.wave++;
    }
    this.waveTelegraphed = false;
    const def = WAVES[Math.min(Math.max(0, this.wave - 1), WAVES.length - 1)];

    if (spawningNewMothership) {
      const nextVariant = ENEMY_VARIANT_ORDER[this._variantIndex % ENEMY_VARIANT_ORDER.length];
      this._variantIndex++;
      if (this.mothership.variantId !== nextVariant) {
        this._buildEnemyMothership(nextVariant, true);
      }

      // Spawn directly ahead of Friendly Carrier along its +Z vista so warp-in frames dramatically!
      this._friendlyLocalToWorld(
        WORLD.enemyMothershipAnchor[0],
        WORLD.enemyMothershipAnchor[1],
        WORLD.enemyMothershipAnchor[2],
        _vTmp
      );
      this.enemyMsGroup.position.copy(_vTmp);
      this.enemyMsGroup.rotation.set(0, 0, 0);
      this.enemyMsGroup.updateMatrixWorld(true);
      this.enemyMsGroup.visible = true;
      this.mothership.active = true;
      this.mothership.dying = false;
      this.mothership.warpTimer = 1.5; // 1.5s stretch arrival!
      this.mothership.respawnCooldown = 0;
      this.mothership.deployTimer = 14.0; // First reinforcement sortie after warp-in
      this.mothership.coreHp = this.mothership.coreMaxHp;
      this.mothership.shieldActive = true;
      if (this.enemyMsData.shieldBubbleAnchor) this.enemyMsData.shieldBubbleAnchor.visible = true;
      for (const g of this.shieldGens) {
        g.alive = true;
        g.hp = g.maxHp;
        g.object.visible = true;
      }
      for (const t of this.turrets) {
        t.alive = true;
        t.hp = t.maxHp;
        t.object.visible = true;
        t.suppressionDeg = 0;
        t.suppressionTimer = 0;
        t.burstRemaining = 0;
        t.telegraphTimer = 0;
        t.hasAcquiredTarget = false;
      }
      this._announce(`WAVE ${this.wave}: ${this.mothership.variantName.toUpperCase()} INBOUND!`);
      if (this.vfxPool) {
        this.vfxPool.spawnHyperspaceFlash([_vTmp.x, _vTmp.y, _vTmp.z], '#ec4899');
      }
      if (this.cameraSys) this.cameraSys.addShake(0.85);
      if (this.audioSynth) this.audioSynth.playHyperspaceHorn();
    }

    // Continuous hangar deployments from the live Enemy Mothership (capped by preset!)
    const dartDesired = Math.min(8, (def ? def.enemyDarts : 4) + (this.wave > 3 ? 1 : 0));
    const boarderDesired = Math.min(7, def ? def.boarders : 3);
    this._deployFromEnemyHangars(dartDesired, boarderDesired);

    // Keep waveTimer tracking the next periodic sortie while the current Mothership stays alive!
    this.waveTimer = spawningNewMothership ? 18.0 : 16.0;
    this.mothership.deployTimer = this.waveTimer;

    if (spawningNewMothership && this.eventBus) {
      this.eventBus.emit(EVENTS.WAVE_SPAWNED, {
        wave: this.wave,
        name: def ? def.name : `Wave ${this.wave}`,
        announcement: this.announcement,
      });
    }
  }

  _spawnDart(idx) {
    // FIX #1: Every Syndicate Dart launches physically out of the Enemy Mothership's twin side hangars!
    if (!this.mothership.active || this.mothership.dying || !this.enemyMsGroup) return null;
    const { maxFighters } = this._getEnemyCaps();
    if (this._countAliveDarts() >= maxFighters) return null;

    const seq = ++this._enemySeq;
    const id = `dart_${seq}`;
    const root = new THREE.Group();
    root.name = id;
    const visual = createEnemyFighterModel(this.materials);
    visual.rotation.y = Math.PI;
    root.add(visual);

    // Protect dynamic/animated sockets & ship-locked exhaust plumes before merging static Dart hull plates
    const thrusterC = visual.getObjectByName('thrusterC') || visual.userData?.sockets?.thrusterC || null;
    const shieldBubble = visual.getObjectByName('shieldBubble') || visual.userData?.sockets?.shieldBubble || null;
    const muzzleSocket = visual.getObjectByName('muzzleSocket') || visual.userData?.sockets?.muzzleSocket || null;
    [thrusterC, shieldBubble, muzzleSocket].forEach((n) => {
      if (n) n.userData.noMerge = true;
    });
    mergeStaticByMaterial(visual, {
      namePrefix: `dartStatic_${seq}`,
      extraSkipNames: /thrusterC|exhaust|machDiamond|machRing|shieldBubble|canopyGlass|muzzleSocket|wingTip/i,
    });

    const rawCones = thrusterC?.userData?.exhaustCone;
    const rawCores = thrusterC?.userData?.exhaustCore;
    const exhaustCones = Array.isArray(rawCones) ? rawCones : (rawCones ? [rawCones] : []);
    const exhaustCores = Array.isArray(rawCores) ? rawCores : (rawCores ? [rawCores] : []);

    root.traverse((c) => {
      if (c.isMesh) c.userData = { targetType: 'dart', targetId: id, enemyId: id };
    });

    // Place Dart right inside/at the live port or starboard side hangar opening
    const bays = this._getEnemyHangarBays();
    const useRight = (this._bayToggle++ % 2) === 1;
    const bay = useRight ? bays.sideRight : bays.sideLeft;
    this.enemyMsGroup.updateMatrixWorld(false);
    root.position.set(
      bay[0],
      bay[1] + randRange(-1.4, 1.4),
      bay[2] + randRange(-bays.sideSpreadZ, bays.sideSpreadZ)
    );
    this.enemyMsGroup.localToWorld(root.position);

    // Compute world-space outward launch velocity blasting straight out the side hangar bay!
    this.enemyMsGroup.getWorldQuaternion(_qEnemy);
    const launchDir = new THREE.Vector3(useRight ? 1 : -1, randRange(-0.08, 0.16), -0.35)
      .normalize()
      .applyQuaternion(_qEnemy)
      .normalize();
    const initVel = launchDir.clone().multiplyScalar(42.0);
    _vLook.copy(root.position).sub(launchDir);
    root.lookAt(_vLook);

    if (this.scene) this.scene.add(root);

    const angle = (useRight ? 0.3 : Math.PI - 0.3) + randRange(-0.45, 0.45) + idx * 0.35;
    const dartRec = {
      id,
      label: `Dart #${seq}`,
      type: 'dart',
      root,
      visual,
      thrusterC,
      exhaustCones,
      exhaustCores,
      pos: root.position,
      velocity: initVel,
      launchDir,
      launchTimer: randRange(1.05, 1.45),
      hp: ENEMY_TYPES.dart.hp,
      shield: ENEMY_TYPES.dart.shield,
      alive: true,
      orbitAngle: angle,
      orbitRadius: randRange(38, 64),
      orbitHeight: randRange(10, 26),
      orbitSpeed: randRange(0.42, 0.58) * (useRight ? 1 : -1),
      // Fair fighter combat state: hangar launch -> approach -> strafe -> cooloff
      baseSpreadDeg: randRange(7.5, 13.5),
      suppressionDeg: 0,
      suppressionTimer: 0,
      fireTimer: randRange(1.6, 2.8),
      burstRemaining: 0,
      telegraphTimer: 0,
      passState: 'launching', // 'launching' | 'approach' | 'strafe' | 'cooloff'
      passTimer: randRange(1.4, 2.8),
      hasAcquiredTarget: false,
      reactionTimer: 0,
      stunTimer: 0,
    };
    this.darts.push(dartRec);
    if (this.onFighterSpawned) this.onFighterSpawned(visual, dartRec);
    else if (this.polish) this.polish.registerShipTrail(visual, null, null, '#f472b6');
    return dartRec;
  }

  _spawnSoldier(idx) {
    // FIX #1: Every Raider deploys physically off the Enemy Mothership's open front boarding bay
    // or twin side hangar openings — NEVER next to the Friendly Carrier!
    if (!this.mothership.active || this.mothership.dying || !this.enemyMsGroup) return null;
    const { maxSoldiers } = this._getEnemyCaps();
    if (this._countAliveSoldiers() >= maxSoldiers) return null;

    const seq = ++this._enemySeq;
    const id = `soldier_${seq}`;
    const root = new THREE.Group();
    root.name = id;
    const model = createEnemySoldierModel(this.materials);
    model.rotation.y = Math.PI;
    root.add(model);

    const rig = buildHumanoidRig(model);
    const gun = createWeaponModel('ion_cutter', this.materials);
    gun.rotation.y = Math.PI;
    rig.attachWeapon(gun);

    const animator = new HumanoidAnimator(rig);
    root.traverse((c) => {
      if (c.isMesh) c.userData = { targetType: 'soldier', targetId: id, enemyId: id };
    });

    // Alternate between open front boarding bay (-Z) and twin side hangar openings (±X)
    const bays = this._getEnemyHangarBays();
    const baySlot = (this._bayToggle++ + idx) % 4;
    let localX = 0;
    let localY = 0;
    let localZ = 0;
    let localExitX = 0;
    let localExitZ = -1;
    let laneX = randRange(-7.5, 7.5);
    if (baySlot === 0 || baySlot === 2) {
      // Open front boarding bay
      localX = randRange(-bays.frontSpreadX, bays.frontSpreadX);
      localY = bays.frontBay[1] + randRange(0.4, 1.8);
      localZ = bays.frontBay[2] + randRange(-2.5, 1.5);
      localExitX = 0;
      localExitZ = -1;
      laneX = randRange(-6.5, 6.5);
    } else if (baySlot === 1) {
      // Port side hangar opening
      localX = bays.sideLeft[0];
      localY = bays.sideLeft[1] + randRange(-1.0, 1.6);
      localZ = bays.sideLeft[2] + randRange(-bays.sideSpreadZ, bays.sideSpreadZ);
      localExitX = -1;
      localExitZ = -0.2;
      laneX = randRange(-22.0, -9.0);
    } else {
      // Starboard side hangar opening
      localX = bays.sideRight[0];
      localY = bays.sideRight[1] + randRange(-1.0, 1.6);
      localZ = bays.sideRight[2] + randRange(-bays.sideSpreadZ, bays.sideSpreadZ);
      localExitX = 1;
      localExitZ = -0.2;
      laneX = randRange(9.0, 22.0);
    }

    this.enemyMsGroup.updateMatrixWorld(false);
    root.position.set(localX, localY, localZ);
    this.enemyMsGroup.localToWorld(root.position);

    this.enemyMsGroup.getWorldQuaternion(_qEnemy);
    const launchDir = new THREE.Vector3(localExitX, randRange(0.0, 0.14), localExitZ)
      .normalize()
      .applyQuaternion(_qEnemy)
      .normalize();
    const initVel = launchDir.clone().multiplyScalar(24.0);
    const initYaw = Math.atan2(-launchDir.x, -launchDir.z);
    root.rotation.y = initYaw;

    if (this.scene) this.scene.add(root);

    const soldierRec = {
      id,
      label: `Raider #${seq}`,
      type: 'soldier',
      root,
      rig,
      animator,
      pos: root.position,
      velocity: initVel,
      facingYaw: initYaw,
      hp: ENEMY_TYPES.soldier.hp,
      shield: ENEMY_TYPES.soldier.shield,
      alive: true,
      // Visible jetpack boarding transit across space -> Friendly Carrier +Z launch gate!
      phase: 'deploying_transit', // 'deploying_transit' | 'boarding'
      launchTimer: randRange(0.85, 1.25),
      transitSpeed: randRange(21.0, 25.0),
      transitLaneX: laneX,
      transitLaneY: randRange(1.8, 9.5),
      weaveFreq: randRange(0.75, 1.25),
      weaveAmp: randRange(4.0, 8.5),
      weavePhase: randRange(0, Math.PI * 2),
      transitAge: 0,
      plumeTimer: randRange(0.0, 0.04),
      // Fair soldier combat state: 7°–12° base spread, burst-fire + pauses, reaction delay, suppression
      baseSpreadDeg: randRange(7.0, 12.0),
      suppressionDeg: 0,
      suppressionTimer: 0,
      fireTimer: randRange(0.75, 1.5),
      burstRemaining: 0,
      telegraphTimer: 0,
      hasAcquiredTarget: false,
      reactionTimer: 0,
      strafeDir: idx % 2 === 0 ? 1 : -1,
      strafeTimer: randRange(1.4, 2.8),
      stunTimer: 0,
      hitFlash: 0,
    };
    this.soldiers.push(soldierRec);
    return soldierRec;
  }

  // -------------------------------------------------------------------------
  // MAIN UPDATE
  // -------------------------------------------------------------------------

  update(dt, ctx = {}) {
    const { player, shipSys, playing = true } = ctx;
    if (ctx.collisionWorld && !this.collisionWorld) this.collisionWorld = ctx.collisionWorld;
    if (ctx.gadgetSystem && !this.gadgetSystem) this.gadgetSystem = ctx.gadgetSystem;
    if (ctx.preset && typeof ctx.preset === 'object') this.preset = ctx.preset;

    if (this.announceTimer > 0) {
      this.announceTimer = Math.max(0, this.announceTimer - dt);
    }
    if (this._playerFocusTarget) {
      this._playerFocusTarget.timer -= dt;
      if (this._playerFocusTarget.timer <= 0) this._playerFocusTarget = null;
    }
    if (this._pingFallbackTimer > 0) {
      this._pingFallbackTimer = Math.max(0, this._pingFallbackTimer - dt);
    }

    // Animate Friendly Mothership core & hyperdrive ring ALWAYS (even on title screen!)
    if (this.friendlyMs && this.friendlyMs.group) {
      animateFriendlyMothership(
        this.friendlyMs.group,
        dt,
        this.hyperdrivePct,
        this.friendlyCoreHp / this.friendlyCoreMaxHp
      );
    }

    if (!playing) {
      this._updateBots(dt, player, shipSys, true);
      return { status: 'playing' };
    }

    // 1. Steady Hyperdrive repair (0 -> 100% = Victory Jump!)
    this.hyperdrivePct = Math.min(100, this.hyperdrivePct + MATCH.hyperdriveBaseRepairPerSec * dt);
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.HYPERDRIVE_PROGRESS, { pct: this.hyperdrivePct });
    }

    if (this.hyperdrivePct >= 100) {
      if (this.audioSynth) this.audioSynth.playVictoryJump();
      return { status: 'victory' };
    }
    if (this.friendlyCoreHp <= 0) {
      if (this.audioSynth) this.audioSynth.playDefeatAlarm();
      return { status: 'defeat' };
    }

    // 2. Enemy Mothership lifecycle & continuous hangar deployments (FIX #4)
    //    - Alive Mothership NEVER leaves or gets replaced until Core hits 0 HP!
    //    - Next variant (dread_carrier -> rail_cruiser -> hive_barge) queues 7s after death explosion!
    if (this.mothership.active) {
      if (this.mothership.warpTimer > 0) {
        this.mothership.warpTimer = Math.max(0, this.mothership.warpTimer - dt);
      }
      if (this.mothership.dying) {
        this.mothership.deathTimer -= dt;
        if (Math.random() < dt * 7 && this.vfxPool) {
          _vTmp.set(
            this.enemyMsGroup.position.x + randRange(-28, 28),
            this.enemyMsGroup.position.y + randRange(-10, 14),
            this.enemyMsGroup.position.z + randRange(-38, 38)
          );
          this.vfxPool.spawnExplosion(_vTmp, randRange(7, 14), Math.random() > 0.4 ? '#f59e0b' : '#ec4899');
        }
        if (this.mothership.deathTimer <= 0) {
          this.mothership.active = false;
          this.mothership.dying = false;
          this.enemyMsGroup.visible = false;
          this.mothership.respawnCooldown = 7.0; // Queue next Enemy Mothership variant in 7.0s!
          this.waveTimer = 7.0;
          this.waveTelegraphed = false;
          this._announce('CAPITAL SHIP DESTROYED — NEXT WARP SIGNATURE IN 7S');
        }
      } else {
        // Alive Enemy Mothership stays on station & keeps deploying hangar sorties (capped by preset!)
        this.waveTimer -= dt;
        this.mothership.deployTimer -= dt;
        if (this.mothership.deployTimer <= 0) {
          const def = WAVES[Math.min(Math.max(0, this.wave - 1), WAVES.length - 1)];
          const dartBatch = Math.min(3, Math.max(2, (def ? def.enemyDarts : 3) - 1));
          const raiderBatch = Math.min(3, Math.max(2, def ? def.boarders : 2));
          this._deployFromEnemyHangars(dartBatch, raiderBatch);
          this.mothership.deployTimer = 15.0;
          this.waveTimer = 15.0;
        }
      }
    } else {
      // No Mothership alive: count down either initial Wave 1 delay or post-death respawnCooldown (7s)
      if (this.mothership.respawnCooldown > 0) {
        this.mothership.respawnCooldown = Math.max(0, this.mothership.respawnCooldown - dt);
        this.waveTimer = this.mothership.respawnCooldown;
      } else {
        this.waveTimer -= dt;
      }
      if (!this.waveTelegraphed && this.waveTimer <= 3.0 && this.waveTimer > 0) {
        this.waveTelegraphed = true;
        this._announce(`INCOMING: HYPERSPACE SIGNATURE (${Math.ceil(this.waveTimer)}S)`);
        if (this.audioSynth) this.audioSynth.playHyperspaceHorn();
      }
      if (this.waveTimer <= 0) {
        this._spawnWave();
      }
    }

    const evasionMult = this._getTargetEvasionMult(player, shipSys);

    // 3. Animate Enemy Mothership & point-defense turrets
    if (this.mothership.active) {

      // Preserve MothershipFlightController broadside cruise transform when not warping/dying!
      const isWarping = this.mothership.warpTimer > 0;
      const flightOwnsTransform = Boolean(ctx.mothershipFlight && !isWarping && !this.mothership.dying);
      let savedPx = 0, savedPy = 0, savedPz = 0, savedRx = 0, savedRy = 0, savedRz = 0;
      if (flightOwnsTransform) {
        savedPx = this.enemyMsGroup.position.x;
        savedPy = this.enemyMsGroup.position.y;
        savedPz = this.enemyMsGroup.position.z;
        savedRx = this.enemyMsGroup.rotation.x;
        savedRy = this.enemyMsGroup.rotation.y;
        savedRz = this.enemyMsGroup.rotation.z;
      }

      animateEnemyMothership(this.enemyMsGroup, dt, {
        isWarping,
        warpProgress: 1 - this.mothership.warpTimer / 1.5,
        shieldActive: this.mothership.shieldActive,
        coreHpPct: this.mothership.coreHp / this.mothership.coreMaxHp,
        isDying: this.mothership.dying,
        deathProgress: this.mothership.dying ? 1 - this.mothership.deathTimer / 4.0 : 0,
      });

      if (flightOwnsTransform) {
        this.enemyMsGroup.position.set(savedPx, savedPy, savedPz);
        this.enemyMsGroup.rotation.set(savedRx, savedRy, savedRz);
        this.enemyMsGroup.updateMatrixWorld(true);
      }

      this._updateTurrets(dt, player, shipSys, evasionMult);
    }

    // 4. Update Syndicate Dart Fighters (fair strafing runs + spread + LOS)
    this._updateDarts(dt, player, shipSys, evasionMult);

    // 5. Update Boarding Enemy Soldiers (burst fire + spread + LOS + cover sliding)
    this._updateSoldiers(dt, player, shipSys, evasionMult);

    // 6. Update friendly Breacher charges planted by KNOX-1
    this._updateFriendlyCharges(dt);

    // 7. Update 3 AI Squad Bots (KNOX-1, LYRA-2, ORIN-3)
    this._updateBots(dt, player, shipSys, false);

    return { status: 'playing' };
  }

  // -------------------------------------------------------------------------
  // POINT-DEFENSE TURRETS (Telegraph + Burst + Spread + LOS)
  // -------------------------------------------------------------------------

  _updateTurrets(dt, player, shipSys, evasionMult) {
    if (this.mothership.dying) return;
    const inShip = Boolean(shipSys && shipSys.piloted);
    const pTargetPos = inShip
      ? shipSys.playerShip.root.position
      : (player && player.alive ? _vTarget.set(player.position.x, player.position.y + 1.05, player.position.z) : null);

    for (const t of this.turrets) {
      if (!t.alive) continue;
      if (t.suppressionTimer > 0) {
        t.suppressionTimer = Math.max(0, t.suppressionTimer - dt);
        t.suppressionDeg = Math.max(0, t.suppressionDeg - (t.suppressionDeg / Math.max(0.15, t.suppressionTimer + dt)) * dt);
      } else {
        t.suppressionDeg = 0;
      }

      if (t.stunTimer > 0) { t.stunTimer -= dt; t.burstRemaining = 0; t.telegraphTimer = 0; continue; }
      if (!pTargetPos) continue;

      t.object.getWorldPosition(_vStart);
      const dist = _vStart.distanceTo(pTargetPos);
      this._worldToFriendlyLocal(pTargetPos, _vFriendlyLocal);
      const canEngage = dist < ENEMY_TYPES.turret.range
        && _vFriendlyLocal.z > WORLD.hangar.launchGateZ + 2
        && this._hasLineOfSight(_vStart, pTargetPos);

      if (!canEngage) {
        t.hasAcquiredTarget = false;
        t.burstRemaining = 0;
        t.telegraphTimer = 0;
        continue;
      }

      // First-shot reaction delay
      if (!t.hasAcquiredTarget) {
        t.hasAcquiredTarget = true;
        t.reactionTimer = randRange(0.45, 0.85);
        t.fireTimer = 0;
      }
      if (t.reactionTimer > 0) { t.reactionTimer -= dt; continue; }

      // Telegraph flash before opening fire
      if (t.telegraphTimer > 0) {
        t.telegraphTimer -= dt;
        if (this.vfxPool && Math.random() < dt * 16) {
          _vDir.subVectors(pTargetPos, _vStart).normalize();
          this.vfxPool.spawnMuzzleFlash(_vStart, _vDir, '#fb7185', 1.05);
        }
        continue;
      }

      t.fireTimer -= dt;
      if (t.fireTimer <= 0) {
        if (t.burstRemaining <= 0) {
          t.burstRemaining = randInt(2, 3);
          t.telegraphTimer = 0.34;
          t.fireTimer = 0.02;
          continue;
        }
        const totalSpread = t.baseSpreadDeg * evasionMult + t.suppressionDeg;
        this._fireEnemyProjectile({
          origin: _vStart,
          targetCenter: pTargetPos,
          maxRange: ENEMY_TYPES.turret.range,
          spreadDeg: totalSpread,
          color: '#ef4444',
          tracerWidth: 0.16,
          tracerLife: 0.17,
          damage: ENEMY_TYPES.turret.damage * (inShip ? 0.72 : 0.60),
          hitboxRadius: inShip ? 3.25 : 0.62,
          sourceLabel: 'turret',
          player,
          shipSys,
        });
        t.burstRemaining--;
        t.fireTimer = t.burstRemaining > 0 ? randRange(0.20, 0.28) : randRange(1.6, 2.6);
      }
    }
  }

  // -------------------------------------------------------------------------
  // SYNDICATE DART FIGHTERS (Strafing Runs + Break-Away + Spread + LOS)
  // -------------------------------------------------------------------------

  _updateDarts(dt, player, shipSys, evasionMult) {
    const inShip = Boolean(shipSys && shipSys.piloted);
    const pPos = inShip
      ? shipSys.playerShip.root.position
      : (player && player.alive ? _vTarget.set(player.position.x, player.position.y + 1.08, player.position.z) : null);
    const playerOutside = Boolean(pPos && this._worldToFriendlyLocal(pPos, _vFriendlyLocal).z > WORLD.hangar.launchGateZ - 3);
    this._getFriendlyPos(_vFriendlyPos);

    for (const d of this.darts) {
      if (!d.alive) continue;

      // Decay suppression smoothly over 1.8s
      if (d.suppressionTimer > 0) {
        d.suppressionTimer = Math.max(0, d.suppressionTimer - dt);
        const decayRate = Math.max(3.33, d.suppressionDeg / Math.max(0.15, d.suppressionTimer + dt));
        d.suppressionDeg = d.suppressionTimer <= 0 ? 0 : Math.max(0, d.suppressionDeg - decayRate * dt);
      }

      if (d.stunTimer > 0) {
        d.stunTimer -= dt;
        d.burstRemaining = 0;
        d.telegraphTimer = 0;
        continue;
      }

      let moveSpeed = ENEMY_TYPES.dart.speed;

      // Initial hangar catapult launch phase: scream cleanly out the Enemy Mothership side hangar bay!
      if (d.passState === 'launching') {
        d.launchTimer -= dt;
        moveSpeed = ENEMY_TYPES.dart.speed * 1.32;
        if (d.launchDir) {
          _vDesired.copy(d.launchDir).multiplyScalar(moveSpeed);
          d.velocity.lerp(_vDesired, 1 - Math.exp(-3.2 * dt));
        }
        d.root.position.addScaledVector(d.velocity, dt);
        _vDir.copy(d.velocity);
        const vl = _vDir.length();
        if (vl > 0.5) {
          _vDir.multiplyScalar(1 / vl);
          _vLook.copy(d.root.position).sub(_vDir);
          d.root.lookAt(_vLook);
        }
        if (d.launchTimer <= 0) {
          d.passState = 'approach';
          d.passTimer = randRange(1.5, 2.5);
        }
      } else {
        // Pass state machine: approach -> strafe -> cooloff (gives clear dodge/chase rhythm!)
        d.passTimer -= dt;
        if (d.passTimer <= 0) {
          if (d.passState === 'approach') {
            d.passState = 'strafe';
            d.passTimer = randRange(1.8, 2.8);
          } else if (d.passState === 'strafe') {
            d.passState = 'cooloff';
            d.passTimer = randRange(1.8, 3.0);
            d.burstRemaining = 0;
            d.telegraphTimer = 0;
          } else {
            d.passState = 'approach';
            d.passTimer = randRange(1.5, 2.5);
          }
        }

        // Curved orbital flight pattern centered around the LIVE Friendly Carrier!
        const speedMult = d.passState === 'cooloff' ? 1.18 : (d.passState === 'strafe' ? 0.90 : 1.0);
        d.orbitAngle += dt * d.orbitSpeed * speedMult;
        const radiusMod = d.passState === 'cooloff' ? d.orbitRadius + 14 : d.orbitRadius;
        const localZ = d.passState === 'cooloff'
          ? 86 + Math.sin(d.orbitAngle) * 32
          : 60 + Math.sin(d.orbitAngle) * 30;

        this._friendlyLocalToWorld(
          Math.cos(d.orbitAngle) * radiusMod,
          d.orbitHeight + Math.sin(d.orbitAngle * 2.1) * 5.0,
          localZ,
          _vTmp
        );

        _vDir.subVectors(_vTmp, d.root.position);
        const dist = _vDir.length();
        moveSpeed = ENEMY_TYPES.dart.speed * speedMult;
        if (dist > 0.5) {
          _vDir.multiplyScalar(1 / dist);
          const step = Math.min(dist, moveSpeed * dt);
          _vDesired.copy(_vDir).multiplyScalar(step / Math.max(dt, 1e-4));
          d.velocity.lerp(_vDesired, 1 - Math.exp(-4.8 * dt));
          d.root.position.addScaledVector(d.velocity, dt);
          _vDir.copy(d.velocity);
          const vl = _vDir.length();
          if (vl > 0.4) {
            _vDir.multiplyScalar(1 / vl);
            _vLook.copy(d.root.position).sub(_vDir);
            d.root.lookAt(_vLook);
          }
        } else {
          d.velocity.set(0, 0, 0);
        }
      }

      animateEnemyFighter(d.visual, dt, {
        speed: moveSpeed,
        turnRate: Math.sin(d.orbitAngle) * 0.75 * Math.sign(d.orbitSpeed),
      });

      // Scale ship-locked exhaustCone / exhaustCore arrays cleanly along local -Z by speed (zero detached cones!)
      if (d.thrusterC) d.thrusterC.scale.set(1, 1, 1);
      if (d.exhaustCones && d.exhaustCones.length > 0) {
        const spdNorm = clamp(moveSpeed / Math.max(1, ENEMY_TYPES.dart.speed), 0.25, 1.45);
        const flicker = 0.93 + Math.sin(performance.now() * 0.045 + d.orbitAngle * 3.0) * 0.07;
        const coneLen = (0.95 + spdNorm * 1.45) * flicker;
        const coneRad = 0.85 + spdNorm * 0.22;
        for (let ei = 0; ei < d.exhaustCones.length; ei++) {
          const c = d.exhaustCones[ei];
          if (c) c.scale.set(coneRad, coneRad, coneLen);
        }
        if (d.exhaustCores) {
          for (let ei = 0; ei < d.exhaustCores.length; ei++) {
            const cr = d.exhaustCores[ei];
            if (cr) cr.scale.set(coneRad * 0.74, coneRad * 0.74, coneLen * 0.76);
          }
        }
      }

      if (d.passState === 'cooloff' || d.passState === 'launching') continue;

      // Check engagement against player in EVA/ship vs hangar exterior harassment
      let engagePlayer = false;
      if (playerOutside) {
        const pd = d.root.position.distanceTo(pPos);
        if (pd < ENEMY_TYPES.dart.range && this._hasLineOfSight(d.root.position, pPos)) {
          engagePlayer = true;
        }
      }

      // First-shot reaction delay on acquiring player
      if (engagePlayer && !d.hasAcquiredTarget) {
        d.hasAcquiredTarget = true;
        d.reactionTimer = randRange(0.50, 0.90);
      } else if (!engagePlayer) {
        d.hasAcquiredTarget = false;
      }
      if (engagePlayer && d.reactionTimer > 0) {
        d.reactionTimer -= dt;
        continue;
      }

      // Short telegraph flash right before opening a strafing burst
      if (d.telegraphTimer > 0) {
        d.telegraphTimer -= dt;
        if (this.vfxPool && Math.random() < dt * 16) {
          const aimPt = engagePlayer
            ? pPos
            : this._friendlyLocalToWorld(0, 4.2, WORLD.hangar.launchGateZ + 1.0, _vCore);
          _vDir.subVectors(aimPt, d.root.position).normalize();
          this.vfxPool.spawnMuzzleFlash(d.root.position, _vDir, '#fda4af', 1.15);
        }
        continue;
      }

      d.fireTimer -= dt;
      if (d.fireTimer <= 0) {
        if (engagePlayer) {
          if (d.burstRemaining <= 0) {
            d.burstRemaining = randInt(3, 5);
            d.telegraphTimer = 0.28;
            d.fireTimer = 0.02;
            continue;
          }
          const totalSpread = d.baseSpreadDeg * evasionMult + d.suppressionDeg;
          this._fireEnemyProjectile({
            origin: d.root.position,
            targetCenter: pPos,
            maxRange: ENEMY_TYPES.dart.range,
            spreadDeg: totalSpread,
            color: '#f472b6',
            tracerWidth: 0.14,
            tracerLife: 0.17,
            damage: ENEMY_TYPES.dart.damage * (inShip ? 0.92 : 0.58),
            hitboxRadius: inShip ? 3.2 : 0.60,
            sourceLabel: 'dart',
            player,
            shipSys,
          });
          d.burstRemaining--;
          d.fireTimer = d.burstRemaining > 0 ? randRange(0.16, 0.24) : randRange(1.3, 2.1);
        } else {
          // Fair harassment volley at the LIVE Friendly Carrier Launch Gate exterior shield lip!
          this._friendlyLocalToWorld(randRange(-6.5, 6.5), randRange(2.4, 5.2), WORLD.hangar.launchGateZ + 0.5, _vCore);
          if (d.root.position.distanceTo(_vCore) < 165) {
            if (this.vfxPool) {
              this.vfxPool.spawnTracer(d.root.position, _vCore, '#f472b6', 0.12, 0.18);
              this.vfxPool.spawnImpactSpark(_vCore, null, '#f472b6');
            }
            this.damageFriendlyCore(3.0);
          }
          d.fireTimer = randRange(2.8, 4.4);
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // BOARDING ENEMY SOLDIERS (Spread Cone + Burst Fire + LOS + Cover Slide)
  // -------------------------------------------------------------------------

  _updateSoldiers(dt, player, shipSys, evasionMult) {
    const coreAnchor = this._friendlyLocalToWorld(0, 1.15, WORLD.hangar.minZ + 1.8, _vCore);
    const inShip = Boolean(shipSys && shipSys.piloted);
    const h = WORLD.hangar;

    for (const s of this.soldiers) {
      if (!s.alive) continue;
      s.hitFlash = Math.max(0, s.hitFlash - dt * 4);

      // Decay suppression smoothly over 1.8s
      if (s.suppressionTimer > 0) {
        s.suppressionTimer = Math.max(0, s.suppressionTimer - dt);
        const decayRate = Math.max(3.33, s.suppressionDeg / Math.max(0.15, s.suppressionTimer + dt));
        s.suppressionDeg = s.suppressionTimer <= 0 ? 0 : Math.max(0, s.suppressionDeg - decayRate * dt);
      }

      if (s.stunTimer > 0) {
        s.stunTimer -= dt;
        s.burstRemaining = 0;
        s.telegraphTimer = 0;
        s.velocity.set(0, 0, 0);
        s.animator.update(dt, { isDead: false, hitFlinch: 0.65 });
        continue;
      }

      // ---------------------------------------------------------------------
      // PHASE 1: deploying_transit — Jetpack across open space from the Enemy
      // Mothership's hangars straight toward Friendly Carrier +Z launch gate!
      // ---------------------------------------------------------------------
      if (s.phase === 'deploying_transit') {
        s.transitAge += dt;
        if (s.launchTimer > 0) s.launchTimer = Math.max(0, s.launchTimer - dt);

        // Live target at Friendly Carrier's open +Z launch gate
        this._worldToFriendlyLocal(s.root.position, _vFriendlyLocal);
        const distToGateLocal = Math.hypot(_vFriendlyLocal.x, _vFriendlyLocal.z - h.launchGateZ);

        // Gently funnel from flanking transit lanes into the central 26m launch gate opening!
        const laneBlend = clamp((distToGateLocal - 22) / 90, 0, 1);
        const weave = Math.sin(s.transitAge * s.weaveFreq + s.weavePhase) * s.weaveAmp * laneBlend;
        const aimLocalX = clamp(s.transitLaneX * laneBlend + weave, -28, 28);
        const aimLocalY = distToGateLocal > 20 ? (s.transitLaneY * laneBlend + 2.4 * (1 - laneBlend)) : 1.0;
        const aimLocalZ = distToGateLocal > 18 ? (h.launchGateZ + 4.5) : (h.launchGateZ - 3.5);

        this._friendlyLocalToWorld(aimLocalX, aimLocalY, aimLocalZ, _vGateWorld);

        _vDir.subVectors(_vGateWorld, s.root.position);
        const distToGoal = _vDir.length();
        if (distToGoal > 0.2) _vDir.multiplyScalar(1 / distToGoal);

        // While clearing the Enemy Mothership hangar mouth, blend launch impulse cleanly
        if (s.launchTimer <= 0) {
          _vDesired.copy(_vDir).multiplyScalar(s.transitSpeed);
          s.velocity.lerp(_vDesired, 1 - Math.exp(-3.0 * dt));
        }
        s.root.position.addScaledVector(s.velocity, dt);

        // Avoid clipping asteroids / hulls once clear of Enemy Mothership bay mouth
        if (s.launchTimer <= 0 && this.collisionWorld && typeof this.collisionWorld.resolveSphere === 'function') {
          _vTmp.set(s.root.position.x, s.root.position.y + 0.85, s.root.position.z);
          this.collisionWorld.resolveSphere(_vTmp, DIMENSIONS.enemySoldier.radius, s.velocity);
          s.root.position.set(_vTmp.x, _vTmp.y - 0.85, _vTmp.z);
        }

        // Emit glowing magenta jetpack plumes during space transit!
        if (this.vfxPool) {
          s.plumeTimer -= dt;
          if (s.plumeTimer <= 0) {
            s.plumeTimer = 0.055;
            if (s.rig && typeof s.rig.getSocketWorldPosition === 'function') {
              s.rig.getSocketWorldPosition('SOCKET_Jetpack_Nozzle_L', _vJetL);
              s.rig.getSocketWorldPosition('SOCKET_Jetpack_Nozzle_R', _vJetR);
            } else {
              _vJetL.set(s.root.position.x - 0.2, s.root.position.y + 1.0, s.root.position.z);
              _vJetR.set(s.root.position.x + 0.2, s.root.position.y + 1.0, s.root.position.z);
            }
            _vLaunchDir.copy(s.velocity);
            if (_vLaunchDir.lengthSq() > 0.1) _vLaunchDir.normalize().negate();
            else _vLaunchDir.copy(_vJetDir);
            this.vfxPool.spawnJetpackPlume(_vJetL, _vLaunchDir, 1.15, '#ec4899');
            this.vfxPool.spawnJetpackPlume(_vJetR, _vLaunchDir, 1.15, '#f472b6');
          }
        }

        // Face flight direction smoothly
        const curSpd = s.velocity.length();
        if (curSpd > 0.5) {
          const desiredYaw = Math.atan2(-s.velocity.x, -s.velocity.z);
          s.facingYaw = smoothAngle(s.facingYaw, desiredYaw, 7.5, dt);
          s.root.rotation.y = s.facingYaw;
        }

        // Opportunistic inaccurate transit burst if player flies close in Viper-Mk4 / EVA!
        const playerOutPos = inShip
          ? shipSys.playerShip.root.position
          : (player && player.alive && player.isEva ? _vTarget.set(player.position.x, player.position.y + 1.08, player.position.z) : null);
        let firingTransit = false;
        if (playerOutPos && s.launchTimer <= 0) {
          const pDist = s.root.position.distanceTo(playerOutPos);
          if (pDist < 58 && this._hasLineOfSight(s.root.position, playerOutPos)) {
            s.fireTimer -= dt;
            if (s.fireTimer <= 0) {
              firingTransit = true;
              _vStart.set(s.root.position.x, s.root.position.y + 1.35, s.root.position.z);
              this._fireEnemyProjectile({
                origin: _vStart,
                targetCenter: playerOutPos,
                maxRange: 62,
                spreadDeg: (s.baseSpreadDeg + 5.0) * evasionMult + s.suppressionDeg,
                color: '#ec4899',
                tracerWidth: 0.10,
                tracerLife: 0.15,
                damage: ENEMY_TYPES.soldier.damage * (inShip ? 0.55 : 0.72),
                hitboxRadius: inShip ? 3.1 : 0.60,
                sourceLabel: 'soldier',
                player,
                shipSys,
              });
              s.fireTimer = randRange(0.75, 1.35);
            }
          }
        }

        s.animator.update(dt, {
          speed: curSpd,
          velocityX: s.velocity.x,
          velocityY: s.velocity.y,
          velocityZ: s.velocity.z,
          moveForward: curSpd > 0.4 ? 1 : 0,
          isGrounded: false,
          isJetpacking: true,
          isFlying: true,
          isEVA: true,
          thrustH: clamp(curSpd / 18, 0, 1),
          isFiring: firingTransit,
          hitFlinch: s.hitFlash,
        });

        // Transition into hangar boarding combat once cleanly inside the +Z launch gate!
        this._worldToFriendlyLocal(s.root.position, _vFriendlyLocal);
        if (
          Math.abs(_vFriendlyLocal.x) <= h.launchGateWidth * 0.49
          && _vFriendlyLocal.z <= h.launchGateZ - 1.4
          && _vFriendlyLocal.z >= h.minZ + 0.5
          && _vFriendlyLocal.y <= h.ceilingY + 1.0
        ) {
          s.phase = 'boarding';
          s.velocity.y = 0;
          s.fireTimer = randRange(0.65, 1.15);
          s.hasAcquiredTarget = false;
          // Drop cleanly onto live hangar deck height
          _vFriendlyLocal.y = h.floorY;
          this._friendlyLocalToWorld(_vFriendlyLocal.x, _vFriendlyLocal.y, _vFriendlyLocal.z, s.root.position);
        }
        continue;
      }

      // ---------------------------------------------------------------------
      // PHASE 2: boarding — Tactical cover strafing & fair burst fire on deck
      // ---------------------------------------------------------------------
      // Target player if inside hangar & alive; otherwise flank aft toward LIVE Friendly Core
      const chasePlayer = Boolean(player && player.alive && !player.inShip && !player.isEva);
      const goalX = chasePlayer ? player.position.x : coreAnchor.x;
      const goalZ = chasePlayer ? player.position.z : coreAnchor.z;
      const goalY = chasePlayer ? player.position.y + 1.08 : coreAnchor.y;

      _vStart.set(s.root.position.x, s.root.position.y + 1.38, s.root.position.z);
      _vTarget.set(goalX, goalY, goalZ);

      const dx = goalX - s.root.position.x;
      const dz = goalZ - s.root.position.z;
      const dist = Math.hypot(dx, dz);
      const hasLOS = this._hasLineOfSight(_vStart, _vTarget);

      // Dynamic tactical strafing
      s.strafeTimer -= dt;
      if (s.strafeTimer <= 0) {
        s.strafeTimer = randRange(1.3, 2.5);
        s.strafeDir = Math.random() < 0.5 ? -1 : 1;
      }

      // Steering: advance when far OR when LOS blocked by cover, strafe at combat range!
      const nx = dist > 0.05 ? dx / dist : 0;
      const nz = dist > 0.05 ? dz / dist : 1;
      const desiredDist = chasePlayer ? 11.5 : 6.0;
      _vDesired.set(0, 0, 0);
      if (dist > desiredDist || !hasLOS) {
        _vDesired.x += nx * ENEMY_TYPES.soldier.moveSpeed;
        _vDesired.z += nz * ENEMY_TYPES.soldier.moveSpeed;
        if (!hasLOS) {
          // Sidestep around crate/cover
          _vDesired.x += -nz * s.strafeDir * ENEMY_TYPES.soldier.moveSpeed * 0.72;
          _vDesired.z += nx * s.strafeDir * ENEMY_TYPES.soldier.moveSpeed * 0.72;
        }
      } else if (chasePlayer) {
        // Lateral combat strafe while firing
        _vDesired.x += -nz * s.strafeDir * (ENEMY_TYPES.soldier.moveSpeed * 0.52);
        _vDesired.z += nx * s.strafeDir * (ENEMY_TYPES.soldier.moveSpeed * 0.52);
        if (dist < 6.0) {
          _vDesired.x -= nx * 2.4;
          _vDesired.z -= nz * 2.4;
        }
      }

      // Smooth velocity damping & wall/cover slide resolution
      const accelAlpha = 1 - Math.exp(-8.5 * dt);
      s.velocity.x += (_vDesired.x - s.velocity.x) * accelAlpha;
      s.velocity.z += (_vDesired.z - s.velocity.z) * accelAlpha;
      s.root.position.x += s.velocity.x * dt;
      s.root.position.z += s.velocity.z * dt;

      // Solid collision (body-center sphere handles moving Friendly Carrier walls cleanly!)
      if (this.collisionWorld && typeof this.collisionWorld.resolveSphere === 'function') {
        _vTmp.set(s.root.position.x, s.root.position.y + 0.85, s.root.position.z);
        this.collisionWorld.resolveSphere(_vTmp, DIMENSIONS.enemySoldier.radius, s.velocity);
        s.root.position.x = _vTmp.x;
        s.root.position.y = _vTmp.y - 0.85;
        s.root.position.z = _vTmp.z;
        // Keep Raider mag-locked onto live deck surface inside hangar
        this._worldToFriendlyLocal(s.root.position, _vFriendlyLocal);
        if (_vFriendlyLocal.z < h.launchGateZ + 0.2) {
          _vFriendlyLocal.y = h.floorY;
          this._friendlyLocalToWorld(_vFriendlyLocal.x, _vFriendlyLocal.y, _vFriendlyLocal.z, s.root.position);
        }
      } else {
        resolveHangarFallback(s.root.position, DIMENSIONS.enemySoldier.radius, false);
      }

      // Smooth facing lerp toward target
      const desiredYaw = Math.atan2(-dx, -dz);
      s.facingYaw = smoothAngle(s.facingYaw, desiredYaw, 9.5, dt);
      s.root.rotation.y = s.facingYaw;

      const curSpeed = Math.hypot(s.velocity.x, s.velocity.z);
      s.animator.update(dt, {
        speed: curSpeed,
        moveForward: curSpeed > 0.4 ? (nx * s.velocity.x + nz * s.velocity.z) / Math.max(0.5, curSpeed) : 0,
        moveRight: curSpeed > 0.4 ? (-nz * s.velocity.x + nx * s.velocity.z) / Math.max(0.5, curSpeed) : 0,
        isGrounded: true,
        isJetpacking: false,
        isFlying: false,
        isEVA: false,
        isFiring: s.burstRemaining > 0,
        hitFlinch: s.hitFlash,
      });

      // Combat engagement gated strictly by Line-of-Sight!
      const inRange = dist < (chasePlayer ? ENEMY_TYPES.soldier.range : 20.0);
      if (!inRange || !hasLOS) {
        s.hasAcquiredTarget = false;
        s.burstRemaining = 0;
        s.telegraphTimer = 0;
        continue;
      }

      // First-shot reaction delay on acquiring player
      if (chasePlayer && !s.hasAcquiredTarget) {
        s.hasAcquiredTarget = true;
        s.reactionTimer = randRange(0.45, 0.85);
      }
      if (chasePlayer && s.reactionTimer > 0) {
        s.reactionTimer -= dt;
        continue;
      }

      // Short telegraph flash before opening a burst
      if (s.telegraphTimer > 0) {
        s.telegraphTimer -= dt;
        if (this.vfxPool && Math.random() < dt * 16) {
          _vDir.subVectors(_vTarget, _vStart).normalize();
          this.vfxPool.spawnMuzzleFlash(_vStart, _vDir, '#fbbf24', 0.85);
        }
        continue;
      }

      s.fireTimer -= dt;
      if (s.fireTimer <= 0) {
        if (chasePlayer) {
          if (s.burstRemaining <= 0) {
            s.burstRemaining = randInt(2, 4);
            s.telegraphTimer = 0.22;
            s.fireTimer = 0.02;
            continue;
          }
          const totalSpread = s.baseSpreadDeg * evasionMult + s.suppressionDeg;
          this._fireEnemyProjectile({
            origin: _vStart,
            targetCenter: _vTarget,
            maxRange: ENEMY_TYPES.soldier.range,
            spreadDeg: totalSpread,
            color: '#ec4899',
            tracerWidth: 0.09,
            tracerLife: 0.14,
            damage: ENEMY_TYPES.soldier.damage * 0.88,
            hitboxRadius: 0.58,
            sourceLabel: 'soldier',
            player,
            shipSys,
          });
          s.burstRemaining--;
          // Readable cooldown pauses (0.95–1.80 s) between 2–4 round bursts!
          s.fireTimer = s.burstRemaining > 0 ? randRange(0.14, 0.22) : randRange(0.95, 1.80);
        } else {
          // Attacking aft reactor bulkhead (spread visibly against core wall!)
          applySpreadCone(_vDir.subVectors(coreAnchor, _vStart).normalize(), 4.5, _vSpreadDir);
          _vEnd.copy(_vStart).addScaledVector(_vSpreadDir, Math.min(dist, 22));
          if (this.vfxPool) this.vfxPool.spawnTracer(_vStart, _vEnd, '#ec4899', 0.10, 0.15);
          this.damageFriendlyCore(ENEMY_TYPES.soldier.damage * 0.72);
          s.fireTimer = randRange(0.9, 1.45);
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // KNOX-1 FRIENDLY BREACHER CHARGES (Warning-Labeled Heavy Core Bursts!)
  // -------------------------------------------------------------------------

  _plantFriendlyBreachCharge(bot, coreWorldPos) {
    if (!this.scene || !this.mothership.active || this.mothership.dying) return;
    const id = `BREACH-${++this._chargeSeq}`;
    const mat = new THREE.MeshBasicMaterial({ color: '#f97316' });
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    const grp = new THREE.Group();
    const orb = new THREE.Mesh(_breachGeo, mat);
    const ring = new THREE.Mesh(_breachRingGeo, ringMat);
    grp.add(orb, ring);

    // Stick directly onto the front face of the Enemy Core
    _vDir.subVectors(bot.root.position, coreWorldPos).normalize();
    grp.position.copy(coreWorldPos).addScaledVector(_vDir, DIMENSIONS.enemyMothership.coreRadius + 1.1);
    this.scene.add(grp);

    this._friendlyCharges.push({
      id,
      bot,
      mesh: grp,
      ring,
      mat,
      ringMat,
      fuse: 2.2,
      maxFuse: 2.2,
      chirpTimer: 0.55,
      damage: 320,
    });

    this._emitCallout(bot.id, bot.callsign, `[WARN] Breacher charge ${id} armed — 2.2s!`, 1.0);
    if (this.vfxPool) {
      this.vfxPool.spawnLimpetBeacon(grp.position, 0.2, '#f97316');
    }
  }

  _updateFriendlyCharges(dt) {
    for (let i = this._friendlyCharges.length - 1; i >= 0; i--) {
      const ch = this._friendlyCharges[i];
      ch.fuse -= dt;
      ch.chirpTimer -= dt;
      const pct = 1 - clamp(ch.fuse / ch.maxFuse, 0, 1);

      if (ch.mesh) {
        const pulse = 1 + Math.sin(pct * 28) * 0.28;
        ch.mesh.rotation.y += dt * (2.5 + pct * 8);
        ch.ring.scale.setScalar(0.9 + pct * 1.45 * pulse);
        ch.ringMat.opacity = 0.35 + (1 - pct) * 0.55;
      }
      if (ch.chirpTimer <= 0) {
        ch.chirpTimer = Math.max(0.18, 0.55 - pct * 0.36);
        if (this.vfxPool) this.vfxPool.spawnLimpetBeacon(ch.mesh.position, pct, '#f97316');
      }

      if (ch.fuse <= 0 || !this.mothership.active || this.mothership.dying) {
        if (this.mothership.active && !this.mothership.dying) {
          if (this.vfxPool) this.vfxPool.spawnExplosion(ch.mesh.position, 9.0, '#f97316');
          if (this.cameraSys) this.cameraSys.addShake(0.45);
          this.damageEntity(
            { targetType: 'enemy_core', targetId: 'enemy_core' },
            ch.damage,
            ch.mesh.position,
            { source: 'bot', bot: ch.bot }
          );
        }
        if (ch.mesh && ch.mesh.parent) ch.mesh.parent.remove(ch.mesh);
        ch.mat.dispose();
        ch.ringMat.dispose();
        this._friendlyCharges.splice(i, 1);
      }
    }
  }

  // -------------------------------------------------------------------------
  // SMART, ROLE-SPECIALIZED AI SQUAD (KNOX-1, LYRA-2, ORIN-3)
  // -------------------------------------------------------------------------

  _getPriorityPingObject() {
    let ping = null;
    if (this.gadgetSystem && typeof this.gadgetSystem.getPriorityPingTarget === 'function') {
      ping = this.gadgetSystem.getPriorityPingTarget();
    }
    if (ping) {
      if (ping.targetType === 'soldier') {
        const s = this.soldiers.find((x) => x.id === ping.targetId && x.alive);
        if (s) return { kind: 'soldier', obj: s, pos: s.root.position, label: s.label };
      } else if (ping.targetType === 'dart') {
        const d = this.darts.find((x) => x.id === ping.targetId && x.alive);
        if (d) return { kind: 'dart', obj: d, pos: d.root.position, label: d.label };
      } else if (ping.targetType === 'shield_gen') {
        const g = this.shieldGens.find((x) => x.id === ping.targetId && x.alive);
        if (g) return { kind: 'shield_gen', obj: g, pos: g.object.getWorldPosition(_vTmp2).clone(), label: g.label };
      } else if (ping.targetType === 'turret') {
        const t = this.turrets.find((x) => x.id === ping.targetId && x.alive);
        if (t) return { kind: 'turret', obj: t, pos: t.object.getWorldPosition(_vTmp2).clone(), label: t.id };
      }
    }
    if (this._playerFocusTarget) {
      const f = this._playerFocusTarget;
      if (f.targetType === 'soldier') {
        const s = this.soldiers.find((x) => x.id === f.targetId && x.alive);
        if (s) return { kind: 'soldier', obj: s, pos: s.root.position, label: s.label };
      } else if (f.targetType === 'dart') {
        const d = this.darts.find((x) => x.id === f.targetId && x.alive);
        if (d) return { kind: 'dart', obj: d, pos: d.root.position, label: d.label };
      }
    }
    return null;
  }

  _findNearestSoldier(pos, maxDist = 65) {
    let best = null;
    let bestD = maxDist;
    for (const s of this.soldiers) {
      if (!s.alive) continue;
      const d = s.root.position.distanceTo(pos);
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  _findNearestDart(pos, maxDist = 180) {
    let best = null;
    let bestD = maxDist;
    for (const dr of this.darts) {
      if (!dr.alive) continue;
      const d = dr.root.position.distanceTo(pos);
      if (d < bestD) { bestD = d; best = dr; }
    }
    return best;
  }

  _findNearestShieldGen(pos) {
    let best = null;
    let bestD = Infinity;
    for (const g of this.shieldGens) {
      if (!g.alive) continue;
      g.object.getWorldPosition(_vTmp2);
      const d = _vTmp2.distanceTo(pos);
      if (d < bestD) { bestD = d; best = g; }
    }
    return best;
  }

  _updateBots(dt, player, shipSys, idleOnly) {
    const aliveSoldiersCount = this.soldiers.reduce((n, s) => n + (s.alive ? 1 : 0), 0);
    const pingedTarget = idleOnly ? null : this._getPriorityPingObject();
    const coreWorldPos = this.getCoreWorldPosition(_vCore);

    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      if (!b.alive) {
        b.respawnTimer -= dt;
        b.status = `Respawning (${Math.max(1, Math.ceil(b.respawnTimer))}s)`;
        if (b.respawnTimer <= 0) {
          b.alive = true;
          b.hp = b.maxHp;
          b.root.position.copy(b.homePos);
          if (this.friendlyMs && this.friendlyMs.group) {
            this.friendlyMs.group.updateMatrixWorld(false);
            this.friendlyMs.group.localToWorld(b.root.position);
          }
          b.root.visible = true;
          b.velocity.set(0, 0, 0);
          b.mode = 'interior';
          this._emitCallout(b.id, b.callsign, 'Back online and moving out!', 1.0);
        }
        continue;
      }

      b.patrolPhase += dt;
      b.hitFlinch = Math.max(0, b.hitFlinch - dt * 3.5);
      b.strafeTimer -= dt;
      if (b.strafeTimer <= 0) {
        b.strafeTimer = randRange(1.1, 2.2);
        b.strafeDir = -b.strafeDir;
      }
      if (b.breachChargeCooldown > 0) b.breachChargeCooldown -= dt;

      // Resolve bot home position inside the moving Friendly Carrier frame!
      let goalPos = _vTarget.copy(b.homePos);
      if (this.friendlyMs && this.friendlyMs.group) {
        this.friendlyMs.group.updateMatrixWorld(false);
        this.friendlyMs.group.localToWorld(goalPos);
      }
      let moveSpeed = 5.4;
      let allowEva = false;
      let aimPos = null;
      let aimMeta = null;
      let aimDamage = 15;
      let aimInterval = 0.34;
      let tracerWidth = 0.10;
      let tracerLife = 0.15;
      let isJetpacking = false;

      if (idleOnly) {
        goalPos.set(
          b.homePos.x + Math.sin(b.patrolPhase * 0.55) * 1.4,
          b.homePos.y,
          b.homePos.z + Math.cos(b.patrolPhase * 0.4) * 1.0
        );
        if (this.friendlyMs && this.friendlyMs.group) {
          this.friendlyMs.group.updateMatrixWorld(false);
          this.friendlyMs.group.localToWorld(goalPos);
        }
        moveSpeed = 2.6;
        b.status = 'Standby on deck';
      } else if (b.order === 'ESCORT' && player && player.alive && !player.inShip) {
        // Explicit player escort order works for any teammate
        allowEva = player.isEva;
        const offX = Math.cos(b.patrolPhase * 0.8 + i * 2.1) * (player.isEva ? 6.0 : 3.8);
        const offZ = Math.sin(b.patrolPhase * 0.8 + i * 2.1) * (player.isEva ? 6.0 : 3.8);
        goalPos.set(
          player.position.x + offX,
          player.isEva ? player.position.y + Math.sin(b.patrolPhase * 1.2) * 2.0 : 0,
          player.position.z + offZ
        );
        if (!player.isEva) {
          this._worldToFriendlyLocal(goalPos, _vFriendlyLocal);
          _vFriendlyLocal.x = clamp(_vFriendlyLocal.x, -16, 16);
          _vFriendlyLocal.y = WORLD.hangar.floorY;
          _vFriendlyLocal.z = clamp(_vFriendlyLocal.z, -18, 19);
          this._friendlyLocalToWorld(_vFriendlyLocal.x, _vFriendlyLocal.y, _vFriendlyLocal.z, goalPos);
        }
        moveSpeed = player.isEva ? 19.0 : 7.6;
        isJetpacking = player.isEva;
        b.status = 'Escorting Vanguard Lead';

        let threat = pingedTarget;
        if (!threat) {
          const ns = this._findNearestSoldier(player.position, 42);
          if (ns) threat = { kind: 'soldier', obj: ns, pos: ns.root.position };
        }
        if (!threat) {
          const nd = this._findNearestDart(player.position, 140);
          if (nd) threat = { kind: 'dart', obj: nd, pos: nd.root.position };
        }
        if (threat && threat.obj) {
          const tPos = threat.pos || threat.obj.root.position;
          aimPos = threat.kind === 'soldier'
            ? _vAimPos.set(tPos.x, tPos.y + 1.12, tPos.z)
            : _vAimPos.copy(tPos);
          aimMeta = {
            targetType: threat.kind,
            targetId: threat.obj.id,
            genId: threat.kind === 'shield_gen' ? threat.obj.id : undefined,
          };
          aimDamage = b.id === 'orin_3' ? 24 : 18;
          aimInterval = b.id === 'lyra_2' ? 0.24 : (b.id === 'knox_1' ? 0.20 : 0.42);
        }
      } else if (b.id === 'knox_1') {
        // -------------------------------------------------------------------
        // KNOX-1 (BREACHER): Flanks outer Shield Gens w/ jetpack bursts &
        // hammers the exposed Enemy Core + plants friendly Breacher charges!
        // -------------------------------------------------------------------
        const boarderNear = b.order === 'DEFEND' ? this._findNearestSoldier(b.root.position, 34) : null;
        if (this.mothership.active && !this.mothership.dying && (b.order === 'BOARD' || b.order === 'DEFEND') && !boarderNear) {
          allowEva = true;
          isJetpacking = true;
          moveSpeed = 22.5;
          const gen = this._findNearestShieldGen(b.root.position);
          if (gen) {
            gen.object.getWorldPosition(_vAimPos);
            // Flank & orbit outer Shield Generator smoothly with jetpack bursts!
            const flankAngle = b.patrolPhase * 0.9 + (gen.id.endsWith('l') ? -0.4 : 0.4);
            goalPos.set(
              _vAimPos.x + Math.cos(flankAngle) * 20,
              _vAimPos.y + Math.sin(b.patrolPhase * 1.4) * 3.5,
              _vAimPos.z - 16 + Math.sin(flankAngle) * 10
            );
            aimPos = _vAimPos;
            aimMeta = { targetType: 'shield_gen', genId: gen.id, targetId: gen.id };
            aimDamage = 20;
            aimInterval = 0.24;
            tracerWidth = 0.13;
            tracerLife = 0.18;
            b.status = `Flanking ${gen.label}`;
          } else {
            // Shields down — breach Enemy Core with heavy bursts + Breacher charges!
            const coreAngle = b.patrolPhase * 0.72;
            goalPos.set(
              coreWorldPos.x + Math.sin(coreAngle) * 24,
              coreWorldPos.y + Math.cos(coreAngle * 1.3) * 4.5,
              coreWorldPos.z - 22
            );
            aimPos = coreWorldPos;
            aimMeta = { targetType: 'enemy_core', targetId: 'enemy_core' };
            aimDamage = 32;
            aimInterval = 0.22;
            tracerWidth = 0.15;
            tracerLife = 0.20;
            b.status = 'Breaching Enemy Core';
            if (b.root.position.distanceTo(coreWorldPos) < 42 && b.breachChargeCooldown <= 0) {
              b.breachChargeCooldown = 16.0;
              this._plantFriendlyBreachCharge(b, coreWorldPos);
            }
          }
        } else if (boarderNear) {
          this._worldToFriendlyLocal(boarderNear.root.position, _vFriendlyLocal);
          this._friendlyLocalToWorld(
            clamp(_vFriendlyLocal.x + b.strafeDir * 5.0, -16, 16),
            WORLD.hangar.floorY,
            clamp(_vFriendlyLocal.z - 3.5, -17, 19),
            goalPos
          );
          moveSpeed = 8.4;
          aimPos = _vAimPos.set(boarderNear.root.position.x, boarderNear.root.position.y + 1.12, boarderNear.root.position.z);
          aimMeta = { targetType: 'soldier', targetId: boarderNear.id };
          aimDamage = 19;
          aimInterval = 0.20;
          tracerWidth = 0.13;
          b.status = `Suppressing ${boarderNear.label}`;
        } else if (b.order === 'DOGFIGHT') {
          allowEva = true;
          isJetpacking = true;
          moveSpeed = 19.0;
          const dart = this._findNearestDart(b.root.position, 200);
          this._friendlyLocalToWorld(Math.cos(b.patrolPhase * 0.7) * 18, 10 + Math.sin(b.patrolPhase) * 3, 36, goalPos);
          if (dart) {
            aimPos = dart.root.position;
            aimMeta = { targetType: 'dart', targetId: dart.id };
            aimDamage = 18;
            aimInterval = 0.22;
            b.status = `Flak on ${dart.label}`;
          } else {
            b.status = 'Holding gate flak screen';
          }
        } else {
          // Hold aggressive forward cover at launch gate ready to push!
          this._friendlyLocalToWorld(-5.0 + Math.sin(b.patrolPhase * 0.5) * 3.5, WORLD.hangar.floorY, 12.5, goalPos);
          moveSpeed = 6.2;
          b.status = 'Staging breach at gate';
        }
      } else if (b.id === 'lyra_2') {
        // -------------------------------------------------------------------
        // LYRA-2 (INTERCEPTOR): Aggressively chases & orbits Syndicate Darts
        // with predictive lead aiming & rapid cyan burst fire!
        // -------------------------------------------------------------------
        const dart = this._findNearestDart(b.root.position, 220);
        if (dart && b.order !== 'BOARD') {
          allowEva = true;
          isJetpacking = true;
          moveSpeed = 29.0;
          const orbitA = b.patrolPhase * 1.45;
          goalPos.set(
            dart.root.position.x + Math.cos(orbitA) * 20,
            dart.root.position.y + 2.5 + Math.sin(orbitA * 1.6) * 5.0,
            dart.root.position.z + Math.sin(orbitA) * 20
          );
          // Predictive lead aiming based on Dart's live velocity!
          const dist = b.root.position.distanceTo(dart.root.position);
          const leadSec = clamp(dist / 170, 0, 0.35);
          aimPos = _vAimPos.copy(dart.root.position).addScaledVector(dart.velocity, leadSec);
          aimMeta = { targetType: 'dart', targetId: dart.id };
          aimDamage = 21;
          aimInterval = 0.20;
          tracerWidth = 0.11;
          tracerLife = 0.14;
          b.status = `Engaging ${dart.label}`;
        } else if (this.mothership.active && !this.mothership.dying && b.order === 'BOARD') {
          allowEva = true;
          isJetpacking = true;
          moveSpeed = 26.0;
          const gen = this._findNearestShieldGen(b.root.position);
          const tgt = gen ? gen.object.getWorldPosition(_vAimPos) : _vAimPos.copy(coreWorldPos);
          goalPos.set(tgt.x + Math.cos(b.patrolPhase) * 28, tgt.y + 6, tgt.z - 22);
          aimPos = tgt;
          aimMeta = gen
            ? { targetType: 'shield_gen', genId: gen.id, targetId: gen.id }
            : { targetType: 'enemy_core', targetId: 'enemy_core' };
          aimDamage = 18;
          aimInterval = 0.24;
          b.status = gen ? `Strafing ${gen.label}` : 'Strafing Enemy Core';
        } else {
          // Support hangar defense if no darts exist
          const s = this._findNearestSoldier(b.root.position, 55);
          if (s) {
            this._worldToFriendlyLocal(s.root.position, _vFriendlyLocal);
            this._friendlyLocalToWorld(
              clamp(_vFriendlyLocal.x - b.strafeDir * 6, -16, 16),
              WORLD.hangar.floorY,
              clamp(_vFriendlyLocal.z + 4, -16, 19),
              goalPos
            );
            moveSpeed = 8.0;
            aimPos = _vTmp2.set(s.root.position.x, s.root.position.y + 1.12, s.root.position.z);
            aimMeta = { targetType: 'soldier', targetId: s.id };
            aimDamage = 18;
            aimInterval = 0.22;
            b.status = `Sweeping ${s.label}`;
          } else {
            // Patrol high outside the launch gate ready to intercept!
            allowEva = true;
            isJetpacking = true;
            moveSpeed = 16.0;
            this._friendlyLocalToWorld(Math.sin(b.patrolPhase * 0.65) * 18, 6.5 + Math.cos(b.patrolPhase * 0.9) * 2.5, 34, goalPos);
            b.status = 'CAP patrol — gate clear';
          }
        }
      } else {
        // -------------------------------------------------------------------
        // ORIN-3 (DEFENDER/ENGINEER): Holds tactical hangar cover near Core,
        // intercepts boarders, repairs Core (+4 HP/s) when safe, & prioritizes
        // Recon Ping / player-targeted threats!
        // -------------------------------------------------------------------
        this._friendlyLocalToWorld(0, 0, -14, _vOrinAnchor);
        const nearBoarder = this._findNearestSoldier(_vOrinAnchor, 48);
        if (pingedTarget && pingedTarget.obj && pingedTarget.pos) {
          this._friendlyLocalToWorld(
            clamp(b.homePos.x + Math.sin(b.patrolPhase * 0.5) * 3.5, -14, 14),
            WORLD.hangar.floorY,
            clamp(pingedTarget.kind === 'soldier' ? -9.5 : 4.5, -16, 16),
            goalPos
          );
          moveSpeed = 6.8;
          aimPos = pingedTarget.kind === 'soldier'
            ? _vAimPos.set(pingedTarget.pos.x, pingedTarget.pos.y + 1.12, pingedTarget.pos.z)
            : _vAimPos.copy(pingedTarget.pos);
          aimMeta = {
            targetType: pingedTarget.kind,
            targetId: pingedTarget.obj.id,
            genId: pingedTarget.kind === 'shield_gen' ? pingedTarget.obj.id : undefined,
          };
          aimDamage = 28; // Nova-4 DMR precision shots!
          aimInterval = 0.44;
          tracerWidth = 0.12;
          tracerLife = 0.16;
          b.status = `Focus: ${pingedTarget.label}`;
        } else if (nearBoarder) {
          this._worldToFriendlyLocal(nearBoarder.root.position, _vFriendlyLocal);
          this._friendlyLocalToWorld(
            clamp(Math.sign(_vFriendlyLocal.x || 1) * -4.8, -14, 14),
            WORLD.hangar.floorY,
            clamp(Math.min(_vFriendlyLocal.z - 8.5, -6.5), -16, 12),
            goalPos
          );
          moveSpeed = 7.2;
          aimPos = _vAimPos.set(nearBoarder.root.position.x, nearBoarder.root.position.y + 1.12, nearBoarder.root.position.z);
          aimMeta = { targetType: 'soldier', targetId: nearBoarder.id };
          aimDamage = 26;
          aimInterval = 0.42;
          tracerWidth = 0.12;
          tracerLife = 0.16;
          b.status = `Intercepting ${nearBoarder.label}`;
        } else {
          // Safe around Core — patrol aft cover & patch Friendly Core (+4 HP/s)!
          this._friendlyLocalToWorld(Math.sin(b.patrolPhase * 0.45) * 4.2, WORLD.hangar.floorY, -10.5 + Math.cos(b.patrolPhase * 0.4) * 1.6, goalPos);
          moveSpeed = 5.0;
          if (this.friendlyCoreHp < this.friendlyCoreMaxHp && aliveSoldiersCount === 0) {
            const healAmt = 4.0 * dt;
            this.repairFriendlyCore(healAmt);
            this._orinRepairBank += healAmt;
            b.status = 'Repairing Core +4/s';
            if (this._orinRepairBank >= this.friendlyCoreMaxHp * 0.04) {
              this._orinRepairBank = 0;
              this._emitCallout(b.id, b.callsign, 'Core patched +4%!', 4.0);
            }
          } else if (this.friendlyCoreHp < this.friendlyCoreMaxHp) {
            this.repairFriendlyCore(2.0 * dt);
            b.status = 'Patching Core (alert)';
          } else {
            b.status = 'Core nominal — overwatch';
          }
          // Provide overwatch fire against Darts crossing the launch gate!
          const gateDart = this._findNearestDart(b.root.position, 145);
          if (gateDart) {
            aimPos = _vAimPos.copy(gateDart.root.position);
            aimMeta = { targetType: 'dart', targetId: gateDart.id };
            aimDamage = 20;
            aimInterval = 0.56;
            tracerWidth = 0.11;
          }
        }
      }

      // ---------------------------------------------------------------------
      // FLUID STEERING + STRAFE DODGE + BOT SEPARATION + WALL SLIDING
      // ---------------------------------------------------------------------
      _vDir.subVectors(goalPos, b.root.position);
      if (!allowEva) _vDir.y = 0;
      const goalDist = _vDir.length();
      if (goalDist > 0.45) {
        _vDir.multiplyScalar(1 / goalDist);
        const speedCap = Math.min(moveSpeed, goalDist * 2.4 + 1.0);
        _vDesired.copy(_vDir).multiplyScalar(speedCap);
        // Subtle lateral strafe dodge while engaging enemies
        if (aimPos && !idleOnly && goalDist < 26) {
          _vDesired.x += -_vDir.z * b.strafeDir * (allowEva ? 5.5 : 2.2);
          _vDesired.z += _vDir.x * b.strafeDir * (allowEva ? 5.5 : 2.2);
        }
      } else {
        _vDesired.set(0, 0, 0);
      }

      // Soft separation so teammates never stack inside one another
      _vSep.set(0, 0, 0);
      for (let j = 0; j < this.bots.length; j++) {
        if (i === j || !this.bots[j].alive) continue;
        const other = this.bots[j];
        const sx = b.root.position.x - other.root.position.x;
        const sz = b.root.position.z - other.root.position.z;
        const sDistSq = sx * sx + sz * sz;
        if (sDistSq > 0.001 && sDistSq < 6.25) {
          const sDist = Math.sqrt(sDistSq);
          const push = (2.5 - sDist) * 2.8;
          _vSep.x += (sx / sDist) * push;
          _vSep.z += (sz / sDist) * push;
        }
      }
      _vDesired.x += _vSep.x;
      _vDesired.z += _vSep.z;

      // Smooth acceleration (no stiff robotic stops!)
      const steerAlpha = 1 - Math.exp(-(allowEva ? 5.5 : 8.5) * dt);
      b.velocity.lerp(_vDesired, steerAlpha);
      b.root.position.addScaledVector(b.velocity, dt);

      // Zero wall clipping via body-center collisionWorld.resolveSphere + hangar fallback!
      if (this.collisionWorld && typeof this.collisionWorld.resolveSphere === 'function') {
        _vTmp.set(b.root.position.x, b.root.position.y + 0.85, b.root.position.z);
        this.collisionWorld.resolveSphere(_vTmp, 0.44, b.velocity);
        b.root.position.set(_vTmp.x, _vTmp.y - 0.85, _vTmp.z);
      } else {
        resolveHangarFallback(b.root.position, 0.44, allowEva);
      }

      // ---------------------------------------------------------------------
      // FIX #2B — Mechanical Mag-Boots Surface Adhesion (Zero Floating!)
      // Snap/adhere cleanly to any solid deck, ramp, or hull within ~1.4m
      // downward / toward target deck while not actively jetpack-boosting away.
      // ---------------------------------------------------------------------
      const boostingAway = allowEva && isJetpacking && (
        (goalPos.y - b.root.position.y > 2.2)
        || (b.id === 'lyra_2' && b.order !== 'BOARD' && goalDist > 6.0)
      );
      b.magGrounded = false;
      const bodyCenterY = b.root.position.y + 0.85;
      const magReach = 1.4;

      if (!boostingAway && this.collisionWorld && typeof this.collisionWorld.raycast === 'function') {
        // 1) Primary downward raycast onto deck / ramp / Enemy Dreadnought hull
        _vRayOrigin.set(b.root.position.x, bodyCenterY, b.root.position.z);
        const downHit = this.collisionWorld.raycast(_vRayOrigin, _vDown, 0.85 + magReach, {
          channel: 'movement',
          ignoreInside: true,
        });
        if (downHit && downHit.hit && downHit.normal && downHit.normal.y > 0.35 && downHit.point) {
          const feetGap = downHit.distance - 0.85;
          if (feetGap <= magReach) {
            const snapAlpha = 1 - Math.exp(-26.0 * dt);
            b.root.position.y += (downHit.point.y - b.root.position.y) * snapAlpha;
            if (b.velocity.y < 0) b.velocity.y = 0;
            b.magGrounded = true;
            b.magNormal.copy(downHit.normal);
          }
        }

        // 2) Short forward/toward-target deck probe (helps bots step solidly onto ramps & hull edges)
        if (!b.magGrounded && goalDist > 0.5) {
          _vRayDir.set(_vDesired.x, -0.55, _vDesired.z);
          if (_vRayDir.lengthSq() > 0.05) {
            _vRayDir.normalize();
            const probeHit = this.collisionWorld.raycast(_vRayOrigin, _vRayDir, magReach, {
              channel: 'movement',
              ignoreInside: true,
            });
            if (probeHit && probeHit.hit && probeHit.normal && probeHit.normal.y > 0.45 && probeHit.point) {
              const snapAlpha = 1 - Math.exp(-20.0 * dt);
              b.root.position.y += (probeHit.point.y - b.root.position.y) * snapAlpha;
              if (b.velocity.y < 0) b.velocity.y = 0;
              b.magGrounded = true;
              b.magNormal.copy(probeHit.normal);
            }
          }
        }
      }

      // Live Friendly Hangar floor fallback when inside Friendly Carrier frame
      this._worldToFriendlyLocal(b.root.position, _vFriendlyLocal);
      const insideFriendlyHangar = (
        Math.abs(_vFriendlyLocal.x) <= WORLD.hangar.maxX + 0.5
        && _vFriendlyLocal.z >= WORLD.hangar.minZ - 0.5
        && _vFriendlyLocal.z < WORLD.hangar.launchGateZ + 0.3
        && _vFriendlyLocal.y <= WORLD.hangar.ceilingY + 0.5
      );
      if (!b.magGrounded && !allowEva && insideFriendlyHangar) {
        const floorErr = WORLD.hangar.floorY - _vFriendlyLocal.y;
        if (Math.abs(floorErr) <= 1.6 || _vFriendlyLocal.y < WORLD.hangar.floorY) {
          _vFriendlyLocal.y = WORLD.hangar.floorY;
          this._friendlyLocalToWorld(_vFriendlyLocal.x, _vFriendlyLocal.y, _vFriendlyLocal.z, b.root.position);
          b.velocity.y = 0;
          b.magGrounded = true;
          b.magNormal.set(0, 1, 0);
        } else {
          // Gentle descent onto deck when returning from EVA
          b.root.position.y -= 10.0 * dt;
        }
      }

      if (insideFriendlyHangar) {
        b.mode = 'interior';
      } else if (b.magGrounded) {
        b.mode = 'boarding';
      } else {
        b.mode = 'eva';
      }
      b.jetpackActive = (isJetpacking || b.mode === 'eva') && !b.magGrounded;

      // Jetpack plume VFX while KNOX-1 / LYRA-2 fly outside (cuts off cleanly when Mag-Boots lock!)
      if (b.jetpackActive && !idleOnly && this.vfxPool) {
        b.plumeTimer -= dt;
        if (b.plumeTimer <= 0) {
          b.plumeTimer = 0.055;
          b.rig.getSocketWorldPosition('SOCKET_Jetpack_Nozzle_L', _vJetL);
          b.rig.getSocketWorldPosition('SOCKET_Jetpack_Nozzle_R', _vJetR);
          this.vfxPool.spawnJetpackPlume(_vJetL, _vJetDir, 0.95, b.color);
          this.vfxPool.spawnJetpackPlume(_vJetR, _vJetDir, 0.95, b.color);
        }
      }

      // Smooth facing lerp (no robotic instant snapping!)
      let desiredYaw = Math.PI;
      if (aimPos) {
        desiredYaw = Math.atan2(-(aimPos.x - b.root.position.x), -(aimPos.z - b.root.position.z));
      } else if (Math.hypot(b.velocity.x, b.velocity.z) > 0.6) {
        desiredYaw = Math.atan2(-b.velocity.x, -b.velocity.z);
      }
      b.facingYaw = smoothAngle(b.facingYaw, desiredYaw, 10.5, dt);
      b.root.rotation.y = b.facingYaw;

      // Support fire with bright tracers & LOS check!
      let firingNow = false;
      if (aimPos && aimMeta && !idleOnly) {
        b.targetId = aimMeta.targetId || aimMeta.genId || null;
        _vStart.set(b.root.position.x, b.root.position.y + 1.32, b.root.position.z);
        const canSee = b.mode === 'eva' || this._hasLineOfSight(_vStart, aimPos);
        if (canSee) {
          firingNow = true;
          b.fireTimer -= dt;
          if (b.fireTimer <= 0) {
            b.fireTimer = aimInterval * randRange(0.85, 1.15);
            _vDir.subVectors(aimPos, _vStart).normalize();
            applySpreadCone(_vDir, b.id === 'orin_3' ? 1.8 : (b.id === 'lyra_2' ? 2.8 : 3.2), _vSpreadDir);
            const shotDist = _vStart.distanceTo(aimPos);
            _vEnd.copy(_vStart).addScaledVector(_vSpreadDir, shotDist);

            if (this.vfxPool) {
              this.vfxPool.spawnMuzzleFlash(_vStart, _vSpreadDir, b.color, 0.9);
              this.vfxPool.spawnTracer(_vStart, _vEnd, b.color, tracerWidth, tracerLife);
            }
            this.damageEntity(aimMeta, aimDamage, _vEnd, { source: 'bot', bot: b });
          }
        }
      } else {
        b.targetId = null;
      }

      const curSpeed = b.velocity.length();
      b.animator.update(dt, {
        speed: curSpeed,
        velocityX: b.velocity.x,
        velocityY: b.velocity.y,
        velocityZ: b.velocity.z,
        moveForward: curSpeed > 0.35 ? 1 : 0,
        isGrounded: b.magGrounded,
        isJetpacking: b.jetpackActive,
        isFlying: !b.magGrounded && b.mode === 'eva' && curSpeed > 2.0,
        isEVA: !b.magGrounded && b.mode === 'eva',
        thrustH: clamp(curSpeed / 18, 0, 1),
        isFiring: firingNow,
        hitFlinch: b.hitFlinch,
      });
    }
  }
}
