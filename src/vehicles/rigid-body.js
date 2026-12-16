// Six degrees of freedom. Distances are metres, forces and inertia below are
// divided by mass. Integrate angular momentum in world space, not Euler angles.
import { Vector3, Quaternion, Euler } from 'three';
import { tyreForce } from './vehicle-dynamics.js';
import { queueDent } from './damage.js';
import { watchKerbs, cornerKerb, clearStrike, stepWheel, settleWheel, hullKerb, bellyKerb } from './kerb-contact.js';

const G = 9.81,
  clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const up = new Vector3(0, 1, 0),
  dq = new Quaternion(),
  half = new Quaternion(),
  inv = new Quaternion();
const r = new Vector3(),
  f = new Vector3(),
  v = new Vector3(),
  tmp = new Vector3(),
  mid = new Vector3();
const right = new Vector3(),
  forward = new Vector3(),
  normal = new Vector3();
const force = new Vector3(),
  torque = new Vector3(),
  tyre = {},
  angles = new Euler();
const road = (w, x, z, y) => (w.driveSurfaceAt ? w.driveSurfaceAt(x, z, y) : w.heightAt(x, z, y));

function create(c) {
  const { W, L, H } = c.dims,
    d = c.dyn,
    h = d.h,
    a = c.wheelbase * (1 - d.front);
  const q = new Quaternion().setFromEuler(angles.set(c.slope || 0, c.yaw, 0, 'YXZ'));
  const half = W * 0.405,
    front = a,
    back = a - c.wheelbase,
    droop = clamp(G / (d.body * 1.35) ** 2, 0.07, 0.16);
  const points = [],
    hull = [];
  for (const frontWheel of [true, false]) {
    const pair = c.wheels.filter((w) => w.front === frontWheel);
    const xs = pair.length ? pair.map((w) => w.base.x) : [-half, half];
    const weight = (frontWheel ? d.front : 1 - d.front) / xs.length;
    xs.forEach((x, i) =>
      points.push({
        anchor: new Vector3(x, -h, frontWheel ? front : back),
        wheel: pair[i],
        front: frontWheel,
        weight,
        load: 0,
        travel: 0,
        ground: 0,
        rise: 0,
        edge: null,
        live: null,
        torque: 1,
        plane: null,
      }),
    );
  }
  // Track of the tyres that resist roll: both axles, or the rear pair of a
  // three-wheeler. Roll inertia scales with it, and the anti-roll bars act on it.
  let moment = 0,
    sum = 0,
    springs = 0;
  for (const p of points) {
    const x = Math.abs(p.anchor.x);
    springs += (G / droop) * p.weight * x * x;
    if (x > 0.05) (moment += p.weight * x), (sum += p.weight);
  }
  const track = (2 * moment) / sum;
  // Anti-roll bars add what the springs lack for the vehicle's roll gradient
  // (rollRate, degrees of body roll per g), split between axles by rollFront.
  const bars = d.rollRate ? Math.max(0, (G * h) / ((d.rollRate * Math.PI) / 180) - springs) : 0;
  for (const p of points) {
    const pair = points.filter((q) => q.front === p.front);
    p.bar = 0;
    p.partner = pair.length === 2 && pair[0].anchor.x * pair[1].anchor.x < 0 ? pair.find((q) => q !== p) : null;
    if (p.partner) p.bar = (bars * (p.front ? d.rollFront : 1 - d.rollFront)) / (p.anchor.x - p.partner.anchor.x) ** 2;
  }
  // Lower sill, shoulder and narrower roof. Ground contacts keep working
  // when the suspension faces away from the ground. The body side stands
  // about 0.14 m outside the tyre centre lines (published width less track:
  // Swift 0.11, Creta 0.11, Fortuner 0.15, Thar 0.15 m). W spans the mirrors.
  const body = Math.min(W / 2, track / 2 + 0.14);
  for (const side of [-1, 1])
    for (const end of [-1, 1]) {
      for (const [x, y, z] of [
        [0.94, 0.16, 0.44],
        [1, H * 0.49, 0.46],
        [0.78, H * 0.97, 0.32],
      ]) {
        const ends = points.filter((p) => p.front === end > 0),
          near = ends.find((p) => p.anchor.x * side > 0) || ends[0];
        hull.push({ local: new Vector3(side * x * body, y - h, end * z * L), ground: 0, low: y === 0.16 ? y : 0, near });
      }
    }
  const belly = [-1, 1].map((side) => {
    const [front, back] = [true, false].map((f) => points.filter((p) => p.front === f).find((p) => p.anchor.x * side >= 0) || points.find((p) => p.front === f));
    return { x: side * track * 0.3, front, back, clear: false };
  });
  return {
    q,
    belly,
    strike: clearStrike({}),
    profile: { bottom: 0, height: H },
    previous: q.clone(),
    momentum: new Vector3(),
    omega: new Vector3(),
    // Radii of gyration in pitch and roll from measured vehicles (see kPitch, kRoll).
    inertia: new Vector3((d.kPitch * c.wheelbase) ** 2, a * -back * d.inertia, (d.kRoll * track) ** 2),
    droop,
    points,
    hull,
    h,
    level: c.y,
    lastX: c.x,
    lastZ: c.z,
    lastY: c.y,
    lastYaw: c.yaw,
    grounded: 0,
    up: 1,
    vy: 0,
    floor: c.y,
    airTime: 0,
    landing: 0,
    roof: false,
  };
}

