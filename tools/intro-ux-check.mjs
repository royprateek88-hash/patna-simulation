// Verify the normal opening, repeat visit, accessibility and spawn flow.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 960, height: 540 });
try {
  const variants = [
    { expected: 'light', reduce: 'no-preference', city: 'marine-drive', key: 'Escape' },
    { expected: 'short', reduce: 'no-preference', city: 'patna-junction', key: 'Enter' },
    { expected: 'calm', reduce: 'reduce', city: 'marine-drive', key: 'Space' },
  ];
  for (const [i, { expected, reduce, city, key }] of variants.entries()) {
    const { page, errors, net } = await openPage(context, '?debug&intro=1&q=low&live=0&loc=' + city);
    await page.emulateMedia({ reducedMotion: reduce });
    let navigations = 0;
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
    await page.locator('#cineBegin').waitFor({ timeout: 120000 });
    assert.equal(await page.evaluate(() => window.__intro.variant), expected);
    await page.keyboard.press(key);
    if (i !== 0) {
      await page.waitForFunction(() => window.__intro?.local > 1);
      await page.keyboard.press('Escape');
    }
    assert.equal(await page.locator('#places button').count(), 0);
    await page.locator('#playCity').click();
    await page.waitForFunction(() => window.__game && !document.getElementById('loading'), null, { timeout: 95000 });
    const state = await page.evaluate(() => ({
      mode: window.__game.mode, reason: window.__intro.reason,
      time: window.__env.core.mode, titleVisible: !document.getElementById('cinematic').hidden,
    }));
    const legacy = net.files.some(([file]) => file.endsWith('patna-opening.mp4') || file.endsWith('assets/intro/riverfront.jpg'));
    assert.equal(navigations, 0);
    assert.equal(state.mode, city === 'patna-junction' ? 'foot' : 'car');
    assert.equal(state.reason, 'skip');
    assert.equal(state.titleVisible || legacy, false);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ expected, city, ...state, navigations, legacy }));
    await page.close();
  }
} finally {
  await browser.close();
}
