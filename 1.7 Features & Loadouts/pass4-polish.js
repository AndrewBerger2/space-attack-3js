/**
 * Space Attack 3JS — Pass 4A Always-On Visual & Playability Polish
 * Module: 1.7 Features & Loadouts / pass4-polish.js
 *
 * Lightweight, zero-GC, zero-external-asset polish layer (<= 2 draw calls total):
 *   1. WingtipTrails             — Persistent additive vapor/contrail ribbons trailing
 *                                  Viper-Mk4 wingtips (wingTipL/R) & fast Syndicate Darts
 *                                  during high-speed flight, banking turns & boosts. (1 draw call)
 *   2. createHangarLightShafts   — 3 sloped additive soft-gradient sunbeam planes streaming
 *                                  in through the +Z launch gate, merged into 1 buffer. (1 draw call)
 *   3. computeDamageArcAngle     — Screen-space hit direction helper (rad: 0=front, +PI/2=right,
 *                                  -PI/2=left, +-PI=behind) for directional HUD damage arcs.
 *   4. SQUAD_CHATTER &           — Non-repetitive tactical callouts for KNOX-1, LYRA-2, ORIN-3.
 *      pickChatterLine
 *
 * Strictly zero CDN URLs, imports Three.js strictly from ../vendor/three.module.js.
 */

import * as THREE from '../vendor/three.module.js';
import { PALETTE, WORLD, SQUAD_BOTS } from '../1.1 Universal Contracts/constants.js';

// ---------------------------------------------------------------------------
// Constants & Quality Scaling
// ---------------------------------------------------------------------------
const MAX_TRAIL_SHIPS = 28;
const TRAIL_SAMPLES = 18; // Ribbon points per wingtip
const TRAIL_QUADS_PER_TIP = TRAIL_SAMPLES - 1;
const TRAIL_VERTS_PER_TIP = TRAIL_QUADS_PER_TIP * 4;
const TRAIL_INDICES_PER_TIP = TRAIL_QUADS_PER_TIP * 6;
const TOTAL_TIPS = MAX_TRAIL_SHIPS * 2;
const MAX_VERTS = TOTAL_TIPS * TRAIL_VERTS_PER_TIP;
const MAX_INDICES = TOTAL_TIPS * TRAIL_INDICES_PER_TIP;

const TELEPORT_RESET_DIST_SQ = 32 * 32;
const DEFAULT_VIPER_TIP_L = Object.freeze([-3.16, 0.61, -1.68]);
const DEFAULT_VIPER_TIP_R = Object.freeze([3.16, 0.61, -1.68]);
const DEFAULT_DART_TIP_L = Object.freeze([-2.88, -0.14, 2.38]);
const DEFAULT_DART_TIP_R = Object.freeze([2.88, -0.14, 2.38]);

function resolvePresetName(preset) {
  if (!preset) return 'MEDIUM';
  if (typeof preset === 'string') return preset.toUpperCase();
  if (preset.id) return String(preset.id).toUpperCase();
  if (preset.name) return String(preset.name).toUpperCase();
  return 'MEDIUM';
}

function getMaxShipsForPreset(preset) {
  const name = resolvePresetName(preset);
  if (name === 'LOW') return 10;
  if (name === 'HIGH') return MAX_TRAIL_SHIPS;
  return 18;
}

// ---------------------------------------------------------------------------
// 1. Directional Damage Arc Helper
// ---------------------------------------------------------------------------
/**
 * Computes exact screen-space hit arc angle in radians relative to camera facing.
 *   0        = directly ahead (top of screen)
 *   +PI / 2  = right side of screen
 *   -PI / 2  = left side of screen
 *   +-PI     = directly behind (bottom of screen)
 *
 * Accepts either:
 *   - 3 args: computeDamageArcAngle(cameraForward, cameraRight, relDirToAttacker)
 *   - 4 args: computeDamageArcAngle(cameraForward, cameraRight, attackerWorldPos, observerWorldPos)
 *
 * Works with THREE.Vector3, plain {x, y, z}, or [x, y, z] arrays (zero GC allocations).
 *
 * @param {THREE.Vector3|{x:number,y:number,z:number}|number[]} cameraForward
 * @param {THREE.Vector3|{x:number,y:number,z:number}|number[]} cameraRight
 * @param {THREE.Vector3|{x:number,y:number,z:number}|number[]} attackerPos
 * @param {THREE.Vector3|{x:number,y:number,z:number}|number[]|null} [originPos=null]
 * @returns {number} Angle in radians [-PI, +PI]
 */
export function computeDamageArcAngle(cameraForward, cameraRight, attackerPos, originPos = null) {
  if (!cameraForward || !cameraRight || !attackerPos) return 0;

  const fx = Array.isArray(cameraForward) ? (cameraForward[0] || 0) : (cameraForward.x || 0);
  const fy = Array.isArray(cameraForward) ? (cameraForward[1] || 0) : (cameraForward.y || 0);
  const fz = Array.isArray(cameraForward) ? (cameraForward[2] || 0) : (cameraForward.z || 0);

  const rx = Array.isArray(cameraRight) ? (cameraRight[0] || 0) : (cameraRight.x || 0);
  const ry = Array.isArray(cameraRight) ? (cameraRight[1] || 0) : (cameraRight.y || 0);
  const rz = Array.isArray(cameraRight) ? (cameraRight[2] || 0) : (cameraRight.z || 0);

  let dx = Array.isArray(attackerPos) ? (attackerPos[0] || 0) : (attackerPos.x || 0);
  let dy = Array.isArray(attackerPos) ? (attackerPos[1] || 0) : (attackerPos.y || 0);
  let dz = Array.isArray(attackerPos) ? (attackerPos[2] || 0) : (attackerPos.z || 0);

  if (originPos) {
    const ox = Array.isArray(originPos) ? (originPos[0] || 0) : (originPos.x || 0);
    const oy = Array.isArray(originPos) ? (originPos[1] || 0) : (originPos.y || 0);
    const oz = Array.isArray(originPos) ? (originPos[2] || 0) : (originPos.z || 0);
    dx -= ox;
    dy -= oy;
    dz -= oz;
  }

  // Project onto the camera's forward/right plane
  const dotFwd = dx * fx + dy * fy + dz * fz;
  const dotRight = dx * rx + dy * ry + dz * rz;

  if (dotFwd * dotFwd + dotRight * dotRight < 1e-8) {
    return 0;
  }
  return Math.atan2(dotRight, dotFwd);
}

