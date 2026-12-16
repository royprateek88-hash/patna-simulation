# Living World V3 reliability audit

This is an incremental branch implementation. Production configuration, maintenance mode, graphics presets and configured density are unchanged. See [V2](living-world-v2.md) and [measurement records](benchmarks/v3/measurements.json). All game decisions are local. The only browser automation dependency is the existing development setup.

## What failed

The V2 figure of 1,127 failed searches counted fallback requests. Same-lane responders and some adjacent units bypassed the planner entirely. Repeated attempts for the same incident inflated the number of distinct failures. V2 also used the start of an overlap between traffic paths as an intersection, omitted many mapped ramps, ignored endpoint joins, and truncated search after 192 visits. It could request the current position of a moving target even when the target would be far beyond it at arrival.

A replay against the preserved V2 source at Marine Drive, seed 193, 21:00 monsoon, 600 simulated seconds, recorded 22 failures. Eleven requested the other carriageway, nine requested an adjacent lane and two a passed point on the same road. Example adjacent lane request started at metre 619.39 for a goal at 613.41. Going backwards there would be wrong. The original 1,127 searches do not have individual traces, so this sample cannot reconstruct every cause.

## Road graph and motion

The world frame uses X north, Z east, Y elevation and metres along each directed lane. Decoded bridge links already use world coordinates. The traffic adapter reuses heights and direction flags, excludes foot-only links, preserves the existing lane IDs and vehicle allocations, and adds transit paths without extra spawn budgets. A retained 4 m cell index is unnecessary. Traffic exports nearby endpoints while its existing temporary index is alive. The navigation layer projects conflict centres onto the receiving lane, checks heading, vertical separation, approach and departure lengths, and rejects duplicate transfers. A mainline connector requires a mapped main-road join. Bidirectional connectors use opposite left-hand offsets. The existing street importer handles one-way reversals. These checks do not reconstruct missing OSM turn restrictions.

The coarse graph propagates latest reachable positions backwards from a destination. A bounded cache holds up to 24 destination entries. Detailed forward search ranks portal arrivals by travel time and a distance lower bound. Each edge has a fixed entry position. A lower cost at that edge dominates previous arrivals. Temporary blocks and queue costs are evaluated separately, so a closure does not permanently sever the topology. Four paths are warmed per step. Search itself is synchronous. Dispatch backs off after failed assignment and replans when blocked or when the target changes roads. Patrol and ambulance controllers follow cubic transfers, checking clearance as they advance. Same-lane planning now enters the counters. Parallel changes and road turns have separate counters in the final build.

| Mapped directed graph test | V2 | V3 |
|---|---:|---:|
| Stable open vehicle paths in audit | 850 | 914 |
| Outgoing edges across all paths | 730 | 1,085 |
| Mainline exits by lane | 0 / 0 / 0 / 1 | 10 / 16 / 13 / 23 |
| Isolated paths | 379 | 314 |
| Paths with no exit | 492 | 431 |
| Reachable plans found | 949 / 949 | 1,523 / 1,523 |
| Unreachable queries rejected | 977 / 977 | 1,062 / 1,062 |
| Multi-turn plans | 503 | 890 |
| Plans spanning over 1 km | 453 | 755 |

The test visits every open, non-bike-only stable graph origin, samples destinations and independently propagates earliest reachable positions over the extracted edges. It validates the returned edge sequence and final direction. It excludes dynamic parallel manoeuvres from the oracle. No duplicate directed keys or invalid endpoint/elevation checks were observed. V3 mean planning latency was 0.009 ms, p95 and p99 about 0.1 ms and maximum 6.6 ms. Browser timer quantisation affects short samples. Sample sets differ because topology changed. This is a planner test on the generated graph, not a survey of every legal or reachable street in Patna. It cannot detect every missing or incorrect edge in the input.

A separate controlled movement test put responders 20 m before 12 mapped turns, then used production steering, footprint checks and no further position writes. Eleven entered the requested road and drove at least five metres beyond the transfer. Maximum displacement was 0.146 m per tick. The second approach to link 1206596811 failed. This test holds surrounding traffic fixed, so it does not establish a permanent obstruction. The fixture checks for both police and medical successes and a bound on step displacement. It does not require every attempt to succeed. Reaching a destination after a long multi-district drive remains unproven.

