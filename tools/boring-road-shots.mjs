// Street-level views along Boring Road for before/after art comparisons.
//   node tools/boring-road-shots.mjs <outDir> [hour=11] [--chrome=<path>]
//   VIEWS='[{"id":"x","x":0,"z":0,"look":[10,0]}]' overrides the default views
// Serves the checkout from disk (tools/headless.mjs routing). Each view stands the walker on the road,
// faces along the street, waits for the street tiles and saves <outDir>/<view>.png.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, openPage } from './headless.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const [out = 'boring-road-shots', hour = '11'] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const chrome = process.argv.find(a => a.startsWith('--chrome='))?.slice(9)
  ?? (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined);
fs.mkdirSync(out, { recursive: true });

// Game metres on the road (src/realmap/boring-road-plots.js has the landmark plots), each facing a landmark.
const VIEWS = process.env.VIEWS ? JSON.parse(process.env.VIEWS) : [
  { id: 'road-west', x: -528, z: -2461, look: [-573, -2410] },
  { id: 'chauraha', x: -432, z: -2572, look: [-388, -2628] },
  { id: 'harilals', x: -404, z: -2611, look: [-434, -2604] },
  { id: 'gv-mall', x: -772, z: -2178, look: [-824, -2204] },
  { id: 'an-college-gate', x: -50, z: -3020, look: [-66, -3033] },
  { id: 'pwc-gate', x: -1094, z: -1815, look: [-1080, -1802] },
];

const browser = await chromium.launch({ executablePath: chrome, headless: true,
  args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
try {
  const { page, errors } = await openPage(context, `?debug&q=low&intro=0&mode=custom&hour=${hour}&loc=boring-road`);
  await page.locator('#playCity').waitFor({ state: 'visible', timeout: 240000 });
  await page.locator('#playCity').click();
  await page.waitForFunction(() => window.__game && !document.getElementById('loading'), null, { timeout: 240000 });
  for (const v of VIEWS) {
    await page.evaluate(({ x, z, look }) => {
      const g = window.__game, w = g.walker;
      if (g.mode !== 'foot') return;
      w.x = x; w.z = z; w.y = g.world.heightAt(x, z);
      w.yaw = Math.atan2(look[0] - x, look[1] - z);
      g.camS.init = false; g.camS.yaw = w.yaw;
    }, v);
    await page.waitForFunction(({ x, z }) => window.__game.world.streetTiles?.readyAt?.(x, z) ?? true, v, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(4000);
    await page.screenshot({ path: path.join(out, v.id + '.png') });
    console.log('saved', v.id);
  }
  const stats = await page.evaluate(() => window.__game.renderer.info.render);
  console.log('render', JSON.stringify({ calls: stats.calls, triangles: stats.triangles }));
  if (errors.length) console.log('errors\n' + errors.slice(0, 20).join('\n'));
} finally {
  await browser.close();
}
void ROOT;
