/**
 * Space Attack 3JS — Main Orchestrator (Pass 2B Integration)
 * Wires together ALL Wave 1–3 + Pass 2A/2B modules into a 100% playable,
 * zero-error, zero-CDN Three.js WebGL2 game:
 *  - Unified CollisionWorld (Friendly MS, Asteroids, Dynamic Enemy MS hullParts & Shield Gens)
 *  - SpeedMotionBlur GPU-composited radial velocity streaks + VFX screen flash hook
 *  - GTA-style 9-slice Radial Weapon Wheel (B / Alt / MMB hold = 0.28x slow-mo; Scroll = 1.1s peek)
 *  - Through-wall `P` Explosive Ping Markers (`M4-01 · 42m`) visible behind walls & hulls
 *  - Exact Pass 2B controls: F Grapple, G Limpet, P Ping, RMB ADS, C/Ctrl Crouch-Slide
 *  - Live KESTREL-9 SQUAD action status + Motion Blur toggle in SETTINGS
 */

import * as THREE from './vendor/three.module.js';
import { WEAPONS, WORLD } from './1.1 Universal Contracts/constants.js';
import { EVENTS, eventBus } from './1.1 Universal Contracts/event-bus.js';
import { createMaterialsLib } from './1.3 3D Models/materials-lib.js';
import { createCharacterModel } from './1.3 3D Models/models-characters.js';
import { createAsteroidField } from './1.3 3D Models/models-environment.js';
import { createFriendlyCarrier } from './1.3 3D Models/models-motherships.js';
import { mergeStaticByMaterial } from './1.3 3D Models/mesh-optimizer.js';
import { createShaderLib } from './1.5 Visuals & Shaders/shaders-stylized.js';
import { createSpaceEnvironment } from './1.5 Visuals & Shaders/space-skybox.js';
import { VfxPool } from './1.5 Visuals & Shaders/vfx-pool.js';
import { SpeedMotionBlur } from './1.5 Visuals & Shaders/motion-blur.js';
import { AudioSynth } from './1.7 Features & Loadouts/audio-synth.js';
import { GadgetSystem } from './1.7 Features & Loadouts/gadgets-extended.js';
import { WorldLifeSystem } from './1.7 Features & Loadouts/world-life.js';
import {
  Pass4PolishSystem,
  computeDamageArcAngle,
  pickChatterLine,
} from './1.7 Features & Loadouts/pass4-polish.js';

import { CollisionWorld } from './1.6 Game Mechanics/collision-system.js';
import { EngineLoop } from './1.6 Game Mechanics/engine-loop.js';
import { CameraSystem } from './1.6 Game Mechanics/camera-system.js';
import { PlayerController } from './1.6 Game Mechanics/player-controller.js';
import { WeaponsSystem } from './1.6 Game Mechanics/weapons-system.js';
import { DetonatorsSystem } from './1.6 Game Mechanics/detonators-system.js';
import { ShipSystem } from './1.6 Game Mechanics/ship-system.js';
import { AiAndWavesSystem } from './1.6 Game Mechanics/ai-and-waves.js';
import { MothershipFlightController } from './1.6 Game Mechanics/mothership-flight.js';
import { UiKestrel } from './1.6 Game Mechanics/ui-kestrel.js';

// ---------------------------------------------------------------------------
// 1. BOOTSTRAP ENGINE, ENVIRONMENT, COLLISION WORLD & MOTION BLUR
// ---------------------------------------------------------------------------
const canvas = document.getElementById('game-canvas');
const engine = new EngineLoop(canvas, {
  initialPreset: 'BALANCED',
  onPointerLockChange: (locked) => {
    ui.setRelockVisible(phase === 'PLAYING' && !ui.slateOpen && !locked);
  },
  onPresetChange: (preset) => {
    spaceEnv.setPreset(preset);
    if (typeof worldLife !== 'undefined' && worldLife) worldLife.setPreset(preset);
    if (typeof polish !== 'undefined' && polish) polish.setPreset(preset);
    if (typeof aiWaves !== 'undefined' && aiWaves?.setPreset) aiWaves.setPreset(preset);
    ui.pushToast(`Graphics set to ${preset.name}`);
  },
});

const scene = engine.scene;
// Mount camera inside scene so 1P camera-space weapon viewmodel renders crisply!
scene.add(engine.camera);
const shaderLib = createShaderLib(engine.preset);
const materials = createMaterialsLib(THREE, shaderLib);
const spaceEnv = createSpaceEnvironment(scene, engine.preset, shaderLib);
const worldLife = new WorldLifeSystem(scene, engine.preset);
engine.attachKeyLight(spaceEnv.keyLight);

const motionBlur = new SpeedMotionBlur({ enabled: true });
window.addEventListener('resize', () => motionBlur.resize(), { passive: true });

const vfxPool = new VfxPool(scene, engine.preset, shaderLib);
vfxPool.setCamera(engine.camera);
vfxPool.setScreenFlashHandler((intensity, color) => motionBlur.triggerFlash(intensity, color));

const audioSynth = new AudioSynth({ volume: 0.7 });
audioSynth.bindEvents(eventBus, EVENTS);

const gadgetSystem = new GadgetSystem(scene, materials, vfxPool, audioSynth, eventBus);

// Unified CollisionWorld (zero-GC spatial physics across all 6 gameplay systems)
const collisionWorld = new CollisionWorld();

// Grand flying Friendly Vanguard Aegis-Class Carrier + moving dynamic colliders!
const friendlyMs = createFriendlyCarrier(materials);
const protectFriendly = (obj) => {
  if (!obj) return;
  obj.userData = obj.userData || {};
  obj.userData.noMerge = true;
};
protectFriendly(friendlyMs.friendlyCoreObj);
protectFriendly(friendlyMs.hyperdriveRingObj);
protectFriendly(friendlyMs.bridgeRadarDish);
protectFriendly(friendlyMs.group.getObjectByName('bridgeRadarDish'));
if (Array.isArray(friendlyMs.thrusterMeshes)) friendlyMs.thrusterMeshes.forEach(protectFriendly);
if (Array.isArray(friendlyMs.beaconMeshes)) friendlyMs.beaconMeshes.forEach(protectFriendly);
if (Array.isArray(friendlyMs.grappleAnchors)) friendlyMs.grappleAnchors.forEach((a) => protectFriendly(a.object));
if (Array.isArray(friendlyMs.pads)) friendlyMs.pads.forEach((p) => protectFriendly(p.object));
mergeStaticByMaterial(friendlyMs.group, {
  namePrefix: 'friendlyCarrierStatic',
  extraSkipNames: /bridgeRadarDish|friendlyCore|hyperdrive|pad_|grapple|eng_|thruster|plume|beacon|armoryStation|holo/i,
});
scene.add(friendlyMs.group);
// Register Friendly Carrier colliders dynamically in local space so flying hangar walls stay 100% solid!
collisionWorld.addFromDescriptors(friendlyMs.solidBoxes, friendlyMs.group, {
  owner: friendlyMs.group,
  tag: 'hangar',
});
collisionWorld.addFromDescriptors(friendlyMs.solidSpheres, friendlyMs.group, {
  owner: friendlyMs.group,
  tag: 'hangar',
});

