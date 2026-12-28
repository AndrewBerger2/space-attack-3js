/**
 * Space Attack 3JS — Extended Utility Gadgets, Armory Loadout Presets & Pad Hooks
 * Module: 1.7 Features & Loadouts / gadgets-extended.js
 *
 * Pure ES module using only local vendored Three.js + Universal Contracts.
 * Low-poly shared geometries + pooled/disposed effects for Radeon 880M efficiency.
 *
 * Utility B Gadgets (`Q` key) synced directly with GADGETS in constants.js:
 *  - aegis_dome    : Translucent cyan hex shield bubble absorbing incoming fire
 *  - arc_emp       : Expanding electric ring stripping enemy shields & stunning raiders/turrets
 *  - recon_ping    : Wide sonar pulse marking enemies/generators/core (+20% damage bonus!)
 *  - repair_nanite : Emerald nanite cloud healing player/bots & repairing Friendly Core / Hyperdrive
 */

import * as THREE from '../vendor/three.module.js';
import {
  GADGETS,
  GADGETS_BY_ID,
  SHIP_POWER,
  WORLD,
} from '../1.1 Universal Contracts/constants.js';
import { EVENTS } from '../1.1 Universal Contracts/event-bus.js';

// Reusable scratch vectors (zero per-frame GC allocation)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();

// ---------------------------------------------------------------------------
// 1. ARMORY LOADOUT PRESETS (1-Click Full Swaps inside KESTREL-9)
// ---------------------------------------------------------------------------
export const LOADOUT_PRESETS = Object.freeze([
  Object.freeze({
    id: 'breacher',
    name: 'Breacher',
    tag: 'CQB / CORE SABOTAGE',
    accent: '#f59e0b',
    description: 'Scattergun + Ion-X shield shredder paired with Aegis Dome for brutal boarding runs.',
    loadout: Object.freeze({
      primary: 'breach_8_shotgun',
      secondary: 'arc_v_carbine',
      sidearm: 'flare_burst',
      heavy: 'ion_cutter',
      gadget: 'aegis_dome',
    }),
    shipPowerPreset: 'shield_runner',
    telemetry: 'BREACH KIT // +SHD MELT · COVER DOME',
  }),
  Object.freeze({
    id: 'space_sniper',
    name: 'Space Sniper',
    tag: 'LONG-RANGE PICK',
    accent: '#60a5fa',
    description: 'Nova-4 DMR + Lancer-7 Railgun with Recon Ping for popping turrets & shield gens.',
    loadout: Object.freeze({
      primary: 'nova_dmr',
      secondary: 'helix_smg',
      sidearm: 'sentinel_9',
      heavy: 'lancer_railgun',
      gadget: 'recon_ping',
    }),
    shipPowerPreset: 'escort',
    telemetry: 'OVERWATCH KIT // +20% PING MARK · RAIL SLUG',
  }),
  Object.freeze({
    id: 'heavy_gunner',
    name: 'Heavy Gunner',
    tag: 'SUPPRESSION / ANCHOR',
    accent: '#fb923c',
    description: 'Vortex-60 plasma drum + Repair Nanite field to lock down the hangar and patch the Core.',
    loadout: Object.freeze({
      primary: 'vortex_lmg',
      secondary: 'breach_8_shotgun',
      sidearm: 'flare_burst',
      heavy: 'lancer_railgun',
      gadget: 'repair_nanite',
    }),
    shipPowerPreset: 'balanced',
    telemetry: 'ANCHOR KIT // 60-RND DRUM · CORE PATCH',
  }),
  Object.freeze({
    id: 'scout',
    name: 'Scout',
    tag: 'GRAPPLE / DISRUPT',
    accent: '#2dd4bf',
    description: 'Ultra-light Helix-12 SMG + Arc EMP Pulse for fast grapple drive-bys & shield strips.',
    loadout: Object.freeze({
      primary: 'helix_smg',
      secondary: 'nova_dmr',
      sidearm: 'sentinel_9',
      heavy: 'ion_cutter',
      gadget: 'arc_emp',
    }),
    shipPowerPreset: 'interceptor',
    telemetry: 'SKIRMISHER KIT // MAX EVA TEMPO · EMP STUN',
  }),
]);

export const LOADOUT_PRESETS_BY_ID = Object.freeze(
  Object.fromEntries(LOADOUT_PRESETS.map((p) => [p.id, p]))
);

export const SHIP_POWER_PRESETS_BY_ID = Object.freeze(
  Object.fromEntries(SHIP_POWER.presets.map((p) => [p.id, p]))
);

