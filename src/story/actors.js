// Story actors and scripted vehicles. An Actor wraps a cast body (src/story/cast.js spawnBody) or, when the
// cast module is unavailable, a crowd Avatar, and walks it along ground-snapped paths, turns it, plays clips,
// carries props and sits it in vehicles or set seats. A StoryVehicle is a PlayerVehicle driven along a polyline
// by the script, with named seats, that can be handed to the player for a playable ride.
// Poses advance on the fixed 60 Hz story tick; present(alpha) blends the drawn pose between the last two ticks.
import * as THREE from 'three';
import { A, VARIANTS, occupants } from '../core/assets.js';
import { carryLuggage } from './luggage.js';
import { reach } from '../people/rig.js';
import { Avatar } from '../people/people.js';
import { PlayerVehicle } from '../gameplay/player.js';
import { vehicleType } from '../vehicles/catalog.js';

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0), euler = new THREE.Euler();
const angleTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const lerpAngle = (a, b, t) => a + angleTo(a, b) * t;
const SIT_CLIPS = new Set(['sitIdle', 'sitTalk', 'ride']);

// Thrown into every pending helper of a skipped scene so its run() unwinds at the next await.
export class StorySkip extends Error {
  constructor() { super('scene skipped'); this.name = 'StorySkip'; }
}

// Any mark a script may name: [x,z], [x,y,z], {x,y?,z,yaw?}, a Vector3, an actor / vehicle (its pose) or the
// name of an anchor of the current set. y is undefined when the mark should be ground-snapped.
export function resolvePoint(story, p) {
  if (p == null) return null;
  if (typeof p === 'string') {
    const a = story.set?.anchors?.[p];
    if (!a) throw new Error(`[story] unknown mark "${p}"`);
    return { x: a.x, y: a.y, z: a.z, yaw: a.yaw };
  }
  if (p.isActor || p.isStoryVehicle) return { x: p.x, y: p.y, z: p.z, yaw: p.yaw };
  if (Array.isArray(p)) return p.length >= 3 ? { x: p[0], y: p[1], z: p[2] } : { x: p[0], y: undefined, z: p[1] };
  if (p.isVector3) return { x: p.x, y: p.y, z: p.z };
  return { x: p.x, y: p.y, z: p.z, yaw: p.yaw };
}
// a path is a list of marks; a single mark is a path of one
const isPath = (p) => Array.isArray(p) && p.length > 0 && (Array.isArray(p[0]) || (typeof p[0] === 'object' && p[0] !== null) || typeof p[0] === 'string');

// ---------------------------------------------------------------------------------------------- bodies
// Crowd templates that stand in for the chapter cast when src/story/cast.js cannot be loaded.
const STAND_IN = { mamaji: 5, girl: 2, teen: 3, pickpocket: 1, autoDriver: 0, hawker: 6 };
// The contract Body over a crowd Avatar (src/people/avatar.js): clip names map onto the template's clips.
class AvatarBody {
  constructor(id, scene) {
    const tpl = id === 'raghu' ? A.hero || A.people[0] : A.people[STAND_IN[id] ?? 0] || A.people[0];
    this.av = new Avatar(tpl);
    this.av.shadow(true);
    this.group = this.av.root;
    this.clips = Object.keys(tpl.clips);
    this.clip = 'idle';
    this.fallback = true;
    scene.add(this.group);
  }
  play(clip) { this.clip = clip; }
  update(dt, { speed = 0 } = {}) {
    const clips = this.av.tpl.clips, c = this.clip;
    const act = SIT_CLIPS.has(c) ? (clips.sitC ? 'sitC' : 'idle') : clips[c] ? c : 'idle';
    this.av.move(speed, dt, speed > .095 ? 'idle' : act, 'walk');
  }
  bone(name) { return this.av.bones[name] || null; }
  attach(object, boneName, { position, rotation, scale } = {}) {
    const bone = this.bone(boneName) || this.group;
    bone.add(object);
    // rig bones may carry centimetre scale: keep the prop's size in metres
    this.group.updateMatrixWorld(true);
    const s = bone.getWorldScale(v1).x / (this.group.getWorldScale(v2).x || 1) || 1;
    if (position) object.position.fromArray(position).divideScalar(s);
    if (rotation) object.rotation.fromArray(rotation);
    object.scale.setScalar((scale ?? 1) / s);
  }
  detach(object) { object.removeFromParent(); }
  pose() {}
  dispose() { this.av.dispose(); }
}

