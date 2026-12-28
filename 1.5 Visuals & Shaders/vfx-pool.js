/**
 * Space Attack 3JS — Zero-GC Stylized Pooled VFX System
 * Module: 1.5 Visuals & Shaders / vfx-pool.js
 *
 * Spellbreak-inspired crisp VFX running in just 5–9 instanced draw calls total
 * (unused sub-pools hide automatically for 0 draw calls — Radeon 880M friendly!):
 *  1. Glow Sprite InstancedMesh      — muzzle flashes, jetpack plumes, sparks, core glows, beacons
 *  2. Tracer Bolt InstancedMesh      — crossed-quad white-core laser/slug streaks & spark needles
 *  3. Shockwave Ring InstancedMesh   — stylized cel explosion rings, shield ripples, warp rings
 *  4. Faceted Core InstancedMesh     — low-poly icosahedron cel burst pop for explosions/warps
 *  5. Grapple Tether Ribbon Mesh     — camera-facing animated cyan energy beam with pulse wave
 *  6. Muzzle Smoke InstancedMesh     — normal-blended wispy translucent gun smoke puffs
 *  7. Shell Casing InstancedMesh     — tiny spinning brass casings ejecting with arc & floor bounce
 *  8. Debris Chips InstancedMesh     — crisp metallic/rocky ricochet chips on wall/hull/asteroid hits
 *  9. Afterburner Cone InstancedMesh — Mach-diamond plasma cone behind ship thrusters
 *
 * ZERO allocations inside spawn*() and update()! Strictly respects preset caps.
 */

import * as THREE from '../vendor/three.module.js';
import { PALETTE } from '../1.1 Universal Contracts/constants.js';
import { getPreset } from '../1.2 Performance & Spec Limits/spec-budget.js';

const TETHER_SEGMENTS = 20;
const UP_VEC = new THREE.Vector3(0, 1, 0);
const FWD_Z = new THREE.Vector3(0, 0, 1);

/**
 * Builds a crossed-quad geometry oriented along +Z (length 1, width 1).
 * U maps along Z (0..1) so sparkStreak textures taper lengthwise from EVERY view angle.
 */
