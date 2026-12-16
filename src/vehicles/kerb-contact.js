// Tyres, rims and sills against a kerb: any sudden step in the drivable surface, taken as a block with a
// vertical face between two planes: the road and the top, which may rise on as a bank. While a wheel is near
// one it gets its own mass and moves along its strut against the spring, damper and bump stop of rigid-body.js. Forces and masses here are per kg of vehicle.
//
// Tyre: a torus, radius r, tread half width HALF. Of all directions m square to the kerb line, the contact acts
// along the one where tyre and block overlap least, so a tall wheel is pushed back and up through its hub, a
// wheel lower than the kerb straight back, and a tyre sliding sideways straight back, low on its wall.
// The force is k d until the carcass is pinched on the rim, then k d + K (d - pinch), with K (d - pinch)
// limited to the load at which rim and links fold for good.
// Sources. k: Rhyne, "Development of a Vertical Stiffness Relationship for Belted Radial Tires", Tire Sci.
// Technol. 33(3), 2005: 0.00028 P sqrt((1.03 - 0.004 AR) S D) + 3.45 kg/mm, for 185/65R15 at 220 kPa,
// 205/65R16 at 220, 265/65R17 at 220, 4.00-8 at 200 (bias ply, so a rough use of it) and 10.00R20 at 800,
// twin rear tyres counted as 1.5 of one over both axles. Estimates: hub and wheel 3.5% of the mass per corner
// (34 kg hatch, 73 kg Fortuner), pinch at 0.3 r square on and 0.03 m on the wall, K = 40 k (9 to
// 11 kN/mm for cars, yielding after 8 to 14 mm), folding at 30 times the static wheel load, rubber damping 5%, friction 0.7 (tyre) and 0.5 (body), damper valves that open above
// 0.5 m/s. skirt: height of bumper and sill lower edges, belly: ground clearance between the axles, both
// rounded from published clearance and approach angles where there are any.
import { Vector3 } from 'three';
import { pushAt, spinOf } from './rigid-body.js';

const TYRE = {
  hatch: { k: 214e3, half: 0.09, skirt: 0.2, belly: 0.165 },
  sedan: { k: 233e3, half: 0.1, skirt: 0.23, belly: 0.19 },
  suv: { k: 274e3, half: 0.13, skirt: 0.33, belly: 0.225 },
  auto: { k: 129e3, half: 0.05, skirt: 0.25, belly: 0.17 },
  bus: { k: 1.5e6, half: 0.16, skirt: 0.32, belly: 0.26 },
  truck: { k: 1.5e6, half: 0.16, skirt: 0.45, belly: 0.26 },
};
export const tyreOf = (c) => TYRE[c.type] || TYRE.sedan;
const G = 9.81,
  HUB = 0.035,
  STROKE = 0.16,
  STOP = 2800,
  RIM = 40,
  MIN = 0.04,
  MAX = 0.45,
  clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const up = new Vector3(0, 1, 0),
  nb = new Vector3(),
  axle = new Vector3(),
  head = new Vector3(),
  hub = new Vector3(),
  rh = new Vector3(),
  rp = new Vector3(),
  m = new Vector3(),
  ip = new Vector3(),
  roll = new Vector3(),
  slip = new Vector3(),
  vel = new Vector3(),
  side = new Vector3(),
  arm = new Vector3(),
  turn = new Vector3(),
  tmp = new Vector3(),
  pt = new Vector3();

// ---- finding the edge

// First step of MIN to MAX metres between (x, z) and (x, z) + (dx, dz). Writes the crossing to `o`.
function cross(height, x, z, dx, dz, h0, o) {
  let lo = 0,
    hi = 1,
    a = h0,
    b = height(x + dx, z + dz);
  if (!(Math.abs(b - a) > MIN)) return false;
  const n = Math.ceil(Math.log2(Math.hypot(dx, dz) / 0.004));
  for (let i = 0; i < n; i++) {
    const mid = (lo + hi) / 2,
      h = height(x + dx * mid, z + dz * mid);
    if (Math.abs(h - a) > Math.abs(h - b)) (hi = mid), (b = h);
    else (lo = mid), (a = h);
  }
  // A slope has no jump left once the interval is this short.
  const jump = Math.abs(b - a);
  if (jump < MIN || jump > MAX) return false;
  o.x = x + dx * hi;
  o.z = z + dz * hi;
  o.a = a;
  o.b = b;
  return true;
}
// The edge met on the way from (x, z) to (x + dx, z + dz). Where the step crosses a small circle around that
// point gives the direction of the kerb line. The normal points from the high side to the low one.
const c1 = {},
  RING = 0.12;
