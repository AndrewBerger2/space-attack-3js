/**
 * Space Attack 3JS — 1.4 Rigs & Animations / rig-humanoid.js
 * Hierarchical humanoid bone/pivot rig wrapper, socket validator, and zero-GC rest-pose cache.
 * Coordinate convention: Y-up, right-handed, -Z forward, +X right, -X left.
 * Browser-native ES module (zero bundler, zero TypeScript).
 */

import * as THREE from '../vendor/three.module.js';
import { DIMENSIONS } from '../1.1 Universal Contracts/constants.js';

// ---------------------------------------------------------------------------
// 1. CANONICAL BONE & SOCKET REGISTRIES
// ---------------------------------------------------------------------------
export const HUMANOID_BONE_NAMES = Object.freeze([
  'hips',
  'spine',
  'chest',
  'head',
  'shoulderL',
  'shoulderR',
  'upperArmL',
  'upperArmR',
  'forearmL',
  'forearmR',
  'handL',
  'handR',
  'thighL',
  'thighR',
  'shinL',
  'shinR',
  'bootL',
  'bootR',
  'jetpack',
  'muzzleR',
]);

export const HUMANOID_SOCKET_NAMES = Object.freeze([
  'SOCKET_Cam_1P_Eye',
  'SOCKET_Cam_3P_RightShoulder',
  'SOCKET_Cam_3P_LeftShoulder',
  'SOCKET_Grapple_Launcher',
  'SOCKET_Grapple_Anchor',
  'SOCKET_Weapon_R',
  'SOCKET_Jetpack_Nozzle_L',
  'SOCKET_Jetpack_Nozzle_R',
  'SOCKET_TacticalSlate_Hold',
]);

/** Name lookup aliases so rig works seamlessly with both full rigs and types.md simplified models. */
const BONE_ALIASES = Object.freeze({
  hips: ['hips', 'pelvis', 'hipsPivot', 'hip'],
  spine: ['spine', 'torso', 'waist', 'abdomen'],
  chest: ['chest', 'upperTorso', 'ribcage', 'thorax'],
  head: ['head', 'helmet', 'headPivot'],
  shoulderL: ['shoulderL', 'leftShoulder', 'clavicleL', 'pauldronL'],
  shoulderR: ['shoulderR', 'rightShoulder', 'clavicleR', 'pauldronR'],
  upperArmL: ['upperArmL', 'armL', 'leftUpperArm', 'leftArm'],
  upperArmR: ['upperArmR', 'armR', 'rightUpperArm', 'rightArm'],
  forearmL: ['forearmL', 'elbowL', 'leftForearm'],
  forearmR: ['forearmR', 'elbowR', 'rightForearm'],
  handL: ['handL', 'wristL', 'leftHand'],
  handR: ['handR', 'wristR', 'rightHand'],
  thighL: ['thighL', 'legL', 'hipL', 'leftThigh', 'leftLeg'],
  thighR: ['thighR', 'legR', 'hipR', 'rightThigh', 'rightLeg'],
  shinL: ['shinL', 'kneeL', 'calfL', 'leftShin'],
  shinR: ['shinR', 'kneeR', 'calfR', 'rightShin'],
  bootL: ['bootL', 'footL', 'ankleL', 'leftBoot', 'leftFoot'],
  bootR: ['bootR', 'footR', 'ankleR', 'rightBoot', 'rightFoot'],
  jetpack: ['jetpack', 'jetpackGroup', 'pack', 'thrusterPack'],
  jetpackFlameL: ['jetpackFlameL', 'thrusterFlameL', 'flameL', 'jetFlameL'],
  jetpackFlameR: ['jetpackFlameR', 'thrusterFlameR', 'flameR', 'jetFlameR'],
  muzzleR: ['muzzleR', 'muzzleSocket', 'SOCKET_Muzzle_R', 'muzzle'],
});

