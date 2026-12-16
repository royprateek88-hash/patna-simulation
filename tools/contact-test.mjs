// Contact solver checks. The first part runs the solver in node: momentum,
// energy, order of the pair, and wall restitution by angle. The second part
// (skip with --node) boots the compact map headless: a struck parked car, one
// crash giving one impact event, and the same wall hit through PlayerVehicle.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
const url = new URL('../lib/three.module.min.js', import.meta.url).href;
registerHooks({ resolve: (id, ctx, next) => (id === 'three' ? { url, shortCircuit: true } : next(id, ctx)) });
const { dynamicsFor, driverControls } = await import('../src/vehicles/vehicle-dynamics.js');
const { advanceRigid } = await import('../src/vehicles/rigid-body.js');
const { TYPES } = await import('../src/vehicles/vehicles.js');
const { resolveVehicles, resolveStatic, kinetic, massOf, shellWidth } = await import('../src/vehicles/vehicle-contact.js');
const { PhysicsEvents } = await import('../src/physics/events.js');
const flat = { heightAt: () => 0 },
  dt = 1 / 60;
const SPECS = {
  Swift: ['hatch', 2.45, 1.72, 3.85, 1.52],
  Fortuner: ['suv', 2.75, 1.9, 4.8, 1.88],
  Bus: ['bus', 5.6, 2.5, 10, 3.3],
};
// A seeded generator, so a failure can be replayed.
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
function car(variant) {
  const [type, wheelbase, W, L, H] = SPECS[variant];
  const c = { type, variant, wheelbase, dims: { W, L, H }, wheels: [], dyn: dynamicsFor(type, variant), x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, spin: 0 };
  const ctl = free(c);
  for (let i = 0; i < 90; i++) advanceRigid(c, flat, dt, ctl);
  return c;
}
const free = (c) => driverControls(TYPES[c.type], c.dyn.mass, { throttle: 0, pedal: 0, steer: 0, brake: 0, hand: false, forward: 0, lateral: 0, vmax: 30, driven: true, aquaK: 1 });
function spinUp(c, wx, wy, wz) {
  const b = c.rigid;
  b.omega.set(wx, wy, wz);
  // momentum is world angular momentum per unit mass: R I R^T omega
  b.momentum.copy(b.omega).applyQuaternion(b.q.clone().invert()).multiply(b.inertia).applyQuaternion(b.q);
}
const momentum = (...cs) =>
  cs.reduce((p, c) => {
    const m = massOf(c),
      w = c.wreck;
    p[0] += m * (w ? w.vx : c.vx ?? Math.sin(c.yaw) * c.speed);
    p[1] += m * (c.rigid?.vy || 0);
    p[2] += m * (w ? w.vz : c.vz ?? Math.cos(c.yaw) * c.speed);
    return p;
  }, [0, 0, 0]);
const energy = (...cs) => cs.reduce((e, c) => e + kinetic(c), 0);
const rel = (a, b) => Math.abs(a - b) / Math.max(1, Math.abs(a), Math.abs(b));
const out = {};

