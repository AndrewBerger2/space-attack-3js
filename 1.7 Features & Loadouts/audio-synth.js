/**
 * Space Attack 3JS — Procedural Web Audio SFX Synthesizer
 * Module: 1.7 Features & Loadouts / audio-synth.js
 *
 * 0 KB external audio assets · Zero dependencies · Instant load.
 * Strictly capped to HARD_CAPS.audioVoices (16 concurrent voices) for smooth
 * frame pacing on integrated GPUs & low RAM overhead.
 *
 * Key Immersion Feature:
 *   Dynamic EVA Helmet Low-Pass Muffling (`setEvaMuffled(isEva)`):
 *   Pressurized hangar/interior = crisp 18 kHz full-spectrum world audio.
 *   Zero-G vacuum (EVA)         = muffled 560 Hz hull-conduction low-pass!
 *   Suit internals (UI, hitmarker, grapple lock, radio) bypass the muffle bus.
 */

import { HARD_CAPS } from '../1.2 Performance & Spec Limits/spec-budget.js';
import { LIMPET } from '../1.1 Universal Contracts/constants.js';

const MAX_CONCURRENT_VOICES = Math.min(16, HARD_CAPS.audioVoices || 16);
const HANGAR_CUTOFF_HZ = 18000;
const EVA_CUTOFF_HZ = 560;
const EVA_Q = 1.65;
const HANGAR_Q = 0.7;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const jitter = (amount = 0.05) => 1 + (Math.random() * 2 - 1) * amount;

export class AudioSynth {
  /**
   * @param {object} [options]
   * @param {number} [options.volume=0.7] - Initial master volume (0..1)
   * @param {boolean} [options.muted=false] - Initial mute state
   * @param {number} [options.maxVoices=16] - Hard concurrent voice ceiling (<= 16)
   */
  constructor(options = {}) {
    this._ctx = null;
    this._unlocked = false;
    this._disposed = false;

    this._volume = clamp01(options.volume !== undefined ? options.volume : 0.7);
    this._muted = Boolean(options.muted);
    this._maxVoices = Math.max(4, Math.min(MAX_CONCURRENT_VOICES, options.maxVoices || MAX_CONCURRENT_VOICES));
    this._evaMuffled = false;

    // Audio graph nodes (allocated lazily on unlock())
    this._masterGain = null;
    this._compressor = null;
    this._worldBus = null;
    this._evaFilter = null;
    this._dryBus = null;

    // Reusable noise buffers (zero per-shot allocations)
    this._whiteNoiseBuffer = null;
    this._pinkNoiseBuffer = null;

    // Continuous jetpack thrust bed (uses at most 1 voice while active)
    this._jetpackSource = null;
    this._jetpackFilter = null;
    this._jetpackGain = null;
    this._jetpackTone = null;
    this._jetpackToneGain = null;
    this._jetpackActive = false;

    // Continuous mothership carrier reactor hum bed (worldBus -> auto-muffles/silences in EVA!)
    this._ambienceSubOsc = null;
    this._ambienceFifthOsc = null;
    this._ambienceBeatOsc = null;
    this._ambienceVentSrc = null;
    this._ambienceFilter = null;
    this._ambienceGain = null;
    this._ambienceVentGain = null;
    this._ambienceRequestedActive = false;
    this._ambienceIntensity = 0;
    this._ambienceActive = false;

    // Continuous Viper-Mk4 dynamic turbine & afterburner roar bed (dryBus -> crisp in cockpit)
    this._engineTurbineOsc = null;
    this._engineSubOsc = null;
    this._engineNoiseSrc = null;
    this._engineTurbineFilter = null;
    this._engineNoiseFilter = null;
    this._engineTurbineGain = null;
    this._engineSubGain = null;
    this._engineNoiseGain = null;
    this._engineSpeed = 0;
    this._engineBoost = 0;
    this._engineActive = false;

    // Small anti-spam timestamp for squad callout radio squelch
    this._lastCalloutMs = 0;

    // Voice limiter tracking: Set of { endTime, priority, stopFn }
    this._activeVoices = new Set();
    this._busUnsubscribers = [];
  }

  // ---------------------------------------------------------------------------
  // Lifecycle, Unlock, Volume & Mute
  // ---------------------------------------------------------------------------

  /**
   * Safe to call repeatedly inside click / keydown gesture handlers.
   * Lazily initializes AudioContext, routing graph, noise buffers, and jetpack loop.
   * @returns {boolean} true if audio context is ready/running
   */
  unlock() {
    if (this._disposed) return false;

    const AudioCtx =
      (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) ||
      null;
    if (!AudioCtx) return false;

    if (!this._ctx) {
      try {
        this._ctx = new AudioCtx({ latencyHint: 'interactive' });
        this._buildGraph();
        this._buildNoiseBuffers();
        this._buildJetpackBed();
        this._buildMothershipAmbienceBed();
        this._buildShipEngineBed();
        this._applyAmbienceState();
        this._applyShipEngineState();
      } catch (err) {
        console.warn('[AudioSynth] Failed to initialize AudioContext:', err);
        this._ctx = null;
        return false;
      }
    }

    if (this._ctx.state === 'suspended') {
      this._ctx.resume().catch(() => {});
    }

    this._unlocked = true;
    return true;
  }

  /** @returns {boolean} */
  isUnlocked() {
    return this._unlocked && this._ctx !== null && this._ctx.state === 'running';
  }

  /** @param {boolean} muted */
  setMuted(muted) {
    this._muted = Boolean(muted);
    this._applyMasterGain();
  }

  /** @returns {boolean} New mute state */
  toggleMute() {
    this._muted = !this._muted;
    this._applyMasterGain();
    return this._muted;
  }

  /** @returns {boolean} */
  isMuted() {
    return this._muted;
  }

  /**
   * @param {number} volume01 - Normalized volume in [0, 1]
   * @returns {number} Applied clamped volume
   */
  setVolume(volume01) {
    const v = Number(volume01);
    this._volume = Number.isFinite(v) ? clamp01(v) : this._volume;
    this._applyMasterGain();
    return this._volume;
  }

  /** @returns {number} */
  getVolume() {
    return this._volume;
  }

  /**
   * Smoothly sweeps the world SFX low-pass filter between pressurized hangar (18 kHz)
   * and zero-G EVA helmet muffle (560 Hz). Suit internals/UI stay crisp.
   * @param {boolean} isEva
   */
  setEvaMuffled(isEva) {
    const next = Boolean(isEva);
    if (next === this._evaMuffled && this._evaFilter) return;
    this._evaMuffled = next;

    if (!this._ctx || !this._evaFilter) return;
    const now = this._ctx.currentTime;
    const targetFreq = next ? EVA_CUTOFF_HZ : HANGAR_CUTOFF_HZ;
    const targetQ = next ? EVA_Q : HANGAR_Q;
    this._evaFilter.frequency.cancelScheduledValues(now);
    this._evaFilter.frequency.setTargetAtTime(targetFreq, now, next ? 0.18 : 0.22);
    this._evaFilter.Q.cancelScheduledValues(now);
    this._evaFilter.Q.setTargetAtTime(targetQ, now, 0.2);

    // Seamlessly silence/muffle carrier reactor hum when exiting into vacuum EVA
    this._applyAmbienceState();
  }

  /** @returns {boolean} */
  isEvaMuffled() {
    return this._evaMuffled;
  }

