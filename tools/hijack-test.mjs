// Walks up to one of every traffic variant (and a parked car on each map), presses F, and checks
// that the player ends up driving that vehicle: the car pulls up, its own driver gets out on the
// driver's side and joins the crowd, and the handling class is the one the variant drives with.
//   node tools/hijack-test.mjs [--shots DIR] [--real] [Variant ...]
import fs from 'node:fs';
import path from 'node:path';
import { launch, openPage } from './headless.mjs';

const args = process.argv.slice(2);
const shotAt = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const withReal = args.includes('--real');
const only = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots');
const CARS = ['Swift', 'Baleno', 'Alto', 'Creta', 'Brezza', 'Ertiga', 'Innova', 'Scorpio', 'ScorpioS11', 'Bolero', 'Thar', 'Roxx', 'Fortuner'];
const OTHERS = ['Auto', 'Erick', 'Motorbike_02', 'Motorbike_03'];
const wanted = only.length ? only : [...CARS, ...OTHERS, 'parked'];
if (shotAt) fs.mkdirSync(shotAt, { recursive: true });

const { browser, context } = await launch({ width: 1100, height: 700 });
const results = [];

async function scene(map) {
  const { page, errors } = await openPage(context, `index.html?capture=1&map=${map}&mode=custom&time=day&q=low&traffic=24&z=-946&car=ScorpioS11`);
  await page.waitForFunction(() => window.__game && window.__step, null, { timeout: 120000 });
  // leave the starting car on foot
  const left = await page.evaluate(() => {
    const g = window.__game;
    for (let i = 0; i < 10; i++) window.__step(1 / 60, [], false);
    window.__press('KeyF');
    for (let i = 0; i < 500 && (g.mode !== 'foot' || g.jack); i++) window.__step(1 / 60, [], false);
    return g.mode;
  });
  if (left !== 'foot') throw new Error('could not get out of the starting car');
  return { page, errors };
}

