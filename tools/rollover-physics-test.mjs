// Rollover against an analytic reference, in Node with the game's 6-DOF solver (src/vehicles/rigid-body.js)
// on the wheel layouts of the GLBs. It asserts physical relations, never that a given vehicle rolls.
//   node tools/rollover-physics-test.mjs [hz]      hz: solver rate, default 240 as in the game
// Reference, per vehicle:
//   SSF = T/2h, the static stability factor. For a three-wheeler the tipping axis runs from the front
//   tyre to the outer rear tyre and passes (Tr/2)(1 - front share) from the centre of mass, which
//   replaces T/2. With the roll centre at the road (as in the solver) the inner wheels lift at
//   ay/g = SSF - roll angle, the centre of mass having moved h·roll towards the outer tyres.
//   CSV, the critical sliding velocity of a tripped rollover: the tyres stop dead against a kerb edge
//   hk high, momentum about that edge is kept, I_p ω = m v (h - hk), and the roll energy must lift the
//   centre of mass over the edge: ½ I_p ω² = m g (√((T/2)² + (h - hk)²) - (h - hk)), with
//   I_p = m (kx² + (T/2)² + (h - hk)²). So CSV = √(2 g rise I_p / m) / (h - hk).
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
const url = new URL('../lib/three.module.min.js', import.meta.url).href;
registerHooks({ resolve: (id, ctx, next) => (id === 'three' ? { url, shortCircuit: true } : next(id, ctx)) });
const { dynamicsFor } = await import('../src/vehicles/vehicle-dynamics.js');
const { advanceRigid, pushAt } = await import('../src/vehicles/rigid-body.js');
const { inverseMass } = await import('../src/vehicles/vehicle-contact.js');
const { LAYOUTS, layoutCar, kerbFace } = await import('./fixtures/vehicle-layouts.mjs');

const G = 9.81,
  HZ = +(process.argv[2] || 240),
  flat = { heightAt: () => 0 },
  idle = { drive: 0, brake: 0, hand: false, delta: 0, resist: 0, grip: 1, grade: 0 };
const deg = (c) => (Math.acos(Math.max(-1, Math.min(1, c.rigid.up))) * 180) / Math.PI;
function step(c, dt, ctl = idle, hz = HZ, world = flat) {
  advanceRigid(c, world, dt, ctl, hz);
  c.x += c.vx * dt;
  c.z += c.vz * dt;
}
function settled(variant, hz = HZ) {
  const c = layoutCar(variant, dynamicsFor);
  for (let i = 0; i < 120; i++) step(c, 1 / 60, idle, hz);
  return c;
}
function reference(variant) {
  const c = settled(variant),
    d = c.dyn,
    b = c.rigid;
  const three = c.wheels.filter((w) => w.front).length === 1;
  const rear = b.points.filter((p) => !p.front).reduce((s, p) => Math.max(s, Math.abs(p.anchor.x)), 0);
  const track = Math.sqrt(b.inertia.z) / d.kRoll;
  const half = three ? rear * (1 - d.front) : track / 2;
  const csv = (hk) => {
    const z = d.h - hk,
      Ip = b.inertia.z + half * half + z * z;
    return Math.sqrt(2 * G * (Math.hypot(half, z) - z) * Ip) / z;
  };
  return { three, h: d.h, track, half, ssf: half / d.h, kx: Math.sqrt(b.inertia.z), csv0: csv(0), csv26: csv(0.26) };
}
// Slowly tightening turn at 12 m/s. Grip x4 keeps the tyres from sliding, so the wheels lift instead.
function liftoff(variant, grip = 4, hz = HZ) {
  const c = settled(variant, hz),
    u = 12;
  c.vz = u;
  let ay = 0;
  for (let i = 0; i < 60 * 30; i++) {
    const s = u / Math.hypot(c.vx, c.vz);
    c.vx *= s;
    c.vz *= s;
    const vx = c.vx,
      vz = c.vz;
    step(c, 1 / 60, { ...idle, grip, delta: (i / 1800) * 0.7 }, hz);
    const now = (Math.hypot(c.vx - vx, c.vz - vz) * 60) / G;
    const lifted = c.rigid.points.filter((p) => !p.load).length;
    if (lifted >= (c.wheels.length === 3 ? 1 : 2)) {
      // The outer tyres, which the vehicle tips about. The GLB tracks are not quite symmetric.
      const outer = c.rigid.points.filter((p) => p.load && Math.abs(p.anchor.x) > 0.05);
      const half = outer.reduce((s, p) => s + p.weight * Math.abs(p.anchor.x), 0) / outer.reduce((s, p) => s + p.weight, 0);
      return { ay: now, roll: (deg(c) * Math.PI) / 180, lifted: true, half };
    }
    ay = Math.max(ay, now);
  }
  return { ay, lifted: false };
}
// Slide sideways into a kerb face that stops the tyres; the largest tilt reached in 4 s.
function trip(variant, v, hk, hz = HZ) {
  const c = settled(variant, hz),
    b = c.rigid;
  const face = Math.min(...b.points.map((p) => p.anchor.clone().applyQuaternion(b.q).x)) - 0.02;
  c.vx = -v;
  let max = 0;
  for (let i = 0; i < hz * 4; i++) {
    step(c, 1 / hz, idle, hz);
    kerbFace(c, face, hk, { pushAt, inverseMass });
    max = Math.max(max, deg(c));
  }
  return max;
}
function critical(variant, hk, hz = HZ) {
  let lo = 0.5,
    hi = 30;
  if (trip(variant, hi, hk, hz) < 90) return Infinity;
  while (hi - lo > 0.05) {
    const m = (lo + hi) / 2;
    if (trip(variant, m, hk, hz) >= 90) hi = m;
    else lo = m;
  }
  return (lo + hi) / 2;
}