  /** @returns {number} Live count of active transient + continuous voices (<= 16) */
  getActiveVoiceCount() {
    this._pruneExpiredVoices();
    return this._activeVoices.size + this._getContinuousVoiceCount();
  }

  _getContinuousVoiceCount() {
    return (this._jetpackActive ? 1 : 0) + (this._ambienceActive ? 1 : 0) + (this._engineActive ? 1 : 0);
  }

  /**
   * Optional helper to auto-bind canonical game eventBus events.
   * @param {object} eventBus
   * @param {object} EVENTS
   */
  bindEvents(eventBus, EVENTS) {
    if (!eventBus || !EVENTS || typeof eventBus.on !== 'function') return;
    this.unbindEvents();

    const sub = (evt, fn) => {
      if (!evt) return;
      const off = eventBus.on(evt, fn);
      if (typeof off === 'function') this._busUnsubscribers.push(off);
    };

    sub(EVENTS.WEAPON_FIRED, (p) => {
      if (p && p.isPlayer !== false) this.playWeaponShot(p.weaponId);
    });
    sub(EVENTS.WEAPON_RELOAD_START, () => this.playReload());
    sub(EVENTS.WEAPON_SWITCHED, () => this.playWeaponSwap());
    sub(EVENTS.HIT_MARKER, (p) => this.playHitmarker(Boolean(p && p.isCrit)));
    sub(EVENTS.PLAYER_MODE_CHANGED, (p) => {
      if (p && p.mode) this.setEvaMuffled(p.mode === 'eva');
    });
    sub(EVENTS.GRAPPLE_FIRED, () => this.playGrappleLaunch());
    sub(EVENTS.GRAPPLE_ATTACHED, () => this.playGrappleLatch());
    sub(EVENTS.GRAPPLE_RELEASED, () => this.playGrappleDetach());
    sub(EVENTS.LIMPET_PLANTED, () => this.playLimpetStick());
    sub(EVENTS.LIMPET_CHIRP, () => this.playLimpetArmChirp());
    sub(EVENTS.LIMPET_DETONATED, () => this.playLimpetExplosion());
    sub(EVENTS.GADGET_USED, (p) => p && this.playGadget(p.gadgetId));
    sub(EVENTS.ENEMY_MOTHERSHIP_SHIELD_DOWN, () => this.playShieldBreak());
    sub(EVENTS.ENEMY_SHIELD_GEN_DESTROYED, () => this.playShieldBreak());
    sub(EVENTS.WAVE_SPAWNED, (p) => {
      if (p && p.wave === 1) this.playHyperspaceHorn();
    });
    sub(EVENTS.ENEMY_KILLED, (p) => {
      const t = p && p.enemyType;
      const isHeavy = t === 'dart' || t === 'heavy' || t === 'shield_gen' || t === 'core' || t === 'fighter';
      this.playKillConfirm(isHeavy);
    });
    sub(EVENTS.ENEMY_CORE_DESTROYED, () => this.playKillConfirm(true));
    sub(EVENTS.SQUAD_CALLOUT, () => this.playCalloutBeep());
    sub(EVENTS.GAME_VICTORY, () => this.playVictoryJump());
    sub(EVENTS.GAME_OVER, () => this.playDefeatAlarm());
  }

  unbindEvents() {
    while (this._busUnsubscribers.length) {
      const off = this._busUnsubscribers.pop();
      try { off(); } catch {}
    }
  }

  /**
   * Cleanly stops loops, disconnects nodes, and closes the AudioContext.
   */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.unbindEvents();

    for (const v of this._activeVoices) {
      try { v.stopFn(); } catch {}
    }
    this._activeVoices.clear();

    if (this._jetpackSource) {
      try { this._jetpackSource.stop(); } catch {}
      try { this._jetpackSource.disconnect(); } catch {}
      this._jetpackSource = null;
    }
    if (this._jetpackTone) {
      try { this._jetpackTone.stop(); } catch {}
      try { this._jetpackTone.disconnect(); } catch {}
      this._jetpackTone = null;
    }

    const stopNode = (n) => {
      if (!n) return;
      try { n.stop(); } catch {}
      try { n.disconnect(); } catch {}
    };
    stopNode(this._ambienceSubOsc);
    stopNode(this._ambienceFifthOsc);
    stopNode(this._ambienceBeatOsc);
    stopNode(this._ambienceVentSrc);
    this._ambienceSubOsc = null;
    this._ambienceFifthOsc = null;
    this._ambienceBeatOsc = null;
    this._ambienceVentSrc = null;

    stopNode(this._engineTurbineOsc);
    stopNode(this._engineSubOsc);
    stopNode(this._engineNoiseSrc);
    this._engineTurbineOsc = null;
    this._engineSubOsc = null;
    this._engineNoiseSrc = null;

    if (this._ctx) {
      try { this._ctx.close(); } catch {}
      this._ctx = null;
    }

