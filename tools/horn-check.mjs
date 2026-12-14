import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 800, height: 450 });
try {
  const { page, errors } = await openPage(context, '?debug&autostart&map=compact&start=drive&traffic=0&q=low&car=Fortuner&mode=custom&time=day&mobile=1');
  await page.waitForFunction(() => window.__game && !document.getElementById('loading'), null, {timeout:90000});
  const waitHorn = n => page.waitForFunction(n => window.__game.sound.stats.events.horn === n, n, {timeout:5000});
  await page.keyboard.press('h');
  await waitHorn(1);
  await page.waitForTimeout(900);
  // Measure both Fortuner tones at the final listener gain, after the engine
  // and ambience have been mixed in. An event count alone cannot catch silence.
  await page.evaluate(() => {
    const s = window.__game.sound;
    const a = s.ctx.createAnalyser();
    a.fftSize = 4096;
    a.smoothingTimeConstant = 0;
    s.listener.gain.connect(a);
    const data = new Float32Array(a.frequencyBinCount);
    window.trace = [];
    window.meter = setInterval(() => {
      a.getFloatFrequencyData(data);
      window.trace.push([395,500].map(hz => data[Math.round(hz*a.fftSize/s.ctx.sampleRate)]));
    }, 12);
  });
  const peaks = () => page.evaluate(() => {
    const samples = window.trace.splice(0);
    return [0,1].map(i => Math.max(...samples.map(row => row[i])));
  });
  await page.waitForTimeout(450);
  const before = await peaks();
  await page.keyboard.press('h');
  await waitHorn(2);
  await page.waitForTimeout(550);
  const after = await peaks();
  console.log({before, after});
  assert(after.every((db,i) => db > -45 && db > before[i]+6));
  await page.evaluate(async () => { clearInterval(window.meter); await window.__game.sound.ctx.suspend(); });
  await page.locator('#touch [data-tap="KeyH"]').click();
  await waitHorn(3);
  await page.keyboard.press('n');
  await page.waitForTimeout(600);
  await page.keyboard.press('h');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__game.sound.stats.events.horn), 3);
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