// Footprint overlap of two upright cars along the axes of both, as a separating
// axis test: the depth of the shallowest axis, negative when apart.
function overlap2d(a, b) {
  let min = Infinity;
  for (const c of [a, b])
    for (const [ux, uz] of [[Math.cos(c.yaw), -Math.sin(c.yaw)], [Math.sin(c.yaw), Math.cos(c.yaw)]]) {
      const ext = (v) => Math.abs(ux * Math.cos(v.yaw) - uz * Math.sin(v.yaw)) * shellWidth(v) + Math.abs(ux * Math.sin(v.yaw) + uz * Math.cos(v.yaw)) * v.dims.L * 0.5;
      min = Math.min(min, ext(a) + ext(b) - Math.abs((b.x - a.x) * ux + (b.z - a.z) * uz));
    }
  return min;
}
// Two cars touching with up to one tick of penetration, in any heading and motion.
function pair(va = 'Fortuner', vb = 'Swift') {
  const a = car(va),
    b = car(vb);
  const ang = rand() * Math.PI * 2,
    depth = rand() * 0.3;
  b.yaw = rand() * Math.PI * 2;
  b.rigid.q.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, b.yaw);
  let lo = 0,
    hi = a.dims.L + b.dims.L;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    b.x = Math.sin(ang) * mid;
    b.z = Math.cos(ang) * mid;
    if (overlap2d(a, b) > depth) lo = mid;
    else hi = mid;
  }
  a.vx = (rand() - 0.5) * 50;
  a.vz = (rand() - 0.5) * 50;
  b.vx = (rand() - 0.5) * 50;
  b.vz = (rand() - 0.5) * 50;
  spinUp(a, (rand() - 0.5) * 2, (rand() - 0.5) * 3, (rand() - 0.5) * 2);
  spinUp(b, (rand() - 0.5) * 2, (rand() - 0.5) * 3, (rand() - 0.5) * 2);
  return [a, b];
}
function clone(c) {
  const d = { ...c, dims: { ...c.dims }, rigid: { ...c.rigid } };
  for (const k of ['q', 'momentum', 'omega', 'inertia']) d.rigid[k] = c.rigid[k].clone();
  d.panelHits = c.panelHits && [...c.panelHits];
  d.crush = c.crush && { ...c.crush };
  return d;
}

// 1. Momentum, energy and order over random pairs.
{
  let touched = 0,
    worstP = 0,
    worstE = -Infinity,
    worstOrder = 0;
  for (let i = 0; i < 4000; i++) {
    const [a, b] = pair(i % 3 ? 'Fortuner' : 'Bus', i % 2 ? 'Swift' : 'Fortuner');
    const [a2, b2] = [clone(a), clone(b)];
    const p0 = momentum(a, b),
      e0 = energy(a, b);
    if (!resolveVehicles(a, b)) continue;
    touched++;
    const p1 = momentum(a, b),
      e1 = energy(a, b);
    for (let k = 0; k < 3; k++) worstP = Math.max(worstP, Math.abs(p1[k] - p0[k]) / (massOf(a) * 25));
    worstE = Math.max(worstE, (e1 - e0) / e0);
    resolveVehicles(b2, a2);
    for (const [x, y] of [[a.vx, a2.vx], [a.vz, a2.vz], [b.vx, b2.vx], [b.rigid.vy, b2.rigid.vy], [a.rigid.omega.y, a2.rigid.omega.y], [a.x, a2.x], [b.z, b2.z]])
      worstOrder = Math.max(worstOrder, rel(x, y));
  }
  out.pairs = { touched, momentumError: worstP, energyGain: worstE, orderDifference: worstOrder };
  assert.ok(touched > 1000, 'enough random pairs touched');
  assert.ok(worstP < 1e-9, 'momentum is conserved in every pair contact');
  assert.ok(worstE <= 1e-9, 'no pair contact adds kinetic energy');
  assert.ok(worstOrder < 1e-9, 'a pair resolves the same in either order');
}

// 2. A lane car keeps to its lane below the wreck threshold: only the impulse
// along its heading reaches it. A parked car is knocked loose and slides.
{
  const a = car('Fortuner');
  const lane = { type: 'hatch', variant: 'Swift', dims: { W: 1.72, L: 3.85, H: 1.52 }, lane: 0, x: 0, y: 0, z: 4.3, yaw: 0, speed: 1 };
  a.vz = 3;
  const p0 = momentum(a, lane)[2],
    e0 = energy(a, lane);
  assert.ok(resolveVehicles(a, lane));
  out.rail = { speed: lane.speed, error: Math.abs(momentum(a, lane)[2] - p0) / p0, energy: energy(a, lane) / e0 };
  assert.ok(!lane.wreck && lane.speed > 1 && out.rail.error < 1e-9 && out.rail.energy <= 1);
  const parked = { type: 'hatch', variant: 'Swift', parked: true, dims: { W: 1.72, L: 3.85, H: 1.52 }, x: 0.4, y: 0, z: 4.25, yaw: 0.2, speed: 0 };
  const b = car('Fortuner');
  b.vz = 8;
  const q0 = momentum(b, parked);
  assert.ok(resolveVehicles(b, parked));
  const q1 = momentum(b, parked);
  out.parkedNode = { vz: parked.wreck.vz, spin: parked.wreck.w, error: Math.abs(q1[2] - q0[2]) / q0[2] };
  assert.ok(parked.wreck.vz > 3 && Math.abs(parked.wreck.w) > 0.01 && out.parkedNode.error < 1e-9);
}

