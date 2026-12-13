// Measure the actual opening loop on its rendered clock. Pass --capture=DIR
// to record one representative frame per shot in a separate, untimed pass.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { launch, openPage } from './headless.mjs';

const args = process.argv.slice(2);
const presets = args.filter(arg => !arg.startsWith('--'));
const output = args.find(arg => arg.startsWith('--capture='))?.slice('--capture='.length);
const { browser, context } = await launch();
let failures = 0;
try {
  for (const preset of presets.length ? presets : ['balanced', 'ultra']) {
    const { page, errors, net } = await openPage(context, '?debug&intro=full&q=' + preset + '&live=0');
    try {
      await page.locator('#cineGate button').click({ timeout: 120000 });
      if (output) {
        await fs.mkdir(output, { recursive: true });
        const samples = { river: 3.8, sunrise: 5, atal: 2.6, bailey: 5, golghar: 1.6, court: 1.6, maidan: 1.6,
          platform: 1.55, rain: 4.7, splash: 1.7, night: 6.25, title: 4.5 };
        for (const [shot, delay] of Object.entries(samples)) {
          await page.waitForFunction(([id, seconds]) => window.__intro?.shot === id && window.__intro?.local >= seconds, [shot, delay]);
          if (shot === 'atal') {
            const alignment = await page.evaluate(async () => {
              const car = window.__game.scene.getObjectByName('Opening Atal Path car');
              const before = car.position.clone();
              const facing = car.getWorldDirection(before.clone()).setY(0).normalize();
              for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame);
              return car.position.clone().sub(before).setY(0).normalize().dot(facing);
            });
            assert(alignment > .999, 'The displayed car body points away from its direction of travel');
          }
          await page.screenshot({ path: path.join(output, preset + '-' + shot + '.jpg'), type: 'jpeg', quality: 87 });
        }
      }
      await page.waitForFunction(() => window.__intro?.ended, null, { timeout: 120000 });
      const data = await page.evaluate(() => window.__intro);
      const shots = {};
      for (const frame of data.frames) (shots[frame.shot] ||= []).push(frame);
      const stats = Object.entries(shots).map(([shot, frames]) => {
        const sorted = frames.map(frame => frame.ms).sort((a, b) => a - b);
        const work = frames.map(frame => frame.work).sort((a, b) => a - b);
        const pct = p => sorted[Math.ceil(sorted.length * p) - 1];
        const total = sorted.reduce((sum, ms) => sum + ms, 0);
        return { shot, frames: sorted.length, fps: 1000 * sorted.length / total, p95: pct(.95),
          p99: pct(.99), max: sorted.at(-1), missed60: sorted.filter(ms => ms > 18.5).length,
          cpuP99: work[Math.ceil(work.length * .99) - 1],
          unpublishedGround: frames.filter(frame => frame.unpublishedGround).length };
      });
      const legacyFetches = net.files.filter(([file]) => /assets\/intro\/(patna-opening\.mp4|riverfront\.jpg)/.test(file));
      await page.locator('#playCity').click();
      await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 95000 });
      const game = await page.evaluate(() => ({ mode: window.__game?.mode, seen: localStorage.getItem('patna.cinematic.v1') }));
      console.log(JSON.stringify({ preset, reason: data.reason, stats, stalls: data.stalls,
        tileFailures: data.tileFailures, errors, legacyFetches, game }));
      assert.equal(data.reason, 'complete');
      assert.equal(stats.length, 12);
      assert.equal(errors.length + legacyFetches.length + data.tileFailures + stats.reduce((sum, shot) => sum + shot.unpublishedGround, 0), 0);
      assert.equal(game.mode, 'car');
      assert.equal(game.seen, '1');
      if (!output) {
        assert.deepEqual(data.stalls, [], 'Playback paused to wait for scenery');
        assert(stats.every(shot => shot.p95 <= 18.5), 'A shot missed the 60 FPS pacing target at p95');
      }
    } catch (error) {
      console.error(preset, error.message, errors);
      failures++;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
process.exitCode = failures ? 1 : 0;