const SOCKET_ALIASES = Object.freeze({
  SOCKET_Cam_1P_Eye: ['SOCKET_Cam_1P_Eye', 'cameraPivot', 'eyeSocket', 'cam1P'],
  SOCKET_Cam_3P_RightShoulder: ['SOCKET_Cam_3P_RightShoulder', 'cam3PRight'],
  SOCKET_Cam_3P_LeftShoulder: ['SOCKET_Cam_3P_LeftShoulder', 'cam3PLeft'],
  SOCKET_Grapple_Launcher: ['SOCKET_Grapple_Launcher', 'leftWristSocket', 'grappleLauncherSocket'],
  SOCKET_Grapple_Anchor: ['SOCKET_Grapple_Anchor', 'grappleAnchorSocket', 'grappleOrigin'],
  SOCKET_Weapon_R: ['SOCKET_Weapon_R', 'rightHandSocket', 'weaponSocketR', 'weaponMount'],
  SOCKET_Jetpack_Nozzle_L: ['SOCKET_Jetpack_Nozzle_L', 'jetpackL', 'nozzleL'],
  SOCKET_Jetpack_Nozzle_R: ['SOCKET_Jetpack_Nozzle_R', 'jetpackR', 'nozzleR'],
  SOCKET_TacticalSlate_Hold: ['SOCKET_TacticalSlate_Hold', 'slateSocket', 'kestrelSocket'],
});

/** Default anatomical local offsets (meters, Y-up, -Z forward, +X right, -X left) for 1.80m Vanguard rig. */
const DEFAULT_BONE_OFFSETS = Object.freeze({
  hips: [0.0, 0.94, 0.0],
  spine: [0.0, 0.14, 0.0],
  chest: [0.0, 0.22, 0.0],
  head: [0.0, 0.28, 0.0],
  shoulderL: [-0.18, 0.18, 0.0],
  shoulderR: [0.18, 0.18, 0.0],
  upperArmL: [-0.10, -0.02, 0.0],
  upperArmR: [0.10, -0.02, 0.0],
  forearmL: [0.0, -0.28, 0.0],
  forearmR: [0.0, -0.28, 0.0],
  handL: [0.0, -0.25, 0.0],
  handR: [0.0, -0.25, 0.0],
  thighL: [-0.11, -0.04, 0.0],
  thighR: [0.11, -0.04, 0.0],
  shinL: [0.0, -0.42, 0.0],
  shinR: [0.0, -0.42, 0.0],
  bootL: [0.0, -0.41, 0.0],
  bootR: [0.0, -0.41, 0.0],
  jetpack: [0.0, 0.08, 0.20],
  muzzleR: [0.0, 0.04, -0.52],
});

/** Canonical default socket offsets relative to their owning bone (strictly left grapple, right weapon!). */
const DEFAULT_SOCKET_OFFSETS = Object.freeze({
  // Relative to head (approx y = 1.58..1.66) — falls back to root y=1.66 if head missing
  SOCKET_Cam_1P_Eye: [0.0, 0.08, -0.10],
  // Relative to root (behind character along +Z in -Z-forward convention!)
  SOCKET_Cam_3P_RightShoulder: [
    DIMENSIONS.player.tpsOffset[0],
    DIMENSIONS.player.tpsOffset[1],
    Math.abs(DIMENSIONS.player.tpsOffset[2]),
  ],
  SOCKET_Cam_3P_LeftShoulder: [
    DIMENSIONS.player.tpsOffsetLeft[0],
    DIMENSIONS.player.tpsOffsetLeft[1],
    Math.abs(DIMENSIONS.player.tpsOffsetLeft[2]),
  ],
  // Strictly on LEFT forearm (-X side, clear of right gun hand!)
  SOCKET_Grapple_Launcher: [-0.045, -0.19, -0.055],
  SOCKET_Grapple_Anchor: [-0.045, -0.23, -0.11],
  // Strictly on RIGHT hand (+X side)
  SOCKET_Weapon_R: [0.0, -0.02, -0.08],
  // Under jetpack
  SOCKET_Jetpack_Nozzle_L: [-0.14, -0.20, 0.06],
  SOCKET_Jetpack_Nozzle_R: [0.14, -0.20, 0.06],
  // Wrist / chest-front hold for KESTREL-9 tactical slate (left forearm mounted)
  SOCKET_TacticalSlate_Hold: [0.06, -0.18, -0.12],
});

