// Sample the normal game loop at both spawn points with traffic and monsoon rain.
// Use city-roundtrip.mjs to check physics and road continuity over the full journey.
import { launch, openPage } from './headless.mjs';

const settled = process.argv.includes('--settled');
const chase = process.argv.includes('--chase');
// Chromium slows the page CPU only. This does not emulate a mobile or integrated GPU.
const cpu = Number(process.argv.find(v=>v.startsWith('--cpu='))?.slice(6) ?? 1);
if (!Number.isFinite(cpu) || cpu < 1 || cpu > 8) throw Error('Expected --cpu=1..8');
const frameCount = Number(process.argv.find(v=>v.startsWith('--frames='))?.slice(9) ?? 360);
if (!Number.isInteger(frameCount) || frameCount < 120 || frameCount > 7200) throw Error('Expected --frames=120..7200');
const at = process.argv.includes('--market') ? 'hathwa-market' :
  process.argv.find(arg => arg.startsWith('--at='))?.slice(5);
const allPresets = ['low', 'balanced', 'high', 'ultra'];
const requested = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
if (requested.some(preset => !allPresets.includes(preset))) throw Error('Unknown quality preset');
const presets = requested.length ? requested : allPresets;
const viewport = process.argv.includes('--1080p') ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
const { browser, context } = await launch(viewport);
let failures = 0;
await context.addInitScript(() => {
  let seed = 12345;
  Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
});

try {
  for (const q of presets) for (const loc of at ? ['marine-drive'] : ['marine-drive', 'patna-junction']) {
    const start = performance.now();
    const query = new URLSearchParams({ debug: '', autostart: '', loc, q, mode: 'custom', hour: '15', weather: 'monsoon' });
    if (at) query.set('at', at);
    const { page, net, errors } = await openPage(context, '?' + query);
    try {
      await page.waitForFunction(() => window.__game && !document.getElementById('loading'), null, { timeout: 120000 });
      const loadMs = performance.now() - start, loadMB = net.bytes / 1e6;
      const cdp = await context.newCDPSession(page);
      if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate:cpu });
      if (settled) {
        await page.evaluate(async () => {
          for (let i = 0; i < 90; i++) await new Promise(requestAnimationFrame);
        });
      }
      if (chase) await page.evaluate(()=>window.__game.police.report('vehicle',5));
      await page.keyboard.down('w');
      const result = await page.evaluate(async (frames) => {
        const g = window.__game, actor = g.mode === 'car' ? g.car : g.walker;
        const startX = actor.x, startZ = actor.z;
        const times = [], draws = [];
        const renderer = g.renderer, originalRender = renderer.render;
        const autoReset = renderer.info.autoReset;
        let rendered = false;
        renderer.info.autoReset = false;
        renderer.render = function (scene, camera) {
          if (scene === g.scene && camera === g.camera) rendered = true;
          return originalRender.call(this, scene, camera);
        };
        let previous = performance.now(), missing = 0, maxPatrols = 0, nearTraffic = 0, nearPeople = 0;
        const deadline = previous + Math.max(60000, frames * 100);
        try {
          renderer.info.reset();
          while (times.length < frames && performance.now() < deadline) {
            await new Promise(requestAnimationFrame);
            if (g.world.streetTiles && !g.world.streetTiles.coreReady(g.camera.position, actor)) missing++;
            // Streaming uploads also issue draws when the old image is held.
            if (!rendered) continue;
            const now = performance.now();
            times.push(now - previous);
            draws.push(renderer.info.render.calls);
            previous = now;
            rendered = false;
            renderer.info.reset();
            if (times.length % 15 === 1) {
              maxPatrols = Math.max(maxPatrols,g.police.active.length);
              nearTraffic = Math.max(nearTraffic, g.traffic.near(actor.x, actor.z, 120).length);
              nearPeople = Math.max(nearPeople, g.crowd.people.filter(p => Math.hypot(p.x - actor.x, p.z - actor.z) < 120).length);
            }
          }
        } finally {
          renderer.render = originalRender;
          renderer.info.autoReset = autoReset;
        }
        if (times.length < frames) throw Error('Rendered only ' + times.length + '/' + frames + ' gameplay frames before timeout');
        const gl = renderer.getContext(), gpu = gl.getExtension('WEBGL_debug_renderer_info');
        const mean = values => values.reduce((total, value) => total + value, 0) / values.length;
        // Count actual draws, including the time spent waiting on held frames.
        // The slowest 60-frame window separates sustained dips from single spikes.
        let rolling = 0, worst = 0;
        for (let i=0; i<times.length; i++) {
          rolling += times[i] - (times[i-60] || 0);
          if (i>=59) worst = Math.max(worst,rolling);
        }
        times.sort((a, b) => a - b);
        return {
          frames, seconds: mean(times)*frames/1000, slowest60: 60000/worst,
          latePct: 100 * times.filter(ms=>ms>1000/60+1).length / frames,
          fps: 1000 / mean(times), low1: 1000 / mean(times.slice(-Math.ceil(times.length * .01))),
          p95: times[Math.ceil(times.length * .95) - 1], p99: times[Math.ceil(times.length * .99) - 1],
          deckTraffic:g.traffic.vehicles.filter(v=>v.active && /^Ashok Rajpath (Science College|BN College)/.test(g.traffic.paths[v.lane]?.name)).length,
          drawCalls: mean(draws), budget: g.pacing.budget, maxPatrols, scale: g.pacing.renderScale, missing, nearTraffic, nearPeople,
          distance: Math.hypot(actor.x - startX, actor.z - startZ),
          streamedMiB: g.world.streetTiles ? g.world.streetTiles.bytes / 1048576 : null,
          rain: g.ENV.rain, workerError: g.world.streetTiles?.lastError,
          gpu: gpu ? gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL) : null,
        };
      }, frameCount);
      await page.keyboard.up('w');
      if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate:1});
      const heap = await cdp.send('Runtime.getHeapUsage');
      let retainedHeapMiB;
      if (settled) {
        await cdp.send('HeapProfiler.collectGarbage');
        retainedHeapMiB = (await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576;
      }
      console.log(JSON.stringify({ q, loc, cpu, chase, viewport, at:query.get('at'), loadMs, loadMB, heapMiB: heap.usedSize / 1048576, retainedHeapMiB, ...result, errors }));
      if (q === 'high' && !settled) {
        await page.screenshot({ path: new URL('./results/' + loc + '-high.jpg', import.meta.url).pathname, type: 'jpeg', quality: 82 });
      }
      if (errors.length || result.missing || result.workerError) failures++;
    } catch (error) {
      const loading = await page.locator('#loading').textContent({ timeout: 1000 }).catch(() => null);
      console.log(JSON.stringify({ q, loc, error: error.message, loading, errors }));
      failures++;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
process.exitCode = failures ? 1 : 0;
