// Reproduce the roof crossing both eastbound lanes at the Digha stalls.
import {launch,openPage} from './headless.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {browser,context}=await launch({width:960,height:540});
try {
  const query='?capture&intro=0&mode=custom&hour=20.6&weather=clear&q=balanced&traffic=0&s=2460';
  const {page,errors}=await openPage(context,query);
  await page.waitForFunction(()=>window.__step,null,{timeout:150000});
  const report=await page.evaluate(async()=>{
    const g=window.__game, w=g.world, c=w.cws[0], car=g.car;
    const start=c.s.findIndex(s=>s>=2460), end=c.s.findIndex(s=>s>=2560);
    const deadline=performance.now()+30000;
    while(!w.streetTiles.readyAt(c.x[start],c.z[start])) {
      if(performance.now()>deadline)throw Error('District unavailable');
      window.__step(1/60,[],false);
      await new Promise(requestAnimationFrame);
    }
    const blocked=[];
    for(let i=start;i<=end;i++)for(const offset of [-1.85,1.85,4.5]) {
      const p=c.at(i,offset);
      if(w.buildingAt(p.x,p.z)||w.overview.contains(p.x,p.z,1))blocked.push([i,offset]);
    }
    const runs=[];
    let shot;
    for(const offset of [1.85,-1.85]) {
      const p=c.at(start,offset);
      Object.assign(car,p,{yaw:Math.atan2(c.tx[start],c.tz[start]),y:.03,speed:0,vx:0,vz:0,spin:0});
      Object.assign(g.camS,{init:false,yaw:car.yaw,uYaw:0});
      let impact=0;
      for(let i=0;i<420;i++){
        window.__step(1/60,['KeyW'],i===166);
        if(i===166&&!shot)shot=g.renderer.domElement.toDataURL('image/jpeg',.94);
        impact=Math.max(impact,car.impact||0);
      }
      runs.push({offset,distance:Math.hypot(car.x-p.x,car.z-p.z),impact});
    }
    return {blocked,runs,shot};
  });
  const {shot,...stats}=report;
  if(process.env.SHOT)writeFileSync(process.env.SHOT,Buffer.from(shot.split(',')[1],'base64'));
  console.log(stats);
  assert.deepEqual(errors,[]);
  assert.equal(stats.blocked.length,0);
  for(const run of stats.runs)assert.ok(run.distance>70 && run.impact<1);
}finally{await browser.close();}