// Spin that angular momentum L (per kg) gives the body at attitude q.
export function spinOf(b, L, out, q = b.q) {
  return out.copy(L).applyQuaternion(inv.copy(q).invert()).divide(b.inertia).applyQuaternion(q);
}
const angularVelocity = (b, q = b.q, out = b.omega) => spinOf(b, b.momentum, out, q);

function turn(q, w, t) {
  const spin = w.length();
  if (spin > 1e-8) q.premultiply(dq.setFromAxisAngle(tmp.copy(w).divideScalar(spin), spin * t)).normalize();
}

// The one way a contact reaches the body: impulse j, scaled by s to N·s per kg,
// at offset rr from the centre of mass.
export function pushAt(c, rr, j, s = 1) {
  const b = c.rigid;
  c.vx += j.x * s;
  c.vz += j.z * s;
  b.vy += j.y * s;
  b.momentum.addScaledVector(tmp.crossVectors(rr, j), s);
  angularVelocity(b);
}

function sample(c, b, world, dt) {
  b.floor = road(world, c.x, c.z, b.level);
  if (Math.abs(b.floor - b.level) < 0.65 || b.grounded) b.level = b.floor;
  for (const p of b.points) {
    r.copy(p.anchor).applyQuaternion(b.q);
    p.ground = road(world, c.x + r.x, c.z + r.z, b.level);
  }
  b.kerb = watchKerbs(c, b, (x, z) => road(world, x, z, b.level), dt);
  // Wheel springs normally keep the hull clear. Sample hull points when one
  // comes near the road, at full compression and during hard landings.
  // Starting late would let a corner sink and then spring out.
  let low = 0;
  for (const p of b.hull) low = Math.min(low, r.copy(p.local).applyQuaternion(b.q).y);
  b.checkHull = b.kerb || b.up < 0.94 || c.y + b.h + low < b.floor + 0.3 || c.y < b.floor - 0.09 || b.vy < -2;
  if (b.checkHull)
    for (const p of b.hull) {
      r.copy(p.local).applyQuaternion(b.q);
      p.ground = p.sample = road(world, c.x + r.x, c.z + r.z, b.level);
      if (p.low && !b.edge && (Math.abs(c.vx) > 0.02 || Math.abs(c.vz) > 0.02)) {
        const x = c.x + r.x + c.vx * dt,
          z = c.z + r.z + c.vz * dt;
        if (Math.abs(road(world, x, z, b.level) - p.near.ground) > 0.04) cornerKerb(c, b, p, (x, z) => road(world, x, z, b.level), x, z);
      }
    }
}

function velocityAt(c, b) {
  v.crossVectors(b.omega, r);
  v.x += c.vx;
  v.y += b.vy;
  v.z += c.vz;
}

// Spring and damper load of one wheel, in N per kg of vehicle. The spring
// part depends on position only; antiRoll() moves it between a pair.
function suspend(c, b, p) {
  r.copy(p.anchor).applyQuaternion(b.q);
  velocityAt(c, b);
  const error = p.ground - (c.y + b.h + r.y);
  const droop = b.droop;
  const compression = error / Math.max(0.45, normal.y);
  p.travel = clamp(compression, -droop, 0.16);
  p.force = p.spring = 0;
  if (normal.y < 0.45 || compression <= -droop) return;
  const d = c.dyn,
    k = G / droop;
  const rate = v.y - v.x * b.gradeX - v.z * b.gradeZ;
  // A bump stop absorbs the last part of the stroke. Never store spring
  // energy beyond physical travel, even on a roof-to-wheel transition.
  const bump = clamp((compression - 0.09) / 0.07, 0, 1);
  p.spring = p.weight * (G + k * p.travel + 22 * bump * bump);
  p.damper = p.weight * (2 * Math.sqrt(k) * (d.damp + (rate > 0 ? 0.48 : 0.16)) + 24 * bump) * rate;
  // Past 50 degrees of roll the tyre wall hands the load to the sill over
  // the next 13 degrees, without a step that would store or free energy.
  p.fade = Math.min(1, (normal.y - 0.45) / 0.19);
}

