// Sample the same stretch of Nehru Path for ten simulated seconds at rush hour.
import { launch, openPage } from './headless.mjs';
const { browser, context } = await launch({ width: 960, height: 540 });
try {
  const { page, errors } = await openPage(context, '?capture&map=real&mode=custom&hour=18&q=high&traffic=76');
  await page.waitForFunction(() => window.__game, null, { timeout: 120000 });
  const stats = await page.evaluate(() => {
    const { world, traffic, setSceneryFocus } = window.__game;
    const x = -1417, z = -2212;
    setSceneryFocus({ x, z, y: world.terrainAt(x, z) });
    const counts = [], types = new Set();
    let peak = 0;
    for (let i = 1; i <= 600; i++) {
      window.__step(1 / 60, [], false);
      if (i % 60) continue;
      const local = traffic.vehicles.filter(v => v.active && traffic.paths[v.lane].localSpeed);
      peak = Math.max(peak, local.length);
      const near = local.filter(v => Math.hypot(v.x - x, v.z - z) < 120 && v.speed > 1);
      for (const v of near) types.add(v.type);
      counts.push(near.length);
    }
    return { peak, types: [...types], counts, mean: counts.reduce((a,b) => a+b, 0) / counts.length };
  });
  console.log(stats);
  if (errors.length || stats.peak > 72 || !stats.types.includes('auto') || !stats.types.includes('bike')) {
    throw Error('Local traffic check failed ' + errors.join('\n'));
  }
} finally {
  await browser.close();
}
