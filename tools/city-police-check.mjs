// Exercise live street checks, the chase state machine and the HUD in Chromium.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&intro=0&loc=marine-drive&mode=custom&q=low&hour=14&traffic=24');
  await page.waitForFunction(()=>window.__step,null,{timeout:120000});
  const result=await page.evaluate(async()=>{
    const {world:w,police:p,car,life,traffic,camera}=__game;
    const check=(ok,msg)=>{if(!ok) throw Error(msg);};
    const city=w.cityPosts;
    check(city.length>=15 && city.some(q=>q.z<-3000) && city.some(q=>q.z>7000),'city coverage');
    const site=city.find(q=>/Gandhi Maidan/.test(q.name));
    check(site?.lanes===2,'Maidan approaches');
    const {x,y,z,tx,tz,nx,nz}=site, yaw=Math.atan2(tx,tz);
    const point=(s,u=1.7,speed=0)=>({x:x+s*tx+u*nx,y,z:z+s*tz+u*nz,yaw,speed,vx:tx*speed,vz:tz*speed,spin:0});
    const tick=n=>{for(let i=0;i<n;i++) __step(1/60,[],false);};
    for(const q of city) {
      check(q.lanes>0 && w.streetCls(q.x,q.z,0)>=0,'missing road '+q.name);
      check(!life.items.some(it=>Math.hypot(it.x-q.x,it.z-q.z)<q.half),'blocked road '+q.name);
    }
    check(__game.mode==="car","start mode "+__game.mode);
    Object.assign(car,point(-29));
    const deadline=performance.now()+30000;
    while ((!w.streetTiles.readyAt(x,z) || !site.agent) && performance.now()<deadline) {
      tick(4);__step(1/60,[],true);await new Promise(requestAnimationFrame);
    }
    check(site.agent?.role==='police','missing officer '+site.agent?.role);
    check(p.approach===site && p.level===0,'missing warning '+p.level+' '+__game.mode);
    Object.assign(car,point(-4,1.7,7)); tick(55);
    check(!p.level && !life.lastSmash,'legal crossing');
    Object.assign(car,point(-42));tick(2);
    p.checkDriving({...point(0,1.7,17),y:y+6},w.checkpoints,30);
    check(!p.level && !p.approach,'wrong elevation');
    Object.assign(car,point(-5,1.7,16));tick(25);
    check(p.level===1 && p.reason==='Checkpoint speeding','speeding '+p.reason+' '+p.level);
    for (const cause of ['vehicle','red','collision','checkpoint','patrol']) p.report(cause);
    tick(1);
    check(p.level===5 && document.querySelectorAll('#wantedStars .lit').length===5,'star cap');
    Object.assign(car,point(1));tick(70);
    check(p.status==='Police stop' && p.hold>0 && p.arrest.source && !p.detained,'no stop '+p.status+' '+site.agent?.mode);
    Object.assign(car,point(-25));tick(1);
    check(!p.hold && !p.arrest.source && !p.detained,'approach not interrupted');
    Object.assign(car,point(1));
    for(let i=0;i<360 && !p.detained;i++) tick(1);
    check(p.detained && !p.level && p.status==='Busted','arrest '+p.status);
    check(document.querySelector('#wanted').dataset.state==='Busted','HUD state');
    check(!document.querySelector('#prompt').textContent,'interaction while detained');
    tick(360);
    check(!p.detained && !p.active.length && !p.status && __game.mode==='foot','release');
    // A stationary walker on the same pavement can be detained on foot.
    const officer=site.agent;
    const walker={x:officer.x+tx,y:officer.y,z:officer.z+tz,speed:0};
    p.report('vehicle',2);
    for(let i=0;i<245;i++) p.update(1/60,walker,false,[],camera);
    check(p.detained,'foot detention');
    p.clear();
    check(!p.detained && !p.active.length,'reset after arrest');
    const bar=life.items.find(it=>it.kind==='bar' && Math.hypot(it.x-x,it.z-z)<7);
    check(bar && !life.smash({...car,x:bar.x,y:bar.y+5,z:bar.z,vx:9}),'grade separation');
    check(life.smash({...car,x:bar.x,y:bar.y,z:bar.z,vx:9})>=1,'barricade impact');
    p.report('vehicle',2);
    const path=traffic.paths.find(l=>l.len>900 && l.open && l.general);
    check(path,'city patrol route');
    const target={...path.sample(path.len*.6,{}),speed:6};
    for(let i=0;i<180;i++) p.update(1/60,target,true,[],camera);
    check(p.active.some(u=>u.distance>0),'no dispatched moving patrol');
    const units=p.active.length;
    // A patrol must not detain somebody across a wall or from another deck.
    check(!p.canReach({...walker,y:walker.y+6},walker),'arrest across decks');
    const [gx,gz]=w.maidanInfo.gates[6];
    const {gates}=await import('/src/realmap/maidan-gates.js');
    const {u,v}=gates[6],a=gx+5*u,b=gz+5*v;
    check(!p.canReach({x:a+2*v,z:b-2*u,y},{x:a-2*v,z:b+2*u,y}),'arrest through a gate pier');
    for(let i=0;i<2100;i++) p.update(1/60,{x:99999,y:0,z:99999,speed:0},false,[],camera);
    check(!p.level && !p.active.length,'wanted decay');
    return {city:city.length,all:w.checkpoints.length,units,road:site.name};
  });
  console.log(result);
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