// one attempt: stage the vehicle beside the player (moving at walking pace for traffic), press F,
// run until the interaction settles, report what the player drives
async function attempt(page, which) {
  return page.evaluate(async ({ which, grab }) => {
    const g = window.__game, w = g.walker, T = g.traffic;
    const { A, occupants, bikeRider, VARIANTS } = await import('/src/assets.js');
    const { TYPES } = await import('/src/vehicles.js');
    const step = (n = 1, draw = false) => { for (let i = 0; i < n; i++) window.__step(1 / 60, [], draw); };
    const local = (v, x, z) => { const c = Math.cos(v.yaw), s = Math.sin(v.yaw); return { x: v.x + x * c + z * s, z: v.z - x * s + z * c }; };
    g.police?.clear();   // each theft raises the wanted level; keep units from boxing the next test in
    let v, kind;
    if (which === 'parked') {
      // a parked car on the shoulder with nothing parked tight beside it
      v = g.world.parked.find((p) => p.parked && A.veh[p.variant] && TYPES[p.type] &&
        !g.world.parked.some((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 7));
      if (!v) return { ok: false, why: 'no parked car found' };
      kind = 'parked';
    } else {
      const type = Object.keys(VARIANTS).find((k) => VARIANTS[k].includes(which));
      // a real traffic agent of that model when traffic has one; otherwise (the Thar is not in the traffic mix)
      // an agent restyled as that model, with its own seats
      // on a road you can walk up to (not a bridge deck or an off-map route) and away from the cars taken
      // earlier in this run
      const standable = (q) => [-1, 1].some((sd) => { const s = local(q, sd * (q.dims.W / 2 + w.r + .07), 0); return Math.abs(g.world.heightAt(s.x, s.z, q.y) - q.y) < .3 && g.interactions.pointClear(q, s.x, s.z, w.r, .25); });
      const clear = (q) => !q.parked && !q.jacked && standable(q) && !g.parked.some((p) => Math.hypot(p.x - q.x, p.z - q.z) < 40);
      let agent = T.vehicles.find((q) => q.variant === which && q.active && clear(q)) || T.vehicles.find((q) => q.variant === which && clear(q));
      const restyled = !agent;
      if (!agent) {
        agent = T.vehicles.find((q) => q.type === 'suv' && q.active && clear(q));
        const vd = A.veh[which];
        Object.assign(agent, { variant: which, type: type || 'suv', dims: { L: vd.L, W: vd.W, H: vd.H }, seats: occupants(which, type || 'suv', vd, agent.id) });
      }
      v = agent; kind = 'ai';
      if (!v.active) { v.active = true; v.respawn = 0; T.place(v); v.yaw = v.pyaw; }
      T.reindex(v);
      // clear other traffic round it so only the vehicle under test is in play
      for (const q of T.vehicles) if (q !== v && q.active && Math.hypot(q.x - v.x, q.z - v.z) < 30) { T.hide(q); q.respawn = 600; }
      v.speed = which.startsWith('Motorbike') ? 2.4 : 3.2;   // rolling at walking pace
      v.restyled = restyled;
    }
    // stand by the driver's door (right-hand side), facing the body; on the kerb side when the driver's
    // side has no room to stand (the fast lane runs along the median)
    const seatZ = v.seats?.[0]?.z ?? 0;
    const room = (sd) => { const q = local(v, sd * (v.dims.W / 2 + w.r + .07), seatZ); return g.interactions.pointClear(v, q.x, q.z, w.r, .25); };
    const side = room(-1) ? -1 : 1;
    const p = local(v, side * (v.dims.W / 2 + .55), seatZ + (kind === 'ai' ? 1.2 : 0));
    w.x = w._px = p.x; w.z = p.z; w.y = g.world.heightAt(p.x, p.z, v.y); w.vx = w.vz = w.vy = 0; w.speed = 0; w.ground = true; w.yaw = v.yaw - side * Math.PI / 2;
    w.group.position.set(w.x, w.y, w.z);
    step(20);   // F presses closer than 0.23 s apart are ignored
    const prompt = document.getElementById('prompt')?.textContent?.trim() || '';
    const wantWho = v.seats?.[0]?.who ?? v.rider?.who;
    const before = g.crowd.people.filter((q) => q.exDriver).length;
    window.__press('KeyF');
    step(1);
    const toast = () => document.getElementById('toast')?.textContent?.trim() || '';
    if (!g.jack) {
      const I = g.interactions, diag = [];
      const { circleOBB, vehicleBox } = await import('/src/collision.js');
      for (const sd of [-1, 1]) {
        const sx = sd * (v.dims.W / 2 + w.r + .07), at = local(v, sx, seatZ);
        diag.push(sd + ':' + [I.pointClear(v, at.x, at.z, w.r, .25, false), I.pointClear(v, at.x, at.z, w.r, .25, true),
          g.world.near(at.z).filter((o) => circleOBB(at.x, at.z, w.r, o, undefined, v.y + .25)).length,
          I.obstacles(v, at.x, at.z).filter((q) => circleOBB(at.x, at.z, w.r, vehicleBox(q))).map((q) => q.variant || 'x').join('/'),
          (g.world.heightAt(at.x, at.z, v.y) - v.y).toFixed(2)].join(','));
      }
      return { ok: false, why: 'F did not start (prompt "' + prompt + '", mode ' + g.mode + ', toast "' + toast() + '", speed ' + (v.speed ?? 0).toFixed(2) + ', yaw ' + v.yaw.toFixed(2) + ' at ' + v.x.toFixed(1) + ',' + v.z.toFixed(1) + ' diag ' + diag.join(' ') + ' walker ' + w.x.toFixed(1) + ',' + w.z.toFixed(1) + ' hp ' + g.hp + ' active ' + !!g.jack + ' parked ' + g.parked.length + ')', prompt };
    }
    const target = g.jack.target.kind + ':' + g.jack.target.v.variant;
    const phases = [];
    let stoppedAt = null, frames = 0, still = null;
    for (; frames < 900 && g.jack; frames++) {
      const ph = g.jack.phase;
      if (phases.at(-1) !== ph) phases.push(ph);
      if (ph !== 'stop' && stoppedAt === null) stoppedAt = v.speed ?? 0;
      // a frame from the middle of the handover: the driver out on the road, the player getting in
      if (grab && !still && ph === 'transfer' && g.jack.elapsed > .25) { window.__step(1 / 60, [], true); still = g.renderer.domElement.toDataURL('image/jpeg', .85); }
      step(1);
    }
    const car = g.car;
    const ex = g.crowd.people.filter((q) => q.exDriver);
    const driverOut = kind === 'parked' ? true : ex.length > before && ex.at(-1).tpl === wantWho;
    // which side the driver came out on (local x of the ex-driver relative to the taken car)
    let outSide = null;
    if (kind !== 'parked' && ex.length > before) {
      const e = ex.at(-1), c = Math.cos(car.yaw), s = Math.sin(car.yaw);
      outSide = Math.sign((e.x - car.x) * c - (e.z - car.z) * s);
    }
    const ok = g.mode === 'car' && !g.jack && car.variant === v.variant && car.type === (v.type) && car.P === TYPES[v.type] && driverOut;
    // drive a second: the taken vehicle moves under the player's throttle
    g.police?.clear();
    // (forward, or back when an earlier taken car stands in front of it)
    const z0 = car.z, x0 = car.x;
    let moved = 0;
    for (let i = 0; i < 90; i++) { window.__step(1 / 60, ['KeyW'], false); moved = Math.max(moved, Math.hypot(car.x - x0, car.z - z0)); }
    for (let i = 0; i < 150; i++) { window.__step(1 / 60, ['KeyS'], false); moved = Math.max(moved, Math.hypot(car.x - x0, car.z - z0)); }
    return {
      ok: ok && moved > 1, variant: v.variant, type: v.type, kind, restyled: !!v.restyled, prompt, mode: g.mode, driving: car.variant,
      handling: car.type, driverOut, outSide, stoppedAt: stoppedAt === null ? null : +stoppedAt.toFixed(2), moved: +moved.toFixed(1),
      phases: phases.join('>'), frames, target, toast: toast(), still,
    };
  }, { which, grab: !!shotAt });
}

async function shot(page, name) {
  if (!shotAt) return null;
  await page.evaluate(() => window.__step(1 / 60, [], true));
  const file = path.join(shotAt, name + '.png');
  await page.screenshot({ path: file });
  return file;
}

// get back on foot (the taken vehicle stays where it stopped)
async function leave(page) {
  return page.evaluate(() => {
    const g = window.__game;
    for (let i = 0; i < 60 && g.car.speed > .5; i++) window.__step(1 / 60, ['Space'], false);
    window.__press('KeyF');
    for (let i = 0; i < 600 && (g.mode !== 'foot' || g.jack); i++) window.__step(1 / 60, [], false);
    return g.mode;
  });
}

const maps = [['compact', wanted]];
if (withReal && wanted.includes('parked')) maps.push(['real', ['parked']]);
for (const [map, list] of maps) {
  const { page, errors } = await scene(map);
  for (const which of list) {
    let r;
    try { r = await attempt(page, which); } catch (e) { r = { ok: false, why: e.message.split('\n')[0] }; }
    r.which = which; r.map = map;
    r.shot = r.mode === 'car' ? await shot(page, `${map}-${which}`) : null;
    if (r.still) { fs.writeFileSync(path.join(shotAt, `${map}-${which}-handover.jpg`), Buffer.from(r.still.split(',')[1], 'base64')); delete r.still; }
    results.push(r);
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${map.padEnd(7)} ${which.padEnd(13)} ${r.why || `drives ${r.driving} (${r.handling}) · prompt "${r.prompt}" · driver out ${r.driverOut}${r.outSide !== null ? ' side ' + r.outSide : ''} · stopped ${r.stoppedAt} · moved ${r.moved} m${r.ok ? '' : ` · target ${r.target} · phases ${r.phases} · toast "${r.toast}"`}${r.restyled ? ' · restyled agent' : ''}`}`);
    if (r.mode === 'car' && (await leave(page)) !== 'foot') { console.log('      could not get back out; reloading'); break; }
  }
  if (errors.length) console.log('page errors:\n  ' + errors.slice(0, 5).join('\n  '));
  await page.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `${failed} of ${results.length} failed` : `all ${results.length} passed`);
await browser.close();
process.exit(failed ? 1 : 0);
