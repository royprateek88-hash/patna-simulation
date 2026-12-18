// Story mode runtime: createStory(game) plays a chapter script scene by scene. During a cutscene the story owns
// the camera and the player's input, while the city keeps simulating on the game's fixed 60 Hz tick (main.js
// calls story.update(dt) from step() and story.present(dt, alpha) from drawFrame()). ctx.playable() hands the
// player control on foot or on a story vehicle until the scene's condition is met, then takes it back.
// Modules owned by other roles (cast, props, ui, audio, places, sets) load lazily and are optional: the engine
// falls back to crowd avatars, plain DOM subtitles and silence so a missing piece never stops a chapter.
import * as THREE from 'three';
import { Actor, StorySkip, StoryVehicle, resolvePoint, spawnActor } from './actors.js';
import { carryLuggage } from './luggage.js';
import { GRADES, createDirector } from './cutscene.js';

export { StorySkip, Actor, StoryVehicle, GRADES };
export const CHAPTERS = { arrival: () => import('./chapter1.js') };
export async function loadChapter(id) {
  const load = CHAPTERS[id];
  if (!load) throw new Error(`[story] unknown chapter "${id}"`);
  const module = await load();
  return module.default ?? module.chapter;
}

// display names for subtitles; a line may override with { name }
const NAMES = { raghu: 'Raghu', mamaji: 'Mama ji', girl: '', teen: 'Ladka', pickpocket: '', autoDriver: 'Auto wala', hawker: 'Hawker' };
// the place each set is built at (src/story/places.js); sets also receive every place as a third argument
const SET_PLACE = { trainCoach: 'trainApproach', village: 'village', mamaHouse: 'mamaHouse', chaiStall: 'chaiStall' };
const TICK = 1 / 60;

const warned = new Set();
async function optional(name, load) {
  try { return await load(); } catch (error) {
    if (!warned.has(name)) { warned.add(name); console.warn(`[story] ${name} unavailable, using a fallback`, error); }
    return null;
  }
}
const kebab = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const pascal = (s) => s[0].toUpperCase() + s.slice(1);

