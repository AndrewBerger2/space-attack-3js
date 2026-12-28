/**
 * Space Attack 3JS — Universal Contracts / constants.js
 * SINGLE SOURCE OF TRUTH for all 9 subagents.
 * Browser-native ES module (zero bundler, zero TypeScript, Vite-compatible).
 */

// ---------------------------------------------------------------------------
// 1. THREE.JS & RENDERER CONFIG (Radeon 880M Friendly Defaults)
// ---------------------------------------------------------------------------
export const THREE_CONFIG = Object.freeze({
  antialias: true,
  powerPreference: 'high-performance',
  pixelRatioMax: 1.5,
  fov: 70,
  fovSprintBonus: 6,
  fovBoostBonus: 14,
  fovShipBase: 74,
  near: 0.1,
  far: 1200,
  shadowMapSize: 1024,
  toneMappingExposure: 1.12,
  fixedTimeStep: 1 / 60,
  maxDelta: 0.05,
});

export const GRAPHICS_PRESETS = Object.freeze({
  LOW: Object.freeze({
    id: 'LOW',
    label: 'Low (880M Max FPS)',
    pixelRatioMax: 1.0,
    shadows: false,
    shadowMapSize: 512,
    starCount: 800,
    particlePoolSize: 120,
    asteroidCount: 28,
    antialias: false,
  }),
  MEDIUM: Object.freeze({
    id: 'MEDIUM',
    label: 'Medium (Balanced)',
    pixelRatioMax: 1.25,
    shadows: true,
    shadowMapSize: 1024,
    starCount: 1500,
    particlePoolSize: 220,
    asteroidCount: 44,
    antialias: true,
  }),
  HIGH: Object.freeze({
    id: 'HIGH',
    label: 'High (Stylized Crisp)',
    pixelRatioMax: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    starCount: 2400,
    particlePoolSize: 340,
    asteroidCount: 64,
    antialias: true,
  }),
});

export const QUALITY_BUDGETS = Object.freeze({
  targetFps: 60,
  maxDrawCalls: 220,
  maxTriangles: 140000,
  maxActiveProjectiles: 140,
  maxActiveParticles: 340,
  maxActiveLimpets: 24,
  maxDynamicLights: 4,
});

// ---------------------------------------------------------------------------
// 2. WORLD LAYOUT (Y-up, Right-Handed, -Z Camera Forward)
// ---------------------------------------------------------------------------
export const WORLD = Object.freeze({
  coordinateSystem: 'Y-up, right-handed, -Z camera forward',
  playBoundsRadius: 520,

  hangar: Object.freeze({
    width: 38,   // X: -19 .. +19
    length: 44,  // Z: -22 .. +22
    height: 9.5, // Y:   0 .. +9.5
    center: Object.freeze([0, 0, 0]),
    floorY: 0,
    ceilingY: 9.5,
    minX: -19,
    maxX: 19,
    minZ: -22,
    maxZ: 22,
    launchGateZ: 22,
    launchGateWidth: 26,
    launchGateHeight: 7.5,
  }),

  // 4 Viper-Mk4 Launch Pads arranged symmetrically in the hangar
  launchPads: Object.freeze([
    Object.freeze({ id: 'pad_1', label: 'PAD-01', ownerId: 'player', pos: Object.freeze([-10, 0, 8]), headingRad: 0 }),
    Object.freeze({ id: 'pad_2', label: 'PAD-02', ownerId: 'knox_1', pos: Object.freeze([10, 0, 8]), headingRad: 0 }),
    Object.freeze({ id: 'pad_3', label: 'PAD-03', ownerId: 'lyra_2', pos: Object.freeze([-10, 0, -6]), headingRad: 0 }),
    Object.freeze({ id: 'pad_4', label: 'PAD-04', ownerId: 'orin_3', pos: Object.freeze([10, 0, -6]), headingRad: 0 }),
  ]),

  // Player spawn on foot facing the launch pads & gate (+Z)
  playerSpawn: Object.freeze([0, 0, -15]),
  playerSpawnYaw: Math.PI, // Facing +Z toward launch gate & enemy mothership

  // Armory bay refills ammo, health, and M-4 Limpets automatically on visit
  armory: Object.freeze({
    pos: Object.freeze([0, 0, -18.5]),
    radius: 3.6,
    size: Object.freeze([7.0, 3.2, 3.4]),
  }),

  // Friendly Core & Hyperdrive Ring (aft of hangar bulkhead along -Z)
  friendlyCorePos: Object.freeze([0, 3.2, -32]),
  friendlyCoreRadius: 2.8,
  hyperdriveRingPos: Object.freeze([0, 4.0, -44]),
  hyperdriveRingRadius: 6.5,

  // Tactical cover crates inside the hangar
  hangarCovers: Object.freeze([
    Object.freeze({ pos: Object.freeze([-4.8, 0.75, 1.5]), size: Object.freeze([2.4, 1.5, 1.4]) }),
    Object.freeze({ pos: Object.freeze([4.8, 0.75, 1.5]), size: Object.freeze([2.4, 1.5, 1.4]) }),
    Object.freeze({ pos: Object.freeze([-5.5, 0.75, 14.0]), size: Object.freeze([2.8, 1.5, 1.4]) }),
    Object.freeze({ pos: Object.freeze([5.5, 0.75, 14.0]), size: Object.freeze([2.8, 1.5, 1.4]) }),
    Object.freeze({ pos: Object.freeze([0, 0.65, -8.5]), size: Object.freeze([3.6, 1.3, 1.3]) }),
  ]),

  // Enemy Mothership warp anchor (dramatic horizon emergence far past the launch gate & asteroids)
  enemyMothershipAnchor: Object.freeze([0, 18, 340]),
  enemyMothershipFacingYaw: Math.PI, // Faces back toward Friendly Mothership (-Z)

  // Stylized grapple anchor asteroids directly outside the launch gate (within 55m chain!)
  grappleAnchors: Object.freeze([
    Object.freeze({ id: 'rock_l1', pos: Object.freeze([-16, 4.5, 42]), radius: 3.4 }),
    Object.freeze({ id: 'rock_r1', pos: Object.freeze([16, 5.2, 44]), radius: 3.8 }),
    Object.freeze({ id: 'rock_c1', pos: Object.freeze([0, 10.5, 58]), radius: 3.0 }),
    Object.freeze({ id: 'rock_l2', pos: Object.freeze([-26, 9.5, 72]), radius: 4.5 }),
    Object.freeze({ id: 'rock_r2', pos: Object.freeze([27, 8.0, 74]), radius: 4.2 }),
    Object.freeze({ id: 'rock_l3', pos: Object.freeze([-14, 14.0, 102]), radius: 3.8 }),
    Object.freeze({ id: 'rock_r3', pos: Object.freeze([15, 12.5, 104]), radius: 4.0 }),
    Object.freeze({ id: 'rock_gate_l', pos: Object.freeze([-11.5, 7.2, 23]), radius: 1.1 }),
    Object.freeze({ id: 'rock_gate_r', pos: Object.freeze([11.5, 7.2, 23]), radius: 1.1 }),
  ]),

  // Hangar interior grapple points (upper truss beams)
  interiorGrapplePoints: Object.freeze([
    Object.freeze({ id: 'truss_1', pos: Object.freeze([-12, 8.6, 12]), radius: 0.7 }),
    Object.freeze({ id: 'truss_2', pos: Object.freeze([12, 8.6, 12]), radius: 0.7 }),
    Object.freeze({ id: 'truss_3', pos: Object.freeze([0, 8.8, 0]), radius: 0.7 }),
    Object.freeze({ id: 'truss_4', pos: Object.freeze([-12, 8.6, -12]), radius: 0.7 }),
    Object.freeze({ id: 'truss_5', pos: Object.freeze([12, 8.6, -12]), radius: 0.7 }),
  ]),
});