// ---------------------------------------------------------------------------------------------- Actor
export class Actor {
  constructor(story, id, body) {
    this.story = story; this.id = id; this.body = body;
    this.group = body.group;
    this.isActor = true;
    this.x = 0; this.y = 0; this.z = 0; this.yaw = 0; this.speed = 0;
    this.prev = { x: 0, y: 0, z: 0, yaw: 0 };
    this.idleClip = 'idle'; this.clip = null;
    this.route = null; this.turn = null; this.look = null; this.lookYaw = 0;
    this.seated = null; this.mount = null; this.props = new Map();
    this.hidden = false; this.groundFn = null;
    this.play('idle');
  }
  get visible() { return !this.hidden; }
  get height() { return this.seated ? 1.05 : 1.55; }

  // Put the actor down on a mark, ground-snapped unless the mark carries a height.
  place(at, { yaw, ground } = {}) {
    const p = resolvePoint(this.story, at);
    if (!p) return this;
    this.leaveSeat();
    this.route = null; this.speed = 0;
    if (ground !== undefined) this.groundFn = ground;
    this.x = p.x; this.z = p.z;
    this.y = p.y ?? this.groundAt(p.x, p.z, this.y);
    this.yaw = yaw ?? p.yaw ?? this.yaw;
    this.snap();
    return this;
  }
  snap() {
    const p = this.prev;
    p.x = this.x; p.y = this.y; p.z = this.z; p.yaw = this.yaw;
    if (!this.seated && !this.mount) { this.group.position.set(this.x, this.y, this.z); this.group.rotation.set(0, this.yaw, 0); }
  }
  groundAt(x, z, y) {
    const h = this.groundFn?.(x, z, y) ?? this.story.groundAt(x, z, y);
    return Number.isFinite(h) ? h : y ?? 0;
  }

  // Walk (or run) to a mark or along a path. Resolves on arrival; rejects if the scene is skipped.
  moveTo(target, { speed, run = false, clip, then, face, ground, keepFacing = false } = {}) {
    const marks = isPath(target) ? target : [target];
    const points = marks.map((m) => resolvePoint(this.story, m));
    this.leaveSeat();
    if (ground !== undefined) this.groundFn = ground;
    const pace = speed ?? (run ? 3.6 : 1.35);
    const gait = clip ?? (pace >= 4.5 ? 'sprint' : pace >= 2.4 ? 'run' : 'walk');
    return this.story.task((resolve) => {
      this.route = { points, i: 0, pace, gait, then, face, keepFacing, resolve, from: { x: this.x, y: this.y, z: this.z } };
      if (this.story.instant) this.finishRoute();
    });
  }
  finishRoute() {
    const r = this.route;
    if (!r) return;
    const last = r.points.at(-1);
    this.x = last.x; this.z = last.z;
    this.y = last.y ?? this.groundAt(last.x, last.z, this.y);
    if (r.points.length > 1 || Math.hypot(last.x - r.from.x, last.z - r.from.z) > .05) {
      const before = r.points.at(-2) ?? r.from;
      const heading = Math.atan2(last.x - before.x, last.z - before.z);
      if (Number.isFinite(heading) && (last.x !== before.x || last.z !== before.z)) this.yaw = heading;
    }
    this.arrive();
    this.snap();
  }
  arrive() {
    const r = this.route;
    this.route = null; this.speed = 0;
    this.play(r.then ?? this.idleClip);
    if (r.face != null) {
      const f = resolvePoint(this.story, r.face);
      if (f) this.yaw = Math.atan2(f.x - this.x, f.z - this.z);
    }
    r.resolve();
  }

  // Turn on the spot to look along a yaw (number) or toward a mark.
  face(target, { instant = false, rate = 4.5 } = {}) {
    const goal = typeof target === 'number' ? target : (() => {
      const p = resolvePoint(this.story, target);
      return Math.atan2(p.x - this.x, p.z - this.z);
    })();
    if (instant || this.story.instant) { this.yaw = goal; this.snap(); return Promise.resolve(); }
    return this.story.task((resolve) => { this.turn = { goal, rate, resolve }; });
  }
  // Turn the head toward a mark (null releases it). Does not change the body's facing.
  lookAt(target) { this.look = target ?? null; return this; }

