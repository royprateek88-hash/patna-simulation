// Story camera director and colour grades. A shot is a camera path (Catmull-Rom through `pose` marks) aimed
// along `look` marks or at a followed actor / vehicle, optionally expressed in the local frame of a moving
// anchor (the train coach), with a focal length, an ease and an optional blend from the previous camera.
// Like the opening cinematic (src/intro/director.js) a shot does not start its clock until the streamed
// street tiles under its first frame are ready, and it keeps the tiles along its path warm while it plays.
import * as THREE from 'three';
import { resolvePoint } from './actors.js';

const clamp = THREE.MathUtils.clamp, mix = THREE.MathUtils.lerp;
const EASE = {
  linear: (u) => u,
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
  inOut: (u) => u * u * (3 - 2 * u),
};

// Grades for the post chain's cinematic composite (screen-effects draw.cinematic): tint and saturation in the
// finish pass, plus bloom / threshold / lens (vignette) multipliers applied on top of the live day-night values.
export const GRADES = {
  day: null,
  dawn: { tint: [.93, .975, 1.06], saturation: .84, bloom: 1.12, threshold: 1, lens: 1.2, warmth: .15 },
  dusk: { tint: [1.07, 1.0, .9], saturation: 1.04, bloom: 1.2, threshold: .95, lens: 1.3, warmth: .55 },
  // warm sepia, soft vignette, lifted blacks (the lift comes from the low threshold bloom and warmth)
  memory: { tint: [1.05, 1.0, .94], saturation: .91, bloom: 1.14, threshold: .96, lens: 1.28, warmth: .25, memory: true },
  night: { tint: [.97, .995, 1.065], saturation: 1.1, bloom: 1.1, threshold: 1, lens: 1.2, warmth: 0 },
};

// Rotate a local [right, up, forward] offset into the frame { x, y, z, yaw } (yaw 0 faces +Z).
function toFrame(out, p, f) {
  if (!f) return out.set(p.x, p.y ?? 0, p.z);
  const c = Math.cos(f.yaw ?? 0), s = Math.sin(f.yaw ?? 0);
  return out.set(f.x + p.x * c + p.z * s, (f.y ?? 0) + (p.y ?? 0), f.z - p.x * s + p.z * c);
}