// ---------------------------------------------------------------------------
// 3. COLOR PALETTE (Spellbreak-Inspired Stylized Sci-Fi)
// ---------------------------------------------------------------------------
export const PALETTE = Object.freeze({
  vanguard: Object.freeze({
    ceramic: '#d8e1ec',
    ceramicDark: '#9fb0c4',
    slate: '#4f627a',
    slateDeep: '#2e3a4b',
    cyan: '#22d3ee',
    cyanSoft: '#67e8f9',
    amber: '#f59e0b',
    amberGlow: '#fbbf24',
    visor: '#06b6d4',
    shield: '#38bdf8',
  }),
  bots: Object.freeze({
    KNOX_1: '#f97316', // Heavy Breacher (Solar Orange)
    LYRA_2: '#38bdf8', // Ace Interceptor (Sky Cyan)
    ORIN_3: '#34d399', // Support Engineer (Mint Emerald)
  }),
  syndicate: Object.freeze({
    obsidian: '#1e1b2b',
    indigo: '#3b2e58',
    slate: '#4b3b6b',
    magenta: '#ec4899',
    magentaGlow: '#f472b6',
    crimson: '#ef4444',
    crimsonGlow: '#f87171',
    shield: '#c026d3',
  }),
  space: Object.freeze({
    deepIndigo: '#070917',
    nebula: '#1b1740',
    nebulaTeal: '#0d2b45',
    nebulaMagenta: '#341240',
    starWarm: '#fef3c7',
    starCool: '#bae6fd',
    asteroidBase: '#3f455c',
    asteroidHighlight: '#6b728e',
  }),
  ui: Object.freeze({
    bgPanel: 'rgba(10, 14, 30, 0.86)',
    borderCyan: 'rgba(34, 211, 238, 0.55)',
    textPrimary: '#f1f5f9',
    textMuted: '#94a3b8',
    ok: '#34d399',
    warn: '#f59e0b',
    danger: '#ef4444',
  }),
});

