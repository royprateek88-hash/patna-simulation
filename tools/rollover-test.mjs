// Sideways skid into the compact map median, followed by an in-game reset. For each model it also
// finds the slide speed at which the median first turns the car past 90 degrees and asserts the
// physical order: the lower, wider Swift needs more speed than the taller SUVs. Which speeds roll
// is left to the solver (tools/rollover-physics-test.mjs compares them with an analytic reference).
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
const { browser, context } = await launch({ width: 800, height: 500 });
try {
  const cars = process.argv.slice(2),
    critical = {};
  let panels = 0;
  for (const model of cars.length ? cars : ['Fortuner', 'Swift', 'Thar']) {
    const { page, errors } = await openPage(
      context,
      'index.html?capture&start=drive&map=compact&car=' + model + '&q=low&live=0&mode=custom&time=day&traffic=0&z=-850',
    );
    await page.waitForFunction('window.__step', null, { timeout: 120000 });
    const result = await page.evaluate(() => {
      const g = window.__game,
        c = g.car;
      const tick = () => window.__step(1 / 60, [], false);
      // One tick. True if an upper panel came down on the ground at over 1.5 m/s: the solver dents
      // from 1.2 m/s and the body speeds up by at most 0.16 m/s in a tick of free fall.
      const fall = () => {
        const b = c.rigid;
        const upper = b?.hull.filter((p) => p.local.y > 0 && !p.down) || [];
        const fast = upper.filter((p) => {
          const r = p.local.clone().applyQuaternion(b.q);
          return b.vy + b.omega.z * r.x - b.omega.x * r.z < -1.5;
        });
        tick();
        return c.rigid === b && fast.some((p) => p.down);
      };
      for (let i = 0; i < 60; i++) tick();
      const rest = [c.x, c.y, c.z, c.rigid.up, c.rigid.grounded, c.wheels.map((w) => w.base.x)];
      // Reproduce the high-speed skid from the stage recording. The lower
      // Swift can recover on its wheels in the shorter 17 m/s slide.
      Object.assign(c, { x: 10, vx: -20, vz: 3 });
      let min = 1,
        hit = 0,
        panel = false,
        lift = false;
      for (let i = 0; i < 240; i++) {
        panel = fall() || panel;
        min = Math.min(min, c.rigid.up);
        hit = Math.max(hit, c.impact);
        if (c.rigid.grounded < c.rigid.points.length) lift = true;
      }
      const dents = c.damage?.size || 0;
      const end = [c.x, c.y, c.z, c.rigid.up, c.rigid.vy];
      window.__press('KeyR');
      for (let i = 0; i < 90; i++) tick();
      g.draw();
      const reset = [c.rigid.up, c.rigid.grounded, c.speed],
        repaired = !c.damage?.size;
      const landed = { panel: 0, dented: 0 };
      // Lowest slide speed (0.25 m/s steps) at which the median rolls the car past 90 degrees.
      const over = (v) => {
        window.__press('KeyR');
        for (let i = 0; i < 30; i++) tick();
        Object.assign(c, { x: 10, z: -850, y: 0, yaw: 0, rigid: null, vx: -v, vz: 3 });
        let low = 1,
          fell = false;
        for (let i = 0; i < 270; i++) {
          fell = fall() || fell;
          low = Math.min(low, c.rigid.up);
        }
        if (fell) landed.panel++, (landed.dented += c.damage?.size > 0);
        return low < 0;
      };
      let lo = 6,
        hi = 30;
      while (hi - lo > 0.25) {
        const m = (lo + hi) / 2;
        if (over(m)) hi = m;
        else lo = m;
      }
      return {
        critical: hi,
        landed,
        panel,
        dents,
        repaired,
        model: c.variant,
        rest,
        hit,
        lift,
        min,
        end,
        reset,
      };
    });
    console.log(JSON.stringify(result));
    assert.deepEqual(errors, []);
    assert.equal(result.model, model);
    assert.ok(result.rest[3] > 0.99 && result.rest[4] >= 3);
    // The trip unloads the tyres. Both sides may leave the road within one 60 Hz tick.
    assert.ok(result.hit > 10 && result.lift);
    // A car that came down on its upper body must be dented. One that turns right over in the air and
    // lands on its tyres, or settles onto its shoulder slowly, need not be.
    assert.equal(result.landed.dented, result.landed.panel, 'a panel landed without a dent');
    panels += result.landed.panel;
    assert.ok(
      (result.dents > 0 || !result.panel) && result.repaired && result.reset[0] > 0.99 && result.reset[1] >= 3 && result.reset[2] < 0.05,
    );
    critical[model] = result.critical;
    await page.close();
  }
  assert.ok(panels > 0, 'some slide comes down on the upper body');
  console.log('median rollover speed m/s', critical);
  // Static stability T/2h: Swift 1.43, Thar 1.18, Fortuner 1.09.
  for (const tall of ['Fortuner', 'Thar'])
    if (critical.Swift && critical[tall]) assert.ok(critical.Swift > critical[tall], 'the Swift rolls before the ' + tall);
} finally {
  await browser.close();
}
