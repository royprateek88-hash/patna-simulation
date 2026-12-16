// Fixed 60 Hz runs against the same solver as PlayerVehicle, no WebGL needed.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
const url = new URL('../lib/three.module.min.js', import.meta.url).href;
registerHooks({ resolve: (id, ctx, next) => (id === 'three' ? { url, shortCircuit: true } : next(id, ctx)) });
const { dynamicsFor, driverControls } = await import('../src/vehicles/vehicle-dynamics.js');
const { advanceRigid } = await import('../src/vehicles/rigid-body.js');
const { resolveVehicles, trip, shellWidth } = await import('../src/vehicles/vehicle-contact.js');
const { TYPES } = await import('../src/vehicles/vehicles.js');
const { layoutCar } = await import('./vehicle-layouts.mjs');
const flat = { heightAt: () => 0 },
  dt = 1 / 60;
// Every case stands on the wheel positions of its GLB, three-wheelers on three.
const cases = ['Swift', 'Creta', 'Fortuner', 'Thar', 'ScorpioS11', 'Erick', 'Bus', 'Truck'];
const car = (variant) => layoutCar(variant, dynamicsFor);
const still = { drive: 0, brake: 0, hand: false, delta: 0, resist: 0.68, grip: 1, grade: 0 };
function tick(c, { up = 0, brake = 0, steer = 0, hand = false, world = flat } = {}) {
  const p = TYPES[c.type],
    s = Math.sin(c.yaw),
    z = Math.cos(c.yaw);
  const ctl = driverControls(p, c.dyn.mass, {
    throttle: up,
    pedal: up,
    steer,
    brake,
    hand,
    forward: c.vx * s + c.vz * z,
    lateral: c.vx * z - c.vz * s,
    vmax: p.maxV,
    driven: true,
    aquaK: 1,
  });
  advanceRigid(c, world, dt, ctl);
  c.x += c.vx * dt;
  c.z += c.vz * dt;
  assert.ok(Number.isFinite(c.x + c.y + c.z + c.yaw));
  assert.ok(Math.abs(c.rigid.q.length() - 1) < 1e-6);
  return c.rigid;
}
console.log(
  'Vehicle | speed | stopped | landing | final Y | min up | loaded wheels | rollover min up | settled up | vertical speed',
);
for (const spec of cases) {
  const c = car(spec);
  for (let i = 0; i < 120; i++) tick(c);
  assert.ok(Math.abs(c.y) < 0.001 && c.rigid.grounded === c.rigid.points.length);
  for (let i = 0; i < 300; i++) tick(c, { up: 1 });
  const speed = c.vz;
  for (let i = 0; i < 240; i++) tick(c, { brake: 1 });
  const stopped = c.vz;
  const fall = car(spec);
  fall.y = 3;
  let landing = 0;
  for (let i = 0; i < 300; i++) landing = Math.max(landing, tick(fall).landing);
  const turn = car(spec);
  turn.vz = 22;
  let min = 1,
    wheels = 4;
  for (let i = 0; i < 150; i++) {
    const b = tick(turn, { steer: i < 80 ? 1 : 0 });
    min = Math.min(min, b.up);
    wheels = Math.min(wheels, b.grounded);
  }
  // Sliding sideways at 12 m/s into a 0.26 m kerb, through the kerb contact the game uses. Every
  // case's critical speed for that trip is below 12 m/s (tools/contact-test.mjs), so each goes over.
  const flip = car(spec);
  tick(flip);
  const rad = shellWidth(flip) + 0.03,
    kerb = { x: -rad, y: 0.26, z: 0 };
  flip.vx = -12;
  let up = 1;
  for (let i = 0; i < 360; i++) {
    advanceRigid(flip, flat, dt, still);
    flip.x += flip.vx * dt;
    flip.z += flip.vz * dt;
    // The edge holds while the body reaches it and stands no higher (PlayerVehicle.collide).
    kerb.z = flip.z;
    if (flip.x < 0 && flip.x > -rad && flip.y + flip.rigid.profile.bottom < 0.2) trip(flip, kerb, { x: 1, z: 0 }, 1, 0.26 - flip.y);
    up = Math.min(up, flip.rigid.up);
  }
  assert.ok(speed > 3 && Math.abs(stopped) < 0.05, c.variant + ' acceleration and braking');
  assert.ok(landing > 6 && Math.abs(fall.y) < 0.02 && fall.rigid.grounded === fall.rigid.points.length, c.variant + ' landing');
  assert.ok(up < 0 && Math.abs(flip.rigid.vy) < 0.1, c.variant + ' rollover');
  console.log(
    c.variant,
    ...[speed, stopped, landing, fall.y, min, wheels, up, flip.rigid.up, flip.rigid.vy].map((x) => x.toFixed(3)),
  );
}