// ---------------------------------------------------------------------------
// 4. DIMENSIONS & RIG SOCKETS (Meters)
// ---------------------------------------------------------------------------
export const DIMENSIONS = Object.freeze({
  player: Object.freeze({
    height: 1.80,
    radius: 0.36,
    eyeHeight: 1.66,
    shoulderWidth: 0.50,
    tpsOffset: Object.freeze([0.68, 1.72, -2.85]),      // [right, upFromFeet, behindPivot]
    tpsOffsetLeft: Object.freeze([-0.68, 1.72, -2.85]), // Swapped via H key
    fpsOffset: Object.freeze([0.0, 1.66, 0.0]),
    leftWristGrapple: Object.freeze([-0.26, 1.05, 0.24]),
    rightGunHand: Object.freeze([0.26, 0.98, 0.24]),
  }),

  enemySoldier: Object.freeze({
    height: 1.88,
    radius: 0.40,
    eyeHeight: 1.70,
    shoulderWidth: 0.56,
    headRadius: 0.20,
  }),

  viperMk4: Object.freeze({
    width: 6.4,
    length: 7.2,
    height: 2.35,
    collisionRadius: 3.1,
    cockpitOffset: Object.freeze([0, 1.38, -0.55]),
    tpsCameraOffset: Object.freeze([0, 4.4, -12.5]),
    muzzleLeft: Object.freeze([-1.15, 0.55, 2.85]),
    muzzleRight: Object.freeze([1.15, 0.55, 2.85]),
  }),

  syndicateDart: Object.freeze({
    width: 5.8,
    length: 6.6,
    height: 1.95,
    collisionRadius: 2.8,
    muzzleOffset: Object.freeze([0, 0.2, 3.0]),
  }),

  friendlyMothership: Object.freeze({
    hangarWidth: 38,
    hangarLength: 44,
    hangarHeight: 9.5,
    hullWidth: 68,
    hullLength: 96,
    hullHeight: 24,
    coreRadius: 2.8,
  }),

  enemyMothership: Object.freeze({
    width: 84,
    length: 156,
    height: 42,
    collisionRadius: 42,
    shieldGenCount: 4,
    shieldGenRadius: 3.2,
    shieldGenMaxHp: 420,
    shieldGenOffsets: Object.freeze([
      Object.freeze({ id: 'gen_fl', label: 'GEN-ALPHA', pos: Object.freeze([-26, 12, -46]) }),
      Object.freeze({ id: 'gen_fr', label: 'GEN-BETA',  pos: Object.freeze([26, 12, -46]) }),
      Object.freeze({ id: 'gen_al', label: 'GEN-GAMMA', pos: Object.freeze([-26, 12, 42]) }),
      Object.freeze({ id: 'gen_ar', label: 'GEN-DELTA', pos: Object.freeze([26, 12, 42]) }),
    ]),
    // Interior boarding bay / exposed core cavity (accessible from the front-aft docking ramp)
    coreLocalOffset: Object.freeze([0, 2.0, -8.0]),
    coreRadius: 3.8,
    coreMaxHp: 1800,
    dockingBayLocalOffset: Object.freeze([0, -6.0, -66.0]),
    dockingBaySize: Object.freeze([28, 12, 24]),
    turretOffsets: Object.freeze([
      Object.freeze([-20, 15, -24]),
      Object.freeze([20, 15, -24]),
      Object.freeze([-22, 15, 20]),
      Object.freeze([22, 15, 20]),
    ]),
  }),

  limpet: Object.freeze({
    width: 0.36,
    length: 0.36,
    height: 0.18, // Slightly hero-scaled for crisp 3D readability
    armRingRadius: 0.28,
  }),
});

export const CAMERA = Object.freeze({
  onFootTpsRight: Object.freeze({ x: 0.68, y: 1.72, z: -2.85 }),
  onFootTpsLeft: Object.freeze({ x: -0.68, y: 1.72, z: -2.85 }),
  onFootFps: Object.freeze({ x: 0, y: 1.66, z: 0 }),
  shipTps: Object.freeze({ x: 0, y: 4.4, z: -12.5 }),
  shipFps: Object.freeze({ x: 0, y: 1.38, z: -0.55 }),
  smoothFactorPos: 14,
  smoothFactorShoulder: 10,
  collisionMargin: 0.35,
  pitchMinRad: -1.42,
  pitchMaxRad: 1.42,
  defaultMouseSensitivity: 0.0022,
});

// ---------------------------------------------------------------------------
// 5. WEAPONS (9 Balanced Personal Weapons + SHIP_FRONT_GUN)
// Mathematical Invariant:
//   Even at MAX P_gun = 80 (gunMult = 1.50), SHIP_FRONT_GUN deals:
//     Raw DPS:  12 * 4.5 * 1.50 = 81.0  (< Sentinel-9 raw burst DPS 101.2)
//     Core DPS: 81.0 * 0.50     = 40.5  (<< Sentinel-9 core burst DPS 141.7,
//                                        and << Sentinel-9 sustained core 102.4!)
// ---------------------------------------------------------------------------
export const SHIP_FRONT_GUN = Object.freeze({
  id: 'ship_front_gun',
  slot: 'ship',
  name: 'Nose Cannons',
  shortName: 'NOSE-2',
  damage: 12,
  fireRate: 4.5,       // RPS (twin alternating bolts)
  magSize: 999,        // Capacitor-backed (cooldown scaled by P_gun)
  reloadSec: 0,
  range: 220,
  projectileSpeed: 210,
  spreadDeg: 1.4,
  bloomPerShot: 0.18,
  maxBloom: 3.0,
  recoilPitchDeg: 0.15,
  recoilYawMax: 0.10,
  recoilPattern: Object.freeze([0, 0.05, -0.05, 0.08]),
  kickbackDist: 0.04,
  zeroGKick: 0.0,
  coreMult: 0.50,      // Deliberately weak vs Enemy Core!
  shieldMult: 0.90,
  pellets: 1,
  color: '#38bdf8',
  isAuto: true,
  heatPerShot: 7.5,
  coolRatePerSec: 30,
  description: 'Twin interceptor nose guns for dogfighting Syndicate Darts. Weak against capital cores (0.5x).',
});

