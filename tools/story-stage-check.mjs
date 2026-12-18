// Controlled checkpoint integration. Skip dialogue and place the actor at each playable objective.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 960, height: 540 });
try {
  const { page, errors } = await openPage(context, '?capture&live=0&mode=custom&q=low&loc=marine-drive&hour=14');
  page.on('console', m => { if (m.type() === 'error') console.error(m.text(), m.location().url); });
  page.on('pageerror', e => console.error(e.stack));
  await page.waitForFunction(() => window.__game?.career && !document.querySelector('#loading'), null, { timeout: 120000 });
  await page.keyboard.press('j');
  assert.equal(await page.locator('#career [data-do="arrival"]').innerText(), 'Start');
  await page.locator('[data-do="arrival"]').click();
  await page.waitForFunction(() => __game.story?.current?.id === 'train');
  const seen = new Set();
  for (let i = 0; i < 1600; ++i) {
    const status = await page.evaluate(i => {
      const g = __game, s = g.story, scene = s.current?.id;
      if (!s.active) return null;
      const state = [scene, s.mode, g.mode].join('/');
      if (s.mode === 'playable') {
        if (scene === 'walkToAuto') {
          const props = s.actors.get('raghu').props;
          for (const key of ['suitcase', 'duffel']) {
            if (props.get(key)?.parent !== g.walker.group) throw Error('Missing playable luggage ' + key);
          }
        }
        if (!g.fullmap.waypoint?.mission) throw Error('No story pin before first map open');
        if (g.mode === 'car' && !g.fullmap.route?.authored) throw Error('Missing Digha route');
        if (scene === 'bulletRide' && g.mode === 'car') {
          const { autoDrop } = s.places.mamaHouse;
          const start = s.places.bulletGuide[0];
          if (Math.hypot(g.car.x - start.x, g.car.z - start.z) > 1) throw Error('Bullet starts off the guide');
          // Leave room for the chase camera behind the bike, clear of the pier at the auto stop.
          const clearance = (g.car.x - autoDrop.x) * Math.sin(g.car.yaw) +
            (g.car.z - autoDrop.z) * Math.cos(g.car.yaw);
          if (clearance < 8) throw Error('Digha pier obstructs the Bullet start');
        }
        const p = scene === 'walkToAuto' ? s.places.autoStand :
          g.mode === 'car' ? s.places.chaiStall.park : s.places.chaiStall.counter;
        Object.assign(g.mode === 'car' ? g.car : g.walker, { x: p.x, y: p.y, z: p.z, speed: 0, vx: 0, vz: 0 });
        __press('KeyF');
      } else if (s.mode === 'cutscene') {
        if (s.current?.skippable === false) s.ui.advance();
        else s.skipScene();
      }
      for (let j = 0; j < 16; j++) __step(1 / 30, [], j === 15 && i % 10 === 0);
      return state;
    }, i);
    if (!status) break;
    if (!seen.has(status)) console.log(status);
    seen.add(status);
  }
  for (const id of ['walkToAuto/playable/foot', 'bulletRide/playable/car', 'bulletRide/playable/foot'])
    assert.ok(seen.has(id), id);
  assert.deepEqual(await page.evaluate(() => [__game.story.active, __game.career.state.chapter, __game.career.state.run]), [false, 1, null]);
  await page.keyboard.press('j');
  assert.equal(await page.locator('#career [data-do="arrival"]').innerText(), 'Replay');
  assert.equal(await page.locator('#career [data-do="tab1"], #career [data-do^="replay-"]').count(), 0);
  assert.doesNotMatch(await page.locator('#career').innerText(), /Jobs|Boring Road Rush|10 chapters/i);
  await page.locator('#career [data-do="tab2"]').click();
  await page.locator('#career [data-do="repair"]').waitFor();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
