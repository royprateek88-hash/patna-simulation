# Living world

The mapped city enables local AI by default. Compact retains its existing controller.
Append `&ai=1` to a game URL to see live decisions or use F8 with `?debug`.
The developer object is `window.__game.living` in debug and capture runs.
Use `?living=0` to disable the controller for comparison.

A reproducible start is `/?debug&ai=1&autostart&loc=marine-drive&q=balanced&mode=custom&hour=18&traffic=48`.

See [V3 reliability and measurements](living-world-v3.md) for the current implementation and [V2 architecture and verification](living-world-v2.md) for the previous baseline. The audit and results below describe the earlier V1 baseline. Physical integration notes at the end cover V2.

## V1 architecture audit and ownership

| Existing system | Integration |
| --- | --- |
| Fixed simulation in main.js | Run the world before traffic, after the point where player and walker obstacles are available. Pausing still pauses the simulation. |
| Traffic, mapped lane bridge and neighbourhood lanes | Keep the lane geometry, spatial buckets, bend speed, signal phases, queue solver, wheel steering and contact guards. Driver intentions adjust desired speed, gap, signal decisions and lane plans. |
| Physics and rendering | Contact at the movement solver's protective margin can start an incident. Collision checks on candidate lane changes and spawns cannot. Player wrecks also report. The existing rig, traffic instancing and vehicle renderer remain responsible for visuals. |
| Crowd, station, vendors and sidewalks | Existing path choice, sidewalk validation, crossing, shelter, flinch, chat and gaze controllers execute actions. Decisions can interrupt calm walkers. Crossing and combat have priority. |
| Police and audio | Ambient dispatch borrows the marked vehicle factory, reachability checks and positional sound. The player police pool, wanted state and mission logic remain separate. |
| Streaming | Stable district slots retain recent decisions in a bounded in-memory cache. Evicted traffic slots start a new trip identity. Events use coordinates, generation checks and deadlines. Existing street and chunk workers continue to own expensive map processing. |

## Decisions and consequences

The reactive selector in `src/sim/behaviour.js` runs guards for disabled vehicles, enforced stops, pedestrians, emergency traffic and nearby crashes. Lower-priority decisions use queue stress, perceived risk, personality and conditions. Walkers compare utilities for errands, calls, avoidance and watching. State transitions record time and memory. The traits are reproducible from the agent key. Existing traffic and crowd variation still affects the outcome.

The incident pool holds 16 records. Multiple reports near one event coalesce. Actual speeding, red-light crossings, tight merges and neighbourhood bike manoeuvres can be observed. Police check height and line of sight. A patrol can also discover continuing speeding. Unwitnessed violations expire. The player receives no wanted stars for them.

For contact, the closing velocity along the separating face must reach 5 m/s. At 8 m/s the dispatcher also requests medical help. A witness call accelerates dispatch. Nearby traffic slows, stopped drivers retain hazards and the emergency units use the same obstacle checks. A unit must reach the scene before recording an intervention. Deadlines release stale incidents and the inspector distinguishes resolutions and timeouts through the event counters.

## Costs and scope

- Two police vehicles, one medical vehicle, eight simultaneous fare jobs and 2,048 recently seen pedestrian identities are the upper bounds for these pools. Passenger seats use reserved instance capacity. A fare transfers the passenger template and mind, then attempts a sidewalk drop after a minimum ride. Recycling a vehicle releases its seat.
- Drivers and pedestrians have independent cursors. Each list admits 7, 13 or 20 decisions per step according to preset, device budget and measured cost. Target periods are roughly 0.19, 0.7 and 3.6 seconds. Incidents raise relevance. Motion and contact still run through their existing simulation LOD.
- Local observation uses the traffic grid, short bounded event and service lists and the existing sidewalk data. The AI reads mutable vehicle and pedestrian objects directly. No new worker, network service, model or runtime dependency was added. AI timing covers the central update including service movement. It excludes rendering, contact callbacks and work done later by existing motion systems.
- Active simulation follows streamed space. Outside it, bounded memory and deadlines persist during the session. There is no persistent citywide population database, full-day schedule or global routing graph for services. Vehicles follow mapped corridors. A blocked or unreachable responder can time out. The medical unit reuses a marked utility vehicle. Treatment and citations are state transitions. Fully animated medical crews, door-to-seat boarding and arbitrary parking-space navigation remain future work.
- The inspector samples nearest profiles, aggregate intentions, LOD counts, live incidents, patrols, rides, decisions per second, smoothed tick cost, peak and rendered FPS. The inspector is hidden during profiling.