export const WEAPONS = Object.freeze([
  Object.freeze({
    id: 'sentinel_9',
    slot: 'sidearm',
    name: 'Pistol',
    shortName: 'PST',
    damage: 22,
    fireRate: 4.6,
    magSize: 15,
    reloadSec: 1.25,
    range: 75,
    projectileSpeed: 0, // Hitscan
    spreadDeg: 1.1,
    bloomPerShot: 0.45,
    maxBloom: 4.0,
    recoilPitchDeg: 1.2,
    recoilYawMax: 0.35,
    recoilPattern: Object.freeze([0, 0.12, -0.1, 0.16, -0.12]),
    kickbackDist: 0.06,
    zeroGKick: 0.55,
    coreMult: 1.4,
    shieldMult: 1.0,
    pellets: 1,
    color: '#22d3ee',
    isAuto: false,
    description: 'Crisp Vanguard sidearm. Lightest personal gun—still far deadlier vs cores than ship cannons.',
  }),
  Object.freeze({
    id: 'arc_v_carbine',
    slot: 'primary',
    name: 'Assault Rifle',
    shortName: 'AR',
    damage: 19,
    fireRate: 8.5,
    magSize: 30,
    reloadSec: 1.75,
    range: 380,
    projectileSpeed: 165,
    spreadDeg: 1.3,
    bloomPerShot: 0.35,
    maxBloom: 5.0,
    recoilPitchDeg: 0.85,
    recoilYawMax: 0.42,
    recoilPattern: Object.freeze([0, 0.08, 0.14, -0.12, -0.18, 0.15]),
    kickbackDist: 0.05,
    zeroGKick: 0.48,
    coreMult: 1.4,
    shieldMult: 1.05,
    pellets: 1,
    color: '#38bdf8',
    isAuto: true,
    description: 'Standard-issue rapid assault rifle tuned for both hangar skirmishes and zero-G boarding.',
  }),
  Object.freeze({
    id: 'breach_8_shotgun',
    slot: 'primary',
    name: 'Shotgun',
    shortName: 'SHG',
    damage: 14,
    fireRate: 1.65,
    magSize: 8,
    reloadSec: 2.1,
    range: 28,
    projectileSpeed: 0, // Hitscan pellets
    spreadDeg: 5.8,
    bloomPerShot: 1.4,
    maxBloom: 8.5,
    recoilPitchDeg: 3.4,
    recoilYawMax: 1.1,
    recoilPattern: Object.freeze([0, 0.4, -0.35, 0.45]),
    kickbackDist: 0.14,
    zeroGKick: 2.8,
    coreMult: 1.4,
    shieldMult: 1.0,
    pellets: 8,
    color: '#f59e0b',
    isAuto: false,
    description: 'Heavy 8-pellet combat shotgun. Devastating up close with a big zero-G recoil kick.',
  }),
  Object.freeze({
    id: 'helix_smg',
    slot: 'primary',
    name: 'SMG',
    shortName: 'SMG',
    damage: 13,
    fireRate: 13.5,
    magSize: 42,
    reloadSec: 1.65,
    range: 60,
    projectileSpeed: 145,
    spreadDeg: 2.1,
    bloomPerShot: 0.32,
    maxBloom: 6.0,
    recoilPitchDeg: 0.62,
    recoilYawMax: 0.55,
    recoilPattern: Object.freeze([0, 0.15, 0.25, -0.2, -0.3, 0.22, -0.18]),
    kickbackDist: 0.04,
    zeroGKick: 0.34,
    coreMult: 1.4,
    shieldMult: 0.95,
    pellets: 1,
    color: '#2dd4bf',
    isAuto: true,
    description: 'Blistering zero-G shredder built for fast grapple-swing drive-bys.',
  }),
  Object.freeze({
    id: 'nova_dmr',
    slot: 'primary',
    name: 'Sniper Rifle',
    shortName: 'SNP',
    damage: 46,
    fireRate: 3.1,
    magSize: 12,
    reloadSec: 1.9,
    range: 600,
    projectileSpeed: 260,
    spreadDeg: 0.35,
    bloomPerShot: 0.55,
    maxBloom: 3.5,
    recoilPitchDeg: 1.85,
    recoilYawMax: 0.30,
    recoilPattern: Object.freeze([0, 0.08, -0.06, 0.09]),
    kickbackDist: 0.08,
    zeroGKick: 1.1,
    coreMult: 1.4,
    shieldMult: 1.15,
    pellets: 1,
    color: '#60a5fa',
    isAuto: false,
    description: 'High-velocity sniper rifle ideal for picking off turrets and Syndicate shield generators.',
  }),
  Object.freeze({
    id: 'lancer_railgun',
    slot: 'heavy',
    name: 'Railgun',
    shortName: 'RLG',
    damage: 135,
    fireRate: 0.95,
    magSize: 4,
    reloadSec: 2.6,
    range: 620,
    projectileSpeed: 0, // Instant magnetic slug
    spreadDeg: 0.15,
    bloomPerShot: 1.8,
    maxBloom: 3.5,
    recoilPitchDeg: 4.1,
    recoilYawMax: 0.45,
    recoilPattern: Object.freeze([0, 0.15, -0.15, 0.1]),
    kickbackDist: 0.16,
    zeroGKick: 4.2,
    coreMult: 1.4,
    shieldMult: 1.45,
    pellets: 1,
    color: '#a855f7',
    isAuto: false,
    description: 'Armor-piercing rail slug that tears through shields and knocks you backward in zero-G.',
  }),
  Object.freeze({
    id: 'vortex_lmg',
    slot: 'heavy',
    name: 'Minigun',
    shortName: 'MNG',
    damage: 17,
    fireRate: 10.5,
    magSize: 60,
    reloadSec: 3.1,
    range: 110,
    projectileSpeed: 155,
    spreadDeg: 2.4,
    bloomPerShot: 0.28,
    maxBloom: 6.5,
    recoilPitchDeg: 0.72,
    recoilYawMax: 0.62,
    recoilPattern: Object.freeze([0, 0.18, 0.22, -0.25, -0.22, 0.19, -0.14]),
    kickbackDist: 0.05,
    zeroGKick: 0.52,
    coreMult: 1.4,
    shieldMult: 1.05,
    pellets: 1,
    color: '#fb923c',
    isAuto: true,
    description: 'Spinning 6-barrel minigun with a 60-round plasma drum for chewing through squads and cores.',
  }),
  Object.freeze({
    id: 'flare_burst',
    slot: 'sidearm',
    name: 'Heavy Revolver',
    shortName: 'REV',
    damage: 16,
    fireRate: 6.8,
    magSize: 21,
    reloadSec: 1.35,
    range: 68,
    projectileSpeed: 0, // Hitscan
    spreadDeg: 1.35,
    bloomPerShot: 0.4,
    maxBloom: 4.5,
    recoilPitchDeg: 1.05,
    recoilYawMax: 0.40,
    recoilPattern: Object.freeze([0, 0.14, -0.12, 0.18]),
    kickbackDist: 0.06,
    zeroGKick: 0.60,
    coreMult: 1.4,
    shieldMult: 1.0,
    pellets: 1,
    burstCount: 3,
    color: '#facc15',
    isAuto: false,
    description: 'Hard-hitting 3-round burst revolver with forgiving reload and snappy handling.',
  }),
  Object.freeze({
    id: 'ion_cutter',
    slot: 'heavy',
    name: 'Plasma Cutter',
    shortName: 'PLS',
    damage: 28,
    fireRate: 5.2,
    magSize: 16,
    reloadSec: 2.0,
    range: 42,
    projectileSpeed: 120,
    spreadDeg: 1.2,
    bloomPerShot: 0.3,
    maxBloom: 4.2,
    recoilPitchDeg: 0.95,
    recoilYawMax: 0.32,
    recoilPattern: Object.freeze([0, 0.1, -0.1, 0.12]),
    kickbackDist: 0.07,
    zeroGKick: 0.90,
    coreMult: 1.4,
    shieldMult: 1.55,
    pellets: 1,
    color: '#ec4899',
    isAuto: true,
    description: 'Overcharged plasma breaching cutter. Shreds shields (1.55x) inside enemy bays.',
  }),
]);

