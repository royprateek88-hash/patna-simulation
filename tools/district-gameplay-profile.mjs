// Sample the normal game loop at both spawn points with traffic and monsoon rain.
// Use city-roundtrip.mjs to check physics and road continuity over the full journey.
import { launch, openPage } from './headless.mjs';

// Opt in on calibrated hardware. Report even a single missed 60 Hz
// interval, allowing 1 ms for callback timing and clock quantisation.
const strict60 = process.argv.includes('--strict60');
const settled = process.argv.includes('--settled');
const chase = process.argv.includes('--chase');
const weather = process.argv.includes('--clear') ? 'clear' : 'monsoon';
// Reproduce a high-DPI laptop night drive using the actual Auto selection:
// node tools/district-gameplay-profile.mjs auto --retina --night --clear --loc=marine-drive --frames=600
const hour = process.argv.includes('--night') ? '20.6' : '15';
const laptop = process.argv.includes('--laptop');
const cruise = process.argv.includes('--cruise');
const only = process.argv.find(v=>v.startsWith('--loc='))?.slice(6);
if (only && !['marine-drive','patna-junction'].includes(only)) throw Error('Unknown location');
// Chromium slows the page CPU only. This does not emulate a mobile or integrated GPU.
const cpu = Number(process.argv.find(v=>v.startsWith('--cpu='))?.slice(6) ?? 1);
if (!Number.isFinite(cpu) || cpu < 1 || cpu > 8) throw Error('Expected --cpu=1..8');
const frameCount = Number(process.argv.find(v=>v.startsWith('--frames='))?.slice(9) ?? 360);
if (!Number.isInteger(frameCount) || frameCount < 120 || frameCount > 7200) throw Error('Expected --frames=120..7200');
const at = process.argv.includes('--market') ? 'hathwa-market' :
  process.argv.find(arg => arg.startsWith('--at='))?.slice(5);
const allPresets = ['low', 'balanced', 'high', 'ultra'];
const requested = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
if (requested.some(preset => preset !== 'auto' && !allPresets.includes(preset))) throw Error('Unknown quality preset');
const presets = requested.length ? requested : allPresets;
const viewport = process.argv.includes('--retina') ? { width:1512, height:875, scale:2 } : process.argv.includes('--1080p') ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
const { browser, context } = await launch(viewport);
// Exercise the browser's low-memory / four-core device hint independently
// of CPU throttling. This does not limit hardware or GPU throughput.
if (laptop) await context.addInitScript(() => {
  Object.defineProperty(navigator,'deviceMemory',{get:()=>4});
  Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
});
let failures = 0;
await context.addInitScript(() => {
  let seed = 12345;
  Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
});

