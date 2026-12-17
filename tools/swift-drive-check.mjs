// Normal entry and audio playback with one failed cold-start request.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 960, height: 540 });
try {
  const { page, errors } = await openPage(context,
    '?debug&q=balanced&live=0&loc=marine-drive&car=Swift&start=drive', { secure: true });
  let failed = false;
  await page.route('**/assets/audio/swift-petrol.wav', route => {
    if (failed) return route.fallback();
    failed = true;
    return route.abort('connectionreset');
  });
  page.setDefaultTimeout(100000);
  await page.locator('#cineBegin').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#playCity').click();
  await page.waitForFunction(() => window.__game && !document.getElementById('loading'));
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.__game.car.speed > 8, null, { timeout: 20000 });
  await page.keyboard.up('w');
  await page.waitForFunction(() => {
    const { sound } = window.__game;
    return sound.stats.rpm > 0 && sound.samples.has('swift-petrol') &&
      sound.voices[0]?.sample === sound.samples.get('swift-petrol');
  }, null, { timeout: 25000 });
  const result = await page.evaluate(() => {
    const { car, sound } = window.__game;
    return { variant: car.variant, state: sound.ctx.state, backend: sound.stats.backend,
      rpm: sound.stats.rpm, doppler: sound.voices[0].controls.doppler };
  });
  console.log(result);
  assert.ok(failed);
  assert.equal(result.variant, 'Swift');
  assert.equal(result.state, 'running');
  assert.equal(result.doppler, 1);
  assert.deepEqual(errors.filter(e => !e.includes('ERR_CONNECTION_RESET')), []);
} finally {
  await browser.close();
}
