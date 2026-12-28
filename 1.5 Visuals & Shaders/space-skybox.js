/**
 * Space Attack 3JS — Cinematic Deep-Space Nebula Skybox, 3-Tier Starfield,
 * Distant Fleet Silhouettes, Parallax Dust Motes & High-Contrast Lighting Rig
 * Module: 1.5 Visuals & Shaders / space-skybox.js
 *
 * Just 4 draw calls total for the entire cosmic environment:
 *  1. Layered cosmic nebula dome (4-octave domain-warped fBM, warm amber /
 *     deep teal / violet contrast, ringed gas giant + orbiting moon + sun corona)
 *  2. 3-tier twinkling starfield (pinpoint dust, bright colored beacons, rare
 *     4-point diffraction flare stars concentrated along the galactic plane)
 *  3. Distant soft-lit capital fleet silhouettes flanking the far horizon
 *     (allied cruisers/frigates & distant enemy dreadnoughts, subtle rim + pips)
 *  4. Infinite parallax space dust motes (GPU mod-wrapped volume, zero CPU cost!)
 *
 * Lighting rig strictly capped by spec-budget.js HARD_CAPS:
 *   1 Directional key + 1 Hemisphere fill + <= preset.maxPointLights accents
 */

import * as THREE from '../vendor/three.module.js';
import { PALETTE, THREE_CONFIG } from '../1.1 Universal Contracts/constants.js';
import { HARD_CAPS, getPreset } from '../1.2 Performance & Spec Limits/spec-budget.js';

