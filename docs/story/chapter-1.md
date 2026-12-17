# Act 1, Part 1 · Naya Shehar — production contract

This is one part of Act 1 of *Apna Shehar, Apna Raaj*, not a complete chapter. It occupies the current `welcome` chapter (index 0 of `story` in
`src/gameplay/career.js`, so saved chapter indexes do not shift). It starts **only** when the player opens
Story (J) and selects **Enter story** / starts chapter 1. Free roam is unchanged.

Every agent works against this file. If you must change an interface here, change it in this file in the same
edit and keep it backwards compatible where possible.

## Story script (author: the user — keep the beats, wording and tone)

Raghu: early 20s, cocky / jokester, swaggering South-Indian-film-hero energy. Hinglish dialogue.
Mama ji: ~50, Raghu's maternal uncle, lives in Digha, Raghu's only contact in Patna. Raghu turns up unannounced.
The mystery girl: her face/identity is NEVER shown (back, silhouette, out of focus, cropped frame).

**Act 1 · Scene 1 — Train.** Raghu sits at the window of a moving train (LHB sleeper/chair coach), looking out.
**Scene 2 — Notification.** His phone chimes.
**Scene 3 — Smile.** He checks the phone and smiles → transition into flashback.
**Scene 4 — Flashback (memory grade).** His last days in the village with the mystery girl: paanipuri date at a
village thela, walking beside fields (mustard / wheat), other small moments. Never show her face.
**Scene 5 — Patna Junction arrival.** Loud station: PA announcements, hawkers, train sounds. Raghu struggles to get
his luggage out of the coach; a teen (16–18) helps him down. Raghu thinks: *"Waah, aate hi mehmaan nawazi! Sahi hai."*
and laughs it off while carrying his luggage. He walks out of the station in a good mood, goggles on, grinning about
the new city — and the moment he steps outside a pickpocket snatches the goggles off his face and runs (irony beat).
Camera then rises above him to a satellite view of the street and city: cinematic introduction of Patna.

**Prologue (playable).** Player controls Raghu on foot: walk out of the station forecourt to the auto stand and hire
an auto/tempo (press F / tap). Raghu: "Digha chaloge? Mama ji ke ghar." Ride is a short skippable cinematic
montage of the auto in real Patna traffic ending at Digha.
At Mama ji's house: Raghu pays the fare, gets off, lights a cigarette, takes a puff:
*"Bas Mama, aa gaya aapka chahita bhanja."* Throws the cigarette away, hurries up the outside stairs calling
*"Arre koi toh mera luggage upar le aao!"* and humming a tune (ORIGINAL melody — never a real film song).
Mama ji (off-screen, shouting): *"Arre kaun hai subah subah? Kaun Raja ka bhanja aa gaya ab?"*
As Mama ji walks to his gate Raghu appears from the side: *"Surprise Mama ji! Pair laagu."* and touches his feet.
Mama ji is surprised and delighted — first meeting in 6 years — hugs him and takes him inside.
Later (8:00 am) they ride Mama ji's Bullet to Digha / Marine Drive for chai. **Playable:** the player rides the
Bullet with Mama ji on the pillion from the house to the Marine Drive chai stall, parks, walks to the stall.
Chapter ends over chai.

## Production rules (match the existing asset pipeline)

- People: existing ar.jethin crowd/pedestrian models (`assets/models/crowd`, `assets/pedestrians`), recombined /
  recoloured by Node scripts in `tools/assets/` the way `make-hero.mjs` builds `hero.glb`. Faces from the existing
  face atlas. Raghu is built on the player's `hero.glb` lineage.
- Animation: clips retargeted from `tools/sources/anims/ual1.glb` / `ual2.glb` (Quaternius UAL, CC0) and the
  existing Mixamo/Sketchfab sources, baked through `tools/assets/pack-motion.mjs` into the packed motion files.
  Available useful UAL clips: Walk_Carry_Loop, Consume, Interact, Crouch_Idle_Loop, Idle_Rail_Loop,
  Idle_TalkingPhone_Loop, Sitting_Idle_Loop, Sitting_Talking_Loop, Yes, Idle_FoldArms_Loop, Sprint_Loop.
  There is no hug clip: pose arms procedurally (as fight stances do) and frame it tight.