// ---------------------------------------------------------------------------
// 2. Persistent Wingtip Vapor / Contrail Ribbons (1 Draw Call, Zero-GC)
// ---------------------------------------------------------------------------
const TRAIL_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aColor;
  attribute float aAlpha;
  attribute float aAcross; // -1.0 .. +1.0 across ribbon width

  varying vec3 vColor;
  varying float vAlpha;
  varying float vAcross;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vAcross = aAcross;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const TRAIL_FRAG = /* glsl */ `
  precision highp float;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vAcross;

  void main() {
    if (vAlpha < 0.008) discard;

    // Soft aerodynamic condensation spine with bright inner core
    float edge = clamp(1.0 - abs(vAcross), 0.0, 1.0);
    float core = pow(edge, 1.85);
    float alpha = core * vAlpha;
    if (alpha < 0.006) discard;

    vec3 col = mix(vColor, vec3(0.95, 0.99, 1.0), core * vAlpha * 0.52);
    gl_FragColor = vec4(col * (0.95 + core * 0.65), alpha);
  }
`;

function unpackLocalOffset(src, fallback, outVec) {
  if (!src) {
    outVec.set(fallback[0], fallback[1], fallback[2]);
  } else if (Array.isArray(src)) {
    outVec.set(src[0] || 0, src[1] || 0, src[2] || 0);
  } else if (typeof src.x === 'number') {
    outVec.set(src.x, src.y, src.z);
  } else {
    outVec.set(fallback[0], fallback[1], fallback[2]);
  }
}

