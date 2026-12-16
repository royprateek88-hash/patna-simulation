// Exercise the two anchors independently while district requests stall and fail.
import assert from 'node:assert/strict';
import {launch, openPage} from './headless.mjs';
const repeat=Number(process.env.CYCLES || 1);
assert.ok(Number.isInteger(repeat) && repeat>0 && repeat<=12);
const {browser,context}=await launch({width:960,height:540});
try {
  // Test-only worker timings. Fetch includes gzip decompression and JSON parsing.
  const worker={requests:0,fetch:0,build:0,maxBuild:0};
  const {page,errors}=await openPage(context,'?capture&start=drive&s=640&q='+(process.env.PRESET || 'low')+'&live=0',{
    transform(file,s) {
      if(file!=='src/stream/street-worker.js') return s;
      return s.replace('const [input,','const before=performance.now(); const [input,')
        .replace('const candidates =','const decoded=performance.now(); const candidates =')
        .replace('self.postMessage({ id, parts','console.log("tileTiming",decoded-before,performance.now()-decoded);self.postMessage({ id, parts');
    }
  });
  page.on('console',msg=>{
    const [tag,fetch,build]=msg.text().split(' ');
    if(tag!=='tileTiming')return;
    worker.requests++;worker.fetch+=Number(fetch);worker.build+=Number(build);worker.maxBuild=Math.max(worker.maxBuild,Number(build));
  });
  const cdp=await context.newCDPSession(page);
  await page.exposeFunction('snapshotResources',async()=>{
    await cdp.send('HeapProfiler.collectGarbage');
    const heap=await cdp.send('Runtime.getHeapUsage');
    return {heapMiB:heap.usedSize/1048576,externalMiB:heap.backingStorageSize/1048576,...await cdp.send('Memory.getDOMCounters')};
  });
  await page.waitForFunction(()=>window.__game,null,{timeout:120000});
  let injected=0, delayed=0;
  await page.route('**/osm/chunks/*.gz',async route=>{
    if(!injected++){await route.fulfill({status:503,body:'Retry'});return}
    delayed++; await new Promise(resolve=>setTimeout(resolve,250));await route.fallback();
  });
  const stops=await page.evaluate(async repeat=>{
    const {world,camera,car,scene}=window.__game, streamer=world.streetTiles;
    const road=world.cws[0], stops=[];
    for(let cycle=0;cycle<repeat;cycle++) for(const [actorS,camS] of [[640,20500],[20500,20500],[6500,6500],[640,640]]){
      function pose(s){const i=Math.round(s/road.len*(road.n-1));return world.poseAt(road.x[i],road.z[i],0,0)}
      Object.assign(car,pose(actorS));const view=pose(camS);
      camera.position.set(view.x,view.y+(camS!==actorS?150:4),view.z);
      const start=performance.now(); let frames=0,gaps=0;
      do {
        world.chunks.update(camera,1/60);streamer.update(world.chunks.focus,car);
        if(!Number.isFinite(world.walkAt(car.x,car.z,car.y))) gaps++;
        camera.rotation.y+=.4;frames++;
        await new Promise(requestAnimationFrame);
      } while(performance.now()-start<11000 && !(frames>45 && streamer.coreReady(camera.position,car) && !streamer.running.size && !streamer.ready.length && !streamer.warming && !streamer.tiles.some(t=>t.wanted&&!t.published)));
      const tracked = scene.tileBounds.meshes;
      for (const mesh of tracked.keys()) {
        if (mesh.parent !== scene && mesh.parent?.parent !== scene) throw Error('Evicted tile retained');
      }
      for (const tile of streamer.tiles) if (tile.mesh) {
        for (const mesh of tile.mesh.children) if (!tracked.has(mesh)) throw Error('Unregistered street batch');
      }
      const {renderer,traffic,living}=window.__game;
      const resources=repeat>1?await window.snapshotResources():{};
      stops.push({cycle,...resources,...renderer.info.memory,vehicles:traffic.vehicles.length,
        rigid:traffic.vehicles.filter(v=>v.rigid).length,minds:living?.memory.size,journeys:living?.journeys.saved.size,
        loaded:world.chunks.loaded.size,actorS,camS,frames,gaps,tracked:tracked.size,waitMs:Math.round(performance.now()-start),core:streamer.coreReady(camera.position,car),bytes:streamer.bytes,budget:streamer.budget,evictions:streamer.evictions,failed:streamer.failed});
    }
    return stops;
  },repeat);
  console.log(JSON.stringify({stops,delayed,errors,worker},null,2));
  assert(delayed>0 && stops.some(s=>s.failed>0),'Network fault must reach the worker');
  assert(stops.every(s=>s.core && !s.gaps && s.bytes<=s.budget));
  assert(stops.at(-1).evictions>0);
  assert(!errors.some(e=>e.startsWith('pageerror') || e.includes('THREE.WebGLProgram')));
} finally {await browser.close()}