  // Switch clip. hold: seconds to wait before resolving (then: clip to return to afterwards).
  play(clip, opts = {}) {
    const { hold, then, loop = true } = opts;
    if (loop !== false && !hold) this.idleClip = clip;
    this.clip = clip;
    this.body.play(this.has(clip) ? clip : fallbackClip(clip, this.body), opts);
    if (!hold) return Promise.resolve();
    return this.story.wait(hold).then(() => { if (then) this.play(then); });
  }
  has(clip) { return !this.body.clips || this.body.clips.includes(clip); }
  pose(name, weight = 1) { this.body.pose?.(name, weight); return this; }

  // Carry a prop (an Object3D, or a props.js name) on a bone; its userData.attach is the default mount.
  attach(prop, bone, opts = {}) {
    const object = typeof prop === 'string' ? this.story.makeProp(prop) : prop;
    const mount = (opts.mount && object.userData.mounts?.[opts.mount]) || object.userData.attach || {};
    const name = typeof prop === 'string' ? prop : object.name || object.uuid;
    this.detach(name);
    this.body.attach(object, bone ?? mount.bone ?? 'RightHand', {
      position: opts.position ?? mount.position, rotation: opts.rotation ?? mount.rotation, scale: opts.scale ?? mount.scale,
    });
    if (this.body.bones && (name === 'suitcase' || name === 'duffel')) {
      this.group.add(object);
      object.scale.setScalar(1);
      object.userData.lifting = opts.mount === 'lift';
    }
    this.props.set(name, object);
    return object;
  }
  detach(prop) {
    const key = typeof prop === 'string' ? prop : [...this.props].find(([, o]) => o === prop)?.[0];
    const object = this.props.get(key);
    if (!object) return null;
    this.body.detach(object);
    object.removeFromParent();
    this.props.delete(key);
    return object;
  }

  // Sit in a vehicle seat ('driver', 'passenger', 'pillion', ...) or on a set seat anchor.
  seat(target, seatName = 'driver', { clip } = {}) {
    this.leaveSeat();
    this.route = null; this.speed = 0;
    if (target.isStoryVehicle) {
      const seat = target.seatFor(seatName);
      target.occupy(seatName, this);
      this.seated = { vehicle: target, name: seatName, local: new THREE.Vector3(seat.x, seat.y, seat.z), parent: target.pv.body };
      if (seat.scale && !this.body.fallback) {
        this.seated.originalScale = this.group.scale.clone();
        this.group.scale.multiplyScalar(seat.scale);
      }
      this.play(clip ?? seat.clip);
    } else {
      // a set seat: the anchor marks where the hips rest; the actor rides the set's group (moving coach)
      const a = resolvePoint(this.story, seatName);
      // Coach anchors start on the floor. Seat height measures the cushion, not the hip joint.
      const seatY = target.anchors?.[seatName]?.seatY;
      if (Number.isFinite(seatY)) a.y += seatY + .10;
      const parent = target.group || target;
      parent.updateMatrixWorld(true);
      const local = parent.worldToLocal(new THREE.Vector3(a.x, a.y, a.z));
      const yaw = (a.yaw ?? 0) - euler.setFromQuaternion(parent.getWorldQuaternion(q1), 'YXZ').y;
      this.seated = { vehicle: null, name: seatName, local, parent, yaw };
      this.play(clip ?? 'sitIdle');
    }
    if (!this.body.fallback) {
      this.seated.parent.add(this.group);
      this.group.rotation.set(0, this.seated.yaw ?? 0, 0);
      this.group.position.copy(this.seated.local);
    }
    return this;
  }
  // Leave the seat and stand at a mark (default: beside the vehicle on the kerb side).
  unseat(at) {
    const s = this.seated;
    if (!s) return this;
    let spot = at;
    if (!spot && s.vehicle) {
      const v = s.vehicle, side = (v.dims.W / 2 + .45) * (s.local.x >= 0 ? 1 : -1);
      spot = { x: v.x + Math.cos(v.yaw) * side + Math.sin(v.yaw) * s.local.z, z: v.z - Math.sin(v.yaw) * side + Math.cos(v.yaw) * s.local.z, yaw: v.yaw };
    }
    if (!spot) { this.group.getWorldPosition(v1); spot = { x: v1.x, z: v1.z }; }
    this.leaveSeat();
    this.place(spot);
    this.play('idle');
    return this;
  }
  leaveSeat() {
    const s = this.seated;
    if (!s) return;
    if (s.originalScale) this.group.scale.copy(s.originalScale);
    s.vehicle?.vacate(this);
    this.seated = null;
    if (this.group.parent !== this.story.scene) this.story.scene.add(this.group);
    this.group.rotation.set(0, this.yaw, 0);
    if (SIT_CLIPS.has(this.clip)) this.play('idle');
  }

