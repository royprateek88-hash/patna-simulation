// Playwright only. Record a trajectory once, then replay the same post-step
// vehicle and camera transforms in every condition. Never served in gameplay.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {identifyPrograms} from './benchmarks/stall-probe.mjs';
import {launch,openPage} from './headless.mjs';
const file=process.env.TAPE;
assert.ok(file,'Set TAPE to a writable file');
const frames=Number(process.argv[2] || 1200),seed=Number(process.argv[3] || 77);
const off=(process.env.OFF || '').split('+').filter(Boolean);
for(const key of off)assert.ok(['ai','physics','contacts','animation','traffic','stream','ground','shadow','post','audio','nav','background','budget'].includes(key),key);
const tape=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):null;
if(!tape)assert.equal(off.length,0,'Record with all systems first');
else assert.ok(tape.seed===seed && tape.route.length===frames);
const {browser,context}=await launch({width:1280,height:720});
function transform(path,s){
  if(path==='src/main.js')return s
    .replace('window.__advance = advanceSimulation;',`window.__advance = advanceSimulation;
    window.__driveKeys=buttons=>{keys.clear();for(const b of buttons)keys.add(b)};`)
    .replace('if (post) post(scene,camera,weather.wetness,quality.budget);','if (post && !window.__off?.post) post(scene,camera,weather.wetness,quality.budget);')
    .replace('const refreshShadow = renderer.shadowMap.needsUpdate;', 'if(window.__off?.shadow) renderer.shadowMap.needsUpdate=false; const refreshShadow = renderer.shadowMap.needsUpdate;');
  if(path==='src/vehicles/vehicle-contact.js' || path==='src/vehicles/damage.js')
    return s.replace(/export function (resolveVehicles|queueDent|applyImpactDent|syncDents)\([^)]*\) \{/g,'$& if(window.__off?.contacts)return;');
  return s;
}
try {
  await context.addInitScript(n=>{Math.random=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);},seed);
  const {page,errors}=await openPage(context,'?capture&debug&intro=0&loc=marine-drive&mode=custom&simSeed='+seed+'&q=balanced&traffic=48&weather=clear&hour=15',{transform,sourceRoot:process.env.PATNA_BASE});
  await page.waitForFunction(()=>window.__step,null,{timeout:150000});
  if(process.env.CHECK_PROGRAMS)await page.evaluate(identifyPrograms);
  const result=await page.evaluate(async({frames,off,route})=>{
    const g=__game,l=g.living,a=g.car,t=g.traffic,r=g.renderer;
    const {frameBudget:b}=await import('/src/core/frame-budget.js');
    const {NearField}=await import('/src/realmap/ground-detail.js');
    const wait=()=>new Promise(requestAnimationFrame);
    const original=a.update;
    if(!g.sound.on)g.sound.toggle();
    const tick=()=>{
      if(!window.__off?.budget)b.begin();
      try {g.frame(1/60);} finally {if(b.active)b.end();}
    };
    for(let i=0;i<180;i++){tick();await wait();}
    const startX=a.x,startZ=a.z;
    const disabled=window.__off=Object.fromEntries(off.map(k=>[k,true]));
    const noop=()=>{};
    if(disabled.ai) l.schedule=noop;
    if(disabled.traffic) t.update=noop;
    if(disabled.contacts) a.collide=noop;
    if(disabled.animation) g.crowd.pool.update=noop;
    if(disabled.stream){
      g.world.chunks.update=g.world.streetTiles.update=noop;
      g.world.chunks.hold=()=>false;
    }
    if(disabled.ground)NearField.prototype.update=()=>0;
    if(disabled.audio){g.sound.update=noop;await g.sound.ctx?.suspend();}
    if(disabled.nav){l.dispatch.nav.route=()=>null;l.dispatch.nav.warm=noop;}
    if(disabled.background) l.routines.background=l.journeys.update=l.dispatch.regional.update=noop;
    let path,anchor,d=Infinity;
    for(const p of t.paths.filter(p=>p.mainline)){
      const s=p.nearest(a.x,a.z,0,p.n),q=p.sample(s,{}),dist=Math.hypot(q.x-a.x,q.z-a.z);
      if(dist<d && Math.cos(a.yaw-q.yaw)>.7){path=p;anchor=s;d=dist;}
    }
    const keys=['x','y','z','yaw','speed','vx','vz','vf','pitch','roll','slope','yawRate','steer','wrot','accelLong'];
    const record=[],samples=[],slow=[];
    let i=0,buttons=[],count=0;
    a.update=function(dt,input,world,traffic,others,night){
      if(!disabled.physics) original.apply(this,arguments);
      if(route){
        for(let j=0;j<keys.length;j++)if(route[i].pose[j]!=null)this[keys[j]]=route[i].pose[j];
        if(disabled.physics)this.render(dt,night);
      }
      count++;
    };
    let camera;
    window.__camHold=c=>{
      if(route){
        c.position.fromArray(route[i].camera);
        c.quaternion.fromArray(route[i].camera,3);c.updateMatrixWorld();
      }else camera=[...c.position.toArray(),...c.quaternion.toArray()];
    };
    const baseForced=b.forced,baseDeferred=b.deferred;
    let last=performance.now(),prevForced=b.forced,forcedFrames=0,forcedMs=0;
    for(;i<frames;i++){
      if(route)buttons=route[i].buttons;
      else if(i%6===0){
        buttons=a.speed<11?['KeyW']:[];
        anchor=path.nearest(a.x,a.z,anchor,80);
        const q=path.sample(anchor+14,{}),adj=Math.sin(Math.atan2(q.x-a.x,q.z-a.z)-a.yaw)-.3*(a.yawRate||0);
        if(Math.abs(adj)>.035)buttons.push(adj>0?'KeyA':'KeyD');
      }
      window.__driveKeys(buttons);
      const before=performance.now();tick();
      const cpu=performance.now()-before;
      if(!route)record.push({buttons,camera,pose:keys.map(k=>a[k])});
      await wait();
      const now=performance.now(),ms=now-last;last=now;
      const forced=b.forced-prevForced;prevForced=b.forced;
      if(forced){forcedFrames++;forcedMs+=ms;}
      samples.push(ms);
      if(slow.length<30 || ms>slow.at(-1).ms){
        slow.push({i,ms,cpu,forced});slow.sort((a,b)=>b.ms-a.ms);if(slow.length>30)slow.pop();
      }
    }
    samples.sort((x,y)=>x-y);
    const mean=arr=>arr.reduce((s,x)=>s+x,0)/arr.length;
    return {off,frames,count,record,slow,startX,startZ,post:!!g.post,audio:g.sound.ctx?.state,scale:g.pacing.renderScale,
      forced:b.forced-baseForced,deferred:b.deferred-baseDeferred,forcedFrames,forcedMs,
      travel:Math.hypot(a.x-startX,a.z-startZ),fps:1000/mean(samples),low1:1000/mean(samples.slice(-Math.ceil(frames*.01))),
      p95:samples[Math.ceil(frames*.95)-1],p99:samples[Math.ceil(frames*.99)-1],worst:samples.at(-1)};
  },{frames,off,route:tape?.route});
  assert.deepEqual(errors,[]);assert.equal(result.count,frames);
  assert.ok(result.travel>frames*.08 && (tape || result.record.every(r=>r.camera)));
  if(!tape)fs.writeFileSync(file,JSON.stringify({seed,route:result.record}),{flag:'wx'});
  if(process.env.CHECK_PROGRAMS){
    const uses=await page.evaluate(()=>window.programUses.map(p=>[p.path[0],p.type,p.vertices,p.source]));
    console.log(JSON.stringify({frames,travel:result.travel,scale:result.scale,uses}));
  }else{
    delete result.record;
    console.log(JSON.stringify({seed,replay:!!tape,...result}));
  }
} finally {await browser.close();}