try {
  for (const q of presets) for (const loc of only ? [only] : at ? ['marine-drive'] : ['marine-drive', 'patna-junction']) {
    const start = performance.now();
    const query = new URLSearchParams({ debug: '', autostart: '', loc, q, mode: 'custom', hour, weather });
    if (q === 'auto') query.delete('q');
    if (at) query.set('at', at);
    if (process.argv.includes('--without-ai')) query.set('living','0');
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
      // For ordinary city driving, release the accelerator at 32 km/h.
      // Only normal key events control the car. No pose or speed writes.
      if (cruise) await page.exposeFunction('cruiseInput', async (previous, next) => {
        if (previous) await page.keyboard.up(previous);
        if (next) await page.keyboard.down(next);
      });
      await page.keyboard.down('w');
      const result = await page.evaluate(async ({frames,cruise}) => {
        const g = window.__game, actor = g.mode === 'car' ? g.car : g.walker;
        const startX = actor.x, startZ = actor.z;
        const times = [], draws = [];
        let lastX = startX, lastZ = startZ, travelled = 0, leg = 0;
        let control = 'w', alertReason = '', stoppedFrames = 0;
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
            const moved = Math.hypot(actor.x-lastX,actor.z-lastZ);
            lastX = actor.x; lastZ = actor.z; travelled += moved;
            if (moved < .001) stoppedFrames++;
            // Walk the station forecourt in both directions, turning back
            // before the curb. Count path length separately from displacement.
            if (cruise && g.mode === 'foot' && (leg += moved) >= 4) {
              const next = control === 'w' ? 's' : 'w';
              void window.cruiseInput(control,next);
              control = next;
              leg = 0;
            }
            if (cruise && g.mode === 'car' && times.length % 6 === 1) {
              let stop = false;
              for (const light of g.traffic.signals?.approaches || []) {
                if (light.phase === 2 || Math.abs(light.y-actor.y) > 1.5 ||
                    Math.cos(light.yaw-actor.yaw) < .8) continue;
                const dx = light.x - actor.x, dz = light.z - actor.z;
                const ahead = dx*light.sn + dz*light.cs - actor.dims.L/2;
                if (ahead >= 0 && ahead < 6 + actor.speed**2 / 9 &&
                    Math.abs(dx*light.cs - dz*light.sn) < 2.4) { stop = true; break; }
              }
              const next = stop ? 'Space' : actor.speed*3.6 < (control === 'w' ? 32 : 26) ? 'w' : '';
              if (next !== control) {
                void window.cruiseInput(control,next);
                control = next;
              }
            }
            if (times.length % 15 === 1) {
              alertReason ||= g.police.reason;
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
        let rolling = 0, worst = 0, late = 0, lateRun = 0, longestLateRun = 0, over33 = 0, worstFrame = 0;
        for (let i=0; i<times.length; i++) {
          if (times[i] > 1000/60 + 1) {
            late++;
            longestLateRun = Math.max(longestLateRun, ++lateRun);
          } else lateRun = 0;
          if (times[i] >= 1000/30) over33++;
          if (times[i] > times[worstFrame]) worstFrame = i;
          rolling += times[i] - (times[i-60] || 0);
          if (i>=59) worst = Math.max(worst,rolling);
        }
        times.sort((a, b) => a - b);
        return {
          mode:g.mode, limited:g.pacing.limited, travelled, stoppedFrames, frames, seconds: mean(times)*frames/1000, slowest60: 60000/worst,
          latePct: 100 * late / frames, longestLateRun, over33, worstMs:times.at(-1), worstFrame:worstFrame+1,
          met60: late === 0 && mean(times) <= 1000/60,
          fps: 1000 / mean(times), low1: 1000 / mean(times.slice(-Math.ceil(times.length * .01))),
          p95: times[Math.ceil(times.length * .95) - 1], p99: times[Math.ceil(times.length * .99) - 1],
          ai:g.living && {ms:g.living.totalMs/g.living.steps, peak:g.living.peak, decisions:g.living.decisions,
            units:g.living.dispatch.pool.filter(u=>u.active).length, events:g.living.events.totals},
          deckTraffic:g.traffic.vehicles.filter(v=>v.active && /^Ashok Rajpath (Science College|BN College)/.test(g.traffic.paths[v.lane]?.name)).length,
          drawCalls: mean(draws), budget: g.pacing.budget, maxPatrols, alertReason, scale: g.pacing.renderScale, missing, nearTraffic, nearPeople,
          distance: Math.hypot(actor.x - startX, actor.z - startZ),
          streamedMiB: g.world.streetTiles ? g.world.streetTiles.bytes / 1048576 : null,
          rain: g.ENV.rain, workerError: g.world.streetTiles?.lastError,
          gpu: gpu ? gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL) : null,
        };
      }, { frames:frameCount, cruise });
      await page.keyboard.up('w');
      if (cruise) { await page.keyboard.up('Space'); await page.keyboard.up('s'); }
      if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate:1});
      const heap = await cdp.send('Runtime.getHeapUsage');
      let retainedHeapMiB;
      if (settled) {
        await cdp.send('HeapProfiler.collectGarbage');
        retainedHeapMiB = (await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576;
      }
      console.log(JSON.stringify({ q, loc, hour, weather, laptop, cpu, chase, cruise, viewport, at:query.get('at'), loadMs, loadMB, heapMiB: heap.usedSize / 1048576, retainedHeapMiB, ...result, errors }));
      if (q === 'high' && !settled) {
        await page.screenshot({ path: new URL('./results/' + loc + '-high.jpg', import.meta.url).pathname, type: 'jpeg', quality: 82 });
      }
      if (errors.length || result.missing || result.workerError || (strict60 && !result.met60) ||
          (laptop && ['low','balanced'].includes(q) && !result.limited) ||
          (cruise && result.travelled < 1)) failures++;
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
