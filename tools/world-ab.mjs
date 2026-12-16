// Compare two source snapshots under the same fixed-step camera trace.
// PATNA_BASE points to a directory containing the original src/ tree.
import { launch, openPage, ROOT } from './headless.mjs';
import assert from 'node:assert/strict';
import os from 'node:os';
import {performance} from 'node:perf_hooks';

const base=process.env.PATNA_BASE;
assert.ok(base,'Provide PATNA_BASE with the baseline src snapshot');
const frames=Number(process.argv[2] || 600), seed=Number(process.argv[3] || 77);
const loc=process.argv[4] || 'marine-drive';
const {browser}=await launch({width:1280,height:720});
function instrument(file,s) {
  // V1 only. Both builds start their simulation RNGs with identical seeds.
  if (file==='src/vehicles/traffic.js') s=s.replace('const R = rng(77);','const R = rng(77 ^ '+seed+');');
  if (file==='src/people/crowd.js') s=s.replace('const R = rng(4242);','const R = rng(4242 ^ '+seed+');');
  if(file==='src/main.js' && process.env.DETAIL==='1') {
    s=s.replace('async function prewarm() {','async function prewarm() { const __warm=performance.now();')
      .replace('await prewarm().catch(startupFailed);','{ const now=performance.now(); await prewarm().catch(startupFailed);window.__warmCost=performance.now()-now; }')
      .replace('return renderer.compileAsync(object, camera, into);','const now=performance.now();return renderer.compileAsync(object,camera,into).finally(()=>window.__compileCost=(window.__compileCost||0)+performance.now()-now);');
  }
  return s;
}
try {
  for (const variant of (process.env.ORDER || 'ABBA')) {
    const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1});
    await context.addInitScript(seed=>{
      let s=seed;
      Math.random=()=>((s=(Math.imul(1664525,s)+1013904223)>>>0)/4294967296);
    },seed);
    const detailed=process.env.DETAIL==='1';
    if(detailed) await context.addInitScript(()=>{
      const counters=window.__costGL={};
      for(const key of ['texImage2D','texSubImage2D','compressedTexImage2D','bufferData','bufferSubData','compileShader','linkProgram','getProgramInfoLog','getShaderInfoLog']) {
        const proto=WebGL2RenderingContext.prototype, fn=proto[key];
        const r=counters[key]={count:0,ms:0,peak:0};
        proto[key]=function(){
          const start=performance.now(), result=fn.apply(this,arguments),ms=performance.now()-start;
          r.ms+=ms;r.count++;r.peak=Math.max(ms,r.peak);return result;
        };
      }
    });
    const started=performance.now();
    const url='?capture&debug&intro=0&simSeed='+seed+'&q=balanced&mode=custom&hour=15&month=7&weather=monsoon&traffic=48&loc='+loc;
    const {page,errors,net}=await openPage(context,url+(process.env.PANEL==='1'?'&ai':''),{sourceRoot:variant==='A'?base:ROOT,transform:instrument});
    await page.waitForFunction(()=>window.__step,null,{timeout:180000});
    const loaded=performance.now()-started;
    const startup=await page.evaluate(()=>({
      gl:window.__costGL,resources:performance.getEntriesByType('resource').length,
      assets:performance.getEntriesByType('resource').filter(r=>/\.(glb|ktx2|webp|jpg|png|bin|gz)(\?|$)/.test(r.name)).map(r=>r.responseEnd).reduce((m,v)=>Math.max(m,v),0),
      programs:__game.renderer.info.programs.length,meshes:__game.renderer.info.memory.geometries,
      prewarm:window.__warmCost,compile:window.__compileCost
    }));
    const cdp=await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const metrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));
    await page.evaluate(async()=>{
      for(let i=0;i<120;i++) {__step(1/60,[],true);await new Promise(requestAnimationFrame);}
    });
    const host=os.loadavg(),before=await cdp.send('Runtime.getHeapUsage');
    let gc=0,pauses=0,clock;
    const collections=[];
    cdp.on('Tracing.dataCollected',({value})=>{
      for(const e of value) {
        if(e.name==='world-bench-origin') clock=e;
        if(e.ph==='X' && (e.name==='MinorGC'||e.name==='MajorGC')) {
          gc+=e.dur/1000;pauses++; collections.push(e);
        }
      }
    });
    await cdp.send('Tracing.start',{categories:'devtools.timeline,v8,blink.user_timing',transferMode:'ReportEvents'});
    const pre=await metrics();
    const stats=await page.evaluate(async frames=>{
      const g=__game, t=g.traffic, l=g.living, gl=g.renderer.getContext(), timer=gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const costs={}, peaks={}, samples=[], gpu=[], queries=[],worstFrames=[];
      let calls=0,tris=0,shadowFrames=0,drawPeak=0;
      const counters=window.__costGL;
      if(counters) for(const r of Object.values(counters)) r.ms=r.count=r.peak=0;
      const info=g.renderer.info;
      info.autoReset=false;
      const initialMemory={...info.memory};
      let peakAI=null,slowFrame=null;
      const epoch=performance.mark('world-bench-origin').startTime;
      const wrap=(o,k,name)=>{
        if (!o?.[k]) return;
        const original=o[k];
        costs[name]=peaks[name]=0;
        o[k]=function() {
          const dispatch=costs.dispatch,scheduled=costs.schedule,decisions=l.decisions;
          const start=performance.now();
          const value=original.apply(this,arguments);
          const ms=performance.now()-start;
          if(name==='ai' && (!peakAI || ms>peakAI.ms)) {
            peakAI={frame:i,start:start-epoch,ms,dispatch:costs.dispatch-dispatch,
              schedule:costs.schedule-scheduled,decisions:l.decisions-decisions,events:l.events.active.length};
          }
          costs[name]+=ms;peaks[name]=Math.max(peaks[name],ms);
          return value;
        };
      };
      wrap(l.dispatch.nav,'route','navigation');wrap(t,'wreckStep','wreckMotion');wrap(l,'schedule','schedule');wrap(l,'update','ai');wrap(l.dispatch,'update','dispatch');wrap(t,'update','traffic');
      wrap(t,'roomAt','roomChecks');wrap(l,l.contact?'contact':'impact','contactCallback');
      wrap(g.car,'update','playerPhysics');wrap(g.crowd,'update','crowd');wrap(g.crowd.pool,'update','animation');
      wrap(g.world.chunks,'update','chunks');wrap(g.world.streetTiles,'update','tiles');wrap(t,'writeMatrices','trafficMatrices');
      wrap(g.world,'updateScenery','scenery');wrap(g.renderer,'render','renderSubmit');
      wrap(g.renderer.shadowMap,'render','shadow');wrap(g.sound,'update','audio');
      wrap(l,'present','inspector');wrap(l.events,'tick','events');wrap(l.journeys,'update','journeys');
      wrap(g.world.chunks,'_pass','uploads');wrap(g.world.chunks,'_plan','chunkPlan');
      wrap(g.world.streetTiles,'plan','tilePlan');wrap(g.world.streetTiles,'install','install');
      wrap(g.world.streetTiles,'drop','drop');wrap(g.crowd,'nearby','perception');
      wrap(g.scene,'updateMatrixWorld','matrices');wrap(g.scene.tileBounds,'begin','culling');
      wrap(t,'selectDetails','details');wrap(t,'findLead','lead');wrap(l.dispatch,'plan','assign');
      const origin=g.camera.position.clone(), orientation=g.camera.quaternion.clone();
      const size=[gl.drawingBufferWidth,gl.drawingBufferHeight];
      let i=0;
      window.__camHold=camera=>{
        camera.position.copy(origin);
        camera.quaternion.copy(orientation);
        camera.rotateY(Math.sin(i/90)*.34);
        camera.updateMatrixWorld();
      };
      let last=performance.now(),active=0,people=0,drift=0;
      const prior={...costs};
      for(i=0;i<frames;i++) {
        const q=timer && i%8===0 && queries.length<8?gl.createQuery():null;
        if(q) gl.beginQuery(timer.TIME_ELAPSED_EXT,q);
        info.reset();
        const start=performance.now();
        __step(1/60,[],true);
        const work=performance.now()-start;
        calls+=info.render.calls;tris+=info.render.triangles;
        drawPeak=Math.max(drawPeak,info.render.calls);
        if(q) {gl.endQuery(timer.TIME_ELAPSED_EXT);queries.push(q);}
        if(queries.length && gl.getQueryParameter(queries[0],gl.QUERY_RESULT_AVAILABLE)) {
          const done=queries.shift();
          if(!gl.getParameter(timer.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(done,gl.QUERY_RESULT)/1e6);
          gl.deleteQuery(done);
        }
        active+=t.vehicles.filter(v=>v.active).length;people+=g.crowd.people.length;
        if(gl.drawingBufferWidth!==size[0] || gl.drawingBufferHeight!==size[1]) drift++;
        await new Promise(requestAnimationFrame);
        const now=performance.now();
        if(costs.shadow>prior.shadow) shadowFrames++;
        if(worstFrames.length<8 || now-last>worstFrames.at(-1).ms) {
          const item={frame:i,start:last-epoch,ms:now-last,work,calls:info.render.calls,triangles:info.render.triangles,costs:{}};
          for(const k in costs) item.costs[k]=costs[k]-prior[k];
          worstFrames.push(item);worstFrames.sort((a,b)=>b.ms-a.ms);if(worstFrames.length>8)worstFrames.pop();
        }
        if(!slowFrame || now-last>slowFrame.ms) {
          slowFrame={frame:i,start:last-epoch,ms:now-last,costs:{}};
          for(const key in costs) slowFrame.costs[key]=costs[key]-prior[key];
        }
        Object.assign(prior,costs);
        samples.push(now-last);last=now;
      }
      const mean=a=>a.reduce((s,n)=>s+n,0)/a.length;
      samples.sort((a,b)=>a-b);
      for(const k in costs)costs[k]/=frames;
      return {worstFrames,calls:calls/frames,triangles:tris/frames,drawPeak,shadowFrames,initialMemory,finalMemory:{...info.memory},
        uploads:counters,distribution:[8.34,16.67,20,25,33.34,50,100,250].map(ms=>[ms,samples.filter(n=>n>ms).length]),
        peakAI,slowFrame,size,drift,traffic:active/frames,people:people/frames,origin:origin.toArray(),fps:1000/mean(samples),
        low1:1000/mean(samples.slice(-Math.ceil(frames*.01))),p95:samples[Math.ceil(frames*.95)-1],p99:samples[Math.ceil(frames*.99)-1],
        worst:samples.at(-1),costs,peaks,gpuMs:gpu.length?mean(gpu):null,gpuSamples:gpu.length};
    },frames);
    const post=await metrics();
    const after=await cdp.send('Runtime.getHeapUsage');
    const trace=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
    await cdp.send('Tracing.end'); await trace;
    if(clock) for(const sample of [stats.peakAI,stats.slowFrame,...stats.worstFrames]) {
      if(!sample) continue;
      const start=clock.ts+sample.start*1000, end=start+sample.ms*1000;
      sample.gcOverlap=collections.filter(e=>e.pid===clock.pid && e.tid===clock.tid)
        .reduce((n,e)=>n+Math.max(0,Math.min(end,e.ts+e.dur)-Math.max(start,e.ts))/1000,0);
    }
    console.log(JSON.stringify({variant,detailed,startup:{...startup,loaded,requests:net.requests,bytes:net.bytes},cpuMs:(post.TaskDuration-pre.TaskDuration)*1000/frames,
      scriptMs:(post.ScriptDuration-pre.ScriptDuration)*1000/frames,seed,loc,frames,host,heapMiB:(after.usedSize-before.usedSize)/1048576,
      gcMs:gc,pauses,...stats,errors}));
    assert.deepEqual(errors,[]);assert.equal(stats.drift,0);
    await context.close();
  }
} finally {await browser.close();}
