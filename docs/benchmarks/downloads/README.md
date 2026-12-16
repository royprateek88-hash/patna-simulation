# First and repeat game downloads

The playable release is built separately from the public maintenance deployment. The source checkout loads the original assets so the asset baking tools can still run. Use the generated directory for a **playable** stage only. The builder deliberately does not copy the maintenance routing rules. No deploy runs as part of a build.

## Local HTTP test

Chromium with a new persistent profile, Marine Drive, Fortuner, Balanced, 1280 × 720, seed 77, traffic 48, clear at 15:00. The fixture serves local files with Brotli quality 5 for text. It counts response body bytes requested by the time the loader disappears and again after five seconds of driving. Counts exclude HTTP headers, external services and TLS. Requests include cache revalidations. Each return visit relaunches Chromium against the same origin and disk profile. Raw files contain per-request body sizes.

| Build | MB at ready | MB after driving | Requests through drive | Return MB | Return requests |
|---|---:|---:|---:|---:|---:|
| [Before changes](original.json) | 99.93 | 100.45 | 493 | 0 | 209 |
| [People and versioned code](people.json) | 89.71 | 90.09 | 464 | 0 | 3 |
| [Plus fleet, fonts and audio](release.json) | 86.43 | 86.80 | 450 | 0 | 3 |
| [Release recheck](recheck.json) | 86.28 | 86.80 | 450 | 0 | 3 |
| [Tile-relative building boxes and motion byte planes](boxes.json) | 82.24 | 82.76 | 451 | 0 | 3 |
| [Lossless cards and on-demand material channels](cards.json) | 79.17 | 79.54 | 444 | 0 | 3 |
| [Final Golghar material embedded once](packed.json) | 78.22 | 78.81 | 442 | 0 | 3 |
| [Patrol split and reflection packing](split.json) | 74.56 | 75.08 | 436 | 0 | 3 |
| [Shared views across patrol and street packs](patrol.json) | 74.64 | 75.09 | 438 | 0 | 3 |
| [Runtime roster and grouped motion tracks](extra.json) | 72.57 | 72.94 | 439 | 0 | 3 |

## Motion pack audit

All 439 cold URLs were unique. SHA-256 of the corresponding build files found no identical complete files under different names. This does not exclude repeated data inside packs. The runtime and builder now share the avatar roster. The unused teen model was already absent, but its motion was still included. Removing that rig alone in a pack-only test took the crowd file from 2,499,521 to 2,301,159 bytes. Ordering the stored samples by action and joint across rigs improved gzip compression. The three initial motion files now total 4,606,395 bytes, down from 6,752,559. The roster adds one small module request. All 24 required motion rigs matched their original clips, bindings, scales, times and sample data. The original fallback files remain available.

The controlled patrol test loaded three additional templates once for 2,812,125 bytes after the drive. The two same-seed capture runs before and after regrouping differed by 0.64/255 mean absolute RGB per channel in one driving frame. This is a spot check. No texture, geometry, shader, traffic or quality changes were made. Textures (21.59 MB), pedestrian files (19.82 MB) and models (16.47 MB) still account for 57.88 MB.

## Previous patrol findings

The under-40 MB goal remains open. Five seconds into the Marine Drive run, pedestrian assets, textures and models alone accounted for approximately 58.7 MB. Fourteen of the original eighteen actor types had instances within 60 metres at the start. We retained the original graphics preset, traffic setting and animation samples. The two RGBA16F reflection atlases, base avatar models and traffic model round-trip to the original bytes during the build. [Same-seed driving frames](patrol.png) show the Golghar build on the left and patrol build on the right. Mean absolute RGB difference at 1280 × 720 was 0.60/255.

The checkpoint officer remains resident with fourteen other templates. The unified map prefetches three other officer templates within 900 m of mapped police POIs. A focus change injected **after** the drive loaded all three and verified that a second request did not register duplicates. The initial split added 4.20 MB on demand. Shared texture views brought this down to 2.84 MB, or 77.93 MB total including that additional controlled request. Compared with fetching the entire original cast, the split adds about 76 KB once all roles are resident and retains the shared dictionary in memory. A rapid relocation before the pack arrives uses the full checkpoint rig for that officer's lifetime. No natural long-distance drive past a station or throttled mobile test has been verified. Blocking 59 generated URLs exercised original-asset recovery, including the patrol trigger. Normal title entry and driving passed.

