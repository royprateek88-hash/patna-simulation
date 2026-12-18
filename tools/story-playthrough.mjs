// Live browser playthrough. Only keyboard input controls the player.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
import { fullResolution } from './benchmarks/drive-full-resolution.mjs';
import { observeStoryFrames, stats } from './benchmarks/story-frames.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';

const out = process.argv[2] || '/tmp/patna-story';
mkdirSync(out, { recursive: true });
const check = process.argv.includes('--timing') ? 'timing' : process.argv.includes('--visual') ? 'visual' : null;
const { browser, context } = await launch(check ? { width: 1280, height: 720 } : { width: 1100, height: 640 });
const review = process.argv.includes('--review');
// Optional checkpoint fixture for reproducing the drive independently.
const resume = process.argv.includes('--resume-bike');
if (resume) {
  const { fresh, saveKey } = await import('../src/gameplay/career.js');
  const run = { id: 'arrival', i: 0, left: 0, elapsed: 0, hits: 0, alerted: false, scene: 'bulletRide' };
  await context.addInitScript(
    ([key, save]) => localStorage.setItem(key, save),
    [saveKey, JSON.stringify({ ...fresh(), run })]
  );
}
if (check)
  await context.addInitScript(() => {
    let n = 77;
    Math.random = () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
  });
const started = Date.now();
try {
  const { page, errors } = await openPage(
    context,
    '?debug&live=0&q=balanced&loc=marine-drive&mode=custom&hour=14' +
      (check ? '&simSeed=77&traffic=48&weather=clear' : ''),
    check ? { transform: fullResolution } : {}
  );
  page.on('pageerror', (e) => console.log(e.stack));
  page.on('console', (m) => {
    if (/\[story|\[career|THREE\.WebGLProgram/.test(m.text())) console.log(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url());
  });
  await page.locator('#playStory').waitFor({ state: 'visible', timeout: 120000 });
  const chosen = Date.now();
  await page.locator('#playStory').click({ timeout: 120000 });
  await page.waitForFunction(() => window.__game?.story?.current && !document.querySelector('#loading'), null, {
    timeout: 60000,
  });
  console.log('Story ready after selection (ms)', Date.now() - chosen);
  let held = [],
    before,
    next = 0,
    index = 1;
  if (check) await page.evaluate(observeStoryFrames, check);
  const seen = new Set();
  let guided = false;
  while (Date.now() - started < 900000) {
    const frame = await page.evaluate((index) => {
      const g = __game,
        s = g.story,
        a = g.mode === 'car' ? g.car : g.walker;
      const keys = [],
        id = s.current?.id,
        p = s.places;
      const d = (x, z) => Math.hypot(x - a.x, z - a.z);
      if (s.mode === 'playable') {
        if (g.mode === 'foot') {
          const goal = id === 'walkToAuto' ? p.autoStand : p.chaiStall.counter;
          const turn = Math.atan2(goal.x - a.x, goal.z - a.z) - g.camS.yaw - g.camS.uYaw;
          if (id === 'walkToAuto' && d(goal.x, goal.z) < 3.12) keys.push('f');
          else {
            if (Math.abs(Math.cos(turn)) > 0.38) keys.push(Math.cos(turn) > 0 ? 'w' : 's');
            if (Math.abs(Math.sin(turn)) > 0.38) keys.push(Math.sin(turn) > 0 ? 'a' : 'd');
          }
        } else {
          const route = p.bulletRoute;
          while (index < route.length - 1 && d(...route[index]) < Math.max(5, a.speed * 0.72)) index++;
          const [x, z] = route[index];
          const angle = Math.atan2(x - a.x, z - a.z) - a.yaw;
          const turn = Math.atan2(Math.sin(angle), Math.cos(angle)) - 0.15 * a.steer;
          const speed =
            Math.abs(turn) > 0.32 ? 3 : (index >= 10 && index <= 16) || (index >= 38 && index <= 43) ? 4 : 8;
          if (d(...route.at(-1)) < 5.5 && index === route.length - 1) {
            if (a.speed > 0.7) keys.push('s');
          } else if (a.speed < speed) keys.push('w');
          else if (a.speed > speed + 1) keys.push('s');
          if (Math.abs(turn) > 0.05) keys.push(turn > 0 ? 'a' : 'd');
        }
      }
      return {
        state: [id, s.mode, g.mode].join('/'),
        keys,
        index,
        clock: s.clock.toFixed(1),
        pose: [a.x, a.y, a.z, a.yaw, a.speed].map((n) => n.toFixed(2)),
        guide: g.fullmap?.route?.authored ? g.fullmap.route.index : undefined,
        offRoute: g.mode === 'car' && s.mode === 'playable' && !g.fullmap?.route?.authored,
        hp: g.hp,
        chapter: g.career.state.chapter,
      };
    }, index);
    index = frame.index;
    if (frame.offRoute) throw Error('Lost Bullet route at ' + frame.pose.join(' '));
    if (frame.state === 'bulletRide/playable/car' && Number.isFinite(frame.guide) && frame.guide > 25)
      guided = true;
    for (const key of held) if (!frame.keys.includes(key)) await page.keyboard.up(key);
    for (const key of frame.keys) if (!held.includes(key)) await page.keyboard.down(key);
    held = frame.keys;
    const elapsed = (Date.now() - started) / 1000;
    if (frame.state !== before || elapsed >= next) {
      console.log(
        Math.round(elapsed),
        frame.state,
        frame.clock,
        frame.pose.join(' '),
        index,
        held.join(''),
        frame.hp,
        frame.guide
      );
      if (!check)
        await page.screenshot({
          path: out + '/' + (review ? elapsed.toFixed(2) : Math.round(elapsed)) + '-' + frame.state.split('/')[0] + '.jpg',
          timeout: 60000,
        });
      seen.add(frame.state);
      next = elapsed + (frame.state.includes('playable') ? 4 : review ? .75 : 3);
      before = frame.state;
    }
    if (frame.chapter === 1) break;
    if (errors.length) throw Error(errors.join('\n'));
    await page.waitForTimeout(frame.state.includes('playable') ? 55 : 350);
  }
  if (check) {
    const data = await page.evaluate(() => window.storyFrames);
    writeFileSync(out + '/frames.json', JSON.stringify(data));
    if (check === 'timing') {
      const groups = Object.groupBy(data.frames, (f) => f[0]);
      console.table({
        total: stats(data.frames),
        ...Object.fromEntries(
          Object.entries(groups)
            .filter(([, rows]) => rows.length > 1)
            .map(([key, rows]) => [key, stats(rows)])
        ),
      });
    } else console.log('Flash candidates', data.flashes);
  }
  if (!resume) assert.ok(seen.has('walkToAuto/playable/foot'));
  for (const state of ['bulletRide/playable/car', 'bulletRide/playable/foot', 'chaiEnding/cutscene/foot'])
    assert.ok(seen.has(state), state);
  assert.deepEqual(
    await page.evaluate(() => [__game.story.active, __game.career.state.chapter, __game.career.state.run]),
    [false, 1, null]
  );
  assert.ok(guided, 'Map should guide the ride through Digha');
  assert.deepEqual(errors, []);
  console.log(resume ? 'PASS resumed ride' : 'PASS live story');
} finally {
  await browser.close();
}
