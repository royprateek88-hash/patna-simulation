// Handling test drives for the v2 car model (src/vehicles/vehicle-dynamics.js), run in Node without the game:
// straight-line 0-80 km/h, braking 80-0, a constant-radius circle (lateral grip), a step steer at
// 80 km/h (how fast the car settles), a lift-off mid-corner, a handbrake turn and a wet circle.
//   node tools/handling-test.mjs [variant ...]      e.g. node tools/handling-test.mjs Fortuner Swift
// It drives the same stepDynamics call PlayerVehicle.update makes, with the same engine, brake and
// steering numbers, so the figures match the game on flat road (no collisions, slopes or puddles).
import { registerHooks } from 'node:module';
// the game imports 'three' through the page's import map; point Node at the same file
const THREE_URL = new URL('../lib/three.module.min.js', import.meta.url).href;
registerHooks({ resolve: (spec, ctx, next) => spec === 'three' ? { url: THREE_URL, shortCircuit: true } : next(spec, ctx) });
const { TYPES } = await import('../src/vehicles/vehicles.js');
const { dynamicsFor, stepDynamics, sideslip, driverControls } = await import('../src/vehicles/vehicle-dynamics.js');

const CARS = { Swift: ['hatch', 2.45, 1.7], Creta: ['sedan', 2.61, 1.8], Fortuner: ['suv', 2.75, 1.86], Thar: ['suv', 2.45, 1.82], Scorpio: ['suv', 2.68, 1.82], Bus: ['bus', 5.6, 2.5] };
const dt = 1 / 60;

function makeCar(variant) {
  const [type, wheelbase, W] = CARS[variant];
  return { type, P: TYPES[type], dyn: dynamicsFor(type, variant), wheelbase, dims: { W }, x: 0, z: 0, yaw: 0, vx: 0, vz: 0, yawRate: 0, steer: 0, pedal: 0, reverseTime: 0 };
}
// One tick of the PlayerVehicle v2 path (player.js) minus world contact.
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
  const o = stepDynamics(c, dt, ctl);
  c.x += c.vx * dt; c.z += c.vz * dt;
  for (const v of [c.vx, c.vz, c.yaw, c.yawRate]) if (!Number.isFinite(v)) throw new Error('non-finite state');
  return o;
}
const kmh = (c) => Math.hypot(c.vx, c.vz) * 3.6;
const deg = (r) => r * 180 / Math.PI;
function cruise(c, target, inp = {}) {  // throttle up to a speed then hold it roughly
  for (let i = 0; i < 60 * 40 && kmh(c) < target; i++) tick(c, { up: 1, ...inp });
}

function run(variant) {
  const out = {};
  let c = makeCar(variant), t = 0;
  // 0-80 (the game's cars top out near 90 km/h)
  while (kmh(c) < (c.type === 'bus' ? 30 : 80) && t < 40) { tick(c, { up: 1 }); t += dt; }
  out['0-80 s (bus 0-30)'] = t >= 40 ? '>40' : t.toFixed(1);
  // 80-0 braking distance
  const z0 = c.z; let pitchMax = 0;
  for (let i = 0; i < 600 && kmh(c) > .5; i++) { const o = tick(c, { down: 1 }); pitchMax = Math.max(pitchMax, o.ax * -c.dyn.pitch); }
  out['80-0 m'] = (c.z - z0).toFixed(1);
  out['dive deg'] = deg(pitchMax).toFixed(1);
  // steady circle: full lock at 60 km/h held -> lateral g reached
  c = makeCar(variant); cruise(c, 60);
  let ay = 0, roll = 0, beta = 0;
  for (let i = 0; i < 240; i++) { const o = tick(c, { up: .55, steer: 1 }); if (i > 150) { ay = Math.max(ay, Math.abs(o.r * o.u)); roll = Math.max(roll, Math.abs(o.ay * c.dyn.roll)); beta = Math.max(beta, Math.abs(sideslip(o.u, o.w))); } }
  out['circle g'] = (ay / 9.81).toFixed(2);
  out['roll deg'] = deg(roll).toFixed(1);
  out['slip deg'] = deg(beta).toFixed(1);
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
  out['settles'] = Math.abs(c.yawRate) < .05 ? 'yes' : 'no ' + c.yawRate.toFixed(2);
  // wet circle (grip as the game gives monsoon traction 0.7)
  c = makeCar(variant); cruise(c, 60, { grip: .82 });
  ay = 0; for (let i = 0; i < 240; i++) { const o = tick(c, { up: .55, steer: 1, grip: .82 }); if (i > 150) ay = Math.max(ay, Math.abs(o.r * o.u)); }
  out['wet circle g'] = (ay / 9.81).toFixed(2);
  // standstill: no creep, no spin
  c = makeCar(variant); for (let i = 0; i < 120; i++) tick(c, { steer: 1 });
  out['rest ok'] = kmh(c) === 0 && c.yawRate === 0 ? 'yes' : 'NO';
  // reverse
  c = makeCar(variant); for (let i = 0; i < 180; i++) tick(c, { down: 1 });
  out['reverse km/h'] = (-(c.vz) * 3.6).toFixed(0);
  return out;
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CARS);
const rows = names.map((n) => [n, run(n)]);
const keys = Object.keys(rows[0][1]);
const pad = (s, n) => String(s).padStart(n);
console.log(pad('', 20) + rows.map(([n]) => pad(n, 10)).join(''));
for (const k of keys) console.log(k.padEnd(20) + rows.map(([, r]) => pad(r[k], 10)).join(''));
