// node tools/stream-profile.mjs <checkout> <output-directory> [low|high]
// Run releases sequentially on the same machine, same route and viewport.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [checkout='.', out='stream-profile', preset='high'] = process.argv.slice(2);
const {launch,openPage} = await import(pathToFileURL(path.resolve(checkout,'tools/headless.mjs')));
fs.mkdirSync(out,{recursive:true});
const {browser,context} = await launch({width:1280,height:720});
try {
  await context.addInitScript(() => {
    let seed=12345;
    Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    window.shaderProfile={count:0,ms:0};
    for(const method of ['compileShader','linkProgram']){
      const proto=WebGL2RenderingContext.prototype, original=proto[method];
      proto[method]=function(...args){const a=performance.now();try{return original.apply(this,args)}
        finally{shaderProfile.count++;shaderProfile.ms+=performance.now()-a}}
    }
  });
  const start=Date.now(), {page,net,errors}=await openPage(context,'?capture&start=drive&s=640&loc=marine-drive&q='+preset+'&live=0&time=day');
  await page.waitForFunction(()=>!!window.__game,null,{timeout:180000});
  const report={preset,viewport:[1280,720],loadMs:Date.now()-start,initialMB:net.bytes/1e6,stops:[]};
  const cdp=await context.newCDPSession(page);
  for(const [s,mode] of [[640,0],[6500,0],[20500,3],[640,0]]){
    const trace = process.env.PROFILE_CPU && !report.stops.length;
    if(trace){await cdp.send('Profiler.enable'); await cdp.send('Profiler.start')}
    const stats=await page.evaluate(async({s,mode})=>{
      const g=window.__game, renderer=g.renderer, gl=renderer.getContext(), ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if(g.mode!=='car') throw Error('Benchmark must start in the driven vehicle');
      const debug=gl.getExtension('WEBGL_debug_renderer_info');
      const c=g.world.cws[0],i=Math.min(c.n-2,Math.round(s/c.len*(c.n-1)));
      Object.assign(g.car,g.world.poseAt(c.x[i],c.z[i],0,0),{vx:0,vz:0,speed:0});
      Object.assign(g.camS,{mode,init:false,yaw:g.car.yaw,uYaw:0,uPitch:0,departed:true});
      const times=[],gpu=[],calls=[],samples=[],queries=[],cpu={physics:0,traffic:0,crowd:0,animations:0};
      const restore=[];
      function time(obj,key,group){if(!obj||typeof obj[key]!=='function')return;const prev=obj[key];obj[key]=function(...a){
        const start=performance.now();try{return prev.apply(this,a)}finally{cpu[group]+=performance.now()-start}
      };restore.push(()=>obj[key]=prev)}
      time(g.car,'update','physics');time(g.traffic,'update','traffic');time(g.crowd,'update','crowd');time(g.crowd.pool,'update','animations');
      const frame=()=>new Promise(requestAnimationFrame);
      window.__step(0,['KeyW'],false);
      let last=await frame(),stalls=0;
      const beforePrograms=renderer.info.programs.length;
      for(let n=0;n<240;n++){
        const now=await frame();times.push(now-last);last=now;
        if(ext && n%8===0){const q=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,q);queries.push(q)}
        const t=performance.now();renderer.info.autoReset=false;renderer.info.reset();
        g.frame(1/60);samples.push(performance.now()-t);calls.push(renderer.info.render.calls);
        if(ext && n%8===0)gl.endQuery(ext.TIME_ELAPSED_EXT);
        if(ext && queries.length && gl.getQueryParameter(queries[0],gl.QUERY_RESULT_AVAILABLE)){
          const q=queries.shift();if(!gl.getParameter(ext.GPU_DISJOINT_EXT))gpu.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6);gl.deleteQuery(q)
        }
        if(g.world.streetTiles && !g.world.streetTiles.coreReady(g.camera.position,g.car))stalls++;
      }
      renderer.info.autoReset=true;restore.forEach(f=>f());queries.forEach(q=>gl.deleteQuery(q));
      const mean=a=>a.reduce((a,b)=>a+b,0)/a.length;
      const distribution=a=>{if(!a.length)return null;a.sort((a,b)=>a-b);return {mean:mean(a),p95:a[Math.ceil(a.length*.95)-1],p99:a[Math.ceil(a.length*.99)-1]}};
      const display=distribution(times);
      return {s,mode,display,avgFPS:1000/display.mean,onePercentLow:1000/mean(times.slice(-Math.ceil(times.length*.01))),
        cpuMs:distribution(samples),gpuMs:distribution(gpu),calls:mean(calls),physicsMs:cpu.physics/240,trafficMs:cpu.traffic/240,
        crowdMs:cpu.crowd/240,animationPoolMs:cpu.animations/240,shaderProgramsAdded:renderer.info.programs.length-beforePrograms,
        shaderAPI:window.shaderProfile,geometries:renderer.info.memory.geometries,renderer:debug&&gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
        missingCoreFrames:stalls,readyTiles:g.world.streetTiles?.tiles.filter(t=>t.published).length,residentBytes:g.world.streetTiles?.bytes,
        errors:g.world.streetTiles?.lastError};
    },{s,mode});
    if(trace){const {profile}=await cdp.send('Profiler.stop');fs.writeFileSync(path.join(out,'cpu.cpuprofile'),JSON.stringify(profile))}
    await cdp.send('HeapProfiler.collectGarbage');
    stats.memory=await cdp.send('Runtime.getHeapUsage');
    await page.screenshot({path:path.join(out,'route-'+report.stops.length+'.jpg'),type:'jpeg',quality:88});
    report.stops.push(stats);report.errors=errors;fs.writeFileSync(path.join(out,'profile.json'),JSON.stringify(report,null,2));
    console.log(s,stats.avgFPS.toFixed(1),'fps',stats.display.p99.toFixed(1),'p99',stats.renderer,stats.errors||'');
  }
} finally {await browser.close()}