// ---------------------------------------------------------------------------
// 1. COSMIC NEBULA + GAS GIANT + MOON + SOLAR CORONA GLSL (1 draw call)
// ---------------------------------------------------------------------------

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;

  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3 uDeepColor;
  uniform vec3 uNebulaColor;
  uniform vec3 uTealColor;
  uniform vec3 uMagentaColor;
  uniform vec3 uAmberColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uPlanetDir;
  uniform vec3 uPlanetNormal;
  uniform vec3 uMoonDir;

  varying vec3 vDir;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);

    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);

    float nxy0 = mix(nx00, nx10, f.y);
    float nxy1 = mix(nx01, nx11, f.y);
    return mix(nxy0, nxy1, f.z);
  }

  // Rich 4-octave fBM for organic volumetric cosmic dust clouds
  float fbm4(vec3 p) {
    float v = 0.0;
    float a = 0.50;
    v += a * noise3(p); p *= 2.04; a *= 0.50;
    v += a * noise3(p); p *= 2.07; a *= 0.50;
    v += a * noise3(p); p *= 2.11; a *= 0.50;
    v += a * noise3(p);
    return v;
  }

  void main() {
    vec3 dir = normalize(vDir);
    vec3 sunDir = normalize(uSunDir);
    float y = dir.y;

    // Deep cinematic void gradient (dark ink zenith -> luminous twilight indigo horizon)
    float horizonBand = exp(-abs(y - 0.04) * 3.2);
    vec3 col = mix(uDeepColor, uNebulaColor, smoothstep(-0.75, 0.40, y) * 0.62 + horizonBand * 0.46);

    // Slow drifting domain-warped nebula clouds (gives layered depth!)
    vec3 drift = vec3(uTime * 0.0028, -uTime * 0.0014, uTime * 0.0022);
    vec3 baseP = dir * 2.45 + drift;
    float warpA = fbm4(baseP + vec3(1.7, -2.4, 3.1));
    float warpB = fbm4(baseP * 1.35 + vec3(-3.2, 1.9, -1.6));
    float cloudMain = fbm4(baseP + vec3(warpA * 0.65, -warpB * 0.55, warpA * 0.42));
    float cloudFine = fbm4(baseP * 2.35 + vec3(warpB * 0.45, warpA * 0.35, -2.1));

    // Tilted galactic dust lane sweeping diagonally across the sky
    float laneDist = abs(dir.y * 1.12 - dir.x * 0.46 - dir.z * 0.14 + (warpA - 0.5) * 0.52);
    float galacticRibbon = exp(-laneDist * 4.2);
    float darkRift = smoothstep(0.40, 0.76, cloudFine) * galacticRibbon;

    // Complementary cosmic palette: luminous cyan-teal, vibrant violet-magenta, warm amber core
    float tealMask = smoothstep(0.30, 0.76, cloudMain) * (0.30 + 0.80 * galacticRibbon);
    float violetMask = smoothstep(0.40, 0.82, warpB) * (0.26 + 0.78 * galacticRibbon);
    float sunProximity = max(dot(dir, sunDir), 0.0001);
    float amberDust = smoothstep(0.34, 0.80, cloudMain * 0.66 + warpA * 0.34)
                    * (0.40 * pow(sunProximity, 2.2) + 0.52 * galacticRibbon * smoothstep(-0.3, 0.6, dir.z));

    col += uTealColor * tealMask * 1.08;
    col += uMagentaColor * violetMask * 0.94;
    col += uAmberColor * amberDust * 0.86;

    // Subtle deep cyan vs plum contrast separation across the dark void pockets
    float riftContrast = smoothstep(0.28, 0.62, cloudFine);
    col += mix(vec3(0.0, 0.04, 0.08), vec3(0.06, 0.01, 0.07), riftContrast) * (1.0 - galacticRibbon) * 0.55;

    // Crisp silhouetted dark dust pillar rifts inside the bright nebula band
    col *= 1.0 - darkRift * 0.48;

    // Subtle deep cyan atmospheric scatter framing the +Z launch gate sightline
    float gateBias = smoothstep(0.10, 0.95, dir.z);
    col += vec3(0.05, 0.22, 0.34) * gateBias * smoothstep(0.42, 0.88, cloudMain) * 0.52;
    col += vec3(0.28, 0.09, 0.32) * gateBias * smoothstep(0.50, 0.90, warpB) * 0.40;

    // Dramatic warm sun disc + corona + subtle cross-diffraction glint
    float sunDot = dot(dir, sunDir);
    float sunBroadGlow = pow(max(sunDot, 0.0001), 6.0) * 0.28;
    float sunHalo = pow(max(sunDot, 0.0001), 28.0) * 0.56;
    float sunInner = smoothstep(0.990, 0.9978, sunDot) * 0.82;
    float sunDisc = smoothstep(0.9980, 0.9992, sunDot);
    col += uAmberColor * sunBroadGlow + uSunColor * (sunHalo + sunInner)
         + vec3(1.0, 0.98, 0.93) * sunDisc * 1.65;

    // Distant ringed gas giant (analytic ray-sphere + planetary shadow on rings)
    vec3 pDir = normalize(uPlanetDir);
    float planetDist = 5.4;
    vec3 planetCenter = pDir * planetDist;
    float planetRad = 0.76;

    float b = dot(dir, planetCenter);
    float disc = b * b - (dot(planetCenter, planetCenter) - planetRad * planetRad);
    float planetT = -1.0;
    bool hitPlanet = false;

    if (disc > 0.0 && b > 0.0) {
      planetT = b - sqrt(disc);
      hitPlanet = true;
      vec3 hitP = dir * planetT;
      vec3 n = normalize(hitP - planetCenter);
      vec3 pAxis = normalize(uPlanetNormal);
      float lat = dot(n, pAxis);

      // Stormy swirled latitude bands
      float swirl = noise3(n * 6.5 + vec3(uTime * 0.002, 0.0, 0.0)) * 0.32;
      float bandWave = sin((lat + swirl * 0.14) * 22.0) * 0.5 + 0.5;
      float fineWave = sin((lat - swirl * 0.08) * 44.0 + 1.4) * 0.5 + 0.5;

      vec3 gasDeep = vec3(0.08, 0.20, 0.38);
      vec3 gasMid  = vec3(0.24, 0.16, 0.44);
      vec3 gasWarm = vec3(0.76, 0.44, 0.38);
      vec3 albedo = mix(gasDeep, gasMid, smoothstep(0.22, 0.78, bandWave));
      albedo = mix(albedo, gasWarm, smoothstep(0.55, 0.90, fineWave) * 0.40 * smoothstep(-0.25, 0.65, lat));

      // Crisp warm sunlit terminator + dark indigo nightside
      float ndl = dot(n, sunDir);
      float lit = smoothstep(-0.14, 0.48, ndl);
      float terminatorGlow = exp(-abs(ndl) * 8.5) * smoothstep(-0.2, 0.15, ndl);
      vec3 pLit = mix(albedo * vec3(0.14, 0.15, 0.30), albedo * uSunColor * 1.28, lit);
      pLit += vec3(0.85, 0.42, 0.22) * terminatorGlow * 0.26;

      // Glowing atmospheric crescent limb
      float fres = pow(max(1.0 - clamp(dot(n, -dir), 0.0, 1.0), 0.0001), 3.4);
      vec3 atmCol = mix(vec3(0.16, 0.78, 0.96), vec3(1.0, 0.80, 0.54), max(ndl, 0.0));
      col = pLit + atmCol * fres * (0.38 + 0.92 * smoothstep(-0.25, 0.65, ndl));
    } else if (b > 0.0) {
      // Subtle Rayleigh outer atmospheric rim halo behind the ringed gas giant
      float closest = length(dir * b - planetCenter);
      float haloU = clamp((closest - planetRad) / (planetRad * 0.52), 0.0, 1.0);
      float haloFalloff = pow(max(1.0 - haloU, 0.0001), 3.1) * (1.0 - smoothstep(0.90, 1.0, haloU));
      vec3 limbDir = normalize((dir * b - planetCenter) + vec3(0.0001));
      float sunBias = smoothstep(-0.45, 0.75, dot(limbDir, sunDir));
      vec3 haloCol = mix(vec3(0.14, 0.52, 0.88), vec3(1.0, 0.76, 0.46), sunBias * 0.68);
      col += haloCol * haloFalloff * (0.18 + 0.48 * sunBias);
    }

    // Tilted multi-band translucent planetary rings with planet shadow
    vec3 rNorm = normalize(uPlanetNormal);
    float denom = dot(dir, rNorm);
    if (abs(denom) > 0.001) {
      float ringT = dot(planetCenter, rNorm) / denom;
      if (ringT > 0.0) {
        vec3 rp = dir * ringT - planetCenter;
        float rDist = length(rp);
        if (rDist > planetRad * 1.26 && rDist < planetRad * 2.38) {
          float occluded = (hitPlanet && ringT > planetT) ? 1.0 : 0.0;
          if (occluded < 0.5) {
            float u = (rDist - planetRad * 1.26) / (planetRad * 1.12);
            float edgeFade = smoothstep(0.0, 0.07, u) * smoothstep(1.0, 0.86, u);
            float rings = 0.50 + 0.50 * sin(u * 38.0) * (0.65 + 0.35 * sin(u * 13.0));
            float cassini = 1.0 - smoothstep(0.018, 0.045, abs(u - 0.54)) * 0.84;
            float encke   = 1.0 - smoothstep(0.008, 0.022, abs(u - 0.82)) * 0.58;
            vec3 ringCol = mix(vec3(0.32, 0.80, 0.95), vec3(0.92, 0.72, 0.58), smoothstep(0.1, 0.85, u));
            float behindSun = step(0.0, dot(rp, -sunDir));
            float radialFromAxis = length(rp - sunDir * dot(rp, sunDir));
            float shadow = (behindSun > 0.5 && radialFromAxis < planetRad * 0.98) ? 0.16 : 1.0;
            float ringAlpha = edgeFade * cassini * encke * (0.34 + 0.44 * rings) * 0.86;
            col = mix(col, ringCol * shadow * 1.18, clamp(ringAlpha, 0.0, 0.92));
          }
        }
      }
    }

    // Crisp distant orbiting moon (analytic ray-sphere, zero extra draw calls!)
    vec3 mDir = normalize(uMoonDir);
    vec3 moonCenter = mDir * 6.8;
    float moonRad = 0.17;
    float mb = dot(dir, moonCenter);
    float mDisc = mb * mb - (dot(moonCenter, moonCenter) - moonRad * moonRad);
    if (mDisc > 0.0 && mb > 0.0) {
      float mT = mb - sqrt(mDisc);
      if (!hitPlanet || mT < planetT) {
        vec3 mp = dir * mT;
        vec3 mn = normalize(mp - moonCenter);
        float mNdl = dot(mn, sunDir);
        float mCraters = noise3(mn * 9.0) * 0.35 + 0.65;
        vec3 mBase = vec3(0.68, 0.67, 0.72) * mCraters;
        float mLit = smoothstep(-0.08, 0.35, mNdl);
        float mRim = pow(max(1.0 - clamp(dot(mn, -dir), 0.0, 1.0), 0.0001), 3.0);
        col = mix(mBase * vec3(0.12, 0.14, 0.24), mBase * uSunColor * 1.15, mLit)
            + vec3(0.45, 0.75, 0.98) * mRim * 0.28;
      }
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// ---------------------------------------------------------------------------
// 2. 3-TIER TWINKLING STARFIELD GLSL (1 draw call!)
//    Tier 0: Crisp pinpoint dust  | Tier 1: Colored beacons | Tier 2: Flare stars
// ---------------------------------------------------------------------------

const STAR_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aTier;
  attribute vec3 aColor;

  uniform float uTime;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vTwinkle;
  varying float vTier;

  void main() {
    vColor = aColor;
    vTier = aTier;
    float speed = aTier > 1.5 ? 2.4 : (aTier > 0.5 ? 1.8 : 1.1);
    float depth = aTier > 1.5 ? 0.30 : (aTier > 0.5 ? 0.36 : 0.26);
    vTwinkle = (1.0 - depth * 0.5) + (depth * 0.5) * sin(uTime * speed + aPhase * 6.2831853);

    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float maxPx = aTier > 1.5 ? 14.0 : (aTier > 0.5 ? 6.5 : 3.2);
    gl_PointSize = clamp(aSize * uPixelRatio * (0.90 + 0.24 * vTwinkle), 1.1, maxPx);
  }
`;

const STAR_FRAG = /* glsl */ `
  precision highp float;

  varying vec3 vColor;
  varying float vTwinkle;
  varying float vTier;

  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p) * 2.0;
    if (d > 1.0) discard;

    float core = pow(max(1.0 - d, 0.0001), vTier > 1.5 ? 3.2 : 2.1);
    float spikes = 0.0;
    if (vTier > 1.5) {
      // Crisp 4-point diffraction cross spike on rare hero flare stars
      float ax = exp(-abs(p.x) * 22.0) * exp(-abs(p.y) * 3.8);
      float ay = exp(-abs(p.y) * 22.0) * exp(-abs(p.x) * 3.8);
      spikes = (ax + ay) * 0.72;
    }

    float intensity = (core + spikes) * vTwinkle;
    vec3 outCol = mix(vColor, vec3(1.0), clamp(core * 0.55, 0.0, 1.0)) * (0.85 + 0.55 * vTwinkle);
    gl_FragColor = vec4(outCol, clamp(intensity, 0.0, 1.0));
    #include <colorspace_fragment>
  }
