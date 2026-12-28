/**
 * Space Attack 3JS — Engine Loop & WebGL2 Renderer Manager
 * Module: 1.6 Game Mechanics / engine-loop.js
 *
 * Sets up THREE.WebGLRenderer with ACESFilmicToneMapping, context loss/restore
 * recovery, ResizeObserver, fixed-cap dt (<= 0.05s), Pause state, pointer lock
 * helpers, and live PerfMonitor + graphics preset switching.
 */

import * as THREE from '../vendor/three.module.js';
import { THREE_CONFIG } from '../1.1 Universal Contracts/constants.js';
import {
  DEFAULT_PRESET,
  getPreset,
  applyRendererLimits,
} from '../1.2 Performance & Spec Limits/spec-budget.js';
import { PerfMonitor } from '../1.2 Performance & Spec Limits/perf-monitor.js';

export class EngineLoop {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} [options]
   * @param {string} [options.initialPreset='BALANCED']
   * @param {(locked: boolean) => void} [options.onPointerLockChange]
   * @param {(preset: object) => void} [options.onPresetChange]
   */
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.preset = getPreset(options.initialPreset || DEFAULT_PRESET);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#070917');

    this.camera = new THREE.PerspectiveCamera(
      THREE_CONFIG.fov,
      Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
      THREE_CONFIG.near,
      THREE_CONFIG.far
    );
    this.camera.rotation.order = 'YXZ';

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: Boolean(this.preset.antialias),
      powerPreference: THREE_CONFIG.powerPreference,
      alpha: false,
      stencil: false,
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = THREE_CONFIG.toneMappingExposure;
    if ('SRGBColorSpace' in THREE) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    if (this.renderer.shadowMap) {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    this._keyLight = null;
    applyRendererLimits(this.renderer, this.preset.name, { keyLight: this._keyLight });

    this.perfMonitor = new PerfMonitor({
      preset: this.preset.name,
      renderer: this.renderer,
      autoScale: true,
      onPresetChange: (p) => {
        this.preset = p;
        if (this._onPresetChange) this._onPresetChange(p);
      },
    });

    this._onPointerLockChange = options.onPointerLockChange || null;
    this._onPresetChange = options.onPresetChange || null;
    this._tickFn = null;
    this._rafId = 0;
    this._running = false;
    this._paused = false;
    this._contextLost = false;
    this._lastTimeMs = 0;
    this._elapsedSec = 0;
    this.pointerLocked = false;

    this._handleResize = this._resize.bind(this);
    this._handlePointerLockChange = () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this._onPointerLockChange) this._onPointerLockChange(this.pointerLocked);
    };
    this._handleContextLost = (e) => {
      e.preventDefault();
      this._contextLost = true;
    };
    this._handleContextRestored = () => {
      this._contextLost = false;
      this._resize();
      if (this.renderer.shadowMap) this.renderer.shadowMap.needsUpdate = true;
    };

    window.addEventListener('resize', this._handleResize);
    document.addEventListener('pointerlockchange', this._handlePointerLockChange);
    this.canvas.addEventListener('webglcontextlost', this._handleContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this._handleContextRestored, false);

    this._resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this._resize());
      this._resizeObserver.observe(document.documentElement);
    }

    this._resize();
  }

  attachKeyLight(keyLight) {
    this._keyLight = keyLight || null;
    this.perfMonitor.setRenderer(this.renderer, this._keyLight);
    applyRendererLimits(this.renderer, this.preset.name, { keyLight: this._keyLight });
  }

  setPreset(presetName) {
    this.preset = this.perfMonitor.setPreset(presetName, this.renderer);
    this._resize();
    return this.preset;
  }

  setPaused(paused) {
    this._paused = Boolean(paused);
    if (!this._paused) {
      this._lastTimeMs = performance.now();
    }
  }

  isPaused() {
    return this._paused;
  }

  requestPointerLock() {
    if (!this.canvas || typeof this.canvas.requestPointerLock !== 'function') return;
    if (document.pointerLockElement === this.canvas) return;
    try {
      const res = this.canvas.requestPointerLock();
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } catch {
      // Ignored if browser blocks gestureless lock
    }
  }

  exitPointerLock() {
    if (typeof document.exitPointerLock === 'function' && document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch {
        // Safe no-op
      }
    }
  }

  _resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  start(tickFn) {
    this._tickFn = tickFn;
    if (this._running) return;
    this._running = true;
    this._lastTimeMs = performance.now();

    const frame = (nowMs) => {
      if (!this._running) return;
      this._rafId = requestAnimationFrame(frame);
      if (this._contextLost) return;

      const rawDt = (nowMs - this._lastTimeMs) * 0.001;
      this._lastTimeMs = nowMs;
      const dt = Math.min(THREE_CONFIG.maxDelta, Math.max(0.001, rawDt));

      if (!this._paused) {
        this._elapsedSec += dt;
      }

      if (this._tickFn) {
        this._tickFn(dt, this._elapsedSec, this._paused);
      }

      this.renderer.render(this.scene, this.camera);
      this.perfMonitor.update(rawDt, this.renderer);
    };

    this._rafId = requestAnimationFrame(frame);
  }

  stop() {
    this._running = false;
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
  }

  dispose() {
    this.stop();
    window.removeEventListener('resize', this._handleResize);
    document.removeEventListener('pointerlockchange', this._handlePointerLockChange);
    this.canvas.removeEventListener('webglcontextlost', this._handleContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this._handleContextRestored, false);
    if (this._resizeObserver) this._resizeObserver.disconnect();
    this.renderer.dispose();
  }
}