/**
 * Resolves and applies a preset by ID via caller-supplied callbacks.
 * @param {string} presetId
 * @param {object} [hooks]
 * @param {(slot: string, weaponId: string) => void} [hooks.setLoadout]
 * @param {(gadgetId: string) => void} [hooks.setGadget]
 * @param {(pSpd: number, pShd: number, pGun: number) => void} [hooks.setPower]
 * @returns {object|null} The applied preset, or null if unknown
 */
export function applyLoadoutPreset(presetId, hooks = {}) {
  const preset = LOADOUT_PRESETS_BY_ID[presetId];
  if (!preset) return null;

  if (typeof hooks.setLoadout === 'function') {
    hooks.setLoadout('primary', preset.loadout.primary);
    hooks.setLoadout('secondary', preset.loadout.secondary);
    hooks.setLoadout('sidearm', preset.loadout.sidearm);
    hooks.setLoadout('heavy', preset.loadout.heavy);
  }
  if (typeof hooks.setGadget === 'function') {
    hooks.setGadget(preset.loadout.gadget);
  }
  if (typeof hooks.setPower === 'function') {
    const pp = SHIP_POWER_PRESETS_BY_ID[preset.shipPowerPreset];
    if (pp) hooks.setPower(pp.pSpd, pp.pShd, pp.pGun);
  }
  return preset;
}

// ---------------------------------------------------------------------------
// 2. WORLD PICKUP / PAD INTERACTION DESCRIPTORS (Derived from constants.js)
// ---------------------------------------------------------------------------
export const WORLD_PAD_INTERACTIONS = Object.freeze({
  armory: Object.freeze({
    id: 'armory_bay',
    label: 'ARMORY RESUPPLY',
    prompt: '[E] RESUPPLY AMMO & M-4 LIMPETS',
    pos: WORLD.armory.pos,
    radius: WORLD.armory.radius,
  }),
  launchPads: Object.freeze(
    WORLD.launchPads.map((pad) =>
      Object.freeze({
        id: pad.id,
        label: pad.label,
        ownerId: pad.ownerId,
        prompt: pad.ownerId === 'player' ? `[E] BOARD VIPER-MK4 (${pad.label})` : `${pad.label} · SQUAD BAY`,
        pos: pad.pos,
        radius: 5.5,
      })
    )
  ),
  friendlyCore: Object.freeze({
    id: 'friendly_core',
    label: 'VANGUARD CORE',
    prompt: 'NANITE BAY · DEFEND OR PATCH',
    pos: WORLD.friendlyCorePos,
    radius: WORLD.friendlyCoreRadius + 4.5,
  }),
  hyperdriveRing: Object.freeze({
    id: 'hyperdrive_ring',
    label: 'HYPERDRIVE RING',
    prompt: 'NANITE OVERCHARGE BOOSTS JUMP CHARGE',
    pos: WORLD.hyperdriveRingPos,
    radius: WORLD.hyperdriveRingRadius + 4.0,
  }),
});

// ---------------------------------------------------------------------------
// 3. GADGET SYSTEM (Q-Key Deployables + Recon Ping Multiplier + Visual FX)
// ---------------------------------------------------------------------------
export class GadgetSystem {
  /**
   * @param {THREE.Scene} scene
   * @param {object} [materials] - Optional shared material cache (unused slots auto-created)
   * @param {object} [vfxPool]   - Optional VFX helper ({ spawnRing?, spawnExplosion?, spawnBurst? })
   * @param {object} [audioSynth]- Optional AudioSynth instance
   * @param {object} [eventBus]  - Optional EventBus instance
   */
  constructor(scene, materials = null, vfxPool = null, audioSynth = null, eventBus = null) {
    this.scene = scene || null;
    this.materials = materials || null;
    this.vfxPool = vfxPool || null;
    this.audioSynth = audioSynth || null;
    this.eventBus = eventBus || null;

    this._instanceCounter = 1;
    this._cooldowns = new Map();
    for (const g of GADGETS) {
      this._cooldowns.set(g.id, 0);
    }

    /** @type {Array<object>} Active world gadget instances */
    this._active = [];

    /** @type {Map<string, { targetId: string, targetType: string, pos: THREE.Vector3, timer: number, maxTimer: number, marker: THREE.Mesh|null }>} */
    this._pings = new Map();

    // Shared low-poly geometries (disposed once in dispose())
    this._geo = {
      dome: new THREE.IcosahedronGeometry(1, 2),
      domeWire: new THREE.IcosahedronGeometry(1.015, 2),
      ring: new THREE.TorusGeometry(1, 0.045, 8, 36),
      disk: new THREE.RingGeometry(0.68, 1.0, 32),
      cloud: new THREE.SphereGeometry(1, 14, 10),
      naniteDot: new THREE.OctahedronGeometry(0.16, 0),
      pingDiamond: new THREE.OctahedronGeometry(0.7, 0),
    };
    this._geo.ring.rotateX(Math.PI / 2);
    this._geo.disk.rotateX(-Math.PI / 2);
  }