export const WEAPONS_BY_ID = Object.freeze({
  ...Object.fromEntries(WEAPONS.map((w) => [w.id, w])),
  [SHIP_FRONT_GUN.id]: SHIP_FRONT_GUN,
});

export const DEFAULT_LOADOUT = Object.freeze({
  primary: 'arc_v_carbine',
  secondary: 'breach_8_shotgun',
  sidearm: 'sentinel_9',
  heavy: 'lancer_railgun',
  gadget: 'aegis_dome',
});

// ---------------------------------------------------------------------------
// 6. M-4 "LIMPET" MAGNETIC BREACHING CHARGE
// ---------------------------------------------------------------------------
export const LIMPET = Object.freeze({
  id: 'm4_limpet',
  name: 'M-4 "Limpet"',
  rawDamage: 650,
  coreMult: 1.5,            // 975 damage vs Enemy Core!
  coreDamage: 975,
  shieldMult: 1.4,          // 910 damage vs Shield Generators!
  shieldDamage: 910,
  blastRadius: 12.0,        // meters
  safeWarningRadius: 8.5,   // meters (HUD red warning ring)
  armChirpSec: 0.75,        // fuse beep interval before blast / arming chirp
  fuseDurationSec: 3.0,     // total time from plant to detonation (4 chirps)
  maxCarry: 4,              // regenerated on Armory visit
  defuseHp: 45,             // shoot-to-defuse HP
  throwSpeed: 19.0,
  stickDistance: 0.18,
  selfDamageMult: 0.55,
});

