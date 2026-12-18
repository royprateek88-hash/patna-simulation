import assert from 'node:assert/strict';
import { launch } from './headless.mjs';

const stale = process.argv.includes('--stale');
const { browser, context } = await launch({ width: 1728, height: 1050 });
try {
  const page = await context.newPage();
  const errors = [],
    modules = [];
  page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.on('response', (r) => {
    if (r.url().includes('/src/ui/career.js')) modules.push(r.url());
  });
  if (stale) {
    // Simulate a cached build predating the direct Story entry API.
    await page.route('**/src/ui/career.js*', async (route) => {
      const response = await route.fetch();
      const body = (await response.text())
        .replace('get entry()', 'get legacyEntry()')
        .replace('enterStory()', 'legacyEnterStory()');
      await route.fulfill({ response, body });
    });
  }
  page.on('requestfailed', (req) => console.warn(req.url(), req.failure()));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.warn(msg.text());
  });
  await page.goto(process.env.GAME_URL || 'http://localhost:5347/');
  await page.locator('#playCity, #loading[data-failed]').first().waitFor();
  assert.equal(await page.locator('#loading[data-failed]').count(), 0, await page.locator('body').innerText());
  assert.equal(await page.locator('#playStory').isVisible(), !stale);
  console.log(modules, await page.locator('#modes').innerText());
  assert.ok(modules.some((url) => url.includes('?v=')));
  await page.locator(stale ? '#playCity' : '#playStory').click();
  await page.locator('#loading').waitFor({ state: 'detached' });
  await page.waitForTimeout(2000);
  assert.equal(await page.locator('#hud').isVisible(), true);
  console.log(await page.locator('#storyBadge').innerText(), errors);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