    this._whiteNoiseBuffer = null;
    this._pinkNoiseBuffer = null;
    this._masterGain = null;
    this._compressor = null;
    this._worldBus = null;
    this._evaFilter = null;
    this._dryBus = null;
    this._jetpackFilter = null;
    this._jetpackGain = null;
    this._jetpackToneGain = null;
    this._jetpackActive = false;
    this._ambienceFilter = null;
    this._ambienceGain = null;
    this._ambienceVentGain = null;
    this._ambienceActive = false;
    this._ambienceRequestedActive = false;
    this._engineTurbineFilter = null;
    this._engineNoiseFilter = null;
    this._engineTurbineGain = null;
    this._engineSubGain = null;
    this._engineNoiseGain = null;
    this._engineActive = false;
    this._unlocked = false;
  }

  // ---------------------------------------------------------------------------
  // Weapons (9 Personal Guns + Weak Ship Nose Blasters)
  // ---------------------------------------------------------------------------

  /**
   * Plays a distinct procedural SFX matching constants.js weapon IDs.
   * @param {string} weaponId
   */
  playWeaponShot(weaponId = 'arc_v_carbine') {
    switch (weaponId) {
      case 'sentinel_9':
        this._sfxSentinel9();
        break;
      case 'arc_v_carbine':
        this._sfxArcVCarbine();
        break;
      case 'breach_8_shotgun':
        this._sfxBreach8Shotgun();
        break;
      case 'helix_smg':
        this._sfxHelixSmg();
        break;
      case 'nova_dmr':
        this._sfxNovaDmr();
        break;
      case 'lancer_railgun':
        this._sfxLancerRailgun();
        break;
      case 'vortex_lmg':
        this._sfxVortexLmg();
        break;
      case 'flare_burst':
        this._sfxFlareBurst();
        break;
      case 'ion_cutter':
        this._sfxIonCutter();
        break;
      case 'ship_front_gun':
        this._sfxShipFrontGun();
        break;
      default:
        this._sfxArcVCarbine();
        break;
    }
  }

  /** Crisp tactical Vanguard sidearm pop */
  _sfxSentinel9() {
    const slot = this._reserveVoice(0.14, 2);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const p = jitter(0.045);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520 * p, now);
    osc.frequency.exponentialRampToValueAtTime(115 * p, now + 0.085);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + 0.1);

    const noise = this._makeNoise(this._whiteNoiseBuffer, 'bandpass', 2400 * p, 2.1);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.22, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    noise.out.connect(ng).connect(bus);
    noise.src.start(now);
    noise.src.stop(now + 0.06);

    slot.attach(osc, noise.src);
  }

  /** Punchy standard-issue rapid pulse carbine crack */
  _sfxArcVCarbine() {
    const slot = this._reserveVoice(0.13, 2);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const p = jitter(0.05);

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420 * p, now);
    osc.frequency.exponentialRampToValueAtTime(88 * p, now + 0.095);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3200 * p, now);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.09);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(filter).connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + 0.11);

    const noise = this._makeNoise(this._whiteNoiseBuffer, 'highpass', 1500, 0.8);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.18, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
    noise.out.connect(ng).connect(bus);
    noise.src.start(now);
    noise.src.stop(now + 0.055);

    slot.attach(osc, noise.src);
  }

  /** Heavy 8-pellet flechette scattergun boom */
  _sfxBreach8Shotgun() {
    const slot = this._reserveVoice(0.42, 3);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const p = jitter(0.04);

    // Big sub punch
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(165 * p, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.24);
    sg.gain.setValueAtTime(0.55, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    sub.connect(sg).connect(bus);
    sub.start(now);
    sub.stop(now + 0.29);

    // Wide flechette roar
    const blast = this._makeNoise(this._pinkNoiseBuffer, 'bandpass', 780 * p, 0.9);
    blast.filter.frequency.exponentialRampToValueAtTime(240, now + 0.3);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.48, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    blast.out.connect(bg).connect(bus);
    blast.src.start(now);
    blast.src.stop(now + 0.36);

    // Subtle crisp metallic scatter tail
    const rack = ctx.createOscillator();
    const rg = ctx.createGain();
    rack.type = 'square';
    rack.frequency.setValueAtTime(190 * p, now + 0.14);
    rack.frequency.exponentialRampToValueAtTime(420 * p, now + 0.21);
    rg.gain.setValueAtTime(0.0001, now);
    rg.gain.setValueAtTime(0.055, now + 0.14);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    rack.connect(rg).connect(bus);
    rack.start(now + 0.14);
    rack.stop(now + 0.24);

    slot.attach(sub, blast.src, rack);
  }

  /** Tight high-RPM zero-G SMG chirp */
  _sfxHelixSmg() {
    const slot = this._reserveVoice(0.09, 1);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const p = jitter(0.06);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(760 * p, now);
    osc.frequency.exponentialRampToValueAtTime(210 * p, now + 0.05);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + 0.065);

    const tick = this._makeNoise(this._whiteNoiseBuffer, 'bandpass', 3400 * p, 2.5);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.12, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    tick.out.connect(tg).connect(bus);
    tick.src.start(now);
    tick.src.stop(now + 0.035);

    slot.attach(osc, tick.src);
  }

  /** High-velocity marksman DMR snap */
  _sfxNovaDmr() {
    const slot = this._reserveVoice(0.28, 2);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const p = jitter(0.03);

    const body = ctx.createOscillator();
    const bg = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(640 * p, now);
    body.frequency.exponentialRampToValueAtTime(72, now + 0.16);
    bg.gain.setValueAtTime(0.36, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    body.connect(bg).connect(bus);
    body.start(now);
    body.stop(now + 0.2);

    const crack = this._makeNoise(this._whiteNoiseBuffer, 'bandpass', 2900 * p, 1.4);
    crack.filter.frequency.exponentialRampToValueAtTime(900, now + 0.14);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.34, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    crack.out.connect(cg).connect(bus);
    crack.src.start(now);
    crack.src.stop(now + 0.18);

    const ring = ctx.createOscillator();
    const rg = ctx.createGain();
    ring.type = 'sine';
    ring.frequency.setValueAtTime(1480 * p, now);
    ring.frequency.exponentialRampToValueAtTime(980 * p, now + 0.22);
    rg.gain.setValueAtTime(0.07, now);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    ring.connect(rg).connect(bus);
    ring.start(now);
    ring.stop(now + 0.25);

    slot.attach(body, crack.src, ring);
  }

  /** Armor-piercing magnetic railgun harmonic zap + thunder crack */
  _sfxLancerRailgun() {
    const slot = this._reserveVoice(0.55, 3);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const p = jitter(0.02);

    // Harmonic electromagnetic zap sweep
    const zap = ctx.createOscillator();
    const zg = ctx.createGain();
    zap.type = 'sawtooth';
    zap.frequency.setValueAtTime(2200 * p, now);
    zap.frequency.exponentialRampToValueAtTime(95, now + 0.34);
    zg.gain.setValueAtTime(0.28, now);
    zg.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    zap.connect(zg).connect(bus);
    zap.start(now);
    zap.stop(now + 0.39);

    // Sub-bass recoil slam
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(210 * p, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.42);
    sg.gain.setValueAtTime(0.52, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    sub.connect(sg).connect(bus);
    sub.start(now);
    sub.stop(now + 0.47);

    // Supersonic magnetic crack
    const crack = this._makeNoise(this._whiteNoiseBuffer, 'bandpass', 4200, 1.8);
    crack.filter.frequency.exponentialRampToValueAtTime(480, now + 0.38);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.36, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    crack.out.connect(cg).connect(bus);
    crack.src.start(now);
    crack.src.stop(now + 0.44);

    // High resonant rail tail
    const chime = ctx.createOscillator();
    const chg = ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(1760 * p, now + 0.02);
    chime.frequency.exponentialRampToValueAtTime(660 * p, now + 0.48);
    chg.gain.setValueAtTime(0.09, now + 0.02);
    chg.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    chime.connect(chg).connect(bus);
    chime.start(now + 0.02);
    chime.stop(now + 0.52);

    slot.attach(zap, sub, crack.src, chime);
  }

  /** Heavy spinning plasma LMG thump-bark */
  _sfxVortexLmg() {
    const slot = this._reserveVoice(0.16, 2);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const p = jitter(0.055);

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(215 * p, now);
    osc.frequency.exponentialRampToValueAtTime(58 * p, now + 0.11);
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(640 * p, now);
    filter.Q.value = 1.8;
    g.gain.setValueAtTime(0.34, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.125);
    osc.connect(filter).connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + 0.13);

    const grit = this._makeNoise(this._pinkNoiseBuffer, 'lowpass', 1900 * p, 1.0);
    const gg = ctx.createGain();
    gg.gain.setValueAtTime(0.24, now);
    gg.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    grit.out.connect(gg).connect(bus);
    grit.src.start(now);
    grit.src.stop(now + 0.09);

    slot.attach(osc, grit.src);
  }

  /** Rapid 3-round tactical burst triple-tap */
  _sfxFlareBurst() {
    const slot = this._reserveVoice(0.24, 2);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const p = jitter(0.035);
    const nodes = [];

    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime((620 + i * 35) * p, t);
      osc.frequency.exponentialRampToValueAtTime(160 * p, t + 0.045);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.setValueAtTime(0.22 - i * 0.02, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.052);
      osc.connect(g).connect(bus);
      osc.start(t);
      osc.stop(t + 0.056);
      nodes.push(osc);
    }

    const pop = this._makeNoise(this._whiteNoiseBuffer, 'bandpass', 2600 * p, 2.0);
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(0.14, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    pg.gain.setValueAtTime(0.12, now + 0.055);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    pg.gain.setValueAtTime(0.11, now + 0.11);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    pop.out.connect(pg).connect(bus);
    pop.src.start(now);
    pop.src.stop(now + 0.17);
    nodes.push(pop.src);

    slot.attach(...nodes);
  }

  /** Overcharged plasma breaching cutter beam-pulse */
  _sfxIonCutter() {
    const slot = this._reserveVoice(0.26, 2);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const p = jitter(0.04);

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();

    oscA.type = 'sawtooth';
    oscB.type = 'square';
    oscA.frequency.setValueAtTime(280 * p, now);
    oscA.frequency.exponentialRampToValueAtTime(92 * p, now + 0.19);
    oscB.frequency.setValueAtTime(425 * p, now);
    oscB.frequency.exponentialRampToValueAtTime(140 * p, now + 0.19);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600 * p, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + 0.21);
    filter.Q.value = 3.2;

    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(g).connect(bus);
    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + 0.23);
    oscB.stop(now + 0.23);

    slot.attach(oscA, oscB);
  }

  /** Intentionally lighter twin-nose interceptor laser pew */
  _sfxShipFrontGun() {
    const slot = this._reserveVoice(0.11, 1);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const p = jitter(0.055);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180 * p, now);
    osc.frequency.exponentialRampToValueAtTime(280 * p, now + 0.085);
    g.gain.setValueAtTime(0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + 0.1);

    slot.attach(osc);
  }

  // ---------------------------------------------------------------------------
  // Weapon Handling & Combat Feedback
  // ---------------------------------------------------------------------------

  playReload() {
    const slot = this._reserveVoice(0.32, 2, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    const a = ctx.createOscillator();
    const ag = ctx.createGain();
    a.type = 'triangle';
    a.frequency.setValueAtTime(340, now);
    a.frequency.exponentialRampToValueAtTime(180, now + 0.07);
    ag.gain.setValueAtTime(0.14, now);
    ag.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    a.connect(ag).connect(bus);
    a.start(now);
    a.stop(now + 0.09);

    const b = ctx.createOscillator();
    const bg = ctx.createGain();
    b.type = 'square';
    b.frequency.setValueAtTime(620, now + 0.16);
    b.frequency.exponentialRampToValueAtTime(880, now + 0.24);
    bg.gain.setValueAtTime(0.0001, now);
    bg.gain.setValueAtTime(0.09, now + 0.16);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    b.connect(bg).connect(bus);
    b.start(now + 0.16);
    b.stop(now + 0.28);

    slot.attach(a, b);
  }

  playWeaponSwap() {
    const slot = this._reserveVoice(0.12, 1, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.075);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + 0.1);

    slot.attach(osc);
  }

  playEmptyClick() {
    const slot = this._reserveVoice(0.07, 1, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.03);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    osc.connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + 0.042);

    slot.attach(osc);
  }

  /**
   * Dry suit-internal hitmarker tick. Brighter dual-tone ping on crit/core hits!
   * @param {boolean} [isCoreOrCrit=false]
   */
  playHitmarker(isCoreOrCrit = false) {
    const slot = this._reserveVoice(0.11, 2, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = isCoreOrCrit ? 'triangle' : 'sine';
    const f1 = isCoreOrCrit ? 1560 : 1120;
    const f2 = isCoreOrCrit ? 2280 : 1380;
    osc.frequency.setValueAtTime(f1, now);
    osc.frequency.exponentialRampToValueAtTime(f2, now + 0.045);
    g.gain.setValueAtTime(isCoreOrCrit ? 0.2 : 0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isCoreOrCrit ? 0.095 : 0.055));
    osc.connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + 0.1);

    slot.attach(osc);
  }

  /** Crystalline energy shield shatter */
  playShieldBreak() {
    const slot = this._reserveVoice(0.5, 3);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    const freqs = [2400, 1850, 1290];
    const nodes = [];
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now + i * 0.018);
      osc.frequency.exponentialRampToValueAtTime(f * 0.28, now + 0.32 + i * 0.05);
      g.gain.setValueAtTime(0.11, now + i * 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.36 + i * 0.05);
      osc.connect(g).connect(bus);
      osc.start(now + i * 0.018);
      osc.stop(now + 0.42 + i * 0.05);
      nodes.push(osc);
    });

    const shards = this._makeNoise(this._whiteNoiseBuffer, 'highpass', 3200, 1.4);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.28, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    shards.out.connect(sg).connect(bus);
    shards.src.start(now);
    shards.src.stop(now + 0.3);
    nodes.push(shards.src);

    slot.attach(...nodes);
  }

  // ---------------------------------------------------------------------------
  // Grapple & Continuous Jetpack Thrust
  // ---------------------------------------------------------------------------

  playGrappleLaunch() {
    const slot = this._reserveVoice(0.24, 2, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    const zip = ctx.createOscillator();
    const g = ctx.createGain();
    zip.type = 'sawtooth';
    zip.frequency.setValueAtTime(360, now);
    zip.frequency.exponentialRampToValueAtTime(1650, now + 0.16);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    zip.connect(g).connect(bus);
    zip.start(now);
    zip.stop(now + 0.21);

    const air = this._makeNoise(this._whiteNoiseBuffer, 'bandpass', 2200, 2.2);
    air.filter.frequency.exponentialRampToValueAtTime(4800, now + 0.15);
    const ag = ctx.createGain();
    ag.gain.setValueAtTime(0.16, now);
    ag.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    air.out.connect(ag).connect(bus);
    air.src.start(now);
    air.src.stop(now + 0.19);

    slot.attach(zip, air.src);
  }

  playGrappleLatch() {
    const slot = this._reserveVoice(0.18, 2, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    const clank = ctx.createOscillator();
    const g = ctx.createGain();
    clank.type = 'square';
    clank.frequency.setValueAtTime(840, now);
    clank.frequency.exponentialRampToValueAtTime(220, now + 0.08);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    clank.connect(g).connect(bus);
    clank.start(now);
    clank.stop(now + 0.11);

    const ping = ctx.createOscillator();
    const pg = ctx.createGain();
    ping.type = 'triangle';
    ping.frequency.setValueAtTime(1320, now + 0.02);
    pg.gain.setValueAtTime(0.09, now + 0.02);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    ping.connect(pg).connect(bus);
    ping.start(now + 0.02);
    ping.stop(now + 0.16);

    slot.attach(clank, ping);
  }

  playGrappleDetach() {
    const slot = this._reserveVoice(0.11, 1, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(175, now + 0.085);
    g.gain.setValueAtTime(0.1, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + 0.1);

    slot.attach(osc);
  }

  /**
   * Smooth continuous filtered thrust hiss tracking H/V movement & boost.
   * Completely silent when level01 <= 0.01.
   * @param {number} level01 - Normalized thrust amount (0..1)
   * @param {boolean} [isBoost=false]
   */
  setJetpackThrust(level01, isBoost = false) {
    if (!this._ctx || !this._jetpackGain || !this._jetpackFilter) return;

    const level = clamp01(Number(level01) || 0);
    const now = this._ctx.currentTime;
    const active = level > 0.01;
    this._jetpackActive = active;

    if (!active) {
      this._jetpackGain.gain.setTargetAtTime(0.0, now, 0.06);
      this._jetpackToneGain.gain.setTargetAtTime(0.0, now, 0.05);
      return;
    }

    const targetGain = 0.04 + level * (isBoost ? 0.24 : 0.15);
    const targetCutoff = 220 + level * (isBoost ? 1480 : 820);
    this._jetpackGain.gain.setTargetAtTime(targetGain, now, 0.05);
    this._jetpackFilter.frequency.setTargetAtTime(targetCutoff, now, 0.055);
    this._jetpackTone.frequency.setTargetAtTime(isBoost ? 132 : 84 + level * 22, now, 0.06);
    this._jetpackToneGain.gain.setTargetAtTime(isBoost ? 0.075 : 0.03 * level, now, 0.06);
  }

  /**
   * Subtle, warm, deep sub-bass carrier reactor hum inside the pressurized hangar.
   * Automatically silences/muffles seamlessly when entering zero-G EVA space.
   * Safe to call before unlock() — state is applied as soon as AudioContext starts.
   * @param {boolean} active
   * @param {number} [intensity01=0.65] - Normalized reactor ambience intensity (0..1)
   */
  setMothershipAmbience(active, intensity01 = 0.65) {
    this._ambienceRequestedActive = Boolean(active);
    const v = Number(intensity01);
    this._ambienceIntensity = Number.isFinite(v) ? clamp01(v) : 0.65;
    this._applyAmbienceState();
  }

  /**
   * Smooth dynamic turbine & afterburner roar while piloting the Viper-Mk4.
   * Completely silent when speed01 <= 0.01 and boost01 <= 0.01.
   * Safe to call before unlock() — state is applied as soon as AudioContext starts.
   * @param {number} speed01 - Normalized airframe velocity (0..1)
   * @param {number} [boost01=0] - Normalized afterburner/boost intensity (0..1)
   */
  setShipEngineRoar(speed01, boost01 = 0) {
    const s = Number(speed01);
    const b = Number(boost01);
    this._engineSpeed = Number.isFinite(s) ? clamp01(s) : 0;
    this._engineBoost = Number.isFinite(b) ? clamp01(b) : 0;
    this._applyShipEngineState();
  }

  // ---------------------------------------------------------------------------
  // M-4 "Limpet" Magnetic Breaching Charge
  // ---------------------------------------------------------------------------

  /** Heavy magnetic latch clunk */
  playLimpetStick() {
    const slot = this._reserveVoice(0.24, 2);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    const thud = ctx.createOscillator();
    const tg = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(190, now);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    tg.gain.setValueAtTime(0.36, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    thud.connect(tg).connect(bus);
    thud.start(now);
    thud.stop(now + 0.17);

    const mag = ctx.createOscillator();
    const mg = ctx.createGain();
    mag.type = 'square';
    mag.frequency.setValueAtTime(980, now);
    mag.frequency.exponentialRampToValueAtTime(1480, now + 0.06);
    mg.gain.setValueAtTime(0.08, now);
    mg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    mag.connect(mg).connect(bus);
    mag.start(now);
    mag.stop(now + 0.12);

    slot.attach(thud, mag);
  }

  /** Rising 0.75s warning chirp synced to LIMPET.armChirpSec */
  playLimpetArmChirp() {
    const dur = LIMPET.armChirpSec || 0.75;
    const slot = this._reserveVoice(dur + 0.05, 2, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(860, now);
    osc.frequency.exponentialRampToValueAtTime(2200, now + dur * 0.92);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.03);
    g.gain.setValueAtTime(0.18, now + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.015, now + dur * 0.42);
    g.gain.linearRampToValueAtTime(0.22, now + dur * 0.56);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    slot.attach(osc);
  }

  /** Massive sub-bass detonation + shockwave crack */
  playLimpetExplosion() {
    const slot = this._reserveVoice(1.15, 3);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    // Massive sub-bass drop
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(26, now + 0.85);
    sg.gain.setValueAtTime(0.68, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    sub.connect(sg).connect(bus);
    sub.start(now);
    sub.stop(now + 0.98);

    // High-pressure initial crack
    const crack = this._makeNoise(this._whiteNoiseBuffer, 'bandpass', 1800, 0.8);
    crack.filter.frequency.exponentialRampToValueAtTime(180, now + 0.35);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.55, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    crack.out.connect(cg).connect(bus);
    crack.src.start(now);
    crack.src.stop(now + 0.45);

    // Deep lingering debris rumble
    const rumble = this._makeNoise(this._pinkNoiseBuffer, 'lowpass', 520, 0.7);
    rumble.filter.frequency.exponentialRampToValueAtTime(110, now + 1.05);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.45, now + 0.03);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 1.08);
    rumble.out.connect(rg).connect(bus);
    rumble.src.start(now);
    rumble.src.stop(now + 1.12);

    slot.attach(sub, crack.src, rumble.src);
  }

  // ---------------------------------------------------------------------------
  // Set-Pieces, Gadgets & KESTREL-9 UI
  // ---------------------------------------------------------------------------

  /** Epic dramatic brassy sci-fi hyperspace warp-in horn */
  playHyperspaceHorn() {
    const slot = this._reserveVoice(1.85, 3);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    // Detuned brass fifth chord (D2 + A2 + D3 slightly detuned for cinematic heft)
    const freqs = [73.42, 110.0, 147.2, 74.1];
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, now);
    filter.frequency.exponentialRampToValueAtTime(1450, now + 0.35);
    filter.frequency.exponentialRampToValueAtTime(260, now + 1.75);
    filter.Q.value = 1.6;

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.28, now + 0.16);
    g.gain.setValueAtTime(0.24, now + 0.65);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.8);

    filter.connect(g).connect(bus);

    const nodes = freqs.map((f) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 0.98, now);
      osc.frequency.linearRampToValueAtTime(f, now + 0.25);
      osc.frequency.exponentialRampToValueAtTime(f * 0.86, now + 1.78);
      osc.connect(filter);
      osc.start(now);
      osc.stop(now + 1.82);
      return osc;
    });

    const roar = this._makeNoise(this._pinkNoiseBuffer, 'lowpass', 360, 0.8);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0001, now);
    rg.gain.linearRampToValueAtTime(0.24, now + 0.2);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 1.65);
    roar.out.connect(rg).connect(bus);
    roar.src.start(now);
    roar.src.stop(now + 1.7);
    nodes.push(roar.src);

    slot.attach(...nodes);
  }

  /** @param {string} gadgetId - 'aegis_dome' | 'arc_emp' | 'recon_ping' | 'repair_nanite' */
  playGadget(gadgetId) {
    switch (gadgetId) {
      case 'aegis_dome': {
        const slot = this._reserveVoice(0.65, 2);
        if (!slot) return;
        const { ctx, now, bus } = slot;
        const a = ctx.createOscillator();
        const b = ctx.createOscillator();
        const g = ctx.createGain();
        a.type = 'sine';
        b.type = 'triangle';
        a.frequency.setValueAtTime(160, now);
        a.frequency.exponentialRampToValueAtTime(320, now + 0.26);
        b.frequency.setValueAtTime(480, now);
        b.frequency.exponentialRampToValueAtTime(240, now + 0.58);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.22, now + 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
        a.connect(g).connect(bus);
        b.connect(g);
        a.start(now);
        b.start(now);
        a.stop(now + 0.64);
        b.stop(now + 0.64);
        slot.attach(a, b);
        break;
      }
      case 'arc_emp': {
        const slot = this._reserveVoice(0.75, 3);
        if (!slot) return;
        const { ctx, now, bus } = slot;
        const sweep = ctx.createOscillator();
        const sg = ctx.createGain();
        sweep.type = 'sawtooth';
        sweep.frequency.setValueAtTime(1850, now);
        sweep.frequency.exponentialRampToValueAtTime(48, now + 0.68);
        sg.gain.setValueAtTime(0.28, now);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
        sweep.connect(sg).connect(bus);
        sweep.start(now);
        sweep.stop(now + 0.74);

        const crack = this._makeNoise(this._whiteNoiseBuffer, 'bandpass', 2600, 1.5);
        crack.filter.frequency.exponentialRampToValueAtTime(260, now + 0.5);
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.22, now);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
        crack.out.connect(cg).connect(bus);
        crack.src.start(now);
        crack.src.stop(now + 0.55);
        slot.attach(sweep, crack.src);
        break;
      }
      case 'recon_ping': {
        const slot = this._reserveVoice(0.6, 2, true);
        if (!slot) return;
        const { ctx, now, bus } = slot;
        const p1 = ctx.createOscillator();
        const p2 = ctx.createOscillator();
        const g = ctx.createGain();
        p1.type = 'sine';
        p2.type = 'sine';
        p1.frequency.setValueAtTime(1046.5, now); // C6
        p2.frequency.setValueAtTime(1568.0, now + 0.12); // G6
        g.gain.setValueAtTime(0.18, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
        p1.connect(g).connect(bus);
        p2.connect(g);
        p1.start(now);
        p1.stop(now + 0.28);
        p2.start(now + 0.12);
        p2.stop(now + 0.58);
        slot.attach(p1, p2);
        break;
      }
      case 'repair_nanite': {
        const slot = this._reserveVoice(0.7, 2, true);
        if (!slot) return;
        const { ctx, now, bus } = slot;
        const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6 shimmer
        const nodes = notes.map((f, idx) => {
          const t = now + idx * 0.085;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, t);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.12, t + 0.02);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
          osc.connect(g).connect(bus);
          osc.start(t);
          osc.stop(t + 0.34);
          return osc;
        });
        slot.attach(...nodes);
        break;
      }
      default:
        this.playUiConfirm();
        break;
    }
  }

  playUiClick() {
    const slot = this._reserveVoice(0.06, 1, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.035);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + 0.05);
    slot.attach(osc);
  }

  playUiConfirm() {
    const slot = this._reserveVoice(0.18, 2, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const a = ctx.createOscillator();
    const b = ctx.createOscillator();
    const g = ctx.createGain();
    a.type = 'triangle';
    b.type = 'sine';
    a.frequency.setValueAtTime(784, now);
    b.frequency.setValueAtTime(1174.6, now + 0.06);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    a.connect(g).connect(bus);
    b.connect(g);
    a.start(now);
    a.stop(now + 0.08);
    b.start(now + 0.06);
    b.stop(now + 0.17);
    slot.attach(a, b);
  }

  playVictoryJump() {
    const slot = this._reserveVoice(1.3, 3, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const chord = [261.63, 329.63, 392.0, 523.25];
    const nodes = chord.map((f, i) => {
      const t = now + i * 0.07;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 2.0, t + 1.05);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.18);
      osc.connect(g).connect(bus);
      osc.start(t);
      osc.stop(t + 1.2);
      return osc;
    });
    slot.attach(...nodes);
  }

  playDefeatAlarm() {
    const slot = this._reserveVoice(1.1, 3, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const nodes = [];
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.32;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420, t);
      osc.frequency.linearRampToValueAtTime(290, t + 0.24);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g).connect(bus);
      osc.start(t);
      osc.stop(t + 0.29);
      nodes.push(osc);
    }
    slot.attach(...nodes);
  }

  /**
   * Crisp mechanical optic zoom click & precision micro-servo for ADS / Sniper scope.
   * Suit-internal (bypasses EVA vacuum muffle).
   * @param {boolean} [entering=true]
   */
  playScopeToggle(entering = true) {
    const slot = this._reserveVoice(0.16, 1, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const enter = Boolean(entering);

    // Tactile aperture detent click
    const click = ctx.createOscillator();
    const cg = ctx.createGain();
    click.type = 'square';
    click.frequency.setValueAtTime(enter ? 1680 : 1220, now);
    click.frequency.exponentialRampToValueAtTime(enter ? 680 : 490, now + 0.022);
    cg.gain.setValueAtTime(enter ? 0.07 : 0.055, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.026);
    click.connect(cg).connect(bus);
    click.start(now);
    click.stop(now + 0.03);

    // Smooth optic lens servo whirr
    const servo = ctx.createOscillator();
    const sg = ctx.createGain();
    servo.type = 'triangle';
    servo.frequency.setValueAtTime(enter ? 340 : 880, now + 0.012);
    servo.frequency.exponentialRampToValueAtTime(enter ? 980 : 310, now + 0.095);
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.linearRampToValueAtTime(enter ? 0.085 : 0.068, now + 0.022);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.115);
    servo.connect(sg).connect(bus);
    servo.start(now + 0.012);
    servo.stop(now + 0.12);

    // Subtle crisp mechanical lens slide air
    const slide = this._makeNoise(this._whiteNoiseBuffer, 'bandpass', enter ? 3600 : 2400, 3.0);
    slide.filter.frequency.exponentialRampToValueAtTime(enter ? 5200 : 1600, now + 0.075);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.045, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    slide.out.connect(ng).connect(bus);
    slide.src.start(now);
    slide.src.stop(now + 0.082);

    slot.attach(click, servo, slide.src);
  }

  /**
   * Satisfying high-tech harmonic confirmation chime on eliminations.
   * Heavy / Core eliminations layer a warm sub thump + ascending triad shimmer.
   * @param {boolean} [isHeavyOrCore=false]
   */
  playKillConfirm(isHeavyOrCore = false) {
    const heavy = Boolean(isHeavyOrCore);
    const slot = this._reserveVoice(heavy ? 0.62 : 0.3, heavy ? 3 : 2, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;
    const nodes = [];

    if (!heavy) {
      // Clean crisp harmonic fifth chime (A5 -> E6)
      const freqs = [880.0, 1318.51];
      for (let i = 0; i < freqs.length; i++) {
        const t = now + i * 0.042;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = i === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freqs[i], t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(i === 0 ? 0.13 : 0.11, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.21);
        osc.connect(g).connect(bus);
        osc.start(t);
        osc.stop(t + 0.23);
        nodes.push(osc);
      }
      slot.attach(...nodes);
      return;
    }

    // Heavy / Core kill: warm sub impact + shimmering ascending chord
    const sub = ctx.createOscillator();
    const subG = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(145, now);
    sub.frequency.exponentialRampToValueAtTime(48, now + 0.24);
    subG.gain.setValueAtTime(0.26, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    sub.connect(subG).connect(bus);
    sub.start(now);
    sub.stop(now + 0.3);
    nodes.push(sub);

    const chord = [587.33, 880.0, 1318.51, 1760.0]; // D5 - A5 - E6 - A6 crisp glassy fifths
    for (let i = 0; i < chord.length; i++) {
      const t = now + i * 0.045;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(chord[i], t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.115 - i * 0.014, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(g).connect(bus);
      osc.start(t);
      osc.stop(t + 0.45);
      nodes.push(osc);
    }
    slot.attach(...nodes);
  }

  /**
   * Subtle, clean squad tactical radio squelch beep (helmet-comm internal).
   * Throttled briefly to prevent overlapping comm chatter.
   */
  playCalloutBeep() {
    const ms = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (ms - this._lastCalloutMs < 120) return;
    this._lastCalloutMs = ms;

    const slot = this._reserveVoice(0.18, 1, true);
    if (!slot) return;
    const { ctx, now, bus } = slot;

    // Two-step clean tactical chirp
    const chirp = ctx.createOscillator();
    const cg = ctx.createGain();
    chirp.type = 'sine';
    chirp.frequency.setValueAtTime(1320, now);
    chirp.frequency.setValueAtTime(1760, now + 0.032);
    cg.gain.setValueAtTime(0.0001, now);
    cg.gain.linearRampToValueAtTime(0.072, now + 0.005);
    cg.gain.setValueAtTime(0.068, now + 0.056);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.078);
    chirp.connect(cg).connect(bus);
    chirp.start(now);
    chirp.stop(now + 0.085);

    // Feather-light bandpass radio squelch tail
    const squelch = this._makeNoise(this._whiteNoiseBuffer, 'bandpass', 2700, 3.6);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.setValueAtTime(0.038, now + 0.06);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    squelch.out.connect(ng).connect(bus);
    squelch.src.start(now + 0.055);
    squelch.src.stop(now + 0.14);

    slot.attach(chirp, squelch.src);
  }

  // ---------------------------------------------------------------------------
  // Internal Audio Graph & Strict Voice Limiter
  // ---------------------------------------------------------------------------

  _buildGraph() {
    const ctx = this._ctx;

    this._masterGain = ctx.createGain();
    this._masterGain.gain.value = this._muted ? 0 : this._volume;

    this._compressor = ctx.createDynamicsCompressor();
    this._compressor.threshold.value = -14;
    this._compressor.knee.value = 18;
    this._compressor.ratio.value = 6;
    this._compressor.attack.value = 0.004;
    this._compressor.release.value = 0.14;

    this._evaFilter = ctx.createBiquadFilter();
    this._evaFilter.type = 'lowpass';
    this._evaFilter.frequency.value = this._evaMuffled ? EVA_CUTOFF_HZ : HANGAR_CUTOFF_HZ;
    this._evaFilter.Q.value = this._evaMuffled ? EVA_Q : HANGAR_Q;

    this._worldBus = ctx.createGain();
    this._worldBus.gain.value = 1.0;

    this._dryBus = ctx.createGain();
    this._dryBus.gain.value = 1.0;

    this._worldBus.connect(this._evaFilter);
    this._evaFilter.connect(this._compressor);
    this._dryBus.connect(this._compressor);
    this._compressor.connect(this._masterGain);
    this._masterGain.connect(ctx.destination);
  }

  _buildNoiseBuffers() {
    const ctx = this._ctx;
    const sr = ctx.sampleRate;

    // 1.0s reusable white noise buffer
    const wLen = sr;
    this._whiteNoiseBuffer = ctx.createBuffer(1, wLen, sr);
    const wData = this._whiteNoiseBuffer.getChannelData(0);
    for (let i = 0; i < wLen; i++) {
      wData[i] = Math.random() * 2 - 1;
    }

    // 1.5s reusable pink-ish noise buffer (Paul Kellet fast approximation)
    const pLen = Math.floor(sr * 1.5);
    this._pinkNoiseBuffer = ctx.createBuffer(1, pLen, sr);
    const pData = this._pinkNoiseBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < pLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      pData[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.6));
    }
  }

  _buildJetpackBed() {
    const ctx = this._ctx;

    this._jetpackSource = ctx.createBufferSource();
    this._jetpackSource.buffer = this._pinkNoiseBuffer;
    this._jetpackSource.loop = true;

    this._jetpackFilter = ctx.createBiquadFilter();
    this._jetpackFilter.type = 'lowpass';
    this._jetpackFilter.frequency.value = 320;
    this._jetpackFilter.Q.value = 1.1;

    this._jetpackGain = ctx.createGain();
    this._jetpackGain.gain.value = 0.0;

    this._jetpackTone = ctx.createOscillator();
    this._jetpackTone.type = 'triangle';
    this._jetpackTone.frequency.value = 90;

    this._jetpackToneGain = ctx.createGain();
    this._jetpackToneGain.gain.value = 0.0;

    // Suit-attached thruster feeds dryBus so it stays tactile in zero-G vacuum!
    this._jetpackSource.connect(this._jetpackFilter).connect(this._jetpackGain).connect(this._dryBus);
    this._jetpackTone.connect(this._jetpackToneGain).connect(this._dryBus);
    this._jetpackSource.start();
    this._jetpackTone.start();
  }

  _buildMothershipAmbienceBed() {
    const ctx = this._ctx;

    this._ambienceFilter = ctx.createBiquadFilter();
    this._ambienceFilter.type = 'lowpass';
    this._ambienceFilter.frequency.value = 145;
    this._ambienceFilter.Q.value = 1.4;

    this._ambienceGain = ctx.createGain();
    this._ambienceGain.gain.value = 0.0;

    // Warm deep reactor chord: 46 Hz sub + 46.55 Hz slow organic beat + 69 Hz fifth
    this._ambienceSubOsc = ctx.createOscillator();
    this._ambienceSubOsc.type = 'sine';
    this._ambienceSubOsc.frequency.value = 46;

    this._ambienceBeatOsc = ctx.createOscillator();
    this._ambienceBeatOsc.type = 'sine';
    this._ambienceBeatOsc.frequency.value = 46.55;

    this._ambienceFifthOsc = ctx.createOscillator();
    this._ambienceFifthOsc.type = 'triangle';
    this._ambienceFifthOsc.frequency.value = 69.0;

    const fifthTrim = ctx.createGain();
    fifthTrim.gain.value = 0.35;

    // Subtle pressurized hangar ventilation bed
    this._ambienceVentSrc = ctx.createBufferSource();
    this._ambienceVentSrc.buffer = this._pinkNoiseBuffer;
    this._ambienceVentSrc.loop = true;

    const ventFilter = ctx.createBiquadFilter();
    ventFilter.type = 'bandpass';
    ventFilter.frequency.value = 185;
    ventFilter.Q.value = 0.85;

    this._ambienceVentGain = ctx.createGain();
    this._ambienceVentGain.gain.value = 0.0;

    this._ambienceSubOsc.connect(this._ambienceFilter);
    this._ambienceBeatOsc.connect(this._ambienceFilter);
    this._ambienceFifthOsc.connect(fifthTrim).connect(this._ambienceFilter);
    // Feed worldBus so EVA helmet filter automatically sweeps over transition tails!
    this._ambienceFilter.connect(this._ambienceGain).connect(this._worldBus);
    this._ambienceVentSrc.connect(ventFilter).connect(this._ambienceVentGain).connect(this._worldBus);

    this._ambienceSubOsc.start();
    this._ambienceBeatOsc.start();
    this._ambienceFifthOsc.start();
    this._ambienceVentSrc.start();
  }

  _buildShipEngineBed() {
    const ctx = this._ctx;

    this._engineTurbineOsc = ctx.createOscillator();
    this._engineTurbineOsc.type = 'sawtooth';
    this._engineTurbineOsc.frequency.value = 62;

    this._engineTurbineFilter = ctx.createBiquadFilter();
    this._engineTurbineFilter.type = 'lowpass';
    this._engineTurbineFilter.frequency.value = 210;
    this._engineTurbineFilter.Q.value = 1.6;

    this._engineTurbineGain = ctx.createGain();
    this._engineTurbineGain.gain.value = 0.0;

    this._engineSubOsc = ctx.createOscillator();
    this._engineSubOsc.type = 'sine';
    this._engineSubOsc.frequency.value = 38;

    this._engineSubGain = ctx.createGain();
    this._engineSubGain.gain.value = 0.0;

    this._engineNoiseSrc = ctx.createBufferSource();
    this._engineNoiseSrc.buffer = this._pinkNoiseBuffer;
    this._engineNoiseSrc.loop = true;

    this._engineNoiseFilter = ctx.createBiquadFilter();
    this._engineNoiseFilter.type = 'bandpass';
    this._engineNoiseFilter.frequency.value = 320;
    this._engineNoiseFilter.Q.value = 0.9;

    this._engineNoiseGain = ctx.createGain();
    this._engineNoiseGain.gain.value = 0.0;

    // Routed through dryBus so Viper-Mk4 cockpit hull rumble feels tactile in space
    this._engineTurbineOsc.connect(this._engineTurbineFilter).connect(this._engineTurbineGain).connect(this._dryBus);
    this._engineSubOsc.connect(this._engineSubGain).connect(this._dryBus);
    this._engineNoiseSrc.connect(this._engineNoiseFilter).connect(this._engineNoiseGain).connect(this._dryBus);

    this._engineTurbineOsc.start();
    this._engineSubOsc.start();
    this._engineNoiseSrc.start();
  }

  _applyAmbienceState() {
    if (!this._ctx || !this._ambienceGain || !this._ambienceVentGain) return;
    const now = this._ctx.currentTime;
    // Automatically silence seamlessly when out in vacuum EVA!
    const shouldPlay = this._ambienceRequestedActive && !this._evaMuffled && this._ambienceIntensity > 0.01;
    this._ambienceActive = shouldPlay;

    if (!shouldPlay) {
      this._ambienceGain.gain.setTargetAtTime(0.0, now, 0.28);
      this._ambienceVentGain.gain.setTargetAtTime(0.0, now, 0.24);
      return;
    }

    const lvl = this._ambienceIntensity;
    this._ambienceGain.gain.setTargetAtTime(0.055 * lvl, now, 0.35);
    this._ambienceVentGain.gain.setTargetAtTime(0.022 * lvl, now, 0.35);
    if (this._ambienceFilter) {
      this._ambienceFilter.frequency.setTargetAtTime(115 + lvl * 55, now, 0.3);
    }
  }

  _applyShipEngineState() {
    if (!this._ctx || !this._engineTurbineGain || !this._engineSubGain || !this._engineNoiseGain) return;
    const now = this._ctx.currentTime;
    const speed = this._engineSpeed;
    const boost = this._engineBoost;
    const active = speed > 0.01 || boost > 0.01;
    this._engineActive = active;

    if (!active) {
      this._engineTurbineGain.gain.setTargetAtTime(0.0, now, 0.08);
      this._engineSubGain.gain.setTargetAtTime(0.0, now, 0.08);
      this._engineNoiseGain.gain.setTargetAtTime(0.0, now, 0.08);
      return;
    }

    const turbineFreq = 58 + speed * 64 + boost * 52;
    const turbineCutoff = 180 + speed * 520 + boost * 920;
    const subFreq = 36 + speed * 22 + boost * 18;
    const noiseFreq = 260 + speed * 640 + boost * 1200;

    this._engineTurbineOsc.frequency.setTargetAtTime(turbineFreq, now, 0.06);
    this._engineTurbineFilter.frequency.setTargetAtTime(turbineCutoff, now, 0.06);
    this._engineSubOsc.frequency.setTargetAtTime(subFreq, now, 0.06);
    this._engineNoiseFilter.frequency.setTargetAtTime(noiseFreq, now, 0.055);

    this._engineTurbineGain.gain.setTargetAtTime(0.022 + speed * 0.052 + boost * 0.055, now, 0.06);
    this._engineSubGain.gain.setTargetAtTime(0.025 + speed * 0.055 + boost * 0.05, now, 0.06);
    this._engineNoiseGain.gain.setTargetAtTime(0.015 + speed * 0.05 + boost * 0.14, now, 0.05);
  }

  _applyMasterGain() {
    if (!this._ctx || !this._masterGain) return;
    const now = this._ctx.currentTime;
    const target = this._muted ? 0 : this._volume;
    this._masterGain.gain.setTargetAtTime(target, now, 0.025);
  }

  _makeNoise(buffer, filterType, freq, q) {
    const ctx = this._ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;
    src.connect(filter);
    return { src, filter, out: filter };
  }

  _pruneExpiredVoices() {
    if (!this._ctx) {
      this._activeVoices.clear();
      return;
    }
    const now = this._ctx.currentTime;
    for (const v of this._activeVoices) {
      if (now >= v.endTime) {
        this._activeVoices.delete(v);
      }
    }
  }

  /**
   * Reserves 1 logical voice slot under the strict <= 16 concurrent voice ceiling.
   * Priority 3 (explosions/railgun/shield break/horn) can steal the lowest-priority voice.
   * @param {number} durationSec
   * @param {number} priority - 1 (low), 2 (normal), 3 (high)
   * @param {boolean} [useDryBus=false] - Bypass EVA low-pass filter for suit/UI SFX
   */
  _reserveVoice(durationSec, priority = 2, useDryBus = false) {
    if (this._disposed || this._muted || !this._ctx || this._ctx.state !== 'running') {
      return null;
    }

    this._pruneExpiredVoices();
    const limit = Math.max(1, this._maxVoices - this._getContinuousVoiceCount());

    if (this._activeVoices.size >= limit) {
      // Find lowest-priority voice to steal if incoming voice has higher priority
      let victim = null;
      for (const v of this._activeVoices) {
        if (v.priority < priority && (!victim || v.priority < victim.priority || v.endTime < victim.endTime)) {
          victim = v;
        }
      }
      if (!victim) return null; // Drop gracefully to honor spec-budget ceiling
      try { victim.stopFn(); } catch {}
      this._activeVoices.delete(victim);
    }

    const now = this._ctx.currentTime;
    const record = {
      endTime: now + Math.max(0.05, durationSec),
      priority,
      nodes: [],
      stopFn() {
        for (const n of record.nodes) {
          try { if (typeof n.stop === 'function') n.stop(); } catch {}
          try { if (typeof n.disconnect === 'function') n.disconnect(); } catch {}
        }
        record.nodes.length = 0;
      },
    };

    this._activeVoices.add(record);
    const activeSet = this._activeVoices;

    return {
      ctx: this._ctx,
      now,
      bus: useDryBus ? this._dryBus : this._worldBus,
      attach(...nodes) {
        record.nodes.push(...nodes);
        let remaining = nodes.length;
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          if (!n) {
            remaining--;
            continue;
          }
          n.onended = () => {
            if (--remaining <= 0) {
              activeSet.delete(record);
            }
          };
        }
        if (remaining <= 0) {
          activeSet.delete(record);
        }
      },
    };
  }
}

export default AudioSynth;