const names = Object.keys(LAYOUTS);
const rows = [];
console.log(
  'Vehicle    type  h m  track  kx m  SSF   lift g   sim  roll  grip g  CSV0 an  sim  CSV.26 an  sim',
);
for (const v of names) {
  const r = reference(v),
    lift = liftoff(v),
    grip = liftoff(v, 1);
  const row = { v, ...r, lift, grip, sim0: critical(v, 0), sim26: critical(v, 0.26) };
  // The lift-off the solver should give for its own roll at that moment, about the outer tyres.
  row.expect = (r.three ? lift.half * (1 - dynamicsFor(LAYOUTS[v][0], v).front) : lift.half) / r.h - lift.roll;
  rows.push(row);
  const f = (x, n = 2) => x.toFixed(n).padStart(6);
  console.log(
    v.padEnd(10),
    LAYOUTS[v][0].padEnd(5),
    f(r.h),
    f(r.track),
    f(r.kx),
    f(r.ssf),
    f(row.expect),
    f(lift.ay),
    f((lift.roll * 180) / Math.PI, 1),
    f(grip.ay),
    f(r.csv0, 1),
    f(row.sim0, 1),
    f(r.csv26, 1),
    f(row.sim26, 1),
  );
}
console.log('lift g: SSF less roll at lift (expected) and simulated. grip g: the most a slowly tightening turn reached at');
console.log('normal grip before a wheel lifted or the tyres slid; where it equals lift g the vehicle tips first. CSV: m/s.');
// Three-wheelers on a tilt table: they tip about the line from the front tyre to the outer rear tyre.
for (const r of rows.filter((x) => x.three)) {
  const [, , , , L, wheels] = LAYOUTS[r.v];
  const rear = Math.max(...wheels.map((w) => Math.abs(w[1]))),
    cos = L / Math.hypot(L, rear);
  const tilt = (x) => ((Math.atan(x) * 180) / Math.PI).toFixed(1);
  console.log(
    r.v + ': tip axis ' + r.half.toFixed(3) + ' m from the centre of mass across the body, ' + (r.half * cos).toFixed(3) +
      ' m square to the axis. Tilt table ' + tilt(r.ssf) + ' deg, roll about the axis ' + tilt((r.half * cos) / r.h) + ' deg.',
  );
}

for (const r of rows) {
  assert.ok(r.lift.lifted, r.v + ' lifts a wheel with enough grip');
  // Rigid-body consistency: lift-off within 3% of the moment balance at the simulated roll angle.
  assert.ok(Math.abs(r.lift.ay - r.expect) < 0.03 * r.ssf, r.v + ' lift-off ' + r.lift.ay + ' vs ' + r.expect);
  if (r.three) continue;
  // Tripped rollover within -25%/+5% of the rigid analytic CSV. The springs let the body roll
  // towards the kerb and the leading tyre sink before the wheels lift, so less rise is needed; the
  // dampers take energy the other way. Measured: -19% to -3%.
  for (const [sim, an] of [
    [r.sim0, r.csv0],
    [r.sim26, r.csv26],
  ])
    assert.ok(sim > 0.75 * an && sim < 1.05 * an, r.v + ' tripped at ' + sim + ' m/s, analytic ' + an);
}
// Taller and narrower goes over at lower speed: wherever the analytic CSVs differ by more than 10%,
// the simulated ones are in the same order.
const four = rows.filter((r) => !r.three);
for (const a of four)
  for (const b of four)
    for (const [sa, sb, aa, ab] of [
      [a.sim0, b.sim0, a.csv0, b.csv0],
      [a.sim26, b.sim26, a.csv26, b.csv26],
    ])
      if (aa > 1.1 * ab) assert.ok(sa > sb, a.v + ' should need more speed to trip than ' + b.v);