  show(on = true) { this.hidden = !on; this.group.visible = on; return this; }
  hide() { return this.show(false); }

  // one fixed tick
  update(dt) {
    // undo last tick's head turn first: a clip that holds a track still never rewrites that bone
    if (this.headBase) this.body.bone('Head')?.quaternion.copy(this.headBase);
    const p = this.prev;
    p.x = this.x; p.y = this.y; p.z = this.z; p.yaw = this.yaw;
    if (this.seated) { this.updateSeated(dt); return; }
    const r = this.route;
    if (r) {
      const goal = r.points[r.i];
      const dx = goal.x - this.x, dz = goal.z - this.z, d = Math.hypot(dx, dz);
      const final = r.i === r.points.length - 1;
      const want = Math.atan2(dx, dz), off = r.keepFacing ? 0 : angleTo(this.yaw, want);
      if (d > .02) this.yaw += THREE.MathUtils.clamp(off, -7 * dt, 7 * dt);
      // ease to a stop on the last mark; slow while facing away so corners are walked round, not slid
      const target = (final ? Math.min(r.pace, .35 + d * 2.2) : r.pace) * Math.max(.3, Math.cos(off));
      this.speed = THREE.MathUtils.damp(this.speed, target, 6, dt);
      const step = Math.min(d, this.speed * dt);
      if (d > 1e-4) { this.x += dx / d * step; this.z += dz / d * step; }
      // explicit heights (stairs, platforms) interpolate along the segment; others follow the ground
      if (goal.y !== undefined) {
        const from = r.from, total = Math.hypot(goal.x - from.x, goal.z - from.z) || 1;
        const k = 1 - Math.hypot(goal.x - this.x, goal.z - this.z) / total;
        this.y = THREE.MathUtils.lerp(from.y, goal.y, THREE.MathUtils.clamp(k, 0, 1));
      } else this.y = this.groundAt(this.x, this.z, this.y);
      if (this.clip !== r.gait) {
        this.play(r.gait);
        this.idleClip = r.then ?? 'idle';
      }
      if (d - step < (final ? .03 : .35)) {
        if (final) this.arrive();
        else { r.from = { x: this.x, y: this.y, z: this.z }; r.i++; }
      }
    } else if (this.turn) {
      const off = angleTo(this.yaw, this.turn.goal), max = this.turn.rate * dt;
      if (Math.abs(off) <= max) { this.yaw = this.turn.goal; const done = this.turn.resolve; this.turn = null; done(); }
      else this.yaw += Math.sign(off) * max;
    }
    this.body.update(dt, { speed: this.speed });
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.set(0, this.yaw, 0);
    carryLuggage(this, dt);
    this.aimHead(dt);
  }
  updateSeated(dt) {
    const s = this.seated;
    if (this.body.fallback) {
      // crowd avatars stay in the scene and are posed onto the seat's hip point, as traffic occupants are
      s.parent.updateMatrixWorld(true);
      const hip = s.parent.localToWorld(v2.copy(s.local));
      const av = this.body.av;
      av.root.position.copy(hip);
      s.parent.getWorldQuaternion(q1);
      av.root.quaternion.copy(q1);
      if (s.yaw) av.root.rotateY(s.yaw);
      av.move(0, dt);
      av.seatPose(s.vehicle?.type === 'bike' ? 'bike' : 'car', 1, hip);
      if (s.vehicle?.type === 'bike' && s.name === 'driver') av.bikeContacts(s.vehicle.pv);
    } else {
      this.body.update(dt, { speed: 0 });
      // keep the hips on the seat point whatever the clip's root height
      const hips = this.body.bone('Hips');
      this.group.position.copy(s.local);
      if (hips) {
        this.group.updateMatrixWorld(true);
        const inGroup = this.group.worldToLocal(hips.getWorldPosition(v1));
        inGroup.applyAxisAngle(Y, this.group.rotation.y);
        this.group.position.sub(inGroup.multiplyScalar(this.group.scale.x));
      }
    }
    this.group.updateMatrixWorld(true);
    if (this.body.avatar && s.vehicle?.type === 'auto') {
      // The bench clip hangs the passenger's shoes below the auto floor.
      // Solve in cabin space so knees face forward through turns.
      for (let i = 0; i < 2; i++) {
        const { thigh, shin, ankle } = this.body.avatar.feet[i];
        const side = i ? -1 : 1;
        const foot = v1.set(s.local.x + side * .1, .47, s.local.z + .36).applyMatrix4(s.parent.matrixWorld);
        const knee = v2.set(side * .12, .18, 1).transformDirection(s.parent.matrixWorld);
        reach(thigh, shin, ankle, foot, knee, 1);
        this.body.avatar.restFoot(i, s.parent);
      }
    }
    if (!this.body.fallback && s.vehicle?.type === 'bike') {
      // The cast's static riding clip provides only the base pose.
      if (s.name === 'driver' && s.vehicle.pv.bikeFit) this.body.avatar?.bikeContacts(s.vehicle.pv);
      if (s.name === 'pillion') {
        const driver = s.vehicle.occupants.get('driver');
        const left = driver?.body.bone('LeftArm'), right = driver?.body.bone('RightArm');
        if (left) this.body.avatar?.handTo('Left', left.getWorldPosition(v2));
        if (right) this.body.avatar?.handTo('Right', right.getWorldPosition(v2));
      }
    }
    this.group.getWorldPosition(v1);
    this.x = v1.x; this.y = v1.y; this.z = v1.z;
    this.aimHead(dt);
  }
  // A head turn toward the look target, applied in world space so it works on any rig's bone axes.
  aimHead(dt) {
    const head = this.body.bone('Head');
    if (!head) return;
    let want = 0;
    const p = this.look ? resolvePoint(this.story, this.look) : null;
    if (p) {
      const facing = this.seated ? euler.setFromQuaternion(this.group.getWorldQuaternion(q2), 'YXZ').y : this.yaw;
      want = THREE.MathUtils.clamp(angleTo(facing, Math.atan2(p.x - this.x, p.z - this.z)), -1.05, 1.05);
    }
    const gaze = this.body.avatar?.gaze;
    if (gaze?.isVector3) gaze.x += THREE.MathUtils.clamp((want - this.lookYaw) * .13 + want * .023, -.065, .065);
    this.lookYaw = THREE.MathUtils.damp(this.lookYaw, want, 5, dt);
    if (Math.abs(this.lookYaw) < .002) { this.headBase = null; return; }
    (this.headBase ||= new THREE.Quaternion()).copy(head.quaternion);
    head.parent.updateMatrixWorld(true);
    head.getWorldQuaternion(q1);
    q2.setFromAxisAngle(Y, this.lookYaw).multiply(q1);
    head.parent.getWorldQuaternion(q1).invert();
    head.quaternion.copy(q1.multiply(q2));
  }
  // drawn frame: blend the free-standing pose between the last two ticks
  present(alpha) {
    if (this.seated) return;
    const p = this.prev;
    if (Math.hypot(this.x - p.x, this.z - p.z) > 5) return;
    this.group.position.set(p.x + (this.x - p.x) * alpha, p.y + (this.y - p.y) * alpha, p.z + (this.z - p.z) * alpha);
    this.group.rotation.y = lerpAngle(p.yaw, this.yaw, alpha);
  }
  stop() {
    this.route = null; this.turn = null; this.speed = 0;
    if (!this.seated) this.play(this.idleClip);
  }
  dispose() {
    this.leaveSeat();
    for (const key of [...this.props.keys()]) this.detach(key);
    this.body.dispose();
    this.group.removeFromParent();
    this.story.actors.delete(this.id);
  }
}
function fallbackClip(clip, body) {
  const has = (c) => !body.clips || body.clips.includes(c);
  const chain = { sprint: ['run', 'walk'], run: ['walk'], carry: ['walk'], wave: ['yes', 'idle'], sitTalk: ['sitIdle', 'idle'],
    ride: ['sitIdle', 'idle'], phoneTalk: ['phone', 'talk', 'idle'], foldArms: ['idle'] }[clip] || ['idle'];
  return chain.find(has) ?? 'idle';
}

