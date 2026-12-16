// Oriented body contacts. The traffic controller owns lane cars until a
// substantial impulse puts one into its existing free-moving wreck state.
import { Vector3, Quaternion } from 'three';
import { queueDent, crushDepth } from './damage.js';
import { hitPole } from '../world/streetlight-impact.js';
import { dynamicsFor } from './vehicle-dynamics.js';
import { TYPES } from './vehicles.js';

const axes = () => [new Vector3(), new Vector3(), new Vector3()];
const box = () => ({ center: new Vector3(), com: new Vector3(), axes: axes(), size: [0, 0, 0] });
const a = box(),
  b = box(),
  delta = new Vector3(),
  cross = new Vector3(),
  normal = new Vector3();
const va = new Vector3(),
  vb = new Vector3(),
  ra = new Vector3(),
  rb = new Vector3();
const pt = new Vector3(),
  impulse = new Vector3(),
  tangent = new Vector3(),
  moment = new Vector3();
const spin = new Vector3(),
  inv = new Quaternion(),
  yaw = new Quaternion(),
  vertical = new Vector3(0, 1, 0);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// Overall width includes the mirrors. Contacts use the body sides instead,
// which are about level with the outer face of the tyres.
export function shellWidth(c) {
  if (!c.shellHalf) {
    const track = c.type !== 'bike' && c.wheels ? Math.max(0, ...c.wheels.map((w) => Math.abs(w.base.x))) : 0;
    c.shellHalf = track ? Math.min(c.dims.W * 0.49, track + 0.13) : c.dims.W * 0.46;
  }
  return c.shellHalf;
}
function orient(out, c) {
  const { H, L } = c.dims,
    body = c.rigid,
    crush = c.crush;
  const q = body?.q ?? yaw.setFromAxisAngle(vertical, c.yaw);
  out.axes[0].set(1, 0, 0).applyQuaternion(q);
  out.axes[1].set(0, 1, 0).applyQuaternion(q);
  out.axes[2].set(0, 0, 1).applyQuaternion(q);
  out.size[0] = shellWidth(c) - (crush ? (crush.left + crush.right) * 0.5 : 0);
  out.size[1] = H * 0.45;
  out.size[2] = L * 0.5 - (crush ? (crush.front + crush.rear) * 0.5 : 0);
  const h = body?.h ?? H * 0.41;
  out.com.set(c.x, c.y + h, c.z);
  out.center.copy(out.com).addScaledVector(out.axes[1], H * 0.53 - h);
  if (crush) {
    out.center
      .addScaledVector(out.axes[0], (crush.right - crush.left) * 0.5)
      .addScaledVector(out.axes[2], (crush.rear - crush.front) * 0.5);
  }
}
function extent(o, axis) {
  let sum = 0;
  for (let i = 0; i < 3; i++) sum += o.size[i] * Math.abs(axis.dot(o.axes[i]));
  return sum;
}

// `gap` collects the widest separation seen. With a margin, boxes closer than
// that still pass, so the caller can tell a near miss from a contact.
let depth, gap, margin = 0;
function test(axis) {
  const dist = axis.dot(delta);
  const overlap = extent(a, axis) + extent(b, axis) - Math.abs(dist);
  if (-overlap > gap) gap = -overlap;
  if (overlap <= -margin) return false;
  if (overlap < depth) {
    depth = overlap;
    normal.copy(axis).multiplyScalar(dist < 0 ? -1 : 1);
  }
  return true;
}

