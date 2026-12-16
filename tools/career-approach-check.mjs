// Isolate the last 22 m of each stop from traffic. Use the mapped street
// tangent and run the real Fortuner physics, without skipping a collision.
import { launch, openPage } from './headless.mjs';
import assert from 'node:assert/strict';
const { browser, context } = await launch({ width: 800, height: 450 });
try {
  const { page, errors } = await openPage(context, '?capture&loc=patna-junction&car=Fortuner&q=low&traffic=0');
  await page.waitForFunction(() => window.__game?.career, null, { timeout: 120000 });
  await page.keyboard.press('j');
  for (const a of ['join', 'story']) await page.locator('[data-do="' + a + '"]').click();
  const rows = await page.evaluate(async () => {
    const g = __game,
      w = g.world;
    const { locations } = await import('/src/gameplay/career.js');
    // Start with a normal Fortuner from the station mission.
    Object.assign(g.car, g.career.target);
    for (let k = 0; k < 50; k++) __step(1 / 60, [], false);
    if (g.car.variant !== 'Fortuner') throw Error('Station pickup failed');
    const points = locations(w),
      out = [];
    for (const [id, p] of Object.entries(points)) {
      if (p.yaw != null) continue; // river stops have a full race check
      let yaw = 0,
        best = Infinity,
        approach;
      for (const road of w.streets) {
        if (road.cls > 3 || road.br) continue;
        // The park access path ends at the same gate as the main carriageway.
        if (id === 'maidan' && road.name !== 'South Gandhi Maidan Marg') continue;
        for (let k = 1; k < road.pts.length; k++) {
          const [x, z] = road.pts[k - 1],
            dx = road.pts[k][0] - x,
            dz = road.pts[k][1] - z;
          const a = Math.max(0, Math.min(1, ((p.x - x) * dx + (p.z - z) * dz) / (dx * dx + dz * dz)));
          const dist = Math.hypot(x + a * dx - p.x, z + a * dz - p.z);
          if (dist < best) {
            best = dist;
            yaw = Math.atan2(dx, dz);
            approach = { points: road.pts, k, x: x + a * dx, z: z + a * dz };
          }
        }
      }
      // Follow the incoming segment at corners instead of extrapolating the
      // outgoing tangent backwards into the divider.
      if (id === 'junction') yaw = Math.atan2(60, 151);
      else {
        let { points, k, x, z } = approach;
        let remaining = 22;
        while (k > 0 && remaining > 0) {
          const [a, b] = points[--k],
            len = Math.hypot(a - x, b - z);
          if (len === 0) continue;
          const t = Math.min(1, remaining / len);
          x += t * (a - x);
          z += t * (b - z);
          remaining -= t * len;
        }
        if (remaining < 1) yaw = Math.atan2(p.x - x, p.z - z);
      }
      const v = g.car;
      Object.assign(v, {
        x: p.x - 22 * Math.sin(yaw),
        y: p.y,
        z: p.z - 22 * Math.cos(yaw),
        yaw,
        vx: 0,
        vz: 0,
        vf: 0,
        spin: 0,
        speed: 0,
        steer: 0,
        pedal: 0,
      });
      let peak = 0;
      const distance = () => Math.hypot(v.x - p.x, v.z - p.z);
      for (let k = 0; k < 360; k++) {
        const keys = distance() > 8 ? ['KeyW'] : ['Space'];
        __step(1 / 60, keys, false);
        peak = Math.max(peak, v.impact);
        if (v.speed < 0.1 && distance() < 8) break;
      }
      out.push({
        id,
        distance: +distance().toFixed(2),
        height: +Math.abs(p.y - v.y).toFixed(2),
        peak: +peak.toFixed(1),
        speed: +v.speed.toFixed(1),
      });
    }
    return out;
  });
  console.table(rows);
  assert.deepEqual(errors, []);
  assert.ok(rows.every((r) => r.distance < 10 && r.height < 3 && r.speed < 1.3));
} finally {
  await browser.close();
}