const mothershipFlight = new MothershipFlightController(friendlyMs);
const polish = new Pass4PolishSystem(scene, friendlyMs.group, engine.preset);

const asteroidField = createAsteroidField(materials, engine.preset);
scene.add(asteroidField.group);
collisionWorld.addFromDescriptors(asteroidField.solidSpheres, null, {
  owner: asteroidField.group,
  tag: 'asteroid',
});

// Camera, Player, Weapons, Detonators, Ships, Squad & Waves
const cameraSys = new CameraSystem(engine.camera);
cameraSys.setAudioSynth(audioSynth);
const playerModel = createCharacterModel('player', materials);
const player = new PlayerController(playerModel, {
  scene,
  eventBus,
  audioSynth,
  vfxPool,
});
player.setHangarCheck(
  (pos) => mothershipFlight.isPointInFriendlyHangar(pos, 0.15),
  (pos) => mothershipFlight.worldToLocal(pos)
);

const weaponsSys = new WeaponsSystem({
  materials,
  vfxPool,
  audioSynth,
  eventBus,
  gadgetSystem,
});
weaponsSys.attachToRig(player.rig);
weaponsSys.syncCamera(cameraSys);

const detonatorsSys = new DetonatorsSystem({
  scene,
  materials,
  vfxPool,
  audioSynth,
  eventBus,
  cameraSys,
});

const shipSys = new ShipSystem({
  scene,
  materials,
  vfxPool,
  audioSynth,
  eventBus,
  gadgetSystem,
});
// Register persistent wingtip contrail ribbons on ALL 4 Viper-Mk4 ships (Pads 1–4)
for (const ship of shipSys.ships) {
  polish.registerShipTrail(ship.root, null, null, ship.accentColor);
}

const aiWaves = new AiAndWavesSystem({
  scene,
  materials,
  vfxPool,
  audioSynth,
  eventBus,
  friendlyMs,
  cameraSys,
  preset: engine.preset,
  onEnemyMsReplaced: (prevGroup) => {
    if (prevGroup) collisionWorld.removeByOwner(prevGroup);
    enemyMsCollidersMounted = false;
  },
  onFighterSpawned: (obj) => polish.registerShipTrail(obj, null, null, '#f472b6'),
  onFighterDestroyed: (obj) => polish.unregisterShipTrail(obj),
  onPlayerDamaged: (origin) => triggerDamageArc(origin),
});

// Wire CollisionWorld to ALL 6 systems + GadgetSystem to AI squad!
player.setCollisionWorld(collisionWorld);
cameraSys.setCollisionWorld(collisionWorld);
weaponsSys.setCollisionWorld(collisionWorld);
detonatorsSys.setCollisionWorld(collisionWorld);
shipSys.setCollisionWorld(collisionWorld);
aiWaves.setCollisionWorld(collisionWorld);
aiWaves.setGadgetSystem(gadgetSystem);

// Track dynamic Enemy Mothership colliders so they mount on warp-in & remove cleanly on destroy
let enemyMsCollidersMounted = false;

function syncEnemyMothershipColliders() {
  const shouldBeMounted = Boolean(aiWaves.mothership.active && !aiWaves.mothership.dying);
  if (shouldBeMounted && !enemyMsCollidersMounted) {
    aiWaves.enemyMsGroup.updateMatrixWorld(true);
    collisionWorld.addFromDescriptors(aiWaves.enemyMsData.hullParts, aiWaves.enemyMsGroup, {
      owner: aiWaves.enemyMsGroup,
      tag: 'enemy_hull',
    });
    const aliveGenIds = new Set(aiWaves.shieldGens.filter((g) => g.alive).map((g) => g.id));
    const activeSpheres = aiWaves.enemyMsData.solidSpheres.filter((s) => {
      if (s.tag === 'shield_gen') return aliveGenIds.has(s.id);
      return true;
    });
    collisionWorld.addFromDescriptors(activeSpheres, aiWaves.enemyMsGroup, {
      owner: aiWaves.enemyMsGroup,
    });
    enemyMsCollidersMounted = true;
  } else if (!shouldBeMounted && enemyMsCollidersMounted) {
    collisionWorld.removeByOwner(aiWaves.enemyMsGroup);
    enemyMsCollidersMounted = false;
  }
}

// Active state
let phase = 'TITLE'; // 'TITLE' | 'PLAYING' | 'PAUSED' | 'VICTORY' | 'DEFEAT'
let activeGadgetId = 'aegis_dome';
let motionBlurEnabled = true;
let simTimeScale = 1.0;
let wheelTrigger = null; // 'KeyB' | 'AltLeft' | 'AltRight' | 'MMB' | null
let lastShipYaw = Math.PI;
let titleOrbitAngle = 0;

function getWeaponAmmoList() {
  return WEAPONS.map((w) => weaponsSys.ammo.get(w.id) ?? w.magSize);
}

// ---------------------------------------------------------------------------
// 2. UI & KESTREL-9 CALLBACKS
// ---------------------------------------------------------------------------
const ui = new UiKestrel({
  onUiClick: () => audioSynth.playUiClick(),
  onToggleSlate: (open) => toggleSlate(open),
  onDetonateLimpet: (id) => {
    if (detonatorsSys.triggerDetonate(id)) {
      audioSynth.playUiConfirm();
      ui.pushToast(`${id} ARMED — DETONATING!`);
    }
  },
  onDetonateAll: () => {
    const n = detonatorsSys.detonateAll();
    if (n > 0) {
      audioSynth.playUiConfirm();
      ui.pushToast(`DETONATE ALL — ${n} charges armed!`);
    }
  },
  onDisarmLimpet: (id) => {
    if (detonatorsSys.disarm(id, 'player')) {
      ui.pushToast(`${id} disarmed & recovered.`);
    }
  },
  onSquadOrder: (botId, order) => {
    aiWaves.setSquadOrder(botId, order);
    ui.pushToast(`Order sent: ${order}`);
  },
  onShipPreset: (presetId) => {
    shipSys.applyPreset(presetId);
    audioSynth.playUiClick();
  },
  onShipNudge: (stat, delta) => {
    shipSys.nudgePower(stat, delta);
    audioSynth.playUiClick();
  },
  onShipSetPower: (s, sh, g) => shipSys.setPower(s, sh, g),
  onSelectWeapon: (weaponId) => {
    weaponsSys.selectById(weaponId);
    ui.pushToast(`Equipped ${weaponsSys.activeWeapon.name}`);
  },
  onSelectGadget: (gadgetId) => {
    activeGadgetId = gadgetId;
    audioSynth.playUiClick();
    ui.pushToast(`Gadget set to ${gadgetId.toUpperCase()}`);
  },
  onSetPreset: (presetName) => {
    engine.setPreset(presetName);
    syncTitlePresetButtons(presetName);
  },
  onToggleMotionBlur: () => {
    motionBlurEnabled = !motionBlurEnabled;
    motionBlur.setEnabled(motionBlurEnabled);
    audioSynth.playUiClick();
    ui.pushToast(`Speed Motion Blur: ${motionBlurEnabled ? 'ON' : 'OFF'}`);
  },
  onToggleMute: () => {
    const m = audioSynth.toggleMute();
    ui.pushToast(m ? 'Audio muted.' : 'Audio enabled.');
  },
});