## Physical behaviour and integration

Traffic continues to use its existing lane controller. Acceleration uses variant tyre data, axle loading, remaining friction during cornering, road wetness and damage. A damped body response models dive and roll. Colliding vehicles use the shared contact patch and mass calculation. Nearby car, bus and truck wrecks within 160 m can enter the player's rigid-body solver, including angular impulse, suspension points, tyre slip, hull contact and potential rollover. Traffic updates its lane coordinate after displacement. Bikes, autos and distant wrecks retain a reduced response. Routine lane driving is not a full rigid-body drivetrain. Swept high-speed collision detection, free debris for every part, arbitrary vehicle rollover coverage and full wheel damage remain open.

The panel deformation and finish implementation was adapted from this repository's e09bf8c. It records local strikes, replays them on pooled meshes, and restores original geometry on repair. Front and wheel-area damage affect power, braking or steering. Lamp housings can fail. The standalone controller checks for an external mechanical state before applying its own wear model. No other branch was merged. The separate physics integration contract in the V1 notes still needs reconciliation before any future merge. In particular, keep a single contact publisher and single mechanical authority.

The controlled collision test separated a protective rejection, a minor touch and a damaging 13 m/s hit. It checked transferred momentum, opposite panel damage, a vertically separated vehicle, angular response of two promoted cars and suspension settling. The controlled crew tests verified a citation and a medical intervention through walk-out, arrival and return. The integration test deliberately supplied an eligible passenger and verified seat transfer. None of these count as spontaneous activity.

## People, streaming and outcomes

A short-approach commuter may select a connected workplace and follow the mapped turn under ordinary traffic clearance checks. A bounded in-session journal retains owner identity, model, damage records, current lane, schedule, route and fare. It advances at coarse intervals on stable roads, accounts for turns, queues and stops, and can offer the predicted position to a matching vehicle at respawn. Normal visibility and occupancy checks still apply. It cannot resume every slot. The journal holds 128 trips for up to 15 simulation minutes. Expiry, reaching the road boundary and a foreground arrival are distinct. A background boundary exit does not verify actual arrival at a named destination. Recycled residential slots, closed auto stands and transfers between page loads are outside this mechanism.

The pedestrian controller can continue across loaded pavement endpoints only after checking a short walkable segment, without replacing the road crossing safety logic. Shop interactions use patience, familiarity, urgency, aggression and hunger to select ordering, bargaining or disagreement using existing gestures. There is no new speech, bespoke hand animation, articulated auto door or general citywide pedestrian itinerary solver. Existing weather, shelter, crowd and horn systems remain in use.

The inspector distinguishes foreground outcomes and regional clearances. The historical total still includes both for V2 compatibility. Expired reports now classify route failure, shortage or timeout. Unloaded targets are cancellations. Occupancy failures can release a blocked responder for reassignment. The controlled district stress run recorded zero surface gaps at all four checkpoints with an injected 503 and 42 delayed requests. Its anchor relocations are separate from ordinary real-time movement.

## Accelerated replay

The ten-minute V3 replay used the same nominal location, time, density and seed as the V2 failure trace. It logged 121 violations, 108 unobserved reports, seven unloaded targets, three assignments, three crew interventions and three citations. Two reports expired for insufficient travel time. No crashes, medical interventions or fares occurred. All 25 searches produced a plan. Ten candidate evaluations exceeded the time available for the incident. The two actual transfers were parallel lane changes. There were no junction turns. A valid plan does not count as an arrival. The planner includes direct assignments now, so the V2 and V3 search counts have different denominators. The simulation recorded 0.071 ms mean AI time with a 10.8 ms peak.

## What happened without scripted incidents

