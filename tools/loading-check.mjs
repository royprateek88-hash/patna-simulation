import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
import fs from 'node:fs';
const out = process.argv[2];
if (out) fs.mkdirSync(out, { recursive: true });
for (const [width, height, mobile] of [
  [1280, 720, false],
  [800, 360, true],
  [390, 844, true],
  [1024, 768, false],
  [640, 320, true],
  [960, 540, false],
]) {
  const { browser, context } = await launch({ width, height, mobile });
  try {
    const calm = width === 1024;
    await context.addInitScript((w) => {
      Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8 });
      Object.defineProperty(navigator, 'deviceMemory', { value: w === 640 ? 2 : 8 });
      Object.defineProperty(navigator, 'connection', { value: { saveData: w === 960, effectiveType: '4g' } });
    }, width);
    const { page, errors, net } = await openPage(context, '?debug&intro=1', { shellOnly: true });
    if (calm) await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(async () => {
      const { createLoadingBar } = await import('./src/ui/loading.js');
      const progress = (window.testProgress = createLoadingBar());
      progress(0.47, 'Building the road');
      progress(0.1, 'Old phase');
    });
    const shot = async (name) => {
      if (out) await page.screenshot({ path: out + '/' + width + '-' + name + '.png' });
    };
    await page.waitForTimeout(1100);
    if (width === 1280) {
      await page.evaluate(() => {
        const now = performance.now.bind(performance);
        performance.now = () => now() + 50000;
      });
      await page.locator('.slow button').waitFor({ timeout: 4000 });
      await page.locator('.slow button').click({ trial: true });
      await page.evaluate(() => {
        delete performance.now;
        window.testProgress(0.471, 'Building the road');
      });
      await page.locator('.slow').waitFor({ state: 'detached', timeout: 3000 });
    }
    await shot('load');
    assert.equal(await page.locator('#loadPercent').innerText(), '47%');
    assert.equal(await page.locator('.bar').getAttribute('aria-valuenow'), '47');
    assert.equal(await page.locator('#loadStage').textContent(), 'Building the road');
    const status = await page.evaluate(() => {
      const film = document.querySelector('video');
      const bounds = (sel) => document.querySelector(sel).getBoundingClientRect();
      const clip = ['.loadBrand', '#loadTip', '.loadLocation', '#loadPercent'].filter((sel) => {
        const r = bounds(sel);
        return r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
      });
      return {
        clip,
        playing: film?.currentTime > 0,
        codec: document.createElement('video').canPlayType('video/mp4'),
      };
    });
    console.log(width, status);
    assert.deepEqual(status.clip, []);
    if (calm || width === 640 || width === 960) assert(!net.files.some(([f]) => f.endsWith('.mp4')));
    else if (status.codec) {
      assert(status.playing);
      assert(net.files.some(([f]) => f.endsWith(mobile ? 'kurji-mobile.mp4' : 'kurji.mp4')));
    }

    await page.evaluate(() => {
      document.querySelector('#loading').dataset.choosing = 'true';
      document.querySelector('#cinematic').hidden = false;
    });
    await page.waitForTimeout(450);
    await shot('gate');
    await page.locator('#gateSkip').click({ trial: true, timeout: 2500 });
    assert(await page.locator('#cineBegin').isVisible());
    assert(!(await page.locator('#loadStage').isVisible()));
    await page.evaluate(() => window.__gpFatal(null, 'load'));
    await shot('error');
    await page.locator('#loading button').click({ trial: true, timeout: 2000 });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
