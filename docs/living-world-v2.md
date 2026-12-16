# Living world V2

Use `?debug&ai=1&autostart&loc=marine-drive&q=balanced&mode=custom&hour=18&traffic=48&simSeed=77`. The [original system audit and integration contract](living-world.md) describe ownership. The controller runs inside the mapped world's existing fixed step. Compact retains its own behaviour. No runtime API, inference server or additional library is required.

## What changed

**Patrol and observation.** V1's narrow patrol coverage and brief observation opportunities made encounters rare. Caution previously affected a driver even without a witness. Treating the lane planner's preferred speed as an enforcement threshold also produced misleading measurements on slow roads. During V2 development one rainy station run had 28,334 nearby samples and no speeding observations. These are repeated samples, not distinct drivers. Low traffic speed can legitimately produce no pursuits.

V2 prioritises under-served busy lanes, checks active patrols and staffed posts, and allows a continuing speed violation to enter view. A merge is evaluated on crossing into the receiving lane. The game thresholds in minds.js are approximations. They are not a surveyed inventory of Patna speed limits. Patrols use distance, road level, orientation and the existing reachability test. Instantaneous offences cannot be witnessed retroactively. Assignment checks travel cost and remaining road. A pursuit is counted on dispatch to a witnessed moving target, before interception. It can lead to escape, surrender, a crew walking over and a citation, or a failed intercept. The ambient fleet is separate from the player's wanted system. No target number of chases, event timer or injected crime drives these decisions.

**Contact and recovery.** Traffic retains its clearance margin and uses the shared vehicle contact solver for actual overlap. A closing margin rejection can startle a driver. It cannot publish an injury. The solver reports contact position and normal, closing speed, mass, impulse and slip. The damage gate requires closing speed of at least 3.5 m/s and an impulse-derived velocity change of at least 2 m/s for either body. Medical response starts at 5.8 m/s, or 3.8 m/s for a pair involving a motorcycle. These are gameplay rules. Nearby reports can coalesce, so contact counts and crash reports differ. Damage affects speed. A displaced vehicle can stop, return when aligned after clearance, or be removed outside view. Ordinary traffic still uses lane motion and a skid state between contacts. Full rigid dynamics, independent tyres and towing remain incomplete. See the integration contract before combining physics branches.

**Population.** A citizen receives a stable key, traits, occupation, shift, home and work anchors, hunger, fatigue, social demand, limited relationships and recent experiences. Anchors are inferred from the initial position, road, shop or sidewalk. The environment hour and needs influence goals, route preference, pace and curb stops. A custom fixed hour does not exercise a full daily cycle. The cache holds up to 2,048 minds. Up to 128 recent affected vehicle trips can resume for 15 simulation minutes near the original location on slot reuse. Dormant districts update aggregate home, work and travel demand every 20 seconds. This does not conserve each trip across the entire city. Closing the page discards memory.

**Navigation and response.** Bounded A* searches directed transfers between mapped lanes. Responder vehicles follow the existing detailed road curves and interpolate transfers. Grade checks reject stacked roads. Delays, temporary closures and parallel detours modify cost and availability. Disconnected destinations can fail. Ordinary cars still follow the existing lane and lane-change controllers. Pedestrians use local sidewalk choices. Arbitrary door-to-door routing across all residential streets, reserved parking and a unified pedestrian and vehicle planner remain open.

Two visible patrol vehicles and one medical vehicle share the foreground budget. Beyond 400 m a one-second corridor simulation can dispatch a regional unit and hand the scene back on approach. Regional clearances are aggregate outcomes. They do not demonstrate a visible rescue. The scene history retains 64 completions with reason codes. The active pool holds 16 reports. Unobserved, cancelled, escaped, expired and resolved reports are counted separately. V1 retained insufficient information to reconstruct the exact causes of its 25 expirations. A pre-tuning Marine Drive run had nine failures to route to a scene and three medical availability failures. This motivated regional service, route checks and explicit failure accounting.

**Interactions.** Existing crowd rigs walk between accessible vehicle and scene positions, use conversation or treatment poses, and walk back. Auto passengers approach, lower into the vehicle, switch to an instanced seat and walk away after drop-off. A controlled test can establish these state transitions, but cannot establish visual quality. Full hand-to-door IK, articulated ambulance doors, continuous seat transitions and bespoke shop interactions remain incomplete.

## Repeatable checks

Run from the repository root with the existing Chromium tooling. These checks set up specific conditions, so their events must stay separate from spontaneous encounters.

```sh
for check in living-world-check living-v2-check living-contact-check living-world-integration living-crew-check living-map-check district-stress living-player-check local-walk-check impact-check city-police-check duty-check
do
  node "tools/$check.mjs" || exit 1
done
node tools/living-crew-check.mjs --medical
```

