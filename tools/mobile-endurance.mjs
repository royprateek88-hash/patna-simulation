// Chromium touch emulation. The timed section and accelerated soak are separate.
import { launch, openPage } from './headless.mjs';
import assert from 'node:assert/strict';
const { browser, context } = await launch({ width: 800, height: 360, scale: 2, mobile: true });
try {
  const { page, errors } = await openPage(
    context,
    '?capture&intro=0&loc=marine-drive&q=low&traffic=44&mode=custom&hour=15&weather=monsoon',
  );
  await page.waitForFunction(() => window.__game?.world?.streetTiles, null, { timeout: 150000 });
  const client = await context.newCDPSession(page);
  for (const rate of [1, 4]) {
    await client.send('Emulation.setCPUThrottlingRate', { rate });
    const sample = await page.evaluate(async () => {
      const g = __game,
        frames = [];
      for (let i = 0; i < 130; i++) {
        const start = performance.now();
        __step(1 / 60, ['KeyW'], true);
        await new Promise(requestAnimationFrame);
        if (i >= 10) frames.push(performance.now() - start);
      }
      return {
        fps: Math.round((1000 * frames.length) / frames.reduce((a, b) => a + b)),
        p95: Math.round(frames.sort((a, b) => a - b)[113]),
        speed: g.car.speed,
      };
    });
    console.log({ rate, ...sample });
  }
  await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const stats = [];
  for (let lap = 0; lap < 10; lap++) {
    const counters = await page.evaluate(async () => {
      const g = __game,
        w = g.world;
      for (const p of [
        w.spawn(new URLSearchParams('s=20500')),
        w.spawn(new URLSearchParams('at=hathwa-market')),
        w.spawn(new URLSearchParams('s=640')),
      ]) {
        Object.assign(g.car, p, { vx: 0, vz: 0, speed: 0, spin: 0, vf: 0 });
        Object.assign(g.camS, { init: false, yaw: p.yaw });
        for (let t = 0; t < 3600; t++) {
          const draw = t % 120 === 0;
          __step(1 / 60, t % 600 < 240 ? ['KeyW'] : ['Space'], draw);
          if (draw) await new Promise(requestAnimationFrame);
        }
        if (!Number.isFinite(g.car.x + g.car.y + g.car.z) || g.renderer.getContext().isContextLost())
          throw Error('invalid game state');
      }
      return {
        ...g.renderer.info.memory,
        programs: g.renderer.info.programs.length,
        evictions: w.streetTiles.evictions,
        tilesMB: Math.round(w.streetTiles.bytes / 1e6),
      };
    });
    await client.send('HeapProfiler.collectGarbage');
    const { usedSize, backingStorageSize } = await client.send('Runtime.getHeapUsage');
    const row = {
      minutes: (lap + 1) * 3,
      heapMB: Math.round(usedSize / 1e6),
      buffersMB: Math.round(backingStorageSize / 1e6),
      ...counters,
    };
    console.log(JSON.stringify(row));
    stats.push(row);
  }
  assert.deepEqual(errors, []);
  for (const field of ['heapMB', 'buffersMB', 'geometries', 'textures', 'programs']) {
    assert.ok(stats.at(-1)[field] <= stats[3][field] * 1.15, 'Growth after warmup in ' + field);
  }
} finally {
  await browser.close();
}
