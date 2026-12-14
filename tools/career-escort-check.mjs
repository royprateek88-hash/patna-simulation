// Resume at Gandhi Maidan, drive the loop and take Exhibition Road to the drop.
import { launch, openPage } from './headless.mjs';
import assert from 'node:assert/strict';
const { browser, context } = await launch({ width: 800, height: 450 });
try {
  await context.addInitScript(() =>
    localStorage.setItem(
      'patna.career.v1',
      JSON.stringify({
        cash: 15000,
        rep: 30,
        chapter: 3,
        ride: 'Motorbike_03',
        owned: ['Motorbike_03'],
        tuned: [],
        home: false,
        fuel: 100,
        health: 100,
        run: { id: 'escort', i: 0, left: 200, pose: { x: -262, y: -10, z: 166, yaw: Math.PI } },
      }),
    ),
  );
  const { page, errors } = await openPage(
    context,
    '?capture&loc=patna-junction&q=low&mode=custom&hour=15&traffic=0',
  );
  await page.waitForFunction(() => window.__game?.career, null, { timeout: 120000 });
  await page.keyboard.press('j');
  await page.locator('[data-do="join"]').click();
  const result = await page.evaluate(() => {
    const c = __game.career;
    const route = [
      [-262, 166],
      [-287, 166],
      [-315, 172],
      [-340, 185],
      [-375, 222],
      [-389, 237],
      [-423, 277],
      [-454, 339],
      [-501, 449],
      [-544, 564],
      [-556, 601],
      [-566, 646],
      [-570, 681],
      [-567, 704],
      [-556, 740],
      [-545, 766],
      [-526, 786],
      [-499, 807],
      [-469, 823],
      [-438, 832],
      [-398, 839],
      [-358, 843],
      [-316, 843],
      [-263, 833],
      [-182, 821],
      [-164, 802],
      [-145, 777],
      [-124, 733],
      [-113, 708],
      [-95, 631],
      [-90, 600],
      [-82, 563],
      [-36, 341],
      [-37, 309],
      [-51, 260],
      [-94, 194],
      [-133, 181],
      [-262, 166],
      [-315, 172],
      [-340, 185],
      [-375, 222],
      [-389, 237],
      [-423, 277],
      [-454, 339],
      [-467, 375],
      [-486, 421],
      [-500, 423],
      [-530, 431],
      [-539, 430],
      [-611, 408],
    ];
    const path = [];
    for (let i = 1; i < route.length; i++) {
      const [x, z] = route[i - 1],
        dx = route[i][0] - x,
        dz = route[i][1] - z,
        n = Math.ceil(Math.hypot(dx, dz) / 2);
      for (let j = 0; j < n; j++) path.push([x + (dx * j) / n, z + (dz * j) / n]);
    }
    path.push(route.at(-1));
    let i = 0,
      stuck = 0,
      peak = 0,
      gap = 0,
      k = 0,
      still = 0,
      last = 0;
    const stages = [];
    for (; k < 12500 && c.state.run; k++) {
      const v = __game.car,
        r = c.state.run,
        d = ([x, z]) => Math.hypot(x - v.x, z - v.z);
      if (stages.at(-1) !== r.i) stages.push(r.i);
      for (let j = i + 1; j < Math.min(path.length, i + 7); j++) if (d(path[j]) < d(path[i])) i = j;
      const [x, z] = path[Math.min(i + 5, path.length - 1)];
      const angle = Math.atan2(x - v.x, z - v.z) - v.yaw,
        steer = Math.sin(angle) - v.steer * 0.06;
      const [ax, az] = path[Math.min(i + 12, path.length - 1)];
      const turn = Math.abs(Math.sin(Math.atan2(ax - v.x, az - v.z) - v.yaw));
      const speed =
        r.i === 0
          ? 0
          : Math.min(
              i > 1150 ? 10 : 16,
              Math.max(6, 16 - turn * 36),
              Math.sqrt(10 * Math.max(0, d(route.at(-1)) - 6)),
            );
      const keys = speed === 0 ? ['Space'] : v.speed < speed ? ['KeyW'] : v.speed > speed + 1 ? ['KeyS'] : [];
      if (Math.abs(steer) > 0.02) keys.push(steer > 0 ? 'KeyA' : 'KeyD');
      __step(1 / 60, keys, k % 360 === 0);
      if (c.escort) gap = Math.max(gap, Math.hypot(c.escort.x - v.x, c.escort.z - v.z));
      peak = Math.max(peak, v.impact);
      stuck = v.speed < 0.1 ? stuck + 1 : 0;
      still = last === i ? still + 1 : 0;
      last = i;
      if (still > 240 || stuck > 200 || d(path[i]) > 22) break;
    }
    const { x, y, z } = __game.car;
    const w = __game.world,
      v = __game.car;
    const obs = w
      .near(z)
      .filter((o) => Math.hypot(o.x - x, o.z - z) < 8)
      .map(({ x, z, hw, hl }) => [x, z, hw, hl])
      .slice(0, 5);
    const traffic = __game.traffic.near(x, z, 10).map((o) => [o.x, o.z, o.variant]);
    return {
      obs,
      traffic,
      yaw: v.yaw,
      speed: v.speed,
      impact: v.impact,
      contact: v.impactContact,
      chapter: c.state.chapter,
      stages,
      i,
      n: path.length,
      k,
      x,
      y,
      z,
      gap,
      peak,
      hp: c.state.health,
    };
  });
  console.log(result, errors);
  assert.equal(result.chapter, 4);
  assert.ok(result.gap > 7 && result.gap < 15);
  assert.ok(result.peak < 3);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
