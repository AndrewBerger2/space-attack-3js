/**
 * Space Attack 3JS — All 9 Balanced Weapons & Recoil/Ballistics System
 * Module: 1.6 Game Mechanics / weapons-system.js
 *
 * Pass 2B Feel & Integration Upgrades:
 *  - Solid CollisionWorld.raycast() wall/armor/asteroid blocking (ZERO shooting through walls or closed armor!)
 *  - Realistic shooting effects:
 *      * Spinning brass shell casings via vfxPool.spawnShellCasing() on ballistic weapons (ejectSocket!)
 *      * Wispy barrel smoke puffs via vfxPool.spawnMuzzleSmoke()
 *      * Metallic/rock debris chips via vfxPool.spawnDebrisChips() on solid wall/armor impacts
 *  - Crisp ADS spread reduction (0.42x) & recoil reduction (0.72x) while holding RMB!
 *  - Keeps weapon firing 100% unlocked while left-wrist grappling (F)!
 */

import * as THREE from '../vendor/three.module.js';
import { WEAPONS, WEAPONS_BY_ID } from '../1.1 Universal Contracts/constants.js';
import { EVENTS } from '../1.1 Universal Contracts/event-bus.js';
import { createWeaponModel } from '../1.3 3D Models/models-weapons.js';

const DEG2RAD = Math.PI / 180;
const _vMuzzle = new THREE.Vector3();
const _vEject = new THREE.Vector3();
const _vAim = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vSpread = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vUp = new THREE.Vector3();
const _vEndPos = new THREE.Vector3();
const _vHitNormal = new THREE.Vector3(0, 1, 0);
const _vWorldUp = new THREE.Vector3(0, 1, 0);
const _vCamOrigin = new THREE.Vector3();
const _vCamDir = new THREE.Vector3();

// Cosmetic/translucent meshes that must NEVER swallow bullets (outer shield bubbles, exhaust plumes, etc.)
const COSMETIC_RAY_IGNORE_RE = /shieldBubble|enemyShieldDome|exhaustCone|exhaustCore|machRing|machDiamond|jetpackFlame|thrusterFlame/i;

function isPrecisionOpticWeapon(weaponId) {
  return weaponId === 'nova_dmr' || weaponId === 'lancer_railgun';
}

function isObjVisibleInHierarchy(obj) {
  let curr = obj;
  while (curr) {
    if (curr.visible === false) return false;
    curr = curr.parent;
  }
  return true;
}

function isCosmeticBubbleOrFx(obj) {
  let curr = obj;
  while (curr) {
    if (curr.name && COSMETIC_RAY_IGNORE_RE.test(curr.name)) return true;
    curr = curr.parent;
  }
  return false;
}

function findFirstRealHit(hits, minDist = 0.25) {
  if (!hits || hits.length === 0) return null;
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (!h || h.distance <= minDist) continue;
    if (!isObjVisibleInHierarchy(h.object)) continue;
    if (isCosmeticBubbleOrFx(h.object)) continue;
    return h;
  }
  return null;
}

function pickChipColor(meta) {
  if (!meta) return '#94a3b8';
  const tag = String(meta.tag || meta.kind || '').toLowerCase();
  if (tag.includes('asteroid') || tag.includes('rock')) return '#6b728e';
  if (tag.includes('enemy') || tag.includes('syndicate') || tag.includes('hull')) return '#524472';
  if (tag.includes('cover') || tag.includes('crate')) return '#b45309';
  return '#8fa3bd';
}

function isBlockingSolidHit(cwHit) {
  if (!cwHit || !cwHit.hit) return false;
  const m = cwHit.meta;
  // Never let a damageable weakpoint sphere swallow its own mesh raycast hit!
  if (m && (m.targetType === 'enemy_core' || m.targetType === 'shield_gen' || m.targetType === 'soldier' || m.targetType === 'dart' || m.targetType === 'turret' || m.targetType === 'limpet')) {
    return false;
  }
  return Boolean(cwHit.isWall !== false);
}