// 3. Fixed surfaces: any state, any point: energy never rises.
{
  let worst = -Infinity;
  for (let i = 0; i < 3000; i++) {
    const c = car(i % 2 ? 'Swift' : 'Bus');
    c.vx = (rand() - 0.5) * 50;
    c.vz = (rand() - 0.5) * 50;
    c.rigid.vy = (rand() - 0.5) * 6;
    spinUp(c, (rand() - 0.5) * 4, (rand() - 0.5) * 4, (rand() - 0.5) * 4);
    const a = rand() * Math.PI * 2,
      n = { x: Math.cos(a), y: 0, z: Math.sin(a) },
      p = { x: (rand() - 0.5) * c.dims.W, y: rand() * c.dims.H, z: (rand() - 0.5) * c.dims.L };
    const e0 = kinetic(c);
    resolveStatic(c, p, n);
    worst = Math.max(worst, (kinetic(c) - e0) / e0);
  }
  out.staticEnergyGain = worst;
  assert.ok(worst <= 1e-9, 'a wall never adds kinetic energy');
}

// 4. Wall hits from 15 to 90 degrees and 5 to 25 m/s, sampled the way
// PlayerVehicle.collide samples the body: three circles along its length,
// contact at bumper height, a fixed tick with free-rolling tyres. The rebound
// is the separating speed of every touched point and of the centre of mass,
// over the closing speed at first touch.
function wallRun(variant, deg, speed) {
  const c = car(variant),
    ctl = free(c),
    a = (deg * Math.PI) / 180;
  // The wall is the plane x = 0, the car comes from x < 0. Heading makes `deg` with the wall.
  c.yaw = a;
  c.rigid = null;
  c.x = -(c.dims.L / 2) * Math.sin(a) - c.dims.W * Math.cos(a) - 0.3;
  advanceRigid(c, flat, dt, ctl);
  c.vx = Math.sin(c.yaw) * speed;
  c.vz = Math.cos(c.yaw) * speed;
  const L = c.dims.L,
    rad = shellWidth(c) + 0.03,
    n = { x: -1, y: 0, z: 0 },
    p = { x: 0, y: 0, z: 0 };
  let first = 0,
    worst = 0,
    com = 0,
    quiet = 0,
    e0 = kinetic(c),
    gain = 0;
  const touched = new Set();
  for (let tick = 0; tick < 240 && quiet < 30; tick++) {
    advanceRigid(c, flat, dt, ctl);
    const steps = Math.max(1, Math.ceil((Math.hypot(c.vx, c.vz) * dt) / 0.32));
    let hit = false;
    for (let s = 0; s < steps; s++) {
      c.x += (c.vx * dt) / steps;
      c.z += (c.vz * dt) / steps;
      const fx = Math.sin(c.yaw),
        fz = Math.cos(c.yaw);
      for (let k = 0; k < 3; k++) {
        const off = (k - 1) * (L / 2 - rad),
          cx = c.x + fx * off,
          depth = cx + rad;
        if (depth <= 0) continue;
        c.x -= depth;
        p.x = 0;
        p.y = c.y + Math.min(0.55, c.dims.H * 0.4);
        p.z = c.z + fz * off;
        const before = kinetic(c),
          closing = resolveStatic(c, p, n);
        gain = Math.max(gain, kinetic(c) - before);
        if (closing > 0) {
          hit = true;
          touched.add(k);
          if (!first) first = closing;
        }
      }
    }
    if (hit) quiet = 0;
    else if (first) quiet++;
    if (first && !hit && quiet === 1) {
      // The tick after the last impulse: separating speed of each touched point.
      const fx = Math.sin(c.yaw),
        b = c.rigid;
      for (const k of touched) {
        const off = (k - 1) * (L / 2 - rad);
        const rx = fx * off + rad,
          ry = Math.min(0.55, c.dims.H * 0.4) - b.h,
          rz = Math.cos(c.yaw) * off;
        const vx = c.vx + b.omega.y * rz - b.omega.z * ry;
        worst = Math.max(worst, -vx / first);
      }
      com = Math.max(com, -c.vx / first);
    }
  }
  return { first, point: worst, com, gain, e: kinetic(c) / e0 };
}
{
  const rows = [];
  let worstPoint = 0,
    worstCom = 0;
  for (const variant of ['Swift', 'Fortuner', 'Bus'])
    for (const deg of [15, 30, 45, 60, 75, 90])
      for (const speed of [5, 10, 15, 20, 25]) {
        const r = wallRun(variant, deg, speed);
        rows.push([variant, deg, speed, r.first, r.point, r.com, r.e].map((x) => (typeof x === 'number' ? +x.toFixed(3) : x)));
        assert.ok(r.first > 0, variant + ' reached the wall at ' + deg);
        assert.ok(r.gain <= 1e-9, 'wall contact added energy');
        worstPoint = Math.max(worstPoint, r.point);
        worstCom = Math.max(worstCom, r.com);
      }
  out.wall = { worstPoint, worstCom };
  out.wallRows = rows;
  assert.ok(worstPoint <= 0.3 && worstCom <= 0.3, 'wall restitution within 0.3');
}