eventBus.on(EVENTS.HIT_MARKER, (p) => {
  ui.triggerHitmarker(Boolean(p?.isKill), Boolean(p?.isCrit), Boolean(p?.isShield));
});
eventBus.on(EVENTS.ENEMY_SHIELD_GEN_DESTROYED, (p) => {
  if (!p?.genId) return;
  const col = collisionWorld.dynamicSpheres.find((c) => c.id === p.genId);
  if (col) collisionWorld.removeCollider(col);
});
eventBus.on(EVENTS.ENEMY_CORE_DESTROYED, () => {
  ui.flashHyperspace(0.95);
  motionBlur.triggerFlash(0.75, '#22d3ee');
});
const _dmgCamFwd = new THREE.Vector3();
const _dmgCamRight = new THREE.Vector3();
const _dmgCamUp = new THREE.Vector3(0, 1, 0);
const damageVigEl = document.getElementById('damage-vignette');
let damageArcTimer = 0;

function triggerDamageArc(attackerPos) {
  if (!damageVigEl || !attackerPos) return;
  engine.camera.getWorldDirection(_dmgCamFwd);
  _dmgCamRight.crossVectors(_dmgCamFwd, _dmgCamUp);
  if (_dmgCamRight.lengthSq() < 1e-6) _dmgCamRight.set(1, 0, 0);
  else _dmgCamRight.normalize();
  const angle = computeDamageArcAngle(_dmgCamFwd, _dmgCamRight, attackerPos, engine.camera.position);
  // Screen-space edge focus (0=top, +PI/2=right, -PI/2=left, +-PI=bottom)
  const gx = Math.round(50 + Math.sin(angle) * 44);
  const gy = Math.round(50 - Math.cos(angle) * 44);
  damageVigEl.style.background = `radial-gradient(circle at ${gx}% ${gy}%, rgba(239,68,68,0.0) 24%, rgba(239,68,68,0.52) 72%, rgba(185,28,28,0.72) 100%)`;
  damageArcTimer = 0.65;
}

const _chatterFlags = { lowCore: false, hyper80: false, hyper100: false };
let _lastChatterMs = 0;
function emitChatter(eventKey, minGapMs = 4500) {
  const now = performance.now();
  if (now - _lastChatterMs < minGapMs) return;
  const line = pickChatterLine(eventKey);
  if (line) {
    _lastChatterMs = now;
    ui.pushToast(`${line.callsign}: ${line.text}`);
  }
}

eventBus.on(EVENTS.WAVE_SPAWNED, (p) => {
  syncEnemyMothershipColliders();
  if (p?.wave === 1) {
    ui.flashHyperspace(0.75);
    motionBlur.triggerFlash(0.55, '#ec4899');
  }
  emitChatter('wave_arrival', 2000);
});
eventBus.on(EVENTS.ENEMY_MOTHERSHIP_SHIELD_DOWN, () => {
  emitChatter('shield_break', 1500);
});
eventBus.on(EVENTS.FRIENDLY_CORE_DAMAGED, (p) => {
  if (!_chatterFlags.lowCore && p?.maxHp > 0 && p.hp / p.maxHp <= 0.35) {
    _chatterFlags.lowCore = true;
    emitChatter('low_core', 500);
  }
});
eventBus.on(EVENTS.LIMPET_DETONATED, () => {
  emitChatter('limpet_detonate', 3500);
});
eventBus.on(EVENTS.HYPERDRIVE_PROGRESS, (p) => {
  const pct = Number(p?.pct || 0);
  if (!_chatterFlags.hyper80 && pct >= 80 && pct < 100) {
    _chatterFlags.hyper80 = true;
    emitChatter('hyperdrive_80', 500);
  } else if (!_chatterFlags.hyper100 && pct >= 100) {
    _chatterFlags.hyper100 = true;
    emitChatter('hyperdrive_100', 200);
  }
});
eventBus.on(EVENTS.SQUAD_CALLOUT, (p) => {
  if (p?.callsign && p?.text) ui.pushToast(`${p.callsign}: ${p.text}`);
});
eventBus.on(EVENTS.ENEMY_KILLED, (p) => {
  if (!p) return;
  const killer = p.killer || 'YOU';
  const victim = p.victim || (p.enemyType ? String(p.enemyType).toUpperCase() : 'HOSTILE');
  const col = p.killerColor || '#22d3ee';
  ui.pushKillFeed(killer, victim, col);
});
eventBus.on(EVENTS.WEAPON_SWITCHED, () => {
  weaponsSys.syncCamera(cameraSys);
});

// ---------------------------------------------------------------------------
// 3. MATCH LIFECYCLE
// ---------------------------------------------------------------------------
function resetMatch() {
  if (enemyMsCollidersMounted) {
    collisionWorld.removeByOwner(aiWaves.enemyMsGroup);
    enemyMsCollidersMounted = false;
  }
  player.reset();
  weaponsSys.resetAmmo();
  weaponsSys.selectByIndex(1); // Arc-V Carbine
  weaponsSys.syncCamera(cameraSys);
  detonatorsSys.reset();
  shipSys.reset();
  gadgetSystem.reset();
  mothershipFlight.reset();
  worldLife.reset();
  polish.reset();
  _chatterFlags.lowCore = false;
  _chatterFlags.hyper80 = false;
  _chatterFlags.hyper100 = false;
  damageArcTimer = 0;
  if (damageVigEl) damageVigEl.style.background = '';
  aiWaves.reset();
  cameraSys.reset(WORLD.playerSpawnYaw, 0);
  vfxPool.clear();
  clearMovementInput();
  simTimeScale = 1.0;
  lastShipYaw = Math.PI;
  wheelTrigger = null;
  grappleKeyHeld = false;
  grappleConsumed = false;
  ui.closeWeaponWheel(false);
  ui.updatePingMarkers([]);
  ui.setSlateOpen(false);
}

