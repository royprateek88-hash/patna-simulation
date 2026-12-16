import assert from 'node:assert/strict';
import {launch,openPage} from './headless.mjs';
const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&intro=0&loc=marine-drive&q=balanced&hour=15&mode=custom&traffic=48');
  await page.waitForFunction(()=>window.__step,null,{timeout:180000});
  const result=await page.evaluate(async()=>{
    const {traffic:t,living:sim}=__game;
    const {resolveVehicles}=await import('/src/vehicles/vehicle-contact.js');
    const {vehicleBox}=await import('/src/core/collision.js');
    const check=(v,msg)=>{if(!v) throw Error(msg);};
    const v=(z,speed,type,id)=>({z,x:0,y:0,yaw:0,dims:{W:2,L:4,H:2},speed,type,id,lane:0,s:100,active:true});
    const a=v(0,13,'sedan',99990),b=v(4.08,0,'truck',99991);
    const realNear=t.near, realIndex=t.reindex;
    t.near=()=>[b]; t.reindex=()=>{};
    try {
      const prev=vehicleBox({...a,z:-.2});
      check(!t.roomAt(a,[],.12,true,prev),'protective margin missed');
      check(!sim.events.active.length && !a.wreck && sim.contacts.nearMiss===1,'margin generated collision');
      b.z=3.98;b.y=6;
      check(!resolveVehicles(a,b,sim),'bridge contact');
      b.y=0;
      check(!t.roomAt(a,[],.12,true,prev) && t.contactStep,'body contact missed');
      const e=sim.events.active[0], hit=e?.hit;
      check(hit?.impulse>0 && hit.ma<hit.mb && hit.closing===13 && Math.abs(hit.point.z-1.99)<.01,'bad patch');
      check(a.wreck.vz<13 && b.wreck.vz>0,'no transferred velocity');
      check(Math.abs(hit.ma*(a.wreck.vz-13)+hit.mb*b.wreck.vz)<.001,'momentum');
      check(a.panelHits.length===1 && b.panelHits.length===1 && a.crush.front && b.crush.rear,'local panel damage');
      check(a.wear.power<1 && b.wear.power===1,'front mechanical damage');
      check(a.damageLevel>b.damageLevel && e.medical,'mass-sensitive damage');
      const c=v(0,1,'sedan',99992),d=v(3.99,0,'truck',99993);
      resolveVehicles(c,d,sim);
      check(!c.damageLevel && !c.wreck && sim.contacts.damaging===1,'scrape triggered wreck');
      const {advanceRigid,releaseCrash}=await import('/src/vehicles/rigid-body.js');
      const ground={heightAt:()=>0};
      const front=v(0,18,'sedan',99994),other=v(3.97,0,'suv',99995);
      front.x=.6;
      const testWorld={focus:{x:0,z:0},dispatch:{police:{world:ground}},contact(){}};
      resolveVehicles(front,other,testWorld);
      check(front.rigid && other.rigid && front.rigid.momentum.length()>0,'no angular response');
      for(let i=0;i<180;i++) {
        advanceRigid(front,ground,1/60,front.wreck.controls);
        front.x+=front.vx/60;front.z+=front.vz/60;
      }
      check(Number.isFinite(front.y+front.roll+front.x+front.z) && front.y>-.25 && front.rigid.grounded,'bad suspension');
      const angular=front.yaw;
      releaseCrash(front);
      check(!front.rigid && front.vx===undefined,'pooled rigid leak');
      return {hit,contacts:sim.contacts,angular};
    } finally {t.near=realNear;t.reindex=realIndex;}
  });
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify(result));
} finally {await browser.close();}