// A face contact uses the middle of the overlapping patch. On a glancing
// hit this moves the lever arm toward the bumper rather than the centre.
function closest(o, target, out) {
  cross.subVectors(target, o.center);
  out.copy(o.center);
  for (let i = 0; i < 3; i++) out.addScaledVector(o.axes[i], clamp(cross.dot(o.axes[i]), -o.size[i], o.size[i]));
}
function velocity(c, r, out) {
  const w = c.wreck;
  out.set(
    w?.vx ?? c.vx ?? Math.sin(c.yaw) * (c.speed || 0),
    c.rigid?.vy || 0,
    w?.vz ?? c.vz ?? Math.cos(c.yaw) * (c.speed || 0),
  );
  if (c.rigid) out.add(cross.crossVectors(c.rigid.omega, r));
  else if (w) out.add(cross.set(w.w * r.z, 0, -w.w * r.x));
}
// Three kinds of body. A rigid car has full inertia. A wreck, lane car or
// parked car knocked loose slides flat and turns only about the vertical. A lane
// car still under its driver moves only along its heading: the tyres hold it
// across the lane.
const planar = (c) => 12 / (c.dims.L ** 2 + c.dims.W ** 2);
function inverseMass(c, r, axis, mass) {
  if (!c.rigid && !c.wreck) {
    const along = axis.x * Math.sin(c.yaw) + axis.z * Math.cos(c.yaw);
    return (along * along) / mass;
  }
  moment.crossVectors(r, axis);
  if (!c.rigid) return (1 + moment.y ** 2 * planar(c)) / mass;
  spin.copy(moment).applyQuaternion(inv.copy(c.rigid.q).invert());
  return (1 + spin.dot(moment.copy(spin).divide(c.rigid.inertia))) / mass;
}
function apply(c, r, scale) {
  const body = c.rigid;
  if (body) {
    c.vx += impulse.x * scale;
    c.vz += impulse.z * scale;
    body.vy += impulse.y * scale;
    body.momentum.addScaledVector(moment.crossVectors(r, impulse), scale);
    body.omega
      .copy(body.momentum)
      .applyQuaternion(inv.copy(body.q).invert())
      .divide(body.inertia)
      .applyQuaternion(body.q);
  } else if (c.wreck) {
    c.wreck.vx += impulse.x * scale;
    c.wreck.vz += impulse.z * scale;
    c.wreck.w += moment.crossVectors(r, impulse).y * scale * planar(c);
    c.wreck.t = 0;
  } else {
    c.speed = Math.max(0, (c.speed || 0) + scale * (impulse.x * Math.sin(c.yaw) + impulse.z * Math.cos(c.yaw)));
  }
}
// Kinetic energy, so each contact can report what it absorbed.
export function kinetic(c, m = massOf(c)) {
  const w = c.wreck,
    body = c.rigid;
  if (body) return 0.5 * m * (c.vx ** 2 + body.vy ** 2 + c.vz ** 2 + body.omega.dot(body.momentum));
  if (w) return 0.5 * m * (w.vx ** 2 + w.vz ** 2 + w.w ** 2 / planar(c));
  return 0.5 * m * (c.speed || 0) ** 2;
}
// Impacts recorded during one physics tick survive the struck car's own
// update later in the same tick (`t` is PhysicsEvents.t).
function record(c, other, speed, sign, t) {
  if (c.impactT !== t) {
    c.impactT = t;
    if (t !== undefined) c.impact = 0;
  }
  if (!(speed > (c.impact || 0))) return;
  c.impact = speed;
  c.impactVehicle = other;
  c.impactN = { x: normal.x * sign, y: normal.y * sign, z: normal.z * sign };
  c.impactContact = { x: pt.x, y: pt.y, z: pt.z };
}
// Parked records and some props have no machine behind them: they never move.
export const massOf = (c) =>
  c.dyn?.mass ?? (c.type === 'bike' ? 220 : c.type && TYPES[c.type] ? dynamicsFor(c.type, c.variant).mass : Infinity);
// Parked street cars knocked loose. Traffic slides them until they rest.
export const loose = new Set();
function knock(c, v) {
  if (c.rigid || c.wreck) return;
  c.wreck = { vx: v.x, vz: v.z, w: 0, t: 0 };
  if (c.parked) loose.add(c);
}

// The normal impulse that leaves the contact point separating at `e` times the
// closing speed, then Coulomb friction from the velocity that remains. Applying
// them one after the other means neither can add energy.
function stop(c, closing, e, part, mu, m) {
  const j = ((1 + e) * closing * part) / inverseMass(c, ra, normal, m);
  impulse.copy(normal).multiplyScalar(j);
  apply(c, ra, 1 / m);
  velocity(c, ra, va);
  tangent.copy(va).addScaledVector(normal, -va.dot(normal));
  const slip = tangent.length();
  if (slip > 0.001 && mu > 0) {
    tangent.divideScalar(slip);
    impulse.copy(tangent).multiplyScalar(-Math.min(mu * j, slip / inverseMass(c, ra, tangent, m)));
    apply(c, ra, 1 / m);
  }
  return j;
}
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
// Rebound from a fixed surface: none from a push, at most 0.3 from a knock,
// less once panels fold.
export const wallBounce = (hit) => (0.3 - 0.18 * smooth(hit, 3, 16)) * smooth(hit, 0.6, 2.2);

