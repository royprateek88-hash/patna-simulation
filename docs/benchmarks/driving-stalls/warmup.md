# Driving shader stalls on the M4

## Acceptance status

The four targeted first-use reads disappeared in the replay. The 55 FPS 1% low target remains unmet in the available live sample. The final 18-second full-resolution series collected zero samples. After 550 seconds the [isolation guard](full-guard.txt) still detected a competing headless Chromium workload and stopped before launch. No other browser was terminated. The guard samples browser processes and cannot exclude unrelated CPU or GPU load. A repeated matched comparison and wider subsystem isolation remain blocked.

## What changed

The ordinary drive was issuing synchronous WebGL program status reads on the first visible frame of several objects. Three.js performs these inside the first uniform lookup. Compiling the scene without drawing those shader variants left the waits on the driving path. The previous warm-up selectively drew representative street batches. It missed the custom flag material, the alpha-tested sign's depth pass, and two skinned depth variants.

- `src/main.js` function `prewarm` now includes two opt-in meshes in the existing offscreen render. The existing cleanup restores culling and visibility. It also borrows a small number of adult shadow casters and restores their shadow flags in the same finally block. No extra frame is rendered during gameplay.
- `src/realmap/maidan.js` opts the animated tricolour into the warm-up. `src/realmap/chowpati.js` does the same for the selfie sign.
- The first attempt to warm both trouser materials back to back reused the same Three.js depth program for both. An instrumented startup draw observed program 224 on both the mapped and untextured materials. Selecting just the untextured trouser sample for that pair produced its own program 227. These IDs are local to that diagnosis. The first approach was rejected.
- No changes to geometry, shading equations, traffic density, renderer settings, physics, the frame scheduler, or maintenance mode. The tradeoff is extra work on the existing loading screen. The incremental startup cost has not been isolated. A late-loading adult roster can miss the existing warm-up window.

## Direct measurements

In the 13-second seed 77 drive without detected browser overlap, the synchronous program log call alone took 28.9 ms out of a 40 ms frame for the Maidan flag and 22.3 ms out of a 35.1 ms frame for NPC trousers. The flag-only change removed the flag read from a subsequent overlap-free trial. The 1% low in that single trial was worse, 27.2 versus 31.0 FPS, with another 30 ms wait on the selfie sign. This isolated change was insufficient. The combined fix targets those first-use operations. See [program traces](program-trials.jsonl) for trials in order, including overlap flags. The first four rows are controls, the fifth is flag-only, and the remaining rows are intermediate shadow variants. Do not interpret contended timings as performance evidence.

[Identical trajectory replay](program-replay.json) compared 1,200 frames, 204.0 m displacement, Balanced, scale 1.0, seed 77, 15:00 clear, traffic setting 48, 180 warm-up frames. The entries below count first-use GL program log reads for the specific geometry and shader types. They measure the operation itself and exclude unrelated material variants. This check does not depend on wall-clock timing.

| Target | Original | Flag only | First shadow attempt | Final |
|---|---:|---:|---:|---:|
| Maidan flag | 1 | 0 | 0 | 0 |
| Selfie sign shadow | 1 | 1 | 0 | 0 |
| Adult skin shadow, 9,814 vertices | 1 | 1 | 0 | 0 |
| Adult trousers shadow, 4,082 vertices | 1 | 1 | 1 | 0 |

An independent [regression run](warm-check.txt) repeated the original and final checks successfully. The [three final ordinary-loop probes](final-programs.jsonl) also showed none of those four calls, but had concurrent workloads. One anonymous 48-vertex material still had a first-use read shortly after start. The fix does not explain all CPU submission stalls in the earlier profile. These runs do not test crashes, rain or every district.

The [35-second series](after-warmup.jsonl) kept all 10 trials. Eight overlapped competing browsers. The one remaining patched run averaged 64.10 FPS, 38.74 FPS low and 21.3 ms p99. The one remaining original run averaged 106.21 FPS, 32.89 FPS low and 27.0 ms p99. The adaptive preset ended at 0.92 scale on the patched run and 1.0 on the control. This is not a matched speed comparison. No runtime changes were made to the adaptive preset. [Earlier rejected control runs](excluded-drives.jsonl) are also retained.

## Visual checks

[Before and after captures](visual.png) show the original on the left and the final build on the right. [Pixel comparisons](visual.jsonl) were made at 1280 × 720. Mean absolute channel differences were 0.61, 0.50 and 0.63 on a 0–255 scale for the driving scene, flag and sign respectively. NPC motion and atmospheric noise can vary. No visible loss of detail was observed in these views. This does not verify every angle or exclude temporal artifacts.

## Reproduction

Use the existing Node and Playwright installation described in [the investigation](README.md). Close competing GPU jobs first. The checkpoint predates the runtime fix. The code below creates a temporary baseline and uses current tools for both variants.

```sh
cd /Users/shashwat/.codex/worktrees/integrate-npc
export PATNA_BASE="$(mktemp -d)"
git archive refs/checkpoints/vehicle-stalls-20261216 src | tar -x -C "$PATNA_BASE"
export TAPE="$PATNA_BASE/route.json"
node tools/drive-isolate.mjs 1200 77
node tools/drive-warm-check.mjs
OUT="$PATNA_BASE/images" node tools/drive-visual-check.mjs
STRICT_HOST=1 ORDER=AB PROFILE=programs node tools/living-pacing.mjs drive 13 77 48 clear 15
STRICT_HOST=1 ORDER=BAABBA LOCK_FULL=1 node tools/living-pacing.mjs drive 18 77 48 clear 15 > "$PATNA_BASE/full.jsonl"
node tools/living-summary.mjs "$PATNA_BASE/full.jsonl"
```

`LOCK_FULL` holds Balanced at its startup resolution and quality budget in the local benchmark response only. It leaves the actual clock, driving inputs, half-rate policy and frame counting in place. The normal loop, including automatic quality adjustment, is still the acceptance test. The new diagnostics are in `tools/benchmarks/stall-probe.mjs`, `tools/living-realtime.mjs`, `tools/drive-isolate.mjs`, `tools/benchmarks/drive-full-resolution.mjs`, `tools/drive-warm-check.mjs` and `tools/drive-visual-check.mjs`.
