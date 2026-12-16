# Driving stall investigation

This is the pre-fix investigation. See [shader warm-up results](warmup.md) for subsequent changes and validation.

## Status

The repeatable problem is frame pacing. The evidence narrows the worst recorded intervals to main-thread rendering and identifies two synchronous shader log reads. It does not establish the cause of every stall or prove a safe runtime fix. No gameplay, rendering, quality or simulation code was changed during this investigation. No before/after improvement or visual parity claim is being made.

The local checkpoint is `refs/checkpoints/vehicle-stalls-20261216` at `39208ac6519472ff2232daa47106ea66a06fc246`. It contains the full pre-diagnostic Git tree, including non-ignored untracked files. The original index and checkout were left in place. To recover a separate copy without changing the working tree, run the following from the project root.

```sh
recovery=$(mktemp -d)
git archive refs/checkpoints/vehicle-stalls-20261216 | tar -x -C "$recovery"
echo "$recovery"
```

## Normal driving

[Three baseline drives](base.jsonl) used the same 35-second Marine Drive steering controller, 1280 × 720, Balanced preset, traffic setting 48, seed 77, clear weather, 15:00, device scale 1, Chromium headless shell with ANGLE Metal and Playwright Core 1.62.1. Each run started after loading disappeared and drove about 370 m. The initial five seconds are also broken out in the JSON. No intervals were trimmed. Each started with 240 active vehicles and 265 people. All ended at render scale 1 with zero missing core frames. This is a real game loop with steering feedback, so positions differ slightly. The fixed trajectory harness below is a separate controlled experiment.

No competing headless browser was detected at the sampled times in the three baselines or the deep trace. Other desktop applications including Chrome were open. The process guard does not prove exclusive GPU access or rule out brief system contention.

| Metric | Median of three | Target |
|---|---:|---:|
| Average FPS | 63.09 | ≥60 |
| 1% low FPS | 32.87 | ≥55 |
| p95 interval | 18.0 ms | <20 ms |
| p99 interval | 20.6 ms | <25 ms |
| Worst interval per run | 74.2 ms | |
| Distance | 369.66 m | |

The longest individual baseline interval was 117.2 ms. The old 54.9 FPS and 7.4 FPS low came from a different workload. The new numbers are not a speedup. Low FPS is 1000 divided by the mean duration of the slowest ceil(N/100) frames.

## Attribution

The [30 worst frames](worst30.csv) come from a separate [instrumented drive](deep.jsonl), not from the baseline runs. Each entry in `worstFrames` includes the V8 samples grouped by stack, measured callback time, elapsed time outside callbacks, WebGL timer query, GL call counts and durations, active bodies, streaming state, renderer memory, draw counts, long-task and GC overlaps. The trace itself reached 66.58 FPS, 27.92 FPS low. V8 sampling, WebGL hooks and CDP tracing perturb execution. Do not compare it to uninstrumented FPS as an optimization.

| Ranked CPU scopes | Whole trace mean ms | Worst 30 median ms | Worst 30 max ms |
|---|---:|---:|---:|
| Three.js renderer submission | 6.379 | 22.45 | 46.3 |
| Shadow pass inside submission | 0.862 | 3.0 | 5.8 |
| Crowd update including animation | 0.681 | 2.2 | 7.0 |
| Traffic update | 0.701 | 1.95 | 5.1 |
| Living World | 0.110 | 0.3 | 1.3 |
| Chunk manager | 0.046 | 0.2 | 1.0 |
| Player physics | 0.079 | 0.2 | 0.6 |
| Collision inside player physics | 0.023 | 0.1 | 0.3 |

- All 30 occurred within 8.412 seconds. The 68.1 ms worst interval contained 66.2 ms in the main callback, 46.3 ms in renderer submission, 10.6 ms of measured GPU time and zero main-thread GC overlap. Median GPU time for the worst 30 was 9.53 ms, with 1,055.5 draw calls and about 3.82 million triangles. GPU and nested scopes overlap. The main callback is elapsed time and can include native driver waits and OS preemption.
- The render path runs through `src/main.js` functions `playFrame` and `drawFrame`, `src/render/screen-effects.js` function `draw`, then `renderer.render(scene, camera)` at line 367. Samples reach `renderBufferDirect`, program setup and vertex array binding in `lib/three.module.min.js`. At 3.59 seconds a 45.4 ms frame spent 10.9 ms in `getProgramInfoLog` and 3.3 ms in shader log reads. The sampled stack passes through Three.js `getUniforms`. At 3.67 seconds the shadow path recorded two shader compilations, one program link and 1.9 ms in the program log. These are measured first-use stalls. Neither explains the 68.1 ms frame. Native `(program)` samples do not identify a specific JS function or prove GPU saturation.
- Median time outside callbacks was 1.5 ms. Five of the worst 30 overlapped GC, at most 1.36 ms. The Long Tasks observer delivered no entries during the trace, so the callback clock and CDP samples are more useful here. The GL counts describe resource operations, not actual allocated GPU bytes or every JS allocation. The timer query measures the final rendered callback. Skipped callbacks and wall-clock gaps remain in the interval.
- `src/core/frame-budget.js` forced zero deadline jobs in the 30 worst frames. This rules out a forced backlog burst there, not every scheduler cost. `Traffic.moveTraffic`, `Crowd.update`, `ChunkManager.update` and the player solver were individually smaller. This drive had no damaging impacts. Damage cost during a crash remains unknown.
- There is no justification yet for changes to shadow quality, density, the scheduler, traffic, collision, shader error checking or post-processing. No runtime optimization was applied or reverted. The missing measurement is a repeated, uncontaminated paired comparison. The individual GL reads warrant identifying the responsible material and variant before any targeted prewarm experiment.

