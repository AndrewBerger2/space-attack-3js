/**
 * Space Attack 3JS — Zero-GC Lightweight Runtime Performance Monitor
 * Module: 1.2 Performance & Spec Limits / perf-monitor.js
 *
 * Tracks smoothed FPS, frame ms, draw calls, triangles, active pooled particles,
 * and optional JS heap memory (`performance.memory`, guarded for non-Chromium browsers).
 * Includes an optional Dynamic DPR Auto-Scaler tuned for AMD Radeon 880M integrated GPUs.
 */

import {
  DEFAULT_PRESET,
  HARD_CAPS,
  getPreset,
  getNextPresetName,
  getEffectivePixelRatio,
  applyRendererLimits
} from './spec-budget.js';

const DEFAULT_SAMPLE_COUNT = 60;
const DEFAULT_HUD_INTERVAL_SEC = 0.4;
const MAX_CLAMPED_DT_SEC = 0.25; // Ignore background tab pause spikes
const WARMUP_GRACE_SEC = 1.5;    // Ignore initial shader compile hitches

export class PerfMonitor {
  /**
   * @param {object} [options]
   * @param {string} [options.preset='BALANCED'] - Initial preset name (LOW | BALANCED | HIGH)
   * @param {object} [options.renderer] - Optional Three.js WebGLRenderer reference
   * @param {object} [options.keyLight] - Optional directional key light for shadow map resizing
   * @param {boolean} [options.autoScale=true] - Enable gentle Dynamic DPR Auto-Scaler
   * @param {number} [options.sampleCount=60] - Rolling window length for FPS smoothing
   * @param {number} [options.hudIntervalSec=0.4] - Throttle interval for formatHudLine()
   * @param {number} [options.downFpsThreshold=44] - Step DPR down if smoothed FPS < this
   * @param {number} [options.downHoldSec=3.0] - Seconds below down threshold before stepping down
   * @param {number} [options.upFpsThreshold=58] - Step DPR up if smoothed FPS >= this
   * @param {number} [options.upHoldSec=6.0] - Seconds above up threshold before stepping up
   * @param {number} [options.minPixelRatio=0.65] - Auto-scaler DPR floor
   * @param {number} [options.dprStepDown=0.1] - Gentle step down size
   * @param {number} [options.dprStepUp=0.05] - Conservative step up size (prevents oscillation)
   * @param {boolean} [options.visible=false] - Initial corner overlay visibility toggle state
   * @param {function} [options.onDprChange] - Callback: (newDpr, direction, monitor) => void
   * @param {function} [options.onPresetChange] - Callback: (preset, monitor) => void
   */
  constructor(options = {}) {
    this._renderer = options.renderer || null;
    this._keyLight = options.keyLight || null;

    this._preset = getPreset(options.preset || DEFAULT_PRESET);
    this._maxPixelRatio = getEffectivePixelRatio(this._preset);
    this._minPixelRatio = Math.max(HARD_CAPS.pixelRatioMin, options.minPixelRatio ?? HARD_CAPS.pixelRatioMin);
    this._currentPixelRatio = this._maxPixelRatio;

    // Auto-scaler configuration
    this._autoScaleEnabled = options.autoScale !== false;
    this._downFpsThreshold = options.downFpsThreshold ?? 44;
    this._downHoldSec = options.downHoldSec ?? 3.0;
    this._upFpsThreshold = options.upFpsThreshold ?? 58;
    this._upHoldSec = options.upHoldSec ?? 6.0;
    this._dprStepDown = options.dprStepDown ?? 0.1;
    this._dprStepUp = options.dprStepUp ?? 0.05;

    // Callbacks (optional hooks for KESTREL-9)
    this._onDprChange = typeof options.onDprChange === 'function' ? options.onDprChange : null;
    this._onPresetChange = typeof options.onPresetChange === 'function' ? options.onPresetChange : null;

    // Pre-allocated rolling ring buffer (zero GC per frame)
    this._sampleCount = Math.max(10, options.sampleCount | 0 || DEFAULT_SAMPLE_COUNT);
    this._frameMsBuffer = new Float32Array(this._sampleCount);
    this._bufferIndex = 0;
    this._samplesFilled = 0;
    this._bufferSumMs = 0;

    // Timing & scaler timers
    this._warmupTimer = 0;
    this._lowFpsTimer = 0;
    this._highFpsTimer = 0;
    this._hudIntervalSec = options.hudIntervalSec ?? DEFAULT_HUD_INTERVAL_SEC;
    this._hudTimer = this._hudIntervalSec; // Build string on first call
    this._memPollTimer = 1.0;

    // Live numeric telemetry (mutated in place, zero object allocations)
    this.fps = 60;
    this.frameMs = 16.67;
    this.lastFrameMs = 16.67;
    this.drawCalls = 0;
    this.triangles = 0;
    this.geometries = 0;
    this.textures = 0;
    this.activeParticles = 0;
    this.heapUsedMB = null;
    this.heapLimitMB = null;
    this.budgetStatus = 'OK'; // 'OK' | 'WARN' | 'OVER'
    this.visible = Boolean(options.visible);

    // Cached strings (rebuilt only every hudIntervalSec)
    this._cachedHudLine = '';
    this._cachedCornerBadge = '';
    this._hudDirty = true;

    // Reusable snapshot object (zero GC for callers)
    this._snapshot = {
      presetName: this._preset.name,
      presetLabel: this._preset.label,
      fps: 60,
      frameMs: 16.67,
      drawCalls: 0,
      drawCallBudget: this._preset.drawCallBudget,
      triangles: 0,
      triangleBudget: this._preset.triangleBudget,
      geometries: 0,
      textures: 0,
      activeParticles: 0,
      maxParticles: this._preset.maxParticles,
      heapUsedMB: null,
      heapLimitMB: null,
      pixelRatio: this._currentPixelRatio,
      autoScaleEnabled: this._autoScaleEnabled,
      budgetStatus: 'OK',
      visible: this.visible
    };

    // Detect optional Chromium performance.memory once
    this._hasMemoryApi = Boolean(
      typeof performance !== 'undefined' &&
      performance &&
      performance.memory &&
      typeof performance.memory.usedJSHeapSize === 'number'
    );
  }

