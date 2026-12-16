// Exercise the interactive path with a stalled optional cast. Gameplay
// must become available before the roster resolves, then adopt it once.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const {browser,context}=await launch({width:960,height:540});
try {
  await context.addInitScript(()=>{
    const request=window.fetch;
    const gate=new Promise(resolve=>{window.releaseCast=resolve;});
    window.fetch=async (...args)=>{
      if (String(args[0]).endsWith('/pedestrians/roster.json')) {
        window.rosterHeld=true;
        await gate;
      }
      return request(...args);
    };
  });
  const {page,errors,net}=await openPage(context,'?debug&autostart&intro=0&q=balanced&traffic=40');
  await page.waitForFunction(()=>window.__boot?.ready,null,{timeout:120000});
  const result=await page.evaluate(async()=>{
    const {A}=await import('/src/core/assets.js');
    const {traffic}=window.__game;
    const before=A.pedestrians.length;
    window.releaseCast();
    // Cross negative and positive grid boundaries, with another lane
    // overhead, a distant lane and a parallel pair. Pair order matters.
    function path(x,z,y=0,parallel) {
      return {x:[x,x+.1],z:[z,z+.1],yaw:[0,0],y:[y,y],n:2,open:true,spacing:.14,parallel};
    }
    const probe={
      paths:[path(-4.2,-.2),path(-3.9,.2,0,'a'),path(-4.1,.1,3),path(1000,0),path(-4.3,-.3,0,'a')],
      stats:{zones:0},
    };
    traffic.buildZones.call(probe);
    return {before,held:window.rosterHeld, paths:traffic.paths.length,zones:traffic.stats.zones,
      pairs:probe.zones.flatMap((list,i)=>list.filter(z=>z.i===i).map(z=>[i,z.j])),
      shared:probe.zones[0][0]===probe.zones[1][0]};
  });
  assert.equal(result.held,true);
  assert.equal(result.before,0);
  assert.equal(result.shared,true);
  assert.deepEqual(result.pairs,[[0,1],[0,4]]);
  await page.waitForFunction(()=>window.__boot.cast,null,{timeout:30000});
  const loaded=await page.evaluate(async()=>{
    const {A}=await import('/src/core/assets.js');
    return {officers:A.templates.filter(t=>t.checkpoint).length,boot:window.__boot};
  });
  assert.equal(loaded.officers,1);
  assert.equal(net.files.filter(([f])=>f.endsWith('/osm/road.json')).length,1);
  assert.deepEqual(errors,[]);
  console.log('PASS',result,loaded);
} finally {await browser.close();}