- Props, sets, interiors: built in code with Three.js (like `src/vehicles/car-interior.js`,
  `src/realmap/chowpati.js`, `src/locations/patna-junction/rail-trains.js`), canvas-painted signage, CC0 textures
  already in `assets/tex`. No new third-party downloads. Blender is NOT installed on this machine.
- Bullet: `tools/sources/generated/Bullet.glb` (procedural, considered toy-like) or the `YBR125` bike as stand-in.
- Audio: synthesized in WebAudio (see `src/audio/synth.js`, `src/intro/cues.js`). No recordings.
- Dialogue: subtitles only; every line has a `voice` id slot so recorded audio can be dropped in later at
  `assets/audio/story/<voice>.ogg` (load if present, silently skip if 404).
- Credits: add any new derived asset to `CREDITS.md` in the existing style.
- Coordinates: metres, X north, Z east, Y up. Physics 60 Hz. Use `world.heightAt(x,z)` for ground.
- Respect `prefers-reduced-motion` (no whip pans, gentler moves) and touch devices (tap to advance/skip).

## Module layout and ownership

Only the owner edits a file. Others import it through the interface below.

| Path | Owner | Purpose |
|---|---|---|
| `src/story/cutscene.js` | ENGINE | Beat runner + camera director for story scenes |
| `src/story/actors.js` | ENGINE | `Actor`: places a cast body in the world, walks it along paths, faces, plays clips |
| `src/story/index.js` | ENGINE | `createStory(game)` facade used by main.js and the career |
| `src/main.js`, `index.html` | ENGINE | Integration hooks only (camera/input takeover, frame loop) |
| `src/story/cast.js` | CAST | Character bodies + clip playback |
| `tools/assets/make-*.mjs`, `assets/models/crowd/*` (new files), motion packing, `src/core/assets.js`, `src/core/motion-loader.js`, `src/people/*` | CAST | Character + animation pipeline |
| `src/story/props.js` | SETS | Code-built props |
| `src/story/sets/*.js` | SETS | Train coach, village flashback, Mama ji's house, chai stall dressing |
| `src/story/ui.js`, `src/story/story.css` | UI | Subtitles, phone overlay, letterbox, title cards, prompts, skip, memory overlay |
| `src/story/audio.js` | AUDIO | Synthesized story cues and ambiences |
| `src/story/places.js` | SCOUT | All world coordinates and route polylines for the chapter |
| `src/story/chapter1.js` | DIRECTOR | The chapter script (beats) |
| `src/gameplay/career.js`, `src/ui/career.js` | DIRECTOR | Hook chapter 1 into the story mode |
| `tools/story-check.mjs` | VERIFY | Headless run of the chapter (Chrome at `C:/Program Files/Google/Chrome/Application/chrome.exe`) |

## Interfaces

