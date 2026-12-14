import * as THREE from 'three';
import { introAudio } from './cues.js';
import { shotGrade } from './grade.js';
import { sampleAtalDrive } from '../realmap/bailey-road.js';

const SEEN = 'patna.cinematic.v1';
const clamp = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;
const smooth = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);
const point = ([x, y, z]) => new THREE.Vector3(x, y, z);

function interpolate(keys, progress) {
  const index = progress * (keys.length - 1);
  const first = Math.floor(index);
  return mix(keys[first], keys[Math.min(first + 1, keys.length - 1)], index - first);
}

function roadPoint(lane, start, [offset, height, side]) {
  const { x, y, z, yaw } = sampleAtalDrive(lane, start + offset);
  return new THREE.Vector3(x + Math.cos(yaw) * side, y + height, z - Math.sin(yaw) * side);
}

function makeShots(timeline, variant, driveLane) {
  const entries = variant === 'full' ? timeline.shots.map(s => [s.id, s.duration]) : timeline[variant];
  let start = 0;
  const shots = [];
  for (const [id, duration] of entries) {
    const shot = { ...timeline.shots.find(s => s.id === id), start, duration };
    if (shot.drive && !driveLane) continue;
    const worldPoint = shot.drive ? coordinates => roadPoint(driveLane, shot.drive[0], coordinates) : point;
    const path = shot.pose.map(worldPoint);
    const aim = shot.look.map(worldPoint);
    shot.path = new THREE.CatmullRomCurve3(path);
    shot.target = new THREE.CatmullRomCurve3(aim);
    shot.grade = shotGrade(shot);
    shot.prefetch = [...path, ...aim];
    shots.push(shot);
    start += duration;
  }
  return shots;
}