function startPlay() {
  audioSynth.unlock();
  audioSynth.playUiConfirm();
  resetMatch();
  phase = 'PLAYING';
  engine.setPaused(false);
  ui.setPhase('PLAYING');
  ui.pushToast('[Hold F] Grapple · [RMB] Scope/ADS · [G] Limpet · [P] Ping · [B/Alt] Wheel');
  engine.requestPointerLock();
}

function setPaused(paused) {
  if (phase !== 'PLAYING' && phase !== 'PAUSED') return;
  phase = paused ? 'PAUSED' : 'PLAYING';
  engine.setPaused(paused);
  if (paused) {
    clearMovementInput();
    wheelTrigger = null;
    ui.closeWeaponWheel(false);
    cameraSys.setAds(false);
    simTimeScale = 1.0;
    engine.exitPointerLock();
  } else if (!ui.slateOpen) {
    engine.requestPointerLock();
  }
  ui.setPhase(phase);
}

function toggleSlate(forceState = null) {
  if (phase !== 'PLAYING' && phase !== 'PAUSED') return;
  const next = forceState !== null ? Boolean(forceState) : !ui.slateOpen;
  if (phase === 'PAUSED' && next) {
    phase = 'PLAYING';
    engine.setPaused(false);
    ui.setPhase('PLAYING');
  }
  ui.setSlateOpen(next);
  audioSynth.playUiClick();
  if (next) {
    engine.exitPointerLock();
    ui.setRelockVisible(false);
    input.firing = false;
    input.ads = false;
    wheelTrigger = null;
    cameraSys.setAds(false);
  } else {
    engine.requestPointerLock();
  }
}

function beginWeaponWheelHold(triggerId) {
  if (phase !== 'PLAYING' || ui.slateOpen || shipSys.piloted) return;
  if (wheelTrigger !== null) return;
  wheelTrigger = triggerId;
  input.firing = false;
  input.ads = false;
  grappleKeyHeld = false;
  grappleConsumed = false;
  player.releaseGrapple('key_release');
  cameraSys.setAds(false);
  cameraSys.setShipMode(false);
  ui.openWeaponWheel(weaponsSys.activeIndex, 'hold', getWeaponAmmoList());
  audioSynth.playUiClick();
}

function endWeaponWheelHold(triggerId, commit = true) {
  if (wheelTrigger !== triggerId) return;
  wheelTrigger = null;
  const res = ui.closeWeaponWheel(commit);
  if (res.committed && res.index !== weaponsSys.activeIndex) {
    weaponsSys.selectByIndex(res.index);
    ui.pushToast(`Equipped ${weaponsSys.activeWeapon.name}`);
  }
}

// ---------------------------------------------------------------------------
// 4. INPUT HANDLING (Pass 2B Keybinds!)
// ---------------------------------------------------------------------------
const input = {
  forward: false,
  back: false,
  left: false,
  right: false,
  jump: false,
  jumpPressed: false,
  crouch: false,
  sprint: false,
  firing: false,
  ads: false,
  mouseDx: 0,
  mouseDy: 0,
};

let grappleKeyHeld = false;
let grappleConsumed = false;
const _vDmgProj = new THREE.Vector3();
const _vAnchorTmp = new THREE.Vector3();
const _vCarryYawRef = { yaw: 0 };

function clearMovementInput() {
  input.forward = input.back = input.left = input.right = false;
  input.jump = input.crouch = input.sprint = input.firing = input.ads = false;
  input.jumpPressed = false;
  input.mouseDx = 0;
  input.mouseDy = 0;
  if (grappleKeyHeld) {
    grappleKeyHeld = false;
    player.releaseGrapple('key_release');
  }
  grappleConsumed = false;
  cameraSys.setAds(false);
}

function getAllGrappleTargets() {
  return [
    friendlyMs.group,
    asteroidField.group,
    ...(aiWaves.mothership.active ? [aiWaves.enemyMsGroup] : []),
  ];
}

function getAllPointAnchors() {
  const carrierAnchors = WORLD.interiorGrapplePoints.map((a) => {
    _vAnchorTmp.set(a.pos[0], a.pos[1], a.pos[2]);
    mothershipFlight.localToWorld(_vAnchorTmp, _vAnchorTmp);
    return { ...a, pos: [_vAnchorTmp.x, _vAnchorTmp.y, _vAnchorTmp.z] };
  });
  const enemyAnchors = aiWaves.mothership.active ? aiWaves.enemyMsData.grappleAnchors.map((a) => {
    _vAnchorTmp.set(a.pos[0], a.pos[1], a.pos[2]).applyMatrix4(aiWaves.enemyMsGroup.matrixWorld);
    return { ...a, pos: [_vAnchorTmp.x, _vAnchorTmp.y, _vAnchorTmp.z] };
  }) : [];
  return [
    ...asteroidField.grappleAnchors,
    ...carrierAnchors,
    ...enemyAnchors,
  ];
}