// ---------------------------------------------------------------------------
// 2. INTERNAL LOOKUP HELPERS (Run only once at rig construction)
// ---------------------------------------------------------------------------
function buildNameIndex(root) {
  const exact = new Map();
  const lower = new Map();
  root.traverse((obj) => {
    if (!obj.name) return;
    if (!exact.has(obj.name)) exact.set(obj.name, obj);
    const l = obj.name.toLowerCase();
    if (!lower.has(l)) lower.set(l, obj);
  });
  return { exact, lower };
}

function findByAliases(index, aliases, usedSet) {
  if (!aliases) return null;
  for (let i = 0; i < aliases.length; i++) {
    const obj = index.exact.get(aliases[i]);
    if (obj && !usedSet.has(obj)) return obj;
  }
  for (let i = 0; i < aliases.length; i++) {
    const obj = index.lower.get(aliases[i].toLowerCase());
    if (obj && !usedSet.has(obj)) return obj;
  }
  return null;
}

function createPivot(name, parent, offset) {
  const pivot = new THREE.Group();
  pivot.name = name;
  pivot.userData.isGeneratedRigPivot = true;
  if (offset) pivot.position.set(offset[0], offset[1], offset[2]);
  if (parent) parent.add(pivot);
  return pivot;
}

function cacheRestTransform(store, key, obj) {
  store.restPos[key] = obj.position.clone();
  store.restQuat[key] = obj.quaternion.clone();
  store.restEuler[key] = obj.rotation.clone();
  store.restScale[key] = obj.scale.clone();
}