function findEdge(height, x, z, h0, dx, dz) {
  if (!cross(height, x, z, dx, dz, h0, c1)) return null;
  const low = Math.min(c1.a, c1.b),
    top = Math.max(c1.a, c1.b),
    high = (a) => height(c1.x + RING * Math.cos(a), c1.z + RING * Math.sin(a)) > (low + top) / 2,
    ends = [],
    N = 12;
  let nx = 0,
    nz = 0,
    was = high(0);
  for (let i = 1; i <= N; i++) {
    let a = ((i - 1) * 2 * Math.PI) / N,
      b = (i * 2 * Math.PI) / N;
    const is = high(b);
    nx += (is ? -1 : 1) * Math.cos(b);
    nz += (is ? -1 : 1) * Math.sin(b);
    if (is !== was) {
      for (let k = 0; k < 6; k++) {
        const m = (a + b) / 2;
        if (high(m) === was) a = m;
        else b = m;
      }
      ends.push(a);
    }
    was = is;
  }
  if (ends.length === 2) {
    const ex = Math.sin(ends[1]) - Math.sin(ends[0]),
      ez = Math.cos(ends[0]) - Math.cos(ends[1]),
      k = ex * nx + ez * nz < 0 ? -1 : 1;
    nx = ex * k;
    nz = ez * k;
  }
  const l = Math.hypot(nx, nz);
  if (l < 1e-3) return null;
  nx /= l;
  nz /= l;
  // Slopes of road and top, from points 0.12 and 0.3 m away. A side that is no plane that far out counts as level.
  const plane = (s, h) => {
    const at = (a, b) => height(c1.x + s * a * nx - b * nz, c1.z + s * a * nz + b * nx),
      far = at(0.3, 0),
      out = (far - h) / 0.3,
      along = (at(0.3, 0.3) - far) / 0.3;
    return Math.abs(far - h - 2.5 * (at(0.12, 0) - h)) > 0.03 || Math.hypot(out, along) > 1
      ? { x: 0, z: 0 }
      : { x: s * out * nx - along * nz, z: s * out * nz + along * nx };
  };
  return { x: c1.x, z: c1.z, nx, nz, low, top, road: plane(1, low), bank: plane(-1, top), at: x * nz - z * nx, over: false };
}
const lowAt = (e, x, z) => e.low + (x - e.x) * e.road.x + (z - e.z) * e.road.z,
  topAt = (e, x, z) => e.top + (x - e.x) * e.bank.x + (z - e.z) * e.bank.z;
const planeAt = (g, x, z) => g.y + (x - g.x) * g.gx + (z - g.z) * g.gz;
const beyond = (e, x, z) => (x - e.x) * e.nx + (z - e.z) * e.nz;
// An edge serves a wheel at (x, z) only if the ground there lies in one of its planes. A ledge further up a bank
// has to wait until the wheel is up there.
function reach(height, x, z, h0, dx, dz, ground = h0, wx = x, wz = z) {
  const e = findEdge(height, x, z, h0, dx, dz);
  if (!e) return null;
  const d = beyond(e, wx, wz),
    road = Math.abs(ground - lowAt(e, wx, wz)) < 2 * MIN,
    bank = Math.abs(ground - topAt(e, wx, wz)) < 2 * MIN;
  // Right at the line the sample may be from either side.
  return (d > -0.15 && road) || (d < 0.15 && bank) ? e : null;
}