// ---------------------------------------------------------------------------
// 7. 100-POINT SHIP POWER TRIANGLE (10..80 Clamp)
// ---------------------------------------------------------------------------
export const SHIP_POWER = Object.freeze({
  TOTAL_POINTS: 100,
  MIN: 10,
  MAX: 80,
  step: 5,
  presets: Object.freeze([
    Object.freeze({ id: 'balanced',      label: 'Balanced',      pSpd: 34, pShd: 33, pGun: 33 }),
    Object.freeze({ id: 'interceptor',   label: 'Interceptor',   pSpd: 60, pShd: 20, pGun: 20 }),
    Object.freeze({ id: 'shield_runner', label: 'Shield Runner', pSpd: 30, pShd: 60, pGun: 10 }),
    Object.freeze({ id: 'escort',        label: 'Escort',        pSpd: 20, pShd: 20, pGun: 60 }),
  ]),
  baseHullHp: 180,
  baseShieldHp: 140,
  baseSpeed: 38,
  boostMultBase: 1.55,
});

/**
 * Pure helper: clamps (pSpd, pShd, pGun) to [10, 80] and guarantees sum === 100.
 * Returns normalized power distribution + derived Viper-Mk4 flight & gun stats.
 * Guarantees gunMult <= 1.50 at P_gun=80 so SHIP_FRONT_GUN stays strictly weaker than Sentinel-9.
 */
export function computeShipStats(rawSpd = 34, rawShd = 33, rawGun = 33) {
  const { MIN, MAX, TOTAL_POINTS, baseHullHp, baseShieldHp, baseSpeed } = SHIP_POWER;
  let spd = Math.max(MIN, Math.min(MAX, Math.round(Number(rawSpd) || 34)));
  let shd = Math.max(MIN, Math.min(MAX, Math.round(Number(rawShd) || 33)));
  let gun = Math.max(MIN, Math.min(MAX, Math.round(Number(rawGun) || 33)));

  // Normalize iteratively so sum is strictly 100 while respecting [MIN, MAX]
  let guard = 0;
  while (spd + shd + gun !== TOTAL_POINTS && guard++ < 200) {
    const diff = TOTAL_POINTS - (spd + shd + gun);
    const step = diff > 0 ? 1 : -1;
    // Apply step to the slider with most headroom in that direction
    if (step > 0) {
      if (spd <= shd && spd <= gun && spd < MAX) spd++;
      else if (shd <= gun && shd < MAX) shd++;
      else if (gun < MAX) gun++;
      else break;
    } else {
      if (spd >= shd && spd >= gun && spd > MIN) spd--;
      else if (shd >= gun && shd > MIN) shd--;
      else if (gun > MIN) gun--;
      else break;
    }
  }

  const nSpd = (spd - MIN) / (MAX - MIN); // 0..1
  const nShd = (shd - MIN) / (MAX - MIN); // 0..1
  const nGun = (gun - MIN) / (MAX - MIN); // 0..1

  const speedMult = 0.72 + nSpd * 0.78;     // 0.72x .. 1.50x
  const shieldMult = 0.65 + nShd * 1.15;    // 0.65x .. 1.80x
  const gunMult = 0.55 + nGun * 0.95;       // 0.55x .. 1.50x (capped so ship guns < Sentinel-9!)

  const rawDps = SHIP_FRONT_GUN.damage * SHIP_FRONT_GUN.fireRate * gunMult;
  const coreDps = rawDps * SHIP_FRONT_GUN.coreMult;

  return {
    pSpd: spd,
    pShd: shd,
    pGun: gun,
    maxSpeed: Number((baseSpeed * speedMult).toFixed(2)),
    boostSpeed: Number((baseSpeed * speedMult * 1.60).toFixed(2)),
    turnRateRad: Number((1.65 + nSpd * 1.15).toFixed(2)),
    maxHull: baseHullHp,
    maxShield: Math.round(baseShieldHp * shieldMult),
    shieldRegenPerSec: Number((10 + nShd * 24).toFixed(2)),
    shieldRegenDelaySec: Number((3.6 - nShd * 1.8).toFixed(2)),
    gunMult: Number(gunMult.toFixed(3)),
    gunDamage: Number((SHIP_FRONT_GUN.damage * gunMult).toFixed(2)),
    gunFireRate: SHIP_FRONT_GUN.fireRate,
    gunRawDps: Number(rawDps.toFixed(2)),
    gunCoreDps: Number(coreDps.toFixed(2)),
    gunHeatMult: Number((1.35 - nGun * 0.60).toFixed(2)),
    gunCoolMult: Number((0.75 + nGun * 0.75).toFixed(2)),
  };
}

