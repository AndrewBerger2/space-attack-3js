/**
 * Space Attack 3JS — Hardware Profile, Hard Spec Caps & Quality Presets
 * Module: 1.2 Performance & Spec Limits / spec-budget.js
 *
 * Pure browser ES module (zero dependencies, zero GC on preset lookups).
 * Target baseline: Windows 11 · AMD Ryzen AI 9 465 · 16 GB RAM (~8 GB free) ·
 * AMD Radeon 880M integrated GPU (shared VRAM) · Browser WebGL2.
 */

export const HARDWARE_PROFILE = Object.freeze({
  os: 'Windows 11',
  cpu: 'AMD Ryzen AI 9 465',
  cpuThreads: 20,
  ramTotalGB: 16,
  ramFreeEstimateGB: 8,
  gpu: 'AMD Radeon 880M (Integrated, Shared VRAM)',
  graphicsApi: 'WebGL2',
  targetTabRamMB: Object.freeze({ min: 180, max: 350 }),
  notes: 'CPU headroom is abundant (20 threads). Main bottlenecks are integrated GPU fillrate, shared memory bandwidth, shader compiles, and draw-call overhead.'
});

export const DEFAULT_PRESET = 'BALANCED';

export const PRESET_ORDER = Object.freeze(['LOW', 'BALANCED', 'HIGH']);

/**
 * Hard project-wide ceilings. No preset or subsystem should exceed these.
 */
export const HARD_CAPS = Object.freeze({
  drawCalls: 120,            // Strict cap: keep frame draw calls < 120
  triangles: 120000,         // Peak visible triangles per frame
  dynamicPointLights: 4,     // Plus 1 directional key + 1 hemisphere fill
  directionalLights: 1,
  hemisphereLights: 1,
  textureSizePx: 512,        // Max albedo/normal/roughness map dimension
  shadowMapMaxPx: 2048,      // Only permitted on HIGH; BALANCED uses 1024
  audioVoices: 16,           // Max simultaneous Web Audio voices
  pixelRatioMin: 0.65,       // Floor for dynamic DPR auto-scaler
  pixelRatioHardMax: 1.5,    // Never render native 2x/3x Retina on iGPU
  estimatedRamWarningMB: 350 // Soft budget ceiling for JS heap + GPU buffers
});

/**
 * Per-system target budgets used by BALANCED (default) to stay safely under HARD_CAPS.
 */
export const SYSTEM_BUDGETS = Object.freeze({
  triangles: Object.freeze({
    playerShipAndCockpit: 12000,
    stationAndInterior: 24000,
    fightersTotal: 14000,      // ~6 fighters x ~2,300 tris
    boardersTotal: 12000,      // ~10 boarders x ~1,200 tris
    asteroidsTotal: 12000,     // Instanced low-poly icosahedrons
    particlesAndTracers: 5000, // Quads / instanced billboards
    skyboxAndStars: 3000,
    headroom: 3000
  }),
  drawCalls: Object.freeze({
    stationAndInterior: 24,
    playerShipAndWeapons: 12,
    fightersInstanced: 14,
    boardersInstanced: 16,
    asteroidsInstanced: 4,
    particlesAndTracers: 8,
    explosionsAndGlows: 10,
    skyboxAndStars: 4,
    shadowPassReserve: 8
  }),
  audioVoices: Object.freeze({
    weaponsAndImpacts: 6,
    explosions: 3,
    thrustersAndAmbience: 3,
    boardersAndAlerts: 4
  })
});

/**
 * Three live quality presets designed for instant switching without page reload.
 * Note: WebGL2 `antialias` is fixed at WebGLRenderer creation time; changing
 * presets at runtime updates DPR, shadows, light/entity/particle caps, and FX flags.
 */
export const QUALITY_PRESETS = Object.freeze({
  LOW: Object.freeze({
    name: 'LOW',
    label: 'Ultra-Light',
    description: 'Maximum FPS headroom for busy combat or battery mode. Shadows off (blob shadows), tight caps.',
    pixelRatioMax: 0.85,
    pixelRatioMin: 0.65,
    enableShadows: false,
    enableBlobShadows: true,
    shadowMapSize: 0,
    maxPointLights: 2,
    maxDirectionalLights: 1,
    maxHemisphereLights: 1,
    maxParticles: 80,
    maxTracers: 24,
    maxExplosions: 4,
    maxFighters: 4,
    maxSoldiers: 6,
    starCount: 600,
    asteroidCount: 12,
    maxTextureSize: 512,
    maxAudioVoices: 10,
    antialias: false,
    targetFps: 60,
    minStableFps: 45,
    enableBloomGlow: false,
    drawCallBudget: 65,
    triangleBudget: 45000
  }),

  BALANCED: Object.freeze({
    name: 'BALANCED',
    label: 'Balanced (Default)',
    description: 'Tuned for Radeon 880M at locked 60 FPS. DPR 1.0, single 1024px key shadow, crisp pooled FX.',
    pixelRatioMax: 1.0,
    pixelRatioMin: 0.65,
    enableShadows: true,
    enableBlobShadows: false,
    shadowMapSize: 1024,
    maxPointLights: 4,
    maxDirectionalLights: 1,
    maxHemisphereLights: 1,
    maxParticles: 180,
    maxTracers: 48,
    maxExplosions: 8,
    maxFighters: 6,
    maxSoldiers: 10,
    starCount: 1200,
    asteroidCount: 24,
    maxTextureSize: 512,
    maxAudioVoices: 16,
    antialias: false,
    targetFps: 60,
    minStableFps: 45,
    enableBloomGlow: false,
    drawCallBudget: 100,
    triangleBudget: 85000
  }),

  HIGH: Object.freeze({
    name: 'HIGH',
    label: 'Crisp',
    description: 'Sharper DPR (up to 1.5x), subtle bloom/glow and AA when hardware sustains ≥55 FPS.',
    pixelRatioMax: 1.5,
    pixelRatioMin: 0.65,
    enableShadows: true,
    enableBlobShadows: false,
    shadowMapSize: 2048,
    maxPointLights: 4,
    maxDirectionalLights: 1,
    maxHemisphereLights: 1,
    maxParticles: 280,
    maxTracers: 80,
    maxExplosions: 12,
    maxFighters: 8,
    maxSoldiers: 14,
    starCount: 2000,
    asteroidCount: 36,
    maxTextureSize: 512,
    maxAudioVoices: 16,
    antialias: true,
    targetFps: 60,
    minStableFps: 55,
    enableBloomGlow: true,
    drawCallBudget: 118,
    triangleBudget: 120000
  })
});