// Once a tick, before the solver steps: keep, drop or find the edge each wheel deals with, and give a wheel that
// can reach one its own motion. Returns true while any wheel or sill is near an edge.
export function watchKerbs(c, b, height, dt) {
  const fx = Math.sin(c.yaw),
    fz = Math.cos(c.yaw),
    u = c.vx * fx + c.vz * fz,
    w = c.vx * fz - c.vz * fx,
    speed = Math.hypot(c.vx, c.vz),
    // A car rocking on the spot can come down on either side.
    both = speed < 0.5,
    moving = speed > 0.02 || b.omega.lengthSq() > 0.002;
  let busy = false;
  b.edge = null;
  for (const p of b.points) {
    tmp.copy(p.anchor).applyQuaternion(b.q);
    const x = c.x + tmp.x,
      z = c.z + tmp.z,
      r = p.wheel?.r || 0.33,
      s = u < 0 ? -1 : 1,
      // Far enough to see a kerb before the bumper or the sill gets there.
      nose = Math.max(r, c.dims.L / 2 - s * p.anchor.z) + Math.abs(u) * dt + 0.05,
      near = r + Math.abs(u) * dt + 0.05,
      wide = (w < 0 ? -1 : 1) * (0.35 + Math.abs(w) * dt);
    let e = p.edge;
    if (e) {
      const d = beyond(e, x, z);
      // Steps climbed so far: standing half on a kerb is not standing on a slope (rigid-body.js grade).
      if (d < 0 !== e.over) (e.over = d < 0), (p.rise += d < 0 ? e.top - e.low : e.low - e.top);
      // The sample under the hub is the better height for the side the wheel is on.
      const off = p.ground - (d > 0 ? lowAt(e, x, z) : topAt(e, x, z)),
        fits = Math.abs(off) < MIN;
      if (fits && d > 0.02) e.low += off;
      if (fits && d < -0.02) e.top += off;
      const shift = Math.abs(x * e.nz - z * e.nx - e.at);
      // Where the surface is no longer what the edge says, it ends.
      if (Math.abs(d) > c.dims.L + 0.3 || e.top - e.low < MIN || (!fits && Math.abs(d) > 0.15)) e = null;
      else if (shift > 0.6) {
        // Follow the kerb: look again across the line, level with the wheel.
        const ax = x + (0.3 - d) * e.nx,
          az = z + (0.3 - d) * e.nz;
        e = reach(height, ax, az, height(ax, az), -0.6 * e.nx, -0.6 * e.nz, p.ground, x, z);
      }
    }
    if (moving && (!e || beyond(e, x, z) < -0.02)) {
      const far = p.front === (u >= 0) && nose > near + 0.15;
      e =
        reach(height, x, z, p.ground, fx * s * near, fz * s * near) ||
        reach(height, x, z, p.ground, fz * wide, -fx * wide) ||
        (both && (reach(height, x, z, p.ground, -fx * s * near, -fz * s * near) || reach(height, x, z, p.ground, -fz * wide, fx * wide))) ||
        (far && reach(height, x, z, p.ground, fx * s * nose, fz * s * nose)) ||
        e;
    }
    if (e && e !== p.edge) e.over = beyond(e, x, z) < 0;
    p.edge = e || null;
    // Open ground under a live wheel: a plane through this tick's sample. Where the ground jumps by more than the
    // tyre rolled over, as at the side of a stair, it starts unbent like a new one.
    const g = p.plane;
    p.plane = null;
    if (p.live && g && Math.abs(p.ground - planeAt(g, x, z)) > (e ? MAX : 2 * MIN)) p.live.fresh = true;
    if (p.live && !e) {
      const gx = (height(x + 0.15, z) - height(x - 0.15, z)) / 0.3,
        gz = (height(x, z + 0.15) - height(x, z - 0.15)) / 0.3,
        steep = Math.hypot(gx, gz) > 1;
      p.plane = { x, z, y: p.ground, gx: steep ? 0 : gx, gz: steep ? 0 : gz };
    } else if (p.live) {
      const s = beyond(e, x, z) > 0 ? e.road : e.bank;
      p.plane = { x, z, y: p.ground, gx: s.x, gz: s.z };
    }
    if (!e) continue;
    b.edge = e;
    busy = true;
    if (!p.live && Math.abs(beyond(e, x, z)) < r + 0.1 + Math.hypot(u, w) * dt) wake(c, b, p);
  }
  for (const p of b.points) if (p.live) (busy = true), p.partner && !p.partner.live && wake(c, b, p.partner);
  return busy;
}
// A corner of the body over a step that no wheel has seen yet, at (x, z) after this tick.
export function cornerKerb(c, b, p, height, x, z) {
  tmp.copy(p.near.anchor).applyQuaternion(b.q);
  const wx = c.x + tmp.x,
    wz = c.z + tmp.z;
  const e = reach(height, wx, wz, p.near.ground, x - wx, z - wz);
  if (!e) return;
  e.over = beyond(e, wx, wz) < 0;
  p.near.edge = b.edge = e;
  b.kerb = true;
}
// The wheel takes over from the massless one at the same height and load.
function wake(c, b, p) {
  nb.copy(up).applyQuaternion(b.q);
  rh.copy(p.anchor).applyQuaternion(b.q);
  vel.crossVectors(b.omega, rh);
  const strut = vel.x * nb.x + vel.y * nb.y + vel.z * nb.z + c.vx * nb.x + b.vy * nb.y + c.vz * nb.z;
  p.live = { w: p.load ? 0 : strut, set: 0, hit: false, touch: 0, strain: 0, rest: 0, fade: nb.y > 0.9 ? 1 : 0, pinch: undefined, fold: 0.1, base: 0, sink: 0, bite: 1, bent: false, fresh: true };
}