  get preset() {
    return this._preset;
  }

  get currentPixelRatio() {
    return this._currentPixelRatio;
  }

  get autoScaleEnabled() {
    return this._autoScaleEnabled;
  }

  setRenderer(renderer, keyLight = this._keyLight) {
    this._renderer = renderer || null;
    this._keyLight = keyLight || null;
  }

  setParticleCount(count) {
    this.activeParticles = count | 0;
  }

  setAutoScale(enabled) {
    this._autoScaleEnabled = Boolean(enabled);
    this._lowFpsTimer = 0;
    this._highFpsTimer = 0;
    this._hudDirty = true;
  }

  setOnDprChange(cb) {
    this._onDprChange = typeof cb === 'function' ? cb : null;
  }

  setOnPresetChange(cb) {
    this._onPresetChange = typeof cb === 'function' ? cb : null;
  }

  /**
   * Toggle corner overlay visibility flag (for KESTREL-9 corner button or F3 key).
   * @returns {boolean} New visibility state
   */
  toggleVisible() {
    this.visible = !this.visible;
    this._hudDirty = true;
    return this.visible;
  }

  /**
   * Switch live quality preset and apply limits to attached renderer.
   * @param {string} presetName - 'LOW' | 'BALANCED' | 'HIGH'
   * @param {object} [renderer] - Optional renderer override
   * @returns {object} Active frozen preset
   */
  setPreset(presetName, renderer = this._renderer) {
    if (renderer) this._renderer = renderer;
    const result = applyRendererLimits(this._renderer, presetName, { keyLight: this._keyLight });
    this._preset = result.preset;
    this._maxPixelRatio = getEffectivePixelRatio(this._preset);
    this._currentPixelRatio = result.appliedPixelRatio;

    // Reset scaler & warmup so new shadow/shader setup doesn't immediately downscale
    this._warmupTimer = 0;
    this._lowFpsTimer = 0;
    this._highFpsTimer = 0;
    this._hudDirty = true;

    if (this._onPresetChange) {
      this._onPresetChange(this._preset, this);
    }
    return this._preset;
  }

  /**
   * Cycle preset LOW -> BALANCED -> HIGH -> LOW (hook for KESTREL-9 UI button).
   * @param {object} [renderer]
   * @returns {object} New active preset
   */
  cyclePreset(renderer = this._renderer) {
    return this.setPreset(getNextPresetName(this._preset.name), renderer);
  }