// A wall, barrier or footing at `point`, against a rigid car or a sliding
// wreck. `n` points out of the surface toward the body. Returns the closing
// speed at the point, 0 if it was separating.
// `part` scales the stop for a mount that gives way.
export function resolveStatic(c, point, n, events, against = 'static', part = 1) {
  const m = massOf(c),
    body = c.rigid;
  pt.set(point.x, point.y, point.z);
  normal.set(n.x, n.y || 0, n.z);
  ra.set(pt.x - c.x, pt.y - c.y - (body ? body.h : c.dims.H * 0.41), pt.z - c.z);
  velocity(c, ra, va);
  const closing = -va.dot(normal);
  if (closing <= 0) return 0;
  const before = kinetic(c, m),
    e = against === 'pole' ? 0.04 : wallBounce(closing),
    slip = Math.sqrt(Math.max(0, va.lengthSq() - closing * closing)),
    meff = 1 / inverseMass(c, ra, normal, m);
  const j = stop(c, closing, e, part, 0.3, m);
  if (body) record(c, null, closing, 1, events?.t);
  events?.contact(c, null, pt, normal, closing, j, m, Infinity, slip, crushDepth(closing), 0, e, against, meff, before - kinetic(c, m));
  return closing;
}

// A tyre or sill reaching a raised kerb edge at speed. Sideways, the sill
// catches on the edge and the body pivots about it (the tripped rollover); the
// caller keeps the edge acting each tick until the body is up or away. Nose
// first, the tyre climbs: the edge pushes through the wheel centre, along a
// normal tilted up by the kerb height. Both stops are fully plastic.
// `side` is 1 for a broadside slide and 0 for a square approach, `top` the
// edge height above the tyre contact patch.
const own = new Vector3(),
  up = new Vector3(0, 1, 0),
  face = new Vector3(),
  lift = new Vector3();
// The kerb face presses on the tyre sidewall over its whole height, so the
// horizontal arrest acts at mid height (`face`), while the edge on top (`ra`)
// carries the body. Each can only push: this is the exact two-contact plastic
// solution, with both, either or neither acting. Returns the impulses.
const arrested = { n: 0, u: 0 };
function arrest(c, m) {
  velocity(c, face, va);
  const vn = va.dot(normal);
  velocity(c, ra, va);
  const vu = va.y;
  const knn = inverseMass(c, face, normal, m),
    kuu = inverseMass(c, ra, up, m);
  moment.crossVectors(face, normal);
  spin.copy(moment).applyQuaternion(inv.copy(c.rigid.q).invert()).divide(c.rigid.inertia).applyQuaternion(c.rigid.q);
  const knu = spin.dot(lift.crossVectors(ra, up)) / m,
    det = knn * kuu - knu * knu;
  let jn = (-vn * kuu + vu * knu) / det,
    ju = (-vu * knn + vn * knu) / det;
  if (!(det > 1e-12 && jn >= 0 && ju >= 0)) {
    jn = Math.max(0, -vn / knn);
    ju = 0;
    if (vu + knu * jn < 0) {
      jn = 0;
      ju = Math.max(0, -vu / kuu);
    }
  }
  arrested.n = jn;
  arrested.u = ju;
  return arrested;
}
export function trip(c, point, n, side, top, events) {
  const m = massOf(c),
    body = c.rigid,
    r = c.wheels?.[0]?.r || 0.33;
  pt.set(point.x, point.y, point.z);
  ra.set(pt.x - c.x, pt.y - c.y - body.h, pt.z - c.z);
  face.copy(ra).setY(ra.y - top / 2);
  normal.set(n.x, 0, n.z);
  velocity(c, face, va);
  const closing = -va.dot(normal);
  velocity(c, ra, va);
  if (closing <= 0 && va.y >= 0) return 0;
  const before = kinetic(c, m),
    { n: jn, u: ju } = arrest(c, m);
  // The rolling tyre meets the edge `top` above its contact patch and climbs:
  // the push passes through the wheel centre.
  const rise = clamp((r - clamp(top, 0, r)) / r, 0, 1);
  lift.copy(normal).multiplyScalar(Math.sqrt(1 - rise * rise)).setY(rise);
  velocity(c, ra, va);
  const climb = Math.max(0, -va.dot(lift)) / inverseMass(c, ra, lift, m);
  // A blend of two energy-safe impulses cannot add energy either.
  impulse.copy(normal).multiplyScalar(jn * side);
  apply(c, face, 1 / m);
  impulse.copy(up).multiplyScalar(ju * side).addScaledVector(lift, climb * (1 - side));
  apply(c, ra, 1 / m);
  const j = Math.hypot(jn * side + climb * (1 - side) * lift.x * normal.x + climb * (1 - side) * lift.z * normal.z, impulse.y);
  if (closing > 0) {
    record(c, null, closing, 1, events?.t);
    events?.contact(c, null, pt, normal, closing, j, m, Infinity, 0, 0, 0, 0, 'static', j / closing, before - kinetic(c, m));
  }
  return closing;
}