export function spawnActor(story, id) {
  let body = null;
  if (story.cast?.spawnBody) {
    try { body = story.cast.spawnBody(id, story.scene); } catch (error) { console.warn('[story] cast body', id, error); }
  }
  body ||= new AvatarBody(id, story.scene);
  if (!body.group.parent) story.scene.add(body.group);
  body.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return new Actor(story, id, body);
}

// ---------------------------------------------------------------------------------------------- vehicles
// Script names for the chapter's vehicles. The Royal Enfield Classic 350 stands in for Mama ji's Bullet.
const ALIASES = { Bullet: 'Classic350', bullet: 'Classic350', auto: 'Auto', tempo: 'Auto', ybr: 'YBR125' };

function smoothPath(points, rounds = 2) {
  // Chaikin corner cutting: a scripted vehicle rounds a polyline's corners instead of pivoting on them
  let p = points;
  for (let r = 0; r < rounds && p.length > 2; r++) {
    const next = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      next.push({ x: a.x * .75 + b.x * .25, z: a.z * .75 + b.z * .25 }, { x: a.x * .25 + b.x * .75, z: a.z * .25 + b.z * .75 });
    }
    next.push(p.at(-1));
    p = next;
  }
  const s = [0];
  for (let i = 1; i < p.length; i++) s.push(s[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z));
  return { p, s, length: s.at(-1) };
}
function sampleAt(path, d, out) {
  const { p, s } = path;
  let i = 1;
  while (i < p.length - 1 && s[i] < d) i++;
  const a = p[i - 1], b = p[i], seg = s[i] - s[i - 1] || 1;
  const k = THREE.MathUtils.clamp((d - s[i - 1]) / seg, 0, 1);
  out.x = a.x + (b.x - a.x) * k; out.z = a.z + (b.z - a.z) * k;
  out.yaw = Math.atan2(b.x - a.x, b.z - a.z);
  return out;
}

