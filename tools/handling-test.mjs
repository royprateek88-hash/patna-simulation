// Handling drives for the default 6-DOF solver (src/vehicles/rigid-body.js), run in Node without the game:
// 0-50 km/h, top speed, braking 80-0, a full-lock circle at 60 km/h (lateral grip), a step steer at
// 80 km/h, a lift-off mid-corner, a handbrake turn and a wet circle. Every car stands on the wheel
// positions of its GLB (tools/fixtures/vehicle-layouts.mjs).
//   node tools/handling-test.mjs [variant ...]      e.g. node tools/handling-test.mjs Fortuner Swift
// It makes the advanceRigid call PlayerVehicle.update makes, with the same engine, brake and steering
// numbers, so the figures match the game on a flat road (no collisions, slopes or puddles).
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
// the game imports 'three' through the page's import map; point Node at the same file
const THREE_URL = new URL('../lib/three.module.min.js', import.meta.url).href;
registerHooks({ resolve: (spec, ctx, next) => spec === 'three' ? { url: THREE_URL, shortCircuit: true } : next(spec, ctx) });
const { TYPES } = await import('../src/vehicles/vehicles.js');
const { dynamicsFor, sideslip, driverControls } = await import('../src/vehicles/vehicle-dynamics.js');
const { advanceRigid } = await import('../src/vehicles/rigid-body.js');
const { LAYOUTS, layoutCar } = await import('./fixtures/vehicle-layouts.mjs');

const dt = 1 / 60, flat = { heightAt: () => 0 };
const makeCar = (variant) => layoutCar(variant, dynamicsFor, { P: TYPES[LAYOUTS[variant][0]], steer: 0, pedal: 0, reverseTime: 0, driven: true });
// One tick of the PlayerVehicle 6-DOF path (player.js) minus world contact.
function tick(c, { up = 0, down = 0, steer = 0, hand = false, grip = 1 } = {}) {
  const P = c.P, m = c.dyn.mass;
  const forward = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw), lateral = c.vx * Math.cos(c.yaw) - c.vz * Math.sin(c.yaw);
  const pedal = down || hand || forward < -.08 ? 0 : up;
  c.pedal += (pedal - c.pedal) * (1 - Math.exp(-dt * (pedal ? 6.8 / Math.sqrt(P.mass || 1) : 16)));
  const rate = steer ? 4.4 / (1 + Math.abs(forward) / 30) : 7;
  c.steer += (steer - c.steer) * (1 - Math.exp(-dt * rate));
  c.reverseTime = down && !up && !hand && forward < .08 ? c.reverseTime + dt : 0;
  const reversing = c.reverseTime >= .30;
  const ctl = driverControls(P, m, { throttle: up, brake: down, hand, reversing, forward, lateral, pedal: c.pedal, steer: c.steer, vmax: P.maxV, offRoad: false, aquaK: 1, driven: true });
  ctl.grip = grip;
  const o = advanceRigid(c, flat, dt, ctl);
  c.x += c.vx * dt; c.z += c.vz * dt;
  for (const v of [c.vx, c.vz, c.yaw, c.yawRate]) if (!Number.isFinite(v)) throw new Error('non-finite state');
  return o;
}
const kmh = (c) => Math.hypot(c.vx, c.vz) * 3.6;
const deg = (r) => r * 180 / Math.PI;
function cruise(c, target, inp = {}) {  // throttle up to a speed then hold it roughly
  for (let i = 0; i < 60 * 40 && kmh(c) < target; i++) tick(c, inp.steer ? inp : { up: 1, ...inp });
}
// Settled lateral acceleration (g) and body roll (deg) in a held turn.
function circle(c, grip) {
  let ay = 0, roll = 0, beta = 0, tilt = 0;
  for (let i = 0; i < 240; i++) {
    const o = tick(c, { up: .55, steer: 1, grip });
    tilt = Math.max(tilt, deg(Math.acos(Math.min(1, c.rigid.up))));
    if (i > 150) { ay = Math.max(ay, Math.abs(o.r * o.u)); roll = Math.max(roll, Math.abs(deg(c.roll))); beta = Math.max(beta, Math.abs(sideslip(o.u, c.vx * Math.cos(c.yaw) - c.vz * Math.sin(c.yaw)))); }
  }
  return { g: ay / 9.81, roll, beta: deg(beta), tilt };
}