function overlapping(within = 0) {
  delta.subVectors(a.center, b.center);
  depth = Infinity;
  gap = -Infinity;
  margin = within;
  for (let i = 0; i < 3; i++) if (!test(a.axes[i]) || !test(b.axes[i])) return false;
  for (const u of a.axes)
    for (const v of b.axes) {
      cross.crossVectors(u, v);
      if (cross.lengthSq() > 1e-8 && !test(cross.normalize())) return false;
    }
  return true;
}

// A streetlight against the real attitude of the body, so a car on its side or
// roof strikes the mast with whichever panel reaches it.
export function resolvePole(c, world, pole, events) {
  const o = pole.obstacle,
    reach = c.dims.L * 0.5 + c.dims.H;
  if (o.broken || Math.abs(c.x - o.x) > reach || Math.abs(c.z - o.z) > reach) return;
  if (c.y > o.top || c.y + c.dims.L < o.bottom) return;
  orient(a, c);
  b.axes[0].set(1, 0, 0);
  b.axes[1].set(0, 1, 0);
  b.axes[2].set(0, 0, 1);
  b.size[0] = b.size[2] = 0.13;
  b.size[1] = (o.top - o.bottom) / 2;
  b.center.set(o.x, o.bottom + b.size[1], o.z);
  if (!overlapping()) return;
  // Height of the contact: the part of the mast inside the body.
  let low = o.bottom,
    high = o.top;
  cross.set(o.x, 0, o.z).sub(a.center);
  for (let i = 0; i < 3; i++) {
    const rate = a.axes[i].y,
      start = cross.dot(a.axes[i]),
      half = a.size[i] + 0.2;
    if (Math.abs(rate) < 1e-4) continue;
    const s = (-half - start) / rate,
      e = (half - start) / rate;
    low = Math.max(low, Math.min(s, e));
    high = Math.min(high, Math.max(s, e));
  }
  pt.set(o.x, a.axes[1].y > 0.85 ? Math.max(o.bottom + 0.1, c.y + 0.55) : (low + Math.max(low, high)) / 2, o.z);
  pt.addScaledVector(normal, 0.13 - depth);
  ra.subVectors(pt, a.com);
  velocity(c, ra, va);
  const closing = -va.dot(normal),
    level = Math.hypot(normal.x, normal.z);
  if (closing > 0) {
    // A mast that gives way delivers only part of a rigid stop.
    const part = level > 0.3 ? hitPole(world, pole, c, normal.x / level, normal.z / level, closing * level) : 1;
    const m = c.dyn.mass,
      before = kinetic(c, m),
      slip = Math.sqrt(Math.max(0, va.lengthSq() - closing * closing)),
      meff = 1 / inverseMass(c, ra, normal, m);
    const j = stop(c, closing, 0.04, part, 0.3, m);
    const crush = queueDent(c, pt, normal, closing * 0.85, 1, 'pole') || crushDepth(closing * 0.85, 'pole');
    record(c, null, closing, 1, events?.t);
    events?.contact(c, null, pt, normal, closing, j, m, Infinity, slip, crush, 0, 0.04, 'pole', meff, before - kinetic(c, m));
  }
  if (o.broken) return;
  c.x += normal.x * depth;
  c.y += Math.max(0, normal.y) * depth;
  c.z += normal.z * depth;
}

// A pass closer than this, with no contact, is a near miss.
const NEAR = 0.5;