// 5. Kerbs, coasting (tools/kerb-bench.mjs prints the full table). Nothing says which car must climb or roll
// at which speed, only how the outcomes must be ordered and what energy they can have.
{
  const { strike, coast } = await import('./kerb-bench.mjs');
  const { LAYOUTS, layoutCar } = await import('./fixtures/vehicle-layouts.mjs');
  const { tyreOf } = await import('../src/vehicles/kerb-contact.js');
  const g = 9.81,
    kerb = (out.kerb = { gain: -Infinity, exits: {}, critical: {}, wheels: {} });
  const go = (...a) => {
    const r = strike(...a),
      [, deg, v, hk] = a;
    kerb.gain = Math.max(kerb.gain, r.gain);
    // Tyres, springs and rims give back at most what they took. 0.5 J/kg in a tick is the energy of 5 cm of
    // height: hull points change between the level they stand on and the kerb top (measured 0.35, and 0.8 for a
    // truck at 19 m/s in a sweep of 3230 runs).
    assert.ok(r.gain < 0.5 && r.end < r.start + 1e-6, a + ' kerb energy ' + r.gain);
    // Up on the kerb the centre of mass stands hk higher, and only speed paid for it.
    if (r.crossed && deg < 90) assert.ok(0.5 * v * v > g * hk, a + ' climbed without the energy for it');
    return r;
  };
  for (const model of ['Swift', 'Fortuner', 'Thar', 'Auto', 'Bus'])
    for (const deg of [0, 45, 90]) for (const v of [3, 5, 8, 12, 17]) for (const hk of [0.15, 0.26]) go(model, deg, v, hk);
  // Kerbs at the foot of a bank or a falling verge, as below Ganga Path (slope 0.75). A coasting car never holds
  // more energy than it came with. The exception is older than the kerb model: the solver leans wheel loads back
  // by 0.45 at most, so nose-on a 0.75 bank pushes a car up with or without a kerb. The kerb must not add to that.
  for (const model of ['Swift', 'Fortuner', 'Auto', 'Bus'])
    for (const deg of [0, 20, 45, 70, 90])
      for (const v of [4, 7, 12, 17])
        for (const bank of [-0.25, 0.1, 0.25, 0.75]) {
          const bare = bank > 0.45 ? strike(model, deg, v, 0, { T: 3, bank }) : null;
          for (const hk of [0.1, 0.2]) {
            const r = strike(model, deg, v, hk, { T: 3, bank }),
              made = r.most - Math.max(r.start, bare?.most ?? 0);
            kerb.bank = Math.max(kerb.bank ?? -Infinity, made);
            // 1 J/kg is 0.1 m of height, the limit of impact-test.mjs.
            assert.ok(made < 1, [model, deg, v, hk, bank] + ' bank energy ' + made.toFixed(2));
          }
        }
  // A driver braking, steering or on the throttle at the kerb, also while a tyre springs off it.
  for (const model of ['Swift', 'Fortuner', 'Auto', 'Bus'])
    for (const deg of [0, 45, 90])
      for (const v of [3, 6, 9, 12, 17])
        for (const hk of [0.15, 0.2, 0.26])
          for (const pedals of [{ hand: true }, { brake: 12000 }, { drive: 6000, delta: 0.4 }]) {
            const r = strike(model, deg, v, hk, { T: 3, pedals: { ...coast, ...pedals } });
            assert.ok(Number.isFinite(r.end), [model, deg, v, hk, JSON.stringify(pedals)] + ' leaves a finite state');
          }
  // A lower kerb costs less speed.
  for (const model of ['Swift', 'Fortuner', 'Thar', 'Auto', 'Bus'])
    for (const v of [8, 12]) {
      const exits = [0.06, 0.1, 0.15, 0.2, 0.26].map((hk) => go(model, 0, v, hk)).map((r) => (r.crossed ? r.exit : 0));
      kerb.exits[model + v] = exits.map((x) => +x.toFixed(2)).join(' ');
      for (let i = 1; i < exits.length; i++) assert.ok(exits[i] < exits[i - 1] || !exits[i - 1], model + ' kerb height order ' + exits);
      assert.ok(exits[0] > 0.8 * v, model + ' rides over a 6 cm step');
    }
  // A larger wheel climbs more easily: the same car needs less speed for the 0.26 m kerb.
  const least = (model, hk, wheel) => {
    let v = 1;
    while (v < 16 && !go(model, 0, v, hk, { wheel, T: 3 }).crossed) v += 0.25;
    return v;
  };
  for (const wheel of [0.25, 0.3, 0.35, 0.4, 0.45]) kerb.wheels[wheel] = least('Fortuner', 0.26, wheel);
  const needs = Object.values(kerb.wheels);
  for (let i = 1; i < needs.length; i++) assert.ok(needs[i] < needs[i - 1], 'wheel size order ' + needs);
  // Broadside. A rigid car whose tyre walls stop dead pivots about the tread edge, a = T/2 + tread half width
  // from the centre line and at height p = min(kerb, half width) where the tyre first meets the face:
  // v = sqrt(2 g rise Ip) / z, z = h - p, rise = sqrt(a² + z²) - z, Ip = kx² + a² + z². The speed here is that
  // of the car 0.6 m out, of which tyre scrub takes up to 0.7 m/s on the way. Crushing rims lose energy too.
  // At 0.26 m low sills and bumpers (0.20 m hatch, 0.23 m sedan) also strike the stone, nearer the centre of
  // mass height, so those cars need more. On its side means past 72 degrees: the flat wall of a bus comes to
  // rest at 85 to 88.
  for (const model of Object.keys(LAYOUTS)) {
    const c = layoutCar(model, dynamicsFor);
    if (c.wheels.length === 3) continue;
    advanceRigid(c, flat, dt, free(c));
    const b = c.rigid,
      half = tyreOf(c).half,
      a = Math.sqrt(b.inertia.z) / c.dyn.kRoll / 2 + half,
      z = c.dyn.h - half,
      Ip = b.inertia.z + a * a + z * z,
      rigid = Math.sqrt(2 * g * (Math.hypot(a, z) - z) * Ip) / z;
    const trips = (hk) => {
      let v = 3;
      while (v < 20 && go(model, 90, v, hk, { T: 5 }).up > 0.3) v += 0.25;
      return v;
    };
    kerb.critical[model] = { rigid: +rigid.toFixed(2), low: trips(0.15), high: trips(0.26) };
  }
  for (const [model, r] of Object.entries(kerb.critical)) {
    assert.ok(r.low > 0.9 * r.rigid && r.low < 1.2 * r.rigid, model + ' trips on 0.15 m at ' + r.low + ', rigid ' + r.rigid);
    assert.ok(r.high > 0.9 * r.rigid && r.high < 1.5 * r.rigid, model + ' trips on 0.26 m at ' + r.high + ', rigid ' + r.rigid);
    // The rigid figure leaves out springs and crush, worth 1 to 17% here, so it only orders cars further apart
    // than that.
    for (const [other, q] of Object.entries(kerb.critical))
      if (r.rigid > 1.15 * q.rigid) assert.ok(r.low > q.low, model + ' should need more speed than ' + other);
  }
  // Half the step changes little.
  for (const model of ['Swift', 'Fortuner', 'Bus']) for (const hk of [0.15, 0.26]) {
    const [x, y] = [240, 480].map((hz) => go(model, 0, 12, hk, { hz }).exit);
    assert.ok(Math.abs(x / y - 1) < 0.05, model + ' at 240 Hz ' + x + ', at 480 Hz ' + y);
  }
}