export class WingtipTrails {
  /**
   * @param {THREE.Scene} scene
   * @param {object|string} [preset='MEDIUM']
   */
  constructor(scene, preset = 'MEDIUM') {
    this._scene = scene;
    this._disposed = false;
    this._maxActiveShips = getMaxShipsForPreset(preset);

    // Pre-allocated flat vertex buffers (zero GC in update!)
    this._positions = new Float32Array(MAX_VERTS * 3);
    this._colors = new Float32Array(MAX_VERTS * 3);
    this._alphas = new Float32Array(MAX_VERTS);
    this._across = new Float32Array(MAX_VERTS);

    const indices = new Uint16Array(MAX_INDICES);
    let idxPtr = 0;
    for (let tip = 0; tip < TOTAL_TIPS; tip++) {
      const tipVertBase = tip * TRAIL_VERTS_PER_TIP;
      for (let q = 0; q < TRAIL_QUADS_PER_TIP; q++) {
        const v0 = tipVertBase + q * 4;
        indices[idxPtr++] = v0;
        indices[idxPtr++] = v0 + 1;
        indices[idxPtr++] = v0 + 2;
        indices[idxPtr++] = v0 + 1;
        indices[idxPtr++] = v0 + 3;
        indices[idxPtr++] = v0 + 2;
      }
    }

    this._geometry = new THREE.BufferGeometry();
    this._posAttr = new THREE.BufferAttribute(this._positions, 3);
    this._posAttr.setUsage(THREE.DynamicDrawUsage);
    this._colAttr = new THREE.BufferAttribute(this._colors, 3);
    this._colAttr.setUsage(THREE.DynamicDrawUsage);
    this._alpAttr = new THREE.BufferAttribute(this._alphas, 1);
    this._alpAttr.setUsage(THREE.DynamicDrawUsage);
    this._acrAttr = new THREE.BufferAttribute(this._across, 1);
    this._acrAttr.setUsage(THREE.DynamicDrawUsage);

    this._geometry.setAttribute('position', this._posAttr);
    this._geometry.setAttribute('aColor', this._colAttr);
    this._geometry.setAttribute('aAlpha', this._alpAttr);
    this._geometry.setAttribute('aAcross', this._acrAttr);
    this._geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this._geometry.setDrawRange(0, 0);

    this._material = new THREE.ShaderMaterial({
      vertexShader: TRAIL_VERT,
      fragmentShader: TRAIL_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    this._mesh = new THREE.Mesh(this._geometry, this._material);
    this._mesh.name = 'Pass4_WingtipTrails';
    this._mesh.frustumCulled = false;
    this._mesh.renderOrder = 4;

    if (this._scene) {
      this._scene.add(this._mesh);
    }

    // Pre-allocated pool of trail ship slots (zero runtime allocation!)
    this._slots = [];
    this._slotByObj = new Map();
    for (let i = 0; i < MAX_TRAIL_SHIPS; i++) {
      this._slots.push({
        active: false,
        obj: null,
        nodeL: null,
        nodeR: null,
        localL: new THREE.Vector3(),
        localR: new THREE.Vector3(),
        color: new THREE.Color(PALETTE.vanguard.cyanSoft),
        r: 0.4,
        g: 0.9,
        b: 1.0,
        baseWidth: 0.16,
        initialized: false,
        sampleTimer: 0,
        smoothIntensity: 0,
        prevPos: new THREE.Vector3(),
        prevRight: new THREE.Vector3(1, 0, 0),
        prevUp: new THREE.Vector3(0, 1, 0),
        // Ring buffers: index 0 = newest, TRAIL_SAMPLES - 1 = oldest
        histLX: new Float32Array(TRAIL_SAMPLES),
        histLY: new Float32Array(TRAIL_SAMPLES),
        histLZ: new Float32Array(TRAIL_SAMPLES),
        histRX: new Float32Array(TRAIL_SAMPLES),
        histRY: new Float32Array(TRAIL_SAMPLES),
        histRZ: new Float32Array(TRAIL_SAMPLES),
        histI: new Float32Array(TRAIL_SAMPLES),
        count: 0,
      });
    }

    // Pre-allocated scratch math vectors (strictly zero GC inside update!)
    this._tmpTipL = new THREE.Vector3();
    this._tmpTipR = new THREE.Vector3();
    this._tmpWorldPos = new THREE.Vector3();
    this._tmpRight = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3();
    this._tmpCamPos = new THREE.Vector3();
    this._tmpSegDir = new THREE.Vector3();
    this._tmpToCam = new THREE.Vector3();
    this._tmpSide = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();
  }

  /**
   * Registers a ship Object3D for persistent dual-wingtip vapor ribbons.
   * Automatically hooks child sockets named `wingTipL` / `wingTipR` if offsets omitted.
   *
   * @param {THREE.Object3D} obj
   * @param {THREE.Vector3|number[]|null} [leftLocal=null]
   * @param {THREE.Vector3|number[]|null} [rightLocal=null]
   * @param {string|number} [colorHex='#67e8f9']
   * @param {object} [opts=null] - Optional { width }
   * @returns {boolean} True if registered
   */
  register(obj, leftLocal = null, rightLocal = null, colorHex = PALETTE.vanguard.cyanSoft, opts = null) {
    if (this._disposed || !obj) return false;

    let slot = this._slotByObj.get(obj);
    if (!slot) {
      for (let i = 0; i < MAX_TRAIL_SHIPS; i++) {
        if (!this._slots[i].active) {
          slot = this._slots[i];
          break;
        }
      }
      if (!slot) return false;
      this._slotByObj.set(obj, slot);
    }

    const shipType = obj.userData && obj.userData.shipType;
    const isDart = shipType === 'syndicate_dart' || shipType === 'dart';
    const defL = isDart ? DEFAULT_DART_TIP_L : DEFAULT_VIPER_TIP_L;
    const defR = isDart ? DEFAULT_DART_TIP_R : DEFAULT_VIPER_TIP_R;

    slot.active = true;
    slot.obj = obj;
    slot.nodeL = !leftLocal && typeof obj.getObjectByName === 'function' ? obj.getObjectByName('wingTipL') : null;
    slot.nodeR = !rightLocal && typeof obj.getObjectByName === 'function' ? obj.getObjectByName('wingTipR') : null;
    unpackLocalOffset(leftLocal, defL, slot.localL);
    unpackLocalOffset(rightLocal, defR, slot.localR);

    const fallbackColor = isDart ? PALETTE.syndicate.magentaGlow : PALETTE.vanguard.cyanSoft;
    slot.color.set(colorHex != null ? colorHex : fallbackColor);
    slot.r = slot.color.r;
    slot.g = slot.color.g;
    slot.b = slot.color.b;
    slot.baseWidth = (opts && typeof opts.width === 'number') ? opts.width : (isDart ? 0.14 : 0.17);
    slot.initialized = false;
    slot.sampleTimer = 0;
    slot.smoothIntensity = 0;
    slot.count = 0;
    slot.histI.fill(0);
    return true;
  }

  /**
   * Unregisters a ship and instantly frees its ribbon slot.
   * @param {THREE.Object3D} obj
   */
  unregister(obj) {
    if (!obj) return;
    const slot = this._slotByObj.get(obj);
    if (!slot) return;
    slot.active = false;
    slot.obj = null;
    slot.nodeL = null;
    slot.nodeR = null;
    slot.initialized = false;
    slot.count = 0;
    this._slotByObj.delete(obj);
  }

  /**
   * Adjusts active trail cap smoothly for LOW / MEDIUM / HIGH presets.
   * @param {object|string} preset
   */
  setPreset(preset) {
    this._maxActiveShips = getMaxShipsForPreset(preset);
  }

  /**
   * Resets all ribbon history cleanly (e.g. on match restart) without unregistering ships.
   */
  reset() {
    for (let i = 0; i < MAX_TRAIL_SHIPS; i++) {
      const slot = this._slots[i];
      slot.initialized = false;
      slot.sampleTimer = 0;
      slot.smoothIntensity = 0;
      slot.count = 0;
      slot.histI.fill(0);
    }
    if (this._geometry) {
      this._geometry.setDrawRange(0, 0);
    }
  }

  /**
   * Updates all active ribbons in a single GPU buffer upload (Zero-GC).
   * @param {number} dt
   * @param {THREE.Camera|null} camera
   * @param {boolean} [playerBoosting=false]
   * @param {THREE.Object3D|null} [playerShipObj=null]
   */
  update(dt, camera = null, playerBoosting = false, playerShipObj = null) {
    if (this._disposed || !this._mesh) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0.016;

    if (camera && camera.position) {
      if (typeof camera.getWorldPosition === 'function') {
        camera.getWorldPosition(this._tmpCamPos);
      } else {
        this._tmpCamPos.copy(camera.position);
      }
    } else {
      this._tmpCamPos.set(0, 4, -12);
    }

    const posArr = this._positions;
    const colArr = this._colors;
    const alpArr = this._alphas;
    const acrArr = this._across;

    let activeTipCursor = 0;
    let renderedShips = 0;
    const sampleInterval = 0.022; // ~45 Hz smooth curved trail ribbons

    for (let s = 0; s < MAX_TRAIL_SHIPS; s++) {
      const slot = this._slots[s];
      if (!slot.active || !slot.obj) continue;
      if (renderedShips >= this._maxActiveShips) break;

      const obj = slot.obj;
      if (!obj.visible || !obj.parent) {
        slot.initialized = false;
        slot.count = 0;
        continue;
      }

      renderedShips++;
      obj.getWorldPosition(this._tmpWorldPos);
      obj.getWorldQuaternion(this._tmpQuat);

      // Compute world wingtip positions (prefer attached wingTipL/R nodes when present)
      if (slot.nodeL) {
        slot.nodeL.getWorldPosition(this._tmpTipL);
      } else {
        this._tmpTipL.copy(slot.localL).applyQuaternion(this._tmpQuat).add(this._tmpWorldPos);
      }
      if (slot.nodeR) {
        slot.nodeR.getWorldPosition(this._tmpTipR);
      } else {
        this._tmpTipR.copy(slot.localR).applyQuaternion(this._tmpQuat).add(this._tmpWorldPos);
      }

      // Compute ship orientation basis to detect crisp banking / high-G turns
      this._tmpRight.set(1, 0, 0).applyQuaternion(this._tmpQuat);
      this._tmpUp.set(0, 1, 0).applyQuaternion(this._tmpQuat);

      if (!slot.initialized) {
        slot.initialized = true;
        slot.prevPos.copy(this._tmpWorldPos);
        slot.prevRight.copy(this._tmpRight);
        slot.prevUp.copy(this._tmpUp);
        slot.smoothIntensity = 0;
        slot.sampleTimer = 0;
        slot.count = 1;
        slot.histLX[0] = this._tmpTipL.x;
        slot.histLY[0] = this._tmpTipL.y;
        slot.histLZ[0] = this._tmpTipL.z;
        slot.histRX[0] = this._tmpTipR.x;
        slot.histRY[0] = this._tmpTipR.y;
        slot.histRZ[0] = this._tmpTipR.z;
        slot.histI[0] = 0;
        continue;
      }

      // Teleport / respawn guard — never draw a streak across the whole map
      const dpx = this._tmpWorldPos.x - slot.prevPos.x;
      const dpy = this._tmpWorldPos.y - slot.prevPos.y;
      const dpz = this._tmpWorldPos.z - slot.prevPos.z;
      const distSq = dpx * dpx + dpy * dpy + dpz * dpz;
      if (distSq > TELEPORT_RESET_DIST_SQ) {
        slot.prevPos.copy(this._tmpWorldPos);
        slot.prevRight.copy(this._tmpRight);
        slot.prevUp.copy(this._tmpUp);
        slot.smoothIntensity = 0;
        slot.count = 1;
        slot.histLX[0] = this._tmpTipL.x;
        slot.histLY[0] = this._tmpTipL.y;
        slot.histLZ[0] = this._tmpTipL.z;
        slot.histRX[0] = this._tmpTipR.x;
        slot.histRY[0] = this._tmpTipR.y;
        slot.histRZ[0] = this._tmpTipR.z;
        slot.histI[0] = 0;
        continue;
      }

      const speed = Math.sqrt(distSq) / safeDt;

      // Measure bank/turn angular rate (radians/s proxy via chord of right & up vectors)
      const drx = this._tmpRight.x - slot.prevRight.x;
      const dry = this._tmpRight.y - slot.prevRight.y;
      const drz = this._tmpRight.z - slot.prevRight.z;
      const dux = this._tmpUp.x - slot.prevUp.x;
      const duy = this._tmpUp.y - slot.prevUp.y;
      const duz = this._tmpUp.z - slot.prevUp.z;
      const turnRate = (Math.sqrt(drx * drx + dry * dry + drz * drz) +
        Math.sqrt(dux * dux + duy * duy + duz * duz)) / safeDt;

      slot.prevPos.copy(this._tmpWorldPos);
      slot.prevRight.copy(this._tmpRight);
      slot.prevUp.copy(this._tmpUp);

      // Speed + banking vapor activation (Battlefront II aesthetic!)
      const isBoosting = playerBoosting && obj === playerShipObj;
      const speedFactor = Math.max(0, Math.min(1, (speed - 11.0) / 28.0));
      const turnFactor = Math.max(0, Math.min(1, (turnRate - 0.35) / 2.2));
      const targetI = speed > 6.5
        ? Math.min(1.0, speedFactor * 0.62 + turnFactor * 0.78 + (isBoosting ? 0.55 : 0))
        : 0.0;

      const lerpRate = targetI > slot.smoothIntensity ? 10.0 : 4.2;
      slot.smoothIntensity += (targetI - slot.smoothIntensity) * Math.min(1.0, safeDt * lerpRate);

      // Advance ring buffer periodically while always locking index 0 to live wingtip
      slot.sampleTimer += safeDt;
      if (slot.sampleTimer >= sampleInterval) {
        slot.sampleTimer -= sampleInterval;
        const limit = Math.min(slot.count, TRAIL_SAMPLES - 1);
        for (let i = limit; i >= 1; i--) {
          slot.histLX[i] = slot.histLX[i - 1];
          slot.histLY[i] = slot.histLY[i - 1];
          slot.histLZ[i] = slot.histLZ[i - 1];
          slot.histRX[i] = slot.histRX[i - 1];
          slot.histRY[i] = slot.histRY[i - 1];
          slot.histRZ[i] = slot.histRZ[i - 1];
          slot.histI[i] = slot.histI[i - 1] * 0.94;
        }
        if (slot.count < TRAIL_SAMPLES) slot.count++;
      } else {
        // Gentle dissipation even between sample pushes
        const fade = Math.pow(0.45, safeDt);
        for (let i = 1; i < slot.count; i++) {
          slot.histI[i] *= fade;
        }
      }

      slot.histLX[0] = this._tmpTipL.x;
      slot.histLY[0] = this._tmpTipL.y;
      slot.histLZ[0] = this._tmpTipL.z;
      slot.histRX[0] = this._tmpTipR.x;
      slot.histRY[0] = this._tmpTipR.y;
      slot.histRZ[0] = this._tmpTipR.z;
      slot.histI[0] = slot.smoothIntensity;

      // Skip ribbon upload if completely invisible
      if (slot.count < 2 || (slot.smoothIntensity < 0.015 && slot.histI[1] < 0.015)) {
        continue;
      }

      // Emit left wingtip ribbon & right wingtip ribbon
      activeTipCursor = this._writeRibbon(
        activeTipCursor, slot.histLX, slot.histLY, slot.histLZ, slot.histI, slot.count,
        slot.r, slot.g, slot.b, slot.baseWidth * (isBoosting ? 1.38 : 1.0),
        posArr, colArr, alpArr, acrArr
      );
      activeTipCursor = this._writeRibbon(
        activeTipCursor, slot.histRX, slot.histRY, slot.histRZ, slot.histI, slot.count,
        slot.r, slot.g, slot.b, slot.baseWidth * (isBoosting ? 1.38 : 1.0),
        posArr, colArr, alpArr, acrArr
      );
    }

    const activeIndices = activeTipCursor * TRAIL_INDICES_PER_TIP;
    this._geometry.setDrawRange(0, activeIndices);
    if (activeIndices > 0) {
      this._posAttr.needsUpdate = true;
      this._colAttr.needsUpdate = true;
      this._alpAttr.needsUpdate = true;
      this._acrAttr.needsUpdate = true;
    }
  }

  _writeRibbon(tipSlot, hx, hy, hz, hi, count, r, g, b, baseWidth, posArr, colArr, alpArr, acrArr) {
    let vBase = tipSlot * TRAIL_VERTS_PER_TIP;
    const camX = this._tmpCamPos.x;
    const camY = this._tmpCamPos.y;
    const camZ = this._tmpCamPos.z;
    const segDir = this._tmpSegDir;
    const toCam = this._tmpToCam;
    const side = this._tmpSide;

    const denom = Math.max(1, TRAIL_SAMPLES - 1);

    for (let q = 0; q < TRAIL_QUADS_PER_TIP; q++) {
      if (q >= count - 1) {
        // Zero-area collapse for unused tail quads
        for (let k = 0; k < 4; k++) {
          const vi = vBase + k;
          alpArr[vi] = 0;
        }
        vBase += 4;
        continue;
      }

      const x0 = hx[q], y0 = hy[q], z0 = hz[q];
      const x1 = hx[q + 1], y1 = hy[q + 1], z1 = hz[q + 1];

      segDir.set(x1 - x0, y1 - y0, z1 - z0);
      const lenSq = segDir.lengthSq();
      if (lenSq < 1e-6) {
        for (let k = 0; k < 4; k++) alpArr[vBase + k] = 0;
        vBase += 4;
        continue;
      }
      segDir.multiplyScalar(1.0 / Math.sqrt(lenSq));

      // Billboard ribbon normal toward camera
      toCam.set(camX - x0, camY - y0, camZ - z0);
      side.crossVectors(segDir, toCam);
      const sideLenSq = side.lengthSq();
      if (sideLenSq < 1e-6) {
        side.set(0, 1, 0);
      } else {
        side.multiplyScalar(1.0 / Math.sqrt(sideLenSq));
      }

      const t0 = 1.0 - q / denom;
      const t1 = 1.0 - (q + 1) / denom;

      // Taper smoothly from crisp wingtip cone down to whisper-thin tail
      const w0 = baseWidth * (0.28 + 0.82 * t0);
      const w1 = baseWidth * (0.12 + 0.72 * t1);

      const a0 = hi[q] * t0 * t0 * 0.78;
      const a1 = hi[q + 1] * t1 * t1 * 0.78;

      const sx = side.x, sy = side.y, sz = side.z;

      // v0: q left edge
      let v = vBase;
      let v3 = v * 3;
      posArr[v3] = x0 - sx * w0; posArr[v3 + 1] = y0 - sy * w0; posArr[v3 + 2] = z0 - sz * w0;
      colArr[v3] = r; colArr[v3 + 1] = g; colArr[v3 + 2] = b;
      alpArr[v] = a0; acrArr[v] = -1.0;

      // v1: q right edge
      v++; v3 = v * 3;
      posArr[v3] = x0 + sx * w0; posArr[v3 + 1] = y0 + sy * w0; posArr[v3 + 2] = z0 + sz * w0;
      colArr[v3] = r; colArr[v3 + 1] = g; colArr[v3 + 2] = b;
      alpArr[v] = a0; acrArr[v] = 1.0;

      // v2: q+1 left edge
      v++; v3 = v * 3;
      posArr[v3] = x1 - sx * w1; posArr[v3 + 1] = y1 - sy * w1; posArr[v3 + 2] = z1 - sz * w1;
      colArr[v3] = r; colArr[v3 + 1] = g; colArr[v3 + 2] = b;
      alpArr[v] = a1; acrArr[v] = -1.0;

      // v3: q+1 right edge
      v++; v3 = v * 3;
      posArr[v3] = x1 + sx * w1; posArr[v3 + 1] = y1 + sy * w1; posArr[v3 + 2] = z1 + sz * w1;
      colArr[v3] = r; colArr[v3 + 1] = g; colArr[v3 + 2] = b;
      alpArr[v] = a1; acrArr[v] = 1.0;

      vBase += 4;
    }

    return tipSlot + 1;
  }

  getDrawCallCount() {
    if (this._disposed || !this._mesh || !this._mesh.visible) return 0;
    return this._geometry.drawRange.count > 0 ? 1 : 0;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this._mesh && this._mesh.parent) {
      this._mesh.parent.remove(this._mesh);
    }
    if (this._geometry) this._geometry.dispose();
    if (this._material) this._material.dispose();
    this._slotByObj.clear();
    this._slots.length = 0;
    this._mesh = null;
    this._geometry = null;
    this._material = null;
    this._scene = null;
  }
}

// ---------------------------------------------------------------------------
// 3. Hangar Volumetric Light Shafts (3 Merged Soft Sunbeams = 1 Draw Call!)
// ---------------------------------------------------------------------------
const SHAFT_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aColor;
  attribute float aPhase;
  attribute float aOpacity;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vPhase;
  varying float vOpacity;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vColor = aColor;
    vPhase = aPhase;
    vOpacity = aOpacity;

    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const SHAFT_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vPhase;
  varying float vOpacity;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;

