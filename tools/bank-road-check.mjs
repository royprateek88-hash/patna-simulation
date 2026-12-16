import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const {browser, context} = await launch({width:800, height:480});
try {
  const {page, errors} = await openPage(context, '?capture&intro=0&loc=patna-junction&q=low&hour=10&traffic=8');
  await page.waitForFunction(() => window.__step, null, {timeout:150000});
  const stats = await page.evaluate(async () => {
    const {WET, LEVEL_MAX} = await import('/src/env/wet.js');
    const g = window.__game, w = g.world;
    const x = -5501.5, z = 12519.4, y = w.terrainAt(x,z);
    g.setSceneryFocus({x,y,z});
    g.camera.position.set(x-25,y+12,z);
    g.camera.lookAt(x,y,z);
    const deadline = performance.now()+25000;
    while (!['-12:24','-12:25','-11:25'].every(k => w.streetTiles.byKey.get(k)?.published)) {
      if (performance.now()>deadline) throw Error('Access tiles did not publish');
      g.draw();
      await new Promise(requestAnimationFrame);
    }
    const roads = w.streets.filter(r => r.pts.some(([a,b]) => a===x && b===z));
    const gaps=[];
    let checked=0, missing=0, wet=0, grade=0;
    for (const road of roads) {
      for (let i=1; i<road.pts.length; i++) {
        const [a,b]=road.pts[i-1], [c,d]=road.pts[i];
        const length=Math.hypot(c-a,d-b), n=Math.ceil(length);
        if (Math.max(a,c)<-5640 || !n) continue;
        for (const side of [-1.5,0,1.5]) {
          let last;
          for (let j=0; j<=n; j++) {
            const u=a+(c-a)*j/n+(d-b)*side/length, v=b+(d-b)*j/n-(c-a)*side/length;
            const h=w.terrainAt(u,v);
            if (w.waterDepth(u,v)>0) wet++;
            if (!side && w.streetLiftAt(u,v)==null) {missing++; gaps.push([u,v]);}
            if (j) grade=Math.max(grade,Math.abs(h-last)*n/length);
            last=h;
            checked++;
          }
        }
      }
    }
    const openWater=w.waterDepth(-5360,12545);
    WET.level=LEVEL_MAX;
    const monsoon=w.waterDepth(x,z);
    WET.level=0;
    return {first:gaps[0],last:gaps.at(-1),roads:roads.length, checked, missing, wet, grade, openWater, monsoon};
  });
  console.log(stats);
  assert.equal(stats.roads,2);
  assert.ok(stats.checked>900);
  assert.equal(stats.wet,0);
  assert.equal(stats.missing,0);
  assert.ok(stats.grade<.1 && stats.openWater>2 && stats.monsoon>1);
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