`;

// ---------------------------------------------------------------------------
// 3. DISTANT SOFT-LIT CAPITAL FLEET SILHOUETTES GLSL (1 draw call!)
// ---------------------------------------------------------------------------

const FLEET_VERT = /* glsl */ `
  attribute vec3 color;
  varying vec3 vColor;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vColor = color;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FLEET_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uSunDir;
  uniform vec3 uHazeColor;

  varying vec3 vColor;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vViewDir);
    vec3 l = normalize(uSunDir);

    // Emissive tiny engine/bridge pips encoded brightly (>0.75 lum) pass through cleanly
    float lum = dot(vColor, vec3(0.333));
    if (lum > 0.62) {
      gl_FragColor = vec4(vColor * 1.45, 0.92);
      #include <colorspace_fragment>
      return;
    }

    float ndl = max(dot(n, l), 0.0);
    float fres = pow(max(1.0 - max(dot(n, v), 0.0), 0.0001), 2.8);
    vec3 hull = mix(vColor * 0.42, vColor * 1.15, smoothstep(0.05, 0.72, ndl));
    vec3 rim = vec3(0.36, 0.68, 0.95) * fres * 0.55;
    vec3 finalCol = mix(hull + rim, uHazeColor, 0.34);
    gl_FragColor = vec4(finalCol, 0.86);
    #include <colorspace_fragment>
  }