  void main() {
    // vUv.y: 1.0 = +Z launch gate aperture (bright), 0.0 = interior hangar deck fadeout
    float along = pow(smoothstep(0.0, 0.92, vUv.y), 1.45) * smoothstep(1.0, 0.90, vUv.y);
    // vUv.x: super soft feathered beam edges so quads never show hard seams
    float across = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
    across = pow(across, 1.75);

    // Subtle slow atmospheric dust shimmer inside the beam
    float shimmer = 0.86 + 0.14 * sin(uTime * 0.65 + vUv.y * 5.2 + vPhase * 6.28318);
    float band = 0.90 + 0.10 * sin(vUv.x * 18.0 - uTime * 0.28 + vPhase * 4.0);

    // Fade smoothly when viewed nearly edge-on so paper-thin planes stay invisible
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float viewFade = smoothstep(0.04, 0.34, abs(dot(normalize(vNormalW), viewDir)));

    float alpha = along * across * shimmer * band * viewFade * vOpacity;
    if (alpha < 0.004) discard;

    vec3 col = mix(vColor, vec3(0.92, 0.98, 1.0), along * 0.30);
    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Creates 3 ultra-cheap additive soft-gradient sloped sunbeam planes streaming
 * diagonally inward through the +Z launch gate, merged into 1 single draw call.
 *
 * @param {THREE.Object3D|null} parentGroup - Friendly mothership group or scene
 * @returns {{ mesh: THREE.Mesh, material: THREE.ShaderMaterial, update: (t:number)=>void, dispose: ()=>void }}
 */
export function createHangarLightShafts(parentGroup = null) {
  const gateZ = WORLD.hangar.launchGateZ - 0.15;
  const gateH = WORLD.hangar.launchGateHeight;

  // 3 sloped atmospheric shafts framing the launch corridor without cluttering center HUD
  // Each beam stretches from top of +Z launch gate inward toward -Z and deck floor
  const shaftSpecs = [
    // Hero center-high cool cyan nebula sunbeam
    {
      topX: 0.0, topY: gateH - 0.15, topZ: gateZ, topW: 11.5,
      botX: 0.0, botY: 0.20, botZ: gateZ - 26.0, botW: 19.0,
      tiltX: 0.0, color: '#8de7ff', phase: 0.0, opacity: 0.125,
    },
    // Port warm amber-gold grazed shaft past PAD-01
    {
      topX: -7.2, topY: gateH - 0.25, topZ: gateZ - 0.1, topW: 5.6,
      botX: -10.8, botY: 0.18, botZ: gateZ - 21.0, botW: 9.8,
      tiltX: 0.0, color: '#ffd996', phase: 0.37, opacity: 0.095,
    },
    // Starboard cool sky-indigo grazed shaft past PAD-02
    {
      topX: 7.4, topY: gateH - 0.25, topZ: gateZ - 0.1, topW: 5.8,
      botX: 11.0, botY: 0.18, botZ: gateZ - 21.5, botW: 10.2,
      tiltX: 0.0, color: '#93c5fd', phase: 0.71, opacity: 0.10,
    },
  ];

  const shaftCount = shaftSpecs.length;
  const positions = new Float32Array(shaftCount * 4 * 3);
  const normals = new Float32Array(shaftCount * 4 * 3);
  const uvs = new Float32Array(shaftCount * 4 * 2);
  const colors = new Float32Array(shaftCount * 4 * 3);
  const phases = new Float32Array(shaftCount * 4);
  const opacities = new Float32Array(shaftCount * 4);
  const indices = new Uint16Array(shaftCount * 6);

  const tmpCol = new THREE.Color();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let i = 0; i < shaftCount; i++) {
    const s = shaftSpecs[i];
    const vBase = i * 4;
    tmpCol.set(s.color);

    const hwTop = s.topW * 0.5;
    const hwBot = s.botW * 0.5;

    // 0: bottom-left, 1: bottom-right, 2: top-left, 3: top-right
    const p0x = s.botX - hwBot, p0y = s.botY, p0z = s.botZ;
    const p1x = s.botX + hwBot, p1y = s.botY, p1z = s.botZ;
    const p2x = s.topX - hwTop, p2y = s.topY, p2z = s.topZ;
    const p3x = s.topX + hwTop, p3y = s.topY, p3z = s.topZ;

    a.set(p0x, p0y, p0z);
    b.set(p1x, p1y, p1z);
    c.set(p2x, p2y, p2z);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    n.crossVectors(ab, ac).normalize();

    const pIdx = vBase * 3;
    positions[pIdx] = p0x; positions[pIdx + 1] = p0y; positions[pIdx + 2] = p0z;
    positions[pIdx + 3] = p1x; positions[pIdx + 4] = p1y; positions[pIdx + 5] = p1z;
    positions[pIdx + 6] = p2x; positions[pIdx + 7] = p2y; positions[pIdx + 8] = p2z;
    positions[pIdx + 9] = p3x; positions[pIdx + 10] = p3y; positions[pIdx + 11] = p3z;

    const uvIdx = vBase * 2;
    uvs[uvIdx] = 0; uvs[uvIdx + 1] = 0;
    uvs[uvIdx + 2] = 1; uvs[uvIdx + 3] = 0;
    uvs[uvIdx + 4] = 0; uvs[uvIdx + 5] = 1;
    uvs[uvIdx + 6] = 1; uvs[uvIdx + 7] = 1;

    for (let k = 0; k < 4; k++) {
      const k3 = (vBase + k) * 3;
      normals[k3] = n.x; normals[k3 + 1] = n.y; normals[k3 + 2] = n.z;
      colors[k3] = tmpCol.r; colors[k3 + 1] = tmpCol.g; colors[k3 + 2] = tmpCol.b;
      phases[vBase + k] = s.phase;
      opacities[vBase + k] = s.opacity;
    }

    const idxBase = i * 6;
    indices[idxBase] = vBase;
    indices[idxBase + 1] = vBase + 1;
    indices[idxBase + 2] = vBase + 2;
    indices[idxBase + 3] = vBase + 1;
    indices[idxBase + 4] = vBase + 3;
    indices[idxBase + 5] = vBase + 2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('aOpacity', new THREE.BufferAttribute(opacities, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));

  const material = new THREE.ShaderMaterial({
    vertexShader: SHAFT_VERT,
    fragmentShader: SHAFT_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Pass4_HangarLightShafts';
  mesh.renderOrder = 2;

  if (parentGroup && typeof parentGroup.add === 'function') {
    parentGroup.add(mesh);
  }

  return {
    mesh,
    material,
    update(t = 0) {
      material.uniforms.uTime.value = t;
    },
    dispose() {
      if (mesh.parent) mesh.parent.remove(mesh);
      geometry.dispose();
      material.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Rich Squad Tactical Chatter Bank (KNOX-1, LYRA-2, ORIN-3)
// ---------------------------------------------------------------------------
const BOT_META = Object.freeze(
  Object.fromEntries(
    SQUAD_BOTS.map((b) => [b.id, { id: b.id, callsign: b.callsign, role: b.role, color: b.color }])
  )
);

const BOT_ID_LIST = Object.freeze(['knox_1', 'lyra_2', 'orin_3']);

export const SQUAD_CHATTER = Object.freeze({
  wave_arrival: Object.freeze({
    knox_1: Object.freeze([
      'Hostiles dropping in! Lock and load, squad!',
      'Fresh Syndicate wave on scope—save a few for my Vortex!',
      'Contacts out front. Time to rattle some hulls.',
      'Wave inbound! Keep the launch bay clear!',
    ]),
    lyra_2: Object.freeze([
      'Multiple Dart signatures off the bow. Moving to intercept!',
      'Syndicate wing just jumped in—eyes on the vector!',
      'New contacts painted! Stay sharp out there.',
      'Here they come! Taking high guard above the gate.',
    ]),
    orin_3: Object.freeze([
      'Sensors spiking—new Syndicate wave entering corridor.',
      'Warp signature confirmed. Shield banks holding steady.',
      'Incoming wave logged. Marking priority targets now.',
      'Heads up! Fresh contacts clearing the far ridge.',
    ]),
  }),

  shield_break: Object.freeze({
    knox_1: Object.freeze([
      'Shields cracked! Pour it on!',
      'Bubble popped—hit the hull hard!',
      'That stripped their plating! Finish it!',
      'Barrier down! Wide open!',
    ]),
    lyra_2: Object.freeze([
      'Shields shattered! Moving in for the kill!',
      'Target exposed—clean shot window!',
      'No shields left on that Dart. Good hits!',
      'Grid down! Push the advantage!',
    ]),
    orin_3: Object.freeze([
      'Enemy shield generator offline! Core vulnerability rising.',
      'Barrier collapsed. Telemetry updated to green.',
      'Shields depleted—heavy weapons cleared to engage!',
      'Aegis failed on target! Nice pressure.',
    ]),
  }),

  low_core: Object.freeze({
    knox_1: Object.freeze([
      'Our core is taking a beating! Clear the bay!',
      'Friendly core redlining—fall back and hammer those boarders!',
      'No way we lose the core on my watch! Defend!',
      'Deck alarms screaming! Get back to the core!',
    ]),
    lyra_2: Object.freeze([
      'Core integrity critical! Diverting to cover hangar!',
      'Watch our aft reactor! We are running thin!',
      'Enemy fire punching straight into the core bay!',
      'Core below threshold—stop those raiders now!',
    ]),
    orin_3: Object.freeze([
      'Warning: Friendly core critically low! Deploying patches!',
      'Core containment flaking—I need breathing room aft!',
      'Critical damage at the reactor! Priority Alpha defense!',
      'Hyperdrive power wavering! Hold the core bulkhead!',
    ]),
  }),

  kill_assist: Object.freeze({
    knox_1: Object.freeze([
      'Boom! Scrap metal floating!',
      'Good takedown! I softened him up for you.',
      'Target splashed—next one!',
      'Clean kill, boss! Keep rolling!',
    ]),
    lyra_2: Object.freeze([
      'Scratch one Syndicate! Smooth flying!',
      'Nice shot—confirming splash on scopes!',
      'Vector clear! Great assist!',
      'One less bandit on our tail. Keep it tight!',
    ]),
    orin_3: Object.freeze([
      'Hostile neutralized. Sector threat ticking down.',
      'Confirmed kill! Efficiency rating rising.',
      'Target off the board. Solid teamwork.',
      'Clean intercept—reacquiring next priority.',
    ]),
  }),

  boarding: Object.freeze({
    knox_1: Object.freeze([
      'Raiders in the hangar! Sweeping the crates!',
      'Breachers on deck—bringing the heat!',
      'Boarders spotted near the pads! Eyes front!',
      'They just stepped into the wrong hangar.',
    ]),
    lyra_2: Object.freeze([
      'Enemy troopers inside our perimeter! Watch your flank!',
      'Boarding party hitting the launch deck!',
      'Syndicate boots on deck—I am circling back!',
      'Check behind the wing racks, we have boarders!',
    ]),
    orin_3: Object.freeze([
      'Perimeter breach inside hangar bay! Track red pips.',
      'Multiple raiders crossing threshold. Watch the core door.',
      'Boarding alert confirmed—pinging raider silhouettes.',
      'Close-quarters alert! Hold cover at the bulkhead.',
    ]),
  }),

  limpet_detonate: Object.freeze({
    knox_1: Object.freeze([
      'M-4 went off! Oh, I felt that in my boots!',
      'Limpet boom! Nothing left but sparks!',
      'Ha! Textbook breach charge!',
      'Now THAT is how you crack Syndicate armor!',
    ]),
    lyra_2: Object.freeze([
      'Shockwave clear! Nice placement on that Limpet!',
      'Direct blast! Hull plating just peeled off!',
      'Flash and boom—gorgeous detonation!',
      'Confirming heavy explosive hit on enemy structure!',
    ]),
    orin_3: Object.freeze([
      'M-4 detonation registered! Massive structural spike!',
      'Limpet blast complete. Check debris radius.',
      'High-yield breach confirmed—core integrity dropping fast!',
      'Explosive cycle clean. Armory restock ready when needed.',
    ]),
  }),

  hyperdrive_80: Object.freeze({
    knox_1: Object.freeze([
      'Hyperdrive at eighty! Just hold the line a little longer!',
      'We are nearly clear—keep those guns roaring!',
      'Eighty percent charge! One last push!',
      'Engines singing! Give me twenty more percent!',
    ]),
    lyra_2: Object.freeze([
      'Hyperdrive hitting 80%! Almost ready to jump!',
      'Ring spooling fast—keep them off the carrier!',
      'Final stretch, squad! Watch the hangar mouth!',
      'Eighty percent! Staying tight on escort.',
    ]),
    orin_3: Object.freeze([
      'Hyperdrive repair at 80%. Final coils aligning.',
      'Jump capacitor nearly primed—twenty percent remaining.',
      'Telemetry nominal: drive spool at 80%!',
      'Almost jump-ready! Protect the core for final lock.',
    ]),
  }),

  hyperdrive_100: Object.freeze({
    knox_1: Object.freeze([
      'Hyperdrive green! Punch it before they blink!',
      'One hundred percent! We did it, squad!',
      'Jump ring hot! Time to leave these chumps in the dust!',
      'All coils lit—hit the jump!',
    ]),
    lyra_2: Object.freeze([
      'Hyperdrive 100%! Clearing launch vector for jump!',
      'Green across the board! See you on the other side!',
      'Full charge confirmed! Victory jump ready!',
      'Coordinates locked—we owned this sector!',
    ]),
    orin_3: Object.freeze([
      'Hyperdrive repair complete at 100%! Jump window open!',
      'Spool locked! Initiating Vanguard extraction corridor!',
      'All systems green—hyperdrive fully operational!',
      'Optimal jump achieved. Stellar work, team!',
    ]),
  }),
});

// Anti-repeat history keyed by `${eventKey}:${botId}` (keeps last 2 indices)
const _chatterHistory = new Map();

/**
 * Picks a punchy, non-repetitive squad chatter line.
 *
 * @param {string} eventKey - Key in SQUAD_CHATTER
 * @param {string|null} [botId=null] - 'knox_1' | 'lyra_2' | 'orin_3' (or null for random bot)
 * @returns {{ botId: string, callsign: string, role: string, color: string, event: string, text: string }|null}
 */
export function pickChatterLine(eventKey, botId = null) {
  const bank = SQUAD_CHATTER[eventKey];
  if (!bank) return null;

  let chosenBot = botId ? String(botId).toLowerCase() : null;
  if (!chosenBot || !bank[chosenBot]) {
    chosenBot = BOT_ID_LIST[Math.floor(Math.random() * BOT_ID_LIST.length)];
  }
  const lines = bank[chosenBot];
  if (!lines || lines.length === 0) return null;

  const memKey = `${eventKey}:${chosenBot}`;
  let recent = _chatterHistory.get(memKey);
  if (!recent) {
    recent = [];
    _chatterHistory.set(memKey, recent);
  }

  let pickIdx = Math.floor(Math.random() * lines.length);
  if (lines.length > 2) {
    let guard = 0;
    while (recent.includes(pickIdx) && guard++ < 8) {
      pickIdx = (pickIdx + 1) % lines.length;
    }
  } else if (lines.length === 2 && recent[recent.length - 1] === pickIdx) {
    pickIdx = 1 - pickIdx;
  }

  recent.push(pickIdx);
  if (recent.length > 2) recent.shift();

  const meta = BOT_META[chosenBot] || {
    id: chosenBot,
    callsign: chosenBot.toUpperCase(),
    role: 'Squad',
    color: PALETTE.vanguard.cyan,
  };

  return {
    botId: meta.id,
    callsign: meta.callsign,
    role: meta.role,
    color: meta.color,
    event: eventKey,
    text: lines[pickIdx],
  };
}

// ---------------------------------------------------------------------------
// 5. Unified Pass4PolishSystem (<= 2 draw calls total!)
// ---------------------------------------------------------------------------
export class Pass4PolishSystem {
  /**
   * @param {THREE.Scene} scene
   * @param {THREE.Object3D|null} [friendlyMsGroup=null]
   * @param {object|string} [preset='MEDIUM']
   */
  constructor(scene, friendlyMsGroup = null, preset = 'MEDIUM') {
    this._scene = scene;
    this._friendlyMsGroup = friendlyMsGroup || null;
    this._preset = preset;
    this._disposed = false;
    this._elapsed = 0;

    this.trails = new WingtipTrails(scene, preset);
    this.lightShafts = createHangarLightShafts(friendlyMsGroup || scene);

    // Expose pure helpers as convenience properties too
    this.computeDamageArcAngle = computeDamageArcAngle;
    this.pickChatterLine = pickChatterLine;
  }

  /**
   * Registers a ship for persistent wingtip vapor/contrail ribbons.
   */
  registerShipTrail(obj, leftLocal = null, rightLocal = null, colorHex = null, opts = null) {
    if (this._disposed || !this.trails) return false;
    return this.trails.register(obj, leftLocal, rightLocal, colorHex, opts);
  }

  /**
   * Unregisters a ship from wingtip vapor ribbons.
   */
  unregisterShipTrail(obj) {
    if (this._disposed || !this.trails) return;
    this.trails.unregister(obj);
  }

  /**
   * Updates all always-on Pass 4A visual polish systems (zero GC).
   * @param {number} dt - Frame delta seconds
   * @param {number} [t] - Total elapsed time seconds
   * @param {object} [ctx] - Optional { camera, playerBoosting, playerShipObj }
   */
  update(dt, t, ctx = null) {
    if (this._disposed) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0.016;
    if (Number.isFinite(t)) {
      this._elapsed = t;
    } else {
      this._elapsed += safeDt;
    }

    const camera = ctx ? ctx.camera : null;
    const playerBoosting = !!(ctx && ctx.playerBoosting);
    const playerShipObj = ctx ? ctx.playerShipObj : null;

    if (this.lightShafts) {
      this.lightShafts.update(this._elapsed);
    }
    if (this.trails) {
      this.trails.update(safeDt, camera, playerBoosting, playerShipObj);
    }
  }

  setPreset(preset) {
    if (this._disposed) return;
    this._preset = preset;
    if (this.trails) this.trails.setPreset(preset);
  }

  reset() {
    if (this._disposed) return;
    this._elapsed = 0;
    if (this.trails) this.trails.reset();
    if (this.lightShafts) this.lightShafts.update(0);
  }

  getDrawCallCount() {
    if (this._disposed) return 0;
    return (this.trails ? this.trails.getDrawCallCount() : 0)
      + (this.lightShafts && this.lightShafts.mesh && this.lightShafts.mesh.visible ? 1 : 0);
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this.trails) {
      this.trails.dispose();
      this.trails = null;
    }
    if (this.lightShafts) {
      this.lightShafts.dispose();
      this.lightShafts = null;
    }
    this._scene = null;
    this._friendlyMsGroup = null;
  }
}

export default Pass4PolishSystem;
