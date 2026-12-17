# Bullet 350 Model (`assets/models/bikes/Bullet350.glb`)

Procedural 1990s–2010s cast-iron Indian Bullet 350 motorcycle for Story Chapter 1 ("Mama ji's Bullet") and traffic LOD use, built in headless Node using Three.js geometries, `sharp` procedural PBR textures, and `@gltf-transform/core` + Draco/WebP compression.

Notice that bikes in `assets/models/bikes/` (`YBR125.glb`, `Pulsar135LS.glb`) do **not** use a `hi/` subfolder—each bike `.glb` stores both the close-up player detail meshes and the `far_*` reduced traffic LOD meshes in one file, consumed by [`roadBike`](../../src/vehicles/road-bike.js). `Bullet350.glb` follows that exact convention.

## How to Rebuild

From the repository root:

```sh
node tools/assets/build-bullet.mjs
```

Requires `tools/node_modules` (`npm install` in `tools/`). Outputs `assets/models/bikes/Bullet350.glb` (~233 KB).

### Interactive Preview

Start a local server from the repo root and open `tools/bullet-preview.html`:

```sh
python -m http.server 5338 --bind 127.0.0.1
```

Open `http://127.0.0.1:5338/tools/bullet-preview.html` (supports view presets, `primary` paint tint swatches, Detailed vs. `far_` LOD toggle, steering angle slider, and wheel spin).

## Dimensions & Rider Mounts

Metres, `+Y` up, `+Z` forward, `+X` left, origin on the ground centered between axles:

| Metric | Value | Notes |
| --- | --- | --- |
| Wheelbase (`base`) | `1.39 m` | Front axle `z = +0.695`, rear axle `z = -0.695` (matches `Classic350` in `src/vehicles/bike-specs.js`) |
| Overall length | `~2.14 m` | Rear fender/mudflap `z ≈ -1.07` to front tyre `z ≈ +1.03` |
| Width (handlebars) | `~0.81 m` | Grips centered at `x = ±0.334`, bar-ends to `±0.405` |
| Seat height | `~0.80 m` | Rider saddle pocket `y ≈ 0.799` (`z = -0.245`), pillion pad `y ≈ 0.839` (`z = -0.485`) |
| Overall height | `~1.20 m` | Nacelle/clocks `~1.09 m`, handlebar/mirrors `~1.20 m` |
| Steering pivot (`fork`) | `0.455 m` | Steering neck pivot Z for `commuter_fork` |
| Front wheel (`wheel0`) | `R = 0.331 m` | 19" wire-spoked rim + 3.25-19 ribbed tyre, origin `(0, 0.331, 0.695)` |
| Rear wheel (`wheel1`) | `R = 0.325 m` | 18" wire-spoked rim + 3.50-18 ribbed tyre + 42T sprocket, origin `(0, 0.325, -0.695)` |
| Rider mounts | `hip: 0.892`, `bar: [0.334, 1.079, 0.206]`, `ankle: [0.216, 0.394, 0.018]` | Matches existing `Classic350` entry in `src/vehicles/bike-specs.js` |

## Node Tree & Triangle Counts

Totals reported by `node tools/assets/build-bullet.mjs`:
- **Detailed (near)**: **15,130 triangles** (14,934 rendered in preview without duplicate shared counting; well within the 30,000-triangle check in `tools/commuter-check.mjs` and ~15k `ASSET-PROMPTS.md` budget)
- **Traffic (`far_`)**: **8,022 triangles**

Top-level GLTF scene children:

- **Steering group** (parented under `commuter_fork` by `roadBike`, offset by `-fit.fork`):
  - `cowl` / `far_cowl` (`1,108` / `528` tris) — headlamp nacelle (casquette), peaked chrome visor, twin tiger-eye pilot lamps, twin analogue clocks (`dial_face`).
  - `head` (`380` tris, shared near/far) — fluted 7" round glass headlamp lens (`headlamp_glass_lens`).
  - `bars` / `far_bars` (`2,106` / `992` tris) — telescopic fork sliders/stanchions, accordion rubber gaiters, wide swept handlebar, grips, levers, mirrors, front `number_plate`, plus child nodes `indicator_l_front` & `indicator_r_front` (`90` / `30` tris each, `indicator_amber`).
  - `guard` / `far_guard` (`576` / `224` tris) — deep-valanced front mudguard (`primary`) and tubular chrome stays.
