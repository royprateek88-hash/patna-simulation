// Inspect the real mapped graph separately from the tiny synthetic fixture.
// Success means a plan exists, not that a responder completed the drive.
import assert from 'node:assert/strict';
import {launch,openPage} from './headless.mjs';
const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&intro=0&loc=patna-junction&mode=custom&simSeed=77&traffic=48&q=balanced');
  await page.waitForFunction(()=>window.__step,null,{timeout:180000});
  const result=await page.evaluate(()=>{
    const {traffic,living}=__game;
    const nav=living.dispatch.nav;
    const roads=[...nav.index.keys()];
    const links=roads.flatMap(p=>nav.exits(p));
    let best=null,count=0;
    for(const edge of links) {
      if(Math.abs(edge.start.y-edge.end.y)>2.5) throw Error('unsafe level change');
      const from=edge.path;
      for(const next of nav.exits(edge.dest)) {
        if(next.dest===from || next.from<edge.to+12) continue;
        const dest=next.dest;
        const start=Math.max(0,edge.from-600),end=Math.min(dest.len-1,next.to+600);
        const a=from.sample(start,{}), b=dest.sample(end,{});
        const length=Math.hypot(a.x-b.x,a.z-b.z);
        if(best && length<=best.length) continue;
        count++;
        const plan=nav.route(from,start,dest,end,0);
        if(plan?.turns.length>=2 && Number.isFinite(plan.cost))
          best={length,turns:plan.turns.length,names:[from.name,...plan.turns.map(turn=>turn.dest.name)]};
      }
    }
    return {roads:roads.length,zones:traffic.stats.zones,links:links.length,count,best};
  });
  console.log(result);
  assert.deepEqual(errors,[]);
  assert.ok(result.best?.length>400);
} finally {await browser.close();}