  /**
   * Per-frame zero-GC update. Call once per animation frame after `renderer.render(...)`.
   *
   * @param {number} dtSeconds - Delta time in seconds (from clock.getDelta() or performance.now diff)
   * @param {object} [renderer] - Optional renderer override (reads renderer.info.render & .memory)
   * @param {number} [activeParticles] - Optional current pooled particle count
   */
  update(dtSeconds, renderer = this._renderer, activeParticles) {
    // Guard invalid or tab-resume dt spikes
    let dt = dtSeconds;
    if (!(dt > 0)) dt = 0.01667;
    if (dt > MAX_CLAMPED_DT_SEC) dt = MAX_CLAMPED_DT_SEC;

    const frameMs = dt * 1000;
    this.lastFrameMs = frameMs;

    // Update rolling ring buffer in O(1) with zero allocation
    if (this._samplesFilled < this._sampleCount) {
      this._frameMsBuffer[this._bufferIndex] = frameMs;
      this._bufferSumMs += frameMs;
      this._samplesFilled++;
    } else {
      this._bufferSumMs -= this._frameMsBuffer[this._bufferIndex];
      this._frameMsBuffer[this._bufferIndex] = frameMs;
      this._bufferSumMs += frameMs;
    }
    this._bufferIndex++;
    if (this._bufferIndex >= this._sampleCount) this._bufferIndex = 0;

    // Guard floating-point drift on buffer sum periodically
    if (this._bufferIndex === 0 && this._samplesFilled === this._sampleCount) {
      let sum = 0;
      for (let i = 0; i < this._sampleCount; i++) sum += this._frameMsBuffer[i];
      this._bufferSumMs = sum;
    }

    const avgMs = this._bufferSumMs / this._samplesFilled;
    this.frameMs = avgMs;
    this.fps = avgMs > 0.001 ? 1000 / avgMs : 60;

    // Read renderer stats without creating intermediate objects
    const targetRenderer = renderer || this._renderer;
    if (targetRenderer && targetRenderer.info) {
      const renderInfo = targetRenderer.info.render;
      if (renderInfo) {
        this.drawCalls = renderInfo.calls | 0;
        this.triangles = renderInfo.triangles | 0;
      }
      const memInfo = targetRenderer.info.memory;
      if (memInfo) {
        this.geometries = memInfo.geometries | 0;
        this.textures = memInfo.textures | 0;
      }
    }

    if (activeParticles !== undefined) {
      this.activeParticles = activeParticles | 0;
    }

    // Budget status evaluation
    if (this.drawCalls >= HARD_CAPS.drawCalls || this.triangles > this._preset.triangleBudget) {
      this.budgetStatus = 'OVER';
    } else if (this.drawCalls > this._preset.drawCallBudget || this.activeParticles > this._preset.maxParticles) {
      this.budgetStatus = 'WARN';
    } else {
      this.budgetStatus = 'OK';
    }

    // Poll optional Chromium heap memory once per second (no point reading every frame)
    if (this._hasMemoryApi) {
      this._memPollTimer += dt;
      if (this._memPollTimer >= 1.0) {
        this._memPollTimer = 0;
        const mem = performance.memory;
        this.heapUsedMB = mem.usedJSHeapSize / 1048576;
        this.heapLimitMB = mem.jsHeapSizeLimit / 1048576;
      }
    }

    // Optional Dynamic DPR Auto-Scaler
    this._warmupTimer += dt;
    if (this._autoScaleEnabled && this._warmupTimer >= WARMUP_GRACE_SEC && this._samplesFilled >= 20) {
      this._stepAutoScaler(dt, targetRenderer);
    }

    // Advance HUD formatting throttle timer
    this._hudTimer += dt;
    if (this._hudTimer >= this._hudIntervalSec) {
      this._hudDirty = true;
    }
  }

  _stepAutoScaler(dt, targetRenderer) {
    if (this.fps < this._downFpsThreshold && this._currentPixelRatio > this._minPixelRatio + 0.001) {
      this._highFpsTimer = 0;
      this._lowFpsTimer += dt;
      if (this._lowFpsTimer >= this._downHoldSec) {
        const nextDpr = Math.max(this._minPixelRatio, Math.round((this._currentPixelRatio - this._dprStepDown) * 100) / 100);
        if (nextDpr < this._currentPixelRatio) {
          this._applyPixelRatio(nextDpr, 'down', targetRenderer);
        }
        this._lowFpsTimer = 0;
      }
    } else if (this.fps >= this._upFpsThreshold && this._currentPixelRatio < this._maxPixelRatio - 0.001) {
      this._lowFpsTimer = 0;
      this._highFpsTimer += dt;
      if (this._highFpsTimer >= this._upHoldSec) {
        const nextDpr = Math.min(this._maxPixelRatio, Math.round((this._currentPixelRatio + this._dprStepUp) * 100) / 100);
        if (nextDpr > this._currentPixelRatio) {
          this._applyPixelRatio(nextDpr, 'up', targetRenderer);
        }
        this._highFpsTimer = 0;
      }
    } else {
      // Hysteresis decay keeps timers calm during brief one-frame spikes
      this._lowFpsTimer = this._lowFpsTimer > dt ? this._lowFpsTimer - dt * 0.5 : 0;
      this._highFpsTimer = this._highFpsTimer > dt ? this._highFpsTimer - dt * 0.5 : 0;
    }
  }