/**
 * Safely resolve a preset by name (case-insensitive).
 * Always returns a frozen preset object (zero allocation).
 * @param {string} [name]
 * @returns {Readonly<typeof QUALITY_PRESETS.BALANCED>}
 */
export function getPreset(name) {
  if (typeof name === 'string') {
    const key = name.trim().toUpperCase();
    if (key in QUALITY_PRESETS) {
      return QUALITY_PRESETS[key];
    }
  }
  return QUALITY_PRESETS[DEFAULT_PRESET];
}

/**
 * Returns the next preset name in LOW -> BALANCED -> HIGH -> LOW order.
 * Useful for KESTREL-9 HUD cycling.
 * @param {string} [currentName]
 * @returns {'LOW' | 'BALANCED' | 'HIGH'}
 */
export function getNextPresetName(currentName) {
  const current = getPreset(currentName).name;
  const idx = PRESET_ORDER.indexOf(current);
  return PRESET_ORDER[(idx + 1) % PRESET_ORDER.length];
}

/**
 * Computes effective clamped DPR for the current display and preset.
 * Handles HIGH preset's Math.min(devicePixelRatio, 1.5) rule safely.
 * @param {string | object} presetOrName
 * @returns {number}
 */
export function getEffectivePixelRatio(presetOrName) {
  const preset = typeof presetOrName === 'string' ? getPreset(presetOrName) : (presetOrName || QUALITY_PRESETS[DEFAULT_PRESET]);
  const deviceDpr = (typeof globalThis !== 'undefined' && Number(globalThis.devicePixelRatio)) || 1;
  const maxDpr = Math.min(preset.pixelRatioMax, HARD_CAPS.pixelRatioHardMax);
  return Math.max(HARD_CAPS.pixelRatioMin, Math.min(deviceDpr, maxDpr));
}

/**
 * Applies renderer-level spec limits from a quality preset.
 * Duck-typed so it works with any Three.js WebGLRenderer version without importing `three`.
 *
 * @param {object} renderer - Three.js WebGLRenderer instance
 * @param {string} [presetName='BALANCED']
 * @param {object} [options]
 * @param {object} [options.keyLight] - Optional directional key light to resize shadowMap cleanly
 * @param {number} [options.pixelRatioOverride] - Optional explicit DPR (clamped to HARD_CAPS)
 * @param {boolean} [options.preferAutoShadowUpdate=true] - Keep shadow map autoUpdate enabled when shadows are on
 * @returns {{ preset: object, appliedPixelRatio: number, shadowsEnabled: boolean, shadowMapSize: number }}
 */
export function applyRendererLimits(renderer, presetName = DEFAULT_PRESET, options = {}) {
  const preset = getPreset(presetName);
  const targetDpr = typeof options.pixelRatioOverride === 'number'
    ? Math.max(HARD_CAPS.pixelRatioMin, Math.min(options.pixelRatioOverride, preset.pixelRatioMax, HARD_CAPS.pixelRatioHardMax))
    : getEffectivePixelRatio(preset);

  if (renderer && typeof renderer.setPixelRatio === 'function') {
    renderer.setPixelRatio(targetDpr);
  }

  if (renderer && renderer.shadowMap) {
    renderer.shadowMap.enabled = preset.enableShadows;
    if (options.preferAutoShadowUpdate !== undefined) {
      renderer.shadowMap.autoUpdate = Boolean(options.preferAutoShadowUpdate) && preset.enableShadows;
    } else {
      renderer.shadowMap.autoUpdate = preset.enableShadows;
    }
    renderer.shadowMap.needsUpdate = preset.enableShadows;
  }

  // Safely resize directional key light shadow map if supplied (avoids stale render targets in shared VRAM)
  const keyLight = options.keyLight;
  if (keyLight && keyLight.shadow && keyLight.shadow.mapSize) {
    keyLight.castShadow = preset.enableShadows;
    if (preset.enableShadows && preset.shadowMapSize > 0) {
      const size = Math.min(preset.shadowMapSize, HARD_CAPS.shadowMapMaxPx);
      const changed = keyLight.shadow.mapSize.x !== size || keyLight.shadow.mapSize.y !== size;
      if (changed) {
        keyLight.shadow.mapSize.set(size, size);
        if (keyLight.shadow.map && typeof keyLight.shadow.map.dispose === 'function') {
          keyLight.shadow.map.dispose();
          keyLight.shadow.map = null;
        }
      }
    } else if (keyLight.shadow.map && typeof keyLight.shadow.map.dispose === 'function') {
      // Free shared VRAM immediately when dropping to LOW
      keyLight.shadow.map.dispose();
      keyLight.shadow.map = null;
    }
  }

  return {
    preset,
    appliedPixelRatio: targetDpr,
    shadowsEnabled: preset.enableShadows,
    shadowMapSize: preset.shadowMapSize
  };
}
