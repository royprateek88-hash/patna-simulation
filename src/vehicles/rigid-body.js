// Six degrees of freedom. Distances are metres, forces and inertia below are
// divided by mass. Integrate angular momentum in world space, not Euler angles.
import { Vector3, Quaternion, Euler } from 'three';
import { tyreForce } from './vehicle-dynamics.js';
import { queueDent } from './damage.js';

const G = 9.81,
  clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const up = new Vector3(0, 1, 0),
  dq = new Quaternion(),
  inv = new Quaternion();
const r = new Vector3(),
  f = new Vector3(),
  v = new Vector3(),
  tmp = new Vector3();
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
    back = a - c.wheelbase;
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
      }),
    );
  }
  // Lower sill, shoulder and narrower roof. Ground contacts keep working
  // when the suspension faces away from the ground.
  for (const side of [-1, 1])
    for (const end of [-1, 1]) {
      for (const [x, y, z] of [
        [0.46, 0.16, 0.44],
        [0.49, H * 0.49, 0.46],
        [0.38, H * 0.97, 0.32],
      ]) {
        hull.push({ local: new Vector3(side * x * W, y - h, end * z * L), ground: 0 });
      }
    }
  return {
    q,
    profile: { bottom: 0, height: H },
    previous: q.clone(),
    momentum: new Vector3(),
    omega: new Vector3(),
    inertia: new Vector3((L * L + H * H) / 12, a * -back * d.inertia, (W * W + H * H) / 12),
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

function angularVelocity(b) {
  inv.copy(b.q).invert();
  b.omega.copy(b.momentum).applyQuaternion(inv).divide(b.inertia).applyQuaternion(b.q);
}

// A lateral strike below the centre of gravity can trip a sliding vehicle.
// The existing map collision solver supplies the change in velocity.
export function strike(c, dx, dz, along, height) {
  const b = c.rigid;
  if (!b) return;
  const lever = b.h - height;
  // A broadside hit against a long divider spans both axles. Do not
  // give the first sample at the rear bumper the entire yaw impulse.
  const arm = Math.abs(dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw)) < 0.2 * Math.hypot(dx, dz) ? along * 0.2 : along;
  r.set(arm * Math.sin(c.yaw), -lever, arm * Math.cos(c.yaw));
  f.set(dx, 0, dz);
  // Crushing and tyre scrub consume part of the impulse. A faster slide
  // cannot keep winding the body up after the outside tyres have unloaded.
  const speed = Math.hypot(dx, dz);
  b.momentum.addScaledVector(tmp.crossVectors(r, f), 1 / Math.hypot(1, speed / 23));
}

function sample(c, b, world) {
  b.floor = road(world, c.x, c.z, b.level);
  if (Math.abs(b.floor - b.level) < 0.65 || b.grounded) b.level = b.floor;
  for (const p of b.points) {
    r.copy(p.anchor).applyQuaternion(b.q);
    p.ground = road(world, c.x + r.x, c.z + r.z, b.level);
  }
  // Wheel springs normally keep the hull clear. Sample hull points on
  // large inclinations, at full compression and during hard landings.
  b.checkHull = b.up < 0.94 || c.y < b.floor - 0.09 || b.vy < -2;
  if (b.checkHull)
    for (const p of b.hull) {
      r.copy(p.local).applyQuaternion(b.q);
      p.ground = road(world, c.x + r.x, c.z + r.z, b.level);
    }
}