`;

// ---------------------------------------------------------------------------
// 4. INFINITE PARALLAX SPACE DUST MOTES GLSL (1 draw call, GPU mod-wrapped!)
// ---------------------------------------------------------------------------

const DUST_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aSeed;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec3 uCamPos;

  varying float vAlpha;

  void main() {
    float span = 96.0;
    vec3 drift = position + vec3(
      sin(uTime * 0.14 + aSeed * 6.28) * 1.6,
      cos(uTime * 0.11 + aSeed * 4.13) * 1.2,
      uTime * 0.35
    );
    // Wrap seamlessly around camera so player ALWAYS flies through living dust!
    vec3 rel = mod(drift - uCamPos + span * 0.5, span) - span * 0.5;
    vec3 worldP = uCamPos + rel;
    float dist = length(rel);

    // Fade gracefully both very close to lens and at outer edge of dust box
    vAlpha = smoothstep(2.5, 9.0, dist) * (1.0 - smoothstep(32.0, 48.0, dist)) * (0.28 + 0.32 * sin(uTime * 1.8 + aSeed * 12.0));

    vec4 mvPos = viewMatrix * vec4(worldP, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp(aSize * uPixelRatio * (22.0 / max(-mvPos.z, 2.0)), 1.0, 4.2);
  }
`;

const DUST_FRAG = /* glsl */ `
  precision highp float;
  varying float vAlpha;

  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float a = pow(max(1.0 - d, 0.0001), 2.2) * vAlpha;
    gl_FragColor = vec4(vec3(0.76, 0.88, 1.0), a);
    #include <colorspace_fragment>
  }
`;

