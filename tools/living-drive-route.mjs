// Controlled placement only at the start. Drive through actual directed
// portals with production steering, room checks and scene access.
import assert from 'node:assert/strict';
import {launch,openPage} from './headless.mjs';
const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&intro=0&loc=marine-drive&q=balanced&traffic=48&simSeed=77');
  await page.waitForFunction(()=>window.__step,null,{timeout:180000});
  const result=await page.evaluate(()=>{
    const {living,traffic}=__game, dispatch=living.dispatch,nav=dispatch.nav;
    const attempts=[];
    for(const p of traffic.paths.filter(p=>p.mainline)) {
      for(const edge of nav.exits(p)) {
        if(!edge.dest.connector || edge.from<24 || edge.to+25>edge.dest.len) continue;
        const start=edge.from-20, goal=edge.to+24;
        const plan=nav.route(p,start,edge.dest,goal,0);
        if(!plan || plan.turns.length!==1) continue;
        const u=dispatch.pool[attempts.length%2?2:0];
        const scene=edge.dest.sample(goal,{});
        const job={id:1000+attempts.length,until:30,phase:'responding',...scene,s:goal,lane:nav.index.get(edge.dest)};
        Object.assign(u,p.sample(start,{}),{s:start,path:p,plan,job,jobId:job.id,progress:0,
          speed:4,accel:0,steer:0,followAt:0,waiting:0,distance:0,checkAt:0,stalled:0});
        let maxStep=0,blocked=0;
        const room=traffic.roomAt;
        traffic.roomAt=function(...args) {
          const ok=room.apply(this,args);
          if(!ok) blocked++;
          return ok;
        };
        for(let tick=0;tick<1200;tick++) {
          const {x,z}=u;
          // Keep other road users moving during the manoeuvre. Freezing a
          // through car on the join made the safety guard wait indefinitely.
          traffic.update(1/60,[u],u);
          dispatch.drive(u,tick/60,1/60,[]);
          maxStep=Math.max(maxStep,Math.hypot(x-u.x,z-u.z));
          if(u.path===edge.dest && u.s>=goal-19) break;
        }
        traffic.roomAt=room;
        const diagnostic=u.path===edge.dest?null:{blocked,progress:u.progress,remaining:edge.from-u.s,
          speed:u.speed,follow:u.followSpeed,job:job.failure,near:traffic.near(u.x,u.z,15,[])
            .filter(v=>Math.hypot(v.x-u.x,v.z-u.z)<12).map(v=>[v.id,v.lane,v.speed,Math.hypot(u.x-v.x,u.z-v.z)])};
        attempts.push({diagnostic,road:edge.dest.name,medical:u.medical,entered:u.path===edge.dest,
          drove:u.path===edge.dest && u.s>=goal-19,maxStep});
        u.job=u.plan=null;
        if(attempts.length>=12) return attempts;
      }
    }
    return attempts;
  });
  console.log(JSON.stringify(result));assert.deepEqual(errors,[]);
  assert.ok(result.length>=4 && result.every(r=>r.maxStep<.55));
  assert.ok(result.every(r=>r.drove) && result.some(r=>r.medical) && result.some(r=>!r.medical));
} finally {await browser.close();}
