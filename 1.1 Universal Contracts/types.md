# Space Attack 3JS — Cross-Agent Interface Contract (`types.md`)

> Plain JavaScript ES modules only (no TypeScript syntax in `.js` files).  
> Every import uses explicit relative paths with `.js` extension.

---

## 1. Universal Contracts (`1.1 Universal Contracts/`)

### Imports available from `constants.js`
- `THREE_CONFIG`, `GRAPHICS_PRESETS`, `QUALITY_BUDGETS`
- `WORLD` (`hangar`, `launchPads`, `armory`, `friendlyCorePos`, `hyperdriveRingPos`, `hangarCovers`, `enemyMothershipAnchor`, `grappleAnchors`, `interiorGrapplePoints`, `playerSpawn`)
- `PALETTE` (`vanguard`, `bots`, `syndicate`, `space`, `ui`)
- `DIMENSIONS` (`player`, `enemySoldier`, `viperMk4`, `syndicateDart`, `friendlyMothership`, `enemyMothership`, `limpet`)
- `CAMERA` (`onFootTpsRight`, `onFootTpsLeft`, `onFootFps`, `shipTps`, `shipFps`, `smoothFactorPos`, `smoothFactorShoulder`, `collisionMargin`, `pitchMinRad`, `pitchMaxRad`, `defaultMouseSensitivity`)
- `WEAPONS` (array of 9), `WEAPONS_BY_ID` (includes all 9 + `ship_front_gun`), `SHIP_FRONT_GUN`, `DEFAULT_LOADOUT`
- `LIMPET` (`rawDamage: 650`, `coreDamage: 975`, `shieldDamage: 910`, `blastRadius: 12`, `safeWarningRadius: 8.5`, `armChirpSec: 0.75`, `fuseDurationSec: 3.0`, `maxCarry: 4`, `defuseHp: 45`)
- `SHIP_POWER` (`TOTAL_POINTS: 100`, `MIN: 10`, `MAX: 80`, `presets[]`), `computeShipStats(pSpd, pShd, pGun)`
- `PLAYER_PHYSICS` (walk `6.8`, sprint `10.8`, jump `7.2`, gravity `18`, jetpack refill `9.0/s` after `1.15s` delay, EVA max `18`, boost `1.65x`, grapple `55m`)
- `MATCH`, `WAVES`, `SQUAD_BOTS`, `ENEMY_TYPES`
- `GADGETS`, `GADGETS_BY_ID`
- `KEYS`, `SLATE_BRAND` (`'KESTREL-9'`), `SLATE_TABS`

### Imports available from `event-bus.js`
- `eventBus`: `.on(event, fn) => unsubscribe`, `.once(event, fn) => unsubscribe`, `.off(event, fn)`, `.emit(event, payload)`, `.clear(event?)`
- `EVENTS`: canonical event name map
- `createInitialGameState()`: fresh mutable game state object

---

## 2. Standard `THREE.Group` Socket Names (Modeler ↔ Rigger ↔ Mechanics ↔ VFX)

All models face **`+Z` local** OR explicitly expose `userData.forwardAxis` — **canonical convention: rig root rotates so `-Z` is world forward matching the camera.**
Inside character/ship groups, attach these exact child `Object3D` names so `rigger`, `game-mechanics`, and `visualizer` can look them up with `group.getObjectByName(...)`:

### Vanguard Pilot & Squad Bots (`createCharacterRig(options)`)
- `root` (`THREE.Group`) — feet sit at local `y = 0`
- `torso` — upper body pitch/lean node
- `head` — visor/helmet (tracks aim pitch)
- `armL` / `leftWristSocket` — grapple launcher anchor `[-0.26, 1.05, 0.24]` (emitter origin for tether beam!)
- `armR` / `rightHandSocket` — weapon mount `[0.26, 0.98, 0.24]`
- `muzzleSocket` — child of active weapon mesh (tracer/flash spawn point)
- `jetpackL`, `jetpackR` — twin thruster nozzle glow anchors
- `legL`, `legR` — stride swing pivots
- `cameraPivot` — eye height anchor (`y = 1.66`)

### `Viper-Mk4` Fighter (`createViperShip(options)`)
- `root` (`THREE.Group`) — centered on hull
- `cockpitSeat` — 1P camera mount `[0, 1.38, -0.55]`
- `muzzleLeft`, `muzzleRight` — twin front cannon origins
- `thrusterL`, `thrusterR` — engine glow plumes (scaled by throttle & boost)
- `shieldBubble` — translucent hex sphere toggled on hit / power shift

### `Syndicate Dart` (`createSyndicateDart()`)
- `root`, `muzzleSocket`, `thrusterC`, `shieldBubble`

### `Friendly Mothership` (`createFriendlyHangar()`)
- `hangarRoot` — floor at `y = 0`, `X ∈ [-19, 19]`, `Z ∈ [-22, 22]`, gate open at `Z = +22`
- `armoryStation` — at `[0, 0, -18.5]`
- `friendlyCore` — at `[0, 3.2, -32]` (pulsing cyan crystal/reactor)
- `hyperdriveRing` — at `[0, 4.0, -44]` (rotates faster as `hyperdrivePct` climbs!)
- `pad_1`, `pad_2`, `pad_3`, `pad_4` — launch pad anchors matching `WORLD.launchPads`

