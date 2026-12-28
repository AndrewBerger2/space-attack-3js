/**
 * Space Attack 3JS — Environmental Life & Deep-Space Motion System
 * Module: 1.7 Features & Loadouts / world-life.js
 *
 * Brings zero-G space and the hangar threshold alive at <= 3 draw calls TOTAL,
 * with 0 KB external textures, zero per-frame allocations (Zero-GC), and
 * Radeon 880M friendly GPU-driven animation:
 *
 *   Draw Call 1 — Ionized space dust / micro-sparks (Points, GPU box-wrapped around anchor)
 *                 Gives instant visceral sense of speed & parallax in zero-G space.
 *   Draw Call 2 — Pulsing orbital hazard beacons (InstancedMesh, launch gate + nav buoys + hyperdrive)
 *                 GPU-pulsed aviation strobes framing sightlines & exit corridor.
 *   Draw Call 3 — Distant faint tracer skirmishes & capital light flickers (InstancedMesh, crossed quads)
 *                 Far-horizon Vanguard vs. Syndicate fleet combat for grand cinematic scale.
 */

import * as THREE from '../vendor/three.module.js';
import { PALETTE, WORLD } from '../1.1 Universal Contracts/constants.js';
import { getPreset } from '../1.2 Performance & Spec Limits/spec-budget.js';

// ---------------------------------------------------------------------------
// Seeded PRNG (deterministic scenic composition, zero Math.random variance)
// ---------------------------------------------------------------------------
function makeRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getDustCount(preset) {
  const name = preset && preset.name ? String(preset.name).toUpperCase() : 'BALANCED';
  if (name === 'LOW') return 96;
  if (name === 'HIGH') return 280;
  return 180;
}

function getSkirmishCount(preset) {
  const name = preset && preset.name ? String(preset.name).toUpperCase() : 'BALANCED';
  if (name === 'LOW') return 24;
  if (name === 'HIGH') return 56;
  return 40;
}

const MAX_DUST = 280;
const MAX_SKIRMISH = 56;
const DUST_BOX_W = 68.0;
const DUST_BOX_H = 36.0;
const DUST_BOX_D = 68.0;

// ---------------------------------------------------------------------------
// Draw Call #1 Shaders — Ionized Space Dust / Micro-Sparks
// ---------------------------------------------------------------------------
const DUST_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aDrift;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;

  uniform float uTime;
  uniform vec3 uAnchor;
  uniform vec3 uBoxSize;
  uniform vec3 uHalfBox;
  uniform float uSpeed01;
  uniform float uEvaMix;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    // Seamless GPU wrap around player/ship anchor (zero CPU buffer uploads!)
    vec3 rel = position - uAnchor + aDrift * uTime;
    vec3 wrapped = mod(rel + uHalfBox, uBoxSize) - uHalfBox;
    vec3 worldPos = uAnchor + wrapped;

    vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
    float dist = max(1.0, -mvPos.z);

    // Smoothly fade near box outer walls so motes never pop in/out
    vec3 edge = abs(wrapped) / uHalfBox;
    float edgeFade = 1.0 - smoothstep(0.62, 1.0, max(max(edge.x, edge.y), edge.z));
    // Fade slightly when very close to camera lens so motes never clip full-screen
    float nearFade = smoothstep(0.8, 3.2, dist);

    // Subtle organic twinkle
    float twinkle = 0.68 + 0.32 * sin(uTime * (1.2 + aPhase * 1.4) + aPhase * 6.28318);

    // Brighter & slightly larger when flying fast in EVA/Viper-Mk4
    float speedBoost = mix(0.82, 1.48, uSpeed01);
    float modeAlpha = mix(0.24, 0.88, uEvaMix);

    vColor = mix(aColor, vec3(0.88, 0.96, 1.0), uSpeed01 * 0.32);
    vAlpha = edgeFade * nearFade * twinkle * modeAlpha * mix(0.75, 1.25, uSpeed01);

    float pxSize = (aSize * speedBoost * 24.0 / dist) * uPixelRatio;
    gl_PointSize = clamp(pxSize, 1.25, 6.5);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const DUST_FRAG = /* glsl */ `
  precision highp float;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c) * 2.0;
    if (d > 1.0) discard;

    float core = pow(1.0 - d, 2.2);
    float alpha = core * vAlpha;
    if (alpha < 0.01) discard;

    gl_FragColor = vec4(vColor * (0.9 + core * 0.7), alpha);
  }
`;