function buildCrossedTracerGeometry() {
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

/**
 * Builds an open-ended thruster cone with base anchored at z=0 and tip extending to z=+1.
 */
function buildAfterburnerConeGeometry() {
  const geo = new THREE.ConeGeometry(0.5, 1.0, 10, 1, true);
  // Default ConeGeometry has apex at +Y and base at -Y.
  // Rotate +90° around X => apex at +Z, base at -Z. Shift +0.5 Z => base at 0, apex at +1.
  geo.rotateX(Math.PI * 0.5);
  geo.translate(0, 0, 0.5);
  return geo;
}

/**
 * Builds a pre-allocated camera-facing ribbon BufferGeometry for the cyan grapple tether.
 */
function buildTetherRibbonGeometry(segments) {
  const vertCount = (segments + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = new Uint16Array(segments * 6);

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    uvs[i * 4] = u;
    uvs[i * 4 + 1] = 0;
    uvs[i * 4 + 2] = u;
    uvs[i * 4 + 3] = 1;
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    const idx = i * 6;
    indices[idx] = a;
    indices[idx + 1] = c;
    indices[idx + 2] = b;
    indices[idx + 3] = b;
    indices[idx + 4] = c;
    indices[idx + 5] = d;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

// ---------------------------------------------------------------------------
// GRAPPLE TETHER ENERGY BEAM GLSL (Crisp animated cyan pulse wave!)
// ---------------------------------------------------------------------------

const TETHER_VERT = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const TETHER_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uTension;
  uniform vec3 uColor;
  uniform vec3 uCoreColor;

  varying vec2 vUv;

  void main() {
    float edge = abs(vUv.y - 0.5) * 2.0;
    float core = 1.0 - smoothstep(0.0, 0.42, edge);
    float halo = pow(max(1.0 - clamp(edge, 0.0, 1.0), 0.0001), 1.85);

    float speed = 4.2 + uTension * 5.0;
    float pulse = 0.65 + 0.35 * sin(vUv.x * 26.0 - uTime * speed);
    float packet = pow(max(0.0001, sin(vUv.x * 8.0 - uTime * (speed * 0.9))), 6.0);

    float endCap = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
    float endGlow = (1.0 - endCap) * 0.9;

    vec3 col = uColor * halo * (0.85 + 0.55 * pulse)
             + uCoreColor * (core * 1.35 + packet * 1.2 + endGlow * 0.8);

    float alpha = clamp((halo * 0.72 + core * 0.95 + packet * 0.65) * (0.8 + 0.2 * uTension), 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

// ---------------------------------------------------------------------------
// AFTERBURNER MACH-DIAMOND PLASMA CONE GLSL (Instanced, ultra-fast!)
// ---------------------------------------------------------------------------

const CONE_VERT = /* glsl */ `
  varying float vAlong;
  varying vec3 vColor;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vAlong = clamp(position.z, 0.0, 1.0);

    #ifdef USE_INSTANCING_COLOR
      vColor = instanceColor;
    #else
      vColor = vec3(0.2, 0.88, 1.0);
    #endif

    vec4 localPos = vec4(position, 1.0);
    vec3 localNormal = normal;
    #ifdef USE_INSTANCING
      localPos = instanceMatrix * localPos;
      localNormal = mat3(instanceMatrix) * localNormal;
    #endif

    vec4 worldPos = modelMatrix * localPos;
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * localNormal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const CONE_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;

  varying float vAlong;
  varying vec3 vColor;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float facing = pow(max(abs(dot(N, V)), 0.0001), 0.8);

    // Taper smoothly from bright nozzle root toward vanishing tip
    float rootBoost = smoothstep(0.0, 0.06, vAlong) * (1.0 - smoothstep(0.0, 1.0, vAlong));
    float flicker = 0.86 + 0.14 * sin(uTime * 52.0 + vAlong * 19.0);

    // Standing shockwave Mach diamonds rushing backward
    float diamondWave = sin(vAlong * 26.0 - uTime * 34.0) * 0.5 + 0.5;
    float machDiamonds = pow(max(diamondWave, 0.0001), 4.5) * (1.0 - vAlong * 0.65);

    // Hot white core right behind nozzle + shock diamonds
    float whiteCore = smoothstep(0.32, 0.0, vAlong) * 0.95 + machDiamonds * 0.82;

    vec3 col = vColor * (0.9 + machDiamonds * 1.1) + vec3(1.0, 0.98, 0.95) * whiteCore;
    float alpha = clamp((rootBoost * 1.35 + machDiamonds * 0.45) * facing * flicker, 0.0, 1.0);

    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

// ---------------------------------------------------------------------------
// ZERO-GC HELPER FUNCTIONS
// ---------------------------------------------------------------------------

function readVec3(input, out, fx = 0, fy = 0, fz = 0) {
  if (!input) {
    out.set(fx, fy, fz);
    return out;
  }
  if (Array.isArray(input)) {
    out.set(input[0] || 0, input[1] || 0, input[2] || 0);
  } else {
    out.set(input.x || 0, input.y || 0, input.z || 0);
  }
  return out;
}

function resolveVfxPreset(preset) {
  if (!preset) return getPreset('BALANCED');
  return {
    maxParticles: preset.maxParticles ?? preset.particlePoolSize ?? 180,
    maxTracers: preset.maxTracers ?? 48,
    maxExplosions: preset.maxExplosions ?? 8,
  };
}

// ---------------------------------------------------------------------------
// VFX POOL CLASS
// ---------------------------------------------------------------------------

export class VfxPool {
  /**
   * @param {THREE.Scene} scene
   * @param {object} [preset] - Quality preset from spec-budget.js or constants.js
   * @param {object} [shaderLib] - From shaders-stylized.js (provides cached procedural textures)
   */
  constructor(scene, preset = null, shaderLib = null) {
    this._scene = scene || null;
    this._camera = null;
    this._time = 0;
    this._screenFlashHandler = null;

    const cfg = resolveVfxPreset(preset);
    this._particleCap = Math.max(16, cfg.maxParticles | 0);
    this._tracerCap = Math.max(8, cfg.maxTracers | 0);
    this._explosionCap = Math.max(4, cfg.maxExplosions | 0);
    this._ringCap = Math.max(12, this._explosionCap * 2);

    // Compact tactical sub-pools scaled strictly with preset.maxParticles
    this._smokeCap = Math.max(10, Math.min(40, Math.floor(this._particleCap * 0.22)));
    this._casingCap = Math.max(8, Math.min(28, Math.floor(this._particleCap * 0.16)));
    this._chipCap = Math.max(12, Math.min(44, Math.floor(this._particleCap * 0.24)));
    this._coneCap = Math.max(6, Math.min(20, this._explosionCap * 2 + 2));

    this.group = new THREE.Group();
    this.group.name = 'vfxPoolGroup';

    const tex = shaderLib && shaderLib.textures ? shaderLib.textures : null;

    // --- Pre-allocated zero-GC scratch math objects ---
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpC = new THREE.Vector3();
    this._tmpD = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this._tmpScale = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();
    this._tmpEuler = new THREE.Euler();
    this._camQuat = new THREE.Quaternion();
    this._camPos = new THREE.Vector3(0, 2, -5);
    this._tmpMat = new THREE.Matrix4();
    this._zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    this._tmpColor = new THREE.Color();
    this._whiteColor = new THREE.Color('#ffffff');
    this._smokeColor = new THREE.Color('#b6c2d4');
    this._brassColor = new THREE.Color('#e0b354');
    this._brassHotColor = new THREE.Color('#f7dfa0');
    this._amberColor = new THREE.Color(PALETTE.vanguard.amberGlow);
    this._crimsonColor = new THREE.Color(PALETTE.syndicate.crimson);
    this._cyanColor = new THREE.Color(PALETTE.vanguard.cyan);
    this._magentaColor = new THREE.Color(PALETTE.syndicate.magenta);

    // Tether scratch vectors
    this._tetherActive = false;
    this._tetherTension = 0.8;
    this._tetherStart = new THREE.Vector3();
    this._tetherEnd = new THREE.Vector3();
    this._tPoint = new THREE.Vector3();
    this._tDir = new THREE.Vector3();
    this._tToCam = new THREE.Vector3();
    this._tSide = new THREE.Vector3();
    this._tSway = new THREE.Vector3();

    // Deterministic lightweight fast random state (zero overhead)
    this._rngState = 0x9e3779b9;

    // Active counts cached every update() for zero-GC getActiveCount()
    this._activeParticles = 0;
    this._activeTracers = 0;
    this._activeRings = 0;
    this._activeCores = 0;
    this._activeSmoke = 0;
    this._activeCasings = 0;
    this._activeChips = 0;
    this._activeCones = 0;

    // -----------------------------------------------------------------------
    // 1. GLOW SPRITE POOL (InstancedMesh — 1 draw call when active!)
    // -----------------------------------------------------------------------
    this._glowGeo = new THREE.PlaneGeometry(1, 1);
    this._glowMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: tex ? tex.glowSprite : null,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    this._glowMesh = new THREE.InstancedMesh(this._glowGeo, this._glowMat, this._particleCap);
    this._glowMesh.name = 'vfxGlowSprites';
    this._glowMesh.frustumCulled = false;
    this._glowMesh.renderOrder = 10;
    this._glowMesh.visible = false;
    this._glowMesh.onBeforeRender = (_r, _s, cam) => {
      if (cam) this._camera = cam;
    };

    this._particles = new Array(this._particleCap);
    this._particleCursor = 0;
    for (let i = 0; i < this._particleCap; i++) {
      this._particles[i] = {
        active: false,
        life: 0,
        maxLife: 1,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        drag: 0,
        startScale: 1,
        endScale: 0,
        intensity: 1,
        r: 1, g: 1, b: 1,
      };
      this._glowMesh.setMatrixAt(i, this._zeroMat);
      this._glowMesh.setColorAt(i, this._whiteColor);
    }
    this._glowMesh.instanceMatrix.needsUpdate = true;
    if (this._glowMesh.instanceColor) this._glowMesh.instanceColor.needsUpdate = true;
    this.group.add(this._glowMesh);

    // -----------------------------------------------------------------------
    // 2. TRACER BOLT POOL (InstancedMesh crossed quads — 1 draw call when active!)
    // -----------------------------------------------------------------------
    this._tracerGeo = buildCrossedTracerGeometry();
    this._tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: tex ? tex.sparkStreak : null,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
    this._tracerMesh = new THREE.InstancedMesh(this._tracerGeo, this._tracerMat, this._tracerCap);
    this._tracerMesh.name = 'vfxTracers';
    this._tracerMesh.frustumCulled = false;
    this._tracerMesh.renderOrder = 11;
    this._tracerMesh.visible = false;

    this._tracers = new Array(this._tracerCap);
    this._tracerCursor = 0;
    for (let i = 0; i < this._tracerCap; i++) {
      this._tracers[i] = {
        active: false,
        life: 0,
        maxLife: 0.14,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        width: 0.1,
        length: 2.0,
        intensity: 1.5,
        r: 1, g: 1, b: 1,
      };
      this._tracerMesh.setMatrixAt(i, this._zeroMat);
      this._tracerMesh.setColorAt(i, this._whiteColor);
    }
    this._tracerMesh.instanceMatrix.needsUpdate = true;
    if (this._tracerMesh.instanceColor) this._tracerMesh.instanceColor.needsUpdate = true;
    this.group.add(this._tracerMesh);

    // -----------------------------------------------------------------------
    // 3. SHOCKWAVE RING POOL (InstancedMesh — 1 draw call when active!)
    // -----------------------------------------------------------------------
    this._ringGeo = new THREE.PlaneGeometry(1, 1);
    this._ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: tex ? tex.explosionRing : null,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
    this._ringMesh = new THREE.InstancedMesh(this._ringGeo, this._ringMat, this._ringCap);
    this._ringMesh.name = 'vfxShockwaveRings';
    this._ringMesh.frustumCulled = false;
    this._ringMesh.renderOrder = 9;
    this._ringMesh.visible = false;

    this._rings = new Array(this._ringCap);
    this._ringCursor = 0;
    for (let i = 0; i < this._ringCap; i++) {
      this._rings[i] = {
        active: false,
        life: 0,
        maxLife: 0.45,
        pos: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        billboard: true,
        startScale: 0.4,
        endScale: 5.0,
        intensity: 1.5,
        r: 1, g: 1, b: 1,
      };
      this._ringMesh.setMatrixAt(i, this._zeroMat);
      this._ringMesh.setColorAt(i, this._whiteColor);
    }
    this._ringMesh.instanceMatrix.needsUpdate = true;
    if (this._ringMesh.instanceColor) this._ringMesh.instanceColor.needsUpdate = true;
    this.group.add(this._ringMesh);

    // -----------------------------------------------------------------------
    // 4. FACETED CEL CORE POP POOL (InstancedMesh icosahedron — 1 draw call!)
    // -----------------------------------------------------------------------
    this._coreGeo = new THREE.IcosahedronGeometry(1, 0);
    this._coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    this._coreMesh = new THREE.InstancedMesh(this._coreGeo, this._coreMat, this._explosionCap);
    this._coreMesh.name = 'vfxExplosionCores';
    this._coreMesh.frustumCulled = false;
    this._coreMesh.renderOrder = 12;
    this._coreMesh.visible = false;

    this._cores = new Array(this._explosionCap);
    this._coreCursor = 0;
    for (let i = 0; i < this._explosionCap; i++) {
      this._cores[i] = {
        active: false,
        life: 0,
        maxLife: 0.28,
        pos: new THREE.Vector3(),
        rotY: 0,
        rotX: 0,
        spin: 6.0,
        startScale: 0.3,
        endScale: 2.2,
        intensity: 1.6,
        r: 1, g: 0.9, b: 0.7,
      };
      this._coreMesh.setMatrixAt(i, this._zeroMat);
      this._coreMesh.setColorAt(i, this._whiteColor);
    }
    this._coreMesh.instanceMatrix.needsUpdate = true;
    if (this._coreMesh.instanceColor) this._coreMesh.instanceColor.needsUpdate = true;
    this.group.add(this._coreMesh);

    // -----------------------------------------------------------------------
    // 5. CYAN ENERGY GRAPPLE TETHER (Camera-facing ribbon — 1 draw call!)
    // -----------------------------------------------------------------------
    this._tetherGeo = buildTetherRibbonGeometry(TETHER_SEGMENTS);
    this._tetherMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uTension: { value: 0.8 },
        uColor: { value: new THREE.Color(PALETTE.vanguard.cyan) },
        uCoreColor: { value: new THREE.Color('#e0fbff') },
      },
      vertexShader: TETHER_VERT,
      fragmentShader: TETHER_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this._tetherMesh = new THREE.Mesh(this._tetherGeo, this._tetherMat);
    this._tetherMesh.name = 'vfxGrappleTether';
    this._tetherMesh.visible = false;
    this._tetherMesh.frustumCulled = false;
    this._tetherMesh.renderOrder = 13;
    this.group.add(this._tetherMesh);

    // -----------------------------------------------------------------------
    // 6. MUZZLE SMOKE POOL (Normal-blended soft puffs — 1 draw call when active!)
    // -----------------------------------------------------------------------
    this._smokeGeo = new THREE.PlaneGeometry(1, 1);
    this._smokeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: tex ? tex.glowSprite : null,
      transparent: true,
      opacity: 0.34,
      blending: THREE.NormalBlending,
      depthWrite: false,
      fog: true,
    });
    this._smokeMesh = new THREE.InstancedMesh(this._smokeGeo, this._smokeMat, this._smokeCap);
    this._smokeMesh.name = 'vfxMuzzleSmoke';
    this._smokeMesh.frustumCulled = false;
    this._smokeMesh.renderOrder = 8;
    this._smokeMesh.visible = false;

    this._smoke = new Array(this._smokeCap);
    this._smokeCursor = 0;
    for (let i = 0; i < this._smokeCap; i++) {
      this._smoke[i] = {
        active: false,
        life: 0,
        maxLife: 0.65,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        drag: 3.4,
        rise: 1.1,
        startScale: 0.14,
        endScale: 0.65,
        r: 0.72, g: 0.77, b: 0.85,
        alphaBase: 1.0,
      };
      this._smokeMesh.setMatrixAt(i, this._zeroMat);
      this._smokeMesh.setColorAt(i, this._smokeColor);
    }
    this._smokeMesh.instanceMatrix.needsUpdate = true;
    if (this._smokeMesh.instanceColor) this._smokeMesh.instanceColor.needsUpdate = true;
    this.group.add(this._smokeMesh);

    // -----------------------------------------------------------------------
    // 7. SPINNING BRASS SHELL CASING POOL (InstancedMesh — 1 draw call when active!)
    // -----------------------------------------------------------------------
    this._casingGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.052, 6);
    this._casingGeo.rotateZ(Math.PI * 0.5);
    this._casingMat = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      emissive: 0x3b2a0a,
      emissiveIntensity: 0.65,
      specular: 0xfff4c8,
      shininess: 95,
    });
    this._casingMesh = new THREE.InstancedMesh(this._casingGeo, this._casingMat, this._casingCap);
    this._casingMesh.name = 'vfxShellCasings';
    this._casingMesh.frustumCulled = false;
    this._casingMesh.visible = false;

    this._casings = new Array(this._casingCap);
    this._casingCursor = 0;
    for (let i = 0; i < this._casingCap; i++) {
      this._casings[i] = {
        active: false,
        life: 0,
        maxLife: 1.25,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        canBounce: true,
        bounces: 0,
        scale: 1.0,
      };
      this._casingMesh.setMatrixAt(i, this._zeroMat);
      this._casingMesh.setColorAt(i, this._brassColor);
    }
    this._casingMesh.instanceMatrix.needsUpdate = true;
    if (this._casingMesh.instanceColor) this._casingMesh.instanceColor.needsUpdate = true;
    this.group.add(this._casingMesh);

    // -----------------------------------------------------------------------
    // 8. DEBRIS CHIPS POOL (InstancedMesh non-uniform shrapnel — 1 draw call when active!)
    // -----------------------------------------------------------------------
    this._chipGeo = new THREE.BoxGeometry(0.09, 0.042, 0.072);
    this._chipMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      emissive: 0x161b26,
      emissiveIntensity: 0.45,
    });
    this._chipMesh = new THREE.InstancedMesh(this._chipGeo, this._chipMat, this._chipCap);
    this._chipMesh.name = 'vfxDebrisChips';
    this._chipMesh.frustumCulled = false;
    this._chipMesh.visible = false;

    this._chips = new Array(this._chipCap);
    this._chipCursor = 0;
    for (let i = 0; i < this._chipCap; i++) {
      this._chips[i] = {
        active: false,
        life: 0,
        maxLife: 0.65,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        scaleX: 1,
        scaleY: 1,
        scaleZ: 1,
        canBounce: true,
        r: 0.65, g: 0.72, b: 0.8,
      };
      this._chipMesh.setMatrixAt(i, this._zeroMat);
      this._chipMesh.setColorAt(i, this._whiteColor);
    }
    this._chipMesh.instanceMatrix.needsUpdate = true;
    if (this._chipMesh.instanceColor) this._chipMesh.instanceColor.needsUpdate = true;
    this.group.add(this._chipMesh);

    // -----------------------------------------------------------------------
    // 9. AFTERBURNER MACH-DIAMOND CONE POOL (InstancedMesh — 1 draw call when active!)
    // -----------------------------------------------------------------------
    this._coneGeo = buildAfterburnerConeGeometry();
    this._coneMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: CONE_VERT,
      fragmentShader: CONE_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this._coneMesh = new THREE.InstancedMesh(this._coneGeo, this._coneMat, this._coneCap);
    this._coneMesh.name = 'vfxAfterburnerCones';
    this._coneMesh.frustumCulled = false;
    this._coneMesh.renderOrder = 11;
    this._coneMesh.visible = false;

    this._cones = new Array(this._coneCap);
    this._coneCursor = 0;
    for (let i = 0; i < this._coneCap; i++) {
      this._cones[i] = {
        active: false,
        life: 0,
        maxLife: 0.08,
        pos: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        radius: 0.6,
        length: 2.8,
        r: 0.2, g: 0.85, b: 1.0,
      };
      this._coneMesh.setMatrixAt(i, this._zeroMat);
      this._coneMesh.setColorAt(i, this._cyanColor);
    }
    this._coneMesh.instanceMatrix.needsUpdate = true;
    if (this._coneMesh.instanceColor) this._coneMesh.instanceColor.needsUpdate = true;
    this.group.add(this._coneMesh);

    if (this._scene) {
      this._scene.add(this.group);
    }
  }

  // Fast xorshift32 PRNG in [0, 1) (zero GC)
  _rand() {
    let x = this._rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this._rngState = x >>> 0;
    return this._rngState / 4294967296;
  }

  _allocParticle() {
    const slot = this._particles[this._particleCursor];
    this._particleCursor = (this._particleCursor + 1) % this._particleCap;
    return slot;
  }

  _allocTracer() {
    const slot = this._tracers[this._tracerCursor];
    this._tracerCursor = (this._tracerCursor + 1) % this._tracerCap;
    return slot;
  }

  _allocRing() {
    const slot = this._rings[this._ringCursor];
    this._ringCursor = (this._ringCursor + 1) % this._ringCap;
    return slot;
  }

  _allocCore() {
    const slot = this._cores[this._coreCursor];
    this._coreCursor = (this._coreCursor + 1) % this._explosionCap;
    return slot;
  }

  _allocSmoke() {
    const slot = this._smoke[this._smokeCursor];
    this._smokeCursor = (this._smokeCursor + 1) % this._smokeCap;
    return slot;
  }

  _allocCasing() {
    const slot = this._casings[this._casingCursor];
    this._casingCursor = (this._casingCursor + 1) % this._casingCap;
    return slot;
  }

  _allocChip() {
    const slot = this._chips[this._chipCursor];
    this._chipCursor = (this._chipCursor + 1) % this._chipCap;
    return slot;
  }

  _allocCone() {
    const slot = this._cones[this._coneCursor];
    this._coneCursor = (this._coneCursor + 1) % this._coneCap;
    return slot;
  }

  /**
   * Manually set active render camera (also auto-captured during render!).
   */
  setCamera(camera) {
    this._camera = camera || null;
  }

  /**
   * Connects an optional screen-flash handler (e.g. `motionBlur.triggerFlash`).
   */
  setScreenFlashHandler(fn) {
    this._screenFlashHandler = typeof fn === 'function' ? fn : null;
  }

  /**
   * Triggers a crisp radial screen flash for big explosions / hyperspace jumps
   * (no-op cleanly if no handler is connected).
   */
  triggerScreenFlash(intensity = 0.45, color = '#fff2d6') {
    if (this._screenFlashHandler) {
      this._screenFlashHandler(intensity, color);
    }
  }

  /**
   * Upgraded Muzzle Flash:
   *  - Hot white-core flash pop
   *  - Crisp colored additive halo bloom
   *  - Directional forward barrel star-jet streak!
   */
  spawnMuzzleFlash(pos, dir, colorHex = PALETTE.vanguard.cyanSoft, scale = 1.0) {
    readVec3(pos, this._tmpA);
    readVec3(dir, this._tmpDir, 0, 0, 1);
    if (this._tmpDir.lengthSq() > 0.0001) this._tmpDir.normalize();
    else this._tmpDir.set(0, 0, 1);

    this._tmpColor.set(colorHex);

    // 1. Outer colored glow halo
    const p1 = this._allocParticle();
    p1.active = true;
    p1.life = 0;
    p1.maxLife = 0.09;
    p1.pos.copy(this._tmpA).addScaledVector(this._tmpDir, 0.14 * scale);
    p1.vel.copy(this._tmpDir).multiplyScalar(2.1 * scale);
    p1.drag = 8.5;
    p1.startScale = 0.88 * scale;
    p1.endScale = 0.14 * scale;
    p1.intensity = 2.0;
    p1.r = this._tmpColor.r; p1.g = this._tmpColor.g; p1.b = this._tmpColor.b;

    // 2. Tighter blazing white-hot core pop
    const p2 = this._allocParticle();
    p2.active = true;
    p2.life = 0;
    p2.maxLife = 0.048;
    p2.pos.copy(this._tmpA).addScaledVector(this._tmpDir, 0.04 * scale);
    p2.vel.set(0, 0, 0);
    p2.drag = 0;
    p2.startScale = 0.50 * scale;
    p2.endScale = 0.06 * scale;
    p2.intensity = 2.75;
    p2.r = 1.0; p2.g = 0.99; p2.b = 0.95;

    // 3. Sharp directional forward muzzle jet (crossed-quad star burst!)
    const jet = this._allocTracer();
    const jetLen = (0.72 + this._rand() * 0.36) * scale;
    jet.active = true;
    jet.life = 0;
    jet.maxLife = 0.045;
    jet.pos.copy(this._tmpA).addScaledVector(this._tmpDir, jetLen * 0.45);
    jet.vel.copy(this._tmpDir).multiplyScalar(2.8 * scale);
    jet.quat.setFromUnitVectors(FWD_Z, this._tmpDir);
    jet.width = 0.24 * scale;
    jet.length = jetLen;
    jet.intensity = 2.4;
    jet.r = Math.min(1, this._tmpColor.r * 0.45 + 0.6);
    jet.g = Math.min(1, this._tmpColor.g * 0.45 + 0.6);
    jet.b = Math.min(1, this._tmpColor.b * 0.45 + 0.58);

    // 4. Tiny oblique barrel spark flick for kinetic snap
    const sp = this._allocTracer();
    this._tmpB.set(
      this._tmpDir.x + (this._rand() - 0.5) * 1.4,
      this._tmpDir.y + (this._rand() - 0.5) * 1.4,
      this._tmpDir.z + (this._rand() - 0.5) * 1.4
    ).normalize();
    sp.active = true;
    sp.life = 0;
    sp.maxLife = 0.065;
    sp.pos.copy(this._tmpA).addScaledVector(this._tmpDir, 0.06 * scale);
    sp.vel.copy(this._tmpB).multiplyScalar((7.5 + this._rand() * 4.5) * scale);
    sp.quat.setFromUnitVectors(FWD_Z, this._tmpB);
    sp.width = 0.042 * scale;
    sp.length = 0.34 * scale;
    sp.intensity = 2.1;
    sp.r = 1.0; sp.g = Math.min(1, this._tmpColor.g + 0.4); sp.b = Math.min(1, this._tmpColor.b + 0.25);
  }

  /**
   * Upgraded Tracer:
   *  - Vivid colored outer plasma/slug halo
   *  - Razor-crisp hotter white-core spine streak!
   *  - Subtle ion bead glow for long crisp shots!
   */
  spawnTracer(startPos, endPos, colorHex = PALETTE.vanguard.cyan, width = 0.10, life = 0.14) {
    readVec3(startPos, this._tmpA);
    readVec3(endPos, this._tmpB);
    this._tmpDir.subVectors(this._tmpB, this._tmpA);
    const totalLen = this._tmpDir.length();
    if (totalLen < 0.05) return;
    this._tmpDir.multiplyScalar(1 / totalLen);

    const clampedLen = Math.min(totalLen, 160);
    const baseWidth = Math.max(0.03, width);
    const baseLife = Math.max(0.04, life);
    this._tmpColor.set(colorHex);

    // Midpoint quaternion shared by outer halo + inner white core
    this._tmpC.copy(this._tmpA).addScaledVector(this._tmpDir, clampedLen * 0.5);
    this._tmpQuat.setFromUnitVectors(FWD_Z, this._tmpDir);

    // 1. Colored outer streak halo
    const outer = this._allocTracer();
    outer.active = true;
    outer.life = 0;
    outer.maxLife = baseLife;
    outer.pos.copy(this._tmpC);
    outer.vel.set(0, 0, 0);
    outer.quat.copy(this._tmpQuat);
    outer.width = baseWidth;
    outer.length = clampedLen;
    outer.intensity = 2.0;
    outer.r = this._tmpColor.r; outer.g = this._tmpColor.g; outer.b = this._tmpColor.b;

    // 2. Blazing white-hot inner core streak (42% thickness, burns out crisply)
    const core = this._allocTracer();
    core.active = true;
    core.life = 0;
    core.maxLife = baseLife * 0.72;
    core.pos.copy(this._tmpC);
    core.vel.set(0, 0, 0);
    core.quat.copy(this._tmpQuat);
    core.width = Math.max(0.018, baseWidth * 0.42);
    core.length = clampedLen * 0.96;
    core.intensity = 2.65;
    core.r = Math.min(1, this._tmpColor.r * 0.25 + 0.8);
    core.g = Math.min(1, this._tmpColor.g * 0.25 + 0.8);
    core.b = Math.min(1, this._tmpColor.b * 0.2 + 0.82);

    // 3. Subtle fast ion glints along longer shots for trailing readability
    if (clampedLen > 8.0) {
      const bead = this._allocParticle();
      bead.active = true;
      bead.life = 0;
      bead.maxLife = baseLife * 0.95;
      bead.pos.copy(this._tmpA).addScaledVector(this._tmpDir, Math.min(3.5, clampedLen * 0.22));
      bead.vel.copy(this._tmpDir).multiplyScalar(14.0);
      bead.drag = 6.0;
      bead.startScale = Math.max(0.18, baseWidth * 2.2);
      bead.endScale = 0.04;
      bead.intensity = 1.25;
      bead.r = this._tmpColor.r; bead.g = this._tmpColor.g; bead.b = this._tmpColor.b;
    }
  }

  /**
   * Ejects a tiny spinning metallic brass shell casing from the right side of ballistic weapons!
   * Realistic arc, multi-axis tumble, and crisp hangar floor bounce.
   */
  spawnShellCasing(pos, rightDir = null, upDir = null, inheritedVel = null) {
    readVec3(pos, this._tmpA);
    readVec3(rightDir, this._tmpB, 1, 0, 0);
    if (this._tmpB.lengthSq() > 0.0001) this._tmpB.normalize();
    else this._tmpB.set(1, 0, 0);

    readVec3(upDir, this._tmpC, 0, 1, 0);
    if (this._tmpC.lengthSq() > 0.0001) this._tmpC.normalize();
    else this._tmpC.set(0, 1, 0);

    readVec3(inheritedVel, this._tmpD, 0, 0, 0);

    // Forward axis perpendicular to right & up for subtle rearward ejection drift
    this._tmpDir.crossVectors(this._tmpC, this._tmpB).normalize();

    const c = this._allocCasing();
    c.active = true;
    c.life = 0;
    c.maxLife = 1.05 + this._rand() * 0.42;
    c.pos.copy(this._tmpA);
    c.canBounce = this._tmpA.y >= 0.0;
    c.bounces = 0;
    c.scale = 0.92 + this._rand() * 0.22;

    const sideSpd = 2.4 + this._rand() * 1.4;
    const upSpd = 1.85 + this._rand() * 1.15;
    const backSpd = -0.35 - this._rand() * 0.75;
    c.vel.set(
      this._tmpD.x + this._tmpB.x * sideSpd + this._tmpC.x * upSpd + this._tmpDir.x * backSpd,
      this._tmpD.y + this._tmpB.y * sideSpd + this._tmpC.y * upSpd + this._tmpDir.y * backSpd,
      this._tmpD.z + this._tmpB.z * sideSpd + this._tmpC.z * upSpd + this._tmpDir.z * backSpd
    );

    c.rot.set(this._rand() * Math.PI, this._rand() * Math.PI, this._rand() * Math.PI);
    c.angVel.set(
      (this._rand() - 0.5) * 28,
      (this._rand() - 0.5) * 28,
      (this._rand() > 0.5 ? 1 : -1) * (14 + this._rand() * 16)
    );
  }

  /**
   * Wispy soft translucent gun smoke puffs drifting & expanding from the barrel!
   */
  spawnMuzzleSmoke(pos, dir = null, count = 2) {
    readVec3(pos, this._tmpA);
    readVec3(dir, this._tmpDir, 0, 0, 1);
    if (this._tmpDir.lengthSq() > 0.0001) this._tmpDir.normalize();
    else this._tmpDir.set(0, 0, 1);

    const n = Math.max(1, Math.min(Math.round(count) || 1, 6));
    for (let i = 0; i < n; i++) {
      const s = this._allocSmoke();
      s.active = true;
      s.life = 0;
      s.maxLife = 0.48 + this._rand() * 0.34;
      s.pos.copy(this._tmpA).addScaledVector(this._tmpDir, 0.08 + i * 0.12);
      const fwdSpd = 1.6 + this._rand() * 2.1;
      s.vel.set(
        this._tmpDir.x * fwdSpd + (this._rand() - 0.5) * 0.85,
        this._tmpDir.y * fwdSpd + 0.55 + this._rand() * 0.55,
        this._tmpDir.z * fwdSpd + (this._rand() - 0.5) * 0.85
      );
      s.drag = 3.2 + this._rand() * 1.4;
      s.rise = 0.9 + this._rand() * 0.55;
      s.startScale = 0.14 + this._rand() * 0.08;
      s.endScale = 0.55 + this._rand() * 0.36;
      const tone = 0.68 + this._rand() * 0.18;
      s.r = tone * 0.96;
      s.g = tone;
      s.b = Math.min(1, tone * 1.08);
      s.alphaBase = 0.65 + this._rand() * 0.35;
    }
  }

  /**
   * Crisp flying metallic armor / rock debris chips on solid wall, hull, or asteroid hits!
   */
  spawnDebrisChips(pos, normal = null, colorHex = '#94a3b8', count = 5) {
    readVec3(pos, this._tmpA);
    readVec3(normal, this._tmpDir, 0, 1, 0);
    if (this._tmpDir.lengthSq() > 0.0001) this._tmpDir.normalize();
    else this._tmpDir.set(0, 1, 0);

    this._tmpColor.set(colorHex);
    const n = Math.max(1, Math.min(Math.round(count) || 3, 12));

    for (let i = 0; i < n; i++) {
      const ch = this._allocChip();
      ch.active = true;
      ch.life = 0;
      ch.maxLife = 0.48 + this._rand() * 0.38;
      ch.pos.copy(this._tmpA).addScaledVector(this._tmpDir, 0.05);
      ch.canBounce = this._tmpA.y >= 0.0;

      // Cone spray biased along surface normal
      this._tmpB.set(
        this._tmpDir.x + (this._rand() - 0.5) * 1.45,
        this._tmpDir.y + (this._rand() - 0.5) * 1.45,
        this._tmpDir.z + (this._rand() - 0.5) * 1.45
      ).normalize();
      const spd = 4.2 + this._rand() * 8.8;
      ch.vel.copy(this._tmpB).multiplyScalar(spd);
      ch.vel.y += 1.4; // crisp upward pop

      ch.rot.set(this._rand() * Math.PI * 2, this._rand() * Math.PI * 2, this._rand() * Math.PI * 2);
      ch.angVel.set(
        (this._rand() - 0.5) * 22,
        (this._rand() - 0.5) * 22,
        (this._rand() - 0.5) * 22
      );

      const base = 0.65 + this._rand() * 0.95;
      ch.scaleX = base * (0.7 + this._rand() * 0.7);
      ch.scaleY = base * (0.5 + this._rand() * 0.6);
      ch.scaleZ = base * (0.7 + this._rand() * 0.7);

      const shade = 0.78 + this._rand() * 0.38;
      ch.r = Math.min(1, this._tmpColor.r * shade);
      ch.g = Math.min(1, this._tmpColor.g * shade);
      ch.b = Math.min(1, this._tmpColor.b * shade);
    }

    // Pair with 2 hot ricochet spark needles for crisp metallic crunch
    for (let i = 0; i < 2; i++) {
      const sp = this._allocTracer();
      this._tmpB.set(
        this._tmpDir.x + (this._rand() - 0.5) * 1.35,
        this._tmpDir.y + (this._rand() - 0.5) * 1.35,
        this._tmpDir.z + (this._rand() - 0.5) * 1.35
      ).normalize();
      sp.active = true;
      sp.life = 0;
      sp.maxLife = 0.12 + this._rand() * 0.08;
      sp.pos.copy(this._tmpA);
      sp.vel.copy(this._tmpB).multiplyScalar(8.5 + this._rand() * 7.0);
      sp.quat.setFromUnitVectors(FWD_Z, this._tmpB);
      sp.width = 0.05;
      sp.length = 0.45 + this._rand() * 0.35;
      sp.intensity = 2.1;
      sp.r = 1.0; sp.g = 0.85; sp.b = 0.52;
    }
  }

  /**
   * Dramatic layered Mach-diamond plasma cone behind Viper-Mk4 / fighter thrusters!
   * Call every frame while thrusting/boosting (zero-GC, 1 instanced draw call).
   */
  spawnAfterburnerCone(pos, dir = null, intensity = 1.0, colorHex = PALETTE.vanguard.cyan) {
    readVec3(pos, this._tmpA);
    readVec3(dir, this._tmpDir, 0, 0, -1);
    if (this._tmpDir.lengthSq() > 0.0001) this._tmpDir.normalize();
    else this._tmpDir.set(0, 0, -1);

    const k = Math.max(0.15, Math.min(Number(intensity) || 1.0, 2.5));
    this._tmpColor.set(colorHex);
    this._tmpQuat.setFromUnitVectors(FWD_Z, this._tmpDir);

    // Outer plasma shroud cone
    const outer = this._allocCone();
    outer.active = true;
    outer.life = 0;
    outer.maxLife = 0.075;
    outer.pos.copy(this._tmpA);
    outer.quat.copy(this._tmpQuat);
    outer.radius = 0.48 * (0.72 + k * 0.42);
    outer.length = 1.9 + k * 2.55;
    outer.r = this._tmpColor.r;
    outer.g = this._tmpColor.g;
    outer.b = this._tmpColor.b;

    // Hot inner white-tinted Mach-diamond core cone
    const inner = this._allocCone();
    inner.active = true;
    inner.life = 0;
    inner.maxLife = 0.06;
    inner.pos.copy(this._tmpA).addScaledVector(this._tmpDir, 0.05);
    inner.quat.copy(this._tmpQuat);
    inner.radius = 0.25 * (0.72 + k * 0.36);
    inner.length = 1.15 + k * 1.55;
    inner.r = Math.min(1, this._tmpColor.r * 0.35 + 0.72);
    inner.g = Math.min(1, this._tmpColor.g * 0.35 + 0.72);
    inner.b = Math.min(1, this._tmpColor.b * 0.3 + 0.78);
  }

  /**
   * Spellbreak-style cel explosion:
   *  - Faceted bright core pop
   *  - Dual expanding stylized shockwave rings
   *  - Additive soft fireball flash + radial flying spark needles + hull chips!
   */
  spawnExplosion(pos, radius = 4.0, colorHex = PALETTE.vanguard.amber) {
    readVec3(pos, this._tmpA);
    this._tmpColor.set(colorHex);
    const r = Math.max(0.6, radius);

    // 1. Faceted angular core pop
    const core = this._allocCore();
    core.active = true;
    core.life = 0;
    core.maxLife = 0.28 + Math.min(r * 0.02, 0.22);
    core.pos.copy(this._tmpA);
    core.rotX = this._rand() * Math.PI * 2;
    core.rotY = this._rand() * Math.PI * 2;
    core.spin = 7.5;
    core.startScale = r * 0.22;
    core.endScale = r * 0.82;
    core.intensity = 1.9;
    core.r = Math.min(1, this._tmpColor.r * 0.65 + 0.55);
    core.g = Math.min(1, this._tmpColor.g * 0.65 + 0.52);
    core.b = Math.min(1, this._tmpColor.b * 0.55 + 0.45);

    // 2. Primary crisp cel shockwave ring (camera-facing)
    const ring1 = this._allocRing();
    ring1.active = true;
    ring1.life = 0;
    ring1.maxLife = 0.42 + Math.min(r * 0.025, 0.25);
    ring1.pos.copy(this._tmpA);
    ring1.billboard = true;
    ring1.startScale = r * 0.25;
    ring1.endScale = r * 2.15;
    ring1.intensity = 1.85;
    ring1.r = this._tmpColor.r; ring1.g = this._tmpColor.g; ring1.b = this._tmpColor.b;

    // 3. Secondary flat equatorial ring (adds awesome 3D volume!)
    const ring2 = this._allocRing();
    ring2.active = true;
    ring2.life = 0;
    ring2.maxLife = 0.52 + Math.min(r * 0.025, 0.25);
    ring2.pos.copy(this._tmpA);
    ring2.billboard = false;
    ring2.quat.setFromAxisAngle(this._tmpC.set(1, 0, 0), Math.PI * 0.5);
    ring2.startScale = r * 0.3;
    ring2.endScale = r * 2.65;
    ring2.intensity = 1.35;
    ring2.r = Math.min(1, this._tmpColor.r + 0.35);
    ring2.g = Math.min(1, this._tmpColor.g + 0.25);
    ring2.b = Math.min(1, this._tmpColor.b + 0.2);

    // 4. Big soft center bloom flash
    const flash = this._allocParticle();
    flash.active = true;
    flash.life = 0;
    flash.maxLife = 0.34;
    flash.pos.copy(this._tmpA);
    flash.vel.set(0, 0, 0);
    flash.drag = 0;
    flash.startScale = r * 1.45;
    flash.endScale = r * 2.85;
    flash.intensity = 2.0;
    flash.r = Math.min(1, this._tmpColor.r * 0.7 + 0.4);
    flash.g = Math.min(1, this._tmpColor.g * 0.6 + 0.32);
    flash.b = Math.min(1, this._tmpColor.b * 0.45 + 0.25);

    // 5. Radial cel glow puffs
    const puffCount = r >= 6 ? 8 : 5;
    for (let i = 0; i < puffCount; i++) {
      const p = this._allocParticle();
      const theta = this._rand() * Math.PI * 2;
      const z = this._rand() * 2 - 1;
      const rad = Math.sqrt(Math.max(0, 1 - z * z));
      const spd = r * (1.8 + this._rand() * 2.4);
      p.active = true;
      p.life = 0;
      p.maxLife = 0.35 + this._rand() * 0.28;
      p.pos.copy(this._tmpA);
      p.vel.set(rad * Math.cos(theta) * spd, z * spd, rad * Math.sin(theta) * spd);
      p.drag = 3.2;
      p.startScale = r * (0.42 + this._rand() * 0.3);
      p.endScale = r * 0.08;
      p.intensity = 1.4;
      p.r = this._tmpColor.r; p.g = this._tmpColor.g; p.b = this._tmpColor.b;
    }

    // 6. Fast radial spark needles (using tracer pool!)
    const sparkCount = r >= 6 ? 8 : 5;
    for (let i = 0; i < sparkCount; i++) {
      const tr = this._allocTracer();
      const theta = this._rand() * Math.PI * 2;
      const z = this._rand() * 2 - 1;
      const rad = Math.sqrt(Math.max(0, 1 - z * z));
      this._tmpDir.set(rad * Math.cos(theta), z, rad * Math.sin(theta)).normalize();
      const spd = r * (5.2 + this._rand() * 4.5);
      tr.active = true;
      tr.life = 0;
      tr.maxLife = 0.26 + this._rand() * 0.18;
      tr.pos.copy(this._tmpA).addScaledVector(this._tmpDir, r * 0.25);
      tr.vel.copy(this._tmpDir).multiplyScalar(spd);
      tr.quat.setFromUnitVectors(FWD_Z, this._tmpDir);
      tr.width = Math.max(0.08, r * 0.045);
      tr.length = Math.max(0.6, r * 0.55);
      tr.intensity = 1.9;
      tr.r = 1.0; tr.g = Math.min(1, this._tmpColor.g + 0.45); tr.b = Math.min(1, this._tmpColor.b + 0.3);
    }

    // 7. Subtle screen flash scaled gently by explosion proximity
    if (this._screenFlashHandler && this._camera) {
      const dist = this._camPos.distanceTo(this._tmpA);
      const reach = Math.max(22, r * 8);
      if (dist < reach) {
        const prox = 1 - dist / reach;
        this._screenFlashHandler(prox * prox * Math.min(0.45, 0.14 + r * 0.03), colorHex);
      }
    }
  }

  /**
   * Crisp directional hit spark feedback burst.
   */
  spawnImpactSpark(pos, normal = null, colorHex = PALETTE.vanguard.cyanSoft) {
    readVec3(pos, this._tmpA);
    readVec3(normal, this._tmpDir, 0, 1, 0);
    if (this._tmpDir.lengthSq() > 0.0001) this._tmpDir.normalize();
    else this._tmpDir.set(0, 1, 0);

    this._tmpColor.set(colorHex);

    const pop = this._allocParticle();
    pop.active = true;
    pop.life = 0;
    pop.maxLife = 0.11;
    pop.pos.copy(this._tmpA);
    pop.vel.set(0, 0, 0);
    pop.drag = 0;
    pop.startScale = 0.55;
    pop.endScale = 0.08;
    pop.intensity = 1.9;
    pop.r = Math.min(1, this._tmpColor.r + 0.35);
    pop.g = Math.min(1, this._tmpColor.g + 0.35);
    pop.b = Math.min(1, this._tmpColor.b + 0.35);

    for (let i = 0; i < 3; i++) {
      const sp = this._allocTracer();
      this._tmpB.set(
        this._tmpDir.x + (this._rand() - 0.5) * 1.15,
        this._tmpDir.y + (this._rand() - 0.5) * 1.15,
        this._tmpDir.z + (this._rand() - 0.5) * 1.15
      ).normalize();
      const spd = 6.5 + this._rand() * 8.5;
      sp.active = true;
      sp.life = 0;
      sp.maxLife = 0.14 + this._rand() * 0.08;
      sp.pos.copy(this._tmpA);
      sp.vel.copy(this._tmpB).multiplyScalar(spd);
      sp.quat.setFromUnitVectors(FWD_Z, this._tmpB);
      sp.width = 0.06;
      sp.length = 0.55 + this._rand() * 0.45;
      sp.intensity = 2.0;
      sp.r = this._tmpColor.r; sp.g = this._tmpColor.g; sp.b = this._tmpColor.b;
    }
  }

  /**
   * Pooled soft thruster / jetpack glow puff.
   */
  spawnJetpackPlume(pos, dir = null, intensity = 1.0, colorHex = PALETTE.vanguard.shield) {
    readVec3(pos, this._tmpA);
    readVec3(dir, this._tmpDir, 0, -1, 0);
    if (this._tmpDir.lengthSq() > 0.0001) this._tmpDir.normalize();
    else this._tmpDir.set(0, -1, 0);

    const k = Math.max(0.2, Math.min(intensity, 2.5));
    this._tmpColor.set(colorHex);

    const p = this._allocParticle();
    p.active = true;
    p.life = 0;
    p.maxLife = 0.16 + this._rand() * 0.10;
    p.pos.copy(this._tmpA);
    p.vel.set(
      this._tmpDir.x * (4.2 * k) + (this._rand() - 0.5) * 0.9,
      this._tmpDir.y * (4.2 * k) + (this._rand() - 0.5) * 0.9,
      this._tmpDir.z * (4.2 * k) + (this._rand() - 0.5) * 0.9
    );
    p.drag = 4.5;
    p.startScale = 0.34 * k;
    p.endScale = 0.85 * k;
    p.intensity = 1.05 * Math.min(k, 1.5);
    p.r = this._tmpColor.r; p.g = this._tmpColor.g; p.b = this._tmpColor.b;
  }

  /**
   * Vibrant glowing cyan energy grappling tether with animated traveling pulse wave!
   * Zero-GC: updates pre-allocated vertex Float32Array directly.
   */
  updateGrappleTether(active, startPos = null, endPos = null, tension = 0.85) {
    if (!active || !startPos || !endPos) {
      this._tetherActive = false;
      this._tetherMesh.visible = false;
      return;
    }

    this._tetherActive = true;
    this._tetherTension = Math.max(0, Math.min(1, tension));
    readVec3(startPos, this._tetherStart);
    readVec3(endPos, this._tetherEnd);
    this._tetherMesh.visible = true;
    this._rebuildTetherRibbon();
  }

  _rebuildTetherRibbon() {
    const posAttr = this._tetherGeo.attributes.position;
    const arr = posAttr.array;

    this._tDir.subVectors(this._tetherEnd, this._tetherStart);
    const dist = this._tDir.length();
    if (dist < 0.05) {
      this._tetherMesh.visible = false;
      return;
    }
    this._tDir.multiplyScalar(1 / dist);

    if (this._camera) {
      this._camera.getWorldPosition(this._camPos);
    }

    const halfWidthBase = 0.085 + (1.0 - this._tetherTension) * 0.025;
    const sagAmp = (1.0 - this._tetherTension) * Math.min(dist * 0.06, 1.2);
    const waveAmp = 0.09 + (1.0 - this._tetherTension) * 0.14;

    this._tSway.crossVectors(this._tDir, UP_VEC);
    if (this._tSway.lengthSq() < 0.001) this._tSway.set(1, 0, 0);
    else this._tSway.normalize();

    for (let i = 0; i <= TETHER_SEGMENTS; i++) {
      const t = i / TETHER_SEGMENTS;
      const envelope = Math.sin(t * Math.PI);

      this._tPoint.lerpVectors(this._tetherStart, this._tetherEnd, t);
      this._tPoint.y -= sagAmp * envelope;
      const wave = Math.sin(t * 14.0 - this._time * 22.0) * waveAmp * envelope;
      this._tPoint.addScaledVector(this._tSway, wave);

      this._tToCam.subVectors(this._camPos, this._tPoint);
      this._tSide.crossVectors(this._tDir, this._tToCam);
      if (this._tSide.lengthSq() < 0.0001) this._tSide.copy(this._tSway);
      else this._tSide.normalize();

      const w = halfWidthBase * (0.78 + 0.35 * Math.sin(t * Math.PI));
      const vIdx = i * 6;
      arr[vIdx] = this._tPoint.x - this._tSide.x * w;
      arr[vIdx + 1] = this._tPoint.y - this._tSide.y * w;
      arr[vIdx + 2] = this._tPoint.z - this._tSide.z * w;
      arr[vIdx + 3] = this._tPoint.x + this._tSide.x * w;
      arr[vIdx + 4] = this._tPoint.y + this._tSide.y * w;
      arr[vIdx + 5] = this._tPoint.z + this._tSide.z * w;
    }

    posAttr.needsUpdate = true;
    this._tetherMat.uniforms.uTime.value = this._time;
    this._tetherMat.uniforms.uTension.value = this._tetherTension;
  }

  /**
   * Dramatic Enemy Mothership arrival / Neutral Space victory hyperspace flash!
   */
  spawnHyperspaceFlash(pos, colorHex = PALETTE.vanguard.cyan) {
    readVec3(pos, this._tmpA);
    this._tmpColor.set(colorHex);

    const ring1 = this._allocRing();
    ring1.active = true;
    ring1.life = 0;
    ring1.maxLife = 0.72;
    ring1.pos.copy(this._tmpA);
    ring1.billboard = true;
    ring1.startScale = 3.0;
    ring1.endScale = 56.0;
    ring1.intensity = 2.2;
    ring1.r = this._tmpColor.r; ring1.g = this._tmpColor.g; ring1.b = this._tmpColor.b;

    const ring2 = this._allocRing();
    ring2.active = true;
    ring2.life = 0;
    ring2.maxLife = 0.58;
    ring2.pos.copy(this._tmpA);
    ring2.billboard = true;
    ring2.startScale = 1.5;
    ring2.endScale = 38.0;
    ring2.intensity = 2.0;
    ring2.r = this._magentaColor.r; ring2.g = this._magentaColor.g; ring2.b = this._magentaColor.b;

    const core = this._allocCore();
    core.active = true;
    core.life = 0;
    core.maxLife = 0.45;
    core.pos.copy(this._tmpA);
    core.rotX = 0.4;
    core.rotY = 0.8;
    core.spin = 10.0;
    core.startScale = 2.5;
    core.endScale = 18.0;
    core.intensity = 2.4;
    core.r = 0.9; core.g = 0.96; core.b = 1.0;

    for (let i = 0; i < 10; i++) {
      const tr = this._allocTracer();
      const angle = (i / 10) * Math.PI * 2 + this._rand() * 0.2;
      this._tmpDir.set(Math.cos(angle), (this._rand() - 0.5) * 0.55, Math.sin(angle)).normalize();
      tr.active = true;
      tr.life = 0;
      tr.maxLife = 0.45 + this._rand() * 0.2;
      tr.pos.copy(this._tmpA).addScaledVector(this._tmpDir, 4.0);
      tr.vel.copy(this._tmpDir).multiplyScalar(68 + this._rand() * 45);
      tr.quat.setFromUnitVectors(FWD_Z, this._tmpDir);
      tr.width = 0.65;
      tr.length = 12.0 + this._rand() * 8.0;
      tr.intensity = 2.2;
      tr.r = i % 2 === 0 ? this._tmpColor.r : this._magentaColor.r;
      tr.g = i % 2 === 0 ? this._tmpColor.g : this._magentaColor.g;
      tr.b = i % 2 === 0 ? this._tmpColor.b : this._magentaColor.b;
    }

    if (this._screenFlashHandler) {
      this._screenFlashHandler(0.55, colorHex);
    }
  }

  /**
   * Translucent expanding energy shield hit ring.
   */
  spawnShieldRipple(pos, radius = 2.2, colorHex = PALETTE.vanguard.shield) {
    readVec3(pos, this._tmpA);
    this._tmpColor.set(colorHex);
    const r = Math.max(0.5, radius);

    const ring = this._allocRing();
    ring.active = true;
    ring.life = 0;
    ring.maxLife = 0.34;
    ring.pos.copy(this._tmpA);
    ring.billboard = true;
    ring.startScale = r * 0.35;
    ring.endScale = r * 1.65;
    ring.intensity = 1.9;
    ring.r = this._tmpColor.r; ring.g = this._tmpColor.g; ring.b = this._tmpColor.b;
  }

  /**
   * Pulsing warning beacon pulse for planted M-4 "Limpet" charges!
   * Transitions from amber to urgent bright crimson as fuseProgress (0..1) climbs.
   */
  spawnLimpetBeacon(pos, fuseProgress = 0.0, colorHex = null) {
    readVec3(pos, this._tmpA);
    const p = Math.max(0, Math.min(1, fuseProgress));
    if (colorHex) {
      this._tmpColor.set(colorHex);
    } else {
      this._tmpColor.copy(this._amberColor).lerp(this._crimsonColor, p);
    }

    const g = this._allocParticle();
    g.active = true;
    g.life = 0;
    g.maxLife = 0.18;
    g.pos.copy(this._tmpA);
    g.vel.set(0, 0, 0);
    g.drag = 0;
    g.startScale = 0.72 + p * 0.55;
    g.endScale = 0.18;
    g.intensity = 1.65 + p * 0.85;
    g.r = this._tmpColor.r; g.g = this._tmpColor.g; g.b = this._tmpColor.b;

    const ring = this._allocRing();
    ring.active = true;
    ring.life = 0;
    ring.maxLife = 0.24;
    ring.pos.copy(this._tmpA);
    ring.billboard = false;
    ring.quat.setFromAxisAngle(this._tmpC.set(1, 0, 0), Math.PI * 0.5);
    ring.startScale = 0.35;
    ring.endScale = 1.3 + p * 1.8;
    ring.intensity = 1.5 + p * 0.7;
    ring.r = this._tmpColor.r; ring.g = this._tmpColor.g; ring.b = this._tmpColor.b;
  }

  /**
   * Zero-GC per-frame simulation & instanced matrix update.
   */
  update(dt, camera = null) {
    const delta = Math.max(0, Math.min(Number(dt) || 0, 0.08));
    this._time += delta;

    if (camera) {
      this._camera = camera;
    } else if (!this._camera && this._scene && this._scene.userData && this._scene.userData.camera) {
      this._camera = this._scene.userData.camera;
    }

    if (this._camera) {
      this._camera.getWorldQuaternion(this._camQuat);
      this._camera.getWorldPosition(this._camPos);
    } else {
      this._camQuat.identity();
    }

    // 1. Glow sprites
    let activeP = 0;
    let dirtyP = false;
    for (let i = 0; i < this._particleCap; i++) {
      const p = this._particles[i];
      if (!p.active) continue;
      p.life += delta;
      if (p.life >= p.maxLife) {
        p.active = false;
        this._glowMesh.setMatrixAt(i, this._zeroMat);
        dirtyP = true;
        continue;
      }
      activeP++;
      dirtyP = true;
      const t = p.life / p.maxLife;
      const inv = 1 - t;
      if (p.drag > 0) {
        p.vel.multiplyScalar(Math.exp(-p.drag * delta));
      }
      p.pos.addScaledVector(p.vel, delta);

      const s = p.startScale + (p.endScale - p.startScale) * t;
      this._tmpScale.set(s, s, s);
      this._tmpMat.compose(p.pos, this._camQuat, this._tmpScale);
      this._glowMesh.setMatrixAt(i, this._tmpMat);

      const fade = inv * inv * p.intensity;
      this._tmpColor.setRGB(p.r * fade, p.g * fade, p.b * fade);
      this._glowMesh.setColorAt(i, this._tmpColor);
    }
    if (dirtyP) {
      this._glowMesh.instanceMatrix.needsUpdate = true;
      if (this._glowMesh.instanceColor) this._glowMesh.instanceColor.needsUpdate = true;
    }
    this._activeParticles = activeP;
    this._glowMesh.visible = activeP > 0;

    // 2. Tracers / spark needles
    let activeT = 0;
    let dirtyT = false;
    for (let i = 0; i < this._tracerCap; i++) {
      const tr = this._tracers[i];
      if (!tr.active) continue;
      tr.life += delta;
      if (tr.life >= tr.maxLife) {
        tr.active = false;
        this._tracerMesh.setMatrixAt(i, this._zeroMat);
        dirtyT = true;
        continue;
      }
      activeT++;
      dirtyT = true;
      const t = tr.life / tr.maxLife;
      const inv = 1 - t;
      tr.pos.addScaledVector(tr.vel, delta);

      const w = tr.width * (0.45 + 0.55 * inv);
      this._tmpScale.set(w, w, tr.length);
      this._tmpMat.compose(tr.pos, tr.quat, this._tmpScale);
      this._tracerMesh.setMatrixAt(i, this._tmpMat);

      const fade = inv * tr.intensity;
      this._tmpColor.setRGB(tr.r * fade, tr.g * fade, tr.b * fade);
      this._tracerMesh.setColorAt(i, this._tmpColor);
    }
    if (dirtyT) {
      this._tracerMesh.instanceMatrix.needsUpdate = true;
      if (this._tracerMesh.instanceColor) this._tracerMesh.instanceColor.needsUpdate = true;
    }
    this._activeTracers = activeT;
    this._tracerMesh.visible = activeT > 0;

    // 3. Shockwave rings
    let activeR = 0;
    let dirtyR = false;
    for (let i = 0; i < this._ringCap; i++) {
      const rg = this._rings[i];
      if (!rg.active) continue;
      rg.life += delta;
      if (rg.life >= rg.maxLife) {
        rg.active = false;
        this._ringMesh.setMatrixAt(i, this._zeroMat);
        dirtyR = true;
        continue;
      }
      activeR++;
      dirtyR = true;
      const t = rg.life / rg.maxLife;
      const eased = 1 - (1 - t) * (1 - t) * (1 - t);
      const s = rg.startScale + (rg.endScale - rg.startScale) * eased;
      this._tmpScale.set(s, s, s);
      const q = rg.billboard ? this._camQuat : rg.quat;
      this._tmpMat.compose(rg.pos, q, this._tmpScale);
      this._ringMesh.setMatrixAt(i, this._tmpMat);

      const fade = (1 - t) * (1 - t) * rg.intensity;
      this._tmpColor.setRGB(rg.r * fade, rg.g * fade, rg.b * fade);
      this._ringMesh.setColorAt(i, this._tmpColor);
    }
    if (dirtyR) {
      this._ringMesh.instanceMatrix.needsUpdate = true;
      if (this._ringMesh.instanceColor) this._ringMesh.instanceColor.needsUpdate = true;
    }
    this._activeRings = activeR;
    this._ringMesh.visible = activeR > 0;

    // 4. Faceted cel explosion cores
    let activeC = 0;
    let dirtyC = false;
    for (let i = 0; i < this._explosionCap; i++) {
      const c = this._cores[i];
      if (!c.active) continue;
      c.life += delta;
      if (c.life >= c.maxLife) {
        c.active = false;
        this._coreMesh.setMatrixAt(i, this._zeroMat);
        dirtyC = true;
        continue;
      }
      activeC++;
      dirtyC = true;
      const t = c.life / c.maxLife;
      const eased = 1 - (1 - t) * (1 - t);
      const s = c.startScale + (c.endScale - c.startScale) * eased;
      c.rotY += c.spin * delta;
      c.rotX += c.spin * 0.55 * delta;
      this._tmpQuat.setFromEuler(this._tmpEuler.set(c.rotX, c.rotY, 0));
      this._tmpScale.set(s, s, s);
      this._tmpMat.compose(c.pos, this._tmpQuat, this._tmpScale);
      this._coreMesh.setMatrixAt(i, this._tmpMat);

      const fade = (1 - t) * (1 - t) * c.intensity;
      this._tmpColor.setRGB(c.r * fade, c.g * fade, c.b * fade);
      this._coreMesh.setColorAt(i, this._tmpColor);
    }
    if (dirtyC) {
      this._coreMesh.instanceMatrix.needsUpdate = true;
      if (this._coreMesh.instanceColor) this._coreMesh.instanceColor.needsUpdate = true;
    }
    this._activeCores = activeC;
    this._coreMesh.visible = activeC > 0;

    // 5. Keep tether animation alive even if start/end haven't moved this tick
    if (this._tetherActive && this._tetherMesh.visible) {
      this._rebuildTetherRibbon();
    }

    // 6. Normal-blended muzzle smoke puffs
    let activeS = 0;
    let dirtyS = false;
    for (let i = 0; i < this._smokeCap; i++) {
      const s = this._smoke[i];
      if (!s.active) continue;
      s.life += delta;
      if (s.life >= s.maxLife) {
        s.active = false;
        this._smokeMesh.setMatrixAt(i, this._zeroMat);
        dirtyS = true;
        continue;
      }
      activeS++;
      dirtyS = true;
      const t = s.life / s.maxLife;
      const eased = 1 - (1 - t) * (1 - t);
      s.vel.multiplyScalar(Math.exp(-s.drag * delta));
      s.vel.y += s.rise * delta;
      s.pos.addScaledVector(s.vel, delta);

      const sc = s.startScale + (s.endScale - s.startScale) * eased;
      this._tmpScale.set(sc, sc, sc);
      this._tmpMat.compose(s.pos, this._camQuat, this._tmpScale);
      this._smokeMesh.setMatrixAt(i, this._tmpMat);

      // Soft brightness fade-in then dissolve (MeshBasicMaterial uses instanceColor RGB)
      const fadeIn = t < 0.14 ? t / 0.14 : 1.0;
      const fadeOut = (1 - t) * (1 - t);
      const lum = fadeIn * fadeOut * s.alphaBase;
      // Scale mesh subtly out as it dissipates to keep normal-blended edge wispy
      if (t > 0.72) {
        const shrink = 1.0 - (t - 0.72) / 0.28 * 0.35;
        this._tmpScale.set(sc * shrink, sc * shrink, sc * shrink);
        this._tmpMat.compose(s.pos, this._camQuat, this._tmpScale);
        this._smokeMesh.setMatrixAt(i, this._tmpMat);
      }
      this._tmpColor.setRGB(s.r * (0.55 + 0.45 * lum), s.g * (0.55 + 0.45 * lum), s.b * (0.55 + 0.45 * lum));
      this._smokeMesh.setColorAt(i, this._tmpColor);
    }
    if (dirtyS) {
      this._smokeMesh.instanceMatrix.needsUpdate = true;
      if (this._smokeMesh.instanceColor) this._smokeMesh.instanceColor.needsUpdate = true;
    }
    this._activeSmoke = activeS;
    this._smokeMesh.visible = activeS > 0;

    // 7. Spinning brass shell casings
    let activeCs = 0;
    let dirtyCs = false;
    for (let i = 0; i < this._casingCap; i++) {
      const cs = this._casings[i];
      if (!cs.active) continue;
      cs.life += delta;
      if (cs.life >= cs.maxLife) {
        cs.active = false;
        this._casingMesh.setMatrixAt(i, this._zeroMat);
        dirtyCs = true;
        continue;
      }
      activeCs++;
      dirtyCs = true;
      const t = cs.life / cs.maxLife;

      cs.vel.y -= 9.8 * delta;
      cs.pos.addScaledVector(cs.vel, delta);

      // Hangar deck bounce (y = 0)
      if (cs.canBounce && cs.pos.y < 0.015) {
        cs.pos.y = 0.015;
        if (cs.bounces < 2 && cs.vel.y < -0.6) {
          cs.vel.y *= -0.38;
          cs.vel.x *= 0.62;
          cs.vel.z *= 0.62;
          cs.angVel.multiplyScalar(0.58);
          cs.bounces++;
        } else {
          cs.vel.set(cs.vel.x * Math.exp(-9 * delta), 0, cs.vel.z * Math.exp(-9 * delta));
          cs.angVel.multiplyScalar(Math.exp(-7 * delta));
        }
      }

      cs.rot.x += cs.angVel.x * delta;
      cs.rot.y += cs.angVel.y * delta;
      cs.rot.z += cs.angVel.z * delta;

      const fadeScale = t > 0.8 ? cs.scale * (1 - (t - 0.8) / 0.2) : cs.scale;
      this._tmpQuat.setFromEuler(this._tmpEuler.set(cs.rot.x, cs.rot.y, cs.rot.z));
      this._tmpScale.set(fadeScale, fadeScale, fadeScale);
      this._tmpMat.compose(cs.pos, this._tmpQuat, this._tmpScale);
      this._casingMesh.setMatrixAt(i, this._tmpMat);

      // Subtle hot brass glint as casing tumbles
      const glint = 0.5 + 0.5 * Math.sin(cs.rot.x * 2.0 + cs.rot.z);
      this._tmpColor.copy(this._brassColor).lerp(this._brassHotColor, glint * 0.55);
      this._casingMesh.setColorAt(i, this._tmpColor);
    }
    if (dirtyCs) {
      this._casingMesh.instanceMatrix.needsUpdate = true;
      if (this._casingMesh.instanceColor) this._casingMesh.instanceColor.needsUpdate = true;
    }
    this._activeCasings = activeCs;
    this._casingMesh.visible = activeCs > 0;

    // 8. Debris chips (metal/rock shrapnel)
    let activeCh = 0;
    let dirtyCh = false;
    for (let i = 0; i < this._chipCap; i++) {
      const ch = this._chips[i];
      if (!ch.active) continue;
      ch.life += delta;
      if (ch.life >= ch.maxLife) {
        ch.active = false;
        this._chipMesh.setMatrixAt(i, this._zeroMat);
        dirtyCh = true;
        continue;
      }
      activeCh++;
      dirtyCh = true;
      const t = ch.life / ch.maxLife;

      ch.vel.y -= 14.0 * delta;
      ch.pos.addScaledVector(ch.vel, delta);

      if (ch.canBounce && ch.pos.y < 0.03) {
        ch.pos.y = 0.03;
        ch.vel.y *= -0.35;
        ch.vel.x *= 0.6;
        ch.vel.z *= 0.6;
        ch.angVel.multiplyScalar(0.6);
      }

      ch.rot.x += ch.angVel.x * delta;
      ch.rot.y += ch.angVel.y * delta;
      ch.rot.z += ch.angVel.z * delta;

      const fadeScale = t > 0.65 ? 1 - (t - 0.65) / 0.35 : 1.0;
      this._tmpQuat.setFromEuler(this._tmpEuler.set(ch.rot.x, ch.rot.y, ch.rot.z));
      this._tmpScale.set(ch.scaleX * fadeScale, ch.scaleY * fadeScale, ch.scaleZ * fadeScale);
      this._tmpMat.compose(ch.pos, this._tmpQuat, this._tmpScale);
      this._chipMesh.setMatrixAt(i, this._tmpMat);

      this._tmpColor.setRGB(ch.r, ch.g, ch.b);
      this._chipMesh.setColorAt(i, this._tmpColor);
    }
    if (dirtyCh) {
      this._chipMesh.instanceMatrix.needsUpdate = true;
      if (this._chipMesh.instanceColor) this._chipMesh.instanceColor.needsUpdate = true;
    }
    this._activeChips = activeCh;
    this._chipMesh.visible = activeCh > 0;

    // 9. Afterburner Mach-diamond plasma cones
    let activeCn = 0;
    let dirtyCn = false;
    this._coneMat.uniforms.uTime.value = this._time;
    for (let i = 0; i < this._coneCap; i++) {
      const cn = this._cones[i];
      if (!cn.active) continue;
      cn.life += delta;
      if (cn.life >= cn.maxLife) {
        cn.active = false;
        this._coneMesh.setMatrixAt(i, this._zeroMat);
        dirtyCn = true;
        continue;
      }
      activeCn++;
      dirtyCn = true;
      const t = cn.life / cn.maxLife;
      const inv = 1 - t;
      const rad = cn.radius * (0.75 + 0.25 * inv);
      const len = cn.length * (0.7 + 0.3 * inv);
      this._tmpScale.set(rad, rad, len);
      this._tmpMat.compose(cn.pos, cn.quat, this._tmpScale);
      this._coneMesh.setMatrixAt(i, this._tmpMat);

      const pulse = inv * 1.45;
      this._tmpColor.setRGB(cn.r * pulse, cn.g * pulse, cn.b * pulse);
      this._coneMesh.setColorAt(i, this._tmpColor);
    }
    if (dirtyCn) {
      this._coneMesh.instanceMatrix.needsUpdate = true;
      if (this._coneMesh.instanceColor) this._coneMesh.instanceColor.needsUpdate = true;
    }
    this._activeCones = activeCn;
    this._coneMesh.visible = activeCn > 0;
  }

  /**
   * Returns total active pooled VFX instances (plugs straight into perf-monitor.js).
   */
  getActiveCount() {
    return (
      this._activeParticles +
      this._activeTracers +
      this._activeRings +
      this._activeCores +
      this._activeSmoke +
      this._activeCasings +
      this._activeChips +
      this._activeCones +
      (this._tetherActive ? 1 : 0)
    );
  }

  getStats() {
    const drawCalls =
      (this._activeParticles > 0 ? 1 : 0) +
      (this._activeTracers > 0 ? 1 : 0) +
      (this._activeRings > 0 ? 1 : 0) +
      (this._activeCores > 0 ? 1 : 0) +
      (this._activeSmoke > 0 ? 1 : 0) +
      (this._activeCasings > 0 ? 1 : 0) +
      (this._activeChips > 0 ? 1 : 0) +
      (this._activeCones > 0 ? 1 : 0) +
      (this._tetherActive ? 1 : 0);

    return {
      particles: this._activeParticles,
      tracers: this._activeTracers,
      rings: this._activeRings,
      cores: this._activeCores,
      smoke: this._activeSmoke,
      casings: this._activeCasings,
      chips: this._activeChips,
      cones: this._activeCones,
      tetherActive: this._tetherActive,
      total: this.getActiveCount(),
      drawCalls,
    };
  }

  clear() {
    for (let i = 0; i < this._particleCap; i++) {
      this._particles[i].active = false;
      this._glowMesh.setMatrixAt(i, this._zeroMat);
    }
    for (let i = 0; i < this._tracerCap; i++) {
      this._tracers[i].active = false;
      this._tracerMesh.setMatrixAt(i, this._zeroMat);
    }
    for (let i = 0; i < this._ringCap; i++) {
      this._rings[i].active = false;
      this._ringMesh.setMatrixAt(i, this._zeroMat);
    }
    for (let i = 0; i < this._explosionCap; i++) {
      this._cores[i].active = false;
      this._coreMesh.setMatrixAt(i, this._zeroMat);
    }
    for (let i = 0; i < this._smokeCap; i++) {
      this._smoke[i].active = false;
      this._smokeMesh.setMatrixAt(i, this._zeroMat);
    }
    for (let i = 0; i < this._casingCap; i++) {
      this._casings[i].active = false;
      this._casingMesh.setMatrixAt(i, this._zeroMat);
    }
    for (let i = 0; i < this._chipCap; i++) {
      this._chips[i].active = false;
      this._chipMesh.setMatrixAt(i, this._zeroMat);
    }
    for (let i = 0; i < this._coneCap; i++) {
      this._cones[i].active = false;
      this._coneMesh.setMatrixAt(i, this._zeroMat);
    }

    this._glowMesh.instanceMatrix.needsUpdate = true;
    this._tracerMesh.instanceMatrix.needsUpdate = true;
    this._ringMesh.instanceMatrix.needsUpdate = true;
    this._coreMesh.instanceMatrix.needsUpdate = true;
    this._smokeMesh.instanceMatrix.needsUpdate = true;
    this._casingMesh.instanceMatrix.needsUpdate = true;
    this._chipMesh.instanceMatrix.needsUpdate = true;
    this._coneMesh.instanceMatrix.needsUpdate = true;

    this._glowMesh.visible = false;
    this._tracerMesh.visible = false;
    this._ringMesh.visible = false;
    this._coreMesh.visible = false;
    this._smokeMesh.visible = false;
    this._casingMesh.visible = false;
    this._chipMesh.visible = false;
    this._coneMesh.visible = false;
    this._tetherActive = false;
    this._tetherMesh.visible = false;

    this._activeParticles = 0;
    this._activeTracers = 0;
    this._activeRings = 0;
    this._activeCores = 0;
    this._activeSmoke = 0;
    this._activeCasings = 0;
    this._activeChips = 0;
    this._activeCones = 0;
  }

  dispose() {
    if (this.group.parent) this.group.parent.remove(this.group);
    this._glowGeo.dispose();
    this._glowMat.dispose();
    this._tracerGeo.dispose();
    this._tracerMat.dispose();
    this._ringGeo.dispose();
    this._ringMat.dispose();
    this._coreGeo.dispose();
    this._coreMat.dispose();
    this._tetherGeo.dispose();
    this._tetherMat.dispose();
    this._smokeGeo.dispose();
    this._smokeMat.dispose();
    this._casingGeo.dispose();
    this._casingMat.dispose();
    this._chipGeo.dispose();
    this._chipMat.dispose();
    this._coneGeo.dispose();
    this._coneMat.dispose();
  }
}
