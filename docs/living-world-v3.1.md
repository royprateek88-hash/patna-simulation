# Living World V3.1 performance investigation

Work is local on `feature/vehicle-collisions`. The benchmark uses Playwright Chromium with Metal on this Mac, local map and model files, Balanced at 1280 × 720, device scale 1, simulator seed 77 and traffic setting 48. No preset, density, weather simulation, shadow resolution or adaptive scaling policy was changed. A configured traffic setting is distinct from the number of active vehicles across the full map.

**Release status — blocked.** The candidate misses the driving and walking frame-pacing targets. No production or maintenance change was made. See the ordinary browser results below. Do not use the fixed camera throughput as gameplay FPS.

## Host isolation limitation

The recorded series predate the strict process-tree monitor. The original monitor looked for Node test commands. It detected contention in all six final drives. In the [first retry](benchmarks/v3.1/retry.jsonl) two controls with no detected overlap yielded 109.38 FPS and a 33.91 FPS median low. All three candidate runs overlapped other commands. A [second retry](benchmarks/v3.1/retryB.jsonl) had three candidates with zero flagged commands but one-minute starting host loads between 13.30 and 19.50 and multiple active Chromium processes observed immediately afterward. Those three runs had medians of 41.22 FPS and 3.24 FPS low. The fourth, flagged run had a 1,005 ms frame. These series cannot establish a controlled comparison. The updated monitor refused to start after 240 s and 420 s waits because another Chromium instance remained active. No isolated release benchmark is available.

## Reproduction

Run from the project root. The patch reconstructs the original uncommitted V3 runtime from this revision in a temporary directory. Keep the current tools for both variants. A uses that source directory. B uses the working tree.

```sh
export PATNA_BASE="$(mktemp -d)"
cp -R src "$PATNA_BASE/"
patch -s -E -p1 -d "$PATNA_BASE" < docs/benchmarks/v3.1/v3-source.patch
CHECK_HOST=1 node tools/living-pacing.mjs
STRICT_HOST=1 QUIET_WAIT=420 node tools/living-pacing.mjs drive 35 77 48 clear 15 > /tmp/patna-drive.jsonl
node tools/living-pacing.mjs trace 900 77 > /tmp/patna-trace.jsonl
node tools/living-summary.mjs /tmp/patna-drive.jsonl /tmp/patna-trace.jsonl
DETAIL=1 ORDER=AB node tools/world-ab.mjs 900 77 marine-drive
PROFILE=1 ORDER=AB node tools/living-pacing.mjs drive 35 77 48 clear 15
ORDER=B node tools/living-pacing.mjs walk 60 193 96 monsoon 21
ORDER=B node tools/living-pacing.mjs stationary 60 193 96 monsoon 21
```

The default interleaving is ABBAAB. The current runner waits up to `QUIET_WAIT` seconds before each trial, samples competing headless Chromium process trees every two seconds, and records overlap and host load. Strict mode refuses to start with another browser still active. Check that every completed trial has zero overlap, since a competing process can start mid-run. A zero overlap count cannot rule out unrelated GPU or system work. The summary prints all trials and any subset with zero detected overlap. Run serially on AC power with other browser tests stopped.

The trace warms for 120 frames and follows a fixed camera yaw sequence with 60 Hz simulation steps in afternoon monsoon. It measures throughput. The ordinary gameplay loop uses wall time and real keyboard input on Marine Drive in clear afternoon weather. Small steering, traffic and distance differences are expected on that drive. Frame intervals include missed presentation opportunities. The 1% low is 1000 divided by the mean of the slowest ceil(N / 100) intervals in milliseconds. Medians are across runs, without trimming individual frames. GPU timer samples, CPU submission time and nested component durations overlap. Do not sum them. Startup includes local route fulfilment and loading. Resource response completion does not measure CPU decode. Allocation sampling and WebGL wrappers are opt-in because they perturb timings. Heap deltas without a collection are sensitive to GC phase.

## Regression commands

```sh
for t in living-world-check living-v2-check living-v3-check living-budget-check living-routes living-drive-route living-sweep-check living-contact-check living-crew-check living-player-check living-world-integration impact-check
do
  node "tools/$t.mjs" || exit 1
done
node tools/living-crew-check.mjs --medical
CYCLES=3 PRESET=balanced node tools/district-stress.mjs
node tools/living-world-city.mjs 120 marine-drive 77 clear 15
```

