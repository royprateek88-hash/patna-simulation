// Normal frame loop, title screen and real keyboard controls, without capture mode.
import { launch, openPage } from './headless.mjs';
import assert from 'node:assert/strict';

const { browser, context } = await launch({ width: 1024, height: 600 });
try {
  const { page, errors } = await openPage(context, '?debug&intro=0&loc=patna-junction&q=low&mode=custom&hour=12');
  await page.locator('#playCity').click({ timeout: 90000 });
  await page.waitForFunction(() => window.__game?.career && !document.getElementById('loading'), null, {
    timeout: 120000,
  });
  assert.equal(await page.evaluate(() => __game.mode), 'foot');
  await page.keyboard.press('j');
  for (const key of ['join', 'story']) await page.locator('[data-do="' + key + '"]').click();
  const pose = () =>
    page.evaluate(() => {
      const { car, career } = __game;
      return {
        x: car.x,
        z: car.z,
        variant: car.variant,
        stage: career.state.run?.i,
        distance: Math.hypot(car.x - career.target.x, car.z - career.target.z),
      };
    });
  await page.evaluate(() => __game.fullmap.ready());
  assert.ok(await page.evaluate(() => __game.fullmap.waypoint?.mission), 'GPS cleared before pickup');
  const start = await pose();
  console.log('Starting bay', start);
  assert.equal(start.variant, 'Motorbike_03');
  await page.keyboard.down('w');
  await page.waitForFunction(
    () => {
      const { car, career } = __game;
      return Math.hypot(car.x - career.target.x, car.z - career.target.z) < 8;
    },
    null,
    { timeout: 8000 },
  );
  await page.keyboard.up('w');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => __game.car.variant === 'Fortuner' && __game.career.state.run.i === 1, null, {
    timeout: 10000,
  });
  await page.keyboard.up('Space');
  console.log('Pickup', await pose());
  await page.keyboard.down('w');
  await page.waitForFunction(() => __game.car.speed > 1, null, { timeout: 5000 });
  await page.keyboard.up('w');
  assert.deepEqual(errors, []);
  console.log('PASS Junction pickup and drive');
} finally {
  await browser.close();
}