export class StoryVehicle {
  constructor(story, model, pose, { paint, id } = {}) {
    const variant = ALIASES[model] ?? model;
    if (!A.veh[variant]) throw new Error(`[story] no vehicle model "${model}"`);
    const type = vehicleType(variant) ?? Object.keys(VARIANTS).find((k) => VARIANTS[k].includes(variant)) ?? 'suv';
    this.story = story; this.id = id ?? model; this.variant = variant; this.type = type;
    this.isStoryVehicle = true;
    this.pv = new PlayerVehicle(story.scene, type, variant, {
      detailed: !story.game.quality?.low, paint: paint == null ? undefined : new THREE.Color(paint),
    });
    this.dims = this.pv.dims;
    this.seats = this.buildSeats();
    this.occupants = new Map();
    this.controlled = false;   // true while the player drives it
    this.drive_ = null;
    this.prev = { x: 0, y: 0, z: 0, yaw: 0 };
    this.stuck = 0;
    this.hideRider();
    if (pose) this.place(pose);
  }
  get x() { return this.pv.x; } get y() { return this.pv.y; } get z() { return this.pv.z; } get yaw() { return this.pv.yaw; }
  get speed() { return this.pv.speed; }
  get group() { return this.pv.group; }

  buildSeats() {
    const pv = this.pv, seats = {};
    if (this.type === 'bike') {
      const d = pv.driver.position;
      seats.driver = { x: 0, y: d.y, z: d.z, clip: 'ride' };
      seats.pillion = { x: 0, y: d.y + .07, z: d.z - .52, clip: 'ride' };
      seats.rear = seats.pillion;
    } else if (this.type === 'auto') {
      // Use the same roof clearance and hip anchors as occupied street autos.
      const [driver, left, right] = occupants(this.variant, 'auto', this.dims, 3, true);
      seats.driver = { ...driver, clip: 'sitIdle' };
      seats.passenger = { ...left, clip: 'sitIdle' };
      seats.passenger2 = { ...right, clip: 'sitIdle' };
      seats.rear = seats.passenger;
    } else {
      const [driver, passenger, rearRight, rearLeft] = occupants(this.variant, this.type, this.dims, 2, true);
      const seat = (s) => s && { x: s.x, y: s.y, z: s.z, clip: 'sitIdle' };
      Object.assign(seats, { driver: seat(driver), passenger: seat(passenger), rearRight: seat(rearRight), rearLeft: seat(rearLeft) });
      seats.rear = seats.rearLeft;
    }
    return seats;
  }
  seatFor(name) {
    const seat = this.seats[name];
    if (!seat) throw new Error(`[story] ${this.variant} has no seat "${name}"`);
    return seat;
  }
  occupy(name, actor) {
    this.occupants.get(name)?.leaveSeat?.();
    this.occupants.set(name, actor);
    this.hideRider();
  }
  vacate(actor) {
    for (const [name, who] of this.occupants) if (who === actor) this.occupants.delete(name);
  }
  occupant(name) { return this.occupants.get(name) ?? null; }
  // the vehicle's own baked hero rider is replaced by the seated actors
  hideRider() {
    const pv = this.pv;
    pv.driver.visible = !this.occupants.size && pv.driven && this.controlled;
    for (const m of pv.riderMeshes || []) m.visible = false;
  }

