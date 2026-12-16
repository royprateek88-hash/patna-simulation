// Coasting cars against a straight kerb, in Node with the game's 6-DOF solver on the GLB wheel layouts.
//   node tools/kerb-bench.mjs [Swift,Fortuner,Thar,Auto,Bus]
// Square (0), 45 degrees and broadside (90) at 3 to 17 m/s, kerbs of 0.15 and 0.26 m with level ground on top.
// Each cell: X crossed (speed as the last wheel gets up), - stopped or turned back, R over on its side or further;
// then peak deceleration over one 60 Hz tick in g and the rise of the car in m.
import { registerHooks } from 'node:module';
const lib = new URL('../lib/three.module.min.js', import.meta.url).href;
registerHooks({ resolve: (id, ctx, next) => (id === 'three' ? { url: lib, shortCircuit: true } : next(id, ctx)) });
const { dynamicsFor } = await import('../src/vehicles/vehicle-dynamics.js');
const { advanceRigid } = await import('../src/vehicles/rigid-body.js');
const { layoutCar } = await import('./fixtures/vehicle-layouts.mjs');
const { energy, energyWatch } = await import('./fixtures/vehicle-energy.mjs');
const G = 9.81,
  flat = { heightAt: () => 0 };
export const coast = { drive: 0, brake: 0, hand: false, delta: 0, resist: 0.68, grip: 1, grade: 0 };

// One run. `wheel` overrides the wheel radius, `T` the time watched in s, `pedals` what the driver does,
// `bank` the slope of the ground behind the kerb (rise over run).
export function strike(model, deg, v, hk, { wheel = 0, T = 4, hz = 240, dt = 1 / 60, pedals = coast, bank = 0 } = {}) {
  const a = (deg * Math.PI) / 180,
    c = layoutCar(model, dynamicsFor, { yaw: a }),
    world = { heightAt: (x, z) => (z > 0 ? hk + bank * z : 0) };
  if (wheel) for (const w of c.wheels) w.r = w.base.y = wheel;
  for (let i = 0; i < 90; i++) advanceRigid(c, flat, dt, coast, hz);
  // The nearest corner starts 0.6 m from the kerb.
  c.z = -(Math.abs(Math.cos(a)) * c.dims.L + Math.abs(Math.sin(a)) * c.dims.W) / 2 - 0.6;
  c.rigid.lastZ = c.z;
  const s = deg === 90 ? 0 : 1;
  c.vx = v * Math.sin(a) * s;
  c.vz = s ? v * Math.cos(a) : v;
  const r = { start: energy(c), most: 0, peak: 0, hop: 0, up: 1, gain: -Infinity, crossed: false, exit: 0 };
  const made = energyWatch(c);
  for (let i = 0; i < T / dt; i++) {
    const [vx, vz] = [c.vx, c.vz];
    advanceRigid(c, world, dt, pedals, hz);
    const b = c.rigid;
    c.x += c.vx * dt;
    c.z += c.vz * dt;
    r.peak = Math.max(r.peak, Math.hypot(c.vx - vx, c.vz - vz) / dt / G);
    r.hop = Math.max(r.hop, c.y);
    r.up = Math.min(r.up, b.up);
    r.gain = Math.max(r.gain, made());
    r.most = Math.max(r.most, energy(c));
    if (!r.crossed && b.points.every((p) => c.z + p.anchor.clone().applyQuaternion(b.q).z > 0)) (r.crossed = true), (r.exit = Math.hypot(c.vx, c.vz));
  }
  r.end = energy(c);
  return r;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const speeds = [3, 5, 8, 12, 17];
  console.log('model hk deg', ...speeds.map((v) => ('| ' + v + ' m/s').padEnd(18)));
  let gain = 0;
  for (const model of (process.argv[2] || 'Swift,Fortuner,Thar,Auto,Bus').split(','))
    for (const hk of [0.15, 0.26])
      for (const deg of [0, 45, 90]) {
        const cells = speeds.map((v) => {
          const r = strike(model, deg, v, hk);
          gain = Math.max(gain, r.gain);
          return ('| ' + (r.up < 0.3 ? 'R' : r.crossed ? 'X' + r.exit.toFixed(1) : '-') + ' ' + r.peak.toFixed(1) + 'g ' + r.hop.toFixed(2)).padEnd(18);
        });
        console.log(model.padEnd(9), hk.toFixed(2), String(deg).padEnd(3), ...cells);
      }
  console.log('largest energy gain in one tick', gain.toFixed(3), 'J/kg');
}
