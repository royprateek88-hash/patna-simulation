// Mirror the maintenance-only Vercel document root without starting the game.
import assert from 'node:assert/strict';
import { launch, ROOT } from './headless.mjs';

const { browser, context } = await launch();
try {
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('requestfailed', request => {
    if (request.resourceType() !== 'media') errors.push(request.url());
  });
  await page.route('http://game.local/**', route => {
    const file = new URL(route.request().url()).pathname;
    return route.fulfill({ path: ROOT + '/maintenance' + (file === '/' ? '/index.html' : file) });
  });
  const url = 'http://game.local/';
  for (const [width,height] of [[1440,900],[390,844],[320,568],[844,390],[768,1024],[1024,768],[568,320]]) {
    await page.setViewportSize({width,height});
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth &&
      document.body.scrollHeight <= innerHeight + 1), 'Overflow at ' + width + 'x' + height);
    if (width !== 1440 && width !== 390) continue;
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0);
    await page.click('#motion');
    assert.ok(await page.locator('video').evaluate(v => v.paused));
    const views = page.locator('.views [aria-pressed]');
    for (const i of [1,2,3,0]) {
      await views.nth(i).click();
      const active = page.locator('.views [aria-pressed=true] img');
      assert.equal(await active.getAttribute('alt'), await page.locator('.place strong').textContent());
      assert.equal(await active.evaluate(img => img.src), await page.locator('#still').evaluate(img => img.src));
      assert.equal(await page.locator('#motion').isVisible(), i === 0);
    }
    await page.click('#motion');
    await page.waitForFunction(() => !document.querySelector('video').paused);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(url);
  assert.equal(await page.locator('video').getAttribute('src'), null);
  await page.click('.retry');
  await page.waitForLoadState();
  assert.equal(await page.locator('h1').textContent(), 'BACK SOON.');
  assert.deepEqual(errors, []);
  console.log('PASS maintenance layouts, video, four views, reduced motion and retry');
} finally {
  await browser.close();
}