// Two vehicles in either order. `events` is the PhysicsEvents instance
// (traffic.physics). Returns true when the bodies touched while closing.
export function resolveVehicles(c, other, events) {
  if (c === other || !other.dims) return false;
  const range = (c.dims.L + other.dims.L) * 0.7 + NEAR;
  if (Math.abs(c.x - other.x) > range || Math.abs(c.z - other.z) > range) return false;
  orient(a, c);
  orient(b, other);
  if (!overlapping(NEAR)) return false;
  if (gap > 0) {
    // Close, not touching. Report it while the two are still closing fast.
    if (events) {
      velocity(c, ra.set(0, 0, 0), va);
      velocity(other, rb.set(0, 0, 0), vb);
      va.sub(vb);
      delta.subVectors(a.center, b.center);
      if (va.lengthSq() > 9 && va.dot(delta) < 0) events.nearMiss(c, other, gap);
    }
    return false;
  }
  closest(a, b.center, ra);
  closest(b, a.center, rb);
  pt.lerpVectors(ra, rb, 0.5);
  const plane = (a.center.dot(normal) - extent(a, normal) + b.center.dot(normal) + extent(b, normal)) * 0.5;
  pt.addScaledVector(normal, plane - pt.dot(normal));
  // Upright cars exchange horizontal loads through the bumper beams.
  // The geometric midpoint of two cabins can be well above a hatchback's CG.
  if (Math.abs(normal.y) < 0.12 && a.axes[1].y > 0.85 && b.axes[1].y > 0.85) {
    pt.y = Math.max(c.y, other.y) + Math.min(0.64, Math.min(c.dims.H, other.dims.H) * 0.39);
  }
  ra.subVectors(pt, a.com);
  rb.subVectors(pt, b.com);
  velocity(c, ra, va);
  velocity(other, rb, vb);
  va.sub(vb);
  const closing = -va.dot(normal);
  // A lane car or wreck stepped by traffic acts only on what it is closing on.
  // Its own lane controller places it otherwise.
  if (!c.rigid && closing <= 0) return false;
  const ma = massOf(c),
    mb = massOf(other);
  // A hard knock puts a lane car into its free-sliding wreck state. A parked
  // car takes any knock: it slides on locked wheels and comes to rest.
  if (!c.rigid && !c.wreck && closing > 3.5) {
    velocity(c, ra, own);
    knock(c, own);
  }
  if (closing > 0 && mb < Infinity && (other.parked || (other.lane !== undefined && closing > 3.5))) knock(other, vb);
  const free = (v) => v.rigid || v.wreck;
  const movable = free(other);
  const share = movable ? mb / (ma + mb) : 1;
  // Both bodies fold before they are pushed apart. The lighter car gives way
  // further, but the heavier one is never left unmarked.
  let crushA = 0,
    crushB = 0,
    gave = 0;
  if (closing > 0) {
    const face = (sign) => cross.copy(pt).addScaledVector(normal, (-sign * depth) / 2),
      sa = closing * clamp((2 * mb) / (ma + mb), 0.88, 1.3),
      sb = closing * clamp((2 * ma) / (ma + mb), 0.88, 1.3);
    crushA = queueDent(c, face(1), normal, sa);
    crushB = queueDent(other, face(-1), normal, sb, -1);
    // What the panels gave is what the bodies may still travel into each other.
    gave = crushA + crushB;
    crushA ||= c.type === 'bike' ? 0 : crushDepth(sa);
    crushB ||= other.type === 'bike' || mb === Infinity ? 0 : crushDepth(sb);
  }
  // A fast hit also travels on through the fold, up to about a frame's motion.
  const correction = Math.max(-closing / 50, depth - gave) + 0.001;
  c.x += normal.x * correction * share;
  if (c.rigid) c.y += normal.y * correction * share;
  c.z += normal.z * correction * share;
  if (movable) {
    other.x -= normal.x * correction * (1 - share);
    other.z -= normal.z * correction * (1 - share);
    if (other.rigid) other.y -= normal.y * correction * (1 - share);
  }
  if (closing <= 0) return false;
  velocity(c, ra, va);
  velocity(other, rb, vb);
  va.sub(vb);
  const slip = Math.sqrt(Math.max(0, va.lengthSq() - closing * closing));
  const before = kinetic(c, ma) + (mb < Infinity ? kinetic(other, mb) : 0);
  const restitution = Math.min(0.08, closing * 0.04, 0.55 / closing);
  const kb = mb < Infinity ? inverseMass(other, rb, normal, mb) : 0;
  const k = inverseMass(c, ra, normal, ma) + kb;
  const j = ((1 + restitution) * closing) / k;
  impulse.copy(normal).multiplyScalar(j);
  apply(c, ra, 1 / ma);
  if (kb) apply(other, rb, -1 / mb);
  // Friction from the sliding that is left after the normal impulse.
  velocity(c, ra, va);
  velocity(other, rb, vb);
  va.sub(vb);
  tangent.copy(va).addScaledVector(normal, -va.dot(normal));
  const left = tangent.length();
  if (left > 0.001) {
    tangent.divideScalar(left);
    const kt = inverseMass(c, ra, tangent, ma) + (mb < Infinity ? inverseMass(other, rb, tangent, mb) : 0);
    impulse.copy(tangent).multiplyScalar(-Math.min(0.34 * j, left / kt));
    apply(c, ra, 1 / ma);
    if (mb < Infinity) apply(other, rb, -1 / mb);
  }
  if (c.rigid) record(c, other, closing, 1, events?.t);
  if (other.rigid) record(other, c, closing, -1, events?.t);
  if (events) {
    const after = kinetic(c, ma) + (mb < Infinity ? kinetic(other, mb) : 0);
    events.contact(c, other, pt, normal, closing, j, ma, mb, slip, crushA, crushB, restitution, 'vehicle', 1 / k, before - after);
  }
  return true;
}