  place(at) {
    const p = resolvePoint(this.story, at);
    const pv = this.pv;
    this.drive_ = null;
    pv.x = p.x; pv.z = p.z; pv.yaw = p.yaw ?? pv.yaw;
    pv.y = p.y ?? this.story.world.heightAt(p.x, p.z, pv.y);
    Object.assign(pv, { vx: 0, vz: 0, speed: 0, vf: 0, travel: 0, yawTravel: 0, steerAngle: 0 });
    pv.lean = this.type === 'bike' && !this.occupants.size ? .12 : 0;
    pv.groundVisuals(this.story.world, true);
    this.story.clearTraffic(pv, Math.max(4, this.dims.L));
    this.snap();
    pv.render(0, this.story.night);
    return this;
  }
  snap() { const p = this.prev, pv = this.pv; p.x = pv.x; p.y = pv.y; p.z = pv.z; p.yaw = pv.yaw; }

  // Drive along a polyline ([[x,z],...] or marks) at `speed` m/s; resolves when it has stopped at the end.
  drive(path, opts = {}) {
    const { speed = 8, accel = 2.6, brake = 3.4, stop = true, follow = true } = typeof opts === 'number' ? { speed: opts } : opts;
    const marks = (isPath(path) ? path : [path]).map((m) => resolvePoint(this.story, m));
    const route = smoothPath([{ x: this.x, z: this.z }, ...marks]);
    return this.story.task((resolve) => {
      this.drive_ = { route, d: 0, cruise: speed, accel, brake, stop, follow, resolve, at: {} };
      if (this.story.instant) this.finishDrive();
    });
  }
  finishDrive() {
    const r = this.drive_;
    if (!r) return;
    const end = sampleAt(r.route, r.route.length, r.at), pv = this.pv;
    const before = sampleAt(r.route, Math.max(0, r.route.length - 2), {});
    pv.x = end.x; pv.z = end.z; pv.yaw = Math.atan2(end.x - before.x, end.z - before.z) || pv.yaw;
    pv.y = this.story.world.heightAt(pv.x, pv.z, pv.y);
    pv.speed = 0;
    pv.groundVisuals(this.story.world, true);
    this.drive_ = null;
    this.snap();
    r.resolve();
  }
  halt() { if (this.drive_) { const r = this.drive_; this.drive_ = null; this.pv.speed = 0; r.resolve(); } }

