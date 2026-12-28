/**
 * Space Attack 3JS — Stylized Spellbreak-Inspired Shader Library
 * Module: 1.5 Visuals & Shaders / shaders-stylized.js
 *
 * Custom WebGL2-safe (Three.js r170) GLSL shaders tuned for AMD Radeon 880M iGPU:
 *  - Quantized 2–3 band Cel/Toon shading with colored cool-indigo shadows,
 *    crisp Fresnel rim lighting, optional specular chip, canvas panel textures,
 *    and pulsing emissive masks (supports InstancedMesh & vertex colors!).
 *  - Translucent additive animated Hex-Grid + Fresnel + Hit-Ripple Shield shader.
 *  - Animated radial cyan/magenta Hyperspace Jump Streak tunnel shader.
 *  - Cached procedural Canvas textures (<= 512x512, < 3 MB total VRAM).
 */

import * as THREE from '../vendor/three.module.js';
import { PALETTE } from '../1.1 Universal Contracts/constants.js';

// ---------------------------------------------------------------------------
// 1. SHARED GLSL SHADERS (Zero-extension WebGL1/WebGL2 safe, Three.js r170)
// ---------------------------------------------------------------------------

const TOON_VERT = /* glsl */ `
  uniform vec2 uUvScale;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;
  varying vec3 vColor;

  void main() {
    vUv = uv * uUvScale;

    #ifdef USE_COLOR
      vColor = color;
    #else
      vColor = vec3(1.0);
    #endif

    #ifdef USE_INSTANCING_COLOR
      vColor *= instanceColor;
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

const TOON_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uColor;
  uniform vec3 uShadowTint;
  uniform vec3 uKeyLightDir;
  uniform vec3 uKeyLightColor;
  uniform vec3 uHemiSky;
  uniform vec3 uHemiGround;

  uniform float uBands;
  uniform float uShadowFloor;
  uniform float uHalfLambert;

  uniform vec3 uRimColor;
  uniform float uRimPower;
  uniform float uRimStrength;

  uniform vec3 uSpecColor;
  uniform float uSpecStrength;
  uniform float uSpecPower;
  uniform float uMetalness;
  uniform float uRoughness;

  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform float uMapStrength;

  uniform vec3 uEmissive;
  uniform float uEmissiveIntensity;
  uniform sampler2D uEmissiveMap;
  uniform float uHasEmissiveMap;
  uniform float uPulseSpeed;
  uniform float uPulseAmount;

  uniform float uHitFlash;
  uniform vec3 uHitFlashColor;
  uniform float uOpacity;
  uniform float uTime;

  uniform float uFogEnabled;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;
  varying vec3 vColor;

  void main() {
    vec3 N = vWorldNormal;
    float nLen = length(N);
    N = nLen > 0.0001 ? (N / nLen) : vec3(0.0, 1.0, 0.0);
    if (!gl_FrontFacing) {
      N = -N;
    }
    vec3 vRaw = cameraPosition - vWorldPos;
    float vLen = length(vRaw);
    vec3 V = vLen > 0.0001 ? (vRaw / vLen) : vec3(0.0, 0.0, 1.0);
    vec3 lRaw = uKeyLightDir;
    float lLen = length(lRaw);
    vec3 L = lLen > 0.0001 ? (lRaw / lLen) : vec3(0.0, 1.0, 0.0);

    // Base albedo (color * optional vertex/instance color * optional procedural map)
    vec3 baseColor = uColor * vColor;
    float alpha = uOpacity;
    if (uHasMap > 0.5) {
      vec4 tex = texture2D(uMap, vUv);
      baseColor *= mix(vec3(1.0), tex.rgb, uMapStrength);
      alpha *= tex.a;
    }

    // Half-Lambert wrap for crisp Spellbreak-style form readability
    float rawNdL = dot(N, L);
    float ndl = mix(clamp(rawNdL, 0.0, 1.0), rawNdL * 0.5 + 0.5, uHalfLambert);

    // Quantized 2- or 3-band cel ramp with tiny smoothstep anti-aliasing
    float cel;
    if (uBands < 2.5) {
      // Crisp 2-band cel shading
      cel = smoothstep(0.41, 0.48, ndl);
    } else {
      // Rich 3-band cel shading (deep cosmic indigo -> mid slate -> sunlit pop)
      float b1 = smoothstep(0.26, 0.34, ndl) * 0.48;
      float b2 = smoothstep(0.62, 0.69, ndl) * 0.52;
      cel = b1 + b2;
    }

    // Subtle warm terminator bounce along shadow-to-sun transition for cinematic volume
    float terminator = exp(-pow(max(abs(ndl - 0.46) * 5.2, 0.0001), 1.6)) * (1.0 - uMetalness * 0.45);

    // Hemisphere ambient fill biased toward cool cosmic sky / deep indigo bounce
    float hemiMix = N.y * 0.5 + 0.5;
    vec3 hemiFill = mix(uHemiGround, uHemiSky, hemiMix);

    // Colored shadow tint — prevents muddy grey/black shadows & boosts hull contrast!
    vec3 shadowColor = baseColor * mix(uShadowTint, hemiFill, 0.34) * (0.70 + uShadowFloor * 0.92);
    vec3 litColor = baseColor * mix(vec3(1.0), uKeyLightColor, 0.54) * 1.16;
    vec3 color = mix(shadowColor, litColor, cel);
    color += baseColor * uKeyLightColor * terminator * 0.14;

    // Fresnel & reflection vector for brushed metallic sheen and cosmic rim light
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(max(1.0 - ndv, 0.0001), uRimPower);
    if (uMetalness > 0.01) {
      vec3 R = reflect(-V, N);
      float envUp = R.y * 0.5 + 0.5;
      vec3 envBounce = mix(uHemiGround * 1.15, mix(uHemiSky, uKeyLightColor, 0.24), smoothstep(0.08, 0.92, envUp));
      float baseLum = max(max(baseColor.r, baseColor.g), baseColor.b);
      vec3 metalTint = mix(vec3(1.0), baseColor / max(baseLum, 0.08), 0.42);
      float glossFactor = clamp(1.0 - uRoughness * 0.72, 0.18, 1.0);
      float envSheen = mix(0.20, 1.05, fresnel) * glossFactor;
      float sunGlint = pow(max(dot(R, L), 0.0001), max(6.0, 22.0 * glossFactor)) * glossFactor;
      color = mix(color, color * 0.62 + envBounce * metalTint * 0.56 * envSheen + uKeyLightColor * metalTint * sunGlint * 0.22, uMetalness * 0.72);
    }

    // Specular highlight: tight dual-lobe brushed metallic falloff on gunmetal/titanium,
    // crisp quantized cel chip on matte/ceramic surfaces (never washed-out plastic!)
    if (uSpecStrength > 0.001) {
      vec3 hRaw = L + V;
      float hLen = length(hRaw);
      vec3 H = hLen > 0.0001 ? (hRaw / hLen) : N;
      float ndh = clamp(dot(N, H), 0.0, 1.0);
      float specPow = mix(uSpecPower, max(22.0, 148.0 * (1.0 - uRoughness * 0.74)), uMetalness);
      float specCore = pow(max(ndh, 0.0001), specPow);
      float specBroad = pow(max(ndh, 0.0001), max(8.0, specPow * 0.24));
      float celBand = smoothstep(0.46, 0.54, specCore);
      float metalLobe = smoothstep(0.08, 0.72, specBroad) * 0.34 + smoothstep(0.32, 0.88, specCore) * 1.18;
      float specShape = mix(celBand, metalLobe, uMetalness);
      vec3 warmSpec = mix(uSpecColor, uKeyLightColor, 0.35);
      vec3 specTint = mix(warmSpec, mix(warmSpec, baseColor * 1.28 + vec3(0.18), 0.56), uMetalness);
      color += specTint * specShape * uSpecStrength * (0.24 + 0.76 * cel);
    }

    // Crisp Fresnel rim light + subtle opposing cosmic-indigo back-rim for heroic silhouette pop
    float rimMask = smoothstep(0.30, 0.76, fresnel);
    float rimLightBias = 0.42 + 0.58 * clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
    float backRim = (1.0 - cel) * smoothstep(0.36, 0.82, pow(max(1.0 - ndv, 0.0001), max(1.8, uRimPower * 0.82)));
    color += uRimColor * rimMask * uRimStrength * rimLightBias;
    color += vec3(0.24, 0.34, 0.88) * backRim * (0.14 + 0.16 * uMetalness);

    // Optional pulsing emissive glow mask
    if (uEmissiveIntensity > 0.001) {
      float pulse = 1.0;
      if (uPulseSpeed > 0.001) {
        pulse = 1.0 + sin(uTime * uPulseSpeed) * uPulseAmount;
      }
      vec3 em = uEmissive;
      if (uHasEmissiveMap > 0.5) {
        em *= texture2D(uEmissiveMap, vUv).rgb;
      }
      color += em * (uEmissiveIntensity * pulse);
    }

    // Instant combat hit flash
    if (uHitFlash > 0.001) {
      color = mix(color, uHitFlashColor * 1.85, clamp(uHitFlash, 0.0, 1.0));
    }

    // Optional stylized distance haze
    if (uFogEnabled > 0.5) {
      float dist = length(cameraPosition - vWorldPos);
      float fogFactor = smoothstep(uFogNear, uFogFar, dist);
      color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));
    }

    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const SHIELD_VERT = /* glsl */ `
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vLocalPos = position;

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

