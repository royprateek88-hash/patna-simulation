import assert from 'node:assert/strict';
import fs from 'node:fs';
import {launch,openPage,ROOT} from './headless.mjs';

const additions = JSON.parse(fs.readFileSync(ROOT+'/assets/osm/city/osm-additions.json'));
const spans = additions.bridges.filter(b=>b.atGrade?.every(e=>e==='ground') &&
  b.p[0]<-3500 && b.p[1]<5000 && b.p.length>=4).map(b=>b.id);
assert.ok(spans.includes(1391749711));
const {browser,context}=await launch({width:800,height:480});
try {
  const {page,errors}=await openPage(context,'?capture&loc=patna-junction&intro=0&q=low&traffic=12');
  await page.waitForFunction(()=>window.__step,null,{timeout:150000});
  const result=await page.evaluate(async ids=>{
    const game=window.__game,w=game.world;
    const {cover,w:width,h:height}=w.osm.land;
    if (cover?.length!==width*height || !cover.includes(40) || !cover.includes(10))
      throw Error('Missing cropland or tree cover');
    const missing=[], discontinuities=[];
    for (const id of ids) {
      const deck=w.bridges.decks.find(d=>d.ids.includes(id));
      if (!deck) { missing.push(id); continue; }
      for (const i of [0,deck.p.length-1]) {
        const [x,z]=deck.p[i];
        const step=Math.abs(deck.y[i]-w.terrainAt(x,z));
        if (!(step<.2)) discontinuities.push([id,step]);
      }
    }
    const checks=[];
    for (const [id,x,z] of [
      [999334977,-6125.6,-2236.6], [999328259,-6137.5,-2523.8],
      [1573708305,-6084.9,-2675.4], [998666768,4750.7,2756.5],
      [694275953,4257.1,8750.1], [995173578,2249,10745.7]
    ]) {
      const road=w.streets.find(s=>s.sourceWay===id);
      if (!road) throw Error('Missing street '+id);
      const key=Math.floor(x/500)+':'+Math.floor(z/500);
      const tile=w.streetTiles.byKey.get(key);
      const y=w.terrainAt(x,z);
      game.setSceneryFocus({x,y,z});
      game.camera.position.set(x-30,y+20,z);
      game.camera.lookAt(x,y,z);
      const until=performance.now()+20000;
      while (!tile.published) {
        if (performance.now()>until) throw Error('Tile unavailable '+key);
        game.draw();
        await new Promise(requestAnimationFrame);
      }
      const records=tile.records||[];
      const raised=records.filter(b=>b.groundRise>0);
      for (const b of raised) {
        if (!(b.h-b.groundRise>2)) throw Error('Invalid roof height '+key);
      }
      checks.push({key,id,lift:w.streetLiftAt(x,z),water:w.waterDepth(x,z),houses:records.length,raised:raised.length});
    }
    return {spans:ids.length,missing,discontinuities,checks};
  },spans);
  console.log(JSON.stringify(result));
  assert.deepEqual(result.missing,[]);
  assert.deepEqual(result.discontinuities,[]);
  assert.ok(result.checks.every(c=>c.lift>0 && c.water===0 && c.houses>0));
  assert.ok(result.checks.some(c=>c.raised>0));
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