const close = (a, b, eps = 0.0001) => assert.ok(Math.abs(a - b) < eps, a + ' != ' + b);
function pair(offset = 0) {
  const a = car(cases[2]),
    b = car(cases[0]);
  tick(a);
  tick(b);
  a.vz = 18;
  b.z = (a.dims.L + b.dims.L) / 2 - 0.05;
  b.x = offset;
  return [a, b];
}
{
  const [a, b] = pair();
  const momentum = a.dyn.mass * a.vz;
  resolveVehicles(a, b);
  assert.ok(b.vz > a.vz && a.vz > 0);
  close(a.vz * a.dyn.mass + b.vz * b.dyn.mass, momentum);
  close(a.rigid.omega.y, 0);
  assert.ok(a.impactContact.z > 2);
}
{
  const [a, b] = pair(1.1);
  resolveVehicles(a, b);
  assert.ok(Math.abs(b.rigid.omega.y) > 1);
  assert.ok(Math.abs(a.rigid.omega.y) > 0);
}
{
  const [a, b] = pair();
  b.y = 5;
  resolveVehicles(a, b);
  close(a.vz, 18);
  close(b.vz, 0);
  b.y = 0;
  b.vz = 21;
  resolveVehicles(a, b);
  close(a.vz, 18);
  close(b.vz, 21);
}
{
  const [a, b] = pair(0.65);
  delete b.rigid;
  b.lane = 1;
  resolveVehicles(a, b);
  assert.ok(b.wreck.vz > 0 && Math.abs(b.wreck.w) > 0.1);
}
{
  const [a, b] = pair();
  a.z = b.z;
  a.y = b.dims.H - 0.21;
  a.vz = 0;
  a.rigid.vy = -7;
  resolveVehicles(a, b);
  assert.ok(a.rigid.vy > -7 && b.rigid.vy < 0);
}
{
  const flight = car(cases[2]);
  flight.y = 4;
  flight.vz = 17;
  for (let i = 0; i < 30; i++) tick(flight, { up: 1, steer: 1 });
  close(flight.vz, 17);
  close(flight.vx, 0);
  close(flight.rigid.vy, -9.81 * 0.5);
  assert.equal(flight.rigid.grounded, 0);
}
console.log(
  'PASS  impulse transfer, offset spin, stacked roads, separation, traffic wreck, roof contact and ballistic flight',
);
{
  const c = car(cases[2]);
  c.vz = 21;
  const ramp = { heightAt: (x, z) => (z < 14 ? Math.max(0, z * 0.16) : 0) };
  let air = 0,
    landing = 0,
    peak = 0;
  for (let i = 0; i < 300; i++) {
    const b = tick(c, { world: ramp });
    air = Math.max(air, b.airTime);
    landing = Math.max(landing, b.landing);
    peak = Math.max(peak, c.y);
  }
  console.log('Ramp launch', air, peak, landing, c.y, c.rigid.up);
  assert.ok(air > 0.3 && landing > 3 && peak > 2 && Math.abs(c.y) < 0.03 && c.rigid.up > 0.99);
}
{
  const [a, b] = pair();
  b.vz = -12;
  const momentum = a.dyn.mass * a.vz + b.dyn.mass * b.vz;
  const kinetic = () => a.dyn.mass * a.vz ** 2 + b.dyn.mass * b.vz ** 2;
  const before = kinetic();
  resolveVehicles(a, b);
  assert.ok(b.vz > a.vz && kinetic() < before);
  close(a.vz * a.dyn.mass + b.vz * b.dyn.mass, momentum);
  assert.equal(a.impact, 30);
}
{
  const [a, b] = pair();
  b.z = 0.7;
  b.x = shellWidth(a) + shellWidth(b) - 0.03;
  a.vx = 4;
  b.vz = 8;
  resolveVehicles(a, b);
  assert.ok(b.vx > 0 && a.vx < 4 && a.vz > b.vz);
  assert.ok(a.vz < 18 && b.vz > 8);
}
console.log('PASS  head-on energy loss and sideswipe friction');
