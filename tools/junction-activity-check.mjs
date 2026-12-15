// Exercise the shared city's station with the normal traffic and NPC systems.
import assert from 'node:assert/strict';
import { launch,openPage } from './headless.mjs';
const {browser,context} = await launch({width:960,height:540});
try {
  const {page,errors} = await openPage(context,'?capture&intro=0&loc=patna-junction&at=station&mode=custom&hour=12&weather=clear&q=low&traffic=36');
  await page.waitForFunction(()=>window.__step,null,{timeout:120000});
  const stats = await page.evaluate(()=>{
    const {traffic,crowd,world,scene} = __game;
    const lane = traffic.paths.find(p=>p.autoStand);
    const moving = () => traffic.vehicles.filter(v=>v.active && traffic.paths[v.lane]===lane);
    for (let i=0;i<90;i++) __step(1/60,[],i%15===0);
    const initial = moving().map(v=>({v,x:v.x,z:v.z}));
    let blocked=0;
    for (let i=0;i<lane.n;i++) {
      if (world.bounds(lane.x[i],lane.z[i],.95,false,lane.x[i],lane.y[i])) blocked++;
    }
    for (let i=0;i<300;i++) __step(1/60,[],i%60===0);
    const people = crowd.people.filter(p=>p.districtLayout===world.stationCrowd);
    return {
      shoppers: people.filter(p=>p.zone==='stall').length,
      keepers: people.filter(p=>p.zone==='keeper').length,
      shops:!!scene.getObjectByName('Junction shops'),
      autos:moving().filter(v=>v.type==='auto').length, blocked,
      advanced:initial.filter(({v,x,z})=>v.active && traffic.paths[v.lane]===lane && Math.hypot(x-v.x,z-v.z)>2).length,
      seam: Math.hypot(lane.x[0]-lane.x.at(-1),lane.z[0]-lane.z.at(-1)),
    };
  });
  console.log(stats);
  assert.deepEqual(errors,[]);
  assert.ok(stats.shops && stats.keepers>=16 && stats.shoppers>=8);
  assert.ok(stats.autos>=1 && stats.advanced>=3);
  assert.equal(stats.blocked,0);
  assert.ok(stats.seam<.01);
} finally {
  await browser.close();
}