## Reproduction

Run from the repository root with the existing Node and Playwright tooling.

```sh
node tools/living-world-check.mjs
node tools/living-world-integration.mjs
node tools/living-world-city.mjs 1800 marine-drive
node tools/living-world-city.mjs 45 patna-junction
node tools/city-police-check.mjs
node tools/duty-check.mjs
node tools/district-gameplay-profile.mjs balanced --cruise --frames=600
node tools/district-gameplay-profile.mjs balanced --cruise --frames=600 --without-ai
```

The first check uses a synthetic road with deterministic inputs and a 108,000-step scheduler soak. Integration deliberately places actors to check real browser perception, streaming, pursuit and seating. The stationary city check supplies no keys and no incidents. It advances 60 fixed steps per simulated second and requests one draw per second. Use the normal gameplay profiler to measure frame rate.

## Verification notes

The early no-input Marine Drive run advanced 1,800 simulated seconds in Chromium. It recorded 1,540,223 scheduled decisions, 30 contact incidents, four violations, three medical interventions, eight resolutions and 25 expirations. Peak concurrent incidents were five. The player remained at zero stars. No spontaneous pursuit occurred in this run. The count prompted a stricter normal-velocity test and ongoing speed observation. A subsequent 180-second run recorded one collision and four violations. A 45-second Junction sample recorded four violations and no pickups. These shorter runs do not establish a long-term rate.

The browser integration check evicts and reloads a real sidewalk cell, places a speeding vehicle ahead of a patrol and verifies that the officer detects it with no direct report. It checks that recycling the target cancels the pursuit, that a waiting person occupies a seat in an auto and that the seat is freed. Synthetic checks exercise medical response, bystanders, queue stress, bike clearance, pedestrian priority, ticket release and a completed fare. Existing city-police and duty checks passed. The long browser run predates final tuning and pool preallocation.

### Browser profiles

Chromium on Apple M4, 1280 × 720, Balanced, 15:00 monsoon, 600 frames of cruise input per location. Values are mean FPS and 95th percentile frame duration. The original baseline used commit `142a226`. The disabled comparison retains the integration hooks. Browser workloads were also running on the host during some samples. Traffic and distances varied. These single runs cannot isolate the AI cost or predict low-end laptop frame rates.

| Build | Marine Drive | Patna Junction |
| --- | --- | --- |
| Original | 120.2 FPS / 11.8 ms | 118.9 FPS / 12.8 ms |
| Initial AI integration | 119.6 FPS / 11.9 ms | 95.9 FPS / 19.3 ms |
| Later AI run under load | 59.8 FPS / 22.8 ms | 60.9 FPS / 23.7 ms |
| AI disabled on repeat | 60.2 FPS / 24.7 ms | 111.7 FPS / 14.1 ms |
| Preallocated responder fleet | 69.9 FPS / 24.4 ms | 60.1 FPS / 20.7 ms |

The final central update averaged 0.095 ms at marine-drive with a 5.9 ms peak and 0.087 ms at patna-junction with a 0.7 ms peak. Frame spikes remain. A stable 60 FPS on low-end hardware is unverified.

## V2 physical simulation interface

The Living World side accepts the version 1 contract proposed in `docs/physics-contract.md` on `feat/physics-core`. This checkout retains its own standalone solver until that integration is reviewed. No physics branch has been merged.

- The standalone changes to `vehicle-contact.js` and `PlayerVehicle.collide` predate the interface agreement. They pass the third argument to `resolveVehicles` directly as the living world. When combining the branches, use the physics implementation and pass `traffic.physics` instead. Keep a single forwarding path through `physics.mind = living` to prevent double reporting. The physics side owns pair deduplication and peak escalation.
- The two callback signatures remain `contact(a,b,point,normal,closing,impulse,ma,mb,slip)` and `nearMiss(a,b)`. The living world copies impact vectors. It owns the decision state, observation history and legacy `damageLevel`. Physics owns `v.mech`, mechanically disabled vehicles, lane-coordinate correction during wreck movement and physical obstacle publication.
- If available, the AI reads `v.mech.drivable` and `physics.obstaclesNear(x,z,r,out)`. It writes speed caps and a temporary routing obstruction. Keep power, brake, steering and tyres in the physical driver controller. During integration remove the standalone damage speed multiplier where the physical power reduction already applies.
- The standalone traffic step distinguishes its padded solver rejection from rigid contact. Replace its direct contact calls when integrating physics. Keep the event generation check, memory release on traffic slot eviction and crew access checks.
