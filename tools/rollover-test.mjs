// Sideways skid into the compact map median, followed by an in-game reset.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
const { browser, context } = await launch({ width: 800, height: 500 });
try {
  const cars = process.argv.slice(2);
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
      return {
        dents,
        repaired: !c.damage?.size,
        model: c.variant,
        rest,
        hit,
        lift,
        min,
        end,
        reset: [c.rigid.up, c.rigid.grounded, c.speed],
      };
    });
    console.log(JSON.stringify(result));
    assert.deepEqual(errors, []);
    assert.equal(result.model, model);
    assert.ok(result.rest[3] > 0.99 && result.rest[4] >= 3);
    // The tall bodies go over. The low Swift trips past 60 degrees, then may
    // recover on its wheels without touching a panel.
    const tall = model !== 'Swift';
    assert.ok(result.hit > 10 && result.lift && result.min < (tall ? 0 : 0.5));
    assert.ok(
      (result.dents > 0 || !tall) && result.repaired && result.reset[0] > 0.99 && result.reset[1] >= 3 && result.reset[2] < 0.05,
    );
    await page.close();
  }
} finally {
  await browser.close();
}
