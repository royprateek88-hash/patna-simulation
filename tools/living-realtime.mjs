// Ordinary browser loop. Only Playwright keyboard inputs. No capture mode,
// simulation stepping, clock overrides, camera or actor position writes.
import {launch,openPage} from './headless.mjs';
import {hook,install,stacks,identifyPrograms} from './benchmarks/stall-probe.mjs';
const deep=process.env.PROFILE==='deep';
import os from 'node:os';
import {fullResolution} from './benchmarks/drive-full-resolution.mjs';
const locked=process.env.LOCK_FULL==='1';
import assert from 'node:assert/strict';
const [mode='stationary',seconds='120',seed='77',density='48',weather='clear',hour='18']=process.argv.slice(2);
const loc=mode==='walk'?'patna-junction':'marine-drive';
const {browser,context}=await launch({width:1280,height:720});
try {
  await context.addInitScript(n=>{Math.random=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);},Number(seed));
  const query=new URLSearchParams({debug:'',autostart:'',mode:'custom',loc,simSeed:seed,traffic:density,weather,hour,q:'balanced'});
  if (mode === 'drive') query.set('start', 'drive');
  const {page,errors}=await openPage(context,'?'+query,{sourceRoot:process.env.PATNA_BASE,transform:locked?(file,s)=>fullResolution(file,deep?hook(file,s):s):deep?hook:null});
  await page.waitForFunction(()=>window.__game && !document.getElementById('loading'),null,{timeout:180000});
  if (mode === 'drive' || mode === 'walk') {
    assert.equal(await page.evaluate(() => __game.mode), mode === 'drive' ? 'car' : 'foot', 'Benchmark spawn mismatch');
  }
  const cdp=await context.newCDPSession(page),heap=async()=>(await cdp.send('Runtime.getHeapUsage')).usedSize/1048576;
  let held=[];
  await page.exposeFunction('controls',async keys=>{
    for(const key of held) if(!keys.includes(key)) await page.keyboard.up(key);
    for(const key of keys) if(!held.includes(key)) await page.keyboard.down(key);
    held=keys;
  });
  const host=os.loadavg(),before=await heap(),profile=process.env.PROFILE || '';
  await page.exposeFunction('readHeap',heap);
  if(profile==='1') await cdp.send('HeapProfiler.startSampling',{samplingInterval:65536,includeObjectsCollectedByMinorGC:true,includeObjectsCollectedByMajorGC:true});
  const pauses=[];
  let origin;
  if(profile==='timing'||deep){
    cdp.on('Tracing.dataCollected',({value})=>{
      for(const e of value){
        if(e.name==='drive-origin') origin=e;
        if(e.ph==='X' && (e.name==='MinorGC' || e.name==='MajorGC')) pauses.push(e);
      }
    });
    await cdp.send('Tracing.start',{categories:'devtools.timeline,v8,blink.user_timing',transferMode:'ReportEvents'});
  }
  if(deep){
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval',{interval:1000});
    await cdp.send('Profiler.start');
    await page.evaluate(install);
  }
  if(profile==="programs") await page.evaluate(identifyPrograms);
  const data=await page.evaluate(async({mode,seconds,profile})=>{
    const g=__game,l=g.living,a=g.mode==='car'?g.car:g.walker;
    const times=[],samples=[],districts=new Set(),tiles=new Set(), renderer=g.renderer,render=renderer.render;
    let draws=0,prevDraw=0,missing=0,control='',leg=0,x=a.x,z=a.z,travel=0,steerAt=0;
    const x0=x,z0=z,t0=l.t,initial={...l.events.totals};
    let path,anchor,d=Infinity;
    if(mode==='drive') for(const p of g.traffic.paths.filter(p=>p.mainline)) {
      const s=p.nearest(x,z,0,p.n),q=p.sample(s,{});
      const r=Math.hypot(q.x-x,q.z-z);
      if(r<d && Math.cos(a.yaw-q.yaw)>.7){d=r;path=p;anchor=s;}
    }
    renderer.render=function(scene,cam){
      if(scene===g.scene && cam===g.camera) draws++;
      return render.apply(this,arguments);
    };
    const costs={},totals={},worstFrames=[],t=g.traffic;
    if(profile){
      const wrap=(o,k,name)=>{
        const fn=o?.[k];if(!fn)return;
        totals[name]=costs[name]=0;
        o[k]=function(){
          const start=performance.now(),r=fn.apply(this,arguments),ms=performance.now()-start;
          costs[name]+=ms;totals[name]+=ms;return r;
        };
      };
      wrap(l.dispatch.nav,'route','navigation');wrap(t,'wreckStep','wreckMotion');wrap(l,'schedule','schedule');wrap(l,'update','ai');wrap(l.dispatch,'update','dispatch');wrap(t,'update','traffic');
      wrap(t,'roomAt','roomChecks');wrap(l,l.contact?'contact':'impact','contactCallback');
      wrap(g.car,'update','playerPhysics');wrap(g.crowd,'update','crowd');wrap(g.crowd.pool,'update','animation');
      wrap(g.world.chunks,'update','chunks');wrap(g.world.streetTiles,'update','tiles');wrap(t,'writeMatrices','trafficMatrices');
      wrap(g.world,'updateScenery','scenery');wrap(g.renderer,'render','renderSubmit');
      wrap(g.renderer.shadowMap,'render','shadow');wrap(g.sound,'update','audio');
      wrap(l.events,'tick','events');wrap(l.journeys,'update','journeys');
      wrap(g.world.chunks,'_pass','uploads');wrap(g.world.chunks,'_plan','chunkPlan');
      wrap(g.world.streetTiles,'plan','tilePlan');wrap(g.world.streetTiles,'install','install');
      wrap(g.world.streetTiles,'drop','drop');wrap(g.crowd,'nearby','perception');
      wrap(t,'selectDetails','details');wrap(t,'findLead','lead');wrap(l.dispatch,'plan','assign');

      wrap(g.car,'collide','solve');wrap(renderer.getContext(),'texSubImage2D','texture');
      wrap(renderer.getContext(),'getProgramInfoLog','shader');wrap(renderer.getContext(),'bufferData','geometry');
      wrap(renderer.getContext(),'bufferSubData','buffer');
    }
    const names=Object.keys(costs);
    const start=performance.mark('drive-origin').startTime;
    const warm=[],steady=[];
    // Never block the frame observer on a Playwright round trip. Serialize
    // key transitions independently and check that no draws were merged.
    let input = Promise.resolve(), mergedDraws = 0;
    let last=start,next=start;
    try {
      while(last-start<seconds*1000){
        await new Promise(requestAnimationFrame);
        if(performance.now()-start>seconds*1000+15000) throw Error('render stalled');
        if(prevDraw===draws) continue;
        mergedDraws += draws - prevDraw - 1;
        prevDraw=draws;
        const now=performance.now();
        times.push(now-last);last=now;
        (now-start<5000?warm:steady).push(times.at(-1));
        if(profile){
          const ms=times.at(-1);
          const limit=profile==='deep'?30:12,save=worstFrames.length<limit || ms>worstFrames.at(-1).ms;
          const probe=window.driveProbe?.take(save);
          if(save){
            worstFrames.push({probe,ms,seconds:(now-start)/1000,travel,scale:g.pacing.renderScale,programs:renderer.info.programs.length,costs:{...costs}});
            worstFrames.sort((a,b)=>b.ms-a.ms);if(worstFrames.length>limit)worstFrames.pop();
          }
          for(const name of names) costs[name]=0;
        }
        const step=Math.hypot(a.x-x,a.z-z); travel+=step;leg+=step;x=a.x;z=a.z;
        if(!Number.isFinite(x+z+a.y+travel)) throw Error('pose');
        districts.add(Math.floor(x/400)+','+Math.floor(z/400));
        if(g.world.streetTiles && !g.world.streetTiles.coreReady(g.camera.position,a)) missing++;
        if(now>=next){
          samples.push({seconds:(now-start)/1000,x,z,travel,steps:l.steps,traffic:g.traffic.vehicles.filter(v=>v.active).length,
            people:g.crowd.people.length,bytes:g.world.streetTiles?.bytes,events:{...l.events.totals}});
          const sample=samples.at(-1);
          Object.assign(sample,renderer.info.memory,{programs:renderer.info.programs.length,vehicles:t.vehicles.length});
          Object.assign(sample,{mode:g.mode,halfRate:g.pacing.halfRate,scale:g.pacing.renderScale,budget:g.pacing.budget,
            identities:l.memory.size,trips:l.journeys.saved.size,rigid:t.vehicles.filter(v=>v.rigid).length,
            sound:g.sound.on,tiles:g.world.streetTiles?.serial});
          if(seconds>=60) window.readHeap().then(m=>sample.heapMiB=m);
          next+=10000;
        }
        if(mode==='stationary' || now<steerAt) continue;
        steerAt=now+85;
        let keys='';
        if(mode==='walk') {
          if(leg>=4){leg=0;keys=control==='w'?'s':'w';} else keys=control || 'w';
        } else {
          if(a.speed<11) keys='w';
          if(path) {
            anchor=path.nearest(x,z,anchor,80);
            const q=path.sample(anchor+14,{});
            const delta=Math.atan2(q.x-x,q.z-z)-a.yaw;
            const adjust=Math.sin(delta)-.3*(a.yawRate || 0);
            if(Math.abs(adjust)>.035) keys+=adjust>0?'a':'d';
          }
        }
        if(control!==keys) {control=keys;input=input.then(()=>window.controls([...keys]));}
      }
    } finally {renderer.render=render;}
    await input;
    times.sort((a,b)=>a-b);
    const mean=a=>a.reduce((s,t)=>s+t,0)/a.length;
    function distribution(arr){
      if(!arr.length)return null;
      arr.sort((a,b)=>a-b);
      return {n:arr.length,fps:1000/mean(arr),low1:1000/mean(arr.slice(-Math.ceil(arr.length*.01))),
        p95:arr[Math.ceil(arr.length*.95)-1],p99:arr[Math.ceil(arr.length*.99)-1],worst:arr.at(-1),
        above:[16.67,20,25,33.34,50,100,250].map(ms=>[ms,arr.filter(n=>n>ms).length])};
    }
    const tasks=await window.driveProbe?.finish();
    return {mergedDraws,programUses:window.programUses,tasks,epoch:start,firstFive:distribution(warm),afterFive:distribution(steady),worstFrames,costs:Object.fromEntries(names.map(n=>[n,totals[n]/times.length])),frames:times.length,seconds:(last-start)/1000,simSeconds:l.t-t0,fps:1000/mean(times),
      low1:1000/mean(times.slice(-Math.ceil(times.length*.01))),p95:times[Math.ceil(times.length*.95)-1],
      p99:times[Math.ceil(times.length*.99)-1],worst:times.at(-1),travel,displacement:Math.hypot(a.x-x0,a.z-z0),
      districts:[...districts],missing,initial,events:l.events.totals,disposition:l.events.disposition,outcomes:l.events.outcomes,
      responses:l.dispatch.responses,nav:l.dispatch.nav.stats,crew:l.dispatch.crew.stats,journeys:l.journeys?.stats,
      contacts:l.contacts,boarded:l.fares.boarded,dropped:l.fares.dropped,level:g.police.level,
      ai:l.totalMs/l.steps,peak:l.peak,scale:g.pacing.renderScale,samples};
  },{mode,seconds:Number(seconds),profile});
  if(profile==='timing'||deep){
    const done=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
    await cdp.send('Tracing.end');await done;
    assert.ok(origin);
    const main=pauses.filter(e=>e.pid===origin.pid && e.tid===origin.tid);
    if(deep) stacks(data,(await cdp.send('Profiler.stop')).profile,origin,main);
    data.gcMs=main.reduce((s,e)=>s+e.dur/1000,0);
    for(const f of data.worstFrames){
      const end=origin.ts+f.seconds*1e6,start=end-f.ms*1000;
      f.gcOverlap=main.reduce((s,e)=>s+Math.max(0,Math.min(end,e.ts+e.dur)-Math.max(start,e.ts))/1000,0);
    }
  }
  if(profile==='1'){
    const sizes=new Map();
    function visit(node,parent='') {
      const f=node.callFrame,name=f.url?f.url.split('/src/').pop()+':'+(f.lineNumber+1)+' '+f.functionName:parent;
      sizes.set(name,(sizes.get(name)||0)+node.selfSize);
      for(const c of node.children) visit(c,name);
    }
    visit((await cdp.send('HeapProfiler.stopSampling')).profile.head);
    data.allocationSamples=[...sizes].sort((a,b)=>b[1]-a[1]).slice(0,18);
  }
  if(locked)assert.ok(data.scale===1 && data.samples.every(s=>s.scale===1 && s.budget===data.samples[0].budget));
  console.log(JSON.stringify({host,profile,locked,mode,loc,seed,density,weather,hour,before,heapDeltaMiB:(await heap())-before,...data,errors}));
  assert.deepEqual(errors,[]);
  assert.ok(data.frames>100 && data.simSeconds>0 && (mode==='stationary'||data.travel>1));
} finally {await browser.close();}
