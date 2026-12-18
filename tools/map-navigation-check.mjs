import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
const { browser, context } = await launch({ width: 1000, height: 620 });
try {
  const { page, errors } = await openPage(
    context,
    '?capture&start=drive&intro=0&loc=marine-drive&q=balanced&car=Fortuner&hour=13'
  );
  page.on('pageerror', console.error);
  await page.waitForFunction(() => window.__step, null, { timeout: 90000 });
  const data = await page.evaluate(async () => {
    const { car, police, fullmap: m, mode } = window.__game;
    await m.ready();
    police.indexRoutes(Infinity);
    const { path, s } = police.closestRoute(car, car.yaw);
    const goal = path.sample(path.wrap(s + 1600), {});
    m.openMap();
    m.setWaypoint(goal.x, goal.z);
    m.setView((car.x + goal.x) / 2, (car.z + goal.z) / 2, 0.38);
    m.step(new Set(), new Set());
    return {
      mode,
      s,
      len: path.len,
      n: m.route?.points.length,
      remaining: m.route?.remaining,
      hud: document.querySelector('#wpDist').innerText,
    };
  });
  console.log(data, errors);
  assert.ok(data.n > 10);
  const result = await page.evaluate(() => {
    const { car, fullmap: m } = window.__game;
    m.close();
    const first = m.route;
    for (let i = 0; i < 300; i++) window.__step(1 / 60, ['KeyW'], false, false);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 220;
    const ctx = canvas.getContext('2d');
    m.hudTick(ctx, 220, car.x, car.z, car.yaw);
    const after = m.route?.remaining;
    const pixels = ctx.getImageData(0, 0, 220, 220).data;
    const painted = pixels.some(
      (v, i) =>
        i % 4 === 3 &&
        v > 0 &&
        Math.abs(Math.floor(i / 880) - 110) < 65 &&
        Math.abs((Math.floor(i / 4) % 220) - 110) < 65
    );
    const p = first.points[120];
    Object.assign(car, { x: p.x, y: p.y, z: p.z, yaw: p.yaw });
    m.hudTick(ctx, 220, car.x, car.z, car.yaw);
    const rerouted = m.route !== first && m.route?.remaining < after;
    m.setWaypoint(car.x + 100000, car.z + 100000);
    const fallback = !m.route && document.querySelector('#wpDist').textContent.includes('DIRECT');
    m.setWaypoint(car.x, car.z, true);
    const mission = m.waypoint?.mission;
    m.clearWaypoint();
    return {
      after,
      painted,
      rerouted,
      fallback,
      mission,
      cleared: !m.route && !m.waypoint && document.querySelector('#wpDist').classList.contains('hidden'),
    };
  });
  console.log(result, errors);
  assert.ok(result.after < data.remaining - 1);
  assert.ok(Object.values(result).every(Boolean));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
