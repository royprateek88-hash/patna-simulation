// Browser integration with deterministic physics ticks. Move between checkpoints
// directly to cover the whole campaign without a real-time cross-city drive.
import { launch, openPage } from './headless.mjs';
import { driveEscort } from './fixtures/drive-escort.mjs';
import assert from 'node:assert/strict';
const mobile = process.argv.includes('--mobile');
const { browser, context } = await launch(mobile ? { mobile, width: 844, height: 390 } : {});
try {
  const { page, errors } = await openPage(
    context,
    '?capture&intro=0&q=low&loc=marine-drive&mode=custom&hour=14&weather=clear',
    // Exercise the archived campaign in this fixture only. Stage uses story-stage-check.
    { transform: (file, source) => file === 'src/ui/career.js'
      ? source.replace('const arrivalOnly = true;', 'const arrivalOnly = false;') : source },
  );
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => console.error(e.stack));
  const ready = () =>
    page.waitForFunction(() => window.__game?.career && !document.querySelector('#loading'), null, {
      timeout: 120000,
    });
  await ready();
  const hit = (selector) => page.locator(selector)[mobile ? 'tap' : 'click']();
  const act = (a) => hit('#career [data-do="' + a + '"]');
  const board = () => (mobile ? hit('#storyBadge') : page.keyboard.press('j'));
  const state = () => page.evaluate(() => __game.career.state);
  async function atStop() {
    const result = await page.evaluate(() => {
      const g = __game,
        c = g.career,
        r = c.state.run,
        p = c.target,
        i = r.i;
      const put = (v, q) => Object.assign(v, { x: q.x, y: q.y, z: q.z, vx: 0, vz: 0, spin: 0, speed: 0, vf: 0 });
      put(g.car, p);
      for (const v of g.traffic.vehicles) if (Math.hypot(v.x - p.x, v.z - p.z) < 18) g.traffic.hide(v);
      for (let j = 0; j < 24 && c.state.run?.i === i; j++) __step(1 / 30, [], false);
      return {
        stop: p.name,
        i,
        next: c.state.run?.i,
        ride: g.car.variant,
        dy: g.car.y - p.y,
        hp: c.state.health,
        level: g.police?.level,
      };
    });
    assert.notEqual(result.i, result.next, JSON.stringify(result));
  }
  async function raceStart() {
    const result = await page.evaluate(() => {
      const g = __game,
        c = g.career,
        p = c.target,
        v = g.car;
      Object.assign(v, g.world.spawn(new URLSearchParams({ s: 778 })), { vx: 0, vz: 0, speed: 0, spin: 0 });
      for (const u of g.traffic.vehicles) if (Math.hypot(u.x - p.x, u.z - p.z) < 55) g.traffic.hide(u);
      const distance = () => Math.hypot(p.x - v.x, p.z - v.z);
      const from = distance();
      let max = 0;
      for (let i = 0; i < 330 && c.state.run?.i === 0; i++) {
        const angle = Math.atan2(p.x - v.x, p.z - v.z) - v.yaw;
        // Use the service brake at speed, then hold the stationary bike at the marker.
        const input = distance() < 6 + v.speed ** 2 / 11 ? [v.speed > 1 ? 'KeyS' : 'Space'] : ['KeyW'];
        if (distance() > 9 && Math.abs(Math.sin(angle)) > 0.04) input.push(Math.sin(angle) > 0 ? 'KeyA' : 'KeyD');
        __step(1 / 30, input, i % 50 === 0);
        max = Math.max(max, v.speed);
      }
      return { from, max, remaining: distance(), stage: c.state.run?.i };
    });
    console.log('Race approach', result);
    assert.ok(result.from > 15 && result.max > 2 && result.stage === 1, JSON.stringify(result));
  }
  // Older saves can still finish the original two-stop opening.
  await page.evaluate(async () => {
    const { fresh, saveKey } = await import('/src/gameplay/career.js');
    const run = { id: 'welcome', i: 0, left: 0, elapsed: 0, hits: 0, alerted: false };
    localStorage.setItem(saveKey, JSON.stringify({ ...fresh(), run }));
  });
  await page.reload();
  await ready();
  await board();
  if (process.env.CAREER_SCREEN) await page.screenshot({ path: process.env.CAREER_SCREEN });
  await act('join');
  assert.equal(await page.evaluate(() => __game.car.variant), 'Motorbike_03');
  await page.evaluate(async () => {
    await __game.fullmap.ready();
    __step(1 / 30, [], true);
  });
  assert.equal(await page.evaluate(() => __game.fullmap.waypoint?.x === __game.career.target.x), true);
  await page.evaluate(() => {
    for (let i = 0; i < 10; i++) __step(1 / 30, ['KeyW'], false);
  });
  assert.equal((await state()).run.i, 0);
  await atStop();
  assert.equal(await page.evaluate(() => __game.car.variant), 'Fortuner');
  {
    await page.reload();
    await ready();
    await board();
    await act('join');
    assert.equal((await state()).run.i, 1);
    assert.ok(await page.evaluate(() => Math.hypot(__game.car.x + 1803, __game.car.z + 228) < 10));
    assert.equal(await page.evaluate(() => __game.car.variant), 'Fortuner');
  }
  await atStop();
  assert.equal((await state()).cash, 7500);
  assert.equal(await page.evaluate(() => __game.fullmap.waypoint), null);
  await board();
  await act('tab2');
  await act('ride-Auto');
  await act('tune');
  assert.equal((await state()).cash, 2800);
  await act('ride-Fortuner');
  assert.equal((await state()).cash, 2800);
  await act('tab0');
  await act('story');
  await atStop();
  await page.evaluate(() => {
    __game.career.state.run.left = 0.01;
    __step(1 / 30, [], false);
  });
  assert.equal((await state()).chapter, 1);
  assert.equal((await state()).run, null);
  console.log('PASS onboarding, two stops, garage, timeout');
  {
    for (let i = 1; i < 10; i++) {
      await board();
      await act('story');
      if (i === 2) {
        assert.equal(await page.evaluate(() => __env.core.custom.hour), 0);
        await raceStart();
        await page.evaluate(() => {
          __press('KeyT');
          __step(1 / 30, [], false);
        });
        assert.equal(await page.evaluate(() => __env.core.custom.hour), 0);
      }
      if (i === 5) assert.equal(await page.evaluate(() => __env.core.custom.rain), 1);
      let steps = 0;
      if (i === 3) {
        // The VIP is solid. Drive both vehicles through the actual course
        // instead of stacking them inside one another at the next gate.
        await page.evaluate(() => {
          const { car, career, traffic } = __game;
          const {x, y, z} = career.target;
          Object.assign(car, {x, y, z, yaw: Math.PI, vx: 0, vz: 0, speed: 0, spin: 0, vf: 0});
          for (const v of traffic.near(x,z,18)) traffic.hide(v);
        });
        const escort = await driveEscort(page);
        assert.deepEqual(escort.stages, [0, 1, 2, 3], JSON.stringify(escort));
        assert.ok(escort.gap > 7 && escort.gap < 30, JSON.stringify(escort));
        steps = escort.stages.length;
      } else while ((await state()).run && steps++ < 12) await atStop();
      assert.equal((await state()).chapter, i + 1, 'chapter ' + (i + 1));
      assert.equal(await page.evaluate(() => __env.core.custom.hour), 14);
      console.log('PASS chapter', i + 1, steps);
    }
    await board();
    await act('tab3');
    await act('flat');
    await act('tab1');
    for (const job of ['cab', 'food', 'patrol', 'rescue']) {
      const cash = (await state()).cash;
      await act(job);
      await atStop();
      if (job === 'patrol' || job === 'rescue') assert.ok(await page.evaluate(() => !!__game.career.priority));
      let n = 0;
      while ((await state()).run && n++ < 5) await atStop();
      assert.equal((await state()).cash, cash + 250 + { cab: 850, food: 550, patrol: 1250, rescue: 1450 }[job]);
      await board();
      console.log('PASS', job);
    }
    await act('cab');
    await atStop();
    await board();
    await act('quit');
    assert.equal((await state()).run, null);
    await act('tab2');
    await page.evaluate(() => {
      __game.career.state.fuel = 0;
      __game.career.state.health = 15;
    });
    await act('tab1');
    await act('tab2');
    const balance = (await state()).cash;
    await act('fuel');
    await act('repair');
    assert.equal((await state()).cash, balance - 800);
    assert.equal((await state()).fuel, 100);
    assert.equal((await state()).health, 100);
    // Interrupt a live service job. The mission must release its priority,
    // marker and loan vehicle without crediting a successful delivery.
    await act('tab1');
    await act('rescue');
    await atStop();
    const startCash = (await state()).cash;
    await page.evaluate(() => {
      __game.police.report('checkpoint', 2);
      __step(1 / 60, [], false);
    });
    assert.equal((await state()).run, null);
    assert.equal((await state()).cash, startCash);
    assert.ok(await page.evaluate(() => !__game.career.priority && !__game.fullmap.waypoint?.mission));
    await page.evaluate(() => __game.police.clear());
    await board();
    await act('tab2');
    await act('leave');
    assert.equal(await page.locator('#storyBadge').innerText(), 'J　Story');
  }
  assert.deepEqual(errors, []);
  console.log('PASS', mobile ? 'touch' : 'desktop');
} finally {
  await browser.close();
}