  _applyPixelRatio(nextDpr, direction, targetRenderer) {
    this._currentPixelRatio = nextDpr;
    if (targetRenderer && typeof targetRenderer.setPixelRatio === 'function') {
      targetRenderer.setPixelRatio(nextDpr);
    }
    this._hudDirty = true;
    if (this._onDprChange) {
      this._onDprChange(nextDpr, direction, this);
    }
  }

  /**
   * Compact single-line HUD readout.
   * Rebuilt at most once every `hudIntervalSec` (default 0.4s) to eliminate per-frame string GC.
   *
   * @param {boolean} [force=false] - Bypass throttle and rebuild immediately
   * @returns {string}
   */
  formatHudLine(force = false) {
    if (!force && !this._hudDirty && this._cachedHudLine) {
      return this._cachedHudLine;
    }

    const fpsRounded = Math.round(this.fps);
    const msStr = this.frameMs.toFixed(1);
    const triK = (this.triangles * 0.001).toFixed(1);
    const dprStr = this._currentPixelRatio.toFixed(2);
    const flag = this.budgetStatus === 'OVER' ? ' !' : (this.budgetStatus === 'WARN' ? ' *' : '');
    const autoFlag = this._autoScaleEnabled ? 'A' : '';
    const memPart = this.heapUsedMB !== null ? ` · ${Math.round(this.heapUsedMB)}MB` : '';

    this._cachedHudLine =
      `${fpsRounded} FPS · ${msStr}ms · DC ${this.drawCalls}/${this._preset.drawCallBudget}${flag}` +
      ` · ${triK}kΔ · P ${this.activeParticles}/${this._preset.maxParticles}` +
      `${memPart} · [${this._preset.name}] DPR ${dprStr}${autoFlag}`;

    this._cachedCornerBadge = `${fpsRounded} FPS · ${this._preset.name}`;
    this._hudTimer = 0;
    this._hudDirty = false;
    return this._cachedHudLine;
  }

  /**
   * Ultra-compact corner toggle string for KESTREL-9 minimized state.
   * Shares the same 0.4s throttle as formatHudLine().
   * @param {boolean} [force=false]
   * @returns {string}
   */
  formatCornerBadge(force = false) {
    if (force || this._hudDirty || !this._cachedCornerBadge) {
      this.formatHudLine(force);
    }
    return this._cachedCornerBadge;
  }

  /**
   * Returns a reused snapshot object (zero GC) with current metrics.
   * Do not store references across frames expecting immutability; copy fields if needed.
   * @param {object} [target] - Optional caller-owned object to populate
   * @returns {object}
   */
  getSnapshot(target = this._snapshot) {
    target.presetName = this._preset.name;
    target.presetLabel = this._preset.label;
    target.fps = this.fps;
    target.frameMs = this.frameMs;
    target.drawCalls = this.drawCalls;
    target.drawCallBudget = this._preset.drawCallBudget;
    target.triangles = this.triangles;
    target.triangleBudget = this._preset.triangleBudget;
    target.geometries = this.geometries;
    target.textures = this.textures;
    target.activeParticles = this.activeParticles;
    target.maxParticles = this._preset.maxParticles;
    target.heapUsedMB = this.heapUsedMB;
    target.heapLimitMB = this.heapLimitMB;
    target.pixelRatio = this._currentPixelRatio;
    target.autoScaleEnabled = this._autoScaleEnabled;
    target.budgetStatus = this.budgetStatus;
    target.visible = this.visible;
    return target;
  }

  /**
   * Resets rolling samples and auto-scaler timers (e.g., on level restart or hangar swap).
   */
  reset() {
    this._frameMsBuffer.fill(0);
    this._bufferIndex = 0;
    this._samplesFilled = 0;
    this._bufferSumMs = 0;
    this._warmupTimer = 0;
    this._lowFpsTimer = 0;
    this._highFpsTimer = 0;
    this._hudTimer = this._hudIntervalSec;
    this._hudDirty = true;
  }
}