export function createDirector(story) {
  const { camera, world } = story;
  const calm = story.reducedMotion;
  const eye = new THREE.Vector3(), aim = new THREE.Vector3(), tmp = new THREE.Vector3();
  const fromEye = new THREE.Vector3(), fromAim = new THREE.Vector3(), smoothAim = new THREE.Vector3();
  const lastEye = new THREE.Vector3(), lastAim = new THREE.Vector3();
  const focus = { x: 0, y: 0, z: 0, vx: 0, vz: 0, speed: 0 };
  let shot = null, posed = false, previousFocus = null, waitingFor = 0;
  const lookahead = [];

  // where a mark is in the world (with the shot's anchor frame applied to plain coordinates)
  function frameOf(anchor) {
    if (!anchor) return null;
    if (anchor.frame) return anchor.frame();
    if (anchor.isActor || anchor.isStoryVehicle) return { x: anchor.x, y: anchor.y, z: anchor.z, yaw: anchor.yaw };
    if (typeof anchor === 'string') return resolvePoint(story, anchor);
    return anchor;
  }
  function subjectPoint(out, target, offset, frame = target) {
    // an actor's face height, a vehicle's cabin height, offset in the subject's own frame
    const base = target.isActor ? [0, target.height, 0] : target.isStoryVehicle ? [0, 1.05, 0] : [0, 0, 0];
    const o = offset ?? base;
    return toFrame(out, { x: o[0], y: o[1], z: o[2] }, frame);
  }
  function markToVector(m, frame, out) {
    if (m?.isActor || m?.isStoryVehicle) return subjectPoint(out, m);
    const p = resolvePoint(story, m);
    // named anchors are world marks already; plain coordinates are local to the anchor
    if (frame && typeof m !== 'string') return toFrame(out, p, frame);
    return out.set(p.x, p.y ?? world.heightAt(p.x, p.z) + 1.6, p.z);
  }
  const curve = (marks, frame) => {
    const list = Array.isArray(marks) && (Array.isArray(marks[0]) || typeof marks[0] === 'object' || typeof marks[0] === 'string') ? marks : [marks];
    return { list, frame, points: list.map(() => new THREE.Vector3()) };
  };
  function sampleCurve(c, u, out) {
    const frame = frameOf(c.frame);
    c.list.forEach((m, i) => markToVector(m, frame, c.points[i]));
    if (c.points.length === 1) return out.copy(c.points[0]);
    if (c.points.length === 2) return out.lerpVectors(c.points[0], c.points[1], u);
    (c.spline ||= new THREE.CatmullRomCurve3(c.points, false, 'centripetal')).getPoint(u, out);
    return out;
  }

  // Begin a shot; the returned promise resolves when its duration has played (immediately for a held frame).
  function begin(spec, resolve) {
    const s = {
      spec, local: 0, duration: Math.max(0, spec.duration ?? 0), resolve, started: spec.ready === false,
      ease: typeof spec.ease === 'function' ? spec.ease : EASE[calm ? 'inOut' : spec.ease ?? 'inOut'] ?? EASE.inOut,
      lens: spec.lens ?? 35, toLens: spec.toLens ?? spec.lens ?? 35,
      blend: posed && spec.blend ? spec.blend * (calm ? 1.4 : 1) : 0,
      shake: calm ? 0 : spec.shake ?? 0, roll: calm ? 0 : spec.roll ?? 0, dof: spec.dof ?? 0, wait: 0, ticks: 0,
    };
    const anchor = spec.anchor === 'set' ? story.set : spec.anchor;
    // A camera bolted to a moving coach must track in the same reference
    // frame. World-space easing at 16 m/s used to aim two seats behind.
    s.attached = !!(anchor?.frame || spec.follow);
    if (s.attached) s.blend = 0;
    if (spec.pose) s.pose = curve(spec.pose, anchor);
    if (spec.look && !(spec.look.isActor || spec.look.isStoryVehicle)) s.look = curve(spec.look, anchor);
    else s.target = spec.look ?? spec.follow ?? null;
    if (!s.pose && !s.target) throw new Error('[story] a shot needs pose or follow');
    s.follow = spec.follow ?? null;
    fromEye.copy(lastEye); fromAim.copy(lastAim);
    shot = s;
    prefetch(s);
    if (story.instant || s.duration === 0) { s.local = s.duration; s.started = true; resolve?.(); s.resolve = null; }
    return s;
  }
  function prefetch(s) {
    lookahead.length = 0;
    const add = (c) => { if (!c) return; const frame = frameOf(c.frame); for (const m of c.list) lookahead.push(markToVector(m, frame, new THREE.Vector3())); };
    add(s.pose); add(s.look);
    if (s.target) lookahead.push(subjectPoint(new THREE.Vector3(), s.target));
    for (const p of story.prefetchPoints) lookahead.push(p);
    world.streetTiles?.setCinematicLookahead(lookahead);
    if (world.chunks) world.chunks.cinematicNext = lookahead[lookahead.length - 1] ?? null;
  }
  function ready(s) {
    if (!world.streetTiles || story.set?.group?.visible) return true;
    pose(s, 0, eye, aim);
    return world.streetTiles.readyAt(eye.x, eye.z) && world.streetTiles.readyAt(aim.x, aim.z);
  }
  // Both ends of a chase shot must use the same interpolated pose as the
  // rendered root. Streaming readiness still uses simulation coordinates.
  const displayed = {};
  // camera position and aim point at shot time t
  function pose(s, t, outEye, outAim, presenting = false) {
    let frame = s.follow;
    if (presenting && frame?.group && !frame.seated && (frame.isActor || frame.isStoryVehicle)) {
      const {position, rotation} = frame.group;
      displayed.x = position.x;
      displayed.y = position.y;
      displayed.z = position.z;
      displayed.yaw = rotation.y;
      frame = displayed;
    }
    const u = s.duration ? s.ease(clamp(t / s.duration, 0, 1)) : 1;
    if (s.target) subjectPoint(outAim, s.target, s.spec.aim, s.target === s.follow ? frame : s.target);
    else sampleCurve(s.look, u, outAim);
    if (s.pose) sampleCurve(s.pose, u, outEye);
    else {
      // chase: an offset in the followed subject's frame (default behind and above its shoulder)
      const o = s.spec.offset ?? [0, 2.1, -5.2];
      toFrame(outEye, { x: o[0], y: o[1], z: o[2] }, frame);
    }
    return u;
  }

  return {
    focus,
    get current() { return shot; },
    get stalled() { return waitingFor; },
    shot(spec, resolve) { return begin(spec, resolve); },
    // one fixed tick: shot clock and stream readiness
    update(dt) {
      const s = shot;
      if (!s) return;
      if (!s.started) {
        if (ready(s) || s.wait > 8) { s.started = true; waitingFor = 0; }
        else { s.wait += dt; waitingFor = s.wait; return; }
      }
      if (s.local < s.duration) {
        s.local = Math.min(s.duration, s.local + dt);
        if (s.local >= s.duration && s.resolve) { const done = s.resolve; s.resolve = null; done(); }
      }
      if (++s.ticks % 30 === 0) prefetch(s);
    },
    // drawn frame: pose the camera between ticks
    present(alpha, dt) {
      const s = shot;
      if (!s) return false;
      const t = Math.max(0, Math.min(s.duration, s.local - (1 - alpha) * story.tick * (s.local < s.duration ? 1 : 0)));
      const u = pose(s, t, eye, aim, true);
      if (s.target && !s.attached) {
        // a followed subject is tracked with a little lag, like an operator would
        if (!s.smoothed) { smoothAim.copy(aim); s.smoothed = true; }
        smoothAim.lerp(aim, 1 - Math.exp(-(calm ? 4 : 7) * dt));
        aim.copy(smoothAim);
      }
      if (s.blend && s.local < s.blend) {
        const k = EASE.inOut(clamp(t / s.blend, 0, 1));
        eye.lerpVectors(fromEye, eye, k); aim.lerpVectors(fromAim, aim, k);
      }
      lastEye.copy(eye); lastAim.copy(aim);
      if (s.shake) {
        const c = story.clock;
        eye.x += Math.sin(c * 1.9) * .022 * s.shake + Math.sin(c * 5.3) * .006 * s.shake;
        eye.y += Math.sin(c * 2.6 + 1) * .018 * s.shake;
        aim.x += Math.sin(c * 1.3 + 2) * .03 * s.shake;
      }
      camera.position.copy(eye);
      camera.up.set(0, 1, 0);
      camera.lookAt(aim);
      if (s.roll) camera.rotateZ(s.roll);
      camera.setFocalLength(mix(s.lens, s.toLens, u));
      camera.updateMatrixWorld();
      posed = true;
      // the streaming / crowd / traffic focus sits on the subject when it is near, between eye and aim otherwise
      const d = eye.distanceTo(aim), k = d < 60 ? .85 : .24;
      tmp.lerpVectors(eye, aim, k);
      if (previousFocus && dt > 0) {
        focus.vx = clamp((tmp.x - focus.x) / dt, -120, 120); focus.vz = clamp((tmp.z - focus.z) / dt, -120, 120);
      } else focus.vx = focus.vz = 0;
      focus.speed = Math.hypot(focus.vx, focus.vz);
      focus.x = tmp.x; focus.z = tmp.z; focus.y = world.heightAt(tmp.x, tmp.z);
      previousFocus = true;
      return true;
    },
    // depth-of-field focus distance for the post chain: metres, or the distance to the followed subject
    dof() {
      const s = shot;
      if (!s?.dof) return 0;
      if (s.dof === 'follow' || s.dof === true) return s.target ? camera.position.distanceTo(subjectPoint(tmp, s.target)) : 0;
      return s.dof;
    },
    // camera adopts the current view (handing control from the game rig to the story without a jump)
    adopt() {
      lastEye.copy(camera.position);
      camera.getWorldDirection(tmp);
      lastAim.copy(camera.position).addScaledVector(tmp, 10);
      posed = true;
    },
    clear() {
      shot = null; posed = false; previousFocus = null; waitingFor = 0;
      world.streetTiles?.setCinematicLookahead([]);
      if (world.chunks) world.chunks.cinematicNext = null;
    },
  };
}
