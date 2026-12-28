/**
 * Space Attack 3JS — M-4 "Limpet" Remote Breaching Detonators
 * Module: 1.6 Game Mechanics / detonators-system.js
 *
 * Pass 2B Feel & Integration Upgrades:
 *  - Throw/plant key moved to `G` (KeyG — triggered cleanly by main.js)
 *  - Solid CollisionWorld.raycast() sticking onto Dreadnought armor, ramp, covers, walls, asteroids, generators, cores!
 *  - `pingAllExplosives(durationSec = 6.0)` (triggered by `P` key!): pulses glowing beacons on ALL planted Limpets!
 *  - `getPingMarkers(camera, viewportW, viewportH)` returns screen-projected markers
 *    `{ id, label, dist, x, y, onScreen, armed, danger, alpha }` even through walls/hulls for `ui-kestrel.js`!
 */

import * as THREE from '../vendor/three.module.js';
import { LIMPET, WORLD } from '../1.1 Universal Contracts/constants.js';
import { EVENTS } from '../1.1 Universal Contracts/event-bus.js';
import { createLimpetModel } from '../1.3 3D Models/models-weapons.js';

const _vOrigin = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _vWorldPos = new THREE.Vector3();
const _vPrevPos = new THREE.Vector3();
const _vProj = new THREE.Vector3();
const _vCamFwd = new THREE.Vector3();

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class DetonatorsSystem {
  constructor(deps = {}) {
    this.scene = deps.scene || null;
    this.materials = deps.materials || null;
    this.vfxPool = deps.vfxPool || null;
    this.audioSynth = deps.audioSynth || null;
    this.eventBus = deps.eventBus || null;
    this.cameraSys = deps.cameraSys || null;
    this.collisionWorld = deps.collisionWorld || null;

    this.inventory = LIMPET.maxCarry;
    this.maxCarry = LIMPET.maxCarry;
    this._seq = 0;

    // Global `P` ping timer revealing ALL planted Limpets through walls
    this.pingTimer = 0;
    this.pingDuration = 6.0;
    this._pingPulseTimer = 0;

    /** @type {Array<object>} */
    this.limpets = [];
    this._raycaster = new THREE.Raycaster();
  }

  /**
   * Attaches the unified CollisionWorld for exact surface sticking on armor/walls/asteroids.
   */
  setCollisionWorld(cw) {
    this.collisionWorld = cw || null;
  }

  reset() {
    for (const l of this.limpets) {
      if (l.mesh && l.mesh.parent) l.mesh.parent.remove(l.mesh);
    }
    this.limpets = [];
    this.inventory = this.maxCarry;
    this._seq = 0;
    this.pingTimer = 0;
    this._pingPulseTimer = 0;
  }

  refill() {
    this.inventory = this.maxCarry;
    return this.inventory;
  }

  _nextId() {
    this._seq += 1;
    return `M4-${String(this._seq).padStart(2, '0')}`;
  }

  /**
   * Throws an M-4 Limpet along camera forward vector (`G` key).
   */
  throwLimpet(origin, dir, owner = 'player') {
    if (owner === 'player' && this.inventory <= 0) {
      if (this.audioSynth) this.audioSynth.playEmptyClick();
      return null;
    }
    if (owner === 'player') {
      this.inventory = Math.max(0, this.inventory - 1);
    }

    const id = this._nextId();
    const mesh = createLimpetModel(this.materials);
    mesh.position.copy(origin);
    mesh.userData = { targetType: 'limpet', targetId: id };
    if (this.scene) this.scene.add(mesh);

    const vel = dir.clone().normalize().multiplyScalar(LIMPET.throwSpeed);
    const entry = {
      id,
      owner,
      mesh,
      pos: origin.clone(),
      vel,
      normal: new THREE.Vector3(0, 1, 0),
      state: 'flying', // 'flying' | 'stuck' | 'arming' | 'gone'
      stuckTarget: null,
      localOffset: new THREE.Vector3(),
      targetType: 'surface',
      targetId: 'world',
      targetLabel: 'HULL / SURFACE',
      hp: LIMPET.defuseHp,
      armTimer: 0,
      chirpDelay: 0,
      chirpPlayed: false,
      beaconTimer: 0,
      ageSec: 0,
      distanceToPlayer: 0,
      inDanger: false,
    };

    this.limpets.push(entry);
    if (this.audioSynth) this.audioSynth.playWeaponSwap();
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.LIMPET_THROWN, {
        id,
        origin: [origin.x, origin.y, origin.z],
        vel: [vel.x, vel.y, vel.z],
        owner,
      });
    }
    return entry;
  }

  /**
   * Pings ALL planted Limpets through walls & hulls for `durationSec` (default 6.0s, `P` key!).
   * Spawns instant bright pulsing beacon rings on every active Limpet.
   * Returns count of pinged charges.
   */
  pingAllExplosives(durationSec = 6.0) {
    const active = this.getActiveLimpets();
    this.pingDuration = Math.max(0.5, Number(durationSec) || 6.0);
    this.pingTimer = this.pingDuration;
    this._pingPulseTimer = 0.0;

    if (active.length === 0) {
      if (this.audioSynth) this.audioSynth.playEmptyClick();
      return 0;
    }

    if (this.audioSynth) {
      if (typeof this.audioSynth.playPing === 'function') this.audioSynth.playPing();
      else if (typeof this.audioSynth.playLimpetArmChirp === 'function') this.audioSynth.playLimpetArmChirp();
    }

    if (this.vfxPool) {
      for (let i = 0; i < active.length; i++) {
        const l = active[i];
        const color = l.state === 'arming' ? '#ef4444' : '#22d3ee';
        this.vfxPool.spawnLimpetBeacon(l.pos, l.state === 'arming' ? 0.9 : 0.45, color);
      }
    }

    return active.length;
  }

  /**
   * Returns screen-projected beacon markers for ALL planted Limpets even behind walls/hulls!
   * Consumed by `ui-kestrel.js` when `pingTimer > 0` (or always shows armed/danger charges!).
   *
   * @param {THREE.Camera} camera
   * @param {number} viewportW
   * @param {number} viewportH
   * @returns {Array<{ id: string, label: string, dist: number, x: number, y: number, onScreen: boolean, armed: boolean, danger: boolean, alpha: number }>}
   */
  getPingMarkers(camera, viewportW, viewportH) {
    const out = [];
    if (!camera || viewportW <= 0 || viewportH <= 0) return out;

    const pingActive = this.pingTimer > 0;
    const pingAlpha = pingActive ? clamp(Math.min(1.0, this.pingTimer / 1.1), 0, 1) : 0;

    camera.getWorldDirection(_vCamFwd);

    for (let i = 0; i < this.limpets.length; i++) {
      const l = this.limpets[i];
      if (l.state === 'gone') continue;

      const armed = l.state === 'arming';
      const danger = Boolean(l.inDanger);
      // Show all planted Limpets while pinged; always show armed/danger charges!
      if (!pingActive && !armed && !danger) continue;

      const dist = camera.position.distanceTo(l.pos);
      _vProj.copy(l.pos).project(camera);

      // Check if behind camera plane
      const behind = _vProj.z > 1.0 || _vProj.z < -1.0;
      let sx = (_vProj.x * 0.5 + 0.5) * viewportW;
      let sy = (-_vProj.y * 0.5 + 0.5) * viewportH;

      if (behind) {
        sx = viewportW - sx;
        sy = viewportH - sy;
      }

      const margin = 44;
      const inBounds = !behind && sx >= margin && sx <= viewportW - margin && sy >= margin && sy <= viewportH - margin;

      if (!inBounds) {
        // Clamp cleanly to screen edge pointing toward the Limpet!
        const cx = viewportW * 0.5;
        const cy = viewportH * 0.5;
        const dx = sx - cx;
        const dy = sy - cy;
        const len = Math.hypot(dx, dy) || 1;
        const nx = dx / len;
        const ny = dy / len;
        const scaleX = Math.abs(nx) > 1e-4 ? (cx - margin) / Math.abs(nx) : 1e6;
        const scaleY = Math.abs(ny) > 1e-4 ? (cy - margin) / Math.abs(ny) : 1e6;
        const t = Math.min(scaleX, scaleY);
        sx = clamp(cx + nx * t, margin, viewportW - margin);
        sy = clamp(cy + ny * t, margin, viewportH - margin);
      }

      out.push({
        id: l.id,
        label: l.targetLabel || 'M-4 LIMPET',
        dist: Math.round(dist * 10) / 10,
        x: Math.round(sx),
        y: Math.round(sy),
        onScreen: inBounds,
        armed,
        danger,
        alpha: armed ? 1.0 : (danger ? Math.max(0.85, pingAlpha) : pingAlpha),
      });
    }

    return out;
  }

  /**
   * Begins the 0.75s rising arm chirp on a single charge before massive detonation!
   */
  triggerDetonate(limpetId) {
    const l = this.limpets.find((x) => x.id === limpetId && (x.state === 'stuck' || x.state === 'flying'));
    if (!l) return false;
    l.state = 'arming';
    l.armTimer = LIMPET.armChirpSec; // 0.75s dramatic chirp!
    l.chirpDelay = 0;
    l.chirpPlayed = true;
    if (this.audioSynth) this.audioSynth.playLimpetArmChirp();
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.LIMPET_CHIRP, {
        id: l.id,
        pos: [l.pos.x, l.pos.y, l.pos.z],
        remainingSec: l.armTimer,
      });
    }
    return true;
  }

  /**
   * Arms every active stuck (and airborne) Limpet with a crisp 0.12s staggered ripple chirp
   * leading into a massive chain-reaction detonation!
   * @returns {number} Count of charges newly armed.
   */
  detonateAll() {
    const stuck = this.limpets.filter((x) => x.state === 'stuck');
    const flying = this.limpets.filter((x) => x.state === 'flying');
    const targets = stuck.concat(flying);
    if (targets.length === 0) {
      if (this.audioSynth) this.audioSynth.playEmptyClick();
      return 0;
    }

    const STAGGER_SEC = 0.12;
    for (let i = 0; i < targets.length; i++) {
      const l = targets[i];
      const delay = i * STAGGER_SEC;
      l.state = 'arming';
      l.chirpDelay = delay;
      l.armTimer = LIMPET.armChirpSec + delay;
      if (i === 0) {
        l.chirpPlayed = true;
        if (this.audioSynth) this.audioSynth.playLimpetArmChirp();
        if (this.eventBus) {
          this.eventBus.emit(EVENTS.LIMPET_CHIRP, {
            id: l.id,
            pos: [l.pos.x, l.pos.y, l.pos.z],
            remainingSec: l.armTimer,
          });
        }
      } else {
        l.chirpPlayed = false;
      }
    }
    return targets.length;
  }

  /**
   * Disarms & removes an individual Limpet safely from KESTREL-9.
   */
  disarm(limpetId, by = 'player') {
    const l = this.limpets.find((x) => x.id === limpetId && x.state !== 'gone');
    if (!l) return false;
    l.state = 'gone';
    if (l.mesh && l.mesh.parent) l.mesh.parent.remove(l.mesh);
    if (by === 'player' && l.owner === 'player' && this.inventory < this.maxCarry) {
      this.inventory++;
    }
    if (this.eventBus) {
      this.eventBus.emit(EVENTS.LIMPET_DEFUSED, {
        id: l.id,
        pos: [l.pos.x, l.pos.y, l.pos.z],
        by,
      });
    }
    return true;
  }

  damageLimpet(limpetId, dmg) {
    const l = this.limpets.find((x) => x.id === limpetId && x.state !== 'gone');
    if (!l) return false;
    l.hp -= dmg;
    if (l.hp <= 0) {
      this.disarm(limpetId, 'weapon');
      return true;
    }
    return false;
  }

  getActiveLimpets() {
    return this.limpets.filter((l) => l.state !== 'gone');
  }

  getTargetMeshes() {
    const out = [];
    for (const l of this.limpets) {
      if (l.state !== 'gone' && l.mesh) out.push(l.mesh);
    }
    return out;
  }

  update(dt, ctx = {}) {
    const {
      stickTargets = [],
      playerPos = null,
      isEva = false,
      onBlast = null,
    } = ctx;

    // Update global `P` explosive ping timer & pulsing beacon waves!
    if (this.pingTimer > 0) {
      this.pingTimer = Math.max(0, this.pingTimer - dt);
      this._pingPulseTimer -= dt;
      if (this._pingPulseTimer <= 0 && this.vfxPool) {
        this._pingPulseTimer = 0.42;
        for (let i = 0; i < this.limpets.length; i++) {
          const l = this.limpets[i];
          if (l.state === 'gone') continue;
          const color = l.state === 'arming' ? '#ef4444' : '#22d3ee';
          this.vfxPool.spawnLimpetBeacon(l.pos, l.state === 'arming' ? 0.9 : 0.42, color);
        }
      }
    }

    for (let i = this.limpets.length - 1; i >= 0; i--) {
      const l = this.limpets[i];
      if (l.state === 'gone') {
        this.limpets.splice(i, 1);
        continue;
      }

      l.ageSec += dt;

      if (l.state === 'flying') {
        _vPrevPos.copy(l.pos);
        // Subtle gravity inside pressurized hangar; flat zero-G arc in space!
        const inHangar = l.pos.z <= WORLD.hangar.launchGateZ && l.pos.y <= WORLD.hangar.ceilingY;
        if (inHangar && !isEva) {
          l.vel.y -= 11.5 * dt;
        }
        l.pos.addScaledVector(l.vel, dt);

        // Raycast along flight step to stick cleanly onto ANY hull, core, generator, fighter, asteroid, or crate!
        _vOrigin.copy(_vPrevPos);
        _vDir.subVectors(l.pos, _vPrevPos);
        const stepDist = _vDir.length();
        let stuck = false;

        if (stepDist > 0.001) {
          _vDir.multiplyScalar(1 / stepDist);

          let bestDist = stepDist + 0.35;
          let bestPoint = null;
          let bestNormal = null;
          let bestTarget = null;
          let bestMeta = null;

          // 1. Solid CollisionWorld raycast (Dreadnought armor, ramp, covers, walls, asteroids, gens, cores!)
          if (this.collisionWorld) {
            const cwHit = this.collisionWorld.raycast(_vOrigin, _vDir, bestDist, {
              ignoreTags: ['player'],
              ignoreInside: true,
            });
            if (cwHit.hit && cwHit.distance <= bestDist) {
              bestDist = cwHit.distance;
              bestPoint = cwHit.point;
              bestNormal = cwHit.normal;
              bestTarget = (cwHit.collider && cwHit.collider.parentObj) || (cwHit.meta && cwHit.meta.object) || null;
              bestMeta = cwHit.meta || null;
            }
          }

          // 2. Mesh raycast against stickTargets (ships, enemies, cores, generators)
          if (stickTargets.length > 0) {
            this._raycaster.set(_vOrigin, _vDir);
            this._raycaster.near = 0;
            this._raycaster.far = bestDist + 0.05;
            const hits = this._raycaster.intersectObjects(stickTargets, true);
            if (hits.length > 0 && hits[0].distance <= bestDist) {
              const hit = hits[0];
              bestDist = hit.distance;
              bestPoint = hit.point;
              bestNormal = hit.face
                ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
                : new THREE.Vector3(0, 1, 0);
              bestTarget = hit.object;

              // Extract target metadata for crisp DEMO LINK UI labels!
              let obj = hit.object;
              bestMeta = null;
              while (obj) {
                if (obj.userData && obj.userData.targetType) {
                  bestMeta = obj.userData;
                  break;
                }
                obj = obj.parent;
              }
            }
          }

          if (bestPoint) {
            l.pos.copy(bestPoint);
            if (bestNormal) l.normal.copy(bestNormal).normalize();
            else l.normal.set(0, 1, 0);
            l.pos.addScaledVector(l.normal, 0.08);

            if (bestTarget && bestTarget.worldToLocal) {
              l.stuckTarget = bestTarget;
              l.localOffset.copy(l.pos);
              bestTarget.worldToLocal(l.localOffset);
            }

            if (bestMeta) {
              if (bestMeta.targetType) {
                l.targetType = bestMeta.targetType;
                l.targetId = bestMeta.targetId || bestMeta.genId || bestMeta.enemyId || 'target';
                l.targetLabel = _formatTargetLabel(l.targetType, l.targetId);
              } else if (bestMeta.label) {
                l.targetLabel = String(bestMeta.label).toUpperCase();
              } else if (bestMeta.tag) {
                l.targetLabel = _formatSurfaceTag(bestMeta.tag);
              }
            }
            stuck = true;
          }
        }

        // Floor clamp inside hangar so dropped charges always stick cleanly
        if (!stuck && inHangar && l.pos.y <= WORLD.hangar.floorY + 0.1) {
          l.pos.y = WORLD.hangar.floorY + 0.1;
          l.normal.set(0, 1, 0);
          l.targetType = 'surface';
          l.targetLabel = 'HANGAR DECK';
          stuck = true;
        }

        if (stuck) {
          l.state = 'stuck';
          l.vel.set(0, 0, 0);
          l.mesh.quaternion.setFromUnitVectors(_vUp, l.normal);
          if (this.audioSynth) this.audioSynth.playLimpetStick();
          if (this.eventBus) {
            this.eventBus.emit(EVENTS.LIMPET_PLANTED, {
              id: l.id,
              pos: [l.pos.x, l.pos.y, l.pos.z],
              normal: [l.normal.x, l.normal.y, l.normal.z],
              targetType: l.targetType,
              targetId: l.targetId,
              owner: l.owner,
            });
          }
        } else if (l.ageSec > 7.5) {
          // Missed in deep space — float & armable!
          l.state = 'stuck';
          l.vel.set(0, 0, 0);
          l.targetLabel = 'FREE-FLOAT EVA';
        }
      } else if (l.stuckTarget && l.stuckTarget.parent) {
        // Track moving fighters, cores, or hulls seamlessly!
        _vWorldPos.copy(l.localOffset);
        l.stuckTarget.localToWorld(_vWorldPos);
        l.pos.copy(_vWorldPos);
      }

      l.mesh.position.copy(l.pos);

      // Pulse ledRing & spawn subtle world beacon ping
      const ring = l.mesh.getObjectByName('ledRing');
      const isArming = l.state === 'arming';
      const isPinged = this.pingTimer > 0;
      const pulseHz = isArming ? 18 : (isPinged ? 7.5 : 3.2);
      const pulse = 0.5 + 0.5 * Math.sin(l.ageSec * Math.PI * 2 * pulseHz);
      if (ring && ring.material) {
        ring.material.emissive?.set(isArming ? '#ef4444' : (isPinged ? '#22d3ee' : '#f59e0b'));
        ring.material.color?.set(isArming ? '#fecaca' : (isPinged ? '#a5f3fc' : '#fbbf24'));
        ring.material.emissiveIntensity = isArming
          ? (1.8 + pulse * 2.2)
          : (isPinged ? (1.5 + pulse * 2.0) : (0.9 + pulse * 0.9));
      }

      l.beaconTimer -= dt;
      if (this.vfxPool && l.beaconTimer <= 0 && (l.state === 'stuck' || l.state === 'arming')) {
        l.beaconTimer = isArming ? 0.12 : (isPinged ? 0.30 : 0.45);
        const progress = isArming ? clamp(1 - Math.max(0, l.armTimer / LIMPET.armChirpSec), 0, 1) : 0.15;
        this.vfxPool.spawnLimpetBeacon(l.pos, progress, isArming ? '#ef4444' : (isPinged ? '#22d3ee' : '#f59e0b'));
      }

      // Live safe-distance warning for player
      if (playerPos) {
        l.distanceToPlayer = l.pos.distanceTo(playerPos);
        l.inDanger = l.distanceToPlayer < LIMPET.safeWarningRadius;
      }

      // Arming staggered ripple chirp + countdown -> MASSIVE detonation!
      if (l.state === 'arming') {
        if (!l.chirpPlayed) {
          l.chirpDelay = (l.chirpDelay || 0) - dt;
          if (l.chirpDelay <= 0) {
            l.chirpPlayed = true;
            if (this.audioSynth) this.audioSynth.playLimpetArmChirp();
            if (this.eventBus) {
              this.eventBus.emit(EVENTS.LIMPET_CHIRP, {
                id: l.id,
                pos: [l.pos.x, l.pos.y, l.pos.z],
                remainingSec: l.armTimer,
              });
            }
          }
        }
        l.armTimer -= dt;
        if (l.armTimer <= 0) {
          this._detonate(l, onBlast);
          this.limpets.splice(i, 1);
        }
      }
    }
  }

  _detonate(l, onBlast) {
    l.state = 'gone';
    if (l.mesh && l.mesh.parent) l.mesh.parent.remove(l.mesh);

    const blastPos = l.pos.clone();
    if (this.audioSynth) this.audioSynth.playLimpetExplosion();
    if (this.vfxPool) {
      this.vfxPool.spawnExplosion(blastPos, LIMPET.blastRadius * 0.85, '#f59e0b');
      this.vfxPool.spawnExplosion(blastPos, LIMPET.blastRadius * 0.52, '#ec4899');
    }
    if (this.cameraSys) {
      const dist = this.cameraSys.camera.position.distanceTo(blastPos);
      const shake = Math.max(0.25, 1.45 - dist / 55);
      this.cameraSys.addShake(shake);
    }

    if (onBlast) {
      onBlast(blastPos, {
        id: l.id,
        rawDamage: LIMPET.rawDamage,
        coreDamage: LIMPET.coreDamage,     // 975!
        shieldDamage: LIMPET.shieldDamage, // 910!
        blastRadius: LIMPET.blastRadius,
      });
    }

    if (this.eventBus) {
      this.eventBus.emit(EVENTS.LIMPET_DETONATED, {
        id: l.id,
        pos: [blastPos.x, blastPos.y, blastPos.z],
        blastRadius: LIMPET.blastRadius,
        totalDamage: LIMPET.coreDamage,
      });
    }
  }
}

function _formatSurfaceTag(tag) {
  const t = String(tag).toLowerCase();
  if (t.includes('enemy') || t.includes('dreadnought')) return 'DREADNOUGHT ARMOR';
  if (t.includes('asteroid') || t.includes('rock')) return 'ASTEROID HULL';
  if (t.includes('cover') || t.includes('crate')) return 'HANGAR COVER';
  if (t.includes('hangar') || t.includes('wall')) return 'HANGAR BULKHEAD';
  return 'HULL / SURFACE';
}

function _formatTargetLabel(type, id) {
  switch (type) {
    case 'enemy_core': return 'ENEMY CORE (975 DMG!)';
    case 'shield_gen': return `${String(id).toUpperCase()} (910 DMG!)`;
    case 'dart': return 'SYNDICATE DART';
    case 'soldier': return 'SYNDICATE RAIDER';
    case 'turret': return 'DEFENSE TURRET';
    case 'friendly_core': return 'FRIENDLY CORE (!)';
    default: return 'HULL / SURFACE';
  }
}