// ---------------------------------------------------------------------------
// 8. PLAYER PHYSICS (Interior Hangar + Zero-G EVA + Slow Jetpack + 55m Grapple)
// ---------------------------------------------------------------------------
export const PLAYER_PHYSICS = Object.freeze({
  maxHp: 120,
  maxShield: 80,
  shieldRegenPerSec: 16,
  shieldRegenDelaySec: 3.2,
  walkSpeed: 6.8,
  sprintSpeed: 10.8,
  crouchSpeed: 3.8,
  jumpSpeed: 7.2,
  interiorGravity: 18.0,
  groundAccel: 42.0,
  airAccel: 14.0,
  groundFriction: 11.0,
  evaDrag: 0.45,

  // Jetpack — intentionally slow recharge to reward smart positioning & grappling!
  jetpackMaxFuel: 100,
  jetpackRefillRate: 9.0,       // /s (slow refill!)
  jetpackRefillDelaySec: 1.15,  // s after last burn before recharge starts
  jetpackBurnVertical: 20.0,    // /s
  jetpackBurnHorizontal: 14.0,  // /s
  jetpackThrustUp: 26.0,        // m/s^2 (beats 18 m/s^2 hangar gravity cleanly)

  // Zero-G EVA flight
  evaMaxSpeed: 18.0,
  evaAccel: 22.0,
  evaBoostMult: 1.65,

  // Left-wrist grapple (works simultaneously with right-hand shooting!)
  grappleMaxRange: 55.0,        // m
  grappleReelSpeed: 28.0,       // m/s
  grapplePullAccel: 52.0,       // m/s^2
  grappleCooldownSec: 0.45,
  grappleReleaseDistance: 3.2,
  grappleAimAssistDeg: 4.5,

  // Interaction
  interactRange: 5.5,           // Board Viper-Mk4 / use Armory
  headshotMult: 1.75,
});

// ---------------------------------------------------------------------------
// 9. MATCH, WAVES, SQUAD BOTS & ENEMIES
// ---------------------------------------------------------------------------
export const MATCH = Object.freeze({
  friendlyCoreHp: 1200,
  hyperdriveBaseRepairPerSec: 0.60, // Demo pacing (~2.7 min pure repair, faster with core kills!)
  hyperdriveFullMatchRatePerSec: 0.28,
  enemyCoreKillRepairBonus: 12.0,   // +12% hyperdrive jump per Enemy Mothership Core destroyed
  respawnDelaySec: 3.0,
  wave1DelaySec: 5.0,               // Wave 1 arrives 5s after Play!
  waveIntervalSec: 42.0,
  demoModeDefault: true,
  demoWavesToWin: 3,
  mothershipBonusScore: 1500,
  killScoreSoldier: 100,
  killScoreDart: 220,
  killScoreGen: 450,
});

export const WAVES = Object.freeze([
  Object.freeze({
    wave: 1,
    name: 'Vanguard Probe',
    delaySec: 5.0,
    enemyDarts: 3,
    boarders: 2,
    spawnMothership: true,
    mothershipShieldMult: 1.0,
    announcement: 'INCOMING: Syndicate Warp Signature Ahead!',
  }),
  Object.freeze({
    wave: 2,
    name: 'Breach Escalation',
    delaySec: 42.0,
    enemyDarts: 5,
    boarders: 4,
    spawnMothership: false,
    mothershipShieldMult: 1.0,
    announcement: 'WAVE 2: Syndicate Boarders Entering Hangar!',
  }),
  Object.freeze({
    wave: 3,
    name: 'Crimson Assault',
    delaySec: 45.0,
    enemyDarts: 6,
    boarders: 5,
    spawnMothership: false,
    mothershipShieldMult: 1.15,
    announcement: 'WAVE 3: Heavy Fighter Wing Inbound!',
  }),
]);

export const SQUAD_BOTS = Object.freeze([
  Object.freeze({
    id: 'knox_1',
    callsign: 'KNOX-1',
    role: 'Heavy Breacher',
    color: PALETTE.bots.KNOX_1,
    padId: 'pad_2',
    weaponId: 'vortex_lmg',
    maxHp: 150,
    defaultOrder: 'DEFEND',
    personality: 'Aggressive close-range defender who hunts hangar boarders and plants Limpets.',
  }),
  Object.freeze({
    id: 'lyra_2',
    callsign: 'LYRA-2',
    role: 'Ace Interceptor',
    color: PALETTE.bots.LYRA_2,
    padId: 'pad_3',
    weaponId: 'arc_v_carbine',
    maxHp: 115,
    defaultOrder: 'DOGFIGHT',
    personality: 'Fast Viper-Mk4 pilot prioritizing Syndicate Darts and escort runs.',
  }),
  Object.freeze({
    id: 'orin_3',
    callsign: 'ORIN-3',
    role: 'Support Engineer',
    color: PALETTE.bots.ORIN_3,
    padId: 'pad_4',
    weaponId: 'nova_dmr',
    maxHp: 125,
    defaultOrder: 'ESCORT',
    personality: 'Patches the Friendly Core, pings threats, and drops Aegis cover domes.',
  }),
]);

export const ENEMY_TYPES = Object.freeze({
  soldier: Object.freeze({
    id: 'syndicate_soldier',
    name: 'Syndicate Raider',
    hp: 95,
    shield: 35,
    moveSpeed: 5.4,
    fireRate: 2.2,
    damage: 9,
    range: 42,
    accuracySpreadDeg: 5.5,
    limpetChance: 0.25,
  }),
  dart: Object.freeze({
    id: 'syndicate_dart',
    name: 'Syndicate Dart',
    hp: 85,
    shield: 30,
    speed: 31,
    turnRateRad: 1.85,
    fireRate: 1.9,
    damage: 8,
    range: 140,
  }),
  turret: Object.freeze({
    id: 'mothership_turret',
    name: 'Point-Defense Turret',
    hp: 160,
    fireRate: 1.4,
    damage: 11,
    range: 135,
  }),
});