// ---------------------------------------------------------------------------
// 5. DETERMINISTIC PRNG & PROCEDURAL BUILDERS
// ---------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds the 3-tier twinkling starfield (pinpoint dust + colored beacons + flare stars).
 */
function buildStarfield(starCount, pixelRatio) {
  const count = Math.max(400, Math.min(starCount | 0 || 1600, 3600));
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const tiers = new Float32Array(count);

  const rand = mulberry32(42917);
  const cWhite = new THREE.Color('#f8fafc');
  const cBlue = new THREE.Color('#93c5fd');
  const cCyan = new THREE.Color(PALETTE.space.starCool);
  const cGold = new THREE.Color('#fde68a');
  const cAmber = new THREE.Color('#fdba74');
  const cViolet = new THREE.Color('#e9d5ff');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < count; i++) {
    // Bias ~38% of stars softly toward the tilted galactic nebula plane for authenticity
    let u = rand() * 2 - 1;
    const theta = rand() * Math.PI * 2;
    if (rand() < 0.38) {
      const planeBias = (rand() - 0.5) * 0.42;
      u = Math.max(-0.98, Math.min(0.98, Math.cos(theta) * 0.36 + planeBias));
    }
    const sinPhi = Math.sqrt(Math.max(0, 1 - u * u));
    const r = 560 + rand() * 290;

    positions[i * 3] = r * sinPhi * Math.cos(theta);
    positions[i * 3 + 1] = r * u;
    positions[i * 3 + 2] = r * sinPhi * Math.sin(theta);

    // Rich spectral class distribution
    const pick = rand();
    if (pick < 0.34) tmpColor.copy(cWhite);
    else if (pick < 0.56) tmpColor.copy(cCyan);
    else if (pick < 0.72) tmpColor.copy(cBlue);
    else if (pick < 0.86) tmpColor.copy(cGold);
    else if (pick < 0.94) tmpColor.copy(cAmber);
    else tmpColor.copy(cViolet);

    const tierRoll = rand();
    let tier = 0;
    let size = 1.2 + rand() * 1.1;
    let lum = 0.52 + rand() * 0.38;
    if (tierRoll > 0.945) {
      tier = 2; // Rare 4-point diffraction flare star!
      size = 7.2 + rand() * 4.5;
      lum = 1.05 + rand() * 0.28;
    } else if (tierRoll > 0.72) {
      tier = 1; // Bright colored beacon star
      size = 2.8 + rand() * 2.2;
      lum = 0.82 + rand() * 0.32;
    }

    colors[i * 3] = tmpColor.r * lum;
    colors[i * 3 + 1] = tmpColor.g * lum;
    colors[i * 3 + 2] = tmpColor.b * lum;
    sizes[i] = size;
    phases[i] = rand() * 100.0;
    tiers[i] = tier;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aTier', new THREE.BufferAttribute(tiers, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(pixelRatio || 1.0, 1.5) },
    },
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'spaceStarfield';
  points.renderOrder = -998;
  points.frustumCulled = false;
  return points;
}

/**
 * Builds a single-draw-call merged silhouette fleet on the far cosmic horizon!
 */
