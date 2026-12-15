import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { launch, openPage, ROOT } from './headless.mjs';

const dir = ROOT + '/assets/osm/city/buildings/';
const manifest = JSON.parse(fs.readFileSync(dir+'index.json'));
// A concave building can have multiple road-safe skyline boxes.
const total = manifest.tiles.reduce((count,tile)=>tile.buildings
  ? count + JSON.parse(gunzipSync(fs.readFileSync(dir+tile.buildings))).length : count, 0);
const {browser,context} = await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&intro=0&loc=patna-junction&q=low&traffic=8');
  page.on('console',m=>{if(m.text().includes('[fullmap]'))console.log(m.text());});
  await page.waitForFunction(()=>window.__step,null,{timeout:150000});
  const count=await page.evaluate(async()=>{
    const {world,fullmap}=window.__game;
    const get=world.osm.mapBuildings;
    let count=0;
    world.osm.mapBuildings=async()=>{
      const data=await get();
      if (!(data instanceof Int16Array)) throw Error('Missing city footprints');
      for(let i=0;i<data.length;) {
        const x=data[i++],z=data[i++],n=data[i++];
        if(!world.streetTiles.byKey.has(x+':'+z)) throw Error('Unknown district');
        for(let j=0;j<n;j++) {
          const size=data[i++];
          if(size<3 || i+2*size>data.length) throw Error('Broken footprint');
          i+=size*2;
        }
        count+=n;
      }
      return data;
    };
    fullmap.openMap();
    const start=performance.now();
    while(!document.querySelector('#fmap .fm-load').classList.contains('hidden')) {
      if(performance.now()-start>30000) throw Error('Map did not open');
      await new Promise(requestAnimationFrame);
    }
    return count;
  });
  assert.equal(count,total);
  assert.equal(await page.locator('#fmap .fm-zone').textContent(),'Patna Junction');
  const warning = page.locator('#fmap .fm-flood');
  assert.ok(await warning.isHidden(), 'Normal water should leave access roads dry');
  await page.mouse.move(480,270);
  await page.mouse.wheel(0,-1200);
  await page.evaluate(()=>{for(let i=0;i<8;i++) __step(1/60,[],true);});
  if (process.argv[2]) await page.screenshot({path:process.argv[2]});
  await page.evaluate(()=>{__game.fullmap.close();__step(1/60,[],true);});
  await page.evaluate(async()=>{
    const {WET,LEVEL_MAX}=await import('/src/env/wet.js');
    WET.level=LEVEL_MAX;
    __game.fullmap.openMap();
  });
  await warning.waitFor({state:'visible',timeout:5000});
  await page.evaluate(async()=>{
    __game.fullmap.close();
    (await import('/src/env/wet.js')).WET.level=0;
    __game.fullmap.openMap();
  });
  await warning.waitFor({state:'hidden',timeout:5000});
  assert.deepEqual(errors,[]);
  console.log({count});
} finally { await browser.close(); }
