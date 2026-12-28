/**
 * Space Attack 3JS — GPU-Composited Speed Motion Blur & Directional Streak Overlay
 * Module: 1.5 Visuals & Shaders / motion-blur.js
 *
 * Ultra-lightweight Canvas2D overlay (ZERO extra WebGL render passes, ZERO backdrop-filter stalls!)
 * specifically tuned for AMD Radeon 880M iGPU at locked 60 FPS:
 *  - Center-sharp protection: inner crosshair zone stays 100% razor sharp!
 *  - Velocity-scaled radial speed streaks radiating from dynamic vanishing point
 *  - Subtle directional lean shift driven by turn rate / grapple sling momentum
 *  - Peripheral chromatic-split micro-streaks & soft vignette rim at high boost / ship cruise
 *  - Smooth transient flash hook for explosions, detonations & hyperspace jumps
 *  - Zero-GC pre-allocated streak pool; completely skips drawing when idle (0 ms overhead!)
 */

const MAX_STREAKS = 84;
const TWO_PI = Math.PI * 2;
const DEFAULT_MAX_WIDTH = 1440;
const DEFAULT_MAX_HEIGHT = 810;

// Fast deterministic PRNG (xorshift32) for zero-GC setup
function makeRng(seed = 0x51a7c3d1) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1e-6));
  return t * t * (3 - 2 * t);
}

/**
 * Fullscreen Canvas2D radial speed-blur & directional streak overlay.
 */
