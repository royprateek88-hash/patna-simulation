// Offline OSM control points plus real keyboard traversal of both approaches.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
import { cityFrame } from '../src/locations/geography.js';

// © OpenStreetMap contributors, ODbL. Ways 129093876 and 388210933, node order as mapped.
const sites = {
  station: [
    [25.6035015,85.1361601], [25.6031779,85.1363021], [25.603212,85.1363975],
    [25.603237,85.1364676], [25.6031101,85.1365233], [25.6036482,85.1380318],
    [25.6035309,85.1380832], [25.6027453,85.1358809], [25.6029259,85.1358017],
    [25.6029711,85.1359283], [25.6032634,85.1358001], [25.6033081,85.1359254], [25.6034029,85.1358838],
  ],
  'mahavir-mandir': [
    [25.6037915,85.136524], [25.6037953,85.1367087], [25.6042717,85.1366966], [25.6042679,85.1365119],
  ],
};
const { browser, context } = await launch({ width: 960, height: 540 });
try {
  for (const [name, nodes] of Object.entries(sites)) {
    const { page, errors } = await openPage(context, '?capture&intro=0&loc=patna-junction&mode=custom&q=low&hour=12&weather=clear&traffic=8&at='+name);
    await page.waitForFunction(() => window.__step, null, { timeout: 120000 });
    const result = await page.evaluate(async name => {
      const { scene, walker, camera, mode } = __game;
      const model = scene.getObjectByName(name);
      const point = (x,z) => camera.position.clone().set(x,0,z);
      const pose = () => model.worldToLocal(point(walker.x,walker.z).setY(walker.y)).toArray();
      const info = await (await fetch('assets/locations/patna-junction/models/landmarks.json')).json();
      const corners = info[name].pts.map(([x,z]) => model.localToWorld(point(x,z)).toArray());
      const start = pose();
      const finish = name === 'station' ? -35 : 13;
      for (let i=0; i<1800 && pose()[2]>finish; i++) __step(1/60,['KeyW','ShiftLeft'],i%120===0);
      __step(1/60,[],true);
      return { mode, start, end:pose(), corners, finish };
    },name);
    const maxError = Math.max(...nodes.map(([lat,lon],i) => {
      const { x,z } = cityFrame.project(lat,lon);
      const [a,,b] = result.corners[i];
      return Math.hypot(a-x,b-z);
    }));
    console.log(name, { maxError, start:result.start, end:result.end });
    assert.ok(maxError < .03, 'Rendered footprint drift relative to OSM nodes');
    assert.equal(result.mode,'foot');
    assert.ok(result.start[2] > (name === 'station' ? 9 : 27));
    assert.ok(result.end[2] <= result.finish+.1, 'Blocked walking route at '+name);
    assert.ok(Math.abs(result.end[0] - (name === 'station' ? -2 : -16)) < 2.5, 'Missed the entrance');
    assert.deepEqual(errors,[]);
    await page.close();
  }
} finally {
  await browser.close();
}