## Navigation

The directed oracle solved 1,523 of 1,523 reachable queries and rejected all 1,062 graph-unreachable queries. Of the successful routes, 890 needed multiple turns and 755 covered over a kilometre in straight-line distance. The oracle independently checks ordering and reachability on the generated edges. It cannot detect missing real-world roads. The 914 sampled open non-bike paths exclude residential pool slots and closed loops.

The offline inventory in [living-routes.jsonl](benchmarks/v3.1/living-routes.jsonl) records IDs, distances, grade and heading evidence for all 314 isolated paths. Six had no sampled neighbour within 12 m, 59 had only direction, class, carriageway or elevation conflicts, 241 showed a gap, short approach or parallel alignment, and eight had potentially missed joins. The last group contains IDs 41, 50, 326, 412, 441, 454, 487 and 554. These are geometric classifications. Legal access, mapping omissions and actual road intent need independent corroboration. No roads were joined from proximity alone.

The failed approach on Link 1206596811 had 810 rejected footprint checks and a through vehicle frozen 4.60 m away at a nominal speed of 11.97 m/s. The fixture only advanced the responder. Advancing through traffic every tick, with the responder as an obstacle, let all 12 controlled approaches finish. The test now requires every approach to finish. The original blocked result is retained in [ramp.jsonl](benchmarks/v3.1/ramp.jsonl).

## Scheduling and correctness

A fixed set of seven background jobs coalesces repeated requests. The producer owns the live work, so a cancelled request cannot hold a tile or actor in a queued closure. Service deadlines span one to eight display frames. Urgent work and overdue jobs can exceed the soft allowance. The fixed-step loop retains its three-step catch-up cap. Immediate reactions, player controls, collision resolution and foreground dispatch are synchronous. Existing worker decode and transfer, tile fallbacks, predictive loading, eviction hysteresis and incremental uploads remain active.

The navigation cache reuses reverse reachability between consecutive incoming portal positions, including cycles back onto the destination. Closures and congestion remain dynamic. The cache does not retain a temporary route failure. The obstacle index builds conservative local lists per tick in stable input order and falls back to the full list when full. Sleeping wrecks stay in the collision index and remain eligible for recovery.

## Measured subsystem costs

[Fixed trace](benchmarks/v3.1/trace.jsonl) medians across three runs per version. All six trials detected another test command on the host. The frame and timing data are useful for locating work, with limited confidence for small differences.

| 900 measured frames per run | V3 | V3.1 |
|---|---:|---:|
| FPS | 111.19 | 113.10 |
| 1% low FPS | 63.74 | 63.11 |
| p95 / p99 ms | 11.6 / 15.0 | 11.1 / 14.1 |
| Main thread task ms per frame | 8.724 | 8.631 |
| GPU timer ms per sampled frame | 9.087 | 8.651 |
| Renderer submission ms | 5.737 | 5.698 |
| Crowd update ms | 0.947 | 0.964 |
| Traffic update ms | 0.858 | 0.759 |
| Scene transform traversal ms | 0.506 | 0.505 |
| Pedestrian animation ms | 0.424 | 0.426 |
| Shadow pass ms | 0.427 | 0.404 |
| Leader lookup ms | 0.238 | 0.194 |
| Living World update ms | 0.113 | 0.124 |
| Traffic matrix preparation ms | 0.104 | 0.105 |
| Player physics ms | 0.090 | 0.087 |
| Traffic footprint checks ms | 0.133 | 0.086 |
| Chunk manager ms | 0.054 | 0.054 |
| Event ticking ms | 0.004 | 0.004 |
| Traced GC ms per 900 frames | 43.42 | 39.32 |
| Mean calls / triangles | 768 / 2,751,143 | 768 / 2,751,143 |

The traffic broad phase is the clearest CPU improvement in this trace. The trace did not exercise frequent routing or damaging impacts. Timer granularity makes very small costs noisy. The fixed camera test does not measure wall-clock driving responsiveness.