export class WeaponsSystem {
  /**
   * @param {object} deps
   */
  constructor(deps = {}) {
    this.materials = deps.materials || null;
    this.vfxPool = deps.vfxPool || null;
    this.audioSynth = deps.audioSynth || null;
    this.eventBus = deps.eventBus || null;
    this.gadgetSystem = deps.gadgetSystem || null;
    this.collisionWorld = deps.collisionWorld || null;

    // Cache all 9 3D weapon models so switching is instant & zero-GC
    this.weaponModels = new Map();
    this.viewmodelModels = new Map();
    for (const w of WEAPONS) {
      const mesh = createWeaponModel(w.id, this.materials);
      mesh.rotation.y = Math.PI; // align +Z weapon barrel with -Z rig forward
      this.weaponModels.set(w.id, mesh);
    }

    // Per-weapon magazine state
    this.ammo = new Map();
    this.resetAmmo();

    this.activeIndex = 1; // Arc-V Carbine (key 2)
    this.activeWeapon = WEAPONS[this.activeIndex];
    this.activeWeaponModel = this.weaponModels.get(this.activeWeapon.id) || null;
    this.fireCooldown = 0;
    this.reloading = false;
    this.reloadTimer = 0;
    this.burstQueue = 0;
    this.burstDelay = 0;
    this.bloomDeg = 0;
    this.patternIndex = 0;
    this.recoilKickCounter = 0;
    this.semiAutoLatched = false;
    this._attachedRig = null;
    this._raycaster = new THREE.Raycaster();
  }

  /**
   * Attaches the unified CollisionWorld for solid wall/armor/asteroid bullet blocking.
   */
  setCollisionWorld(cw) {
    this.collisionWorld = cw || null;
  }

  resetAmmo() {
    for (const w of WEAPONS) {
      this.ammo.set(w.id, w.magSize);
    }
    this.reloading = false;
    this.reloadTimer = 0;
    this.burstQueue = 0;
    this.bloomDeg = 0;
  }