function isDescendantOf(node, ancestor) {
  let curr = node;
  while (curr) {
    if (curr === ancestor) return true;
    curr = curr.parent;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 3. MAIN EXPORT: buildHumanoidRig(characterGroup)
// ---------------------------------------------------------------------------
/**
 * Wraps and validates a humanoid character THREE.Group into a typed HumanoidRig.
 * Safely creates any missing helper pivot bones or SOCKET_* nodes so partial models
 * never crash, strictly enforces LEFT-forearm grapple clearance vs RIGHT-hand weapon,
 * and caches rest-pose positions/quaternions/scales for zero-GC animation updates.
 *
 * @param {THREE.Object3D} characterGroup
 * @returns {HumanoidRig}
 */
export function buildHumanoidRig(characterGroup) {
  const root = characterGroup && characterGroup.isObject3D
    ? characterGroup
    : createPivot('root', null, [0, 0, 0]);

  if (!root.name) root.name = 'root';

  const forwardSign = root.userData && root.userData.forwardAxis === '+Z' ? 1 : -1;
  const index = buildNameIndex(root);
  const usedBones = new Set();

  /** @type {Record<string, THREE.Object3D>} */
  const bones = {};
  /** @type {Record<string, THREE.Object3D>} */
  const sockets = {};
  /** @type {string[]} */
  const generatedPivots = [];

  const ensureBone = (name, defaultParent) => {
    const found = findByAliases(index, BONE_ALIASES[name], usedBones);
    if (found) {
      usedBones.add(found);
      bones[name] = found;
      return found;
    }
    const baseOffset = DEFAULT_BONE_OFFSETS[name] || [0, 0, 0];
    const offsetZ = forwardSign === 1 ? -baseOffset[2] : baseOffset[2];
    const pivot = createPivot(name, defaultParent, [baseOffset[0], baseOffset[1], offsetZ]);
    bones[name] = pivot;
    generatedPivots.push(name);
    usedBones.add(pivot);
    return pivot;
  };

  // Core axial chain: root -> hips -> spine -> chest -> head
  const hips = ensureBone('hips', root);
  const spine = ensureBone('spine', hips);
  const chest = ensureBone('chest', spine);
  const head = ensureBone('head', chest);

  // Left arm chain (STRICTLY grapple & tactical slate wrist!)
  const shoulderL = ensureBone('shoulderL', chest);
  const upperArmL = ensureBone('upperArmL', shoulderL);
  const forearmL = ensureBone('forearmL', upperArmL);
  const handL = ensureBone('handL', forearmL);

  // Right arm chain (STRICTLY primary weapon hand!)
  const shoulderR = ensureBone('shoulderR', chest);
  const upperArmR = ensureBone('upperArmR', shoulderR);
  const forearmR = ensureBone('forearmR', upperArmR);
  const handR = ensureBone('handR', forearmR);

  // Leg chains
  const thighL = ensureBone('thighL', hips);
  const shinL = ensureBone('shinL', thighL);
  const bootL = ensureBone('bootL', shinL);

  const thighR = ensureBone('thighR', hips);
  const shinR = ensureBone('shinR', thighR);
  const bootR = ensureBone('bootR', shinR);

  // Jetpack & optional flame meshes
  const jetpack = ensureBone('jetpack', chest);
  const jetpackFlameL = findByAliases(index, BONE_ALIASES.jetpackFlameL, new Set()) || null;
  const jetpackFlameR = findByAliases(index, BONE_ALIASES.jetpackFlameR, new Set()) || null;

  // Socket validator/creator (does NOT mark bone pivots as consumed unless matching socket alias)
  const ensureSocket = (name, defaultParent, allowBoneReuse = false) => {
    const existing = findByAliases(index, SOCKET_ALIASES[name], allowBoneReuse ? new Set() : usedBones);
    if (existing) {
      // Check canonical clearance rules for grapple & weapon sockets
      const mustBeLeft = name === 'SOCKET_Grapple_Launcher' || name === 'SOCKET_Grapple_Anchor';
      const mustBeRight = name === 'SOCKET_Weapon_R';
      const okLeft = !mustBeLeft || !isDescendantOf(existing, shoulderR);
      const okRight = !mustBeRight || !isDescendantOf(existing, shoulderL);
      if (okLeft && okRight) {
        sockets[name] = existing;
        return existing;
      }
    }
    const baseOffset = DEFAULT_SOCKET_OFFSETS[name] || [0, 0, 0];
    const offsetZ = forwardSign === 1 ? -baseOffset[2] : baseOffset[2];
    const s = createPivot(name, defaultParent, [baseOffset[0], baseOffset[1], offsetZ]);
    sockets[name] = s;
    generatedPivots.push(name);
    return s;
  };

  // Cameras
  const cam1PParent = head || root;
  const SOCKET_Cam_1P_Eye = ensureSocket('SOCKET_Cam_1P_Eye', cam1PParent, true);
  const SOCKET_Cam_3P_RightShoulder = ensureSocket('SOCKET_Cam_3P_RightShoulder', root, true);
  const SOCKET_Cam_3P_LeftShoulder = ensureSocket('SOCKET_Cam_3P_LeftShoulder', root, true);

  // Left-arm Grapple sockets (STRICTLY on LEFT forearm, clear of right gun hand!)
  const SOCKET_Grapple_Launcher = ensureSocket('SOCKET_Grapple_Launcher', forearmL, true);
  const SOCKET_Grapple_Anchor = ensureSocket('SOCKET_Grapple_Anchor', forearmL, true);

  // Right-hand Weapon socket (STRICTLY on RIGHT hand!)
  const SOCKET_Weapon_R = ensureSocket('SOCKET_Weapon_R', handR, true);

  // Jetpack Nozzles
  const SOCKET_Jetpack_Nozzle_L = ensureSocket('SOCKET_Jetpack_Nozzle_L', jetpack, true);
  const SOCKET_Jetpack_Nozzle_R = ensureSocket('SOCKET_Jetpack_Nozzle_R', jetpack, true);

  // Tactical Slate Hold (KESTREL-9 wrist mount on LEFT forearm!)
  const SOCKET_TacticalSlate_Hold = ensureSocket('SOCKET_TacticalSlate_Hold', forearmL, true);

  // Weapon muzzle socket
  const muzzleFound = findByAliases(index, BONE_ALIASES.muzzleR, new Set());
  const muzzleR = muzzleFound || createPivot(
    'muzzleR',
    SOCKET_Weapon_R,
    [0, DEFAULT_BONE_OFFSETS.muzzleR[1], forwardSign === 1 ? -DEFAULT_BONE_OFFSETS.muzzleR[2] : DEFAULT_BONE_OFFSETS.muzzleR[2]]
  );
  if (!muzzleFound) generatedPivots.push('muzzleR');
  bones.muzzleR = muzzleR;

  // Enforce rest-pose cache (allocated once at rig creation -> zero-GC during animation!)
  const restPos = Object.create(null);
  const restQuat = Object.create(null);
  const restEuler = Object.create(null);
  const restScale = Object.create(null);
  const restStore = { restPos, restQuat, restEuler, restScale };

  for (let i = 0; i < HUMANOID_BONE_NAMES.length; i++) {
    const key = HUMANOID_BONE_NAMES[i];
    if (bones[key]) cacheRestTransform(restStore, key, bones[key]);
  }
  if (jetpackFlameL) cacheRestTransform(restStore, 'jetpackFlameL', jetpackFlameL);
  if (jetpackFlameR) cacheRestTransform(restStore, 'jetpackFlameR', jetpackFlameR);

  // Also cache any nozzle child flame mesh for automatic thruster scaling
  const nozzleChildL = jetpackFlameL || (SOCKET_Jetpack_Nozzle_L.children.length > 0 ? SOCKET_Jetpack_Nozzle_L.children[0] : null);
  const nozzleChildR = jetpackFlameR || (SOCKET_Jetpack_Nozzle_R.children.length > 0 ? SOCKET_Jetpack_Nozzle_R.children[0] : null);
  if (nozzleChildL && !restScale.nozzleFlameL) restScale.nozzleFlameL = nozzleChildL.scale.clone();
  if (nozzleChildR && !restScale.nozzleFlameR) restScale.nozzleFlameR = nozzleChildR.scale.clone();

  // Verify grapple / weapon arm separation invariant
  const isLeftGrappleClear =
    !isDescendantOf(SOCKET_Grapple_Launcher, shoulderR) &&
    !isDescendantOf(SOCKET_Grapple_Anchor, shoulderR) &&
    !isDescendantOf(SOCKET_Weapon_R, shoulderL);

  // Measure actual rest-pose arm geometry (handles both T/A-pose hanging rigs
  // AND pre-bent tactical rigs like models-characters.js!)
  root.updateMatrixWorld(true);
  const _pTmpA = new THREE.Vector3();
  const _pTmpB = new THREE.Vector3();
  const _qTmpParent = new THREE.Quaternion();

  const leftArmRestAxisLocal = new THREE.Vector3(0, -1, 0);
  const grappleTargetRef = SOCKET_Grapple_Anchor || SOCKET_Grapple_Launcher || handL;
  if (upperArmL && grappleTargetRef && isDescendantOf(grappleTargetRef, upperArmL)) {
    upperArmL.getWorldPosition(_pTmpA);
    grappleTargetRef.getWorldPosition(_pTmpB);
    _pTmpB.sub(_pTmpA);
    if (_pTmpB.lengthSq() > 0.0004) {
      if (upperArmL.parent) {
        upperArmL.parent.getWorldQuaternion(_qTmpParent).invert();
        _pTmpB.applyQuaternion(_qTmpParent);
      }
      leftArmRestAxisLocal.copy(_pTmpB).normalize();
    }
  }

  let isPreBentWeaponArm = false;
  if (upperArmR && SOCKET_Weapon_R && isDescendantOf(SOCKET_Weapon_R, upperArmR)) {
    upperArmR.getWorldPosition(_pTmpA);
    SOCKET_Weapon_R.getWorldPosition(_pTmpB);
    _pTmpB.sub(_pTmpA);
    // In root space, if hand is already forward by >0.14m relative to shoulder, arm is pre-bent forward
    const forwardVec = new THREE.Vector3(0, 0, forwardSign).applyQuaternion(root.getWorldQuaternion(_qTmpParent));
    if (_pTmpB.dot(forwardVec) > 0.14) {
      isPreBentWeaponArm = true;
    }
  }

  const rig = {
    root,
    forwardSign,
    isPreBentWeaponArm,
    leftArmRestAxisLocal,
    bones,
    sockets,
    restPos,
    restQuat,
    restEuler,
    restScale,
    generatedPivots,
    isLeftGrappleClear,

    // Direct named bone references (ergonomic zero-overhead access)
    hips,
    spine,
    chest,
    head,
    shoulderL,
    shoulderR,
    upperArmL,
    upperArmR,
    forearmL,
    forearmR,
    handL,
    handR,
    thighL,
    thighR,
    shinL,
    shinR,
    bootL,
    bootR,
    jetpack,
    jetpackFlameL: nozzleChildL,
    jetpackFlameR: nozzleChildR,
    muzzleR,

    // Direct named socket references
    SOCKET_Cam_1P_Eye,
    SOCKET_Cam_3P_RightShoulder,
    SOCKET_Cam_3P_LeftShoulder,
    SOCKET_Grapple_Launcher,
    SOCKET_Grapple_Anchor,
    SOCKET_Weapon_R,
    SOCKET_Jetpack_Nozzle_L,
    SOCKET_Jetpack_Nozzle_R,
    SOCKET_TacticalSlate_Hold,

    // Back-compat aliases matching 1.1 Universal Contracts/types.md
    leftWristSocket: SOCKET_Grapple_Anchor,
    rightHandSocket: SOCKET_Weapon_R,
    muzzleSocket: muzzleR,
    cameraPivot: SOCKET_Cam_1P_Eye,

    /**
     * Zero-GC reset of every bone back to its cached rest pose.
     */
    resetToRestPose() {
      for (let i = 0; i < HUMANOID_BONE_NAMES.length; i++) {
        const key = HUMANOID_BONE_NAMES[i];
        const b = bones[key];
        if (!b) continue;
        b.position.copy(restPos[key]);
        b.quaternion.copy(restQuat[key]);
        b.scale.copy(restScale[key]);
      }
    },

    /**
     * Zero-GC world-space position lookup for any canonical socket name.
     * @param {string} socketName
     * @param {THREE.Vector3} outVec
     * @returns {THREE.Vector3}
     */
    getSocketWorldPosition(socketName, outVec) {
      const s = sockets[socketName] || bones[socketName] || root;
      root.updateMatrixWorld(true);
      return s.getWorldPosition(outVec);
    },

    /**
     * Mounts a weapon Object3D strictly onto SOCKET_Weapon_R (right gun hand)
     * and updates rig.muzzleR / rig.muzzleSocket if the weapon defines one.
     * @param {THREE.Object3D | null} weaponObj
     * @returns {THREE.Object3D} Active muzzle socket
     */
    attachWeapon(weaponObj) {
      // Remove any previously mounted weapon flagged by us (leaves generated muzzle pivot safe)
      for (let i = SOCKET_Weapon_R.children.length - 1; i >= 0; i--) {
        const child = SOCKET_Weapon_R.children[i];
        if (child.userData && child.userData.isMountedWeapon) {
          SOCKET_Weapon_R.remove(child);
        }
      }

      if (!weaponObj) {
        rig.muzzleR = bones.muzzleR;
        rig.muzzleSocket = bones.muzzleR;
        return bones.muzzleR;
      }

      weaponObj.userData.isMountedWeapon = true;
      weaponObj.position.set(0, 0, 0);
      weaponObj.rotation.set(0, 0, 0);
      SOCKET_Weapon_R.add(weaponObj);

      const weaponMuzzle =
        weaponObj.getObjectByName('muzzleSocket') ||
        weaponObj.getObjectByName('muzzleR') ||
        weaponObj.getObjectByName('SOCKET_Muzzle_R') ||
        weaponObj.getObjectByName('muzzle');

      if (weaponMuzzle) {
        rig.muzzleR = weaponMuzzle;
        rig.muzzleSocket = weaponMuzzle;
        bones.muzzleR = weaponMuzzle;
        cacheRestTransform(restStore, 'muzzleR', weaponMuzzle);
      }
      return rig.muzzleR;
    },
  };

  root.userData.humanoidRig = rig;
  return rig;
}