const PREVENT_DEFAULT_CODES = new Set([
  'Tab', 'Space', 'AltLeft', 'AltRight',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);

window.addEventListener('keydown', (e) => {
  if (PREVENT_DEFAULT_CODES.has(e.code)) {
    e.preventDefault();
  }

  if (e.code === 'Tab') {
    if (!e.repeat && (phase === 'PLAYING' || phase === 'PAUSED')) toggleSlate();
    return;
  }
  if (e.code === 'Escape') {
    if (e.repeat) return;
    if (wheelTrigger !== null) { endWeaponWheelHold(wheelTrigger, false); return; }
    if (ui.slateOpen) { toggleSlate(false); return; }
    if (phase === 'PLAYING') setPaused(true);
    else if (phase === 'PAUSED') setPaused(false);
    return;
  }
  if (phase !== 'PLAYING' || ui.slateOpen) return;

  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp': input.forward = true; break;
    case 'KeyS':
    case 'ArrowDown': input.back = true; break;
    case 'KeyA':
    case 'ArrowLeft': input.left = true; break;
    case 'KeyD':
    case 'ArrowRight': input.right = true; break;
    case 'ShiftLeft':
    case 'ShiftRight': input.sprint = true; break;
    case 'KeyC':
    case 'ControlLeft':
    case 'ControlRight': input.crouch = true; break;
    case 'Space':
      if (!input.jump) input.jumpPressed = true;
      input.jump = true;
      break;
    case 'KeyR':
      if (!e.repeat && !shipSys.piloted) weaponsSys.startReload();
      break;
    case 'KeyH':
      if (!e.repeat) {
        cameraSys.swapShoulder();
        ui.pushToast(`Shoulder: ${cameraSys.shoulder.toUpperCase()}`);
      }
      break;
    case 'KeyV':
      if (!e.repeat) {
        cameraSys.toggleMode();
        ui.pushToast(`Camera: ${cameraSys.mode === 'fps' ? (shipSys.piloted ? '1P COCKPIT' : '1P EYE') : '3P VIEW'}`);
      }
      break;
    case 'KeyZ':
      if (!e.repeat) {
        const assist = player.toggleEvaAssist();
        ui.pushToast(`EVA Damping: ${assist ? 'ASSIST' : 'DRIFT'}`);
      }
      break;
    case 'KeyB':
    case 'AltLeft':
    case 'AltRight':
      if (!e.repeat) beginWeaponWheelHold(e.code);
      break;
    case 'KeyF':
      // HOLD Left-Wrist Pathfinder Grapple (latches while held, releasing F immediately detaches & slings!)
      if (!e.repeat && !shipSys.piloted) {
        grappleKeyHeld = true;
        grappleConsumed = false;
        const latched = player.tryGrapple(engine.camera, getAllGrappleTargets(), getAllPointAnchors());
        if (latched) grappleConsumed = true;
      }
      break;
    case 'KeyG':
      // Throw / Magnet-Plant M-4 "Limpet" charge!
      if (!e.repeat && !shipSys.piloted) {
        const origin = player.getEyePosition(new THREE.Vector3());
        const dir = cameraSys.getEffectiveForward(new THREE.Vector3());
        const thrown = detonatorsSys.throwLimpet(origin, dir, 'player');
        if (thrown) ui.pushToast(`${thrown.id} deployed! [P] Ping · [TAB] DEMO LINK`);
      }
      break;
    case 'KeyP':
      // Ping ALL planted Limpet charges through walls for 6.0s!
      if (!e.repeat) {
        const count = detonatorsSys.pingAllExplosives(6.0);
        audioSynth.playUiClick();
        if (count > 0) {
          ui.pushToast(`Pinged ${count} Limpet charge${count === 1 ? '' : 's'} (6s)`);
        } else {
          ui.pushToast('No Limpet charges planted.');
        }
      }
      break;
    case 'KeyQ': {
      if (e.repeat) break;
      const origin = shipSys.piloted
        ? shipSys.playerShip.root.position
        : player.getEyePosition(new THREE.Vector3());
      const fwd = cameraSys.getEffectiveForward(new THREE.Vector3());
      const res = gadgetSystem.trigger(activeGadgetId, origin, fwd, {
        enemies: [...aiWaves.soldiers, ...aiWaves.darts],
        turrets: aiWaves.turrets,
        shieldGens: aiWaves.shieldGens,
        enemyCore: { id: 'enemy_core', pos: aiWaves.getCoreWorldPosition(), hp: aiWaves.mothership.coreHp },
      });
      if (res.ok) ui.pushToast(`${activeGadgetId.toUpperCase()} activated!`);
      break;
    }
    case 'KeyE':
      if (e.repeat) break;
      if (shipSys.piloted) {
        const exitPos = shipSys.exitPlayerShip();
        player.setInShip(false, exitPos);
        ui.pushToast('Exited Viper-Mk4.');
      } else if (player.nearShip) {
        if (wheelTrigger !== null) endWeaponWheelHold(wheelTrigger, false);
        input.ads = false;
        cameraSys.setAds(false);
        player.setInShip(true);
        shipSys.boardPlayerShip();
        lastShipYaw = shipSys.playerShip.yaw;
        ui.pushToast('Piloting Viper-Mk4! [V] Cockpit · [E] Exit · [Tab] Power Triangle');
      }
      break;
    default:
      if (!e.repeat && e.code.startsWith('Digit')) {
        const n = Number(e.code.replace('Digit', ''));
        if (n >= 1 && n <= 9 && !shipSys.piloted) {
          weaponsSys.selectByIndex(n - 1);
          ui.peekWeaponWheel(weaponsSys.activeIndex, 0.9, getWeaponAmmoList());
        }
      }
      break;
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyB' || e.code === 'AltLeft' || e.code === 'AltRight') {
    endWeaponWheelHold(e.code, true);
  }
  if (e.code === 'KeyF') {
    grappleKeyHeld = false;
    grappleConsumed = false;
    if (player.grappleActive) {
      player.releaseGrapple('key_release');
    }
  }
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp': input.forward = false; break;
    case 'KeyS':
    case 'ArrowDown': input.back = false; break;
    case 'KeyA':
    case 'ArrowLeft': input.left = false; break;
    case 'KeyD':
    case 'ArrowRight': input.right = false; break;
    case 'ShiftLeft':
    case 'ShiftRight': input.sprint = false; break;
    case 'KeyC':
    case 'ControlLeft':
    case 'ControlRight': input.crouch = false; break;
    case 'Space': input.jump = false; break;
    default: break;
  }
});

window.addEventListener('blur', () => {
  clearMovementInput();
  if (wheelTrigger !== null) endWeaponWheelHold(wheelTrigger, false);
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('mousedown', (e) => {
  if (e.button === 1) e.preventDefault(); // Disable browser middle-click auto-scroll!
  if (phase !== 'PLAYING' || ui.slateOpen) return;
  audioSynth.unlock();
  if (!engine.pointerLocked) {
    engine.requestPointerLock();
    return;
  }
  if (e.button === 0 && !ui.isWheelHeld()) {
    input.firing = true;
  } else if (e.button === 1 && !shipSys.piloted) {
    beginWeaponWheelHold('MMB');
  } else if (e.button === 2 && !shipSys.piloted && !ui.isWheelHeld()) {
    input.ads = true;
    cameraSys.setAds(true);
  }
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) input.firing = false;
  if (e.button === 1) endWeaponWheelHold('MMB', true);
  if (e.button === 2) {
    input.ads = false;
    cameraSys.setAds(false);
  }
});

window.addEventListener('mousemove', (e) => {
  if (phase !== 'PLAYING' || ui.slateOpen || !engine.pointerLocked) return;
  const dx = e.movementX || 0;
  const dy = e.movementY || 0;

  if (ui.isWheelHeld()) {
    // Feed mouse directly into GTA-style 9-slice Weapon Wheel selector!
    ui.moveWeaponWheelCursor(dx, dy, getWeaponAmmoList());
    return;
  }

  input.mouseDx += dx;
  input.mouseDy += dy;
  if (!shipSys.piloted) {
    cameraSys.applyLookDelta(dx, dy);
  }
});

window.addEventListener('wheel', (e) => {
  if (phase !== 'PLAYING' || ui.slateOpen || shipSys.piloted) return;
  if (ui.isWheelHeld()) {
    const next = ui.wheelHoveredIndex + (e.deltaY > 0 ? 1 : -1);
    ui.wheelHoveredIndex = ((next % WEAPONS.length) + WEAPONS.length) % WEAPONS.length;
    ui.cb.onUiClick?.();
    return;
  }
  weaponsSys.cycle(e.deltaY > 0 ? 1 : -1);
  ui.peekWeaponWheel(weaponsSys.activeIndex, 1.1, getWeaponAmmoList());
}, { passive: true });

// ---------------------------------------------------------------------------
// 5. BUTTON BINDINGS (Title / Pause / End / Relock)
// ---------------------------------------------------------------------------
function syncTitlePresetButtons(name) {
  document.querySelectorAll('.preset-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.preset === name);
  });
}