## Subsystem isolation status

The [route recording](record.jsonl) completed 1,200 ticks on a 204 m displacement with scale 1 and audio running. The first [all-on replay](cases.jsonl) reproduced that displacement, but another Chromium process overlapped it. It is excluded. The next test and a separate 90-second guarded attempt stopped because another Chromium workload was active. See [guard output](guard.txt). No valid subsystem-off A/B pair was completed. Switches were syntax-checked, with browser verification pending for the disabled conditions. No collision, visual or long-duration regression sign-off is implied.

## Manual procedure on the M4

1. Finish other Playwright, rendering and GPU tests first. Close unrelated browser windows and screen recording. Connect power, disable Low Power Mode and keep the Mac awake. Keep the display configuration constant. Do not run other benchmarks in parallel.
2. Use the existing checkout and installed dependencies. If the tools dependencies are missing, run `(cd tools && npm ci && npx playwright-core install chromium)` once. In a terminal run the following.

```sh
cd /Users/shashwat/.codex/worktrees/integrate-npc
git branch --show-current
CHECK_HOST=1 node tools/living-pacing.mjs
```

3. Confirm the branch is `feature/vehicle-collisions` and the browser count is zero. Run the following commands. The directory is outside the checkout. Keep it for any retry.

```sh
export RUN="$HOME/patna-stalls-$(date +%Y%m%d-%H%M%S)"
echo "$RUN"
QUIET_WAIT=90 PASSES=2 caffeinate -i node tools/stall-suite.mjs "$RUN"
```

4. After any contention error, wait for a quiet host and rerun the last command with the same RUN path. The suite keeps rejected data and skips completed clean trials. Use a new directory for a different source revision. Do not use rejected runs in comparisons. To inspect the results run the following.

```sh
node - "$RUN/runs.jsonl" <<'NODE'
const rows=require('fs').readFileSync(process.argv[2],'utf8').trim().split('\n').map(JSON.parse)
console.table(rows.map(r=>({label:r.label,overlap:r.overlap,fps:r.fps.toFixed(2),low:r.low1.toFixed(2),p95:r.p95.toFixed(1),p99:r.p99.toFixed(1),worst:r.worst.toFixed(1),forced:r.forced,metres:r.travel.toFixed(1)})))
NODE
```

The suite starts with three live drives and a live profile, then records a seeded route. Replays use the same 180 stationary warm-up frames and 1,200 driving frames, 60 Hz steps and one presentation per requestAnimationFrame. These measure throughput under fixed simulation inputs. They are not acceptance FPS. The same post-step pose and camera are reapplied for every condition, including the all-on control. Verify route length, `count`, `scale`, `audio` and `post` in each row. Cases are interleaved with controls, then reversed on pass two. Repeat any candidate with extra passes before drawing a conclusion.

Only the diagnostic browser receives the temporary switches in `tools/drive-isolate.mjs`. They isolate the decision scheduler, player dynamics, vehicle contact and dent functions, crowd pose pool, traffic movement, chunk and street updates, near-field generation, dynamic shadow refresh, post chain, audio update and context, route search and warm-up, remote work, frame budgeting, and combined shadow/post work. The contact switch preserves protective traffic clearance. The AI switch leaves emergency response active. The streaming switch does not stop workers already in flight. Physics playback keeps rendering the moving vehicle. Results can include interactions between subsystems. Disabled systems are never used for production FPS claims.

The normal-loop probes live in `tools/benchmarks/stall-probe.mjs` and `tools/living-realtime.mjs`. `tools/living-pacing.mjs` launches one guarded child and `tools/stall-suite.mjs` orchestrates the checks. These are the only code files changed in this investigation.