// ---- contacts

const bodyVelocity = (c, b, r, out) => {
  out.crossVectors(b.omega, r);
  out.x += c.vx;
  out.y += b.vy;
  out.z += c.vz;
  return out;
};
// Unit impulse `dir` at rp on a wheel: its part along the strut moves the wheel alone, the rest and the moment
// about the hub reach the body. Sets `side` and `arm`, returns the inverse mass it meets.
let along = 0;
function wheelShare(b, dir) {
  along = dir.dot(nb);
  side.copy(dir).addScaledVector(nb, -along);
  arm.crossVectors(rp, side).add(turn.subVectors(rp, rh).cross(tmp.copy(nb).multiplyScalar(along)));
  return side.lengthSq() + arm.dot(spinOf(b, arm, turn)) + (along * along) / HUB;
}
function wheelPush(c, b, p, j) {
  c.vx += side.x * j;
  b.vy += side.y * j;
  c.vz += side.z * j;
  b.momentum.addScaledVector(arm, j);
  spinOf(b, b.momentum, b.omega);
  p.live.w += (along * j) / HUB;
}
function wheelVelocity(c, b, p, out) {
  bodyVelocity(c, b, rh, out);
  const strut = out.dot(nb);
  return bodyVelocity(c, b, rp, out).addScaledVector(nb, p.live.w - strut);
}
// Impulse of a spring `k`, loaded to `f`, and damper `d` over a step, solved for the velocity after it. It
// never gives back more than the spring holds, at any stiffness.
const soft = (f, k, d, closing, inv, h) => Math.max(0, (h * (f + (d + k * h) * closing)) / (1 + h * (d + k * h) * inv));

// Overlap of the tyre and a block corner, least over the directions from the face normal (0) to square to the top (flat).
let cosine = 0,
  sine = 0;
function overlap(e, y, d, core, half, flat) {
  const an = axle.x * e.nx + axle.z * e.nz;
  const gap = (a) => {
    cosine = Math.cos(a);
    sine = Math.sin(a);
    return d * cosine + y * sine - core * Math.sqrt(Math.max(0, 1 - (an * cosine + axle.y * sine) ** 2)) - half;
  };
  const N = 8,
    S = flat / N;
  let best = -Infinity,
    at = 0;
  for (let i = 0; i <= N; i++) {
    const g = gap(i * S);
    if (g > best) (best = g), (at = i);
  }
  let lo = Math.max(0, at - 1) * S,
    hi = Math.min(N, at + 1) * S;
  for (let i = 0; i < 14; i++) {
    const a = lo + (hi - lo) / 3,
      b = hi - (hi - lo) / 3;
    if (gap(a) < gap(b)) lo = a;
    else hi = b;
  }
  let a = (lo + hi) / 2;
  if (a < 0.002) a = 0;
  if (a > flat - 0.002) a = flat;
  return { depth: -gap(a), a };
}