// An anti-roll bar of rate p.bar (per m of travel difference) between the
// wheels of an axle. While both tyres carry load it moves bar x difference
// from the lighter spring to the heavier. When that would pull the lighter
// tyre into the road, the tyre leaves it: its wheel hangs where its own
// spring balances the bar and puts no load on the body, while the heavier
// wheel keeps the bar's share of that position. Both cases come from one
// spring energy minimised over the hanging wheel, so the bar stores and
// returns energy and never makes it.
function antiRoll(c, b, p) {
  const q = p.partner;
  if (!q || p.live || p.anchor.x > 0 || (!p.spring && !q.spring)) return;
  const [heavy, light] = p.travel >= q.travel ? [p, q] : [q, p];
  if (!heavy.spring) return;
  const load = p.bar * (heavy.travel - light.travel);
  if (light.spring >= load) {
    heavy.spring += load;
    light.spring -= load;
    return;
  }
  // The lifted wheel hangs where k (hang + droop) = bar (heavy travel - hang),
  // above its road since the lighter spring was short of the bar's pull.
  const k = light.weight * (G / b.droop),
    hang = (p.bar * heavy.travel - light.weight * G) / (k + p.bar);
  heavy.spring += p.bar * (heavy.travel - hang);
  light.spring = 0;
}

// Tyre load: spring, bar and damper, never pulling on the road.
function load(p) {
  if (p.spring) p.force = p.fade * clamp(p.spring - p.damper, 0, 88 * p.weight);
}

function contact(c, b, ctl, p, step) {
  const load = p.force,
    d = c.dyn;
  p.load = load * d.mass + (p.live ? p.load : 0);
  if (!load) return;
  b.grounded++;
  r.copy(p.anchor).applyQuaternion(b.q);
  velocityAt(c, b);
  // Apply the resultant force at the patch, with independent unloading,
  // slip, drive split and brake lock for every tyre.
  r.y = p.ground - c.y - b.h;
  const front = p.front,
    share = p.weight / (front ? d.front : 1 - d.front);
  const driven = d.drive === 'F' ? 1 : d.drive === 'A' ? 0.42 : 0;
  const steer = front ? ctl.delta : 0,
    s = Math.sin(c.yaw + steer),
    z = Math.cos(c.yaw + steer);
  const u = v.x * s + v.z * z,
    w = v.x * z - v.z * s;
  const lock = !front && ctl.hand && Math.abs(u) > 0.35;
  const drive = (ctl.drive / d.mass) * (front ? driven : 1 - driven);
  const brake = (ctl.brake / d.mass) * (front ? 0.64 : 0.36);
  const grip = load * d.mu * ctl.grip * (front ? 1 : d.rear) * clamp(1.12 - (0.12 * load) / (G * p.weight), 0.65, 1.14);
  const resist = ctl.resist * p.weight;
  const stop = Math.min((Math.abs(u) * p.weight) / step, brake * share + resist + (lock ? grip * 0.8 : 0));
  const demand = (drive * share - Math.sign(u) * stop) * p.torque;
  tyre.spin = 0;
  tyreForce(tyre, demand, grip, w, u, brake > 0, lock, front);
  // At crawling speed use a damped contact instead of a singular slip angle.
  const low = clamp((3 - Math.abs(u)) * 0.5, 0, 1);
  const lateral = tyre.fy * (1 - low) + low * clamp(-w * p.weight * 45, -grip, grip);
  // A live wheel has already pushed its load into the strut, square to its own ground.
  const lift = p.live ? 0 : load;
  f.set(s * tyre.fx + z * lateral - lift * b.gradeX, lift, z * tyre.fx - s * lateral - lift * b.gradeZ);
  force.add(f);
  torque.add(tmp.crossVectors(r, f));
  if (!front) c.slip = Math.max(c.slip, Math.abs(w) + (lock || tyre.spin ? 3 : 0));
}

