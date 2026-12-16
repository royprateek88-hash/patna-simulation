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
      for (let i = 0; i < 60; i++) tick();
      const rest = [c.x, c.y, c.z, c.rigid.up, c.rigid.grounded, c.wheels.map((w) => w.base.x)];
      // Reproduce the high-speed skid from the stage recording. The lower
      // Swift can recover on its wheels in the shorter 17 m/s slide.
      Object.assign(c, { x: 10, vx: -20, vz: 3 });
      let min = 1,
        hit = 0,
        lift = false;
      for (let i = 0; i < 240; i++) {
        tick();
        min = Math.min(min, c.rigid.up);
        hit = Math.max(hit, c.impact);
        if (c.rigid.grounded > 0 && c.rigid.grounded < c.rigid.points.length) lift = true;
      }
      const dents = c.damage?.size || 0;
      const end = [c.x, c.y, c.z, c.rigid.up, c.rigid.vy];
      window.__press('KeyR');
      for (let i = 0; i < 90; i++) tick();
      g.draw();
      const reset = [c.rigid.up, c.rigid.grounded, c.speed],
        repaired = !c.damage?.size;
      // Lowest slide speed (0.25 m/s steps) at which the median rolls the car past 90 degrees.
      const over = (v) => {
        window.__press('KeyR');
        for (let i = 0; i < 30; i++) tick();
        Object.assign(c, { x: 10, z: -850, y: 0, yaw: 0, rigid: null, vx: -v, vz: 3 });
        let low = 1;
        for (let i = 0; i < 270; i++) {
          tick();
          low = Math.min(low, c.rigid.up);
        }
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
    assert.ok(result.hit > 10 && result.lift);
    // A car that the 20 m/s slide turned over has landed on a panel.
    assert.ok(
      (result.dents > 0 || result.min > 0) && result.repaired && result.reset[0] > 0.99 && result.reset[1] >= 3 && result.reset[2] < 0.05,
    );
    critical[model] = result.critical;
    await page.close();
  }
  console.log('median rollover speed m/s', critical);
  // Static stability T/2h: Swift 1.43, Thar 1.18, Fortuner 1.09.
  for (const tall of ['Fortuner', 'Thar'])
    if (critical.Swift && critical[tall]) assert.ok(critical.Swift > critical[tall], 'the Swift rolls before the ' + tall);
} finally {
  await browser.close();
}