document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    engine.setPreset(btn.dataset.preset);
    syncTitlePresetButtons(btn.dataset.preset);
  });
});

document.getElementById('btn-play')?.addEventListener('click', startPlay);
document.getElementById('btn-resume')?.addEventListener('click', () => setPaused(false));
document.getElementById('btn-pause-slate')?.addEventListener('click', () => toggleSlate(true));
document.getElementById('btn-pause-restart')?.addEventListener('click', startPlay);
document.getElementById('btn-victory-replay')?.addEventListener('click', startPlay);
document.getElementById('btn-defeat-replay')?.addEventListener('click', startPlay);
document.getElementById('relock-banner')?.addEventListener('click', () => engine.requestPointerLock());

// ---------------------------------------------------------------------------
// 6. MAIN SIMULATION TICK
// ---------------------------------------------------------------------------
let lastSpreadDeg = 1.2;

function handleHitEntity(meta, dmg, hitPos, _normal, _weapon) {
  let res;
  if (meta.targetType === 'limpet') {
    const defused = detonatorsSys.damageLimpet(meta.targetId, dmg);
    if (defused) ui.pushToast(`${meta.targetId} defused by gunfire!`);
    res = { hit: true, isKill: defused, isCrit: false, isShield: false, damageDealt: Math.round(dmg) };
  } else {
    res = aiWaves.damageEntity(meta, dmg, hitPos);
  }
  if (res && res.hit && hitPos) {
    _vDmgProj.copy(hitPos).project(engine.camera);
    if (_vDmgProj.z >= -1 && _vDmgProj.z <= 1) {
      const sx = (_vDmgProj.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-_vDmgProj.y * 0.5 + 0.5) * window.innerHeight;
      ui.spawnDamageNumber(sx, sy, res.damageDealt || Math.round(dmg), {
        isCrit: Boolean(res.isCrit),
        isShield: Boolean(res.isShield),
        isKill: Boolean(res.isKill),
      });
    }
  }
  return res;
}