// Moves a live wheel over one solver step: strut, road, kerb, then traction on the kerb. Leaves the load for the
// ordinary tyre forces on level surfaces in p.force.
export function stepWheel(c, b, p, ctl, h) {
  const L = p.live,
    t = tyreOf(c),
    e = p.edge,
    mass = c.dyn.mass,
    k = t.k / mass,
    r = p.wheel?.r || 0.33,
    rest = (p.weight * G) / k,
    R = r + rest,
    core = R - t.half,
    steer = p.front ? ctl.delta : 0;
  nb.copy(up).applyQuaternion(b.q);
  head.set(Math.sin(steer), 0, Math.cos(steer)).applyQuaternion(b.q);
  axle.set(Math.cos(steer), 0, -Math.sin(steer)).applyQuaternion(b.q);
  // Strut. Same spring, bump stop and bar as the massless wheel, with stops at both ends of the stroke.
  {
    rh.set(p.anchor.x, p.anchor.y + r + p.travel, p.anchor.z).applyQuaternion(b.q);
    const w = p.weight,
      ks = G / b.droop,
      bump = clamp((p.travel - 0.09) / 0.07, 0, 1),
      q = p.partner,
      over = Math.max(0, p.travel - STROKE),
      under = Math.min(0, p.travel + b.droop);
    const rate = L.w - bodyVelocity(c, b, rh, vel).dot(nb),
      fast = Math.abs(rate),
      valve = fast > 0.5 ? (0.5 + 0.35 * (fast - 0.5)) / fast : 1;
    const f = w * (G + ks * Math.max(-b.droop, Math.min(STROKE, p.travel)) + 22 * bump * bump + STOP * (over + under)) + (q ? p.bar * (p.travel - q.travel) : 0);
    const d = w * (2 * Math.sqrt(ks) * (c.dyn.damp + (rate < 0 ? 0.48 : 0.16)) * valve + 24 * bump + (over || under ? 30 : 0));
    const s = w * (ks + (bump && bump < 1 ? (44 * bump) / 0.07 : 0) + (over || under ? STOP : 0)) + p.bar;
    arm.crossVectors(rh, nb);
    const inv = 1 / HUB + 1 + arm.dot(spinOf(b, arm, turn)),
      j = (h * (f + (d + s * h) * rate)) / (1 + h * (d + s * h) * inv);
    L.w -= j / HUB;
    pushAt(c, rh, nb, j);
    L.spring = f;
  }
  hub.set(c.x + rh.x, c.y + b.h + rh.y, c.z + rh.z);
  const d = e ? beyond(e, hub.x, hub.z) : 1,
    // The nearest point of the edge, and the planes on both sides of it.
    ex = hub.x - d * (e ? e.nx : 0),
    ez = hub.z - d * (e ? e.nz : 0),
    g = p.plane,
    low = e ? (d > 0 ? lowAt(e, hub.x, hub.z) : lowAt(e, ex, ez)) : g ? planeAt(g, hub.x, hub.z) : p.ground,
    top = e ? topAt(e, ex, ez) : low;
  // Support fades with roll as in rigid-body.js suspend. A bent tyre never stiffens again as the car rights
  // itself, for that would make energy: it starts unbent where it lies (sink) and recovers 0.1 m/s.
  const want = clamp((nb.y - 0.45) / 0.19, 0, 1);
  const again = nb.y > 0.8 && L.fade < want && L.bent;
  L.fade = L.bent && want >= L.fade && !again ? L.fade : want;
  L.base = Math.max(0, L.base - 0.1 * h);
  L.sink = Math.max(0, L.sink - 0.1 * h);
  const fresh = L.fresh;
  L.fresh = false;
  L.strain = 0;
  L.bent = false;
  p.force = p.load = 0;
  p.torque = 1;
  p.ground = e && d < 0 ? topAt(e, hub.x, hub.z) : low;
  // A contact along m: pt is set, `bend` what the tyre gives, `pinch` where the rim begins.
  const press = (bend, pinch, level) => {
    rp.set(pt.x - c.x, pt.y - c.y - b.h, pt.z - c.z);
    // The fold meets hub, brake and links: its load doubles over the first 0.1 m square on, or 0.05 m across
    // the wheel, where they stand right behind the rim, and goes on rising.
    // Closed up it is stiffer in the same measure, so the rim springs back by what it gives at first yield and no further.
    const firm = 1 + (L.set / L.fold) ** 4,
      yieldAt = 30 * p.weight * G * firm,
      K = RIM * k * firm;
    let hard = bend - pinch - L.set;
    if (hard > yieldAt / K) (L.set += hard - yieldAt / K), (hard = yieldAt / K);
    hard = Math.max(0, hard);
    wheelVelocity(c, b, p, vel);
    const closing = -vel.dot(m),
      inv = wheelShare(b, m),
      j = soft(level * (k * bend + K * hard), level * (k + (hard ? K : 0)), level * 2 * 0.05 * Math.sqrt(k * HUB), closing, inv, h);
    // Once folding, the rim carries its limit and no more.
    const most = hard >= yieldAt / K ? h * (k * bend + yieldAt) : Infinity;
    wheelPush(c, b, p, Math.min(j, Math.max(most, 0)));
    L.strain += level * 0.5 * (k * bend * bend + K * hard * hard);
    if (hard > 0) L.touch ||= closing;
    if (L.set > 0 && !L.hit) (L.hit = true), strike(b, L.touch);
    return Math.min(j, most);
  };
  const support = () => {
    ip.copy(m).addScaledVector(axle, -m.dot(axle));
    const share = ip.length();
    pt.copy(hub).addScaledVector(m, -t.half);
    if (share > 1e-4) pt.addScaledVector(ip, -core / share);
    else pt.y -= core;
    return share;
  };
  // The road below the kerb. Past the face only its foot is left to stand on.
  {
    const y = hub.y - low,
      out = Math.min(0, d);
    if (out && y > 0) m.set(e.nx * out, y, e.nz * out).normalize();
    else if (e) m.set(-e.road.x, 1, -e.road.z).normalize();
    else m.set(g ? -g.gx : 0, 1, g ? -g.gz : 0).normalize();
    const share = Math.sqrt(Math.max(0, 1 - m.dot(axle) ** 2)),
      sunk = core * share + t.half - (out ? Math.hypot(out, y) : y * m.y);
    if (again) L.sink = Math.max(0, sunk);
    // The massless wheel stops at the end of its stroke and the road may stand higher. The new tyre does not
    // start with that much bend in it.
    if (fresh) L.sink = Math.max(0, sunk - rest - 0.01);
    if (sunk < L.sink) L.sink = Math.max(0, sunk);
    const bend = sunk - L.sink,
      fade = L.fade;
    if (bend > 0) L.bent = true;
    if (bend > 0 && fade && (!out || y > 0)) {
      support();
      const j = press(bend, 0.3 * r, fade);
      if (!out) p.force += j / h;
    }
  }
  if (!e) return;
  const square = Math.PI / 2 + Math.atan(e.bank.x * e.nx + e.bank.z * e.nz);
  let { depth, a } = overlap(e, hub.y - top, d, core, t.half, square);
  // A tyre that comes to life already inside the block, as in a tumble, starts unbent there.
  const bite = L.fade + (1 - L.fade) * Math.cos(a) ** 2;
  if ((fresh && depth > 0.03) || (again && L.bite < bite)) L.base = Math.max(0, depth);
  if (depth < L.base) L.base = Math.max(0, depth);
  depth -= L.base;
  if (depth <= 0) {
    L.set = 0;
    L.pinch = undefined;
    L.hit = false;
    L.touch = 0;
    L.bite = 1;
    return;
  }
  L.bent = true;
  m.set(e.nx * Math.cos(a), Math.sin(a), e.nz * Math.cos(a));
  const flat = a === square;
  if (flat) m.set(-e.bank.x, 1, -e.bank.z).normalize();
  const share = support();
  if (!flat) {
    // On the kerb line, or on the face where the tyre reaches it first: with the car upright and sideways that
    // is the lower edge of the tread, about half way up a 0.26 m kerb.
    const off = beyond(e, pt.x, pt.z);
    pt.x -= off * e.nx;
    pt.z -= off * e.nz;
    pt.y = a ? top : clamp(pt.y, low, top);
  }
  if (L.pinch === undefined) {
    L.pinch = 0.3 * r * share + 0.03 * (1 - share);
    L.fold = 0.05 + 0.05 * share;
  }
  // Standing on the top the tyre fades with roll as on the road, against the face it does not.
  L.bite = Math.min(L.bite, bite);
  const j = press(depth, L.pinch, L.bite);
  if (flat) {
    p.force += j / h;
    return;
  }
  // A tyre springing away faster than it unfolds pushes on nothing and grips nothing.
  if (!(j > 0)) return;
  p.load += (j / h) * mass;
  if (!p.force) b.grounded++;
  note(b, m, j);
  // A free wheel rolls up the edge. What it cannot roll along it grips, and drive or brake torque pulls.
  const grip = 0.7 * j;
  roll.crossVectors(axle, tmp.subVectors(pt, hub));
  if (roll.lengthSq() > 1e-6) roll.normalize();
  wheelVelocity(c, b, p, vel);
  slip.copy(vel).addScaledVector(m, -vel.dot(m));
  const u = -slip.dot(roll);
  slip.addScaledVector(roll, u);
  const speed = slip.length();
  if (speed > 1e-4) {
    slip.divideScalar(-speed);
    const inv = wheelShare(b, slip);
    wheelPush(c, b, p, Math.min(grip, speed / inv));
  }
  const D = c.dyn,
    part = p.weight / (p.front ? D.front : 1 - D.front),
    driven = D.drive === 'F' ? 1 : D.drive === 'A' ? 0.42 : 0,
    torque = (ctl.drive / mass) * (p.front ? driven : 1 - driven) * part,
    stop = (ctl.brake / mass) * (p.front ? 0.64 : 0.36) * part + (!p.front && ctl.hand ? 30 * p.weight : 0),
    // The edge takes its share of the wheel's torque, the road the rest (rigid-body.js contact).
    here = j / (j + p.force * h);
  p.torque = 1 - here;
  if (torque || stop) {
    // `roll` points against the way a wheel rolling forward climbs.
    roll.negate();
    const inv = wheelShare(b, roll),
      pull = torque * here * h - Math.sign(u) * Math.min(Math.abs(u) / inv, stop * here * h);
    wheelPush(c, b, p, clamp(pull, -grip, grip));
  }
}
// The hub along its strut, after the body has moved. A wheel that has left the kerb and come to rest on its
// spring goes back to the massless one.
export function settleWheel(c, b, p, h) {
  const L = p.live;
  nb.copy(up).applyQuaternion(b.q);
  rh.set(p.anchor.x, p.anchor.y + (p.wheel?.r || 0.33) + p.travel, p.anchor.z).applyQuaternion(b.q);
  const rate = L.w - bodyVelocity(c, b, rh, vel).dot(nb);
  p.travel += rate * h;
  if (p.edge && Math.abs(beyond(p.edge, c.x + rh.x, c.z + rh.z)) < (p.wheel?.r || 0.33) + 0.3) return (L.rest = 0);
  const held = clamp((p.ground - (c.y + b.h + tmp.copy(p.anchor).applyQuaternion(b.q).y)) / Math.max(0.45, nb.y), -b.droop, STROKE);
  L.rest = Math.abs(held - p.travel) < 0.012 && Math.abs(rate) < 0.25 ? L.rest + h : 0;
}