  // ---------------------------------------------------------------------------
  // Cooldown & HUD Telemetry Queries
  // ---------------------------------------------------------------------------

  /** @param {string} gadgetId */
  getCooldown(gadgetId) {
    return this._cooldowns.get(gadgetId) || 0;
  }

  /** @param {string} gadgetId @returns {number} 0 (ready) .. 1 (full cooldown) */
  getCooldownRatio(gadgetId) {
    const def = GADGETS_BY_ID[gadgetId];
    if (!def || def.cooldownSec <= 0) return 0;
    return Math.min(1, Math.max(0, this.getCooldown(gadgetId) / def.cooldownSec));
  }

  /** @param {string} gadgetId */
  isReady(gadgetId) {
    return this.getCooldown(gadgetId) <= 0.001;
  }

  /**
   * Compact HUD snapshot for KESTREL-9 and bottom-right Utility B widget.
   * @param {string} activeGadgetId
   */
  getHudState(activeGadgetId = 'aegis_dome') {
    const def = GADGETS_BY_ID[activeGadgetId] || GADGETS[0];
    const cooldownSec = this.getCooldown(def.id);
    const activeInstance = this._active.find((e) => e.gadgetId === def.id) || null;
    return {
      id: def.id,
      name: def.name,
      shortName: def.shortName,
      color: def.color,
      cooldownSec: Number(cooldownSec.toFixed(1)),
      maxCooldownSec: def.cooldownSec,
      ready: cooldownSec <= 0.001,
      progress01: def.cooldownSec > 0 ? 1 - Math.min(1, cooldownSec / def.cooldownSec) : 1,
      activeRemainingSec: activeInstance ? Number(activeInstance.remainingSec.toFixed(1)) : 0,
      pingCount: this._pings.size,
      activeCount: this._active.length,
    };
  }

  // ---------------------------------------------------------------------------
  // Trigger Active Utility B Gadget
  // ---------------------------------------------------------------------------

  /**
   * Triggers a Utility B gadget from `origin` along `forward`.
   * @param {string} gadgetId - 'aegis_dome' | 'arc_emp' | 'recon_ping' | 'repair_nanite'
   * @param {THREE.Vector3|number[]} origin
   * @param {THREE.Vector3|number[]} [forward]
   * @param {object} [context] - Optional world references:
   *   { enemies?, turrets?, shieldGens?, enemyCore?, friendlyCore?, squad?, player?, hyperdrive?, ignoreCooldown? }
   * @returns {{ ok: boolean, reason?: string, instanceId?: string, gadgetId?: string, affected?: number, cooldownSec?: number }}
   */
  trigger(gadgetId, origin, forward = null, context = {}) {
    const def = GADGETS_BY_ID[gadgetId];
    if (!def) return { ok: false, reason: 'unknown_gadget' };

    if (!context.ignoreCooldown && !this.isReady(def.id)) {
      return { ok: false, reason: 'cooldown', cooldownSec: this.getCooldown(def.id) };
    }

    const pos = _toVector3(origin, new THREE.Vector3());
    const fwd = forward ? _toVector3(forward, new THREE.Vector3(0, 0, -1)).normalize() : new THREE.Vector3(0, 0, -1);

    if (!context.ignoreCooldown) {
      this._cooldowns.set(def.id, def.cooldownSec);
    }

    const instanceId = `${def.id}_${this._instanceCounter++}`;
    let affected = 0;

    switch (def.id) {
      case 'aegis_dome':
        affected = this._spawnAegisDome(instanceId, def, pos, fwd);
        break;
      case 'arc_emp':
        affected = this._spawnArcEmp(instanceId, def, pos, context);
        break;
      case 'recon_ping':
        affected = this._spawnReconPing(instanceId, def, pos, context);
        break;
      case 'repair_nanite':
        affected = this._spawnRepairNanite(instanceId, def, pos, fwd);
        break;
      default:
        break;
    }

    if (this.audioSynth && typeof this.audioSynth.playGadget === 'function') {
      this.audioSynth.playGadget(def.id);
    }

    if (this.eventBus && typeof this.eventBus.emit === 'function') {
      this.eventBus.emit(EVENTS.GADGET_USED, {
        gadgetId: def.id,
        instanceId,
        pos: [pos.x, pos.y, pos.z],
        radius: def.radius,
        durationSec: def.durationSec,
        affected,
      });
    }

    return {
      ok: true,
      instanceId,
      gadgetId: def.id,
      affected,
      cooldownSec: def.cooldownSec,
    };
  }