// ---------------------------------------------------------------------------
// 10. GADGETS (4 Tactical Deployables)
// ---------------------------------------------------------------------------
export const GADGETS = Object.freeze([
  Object.freeze({
    id: 'aegis_dome',
    name: 'Aegis Dome',
    shortName: 'AEGIS',
    cooldownSec: 20,
    durationSec: 8.5,
    radius: 4.5,
    shieldHp: 350,
    color: '#38bdf8',
    description: 'Deploys a stylized hex energy dome that blocks incoming fire for 8.5s.',
  }),
  Object.freeze({
    id: 'arc_emp',
    name: 'Arc EMP Pulse',
    shortName: 'EMP',
    cooldownSec: 18,
    durationSec: 3.5,
    radius: 11.0,
    shieldDamage: 120,
    stunSec: 2.8,
    color: '#a855f7',
    description: 'Releases an expanding electric ring that strips shields and stuns nearby raiders & turrets.',
  }),
  Object.freeze({
    id: 'recon_ping',
    name: 'Recon Ping',
    shortName: 'PING',
    cooldownSec: 14,
    durationSec: 9.0,
    radius: 120.0,
    damageBonusMult: 1.20,
    color: '#f59e0b',
    description: 'Highlights all Syndicate threats through hulls and grants +20% target damage.',
  }),
  Object.freeze({
    id: 'repair_nanite',
    name: 'Repair Nanite',
    shortName: 'NANITE',
    cooldownSec: 22,
    durationSec: 6.0,
    radius: 5.5,
    healPerSec: 22,
    coreRepairPerSec: 35,
    color: '#34d399',
    description: 'Nanite cloud restores suit/ship shields and patches the Friendly Core.',
  }),
]);

export const GADGETS_BY_ID = Object.freeze(
  Object.fromEntries(GADGETS.map((g) => [g.id, g]))
);

// ---------------------------------------------------------------------------
// 11. KEYBINDS & KESTREL-9 SLATE TABS
// ---------------------------------------------------------------------------
export const KEYS = Object.freeze({
  MOVE_FORWARD: 'KeyW',
  MOVE_BACK: 'KeyS',
  MOVE_LEFT: 'KeyA',
  MOVE_RIGHT: 'KeyD',
  JUMP_JETPACK: 'Space',
  SPRINT_BOOST: 'ShiftLeft',
  CROUCH_DESCEND: 'ControlLeft',
  CROUCH_ALT: 'KeyC',
  RELOAD: 'KeyR',
  INTERACT: 'KeyE',           // Enter/Exit Viper-Mk4, use Armory
  GRAPPLE: 'KeyF',            // Pathfinder left-wrist grapple (NOT RMB/G!)
  LIMPET: 'KeyG',             // Throw/Plant M-4 "Limpet" charge
  PING_EXPLOSIVES: 'KeyP',    // Ping ALL planted Limpets through walls (6.0s!)
  ADS: 'Mouse2',              // Hold Right Mouse Button for Aim Down Sights zoom
  WEAPON_WHEEL: 'KeyB',       // Hold to open GTA-style 9-slice weapon wheel
  WEAPON_WHEEL_ALT: 'AltLeft',// Alternate weapon wheel hold key
  GADGET: 'KeyQ',             // Trigger active Gadget
  SHOULDER_SWAP: 'KeyH',      // Swap 3P shoulder (Left/Right)
  CAMERA_TOGGLE: 'KeyV',      // Toggle 3P <-> 1P (both on-foot & Viper-Mk4!)
  SLATE_TOGGLE: 'Tab',        // Open/Close KESTREL-9 Slate
  SLATE_ALT: 'KeyB',          // Alternate slate toggle (legacy alias)
  PAUSE: 'Escape',
  SLOT_1: 'Digit1',           // Primary weapon
  SLOT_2: 'Digit2',           // Secondary weapon
  SLOT_3: 'Digit3',           // Sidearm
  SLOT_4: 'Digit4',           // Heavy weapon
  POWER_PRESET_1: 'KeyZ',     // Balanced
  POWER_PRESET_2: 'KeyX',     // Interceptor
  POWER_PRESET_3: 'KeyC',     // Shield Runner / Escort cycle
});

export const SLATE_BRAND = 'KESTREL-9';

export const SLATE_TABS = Object.freeze([
  Object.freeze({ id: 'DEMO_LINK',  label: 'DEMO LINK',  icon: '◈' }),
  Object.freeze({ id: 'MOTHERSHIP', label: 'MOTHERSHIP', icon: '⬡' }),
  Object.freeze({ id: 'SQUAD',      label: 'SQUAD',      icon: '▲' }),
  Object.freeze({ id: 'SHIP_LINK',  label: 'SHIP LINK',  icon: '✈' }),
  Object.freeze({ id: 'LOADOUT',    label: 'LOADOUT',    icon: '⊕' }),
  Object.freeze({ id: 'GADGETS',    label: 'GADGETS',    icon: '✦' }),
  Object.freeze({ id: 'SETTINGS',   label: 'SETTINGS',   icon: '⚙' }),
]);