A separate [instrumented real-time drive](benchmarks/v3.1/timing.jsonl) used `PROFILE=timing ORDER=AB node tools/living-pacing.mjs drive 35 77 48 clear 15`. One trial per version, both contended. Submission dominated at 8.38 to 7.29 ms per frame including 1.19 to 1.06 ms of shadows. Traffic took 1.09 to 0.88 ms, crowd 0.92 to 0.88 ms, scenery 0.195 to 0.113 ms, AI 0.155 to 0.147 ms, player update 0.110 to 0.104 ms including collision 0.033 to 0.029 ms, and JS audio update 0.053 to 0.048 ms. Native mixer cost is unmeasured. The slowest V3 frame at 31.6 s took 222.7 ms including 136.8 ms in submission and 1.0 ms of GC overlap. The slowest V3.1 frame at 14.3 s took 177.6 ms including 129.5 ms in submission, 24.3 ms of that in shadows, 14.0 ms in traffic, 11.8 ms in crowd and 1.0 ms GC overlap. Neither showed a shader status read stall. The simultaneous slowdown in multiple systems leaves scheduling contention and driver backpressure as possibilities. A renderer wrapper cannot distinguish driver waits from CPU scheduling.

[Initial allocation sampling](benchmarks/v3.1/profile.jsonl) attributed about 428 MB of estimated allocation volume to the ground ring scan over 35 s. After switching to an interleaved Int8Array, it dropped out of the [top 18 sites](benchmarks/v3.1/profile2.jsonl). Lead searches remained prominent. These are statistical samples of allocations including reclaimed objects. Later changes skip the interior of an already-filled square on movement, retaining the exact update order for invalidated and partially filled squares. Daylight off-camera vehicles with dedicated shadow casters can use their existing shadow-only path on Balanced. This preserves the caster and includes extra bounds for contacts and interpolation. Wet roads and night lighting retain full submissions.

## Controlled checks and scope

The fast-wreck sweep intersects separating-axis time intervals for translation of oriented hulls at the current attitude, then delegates the impact to the existing contact solver. It uses up to three impact iterations, with endpoint contacts still enabled. It covers indexed traffic against the currently advanced body. It is not full rotating, simultaneous-body CCD or a sweep against static scenery. The player's existing 0.32 m motion subdivisions remain. The browser check detected one contact between disjoint endpoints, rejected a stacked road, checked sleep and wake, and compared 35,703 ground samples against the full scan including invalidation and jumps.

[Streaming stress](benchmarks/v3.1/stress.json) exercised three controlled round trips with one failed request, 125 delays and 159 evictions. All 12 stops recovered with finite surface queries. At the repeated return point, collected heap measured 404.20, 404.25 and 404.32 MiB. External storage stayed at 902.41 MiB, geometry count 2,186, textures 528 and listeners 93. This isolates the streamer with artificial jumps and explicit collections. NPC updates and audio playback were inactive. Across 177 worker observations the mean download and decode time was 190.9 ms including artificial delays, followed by 4.96 ms mean geometry preparation and 77.6 ms maximum on the worker. These durations are off the render thread.

The controlled integration checks include police citation, medical arrival, crew return, passenger boarding, identity restoration, night rain driving and walking, vehicle momentum, elevation, damage, suspension and bounded debris expiry. The [accelerated city run](benchmarks/v3.1/accelerated.jsonl) used 120 simulated seconds with intermittent rendering. It recorded 45,267 decisions and 22 violations, with zero crashes, pursuits or boardings. The separate 1,800-second logic fixture uses a small synthetic world. Neither establishes long-duration gameplay stability.

## Ordinary browser loop on Apple M4

All 35-second drives use the same acceleration and steering controller. The original [three drives](benchmarks/v3.1/initial.jsonl) before overlap monitoring had medians of 63.11 FPS, 22.24 FPS low, 19.7 ms p95 and 28.2 ms p99. Their host conditions were different. The [intermediate trial](benchmarks/v3.1/comparison.jsonl) covered the scheduler, routing cache, allocation and grid work. [Final interleaving](benchmarks/v3.1/final.jsonl) includes the ground overlap, daytime culling and sweep changes. Every trial in those two series detected competing test commands. No failed or slow trial was removed.

