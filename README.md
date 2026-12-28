# Space Attack 3JS

A stylized WebGL2 sci-fi space shooter built with **Three.js (v0.170.0, bundled locally — zero CDN dependencies)**, procedural Web Audio SFX, and zero-install browser play.

**Play Live:** https://andrewberger2.github.io/space-attack-3js/

## Features
- **Walkable Friendly Carrier** (`Vanguard Aegis-Class`) with 4 launch pads, Armory resupply bay, Friendly Core, and repairing Hyperdrive (`0% → 100%` jump to Neutral Space).
- **Flying Multi-Variant Enemy Motherships** (`Dread-Carrier`, `Obsidian Rail-Cruiser`, `Crimson Hive-Barge`) holding distant stand-off orbits (`285–360 m`) and deploying Raiders & `Syndicate Dart` fighters straight from their hangars until destroyed.
- **Star Wars Battlefront II-Style Starfighter Flight (`Viper-Mk4`):** Forward-only throttle (`W`/`S`), roll/bank carving (`A`/`D`), `Shift` afterburner boost, mouse aim-steering, ship-locked Mach-diamond exhaust plumes, wingtip contrails, and a `100`-pt Power Triangle (`Speed ↔ Shields ↔ Nose Cannons`).
- **9 Balanced Regular-Named Weapons:** `Pistol`, `Assault Rifle`, `Shotgun`, `SMG`, `Sniper Rifle`, `Railgun`, `Minigun`, `Heavy Revolver`, `Plasma Cutter` — with **GTA-style 9-slice Weapon Wheel** (`B` / `Alt` / `MMB` / Scroll, `0.28×` slow-mo), **optical `RMB` Sniper/Railgun Scope**, brass shell casings, muzzle smoke, recoil patterns, and `1P` viewmodels.
- **Pathfinder Left-Wrist Grapple (`F` Hold):** Grapple hulls, asteroids, and trusses while firing your right-hand gun simultaneously.
- **Mechanical Magnetic Boots:** Smoothly adhere to walls, ramps, ceilings, asteroids, and moving Dreadnought hulls.
- **`M-4 "Limpet"` Remote Detonators (`G`):** Throw/stick to hulls, ping through walls (`P`), and trigger instant **`DETONATE`** or **`DETONATE ALL`** inside the **`KESTREL-9` Tactical Slate (`Tab`)**.
- **Smart AI Squad (`KNOX-1`, `LYRA-2`, `ORIN-3`)** with live roles, callouts, and `KESTREL-9` orders.
- **Zero-File Procedural Web Audio** (10 distinct gun voices, EVA helmet low-pass muffle, jetpack thrust, mothership reactor hum, turbine roar, Limpet chirp/boom).
- **Complete Design & Technical Bible:** `1.10 Full Game Bible/1.10.1 Space Attack Complete Design & Technical Bible.md`.

## Controls
| Key | Action |
| :--- | :--- |
| `WASD` | Move / Throttle (`W` Up, `S` Brake, `A/D` Roll in ship) |
| `Mouse` | Aim / Steer |
| `LMB` | Fire (works mid-grapple!) |
| `RMB` | Hold ADS / Optical Sniper Scope |
| `F` | **Hold** Left-Wrist Grappling Hook (`55 m`) |
| `G` | Throw `M-4 "Limpet"` Remote Detonator |
| `P` | Ping All Planted Explosives (`6 s`, through walls) |
| `B` / `Alt` / `MMB` / `Scroll` | GTA-Style Radial Weapon Wheel (`0.28×` slow-mo) |
| `1`–`9` | Switch Weapons Directly |
| `Q` | Deploy Tactical Gadget |
| `Space` / `Ctrl` / `C` | Jump · Jetpack · Crouch-Slide |
| `Shift` | Sprint / Boost / Afterburner |
| `E` | Board / Exit `Viper-Mk4` |
| `V` | Toggle `3P` / `1P` Camera |
| `H` | Swap `3P` Shoulder |
| `Z` | Toggle EVA `ASSIST` / `DRIFT` |
| `R` | Reload |
| `M` | Mute Audio |
| `Tab` | Open `KESTREL-9` Tactical Slate |
| `Esc` | Pause |

## Run Locally
Double-click `Play Space Attack.bat` (built-in Windows PowerShell static server — opens `http://localhost:8080/` with zero installs).
