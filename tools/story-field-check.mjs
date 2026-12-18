// Wait for actual streamed lanes. The base graph alone has no roads near the set.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch, openPage } from './headless.mjs';

const out = process.argv[2] || '/tmp/story-field';
mkdirSync(out, { recursive: true });
const { browser, context } = await launch({ width: 1100, height: 640 });
try {
  const { page, errors } = await openPage(
    context,
    '?story=arrival&scene=flashback&debug&live=0&q=balanced&hour=14'
  );
  await page.waitForFunction(
    () => window.__game?.story?.current?.id === 'flashback' && __game.story.clock > 1,
    null,
    { timeout: 120000 }
  );
  for (const t of [2.45, 7, 18, 21, 26, 30]) {
    await page.waitForFunction((t) => __game.story.clock >= t, t);
    await page.screenshot({ path: out + '/' + t + '-field.jpg' });
  }
  const clearance = await page.evaluate(() => {
    const { story, traffic } = __game;
    const marks = story.set.anchors;
    const centre = story.places.village;
    // The actors stay within 23 m of centre, including the cart and the field walk.
    let lane = Infinity;
    for (const path of traffic.paths) {
      for (let i = 0; i < path.n; i++) {
        const dx = path.x[i] - centre.x,
          dz = path.z[i] - centre.z;
        if (Math.abs(dx) < 150 && Math.abs(dz) < 150) lane = Math.min(lane, Math.hypot(dx, dz));
      }
    }
    const extent = Math.max(
      ...Object.entries(marks)
        .filter(([name]) => /Thela|Walk/.test(name))
        .map(([, p]) => Math.hypot(p.x - centre.x, p.z - centre.z))
    );
    return { lane, extent };
  });
  console.log(clearance);
  assert.ok(Number.isFinite(clearance.lane), 'No local traffic lanes loaded');
  assert.ok(clearance.lane - clearance.extent > 10, 'Traffic crosses the flashback set');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