function buildDistantFleetSilhouettes(sunDirection) {
  const parts = [];
  const addBox = (w, h, l, pos, rot, hex) => {
    const g = new THREE.BoxGeometry(w, h, l).toNonIndexed();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(pos[0], pos[1], pos[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
      new THREE.Vector3(1, 1, 1)
    );
    g.applyMatrix4(m);
    const c = new THREE.Color(hex);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < g.attributes.position.count; i++) {
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  };

  // Spawn an angular capital cruiser/frigate silhouette at far horizon pos
  const addShip = (px, py, pz, scale, yaw, pitch, isEnemy) => {
    const hull = isEnemy ? '#1d1629' : '#253142';
    const trim = isEnemy ? '#331d3d' : '#3d4f66';
    const pip = isEnemy ? '#f472b6' : '#67e8f9';
    const s = scale;
    // Main fuselage hull
    addBox(12 * s, 5 * s, 46 * s, [px, py, pz], [pitch, yaw, 0], hull);
    // Outrigger shoulder nacelles / wing sponsons
    const cx = Math.cos(yaw);
    const sz = Math.sin(yaw);
    addBox(28 * s, 2.4 * s, 22 * s, [px, py + 0.6 * s, pz], [pitch, yaw, 0], trim);
    // Command bridge spire
    addBox(5.5 * s, 7.5 * s, 12 * s, [px - sz * 10 * s, py + 5.2 * s, pz - cx * 10 * s], [pitch, yaw, 0], trim);
    // Tiny glowing engine block pips (bright lum > 0.62 -> unshaded glow in shader!)
    addBox(3.4 * s, 2.2 * s, 1.5 * s, [px - cx * 8 * s - sz * 23 * s, py, pz + sz * 8 * s - cx * 23 * s], [pitch, yaw, 0], pip);
    addBox(3.4 * s, 2.2 * s, 1.5 * s, [px + cx * 8 * s - sz * 23 * s, py, pz - sz * 8 * s - cx * 23 * s], [pitch, yaw, 0], pip);
    addBox(2.2 * s, 1.4 * s, 1.2 * s, [px - sz * 8 * s, py + 6.8 * s, pz - cx * 8 * s], [pitch, yaw, 0], isEnemy ? '#fb7185' : '#fef08a');
  };

  // Allied distant battlegroup silhouettes (flanking port & aft-starboard horizon)
  addShip(-345, 72, -160, 1.15, 0.55, 0.08, false);
  addShip(-390, 96, -110, 0.68, 0.62, 0.05, false);
  addShip(-295, 58, -225, 0.62, 0.48, 0.04, false);
  addShip(-385, -36, 185, 0.85, 2.15, -0.06, false);

  // Enemy Syndicate distant dreadnought escort silhouettes (flanking far +Z / starboard nebula!)
  addShip(295, 64, 415, 1.35, -2.55, -0.04, true);
  addShip(355, 86, 365, 0.72, -2.42, 0.03, true);
  addShip(225, 42, 465, 0.65, -2.65, 0.02, true);
  addShip(-240, 118, 430, 0.80, 2.65, -0.08, true);

  // Merge all silhouette geometry into ONE draw call!
  let totalVerts = 0;
  for (const g of parts) totalVerts += g.attributes.position.count;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  let off = 0;
  for (const g of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    positions.set(g.attributes.position.array, off * 3);
    normals.set(g.attributes.normal.array, off * 3);
    colors.set(g.attributes.color.array, off * 3);
    off += g.attributes.position.count;
    g.dispose();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDirection.clone() },
      uHazeColor: { value: new THREE.Color('#1a2244') },
    },
    vertexShader: FLEET_VERT,
    fragmentShader: FLEET_FRAG,
    transparent: true,
    depthWrite: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'distantFleetSilhouettes';
  mesh.renderOrder = -996;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Builds the infinite GPU mod-wrapped parallax space dust mote cloud (1 draw call).
 */
function buildParallaxDust(pixelRatio, dustCount = 260) {
  const rand = mulberry32(88421);
  const positions = new Float32Array(dustCount * 3);
  const sizes = new Float32Array(dustCount);
  const seeds = new Float32Array(dustCount);

  for (let i = 0; i < dustCount; i++) {
    positions[i * 3] = (rand() - 0.5) * 96.0;
    positions[i * 3 + 1] = (rand() - 0.5) * 96.0;
    positions[i * 3 + 2] = (rand() - 0.5) * 96.0;
    sizes[i] = 1.4 + rand() * 2.2;
    seeds[i] = rand();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(pixelRatio || 1.0, 1.5) },
      uCamPos: { value: new THREE.Vector3() },
    },
    vertexShader: DUST_VERT,
    fragmentShader: DUST_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'parallaxSpaceDust';
  points.frustumCulled = false;
  return points;
}

// ---------------------------------------------------------------------------
// 6. PUBLIC FACTORY: createSpaceEnvironment(scene, preset, shaderLib)
// ---------------------------------------------------------------------------

function resolveSpacePreset(preset) {
  if (!preset) return getPreset('BALANCED');
  return {
    name: preset.name || preset.id || 'BALANCED',
    enableShadows: preset.enableShadows ?? preset.shadows ?? true,
    shadowMapSize: Math.min(preset.shadowMapSize || 1024, HARD_CAPS.shadowMapMaxPx),
    maxPointLights: Math.min(preset.maxPointLights ?? HARD_CAPS.dynamicPointLights, HARD_CAPS.dynamicPointLights),
    starCount: preset.starCount ?? 1500,
    pixelRatioMax: preset.pixelRatioMax ?? THREE_CONFIG.pixelRatioMax,
  };
}

/**
 * Creates the upgraded procedural cosmic sky dome, 3-tier twinkling starfield,
 * distant fleet silhouettes, parallax space dust motes, and high-contrast lighting rig.
 *
 * @param {THREE.Scene} scene
 * @param {object} [preset]
 * @param {object} [shaderLib]
 */