The stationary runner uses 60 simulation steps per second, renders once per simulated second and yields periodically. It uses a stationary player, no input and no event injection. These are accelerated simulations. They do not measure real-time frame pacing or a full hour of continuously rendered gameplay.

```sh
node tools/living-world-city.mjs 1800 marine-drive 77 clear 18
node tools/living-world-city.mjs 1800 patna-junction 193 monsoon 21
node tools/living-world-city.mjs 3600 marine-drive 193 monsoon 21
node tools/living-world-city.mjs 3600 patna-junction 77 clear 18
```

The baseline was a local source snapshot. Rebuild it in an empty temporary directory with the included patch. The benchmark serves both snapshots from disk using the same assets.

```sh
export PATNA_BASE="$(mktemp -d)"
git archive 142a226 src | tar -x -C "$PATNA_BASE"
patch -s -d "$PATNA_BASE" -p1 < docs/benchmarks/living-v1.patch
node tools/world-ab.mjs 600 77 marine-drive
node tools/world-ab.mjs 600 77 patna-junction
node tools/district-gameplay-profile.mjs balanced --cruise --frames=600
```

## Stationary results after coverage correction

Each location used seed 77 for clear weather at 18:00 and 193 for monsoon at 21:00. The two durations use different conditions at each location, so this is not an isolated weather or seed comparison. Each run used Balanced, traffic setting 48 and 960 × 540. Some accelerated runs overlapped on the same host. Browser scheduling, streaming and adaptive budgets can change outcomes even with the same input seed.

| Location | Minutes | Seed | Near misses | Physical callbacks | Damaging | Crash reports | Violations | Pursuits | Citations | Resolved | Expired | Mean / peak AI ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Marine Drive | 30 | 77 | 53 | 230 | 32 | 15 | 625 | 1 | 0 | 9 | 7 | 0.060 / 3.4 |
| Marine Drive | 60 | 193 | 26 | 962 | 11 | 7 | 730 | 13 | 9 | 11 | 9 | 0.039 / 3.3 |
| Patna Junction | 30 | 193 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0.033 / 1.9 |
| Patna Junction | 60 | 77 | 28 | 57 | 36 | 26 | 6 | 0 | 0 | 18 | 8 | 0.036 / 1.9 |

All four runs ended with zero player wanted level. NPCs made their own decisions with no controls or synthetic incidents. The 38 resolutions include 28 regional clearances, nine citations and one locally secured scene. No visible rescue, escape, passenger transfer or completed inter-road responder transfer was recorded. The rainy station sample recorded zero speeding observations. On Marine Drive, 1,182 of 1,355 violation reports were unsignalled merges. This imbalance and the lack of natural fares need further investigation. The engine groups nearby reports, and physical callback counts can include repeated contact.

The regional fleet originally stopped indexing roads once the 48th unit was allocated. This left later roads inaccessible to reserves. Road indexing now continues at 12 paths per second, and a reserve can enter a long corridor from a grade-checked feeder. Tests cover road 62, a feeder, and handover to foreground simulation. The earlier Marine Drive 30-minute run logged seven coverage failures. The fresh run logged one, with a different set of incidents. That difference alone cannot quantify the fix.

Across the final four samples, 24 reports expired. Reasons were six unavailable patrols, seven missing scene routes, three unavailable medical units, three blocked crew approaches, three outside regional coverage, one blocked intercept and one evasive driver. Another 1,217 reports lacked a witness and 125 were cancelled, mostly from target unloading. Those are not resolutions. Unloading still interrupts longer journeys. The graph test indexed 851 roads and 731 directed transfers, and planned a two-turn trip via Ashok Rajpath with endpoints about 7.77 km apart. All 1,127 foreground route searches in the natural runs failed. Same-lane response and regional dispatch still worked. Real connected multi-road response remains unverified.

## Controlled and input tests

The overlap fixture measured 13 m/s closing speed, a 16,595 N·s impulse and 13.28 m/s maximum velocity change. It also verified that protective proximity alone did not create an emergency. Separate crew fixtures verified a citation and a medical intervention, each with one exit, arrival and return. These use injected test conditions. The integration check exercised sidewalk unloading and identity restoration, speed observation and boarding. Synthetic tests covered detours, disconnection, incident buckets, schedules, obstruction reopening and independent AI activity over 108,000 ticks. The existing local walk, impact, city police and duty checks passed.

With traffic set to 96 in nighttime monsoon, the input test drove 17.17 m, stopped and walked 3.07 m. The first transfer recovered to the seat after clearance changed with zero car drift. The second attempt completed. Both used the ordinary interaction key. This verifies recovery in one case. It does not establish that every street or door is accessible.