// 6. Events: one crash is one impact, whichever body resolves it, and near
// misses are rate limited per pair.
{
  const physics = new PhysicsEvents(),
    heard = [];
  physics.on('impact', (e) => heard.push(e.closing));
  const [a, b] = [car('Fortuner'), car('Swift')];
  b.z = (a.dims.L + b.dims.L) / 2 - 0.05;
  a.vz = 15;
  for (let i = 0; i < 20; i++) {
    physics.begin(i * dt);
    if (i % 2) resolveVehicles(b, a, physics);
    else resolveVehicles(a, b, physics);
    a.z += a.vz * dt;
    b.z += b.vz * dt;
  }
  const c = car('Swift');
  // Passing 0.3 m apart, three metres before the cars draw level.
  c.x = shellWidth(a) + shellWidth(c) + 0.3;
  c.z = a.z + 3;
  c.vz = -12;
  physics.begin(1);
  resolveVehicles(a, c, physics);
  physics.begin(1.1);
  resolveVehicles(a, c, physics);
  out.events = { impacts: heard.length, contacts: physics.totals.contact, nearMiss: physics.totals.nearMiss };
  assert.equal(heard.length, 1, 'one crash, one impact event');
  assert.equal(physics.totals.nearMiss, 1, 'one near miss per pass');
}
console.log(JSON.stringify(out, (k, v) => (k === 'wallRows' ? undefined : typeof v === 'number' ? +v.toPrecision(4) : v)));
console.log('variant deg speed closing pointRebound comRebound kineticLeftAfter4s');
for (const r of out.wallRows) console.log(r.join(' '));
console.log('PASS node: momentum, energy, order, rail and parked bodies, wall restitution, kerbs, events');
if (process.argv.includes('--node')) process.exit(0);