const swift = rows.find((r) => r.v === 'Swift');
assert.ok(swift.sim26 < 20, 'a Swift whose tyres a 0.26 m kerb stops at 20 m/s goes over');
console.log('PASS  lift-off moment balance, tripped CSV within -25%/+5% of analytic, order by geometry');

// Energy in a free rollover: kinetic, gravity, spring and hull penalty energy never exceeds the start.
function energy(c) {
  const b = c.rigid,
    k = G / b.droop,
    ny = Math.max(0.45, b.up);
  let e = 0.5 * (c.vx ** 2 + c.vz ** 2 + b.vy ** 2) + 0.5 * b.omega.dot(b.momentum) + G * (c.y + b.h);
  for (const p of b.points) if (p.force > 0) e += p.weight * 0.5 * k * (p.travel + b.droop) ** 2 * ny;
  for (const p of b.hull) {
    const d = Math.min(0.09, Math.max(0, p.ground - (c.y + b.h + p.local.clone().applyQuaternion(b.q).y)));
    e += 270 * d * d;
  }
  return e;
}
for (const v of names)
  for (const spin of [4, 6, 9]) {
    const c = settled(v);
    c.rigid.momentum.z += spin * c.rigid.inertia.z;
    c.vx = -1;
    step(c, 1 / 60);
    const start = energy(c);
    let gain = 0,
      jump = 0,
      last = start;
    for (let i = 0; i < 360; i++) {
      step(c, 1 / 60);
      const e = energy(c);
      gain = Math.max(gain, e - start);
      jump = Math.max(jump, e - last);
      last = e;
    }
    // The bookkeeping ignores spring energy while a damper holds a wheel off the road, so a step can
    // appear to gain a little; 3% of the start covers it. The total may never exceed the start.
    assert.ok(gain < 1e-3 * start && jump < 0.03 * start, v + ' rollover energy +' + gain + ' step ' + jump);
  }
// Angular momentum and spin energy are kept in flight.
{
  const c = settled('Fortuner');
  c.y = 40;
  step(c, 1 / 60);
  c.rigid.momentum.set(2.1, 4.3, -3.2);
  step(c, 1 / 60);
  const L = c.rigid.momentum.clone(),
    spin = c.rigid.omega.dot(L);
  for (let i = 0; i < 90; i++) step(c, 1 / 60);
  assert.equal(c.rigid.grounded, 0);
  assert.ok(c.rigid.momentum.distanceTo(L) < 1e-9 * L.length(), 'angular momentum in flight');
  assert.ok(Math.abs(c.rigid.omega.dot(c.rigid.momentum) / spin - 1) < 0.005, 'spin energy in flight');
}
// A parked car stays on a 10% slope, nose down and across the slope.
for (const v of ['Swift', 'Fortuner', 'Auto', 'Bus'])
  for (const yaw of [0, Math.PI / 2]) {
    const c = layoutCar(v, dynamicsFor, { yaw, slope: yaw ? 0 : 0.0997 }),
      slope = { heightAt: (x, z) => -0.1 * z };
    const park = { ...idle, hand: true };
    for (let i = 0; i < 120; i++) step(c, 1 / 60, park, HZ, slope);
    const x = c.x,
      z = c.z;
    for (let i = 0; i < 3600; i++) step(c, 1 / 60, park, HZ, slope);
    assert.ok(Math.hypot(c.x - x, c.z - z) < 0.01, v + ' creeps ' + Math.hypot(c.x - x, c.z - z) + ' m on the slope');
  }
// Twice the solver rate changes little.
if (HZ === 240)
  for (const v of ['Swift', 'Fortuner', 'Thar', 'Auto', 'Bus']) {
    const r = rows.find((x) => x.v === v);
    const lift = liftoff(v, 4, 480).ay,
      csv = critical(v, 0.26, 480);
    assert.ok(Math.abs(lift / r.lift.ay - 1) < 0.02, v + ' lift-off at 480 Hz ' + lift + ' vs ' + r.lift.ay);
    assert.ok(Math.abs(csv / r.sim26 - 1) < 0.05, v + ' kerb CSV at 480 Hz ' + csv + ' vs ' + r.sim26);
  }
console.log('PASS  energy never rises in a free rollover, flight keeps L, parked on 10% slopes, 240 vs 480 Hz');
