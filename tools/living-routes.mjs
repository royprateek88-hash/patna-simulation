// Independent reachability oracle over directed lane positions. No planner
// calls during labelling. Unreachable means on this graph, not real Patna.
import assert from 'node:assert/strict';
import {launch,openPage} from './headless.mjs';
const {browser,context}=await launch({width:960,height:540});
try {
 const {page,errors}=await openPage(context,'?capture&intro=0&loc=marine-drive&mode=custom&simSeed=77&traffic=48&q=balanced',
    {sourceRoot:process.env.PATNA_BASE});
 await page.waitForFunction(()=>window.__step,null,{timeout:180000});
 const result=await page.evaluate(async()=>{
   const {living,traffic}=__game, nav=living.dispatch.nav;
   while(nav.buildCursor<traffic.paths.length) nav.warm();
   if(nav.links.size!==nav.index.size) throw Error('regional index not ready');
   const roads=[...nav.index.keys()].filter(p=>!p.bikesOnly && p.open);
   const metrics={roads:roads.length,isolated:0,deadEnds:0,edges:0,duplicates:0,invalid:0,connectors:0,
     reachable:0,solved:0,unreachable:0,falsePositive:0,multi:0,long:0};
   const incoming=new Set(),times=[];
   let random=4321;
   function pick(a){random=(Math.imul(random,1664525)+1013904223)>>>0;return a[random%a.length];}
   const network=new Map();
   for(const p of roads) {
     const out=nav.exits(p).filter(e=>e.dest.open);
     network.set(p,out);
     if(p.connector) metrics.connectors++;
     if(!out.length) metrics.deadEnds++;
     const keys=new Set();
     for(const e of out) {
       const k=[nav.index.get(e.dest),e.from,e.to].join('/');
       if(keys.has(k)) metrics.duplicates++;
       keys.add(k);incoming.add(e.dest);metrics.edges++;
       if(e.from<0 || e.to>e.dest.len || Math.abs(e.start.y-e.end.y)>1.65 ||
          !Number.isFinite(e.from+e.to+e.start.x+e.end.z)) metrics.invalid++;
     }
   }
   for(const p of roads) {
     if(!network.get(p).length && !incoming.has(p)) metrics.isolated++;
     const s=p.len*.13;
     // The earliest position reachable on each forward-only road dominates.
     const positions=new Map([[p,s]]),todo=[p];
     while(todo.length) {
       const a=todo.pop();
       for(const e of network.get(a)||[]) if(e.from>=positions.get(a) && e.to<(positions.get(e.dest)??Infinity)){
         positions.set(e.dest,e.to);todo.push(e.dest);
       }
     }
     const targets=[...positions.keys()].filter(d=>d!==p);
     const choices=new Set([pick(roads),...targets.slice(0,2),...targets.slice(-3)]);
     for(const dest of choices) {
       if(!dest || dest===p || p.mainline && traffic.paths[p.adjacent]===dest) continue;
       const goal=dest.len*.9, ok=positions.get(dest)<=goal;
       const start=performance.now(),r=nav.route(p,s,dest,goal,0);
       times.push(performance.now()-start);
       if(!ok){metrics.unreachable++;if(r) metrics.falsePositive++;continue;}
       metrics.reachable++;
       if(!r) continue;
       let lane=p,at=s;
       for(const e of r.turns){
         if(lane!==e.path || e.from<at || !network.get(lane).includes(e)) throw Error('invalid transfer');
         lane=e.dest;at=e.to;
       }
       if(lane!==dest || at>goal) throw Error('wrong destination');
       if(r.turns.length>1) metrics.multi++;
       const a=p.sample(s,{}),b=dest.sample(goal,{});
       if(Math.hypot(a.x-b.x,a.z-b.z)>1000) metrics.long++;
       metrics.solved++;
     }
   }
   times.sort((a,b)=>a-b);
   const {audit}=await import('/tools/isolated-roads.mjs');
   const isolatedPaths=audit(traffic,nav,network,incoming);
   return {...metrics,regionHits:nav.stats.regionHits || 0,isolatedPaths,p95:times[Math.floor(.95*times.length)],p99:times[Math.floor(.99*times.length)],
    mean:times.reduce((a,b)=>a+b,0)/times.length,peak:times.at(-1),main:roads.filter(p=>p.mainline).map(p=>network.get(p).length)};
 });
 console.log(JSON.stringify(result));
 assert.deepEqual(errors,[]);assert.equal(result.isolated,result.isolatedPaths.length);
 assert.ok(result.reachable>100 && result.solved/result.reachable>=.99 && !result.invalid && !result.duplicates && !result.falsePositive);
} finally {await browser.close();}
