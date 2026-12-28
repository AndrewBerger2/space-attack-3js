/**
 * Space Attack 3JS — Stylized Aerospace Materials Library
 * Module: 1.3 3D Models / materials-lib.js
 *
 * Provides shared, reusable stylized-realistic aerospace materials combining
 * Spellbreak-crisp cel/rim readability with subtle procedural PBR-lite canvas
 * surface textures (hull plating seams, micro-rivets, brushed titanium/gunmetal,
 * 2x2 twill carbon weave, matte ceramic, hazard chevron trim, and crisp cockpit
 * MFD avionics displays).
 *
 * Strict VRAM budget: ALL procedural canvas textures are <= 512px and degrade
 * gracefully when running outside a browser DOM (e.g. Node checks).
 *
 * Preserves ALL existing exported material keys and helper signatures.
 */

import * as THREE_DEFAULT from '../vendor/three.module.js';
import { PALETTE } from '../1.1 Universal Contracts/constants.js';

/**
 * Deterministic PRNG (Mulberry32) so procedural micro-grain & rivets are
 * consistent across reloads without flicker.
 */
function createRng(seed = 1337) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a compact 3-step nearest-neighbor toon ramp DataTexture.
 */
function createToonGradientMap(THREE) {
  const data = new Uint8Array([
    92, 92, 108, 255,   // Cool shadowed tone
    176, 178, 192, 255, // Crisp mid tone
    255, 255, 255, 255, // Bright lit tone
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Helper to create a procedural CanvasTexture safely (returns null if no DOM).
 */
function makeCanvasTexture(
  THREE,
  width,
  height,
  drawFn,
  { repeatX = 1, repeatY = 1, srgb = true, anisotropy = 4 } = {}
) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (anisotropy && tex.anisotropy !== undefined) {
    tex.anisotropy = anisotropy;
  }
  if (srgb && 'SRGBColorSpace' in THREE) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// PROCEDURAL PBR-LITE AEROSPACE TEXTURES (All <= 512 px, tiny VRAM!)
// Note: Maps used on shaderLib toon materials stay near-white (high value)
// with subtle cool/dark seams so multiplying by uColor stays bright & crisp!
// ---------------------------------------------------------------------------

/**
 * Brushed gunmetal / titanium directional micro-grain with crisp panel seam. (256x256)
 */
function createBrushedMetalTexture(THREE) {
  const rng = createRng(2041);
  return makeCanvasTexture(THREE, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#dde3eb';
    ctx.fillRect(0, 0, w, h);

    // Horizontal brushed streaks
    for (let y = 0; y < h; y++) {
      const v = Math.floor(204 + rng() * 34);
      ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.35)`;
      ctx.fillRect(0, y, w, 1);
    }

    // Subtle longer linear scratches
    ctx.lineWidth = 1;
    for (let i = 0; i < 65; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const len = 28 + rng() * 90;
      const bright = rng() > 0.45;
      ctx.strokeStyle = bright ? 'rgba(255,255,255,0.22)' : 'rgba(51,65,85,0.12)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y + (rng() - 0.5) * 1.2);
      ctx.stroke();
    }

    // Crisp recessed machining seam
    ctx.strokeStyle = 'rgba(30,41,59,0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    // Subtle highlight bevel along seam
    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2 + 2);
    ctx.lineTo(w, h / 2 + 2);
    ctx.stroke();
  }, { repeatX: 2, repeatY: 2 });
}

/**
 * Aerospace hull plating seams, RAM tonal panel variation & micro-rivets. (512x512)
 */
function createShipArmorTexture(THREE) {
  const rng = createRng(4099);
  return makeCanvasTexture(THREE, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#edf1f6';
    ctx.fillRect(0, 0, w, h);

    // Subtle alternating tonal plates (like real F-22/F-35 stealth coating panels)
    const panels = [
      [0, 0, 256, 170, '#e3e9f1'],
      [256, 0, 256, 170, '#f0f4f8'],
      [0, 170, 170, 172, '#eef2f7'],
      [170, 170, 172, 172, '#dfe6ef'],
      [342, 170, 170, 172, '#e6ecf3'],
      [0, 342, 320, 170, '#e1e8f0'],
      [320, 342, 192, 170, '#edf1f6'],
    ];

    for (const [px, py, pw, ph, fill] of panels) {
      ctx.fillStyle = fill;
      ctx.fillRect(px, py, pw, ph);

      // Subtle directional micro-brush within panel
      for (let i = 0; i < 18; i++) {
        const sy = py + rng() * ph;
        ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.14)' : 'rgba(71,85,105,0.06)';
        ctx.fillRect(px, sy, pw, 2);
      }

      // Crisp dark beveled seam
      ctx.strokeStyle = 'rgba(30,41,59,0.34)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

      // Bright edge highlight just inside seam
      ctx.strokeStyle = 'rgba(255,255,255,0.36)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 3, py + 3, pw - 6, ph - 6);

      // Flush fastener micro-rivets along edges
      ctx.fillStyle = 'rgba(51,65,85,0.34)';
      const step = 28;
      for (let rx = px + 14; rx < px + pw - 10; rx += step) {
        ctx.beginPath();
        ctx.arc(rx, py + 9, 1.5, 0, Math.PI * 2);
        ctx.arc(rx, py + ph - 9, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let ry = py + 24; ry < py + ph - 18; ry += step) {
        ctx.beginPath();
        ctx.arc(px + 9, ry, 1.5, 0, Math.PI * 2);
        ctx.arc(px + pw - 9, ry, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Subtle maintenance access hatch (angled stealth diamond)
    ctx.save();
    ctx.strokeStyle = 'rgba(30,41,59,0.38)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(226, 200);
    ctx.lineTo(286, 200);
    ctx.lineTo(304, 256);
    ctx.lineTo(286, 312);
    ctx.lineTo(226, 312);
    ctx.lineTo(208, 256);
    ctx.closePath();
    ctx.stroke();

    // Small stenciled alignment cross ticks
    ctx.fillStyle = 'rgba(51,65,85,0.32)';
    ctx.fillRect(24, 148, 26, 3);
    ctx.fillRect(280, 148, 18, 3);
    ctx.fillRect(34, 480, 32, 3);
    ctx.restore();
  }, { repeatX: 2, repeatY: 2 });
}

/**
 * Saw-tooth stealth radar-absorbent panel seams for Syndicate hulls. (512x512)
 */
function createStealthArmorTexture(THREE) {
  const rng = createRng(7717);
  return makeCanvasTexture(THREE, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#dde0ec';
    ctx.fillRect(0, 0, w, h);

    // Subtle matte grain
    for (let i = 0; i < 1200; i++) {
      const gx = rng() * w;
      const gy = rng() * h;
      const d = rng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(15,10,30,0.10)';
      ctx.fillStyle = d;
      ctx.fillRect(gx, gy, 3, 2);
    }

    // Diagonal stealth diamond facets
    ctx.fillStyle = 'rgba(180,174,205,0.35)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w * 0.5, 0);
    ctx.lineTo(w * 0.25, h * 0.5);
    ctx.lineTo(0, h * 0.25);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(w, h);
    ctx.lineTo(w * 0.5, h);
    ctx.lineTo(w * 0.75, h * 0.5);
    ctx.lineTo(w, h * 0.75);
    ctx.closePath();
    ctx.fill();

    // Jagged saw-tooth seam lines (signature F-22/F-35/stealth maintenance edge)
    ctx.strokeStyle = 'rgba(18,12,34,0.45)';
    ctx.lineWidth = 3;
    for (const rowY of [128, 384]) {
      ctx.beginPath();
      ctx.moveTo(0, rowY);
      for (let x = 0; x < w; x += 32) {
        ctx.lineTo(x + 16, rowY - 12);
        ctx.lineTo(x + 32, rowY);
      }
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(256, 0);
    for (let y = 0; y < h; y += 64) {
      ctx.lineTo(244, y + 32);
      ctx.lineTo(256, y + 64);
    }
    ctx.stroke();
  }, { repeatX: 2, repeatY: 2 });
}

/**
 * Tight 2x2 twill carbon / tactical polymer weave texture. (256x256)
 */
function createCarbonWeaveTexture(THREE) {
  return makeCanvasTexture(THREE, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c5cbd6';
    ctx.fillRect(0, 0, w, h);

    const cell = 16;
    for (let y = 0; y < h; y += cell) {
      for (let x = 0; x < w; x += cell) {
        const phase = ((x / cell) + (y / cell)) % 4;
        if (phase === 0 || phase === 1) {
          ctx.fillStyle = '#e2e6ed';
          ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
          ctx.fillStyle = 'rgba(255,255,255,0.28)';
          ctx.fillRect(x + 1, y + 1, cell - 2, 4);
        } else {
          ctx.fillStyle = '#9aa3b2';
          ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
          ctx.fillStyle = 'rgba(15,23,42,0.18)';
          ctx.fillRect(x + 1, y + cell - 5, cell - 2, 4);
        }
      }
    }
  }, { repeatX: 3, repeatY: 3 });
}

/**
 * Clean matte ceramic composite micro-speckle + crisp subtle bevel seam. (256x256)
 */
function createCeramicTexture(THREE) {
  const rng = createRng(9012);
  return makeCanvasTexture(THREE, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f3f6fa';
    ctx.fillRect(0, 0, w, h);

    // Subtle matte micro-speckle
    for (let i = 0; i < 650; i++) {
      const x = rng() * w;
      const y = rng() * h;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(148,163,184,0.10)' : 'rgba(255,255,255,0.20)';
      ctx.fillRect(x, y, 2, 2);
    }

    // Fine ceramic plate outline
    ctx.strokeStyle = 'rgba(71,85,105,0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
  }, { repeatX: 2, repeatY: 2 });
}

/**
 * Crisp industrial amber/obsidian hazard chevron trim texture. (256x64)
 */
function createHazardTrimTexture(THREE) {
  return makeCanvasTexture(THREE, 256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#18202c';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#f59e0b';
    for (let x = -h; x < w + h; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x + 24, h);
      ctx.lineTo(x + 48, 0);
      ctx.lineTo(x + 24, 0);
      ctx.closePath();
      ctx.fill();
    }

    // Dark edge trim bars
    ctx.fillStyle = 'rgba(15,23,42,0.55)';
    ctx.fillRect(0, 0, w, 6);
    ctx.fillRect(0, h - 6, w, 6);
  }, { repeatX: 2, repeatY: 1 });
}

/**
 * Creates a clean sci-fi hangar floor texture with panel grid and subtle scuffing.
 */
function createHangarFloorTexture(THREE) {
  return makeCanvasTexture(THREE, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#243044';
    ctx.fillRect(0, 0, w, h);

    // Subtle alternating deck plates
    ctx.fillStyle = '#2a384f';
    ctx.fillRect(0, 0, w / 2, h / 2);
    ctx.fillRect(w / 2, h / 2, w / 2, h / 2);

    // Micro diagonal tread lines
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.lineWidth = 2;
    for (let i = -h; i < w + h; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 64, h);
      ctx.stroke();
    }

    // Crisp beveled plate seams
    ctx.strokeStyle = '#162032';
    ctx.lineWidth = 5;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    // Subtle highlight edges
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 2;
    ctx.strokeRect(8, 8, w / 2 - 14, h / 2 - 14);
    ctx.strokeRect(w / 2 + 6, h / 2 + 6, w / 2 - 14, h / 2 - 14);

    // Corner rivets
    ctx.fillStyle = '#475569';
    const rivets = [
      [18, 18], [w / 2 - 18, 18], [18, h / 2 - 18], [w / 2 - 18, h / 2 - 18],
      [w / 2 + 18, h / 2 + 18], [w - 18, h / 2 + 18], [w / 2 + 18, h - 18], [w - 18, h - 18],
    ];
    for (const [rx, ry] of rivets) {
      ctx.beginPath();
      ctx.arc(rx, ry, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }, { repeatX: 6, repeatY: 7 });
}

/**
 * Creates a stylized hangar wall bulkhead panel texture with hazard strip.
 */
function createHangarWallTexture(THREE) {
  return makeCanvasTexture(THREE, 512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#2d3b52';
    ctx.fillRect(0, 0, w, h);

    // Upper ceramic band
    ctx.fillStyle = '#475c78';
    ctx.fillRect(0, 18, w, 96);

    // Vertical structural ribs
    ctx.fillStyle = '#1f2b3d';
    for (let x = 0; x < w; x += 128) {
      ctx.fillRect(x, 0, 14, h);
    }

    // Subtle inset panels
    ctx.fillStyle = '#33445e';
    for (let x = 24; x < w; x += 128) {
      ctx.fillRect(x, 128, 92, 86);
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.16)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, 128, 92, 86);
    }

    // Crisp Vanguard cyan seam stripe
    ctx.fillStyle = 'rgba(34, 211, 238, 0.55)';
    ctx.fillRect(0, 114, w, 4);

    // Low amber industrial hazard trim along floor line
    const yHaz = h - 22;
    ctx.fillStyle = '#182230';
    ctx.fillRect(0, yHaz, w, 22);
    ctx.fillStyle = '#f59e0b';
    for (let x = -32; x < w + 32; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x + 16, h);
      ctx.lineTo(x + 30, yHaz);
      ctx.lineTo(x + 14, yHaz);
      ctx.closePath();
      ctx.fill();
    }
  }, { repeatX: 4, repeatY: 1 });
}

/**
 * Creates a crisp cockpit center HUD / radar / pitch-ladder display texture for Viper-Mk4 1P view. (512x256)
 */
function createCockpitDisplayTexture(THREE) {
  return makeCanvasTexture(THREE, 512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#06101f';
    ctx.fillRect(0, 0, w, h);

    // Outer bezel frame & corner ticks
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, w - 12, h - 12);

    // Subtle scan grid
    ctx.strokeStyle = 'rgba(34,211,238,0.12)';
    ctx.lineWidth = 1;
    for (let x = 32; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 10);
      ctx.lineTo(x, h - 10);
      ctx.stroke();
    }
    for (let y = 32; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(10, y);
      ctx.lineTo(w - 10, y);
      ctx.stroke();
    }

    // Center tactical radar rings
    const cx = w / 2;
    const cy = h / 2 + 8;
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
    ctx.lineWidth = 2;
    for (const r of [28, 56, 86]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - 92, cy);
    ctx.lineTo(cx + 92, cy);
    ctx.moveTo(cx, cy - 92);
    ctx.lineTo(cx, cy + 92);
    ctx.stroke();

    // Forward FOV wedge
    ctx.fillStyle = 'rgba(34,211,238,0.10)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx - 52, cy - 82);
    ctx.lineTo(cx + 52, cy - 82);
    ctx.closePath();
    ctx.fill();

    // Target blips
    ctx.fillStyle = '#ec4899';
    ctx.beginPath();
    ctx.arc(cx + 22, cy - 38, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx - 34, cy - 52, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ec4899';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx + 12, cy - 48, 20, 20);

    // Friendly wingman chevron
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.moveTo(cx - 18, cy + 28);
    ctx.lineTo(cx - 12, cy + 40);
    ctx.lineTo(cx - 24, cy + 40);
    ctx.closePath();
    ctx.fill();

    // Left / right power telemetry bars
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(28, 48, 22, 160);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(62, 92, 22, 116);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(w - 84, 68, 22, 140);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(w - 50, 42, 22, 166);

    // Artificial horizon pitch bar
    ctx.fillStyle = '#67e8f9';
    ctx.fillRect(142, 24, 228, 4);
    ctx.fillRect(168, 38, 44, 3);
    ctx.fillRect(300, 38, 44, 3);
  }, { repeatX: 1, repeatY: 1 });
}

/**
 * Secondary left/right cockpit MFD avionics texture. (256x256)
 */
function createMfdTexture(THREE, mode = 'systems') {
  return makeCanvasTexture(THREE, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#07111f';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = mode === 'systems' ? '#38bdf8' : '#34d399';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, w - 12, h - 12);

    if (mode === 'systems') {
      // Top-down Viper silhouette schematic + shield arcs
      const cx = w / 2;
      const cy = h / 2 + 6;
      ctx.strokeStyle = 'rgba(56,189,248,0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 82, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 82, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();

      // Simplified jet planform icon
      ctx.fillStyle = 'rgba(103,232,249,0.55)';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 58);
      ctx.lineTo(cx + 16, cy - 16);
      ctx.lineTo(cx + 58, cy + 28);
      ctx.lineTo(cx + 22, cy + 44);
      ctx.lineTo(cx + 14, cy + 56);
      ctx.lineTo(cx - 14, cy + 56);
      ctx.lineTo(cx - 22, cy + 44);
      ctx.lineTo(cx - 58, cy + 28);
      ctx.lineTo(cx - 16, cy - 16);
      ctx.closePath();
      ctx.fill();

      // Status strip
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(28, 22, 64, 12);
      ctx.fillStyle = '#22d3ee';
      ctx.fillRect(102, 22, 126, 12);
    } else {
      // Power triangle + dual engine thrust bars
      ctx.strokeStyle = 'rgba(52,211,153,0.75)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(128, 38);
      ctx.lineTo(212, 186);
      ctx.lineTo(44, 186);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = 'rgba(34,211,238,0.45)';
      ctx.beginPath();
      ctx.moveTo(128, 76);
      ctx.lineTo(176, 166);
      ctx.lineTo(80, 166);
      ctx.closePath();
      ctx.fill();

      // Bottom engine RPM bars
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(36, 206, 84, 14);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(136, 206, 84, 14);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(36, 226, 184, 8);
    }
  }, { repeatX: 1, repeatY: 1 });
}

/**
 * Creates a stylized hex energy pattern for shield bubbles and Armory holos.
 */
function createHexShieldTexture(THREE, strokeColor = '#38bdf8') {
  return makeCanvasTexture(THREE, 256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2.5;
    const r = 22;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);
    for (let row = -1; row < h / dy + 2; row++) {
      for (let col = -1; col < w / dx + 2; col++) {
        const x = col * dx;
        const y = row * dy + (col % 2 === 0 ? 0 : dy / 2);
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i;
          const px = x + Math.cos(a) * r;
          const py = y + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
  }, { repeatX: 3, repeatY: 2 });
}

/**
 * Builds an armor/hull material using optional shaderLib hook or crisp fallback.
 */
function makeArmorMaterial(THREE, shaderLib, opts) {
  const {
    color,
    emissive = '#000000',
    emissiveIntensity = 0,
    roughness = 0.42,
    metalness = 0.25,
    rimColor = '#67e8f9',
    rimPower = 2.6,
    rimStrength = 0.45,
    flatShading = false,
    map = null,
    mapStrength = 0.85,
    side = THREE.FrontSide,
    gradientMap = null,
  } = opts;

  if (shaderLib) {
    // Wire directly to shaders-stylized.js createToonMaterial (3-band Spellbreak cel shading + Fresnel rim!)
    if (typeof shaderLib.createToonMaterial === 'function') {
      return shaderLib.createToonMaterial(color, {
        emissive,
        emissiveIntensity,
        rimColor,
        rimPower,
        rimStrength,
        metalness,
        roughness,
        map,
        mapStrength,
        side,
        bands: 3.0,
        specStrength: flatShading ? 0.12 : Math.max(0.14, 0.42 - roughness * 0.45),
      });
    }
    if (typeof shaderLib.createStylizedMaterial === 'function') {
      return shaderLib.createStylizedMaterial({
        color, emissive, emissiveIntensity, rimColor, rimPower, rimStrength, flatShading, map, side,
      });
    }
    if (typeof shaderLib.createCelMaterial === 'function') {
      return shaderLib.createCelMaterial({
        color, rimColor, rimIntensity: rimStrength, emissive, emissiveIntensity, flatShading, map, side,
      });
    }
  }

  // Fallback: crisp stylized PBR material that looks heroic with any 3-point light rig
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    emissive: new THREE.Color(emissive),
    emissiveIntensity,
    roughness,
    metalness,
    flatShading,
    side,
  });
  if (map) mat.map = map;
  if (gradientMap) mat.userData.toonRamp = gradientMap;
  return mat;
}

/**
 * Creates the full shared materials dictionary for Space Attack 3JS.
 *
 * @param {object} [THREE_OVERRIDE] - Optional Three.js namespace
 * @param {object} [shaderLib] - Optional stylized GLSL shader library
 * @returns {Record<string, any>} Named materials dictionary + helpers
 */
export function createMaterialsLib(THREE_OVERRIDE, shaderLib = null) {
  const THREE = THREE_OVERRIDE || THREE_DEFAULT;
  const toonRamp = createToonGradientMap(THREE);

  // Subtle procedural textures (all <= 512 px)
  const brushedMetalTex = createBrushedMetalTexture(THREE);
  const shipArmorTex = createShipArmorTexture(THREE);
  const stealthArmorTex = createStealthArmorTexture(THREE);
  const carbonWeaveTex = createCarbonWeaveTexture(THREE);
  const ceramicTex = createCeramicTexture(THREE);
  const hazardTex = createHazardTrimTexture(THREE);
  const hangarFloorTex = createHangarFloorTexture(THREE);
  const hangarWallTex = createHangarWallTexture(THREE);
  const cockpitTex = createCockpitDisplayTexture(THREE);
  const mfdLeftTex = createMfdTexture(THREE, 'systems');
  const mfdRightTex = createMfdTexture(THREE, 'power');
  const hexFriendlyTex = createHexShieldTexture(THREE, PALETTE.vanguard.shield);
  const hexEnemyTex = createHexShieldTexture(THREE, PALETTE.syndicate.magentaGlow);

  const materials = {
    // Vanguard / Player armor & hulls (subtle procedural seams + ceramic grain)
    vanguardCeramic: makeArmorMaterial(THREE, shaderLib, {
      color: PALETTE.vanguard.ceramic,
      roughness: 0.40,
      metalness: 0.22,
      rimColor: PALETTE.vanguard.cyanSoft,
      rimStrength: 0.40,
      map: shipArmorTex,
      mapStrength: 0.58,
      gradientMap: toonRamp,
    }),
    vanguardCeramicDark: makeArmorMaterial(THREE, shaderLib, {
      color: PALETTE.vanguard.ceramicDark,
      roughness: 0.46,
      metalness: 0.30,
      rimColor: PALETTE.vanguard.cyanSoft,
      rimStrength: 0.32,
      map: shipArmorTex,
      mapStrength: 0.65,
      gradientMap: toonRamp,
    }),
    vanguardSlate: makeArmorMaterial(THREE, shaderLib, {
      color: PALETTE.vanguard.slate,
      roughness: 0.50,
      metalness: 0.48,
      rimColor: PALETTE.vanguard.shield,
      rimStrength: 0.28,
      map: brushedMetalTex,
      mapStrength: 0.55,
      gradientMap: toonRamp,
    }),
    vanguardSlateDeep: makeArmorMaterial(THREE, shaderLib, {
      color: PALETTE.vanguard.slateDeep,
      roughness: 0.56,
      metalness: 0.58,
      rimColor: '#94a3b8',
      rimStrength: 0.20,
      map: brushedMetalTex,
      mapStrength: 0.60,
      gradientMap: toonRamp,
    }),
    vanguardCyan: new THREE.MeshStandardMaterial({
      color: new THREE.Color(PALETTE.vanguard.cyan),
      emissive: new THREE.Color(PALETTE.vanguard.cyan),
      emissiveIntensity: 1.55,
      roughness: 0.2,
      metalness: 0.1,
    }),
    vanguardAmber: new THREE.MeshStandardMaterial({
      color: new THREE.Color(PALETTE.vanguard.amber),
      emissive: new THREE.Color(PALETTE.vanguard.amberGlow),
      emissiveIntensity: 1.25,
      roughness: 0.28,
      metalness: 0.15,
    }),

    // New Aerospace & Tactical PBR-lite Palette Keys (additive!)
    panelMetal: makeArmorMaterial(THREE, shaderLib, {
      color: '#5a6676',
      roughness: 0.38,
      metalness: 0.72,
      rimColor: '#cbd5e1',
      rimStrength: 0.30,
      map: brushedMetalTex,
      mapStrength: 0.78,
      gradientMap: toonRamp,
    }),
    titanium: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#8e9baa'),
      map: brushedMetalTex || null,
      roughness: 0.30,
      metalness: 0.84,
    }),
    shipArmor: makeArmorMaterial(THREE, shaderLib, {
      color: '#cad5e2',
      roughness: 0.42,
      metalness: 0.36,
      rimColor: '#bae6fd',
      rimStrength: 0.38,
      map: shipArmorTex,
      mapStrength: 0.88,
      gradientMap: toonRamp,
    }),
    shipArmorDark: makeArmorMaterial(THREE, shaderLib, {
      color: '#3f4c5e',
      roughness: 0.48,
      metalness: 0.56,
      rimColor: '#94a3b8',
      rimStrength: 0.28,
      map: shipArmorTex,
      mapStrength: 0.82,
      gradientMap: toonRamp,
    }),
    syndicateArmor: makeArmorMaterial(THREE, shaderLib, {
      color: '#252035',
      roughness: 0.44,
      metalness: 0.52,
      rimColor: PALETTE.syndicate.magenta,
      rimStrength: 0.52,
      map: stealthArmorTex,
      mapStrength: 0.86,
      gradientMap: toonRamp,
    }),
    tacticalPolymer: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#27303c'),
      map: carbonWeaveTex || null,
      roughness: 0.68,
      metalness: 0.14,
    }),
    tacticalOlive: makeArmorMaterial(THREE, shaderLib, {
      color: '#4e5948',
      roughness: 0.74,
      metalness: 0.10,
      rimColor: '#cbd5e1',
      rimStrength: 0.18,
      map: carbonWeaveTex,
      mapStrength: 0.55,
      gradientMap: toonRamp,
    }),
    matteCeramic: makeArmorMaterial(THREE, shaderLib, {
      color: '#dce2ea',
      roughness: 0.58,
      metalness: 0.10,
      rimColor: PALETTE.vanguard.cyanSoft,
      rimStrength: 0.34,
      map: ceramicTex,
      mapStrength: 0.75,
      gradientMap: toonRamp,
    }),
    hazardTrim: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f4f6f9'),
      map: hazardTex || null,
      roughness: 0.52,
      metalness: 0.18,
    }),
    exhaustInterior: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#14171f'),
      roughness: 0.72,
      metalness: 0.68,
      side: THREE.DoubleSide,
    }),
    nozzleHeat: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#424a5e'),
      emissive: new THREE.Color('#1e293b'),
      emissiveIntensity: 0.18,
      map: brushedMetalTex || null,
      roughness: 0.28,
      metalness: 0.88,
    }),

    // Squad Bot Signature Armor Accents
    botKnox: makeArmorMaterial(THREE, shaderLib, {
      color: PALETTE.bots.KNOX_1,
      emissive: PALETTE.bots.KNOX_1,
      emissiveIntensity: 0.16,
      roughness: 0.42,
      metalness: 0.22,
      rimColor: '#fed7aa',
      rimStrength: 0.52,
      map: ceramicTex,
      mapStrength: 0.55,
      gradientMap: toonRamp,
    }),
    botLyra: makeArmorMaterial(THREE, shaderLib, {
      color: PALETTE.bots.LYRA_2,
      emissive: PALETTE.bots.LYRA_2,
      emissiveIntensity: 0.16,
      roughness: 0.36,
      metalness: 0.24,
      rimColor: '#bae6fd',
      rimStrength: 0.55,
      map: ceramicTex,
      mapStrength: 0.55,
      gradientMap: toonRamp,
    }),
    botOrin: makeArmorMaterial(THREE, shaderLib, {
      color: PALETTE.bots.ORIN_3,
      emissive: PALETTE.bots.ORIN_3,
      emissiveIntensity: 0.16,
      roughness: 0.40,
      metalness: 0.20,
      rimColor: '#a7f3d0',
      rimStrength: 0.52,
      map: ceramicTex,
      mapStrength: 0.55,
      gradientMap: toonRamp,
    }),

    // Syndicate Enemy Materials
    syndicateObsidian: makeArmorMaterial(THREE, shaderLib, {
      color: PALETTE.syndicate.obsidian,
      roughness: 0.44,
      metalness: 0.52,
      rimColor: PALETTE.syndicate.magenta,
      rimStrength: 0.55,
      map: stealthArmorTex,
      mapStrength: 0.72,
      gradientMap: toonRamp,
    }),
    syndicateIndigo: makeArmorMaterial(THREE, shaderLib, {
      color: PALETTE.syndicate.indigo,
      roughness: 0.46,
      metalness: 0.38,
      rimColor: PALETTE.syndicate.magentaGlow,
      rimStrength: 0.42,
      map: stealthArmorTex,
      mapStrength: 0.65,
      gradientMap: toonRamp,
    }),
    syndicateSlate: makeArmorMaterial(THREE, shaderLib, {
      color: PALETTE.syndicate.slate,
      roughness: 0.52,
      metalness: 0.44,
      rimColor: PALETTE.syndicate.magentaGlow,
      rimStrength: 0.32,
      map: brushedMetalTex,
      mapStrength: 0.58,
      gradientMap: toonRamp,
    }),
    syndicateMagenta: new THREE.MeshStandardMaterial({
      color: new THREE.Color(PALETTE.syndicate.magenta),
      emissive: new THREE.Color(PALETTE.syndicate.magentaGlow),
      emissiveIntensity: 1.75,
      roughness: 0.18,
      metalness: 0.1,
    }),
    syndicateCrimson: new THREE.MeshStandardMaterial({
      color: new THREE.Color(PALETTE.syndicate.crimson),
      emissive: new THREE.Color(PALETTE.syndicate.crimsonGlow),
      emissiveIntensity: 1.65,
      roughness: 0.22,
      metalness: 0.1,
    }),

    // Visors, Cores & Emissives
    visorGlow: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0c4a6e'),
      emissive: new THREE.Color(PALETTE.vanguard.cyanSoft),
      emissiveIntensity: 0.92,
      roughness: 0.08,
      metalness: 0.92,
    }),
    visorEnemy: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#5f1024'),
      emissive: new THREE.Color(PALETTE.syndicate.magentaGlow),
      emissiveIntensity: 1.35,
      roughness: 0.09,
      metalness: 0.88,
    }),
    coreFriendly: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#67e8f9'),
      emissive: new THREE.Color('#22d3ee'),
      emissiveIntensity: 2.2,
      roughness: 0.12,
      metalness: 0.2,
      flatShading: true,
    }),
    coreEnemy: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f472b6'),
      emissive: new THREE.Color('#ec4899'),
      emissiveIntensity: 2.4,
      roughness: 0.14,
      metalness: 0.2,
      flatShading: true,
    }),
    hyperdriveGlow: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#bae6fd'),
      emissive: new THREE.Color('#38bdf8'),
      emissiveIntensity: 2.1,
      roughness: 0.15,
      metalness: 0.1,
      side: THREE.DoubleSide,
    }),

    // Environment & Industrial
    asteroidRock: makeArmorMaterial(THREE, shaderLib, {
      color: PALETTE.space.asteroidBase,
      roughness: 0.82,
      metalness: 0.12,
      rimColor: PALETTE.space.asteroidHighlight,
      rimStrength: 0.35,
      flatShading: true,
      gradientMap: toonRamp,
    }),
    asteroidFacetLight: makeArmorMaterial(THREE, shaderLib, {
      color: PALETTE.space.asteroidHighlight,
      roughness: 0.78,
      metalness: 0.15,
      rimColor: '#94a3b8',
      rimStrength: 0.3,
      flatShading: true,
      gradientMap: toonRamp,
    }),
    hangarFloor: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#c8d5e6'),
      map: hangarFloorTex || null,
      roughness: 0.56,
      metalness: 0.38,
    }),
    hangarWall: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#d2deed'),
      map: hangarWallTex || null,
      roughness: 0.54,
      metalness: 0.32,
    }),
    metalTrim: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#6c7a8d'),
      map: brushedMetalTex || null,
      roughness: 0.32,
      metalness: 0.80,
    }),
    metalDark: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1d2430'),
      map: brushedMetalTex || null,
      roughness: 0.44,
      metalness: 0.72,
    }),
    runwayStripe: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#e2e8f0'),
      emissive: new THREE.Color('#22d3ee'),
      emissiveIntensity: 0.35,
      roughness: 0.4,
      metalness: 0.1,
    }),

    // Glass & Translucent Shields (realistic smoked-tint aerospace polycarbonate)
    canopyGlass: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#164e63'),
      emissive: new THREE.Color('#0c4a6e'),
      emissiveIntensity: 0.32,
      roughness: 0.06,
      metalness: 0.90,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
    }),
    canopyGlassEnemy: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#831843'),
      emissive: new THREE.Color('#9d174d'),
      emissiveIntensity: 0.50,
      roughness: 0.08,
      metalness: 0.90,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
    }),
    cockpitDisplay: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0c1b33'),
      emissive: new THREE.Color('#22d3ee'),
      emissiveIntensity: cockpitTex ? 0.95 : 0.7,
      emissiveMap: cockpitTex || null,
      map: cockpitTex || null,
      roughness: 0.22,
      metalness: 0.25,
    }),
    mfdLeft: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0a182b'),
      emissive: new THREE.Color('#38bdf8'),
      emissiveIntensity: mfdLeftTex ? 0.90 : 0.65,
      emissiveMap: mfdLeftTex || null,
      map: mfdLeftTex || null,
      roughness: 0.22,
      metalness: 0.2,
    }),
    mfdRight: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#091c22'),
      emissive: new THREE.Color('#34d399'),
      emissiveIntensity: mfdRightTex ? 0.90 : 0.65,
      emissiveMap: mfdRightTex || null,
      map: mfdRightTex || null,
      roughness: 0.22,
      metalness: 0.2,
    }),
    shieldFriendly: (shaderLib && typeof shaderLib.createShieldMaterial === 'function')
      ? shaderLib.createShieldMaterial(PALETTE.vanguard.shield, {
          rimColor: '#a5f3fc',
          opacity: 0.42,
          hexScale: 10.0,
          scanSpeed: 2.2,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshBasicMaterial({
          color: new THREE.Color(PALETTE.vanguard.shield),
          map: hexFriendlyTex || null,
          transparent: true,
          opacity: 0.26,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
    shieldEnemy: (shaderLib && typeof shaderLib.createShieldMaterial === 'function')
      ? shaderLib.createShieldMaterial(PALETTE.syndicate.shield, {
          rimColor: PALETTE.syndicate.magentaGlow,
          opacity: 0.34,
          hexScale: 13.0,
          scanSpeed: 1.8,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshBasicMaterial({
          color: new THREE.Color(PALETTE.syndicate.shield),
          map: hexEnemyTex || null,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
    thrusterCyan: new THREE.MeshBasicMaterial({
      color: new THREE.Color('#67e8f9'),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    thrusterMagenta: new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f472b6'),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    holoCyan: new THREE.MeshBasicMaterial({
      color: new THREE.Color('#22d3ee'),
      transparent: true,
      opacity: 0.42,
      wireframe: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
    holoWireCyan: new THREE.MeshBasicMaterial({
      color: new THREE.Color('#67e8f9'),
      transparent: true,
      opacity: 0.55,
      wireframe: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    armoryGreen: new THREE.MeshStandardMaterial({
      color: new THREE.Color('#34d399'),
      emissive: new THREE.Color('#10b981'),
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.1,
    }),

    // Helper: create a custom glowing accent material (cached by hex string)
    _accentCache: new Map(),
    getAccentGlow(hex, intensity = 1.45) {
      const key = `${hex}_${intensity}`;
      if (this._accentCache.has(key)) return this._accentCache.get(key);
      const m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(hex),
        emissive: new THREE.Color(hex),
        emissiveIntensity: intensity,
        roughness: 0.22,
        metalness: 0.12,
      });
      this._accentCache.set(key, m);
      return m;
    },

    // Helper: dispose all created textures & materials cleanly
    dispose() {
      const seen = new Set();
      for (const value of Object.values(this)) {
        if (value && typeof value.dispose === 'function' && !seen.has(value)) {
          seen.add(value);
          value.dispose();
        }
      }
      for (const m of this._accentCache.values()) m.dispose();
      this._accentCache.clear();
      toonRamp.dispose();
      if (brushedMetalTex) brushedMetalTex.dispose();
      if (shipArmorTex) shipArmorTex.dispose();
      if (stealthArmorTex) stealthArmorTex.dispose();
      if (carbonWeaveTex) carbonWeaveTex.dispose();
      if (ceramicTex) ceramicTex.dispose();
      if (hazardTex) hazardTex.dispose();
      if (hangarFloorTex) hangarFloorTex.dispose();
      if (hangarWallTex) hangarWallTex.dispose();
      if (cockpitTex) cockpitTex.dispose();
      if (mfdLeftTex) mfdLeftTex.dispose();
      if (mfdRightTex) mfdRightTex.dispose();
      if (hexFriendlyTex) hexFriendlyTex.dispose();
      if (hexEnemyTex) hexEnemyTex.dispose();
    },
  };

  return materials;
}