* The first three real-time samples were development runs before the final rigid-body integration. The 180-second stationary sample yielded four pursuits, four citations and four crew returns. Its transfer counter did not yet distinguish parallel changes. The first drive covered three 400 m grid cells. The forecourt walk used seed 93, density 75, 16:00 monsoon and ordinary forward and reverse walking inputs. It stayed in one cell.
* The final 300-second stationary sample at 21:00 in monsoon with seed 193 and traffic 48 recorded two pursuits, two assignments, two responder arrivals, two citations and two crew returns. One report expired for unavailable patrols, seven were abandoned when the target unloaded and 61 lacked a witness. One transfer was a parallel change. Both pursued drivers received citations. Two of the three non-abandoned witnessed reports closed in the foreground. No regional clearances contributed. This is a small sample. The sample advanced 267.05 simulation seconds. At 42 ms the peak AI update exceeded the frame budget.
* The final repeat drive at 15:00 in clear weather with seed 77 and traffic 48 crossed five 400 m cells and covered 974 m. One damaging contact led to treatment during the drive. Both crews reached their interaction positions, one had returned and the scene had not yet closed. This is evidence of treatment, not of a completed response or of player-independent causation. The per-vehicle arrival metric requires a stationary unit inside 14 m. Medical crews may approach on foot from up to 18 m, so the crew and vehicle counters can differ.
* All five runs reported zero missing surfaces, no page errors and zero final player wanted level. No natural passenger boarding, foreground civilian journey completion or trip restoration was recorded. The two controlled route and persistence fixtures cannot prove the frequency of these behaviours. The observer's grid-cell count does not establish a complete journey between named districts. No hour-long real-time run or low-end device test was performed.

## Continuous real-time runs

These sessions use the normal game loop and Playwright key events. Simulation time can fall behind wall time during stalls. Distance is path length, including turns and walking back and forth. Scale is the game's final reported scale. All runs request Balanced at 1280 × 720. No quality or density overrides were added to the simulation. Existing automatic pacing remains enabled.

| Run | Wall s | Sim s | Metres | FPS | 1% low | p95 ms | p99 ms | Worst ms | Heap Δ MiB | Scale |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| drive90 | 90.00 | 78.28 | 241.68 | 44.00 | 2.18 | 28.40 | 168.30 | 1956.90 | 123.67 | 0.92 |
| walk90 | 90.01 | 87.37 | 93.70 | 54.06 | 6.04 | 26.70 | 54.60 | 947.70 | 226.44 | 0.92 |
| stationary180 | 180.01 | 177.63 | 0.00 | 57.96 | 17.17 | 23.30 | 29.10 | 810.50 | -281.36 | 0.92 |
| drive-repeat | 90.02 | 89.88 | 973.88 | 56.55 | 9.44 | 21.60 | 46.30 | 281.60 | 183.42 | 0.92 |
| stationary300 | 300.00 | 267.05 | 0.00 | 39.70 | 3.37 | 40.00 | 85.50 | 2825.20 | -205.67 | 0.92 |

## Matched camera traces

Each location used V2, V3, V3, V2 in that order. These are 600 measured frames per trial after 120 warm-up frames, seed 77, traffic setting 48, 15:00 monsoon, Balanced, identical camera origin and yaw sweep, no drawing buffer drift. Entries are means of the two trial statistics per version. Low 1% is 1000 divided by mean duration in ms of the slowest 1% of frames. The GPU query samples every eighth frame. Heap is CDP JS heap change without forced GC. GC is total traced major and minor collection duration per trial. Active counts may vary as simulated behaviour changes.

| Site | Version | FPS | 1% low | p95 ms | p99 ms | Heap Δ MiB | GC ms | GPU ms | Vehicles | People |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| marine-drive | V2 | 62.22 | 20.16 | 29.85 | 58.25 | 35.09 | 186.19 | 10.43 | 183.91 | 99.44 |
| marine-drive | V3 | 54.91 | 12.28 | 31.45 | 51.15 | 27.01 | 532.92 | 10.73 | 183.41 | 99.44 |
| patna-junction | V2 | 55.62 | 8.23 | 32.85 | 80.55 | 78.26 | 474.89 | 14.43 | 123.92 | 484.02 |
| patna-junction | V3 | 57.87 | 19.27 | 29.30 | 47.85 | 31.31 | 223.64 | 9.54 | 123.92 | 484.02 |

Mean elapsed ms per frame. Timings are nested. Navigation measures route searches, wreck motion includes promoted rigid bodies, and room checks include contact detection. A zero means no measurable time in that sample. It does not imply zero cost under a crash workload.