export async function createIntro({ camera, world, quality, query, sound, traffic, driveLane, onPrepare, onWarm, onFrame, onClose }) {
  const response = await fetch(new URL('./timeline.json', import.meta.url));
  if (!response.ok) throw Error('Cinematic timeline could not be loaded');
  const timeline = await response.json();
  let seen = false;
  try { seen = localStorage.getItem(SEEN) === '1'; } catch {}
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const light = quality.low || matchMedia('(pointer: coarse)').matches;
  const variant = calm ? 'calm' : query.get('intro') === 'full' ? 'full' : seen ? 'short' : light ? 'light' : 'standard';
  const shots = makeShots(timeline, variant, driveLane);
  const platformIndex = shots.findIndex(shot => shot.anchor === 'platform');
  const stationAnchor = { x: -1910, z: -300 };
  const stationPrepared = await onPrepare(shots, platformIndex >= 0 && !light);
  const offline = query.has('debug') && query.get('introClock') === 'fixed';
  const duration = shots.at(-1).start + shots.at(-1).duration;
  const soundtrack = offline && sound ? new OfflineAudioContext(2, 48000 * duration, 48000) : null;
  const audio = introAudio(timeline.bpm, !sound, soundtrack);
  const root = document.getElementById('cinematic');
  const gate = document.getElementById('cineGate');
  const skip = document.getElementById('cineSkip');
  const caption = document.getElementById('cinePlace');
  const title = document.getElementById('cineTitle');
  const blackout = document.getElementById('cineBlack');
  const titleGrid = document.getElementById('cineGrid');
  const abort = new AbortController();
  const options = { signal: abort.signal };
  const aim = new THREE.Vector3(), desired = new THREE.Vector3(), prior = new THREE.Vector3();
  const bikeAim = new THREE.Vector3();
  const focus = { x: 0, z: 0, y: 0, vx: 0, vz: 0, speed: 0 };
  const initialTileFailures = world.streetTiles?.failed ?? 0;
  const data = { variant, frames: [], stalls: [], ended: false, shot: null, reason: null, tileFailures: 0 };
  let stage = 'gate', index = 0, local = 0, last = 0, waiting = 0, frameId, quitResolve;
  let wash = 1, pace = light ? .8 : 1, late = 0, samples = 0, probeAt = 0, healthy = 0, bike = null;
  let bikeWeight = 0;
  let previousPosition = false, playedTime = 0;
  const result = new Promise(resolve => { quitResolve = resolve; });
  if (query.has('debug')) window.__intro = data;
  drawGrid();
  const first = shots[0];
  prefetch(first, shots[1]);
  for (const shot of shots) {
    if (!light && shot.warm && (!shot.anchor || stationPrepared)) onWarm(apply(shot, 0));
  }
  previousPosition = false;
  if (ready(first)) {
    // Allocate the cinematic render targets and draw the river while the gate
    // still covers the canvas. First-use GPU work stays out of the opening beat.
    onFrame(apply(first, 0), 1 / 60);
    previousPosition = false;
  }
  document.getElementById('loading').dataset.choosing = 'true';
  root.hidden = false;
  gate.hidden = false;
  gate.querySelector('button').focus({ preventScroll: true });
  if (matchMedia('(pointer: coarse)').matches) title.querySelector('small').textContent = 'Tap to continue';

  function transform(vector, anchor) {
    if (!anchor) return;
    const { x, y, z, tx, tz } = anchor;
    const forward = vector.x, across = vector.z;
    vector.set(x + forward * tx + across * tz, y + vector.y, z + forward * tz - across * tx);
  }

  function prefetch(shot, next) {
    const positions = next?.anchor ? [stationAnchor] : next?.prefetch.slice(0, 3) || [];
    // Night travels more than two kilometres. Warm a short window in direction
    // of motion, in addition to the next cut, while the current camera moves.
    const ahead = [];
    for (const span of [.08, .16]) {
      const p = shot.path.getPoint(Math.min(1, local / shot.duration + span));
      transform(p, shot.anchor ? world.cinematicPlatform?.() : null);
      if (!shot.anchor || world.cinematicPlatform?.()) ahead.push(p);
    }
    if (next && !next.anchor) positions.push(next.prefetch[next.pose.length]);
    const prepareStation = next && index < platformIndex && (stationPrepared || platformIndex - index <= 3);
    world.streetTiles?.setCinematicLookahead([...ahead, ...positions, ...(prepareStation ? [stationAnchor] : [])]);
    if (world.chunks) world.chunks.cinematicNext = positions[0] || null;
  }

  function ready(shot) {
    if (shot.anchor && !world.cinematicPlatform?.()) return false;
    const p = shot.path.getPoint(0, desired);
    transform(p, shot.anchor ? world.cinematicPlatform() : null);
    const target = shot.target.getPoint(0, aim);
    transform(target, shot.anchor ? world.cinematicPlatform() : null);
    return !world.streetTiles || (world.streetTiles.readyAt(p.x, p.z) &&
      world.streetTiles.readyAt(shot.anchor ? p.x : target.x, shot.anchor ? p.z : target.z));
  }

  function pathProgress(shot, elapsed) {
    const u = clamp(elapsed / shot.duration, 0, 1);
    return shot.drive || shot.id === 'night' ? u : mix(u, u * u * (3 - 2 * u), calm ? .9 : .42);
  }

  function nextPointReady(shot, dt) {
    if (!world.streetTiles) return true;
    const p = shot.path.getPoint(pathProgress(shot, local + dt), desired);
    transform(p, shot.anchor ? world.cinematicPlatform?.() : null);
    return world.streetTiles.readyAt(p.x, p.z);
  }

  function apply(shot, dt) {
    const u = clamp(local / shot.duration, 0, 1);
    const movement = pathProgress(shot, local);
    const anchor = shot.anchor ? world.cinematicPlatform?.() : null;
    const eye = shot.path.getPoint(movement, desired);
    shot.target.getPoint(movement, aim);
    transform(eye, anchor); transform(aim, anchor);
    if (shot.id === 'river') {
      eye.y = (world.waterline?.() ?? eye.y - 1) + 1.03;
      const boat = world.river?.cinematicBoat?.();
      if (boat) {
        // Track the stern from the pole side and close on the stroke.
        const side = 12.8 - 7.3 * movement;
        const along = -4.7 + 3.9 * movement;
        eye.x = boat.x + side * boat.dz + along * boat.dx;
        eye.z = boat.z - side * boat.dx + along * boat.dz;
        eye.y += .34 * movement;
        const stern = .55 + 1.85 * movement;
        aim.x = boat.x - stern * boat.dx;
        aim.z = boat.z - stern * boat.dz;
        aim.y = eye.y - .10;
      }
    }
    if (shot.followBike && !light && !calm) {
      if (!bike?.active || Math.hypot(bike.x - eye.x, bike.z - eye.z) > 42) bike = null;
      if (!bike && bikeWeight < .025) {
        const dx = aim.x - eye.x, dz = aim.z - eye.z;
        bike = traffic.near(eye.x, eye.z, 38).find(v => v.active && v.type === 'bike' && v.speed > 2 &&
          (v.x - eye.x) * dx + (v.z - eye.z) * dz > 0);
        if (bike) bikeAim.set(bike.x, bike.y + .65, bike.z);
      }
      const smoothing = 1 - Math.exp(-7 * dt);
      if (bike) {
        bikeAim.x = mix(bikeAim.x, bike.x, smoothing);
        bikeAim.y = mix(bikeAim.y, bike.y + .65, smoothing);
        bikeAim.z = mix(bikeAim.z, bike.z, smoothing);
      }
      bikeWeight = mix(bikeWeight, bike ? smooth(u, 0, .27) * .55 : 0, smoothing);
      aim.lerp(bikeAim, bikeWeight);
    } else { bike = null; bikeWeight = 0; }
    if (!calm && shot.motion === 'street') {
      eye.y += Math.sin(local * 6.1) * .035;
      eye.z += Math.cos(local * 4.9) * .055;
    }
    camera.position.copy(eye);
    camera.up.set(0, 1, 0);
    camera.lookAt(aim);
    const pan = !calm && shot.pan ? 1 - smooth(local, 0, .28) : 0;
    camera.rotateY(pan * -.12);
    const focalLength = shot.lens * (1 + (!calm && shot.motion === 'street' ? Math.sin(Math.PI * u) * .032 : 0));
    camera.setFocalLength(focalLength);
    camera.updateMatrixWorld();
    focus.x = shot.anchor ? eye.x : mix(eye.x, aim.x, .24);
    focus.z = shot.anchor ? eye.z : mix(eye.z, aim.z, .24);
    focus.y = world.heightAt(focus.x, focus.z);
    focus.vx = dt && previousPosition ? clamp((eye.x - prior.x) / dt, -240, 240) : 0;
    focus.vz = dt && previousPosition ? clamp((eye.z - prior.z) / dt, -240, 240) : 0;
    focus.speed = Math.hypot(focus.vx, focus.vz);
    prior.copy(eye); previousPosition = true;
    const lamps = shot.light;
    const n = Math.floor(u * (lamps.length - 1)), b = u * (lamps.length - 1) - n;
    const [hour, rain, fog, cloud] = lamps[n].map((a, j) => mix(a, lamps[Math.min(lamps.length - 1, n + 1)][j], b));
    const flash = !calm && !light && shot.strike ? Math.max(0, 1 - Math.abs(local - shot.strike) / .22) * .31 : 0;
    return {
      hour, rain, fog, cloud, flash, focus, aim, shot, progress: movement, elapsed: playedTime,
      wet: shot.wet ?? 0, puddle: shot.puddle ?? 0, exposure: interpolate(shot.exposure, u),
      dof: !light && !calm && shot.softFocus ? interpolate(shot.focus, u) : 0,
      scale: pace, sim: (shot.speed || 1) * dt,
    };
  }

  function close(reason) {
    if (stage === 'menu' || stage === 'closed') return;
    stage = 'menu'; data.reason = reason; data.ended = true;
    data.tileFailures = (world.streetTiles?.failed ?? 0) - initialTileFailures;
    audio.stop();
    abort.abort();
    skip.hidden = true;
    gate.hidden = true;
    caption.textContent = '';
    root.dataset.mode = 'menu';
    root.style.pointerEvents = 'none';
    title.style.opacity = '0';
    if (reason === 'complete' || reason === 'skip') {
      try { localStorage.setItem(SEEN, '1'); } catch {}
    }
    if (wash >= .97 || !previousPosition) {
      // A skip during the first black frame still reveals a valid scene.
      index = 0; local = 0;
      previousPosition = false;
    }
    wash = 0;
    blackout.style.opacity = '0';
    world.streetTiles?.setCinematicLookahead([]);
    if (world.chunks) world.chunks.cinematicNext = null;
    quitResolve({
      end() {
        stage = 'closed';
        cancelAnimationFrame(frameId);
        root.hidden = true;
        onClose();
      },
    });
  }

  function play(event) {
    if (stage !== 'gate' || event.repeat) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    stage = 'play'; root.dataset.mode = 'play';
    gate.hidden = true; skip.hidden = false;
    skip.focus({ preventScroll: true, focusVisible: false });
    audio.unlock();
  }

  gate.querySelector('button').addEventListener('click', play, options);
  document.getElementById('gateSkip').addEventListener('click', () => close('skip'), options);
  skip.addEventListener('click', () => close('skip'), options);
  root.addEventListener('click', event => {
    if (event.target.closest('button')) return;
    if (stage === 'gate') play(event);
    else if (stage === 'play') close('skip');
  }, options);
  window.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || ['Tab', 'Shift', 'Control', 'Meta', 'Alt'].includes(event.key)) return;
    if (stage === 'gate' && event.target.closest?.('#gateSkip') && ['Space', 'Enter'].includes(event.code)) return;
    if (stage === 'gate' && event.code !== 'Escape') return play(event);
    if (event.code !== 'Escape' && event.code !== 'Enter' && event.code !== 'NumpadEnter') return;
    event.preventDefault(); event.stopImmediatePropagation();
    close('skip');
  }, { ...options, capture: true });
  document.addEventListener('visibilitychange', () => { last = 0; audio.pause(document.hidden); }, options);

  // Draw a stencil from the same game route and city street data behind the final title.
  function drawGrid() {
    const ctx = titleGrid.getContext('2d');
    ctx.lineWidth = .55;
    for (const street of world.streets || []) {
      if (street.cls > 2) continue;
      ctx.beginPath();
      for (const [i, [x, z]] of street.pts.entries()) {
        const a = 300 + z * .096, b = 130 - x * .071;
        if (i) ctx.lineTo(a, b); else ctx.moveTo(a, b);
      }
      ctx.strokeStyle = street.cls === 0 ? '#f2bb70' : '#598f9b';
      ctx.stroke();
    }
  }

  function frame(now) {
    if (stage === 'closed') return;
    frameId = requestAnimationFrame(safeFrame);
    if (document.hidden || stage === 'gate') return;
    const interval = last ? now - last : 0;
    if (stage === 'menu' && interval < 1000 / 30) return;
    last = now;
    if (stage === 'menu' && !previousPosition) return;
    const dt = Math.min(interval / 1000, .065);
    const precedingTime = playedTime;
    let shot = shots[index];
    if (stage === 'play') {
      if (local < shot.duration) {
        if ((local > 0 || ready(shot)) && nextPointReady(shot, dt)) {
          if (data.shot !== shot.id) {
            caption.textContent = shot.place;
            data.shot = shot.id;
            previousPosition = false;
          }
          waiting = 0;
          local = Math.min(shot.duration, local + dt);
          playedTime = shot.start + local;
        } else waiting += dt;
      } else if (shots[index + 1] && ready(shots[index + 1])) {
        shot = shots[++index]; local = 0; waiting = 0;
      } else if (!shots[index + 1]) close('complete');
      else waiting += dt;
      if (waiting > 0 && data.stalls.at(-1)?.shot !== shot.id) data.stalls.push({ shot: shot.id, seconds: 0 });
      if (waiting > 0) data.stalls.at(-1).seconds = waiting;
      if (waiting > 8) close('stream-timeout');
      if (interval > 17.5) late++;
      samples++;
      if (now - probeAt > 1000) {
        if (samples > 24 && late / samples > .09) {
          pace = Math.max(light ? .65 : .82, pace - .06);
          healthy = 0;
        } else if (samples > 24 && late / samples < .02 && ++healthy >= 3) {
          pace = Math.min(light ? .8 : 1, pace + .06);
          healthy = 0;
        } else if (late / Math.max(1, samples) >= .02) healthy = 0;
        probeAt = now; late = samples = 0;
      }
      if (shot.id === 'title') {
        title.hidden = false;
        title.style.setProperty('--reveal', smooth(local, .28, 2.3));
        title.querySelector('small').style.opacity = smooth(local, 2.5, 3.2);
      }
    }

    shot = shots[index];
    prefetch(shot, stage === 'play' ? shots[index + 1] : null);
    const visual = apply(shot, stage === 'menu' ? dt : playedTime - precedingTime);
    if (stage === 'play') {
      const dark = waiting > 0 && local === 0 || data.shot === null || (shot.anchor && !world.cinematicPlatform?.()) ? 1
        : index === 0 ? 1 - smooth(local, .25, 2.15) : 0;
      wash = mix(wash, dark, 1 - Math.exp(-12 * dt));
      blackout.style.opacity = String(wash);
      if (local > 0) audio.update(shot, shot.start + local);
    }
    const started = query.has('debug') ? performance.now() : 0;
    onFrame(visual, dt);
    if (stage === 'play' && interval > 0 && local > 0 && query.has('debug')) {
      data.local = local;
      data.frames.push({ shot: shot.id, ms: interval, work: performance.now() - started,
        unpublishedGround: world.streetTiles ? !world.streetTiles.readyAt(camera.position.x, camera.position.z) : false });
    }
  }

  // Offline recording advances on the export clock. A streamed frame is
  // retried at the same time until its scenery is ready, then captured once.
  function captureFrame(seconds, dt) {
    if (stage !== 'play') throw new Error('Begin the cinematic before capturing');
    const next = shots.findIndex(shot => seconds < shot.start + shot.duration);
    if (next < 0) {
      close('complete');
      return null;
    }
    const shot = shots[next];
    const changed = data.shot !== shot.id;
    index = next;
    local = seconds - shot.start;
    if (changed) previousPosition = false;
    prefetch(shot, shots[index + 1]);
    if ((changed && !ready(shot)) || !nextPointReady(shot, 0)) {
      onFrame(apply(shot, 0), 0);
      return false;
    }
    playedTime = seconds;
    data.shot = shot.id;
    data.local = local;
    caption.textContent = shot.place;
    if (shot.id === 'title') {
      title.hidden = false;
      title.style.setProperty('--reveal', smooth(local, .28, 2.3));
      title.querySelector('small').style.opacity = smooth(local, 2.5, 3.2);
    }
    blackout.style.opacity = String(index === 0 ? 1 - smooth(local, .25, 2.15) : 0);
    onFrame(apply(shot, dt), dt);
    audio.update(shot, seconds);
    return shot.id;
  }

  function safeFrame(now) {
    try { frame(now); } catch (error) {
      cancelAnimationFrame(frameId);
      console.error('[cinematic]', error);
      close('error');
    }
  }
  // Keep the error boundary on every animation frame, including preparation.
  if (offline) {
    window.__introCapture = { duration, frame: captureFrame, audio: () => soundtrack?.startRendering() };
  } else {
    frameId = requestAnimationFrame(safeFrame);
  }
  return result;
}