### cast.js (CAST)
```js
export const CAST = ['raghu','mamaji','girl','teen','pickpocket','autoDriver','hawker'];
export async function loadCast(ids = CAST): Promise<void>      // idempotent; resolves when bodies + clips ready
export function spawnBody(id, scene): Body
// Body
//   group: THREE.Object3D   origin at feet, faces +Z, add to scene by spawnBody
//   play(clip, { loop = true, fade = .25, speed = 1, at = 0 }): void
//   clips: string[]          names available on this body
//   update(dt, { speed = 0 }): void   advance animation; speed (m/s) lets locomotion clips sync stride
//   bone(name): THREE.Bone | null      'Head','RightHand','LeftHand','Hips','Spine2'... (normalised names)
//   attach(object3d, boneName, { position, rotation, scale }): void
//   detach(object3d): void
//   pose(name, weight): void           procedural overlays: 'hug', 'lookDown', 'pranam' (0..1 weight)
//   dispose(): void
// Clip names every body supports where the source exists:
//   idle, walk, run, sprint, carry, consume, interact, crouch, rail, phone, phoneTalk, talk,
//   sitIdle, sitTalk, yes, foldArms, ride (pillion/rider seat), wave (may fall back to 'yes')
```
As built (CAST, additive to the above):
```js
// play() returns a Promise: resolves when a loop:false clip ends (or is replaced); at once for loops.
//   at = start time in seconds. Re-playing the looping clip already running keeps its phase (no restart).
// Extra clip names: stroll (UAL walk ~0.9 m/s; 'walk' is the player's mocap walk ~1.4 m/s), talkIdle,
//   sitCar (car seat), sitGround. body.clips lists what a body has (girl: no sprint -> plays run).
//   'wave' = idle + a procedural raised, waving right hand. 'ride' = static bike-rider pose (arms to bars).
// update(dt, { speed }): walk/stroll/run/sprint/carry step at `speed` (natural paces: walk 1.4, run 2.8,
//   sprint 5.2, carry 0.6 m/s); other clips run at play()'s speed.
// pose(name, w): weights ease in/out (~0.3 s). 'hug' expects the partner facing, ~0.42 m apart (feet to feet).
//   'pranam': with play('crouch') or standing; hands reach the ground ~0.55 m ahead.
// body.reach(side 'Left'|'Right', Vector3 | Object3D | null, weight = 1)  per-frame hand IK (pillion grip etc.)
// body.avatar   the underlying src/people/avatar.js Avatar (bones, mixer) for special cases
// castReady(id): boolean;  unloadCast(): Promise  frees the bodies' GPU memory after the chapter
```

### props.js (SETS)
```js
export function makeProp(name): THREE.Object3D   // 'goggles','suitcase','duffel','phone','cigarette','chaiCup','paanipuriPlate','helmet'
// each prop has userData.attach = { bone, position:[x,y,z], rotation:[x,y,z] } as its default mount
```