function run(variant) {
  const out = {};
  let c = makeCar(variant), t = 0;
  for (let i = 0; i < 60; i++) tick(c);
  while (kmh(c) < 50 && t < 40) { tick(c, { up: 1 }); t += dt; }
  out['0-50 s'] = t >= 40 ? '>40' : t.toFixed(1);
  for (let i = 0; i < 60 * 60; i++) tick(c, { up: 1 });
  out['top km/h'] = kmh(c).toFixed(0);
  // 80-0 braking distance (buses and trucks from their top speed when lower)
  c = makeCar(variant); cruise(c, 80);
  const z0 = c.z, v0 = kmh(c);
  let pitchMax = 0;
  for (let i = 0; i < 900 && kmh(c) > .5; i++) { tick(c, { down: 1 }); pitchMax = Math.max(pitchMax, -deg(c.pitch)); }
  out['brake from km/h'] = v0.toFixed(0);
  out['stop m'] = (c.z - z0).toFixed(1);
  out['dive deg'] = pitchMax.toFixed(1);
  // steady circle: full lock at 60 km/h (or 85% of a slower top speed) held -> lateral g reached
  const pace = Math.min(60, .85 * c.P.maxV * 3.6);
  c = makeCar(variant); cruise(c, pace);
  const dry = circle(c, 1);
  out['circle km/h'] = pace.toFixed(0);
  out['circle g'] = dry.g.toFixed(2);
  out['roll deg'] = dry.roll.toFixed(1);
  out['slip deg'] = dry.beta.toFixed(1);
  out['max tilt deg'] = dry.tilt.toFixed(0);
  // step steer at 80: time for the yaw rate to reach 90% of its settled value, and overshoot
  c = makeCar(variant); cruise(c, 80);
  const rs = [];
  for (let i = 0; i < 150; i++) rs.push(tick(c, { up: .45, steer: .35 }).r);
  const settled = rs.slice(-20).reduce((a, b) => a + b) / 20, peak = Math.max(...rs.map(Math.abs));
  out['turn-in s'] = (rs.findIndex((r) => Math.abs(r) >= .9 * Math.abs(settled)) * dt).toFixed(2);
  out['yaw overshoot %'] = Math.max(0, (peak / Math.abs(settled) - 1) * 100).toFixed(0);
  // lift-off mid-corner at 70: extra rotation after lifting
  c = makeCar(variant); cruise(c, 70);
  for (let i = 0; i < 90; i++) tick(c, { up: .6, steer: .7 });
  const before = Math.abs(c.yawRate);
  let lift = 0; for (let i = 0; i < 40; i++) lift = Math.max(lift, Math.abs(tick(c, { steer: .7 }).r));
  out['lift-off yaw +%'] = ((lift / before - 1) * 100).toFixed(0);
  // handbrake turn from 50: heading change and whether it stops spinning
  c = makeCar(variant); cruise(c, 50);
  const y0 = c.yaw;
  for (let i = 0; i < 50; i++) tick(c, { steer: 1, hand: true });
  for (let i = 0; i < 180; i++) tick(c, {});
  out['handbrake turn deg'] = deg(Math.abs(c.yaw - y0)).toFixed(0);
  out['settles'] = Math.abs(c.yawRate) < .05 && c.rigid.up > .99 ? 'yes' : 'no ' + c.yawRate.toFixed(2);
  // wet circle (grip as the game gives monsoon traction 0.7)
  c = makeCar(variant); cruise(c, pace, { grip: .82 });
  out['wet circle g'] = circle(c, .82).g.toFixed(2);
  // standstill: no creep, no spin
  c = makeCar(variant); for (let i = 0; i < 120; i++) tick(c, { steer: 1 });
  out['rest ok'] = kmh(c) === 0 && Math.abs(c.yawRate) < 1e-4 ? 'yes' : 'NO ' + c.yawRate.toExponential(1);
  // reverse
  c = makeCar(variant); for (let i = 0; i < 180; i++) tick(c, { down: 1 });
  out['reverse km/h'] = (-(c.vz) * 3.6).toFixed(0);
  return out;
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : ['Swift', 'Creta', 'Fortuner', 'Thar', 'Scorpio', 'Auto', 'Bus'];
const rows = names.map((n) => [n, run(n)]);
const keys = Object.keys(rows[0][1]);
const pad = (s, n) => String(s).padStart(n);
console.log(pad('', 20) + rows.map(([n]) => pad(n, 10)).join(''));
for (const k of keys) console.log(k.padEnd(20) + rows.map(([, r]) => pad(r[k], 10)).join(''));
for (const [n, r] of rows) {
  assert.equal(r['rest ok'], 'yes', n + ' creeps at rest');
  // A three-wheeler lifts a wheel at 0.32-0.45 g (tools/rollover-physics-test.mjs), so a full-lock
  // handbrake turn at its top speed may tip it. Four-wheelers must come back to rest upright.
  if (LAYOUTS[n][0] !== 'auto') assert.equal(r['settles'], 'yes', n + ' keeps spinning or tipped after a handbrake turn');
  assert.ok(+r['reverse km/h'] > 3, n + ' reverses');
}
