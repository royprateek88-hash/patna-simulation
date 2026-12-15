import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({width: 960, height: 640});
try {
  const { page, errors } = await openPage(context, '?capture&intro=0&q=low&loc=patna-junction&mode=custom&hour=10&weather=clear&traffic=75');
  await page.waitForFunction(() => window.__step, null, {timeout: 150000});
  const visits = await page.evaluate(async () => {
    const g = window.__game, w = g.world;
    const visits = [];
    for (const [x,z] of [[-1460,1723], [-81,-4868], [-6126,-2237], [-1460,1723]]) {
      const y = w.terrainAt(x,z);
      g.setSceneryFocus({x,y,z});
      g.camera.position.set(x+22,y+5,z);
      g.camera.lookAt(x,y,z);
      const until = performance.now()+25000;
      while (!w.streetTiles.readyAt(x,z)) {
        if (performance.now()>until) throw Error('Failed to load '+[x,z]);
        g.draw();
        await new Promise(requestAnimationFrame);
      }
      const seen = new Map(), moving = new Set();
      let blocked = 0;
      for (let i=0; i<180; i++) {
        window.__step(1/30, [], false);
        if (i%10 === 0) { g.draw(); await new Promise(requestAnimationFrame); }
        for (const p of g.crowd.people) {
          if (!p.cityWalk || !p.sidewalk.verge || Math.hypot(p.x-x,p.z-z)>80) continue;
          if (!seen.has(p)) seen.set(p,[p.x,p.z]);
          const [u,v] = seen.get(p);
          if (Math.hypot(p.x-u,p.z-v) > 1) moving.add(p);
          if ((p.mode==='walk' || p.mode==='stand') &&
              (w.pedestrianRoadAt(p.x,p.z,p.y) || w.waterDepth(p.x,p.z)>0 || w.containsBuilding(p.x,p.z,.2))) blocked++;
        }
      }
      visits.push({x,z,people:seen.size,moving:moving.size,blocked});
    }
    return visits;
  });
  console.log(visits);
  assert.deepEqual(errors,[]);
  assert.ok(visits.every(v=>v.people>0 && v.moving>0 && v.blocked===0));
} finally { await browser.close(); }
