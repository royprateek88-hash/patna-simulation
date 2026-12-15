// Test the live district, not just the source polygon.
import assert from 'node:assert/strict';
import { launch,openPage } from './headless.mjs';

const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&intro=0&loc=patna-junction&q=low&hour=10&traffic=20');
  await page.waitForFunction(()=>window.__step,null,{timeout:120000});
  const result=await page.evaluate(async()=>{
    const {boundary}=await import('/src/realmap/maidan-survey.js');
    const {circleOBB}=await import('/src/core/collision.js');
    const game=window.__game, w=game.world;
    const area=boundary.reduce((sum,[x,z],i)=>{
      const [u,v]=boundary[(i+1)%boundary.length];
      return sum+x*v-z*u;
    },0)/2;
    const {gates,paths,perimeter}=w.maidanInfo;
    game.setSceneryFocus({x:-300,y:-10,z:510});
    game.camera.position.set(-675,245,512); game.camera.lookAt(-300,0,512);
    const until=performance.now()+30000;
    while (!gates.every(([x,z])=>w.streetTiles.readyAt(x,z)) && performance.now()<until) {
      game.draw(); await new Promise(requestAnimationFrame);
    }
    for (const [x,z] of gates) {
      if (!w.streetTiles.readyAt(x,z)) throw Error('Missing ground tile '+[x,z]);
      if (w.near(z).some(o=>circleOBB(x,z,.45,o,undefined,-10)) || w.bounds(x,z,.45,true,x,-10))
        throw Error('Gate obstructed '+[x,z]);
    }
    for (const [x,z] of [[-213.6,530.9],[-270.1,516.2],[-180.4,372.8],[-369.2,488.6]]) {
      if (!w.maidanTrail(x,z) || Math.abs(w.walkAt(x,z,-10)+9.83)>.01 || Math.abs(w.heightAt(x,z,-10)+9.83)>.01)
        throw Error('Missing track surface '+[x,z]);
    }
    game.draw();
    return {area,perimeter,paths,gates:gates.length,trees:w.stats.gandhiMaidanTrees,
      zone:w.zoneAt(520,-298),grounds:w.osm.grounds.length,cells:w.stats.groundCells};
  });
  console.log(result);
  assert.ok(Math.abs(result.area-248421)<1);
  assert.ok(Math.abs(result.perimeter-1874.83)<.1);
  assert.equal(result.zone,'Gandhi Maidan');
  assert.equal(result.paths,14);
  assert.equal(result.gates,13);
  assert.ok(result.grounds>=250 && result.cells>0 && result.trees>180);
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