export function createSpaceEnvironment(scene, preset = null, shaderLib = null) {
  const cfg = resolveSpacePreset(preset);
  const group = new THREE.Group();
  group.name = 'spaceEnvironment';

  // Dramatic 3/4 warm sunlight key framing metallic ships & cratered asteroids
  const sunDirection = new THREE.Vector3(-0.50, 0.54, 0.68).normalize();
  const planetDir = new THREE.Vector3(0.36, 0.16, 0.92).normalize();
  const planetNormal = new THREE.Vector3(-0.36, 0.86, -0.35).normalize();
  const moonDir = new THREE.Vector3(0.18, 0.25, 0.95).normalize();

  // --- 1. Layered Cosmic Nebula Sky Dome (1 draw call) ---
  const domeGeo = new THREE.SphereGeometry(900, 36, 24);
  const domeMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color('#040611') },
      uNebulaColor: { value: new THREE.Color('#1d1444') },
      uTealColor: { value: new THREE.Color('#0c546e') },
      uMagentaColor: { value: new THREE.Color('#5c195c') },
      uAmberColor: { value: new THREE.Color('#c96926') },
      uSunDir: { value: sunDirection.clone() },
      uSunColor: { value: new THREE.Color('#ffe6b8') },
      uPlanetDir: { value: planetDir },
      uPlanetNormal: { value: planetNormal },
      uMoonDir: { value: moonDir },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const skyDome = new THREE.Mesh(domeGeo, domeMat);
  skyDome.name = 'spaceSkyDome';
  skyDome.renderOrder = -1000;
  skyDome.frustumCulled = false;
  group.add(skyDome);

  const initialDpr = Math.min(
    (typeof globalThis !== 'undefined' && Number(globalThis.devicePixelRatio)) || 1,
    cfg.pixelRatioMax
  );

  // --- 2. 3-Tier Twinkling Starfield (1 draw call) ---
  const starfield = buildStarfield(cfg.starCount, initialDpr);
  group.add(starfield);

  // --- 3. Distant Capital Fleet Silhouettes (1 draw call) ---
  const fleetSilhouettes = buildDistantFleetSilhouettes(sunDirection);
  group.add(fleetSilhouettes);

  // --- 4. Infinite Parallax Space Dust Motes (1 draw call) ---
  const dustCount = cfg.name === 'LOW' ? 140 : (cfg.name === 'HIGH' ? 360 : 250);
  const dustMotes = buildParallaxDust(initialDpr, dustCount);
  group.add(dustMotes);

  // --- High-Contrast Stylized Lighting Rig (strictly within HARD_CAPS!) ---
  // 1) Stronger warm sunlight key light for dramatic metallic & rock ridge pop
  const keyLight = new THREE.DirectionalLight('#ffe8c8', 2.60);
  keyLight.name = 'keySunLight';
  keyLight.position.copy(sunDirection).multiplyScalar(78);
  keyLight.castShadow = Boolean(cfg.enableShadows && cfg.shadowMapSize > 0);
  if (keyLight.castShadow) {
    keyLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
  }
  keyLight.shadow.camera.near = 10;
  keyLight.shadow.camera.far = 185;
  const frustum = 44;
  keyLight.shadow.camera.left = -frustum;
  keyLight.shadow.camera.right = frustum;
  keyLight.shadow.camera.top = frustum;
  keyLight.shadow.camera.bottom = -frustum;
  keyLight.shadow.bias = -0.0007;
  keyLight.shadow.normalBias = 0.03;
  group.add(keyLight);

  // 2) Slightly lifted cool-indigo Hemisphere fill to reveal metallic bevels & hangar depth
  const hemiLight = new THREE.HemisphereLight('#7ab8ff', '#2d2252', 1.02);
  hemiLight.name = 'cosmicHemiFill';
  group.add(hemiLight);

  // 3) Tasteful warm/cool interior bounce PointLights strictly <= preset.maxPointLights (4)
  const pointLightDefs = [
    { name: 'hangarGateCyan', color: '#38bdf8', intensity: 18, distance: 44, decay: 1.4, pos: [0, 6.4, 16] },
    { name: 'hangarArmoryGlow', color: '#7dd3fc', intensity: 14, distance: 32, decay: 1.45, pos: [0, 4.4, -15] },
    { name: 'friendlyCoreGlow', color: PALETTE.vanguard.cyanSoft, intensity: 20, distance: 34, decay: 1.4, pos: [0, 3.8, -32] },
    { name: 'hangarAmberAccent', color: '#f5b864', intensity: 18, distance: 42, decay: 1.35, pos: [0, 7.2, 4] },
  ];

  const pointLights = [];
  const activePointCap = Math.min(cfg.maxPointLights, HARD_CAPS.dynamicPointLights, pointLightDefs.length);
  for (let i = 0; i < activePointCap; i++) {
    const def = pointLightDefs[i];
    const pl = new THREE.PointLight(def.color, def.intensity, def.distance, def.decay);
    pl.name = def.name;
    pl.position.set(def.pos[0], def.pos[1], def.pos[2]);
    pl.userData.baseIntensity = def.intensity;
    pointLights.push(pl);
    group.add(pl);
  }

  // Sync stylized shader lighting rig with our warmer key & deeper cosmic-indigo fill
  if (shaderLib && typeof shaderLib.setLightingRig === 'function') {
    shaderLib.setLightingRig(sunDirection, '#ffe8c8', '#7ab8ff', '#2d2252');
  }

  const rimLight = {
    color: PALETTE.vanguard.cyanSoft,
    secondaryColor: PALETTE.syndicate.magentaGlow,
    mode: 'shader-fresnel',
  };

  if (scene) {
    scene.add(group);
  }

  /**
   * Per-frame lightweight update (zero GC).
   */
  function update(dt, t, playerPos = null) {
    const time = Number(t) || 0;
    domeMat.uniforms.uTime.value = time;
    starfield.material.uniforms.uTime.value = time;
    dustMotes.material.uniforms.uTime.value = time;

    for (let i = 0; i < pointLights.length; i++) {
      const pl = pointLights[i];
      const base = pl.userData.baseIntensity || 10;
      if (pl.name === 'friendlyCoreGlow') {
        pl.intensity = base * (0.85 + 0.15 * Math.sin(time * 2.8));
      } else if (pl.name === 'hangarGateCyan') {
        pl.intensity = base * (0.92 + 0.08 * Math.sin(time * 1.4));
      } else if (pl.name === 'hangarAmberAccent') {
        pl.intensity = base * (0.96 + 0.04 * Math.sin(time * 0.9 + 1.2));
      }
    }

    if (playerPos) {
      let px = 0;
      let py = 0;
      let pz = 0;
      if (Array.isArray(playerPos)) {
        px = playerPos[0] || 0;
        py = playerPos[1] || 0;
        pz = playerPos[2] || 0;
      } else {
        px = playerPos.x || 0;
        py = playerPos.y || 0;
        pz = playerPos.z || 0;
      }
      skyDome.position.set(px, py, pz);
      starfield.position.set(px, py, pz);
      fleetSilhouettes.position.set(px, py, pz);
      dustMotes.material.uniforms.uCamPos.value.set(px, py, pz);
    }

    if (shaderLib && typeof shaderLib.updateTime === 'function') {
      shaderLib.updateTime(time);
    }
  }

  /**
   * Live preset switch helper.
   */
  function setPreset(nextPreset) {
    const nextCfg = resolveSpacePreset(nextPreset);
    keyLight.castShadow = Boolean(nextCfg.enableShadows && nextCfg.shadowMapSize > 0);
    if (keyLight.castShadow && nextCfg.shadowMapSize > 0) {
      const s = nextCfg.shadowMapSize;
      if (keyLight.shadow.mapSize.x !== s || keyLight.shadow.mapSize.y !== s) {
        keyLight.shadow.mapSize.set(s, s);
        if (keyLight.shadow.map) {
          keyLight.shadow.map.dispose();
          keyLight.shadow.map = null;
        }
      }
    }
    const maxPts = Math.min(nextCfg.maxPointLights, HARD_CAPS.dynamicPointLights);
    for (let i = 0; i < pointLights.length; i++) {
      pointLights[i].visible = i < maxPts;
    }
    const dpr = Math.min(
      (typeof globalThis !== 'undefined' && Number(globalThis.devicePixelRatio)) || 1,
      nextCfg.pixelRatioMax
    );
    starfield.material.uniforms.uPixelRatio.value = dpr;
    dustMotes.material.uniforms.uPixelRatio.value = dpr;
  }

  /**
   * Clean resource disposal.
   */
  function dispose() {
    if (group.parent) group.parent.remove(group);
    domeGeo.dispose();
    domeMat.dispose();
    starfield.geometry.dispose();
    starfield.material.dispose();
    fleetSilhouettes.geometry.dispose();
    fleetSilhouettes.material.dispose();
    dustMotes.geometry.dispose();
    dustMotes.material.dispose();
    for (const pl of pointLights) {
      group.remove(pl);
    }
  }

  return {
    group,
    skyDome,
    starfield,
    fleetSilhouettes,
    dustMotes,
    keyLight,
    hemiLight,
    rimLight,
    pointLights,
    sunDirection,
    update,
    setPreset,
    dispose,
  };
}