- **Chassis / Frame group**:
  - `tank` / `far_tank` (`984` / `404` tris) — teardrop fuel tank (`primary`), conformal gold Madras pinstripe & `"BULLET"` flank decals (`tank_decal`, `alphaMode: MASK`), ribbed rubber knee pads, Monza chrome cap.
  - `panels` / `far_panels` (`468` / `468` tris) — rounded side toolboxes (`primary`) with chrome locks and central air-filter housing.
  - `body` / `far_body` (`5,588` / `3,178` tris) — double-cradle frame, slanted cast-iron cylinder barrel/head with alloy rocker covers and twin chrome pushrod tubes, primary chaincase & gearbox, carburettor, kick-start lever, rider & pillion footpegs, sculpted long sprung saddle (`seat_leather`) with chrome helper springs and rear pillion grab rail, header + peashooter silencer, twin rear coil-over shocks, deep rear mudguard (`primary`) + mudflap, chain guard, saree guard, crash guard, side/centre stands, rear `number_plate`, tail lamp pod, plus child nodes `indicator_l_rear` & `indicator_r_rear` (`90` / `30` tris each, `indicator_amber`).
  - `tail` (`168` tris, shared near/far) — round ruby tail/brake lamp lens (`glass_tail_red`).
- **Wheels** (local origin at wheel centre, spin about `+X`):
  - `wheel0` / `far_wheel0` (`1,568` / `796` tris) at `(0, 0.331, 0.695)` — 19" 36-spoke wheel (`12` spokes in `far_`), drum brake backing plate, ribbed tyre.
  - `wheel1` / `far_wheel1` (`1,704` / `884` tris) at `(0, 0.325, -0.695)` — 18" 36-spoke wheel (`12` spokes in `far_`), drum brake + 42T sprocket, ribbed tyre.

## Integration Steps (for `src/` Integrator)

Do **not** modify `src/` until ready to wire Story Chapter 1 / `Classic350`:

1. **`src/vehicles/bike-specs.js`** (`Classic350`, lines 40–49):
   Add `model: 'Bullet350'` and `fork: 0.455` to the `Classic350` entry (keep existing `base: 1.39`, `hip: 0.892`, `bar: [0.334, 1.079, 0.206]`, `ankle: [0.216, 0.394, 0.018]`, `pitch: 0.126` — `Bullet350.glb` was built to these exact coordinates).
   - Once `model: 'Bullet350'` is present, `src/core/assets.js` (`loadStreetKit`, lines 784–816) automatically loads `assets/models/bikes/Bullet350.glb` and passes it to `roadBike(source, rider, id, far)`.
2. **`src/vehicles/road-bike.js`**:
   - **Number plates** (`lines 48–56`): `roadBike` calls `addPlates(root, pivot, fit, 0, 0)` and places `registrationBack` at `(0, 0.695, (-0.966 * fit.base) / 1.29)` and `registrationFront` at `(0, 0.778, 0.134)`. For `Bullet350` (`id === 'Classic350'`), either align `registrationBack` to `(0, 0.562, -1.013)` (`rotation.set(0.24, Math.PI, 0)`) and `registrationFront` to `(0, 0.728, 0.585 - fit.fork)` (`rotation.x = -0.35`), **or** flag the GLB's `number_plate` material with `o.material.userData.registration = true` inside `roadBike` and skip `addPlates` for `Classic350` so `assignPlates()` writes the HSRP number directly onto the model's existing `number_plate` meshes.
   - **Paint tinting (`primary`)**: `Bullet350.glb` uses an untextured white-base material named `primary` on the tank, front/rear fenders, headlamp casquette, and side toolbox lids. Inside `roadBike`'s mesh traversal (`lines 27–32`), if `o.material.name === 'primary'`, set `o.material.userData.paint = true` (and optionally default Mama ji's Chapter 1 Bullet to deep black `0x15171b` or maroon `0x5c1419` when untinted).
3. **`src/core/assets.js`**:
   - `VARIANTS.bike` (`line 40`) already includes `...Object.keys(bikes)` (`Classic350`).
   - `prepVehicle` (`line 194`) already matches `Bullet` via `/Motorbike|Activa|Bullet/.test(node.name)` and `Object.hasOwn(bikes, ...)`.
   - `commuter-check.mjs` (`tools/commuter-check.mjs` lines 106–109): add `'Classic350'` alongside `'SplendorPlus', 'Pulsar150', 'YBR125'` once `model: 'Bullet350'` is enabled.

## Suggested `CREDITS.md` Line

```markdown
- The classic Indian Bullet 350 (`assets/models/bikes/Bullet350.glb`) is an original procedural model built for this project by `tools/assets/build-bullet.mjs` using Three.js geometry and `sharp`-generated textures.
```