// What this tick's kerb contacts did, for PlayerVehicle.collide to report: total impulse, and the closing speed
// at which a rim that then folded, or the body, met the kerb. A tyre or rim that springs back is no crash.
export const clearStrike = (b) => Object.assign((b.strike ||= {}), { x: 0, y: 0, z: 0, jx: 0, jy: 0, jz: 0, j: 0, closing: 0 });
function note(b, n, j) {
  const s = b.strike;
  s.jx += n.x * j;
  s.jy += n.y * j;
  s.jz += n.z * j;
  s.x += pt.x * j;
  s.y += pt.y * j;
  s.z += pt.z * j;
  s.j += j;
}
function strike(b, closing) {
  b.strike.closing = Math.max(b.strike.closing, closing);
}

// A hull point against the kerb its nearest wheel deals with. Above or past the edge it sets the ground under the
// point for the ordinary hull contact; a point that comes in below the top is stopped by the face.
export function hullKerb(c, b, p, h) {
  const e = p.near.edge || b.edge;
  p.face = false;
  if (!e && !p.held) return;
  rp.copy(p.local);
  // Bumpers and sills stand higher than the lowest hull points, so those are raised for the kerb until the point
  // itself is clear of the top.
  const raise = p.low ? tyreOf(c).skirt - p.low : 0,
    lift = raise * Math.max(0, b.up);
  if (p.held) rp.y += raise;
  rp.applyQuaternion(b.q);
  pt.set(c.x + rp.x, c.y + b.h + rp.y, c.z + rp.z);
  const d = e ? beyond(e, pt.x, pt.z) : 1,
    under = e ? topAt(e, pt.x - d * e.nx, pt.z - d * e.nz) - pt.y : 0,
    foot = e ? lowAt(e, pt.x, pt.z) : 0,
    level = e ? (d > 0 ? foot : topAt(e, pt.x, pt.z)) : p.sample,
    ground = Math.abs(p.sample - level) < 0.06 ? p.sample : level;
  if (p.held && (!e || d < 0) && pt.y - lift > ground) p.held = false;
  else if (e && d > 0 && !p.held && raise) {
    // On its side the car carries the raised point well over the edge while this one is still short of it.
    tmp.set(0, raise, 0).applyQuaternion(b.q);
    p.held = beyond(e, pt.x + tmp.x, pt.z + tmp.z) > 0;
  }
  p.ground = ground - (p.held && (d < 0 || !e) ? lift : 0);
  if (!e || d > 0 || under <= 0 || -d >= under) return void (p.hit = p.hit && d < 0.06);
  // Stopped by the face, it may still stand on the level below.
  p.face = true;
  p.ground = Math.abs(p.sample - foot) < 0.06 ? p.sample : foot;
  p.give = Math.min(-d, 0.09);
  m.set(e.nx, 0, e.nz);
  const closing = -bodyVelocity(c, b, rp, vel).dot(m);
  arm.crossVectors(rp, m);
  const inv = 1 + arm.dot(spinOf(b, arm, turn)),
    j = Math.min(110 * h, soft(540 * p.give, 540, 29, closing, inv, h));
  if (!p.hit) (p.hit = true), closing > 0 && strike(b, closing);
  pushAt(c, rp, m, j);
  note(b, m, j);
  rub(c, b, 0.5 * j);
}
function rub(c, b, most) {
  bodyVelocity(c, b, rp, vel);
  slip.copy(vel).addScaledVector(m, -vel.dot(m));
  const speed = slip.length();
  if (speed < 1e-3) return;
  slip.divideScalar(-speed);
  arm.crossVectors(rp, slip);
  pushAt(c, rp, slip, Math.min(most, speed / (1 + arm.dot(spinOf(b, arm, turn)))));
}