### sets/*.js (SETS)
Each set: `export async function build<Name>(game, place) -> Set` where `place` comes from `places.js`.
```js
// Set
//   group: THREE.Group (added to game.scene)
//   anchors: { [name]: { x, y, z, yaw } }      world-space marks for actors and cameras
//   frame(): { x, y, z, yaw }                   current origin (moving sets, e.g. the train)
//   update(dt, t): void
//   dispose(): void
```
Sets: `buildTrainCoach` (moving coach interior with a window seat; the world or a scrolling landscape is visible
outside; it can also be parked at a Junction platform for Scene 5 with an open door), `buildVillage`
(flashback set: fields, mud path, hut, neem tree, paanipuri thela, at an isolated far-bank spot),
`buildMamaHouse` (two-storey Digha house, outside staircase to first floor, gate, small yard, Bullet parked),
`buildChaiStall` (dressing at the Marine Drive end point if the existing chowpati doesn't already fit).

### ui.js (UI)
```js
export function createStoryUI(): StoryUI
//   say({ who, text, kind: 'say'|'think'|'shout'|'offscreen', duration }): Promise<void>  (auto-hides; tap/Enter advances)
//   phone({ from, text, time }): { open(), close() }            phone overlay: notification banner → open chat
//   letterbox(on), title({ kicker, text, sub }), objective(text), prompt(text, key) / clearPrompt()
//   fade(to: 'black'|'white'|'clear', seconds): Promise<void>
//   memory(on)                                                  sepia vignette + grain overlay for flashbacks
//   skipButton(onSkip) / hideSkip(), destroy()
```

### audio.js (AUDIO)
```js
export function createStoryAudio(sound /* game Sound instance */): StoryAudio
//   cue(name, { gain, pan, at }): void
//     'phoneChime','paChime','paAnnouncement','trainHorn','trainBrake','doorSlide','luggageThud',
//     'snatch','runSteps','lighter','puff','hum','autoStart','bulletStart','chaiPour','memoryIn','memoryOut','stinger'
//   ambience(name, on, { gain, fade })   'trainCabin','station','street','village','house','riverMorning'
//   music(name, on)                      'flashback' (soft original theme), 'patnaReveal' (city reveal), off
//   voice(id): Promise<void>             plays assets/audio/story/<id>.ogg if present, resolves at end; else no-op
//   stopAll(), dispose()
```

### places.js (SCOUT)
```js
export function storyPlaces(world): {
  trainApproach: { path: [[x,y,z],...] },      // rail centreline for the moving coach before Junction
  platform: { x,y,z,yaw, door:{x,y,z}, exitPath:[[x,z],...] },
  forecourt: { x,y,z,yaw }, snatchPoint, pickpocketFlee:[[x,z],...],
  revealCamera: { from:[x,y,z], to:[x,y,z], look:[x,y,z] },
  autoStand: { x,y,z,yaw }, autoRoute: [[x,z],...]  (real streets Junction → Digha), montageShots: [...],
  village: { x,y,z,yaw },                       // isolated far-bank flashback site
  mamaHouse: { x,y,z,yaw, gate, stairsBottom, stairsTop, bulletPark, autoDrop },
  bulletRoute: [[x,z],...], bulletGuide: [{x,y,z},...],  // height follows the ramp deck
  chaiStall: { x,y,z,yaw, park:{x,z}, counter:{x,z} },
}
```

### cutscene.js / index.js (ENGINE)
```js
export function createStory(game): Story        // game = main.js handles: scene, camera, world, traffic, crowd,
                                                 // walker, car, mode, sound, hud, post, envCore, setMode(), etc.
//   play(chapterScript, { onDone(result), resume }): Promise<result>
//   active: boolean, skipScene(), update(dt), drawsCamera: boolean
```
A chapter script:
```js
export default {
  id: 'arrival', title: 'Naya Shehar', act: 'Act 1',
  scenes: [{
    id: 'train', set: 'trainCoach' | 'village' | 'mamaHouse' | null, hour: 7.2, weather: 'clear', grade: 'day'|'memory'|'dawn',
    cast: ['raghu'], skippable: true,
    async run(ctx) { ... }          // ctx helpers below; scenes may also be declared as beats arrays
  }],
}
// ctx: ctx.actor(id, at) -> Actor; ctx.set; ctx.places; ctx.ui; ctx.audio;
//      ctx.shot({ pose:[[x,y,z]...], look:[[x,y,z]...] | follow: actor, lens, duration, anchor: set|actor, ease })
//      ctx.wait(s); ctx.say(...) (ui.say + audio.voice); ctx.fade(...); ctx.grade(name); ctx.time(hour)
//      ctx.vehicle(model, pose) -> scripted vehicle with seats (driver/passenger/pillion) and drive(path, speed)
//      ctx.playable({ mode:'foot'|'drive', vehicle?, objective, until: () => bool, marker:{x,z} }) -> Promise
//        hands control to the player until `until()` is true; HUD marker + objective shown
// Actor: moveTo([x,z] | path, { speed, clip }) -> Promise, face(target), play(clip, opts), attach(prop,bone),
//        seat(vehicle, seatName), unseat(), lookAt(target), dispose()
```


## Browser regression checks

Run these from the repository root with the tools dependencies and Chromium installed.

- `node tools/story-stage-check.mjs` skips dialogue and places the player at objectives to exercise scene handoffs, replay and cleanup.
- `node tools/story-playthrough.mjs /tmp/patna-story` starts at the title on Balanced. It drives and walks using keyboard events in real time. Allow up to 15 minutes. The test saves still frames in the specified directory and checks the mission guide, playable handoffs, ending and saved progress.
- `node tools/story-playthrough.mjs /tmp/patna-ride --resume-bike` seeds a separate browser context with the Bullet checkpoint to test cast restoration and the final ride.

The driver reads the chapter's route marks. Traffic can obstruct it. Review the last frame and position if a run stalls. Screenshot capture affects timing, so use the performance tools for FPS measurements.
