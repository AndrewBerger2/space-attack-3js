/**
 * Space Attack 3JS — Universal Contracts / event-bus.js
 * Zero-dependency pub/sub event bus, canonical EVENTS enum, and initial state factory.
 * Browser-native ES module (zero bundler, zero TypeScript).
 */

import {
  DEFAULT_LOADOUT,
  MATCH,
  LIMPET,
  PLAYER_PHYSICS,
  SQUAD_BOTS,
  computeShipStats,
  GRAPHICS_PRESETS,
  CAMERA,
} from './constants.js';

// ---------------------------------------------------------------------------
// 1. CANONICAL EVENT NAMES
// ---------------------------------------------------------------------------
export const EVENTS = Object.freeze({
  // Lifecycle & UI
  GAME_START: 'game:start',
  GAME_PAUSE: 'game:pause',
  GAME_RESUME: 'game:resume',
  GAME_OVER: 'game:over',
  GAME_VICTORY: 'game:victory',
  GAME_RESTART: 'game:restart',
  SLATE_TOGGLE: 'ui:slateToggle',
  SLATE_TAB_CHANGE: 'ui:slateTabChange',
  TOAST: 'ui:toast',
  ANNOUNCEMENT: 'ui:announcement',
  SETTINGS_CHANGED: 'settings:changed',

  // Camera & Input Mode
  CAMERA_MODE_CHANGED: 'camera:modeChanged',         // { mode: 'tps' | 'fps' }
  SHOULDER_SWAPPED: 'camera:shoulderSwapped',        // { side: 'right' | 'left' }
  POINTER_LOCK_CHANGED: 'input:pointerLockChanged',  // { locked: boolean }

  // Player & Vehicle
  PLAYER_DAMAGED: 'player:damaged',                  // { amount, hp, shield, source }
  PLAYER_HEALED: 'player:healed',                    // { amount, hp, shield }
  PLAYER_DIED: 'player:died',                        // { cause }
  PLAYER_RESPAWNED: 'player:respawned',              // { pos }
  PLAYER_MODE_CHANGED: 'player:modeChanged',         // { mode: 'interior' | 'eva' | 'ship' }
  PLAYER_ARMORY_RESUPPLY: 'player:armoryResupply',   // { limpets, ammoRestored }

  SHIP_ENTERED: 'ship:entered',                      // { shipId, padId }
  SHIP_EXITED: 'ship:exited',                        // { shipId, pos }
  SHIP_DAMAGED: 'ship:damaged',                      // { amount, hull, shield }
  SHIP_POWER_CHANGED: 'ship:powerChanged',           // computeShipStats() result

  // Grapple & Jetpack
  GRAPPLE_FIRED: 'grapple:fired',                    // { origin, targetPos, targetId }
  GRAPPLE_ATTACHED: 'grapple:attached',              // { targetPos, distance }
  GRAPPLE_RELEASED: 'grapple:released',              // { reason }
  JETPACK_STATE: 'jetpack:state',                    // { fuel, active, recharging }

  // Weapons & Combat
  WEAPON_SWITCHED: 'weapon:switched',                // { slot, weaponId }
  WEAPON_FIRED: 'weapon:fired',                      // { weaponId, origin, dir, isPlayer, isHitscan }
  WEAPON_RELOAD_START: 'weapon:reloadStart',         // { weaponId, durationSec }
  WEAPON_RELOAD_END: 'weapon:reloadEnd',             // { weaponId, mag }
  LOADOUT_CHANGED: 'loadout:changed',                // { slot, weaponId }
  PROJECTILE_HIT: 'combat:projectileHit',            // { targetType, targetId, pos, normal, damage, isCrit, isShield }
  ENEMY_KILLED: 'combat:enemyKilled',                // { enemyId, enemyType, pos, score }
  HIT_MARKER: 'ui:hitMarker',                        // { isKill, isCrit, isShield }

  // M-4 Limpet
  LIMPET_THROWN: 'limpet:thrown',                    // { id, origin, vel, owner }
  LIMPET_PLANTED: 'limpet:planted',                  // { id, pos, normal, targetType, targetId, owner }
  LIMPET_CHIRP: 'limpet:chirp',                      // { id, pos, remainingSec }
  LIMPET_DETONATED: 'limpet:detonated',              // { id, pos, blastRadius, totalDamage }
  LIMPET_DEFUSED: 'limpet:defused',                  // { id, pos, by }

  // Gadgets
  GADGET_SELECTED: 'gadget:selected',                // { gadgetId }
  GADGET_USED: 'gadget:used',                        // { gadgetId, pos, radius, durationSec }
  GADGET_EXPIRED: 'gadget:expired',                  // { gadgetId, instanceId }

  // Objectives, Motherships & Waves
  WAVE_SPAWNED: 'wave:spawned',                      // { wave, name, announcement }
  FRIENDLY_CORE_DAMAGED: 'core:friendlyDamaged',     // { amount, hp, maxHp }
  ENEMY_SHIELD_GEN_DESTROYED: 'mothership:genDown',  // { genId, remaining }
  ENEMY_MOTHERSHIP_SHIELD_DOWN: 'mothership:unshielded',
  ENEMY_CORE_DAMAGED: 'core:enemyDamaged',           // { amount, hp, maxHp }
  ENEMY_CORE_DESTROYED: 'core:enemyDestroyed',       // { bonusRepairPct, score }
  HYPERDRIVE_PROGRESS: 'match:hyperdriveProgress',   // { pct }

  // Squad AI
  SQUAD_ORDER_CHANGED: 'squad:orderChanged',         // { botId, order }
  SQUAD_CALLOUT: 'squad:callout',                    // { botId, callsign, text }

  // VFX & Audio Triggers
  VFX_EXPLOSION: 'vfx:explosion',                    // { pos, radius, color, kind }
  VFX_TRACER: 'vfx:tracer',                          // { start, end, color, width }
  VFX_MUZZLE: 'vfx:muzzle',                          // { pos, dir, color, scale }
  VFX_RING: 'vfx:ring',                              // { pos, radius, color, durationSec }
  AUDIO_PLAY: 'audio:play',                          // { sound, volume, pitch, pos }

  // Telemetry / QA
  PERF_SAMPLE: 'qa:perfSample',                      // { fps, frameMs, drawCalls, triangles }
});

