import assert from 'node:assert/strict';
import {launch,openPage} from './headless.mjs';
// Controlled scene-access regression. No claims about organic frequency.
const medical=process.argv.includes('--medical');
const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&intro=0&loc=marine-drive&mode=custom&hour=11&weather=clear&traffic=24&q=balanced');
  await page.waitForFunction(()=>window.__step,null,{timeout:180000});
  const data=await page.evaluate(async medical=>{
    const {traffic,living:l,car,police,crowd}=__game;
    for(let i=0;i<12;i++) __step(1/60,[],i===11);
    const path=traffic.paths[0],s=path.nearest(car.x,car.z,0,path.n);
    const u=l.dispatch.pool.find(unit=>unit.medical===medical);
    let at;
    for(const ahead of [65,90,45,120,150]) {
      const pos=path.sample(s+ahead,{});
      if(!traffic.near(pos.x,pos.z,22).some(v=>Math.hypot(v.x-pos.x,v.z-pos.z)<19)) {at=s+ahead;break;}
    }
    if (!at) throw Error('no free test stretch');
    Object.assign(u,path.sample(at-10,{}),{s:at-10,path,speed:0,active:true,job:null,accel:0,steer:0,stalled:0,followAt:0});
    u.model.group.visible=true;
    const v=traffic.vehicles.find(v=>v.active && !v.parked && v.type==='sedan');
    traffic.unindex(v);
    Object.assign(v,path.sample(at,{}),{lane:0,s:at,speed:0,accel:0,lat:0,latOff:0,latBase:0,plan:null,wreck:null,stuck:0});
    traffic.reindex(v);
    l.driver(v).traits.compliance=1;
    if (medical) {
      l.contact(v,{type:'truck'}, {x:v.x,y:v.y,z:v.z},{x:0,y:0,z:1},13,16000,1250,8200,0);
    } else l.violation(v,'red light');
    l.dispatch.next=0;
    const log=[];
    for(let i=0;i<60*30;i++) {
      __step(1/60,[],i%30===0,i%6===0);
      if (i%120===0) {
        const p=u.person;
        log.push([i/60,u.mind.state,Math.round(Math.hypot(v.x-u.x,v.z-u.z)),v.mind?.state,p?.mode,
          p?Math.hypot(u.goal.x-p.x,u.goal.z-p.z).toFixed(2):null,crowd.people.length,crowd.away.length,crowd.layout.capacity]);
      }
      if ((medical?l.events.totals.rescue:l.events.totals.citation) && !u.person && !u.job) break;
    }
    return {log,crew:l.dispatch.crew.stats,totals:l.events.totals,level:police.level,returned:!u.person && !u.job && u.seat?.visible};
  },medical);
  console.log(JSON.stringify(data));
  assert.deepEqual(errors,[]);
  assert.ok((medical?data.totals.rescue:data.totals.citation) && data.crew.arrivals && data.returned && !data.level);
} finally {await browser.close();}
