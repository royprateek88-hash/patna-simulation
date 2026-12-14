# Patna Simulation opening

Before the live opening, the loader shows a still of JP Ganga Path near Kurji. A muted 10-second orbit rendered in the game plays once while assets load. Desktop uses a 1280 × 720 clip and touch uses 768 × 432. Reduced motion, data saver, slow networks and constrained devices retain the still. Loading never waits for the movie. Begin starts the live sequence and Skip intro opens the car picker.

Run `node tools/loading-shot.mjs` with FFmpeg installed to recapture the still and both video sizes. Run `node tools/loading-check.mjs /tmp/patna-loading` for responsive layout, progress, playback, fallback and error checks. The captures use a test progress value. Run `node tools/intro-ux-check.mjs` for the live transition into gameplay.

The opening uses the populated game world, its live Three.js camera, and the normal street streamer. The title grid is drawn from the same OSM centrelines. The entrance is gesture-gated for Web Audio. Escape skips from the gate or during playback. The live frame remains behind the single Play button and car chooser. Direct links using `?autostart`, and gameplay capture tools, bypass the opening.

| Time | Location | Camera and sound |
| --- | --- | --- |
| 0:00–0:08 | Ganga | Waterline glide, a country boat's lantern, one low drum and distant bells |
| 0:08–0:18 | JP Ganga Path | Rising wide, low sun through haze, road reflections and a flute motif |
| 0:18–0:24 | Atal Path | Car tracking on the mapped carriageway with the preselected player vehicle |
| 0:24–0:36 | Bailey Road | Telephoto tracking, local traffic, a city bus on a mapped lane, horn and percussion |
| 0:36–0:48 | Golghar, Patna High Court, Gandhi Maidan, Patna Junction | Three-second cuts, ending on the platform under the station roof |
| 0:48–0:58 | Patna Junction and Station Road | Rain, puddle reflections, one lightning cue and 0.3× traffic and spray |
| 0:58–1:08 | Patna Junction to the Ganga | Continuous climb and sweep over the city as dusk turns to night |
| 1:08–1:16 | JP Ganga Path | The mapped road grid and title appear over the live riverfront |

The default cut lasts 28.5 seconds. The 76-second cut is available with `?intro=full`. Repeat visits have a 10-second cut. Low and touch layouts have a 19-second cut. Reduced-motion users see three gentle shots in 10 seconds with no whip-pan or lightning.

`timeline.json` stores position and target splines in world metres or lane-relative metres for Atal Path, lens, focus distance, exposure, weather keys and scene timing. The platform uses the loaded model's platform centreline and elevation. Terrain, traffic, rail movement, scenery and crowds use the gameplay systems. Upcoming cut positions and camera look-ahead samples prewarm through the existing city tile budget. The full cut can build the station behind the loader on a fast connection and warm key views in a small offscreen target. When a tile is slow, the current shot holds before crossing the streaming boundary.

The grade uses per-act tint and saturation curves. The sunrise rays are a screen-space effect. Wide views stay in focus. The station dolly uses light depth-of-field and the monsoon uses the game's wet-surface reflection and spray passes. Adaptive resolution recovers after sustained headroom.

All audio cues are original synthesis from `cues.js`. Their licensing and the reused city assets are documented in [CREDITS.md](../../CREDITS.md). The project uses no external stock footage or recordings in the opening.

Run `node tools/intro-check.mjs` from the repository root to time complete 1280 × 720 Balanced and Ultra playbacks. It reports per-shot p95, p99 and maximum frame intervals, frames over 18.5 ms, render-loop CPU time, tile load failures, unpublished ground frames, and console errors. The test fails if a shot's p95 exceeds 18.5 ms or playback pauses for scenery. Add `--capture=/tmp/patna-intro` to save one still per shot during a separate review pass. Capture passes are for visual inspection because screenshots can affect frame timing.

Opening exports can use `?debug&introClock=fixed` to render on a fixed clock. After Begin, call `window.__introCapture.frame(seconds, dt)` in ascending time order. A `false` result means the recorder should retry the same timestamp while scenery loads. The same sound cues can be exported with `window.__introCapture.audio()`.