| Site | Version | AI | Dispatch | Routing | Traffic | Room checks | Wreck | Contact callback | Player physics | Crowd | Animation | Chunks | Tiles | Render submit |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| marine-drive | V2 | 0.1852 | 0.0976 | 0.0000 | 1.4334 | 0.2677 | 0.0000 | 0.0000 | 0.1545 | 1.8687 | 0.8172 | 0.1304 | 0.0223 | 10.2776 |
| marine-drive | V3 | 0.2610 | 0.1652 | 0.0000 | 1.6409 | 0.2443 | 0.0000 | 0.0000 | 0.1557 | 2.0816 | 0.9661 | 0.1091 | 0.1573 | 11.1437 |
| patna-junction | V2 | 0.2620 | 0.1516 | 0.0000 | 1.0974 | 0.1911 | 0.0000 | 0.0000 | 0.2363 | 3.4206 | 0.8758 | 0.1107 | 0.2005 | 8.8113 |
| patna-junction | V3 | 0.2087 | 0.1220 | 0.0040 | 1.0523 | 0.2030 | 0.0000 | 0.0000 | 0.1931 | 3.4305 | 0.9108 | 0.1090 | 0.0822 | 9.6758 |

## Frame pacing interpretation

The matched sweeps held the configured traffic, camera, graphics and weather settings constant. Other browser workloads ran on the same host. One-minute host load samples varied from about 17 to 125 across the trials. This prevents attribution of the timing differences to V3 alone. The comparison is therefore observational. Real-time runs used the existing adaptive renderer, which ended at about 0.92 scale. They are not locked-resolution benchmarks.

Marine Drive regressed in mean FPS and low 1% under this load. On the worst V3 sweep frame, 316.7 ms of 320.8 ms elapsed in renderer submission with no traced main-thread GC overlap. Submission includes driver waits. Another 135.2 ms frame spent only 12.6 ms in submission. Total traced GC time was also higher in V3 at Marine Drive. The earlier V2 50.05 FPS low 1% came from much lighter host load. The current numbers do not establish its exact cause. The final five-minute gameplay run reached a worst frame of 2.83 seconds. This misses the frame-pacing goal. Heap deltas include streaming, warm-up and collection, so neither positive nor negative deltas establish leak behaviour. Allocation-site profiling and isolated GPU and CPU retests remain open.

## Reproduction

Use the existing tools dependencies and Chromium installation from the project guide. A reproduction URL for the stationary run is `/?debug&autostart&mode=custom&loc=marine-drive&simSeed=193&traffic=48&weather=monsoon&hour=21&q=balanced`. The test harness also seeds browser randomness. Scheduling and streaming may change individual results.

```sh
base="$(mktemp -d)"
git archive 142a226 src | tar -x -C "$base"
patch -s -d "$base" -p1 <docs/benchmarks/v3/v2-source.patch
PATNA_BASE="$base" node tools/living-routes.mjs
PATNA_BASE="$base" node tools/living-world-city.mjs 600 marine-drive 193 monsoon 21 --trace
node tools/living-world-city.mjs 600 marine-drive 193 monsoon 21
for t in living-world-check living-v2-check living-v3-check living-routes living-drive-route living-contact-check living-crew-check living-world-integration living-player-check district-stress impact-check
do
  node "tools/$t.mjs" || exit 1
done
node tools/living-crew-check.mjs --medical
node tools/living-realtime.mjs stationary 180 193 48 monsoon 21
node tools/living-realtime.mjs walk 90 93 75 monsoon 16
node tools/living-realtime.mjs drive 90 77 48 clear 15
node tools/living-realtime.mjs stationary 300 193 48 monsoon 21
PATNA_BASE="$base" node tools/world-ab.mjs 600 77 marine-drive
PATNA_BASE="$base" node tools/world-ab.mjs 600 77 patna-junction
```

The V2 source fixture was verified by extracting the base and comparing the patched source tree with the pre-edit snapshot. Measurements retain initial and final runs separately. In the JSON, the initial camera-trace version A is V2 and B is V3. A preliminary contact test failed to load due to a duplicate function name during the damage integration. That error was corrected before the final passing test.