// Browser part.
const { launch, openPage } = await import('./headless.mjs');
const { browser, context } = await launch({ width: 640, height: 360 });
try {
  const { page, errors } = await openPage(context, 'index.html?capture&start=drive&map=compact&car=Fortuner&q=low&live=0&mode=custom&time=day&traffic=0&z=-850');
  await page.waitForFunction('window.__step', null, { timeout: 120000 });
  const r = await page.evaluate(async () => {
    const g = __game,
      c = g.car,
      tick = () => __step(1 / 60, [], false),
      physics = g.traffic.physics,
      heard = [];
    physics.on('impact', (e) => heard.push({ t: e.t, against: e.against, closing: e.closing, b: e.b }));
    for (let i = 0; i < 40; i++) tick();
    // A struck parked car: a Swift record in the street list, as life.js makes them.
    const { loose } = await import('./src/vehicles/vehicle-contact.js');
    const parked = { variant: 'Swift', type: 'hatch', parked: true, x: 7, y: 0, z: -840, yaw: 0, speed: 0, dims: { W: 1.72, H: 1.52, L: 3.85 } };
    g.world.parked.push(parked);
    __press('KeyR');
    tick();
    Object.assign(c, { x: 7, y: 0, z: -858, yaw: 0, rigid: null, vx: 0, vz: 9 });
    heard.length = 0;
    let moved = 0,
      top = 0,
      impact = 0;
    const start = performance.now();
    for (let i = 0; i < 300; i++) {
      tick();
      impact = Math.max(impact, c.impact);
      top = Math.max(top, Math.hypot(parked.wreck?.vx || 0, parked.wreck?.vz || 0));
      if (i === 299) moved = Math.hypot(parked.x - 7, parked.z + 840);
    }
    const ms = performance.now() - start;
    const parkedRun = { moved, top, rest: !parked.wreck && !loose.has(parked), impacts: heard.filter((e) => e.b === parked).length, impact, ms };
    g.world.parked.splice(g.world.parked.indexOf(parked), 1);
    // Taken while it still slides (main.js adoptParked): the record stops and its row slot stays hidden.
    let drawn = 0;
    const taken = { ...parked, x: 7, z: -840, yaw: 0, wreck: null, row: { draw: () => drawn++ } };
    g.world.parked.push(taken);
    __press('KeyR');
    tick();
    Object.assign(c, { x: 7, y: 0, z: -858, yaw: 0, rigid: null, vx: 0, vz: 9 });
    for (let i = 0; i < 300 && !taken.wreck; i++) tick();
    const slid = !!taken.wreck;
    taken.gone = true;
    g.world.parked.splice(g.world.parked.indexOf(taken), 1);
    const before = drawn;
    for (let i = 0; i < 30; i++) tick();
    parkedRun.taken = { slid, drawnAfter: drawn - before, loose: loose.has(taken) };
    // The promenade wall through PlayerVehicle.collide at 45 degrees, from beyond the promenade kerb: at this
    // speed the kerb bends a rim, which is an impact of its own.
    __press('KeyR');
    tick();
    heard.length = 0;
    const v = 15,
      a = Math.PI / 4;
    Object.assign(c, { x: 16, y: 0.18, z: -820, yaw: a, rigid: null, vx: Math.sin(a) * v, vz: Math.cos(a) * v });
    let maxX = 0,
      closing = 0,
      after = 0;
    for (let i = 0; i < 90; i++) {
      tick();
      if (heard.length && !closing) closing = heard[0].closing;
      maxX = Math.max(maxX, c.x);
      if (heard.length && i < 89) after = Math.min(after, c.vx);
    }
    const wall = { impacts: heard.length, closing, comRebound: -after / (Math.sin(a) * v), against: heard[0]?.against, maxX };
    // A rigid car updated before the player's car runs into it. Its impact is
    // recorded during the other car's update and must survive the player's own.
    const P = (await import('./src/gameplay/player.js')).PlayerVehicle;
    const o = new P(g.scene, 'hatch', 'Swift', { detailed: true });
    g.parked.unshift(o);
    __press('KeyR');
    tick();
    heard.length = 0;
    Object.assign(c, { x: 7, y: 0, z: -850, yaw: 0, rigid: null, vx: 0, vz: 0 });
    Object.assign(o, { x: 7, y: 0, z: -862, yaw: 0, rigid: null, vx: 0, vz: 12 });
    let kept = 0;
    for (let i = 0; i < 90; i++) {
      tick();
      kept = Math.max(kept, c.impact);
    }
    g.parked.splice(g.parked.indexOf(o), 1);
    o.dispose();
    const order = { kept, impacts: heard.length };
    return { parkedRun, wall, order, totals: physics.totals };
  });
  console.log(JSON.stringify(r));
  assert.deepEqual(errors, []);
  assert.ok(r.parkedRun.moved > 1 && r.parkedRun.top > 2 && r.parkedRun.rest, 'a parked car takes the hit, slides, then rests');
  assert.equal(r.parkedRun.impacts, 1, 'one crash into the parked car, one impact event');
  assert.ok(r.parkedRun.taken.slid && r.parkedRun.taken.drawnAfter === 0 && !r.parkedRun.taken.loose, 'a parked car taken while sliding is not drawn again');
  assert.ok(r.wall.impacts === 1 && r.wall.against === 'static', 'one wall crash, one impact event');
  assert.ok(r.order.kept > 5 && r.order.impacts === 1, 'a crash into the player car is not lost to update order');
  console.log('PASS browser: struck parked car, one event per crash, wall through PlayerVehicle, update order');
} finally {
  await browser.close();
}