  // one fixed tick (skipped while the player has it)
  update(dt) {
    const pv = this.pv, world = this.story.world;
    if (this.controlled) { this.snap(); return; }
    this.snap();
    const r = this.drive_;
    let travel = 0, yawRate = 0;
    if (r) {
      const left = r.route.length - r.d;
      let want = r.stop ? Math.min(r.cruise, Math.sqrt(2 * r.brake * Math.max(0, left))) : r.cruise;
      if (r.follow) want = Math.min(want, this.trafficCap(dt));
      pv.speed = want > pv.speed ? Math.min(want, pv.speed + r.accel * dt) : Math.max(want, pv.speed - r.brake * 1.6 * dt);
      travel = pv.speed * dt;
      r.d = Math.min(r.route.length, r.d + travel);
      const at = sampleAt(r.route, r.d, r.at);
      const ahead = sampleAt(r.route, Math.min(r.route.length, r.d + Math.max(1.2, this.dims.L * .45)), {});
      const heading = Math.hypot(ahead.x - at.x, ahead.z - at.z) > .05 ? Math.atan2(ahead.x - at.x, ahead.z - at.z) : pv.yaw;
      const turn = angleTo(pv.yaw, heading) * Math.min(1, dt * 6);
      yawRate = turn / dt;
      pv.yaw += turn;
      pv.x = at.x; pv.z = at.z;
      if (r.d >= r.route.length - .02 && (!r.stop || pv.speed < .05)) { this.drive_ = null; pv.speed = 0; r.resolve(); }
    } else pv.speed = 0;
    pv.vx = Math.sin(pv.yaw) * pv.speed; pv.vz = Math.cos(pv.yaw) * pv.speed; pv.vf = pv.speed;
    pv.travel = travel; pv.yawTravel = yawRate * dt;
    pv.steerAngle = THREE.MathUtils.damp(pv.steerAngle || 0, THREE.MathUtils.clamp(Math.atan(yawRate * pv.wheelbase / Math.max(1.5, pv.speed)), -.55, .55), 8, dt);
    pv.braking = !!r && pv.speed > .2 && r.stop && r.route.length - r.d < 8;
    if (this.type === 'bike') {
      const rest = this.occupants.size || pv.speed > .3 ? 0 : .12;
      pv.lean = THREE.MathUtils.damp(pv.lean || 0, pv.speed > .5 ? -Math.atan(yawRate * pv.speed / 9.81) : rest, 5, dt);
    }
    pv.y = world.driveSurfaceAt?.(pv.x, pv.z, pv.y) ?? world.heightAt(pv.x, pv.z, pv.y);
    pv.groundVisuals(world, true);
    pv.driven = this.occupants.has('driver');
    pv.render(dt, this.story.night);
    this.hideRider();
  }
  // Slow behind traffic in the lane ahead. A blocker that has not moved for a few seconds is cleared.
  trafficCap(dt) {
    const pv = this.pv, s = Math.sin(pv.yaw), c = Math.cos(pv.yaw);
    let cap = Infinity, blocker = null;
    for (const v of this.story.traffic.near(pv.x, pv.z, 16)) {
      if (Math.abs(v.y - pv.y) > 2.2) continue;
      const dx = v.x - pv.x, dz = v.z - pv.z, ahead = dx * s + dz * c, side = Math.abs(dx * c - dz * s);
      if (ahead <= 0 || ahead > 13 || side > (this.dims.W + (v.dims?.W ?? 1.8)) / 2 + .35) continue;
      const room = ahead - (this.dims.L + (v.dims?.L ?? 4)) / 2 - 1.2;
      const limit = Math.max(0, room * 1.1) + Math.max(0, v.speed ?? 0) * .9;
      if (limit < cap) { cap = limit; blocker = v; }
    }
    this.stuck = blocker && cap < .6 ? this.stuck + dt : 0;
    if (this.stuck > 3.5 && blocker) { this.story.traffic.hide(blocker); this.stuck = 0; }
    return cap;
  }
  present(alpha) {
    if (this.controlled) return;
    const p = this.prev, pv = this.pv, g = pv.group;
    if (Math.hypot(pv.x - p.x, pv.z - p.z) > 5) return;
    g.position.set(p.x + (pv.x - p.x) * alpha, p.y + (pv.y - p.y) * alpha, p.z + (pv.z - p.z) * alpha);
    g.rotation.y = lerpAngle(p.yaw, pv.yaw, alpha);
  }
  dispose() {
    for (const actor of [...this.occupants.values()]) actor.leaveSeat();
    this.pv.dispose();
    this.story.vehicles.delete(this.id);
  }
}