  // ---------------------------------------------------------------------------
  // 1) Aegis Dome — Protective Cyan Energy Bubble
  // ---------------------------------------------------------------------------

  _spawnAegisDome(instanceId, def, origin, forward) {
    // Deploy slightly in front of player (keeps camera unobstructed!)
    const pos = origin.clone().addScaledVector(forward, 1.4);
    const group = new THREE.Group();
    group.name = `gadget_${instanceId}`;
    group.position.copy(pos);

    const shellMat = new THREE.MeshBasicMaterial({
      color: def.color,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const wireMat = new THREE.MeshBasicMaterial({
      color: '#a5f3fc',
      wireframe: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const baseRingMat = new THREE.MeshBasicMaterial({
      color: def.color,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const shell = new THREE.Mesh(this._geo.dome, shellMat);
    const wire = new THREE.Mesh(this._geo.domeWire, wireMat);
    const ring = new THREE.Mesh(this._geo.ring, baseRingMat);
    ring.position.y = -0.35;
    ring.scale.setScalar(def.radius);

    shell.scale.setScalar(0.1);
    wire.scale.setScalar(0.1);
    group.add(shell, wire, ring);

    if (this.scene) this.scene.add(group);

    this._active.push({
      instanceId,
      gadgetId: def.id,
      pos,
      radius: def.radius,
      shieldHp: def.shieldHp,
      maxShieldHp: def.shieldHp,
      elapsed: 0,
      remainingSec: def.durationSec,
      durationSec: def.durationSec,
      hitFlash: 0,
      group,
      shell,
      wire,
      ring,
      shellMat,
      wireMat,
      baseRingMat,
    });

    if (this.vfxPool && typeof this.vfxPool.spawnRing === 'function') {
      this.vfxPool.spawnRing(pos, def.radius, def.color, 0.45);
    }

    return 1;
  }

  /**
   * Call during enemy projectile checks so projectiles stop on active Aegis Domes.
   * @param {THREE.Vector3|number[]} pos
   * @param {number} damage
   * @param {boolean} [isEnemyProjectile=true]
   * @returns {boolean} true if absorbed by a dome
   */
  absorbProjectile(pos, damage, isEnemyProjectile = true) {
    if (!isEnemyProjectile) return false;
    _toVector3(pos, _vA);

    for (let i = 0; i < this._active.length; i++) {
      const e = this._active[i];
      if (e.gadgetId !== 'aegis_dome' || e.shieldHp <= 0) continue;
      if (_vA.distanceToSquared(e.pos) <= e.radius * e.radius) {
        e.shieldHp -= Math.max(0, damage);
        e.hitFlash = 1.0;
        if (e.shieldHp <= 0) {
          e.remainingSec = 0;
          if (this.audioSynth && typeof this.audioSynth.playShieldBreak === 'function') {
            this.audioSynth.playShieldBreak();
          }
          if (this.eventBus && typeof this.eventBus.emit === 'function') {
            this.eventBus.emit(EVENTS.VFX_EXPLOSION, {
              pos: [e.pos.x, e.pos.y, e.pos.z],
              radius: e.radius * 1.1,
              color: '#38bdf8',
              kind: 'emp',
            });
          }
        }
        return true;
      }
    }
    return false;
  }

  /** @returns {Array<{ instanceId: string, pos: THREE.Vector3, radius: number, shieldHp: number, maxShieldHp: number }>} */
  getActiveDomes() {
    const out = [];
    for (let i = 0; i < this._active.length; i++) {
      const e = this._active[i];
      if (e.gadgetId === 'aegis_dome' && e.shieldHp > 0 && e.remainingSec > 0) {
        out.push({
          instanceId: e.instanceId,
          pos: e.pos,
          radius: e.radius,
          shieldHp: e.shieldHp,
          maxShieldHp: e.maxShieldHp,
        });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // 2) Arc EMP Pulse — Strips Shields & Stuns Nearby Raiders / Turrets
  // ---------------------------------------------------------------------------

  _spawnArcEmp(instanceId, def, pos, context) {
    let affected = 0;
    const rSq = def.radius * def.radius;

    const applyEmp = (target, kind) => {
      if (!target || target.alive === false) return;
      const tPos = _extractEntityPos(target, _vB);
      if (!tPos || pos.distanceToSquared(tPos) > rSq) return;

      affected++;
      // Strip shields aggressively
      if (typeof target.shield === 'number' && target.shield > 0) {
        target.shield = Math.max(0, target.shield - def.shieldDamage);
      } else if (typeof target.shieldHp === 'number' && target.shieldHp > 0) {
        target.shieldHp = Math.max(0, target.shieldHp - def.shieldDamage);
      }
      // Stun enemy soldiers & point-defense turrets (and lightly disrupt fighters)
      if (kind !== 'shield_gen') {
        target.stunTimer = Math.max(target.stunTimer || 0, def.stunSec);
        target.empDisrupted = true;
      }
      if (this.eventBus && typeof this.eventBus.emit === 'function') {
        this.eventBus.emit(EVENTS.PROJECTILE_HIT, {
          targetType: kind,
          targetId: target.id || target.genId || kind,
          pos: [tPos.x, tPos.y, tPos.z],
          normal: [0, 1, 0],
          damage: def.shieldDamage,
          isCrit: false,
          isShield: true,
        });
      }
    };

    if (Array.isArray(context.enemies)) {
      for (const e of context.enemies) applyEmp(e, e.type || 'soldier');
    }
    if (Array.isArray(context.turrets)) {
      for (const t of context.turrets) applyEmp(t, 'turret');
    }
    if (Array.isArray(context.shieldGens)) {
      for (const g of context.shieldGens) applyEmp(g, 'shield_gen');
    }

    // Expanding electric torus + shock disk visual
    const group = new THREE.Group();
    group.name = `gadget_${instanceId}`;
    group.position.copy(pos);

    const ringMat = new THREE.MeshBasicMaterial({
      color: '#c084fc',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const diskMat = new THREE.MeshBasicMaterial({
      color: def.color,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const ring = new THREE.Mesh(this._geo.ring, ringMat);
    const disk = new THREE.Mesh(this._geo.disk, diskMat);
    group.add(ring, disk);
    if (this.scene) this.scene.add(group);

    this._active.push({
      instanceId,
      gadgetId: def.id,
      pos: pos.clone(),
      radius: def.radius,
      elapsed: 0,
      remainingSec: Math.min(1.4, def.durationSec * 0.4), // Crisp shockwave visual
      durationSec: Math.min(1.4, def.durationSec * 0.4),
      group,
      ring,
      disk,
      ringMat,
      diskMat,
    });

    if (this.vfxPool && typeof this.vfxPool.spawnRing === 'function') {
      this.vfxPool.spawnRing(pos, def.radius, def.color, 0.75);
    }
    if (this.eventBus && typeof this.eventBus.emit === 'function') {
      this.eventBus.emit(EVENTS.VFX_EXPLOSION, {
        pos: [pos.x, pos.y, pos.z],
        radius: def.radius,
        color: def.color,
        kind: 'emp',
      });
    }

    return affected;
  }

  // ---------------------------------------------------------------------------
  // 3) Recon Ping — Highlights Threats & Grants +20% Damage Bonus
  // ---------------------------------------------------------------------------

  _spawnReconPing(instanceId, def, pos, context) {
    let affected = 0;
    const rSq = def.radius * def.radius;

    const markTarget = (id, targetType, rawPos) => {
      if (!id || !rawPos) return;
      const tPos = _toVector3(rawPos, new THREE.Vector3());
      if (pos.distanceToSquared(tPos) > rSq) return;

      affected++;
      const existing = this._pings.get(id);
      if (existing) {
        existing.pos.copy(tPos);
        existing.timer = def.durationSec;
        existing.maxTimer = def.durationSec;
        return;
      }

      let marker = null;
      if (this.scene) {
        const mat = new THREE.MeshBasicMaterial({
          color: def.color,
          wireframe: true,
          transparent: true,
          opacity: 0.9,
          depthTest: false, // Visible through hull bulkheads!
          depthWrite: false,
        });
        marker = new THREE.Mesh(this._geo.pingDiamond, mat);
        marker.renderOrder = 999;
        marker.position.copy(tPos).add(new THREE.Vector3(0, targetType === 'enemy_core' ? 4.8 : 2.6, 0));
        if (targetType === 'enemy_core' || targetType === 'shield_gen') {
          marker.scale.setScalar(2.4);
        }
        this.scene.add(marker);
      }

      this._pings.set(id, {
        targetId: id,
        targetType,
        pos: tPos,
        timer: def.durationSec,
        maxTimer: def.durationSec,
        damageBonusMult: def.damageBonusMult,
        marker,
      });
    };

    if (context.enemyCore && context.enemyCore.hp > 0) {
      markTarget(context.enemyCore.id || 'enemy_core', 'enemy_core', context.enemyCore.pos);
    }
    if (Array.isArray(context.shieldGens)) {
      for (const g of context.shieldGens) {
        if (g && g.alive !== false && (g.hp === undefined || g.hp > 0)) {
          markTarget(g.id || g.genId, 'shield_gen', g.pos);
        }
      }
    }
    if (Array.isArray(context.turrets)) {
      for (const t of context.turrets) {
        if (t && t.alive !== false && (t.hp === undefined || t.hp > 0)) {
          markTarget(t.id, 'turret', t.pos);
        }
      }
    }
    if (Array.isArray(context.enemies)) {
      for (const e of context.enemies) {
        if (e && e.alive !== false && (e.hp === undefined || e.hp > 0)) {
          markTarget(e.id, e.type || 'soldier', e.pos);
        }
      }
    }

    // Expanding amber sonar scan ring visual
    const group = new THREE.Group();
    group.name = `gadget_${instanceId}`;
    group.position.copy(pos);

    const ringMat = new THREE.MeshBasicMaterial({
      color: def.color,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(this._geo.ring, ringMat);
    group.add(ring);
    if (this.scene) this.scene.add(group);

    this._active.push({
      instanceId,
      gadgetId: def.id,
      pos: pos.clone(),
      radius: Math.min(48, def.radius * 0.5),
      elapsed: 0,
      remainingSec: 1.35,
      durationSec: 1.35,
      group,
      ring,
      ringMat,
    });

    const priority = this.getPriorityPingTarget();
    if (priority && this.eventBus && typeof this.eventBus.emit === 'function') {
      this.eventBus.emit(EVENTS.SQUAD_CALLOUT, {
        botId: 'orin_3',
        callsign: 'ORIN-3',
        text: `Ping confirmed on ${priority.targetType.toUpperCase()} — focus fire (+20% DMG)!`,
      });
    }

    return affected;
  }

  /** @param {string} targetId @returns {boolean} */
  isTargetPinged(targetId) {
    return this._pings.has(targetId);
  }

  /**
   * Returns 1.20x damage multiplier if target is currently marked by Recon Ping, else 1.0.
   * @param {string} targetId
   * @returns {number}
   */
  getDamageMultiplier(targetId) {
    const ping = this._pings.get(targetId);
    return ping ? (ping.damageBonusMult || 1.2) : 1.0;
  }

  /**
   * Highest-value pinged target for Squad AI focus-fire orders.
   * Priority: enemy_core > shield_gen > turret > dart > soldier.
   */
  getPriorityPingTarget() {
    if (this._pings.size === 0) return null;
    const rank = { enemy_core: 5, shield_gen: 4, turret: 3, dart: 2, soldier: 1 };
    let best = null;
    let bestRank = -1;
    for (const p of this._pings.values()) {
      const r = rank[p.targetType] || 0;
      if (r > bestRank) {
        bestRank = r;
        best = p;
      }
    }
    return best ? { targetId: best.targetId, targetType: best.targetType, pos: best.pos.clone() } : null;
  }

  // ---------------------------------------------------------------------------
  // 4) Repair Nanite — Heals Player/Bots & Patches Friendly Core / Hyperdrive
  // ---------------------------------------------------------------------------

  _spawnRepairNanite(instanceId, def, origin, forward) {
    const pos = origin.clone().addScaledVector(forward, 1.2);
    const group = new THREE.Group();
    group.name = `gadget_${instanceId}`;
    group.position.copy(pos);

    const cloudMat = new THREE.MeshBasicMaterial({
      color: def.color,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#6ee7b7',
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dotMat = new THREE.MeshBasicMaterial({
      color: '#a7f3d0',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const cloud = new THREE.Mesh(this._geo.cloud, cloudMat);
    cloud.scale.setScalar(def.radius * 0.88);
    const ring = new THREE.Mesh(this._geo.ring, ringMat);
    ring.scale.setScalar(def.radius * 0.72);

    // 8 lightweight orbiting nanite motes
    const motes = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(this._geo.naniteDot, dotMat);
      m.userData = { angle: (i / 8) * Math.PI * 2, height: (i % 3 - 1) * 0.85, orbitR: def.radius * (0.35 + (i % 2) * 0.25) };
      motes.push(m);
      group.add(m);
    }

    group.add(cloud, ring);
    if (this.scene) this.scene.add(group);

    this._active.push({
      instanceId,
      gadgetId: def.id,
      pos,
      radius: def.radius,
      healPerSec: def.healPerSec,
      coreRepairPerSec: def.coreRepairPerSec,
      elapsed: 0,
      remainingSec: def.durationSec,
      durationSec: def.durationSec,
      group,
      cloud,
      ring,
      motes,
      cloudMat,
      ringMat,
      dotMat,
    });

    return 1;
  }

  // ---------------------------------------------------------------------------
  // Fixed/Frame Update Loop
  // ---------------------------------------------------------------------------

  /**
   * Advances cooldowns, active gadget animations, healing/repair ticks, and ping markers.
   * @param {number} dt - Frame delta seconds (clamped safely)
   * @param {object} [context] - Optional live references for nanite healing / ping tracking
   */
  update(dt, context = {}) {
    const step = Math.min(0.1, Math.max(0, Number(dt) || 0));
    if (step === 0) return;

    // 1. Tick cooldowns
    for (const [id, cd] of this._cooldowns) {
      if (cd > 0) this._cooldowns.set(id, Math.max(0, cd - step));
    }

    // 2. Tick active gadget instances
    for (let i = this._active.length - 1; i >= 0; i--) {
      const e = this._active[i];
      e.elapsed += step;
      e.remainingSec -= step;
      const t = Math.min(1, e.elapsed / Math.max(0.01, e.durationSec));

      if (e.gadgetId === 'aegis_dome') {
        const grow = Math.min(1, e.elapsed * 5.2);
        const pulse = 1 + Math.sin(e.elapsed * 4.0) * 0.018;
        const fade = Math.min(1, e.remainingSec / 0.65);
        const s = e.radius * grow * pulse;
        e.shell.scale.setScalar(s);
        e.wire.scale.setScalar(s * 1.012);
        e.wire.rotation.y += step * 0.25;
        e.ring.rotation.z -= step * 0.6;
        if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - step * 4.5);
        const hpRatio = e.shieldHp / Math.max(1, e.maxShieldHp);
        e.shellMat.opacity = (0.11 + e.hitFlash * 0.28 + hpRatio * 0.06) * fade;
        e.wireMat.opacity = (0.28 + e.hitFlash * 0.45) * fade;
        e.baseRingMat.opacity = 0.7 * fade;
      } else if (e.gadgetId === 'arc_emp') {
        const easeOut = 1 - Math.pow(1 - t, 3);
        const curR = Math.max(0.2, e.radius * easeOut);
        e.ring.scale.setScalar(curR);
        e.disk.scale.setScalar(curR * 0.92);
        e.ringMat.opacity = (1 - t) * 0.95;
        e.diskMat.opacity = (1 - t) * 0.35;
      } else if (e.gadgetId === 'recon_ping') {
        const curR = Math.max(0.5, e.radius * t);
        e.ring.scale.setScalar(curR);
        e.ringMat.opacity = (1 - t) * 0.8;
      } else if (e.gadgetId === 'repair_nanite') {
        const fade = Math.min(1, e.remainingSec / 0.8);
        e.cloudMat.opacity = (0.11 + Math.sin(e.elapsed * 5.0) * 0.03) * fade;
        e.ringMat.opacity = 0.62 * fade;
        e.ring.rotation.z += step * 1.1;
        e.dotMat.opacity = 0.9 * fade;

        for (let m = 0; m < e.motes.length; m++) {
          const mote = e.motes[m];
          const u = mote.userData;
          const a = u.angle + e.elapsed * 2.1;
          mote.position.set(
            Math.cos(a) * u.orbitR,
            u.height + Math.sin(e.elapsed * 3.4 + m) * 0.45,
            Math.sin(a) * u.orbitR
          );
          mote.rotation.y += step * 2.5;
        }

        this._applyNaniteTick(e, step, context);
      }

      if (e.remainingSec <= 0) {
        this._removeActive(i);
      }
    }

    // 3. Tick active Recon Ping beacons
    for (const [id, p] of this._pings) {
      p.timer -= step;
      if (p.marker) {
        p.marker.rotation.y += step * 2.6;
        p.marker.rotation.x = Math.sin(p.timer * 4.0) * 0.25;
        // Keep marker locked to moving target position when supplied
        if (context.enemies) {
          const live = context.enemies.find((en) => en && en.id === id);
          if (live && live.pos) {
            _extractEntityPos(live, _vA);
            p.pos.copy(_vA);
            p.marker.position.set(_vA.x, _vA.y + 2.6, _vA.z);
          }
        }
        p.marker.material.opacity = Math.min(0.95, p.timer / 1.2);
      }
      if (p.timer <= 0) {
        this._removePing(id);
      }
    }
  }

  _applyNaniteTick(nanite, dt, context) {
    const rSq = nanite.radius * nanite.radius;

    // Heal player suit/shield
    if (context.player && context.player.pos) {
      const pPos = _toVector3(context.player.pos, _vA);
      if (nanite.pos.distanceToSquared(pPos) <= rSq) {
        const heal = nanite.healPerSec * dt;
        if (typeof context.player.shield === 'number' && typeof context.player.maxShield === 'number') {
          context.player.shield = Math.min(context.player.maxShield, context.player.shield + heal);
        }
        if (typeof context.player.hp === 'number' && typeof context.player.maxHp === 'number') {
          context.player.hp = Math.min(context.player.maxHp, context.player.hp + heal * 0.55);
        }
      }
    }

    // Heal nearby squad bots
    if (Array.isArray(context.squad)) {
      for (const bot of context.squad) {
        if (!bot || bot.alive === false || !bot.pos) continue;
        const bPos = _toVector3(bot.pos, _vA);
        if (nanite.pos.distanceToSquared(bPos) <= rSq) {
          if (typeof bot.hp === 'number' && typeof bot.maxHp === 'number') {
            bot.hp = Math.min(bot.maxHp, bot.hp + nanite.healPerSec * dt);
          }
        }
      }
    }

    // Patch Friendly Core (generous reach so dropping near the bay feels great!)
    const corePos = _toVector3(WORLD.friendlyCorePos, _vA);
    const nearCore = nanite.pos.distanceToSquared(corePos) <= Math.pow(nanite.radius + WORLD.friendlyCoreRadius + 4.5, 2);
    if (nearCore && context.friendlyCore && typeof context.friendlyCore.hp === 'number') {
      context.friendlyCore.hp = Math.min(
        context.friendlyCore.maxHp,
        context.friendlyCore.hp + nanite.coreRepairPerSec * dt
      );
    }

    // Accelerate Hyperdrive repair near Core or Hyperdrive Ring!
    const ringPos = _toVector3(WORLD.hyperdriveRingPos, _vB);
    const nearRing = nanite.pos.distanceToSquared(ringPos) <= Math.pow(nanite.radius + WORLD.hyperdriveRingRadius + 4.0, 2);
    if ((nearCore || nearRing) && typeof context.onHyperdriveBoost === 'function') {
      context.onHyperdriveBoost(1.4 * dt); // +1.4% bonus jump charge per sec while active
    }
  }

  /** @returns {Array<object>} */
  getActiveEffects() {
    return this._active.map((e) => ({
      instanceId: e.instanceId,
      gadgetId: e.gadgetId,
      pos: [e.pos.x, e.pos.y, e.pos.z],
      radius: e.radius,
      remainingSec: Number(e.remainingSec.toFixed(2)),
      shieldHp: e.shieldHp !== undefined ? Math.round(e.shieldHp) : undefined,
    }));
  }

  _removeActive(index) {
    const e = this._active[index];
    this._active.splice(index, 1);

    if (e.group && this.scene) this.scene.remove(e.group);
    if (e.shellMat) e.shellMat.dispose();
    if (e.wireMat) e.wireMat.dispose();
    if (e.baseRingMat) e.baseRingMat.dispose();
    if (e.ringMat) e.ringMat.dispose();
    if (e.diskMat) e.diskMat.dispose();
    if (e.cloudMat) e.cloudMat.dispose();
    if (e.dotMat) e.dotMat.dispose();

    if (this.eventBus && typeof this.eventBus.emit === 'function') {
      this.eventBus.emit(EVENTS.GADGET_EXPIRED, {
        gadgetId: e.gadgetId,
        instanceId: e.instanceId,
      });
    }
  }

  _removePing(targetId) {
    const p = this._pings.get(targetId);
    if (!p) return;
    if (p.marker) {
      if (this.scene) this.scene.remove(p.marker);
      if (p.marker.material) p.marker.material.dispose();
    }
    this._pings.delete(targetId);
  }

  reset() {
    for (let i = this._active.length - 1; i >= 0; i--) {
      this._removeActive(i);
    }
    for (const id of Array.from(this._pings.keys())) {
      this._removePing(id);
    }
    for (const g of GADGETS) {
      this._cooldowns.set(g.id, 0);
    }
  }

  dispose() {
    this.reset();
    for (const geom of Object.values(this._geo)) {
      geom.dispose();
    }
  }
}

// ---------------------------------------------------------------------------
// Internal Duck-Typed Position Helpers
// ---------------------------------------------------------------------------
function _toVector3(src, out) {
  if (!src) return out.set(0, 0, 0);
  if (Array.isArray(src)) return out.set(src[0] || 0, src[1] || 0, src[2] || 0);
  return out.set(src.x || 0, src.y || 0, src.z || 0);
}

function _extractEntityPos(entity, out) {
  if (!entity) return null;
  if (entity.pos) return _toVector3(entity.pos, out);
  if (entity.position) return _toVector3(entity.position, out);
  return null;
}

export default GadgetSystem;