const SHIELD_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uColor;
  uniform vec3 uRimColor;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uHexScale;
  uniform float uFresnelPower;
  uniform float uScanSpeed;
  uniform vec3 uHitPos;
  uniform float uHitTime;
  uniform float uHitStrength;
  uniform float uHitWorldSpace;
  uniform float uRippleRadius;

  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;

  // Lightweight 2D hexagonal grid distance (no textures, ultra fast on iGPU)
  float hexDist(vec2 p) {
    p = abs(p);
    float c = dot(p, normalize(vec2(1.0, 1.7320508)));
    return max(c, p.x);
  }

  float hexEdge(vec2 uv) {
    vec2 r = vec2(1.0, 1.7320508);
    vec2 h = r * 0.5;
    vec2 a = mod(uv, r) - h;
    vec2 b = mod(uv - h, r) - h;
    vec2 gv = (dot(a, a) < dot(b, b)) ? a : b;
    float d = 0.5 - hexDist(gv);
    return smoothstep(0.085, 0.015, d);
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);

    // Fresnel silhouette energy
    float ndv = abs(dot(N, V));
    float fresnel = pow(max(1.0 - clamp(ndv, 0.0, 1.0), 0.0001), uFresnelPower);

    // Tri-planar-like cheap hex projection derived from unit normal direction
    vec3 p = normalize(vLocalPos + vec3(0.0001));
    vec2 hexUv;
    vec3 ap = abs(p);
    if (ap.y > ap.x && ap.y > ap.z) {
      hexUv = p.xz * uHexScale;
    } else if (ap.x > ap.z) {
      hexUv = p.zy * uHexScale;
    } else {
      hexUv = p.xy * uHexScale;
    }

    float hexLine = hexEdge(hexUv);

    // Animated vertical plasma scan band
    float scanWave = pow(max(sin(p.y * 8.5 - uTime * uScanSpeed) * 0.5 + 0.5, 0.0001), 6.0);
    float microPulse = 0.85 + 0.15 * sin(uTime * 3.1 + p.x * 3.0);

    // Base shield energy
    float alpha = (0.10 + fresnel * 0.92 + hexLine * (0.28 + scanWave * 0.35)) * uOpacity * microPulse;
    vec3 col = mix(uColor, uRimColor, clamp(fresnel * 0.85 + scanWave * 0.4, 0.0, 1.0));
    col += uRimColor * hexLine * (0.45 + scanWave * 0.65);

    // Expanding hit ripple from uHitPos triggered at uHitTime
    float age = uTime - uHitTime;
    if (uHitTime >= 0.0 && age >= 0.0 && age < 1.15) {
      vec3 samplePos = mix(vLocalPos, vWorldPos, uHitWorldSpace);
      float dist = distance(samplePos, uHitPos);
      float wavePos = age * uRippleRadius;
      float ringWidth = 0.22 + age * 0.45;
      float ring = 1.0 - smoothstep(0.0, ringWidth, abs(dist - wavePos));
      float coreFlash = (1.0 - smoothstep(0.0, uRippleRadius * 0.22, dist)) * max(0.0, 1.0 - age * 4.5);
      float fade = pow(max(1.0 - age / 1.15, 0.0001), 1.35);
      float ripple = (ring * (0.65 + hexLine * 0.9) + coreFlash * 1.4) * fade * uHitStrength;
      col += mix(uRimColor, vec3(1.0, 0.98, 1.0), 0.55) * ripple * 1.65;
      alpha += ripple * 0.9;
    }

    // AdditiveBlending multiplies RGB by alpha automatically — avoid squaring alpha!
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const HYPERSPACE_VERT = /* glsl */ `
  varying vec2 vUv;
  varying float vFade;

  void main() {
    vUv = uv;
    // Soft edge fade along tunnel caps (uv.y = 0 or 1)
    vFade = smoothstep(0.0, 0.16, uv.y) * smoothstep(1.0, 0.84, uv.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HYPERSPACE_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uColor;
  uniform vec3 uSecondaryColor;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uIntensity;
  uniform float uOpacity;

  varying vec2 vUv;
  varying float vFade;

  float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }

  void main() {
    float angle = vUv.x;
    float t = uTime * uSpeed;

    // Layer 1: High-speed dense cyan streaks
    float lane1 = floor(angle * 48.0);
    float rnd1 = hash11(lane1 * 1.37);
    float streakX1 = 1.0 - smoothstep(0.06, 0.34, abs(fract(angle * 48.0) - 0.5));
    float scroll1 = fract(vUv.y * 1.8 - t * (1.2 + rnd1 * 1.9) + rnd1 * 6.0);
    float streakY1 = smoothstep(0.0, 0.12, scroll1) * smoothstep(0.85, 0.18, scroll1);
    float layer1 = streakX1 * streakY1 * (0.45 + 0.55 * rnd1);

    // Layer 2: Wide pulsing magenta warp ribbons
    float lane2 = floor(angle * 18.0 + 0.5);
    float rnd2 = hash11(lane2 * 3.91 + 7.2);
    float streakX2 = 1.0 - smoothstep(0.04, 0.28, abs(fract(angle * 18.0 + 0.5) - 0.5));
    float scroll2 = fract(vUv.y * 1.2 - t * (0.85 + rnd2 * 1.1) + rnd2 * 11.0);
    float streakY2 = smoothstep(0.0, 0.18, scroll2) * smoothstep(0.75, 0.2, scroll2);
    float layer2 = streakX2 * streakY2 * (0.35 + 0.65 * step(0.32, rnd2));

    // Hot white core glint
    float peak = max(layer1, layer2);
    float core = peak * peak * peak * 1.35;

    // Subtle energy wash across tunnel walls
    float wash = 0.08 + 0.06 * sin(angle * 37.699 + t * 2.0);

    vec3 col = uColor * (layer1 * 1.35 + wash)
             + uSecondaryColor * (layer2 * 1.45 + wash * 0.6)
             + vec3(1.0) * core;

    float alpha = clamp((layer1 + layer2 + wash * 0.5) * vFade * uOpacity, 0.0, 1.0);
    // AdditiveBlending multiplies RGB by alpha automatically
    gl_FragColor = vec4(col * uIntensity, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// ---------------------------------------------------------------------------
// 2. PROCEDURAL CANVAS TEXTURE GENERATORS (Total VRAM < 3 MB!)
// ---------------------------------------------------------------------------

function makeCanvas(width, height) {
  if (typeof document !== 'undefined' && document.createElement) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  // Safe fallback for headless Node smoke checks
  return null;
}

function buildPanelTrimTexture() {
  const size = 256;
  const canvas = makeCanvas(size, size);
  if (!canvas) {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }

  const ctx = canvas.getContext('2d');
  // Base bright neutral gray so vertex/material color tints cleanly
  ctx.fillStyle = '#e8edf5';
  ctx.fillRect(0, 0, size, size);

  // Subtle tonal panel variation
  ctx.fillStyle = 'rgba(205, 218, 236, 0.35)';
  ctx.fillRect(8, 8, 112, 112);
  ctx.fillRect(136, 136, 112, 112);

  // Crisp beveled recessed seam lines
  ctx.strokeStyle = 'rgba(65, 82, 112, 0.42)';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, size - 4, size - 4);
  ctx.beginPath();
  ctx.moveTo(0, size * 0.5);
  ctx.lineTo(size, size * 0.5);
  ctx.moveTo(size * 0.5, 0);
  ctx.lineTo(size * 0.5, size);
  ctx.stroke();

  // Inner highlight bevel (crisp machined edge catch for metallic hulls)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(6, 6, size * 0.5 - 12, size * 0.5 - 12);
  ctx.strokeRect(size * 0.5 + 6, 6, size * 0.5 - 12, size * 0.5 - 12);
  ctx.strokeRect(6, size * 0.5 + 6, size * 0.5 - 12, size * 0.5 - 12);
  ctx.strokeRect(size * 0.5 + 6, size * 0.5 + 6, size * 0.5 - 12, size * 0.5 - 12);

  // Stylized corner chamfers / bolts
  const bolts = [
    [16, 16], [112, 16], [16, 112], [112, 112],
    [144, 16], [240, 16], [144, 112], [240, 112],
    [16, 144], [112, 144], [16, 240], [112, 240],
    [144, 144], [240, 144], [144, 240], [240, 240],
  ];
  ctx.fillStyle = 'rgba(90, 108, 138, 0.55)';
  for (let i = 0; i < bolts.length; i++) {
    ctx.beginPath();
    ctx.arc(bolts[i][0], bolts[i][1], 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle vent slats on one quadrant
  ctx.fillStyle = 'rgba(70, 86, 116, 0.25)';
  for (let y = 166; y < 224; y += 9) {
    ctx.fillRect(156, y, 72, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

function buildHangarFloorTexture() {
  const size = 512;
  const canvas = makeCanvas(size, size);
  if (!canvas) {
    const data = new Uint8Array([100, 110, 135, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }

  const ctx = canvas.getContext('2d');
  // Rich slate-indigo deck base (not muddy black)
  ctx.fillStyle = '#252f47';
  ctx.fillRect(0, 0, size, size);

  // Subtle deck plate grid
  ctx.strokeStyle = 'rgba(130, 160, 205, 0.16)';
  ctx.lineWidth = 2;
  const step = 64;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Slightly lighter central runway lane
  ctx.fillStyle = 'rgba(56, 76, 110, 0.42)';
  ctx.fillRect(156, 0, 200, size);

  // Cyan guide rail lines along runway
  ctx.fillStyle = PALETTE.vanguard.cyan;
  ctx.fillRect(160, 0, 6, size);
  ctx.fillRect(346, 0, 6, size);

  // Crisp glowing dashed centerline
  ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
  for (let y = 12; y < size; y += 64) {
    ctx.fillRect(250, y, 12, 34);
  }

  // Bold Vanguard amber launch chevrons pointing toward +Z
  ctx.strokeStyle = PALETTE.vanguard.amber;
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let cy = 110; cy < size; cy += 192) {
    ctx.beginPath();
    ctx.moveTo(192, cy - 30);
    ctx.lineTo(256, cy + 20);
    ctx.lineTo(320, cy - 30);
    ctx.stroke();
  }

  // Warning hazard stripes along outer edges
  ctx.save();
  ctx.fillStyle = 'rgba(245, 158, 11, 0.42)';
  for (let y = -size; y < size * 2; y += 44) {
    ctx.beginPath();
    ctx.moveTo(14, y);
    ctx.lineTo(42, y + 22);
    ctx.lineTo(42, y + 40);
    ctx.lineTo(14, y + 18);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(size - 42, y + 22);
    ctx.lineTo(size - 14, y);
    ctx.lineTo(size - 14, y + 18);
    ctx.lineTo(size - 42, y + 40);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

function buildGlowSpriteTexture() {
  const size = 256;
  const canvas = makeCanvas(size, size);
  if (!canvas) {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }

  const ctx = canvas.getContext('2d');
  const c = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  // Soft outer halo
  const outer = ctx.createRadialGradient(c, c, 0, c, c, c);
  outer.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  outer.addColorStop(0.18, 'rgba(255, 255, 255, 0.92)');
  outer.addColorStop(0.42, 'rgba(255, 255, 255, 0.36)');
  outer.addColorStop(0.72, 'rgba(255, 255, 255, 0.08)');
  outer.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = outer;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildExplosionRingTexture() {
  const size = 256;
  const canvas = makeCanvas(size, size);
  if (!canvas) {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }

  const ctx = canvas.getContext('2d');
  const c = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  // Outer stylized Spellbreak cel shockwave glow
  const g = ctx.createRadialGradient(c, c, c * 0.52, c, c, c * 0.98);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  g.addColorStop(0.32, 'rgba(255, 255, 255, 0.25)');
  g.addColorStop(0.62, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.78, 'rgba(255, 255, 255, 0.92)');
  g.addColorStop(0.90, 'rgba(255, 255, 255, 0.18)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.98, 0, Math.PI * 2);
  ctx.fill();

  // Sharp cel inner cut ring + crisp geometric notches
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * c * 0.58, c + Math.sin(a) * c * 0.58);
    ctx.lineTo(c + Math.cos(a) * c * 0.86, c + Math.sin(a) * c * 0.86);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildCrosshairGlowTexture() {
  const size = 256;
  const canvas = makeCanvas(size, size);
  if (!canvas) {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }

  const ctx = canvas.getContext('2d');
  const c = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  // Soft center dot bloom
  const dot = ctx.createRadialGradient(c, c, 0, c, c, 28);
  dot.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  dot.addColorStop(0.35, 'rgba(103, 232, 249, 0.8)');
  dot.addColorStop(1.0, 'rgba(34, 211, 238, 0.0)');
  ctx.fillStyle = dot;
  ctx.beginPath();
  ctx.arc(c, c, 28, 0, Math.PI * 2);
  ctx.fill();

  // Crisp segmented ring
  ctx.strokeStyle = 'rgba(224, 247, 255, 0.92)';
  ctx.lineWidth = 5;
  for (let i = 0; i < 4; i++) {
    const start = i * (Math.PI * 0.5) + 0.24;
    const end = (i + 1) * (Math.PI * 0.5) - 0.24;
    ctx.beginPath();
    ctx.arc(c, c, 58, start, end);
    ctx.stroke();
  }

  // Four precision ticks
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.fillRect(c - 3, 22, 6, 36);
  ctx.fillRect(c - 3, size - 58, 6, 36);
  ctx.fillRect(22, c - 3, 36, 6);
  ctx.fillRect(size - 58, c - 3, 36, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildSparkStreakTexture() {
  const width = 256;
  const height = 128;
  const canvas = makeCanvas(width, height);
  if (!canvas) {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);

  // Soft tapered plasma glow along X axis
  const core = ctx.createRadialGradient(width * 0.56, height * 0.5, 2, width * 0.56, height * 0.5, width * 0.48);
  core.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  core.addColorStop(0.45, 'rgba(255, 255, 255, 0.85)');
  core.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');

  ctx.save();
  ctx.translate(width * 0.5, height * 0.5);
  ctx.scale(1.0, 0.42);
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, width * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Crisp bright center spine
  ctx.save();
  ctx.translate(width * 0.52, height * 0.5);
  ctx.scale(1.0, 0.16);
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, width * 0.46, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Module-level fallback dummy 1x1 white texture so GLSL samplers are always bound
let _fallbackWhiteTex = null;
function getFallbackWhiteTex() {
  if (!_fallbackWhiteTex) {
    const data = new Uint8Array([255, 255, 255, 255]);
    _fallbackWhiteTex = new THREE.DataTexture(data, 1, 1);
    _fallbackWhiteTex.colorSpace = THREE.SRGBColorSpace;
    _fallbackWhiteTex.needsUpdate = true;
  }
  return _fallbackWhiteTex;
}

// ---------------------------------------------------------------------------
// 3. SHADER LIBRARY FACTORY
// ---------------------------------------------------------------------------

/**
 * Creates a shared stylized shader & procedural texture library.
 * @param {object} [preset] - Optional preset from spec-budget.js or constants.js
 */
export function createShaderLib(preset = null) {
  let _time = 0;
  let _cachedTextures = null;

  // Shared global rig lighting vectors/colors synced across every toon material
  const _keyLightDir = new THREE.Vector3(0.42, 0.72, 0.55).normalize();
  const _keyLightColor = new THREE.Color('#ffe8c4');
  const _hemiSky = new THREE.Color('#74b4ff');
  const _hemiGround = new THREE.Color('#231b46');
  const _defaultShadowTint = new THREE.Color('#1b2052');
  const _defaultRimColor = new THREE.Color('#7ee8ff');
  const _defaultFogColor = new THREE.Color(PALETTE.space.deepIndigo);

  // Track created materials for clean time updates & disposal
  const _toonMaterials = new Set();
  const _animatedMaterials = new Set();
  const _allMaterials = new Set();

  /**
   * Generates & caches tiny procedural HTML5 Canvas textures (< 3 MB VRAM total).
   * Idempotent: repeated calls return the exact same cached map.
   */
  function createProceduralTextures() {
    if (_cachedTextures) return _cachedTextures;
    _cachedTextures = {
      panelTrim: buildPanelTrimTexture(),
      hangarFloor: buildHangarFloorTexture(),
      glowSprite: buildGlowSpriteTexture(),
      explosionRing: buildExplosionRingTexture(),
      crosshairGlow: buildCrosshairGlowTexture(),
      sparkStreak: buildSparkStreakTexture(),
    };
    return _cachedTextures;
  }

  /**
   * Stylized Spellbreak-inspired quantized cel/toon material factory.
   * @param {string|number|THREE.Color} colorHex
   * @param {object} [opts]
   */
  function createToonMaterial(colorHex = PALETTE.vanguard.ceramic, opts = {}) {
    const tex = opts.map || null;
    const emTex = opts.emissiveMap || null;
    const uvScale = opts.uvScale
      ? (Array.isArray(opts.uvScale) ? new THREE.Vector2(opts.uvScale[0], opts.uvScale[1]) : opts.uvScale.clone())
      : new THREE.Vector2(1, 1);

    const side = opts.side ?? THREE.FrontSide;
    const transparent = Boolean(opts.transparent);
    const depthWrite = opts.depthWrite ?? !transparent;

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uShadowTint: { value: new THREE.Color(opts.shadowTint ?? _defaultShadowTint) },
        uKeyLightDir: { value: _keyLightDir.clone() },
        uKeyLightColor: { value: _keyLightColor.clone() },
        uHemiSky: { value: _hemiSky.clone() },
        uHemiGround: { value: _hemiGround.clone() },

        uBands: { value: opts.bands ?? 3.0 },
        uShadowFloor: { value: opts.shadowFloor ?? 0.22 },
        uHalfLambert: { value: opts.halfLambert ?? 0.85 },

        uRimColor: { value: new THREE.Color(opts.rimColor ?? _defaultRimColor) },
        uRimPower: { value: opts.rimPower ?? 2.65 },
        uRimStrength: { value: opts.rimStrength ?? 0.62 },

        uSpecColor: { value: new THREE.Color(opts.specColor ?? '#fff4dc') },
        uSpecStrength: { value: opts.specStrength ?? 0.28 },
        uSpecPower: { value: opts.specPower ?? 32.0 },
        uMetalness: { value: opts.metalness ?? 0.0 },
        uRoughness: { value: opts.roughness ?? 0.45 },

        uMap: { value: tex || getFallbackWhiteTex() },
        uHasMap: { value: tex ? 1.0 : 0.0 },
        uMapStrength: { value: opts.mapStrength ?? 0.65 },
        uUvScale: { value: uvScale },

        uEmissive: { value: new THREE.Color(opts.emissive ?? '#000000') },
        uEmissiveIntensity: { value: opts.emissiveIntensity ?? 0.0 },
        uEmissiveMap: { value: emTex || getFallbackWhiteTex() },
        uHasEmissiveMap: { value: emTex ? 1.0 : 0.0 },
        uPulseSpeed: { value: opts.pulseSpeed ?? 0.0 },
        uPulseAmount: { value: opts.pulseAmount ?? 0.25 },

        uHitFlash: { value: 0.0 },
        uHitFlashColor: { value: new THREE.Color(opts.hitFlashColor ?? '#ffffff') },
        uOpacity: { value: opts.opacity ?? 1.0 },
        uTime: { value: _time },

        uFogEnabled: { value: opts.fog ? 1.0 : 0.0 },
        uFogColor: { value: new THREE.Color(opts.fogColor ?? _defaultFogColor) },
        uFogNear: { value: opts.fogNear ?? 140.0 },
        uFogFar: { value: opts.fogFar ?? 520.0 },
      },
      vertexShader: TOON_VERT,
      fragmentShader: TOON_FRAG,
      side,
      transparent,
      depthWrite,
      vertexColors: Boolean(opts.vertexColors),
    });

    mat.userData.isStylizedToon = true;
    mat.userData.setHitFlash = (amount) => {
      mat.uniforms.uHitFlash.value = amount;
    };
    mat.userData.setMetalness = (metalness, roughness = mat.uniforms.uRoughness.value) => {
      mat.uniforms.uMetalness.value = Math.max(0, Math.min(1, Number(metalness) || 0));
      mat.uniforms.uRoughness.value = Math.max(0.05, Math.min(1, Number(roughness) || 0.45));
    };
    mat.userData.setRim = (colorHex, power, strength) => {
      if (colorHex !== undefined) mat.uniforms.uRimColor.value.set(colorHex);
      if (power !== undefined) mat.uniforms.uRimPower.value = power;
      if (strength !== undefined) mat.uniforms.uRimStrength.value = strength;
    };

    _toonMaterials.add(mat);
    _allMaterials.add(mat);
    if ((opts.pulseSpeed ?? 0) > 0.001) {
      _animatedMaterials.add(mat);
    }
    return mat;
  }

  /**
   * Translucent additive animated hex-grid + Fresnel + expanding hit-ripple shield shader.
   * Call `mat.userData.triggerHit(localPos, strength)` on impact for an instant ripple!
   * @param {string|number|THREE.Color} colorHex
   * @param {object} [opts]
   */
  function createShieldMaterial(colorHex = PALETTE.vanguard.shield, opts = {}) {
    const baseColor = new THREE.Color(colorHex);
    const rimColor = opts.rimColor
      ? new THREE.Color(opts.rimColor)
      : baseColor.clone().lerp(new THREE.Color('#ffffff'), 0.42);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: baseColor },
        uRimColor: { value: rimColor },
        uTime: { value: _time },
        uOpacity: { value: opts.opacity ?? 0.58 },
        uHexScale: { value: opts.hexScale ?? 11.0 },
        uFresnelPower: { value: opts.fresnelPower ?? 2.35 },
        uScanSpeed: { value: opts.scanSpeed ?? 2.4 },
        uHitPos: { value: opts.hitPos ? new THREE.Vector3().copy(opts.hitPos) : new THREE.Vector3(0, 0, 1) },
        uHitTime: { value: opts.hitTime ?? -10.0 },
        uHitStrength: { value: opts.hitStrength ?? 1.0 },
        uHitWorldSpace: { value: opts.hitWorldSpace ? 1.0 : 0.0 },
        uRippleRadius: { value: opts.rippleRadius ?? 3.2 },
      },
      vertexShader: SHIELD_VERT,
      fragmentShader: SHIELD_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: opts.side ?? THREE.DoubleSide,
    });

    mat.userData.isStylizedShield = true;
    mat.userData.triggerHit = (pos, strength = 1.0) => {
      if (pos) {
        if (Array.isArray(pos)) {
          mat.uniforms.uHitPos.value.set(pos[0], pos[1], pos[2]);
        } else {
          mat.uniforms.uHitPos.value.copy(pos);
        }
      }
      mat.uniforms.uHitTime.value = _time;
      mat.uniforms.uHitStrength.value = strength;
    };

    _animatedMaterials.add(mat);
    _allMaterials.add(mat);
    return mat;
  }

  /**
   * Animated radial cyan/magenta energy warp streak tunnel shader.
   * Ideal for Enemy Mothership arrivals & Neutral Space victory jump!
   * @param {string|number|THREE.Color} colorHex
   * @param {object} [opts]
   */
  function createHyperspaceMaterial(colorHex = PALETTE.vanguard.cyan, opts = {}) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uSecondaryColor: { value: new THREE.Color(opts.secondaryColor ?? PALETTE.syndicate.magenta) },
        uTime: { value: _time },
        uSpeed: { value: opts.speed ?? 1.85 },
        uIntensity: { value: opts.intensity ?? 1.35 },
        uOpacity: { value: opts.opacity ?? 0.92 },
      },
      vertexShader: HYPERSPACE_VERT,
      fragmentShader: HYPERSPACE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: opts.side ?? THREE.BackSide,
    });

    mat.userData.isHyperspace = true;
    _animatedMaterials.add(mat);
    _allMaterials.add(mat);
    return mat;
  }

  /**
   * Syncs the directional key light & hemisphere fill tint across all toon materials.
   */
  function setLightingRig(keyDir, keyColorHex, hemiSkyHex, hemiGroundHex) {
    if (keyDir) {
      if (Array.isArray(keyDir)) {
        _keyLightDir.set(keyDir[0], keyDir[1], keyDir[2]).normalize();
      } else {
        _keyLightDir.copy(keyDir).normalize();
      }
    }
    if (keyColorHex !== undefined) _keyLightColor.set(keyColorHex);
    if (hemiSkyHex !== undefined) _hemiSky.set(hemiSkyHex);
    if (hemiGroundHex !== undefined) _hemiGround.set(hemiGroundHex);

    for (const mat of _toonMaterials) {
      mat.uniforms.uKeyLightDir.value.copy(_keyLightDir);
      mat.uniforms.uKeyLightColor.value.copy(_keyLightColor);
      mat.uniforms.uHemiSky.value.copy(_hemiSky);
      mat.uniforms.uHemiGround.value.copy(_hemiGround);
    }
  }

  /**
   * Advances animation clock across shields, hyperspace tunnels, and pulsing emissives.
   * Zero-GC loop.
   */
  function updateTime(t) {
    _time = Number(t) || 0;
    for (const mat of _animatedMaterials) {
      if (mat.uniforms && mat.uniforms.uTime) {
        mat.uniforms.uTime.value = _time;
      }
    }
  }

  function getTime() {
    return _time;
  }

  /**
   * Releases a single material early from internal tracking and disposes its GPU program.
   */
  function releaseMaterial(mat) {
    if (!mat) return;
    _toonMaterials.delete(mat);
    _animatedMaterials.delete(mat);
    _allMaterials.delete(mat);
    if (typeof mat.dispose === 'function') mat.dispose();
  }

  /**
   * Disposes all generated materials and cached procedural Canvas textures.
   */
  function dispose() {
    for (const mat of _allMaterials) {
      if (typeof mat.dispose === 'function') mat.dispose();
    }
    _toonMaterials.clear();
    _animatedMaterials.clear();
    _allMaterials.clear();

    if (_cachedTextures) {
      for (const key of Object.keys(_cachedTextures)) {
        const tex = _cachedTextures[key];
        if (tex && typeof tex.dispose === 'function') tex.dispose();
      }
      _cachedTextures = null;
    }
  }

  return {
    preset,
    textures: createProceduralTextures(),
    createToonMaterial,
    createShieldMaterial,
    createHyperspaceMaterial,
    createProceduralTextures,
    setLightingRig,
    updateTime,
    getTime,
    releaseMaterial,
    dispose,
  };
}
