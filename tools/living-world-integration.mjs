// Controlled inputs on the shipped road, traffic, streaming and service objects.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&ai&intro=0&loc=patna-junction&mode=custom&q=balanced&hour=15&traffic=48');
  await page.waitForFunction(()=>window.__step,null,{timeout:120000});
  const result=await page.evaluate(async()=>{
    const {living:l,traffic,crowd,police,car}=__game;
    const tick=(n)=>{for(let i=0;i<n;i++) __step(1/60,[],i===n-1);};
    const check=(ok,m)=>{if (!ok) throw Error(m);};
    const layout=crowd.layout.cityWalkers;
    const deadline=performance.now()+30000;
    let p;
    do {
      tick(10); await new Promise(requestAnimationFrame);
      p=crowd.people.find(q=>q.citizen?.startsWith('sidewalk:'));
    } while(!p && performance.now()<deadline);
    check(p,'no mapped pedestrian');
    const id=p.citizen, original=l.pedestrian(p);
    original.errand=l.t+100;
    const cell=layout.cells.get(p.chunk);
    layout.stream(crowd,{x:car.x+2500,z:car.z+2500},l.t);
    check(!crowd.people.includes(p) && !layout.cells.has(p.chunk),'chunk retained');
    layout.spawn(crowd,{key:p.chunk,...cell},car);
    const returned=[...crowd.people,...crowd.away].find(q=>q.citizen===id);
    check(returned && returned!==p && l.pedestrian(returned)===original,'lost streamed memory');
    const u=l.dispatch.pool.find(q=>q.active && !q.medical);
    check(u,'missing patrol');
    const lane=traffic.paths.indexOf(u.path);
    const v=traffic.vehicles.find(v=>v.active && !v.parked && !v.jacked && v.lane===lane);
    check(v,'missing driver on patrol road');
    traffic.unindex(v);
    v.s=u.path.wrap(u.s+17); v.speed=24;
    u.path.sample(v.s,v);
    traffic.reindex(v);
    l.driver(v).traits.compliance=1;
    // No report or dispatch call. A patrol must perceive the speeding driver.
    l.dispatch.next=0; tick(2);
    check(l.events.active.some(e=>e.target===v && e.witnessed),'officer failed to see vehicle');
    check(u.job?.target===v && u.mind.state==='pursue','missing pursuit');
    check(police.level===0 && !police.units.includes(u),'NPC altered player police');
    traffic.hide(v); tick(2);
    check(!u.job,'recycled target');
    // Exercise real instanced seats, render and release.
    const auto=traffic.vehicles.find(v=>v.type==='auto' && !v.parked && v.seats.length<3);
    const stand=traffic.paths.findIndex(q=>q?.autoStand);
    check(auto && stand>=0,'auto stand unavailable');
    if (auto.active) traffic.hide(auto);
    Object.assign(auto,{lane:stand,s:15,active:true,speed:0,stopT:0,plan:null});
    traffic.paths[stand].sample(auto.s,auto);
    traffic.reindex(auto);
    const rider={citizen:'fare-check',tpl:2,zone:'sidewalk',mode:'stand',x:auto.x+1.5*Math.cos(auto.yaw),
      z:auto.z-1.5*Math.sin(auto.yaw),y:auto.y};
    crowd.people.push(rider);
    const m=l.pedestrian(rider); m.traits.urgency=1;
    check(l.fares.request(rider,m,l.t),'no pickup');
    const count=auto.seats.length;
    l.fares.update(l.t+.1); l.fares.update(l.t+.6);
    check(!crowd.people.includes(rider) && auto.seats.length===count+1,'missing seat');
    tick(1); traffic.hide(auto);
    check(auto.seats.length===count && !l.fares.riding.has(rider.citizen),'seat leak');
    return {id,pursuits:l.events.totals.pursuit,boarded:l.fares.boarded,steps:l.steps};
  });
  console.log(result);
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