// ---------------------------------------------------------------------------------------------- fallbacks
// Plain subtitles, fades and letterbox for when src/story/ui.js is not available.
function fallbackUI(canvas) {
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:40;font:500 clamp(15px,2.4vw,22px)/1.35 system-ui,sans-serif;color:#fff';
  const el = (css, parent = root) => { const e = document.createElement('div'); e.style.cssText = css; parent.appendChild(e); return e; };
  const bars = ['top:0', 'bottom:0'].map((edge) => el(`position:absolute;left:0;right:0;${edge};height:0;background:#000;transition:height .6s ease`));
  const line = el('position:absolute;left:50%;bottom:13vh;transform:translateX(-50%);max-width:min(88vw,760px);padding:8px 16px;background:rgba(0,0,0,.55);border-radius:6px;text-align:center;opacity:0;transition:opacity .25s');
  const top = el('position:absolute;left:50%;top:9vh;transform:translateX(-50%);text-align:center;opacity:0;transition:opacity .8s;text-shadow:0 2px 12px #000');
  const objective = el('position:absolute;left:16px;top:16px;padding:6px 12px;background:rgba(0,0,0,.5);border-left:3px solid #ffba42;opacity:0;transition:opacity .3s');
  const veil = el('position:absolute;inset:0;background:#000;opacity:0');
  const skip = document.createElement('button');
  skip.textContent = 'Skip ›';
  skip.style.cssText = 'position:absolute;right:16px;bottom:16px;pointer-events:auto;padding:8px 14px;font:inherit;font-size:14px;color:#fff;background:rgba(0,0,0,.5);border:1px solid rgba(255,255,255,.4);border-radius:4px;display:none';
  root.appendChild(skip);
  document.body.appendChild(root);
  let advance = null;
  const next = () => advance?.();
  root.addEventListener('pointerdown', next);
  return {
    say({ who, text, kind, duration = 3 }) {
      line.innerHTML = '';
      if (who) { const b = document.createElement('b'); b.textContent = who + (kind === 'think' ? ' (soch raha hai)' : '') + ': '; b.style.color = '#ffd27a'; line.appendChild(b); }
      line.append(kind === 'think' ? `“${text}”` : text);
      line.style.fontStyle = kind === 'think' ? 'italic' : 'normal';
      line.style.opacity = '1';
      return new Promise((resolve) => {
        const done = () => { clearTimeout(timer); advance = null; line.style.opacity = '0'; resolve(); };
        const timer = setTimeout(done, duration * 1000);
        advance = done;
      });
    },
    phone({ from, text }) {
      return { open() { top.innerHTML = ''; top.append(`📱 ${from}: ${text}`); top.style.opacity = '1'; }, close() { top.style.opacity = '0'; } };
    },
    letterbox(on) { for (const b of bars) b.style.height = on ? '9vh' : '0'; },
    title({ kicker = '', text = '', sub = '' } = {}) {
      top.innerHTML = '';
      for (const [t, size] of [[kicker, '.7em'], [text, '1.9em'], [sub, '.85em']]) if (t) { const d = document.createElement('div'); d.textContent = t; d.style.fontSize = size; top.appendChild(d); }
      top.style.opacity = '1';
      return new Promise((resolve) => setTimeout(() => { top.style.opacity = '0'; resolve(); }, 3200));
    },
    objective(text) { objective.textContent = text || ''; objective.style.opacity = text ? '1' : '0'; },
    prompt() {}, clearPrompt() {},
    fade(to, seconds = .6) {
      veil.style.background = to === 'white' ? '#fff' : '#000';
      veil.style.transition = `opacity ${seconds}s ease`;
      veil.style.opacity = to === 'clear' ? '0' : '1';
      return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    },
    memory(on) { canvas.style.filter = on ? 'sepia(.55) saturate(.75) contrast(.9) brightness(1.06)' : ''; },
    skipButton(onSkip) { skip.style.display = ''; skip.onclick = onSkip; },
    hideSkip() { skip.style.display = 'none'; },
    clear() { advance?.(); top.style.opacity = '0'; },
    destroy() { canvas.style.filter = ''; root.remove(); },
  };
}
const silentAudio = { cue() {}, ambience() {}, music() {}, voice: () => Promise.resolve(), stopAll() {}, dispose() {} };

// A soft amber hoop and arrow over the playable objective, like the career's mission marker.
function objectiveMarker(scene) {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: 0xffba42, transparent: true, opacity: .6, depthWrite: false, side: THREE.DoubleSide });
  const hoop = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, .4, 40, 1, true), material);
  hoop.position.y = .25;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(.35, .7, 6), material);
  tip.rotation.x = Math.PI;
  group.add(hoop, tip);
  group.visible = false;
  scene.add(group);
  return {
    group,
    set(p, radius, ground) {
      if (!p) { group.visible = false; return; }
      group.position.set(p.x, p.y ?? ground(p.x, p.z), p.z);
      hoop.scale.set(radius, 1, radius);
      group.visible = true;
    },
    update(clock) { tip.position.y = 2.6 + .25 * Math.cos(clock * 3); },
    dispose() { group.removeFromParent(); hoop.geometry.dispose(); tip.geometry.dispose(); material.dispose(); },
  };
}