### `Enemy Mothership` (`createEnemyMothership()`)
- `mothershipRoot` — placed at `WORLD.enemyMothershipAnchor` (`[0, 14, 155]`)
- `gen_fl`, `gen_fr`, `gen_al`, `gen_ar` — 4 destructible shield generators (`userData: { targetType: 'shield_gen', genId, hp, maxHp }`)
- `enemyCore` — glowing magenta/crimson reactor (`userData: { targetType: 'enemy_core', hp, maxHp }`)
- `enemyShieldDome` — translucent magenta outer barrier (visible while `shieldGensRemaining > 0`)
- `turret_0` .. `turret_3` — point-defense turrets

### `M-4 "Limpet"` (`createLimpetMesh()`)
- `limpetRoot` (`0.36 × 0.36 × 0.18 m`)
- `ledRing` — pulsing warning ring (amber → rapid crimson before detonation)

---

## 3. Expected Module Exports by Subagent

| Subagent | Path | Primary Exports |
|---|---|---|
| **Modeler** | `2.0 Assets/Models/index.js` | `createCharacterModel`, `createEnemySoldierModel`, `createWeaponModel`, `createViperModel`, `createSyndicateDartModel`, `createFriendlyHangar`, `createEnemyMothership`, `createLimpetModel`, `createAsteroidModel`, `createSpaceEnvModels` |
| **Rigger** | `2.0 Assets/Rigs/index.js` | `createCharacterRig`, `updateCharacterAnim`, `createShipRig`, `updateShipAnim`, `attachWeaponToRig` |
| **Spec Limiter** | `5.0 QA/perf-budgets.js` | `applyGraphicsPreset`, `createPerfMonitor`, `enforceBudget`, `disposeObject3D` |
| **Quality Control** | `5.0 QA/validators.js` | `runContractChecks`, `verifyWeaponBalance`, `verifyPowerTriangle` |
| **Game Mechanics** | `3.0 Core/index.js` | `createGameSimulation(context)` → `{ update(dt, input), reset(), startMatch(), setPower(s,sh,g), setLoadout(slot,id), setGadget(id), setSquadOrder(id,order), getSnapshot(), getDebugEntities() }` |
| **Visualizer** | `4.0 Presentation/index.js` | `createPresentation(container, state)` → `{ renderer, scene, camera, sync(simSnapshot, dt), resize(), dispose() }`, `createAudioSystem()`, `createHudController(rootEl, state)` |
| **Thinker** | `6.0 Design Review/review.md` | Gameplay feel notes, TTK matrix, edge-case checklist, tuning recommendations |
| **Implementer** | `index.html`, `main.js` | App boot, import map, pointer lock, `requestAnimationFrame` loop, camera controller (`tps`/`fps`, `H` swap, `V` toggle) |

---

## 4. Key `eventBus` Payload Shapes

```js
// combat:projectileHit
{ targetType: 'soldier'|'dart'|'turret'|'shield_gen'|'enemy_core'|'friendly_core'|'limpet'|'world',
  targetId: string, pos: [x,y,z], normal: [x,y,z], damage: number, isCrit: boolean, isShield: boolean }

// limpet:planted
{ id: string, pos: [x,y,z], normal: [x,y,z], targetType: string, targetId: string, owner: 'player'|'bot'|'enemy' }

// ship:powerChanged
{ pSpd: number, pShd: number, pGun: number, maxSpeed: number, boostSpeed: number,
  maxHull: number, maxShield: number, gunMult: number, gunDamage: number,
  gunRawDps: number, gunCoreDps: number }

// camera:modeChanged / camera:shoulderSwapped
{ mode: 'tps'|'fps' } / { side: 'right'|'left' }

// squad:orderChanged
{ botId: 'knox_1'|'lyra_2'|'orin_3', order: 'DEFEND'|'DOGFIGHT'|'ESCORT'|'BOARD' }

// vfx:explosion
{ pos: [x,y,z], radius: number, color: string, kind: 'spark'|'limpet'|'ship'|'core'|'emp' }
```

---

## 5. Mathematical Balance Proof (Verified)

| Weapon | Damage | RPS | Raw Burst DPS | Core Mult | Core Burst DPS |
|---|---:|---:|---:|---:|---:|
| **`SHIP_FRONT_GUN` @ `P_gun = 10`** | 6.60 | 4.5 | 29.7 | 0.5× | **14.85** |
| **`SHIP_FRONT_GUN` @ `P_gun = 33`** | 10.35 | 4.5 | 46.56 | 0.5× | **23.28** |
| **`SHIP_FRONT_GUN` @ `P_gun = 80` (MAX)** | 18.00 | 4.5 | **81.0** | 0.5× | **40.50** |
| **`Sentinel-9` (Weakest Pistol)** | 22.00 | 4.6 | **101.2** | 1.4× | **141.68** |
| **`M-4 "Limpet"` (Per Charge)** | 650 | — | — | 1.5× | **975 burst** |

`40.50 (MAX Ship Gun Core DPS) << 141.68 (Weakest Pistol Core Burst DPS)` — invariant holds with a **3.5× margin**!