## Earlier results

The Golghar build saved 8.00 MB over the preceding release at five seconds. The ready totals fluctuate as asynchronous requests begin, so compare both columns. These are individual local runs. The fixture counts requested response bytes, not completion times. The top remaining categories are pedestrians (23.36 MB), textures (21.59 MB) and models (16.96 MB). Merely deferring all pedestrians would affect the opening view. A draw probe observed nine detailed cast templates shortly after spawn. Achieving 40 MB requires further work on which parts of rigs, scenes and material sets can be streamed in time for use.

The build round-trips the full building arrays and retains original files on overflow. All 25 motion rigs passed the signed-delta comparison. Lossless WebP cards were checked including RGB values under zero alpha. Unused PBR channels now load on the first material binding. The original asset fallback was exercised locally by blocking 49 generated file URLs. The drive retained 18 pedestrian templates, 18 car models and 31 audio samples.

[Frame comparison](comparison.png) shows previous release on the left and latest on the right. At 1280 × 720, mean absolute RGB differences were 0.62/255 at Marine Drive and 0.54/255 near Golghar. This covers two screenshots only. Slow-network pop-in, every route and mobile remain unverified.

The unchanged return still revalidates the HTML and two map indexes. Code directory names change when any source or packed asset reference changes. This invalidates the whole module graph on such releases. Browser eviction, private profiles and new devices can cause downloads again. Source assets retained for fallback increase the build's on-disk size. The 25–40 MB goal remains open. In the preceding release the largest body totals were textures (24.81 MB), pedestrians (23.94 MB), models (17.70 MB) and map data (10.26 MB). These results do not establish faster startup time, smoother frames or lower peak memory. Large model packs need testing on mobile.

Separately, the unchanged live Vercel stage measured 93,865,872 bytes cold and 13,023 bytes on browser restart via Chromium Network.loadingFinished encodedDataLength. The previous 77 MB return estimate did not reproduce with a persistent browser profile. Stage and the local checkout serve different builds. The stage numbers are not an A/B comparison with the local release.

## Reproduce locally

Use Node 22.13+ with repository tooling and Playwright Chromium installed, FFmpeg and cwebp on PATH and Python 3 with fontTools and Brotli. Run from the repository root. The first command tests the current unbuilt checkout, which includes the fallback loader and may differ slightly from the recorded pre-change baseline.

```sh
out=$(mktemp -d)
OUT="$out/source.json" node tools/download-check.mjs
node tools/build-game.mjs "$out/game"
node tools/check-motion-delivery.mjs "$out/game"
BUILD="$out/game" OUT="$out/results.json" node tools/download-check.mjs
BUILD="$out/game" PATROL=1 node tools/download-check.mjs
BUILD="$out/game" BREAK_PACKS=1 node tools/download-check.mjs
BUILD="$out/game" NORMAL=1 node tools/download-check.mjs
BUILD="$out/game" DRIVE_PNG="$out/drive.png" node tools/download-check.mjs
BUILD="$out/game" DRIVE_PNG="$out/golghar.png" GOLGHAR=1 node tools/download-check.mjs
```

The seeded test URL uses `/?debug&autostart&mode=custom&loc=marine-drive&simSeed=77&traffic=48&weather=clear&hour=15&q=balanced`. Normal mode loads the root, skips the intro and clicks Play. It reached Digha Ghat in the Fortuner. An early test waited at the intro and was stopped before correcting the harness. Another initial browser run timed out and was rerun. Neither produced byte measurements.

The builder round-trips all 35 packed GLBs byte for byte and compares decoded PCM for all 32 FLAC files. Both road fonts retain their complete glyph sets. Motion verification compares timing, scale, sample bytes, bindings, clip structure and metadata for 25 rigs. The ordinary drive loaded 18 pedestrian templates including the checkpoint variant, 18 fleet models and 31 sound samples. In the preceding release, blocking 41 optimized requests exercised original asset fallback with the same counts. No live deployment, visual preset change, traffic reduction or save migration is included.