  getViewmodelMesh(weaponId = this.activeWeapon.id) {
    if (this.viewmodelModels.has(weaponId)) {
      return this.viewmodelModels.get(weaponId);
    }
    const vm = createWeaponModel(weaponId, this.materials);
    vm.rotation.y = Math.PI; // align +Z barrel with camera -Z forward
    vm.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = false;
        c.receiveShadow = false;
        c.frustumCulled = false;
        c.renderOrder = 10;
      }
    });
    this.viewmodelModels.set(weaponId, vm);
    return vm;
  }

  /**
   * Syncs active weapon profile & 1P viewmodel onto CameraSystem.
   */
  syncCamera(cameraSys) {
    if (!cameraSys) return;
    const id = this.activeWeapon.id;
    if (cameraSys.setWeaponId) cameraSys.setWeaponId(id);
    if (cameraSys.setViewmodelMesh) cameraSys.setViewmodelMesh(id, this.getViewmodelMesh(id));
  }

  attachToRig(rig) {
    this._attachedRig = rig;
    this._mountActiveModel();
  }

  _mountActiveModel() {
    const mesh = this.weaponModels.get(this.activeWeapon.id) || null;
    this.activeWeaponModel = mesh;
    if (this._attachedRig && mesh) {
      this._attachedRig.attachWeapon(mesh);
    }
  }

  selectByIndex(idx) {
    const clamped = ((idx % WEAPONS.length) + WEAPONS.length) % WEAPONS.length;
    if (clamped === this.activeIndex && !this.reloading) return this.activeWeapon;
    this.activeIndex = clamped;
    this.activeWeapon = WEAPONS[clamped];
    this.reloading = false;
    this.reloadTimer = 0;
    this.burstQueue = 0;
    this.patternIndex = 0;
    this.bloomDeg = Math.min(this.bloomDeg * 0.4, this.activeWeapon.maxBloom);
    this._mountActiveModel();
    if (this.audioSynth) this.audioSynth.playWeaponSwap();
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.WEAPON_SWITCHED, {
        slot: this.activeWeapon.slot,
        weaponId: this.activeWeapon.id,
      });
    }
    return this.activeWeapon;
  }

  selectById(weaponId) {
    const idx = WEAPONS.findIndex((w) => w.id === weaponId);
    if (idx >= 0) return this.selectByIndex(idx);
    return this.activeWeapon;
  }

  cycle(dir = 1) {
    return this.selectByIndex(this.activeIndex + dir);
  }

  getActiveAmmo() {
    return this.ammo.get(this.activeWeapon.id) ?? this.activeWeapon.magSize;
  }

  startReload() {
    const w = this.activeWeapon;
    if (this.reloading) return false;
    const cur = this.getActiveAmmo();
    if (cur >= w.magSize) return false;
    this.reloading = true;
    this.reloadTimer = w.reloadSec;
    this.burstQueue = 0;
    if (this.audioSynth) this.audioSynth.playReload();
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.WEAPON_RELOAD_START, {
        weaponId: w.id,
        durationSec: w.reloadSec,
      });
    }
    return true;
  }

  /**
   * Resolves the TRUE active weapon muzzle in world space with fresh matrices:
   *  - Sniper Scope mode: subtle lower-center optic offset from CameraSystem
   *  - 1P EYE mode: 1P camera-space viewmodel `muzzleSocket`
   *  - 3P mode: 3P character rig `rightHandSocket` mounted weapon `muzzleSocket`
   */
  getActiveMuzzleWorldPos(out = new THREE.Vector3(), cameraSys = null, player = null) {
    if (cameraSys && typeof cameraSys.getActiveMuzzleWorldPos === 'function') {
      const camMuzzle = cameraSys.getActiveMuzzleWorldPos(out);
      if (camMuzzle && camMuzzle.lengthSq() > 0.0001) {
        return out;
      }
    }

    if (this._attachedRig && this._attachedRig.root) {
      this._attachedRig.root.updateMatrixWorld(true);
      const sock = this._attachedRig.muzzleSocket
        || (this.activeWeaponModel && (this.activeWeaponModel.userData?.muzzleSocket || this.activeWeaponModel.getObjectByName('muzzleSocket')));
      if (sock) {
        sock.getWorldPosition(out);
        if (out.lengthSq() > 0.0001) return out;
      }
    }

    if (player && typeof player.getEyePosition === 'function') {
      return player.getEyePosition(out);
    }
    if (cameraSys && cameraSys.camera) {
      cameraSys.camera.updateMatrixWorld(true);
      return cameraSys.camera.getWorldPosition(out);
    }
    return out.set(0, 0, 0);
  }

  _getActiveEjectWorldPos(out, cameraSys) {
    if (cameraSys && typeof cameraSys.getActiveEjectWorldPos === 'function') {
      const vmEject = cameraSys.getActiveEjectWorldPos(out);
      if (vmEject) return out;
    }
    const model = this.activeWeaponModel;
    if (model) {
      if (this._attachedRig && this._attachedRig.root) {
        this._attachedRig.root.updateMatrixWorld(true);
      } else {
        model.updateMatrixWorld(true);
      }
      const ejectSock = model.userData?.ejectSocket || model.getObjectByName('ejectSocket');
      if (ejectSock) {
        ejectSock.getWorldPosition(out);
        return out;
      }
    }
    return null;
  }

  update(dt, ctx) {
    const w = this.activeWeapon;
    const isADS = Boolean(ctx.isADS || (ctx.cameraSys && ctx.cameraSys.isAds));
    const isSniper = isPrecisionOpticWeapon(w.id);
    const spreadMult = isADS ? (isSniper ? 0.02 : 0.42) : 1.0;

    // Cooldowns & bloom decay
    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.bloomDeg = Math.max(0, this.bloomDeg - dt * (w.isAuto ? 5.2 : 6.8));

    // Reload timer
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        this.ammo.set(w.id, w.magSize);
        if (this.eventBus) {
          this.eventBus.emit(EVENTS.WEAPON_RELOAD_END, {
            weaponId: w.id,
            mag: w.magSize,
          });
        }
      }
      return { fired: false, spreadDeg: (w.spreadDeg + this.bloomDeg) * spreadMult };
    }

    // Release semi-auto latch
    if (!ctx.firing) {
      this.semiAutoLatched = false;
      this.patternIndex = 0;
    }

    let fired = false;

    // Queued burst shots (Flare-3)
    if (this.burstQueue > 0) {
      this.burstDelay -= dt;
      if (this.burstDelay <= 0) {
        const cur = this.getActiveAmmo();
        if (cur > 0) {
          this._fireOnce(ctx, isADS);
          fired = true;
          this.burstQueue--;
          this.burstDelay = 0.06;
        } else {
          this.burstQueue = 0;
          this.startReload();
        }
      }
    } else if (ctx.firing && this.fireCooldown <= 0) {
      if (!w.isAuto && this.semiAutoLatched) {
        return { fired: false, spreadDeg: (w.spreadDeg + this.bloomDeg) * spreadMult };
      }

      const cur = this.getActiveAmmo();
      if (cur <= 0) {
        this.startReload();
        return { fired: false, spreadDeg: (w.spreadDeg + this.bloomDeg) * spreadMult };
      }

      this._fireOnce(ctx, isADS);
      fired = true;
      this.fireCooldown = 1 / w.fireRate;
      if (!w.isAuto) this.semiAutoLatched = true;
      if (w.burstCount && w.burstCount > 1) {
        this.burstQueue = w.burstCount - 1;
        this.burstDelay = 0.06;
      }
    }

    return {
      fired,
      spreadDeg: (w.spreadDeg + this.bloomDeg) * spreadMult,
    };
  }

  _fireOnce(ctx, isADS = false) {
    const w = this.activeWeapon;
    const { cameraSys, player, targetables = [], onHitEntity } = ctx;
    const isSniper = isPrecisionOpticWeapon(w.id);
    const scopeState = cameraSys && typeof cameraSys.getScopeState === 'function'
      ? cameraSys.getScopeState()
      : null;
    const isScopedOverlay = Boolean(scopeState && scopeState.scopeOverlayActive);
    const isFirstPersonRay = Boolean(cameraSys && (cameraSys.mode === 'fps' || isScopedOverlay));

    // Zero-spread pinpoint Shot #1 while scoped on Sniper Rifle & Railgun!
    const spreadMult = isADS ? (isSniper ? 0.02 : 0.42) : 1.0;
    const recoilMult = isADS ? (isSniper ? 0.58 : 0.72) : 1.0;

    // Refresh active camera matrixWorld before computing ray OR muzzle transform!
    if (cameraSys && cameraSys.camera) {
      cameraSys.camera.updateMatrixWorld(true);
    }

    // Consume ammo
    const cur = this.getActiveAmmo();
    this.ammo.set(w.id, Math.max(0, cur - 1));

    // TRUE active muzzle world position (1P viewmodel / lower-center scope offset / 3P right-hand muzzle)
    this.getActiveMuzzleWorldPos(_vMuzzle, cameraSys, player);

    // Exact center crosshair ray origin & target point
    let rayOrigin = _vMuzzle;
    if (isFirstPersonRay && cameraSys && cameraSys.camera) {
      // 1P / Sniper Scope: trace bullet directly from the camera crosshair so ZERO barrel-parallax miss!
      cameraSys.camera.getWorldPosition(_vCamOrigin);
      cameraSys.camera.getWorldDirection(_vCamDir).normalize();
      rayOrigin = _vCamOrigin;
      _vDir.copy(_vCamDir);
    } else {
      // 3P mode: converge muzzle straight onto the exact crosshair target point!
      cameraSys.getAimPoint(targetables, w.range, _vAim);
      _vDir.subVectors(_vAim, _vMuzzle);
      if (_vDir.lengthSq() < 1e-6) {
        if (cameraSys && cameraSys.camera) cameraSys.camera.getWorldDirection(_vDir);
        else _vDir.set(0, 0, -1);
      } else {
        _vDir.normalize();
      }
    }

    // Right / Up vectors perpendicular to shot direction
    _vRight.crossVectors(_vDir, _vWorldUp);
    if (_vRight.lengthSq() < 0.001) _vRight.set(1, 0, 0);
    else _vRight.normalize();
    _vUp.crossVectors(_vRight, _vDir).normalize();

    // Muzzle flash + wispy muzzle smoke + spinning brass shell casing from TRUE active weapon!
    if (this.vfxPool) {
      const flashScale = isScopedOverlay ? 0.55 : (w.id === 'lancer_railgun' ? 1.5 : 1.0);
      this.vfxPool.spawnMuzzleFlash(_vMuzzle, _vDir, w.color, flashScale);
      if (this.vfxPool.spawnMuzzleSmoke) {
        const smokeCount = isScopedOverlay ? 1 : (w.id === 'breach_8_shotgun' ? 4 : (w.id === 'lancer_railgun' ? 3 : 2));
        this.vfxPool.spawnMuzzleSmoke(_vMuzzle, _vDir, smokeCount);
      }
      const model = this.activeWeaponModel;
      const isBallistic = !model || !model.userData || model.userData.isBallistic !== false;
      if (isBallistic && !isScopedOverlay && this.vfxPool.spawnShellCasing) {
        const ejectPos = this._getActiveEjectWorldPos(_vEject, cameraSys);
        if (ejectPos) {
          this.vfxPool.spawnShellCasing(ejectPos, _vRight, _vUp, player ? player.velocity : null);
        }
      }
    }

    if (this.audioSynth) {
      this.audioSynth.playWeaponShot(w.id);
    }

    // Fire pellets (8 for Breach-8 Scatter, 1 for others)
    const pellets = w.pellets || 1;
    const pinpointFirstShot = isADS && isSniper && this.bloomDeg < 0.15;
    const totalSpread = pinpointFirstShot ? 0 : (w.spreadDeg + this.bloomDeg) * spreadMult;
    let anyHit = false;
    let anyCrit = false;
    let anyKill = false;
    let anyShield = false;

    for (let p = 0; p < pellets; p++) {
      if (totalSpread <= 0.0001) {
        _vSpread.copy(_vDir);
      } else {
        const ang = Math.random() * Math.PI * 2;
        const rad = Math.tan((Math.random() * totalSpread) * DEG2RAD);
        _vSpread.copy(_vDir)
          .addScaledVector(_vRight, Math.cos(ang) * rad)
          .addScaledVector(_vUp, Math.sin(ang) * rad)
          .normalize();
      }

      // 1. Check solid CollisionWorld walls / covers / armor / asteroids!
      let wallDist = w.range;
      let wallHit = null;
      if (this.collisionWorld) {
        const cwRes = this.collisionWorld.raycast(rayOrigin, _vSpread, w.range, {
          ignoreTags: ['player'],
          channel: 'bullet',
          ignoreInside: true,
        });
        if (isBlockingSolidHit(cwRes)) {
          wallDist = cwRes.distance;
          wallHit = cwRes;
        }
      }

      // 2. Check damageable Three.js targetables up to w.range (skip hidden & cosmetic shield bubbles!)
      this._raycaster.set(rayOrigin, _vSpread);
      this._raycaster.near = isFirstPersonRay ? 0.15 : 0.25;
      this._raycaster.far = w.range;
      const hits = targetables.length > 0 ? this._raycaster.intersectObjects(targetables, true) : [];
      const entityHit = findFirstRealHit(hits, isFirstPersonRay ? 0.15 : 0.25);
      const entityDist = entityHit ? entityHit.distance : Infinity;

      // 3. Compare solid wall vs entity hit — NEVER shoot through walls or closed armor!
      if (wallHit && wallDist < entityDist - 0.08) {
        _vEndPos.copy(wallHit.point);
        if (wallHit.normal) _vHitNormal.copy(wallHit.normal);
        else _vHitNormal.set(0, 1, 0);

        if (this.vfxPool) {
          this.vfxPool.spawnImpactSpark(_vEndPos, _vHitNormal, w.color);
          if (this.vfxPool.spawnDebrisChips) {
            this.vfxPool.spawnDebrisChips(
              _vEndPos,
              _vHitNormal,
              pickChipColor(wallHit.meta),
              pellets > 1 ? 3 : 5
            );
          }
        }
      } else if (entityHit) {
        _vEndPos.copy(entityHit.point);
        if (entityHit.face) {
          _vHitNormal.copy(entityHit.face.normal).transformDirection(entityHit.object.matrixWorld).normalize();
        } else {
          _vHitNormal.set(0, 1, 0);
        }

        // Walk up parent chain to locate damageable metadata
        let meta = null;
        let obj = entityHit.object;
        while (obj) {
          if (obj.userData && obj.userData.targetType) {
            meta = obj.userData;
            break;
          }
          obj = obj.parent;
        }

        if (this.vfxPool) {
          this.vfxPool.spawnImpactSpark(_vEndPos, _vHitNormal, w.color);
          // Also chip armor plates/props when hitting non-soft surfaces!
          if (!meta && this.vfxPool.spawnDebrisChips) {
            this.vfxPool.spawnDebrisChips(_vEndPos, _vHitNormal, '#8fa3bd', pellets > 1 ? 2 : 4);
          }
        }

        if (meta && onHitEntity) {
          const pingMult = this.gadgetSystem
            ? this.gadgetSystem.getDamageMultiplier(meta.targetId || meta.genId || meta.enemyId || meta.targetType)
            : 1.0;

          let dmg = w.damage * pingMult;
          if (meta.targetType === 'enemy_core') dmg *= w.coreMult;
          if (meta.targetType === 'shield_gen') dmg *= w.shieldMult;

          const res = onHitEntity(meta, dmg, _vEndPos, _vHitNormal, w);
          if (res && res.hit) {
            anyHit = true;
            if (res.isCrit) anyCrit = true;
            if (res.isKill) anyKill = true;
            if (res.isShield) anyShield = true;
          }
        }
      } else {
        _vEndPos.copy(rayOrigin).addScaledVector(_vSpread, w.range);
      }

      if (this.vfxPool) {
        const width = w.id === 'lancer_railgun' ? 0.22 : (w.id === 'ion_cutter' ? 0.16 : 0.085);
        const life = w.id === 'lancer_railgun' ? 0.24 : 0.11;
        this.vfxPool.spawnTracer(_vMuzzle, _vEndPos, w.color, width, life);
      }
    }

    if (anyHit) {
      if (this.audioSynth) this.audioSynth.playHitmarker(anyCrit || anyKill);
      if (this.eventBus) {
        this.eventBus.emit(EVENTS.HIT_MARKER, {
          isKill: anyKill,
          isCrit: anyCrit,
          isShield: anyShield,
        });
      }
    }

    // Authentic per-weapon recoil pattern + ADS recoil reduction — STRICTLY AFTER computing shot ray!
    const pattern = w.recoilPattern || [0];
    const patYaw = pattern[this.patternIndex % pattern.length] || 0;
    this.patternIndex++;
    const randYaw = (patYaw + (Math.random() - 0.5) * w.recoilYawMax * 0.45) * recoilMult;
    cameraSys.addRecoil(w.recoilPitchDeg * recoilMult, randYaw, w.id === 'lancer_railgun' ? 32 : 26, 9.2);
    const bloomScale = isADS ? (isSniper ? 0.25 : 0.65) : 1.0;
    this.bloomDeg = Math.min(w.maxBloom, this.bloomDeg + w.bloomPerShot * bloomScale);
    this.recoilKickCounter += 1;

    if (w.zeroGKick > 0) {
      player.applyRecoilKick(w.zeroGKick, _vDir);
    }

    if (this.eventBus) {
      this.eventBus.emit(EVENTS.WEAPON_FIRED, {
        weaponId: w.id,
        origin: [_vMuzzle.x, _vMuzzle.y, _vMuzzle.z],
        dir: [_vDir.x, _vDir.y, _vDir.z],
        isPlayer: true,
        isHitscan: w.projectileSpeed === 0,
      });
    }
  }
}

export { WEAPONS, WEAPONS_BY_ID };