function hullContact(c, b, p) {
  r.copy(p.local).applyQuaternion(b.q);
  const depth = p.ground - (c.y + b.h + r.y);
  if (depth <= 0) {
    if (depth < -0.06) p.down = false;
    return;
  }
  b.hullTouch = true;
  velocityAt(c, b);
  // Roof rails, pillars and wings fold where they land. Count each landing once.
  if (!p.down) {
    p.down = true;
    if (p.local.y > 0 && v.y < -1.2 && (b.lastDent ?? -1) < b.clock - 0.12) {
      b.lastDent = b.clock;
      const fall = 2.5 - v.y * 1.9;
      queueDent(c, { x: c.x + r.x, y: c.y + b.h + r.y, z: c.z + r.z }, up, fall, 1, 'ground');
    }
  }
  // The sill and roof are dissipative contacts, not extra suspension.
  const load = clamp(540 * Math.min(depth, 0.09) - 29 * v.y, 0, 110);
  const friction = Math.min(load * 0.57, Math.hypot(v.x, v.z) * 9) / Math.max(0.001, Math.hypot(v.x, v.z));
  f.set(-friction * v.x, load, -friction * v.z);
  force.add(f);
  torque.add(tmp.crossVectors(r, f));
}

// hz: integration rate. The game runs 240; tests compare 480.
export function advanceRigid(c, world, dt, ctl, hz = 240) {
  let b = c.rigid;
  if (!b || Math.hypot(c.x - b.lastX, c.z - b.lastZ, c.y - b.lastY) > 2 || Math.abs(c.yaw - b.lastYaw) > 0.5) {
    b = c.rigid = create(c);
  }
  b.previous.copy(b.q);
  // A yaw kick about the world vertical, whatever the body's attitude.
  if (c.spin) {
    inv.copy(b.q).invert();
    b.momentum.add(tmp.set(0, c.spin, 0).applyQuaternion(inv).multiply(b.inertia).applyQuaternion(b.q));
  }
  c.spin = 0;
  c.slip = 0;
  b.landing = 0;
  clearStrike(b);
  sample(c, b, world, dt);
  if (b.points.every((p) => p.rise === b.points[0].rise)) for (const p of b.points) p.rise = 0;
  let front = 0,
    back = 0,
    bankMoment = 0,
    span = 0;
  for (const p of b.points) {
    const y = p.ground - p.rise;
    if (p.front) front += (y * p.weight) / c.dyn.front;
    else back += (y * p.weight) / (1 - c.dyn.front);
    bankMoment += p.anchor.x * (y - b.floor);
    span += p.anchor.x * p.anchor.x;
  }
  const long = clamp((front - back) / c.wheelbase, -0.45, 0.45);
  const bank = clamp(bankMoment / Math.max(0.01, span), -0.35, 0.35);
  const s = Math.sin(c.yaw),
    z = Math.cos(c.yaw);
  b.gradeX = s * long + z * bank;
  b.gradeZ = z * long - s * bank;
  c.slope = -Math.atan(long);
  // The hub on its tyre and a folding rim are stiff: near a kerb the solver takes four steps for one.
  const n = Math.ceil(dt * hz - 1e-6) * (b.kerb ? 4 : 1),
    step = dt / n;
  for (let i = 0; i < n; i++) {
    angularVelocity(b);
    normal.copy(up).applyQuaternion(b.q);
    force.set(0, -G, 0);
    torque.set(0, 0, 0);
    b.grounded = 0;
    b.hullTouch = false;
    b.clock = (b.clock || 0) + step;
    for (const p of b.points) if (p.live) stepWheel(c, b, p, ctl, step);
      else suspend(c, b, p);
    for (const p of b.points) antiRoll(c, b, p);
    for (const p of b.points) if (!p.live) load(p);
    for (const p of b.points) contact(c, b, ctl, p, step);
    if (b.kerb) bellyKerb(c, b, step);
    if (b.checkHull) for (const p of b.hull) hullKerb(c, b, p, step);
    if (b.checkHull) for (const p of b.hull) hullContact(c, b, p);
    if (b.grounded || b.hullTouch) {
      if (b.airTime > 0.06) b.landing = Math.max(b.landing, -b.vy);
      b.airTime = 0;
    } else b.airTime += step;
    c.vx += force.x * step;
    c.vz += force.z * step;
    b.vy += force.y * step;
    c.y += b.vy * step;
    b.momentum.addScaledVector(torque, step);
    // Turn by the spin at the half step. A tumbling body then keeps its
    // energy; the spin at the start of the step would add to it.
    angularVelocity(b);
    turn(half.copy(b.q), b.omega, step / 2);
    angularVelocity(b, half, mid);
    turn(b.q, mid, step);
    angularVelocity(b);
    if (b.kerb) {
      // The caller moves the car by its final velocity. Near a kerb the way covered in between counts.
      c.x += c.vx * step;
      c.z += c.vz * step;
      for (const p of b.points) if (p.live) settleWheel(c, b, p, step);
    }
    forward.set(0, 0, 1).applyQuaternion(b.q);
    const heading = Math.atan2(forward.x, forward.z);
    c.yaw += Math.atan2(Math.sin(heading - c.yaw), Math.cos(heading - c.yaw));
  }
  if (b.kerb) {
    c.x -= c.vx * dt;
    c.z -= c.vz * dt;
  }
  for (const p of b.points) if (p.live?.rest > 0.1 && !(p.partner?.live && !(p.partner.live.rest > 0.1))) p.live.done = true;
  for (const p of b.points) if (p.live?.done) (p.live = null), (p.torque = 1);
  b.up = normal.copy(up).applyQuaternion(b.q).y;
  b.roof = b.up < 0 && b.hullTouch;
  c.yawRate = b.omega.y;
  right.set(1, 0, 0).applyQuaternion(b.q);
  // Vertical interval for props above and below the tumbling vehicle.
  const halfHeight = 0.5 * (Math.abs(right.y) * c.dims.W + Math.abs(forward.y) * c.dims.L + Math.abs(b.up) * c.dims.H);
  b.profile.bottom = b.h + (c.dims.H * 0.5 - b.h) * b.up - halfHeight;
  b.profile.height = 2 * halfHeight;
  c.roll = Math.atan2(right.y, b.up);
  c.pitch = -Math.asin(clamp(forward.y, -1, 1)) - c.slope;
  b.lastX = c.x;
  b.lastZ = c.z;
  b.lastY = c.y;
  b.lastYaw = c.yaw;
  // A parked car, or one held on the brake, can rest on a slope.
  if (b.grounded && !ctl.drive && Math.hypot(c.vx, c.vz) < (!c.driven || ctl.hand || ctl.brake ? 0.12 : 0.02))
    c.vx = c.vz = 0;
  return { u: c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw), r: c.yawRate, rearSlip: c.slip, slide: 0 };
}