// ---------------------------------------------------------------------------
// Draw Call #2 Shaders — Pulsing Orbital Hazard Beacons
// ---------------------------------------------------------------------------
const BEACON_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aColor;
  attribute float aPhase;
  attribute float aRate;

  uniform float uTime;

  varying vec3 vColor;
  varying float vPulse;

  void main() {
    // Crisp aviation strobe curve: subtle idle glow + sharp periodic flash
    float cyc = fract(uTime * aRate + aPhase);
    float flash = pow(max(0.0, 1.0 - abs(cyc - 0.14) / 0.14), 2.4);
    float breath = 0.25 + 0.15 * sin(uTime * 2.1 + aPhase * 6.28318);
    float pulse = breath + flash * 1.15;

    // Subtle physical swell on peak flash
    vec3 localPos = position * (0.85 + flash * 0.58);
    vec4 worldPos = instanceMatrix * vec4(localPos, 1.0);

    vColor = aColor;
    vPulse = pulse;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const BEACON_FRAG = /* glsl */ `
  precision highp float;

  varying vec3 vColor;
  varying float vPulse;

  void main() {
    // Bright slightly white-hot center tint during peak strobe
    vec3 col = mix(vColor, vec3(1.0), clamp((vPulse - 0.65) * 0.65, 0.0, 0.65));
    gl_FragColor = vec4(col * vPulse, clamp(vPulse * 0.85, 0.0, 1.0));
  }
`;

// ---------------------------------------------------------------------------
// Draw Call #3 Shaders — Distant Tracer Skirmishes & Capital Light Flickers
// ---------------------------------------------------------------------------
const SKIRMISH_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aOrigin;
  attribute vec3 aDir;
  attribute vec3 aColor;
  attribute float aSpeed;
  attribute float aPhase;
  attribute float aPeriod;
  attribute float aLength;
  attribute float aWidth;
  attribute float aKind; // 0.0 = tracer volley, 1.0 = distant capital light flicker

  uniform float uTime;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;

  void main() {
    float cyc = fract(uTime / max(0.5, aPeriod) + aPhase);
    vec3 center = aOrigin;
    float alpha = 0.0;
    float len = aLength;
    float wid = aWidth;

    if (aKind < 0.5) {
      // Faint distant dogfight tracer streak moving across horizon flank
      float activeWindow = 0.34;
      float tNorm = cyc / activeWindow;
      if (tNorm <= 1.0) {
        center = aOrigin + aDir * (tNorm * aSpeed * aPeriod * activeWindow);
        alpha = smoothstep(0.0, 0.12, tNorm) * (1.0 - smoothstep(0.75, 1.0, tNorm)) * 0.68;
      }
    } else {
      // Faint distant capital broadside / shield impact flicker
      float flareWindow = 0.18;
      float tNorm = cyc / flareWindow;
      if (tNorm <= 1.0) {
        float burst = smoothstep(0.0, 0.18, tNorm) * exp(-tNorm * 3.8);
        alpha = burst * 0.58;
        float swell = 0.65 + burst * 1.15;
        len = aLength * swell;
        wid = aWidth * swell;
      }
    }

    // Build right-handed orthonormal basis along aDir so crossed quads always orient cleanly
    vec3 fwd = normalize(aDir);
    vec3 upRef = abs(fwd.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    vec3 right = normalize(cross(upRef, fwd));
    vec3 up = cross(fwd, right);

    vec3 worldPos = center
      + right * (position.x * wid)
      + up    * (position.y * wid)
      + fwd   * (position.z * len);

    vUv = uv;
    vColor = aColor;
    vAlpha = alpha;
    vKind = aKind;

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const SKIRMISH_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;

  void main() {
    if (vAlpha < 0.01) discard;

    vec2 p = vUv - vec2(0.5);
    float intensity;

    if (vKind < 0.5) {
      // Elongated laser streak: soft tapered ends, crisp hot spine
      float across = 1.0 - smoothstep(0.0, 0.5, abs(p.y));
      float along = 1.0 - smoothstep(0.0, 0.5, abs(p.x));
      intensity = pow(across, 2.0) * smoothstep(0.0, 0.35, along);
    } else {
      // Soft radial distant capital flash / flak puff
      float r = clamp(length(p) * 2.0, 0.0, 1.0);
      intensity = pow(1.0 - r, 2.6);
    }

    float outA = intensity * vAlpha;
    if (outA < 0.01) discard;

    vec3 col = mix(vColor, vec3(1.0), intensity * 0.45);
    gl_FragColor = vec4(col * (0.85 + intensity * 0.75), outA);
  }
`;

// ---------------------------------------------------------------------------
// Crossed-quad helper (4 tris, 8 verts, crisp from every view angle)
// ---------------------------------------------------------------------------
function buildCrossedStreakGeometry() {
  const positions = new Float32Array([
    // Horizontal quad (XZ plane)
    -0.5, 0.0, -0.5,
     0.5, 0.0, -0.5,
     0.5, 0.0,  0.5,
    -0.5, 0.0,  0.5,
    // Vertical quad (YZ plane)
     0.0, -0.5, -0.5,
     0.0,  0.5, -0.5,
     0.0,  0.5,  0.5,
     0.0, -0.5,  0.5,
  ]);
  const uvs = new Float32Array([
    0, 0,
    0, 1,
    1, 1,
    1, 0,
    0, 0,
    0, 1,
    1, 1,
    1, 0,
  ]);
  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

// ---------------------------------------------------------------------------
// WorldLifeSystem (<= 3 draw calls, Zero-GC update)
// ---------------------------------------------------------------------------
export class WorldLifeSystem {
  /**
   * @param {THREE.Scene} scene
   * @param {object|string} [preset='BALANCED']
   */
  constructor(scene, preset = 'BALANCED') {
    this._scene = scene;
    this._preset = typeof preset === 'string' ? getPreset(preset) : (preset || getPreset('BALANCED'));
    this._disposed = false;
    this._elapsed = 0;
    this._evaMix = 0;
    this._speed01 = 0;

    // Pre-allocated scratch helpers (zero GC inside update!)
    this._anchor = new THREE.Vector3(0, 2, 0);
    this._vel = new THREE.Vector3();

    this._dustPoints = null;
    this._dustMat = null;
    this._beaconMesh = null;
    this._beaconMat = null;
    this._skirmishMesh = null;
    this._skirmishMat = null;

    this._buildSpaceDust();
    this._buildHazardBeacons();
    this._buildDistantSkirmishes();
    this.setPreset(this._preset);
  }

  // -------------------------------------------------------------------------
  // Public Lifecycle API
  // -------------------------------------------------------------------------

  /**
   * Updates GPU uniforms only — zero JS allocations, zero matrix/buffer uploads.
   * @param {number} dt - Frame delta seconds
   * @param {number} [t] - Elapsed match time seconds (accumulates dt if omitted)
   * @param {THREE.Vector3|number[]|object} [anchorPos] - Player or Viper-Mk4 world position
   * @param {THREE.Vector3|number[]|object} [playerVel] - Player or Viper-Mk4 world velocity
   * @param {boolean} [isEVA=false] - True when outside pressurized hangar (EVA or piloting)
   */
  update(dt, t, anchorPos, playerVel, isEVA = false) {
    if (this._disposed) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0.016;
    if (Number.isFinite(t)) {
      this._elapsed = t;
    } else {
      this._elapsed += safeDt;
    }

    // Safely unpack anchorPos without allocating
    if (anchorPos) {
      if (Array.isArray(anchorPos)) {
        this._anchor.set(anchorPos[0] || 0, anchorPos[1] || 0, anchorPos[2] || 0);
      } else if (typeof anchorPos.x === 'number') {
        this._anchor.set(anchorPos.x, anchorPos.y, anchorPos.z);
      }
    }

    // Safely unpack playerVel & compute normalized speed for subtle streak brightening
    let speedSq = 0;
    if (playerVel) {
      if (Array.isArray(playerVel)) {
        const vx = playerVel[0] || 0;
        const vy = playerVel[1] || 0;
        const vz = playerVel[2] || 0;
        this._vel.set(vx, vy, vz);
        speedSq = vx * vx + vy * vy + vz * vz;
      } else if (typeof playerVel.x === 'number') {
        this._vel.set(playerVel.x, playerVel.y, playerVel.z);
        speedSq = playerVel.x * playerVel.x + playerVel.y * playerVel.y + playerVel.z * playerVel.z;
      }
    } else {
      this._vel.set(0, 0, 0);
    }

    const rawSpeed01 = Math.min(1.0, Math.sqrt(speedSq) / 38.0);
    const blend = Math.min(1.0, safeDt * 6.0);
    this._speed01 += (rawSpeed01 - this._speed01) * blend;

    const targetEva = isEVA ? 1.0 : 0.0;
    this._evaMix += (targetEva - this._evaMix) * Math.min(1.0, safeDt * 3.5);

    const time = this._elapsed;

    // Update uniforms (tiny scalar writes, zero draw-call rebuild)
    if (this._dustMat) {
      this._dustMat.uniforms.uTime.value = time;
      this._dustMat.uniforms.uAnchor.value.copy(this._anchor);
      this._dustMat.uniforms.uSpeed01.value = this._speed01;
      this._dustMat.uniforms.uEvaMix.value = this._evaMix;
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
      this._dustMat.uniforms.uPixelRatio.value = dpr;
    }

    if (this._beaconMat) {
      this._beaconMat.uniforms.uTime.value = time;
    }

    if (this._skirmishMat) {
      this._skirmishMat.uniforms.uTime.value = time;
    }
  }

  /**
   * Adjusts active particle/skirmish counts smoothly when switching quality presets.
   * Zero shader recompiles, zero buffer reallocations.
   * @param {object|string} preset
   */
  setPreset(preset) {
    if (this._disposed) return;
    this._preset = typeof preset === 'string' ? getPreset(preset) : (preset || this._preset);

    if (this._dustPoints) {
      this._dustPoints.geometry.setDrawRange(0, getDustCount(this._preset));
    }
    if (this._skirmishMesh) {
      this._skirmishMesh.count = getSkirmishCount(this._preset);
    }
  }

  /**
   * Resets dynamic smoothing timers cleanly on match restart (Zero-GC).
   */
  reset() {
    this._elapsed = 0;
    this._evaMix = 0;
    this._speed01 = 0;
    this._anchor.set(0, 2, 0);
    this._vel.set(0, 0, 0);

    if (this._dustMat) {
      this._dustMat.uniforms.uTime.value = 0;
      this._dustMat.uniforms.uAnchor.value.copy(this._anchor);
      this._dustMat.uniforms.uSpeed01.value = 0;
      this._dustMat.uniforms.uEvaMix.value = 0;
    }
    if (this._beaconMat) {
      this._beaconMat.uniforms.uTime.value = 0;
    }
    if (this._skirmishMat) {
      this._skirmishMat.uniforms.uTime.value = 0;
    }
  }

  /**
   * Returns active draw calls contributed by this system (always <= 3).
   * @returns {number}
   */
  getDrawCallCount() {
    if (this._disposed) return 0;
    let count = 0;
    if (this._dustPoints && this._dustPoints.visible) count++;
    if (this._beaconMesh && this._beaconMesh.visible) count++;
    if (this._skirmishMesh && this._skirmishMesh.visible) count++;
    return count;
  }

  /**
   * Removes all 3 objects from scene and frees GPU geometries/materials.
   */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;

    const removeAndFree = (obj) => {
      if (!obj) return;
      if (obj.parent) obj.parent.remove(obj);
      if (obj.geometry && typeof obj.geometry.dispose === 'function') {
        obj.geometry.dispose();
      }
      if (obj.material && typeof obj.material.dispose === 'function') {
        obj.material.dispose();
      }
    };

    removeAndFree(this._dustPoints);
    removeAndFree(this._beaconMesh);
    removeAndFree(this._skirmishMesh);

    this._dustPoints = null;
    this._dustMat = null;
    this._beaconMesh = null;
    this._beaconMat = null;
    this._skirmishMesh = null;
    this._skirmishMat = null;
    this._scene = null;
  }

  // -------------------------------------------------------------------------
  // Draw Call #1: Ionized Space Dust / Micro-Sparks
  // -------------------------------------------------------------------------
  _buildSpaceDust() {
    const rng = makeRng(0x5a3109);
    const positions = new Float32Array(MAX_DUST * 3);
    const drifts = new Float32Array(MAX_DUST * 3);
    const colors = new Float32Array(MAX_DUST * 3);
    const sizes = new Float32Array(MAX_DUST);
    const phases = new Float32Array(MAX_DUST);

    const colCool = new THREE.Color(PALETTE.space.starCool);
    const colCyan = new THREE.Color(PALETTE.vanguard.cyanSoft);
    const colWarm = new THREE.Color(PALETTE.space.starWarm);
    const colMag = new THREE.Color('#c4b5fd');
    const tmp = new THREE.Color();

    for (let i = 0; i < MAX_DUST; i++) {
      const i3 = i * 3;
      positions[i3]     = (rng() - 0.5) * DUST_BOX_W;
      positions[i3 + 1] = (rng() - 0.5) * DUST_BOX_H;
      positions[i3 + 2] = (rng() - 0.5) * DUST_BOX_D;

      // Very gentle slow cosmic drift so motes feel alive even while hovering
      drifts[i3]     = (rng() - 0.5) * 0.85;
      drifts[i3 + 1] = (rng() - 0.5) * 0.45;
      drifts[i3 + 2] = (rng() - 0.5) * 0.85 - 0.25;

      const pick = rng();
      if (pick < 0.45) tmp.copy(colCool);
      else if (pick < 0.72) tmp.copy(colCyan);
      else if (pick < 0.88) tmp.copy(colWarm);
      else tmp.copy(colMag);

      colors[i3]     = tmp.r;
      colors[i3 + 1] = tmp.g;
      colors[i3 + 2] = tmp.b;

      sizes[i] = 1.6 + rng() * 3.0;
      phases[i] = rng();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aDrift', new THREE.BufferAttribute(drifts, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setDrawRange(0, getDustCount(this._preset));

    this._dustMat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uAnchor: { value: new THREE.Vector3(0, 2, 0) },
        uBoxSize: { value: new THREE.Vector3(DUST_BOX_W, DUST_BOX_H, DUST_BOX_D) },
        uHalfBox: { value: new THREE.Vector3(DUST_BOX_W * 0.5, DUST_BOX_H * 0.5, DUST_BOX_D * 0.5) },
        uSpeed01: { value: 0 },
        uEvaMix: { value: 0 },
        uPixelRatio: { value: 1 },
      },
    });

    this._dustPoints = new THREE.Points(geo, this._dustMat);
    this._dustPoints.name = 'WorldLife_IonizedDust';
    this._dustPoints.frustumCulled = false;
    this._dustPoints.renderOrder = 2;

    if (this._scene) this._scene.add(this._dustPoints);
  }

  // -------------------------------------------------------------------------
  // Draw Call #2: Pulsing Orbital Hazard Beacons (Gate + Nav Buoys + Hyperdrive)
  // -------------------------------------------------------------------------
  _buildHazardBeacons() {
    const gateZ = WORLD.hangar.launchGateZ + 0.45;
    const halfW = WORLD.hangar.launchGateWidth * 0.5 + 0.35;
    const gateH = WORLD.hangar.launchGateHeight;
    const hdPos = WORLD.hyperdriveRingPos;
    const hdRad = WORLD.hyperdriveRingRadius + 0.3;

    const cAmber = new THREE.Color(PALETTE.vanguard.amberGlow);
    const cCyan = new THREE.Color(PALETTE.vanguard.cyan);
    const cMag = new THREE.Color(PALETTE.syndicate.magentaGlow);

    // [x, y, z, scale, phase, rateHz, color]
    const specs = [
      // Hangar launch gate threshold hazard strobes (amber, sequenced bottom->top!)
      [-halfW, 0.65, gateZ, 0.95, 0.00, 0.85, cAmber],
      [ halfW, 0.65, gateZ, 0.95, 0.00, 0.85, cAmber],
      [-halfW, 4.00, gateZ, 0.95, 0.14, 0.85, cAmber],
      [ halfW, 4.00, gateZ, 0.95, 0.14, 0.85, cAmber],
      [-halfW, gateH - 0.15, gateZ, 1.05, 0.28, 0.85, cAmber],
      [ halfW, gateH - 0.15, gateZ, 1.05, 0.28, 0.85, cAmber],

      // Header guide strobes across top of launch bay
      [-6.5, gateH + 0.15, gateZ, 0.85, 0.42, 0.85, cCyan],
      [ 0.0, gateH + 0.25, gateZ, 1.00, 0.50, 0.85, cCyan],
      [ 6.5, gateH + 0.15, gateZ, 0.85, 0.42, 0.85, cCyan],

      // Runway approach chase beacons just outside the launch bay
      [-10.8, 0.45, gateZ + 6.0,  0.85, 0.62, 0.85, cCyan],
      [ 10.8, 0.45, gateZ + 6.0,  0.85, 0.62, 0.85, cCyan],
      [-10.8, 0.45, gateZ + 12.0, 0.85, 0.78, 0.85, cCyan],
      [ 10.8, 0.45, gateZ + 12.0, 0.85, 0.78, 0.85, cCyan],

      // Far flanking orbital nav buoys framing the fleet combat corridor
      [-38.0, 12.0,  56.0, 1.45, 0.10, 0.52, cCyan],
      [ 38.0, 12.0,  56.0, 1.45, 0.60, 0.52, cCyan],
      [-48.0, 18.0,  94.0, 1.60, 0.25, 0.48, cAmber],
      [ 48.0, 18.0,  94.0, 1.60, 0.75, 0.48, cAmber],
      [-42.0, 22.0, 130.0, 1.75, 0.00, 0.68, cMag],
      [ 42.0, 22.0, 130.0, 1.75, 0.50, 0.68, cMag],

      // Aft Friendly Hyperdrive ring cardinal beacons
      [hdPos[0] - hdRad, hdPos[1], hdPos[2], 1.10, 0.00, 0.45, cCyan],
      [hdPos[0] + hdRad, hdPos[1], hdPos[2], 1.10, 0.50, 0.45, cCyan],
      [hdPos[0], hdPos[1] + hdRad, hdPos[2], 1.10, 0.25, 0.45, cCyan],
      [hdPos[0], hdPos[1] - hdRad, hdPos[2], 1.10, 0.75, 0.45, cCyan],
    ];

    const count = specs.length;
    const geo = new THREE.OctahedronGeometry(0.42, 0);

    const aColors = new Float32Array(count * 3);
    const aPhases = new Float32Array(count);
    const aRates = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const col = specs[i][6];
      aColors[i * 3]     = col.r;
      aColors[i * 3 + 1] = col.g;
      aColors[i * 3 + 2] = col.b;
      aPhases[i] = specs[i][4];
      aRates[i]  = specs[i][5];
    }

    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(aColors, 3));
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(aPhases, 1));
    geo.setAttribute('aRate',  new THREE.InstancedBufferAttribute(aRates, 1));

    this._beaconMat = new THREE.ShaderMaterial({
      vertexShader: BEACON_VERT,
      fragmentShader: BEACON_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
      },
    });

    this._beaconMesh = new THREE.InstancedMesh(geo, this._beaconMat, count);
    this._beaconMesh.name = 'WorldLife_HazardBeacons';
    this._beaconMesh.frustumCulled = false;
    this._beaconMesh.renderOrder = 3;

    const dummyMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const s = specs[i];
      pos.set(s[0], s[1], s[2]);
      scl.set(s[3], s[3], s[3]);
      dummyMat.compose(pos, quat, scl);
      this._beaconMesh.setMatrixAt(i, dummyMat);
    }
    this._beaconMesh.instanceMatrix.needsUpdate = true;

    if (this._scene) this._scene.add(this._beaconMesh);
  }

  // -------------------------------------------------------------------------
  // Draw Call #3: Distant Faint Tracer Skirmishes & Capital Light Flickers
  // -------------------------------------------------------------------------
  _buildDistantSkirmishes() {
    const rng = makeRng(0x9b72f4);
    const geo = buildCrossedStreakGeometry();

    const aOrigin = new Float32Array(MAX_SKIRMISH * 3);
    const aDir    = new Float32Array(MAX_SKIRMISH * 3);
    const aColor  = new Float32Array(MAX_SKIRMISH * 3);
    const aSpeed  = new Float32Array(MAX_SKIRMISH);
    const aPhase  = new Float32Array(MAX_SKIRMISH);
    const aPeriod = new Float32Array(MAX_SKIRMISH);
    const aLength = new Float32Array(MAX_SKIRMISH);
    const aWidth  = new Float32Array(MAX_SKIRMISH);
    const aKind   = new Float32Array(MAX_SKIRMISH);

    const cVanguard  = new THREE.Color(PALETTE.vanguard.cyanSoft);
    const cSyndicate = new THREE.Color(PALETTE.syndicate.magentaGlow);
    const cCrimson   = new THREE.Color(PALETTE.syndicate.crimsonGlow);
    const cAmber     = new THREE.Color(PALETTE.vanguard.amberGlow);
    const tmpDir = new THREE.Vector3();
    const tmpCol = new THREE.Color();

    // Interleave 25% stationary distant capital light flickers so LOW/BALANCED/HIGH all show them
    for (let i = 0; i < MAX_SKIRMISH; i++) {
      const i3 = i * 3;
      const isFlicker = (i % 4 === 3);

      // Distribute strictly around far left/right/upper horizon flanks (never obstructing center reticle)
      const side = (i % 2 === 0 ? 1 : -1);
      const radius = 245 + rng() * 190;
      const azim = side * (0.45 + rng() * 1.15) + (rng() < 0.2 ? Math.PI : 0);
      const elevY = (rng() - 0.15) * 120 + 24;

      const ox = Math.sin(azim) * radius;
      const oy = elevY;
      const oz = 65 + Math.cos(azim) * radius * 0.85;

      aOrigin[i3]     = ox;
      aOrigin[i3 + 1] = oy;
      aOrigin[i3 + 2] = oz;

      if (isFlicker) {
        tmpDir.set(0, 0, 1);
        const fPick = rng();
        if (fPick < 0.4) tmpCol.copy(cAmber);
        else if (fPick < 0.72) tmpCol.copy(cVanguard);
        else tmpCol.copy(cSyndicate);

        aSpeed[i]  = 0.0;
        aPeriod[i] = 4.5 + rng() * 7.5;
        aLength[i] = 18.0 + rng() * 26.0;
        aWidth[i]  = aLength[i];
        aKind[i]   = 1.0;
      } else {
        // Distant skirmish volley crossing diagonally across the far flank
        const dirSide = rng() < 0.5 ? 1 : -1;
        tmpDir.set(
          dirSide * (0.35 + rng() * 0.5),
          (rng() - 0.5) * 0.36,
          (rng() < 0.5 ? 1 : -1) * (0.45 + rng() * 0.65)
        ).normalize();

        if (rng() < 0.48) {
          tmpCol.copy(cVanguard);
        } else {
          tmpCol.copy(rng() < 0.65 ? cSyndicate : cCrimson);
        }

        aSpeed[i]  = 68.0 + rng() * 62.0;
        aPeriod[i] = 3.2 + rng() * 5.8;
        aLength[i] = 16.0 + rng() * 20.0;
        aWidth[i]  = 0.75 + rng() * 0.75;
        aKind[i]   = 0.0;
      }

      aDir[i3]     = tmpDir.x;
      aDir[i3 + 1] = tmpDir.y;
      aDir[i3 + 2] = tmpDir.z;

      aColor[i3]     = tmpCol.r;
      aColor[i3 + 1] = tmpCol.g;
      aColor[i3 + 2] = tmpCol.b;

      aPhase[i] = rng();
    }

    geo.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(aOrigin, 3));
    geo.setAttribute('aDir',    new THREE.InstancedBufferAttribute(aDir, 3));
    geo.setAttribute('aColor',  new THREE.InstancedBufferAttribute(aColor, 3));
    geo.setAttribute('aSpeed',  new THREE.InstancedBufferAttribute(aSpeed, 1));
    geo.setAttribute('aPhase',  new THREE.InstancedBufferAttribute(aPhase, 1));
    geo.setAttribute('aPeriod', new THREE.InstancedBufferAttribute(aPeriod, 1));
    geo.setAttribute('aLength', new THREE.InstancedBufferAttribute(aLength, 1));
    geo.setAttribute('aWidth',  new THREE.InstancedBufferAttribute(aWidth, 1));
    geo.setAttribute('aKind',   new THREE.InstancedBufferAttribute(aKind, 1));

    this._skirmishMat = new THREE.ShaderMaterial({
      vertexShader: SKIRMISH_VERT,
      fragmentShader: SKIRMISH_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
      },
    });

    this._skirmishMesh = new THREE.InstancedMesh(geo, this._skirmishMat, MAX_SKIRMISH);
    this._skirmishMesh.name = 'WorldLife_DistantSkirmishes';
    this._skirmishMesh.frustumCulled = false;
    this._skirmishMesh.renderOrder = 1;
    this._skirmishMesh.count = getSkirmishCount(this._preset);

    // Identity instance matrices (all positioning/motion happens purely on GPU)
    const identity = new THREE.Matrix4();
    for (let i = 0; i < MAX_SKIRMISH; i++) {
      this._skirmishMesh.setMatrixAt(i, identity);
    }
    this._skirmishMesh.instanceMatrix.needsUpdate = true;

    if (this._scene) this._scene.add(this._skirmishMesh);
  }
}

export default WorldLifeSystem;