| Series | FPS | 1% low | p95 ms | p99 ms | Median of worst frames ms |
|---|---:|---:|---:|---:|---:|
| Intermediate control | 60.63 | 18.58 | 20.3 | 28.1 | 144.0 |
| Intermediate candidate | 59.39 | 15.72 | 20.0 | 30.5 | 123.3 |
| Final control | 57.69 | 10.77 | 20.5 | 38.5 | 205.4 |
| Final candidate | 54.87 | 7.43 | 24.0 | 62.0 | 329.2 |
| Junction walk, single run | 58.80 | 20.65 | 21.7 | 31.0 | 228.1 |
| Marine Drive stationary, single run | 58.39 | 24.35 | 24.4 | 33.7 | 82.2 |

The final candidate drove a median 369.6 m with zero missing core frames. Its worst individual interval was 494.3 ms. That run had five intervals over 250 ms after the first five seconds. These are genuine misses. Without the timing probes enabled for this run, attributing that particular interval to any single subsystem would be speculative. The unchanged adaptive preset finished at scale 1.0 or about 0.92 depending on pressure. The trace had zero drawing buffer drift. The wall-clock runs share the viewport and preset but cannot be treated as locked internal resolution.

The [walk](benchmarks/v3.1/walk.jsonl) and [stationary](benchmarks/v3.1/stationary.jsonl) samples used seed 193, 21:00 monsoon and traffic 96 for 60 seconds each. Walking covered 69.49 m on foot. Neither run missed core tiles. The samples recorded one and 41 violations respectively and no natural emergency intervention. Uncollected heap grew by 117.0 and 80.6 MiB respectively. Ten-second samples include active people, identity counts, asset counts and the current render scale. These short measurements cannot establish bounded lifetime growth.

## Startup and instrumentation

The [V3](benchmarks/v3.1/detail.jsonl) and [candidate](benchmarks/v3.1/detailB.jsonl) detailed runs recorded 11.64 and 11.58 s to capture readiness. Prewarm took 2.38 and 2.55 s including 0.69 and 0.89 s asynchronous compile time. Startup texture subimage calls took 985 and 954 ms on the calling thread. Program status log queries took 643 and 626 ms. Buffer creation took 27 and 41 ms. The same 900 measured frames used 18.8 and 32.7 ms cumulative texture subimage call time and 39.2 and 55.8 ms buffer subdata call time. These individual diagnostic runs include instrumentation overhead. They do not isolate GPU execution of an upload. The F8 inspector's JS presentation method averaged about 0.004 ms with the [panel visible](benchmarks/v3.1/panel.jsonl), versus about 0.002 ms hidden. Compositing, native audio, GPU skinning and the full cost of debug and tracing hooks are not independently attributable from these probes.

## Remaining release gates

The ordinary loop still fails the pacing targets. The 15, 30 and 60 minute real-time sessions depend on stable shorter measurements and remain pending. The candidate has not established live crash or pursuit responsiveness, bounded lifetime audio nodes, or leak-free NPC and physics lifetimes during extended district transitions. Foreground route search remains synchronous. The warmed graph used 618 cache hits, 0.1 ms p99 and 8.8 ms peak across the 2,585 directed cases. The outlier needs investigation before placing a hard bound on foreground planning. No quality preset or traffic setting was reduced to pass the checks.

## Files for this iteration

Runtime changes are in `src/core/collision.js`, `src/core/frame-budget.js`, `src/core/obstacle-grid.js`, `src/gameplay/player.js`, `src/main.js`, `src/realmap/ground-detail.js`, `src/sim/dispatch.js`, `src/sim/living-world.js`, `src/sim/navigation.js`, `src/stream/chunks.js`, `src/stream/street-tiles.js`, `src/vehicles/sweep.js` and `src/vehicles/traffic.js`.

Test and measurement changes are in `tools/district-stress.mjs`, `tools/isolated-roads.mjs`, `tools/living-budget-check.mjs`, `tools/living-drive-route.mjs`, `tools/living-pacing.mjs`, `tools/living-realtime.mjs`, `tools/living-routes.mjs`, `tools/living-summary.mjs`, `tools/living-sweep-check.mjs` and `tools/world-ab.mjs`.

The supporting files are this report and the [evidence directory](benchmarks/v3.1/). The source patch was round-trip checked against the pre-edit snapshot. The browser checks and logic tests are recorded in [browser-checks.txt](benchmarks/v3.1/browser-checks.txt) and [checks.txt](benchmarks/v3.1/checks.txt).
