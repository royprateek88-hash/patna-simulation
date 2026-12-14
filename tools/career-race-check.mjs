// Drive a continuous race using only steering, throttle and brakes after loading chapter 3.
import { launch, openPage } from './headless.mjs';
import assert from 'node:assert/strict';
const { browser, context } = await launch({ width: 800, height: 450 });
try {
  await context.addInitScript(() =>
    localStorage.setItem(
      'patna.career.v1',
      JSON.stringify({
        cash: 10500,
        rep: 20,
        chapter: 2,
        ride: 'Motorbike_03',
        owned: ['Motorbike_03'],
        tuned: [],
        home: false,
        fuel: 100,
        health: 100,
        run: null,
      }),
    ),
  );
  const { page, errors } = await openPage(
    context,
    '?capture&intro=0&loc=marine-drive&q=low&mode=custom&hour=14&s=740&traffic=' + (process.argv[2] ?? 44),
  );
  page.on('console', (m) => {
    if (m.text().startsWith('race ')) console.log(m.text());
  });
  await page.waitForFunction(() => window.__game?.career, null, { timeout: 120000 });
  await page.keyboard.press('j');
  for (const a of ['join', 'story']) await page.locator('[data-do="' + a + '"]').click();
  const result = await page.evaluate(async () => {
    const { world, career: c } = __game;
    const path = [];
    const seen = new Set();
    for (let s = 730; s <= 5590; s += 4) {
      const q = world.spawn(new URLSearchParams({ s }));
      const p = world.poseAt(q.x, q.z, 0, 0);
      if (!path.length || Math.hypot(p.x - path.at(-1).x, p.z - path.at(-1).z) > 1) path.push(p);
    }
    let i = 0,
      prev = -1,
      stuck = 0,
      peak = 0,
      lane = 0;
    for (let k = 0; k < 15000 && c.state.run; k++) {
      const v = __game.car,
        r = c.state.run;
      const d = (p) => Math.hypot(p.x - v.x, p.z - v.z);
      for (let j = i + 1; j <= Math.min(i + 6, path.length - 1); j++) if (d(path[j]) < d(path[i])) i = j;
      let j = i;
      while (j < path.length - 1 && d(path[j]) < Math.max(7, v.speed * 0.72)) j++;
      // Pick a clear lane using nearby traffic projected onto the road ahead.
      const clearance = [100, 100];
      const near = [...__game.traffic.near(v.x, v.z, 65), ...__game.police.active, ...world.parked];
      for (const other of near) {
        if (Math.abs(v.y - other.y) > 2 || Math.hypot(other.x - v.x, other.z - v.z) > 65) continue;
        if (other.active && !other.parked && other.speed > .5 && other.lane !== undefined) seen.add(other);
        let idx = i,
          dist = Infinity;
        for (let a = i; a < Math.min(i + 18, path.length); a++) {
          const n = Math.hypot(path[a].x - other.x, path[a].z - other.z);
          if (n < dist) {
            dist = n;
            idx = a;
          }
        }
        const q = path[idx],
          dx = other.x - q.x,
          dz = other.z - q.z;
        if ((other.x - v.x) * Math.sin(v.yaw) + (other.z - v.z) * Math.cos(v.yaw) < -4) continue;
        const off = dx * Math.cos(q.yaw) - dz * Math.sin(q.yaw);
        for (let l = 0; l < 2; l++)
          if (Math.abs(off - l * 3.7) < (other.dims.W + v.dims.W) * 0.5 + 0.22)
            clearance[l] = Math.min(clearance[l], (idx - i) * 4);
      }
      if (i > 175 && clearance[lane] < 48 && clearance[1 - lane] > clearance[lane] + 8) lane = 1 - lane;
      const aim = path[j],
        offset = lane * 3.7;
      const p = { x: aim.x + offset * Math.cos(aim.yaw), z: aim.z - offset * Math.sin(aim.yaw) },
        angle = Math.atan2(p.x - v.x, p.z - v.z) - v.yaw;
      const steer = Math.sin(angle) - v.steer * 0.022;
      const keys = [];
      if (Math.abs(steer) > 0.006) keys.push(steer > 0 ? 'KeyA' : 'KeyD');
      const speed =
        r.i === 0
          ? Math.min(16, Math.sqrt(Math.max(0, d(c.target) - 8.3) * 12))
          : i < 175
            ? 17
            : Math.min(32, Math.max(8, clearance[lane] * 0.86));
      if (v.speed < speed) keys.push('KeyW');
      else if (!speed) keys.push('Space');
      else if (v.speed > speed + 0.8) keys.push('KeyS');
      if (k % 600 === 0 || prev !== r.i)
        console.log(
          'race ' +
            JSON.stringify({
              t: k / 60,
              stage: r.i,
              i,
              x: v.x,
              z: v.z,
              speed: v.speed,
              err: d(path[i]),
              hp: c.state.health,
              level: __game.police?.level,
              reason: __game.police?.reason,
            }),
        );
      prev = r.i;
      __step(1 / 60, keys, k % 300 === 0);
      if (v.impact > 4)
        console.log(
          'race hit',
          i,
          v.impact,
          v.impactVehicle?.variant,
          v.impactVehicle?.type,
          v.impactVehicle?.parked,
          v.impactVehicle?.x,
          v.impactVehicle?.z,
          v.impactVehicle?.y,
          v.y,
          __game.police.reason,
        );
      peak = Math.max(peak, v.impact);
      stuck = v.speed < 0.25 ? stuck + 1 : 0;
      if (stuck > 220 || d(path[i]) > 40) break;
      if (k % 240 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const finish = __game.car.variant,
      finishSpeed = __game.car.speed;
    for (let k = 0; k < 300 && __game.car.variant === 'Thar'; k++) __step(1 / 60, ['Space'], false);
    return {
      seen: seen.size,
      finish,
      finishSpeed,
      returned: __game.car.variant,
      chapter: c.state.chapter,
      run: c.state.run,
      peak,
      i,
      n: path.length,
      health: c.state.health,
    };
  });
  console.log(result, errors);
  if (Number(process.argv[2] ?? 44) > 0) assert.ok(result.seen > 0, 'No moving traffic near race');
  assert.equal(result.chapter, 3);
  assert.equal(result.finish, 'Thar');
  assert.equal(result.returned, 'Motorbike_03');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