// ---------------------------------------------------------------------------
// 2. EVENT BUS IMPLEMENTATION
// ---------------------------------------------------------------------------
class EventBus {
  constructor() {
    /** @type {Map<string, Set<Function>>} */
    this._listeners = new Map();
  }

  /**
   * Subscribe to an event. Returns an unsubscribe function.
   * @param {string} event
   * @param {(payload?: any) => void} handler
   * @returns {() => void}
   */
  on(event, handler) {
    if (typeof handler !== 'function') return () => {};
    let set = this._listeners.get(event);
    if (!set) {
      set = new Set();
      this._listeners.set(event, set);
    }
    set.add(handler);
    return () => this.off(event, handler);
  }

  /**
   * Subscribe for a single invocation only.
   * @param {string} event
   * @param {(payload?: any) => void} handler
   * @returns {() => void}
   */
  once(event, handler) {
    const off = this.on(event, (payload) => {
      off();
      handler(payload);
    });
    return off;
  }

  /**
   * Remove a listener.
   * @param {string} event
   * @param {(payload?: any) => void} handler
   */
  off(event, handler) {
    const set = this._listeners.get(event);
    if (!set) return;
    set.delete(handler);
    if (set.size === 0) this._listeners.delete(event);
  }

  /**
   * Emit an event synchronously to all current subscribers.
   * @param {string} event
   * @param {any} [payload]
   */
  emit(event, payload) {
    const set = this._listeners.get(event);
    if (!set || set.size === 0) return;
    // Iterate snapshot so handlers can safely unsubscribe during emit
    for (const fn of Array.from(set)) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[eventBus] Error in listener for "${event}":`, err);
      }
    }
  }

  /**
   * Remove all listeners for a specific event, or all events if omitted.
   * @param {string} [event]
   */
  clear(event) {
    if (event) this._listeners.delete(event);
    else this._listeners.clear();
  }
}

export const eventBus = new EventBus();

// ---------------------------------------------------------------------------
// 3. INITIAL GAME STATE FACTORY
// ---------------------------------------------------------------------------
export function createInitialGameState() {
  const shipStats = computeShipStats(34, 33, 33);

  return {
    phase: 'TITLE', // 'TITLE' | 'PLAYING' | 'PAUSED' | 'VICTORY' | 'DEFEAT'
    demoMode: MATCH.demoModeDefault,
    elapsedSec: 0,
    score: 0,
    kills: 0,
    wave: 0,
    nextWaveTimerSec: MATCH.wave1DelaySec,
    hyperdrivePct: 0,
    enemyCoresDestroyed: 0,

    // UI / Slate
    slateOpen: false,
    slateTab: 'DEMO_LINK',
    pointerLocked: false,

    // Camera
    cameraMode: 'tps',      // 'tps' | 'fps' (applies both on foot & in Viper-Mk4)
    shoulderSide: 'right',  // 'right' | 'left'

    // Player
    player: {
      mode: 'interior',     // 'interior' | 'eva' | 'ship'
      hp: PLAYER_PHYSICS.maxHp,
      maxHp: PLAYER_PHYSICS.maxHp,
      shield: PLAYER_PHYSICS.maxShield,
      maxShield: PLAYER_PHYSICS.maxShield,
      jetpackFuel: PLAYER_PHYSICS.jetpackMaxFuel,
      jetpackDelayTimer: 0,
      limpets: LIMPET.maxCarry,
      maxLimpets: LIMPET.maxCarry,
      activeSlot: 'primary',
      activeWeaponId: DEFAULT_LOADOUT.primary,
      loadout: { ...DEFAULT_LOADOUT },
      gadgetCooldownSec: 0,
      grappleActive: false,
      grappleCooldownSec: 0,
      reloading: false,
      respawnTimerSec: 0,
      nearArmory: false,
      nearShip: false,
    },

    // Viper-Mk4 Ship
    ship: {
      hull: shipStats.maxHull,
      maxHull: shipStats.maxHull,
      shield: shipStats.maxShield,
      maxShield: shipStats.maxShield,
      heat: 0,
      overheated: false,
      boosting: false,
      power: shipStats, // { pSpd, pShd, pGun, ...derived }
    },

    // Objectives
    friendlyCore: {
      hp: MATCH.friendlyCoreHp,
      maxHp: MATCH.friendlyCoreHp,
    },

    enemyMothership: {
      active: false,
      shieldActive: true,
      shieldGensRemaining: 4,
      coreHp: 1800,
      coreMaxHp: 1800,
    },

    // Squad Bots
    squad: SQUAD_BOTS.map((b) => ({
      id: b.id,
      callsign: b.callsign,
      role: b.role,
      color: b.color,
      order: b.defaultOrder,
      hp: b.maxHp,
      maxHp: b.maxHp,
      mode: b.id === 'lyra_2' ? 'ship' : 'interior',
      alive: true,
    })),

    // Settings
    settings: {
      graphicsPreset: GRAPHICS_PRESETS.MEDIUM.id,
      mouseSensitivity: CAMERA.defaultMouseSensitivity,
      invertY: false,
      masterVolume: 0.7,
      showFps: true,
    },
  };
}