// The kerb edge against the underside between the axles, along two lines under the frame rails. It must have
// come in from above: from the side the face and the sills deal with it.
const A = new Vector3(),
  B = new Vector3();
export function bellyKerb(c, b, h) {
  nb.copy(up).applyQuaternion(b.q);
  for (const l of b.belly) {
    l.give = 0;
    const e = l.front.edge || l.back.edge || b.edge;
    if (!e) {
      l.clear = false;
      continue;
    }
    const y = tyreOf(c).belly - b.h;
    A.set(l.x, y, l.back.anchor.z).applyQuaternion(b.q);
    B.set(l.x, y, l.front.anchor.z).applyQuaternion(b.q);
    const a = beyond(e, c.x + A.x, c.z + A.z),
      z = beyond(e, c.x + B.x, c.z + B.z);
    if (a * z >= 0) {
      l.clear = false;
      continue;
    }
    rp.lerpVectors(A, B, a / (a - z));
    const top = topAt(e, c.x + rp.x, c.z + rp.z),
      depth = (top - (c.y + b.h + rp.y)) * nb.y;
    if (depth <= 0) l.clear = true;
    else if (l.clear && nb.y > 0.5) {
      l.give = Math.min(depth, 0.09);
      m.copy(nb);
      pt.set(c.x + rp.x, top, c.z + rp.z);
      const closing = -bodyVelocity(c, b, rp, vel).dot(m);
      arm.crossVectors(rp, m);
      const j = Math.min(110 * h, soft(540 * l.give, 540, 29, closing, 1 + arm.dot(spinOf(b, arm, turn)), h));
      if (!j) continue;
      pushAt(c, rp, m, j);
      note(b, m, j);
      rub(c, b, 0.5 * j);
    }
  }
}