function contact(c, b, ctl, p, step) {
  r.copy(p.anchor).applyQuaternion(b.q);
  v.crossVectors(b.omega, r);
  v.x += c.vx;
  v.y += b.vy;
  v.z += c.vz;
  const error = p.ground - (c.y + b.h + r.y);
  const droop = clamp(G / (c.dyn.body * 1.35) ** 2, 0.07, 0.16);
  const compression = error / Math.max(0.45, normal.y);
  p.travel = clamp(compression, -droop, 0.16);
  p.load = 0;
  if (normal.y < 0.64 || compression <= -droop) return;
  const d = c.dyn,
    k = G / droop;
  const rate = v.y - v.x * b.gradeX - v.z * b.gradeZ;
  // A bump stop absorbs the last part of the stroke. Never store spring
  // energy beyond physical travel, even on a roof-to-wheel transition.
  const bump = clamp((compression - 0.09) / 0.07, 0, 1);
  const spring = G + k * p.travel + 22 * bump * bump;
  const damping = 2 * Math.sqrt(k) * (d.damp + (rate > 0 ? 0.48 : 0.16)) + 24 * bump;
  const load = p.weight * clamp(spring - damping * rate, 0, 88);
  if (!load) return;
  p.load = load * d.mass;
  b.grounded++;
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
  const demand = drive * share - Math.sign(u) * stop;
  tyre.spin = 0;
  tyreForce(tyre, demand, grip, w, u, brake > 0, lock, front);
  // At crawling speed use a damped contact instead of a singular slip angle.
  const low = clamp((3 - Math.abs(u)) * 0.5, 0, 1);
  const lateral = tyre.fy * (1 - low) + low * clamp(-w * p.weight * 45, -grip, grip);
  f.set(s * tyre.fx + z * lateral - load * b.gradeX, load, z * tyre.fx - s * lateral - load * b.gradeZ);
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
  v.crossVectors(b.omega, r);
  v.x += c.vx;
  v.y += b.vy;
  v.z += c.vz;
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

export function advanceRigid(c, world, dt, ctl) {
  let b = c.rigid;
  if (!b || Math.hypot(c.x - b.lastX, c.z - b.lastZ, c.y - b.lastY) > 2 || Math.abs(c.yaw - b.lastYaw) > 0.5) {
    b = c.rigid = create(c);
  }
  b.previous.copy(b.q);
  b.momentum.y += c.spin * b.inertia.y;
  c.spin = 0;
  c.slip = 0;
  b.landing = 0;
  sample(c, b, world);
  let front = 0,
    back = 0,
    bankMoment = 0,
    span = 0;
  for (const p of b.points) {
    if (p.front) front += (p.ground * p.weight) / c.dyn.front;
    else back += (p.ground * p.weight) / (1 - c.dyn.front);
    bankMoment += p.anchor.x * (p.ground - b.floor);
    span += p.anchor.x * p.anchor.x;
  }
  const long = clamp((front - back) / c.wheelbase, -0.45, 0.45);
  const bank = clamp(bankMoment / Math.max(0.01, span), -0.35, 0.35);
  const s = Math.sin(c.yaw),
    z = Math.cos(c.yaw);
  b.gradeX = s * long + z * bank;
  b.gradeZ = z * long - s * bank;
  c.slope = -Math.atan(long);
  const n = Math.ceil(dt * 240 - 1e-6),
    step = dt / n;
  for (let i = 0; i < n; i++) {
    angularVelocity(b);
    normal.copy(up).applyQuaternion(b.q);
    force.set(0, -G, 0);
    torque.set(0, 0, 0);
    b.grounded = 0;
    b.hullTouch = false;
    b.clock = (b.clock || 0) + step;
    for (const p of b.points) contact(c, b, ctl, p, step);
    if (b.checkHull) for (const p of b.hull) hullContact(c, b, p);
    if (b.grounded || b.hullTouch) {
      if (b.airTime > 0.06) b.landing = Math.max(b.landing, -b.vy);
      b.airTime = 0;
    } else b.airTime += step;
    c.vx += force.x * step;
    c.vz += force.z * step;
    b.vy += force.y * step;
    // Keep the vertical component carried up a ramp. Limit only excess
    // rebound while in contact, leaving free flight entirely ballistic.
    if (b.hullTouch || b.grounded) {
      const climb = Math.max(0, c.vx * b.gradeX + c.vz * b.gradeZ);
      const limit = climb + (c.onKerb ? 2.5 : b.up > 0.4 ? 3.45 : 1.45);
      if (b.vy > limit) b.vy = limit;
    }
    c.y += b.vy * step;
    b.momentum.addScaledVector(torque, step);
    angularVelocity(b);
    const spin = b.omega.length();
    if (spin > 1e-8)
      b.q.premultiply(dq.setFromAxisAngle(tmp.copy(b.omega).divideScalar(spin), spin * step)).normalize();
    forward.set(0, 0, 1).applyQuaternion(b.q);
    const heading = Math.atan2(forward.x, forward.z);
    c.yaw += Math.atan2(Math.sin(heading - c.yaw), Math.cos(heading - c.yaw));
  }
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
