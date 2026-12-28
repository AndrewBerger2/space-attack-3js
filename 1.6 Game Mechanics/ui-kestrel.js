/**
 * Space Attack 3JS — Minimal HUD, GTA Radial Weapon Wheel, Through-Wall Ping Markers & KESTREL-9 Slate
 * Module: 1.6 Game Mechanics / ui-kestrel.js
 *
 * Pass 2B Upgrades:
 *  - GTA V-style 9-slice circular Radial Weapon Wheel around center crosshair
 *    (`B` / `Alt` / `MMB` hold = 0.28x slow-motion focus; mouse scroll = ~1.1s auto-peek!)
 *  - Through-wall `P` Explosive Ping Markers (amber/red pulsing diamonds `M4-01 · 42m`,
 *    visible through walls & dreadnought hulls, edge-clamped directional arrow off-screen!)
 *  - Crisp ADS vignette & tighter crosshair ticks when holding RMB
 *  - Updated controls everywhere (`F` Grapple, `G` Limpet, `P` Ping, `RMB` ADS, `B/Alt/MMB/Scroll` Wheel, `C/Ctrl` Slide)
 *  - KESTREL-9 `SQUAD` tab live action status (`b.status` + HP bar!)
 *  - KESTREL-9 `SETTINGS` tab Speed Motion Blur ON/OFF toggle!
 */

import {
  GADGETS,
  LIMPET,
  SHIP_POWER,
  SLATE_BRAND,
  SLATE_TABS,
  WEAPONS,
} from '../1.1 Universal Contracts/constants.js';
import { LOADOUT_PRESETS, applyLoadoutPreset } from '../1.7 Features & Loadouts/gadgets-extended.js';

const WHEEL_SIZE = 480;
const WHEEL_CX = 240;
const WHEEL_CY = 240;
const WHEEL_INNER_R = 104;
const WHEEL_OUTER_R = 206;
const WHEEL_ACCENT_R = 212;
const WHEEL_GAP_RAD = 0.022;
const WHEEL_SLICE_COUNT = WEAPONS.length;
const WHEEL_STEP_RAD = (Math.PI * 2) / WHEEL_SLICE_COUNT;
const WHEEL_CURSOR_MAX = 148;
const WHEEL_DEADZONE = 16;

const WEAPON_ROLES = Object.freeze({
  sentinel_9: 'Tactical Sidearm',
  arc_v_carbine: 'All-Range Assault',
  breach_8_shotgun: 'Close-Range Breacher',
  helix_smg: 'Zero-G Grapple Shredder',
  nova_dmr: 'Precision Marksman',
  lancer_railgun: 'Anti-Shield Rail Slug',
  vortex_lmg: 'Sustained Suppression',
  flare_burst: 'Rapid 3-Round Burst',
  ion_cutter: 'Shield-Shredder Plasma',
});

function _polar(cx, cy, r, angleRad) {
  return [cx + Math.cos(angleRad) * r, cy + Math.sin(angleRad) * r];
}