// ---------------------------------------------------------------------------------------------- story
export function createStory(game) {
  const { scene, camera, world, traffic } = game;
  const reducedMotion = !!game.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const actors = new Map(), vehicles = new Map();
  let modules = null, ui = null, audio = silentAudio, places = {}, set = null, setName = null;
  let chapter = null, scene_ = null, token = null, clock = 0, mode = 'idle', revealPending = false;
  let timers = [], grade = null, gradeName = 'day', userLens = null, baseBloom = null, baseThreshold = null, baseWarmth = null;
  let playState = null, marker = null, savedEnv = null, stallCovered = false, aborted = false, prompt = null;
  const obstacles = [];
  const lens = { shot: { grade: null }, dof: 0, flare: 0 }, NEUTRAL = { tint: [1, 1, 1], saturation: 1 };

  const story = {
    game, scene, camera, world, traffic, actors, vehicles, reducedMotion, tick: TICK, prefetchPoints: [],
    get active() { return mode !== 'idle'; },
    // the story draws the camera and owns input (a cutscene); false while the player has control
    get drawsCamera() { return mode === 'cutscene'; },
    // Keep the last rendered image under the fade while the next set loads.
    get betweenShots() { return mode === 'cutscene' && !director.current; },
    get locksInput() { return mode === 'cutscene'; },
    get focus() { return mode === 'cutscene' && director.current ? director.focus : null; },
    get blocksVehicles() { return mode === 'playable' && !playState?.vehicles; },
    get hudPrompt() { return mode === 'playable' ? prompt ?? (playState?.vehicles ? null : '') : null; },
    get obstacles() {
      obstacles.length = 0;
      for (const v of vehicles.values()) if (!v.controlled && v.pv.group.visible) obstacles.push(v.pv);
      return obstacles;
    },
    get clock() { return clock; },
    get current() { return scene_; },
    get chapter() { return chapter; },
    get set() { return set; },
    get places() { return places; },
    get ui() { return ui; },
    get audio() { return audio; },
    get instant() { return !!token?.instant; },
    get night() { return game.night ?? 0; },
    get cast() { return modules?.cast ?? null; },
    get mode() { return mode; },
    groundAt(x, z, y) {
      const own = set?.heightAt?.(x, z, y);
      if (Number.isFinite(own)) return own;
      return (world.walkAt || world.heightAt)(x, z, y);
    },
    makeProp(name) {
      if (modules?.props?.makeProp) return modules.props.makeProp(name);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(.08, .05, .14), new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: .6 }));
      mesh.name = name;
      return mesh;
    },
    clearTraffic(at, radius = 6) {
      const p = resolvePoint(story, at);
      for (const v of traffic.near(p.x, p.z, radius)) if (!v.parked) traffic.hide(v);
    },
    // a promise bound to the running scene: it rejects with StorySkip when the scene is skipped
    task(start) {
      const own = token;
      return new Promise((resolve, reject) => {
        if (!own || own.dead) { reject(new StorySkip()); return; }
        own.pending.add(reject);
        start((value) => { own.pending.delete(reject); resolve(value); });
      });
    },
    wait(seconds = 0) {
      if (story.instant || seconds <= 0) return story.task((resolve) => resolve());
      return story.task((resolve) => timers.push({ at: clock + seconds, resolve }));
    },
    play, skipScene, stop, update, present, key, input, dispose,
  };
  const director = createDirector(story);

  async function loadModules() {
    if (modules) return modules;
    const [cast, props, uiModule, audioModule, placesModule] = await Promise.all([
      optional('cast.js', () => import('./cast.js')),
      optional('props.js', () => import('./props.js')),
      optional('ui.js', () => import('./ui.js')),
      optional('audio.js', () => import('./audio.js')),
      optional('places.js', () => import('./places.js')),
    ]);
    modules = { cast, props };
    ui = uiModule?.createStoryUI?.() ?? fallbackUI(game.canvas ?? game.renderer.domElement);
    if (!ui.clear) ui.clear = () => {};
    audio = (audioModule?.createStoryAudio && await optional('story audio', () => audioModule.createStoryAudio(game.sound))) || silentAudio;
    places = (placesModule?.storyPlaces && await optional('story places', () => placesModule.storyPlaces(world))) || {};
    return modules;
  }

  // ------------------------------------------------------------------ sets
  async function useSet(name) {
    if (name === undefined || name === setName) return;
    // A shot may reference anchors on the outgoing set while the next module loads.
    director.clear();
    director.adopt();
    // Named gaze targets and coach seats belong to this set, including during async loading.
    for (const actor of actors.values()) {
      if (typeof actor.look === 'string') actor.lookAt(null);
      if (actor.seated && !actor.seated.vehicle) actor.leaveSeat();
    }
    if (set) { try { set.dispose(); } catch (error) { console.warn('[story] set dispose', error); } }
    set = null; setName = null;
    if (!name) return;
    let build = typeof name === 'function' ? name : null;
    for (const path of build ? [] : [`./sets/${kebab(name)}.js`, `./sets/${name}.js`]) {
      const module = await import(path).catch(() => null);
      build = module?.[`build${pascal(name)}`] ?? module?.default;
      if (build) break;
    }
    if (!build) { console.warn(`[story] set "${name}" unavailable`); return; }
    set = await build(game, places[SET_PLACE[name]] ?? places[name] ?? null, places);
    setName = name;
  }

  // ------------------------------------------------------------------ actors and vehicles
  function actor(id, at, opts) {
    let a = actors.get(id);
    if (!a) { a = spawnActor(story, id); actors.set(id, a); }
    a.show(true);
    if (at !== undefined && at !== null) a.place(at, opts);
    return a;
  }
  function vehicle(model, pose, opts = {}) {
    const id = opts.id ?? model;
    let v = vehicles.get(id);
    if (!v) { v = new StoryVehicle(story, model, pose, { ...opts, id }); vehicles.set(id, v); }
    else if (pose) v.place(pose);
    v.pv.group.visible = true;
    return v;
  }

  // ------------------------------------------------------------------ look and time
  function setGrade(name) {
    gradeName = name ?? 'day';
    grade = GRADES[gradeName] ?? null;
    if (!game.post) {
      if (grade?.memory) ui.memory?.(true); else ui.memory?.(false);
    }
  }
  function setTime(hour, weather) {
    const env = game.envCore;
    if (!env) return;
    if (hour != null) env.setCustom('hour', hour);
    if (weather) env.preset(weather === 'clear' ? 'clear' : weather);
    // a long dt snaps the sky to the new hour instead of sweeping through the day
    env.updateEnv(1);
    game.applyNight?.();
    game.syncEnv?.();
  }

  // ------------------------------------------------------------------ control hand-over
  function enterCutscene() {
    if (mode !== 'cutscene') {
      director.clear();
      director.adopt();
    }
    mode = 'cutscene';
    game.cutscene?.(true);
    ui.letterbox?.(true);
    if (scene_ && scene_.skippable !== false) ui.skipButton?.(() => skipScene());
    else ui.hideSkip?.();
  }
  function enterPlayable() {
    mode = 'playable';
    ui.hideSkip?.();
    ui.letterbox?.(false);
    game.cutscene?.(false);
  }

  async function playable(opts = {}, own) {
    const { mode: kind = 'foot', vehicle: ride, objective, until, marker: goal, action, as = 'raghu', at, vehicles: allowVehicles = false, radius = 3 } = opts;
    const hero = actors.get(as);
    // Keep the same bags on the playable walker through the station handoff.
    const walker = game.walker;
    const baggage = kind === 'foot' && hero?.props.has('suitcase') && walker.av?.bones?.RightHandMiddle1
      ? { props: hero.props, group: walker.group, body: {bones: walker.av.bones}, groundAt: hero.groundAt.bind(hero) }
      : null;
    const finish = () => {
      if (baggage) for (const key of ['suitcase','duffel']) {
        const prop = hero.props.get(key);
        if (prop) hero.group.add(prop);
      }
      // put the stand-in back where the player left off
      if (kind === 'foot' && hero) hero.show(true).place({ x: game.walker.x, y: game.walker.y, z: game.walker.z, yaw: game.walker.yaw });
      if (kind === 'drive' && ride) { ride.controlled = false; ride.snap(); game.releaseVehicle?.(ride.pv); ride.hideRider(); }
    };
    if (own.instant) {
      // fast-forward: the player is assumed to have reached the goal
      const p = goal ? resolvePoint(story, goal) : null;
      if (p && kind === 'foot' && hero) hero.place(p);
      if (p && kind === 'drive' && ride) ride.place({ ...p, yaw: ride.yaw });
      return 'skipped';
    }
    if (kind === 'drive') {
      if (!ride) throw new Error('[story] playable drive needs a vehicle');
      if (hero && hero.seated?.vehicle !== ride) hero.seat(ride, 'driver');
      ride.halt();
      ride.controlled = true;
      game.toVehicle(ride.pv);
      ride.hideRider();
    } else {
      const pose = at ? resolvePoint(story, at) : hero ? { x: hero.x, y: hero.seated ? undefined : hero.y, z: hero.z, yaw: hero.yaw } : null;
      if (hero) { if (hero.seated) hero.unseat(); hero.hide(); }
      game.toFoot(pose);
    }
    if (baggage) for (const key of ['suitcase','duffel']) {
      const prop = hero.props.get(key);
      if (prop) walker.group.add(prop);
    }
    playState = { vehicles: allowVehicles, pressed: new Set(), action, baggage };
    enterPlayable();
    game.resetCamera?.(kind === 'drive' ? ride.yaw : game.walker.yaw);
    if (objective) ui.objective?.(objective);
    const goalPoint = goal ? resolvePoint(story, goal) : null;
    marker ||= objectiveMarker(scene);
    marker.set(goalPoint, goal?.radius ?? radius, (x, z) => story.groundAt(x, z));
    if (goalPoint) game.fullmap?.setWaypoint?.(goalPoint.x, goalPoint.z, true, false, {
      story: true, walking: kind === 'foot', via: opts.route,
    });
    const api = {
      story, ctx: own.ctx, vehicle: ride,
      get walker() { return game.walker; }, get car() { return game.car; },
      get player() { return game.mode === 'car' ? game.car : game.walker; },
      near(p, r = radius) { const q = resolvePoint(story, p), me = api.player; return Math.hypot(me.x - q.x, me.z - q.z) <= r; },
      pressed: (code) => playState.pressed.has(code),
    };
    try {
      return await story.task((resolve) => {
        playState.check = () => {
          const a = playState.action, me = api.player;
          prompt = null;
          if (a) {
            const p = resolvePoint(story, a.at ?? goal);
            const close = !p || Math.hypot(me.x - p.x, me.z - p.z) <= (a.radius ?? 2.5);
            if (close) prompt = a.label ?? 'F';
            if (close && playState.pressed.has(a.key ?? 'KeyF')) { resolve('action'); return; }
          }
          if (until?.(api)) resolve('done');
          else if (!until && !a && goalPoint && api.near(goalPoint, goal.radius ?? radius)) resolve('arrived');
          playState.pressed.clear();
        };
      });
    } finally {
      prompt = null; playState = null;
      marker?.set(null);
      if (goalPoint && game.fullmap?.waypoint?.mission) game.fullmap.clearWaypoint();
      ui.objective?.('');
      ui.clearPrompt?.();
      finish();
      if (!aborted) enterCutscene();
    }
  }

  // ------------------------------------------------------------------ ctx
  function makeCtx(def, own) {
    const bound = (p) => story.task((resolve) => Promise.resolve(p).then(resolve, (error) => { console.warn('[story]', error); resolve(); }));
    const ctx = {
      get set() { return set; }, get places() { return places; }, get ui() { return ui; }, get audio() { return audio; },
      get clock() { return clock; }, get instant() { return own.instant; }, get skipped() { return own.dead; },
      world, game, camera, story, actors, vehicles, scene: def, reducedMotion,
      actor, vehicle,
      dismiss(id) { actors.get(id)?.dispose(); },
      prop: (name) => story.makeProp(name),
      wait: (s) => story.wait(s),
      parallel: (...list) => Promise.all(list.flat()),
      shot(spec) {
        if (own.instant) { director.shot({ ...spec, ready: false, duration: 0 }); return Promise.resolve(); }
        return story.task((resolve) => director.shot(spec, resolve));
      },
      say(who, text, opts = {}) {
        const line = typeof who === 'object' ? { ...who } : { who, text, ...opts };
        if (own.instant) return Promise.resolve();
        const words = String(line.text ?? '');
        const duration = line.duration ?? THREE.MathUtils.clamp(1.4 + words.length * .06, 2.2, 7.5);
        const name = line.name ?? NAMES[line.who] ?? line.who ?? '';
        const shown = ui.say({ who: name, id: line.who, text: words, kind: line.kind ?? 'say', duration, voice: line.voice });
        const voiced = line.voice ? audio.voice(line.voice) : null;
        const speaker = actors.get(line.who)?.body;
        const finish = line.kind !== 'think' && line.kind !== 'offscreen'
          ? speaker?.speak?.(words, duration, line.kind) : null;
        return bound(Promise.all([shown, voiced])).finally(() => finish?.());
      },
      fade(to = 'black', seconds = .8) { return bound(ui.fade(to, own.instant ? 0 : seconds)); },
      grade(name) { setGrade(name); },
      time(hour, weather) { setTime(hour, weather); },
      weather(name) { setTime(null, name); },
      letterbox(on) { ui.letterbox?.(on); },
      title(spec) { return own.instant ? Promise.resolve() : bound(ui.title?.(spec)); },
      phone(spec) { return ui.phone?.(spec) ?? { open() {}, close() {} }; },
      cue(name, opts) { if (!own.instant) audio.cue(name, opts); },
      ambience(name, on = true, opts) { audio.ambience(name, on, opts); },
      music(name, on = true) { audio.music(name, on); },
      prefetch(points) {
        story.prefetchPoints = (points ?? []).map((m) => { const p = resolvePoint(story, m); return new THREE.Vector3(p.x, p.y ?? 0, p.z); });
        if (director.current) world.streetTiles?.setCinematicLookahead([...story.prefetchPoints]);
      },
      clearTraffic: (at, radius) => story.clearTraffic(at, radius),
      playable: (opts) => playable(opts, own),
    };
    own.ctx = ctx;
    return ctx;
  }

  // ------------------------------------------------------------------ scenes
  function newToken(instant = false) { return { dead: false, instant, pending: new Set(), ctx: null }; }
  function kill(own) {
    if (!own || own.dead) return;
    own.dead = true;
    for (const reject of own.pending) reject(new StorySkip());
    own.pending.clear();
  }
  // Leave every actor and vehicle at rest so a skipped scene's end() starts from a still frame.
  function settle() {
    timers = [];
    for (const a of actors.values()) a.stop();
    for (const v of vehicles.values()) if (!v.controlled) v.halt();
  }
  async function runBody(def, ctx) {
    if (def.run) return def.run(ctx);
    for (const beat of def.beats ?? []) {
      if (typeof beat === 'function') { await beat(ctx); continue; }
      for (const [name, args] of Object.entries(beat)) await ctx[name](...(Array.isArray(args) ? args : [args]));
    }
  }
  async function prepare(def, ctx) {
    if (def.cast?.length && modules.cast?.loadCast) await optional('cast load', () => modules.cast.loadCast(def.cast));
    await useSet(def.set);
    if (def.hour != null || def.weather) setTime(def.hour, def.weather);
    if (def.grade !== undefined) setGrade(def.grade);
    // actors outside the scene's cast step out of frame until a scene calls them again
    if (def.cast) for (const [id, a] of actors) if (!def.cast.includes(id) && !a.seated?.vehicle?.controlled) a.hide();
    await def.setup?.(ctx);
  }
  async function endScene(def, skipped) {
    settle();
    if (!def.end) return;
    const own = newToken(true);
    const previous = token;
    token = own;
    try { await def.end(makeCtx(def, own), { skipped }); } catch (error) { if (!(error instanceof StorySkip)) console.error('[story] end of', def.id, error); }
    token = previous;
  }
  async function runScene(def, index, options) {
    scene_ = def;
    const own = token = newToken();
    const ctx = makeCtx(def, own);
    options.onScene?.(def.id, index);
    await prepare(def, ctx);
    if (aborted) return false;
    enterCutscene();
    if (revealPending) { revealPending = false; if (def.fadeIn !== false) ui.fade?.('clear', .5); }
    let skipped = false;
    try { await runBody(def, ctx); } catch (error) {
      skipped = true;
      if (!(error instanceof StorySkip)) console.error('[story] scene', def.id, error);
    }
    kill(own);
    if (aborted) return false;
    if (skipped) {
      ui.clear?.();
      await ui.fade?.('black', .25);
      revealPending = true;
    }
    await endScene(def, skipped);
    return true;
  }

  async function play(script, options = {}) {
    if (mode !== 'idle') throw new Error('[story] a chapter is already playing');
    chapter = script; aborted = false; clock = 0; timers = [];
    mode = 'loading';
    await loadModules();
    const env = game.envCore;
    if (env) savedEnv = { mode: env.mode, custom: { ...env.custom } };
    if (game.post) { userLens = game.post.lens; }
    const everyone = [...new Set(script.scenes.flatMap((s) => s.cast ?? []))];
    const castReady = modules.cast?.loadCast(everyone).catch(error => console.warn('[story] cast', error));
    if (game.mode === 'car') game.toFoot(null);
    director.adopt();
    enterCutscene();
    const from = options.resume ?? options.from;
    let start = typeof from === 'number' ? from : Math.max(0, script.scenes.findIndex((s) => s.id === from));
    if (start >= script.scenes.length) start = 0;
    // Earlier end hooks spawn seated actors too. Don't cache fallback bodies while their models load.
    if (start > 0) await castReady;
    // resuming: earlier scenes' end states are applied instantly, so the world is as if they had played
    for (let i = 0; i < start; i++) await endScene(script.scenes[i], true);
    if (start > 0) { await ui.fade?.('black', 0); revealPending = true; }
    let last = null;
    for (let i = start; i < script.scenes.length && !aborted; i++) {
      last = script.scenes[i];
      if (!await runScene(last, i, options)) break;
    }
    const result = { id: script.id, completed: !aborted, scene: last?.id ?? null };
    finishChapter();
    options.onDone?.(result);
    return result;
  }

  function finishChapter() {
    const hero = actors.get('raghu');
    const pose = hero && !hero.hidden ? { x: hero.x, y: hero.seated ? undefined : hero.y, z: hero.z, yaw: hero.yaw } : null;
    for (const v of vehicles.values()) if (v.controlled) { v.controlled = false; game.releaseVehicle?.(v.pv); }
    for (const a of [...actors.values()]) a.dispose();
    for (const v of [...vehicles.values()]) v.dispose();
    if (set) { try { set.dispose(); } catch (error) { console.warn('[story] set dispose', error); } }
    set = null; setName = null;
    marker?.dispose(); marker = null;
    director.clear();
    story.prefetchPoints = [];
    setGrade('day');
    if (game.post) { game.post.cinematic(null); if (userLens != null) game.post.lens = userLens; }
    const env = game.envCore;
    if (env && savedEnv) { env.setMode(savedEnv.mode); Object.assign(env.custom, savedEnv.custom); env.updateEnv(1); game.applyNight?.(); game.syncEnv?.(); }
    ui.letterbox?.(false); ui.hideSkip?.(); ui.objective?.(''); ui.clear?.();
    ui.fade?.('clear', .5);
    audio.stopAll?.();
    mode = 'idle';
    game.toFoot(pose);
    game.cutscene?.(false);
    game.resetCamera?.(pose?.yaw);
    scene_ = null; token = null; chapter = null; playState = null; prompt = null;
  }

  function skipScene() {
    if (mode !== 'cutscene' || !token || token.instant || scene_?.skippable === false) return false;
    kill(token);
    settle();
    return true;
  }
  // End the chapter now (career abandon, debug). The player is left on foot where Raghu stood.
  function stop() {
    if (mode === 'idle') return;
    aborted = true;
    kill(token);
    settle();
  }

  // ------------------------------------------------------------------ frame hooks (main.js)
  function update(dt) {
    if (mode === 'idle' || mode === 'loading') return;
    clock += dt;
    if (timers.length) {
      const due = timers.filter((t) => t.at <= clock + 1e-6);
      if (due.length) { timers = timers.filter((t) => t.at > clock + 1e-6); for (const t of due) t.resolve(); }
    }
    director.update(dt);
    // streets still loading under a cut: cover the frame instead of showing holes
    if (mode === 'cutscene' && director.stalled > .2 && !stallCovered) { stallCovered = true; ui.fade?.('black', .2); }
    else if (stallCovered && !director.stalled) { stallCovered = false; ui.fade?.('clear', .35); }
    for (const v of vehicles.values()) v.update(dt);
    set?.update?.(dt, clock);
    for (const a of actors.values()) if (!a.hidden) a.update(dt);
    marker?.update(clock);
    if (playState?.baggage) {
      const carrier = playState.baggage;
      carrier.body.time = clock;
      carrier.speed = game.walker.speed;
      carrier.y = game.walker.y;
      carryLuggage(carrier, dt);
    }
    if (playState?.check) playState.check();
    const post = game.post;
    if (post) { baseBloom = post.bloom; baseThreshold = post.threshold; baseWarmth = post.warmth; }
  }
  // Pose actors and (in a cutscene) the camera for this drawn frame. Returns true when it posed the camera.
  function present(dt, alpha) {
    if (mode === 'idle' || mode === 'loading') return false;
    for (const v of vehicles.values()) v.present(alpha);
    for (const a of actors.values()) if (!a.hidden) a.present(alpha);
    const post = game.post;
    if (post && baseBloom != null) {
      if (grade) {
        lens.shot.grade = grade; lens.dof = mode === 'cutscene' ? director.dof() : 0;
        post.cinematic(lens, camera);
        post.bloom = baseBloom * (grade.bloom ?? 1);
        post.threshold = baseThreshold * (grade.threshold ?? 1);
        post.warmth = Math.max(baseWarmth, grade.warmth ?? 0);
        post.lens = grade.lens ?? userLens ?? 1;
      } else {
        const dof = mode === 'cutscene' ? director.dof() : 0;
        lens.shot.grade = NEUTRAL; lens.dof = dof;
        post.cinematic(dof ? lens : null, camera);
        if (userLens != null) post.lens = userLens;
      }
    }
    if (mode !== 'cutscene' || !director.current) return false;
    director.present(alpha, dt);
    game.sky?.position.copy(camera.position);
    const f = director.focus;
    game.updateSunShadow?.(f.x, f.y, f.z);
    return true;
  }
  // Keyboard during the story. Returns true when the key belongs to the story (main.js then ignores it).
  function key(e) {
    if (mode === 'idle') return false;
    if (mode === 'playable') {
      if (playState && !e.repeat) playState.pressed.add(e.code);
      return false;
    }
    if (['KeyN', 'Tab', 'F11', 'F12'].includes(e.code)) return false;
    if (e.code === 'Escape' && !e.repeat) { e.preventDefault(); skipScene(); }
    return true;
  }
  // Pressed actions from the game's own input (touch buttons, gamepad) while the player has control.
  function input(once) {
    if (mode !== 'playable' || !playState) return;
    for (const code of once) playState.pressed.add(code);
    const actionKey = playState.action?.key ?? 'KeyF';
    if (prompt != null && once.has(actionKey)) once.delete(actionKey);
  }
  function dispose() {
    stop();
    ui?.destroy?.();
    audio?.dispose?.();
  }
  return story;
}