engine.start((realDt, elapsedSec, paused) => {
  // Title screen scenic slow pan through the hangar toward the gas giant & asteroids!
  if (phase === 'TITLE') {
    titleOrbitAngle += realDt * 0.14;
    engine.camera.position.set(Math.sin(titleOrbitAngle) * 11, 5.2, -13 + Math.cos(titleOrbitAngle) * 3.5);
    engine.camera.lookAt(0, 3.8, 38);
    spaceEnv.update(realDt, elapsedSec, engine.camera.position);
    worldLife.update(realDt, elapsedSec, engine.camera.position, null, false);
    polish.update(realDt, elapsedSec, { camera: engine.camera, playerBoosting: false, playerShipObj: null });
    aiWaves.update(realDt, { player, shipSys, playing: false });
    vfxPool.update(realDt, engine.camera);
    motionBlur.update(realDt, { speed: 0 });
    audioSynth.setMothershipAmbience(false, 0);
    audioSynth.setShipEngineRoar(0, 0);
    return;
  }

  if (paused) {
    spaceEnv.update(realDt, elapsedSec, engine.camera.position);
    audioSynth.setMothershipAmbience(false, 0);
    audioSynth.setShipEngineRoar(0, 0);
    return;
  }

  // Smooth GTA-style 0.28x slow-motion time scale while holding Weapon Wheel!
  const targetScale = ui.isWheelHeld() ? 0.28 : 1.0;
  simTimeScale += (targetScale - simTimeScale) * (1 - Math.exp(-16 * realDt));
  const simDt = realDt * simTimeScale;

  // 1. Update majestic flying Friendly Carrier & Enemy Mothership broadside orbit!
  mothershipFlight.update(simDt, elapsedSec, {
    enemyMsGroup: aiWaves.mothership.active ? aiWaves.enemyMsGroup : null,
    enemyMeta: aiWaves.enemyMsData,
    isWarpingIn: aiWaves.mothership.warpTimer > 0,
    isDying: aiWaves.mothership.dying,
  });

  // 2. Apply EXACT rigid-body hangar carry to ALL hangar occupants (zero slipping, zero jitter!)
  if (!shipSys.piloted && mothershipFlight.isPointInFriendlyHangar(player.position, 0.25)) {
    _vCarryYawRef.yaw = cameraSys.yaw;
    mothershipFlight.applyHangarCarry(player.position, player.velocity, _vCarryYawRef, true);
    cameraSys.yaw = _vCarryYawRef.yaw;
  }
  for (const s of shipSys.ships) {
    if (s.isLanded && !s.isOccupied && mothershipFlight.isPointInFriendlyHangar(s.root.position, 0.8)) {
      _vCarryYawRef.yaw = s.yaw;
      mothershipFlight.applyHangarCarry(s.root.position, s.velocity, _vCarryYawRef, true);
      s.yaw = _vCarryYawRef.yaw;
      s.root.rotation.y = s.yaw;
    }
  }
  for (const b of aiWaves.bots) {
    if (b.alive && b.mode !== 'eva' && mothershipFlight.isPointInFriendlyHangar(b.root.position, 0.4)) {
      _vCarryYawRef.yaw = b.facingYaw;
      mothershipFlight.applyHangarCarry(b.root.position, b.velocity, _vCarryYawRef, true);
      b.facingYaw = _vCarryYawRef.yaw;
    }
  }
  for (const sol of aiWaves.soldiers) {
    if (sol.alive && mothershipFlight.isPointInFriendlyHangar(sol.root.position, 0.4)) {
      _vCarryYawRef.yaw = sol.facingYaw;
      mothershipFlight.applyHangarCarry(sol.root.position, sol.velocity, _vCarryYawRef, true);
      sol.facingYaw = _vCarryYawRef.yaw;
    }
  }
  for (const l of detonatorsSys.limpets) {
    if (l.state === 'stuck' && !l.stuckTarget && mothershipFlight.isPointInFriendlyHangar(l.pos, 0.2)) {
      mothershipFlight.applyHangarCarry(l.pos, null, null, true);
      if (l.mesh) l.mesh.position.copy(l.pos);
    }
  }

  // Keep dynamic Enemy Mothership colliders synced & matrices fresh BEFORE physics/raycasts!
  syncEnemyMothershipColliders();
  collisionWorld.syncTransforms();

  const playing = phase === 'PLAYING';
  const isADS = playing && !ui.slateOpen && !shipSys.piloted && !ui.isWheelHeld() && input.ads;
  cameraSys.setAds(isADS);

  const targetables = [
    ...aiWaves.getDamageableTargets(),
    ...detonatorsSys.getTargetMeshes(),
  ];

  // If holding KeyF and not yet latched (and press wasn't already consumed), retry cleanly each frame!
  if (playing && !ui.slateOpen && !shipSys.piloted && grappleKeyHeld && !player.grappleActive && !grappleConsumed) {
    if (player.tryGrapple(engine.camera, getAllGrappleTargets(), getAllPointAnchors())) {
      grappleConsumed = true;
    }
  }

  // Update ship or on-foot player
  if (shipSys.piloted) {
    shipSys.update(simDt, input, cameraSys, {
      targetables,
      onHitEntity: handleHitEntity,
    });
  } else {
    shipSys.update(simDt, { forward: false, back: false, left: false, right: false, mouseDx: 0, mouseDy: 0 }, cameraSys);
    const wRes = weaponsSys.update(simDt, {
      firing: playing && !ui.slateOpen && !ui.isWheelHeld() && input.firing,
      isADS,
      cameraSys,
      player,
      targetables,
      onHitEntity: handleHitEntity,
    });
    lastSpreadDeg = wRes.spreadDeg;

    player.update(simDt, input, cameraSys, {
      covers: WORLD.hangarCovers,
      isADS,
      isFiring: playing && !ui.slateOpen && !ui.isWheelHeld() && input.firing,
      recoilKick: weaponsSys.recoilKickCounter,
      isReloading: weaponsSys.reloading,
      slateOpen: ui.slateOpen,
      playerShipPos: shipSys.playerShip.root.position,
      onArmoryResupply: () => {
        weaponsSys.resetAmmo();
        detonatorsSys.refill();
        ui.pushToast('Armory Resupply: Ammo, Suit & M-4 Limpets FULL!');
      },
    });
  }

  // Clear one-shot mouse & jump deltas
  input.mouseDx = 0;
  input.mouseDy = 0;
  input.jumpPressed = false;

  // Compute live motion telemetry for CameraSystem feel + SpeedMotionBlur!
  const playerTel = player.getMotionTelemetry();
  let blurSpeed = 0;
  let blurRef = 14;
  let blurBoost = 0;
  let blurGrapple = false;
  let blurTurn = 0;

  if (shipSys.piloted) {
    const s = shipSys.playerShip;
    blurSpeed = s.velocity.length();
    blurRef = Math.max(35, shipSys.power.maxSpeed * 0.85);
    blurBoost = shipSys.boosting ? 1.0 : (blurSpeed > shipSys.power.maxSpeed * 0.7 ? 0.35 : 0);
    let dyaw = s.yaw - lastShipYaw;
    if (dyaw > Math.PI) dyaw -= Math.PI * 2;
    if (dyaw < -Math.PI) dyaw += Math.PI * 2;
    blurTurn = Math.max(-1.5, Math.min(1.5, dyaw / Math.max(0.008, realDt) * 0.38));
    lastShipYaw = s.yaw;
  } else {
    blurSpeed = playerTel.speed;
    blurRef = playerTel.isEVA ? 18 : 13.5;
    blurBoost = playerTel.isBoost ? 0.95 : (playerTel.isSliding ? 0.55 : (player.jetpackActive ? 0.42 : 0));
    blurGrapple = playerTel.isGrappling;
    blurTurn = playerTel.turnRate;
  }

  // Update camera (dual on-foot 3P/1P + 1P viewmodel + sniper scope rangefinder + ship 3P/1P + anti-clip!)
  cameraSys.update(simDt, {
    inShip: shipSys.piloted,
    ship: shipSys.playerShip,
    playerPos: player.position,
    isEva: player.isEva,
    isADS,
    weaponId: weaponsSys.activeWeapon.id,
    recoilKick: weaponsSys.recoilKickCounter,
    isReloading: weaponsSys.reloading,
    targetables,
    isSliding: player.isSliding,
    isCrouching: player.isCrouching,
    isGrounded: player.isGrounded,
    speed: playerTel.speed,
    lateralSpeed: playerTel.lateralSpeed,
    covers: WORLD.hangarCovers,
  });

  // Update dynamic procedural audio beds (carrier reactor hum + Viper-Mk4 turbine roar!)
  audioSynth.setMothershipAmbience(playing && !shipSys.piloted && !player.isEva, 0.65);
  if (shipSys.piloted) {
    const s = shipSys.playerShip;
    const spd01 = Math.min(1, s.velocity.length() / Math.max(1, shipSys.power.maxSpeed));
    audioSynth.setShipEngineRoar(spd01, shipSys.boosting ? 1.0 : 0.0);
  } else {
    audioSynth.setShipEngineRoar(0, 0);
  }

  // Update SpeedMotionBlur smoothly in real-time (handles hyperspace/explosion flashes too!)
  motionBlur.update(realDt, {
    speed: blurSpeed,
    refSpeed: blurRef,
    boost01: blurBoost,
    isShip: shipSys.piloted,
    isGrappling: blurGrapple,
    turnRate: blurTurn,
  });

  // Update M-4 Limpets
  const stickTargets = [...targetables, friendlyMs.group, asteroidField.group];
  detonatorsSys.update(simDt, {
    stickTargets,
    playerPos: shipSys.piloted ? shipSys.playerShip.root.position : player.position,
    isEva: player.isEva,
    onBlast: (blastPos, info) => {
      aiWaves.applyLimpetBlast(blastPos, info);
      const pPos = shipSys.piloted ? shipSys.playerShip.root.position : player.position;
      const dist = pPos.distanceTo(blastPos);
      if (dist < info.blastRadius) {
        const falloff = 1 - dist / info.blastRadius;
        const dmg = info.rawDamage * 0.16 * falloff;
        if (shipSys.piloted) shipSys.takeDamage(dmg);
        else player.takeDamage(dmg, 'limpet');
      }
    },
  });

  // Update Gadgets
  gadgetSystem.update(simDt, {
    player,
    friendlyCore: { hp: aiWaves.friendlyCoreHp, maxHp: aiWaves.friendlyCoreMaxHp, repair: (a) => aiWaves.repairFriendlyCore(a) },
    enemies: [...aiWaves.soldiers, ...aiWaves.darts],
    turrets: aiWaves.turrets,
    shieldGens: aiWaves.shieldGens,
  });

  // Update Squad Bots, Enemy Mothership & Waves
  const matchRes = aiWaves.update(simDt, { player, shipSys, playing, mothershipFlight });
  if (playing && (matchRes.status === 'victory' || matchRes.status === 'defeat')) {
    phase = matchRes.status === 'victory' ? 'VICTORY' : 'DEFEAT';
    wheelTrigger = null;
    ui.closeWeaponWheel(false);
    simTimeScale = 1.0;
    engine.exitPointerLock();
    if (matchRes.status === 'victory') {
      ui.flashHyperspace(1.0);
      motionBlur.triggerFlash(0.95, '#22d3ee');
    }
    ui.setPhase(phase, {
      score: aiWaves.score,
      kills: aiWaves.kills,
      hyperdrivePct: aiWaves.hyperdrivePct,
    });
  }

  if (damageArcTimer > 0) {
    damageArcTimer = Math.max(0, damageArcTimer - realDt);
    if (damageArcTimer === 0 && damageVigEl) damageVigEl.style.background = '';
  }

  // Update space skybox, world-life, Pass 4A wingtip contrails/hangar sunbeams & VFX pools
  const lifeAnchor = shipSys.piloted ? shipSys.playerShip.root.position : player.position;
  const lifeVel = shipSys.piloted ? shipSys.playerShip.velocity : player.velocity;
  spaceEnv.update(simDt, elapsedSec, engine.camera.position);
  worldLife.update(simDt, elapsedSec, lifeAnchor, lifeVel, shipSys.piloted || player.isEva);
  polish.update(simDt, elapsedSec, {
    camera: engine.camera,
    playerBoosting: shipSys.piloted ? shipSys.isBoosting : player.jetpackBoost,
    playerShipObj: shipSys.piloted ? shipSys.playerShip?.root : null,
  });
  vfxPool.update(simDt, engine.camera);
  engine.perfMonitor.setParticleCount(vfxPool.getActiveCount());

  // Update HUD, through-wall `P` Explosive Ping Markers & KESTREL-9 snapshot
  if (phase === 'PLAYING') {
    ui.updatePingMarkers(
      detonatorsSys.getPingMarkers(engine.camera, window.innerWidth, window.innerHeight)
    );

    ui.updateHud(realDt, {
      friendlyCoreHp: aiWaves.friendlyCoreHp,
      friendlyCoreMaxHp: aiWaves.friendlyCoreMaxHp,
      hyperdrivePct: aiWaves.hyperdrivePct,
      wave: aiWaves.wave,
      waveTimer: aiWaves.waveTimer,
      announcement: aiWaves.announcement,
      announceTimer: aiWaves.announceTimer,
      score: aiWaves.score,
      kills: aiWaves.kills,
      mothership: {
        active: aiWaves.mothership.active,
        coreHp: aiWaves.mothership.coreHp,
        coreMaxHp: aiWaves.mothership.coreMaxHp,
        gensRemaining: aiWaves.getShieldGensRemaining(),
        variantId: aiWaves.mothership.variantId,
        variantName: aiWaves.mothership.variantName,
      },
      scopeState: cameraSys.getScopeState(),
      hp: player.hp,
      maxHp: player.maxHp,
      shield: player.shield,
      maxShield: player.maxShield,
      hitFlash: player.hitFlash,
      jetpackFuel: player.jetpackFuel,
      jetpackActive: player.jetpackActive,
      boosting: shipSys.piloted ? shipSys.boosting : player.jetpackBoost,
      shipThrottle: shipSys.throttle01,
      shipBoost: shipSys.isBoosting,
      grappleActive: player.grappleActive,
      isEva: player.isEva,
      evaAssist: player.evaAssist,
      isMagLocked: player.isMagLocked,
      magNormal: player.magNormal,
      isADS,
      inShip: shipSys.piloted,
      nearShip: player.nearShip,
      nearArmory: player.nearArmory,
      shipHull: shipSys.hull,
      shipMaxHull: shipSys.maxHull,
      shipShield: shipSys.shield,
      shipMaxShield: shipSys.maxShield,
      shipHeat: shipSys.gunHeat,
      shipOverheated: shipSys.overheated,
      power: shipSys.power,
      cameraMode: cameraSys.mode,
      shoulder: cameraSys.shoulder,
      weapon: weaponsSys.activeWeapon,
      weaponIndex: weaponsSys.activeIndex,
      weaponAmmoList: getWeaponAmmoList(),
      ammo: weaponsSys.getActiveAmmo(),
      reloading: weaponsSys.reloading,
      spreadDeg: lastSpreadDeg,
      limpets: detonatorsSys.getActiveLimpets(),
      limpetInv: detonatorsSys.inventory,
      pingActive: detonatorsSys.pingTimer > 0,
      activeGadgetId,
      gadgetHud: gadgetSystem.getHudState(activeGadgetId),
      squad: aiWaves.getSquadSnapshot(),
      presetName: engine.preset.name,
      motionBlurEnabled,
      muted: audioSynth.isMuted(),
      perfLine: engine.perfMonitor.formatHudLine(),
    });
  }
});

// Minimal read-only diagnostic handle for quick runtime inspection
window.__SPACE_ATTACK__ = Object.freeze({
  getPhase: () => phase,
  getMode: () => (shipSys.piloted ? 'ship' : (player.isEva ? 'eva' : 'interior')),
  getPosition: () => player.position.toArray(),
  getShipPosition: () => shipSys.playerShip.root.position.toArray(),
  getWave: () => aiWaves.wave,
  getHyperdrive: () => aiWaves.hyperdrivePct,
  getLimpetCount: () => detonatorsSys.getActiveLimpets().length,
  getColliderCount: () => collisionWorld.count(),
  getTimeScale: () => simTimeScale,
  getMotionBlurIntensity: () => motionBlur.getIntensity(),
  getEnemyVariant: () => aiWaves.mothership.variantId,
  getEnemyVariantName: () => aiWaves.mothership.variantName,
  getFriendlyCarrierPos: () => friendlyMs.group.position.toArray(),
  getScopeActive: () => cameraSys.getScopeState().scopeOverlayActive,
  getCameraMode: () => cameraSys.mode,
  getPolishDrawCalls: () => polish.getDrawCallCount(),
  getPerf: () => engine.perfMonitor.formatHudLine(),
});