export function poseRigid(c, alpha) {
  const b = c.rigid,
    chassis = c.chassis;
  chassis.quaternion.setFromAxisAngle(up, -c.yaw).multiply(dq.slerpQuaternions(b.previous, b.q, alpha));
  chassis.position.set(0, c.lift - b.h, 0).applyQuaternion(chassis.quaternion);
  chassis.position.y += b.h;
  c.body.rotation.set(0, 0, 0);
  for (const p of b.points)
    if (p.wheel) {
      const w = p.wheel;
      w.loaded = p.load > 0;
      w.roadOffset = p.travel + w.r - c.lift - w.base.y;
      if (w.contactY) w.contactY.value = p.load > 0 ? p.ground + 0.004 : -10000;
    }
  if (c.contact) {
    c.contact.visible = c.y - b.floor < 0.8 && b.up > 0.4;
    c.contact.position.y = b.floor - c.y + 0.013;
    c.contact.rotation.x = c.slope;
  }
}

// Promote only the individual body receiving an impulse. A pooled traffic
// instance has no PlayerVehicle wheel meshes, so create uses the axle track.
export function promoteCrash(c) {
  if(c.rigid || !c.wreck) return;
  c.wheelbase=c.dims.L*.61;
  c.wheels ||= [];
  c.slope=c.pitch || 0;
  c.spin=0;c.vx=c.wreck.vx;c.vz=c.wreck.vz;
  const b=c.rigid=create(c);
  b.momentum.y=c.wreck.w*b.inertia.y;
  b.omega.y=c.wreck.w;
  c.wreck.controls={drive:0,brake:c.dyn.mass*6,hand:false,delta:c.steer || 0,resist:.7,grip:1};
}

export function releaseCrash(c) {
  if(!c.rigid || c.lane===undefined) return;
  c.rigid=null;c.vx=c.vz=undefined;c.spin=0;c.roll=0;c.pitch=0;
}