function _annulusPath(cx, cy, rIn, rOut, a0, a1) {
  const [x0, y0] = _polar(cx, cy, rOut, a0);
  const [x1, y1] = _polar(cx, cy, rOut, a1);
  const [x2, y2] = _polar(cx, cy, rIn, a1);
  const [x3, y3] = _polar(cx, cy, rIn, a0);
  const largeArc = a1 - a0 > Math.PI ? 1 : 0;
  return [
    `M ${x0.toFixed(2)} ${y0.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 ${largeArc} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `L ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 ${largeArc} 0 ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function _arcPath(cx, cy, r, a0, a1) {
  const [x0, y0] = _polar(cx, cy, r, a0);
  const [x1, y1] = _polar(cx, cy, r, a1);
  const largeArc = a1 - a0 > Math.PI ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function _sliceCenterAngle(idx) {
  return -Math.PI * 0.5 + idx * WHEEL_STEP_RAD;
}

export class UiKestrel {
  constructor(callbacks = {}) {
    this.cb = callbacks;

    this.hudRoot = document.getElementById('hud-root');
    this.slateRoot = document.getElementById('slate-root');
    this.pingRoot = document.getElementById('ping-markers-root');
    this.wheelRoot = document.getElementById('weapon-wheel-root');
    this.speedlinesEl = document.getElementById('speedlines-overlay');
    this.adsVigEl = document.getElementById('ads-vignette');
    this.adsOpticEl = document.getElementById('ads-optic-frame');
    this.sniperScopeEl = document.getElementById('sniper-scope-overlay');
    this.dmgNumRoot = document.getElementById('damage-numbers-root');
    this.damageVigEl = document.getElementById('damage-vignette');
    this.hyperFlashEl = document.getElementById('hyperspace-flash');
    this.titleScreen = document.getElementById('title-screen');
    this.pauseScreen = document.getElementById('pause-screen');
    this.victoryScreen = document.getElementById('victory-screen');
    this.defeatScreen = document.getElementById('defeat-screen');
    this.relockBanner = document.getElementById('relock-banner');

    this.slateOpen = false;
    this.activeTab = 'DEMO_LINK';

    // GTA-style 9-slice Radial Weapon Wheel state
    this.wheelOpen = false;
    this.wheelMode = 'hold'; // 'hold' | 'peek'
    this.wheelPeekTimer = 0;
    this.wheelHoveredIndex = 1;
    this.wheelEquippedIndex = 1;
    this._wheelCursorX = 0;
    this._wheelCursorY = 0;
    this._wheelBuilt = false;
    this._wheelSliceEls = [];
    this._wheelEl = {};

    // Keyed DOM cache for through-wall ping markers
    this._pingNodes = new Map();

    this._hitTimer = 0;
    this._hitClass = '';
    this._toasts = [];
    this._killFeed = [];
    this._dmgPool = [];
    this._dmgCursor = 0;
    this._lastCrosshairWeaponId = '';
    this._lastSlateRender = 0;
    this._slateMountedTab = null;
    this._slateLimpetSig = '';
    this._lastSnap = null;
    this._hudBuilt = false;
    this._el = {};

    this._buildHud();
    this._buildWeaponWheel();
    this._buildScopeAndOpticOverlays();
    this._buildDamageNumberPool();
  }

  _buildHud() {
    if (!this.hudRoot) return;
    this.hudRoot.innerHTML = `
      <div class="hud-top">
        <div class="hud-pill cyan">
          <div class="hud-pill-row"><span>VANGUARD CORE</span><strong id="hud-core-val">1200</strong></div>
          <div class="bar-track"><div id="hud-core-bar" class="bar-fill cyan" style="width:100%"></div></div>
        </div>
        <div class="hud-pill amber">
          <div class="hud-pill-row"><span>HYPERDRIVE</span><strong id="hud-hd-val">0%</strong></div>
          <div class="bar-track"><div id="hud-hd-bar" class="bar-fill amber" style="width:0%"></div></div>
        </div>
        <div class="hud-pill magenta" id="hud-enemy-pill">
          <div class="hud-pill-row"><span id="hud-enemy-lbl">WAVE 1 IN</span><strong id="hud-enemy-val">5s</strong></div>
          <div class="bar-track"><div id="hud-enemy-bar" class="bar-fill magenta" style="width:0%"></div></div>
        </div>
      </div>

      <div id="hud-announce" class="hud-announce hidden"></div>

      <div class="hud-topleft">
        <div class="hud-mode-badge">
          <span id="hud-mode-dot" class="hud-mode-dot"></span>
          <span id="hud-mode-text">HANGAR · 3P RIGHT</span>
        </div>
        <div id="hud-perf" class="hud-perf">60 FPS · BALANCED</div>
      </div>

      <div class="hud-topright">
        <div class="hud-score">SCORE <span id="hud-score">0</span> · KILLS <span id="hud-kills">0</span></div>
        <div id="hud-limpet-badges" class="hud-limpet-badges"></div>
        <div id="hud-kill-feed" class="kill-feed"></div>
      </div>

      <div id="hud-crosshair" class="crosshair">
        <svg id="ch-svg" class="ch-svg" viewBox="-32 -32 64 64" aria-hidden="true"></svg>
      </div>
      <div id="hud-hitmarker" class="hitmarker"></div>

      <div id="hud-ship-throttle" class="ship-throttle-hud hidden" aria-hidden="true">
        <div class="thr-head">
          <span class="thr-title">THRUST / THROTTLE</span>
          <span class="thr-right">
            <strong id="hud-thr-pct">0%</strong>
            <span id="hud-thr-stage" class="thr-stage">MIN</span>
          </span>
        </div>
        <div class="thr-track">
          <div id="hud-thr-bar" class="thr-fill" style="width:0%"></div>
          <span class="thr-tick thr-tick-cruise" title="CRUISE"></span>
          <span class="thr-tick thr-tick-boost" title="BOOST"></span>
        </div>
        <div class="thr-scale">
          <span id="thr-lbl-min" class="thr-lbl">MIN</span>
          <span id="thr-lbl-cruise" class="thr-lbl">CRUISE</span>
          <span id="thr-lbl-boost" class="thr-lbl">BOOST</span>
        </div>
      </div>

      <div id="hud-prompt" class="hud-prompt hidden"></div>
      <div id="hud-toasts" class="hud-toasts"></div>

      <div class="hud-bottomleft">
        <div class="vital-block">
          <div class="vital-row"><span>SHIELD</span><span id="hud-shd-val">80/80</span></div>
          <div class="bar-track"><div id="hud-shd-bar" class="bar-fill sky" style="width:100%"></div></div>
        </div>
        <div class="vital-block">
          <div class="vital-row"><span id="hud-hp-lbl">HULL / SUIT</span><span id="hud-hp-val">120/120</span></div>
          <div class="bar-track"><div id="hud-hp-bar" class="bar-fill emerald" style="width:100%"></div></div>
        </div>
        <div class="vital-block">
          <div class="vital-row"><span id="hud-jp-lbl">JETPACK</span><span id="hud-jp-val">100%</span></div>
          <div class="bar-track"><div id="hud-jp-bar" class="bar-fill amber" style="width:100%"></div></div>
        </div>
      </div>

      <div class="hud-bottomcenter">
        <div id="chip-grapple" class="chip">[F] HOLD GRAPPLE</div>
        <div id="chip-ads" class="chip">[RMB] SCOPE/ADS</div>
        <div id="chip-wheel" class="chip">[B/ALT] WHEEL</div>
        <div id="chip-ping" class="chip">[P] PING</div>
        <div id="chip-cam" class="chip">[V] 3P VIEW</div>
        <div id="chip-slate" class="chip">[TAB] KESTREL-9</div>
        <div id="chip-eva" class="chip">[Z] ASSIST</div>
        <div id="chip-mag" class="chip">MAG</div>
      </div>

      <div class="hud-bottomright">
        <div class="weapon-name-row">
          <span id="hud-wpn-name" class="weapon-name">Assault Rifle</span>
          <span id="hud-wpn-slot" class="weapon-slot">[2]</span>
        </div>
        <div class="ammo-row">
          <div id="hud-ammo" class="ammo-big">30 <small>/ 30</small></div>
          <div id="hud-reload-lbl" style="font-size:0.66rem;color:#fbbf24;"></div>
        </div>
        <div class="equipment-strip">
          <div class="eq-card">
            <span style="color:#94a3b8">[G] LIMPET · [P] PING</span>
            <strong id="hud-limpet-inv">4 / 4</strong>
          </div>
          <div class="eq-card">
            <span style="color:#94a3b8">[Q] <span id="hud-gad-short">AEGIS</span></span>
            <strong id="hud-gad-cd" style="color:#34d399">READY</strong>
          </div>
        </div>
      </div>
    `;

    const q = (id) => document.getElementById(id);
    this._el = {
      coreVal: q('hud-core-val'), coreBar: q('hud-core-bar'),
      hdVal: q('hud-hd-val'), hdBar: q('hud-hd-bar'),
      enemyLbl: q('hud-enemy-lbl'), enemyVal: q('hud-enemy-val'), enemyBar: q('hud-enemy-bar'),
      announce: q('hud-announce'),
      modeDot: q('hud-mode-dot'), modeText: q('hud-mode-text'),
      perf: q('hud-perf'),
      score: q('hud-score'), kills: q('hud-kills'),
      limpetBadges: q('hud-limpet-badges'),
      killFeed: q('hud-kill-feed'),
      crosshair: q('hud-crosshair'),
      chSvg: q('ch-svg'),
      hitmarker: q('hud-hitmarker'),
      shipThrottle: q('hud-ship-throttle'),
      thrPct: q('hud-thr-pct'), thrStage: q('hud-thr-stage'), thrBar: q('hud-thr-bar'),
      thrLblMin: q('thr-lbl-min'), thrLblCruise: q('thr-lbl-cruise'), thrLblBoost: q('thr-lbl-boost'),
      prompt: q('hud-prompt'), toasts: q('hud-toasts'),
      shdVal: q('hud-shd-val'), shdBar: q('hud-shd-bar'),
      hpLbl: q('hud-hp-lbl'), hpVal: q('hud-hp-val'), hpBar: q('hud-hp-bar'),
      jpLbl: q('hud-jp-lbl'), jpVal: q('hud-jp-val'), jpBar: q('hud-jp-bar'),
      chipGrapple: q('chip-grapple'), chipAds: q('chip-ads'), chipWheel: q('chip-wheel'),
      chipPing: q('chip-ping'), chipCam: q('chip-cam'), chipEva: q('chip-eva'), chipMag: q('chip-mag'),
      wpnName: q('hud-wpn-name'), wpnSlot: q('hud-wpn-slot'),
      ammo: q('hud-ammo'), reloadLbl: q('hud-reload-lbl'),
      limpetInv: q('hud-limpet-inv'),
      gadShort: q('hud-gad-short'), gadCd: q('hud-gad-cd'),
    };
    this._buildCrosshairForWeapon('arc_v_carbine');
    this._hudBuilt = true;
  }

  _buildScopeAndOpticOverlays() {
    if (this.adsOpticEl) {
      this.adsOpticEl.innerHTML = `<div id="ads-optic-tag" class="ads-optic-tag">HOLO 1.5×</div>`;
      this._adsOpticTagEl = document.getElementById('ads-optic-tag');
    }

    if (this.sniperScopeEl) {
      // Fine SVG mil-dot reticle & optical bezel aperture
      const ticks = [];
      for (let m = -5; m <= 5; m++) {
        if (m === 0) continue;
        const p = m * 24;
        const major = Math.abs(m) % 2 === 0;
        const half = major ? 6.5 : 3.8;
        ticks.push(`<line class="scope-tick" x1="${p}" y1="${-half}" x2="${p}" y2="${half}" />`);
        ticks.push(`<line class="scope-tick" x1="${-half}" y1="${p}" x2="${half}" y2="${p}" />`);
        if (major) {
          ticks.push(`<circle class="scope-dot" cx="${p}" cy="0" r="1.4" opacity="0.7" />`);
          ticks.push(`<circle class="scope-dot" cx="0" cy="${p}" r="1.4" opacity="0.7" />`);
        }
      }
      // Subtle bullet drop stadia ladders below center
      const stadia = [42, 74, 108, 146].map((y, idx) => {
        const w = 14 + idx * 9;
        return `<line class="scope-hair-thin" x1="${-w}" y1="${y}" x2="${w}" y2="${y}" />`;
      }).join('');

      this.sniperScopeEl.innerHTML = `
        <svg id="scope-svg" class="scope-svg" viewBox="-260 -260 520 520" aria-hidden="true">
          <circle class="scope-ring-outer" cx="0" cy="0" r="246" />
          <circle class="scope-ring-rim" cx="0" cy="0" r="236" />
          <circle class="scope-hair-thin" cx="0" cy="0" r="172" stroke-dasharray="6 10" />
          <line class="scope-hair" x1="-234" y1="0" x2="-10" y2="0" />
          <line class="scope-hair" x1="10" y1="0" x2="234" y2="0" />
          <line class="scope-hair" x1="0" y1="-234" x2="0" y2="-10" />
          <line class="scope-hair" x1="0" y1="10" x2="0" y2="234" />
          <path class="scope-hair" d="M -8 -2 L -2 -2 M 2 -2 L 8 -2" />
          <polygon class="scope-hair-thin" points="0,-16 14,0 0,16 -14,0" />
          ${ticks.join('')}
          ${stadia}
          <circle class="scope-dot" cx="0" cy="0" r="2.2" />
        </svg>
        <div class="scope-hud">
          <div id="scope-top" class="scope-readout-top">SNIPER RIFLE · OPTIC 4.5×</div>
          <div class="scope-readout-side left">WIND 0.0<br/>ZERO-G</div>
          <div class="scope-readout-side right">ELEV +0.0<br/>MIL-DOT</div>
          <div class="scope-readout-bot">
            <span id="scope-range">RNG ---.- m</span>
            <span id="scope-target" class="scope-readout-target">SCAN</span>
          </div>
        </div>
      `;
      this._scopeSvgEl = document.getElementById('scope-svg');
      this._scopeTopEl = document.getElementById('scope-top');
      this._scopeRangeEl = document.getElementById('scope-range');
      this._scopeTargetEl = document.getElementById('scope-target');
    }
  }

  _buildDamageNumberPool() {
    if (!this.dmgNumRoot) return;
    this._dmgPool = [];
    for (let i = 0; i < 16; i++) {
      const el = document.createElement('span');
      el.className = 'dmg-num hidden';
      this.dmgNumRoot.appendChild(el);
      this._dmgPool.push({
        el,
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        age: 0,
        life: 0.68,
      });
    }
  }

  spawnDamageNumber(screenX, screenY, amount, opts = {}) {
    if (!this.dmgNumRoot || this._dmgPool.length === 0 || !Number.isFinite(amount) || amount <= 0) return;
    const item = this._dmgPool[this._dmgCursor % this._dmgPool.length];
    this._dmgCursor++;
    item.active = true;
    item.x = screenX + (Math.random() - 0.5) * 18;
    item.y = screenY - 10 + (Math.random() - 0.5) * 10;
    item.vx = (Math.random() - 0.5) * 28;
    item.vy = opts.isKill ? -76 : -54;
    item.age = 0;
    item.life = opts.isKill ? 0.85 : 0.64;

    const cls = opts.isKill ? 'kill' : (opts.isCrit ? 'crit' : (opts.isShield ? 'shield' : ''));
    item.el.className = `dmg-num ${cls}`;
    item.el.textContent = `${Math.max(1, Math.round(amount))}${opts.isCrit && !opts.isKill ? '!' : ''}`;
    item.el.style.transform = `translate(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px) translate(-50%, -50%)`;
    item.el.style.opacity = '1';
    this.dmgNumRoot.classList.remove('hidden');
  }

  pushKillFeed(killer, victim, color = '#22d3ee') {
    this._killFeed.unshift({ killer, victim, color, ttl: 4.5 });
    if (this._killFeed.length > 5) this._killFeed.pop();
    this._renderKillFeed();
  }

  _renderKillFeed() {
    if (!this._el.killFeed) return;
    this._el.killFeed.innerHTML = this._killFeed
      .map((k) => {
        const op = k.ttl < 0.8 ? (k.ttl / 0.8).toFixed(2) : '1';
        return `<div class="kill-entry" style="--kf-color:${_esc(k.color)};opacity:${op}">
          <span class="kf-killer">${_esc(k.killer)}</span><span class="kf-sep">▸</span><span class="kf-victim">${_esc(k.victim)}</span>
        </div>`;
      })
      .join('');
  }

  /**
   * Builds distinct, weapon-specific dynamic SVG crosshairs:
   *  - nova_dmr: precision pinpoint dot + razor-thin amber cross
   *  - lancer_railgun: precision tri-rail diamond + razor hairlines (cyan)
   *  - breach_8_shotgun: wide rounded arc bracket
   *  - arc_v_carbine / helix_smg / flare_burst: tight tactical chevrons
   *  - vortex_lmg: heavy circular ring + thick stabilizers
   *  - ion_cutter: tri-rail diamond energy sight
   *  - sentinel_9: crisp compact tactical cross
   */
  _buildCrosshairForWeapon(weaponId, color = '#67e8f9') {
    if (!this._el.chSvg || this._lastCrosshairWeaponId === weaponId) return;
    this._lastCrosshairWeaponId = weaponId;
    if (this._el.crosshair) this._el.crosshair.style.setProperty('--ch-color', color);

    let html = '';
    if (weaponId === 'breach_8_shotgun') {
      html = `
        <path id="ch-p-l" class="ch-part" stroke-width="2.2" d="M -8 -10 A 13 13 0 0 0 -8 10" />
        <path id="ch-p-r" class="ch-part" stroke-width="2.2" d="M 8 -10 A 13 13 0 0 1 8 10" />
        <circle class="ch-center-dot" cx="0" cy="0" r="1.8" />
      `;
    } else if (weaponId === 'vortex_lmg') {
      html = `
        <circle id="ch-p-ring" class="ch-part" stroke-width="2.2" cx="0" cy="0" r="11" stroke-dasharray="14 6" />
        <line id="ch-p-l" class="ch-part" stroke-width="2.4" x1="-18" y1="0" x2="-12" y2="0" />
        <line id="ch-p-r" class="ch-part" stroke-width="2.4" x1="12" y1="0" x2="18" y2="0" />
        <line id="ch-p-b" class="ch-part" stroke-width="2.4" x1="0" y1="12" x2="0" y2="17" />
        <circle class="ch-center-dot" cx="0" cy="0" r="1.9" />
      `;
    } else if (weaponId === 'lancer_railgun' || weaponId === 'ion_cutter') {
      html = `
        <polygon id="ch-p-dia" class="ch-part" stroke-width="1.8" points="0,-11 11,0 0,11 -11,0" />
        <line id="ch-p-t" class="ch-part" stroke-width="1.5" x1="0" y1="-19" x2="0" y2="-13" />
        <line id="ch-p-l" class="ch-part" stroke-width="1.5" x1="-19" y1="0" x2="-13" y2="0" />
        <line id="ch-p-r" class="ch-part" stroke-width="1.5" x1="13" y1="0" x2="19" y2="0" />
        <circle class="ch-center-dot" cx="0" cy="0" r="1.6" />
      `;
    } else if (weaponId === 'nova_dmr') {
      html = `
        <line id="ch-p-t" class="ch-part" stroke-width="1.2" x1="0" y1="-14" x2="0" y2="-5" />
        <line id="ch-p-b" class="ch-part" stroke-width="1.2" x1="0" y1="5" x2="0" y2="14" />
        <line id="ch-p-l" class="ch-part" stroke-width="1.2" x1="-14" y1="0" x2="-5" y2="0" />
        <line id="ch-p-r" class="ch-part" stroke-width="1.2" x1="5" y1="0" x2="14" y2="0" />
        <circle class="ch-center-dot" cx="0" cy="0" r="1.4" />
      `;
    } else if (weaponId === 'arc_v_carbine' || weaponId === 'helix_smg' || weaponId === 'flare_burst') {
      html = `
        <polyline id="ch-p-t" class="ch-part" stroke-width="1.8" points="-4,-9 0,-13 4,-9" />
        <polyline id="ch-p-b" class="ch-part" stroke-width="1.8" points="-4,9 0,13 4,9" />
        <polyline id="ch-p-l" class="ch-part" stroke-width="1.8" points="-9,-4 -13,0 -9,4" />
        <polyline id="ch-p-r" class="ch-part" stroke-width="1.8" points="9,-4 13,0 9,4" />
        <circle class="ch-center-dot" cx="0" cy="0" r="1.6" />
      `;
    } else {
      // Crisp compact cross (sentinel_9 / default)
      html = `
        <line id="ch-p-t" class="ch-part" stroke-width="1.8" x1="0" y1="-10" x2="0" y2="-5" />
        <line id="ch-p-b" class="ch-part" stroke-width="1.8" x1="0" y1="5" x2="0" y2="10" />
        <line id="ch-p-l" class="ch-part" stroke-width="1.8" x1="-10" y1="0" x2="-5" y2="0" />
        <line id="ch-p-r" class="ch-part" stroke-width="1.8" x1="5" y1="0" x2="10" y2="0" />
        <circle class="ch-center-dot" cx="0" cy="0" r="1.6" />
      `;
    }

    this._el.chSvg.innerHTML = html;
    this._el.chParts = {
      t: this._el.chSvg.querySelector('#ch-p-t'),
      b: this._el.chSvg.querySelector('#ch-p-b'),
      l: this._el.chSvg.querySelector('#ch-p-l'),
      r: this._el.chSvg.querySelector('#ch-p-r'),
      ring: this._el.chSvg.querySelector('#ch-p-ring'),
      dia: this._el.chSvg.querySelector('#ch-p-dia'),
    };
  }

  // -------------------------------------------------------------------------
  // GTA-STYLE 9-SLICE RADIAL WEAPON WHEEL
  // -------------------------------------------------------------------------
  _buildWeaponWheel() {
    if (!this.wheelRoot) return;

    const slicesSvg = WEAPONS.map((w, idx) => {
      const midA = _sliceCenterAngle(idx);
      const a0 = midA - WHEEL_STEP_RAD * 0.5 + WHEEL_GAP_RAD;
      const a1 = midA + WHEEL_STEP_RAD * 0.5 - WHEEL_GAP_RAD;
      const d = _annulusPath(WHEEL_CX, WHEEL_CY, WHEEL_INNER_R, WHEEL_OUTER_R, a0, a1);
      const accentD = _arcPath(WHEEL_CX, WHEEL_CY, WHEEL_ACCENT_R, a0 + 0.015, a1 - 0.015);
      const [tx, ty] = _polar(WHEEL_CX, WHEEL_CY, (WHEEL_INNER_R + WHEEL_OUTER_R) * 0.5, midA);

      return `
        <g class="wheel-slice-group" data-idx="${idx}" style="--slice-color:${w.color}">
          <path class="wheel-slice-path" d="${d}" />
          <path class="wheel-slice-accent" d="${accentD}" />
          <text class="wheel-slice-slot" x="${tx.toFixed(1)}" y="${(ty - 16).toFixed(1)}">[${idx + 1}]</text>
          <text class="wheel-slice-code" x="${tx.toFixed(1)}" y="${(ty + 2).toFixed(1)}">${_esc(w.shortName)}</text>
          <text class="wheel-slice-ammo" id="wheel-ammo-${idx}" x="${tx.toFixed(1)}" y="${(ty + 17).toFixed(1)}">${w.magSize}/${w.magSize}</text>
        </g>
      `;
    }).join('');

    this.wheelRoot.innerHTML = `
      <div class="wheel-stage">
        <svg class="wheel-svg" viewBox="0 0 ${WHEEL_SIZE} ${WHEEL_SIZE}" aria-hidden="true">
          ${slicesSvg}
        </svg>
        <div id="wheel-hub" class="wheel-center-hub">
          <div id="wheel-hub-slot" class="wheel-hub-slot">SLOT 2 · PRIMARY</div>
          <div id="wheel-hub-name" class="wheel-hub-name">Assault Rifle</div>
          <div id="wheel-hub-role" class="wheel-hub-role">All-Range Assault</div>
          <div class="wheel-hub-stats">
            <span id="wheel-hub-dmg">DMG 19</span>
            <span id="wheel-hub-ammo" class="wheel-hub-ammo">30 / 30</span>
          </div>
          <div id="wheel-hub-mode" class="wheel-hub-mode">0.28× FOCUS</div>
        </div>
        <div id="wheel-cursor-dot" class="wheel-cursor-dot"></div>
        <div id="wheel-hint-bar" class="wheel-hint-bar">MOVE MOUSE TO SELECT · RELEASE TO EQUIP</div>
      </div>
    `;

    this._wheelSliceEls = Array.from(this.wheelRoot.querySelectorAll('.wheel-slice-group'));
    this._wheelEl = {
      hub: document.getElementById('wheel-hub'),
      hubSlot: document.getElementById('wheel-hub-slot'),
      hubName: document.getElementById('wheel-hub-name'),
      hubRole: document.getElementById('wheel-hub-role'),
      hubDmg: document.getElementById('wheel-hub-dmg'),
      hubAmmo: document.getElementById('wheel-hub-ammo'),
      hubMode: document.getElementById('wheel-hub-mode'),
      cursorDot: document.getElementById('wheel-cursor-dot'),
      hintBar: document.getElementById('wheel-hint-bar'),
      ammoTexts: WEAPONS.map((_, idx) => document.getElementById(`wheel-ammo-${idx}`)),
    };
    this._wheelBuilt = true;
  }

  openWeaponWheel(currentIndex = 0, mode = 'hold', ammoList = null) {
    if (!this._wheelBuilt || !this.wheelRoot) return;
    const idx = ((currentIndex % WHEEL_SLICE_COUNT) + WHEEL_SLICE_COUNT) % WHEEL_SLICE_COUNT;
    this.wheelOpen = true;
    this.wheelMode = mode === 'peek' ? 'peek' : 'hold';
    this.wheelEquippedIndex = idx;
    this.wheelHoveredIndex = idx;
    if (this.wheelMode === 'peek') {
      this.wheelPeekTimer = 1.1;
    } else {
      this.wheelPeekTimer = 0;
    }

    // Place virtual cursor cleanly on the currently equipped slice
    const a = _sliceCenterAngle(idx);
    this._wheelCursorX = Math.cos(a) * 64;
    this._wheelCursorY = Math.sin(a) * 64;

    this.wheelRoot.classList.remove('hidden');
    this.wheelRoot.classList.toggle('peek', this.wheelMode === 'peek');
    this._updateWeaponWheelVisuals(ammoList);
  }

  peekWeaponWheel(currentIndex = 0, durationSec = 1.1, ammoList = null) {
    if (!this._wheelBuilt || !this.wheelRoot) return;
    const idx = ((currentIndex % WHEEL_SLICE_COUNT) + WHEEL_SLICE_COUNT) % WHEEL_SLICE_COUNT;
    this.wheelEquippedIndex = idx;
    this.wheelHoveredIndex = idx;
    if (!this.wheelOpen || this.wheelMode === 'peek') {
      this.wheelOpen = true;
      this.wheelMode = 'peek';
      this.wheelPeekTimer = Math.max(0.4, durationSec);
      const a = _sliceCenterAngle(idx);
      this._wheelCursorX = Math.cos(a) * 64;
      this._wheelCursorY = Math.sin(a) * 64;
      this.wheelRoot.classList.remove('hidden');
      this.wheelRoot.classList.add('peek');
    }
    this._updateWeaponWheelVisuals(ammoList);
  }

  moveWeaponWheelCursor(dx, dy, ammoList = null) {
    if (!this.wheelOpen || this.wheelMode !== 'hold') return this.wheelHoveredIndex;
    this._wheelCursorX += dx * 0.92;
    this._wheelCursorY += dy * 0.92;

    const len = Math.hypot(this._wheelCursorX, this._wheelCursorY);
    if (len > WHEEL_CURSOR_MAX) {
      const s = WHEEL_CURSOR_MAX / len;
      this._wheelCursorX *= s;
      this._wheelCursorY *= s;
    }

    if (len >= WHEEL_DEADZONE) {
      let ang = Math.atan2(this._wheelCursorY, this._wheelCursorX) + Math.PI * 0.5 + WHEEL_STEP_RAD * 0.5;
      ang = ((ang % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const nextIdx = Math.floor(ang / WHEEL_STEP_RAD) % WHEEL_SLICE_COUNT;
      if (nextIdx !== this.wheelHoveredIndex) {
        this.wheelHoveredIndex = nextIdx;
        this.cb.onUiClick?.();
      }
    }

    this._updateWeaponWheelVisuals(ammoList);
    return this.wheelHoveredIndex;
  }

  closeWeaponWheel(commit = true) {
    const idx = this.wheelHoveredIndex;
    const wasHeld = this.wheelOpen && this.wheelMode === 'hold';
    this.wheelOpen = false;
    this.wheelPeekTimer = 0;
    this.wheelRoot?.classList.add('hidden');
    return {
      committed: Boolean(commit && wasHeld),
      index: idx,
      weapon: WEAPONS[idx] || WEAPONS[0],
    };
  }

  isWheelHeld() {
    return this.wheelOpen && this.wheelMode === 'hold';
  }

  _updateWeaponWheelVisuals(ammoList = null) {
    if (!this._wheelBuilt || !this.wheelOpen) return;
    const w = WEAPONS[this.wheelHoveredIndex] || WEAPONS[0];
    const ammoArr = ammoList || this._lastSnap?.weaponAmmoList || null;

    for (let i = 0; i < this._wheelSliceEls.length; i++) {
      const el = this._wheelSliceEls[i];
      const isAct = i === this.wheelHoveredIndex;
      const isEq = i === this.wheelEquippedIndex;
      el.classList.toggle('active', isAct);
      el.classList.toggle('equipped', isEq);

      // Subtle GTA pop-out toward slice midpoint when hovered!
      if (isAct) {
        const midA = _sliceCenterAngle(i);
        const px = Math.cos(midA) * 9;
        const py = Math.sin(midA) * 9;
        el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
      } else {
        el.style.transform = 'translate(0px, 0px)';
      }

      const ammoEl = this._wheelEl.ammoTexts[i];
      if (ammoEl && ammoArr && ammoArr[i] !== undefined) {
        ammoEl.textContent = `${ammoArr[i]}/${WEAPONS[i].magSize}`;
      }
    }

    const activeAmmo = ammoArr && ammoArr[this.wheelHoveredIndex] !== undefined
      ? ammoArr[this.wheelHoveredIndex]
      : w.magSize;

    this._wheelEl.hub.style.setProperty('--hub-color', w.color);
    this._wheelEl.hubSlot.textContent = `SLOT ${this.wheelHoveredIndex + 1} · ${String(w.slot || 'weapon').toUpperCase()}`;
    this._wheelEl.hubName.textContent = w.name;
    this._wheelEl.hubRole.textContent = WEAPON_ROLES[w.id] || 'Tactical Armament';
    this._wheelEl.hubDmg.textContent = `DMG ${w.damage}${w.pellets > 1 ? `×${w.pellets}` : ''}`;
    this._wheelEl.hubAmmo.textContent = `${activeAmmo} / ${w.magSize}`;

    const isPeek = this.wheelMode === 'peek';
    this._wheelEl.hubMode.textContent = isPeek ? 'QUICK SWITCH' : '0.28× FOCUS';
    this._wheelEl.hubMode.classList.toggle('peek', isPeek);
    this._wheelEl.hintBar.textContent = isPeek
      ? 'SCROLL TO CYCLE · HOLD [B / ALT / MMB] FOR SLOW-MO WHEEL'
      : 'MOVE MOUSE TO SELECT · RELEASE TO EQUIP';

    // Virtual cursor dot clamped inside inner hub border
    const dotLen = Math.hypot(this._wheelCursorX, this._wheelCursorY);
    const dotScale = dotLen > 78 ? 78 / dotLen : 1;
    const dx = this._wheelCursorX * dotScale;
    const dy = this._wheelCursorY * dotScale;
    this._wheelEl.cursorDot.style.display = isPeek ? 'none' : 'block';
    this._wheelEl.cursorDot.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
  }

  // -------------------------------------------------------------------------
  // THROUGH-WALL `P` EXPLOSIVE PING MARKERS
  // -------------------------------------------------------------------------
  updatePingMarkers(markers) {
    if (!this.pingRoot) return;
    const list = Array.isArray(markers) ? markers : [];
    const show = list.length > 0;
    this.pingRoot.classList.toggle('hidden', !show);

    const aliveIds = new Set();
    const cx = window.innerWidth * 0.5;
    const cy = window.innerHeight * 0.5;

    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      aliveIds.add(m.id);
      let node = this._pingNodes.get(m.id);
      if (!node) {
        node = document.createElement('div');
        node.className = 'ping-marker';
        node.innerHTML = `
          <div class="ping-diamond-wrap">
            <div class="ping-diamond"></div>
            <div class="ping-diamond-core"></div>
            <div class="ping-arrow"></div>
          </div>
          <div class="ping-label"></div>
          <div class="ping-sub"></div>
        `;
        node._labelEl = node.querySelector('.ping-label');
        node._subEl = node.querySelector('.ping-sub');
        node._arrowEl = node.querySelector('.ping-arrow');
        this.pingRoot.appendChild(node);
        this._pingNodes.set(m.id, node);
      }

      node.classList.toggle('armed', Boolean(m.armed));
      node.classList.toggle('danger', Boolean(m.danger));
      node.style.transform = `translate(${m.x}px, ${m.y}px) translate(-50%, -50%)`;
      node.style.opacity = String(Math.max(0, Math.min(1, m.alpha ?? 1)));

      const distStr = m.dist >= 100 ? `${Math.round(m.dist)}m` : `${Math.round(m.dist)}m`;
      const stateTag = m.armed ? ' · ARMING!' : (m.danger ? ' · !' : '');
      node._labelEl.textContent = `${m.id} · ${distStr}${stateTag}`;

      if (m.onScreen) {
        node._arrowEl.style.display = 'none';
        node._subEl.style.display = 'block';
        node._subEl.textContent = m.label || 'M-4 LIMPET';
      } else {
        const angDeg = Math.atan2(m.y - cy, m.x - cx) * (180 / Math.PI) + 90;
        const ox = Math.cos((angDeg - 90) * Math.PI / 180) * 16;
        const oy = Math.sin((angDeg - 90) * Math.PI / 180) * 16;
        node._arrowEl.style.display = 'block';
        node._arrowEl.style.transform = `translate(${ox.toFixed(1)}px, ${oy.toFixed(1)}px) rotate(${angDeg.toFixed(1)}deg)`;
        node._subEl.style.display = 'none';
      }
    }

    // Prune vanished markers cleanly
    this._pingNodes.forEach((node, id) => {
      if (!aliveIds.has(id)) {
        if (node.parentNode) node.parentNode.removeChild(node);
        this._pingNodes.delete(id);
      }
    });
  }

  pushToast(text) {
    this._toasts.push({ text, ttl: 3.4 });
    if (this._toasts.length > 4) this._toasts.shift();
    this._renderToasts();
  }

  _renderToasts() {
    if (!this._el.toasts) return;
    this._el.toasts.innerHTML = this._toasts
      .map((t) => `<div class="hud-toast">${_esc(t.text)}</div>`)
      .join('');
  }

  triggerHitmarker(isKill = false, isCrit = false, isShield = false) {
    this._hitTimer = isKill ? 0.24 : 0.14;
    this._hitClass = isKill ? 'kill' : (isCrit ? 'crit' : (isShield ? 'shield' : ''));
  }

  flashHyperspace(intensity = 0.85) {
    if (!this.hyperFlashEl) return;
    this.hyperFlashEl.style.opacity = String(intensity);
    setTimeout(() => {
      if (this.hyperFlashEl) this.hyperFlashEl.style.opacity = '0';
    }, 260);
  }

  setPhase(phase, stats = null) {
    this.titleScreen?.classList.toggle('hidden', phase !== 'TITLE');
    this.pauseScreen?.classList.toggle('hidden', phase !== 'PAUSED');
    this.victoryScreen?.classList.toggle('hidden', phase !== 'VICTORY');
    this.defeatScreen?.classList.toggle('hidden', phase !== 'DEFEAT');
    this.hudRoot?.classList.toggle('hidden', phase !== 'PLAYING');

    if (phase !== 'PLAYING') {
      this.relockBanner?.classList.add('hidden');
      this.setSlateOpen(false);
      this.closeWeaponWheel(false);
      this.updatePingMarkers([]);
      if (this.adsVigEl) this.adsVigEl.style.opacity = '0';
      if (this.adsOpticEl) this.adsOpticEl.classList.add('hidden');
      if (this.sniperScopeEl) this.sniperScopeEl.classList.add('hidden');
      if (this.dmgNumRoot) this.dmgNumRoot.classList.add('hidden');
      this._killFeed = [];
      this._renderKillFeed();
    }

    if ((phase === 'VICTORY' || phase === 'DEFEAT') && stats) {
      const target = document.getElementById(phase === 'VICTORY' ? 'victory-stats' : 'defeat-stats');
      if (target) {
        target.innerHTML = `
          <div class="end-stat"><div class="val">${stats.score}</div><div class="lbl">SCORE</div></div>
          <div class="end-stat"><div class="val">${stats.kills}</div><div class="lbl">ELIMS</div></div>
          <div class="end-stat"><div class="val">${Math.round(stats.hyperdrivePct)}%</div><div class="lbl">HYPERDRIVE</div></div>
        `;
      }
    }
  }

  setRelockVisible(show) {
    this.relockBanner?.classList.toggle('hidden', !show);
  }

  setSlateOpen(open, tab = null) {
    this.slateOpen = Boolean(open);
    if (tab) this.activeTab = tab;
    if (!this.slateOpen) {
      this._slateMountedTab = null;
    }
    if (this.slateOpen) this.closeWeaponWheel(false);
    this.slateRoot?.classList.toggle('hidden', !this.slateOpen);
    if (this.slateOpen && this._lastSnap) {
      this.renderSlate(this._lastSnap, true);
    }
  }

  updateHud(dt, snap) {
    this._lastSnap = snap;
    if (!this._hudBuilt) return;

    // Tick scroll auto-peek timer cleanly in real-time
    if (this.wheelOpen && this.wheelMode === 'peek') {
      this.wheelPeekTimer -= dt;
      if (this.wheelPeekTimer <= 0) {
        this.closeWeaponWheel(false);
      } else {
        this._updateWeaponWheelVisuals(snap.weaponAmmoList);
      }
    } else if (this.wheelOpen && this.wheelMode === 'hold') {
      this._updateWeaponWheelVisuals(snap.weaponAmmoList);
    }

    // Tick toasts
    let toastChanged = false;
    for (let i = this._toasts.length - 1; i >= 0; i--) {
      this._toasts[i].ttl -= dt;
      if (this._toasts[i].ttl <= 0) {
        this._toasts.splice(i, 1);
        toastChanged = true;
      }
    }
    if (toastChanged) this._renderToasts();

    // Tick compact top-right kill feed
    if (this._killFeed.length > 0) {
      let kfDirty = false;
      for (let i = this._killFeed.length - 1; i >= 0; i--) {
        const prevFade = this._killFeed[i].ttl < 0.8;
        this._killFeed[i].ttl -= dt;
        if (this._killFeed[i].ttl <= 0) {
          this._killFeed.splice(i, 1);
          kfDirty = true;
        } else if (!prevFade && this._killFeed[i].ttl < 0.8) {
          kfDirty = true;
        } else if (this._killFeed[i].ttl < 0.8) {
          kfDirty = true;
        }
      }
      if (kfDirty) this._renderKillFeed();
    }

    // Tick floating hit damage numbers (zero-GC recycled pool!)
    if (this._dmgPool.length > 0) {
      let anyDmgActive = false;
      for (let i = 0; i < this._dmgPool.length; i++) {
        const d = this._dmgPool[i];
        if (!d.active) continue;
        d.age += dt;
        if (d.age >= d.life) {
          d.active = false;
          d.el.classList.add('hidden');
          continue;
        }
        anyDmgActive = true;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vy *= Math.exp(-3.4 * dt);
        const alpha = Math.max(0, 1 - Math.pow(d.age / d.life, 1.5));
        const scale = d.age < 0.08 ? 1.25 - (d.age / 0.08) * 0.25 : 1.0;
        d.el.style.transform = `translate(${d.x.toFixed(1)}px, ${d.y.toFixed(1)}px) translate(-50%, -50%) scale(${scale.toFixed(2)})`;
        d.el.style.opacity = alpha.toFixed(2);
      }
      if (!anyDmgActive && this.dmgNumRoot && !this.dmgNumRoot.classList.contains('hidden')) {
        this.dmgNumRoot.classList.add('hidden');
      }
    }

    // Hitmarker flash
    if (this._hitTimer > 0) {
      this._hitTimer = Math.max(0, this._hitTimer - dt);
      this._el.hitmarker.className = `hitmarker ${this._hitClass}`;
      this._el.hitmarker.style.opacity = '1';
    } else {
      this._el.hitmarker.style.opacity = '0';
    }

    // Subtle CSS speedlines kept ultra-light (SpeedMotionBlur owns the primary GPU radial streaks!)
    const speedAmt = snap.grappleActive || snap.boosting ? 0.28 : 0;
    if (this.speedlinesEl) {
      this.speedlinesEl.classList.toggle('hidden', speedAmt <= 0.01);
      this.speedlinesEl.style.opacity = String(speedAmt);
    }

    // Real Optical Sniper/DMR Scope Overlay vs Sleek Holographic ADS Frame!
    const scope = snap.scopeState || null;
    const isADS = Boolean(snap.isADS && !snap.inShip && !this.slateOpen);
    const scopeActive = Boolean(scope && scope.scopeOverlayActive && !snap.inShip && !this.slateOpen);
    const opticActive = Boolean(scope && scope.opticOverlayActive && !snap.inShip && !this.slateOpen);

    if (this.sniperScopeEl) {
      this.sniperScopeEl.classList.toggle('hidden', !scopeActive);
      if (scopeActive) {
        const isRail = scope.weaponId === 'lancer_railgun';
        this.sniperScopeEl.classList.toggle('railgun', isRail);
        if (this._scopeTopEl) {
          this._scopeTopEl.textContent = `${isRail ? 'RAILGUN' : 'SNIPER RIFLE'} · OPTIC ${scope.zoomLabel}`;
        }
        if (this._scopeRangeEl) {
          this._scopeRangeEl.textContent = scope.rangeMeters >= 0
            ? `RNG ${scope.rangeMeters.toFixed(1)} m`
            : 'RNG ---.- m';
        }
        if (this._scopeTargetEl) {
          this._scopeTargetEl.textContent = scope.rangeLabel || 'CLEAR';
        }
        if (this._scopeSvgEl) {
          const sx = (scope.swayX || 0) * 18;
          const sy = (scope.swayY || 0) * 18;
          this._scopeSvgEl.style.transform = `translate(calc(-50% + ${sx.toFixed(1)}px), calc(-50% + ${sy.toFixed(1)}px))`;
        }
      }
    }

    if (this.adsOpticEl) {
      this.adsOpticEl.classList.toggle('hidden', !opticActive);
      if (opticActive) {
        this.adsOpticEl.style.setProperty('--optic-color', snap.weapon?.color || '#22d3ee');
        if (this._adsOpticTagEl) {
          this._adsOpticTagEl.textContent = `${snap.weapon?.shortName || 'OPTIC'} · ${scope.zoomLabel}`;
        }
      }
    }

    if (this.adsVigEl) {
      this.adsVigEl.style.opacity = isADS && !scopeActive ? '1' : '0';
    }
    if (this._el.crosshair) {
      this._el.crosshair.classList.toggle('ads', isADS);
      this._el.crosshair.classList.toggle('hidden-by-scope', scopeActive || this.wheelOpen);
    }

    // Damage vignette
    if (this.damageVigEl) {
      this.damageVigEl.style.opacity = String(Math.min(0.85, snap.hitFlash * 0.85));
    }

    // Top Objective Strip
    const corePct = Math.max(0, (snap.friendlyCoreHp / snap.friendlyCoreMaxHp) * 100);
    this._el.coreVal.textContent = `${Math.ceil(snap.friendlyCoreHp)}`;
    this._el.coreBar.style.width = `${corePct}%`;
    this._el.coreBar.className = `bar-fill ${corePct < 30 ? 'crimson' : (corePct < 60 ? 'amber' : 'cyan')}`;

    const hdPct = Math.min(100, Math.max(0, snap.hyperdrivePct));
    this._el.hdVal.textContent = `${hdPct.toFixed(1)}%`;
    this._el.hdBar.style.width = `${hdPct}%`;

    if (snap.mothership.active) {
      const gens = snap.mothership.gensRemaining;
      const ePct = (snap.mothership.coreHp / snap.mothership.coreMaxHp) * 100;
      const vShort = snap.mothership.variantName
        ? snap.mothership.variantName.replace('Syndicate ', '').replace('Obsidian ', '').replace('Crimson ', '').toUpperCase()
        : 'ENEMY CORE';
      this._el.enemyLbl.textContent = gens > 0 ? `${vShort} (SHD:${gens})` : `${vShort} EXPOSED!`;
      this._el.enemyVal.textContent = `${Math.ceil(snap.mothership.coreHp)}`;
      this._el.enemyBar.style.width = `${ePct}%`;
      this._el.enemyBar.className = `bar-fill ${gens > 0 ? 'magenta' : 'crimson'}`;
    } else {
      const secs = Math.max(0, Math.ceil(snap.waveTimer));
      this._el.enemyLbl.textContent = `WAVE ${snap.wave + 1} IN`;
      this._el.enemyVal.textContent = `${secs}s`;
      this._el.enemyBar.style.width = `${Math.max(0, 100 - secs * 2)}%`;
      this._el.enemyBar.className = 'bar-fill magenta';
    }

    // Announcement banner
    const showAnn = snap.announceTimer > 0 && snap.announcement;
    this._el.announce.classList.toggle('hidden', !showAnn);
    if (showAnn) this._el.announce.textContent = snap.announcement;

    // Mode badge & perf line
    const mode = snap.inShip ? 'ship' : (snap.isEva ? 'eva' : 'hangar');
    this._el.modeDot.className = `hud-mode-dot ${mode === 'hangar' ? '' : mode}`;
    const camLbl = snap.cameraMode === 'fps' ? '1P' : `3P ${snap.shoulder.toUpperCase()}`;
    const adsLbl = isADS ? ' · ADS' : '';
    this._el.modeText.textContent = `${snap.inShip ? 'VIPER-MK4' : (snap.isEva ? 'EVA ZERO-G' : 'HANGAR')} · ${camLbl}${adsLbl}`;
    this._el.perf.textContent = snap.perfLine;

    this._el.score.textContent = String(snap.score);
    this._el.kills.textContent = String(snap.kills);

    // Per-weapon custom dynamic crosshair bloom (tighter while ADS!)
    const activeWpnId = snap.inShip ? 'sentinel_9' : (snap.weapon?.id || 'arc_v_carbine');
    const activeWpnCol = snap.inShip ? '#fbbf24' : (snap.weapon?.color || '#67e8f9');
    this._buildCrosshairForWeapon(activeWpnId, activeWpnCol);
    if (this._el.chParts) {
      const expand = Math.max(0, Math.min(18, (snap.spreadDeg || 1.2) * (isADS ? 1.4 : 2.5) - 2.0));
      const p = this._el.chParts;
      if (p.t) p.t.style.transform = `translateY(${(-expand).toFixed(1)}px)`;
      if (p.b) p.b.style.transform = `translateY(${expand.toFixed(1)}px)`;
      if (p.l) p.l.style.transform = `translateX(${(-expand).toFixed(1)}px)`;
      if (p.r) p.r.style.transform = `translateX(${expand.toFixed(1)}px)`;
      if (p.ring) p.ring.style.transform = `scale(${(1 + expand * 0.045).toFixed(2)})`;
      if (p.dia) p.dia.style.transform = `scale(${(1 + expand * 0.04).toFixed(2)})`;
    }

    // Live planted M-4 Limpet danger badges!
    if (snap.limpets.length > 0) {
      this._el.limpetBadges.innerHTML = snap.limpets
        .map((l) => {
          const dist = l.distanceToPlayer.toFixed(1);
          const warn = l.inDanger ? ' · DANGER!' : '';
          return `<div class="limpet-badge ${l.inDanger || l.state === 'arming' ? 'danger' : ''}">
            ${l.id} · ${l.state === 'arming' ? 'ARMING!' : `${dist}m${warn}`}
          </div>`;
        })
        .join('');
    } else {
      this._el.limpetBadges.innerHTML = '';
    }

    // Bottom-left vitals
    if (snap.inShip) {
      this._el.hpLbl.textContent = 'VIPER HULL';
      this._el.hpVal.textContent = `${Math.ceil(snap.shipHull)}/${snap.shipMaxHull}`;
      this._el.hpBar.style.width = `${(snap.shipHull / snap.shipMaxHull) * 100}%`;
      this._el.shdVal.textContent = `${Math.ceil(snap.shipShield)}/${snap.shipMaxShield}`;
      this._el.shdBar.style.width = `${(snap.shipShield / snap.shipMaxShield) * 100}%`;
      this._el.jpLbl.textContent = 'GUN HEAT';
      this._el.jpVal.textContent = `${Math.round(snap.shipHeat)}%`;
      this._el.jpBar.style.width = `${snap.shipHeat}%`;
      this._el.jpBar.className = `bar-fill ${snap.shipOverheated ? 'crimson' : 'amber'}`;
    } else {
      this._el.hpLbl.textContent = 'SUIT HP';
      this._el.hpVal.textContent = `${Math.ceil(snap.hp)}/${snap.maxHp}`;
      this._el.hpBar.style.width = `${(snap.hp / snap.maxHp) * 100}%`;
      this._el.shdVal.textContent = `${Math.ceil(snap.shield)}/${snap.maxShield}`;
      this._el.shdBar.style.width = `${(snap.shield / snap.maxShield) * 100}%`;
      this._el.jpLbl.textContent = 'JETPACK';
      this._el.jpVal.textContent = `${Math.round(snap.jetpackFuel)}%`;
      this._el.jpBar.style.width = `${snap.jetpackFuel}%`;
      this._el.jpBar.className = `bar-fill ${snap.jetpackFuel < 22 ? 'crimson' : 'amber'}`;
    }

    // Quick status chips (switch dynamically between On-Foot & BF2 Viper-Mk4 Flight hints)
    if (snap.inShip) {
      this._el.chipGrapple.textContent = '[W] THROTTLE UP';
      this._el.chipGrapple.className = `chip ${snap.boosting ? '' : 'active'}`;
      this._el.chipAds.textContent = '[S] BRAKE';
      this._el.chipAds.className = 'chip';
      this._el.chipWheel.textContent = '[A/D] ROLL';
      this._el.chipWheel.className = 'chip';
      this._el.chipPing.textContent = '[SHIFT] BOOST';
      this._el.chipPing.className = `chip ${snap.boosting ? 'warn' : ''}`;
      this._el.chipCam.textContent = `[V] ${snap.cameraMode.toUpperCase()} COCKPIT`;
      this._el.chipEva.textContent = '[E] EXIT SHIP';
      this._el.chipEva.className = 'chip';
      if (this._el.chipMag) {
        this._el.chipMag.textContent = 'MAG';
        this._el.chipMag.className = 'chip';
      }
    } else {
      this._el.chipGrapple.textContent = '[F] HOLD GRAPPLE';
      this._el.chipGrapple.className = `chip ${snap.grappleActive ? 'active' : ''}`;
      this._el.chipAds.textContent = '[RMB] SCOPE/ADS';
      this._el.chipAds.className = `chip ${isADS ? 'active' : ''}`;
      this._el.chipWheel.textContent = '[B/ALT] WHEEL';
      this._el.chipWheel.className = `chip ${this.wheelOpen ? 'active' : ''}`;
      this._el.chipPing.textContent = '[P] PING';
      this._el.chipPing.className = `chip ${snap.pingActive ? 'warn' : ''}`;
      this._el.chipCam.textContent = `[V] ${snap.cameraMode.toUpperCase()} VIEW`;
      this._el.chipEva.textContent = `[Z] ${snap.evaAssist ? 'ASSIST' : 'DRIFT'}`;
      this._el.chipEva.className = `chip ${snap.isEva ? 'active' : ''}`;
      if (this._el.chipMag) {
        const magOffFloor = Boolean(
          snap.isMagLocked && (snap.isEva || !snap.magNormal || snap.magNormal.y < 0.85)
        );
        this._el.chipMag.textContent = 'MAG';
        this._el.chipMag.className = `chip ${magOffFloor ? 'active' : ''}`;
      }
    }

    // Battlefront II Starfighter Throttle Bar (MIN -> CRUISE -> BOOST)
    if (this._el.shipThrottle) {
      this._el.shipThrottle.classList.toggle('hidden', !snap.inShip);
      if (snap.inShip) {
        const rawThr = snap.shipThrottle ?? snap.throttle ?? snap.throttle01 ?? (snap.boosting ? 1.0 : 0.45);
        const thr = Math.max(0, Math.min(1, Number(rawThr) || 0));
        const isBoost = Boolean(snap.boosting);
        const displayPct = isBoost ? 100 : Math.round(thr * 100);
        const stage = isBoost ? 'BOOST' : (thr <= 0.12 ? 'MIN' : 'CRUISE');

        this._el.shipThrottle.classList.toggle('is-boost', isBoost);
        this._el.shipThrottle.classList.toggle('is-min', !isBoost && thr <= 0.12);
        this._el.thrPct.textContent = isBoost ? 'BOOST!' : `${displayPct}%`;
        this._el.thrStage.textContent = stage;
        this._el.thrBar.style.width = `${isBoost ? 100 : Math.max(4, displayPct)}%`;
        this._el.thrLblMin.classList.toggle('active', stage === 'MIN');
        this._el.thrLblCruise.classList.toggle('active', stage === 'CRUISE');
        this._el.thrLblBoost.classList.toggle('active', stage === 'BOOST');
      }
    }

    // Context interact prompt (and shift toast stack cleanly above it in flight/armory!)
    if (this._el.toasts) {
      this._el.toasts.classList.toggle('in-ship', Boolean(snap.inShip));
    }
    this._el.prompt.classList.toggle('in-ship', Boolean(snap.inShip));
    if (snap.inShip) {
      this._el.prompt.classList.remove('hidden');
      this._el.prompt.textContent = 'W Throttle Up · S Brake · A/D Roll · Shift Boost · E Exit';
    } else if (snap.nearShip) {
      this._el.prompt.classList.remove('hidden');
      this._el.prompt.textContent = '[E] BOARD VIPER-MK4';
    } else if (snap.nearArmory) {
      this._el.prompt.classList.remove('hidden');
      this._el.prompt.textContent = 'ARMORY RESUPPLY ACTIVE · AMMO & LIMPETS FULL';
    } else {
      this._el.prompt.classList.add('hidden');
    }

    // Bottom-right Weapon & Equipment
    if (snap.inShip) {
      this._el.wpnName.textContent = 'Nose Cannons';
      this._el.wpnSlot.textContent = `P:${snap.power.pSpd}/${snap.power.pShd}/${snap.power.pGun}`;
      this._el.ammo.innerHTML = snap.shipOverheated ? 'OVERHEAT' : `${Math.round(100 - snap.shipHeat)}<small>% CAP</small>`;
      this._el.reloadLbl.textContent = 'WEAK VS CORES (0.5x)';
    } else {
      this._el.wpnName.textContent = snap.weapon.name;
      this._el.wpnSlot.textContent = `[${snap.weaponIndex + 1}] ${snap.weapon.shortName}`;
      this._el.ammo.innerHTML = `${snap.ammo} <small>/ ${snap.weapon.magSize}</small>`;
      this._el.reloadLbl.textContent = snap.reloading ? 'RELOADING...' : '';
    }

    this._el.limpetInv.textContent = `${snap.limpetInv} / ${LIMPET.maxCarry}`;
    this._el.gadShort.textContent = snap.gadgetHud.shortName;
    this._el.gadCd.textContent = snap.gadgetHud.ready ? 'READY' : `${snap.gadgetHud.cooldownSec}s`;
    this._el.gadCd.style.color = snap.gadgetHud.ready ? '#34d399' : '#fbbf24';

    // Refresh KESTREL-9 live telemetry in-place (NEVER clobber tab/button DOM nodes every tick!)
    if (this.slateOpen) {
      const now = performance.now();
      if (now - this._lastSlateRender > 220) {
        this._updateSlateLiveValues(snap);
      }
    }
  }

  _updateSlateLiveValues(snap) {
    if (!this.slateRoot || !this.slateOpen) return;
    this._lastSlateRender = performance.now();

    // If active tab isn't mounted yet, render full frame once.
    if (this._slateMountedTab !== this.activeTab) {
      this.renderSlate(snap, true);
      return;
    }

    // Update footer text cleanly without touching buttons!
    const footMode = this.slateRoot.querySelector('#slate-foot-mode');
    const footPerf = this.slateRoot.querySelector('#slate-foot-perf');
    if (footMode) footMode.textContent = `PLAYER: ${snap.inShip ? 'VIPER-MK4' : (snap.isEva ? 'ZERO-G EVA' : 'HANGAR')}`;
    if (footPerf) footPerf.textContent = snap.perfLine;

    // For DEMO_LINK, only re-render body if limpet count/ids/states changed; otherwise update textContent in place!
    if (this.activeTab === 'DEMO_LINK') {
      const sig = snap.limpets.map((l) => `${l.id}:${l.state}`).join('|');
      if (sig !== this._slateLimpetSig) {
        this._slateLimpetSig = sig;
        const body = this.slateRoot.querySelector('.slate-body');
        if (body) {
          body.innerHTML = this._renderDemoLink(snap);
          this._bindSlateBodyEvents();
        }
        return;
      }
      const invEl = this.slateRoot.querySelector('#dl-inv');
      if (invEl) invEl.textContent = `${snap.limpetInv}/${LIMPET.maxCarry}`;
      const detAllCount = snap.limpets.filter((l) => l.state === 'stuck' || l.state === 'flying').length;
      const detAllBtn = this.slateRoot.querySelector('#btn-detonate-all');
      if (detAllBtn) {
        detAllBtn.textContent = `DETONATE ALL (${detAllCount})`;
        detAllBtn.disabled = detAllCount === 0;
      }
      for (const l of snap.limpets) {
        const distEl = this.slateRoot.querySelector(`[data-limpet-dist="${l.id}"]`);
        if (distEl) distEl.textContent = `${l.distanceToPlayer.toFixed(1)}m`;
      }
      return;
    }

    // For SQUAD, update HP bars & live status text cleanly in place (keeps order buttons clickable!)
    if (this.activeTab === 'SQUAD') {
      for (const b of snap.squad) {
        const hpMax = b.maxHp || 100;
        const hpCur = b.hp !== undefined ? b.hp : hpMax;
        const hpPct = Math.max(0, Math.min(100, (hpCur / hpMax) * 100));
        const stEl = this.slateRoot.querySelector(`[data-bot-status="${b.id}"]`);
        const hpEl = this.slateRoot.querySelector(`[data-bot-hp="${b.id}"]`);
        const barEl = this.slateRoot.querySelector(`[data-bot-bar="${b.id}"]`);
        if (stEl) stEl.textContent = b.status || (b.alive === false ? 'Respawning' : 'Active');
        if (hpEl) hpEl.textContent = `${hpCur}/${hpMax}`;
        if (barEl) barEl.style.width = `${hpPct}%`;
      }
      return;
    }

    // For MOTHERSHIP, update bars & labels cleanly in place!
    if (this.activeTab === 'MOTHERSHIP') {
      const coreEl = this.slateRoot.querySelector('#ms-core-txt');
      const coreBar = this.slateRoot.querySelector('#ms-core-bar');
      const hdEl = this.slateRoot.querySelector('#ms-hd-txt');
      const hdBar = this.slateRoot.querySelector('#ms-hd-bar');
      const enemyEl = this.slateRoot.querySelector('#ms-enemy-txt');
      const enemyGenEl = this.slateRoot.querySelector('#ms-enemy-gen');
      const enemyCoreEl = this.slateRoot.querySelector('#ms-enemy-core');
      if (coreEl) coreEl.textContent = `${Math.ceil(snap.friendlyCoreHp)} / ${snap.friendlyCoreMaxHp}`;
      if (coreBar) coreBar.style.width = `${(snap.friendlyCoreHp / snap.friendlyCoreMaxHp) * 100}%`;
      if (hdEl) hdEl.textContent = `${snap.hyperdrivePct.toFixed(1)}%`;
      if (hdBar) hdBar.style.width = `${snap.hyperdrivePct}%`;
      if (enemyEl) enemyEl.textContent = snap.mothership.active ? (snap.mothership.variantName || 'DREADNOUGHT ACTIVE') : `Next warp in ${Math.ceil(snap.waveTimer)}s`;
      if (enemyGenEl) enemyGenEl.textContent = `${snap.mothership.gensRemaining} / 4`;
      if (enemyCoreEl) enemyCoreEl.textContent = `${Math.ceil(snap.mothership.coreHp)} / ${snap.mothership.coreMaxHp}`;
      return;
    }

    // For SETTINGS telemetry readout, update text only
    if (this.activeTab === 'SETTINGS') {
      const perfEl = this.slateRoot.querySelector('#settings-perf-txt');
      if (perfEl) perfEl.textContent = snap.perfLine;
    }
  }

  renderSlate(snap, force = false) {
    if (!this.slateRoot || !this.slateOpen) return;
    if (!force && this._slateMountedTab === this.activeTab) {
      this._updateSlateLiveValues(snap);
      return;
    }
    this._lastSlateRender = performance.now();
    this._slateMountedTab = this.activeTab;
    this._slateLimpetSig = snap.limpets.map((l) => `${l.id}:${l.state}`).join('|');

    const tabsHtml = SLATE_TABS.map((t) =>
      `<button class="slate-tab ${this.activeTab === t.id ? 'active' : ''}" data-tab="${t.id}" type="button">${t.icon} ${t.label}</button>`
    ).join('');

    let bodyHtml = '';
    switch (this.activeTab) {
      case 'DEMO_LINK': bodyHtml = this._renderDemoLink(snap); break;
      case 'MOTHERSHIP': bodyHtml = this._renderMothership(snap); break;
      case 'SQUAD': bodyHtml = this._renderSquad(snap); break;
      case 'SHIP_LINK': bodyHtml = this._renderShipLink(snap); break;
      case 'LOADOUT': bodyHtml = this._renderLoadout(snap); break;
      case 'GADGETS': bodyHtml = this._renderGadgets(snap); break;
      case 'SETTINGS': bodyHtml = this._renderSettings(snap); break;
      default: bodyHtml = '';
    }

    this.slateRoot.innerHTML = `
      <div class="slate-frame">
        <div class="slate-header">
          <div class="slate-brand">◈ ${SLATE_BRAND} <small>TACTICAL SLATE // LINK ACTIVE</small></div>
          <button id="slate-close-btn" class="slate-close" type="button">CLOSE [TAB]</button>
        </div>
        <div class="slate-tabs">${tabsHtml}</div>
        <div class="slate-body">${bodyHtml}</div>
        <div class="slate-foot">
          <span id="slate-foot-mode">PLAYER: ${snap.inShip ? 'VIPER-MK4' : (snap.isEva ? 'ZERO-G EVA' : 'HANGAR')}</span>
          <span id="slate-foot-perf">${snap.perfLine}</span>
        </div>
      </div>
    `;

    this._bindSlateEvents();
  }

  _renderDemoLink(snap) {
    const armableCount = snap.limpets.filter((l) => l.state === 'stuck' || l.state === 'flying').length;
    const cards = snap.limpets.length === 0
      ? `<div class="slate-card"><h4>NO CHARGES DEPLOYED</h4><p>Press <kbd>G</kbd> in combat to throw and magnet-stick an M-4 "Limpet" onto any enemy core, shield generator, hull, or fighter. Press <kbd>P</kbd> anytime to ping all planted charges through walls (6s). Capacity: ${LIMPET.maxCarry} (refilled at Armory).</p></div>`
      : snap.limpets.map((l) => `
          <div class="slate-card ${l.inDanger || l.state === 'arming' ? 'danger' : 'highlight'}">
            <h4>${l.id} · ${l.targetLabel}</h4>
            <p>State: <strong>${l.state.toUpperCase()}</strong> · Distance: <strong data-limpet-dist="${l.id}">${l.distanceToPlayer.toFixed(1)}m</strong> ${l.inDanger ? '<strong style="color:#fca5a5">(UNSAFE &lt; 8.5m!)</strong>' : '(SAFE)'}</p>
            <div class="slate-btn-row">
              <button class="slate-btn danger" data-det-fire="${l.id}" type="button" ${l.state === 'arming' ? 'disabled' : ''}>${l.state === 'arming' ? 'ARMING...' : 'DETONATE'}</button>
              <button class="slate-btn amber" data-disarm="${l.id}" type="button">DISARM</button>
            </div>
          </div>
        `).join('');

    return `
      <div class="det-all-bar">
        <div class="det-all-meta">
          Inventory: <strong id="dl-inv">${snap.limpetInv}/${LIMPET.maxCarry}</strong> M-4 "Limpet" charges · <kbd>G</kbd> Throw · <kbd>P</kbd> Ping All (6s) · <strong>Instant Arm (0.75s chirp → BOOM!)</strong>
        </div>
        <button id="btn-detonate-all" class="slate-btn det-all-btn" data-det-all="1" type="button" ${armableCount === 0 ? 'disabled' : ''}>
          DETONATE ALL (${armableCount})
        </button>
      </div>
      <div class="slate-grid">${cards}</div>
    `;
  }

  _renderMothership(snap) {
    return `
      <div class="slate-grid">
        <div class="slate-card highlight">
          <h4>VANGUARD CORE</h4>
          <p>Integrity: <strong id="ms-core-txt">${Math.ceil(snap.friendlyCoreHp)} / ${snap.friendlyCoreMaxHp}</strong></p>
          <div class="bar-track"><div id="ms-core-bar" class="bar-fill cyan" style="width:${(snap.friendlyCoreHp / snap.friendlyCoreMaxHp) * 100}%"></div></div>
          <p>Keep Syndicate boarders and fighters off the aft reactor chamber until Hyperdrive hits 100%.</p>
        </div>
        <div class="slate-card highlight">
          <h4>HYPERDRIVE JUMP</h4>
          <p>Charge: <strong id="ms-hd-txt">${snap.hyperdrivePct.toFixed(1)}%</strong></p>
          <div class="bar-track"><div id="ms-hd-bar" class="bar-fill amber" style="width:${snap.hyperdrivePct}%"></div></div>
          <p>Destroying an Enemy Mothership Core triggers a <strong>+12%</strong> instant surge!</p>
        </div>
        <div class="slate-card ${snap.mothership.active ? 'danger' : ''}">
          <h4>SYNDICATE THREAT</h4>
          <p>Wave: <strong>${snap.wave}</strong> · <span id="ms-enemy-txt">${snap.mothership.active ? _esc(snap.mothership.variantName || 'DREADNOUGHT ACTIVE') : `Next warp in ${Math.ceil(snap.waveTimer)}s`}</span></p>
          <p>Shield Generators Left: <strong id="ms-enemy-gen">${snap.mothership.gensRemaining} / 4</strong></p>
          <p>Enemy Core HP: <strong id="ms-enemy-core">${Math.ceil(snap.mothership.coreHp)} / ${snap.mothership.coreMaxHp}</strong></p>
        </div>
      </div>
    `;
  }

  _renderSquad(snap) {
    const orders = ['DEFEND', 'DOGFIGHT', 'ESCORT', 'BOARD'];
    return `
      <div class="slate-grid">
        ${snap.squad.map((b) => {
          const hpMax = b.maxHp || 100;
          const hpCur = b.hp !== undefined ? b.hp : hpMax;
          const hpPct = Math.max(0, Math.min(100, (hpCur / hpMax) * 100));
          const isDown = b.alive === false;
          const statusText = b.status || (isDown ? 'Respawning' : 'Active');
          return `
          <div class="slate-card ${isDown ? 'danger' : 'highlight'}">
            <h4 style="color:${b.color}">${_esc(b.callsign)} · ${_esc(b.role)}</h4>
            <div class="squad-status ${isDown ? 'down' : ''}">
              <span class="squad-status-dot"></span>
              <span data-bot-status="${b.id}">${_esc(statusText)}</span>
            </div>
            <div class="bar-track"><div data-bot-bar="${b.id}" class="bar-fill ${isDown ? 'crimson' : 'emerald'}" style="width:${hpPct}%"></div></div>
            <p>HP: <strong data-bot-hp="${b.id}">${hpCur}/${hpMax}</strong> · Order: <strong>${_esc(b.order)}</strong></p>
            <div class="slate-btn-row">
              ${orders.map((o) => `
                <button class="slate-btn ${b.order === o ? 'active' : ''}" data-bot="${b.id}" data-order="${o}" type="button">${o}</button>
              `).join('')}
            </div>
          </div>
        `;
        }).join('')}
      </div>
    `;
  }

  _renderShipLink(snap) {
    const p = snap.power;
    return `
      <p style="font-size:0.76rem;color:#cbd5e1;margin-bottom:10px;">
        <strong>100-PT POWER TRIANGLE</strong> (clamped 10..80, sum = 100). Nose Cannons are deliberately weaker than your Pistol against cores!
      </p>
      <div class="slate-btn-row" style="margin-bottom:12px;">
        ${SHIP_POWER.presets.map((pr) =>
          `<button class="slate-btn" data-ship-preset="${pr.id}" type="button">${pr.label} (${pr.pSpd}/${pr.pShd}/${pr.pGun})</button>`
        ).join('')}
      </div>
      <div class="power-row">
        <span style="color:#22d3ee">SPEED</span>
        <div class="bar-track"><div class="bar-fill cyan" style="width:${(p.pSpd / 80) * 100}%"></div></div>
        <strong>${p.pSpd}</strong>
        <button class="slate-btn" data-nudge="spd" data-delta="-10" type="button">-10</button>
        <button class="slate-btn" data-nudge="spd" data-delta="10" type="button">+10</button>
      </div>
      <div class="power-row">
        <span style="color:#38bdf8">SHIELDS</span>
        <div class="bar-track"><div class="bar-fill sky" style="width:${(p.pShd / 80) * 100}%"></div></div>
        <strong>${p.pShd}</strong>
        <button class="slate-btn" data-nudge="shd" data-delta="-10" type="button">-10</button>
        <button class="slate-btn" data-nudge="shd" data-delta="10" type="button">+10</button>
      </div>
      <div class="power-row">
        <span style="color:#f59e0b">GUNS</span>
        <div class="bar-track"><div class="bar-fill amber" style="width:${(p.pGun / 80) * 100}%"></div></div>
        <strong>${p.pGun}</strong>
        <button class="slate-btn" data-nudge="gun" data-delta="-10" type="button">-10</button>
        <button class="slate-btn" data-nudge="gun" data-delta="10" type="button">+10</button>
      </div>
      <div class="slate-grid" style="margin-top:12px;">
        <div class="slate-card"><h4>FLIGHT</h4><p>Max Speed: <strong>${p.maxSpeed} m/s</strong> · Boost: <strong>${p.boostSpeed} m/s</strong></p></div>
        <div class="slate-card"><h4>DEFENSE</h4><p>Max Shield: <strong>${p.maxShield}</strong> · Regen: <strong>${p.shieldRegenPerSec}/s</strong></p></div>
        <div class="slate-card"><h4>NOSE GUNS</h4><p>Raw DPS: <strong>${p.gunRawDps}</strong> · Core DPS: <strong>${p.gunCoreDps}</strong></p></div>
      </div>
    `;
  }

  _renderLoadout(snap) {
    return `
      <div class="slate-btn-row" style="margin-bottom:12px;">
        ${LOADOUT_PRESETS.map((pr) =>
          `<button class="slate-btn amber" data-kit="${pr.id}" type="button">${pr.name} KIT</button>`
        ).join('')}
      </div>
      <div class="slate-grid">
        ${WEAPONS.map((w, idx) => `
          <div class="slate-card ${snap.weapon.id === w.id ? 'highlight' : ''}">
            <h4>[${idx + 1}] ${w.name}</h4>
            <p>${w.description}</p>
            <p style="font-size:0.7rem;color:#94a3b8;">DMG ${w.damage}${w.pellets > 1 ? `×${w.pellets}` : ''} · ${w.fireRate} RPS · MAG ${w.magSize}</p>
            <button class="slate-btn ${snap.weapon.id === w.id ? 'active' : ''}" data-weapon="${w.id}" type="button">
              ${snap.weapon.id === w.id ? 'EQUIPPED' : 'EQUIP'}
            </button>
          </div>
        `).join('')}
      </div>
    `;
  }

  _renderGadgets(snap) {
    return `
      <div class="slate-grid">
        ${GADGETS.map((g) => `
          <div class="slate-card ${snap.activeGadgetId === g.id ? 'highlight' : ''}">
            <h4 style="color:${g.color}">${g.name} (${g.shortName})</h4>
            <p>${g.description}</p>
            <p style="font-size:0.7rem;color:#94a3b8;">Cooldown: ${g.cooldownSec}s · Duration: ${g.durationSec}s</p>
            <button class="slate-btn ${snap.activeGadgetId === g.id ? 'active' : ''}" data-gadget="${g.id}" type="button">
              ${snap.activeGadgetId === g.id ? 'ACTIVE [Q]' : 'SELECT'}
            </button>
          </div>
        `).join('')}
      </div>
    `;
  }

  _renderSettings(snap) {
    const blurOn = snap.motionBlurEnabled !== false;
    return `
      <div class="slate-grid">
        <div class="slate-card highlight">
          <h4>GRAPHICS PRESET</h4>
          <p>Current: <strong>${snap.presetName}</strong></p>
          <div class="slate-btn-row">
            ${['LOW', 'BALANCED', 'HIGH'].map((p) =>
              `<button class="slate-btn ${snap.presetName === p ? 'active' : ''}" data-set-preset="${p}" type="button">${p}</button>`
            ).join('')}
          </div>
        </div>
        <div class="slate-card ${blurOn ? 'highlight' : ''}">
          <h4>SPEED MOTION BLUR</h4>
          <p>GPU-composited radial velocity streaks, turn lean & explosion rim flashes (zero extra WebGL pass).</p>
          <div class="slate-btn-row">
            <button class="slate-btn ${blurOn ? 'active' : ''}" data-toggle-blur="1" type="button">MOTION BLUR: ${blurOn ? 'ON' : 'OFF'}</button>
          </div>
        </div>
        <div class="slate-card">
          <h4>AUDIO SYNTH</h4>
          <p>Web Audio procedural SFX with dynamic EVA muffle.</p>
          <div class="slate-btn-row">
            <button class="slate-btn" data-toggle-mute="1" type="button">${snap.muted ? 'UNMUTE AUDIO' : 'MUTE AUDIO'}</button>
          </div>
        </div>
        <div class="slate-card">
          <h4>KEYBINDS</h4>
          <p><kbd>F</kbd> Grapple · <kbd>G</kbd> Limpet · <kbd>P</kbd> Ping · <kbd>RMB</kbd> ADS · <kbd>B/Alt/MMB</kbd> Wheel · <kbd>C/Ctrl</kbd> Slide</p>
        </div>
        <div class="slate-card">
          <h4>TELEMETRY</h4>
          <p id="settings-perf-txt">${snap.perfLine}</p>
        </div>
      </div>
    `;
  }

  _bindSlateEvents() {
    this.slateRoot.querySelector('#slate-close-btn')?.addEventListener('click', () => {
      this.cb.onToggleSlate?.(false);
    });

    this.slateRoot.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab;
        this.cb.onUiClick?.();
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });

    this._bindSlateBodyEvents();
  }

  _bindSlateBodyEvents() {

    // DEMO LINK events (NO confirm modal — instant arm & DETONATE ALL!)
    this.slateRoot.querySelectorAll('[data-det-all]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof this.cb.onDetonateAll === 'function') {
          this.cb.onDetonateAll();
        } else if (this._lastSnap && Array.isArray(this._lastSnap.limpets)) {
          for (const l of this._lastSnap.limpets) {
            if (l.state === 'stuck' || l.state === 'flying') {
              this.cb.onDetonateLimpet?.(l.id);
            }
          }
        }
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });
    this.slateRoot.querySelectorAll('[data-det-fire]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.detFire;
        this.cb.onDetonateLimpet?.(id);
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });
    this.slateRoot.querySelectorAll('[data-disarm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onDisarmLimpet?.(btn.dataset.disarm);
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });

    // SQUAD events
    this.slateRoot.querySelectorAll('[data-bot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onSquadOrder?.(btn.dataset.bot, btn.dataset.order);
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });

    // SHIP LINK events
    this.slateRoot.querySelectorAll('[data-ship-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onShipPreset?.(btn.dataset.shipPreset);
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });
    this.slateRoot.querySelectorAll('[data-nudge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onShipNudge?.(btn.dataset.nudge, Number(btn.dataset.delta));
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });

    // LOADOUT events
    this.slateRoot.querySelectorAll('[data-weapon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onSelectWeapon?.(btn.dataset.weapon);
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });
    this.slateRoot.querySelectorAll('[data-kit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyLoadoutPreset(btn.dataset.kit, {
          setLoadout: (_slot, wId) => { if (_slot === 'primary') this.cb.onSelectWeapon?.(wId); },
          setGadget: (gId) => this.cb.onSelectGadget?.(gId),
          setPower: (s, sh, g) => this.cb.onShipSetPower?.(s, sh, g),
        });
        this.pushToast(`Equipped ${btn.dataset.kit.toUpperCase()} loadout kit!`);
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });

    // GADGETS events
    this.slateRoot.querySelectorAll('[data-gadget]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onSelectGadget?.(btn.dataset.gadget);
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });

    // SETTINGS events
    this.slateRoot.querySelectorAll('[data-set-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onSetPreset?.(btn.dataset.setPreset);
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });
    this.slateRoot.querySelectorAll('[data-toggle-blur]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onToggleMotionBlur?.();
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });
    this.slateRoot.querySelectorAll('[data-toggle-mute]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onToggleMute?.();
        if (this._lastSnap) this.renderSlate(this._lastSnap, true);
      });
    });
  }
}

function _esc(str) {
  return String(str).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}