## Matched browser comparison

[Machine-readable samples](benchmarks/living-v2.json) include individual trials, peak frame timings, GC overlap, GPU samples, initial high-load trials excluded from the comparison, and the final stationary results. Each location ran V1, V2, V2, V1 sequentially in isolated contexts of the same browser. Each trial used seed 77, Balanced, traffic setting 48, monsoon at 15:00, 1280 × 720, 120 warm-up frames and 600 measured frames with a fixed-step camera yaw sweep. The camera origin matched within each location, with zero resolution drift. Identical configured density can yield different active counts as trips evolve. OS activity was not locked.

Each number is the mean of two trial statistics. Low 1% is the reciprocal of mean duration of the slowest 1% of frames, expressed as FPS. Heap is the change in CDP used JS heap over the trial and GC is total traced major and minor GC duration. The stationary browser heap samples are quantised and cannot rule out leaks.

| Site | Version | FPS | Low 1% | p95 ms | p99 ms | Worst ms | Heap Δ MiB | GC ms | GPU ms | Vehicles | People |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| marine-drive | V1 | 120.03 | 99.39 | 9.10 | 9.60 | 11.00 | 22.37 | 29.47 | 7.97 | 185.08 | 99.44 |
| marine-drive | V2 | 105.49 | 50.05 | 15.15 | 19.50 | 30.50 | 13.35 | 31.67 | 8.78 | 183.91 | 99.44 |
| patna-junction | V1 | 118.36 | 88.98 | 9.65 | 10.60 | 11.70 | 5.99 | 42.36 | 8.61 | 124.09 | 484.02 |
| patna-junction | V2 | 119.59 | 93.97 | 9.40 | 10.20 | 11.35 | 8.88 | 36.98 | 8.72 | 123.92 | 484.02 |

Mean elapsed milliseconds per measured frame follow. Timings overlap. Dispatch and scheduling sit inside AI, room checks inside movement, and rig animation inside crowd. GPU queries sample every eighth frame asynchronously. Zero callback time can indicate no measurable collision in a short window. Physics measures the player update. NPC contact solving is included in traffic. Renderer submission can include driver stalls.

| Site | Version | AI | Dispatch | Scheduling | Traffic | Room | Contact callback | Player | Crowd | Animation | Chunks | Tiles | Traffic matrices | Render submission |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| marine-drive | V1 | 0.072 | 0.036 | 0.033 | 0.682 | 0.123 | 0.000 | 0.078 | 0.916 | 0.412 | 0.043 | 0.005 | 0.090 | 4.694 |
| marine-drive | V2 | 0.110 | 0.053 | 0.050 | 0.829 | 0.138 | 0.000 | 0.093 | 1.070 | 0.474 | 0.058 | 0.008 | 0.106 | 6.197 |
| patna-junction | V1 | 0.067 | 0.032 | 0.032 | 0.501 | 0.102 | 0.000 | 0.102 | 1.656 | 0.512 | 0.049 | 0.006 | 0.037 | 4.255 |
| patna-junction | V2 | 0.078 | 0.032 | 0.042 | 0.503 | 0.099 | 0.000 | 0.107 | 1.656 | 0.492 | 0.048 | 0.007 | 0.039 | 4.179 |

The Marine Drive comparison regressed, especially the slowest frames. One V2 frame took 46 ms with 39.6 ms inside renderer submission and no traced main-thread GC overlap. Its other trial peaked at 15 ms. The highest V2 AI time in the eight comparison trials was 0.6 ms, dominated by dispatch. The stationary tests peaked at 3.4 ms. Neither isolates the original 5.9 ms spike, which had no matching call trace. A pre-correction soak under host pressure also saw an 11.7 ms AI peak. Renderer timing includes waits and does not prove which GPU or browser operation stalled. The first high-load comparisons were excluded from averages and retained in the JSON. No density, render scale or quality settings were reduced for V2.

The separate normal-entry monsoon cruise on Apple M4 ran 600 frames per location. Marine Drive drove 34.27 m at 113.47 FPS, 44.09 FPS low 1%, p95 12.7 ms and p99 20.1 ms. Patna Junction walked 6.33 m at 113.82 FPS, 48 FPS low 1%, p95 13.6 ms and p99 16.1 ms. Both reported zero missing surfaces, scale 1 and no page errors. Both failed the strict 60 FPS target. These are short input runs on one host. Low-end performance, continuous rendered hour-long play and unrestricted cross-city journeys remain unverified.

The district stress test moved camera and actor anchors independently between four positions. It injected an HTTP 503 and delayed 42 requests. All four checkpoints retained walkable surfaces with zero reported gaps. This tests streaming recovery through controlled relocation, not a continuous drive between districts.
