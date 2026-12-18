// Exercise the shipped map, collision solver and input handler in Chromium.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 960, height: 540 });
try {
  const { page, errors } = await openPage(context,
    '?capture&start=drive&car=SplendorPlus&traffic=0&mode=custom&hour=13&q=balanced', {
      transform: (file, source) => file.endsWith('marine-drive/world.js')
        ? source.replace('const islands = roundaboutIslands(links);',
          'const islands = roundaboutIslands(links); window.testLinks = links;')
        : source,
    });
  await page.waitForFunction(() => window.__step, null, { timeout: 120000 });
  const stats = await page.evaluate(async () => {
    // An open merge must still have a shoulder and a vertical closure.
    // This independent geometry fixture catches holes that height queries miss.
    const { buildParapets } = await import('/src/realmap/road.js');
    const { buildLinks } = await import('/src/realmap/links.js');
    const { Tiles } = await import('/src/realmap/batch.js');
    const c = { n: 2, x: [0,0], z: [0,4], nx: [1,1], nz: [0,0],
      b: [0], gap: [18], elevation: () => 0 };
    const open = new Map([[c, { inner: [1], outer: [1] }]]);
    const slab = buildParapets([c], open, () => false).get(0,0,'conc');
    const fill = new Tiles(500);
    const ramp = { id: 1, hw: 3, p: [[10,10],[10,14]], s: [0,4], y: [0,0],
      nodeIds: [1,2], endConnected: [true,true], lanes: 1 };
    buildLinks([ramp], fill, () => -3, { check: () => true, surfaceAt: () => true }, []);
    for (const batch of [slab, fill.get(10,10,'conc')]) {
      if (batch.count < 16 || !batch.pos.every(Number.isFinite)) throw Error('Unsealed merge');
      const heights = batch.pos.filter((_,i) => i % 3 === 1);
      if (Math.min(...heights) > -.39 || Math.max(...heights) > .03) throw Error('Invalid merge lip');
    }
    const { car, scene, parked, world } = __game;
    const other = new car.constructor(scene, 'suv', 'Fortuner');
    Object.assign(other, {
      x: car.x + 13 * Math.sin(car.yaw), z: car.z + 13 * Math.cos(car.yaw),
      y: car.y, yaw: car.yaw, parked: true,
    });
    parked.push(other);
    let hit = 0, blocked = 0;
    for (let i = 0; i < 210; i++) {
      __step(1/60, ['KeyW'], false);
      hit = Math.max(hit, car.impact); blocked = Math.max(blocked, car.blockedTime);
    }
    let recovery = 0;
    while (car.speed < 4 && recovery < 300) {
      __step(1/60, ['KeyW', 'KeyD'], false);
      recovery++;
    }
    const results = [];
    for (const link of window.testLinks) {
      if (![1206596811,9100000001,9100000002,9100000003,9100000004].includes(link.id)) continue;
      let error = 0, grade = 0, n = 0;
      for (let i = 1; i < link.p.length; i++) {
        const [x,z] = link.p[i-1], dx = link.p[i][0]-x, dz = link.p[i][1]-z;
        const len = Math.hypot(dx,dz), dy = link.y[i]-link.y[i-1];
        grade = Math.max(grade, Math.abs(dy)/len);
        for (let d = 0; d < len; d += .5) {
          const y = link.y[i-1] + dy*d/len;
          const h = world.heightAt(x+dx*d/len,z+dz*d/len,y);
          error = Math.max(error, Math.abs(h-y));
          n++;
        }
      }
      results.push({ id: link.id, n, error, grade });
    }
    __step(1/60, [], true);
    return { variant: car.variant, hit, blocked, recovery, speed: car.speed, results };
  });
  console.log(stats);
  assert.deepEqual(errors, []);
  assert.equal(stats.variant,'SplendorPlus');
  assert.ok(stats.hit > 8 && stats.blocked > .5 && stats.speed > 4);
  assert.equal(stats.results.length,5);
  for (const route of stats.results) assert.ok(route.error < .1 && route.grade < .12);
} finally {
  await browser.close();
}