export class SpeedMotionBlur {
  /**
   * @param {object} [options]
   * @param {HTMLElement} [options.container] - DOM parent (defaults to document.body)
   * @param {boolean} [options.enabled=true]
   * @param {number} [options.zIndex=4] - Above WebGL canvas, below HUD crosshair/menus
   * @param {number} [options.maxStreaks=84]
   * @param {number} [options.renderScale=0.75] - Internal Canvas2D scale factor for 880M fillrate savings
   */
  constructor(options = {}) {
    this._enabled = options.enabled !== false;
    this._zIndex = options.zIndex ?? 4;
    this._maxStreaks = Math.max(16, Math.min(options.maxStreaks ?? MAX_STREAKS, 128));
    this._renderScale = Math.max(0.4, Math.min(options.renderScale ?? 0.75, 1.0));
    this._disposed = false;

    this._width = 1280;
    this._height = 720;
    this._diag = Math.hypot(this._width, this._height);

    // Smoothed kinetic state (zero-GC plain scalars)
    this._intensity = 0;        // 0..1 overall rush intensity
    this._boostSmooth = 0;      // 0..1 boost/afterburner factor
    this._leanX = 0;            // -1..1 horizontal vanishing point shift
    this._leanY = 0;            // -1..1 vertical vanishing point shift
    this._scrollPhase = 0;      // continuous radial animation clock
    this._flash = 0;            // 0..1 decaying impact/hyperspace flash
    this._flashR = 255;
    this._flashG = 240;
    this._flashB = 210;
    this._chromatic = 0;        // 0..1 peripheral chromatic streak split
    this._isCleared = true;
    this._isVisible = false;

    // Pre-allocated streak descriptors (zero runtime allocation)
    const rand = makeRng(0x880a465b);
    this._streaks = new Array(this._maxStreaks);
    for (let i = 0; i < this._maxStreaks; i++) {
      // Evenly stratified angular distribution with slight organic jitter
      const baseAngle = (i / this._maxStreaks) * TWO_PI;
      this._streaks[i] = {
        angle: baseAngle + (rand() - 0.5) * (TWO_PI / this._maxStreaks) * 0.78,
        phase: rand(),
        speedMult: 0.72 + rand() * 0.92,
        lenMult: 0.55 + rand() * 0.95,
        width: 0.9 + rand() * 2.1,
        innerBias: 0.85 + rand() * 0.45,
        alphaBase: 0.42 + rand() * 0.58,
        colorKind: i % 9 === 0 ? 2 : i % 3 === 0 ? 1 : 0, // 0: crisp white, 1: cyan, 2: amber/magenta accent
        tier: i / this._maxStreaks, // staggered threshold so low speeds show fewer crisp lines
      };
    }

    // DOM setup (safe guard for headless Node syntax/import checks)
    this._canvas = null;
    this._ctx = null;
    this._onResize = () => this.resize();

    if (typeof document !== 'undefined' && document.createElement) {
      const canvas = document.createElement('canvas');
      canvas.id = 'speed-motion-blur';
      canvas.setAttribute('aria-hidden', 'true');
      const s = canvas.style;
      s.position = 'fixed';
      s.inset = '0';
      s.width = '100%';
      s.height = '100%';
      s.pointerEvents = 'none';
      s.zIndex = String(this._zIndex);
      s.display = 'none';
      s.willChange = 'opacity';
      s.transform = 'translateZ(0)'; // Promote to GPU compositor layer

      const parent = options.container || document.body;
      if (parent && typeof parent.appendChild === 'function') {
        parent.appendChild(canvas);
      }

      this._canvas = canvas;
      this._ctx = canvas.getContext('2d', { alpha: true, desynchronized: true }) || canvas.getContext('2d');
      this.resize();

      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('resize', this._onResize, { passive: true });
      }
    }
  }

  /**
   * Resizes the internal Canvas2D buffer (conservatively capped for Radeon 880M fillrate).
   */
  resize() {
    if (this._disposed || !this._canvas) return;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 720;

    // Cap internal resolution cleanly while CSS scales smoothly to viewport
    const rawW = Math.max(320, Math.round(vw * this._renderScale));
    const rawH = Math.max(180, Math.round(vh * this._renderScale));
    const scaleDown = Math.min(1, DEFAULT_MAX_WIDTH / rawW, DEFAULT_MAX_HEIGHT / rawH);

    this._width = Math.max(320, Math.round(rawW * scaleDown));
    this._height = Math.max(180, Math.round(rawH * scaleDown));
    this._diag = Math.hypot(this._width, this._height);

    if (this._canvas.width !== this._width || this._canvas.height !== this._height) {
      this._canvas.width = this._width;
      this._canvas.height = this._height;
    }
    this._isCleared = true;
  }

  /**
   * Enable or disable the motion-blur overlay cleanly at runtime.
   */
  setEnabled(enabled) {
    this._enabled = Boolean(enabled);
    if (!this._enabled) {
      this._intensity = 0;
      this._boostSmooth = 0;
      this._flash = 0;
      this._chromatic = 0;
      this._clearAndHide();
    }
  }

  isEnabled() {
    return this._enabled;
  }

  /**
   * Optional screen-edge flash pulse (e.g., big explosions, Limpet blast, hyperspace jump).
   * Accepts hex string (`'#22d3ee'`), number (`0x22d3ee`), or RGB defaults.
   */
  triggerFlash(intensity = 0.6, color = '#fff2d6') {
    const k = clamp01(Number(intensity) || 0);
    if (k <= 0.001) return;
    if (k >= this._flash) {
      this._flash = Math.min(1.0, Math.max(this._flash, k));
      this._parseColor(color);
    }
  }

  _parseColor(color) {
    if (typeof color === 'number') {
      this._flashR = (color >> 16) & 255;
      this._flashG = (color >> 8) & 255;
      this._flashB = color & 255;
      return;
    }
    if (typeof color === 'string') {
      const hex = color.trim().replace(/^#/, '');
      if (hex.length === 3) {
        this._flashR = parseInt(hex[0] + hex[0], 16) || 255;
        this._flashG = parseInt(hex[1] + hex[1], 16) || 240;
        this._flashB = parseInt(hex[2] + hex[2], 16) || 210;
        return;
      }
      if (hex.length >= 6) {
        const n = parseInt(hex.slice(0, 6), 16);
        if (!Number.isNaN(n)) {
          this._flashR = (n >> 16) & 255;
          this._flashG = (n >> 8) & 255;
          this._flashB = n & 255;
          return;
        }
      }
    }
    this._flashR = 255;
    this._flashG = 240;
    this._flashB = 210;
  }

  _clearAndHide() {
    if (this._ctx && !this._isCleared) {
      this._ctx.clearRect(0, 0, this._width, this._height);
      this._isCleared = true;
    }
    if (this._canvas && this._isVisible) {
      this._canvas.style.display = 'none';
      this._isVisible = false;
    }
  }

  /**
   * Advances and renders the radial speed-blur overlay.
   * Zero-GC: safe to call every frame!
   *
   * @param {number} dt - Frame delta seconds
   * @param {object} [params]
   * @param {number} [params.speed=0] - Current entity speed (m/s)
   * @param {number} [params.refSpeed=16] - Reference speed where rush reaches full scale
   * @param {number} [params.boost01=0] - 0..1 active boost / jetpack / afterburner / hyperspace factor
   * @param {boolean} [params.isShip=false] - Flying Viper-Mk4 (broader cruise streaks & cyan/amber tint)
   * @param {boolean} [params.isGrappling=false] - Pathfinder grapple sling (crisp cyan tension streaks)
   * @param {number} [params.turnRate=0] - Signed lateral yaw/strafe rate (-1..1 or rad/s) shifting vanishing point
   * @param {number} [params.turnRateY=0] - Optional vertical pitch/climb rate shifting vanishing point
   * @param {number} [params.flash01=0] - Direct external flash level (0..1)
   */
  update(dt, params = {}) {
    if (this._disposed) return;

    const delta = Math.max(0, Math.min(Number(dt) || 0, 0.08));
    if (!this._enabled) {
      this._clearAndHide();
      return;
    }

    const speed = Math.max(0, Number(params.speed) || 0);
    const refSpeed = Math.max(1, Number(params.refSpeed) || (params.isShip ? 65 : 14));
    const boost01 = clamp01(Number(params.boost01) || 0);
    const isShip = Boolean(params.isShip);
    const isGrappling = Boolean(params.isGrappling);
    const turnRate = Number(params.turnRate) || 0;
    const turnRateY = Number(params.turnRateY) || 0;
    const extFlash = clamp01(Number(params.flash01) || 0);

    // Combine transient internal triggerFlash() with external flash01
    if (extFlash > this._flash) {
      this._flash = extFlash;
    } else if (this._flash > 0) {
      this._flash = Math.max(0, this._flash - delta * 3.4);
    }

    // Map speed cleanly: 0 while walking/idle, smooth ramp on sprint/sling/cruise/boost!
    const normSpeed = speed / refSpeed;
    const startThreshold = isShip ? 0.22 : 0.48;
    let targetIntensity = smoothstep(startThreshold, isShip ? 1.15 : 1.35, normSpeed);

    // Boost, jetpack, grapple sling push rush cleanly up toward Mach-speed feel
    if (isGrappling) {
      targetIntensity = Math.max(targetIntensity, 0.34 + clamp01(normSpeed * 0.55) * 0.48);
    }
    if (boost01 > 0.01) {
      targetIntensity = Math.max(targetIntensity, 0.42 + boost01 * 0.58);
      if (isShip) targetIntensity = clamp01(targetIntensity + boost01 * 0.22);
    }
    targetIntensity = clamp01(targetIntensity);

    // Fast punch-in, graceful silky ease-out
    const riseRate = targetIntensity > this._intensity ? 10.5 : 5.2;
    const k = 1 - Math.exp(-riseRate * delta);
    this._intensity = lerp(this._intensity, targetIntensity, k);
    this._boostSmooth = lerp(this._boostSmooth, boost01, 1 - Math.exp(-9.0 * delta));

    // Subtle directional vanishing-point lean based on turn/strafe rate
    const targetLeanX = Math.max(-1, Math.min(1, -turnRate * 0.45));
    const targetLeanY = Math.max(-1, Math.min(1, turnRateY * 0.35));
    const lk = 1 - Math.exp(-8.5 * delta);
    this._leanX = lerp(this._leanX, targetLeanX, lk);
    this._leanY = lerp(this._leanY, targetLeanY, lk);

    // Chromatic peripheral edge split ramps smoothly at high velocity
    const targetChrom = smoothstep(0.46, 0.96, this._intensity * 0.85 + this._boostSmooth * 0.35);
    this._chromatic = lerp(this._chromatic, targetChrom, 1 - Math.exp(-7.5 * delta));

    // Completely idle? Skip ALL canvas work (0 ms Radeon 880M cost!)
    if (this._intensity < 0.008 && this._flash < 0.008) {
      this._intensity = 0;
      this._flash = 0;
      this._clearAndHide();
      return;
    }

    // Advance continuous streak scroll velocity
    const scrollRate = 1.65 + this._intensity * 4.4 + this._boostSmooth * 3.8 + (isShip ? 1.15 : 0);
    this._scrollPhase = (this._scrollPhase + delta * scrollRate) % 1000;

    if (!this._ctx || !this._canvas) return;

    if (!this._isVisible) {
      this._canvas.style.display = 'block';
      this._isVisible = true;
    }

    this._render(isShip, isGrappling);
  }

  _render(isShip, isGrappling) {
    const ctx = this._ctx;
    const w = this._width;
    const h = this._height;
    const diag = this._diag;
    const halfDiag = diag * 0.5;
    const intensity = this._intensity;
    const boost = this._boostSmooth;

    ctx.clearRect(0, 0, w, h);
    this._isCleared = false;

    // Vanishing point centered on crosshair, nudged subtly by turn/strafe lean
    const cx = w * 0.5 + this._leanX * w * 0.085;
    const cy = h * 0.5 + this._leanY * h * 0.055;

    // -----------------------------------------------------------------------
    // 1. SUBTLE OUTER-EDGE VIGNETTE & KINETIC RIM (center 54% stays crisp!)
    // -----------------------------------------------------------------------
    if (intensity > 0.02) {
      const innerR = Math.min(w, h) * lerp(0.38, 0.30, intensity);
      const outerR = halfDiag * 1.06;
      const vigAlpha = intensity * (isShip ? 0.28 : 0.22) + boost * 0.08;
      const vig = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
      vig.addColorStop(0.0, 'rgba(8, 12, 28, 0.0)');
      vig.addColorStop(0.55, `rgba(10, 18, 42, ${(vigAlpha * 0.35).toFixed(3)})`);

      // Subtle cool-cyan or warm-afterburner tint on outer rim
      if (isShip && boost > 0.35) {
        vig.addColorStop(0.84, `rgba(34, 211, 238, ${(intensity * 0.075).toFixed(3)})`);
      } else if (isGrappling) {
        vig.addColorStop(0.84, `rgba(34, 211, 238, ${(intensity * 0.095).toFixed(3)})`);
      } else {
        vig.addColorStop(0.84, `rgba(16, 26, 56, ${(vigAlpha * 0.65).toFixed(3)})`);
      }
      vig.addColorStop(1.0, `rgba(5, 8, 20, ${Math.min(0.45, vigAlpha * 1.15).toFixed(3)})`);

      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }

    // -----------------------------------------------------------------------
    // 2. RADIAL SPEED-BLUR STREAKS (strictly outside center crosshair zone!)
    // -----------------------------------------------------------------------
    if (intensity > 0.015) {
      const streaks = this._streaks;
      const count = streaks.length;
      // Inner protected radius ensures center crosshair is 100% razor sharp
      const safeCoreR = Math.min(w, h) * lerp(0.36, 0.25, intensity * 0.7 + boost * 0.3);
      const maxSpan = halfDiag * 1.08;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';

      const activeThreshold = clamp01(intensity * 1.18 + boost * 0.28);
      const chrom = this._chromatic;

      for (let i = 0; i < count; i++) {
        const st = streaks[i];
        // Stagger streak count smoothly as velocity climbs
        if (st.tier > activeThreshold) continue;

        const tierFade = clamp01((activeThreshold - st.tier) * 4.5);
        const travel = (this._scrollPhase * st.speedMult + st.phase) % 1.0;

        // Accelerate outward radially (cubic ease-in feels like real parallax warp!)
        const tStart = travel * travel;
        const rInner = safeCoreR * st.innerBias + tStart * (maxSpan - safeCoreR * 0.65);
        const len = (0.08 + intensity * 0.22 + boost * 0.14) * halfDiag * st.lenMult * (0.45 + 0.85 * travel);
        const rOuter = rInner + len;

        // Fade smoothly in & out along lifecycle so streaks never pop
        const lifeFade = Math.sin(travel * Math.PI);
        const alpha = st.alphaBase * tierFade * lifeFade * (0.20 + intensity * 0.42 + boost * 0.18);
        if (alpha < 0.015) continue;

        const cosA = Math.cos(st.angle);
        const sinA = Math.sin(st.angle);
        const x1 = cx + cosA * rInner;
        const y1 = cy + sinA * rInner;
        const x2 = cx + cosA * rOuter;
        const y2 = cy + sinA * rOuter;

        // Pick crisp sci-fi streak color
        let r = 228;
        let g = 247;
        let b = 255;
        if (st.colorKind === 1 || isGrappling) {
          r = 56; g = 222; b = 248; // Vanguard cyan
        } else if (st.colorKind === 2) {
          if (isShip && boost > 0.35) {
            r = 255; g = 188; b = 78; // Hot afterburner amber
          } else if (isGrappling) {
            r = 165; g = 243; b = 252; // Electric grapple ice
          } else {
            r = 217; g = 70; b = 239; // Subtle hyperspace magenta glint
          }
        }

        const lineW = st.width * (0.75 + intensity * 0.7 + boost * 0.45);
        const grad = ctx.createLinearGradient(x1, y1, x2, y2);
        grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, 0.0)`);
        grad.addColorStop(0.32, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.45).toFixed(3)})`);
        grad.addColorStop(0.86, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
        grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0.0)`);

        ctx.strokeStyle = grad;
        ctx.lineWidth = lineW;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // Subtle peripheral chromatic split echo at very high boost/ship speed
        if (chrom > 0.14 && i % 4 === 0) {
          const splitPx = (2.5 + chrom * 4.5);
          const ox = -sinA * splitPx;
          const oy = cosA * splitPx;
          const cAlpha = (alpha * chrom * 0.34).toFixed(3);
          ctx.lineWidth = Math.max(0.8, lineW * 0.7);

          ctx.strokeStyle = `rgba(34, 211, 238, ${cAlpha})`;
          ctx.beginPath();
          ctx.moveTo(x1 + ox, y1 + oy);
          ctx.lineTo(x2 + ox, y2 + oy);
          ctx.stroke();

          ctx.strokeStyle = `rgba(244, 63, 94, ${cAlpha})`;
          ctx.beginPath();
          ctx.moveTo(x1 - ox, y1 - oy);
          ctx.lineTo(x2 - ox, y2 - oy);
          ctx.stroke();
        }
      }

      ctx.restore();
    }

    // -----------------------------------------------------------------------
    // 3. SOFT EXPLOSION / HYPERSPACE RADIAL FLASH (keeps center readable!)
    // -----------------------------------------------------------------------
    if (this._flash > 0.01) {
      const f = this._flash;
      const fg = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.08, cx, cy, halfDiag * 1.1);
      fg.addColorStop(0.0, `rgba(${this._flashR}, ${this._flashG}, ${this._flashB}, ${(f * 0.14).toFixed(3)})`);
      fg.addColorStop(0.55, `rgba(${this._flashR}, ${this._flashG}, ${this._flashB}, ${(f * 0.24).toFixed(3)})`);
      fg.addColorStop(1.0, `rgba(${this._flashR}, ${this._flashG}, ${this._flashB}, ${(f * 0.44).toFixed(3)})`);
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, w, h);
    }
  }

  /**
   * Returns current smoothed kinetic intensity (0..1) for debugging / telemetry.
   */
  getIntensity() {
    return this._intensity;
  }

  /**
   * Cleanly removes listeners and DOM canvas.
   */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (typeof window !== 'undefined' && window.removeEventListener) {
      window.removeEventListener('resize', this._onResize);
    }
    if (this._canvas && this._canvas.parentNode) {
      this._canvas.parentNode.removeChild(this._canvas);
    }
    this._canvas = null;
    this._ctx = null;
  }
}
