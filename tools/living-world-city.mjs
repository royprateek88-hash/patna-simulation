// Real fixed steps with a stationary player. Render intermittently to service streaming.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
const seconds=Number(process.argv[2] || 60);
const loc=process.argv[3] || 'marine-drive';
const seed=Number(process.argv[4] || 77);
const weather=process.argv[5] || 'clear';
const hour=Number(process.argv[6] || 18);
const {browser,context}=await launch({width:960,height:540});
try {
  await context.addInitScript(seed=>{
    let state=seed>>>0;
    Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  },seed);
  const {page,errors}=await openPage(context,'?capture&ai&intro=0&loc='+loc+'&mode=custom&q=balanced&traffic=48&simSeed='+seed+'&weather='+weather+'&hour='+hour,{sourceRoot:process.env.PATNA_BASE});
  page.on('console',message=>{if (message.text().startsWith('soak ')) console.error(message.text());});
  await page.waitForFunction(()=>window.__step,null,{timeout:120000});
  const result=await page.evaluate(async ({seconds,trace})=>{
    const {living:l,traffic,crowd,police}=window.__game;
    const start=performance.now(), samples=[];
    const nav=l.dispatch.nav, route=nav.route.bind(nav), failures={}, pairs={}, examples=[];
    if(trace) nav.route=(p,s,q,g,t)=>{
      const r=route(p,s,q,g,t), i=traffic.paths.indexOf(p),j=traffic.paths.indexOf(q);
      const reason=r?'plan':p===q?(g<s?'passed':'blocked'):p.adjacent===j?'parallel':p.mainline&&q.mainline?'opposite':!nav.exits(p).length?'no exits':'no path';
      failures[reason]=(failures[reason]||0)+1;
      const pair=i+'>'+j;
      if(!pairs[pair] && examples.length<20) examples.push([pair,reason,p.name,q.name,s,g,nav.exits(p).length]);
      pairs[pair]=(pairs[pair]||0)+1;
      return r;
    };
    const actions=new Set(), roles=new Set();
    let peak=0,patrol=0,events=0;
    for(let s=0;s<seconds;s++) {
      for(let i=0;i<60;i++) {
        __step(1/60,[],i===59,i===59);
        peak=Math.max(peak,l.peak);
      }
      for(const u of l.dispatch.pool) if(u.active) {
        if(!Number.isFinite(u.x+u.y+u.z+u.speed)) throw Error('Invalid responder');
        patrol=Math.max(patrol,u.distance);
        roles.add(u.mind.state);
      }
      for(const v of [...traffic.vehicles,...crowd.people]) if(v.mind) actions.add(v.mind.state);
      events=Math.max(events,l.events.active.length);
      if (s===0 || (s+1)%300===0 || s===seconds-1) {
        const sample={second:s+1,elapsed:(performance.now()-start)/1000,heap:performance.memory?.usedJSHeapSize,
          decisions:l.decisions, people:crowd.people.length,drivers:traffic.vehicles.filter(v=>v.active).length,
          totals:{...l.events.totals},outcomes:{...l.events.outcomes}};
        samples.push(sample);
        console.log('soak '+JSON.stringify(sample));
      }
      if(s%5===0) await new Promise(requestAnimationFrame);
    }
    return {failures,pairs,examples,disposition:l.events.disposition,responses:l.dispatch.responses,journeys:l.journeys?.stats,seconds,samples,outcomes:l.events.outcomes,regional:l.dispatch.regional.stats,source:l.events.bySource,coverage:l.dispatch.coverage,crew:l.dispatch.crew.stats,contacts:l.contacts,nav:l.dispatch.nav.stats,sightings:l.dispatch.sightings,patrol,actions:[...actions],roles:[...roles],events,totals:l.events.totals,
      pool:l.dispatch.pool.length,level:police.level,decisions:l.decisions,peak,avg:l.totalMs/l.steps,boarded:l.fares.boarded,dropped:l.fares.dropped,
      memory:l.memory.size,panel:document.body.innerText.includes('WORLD AI')};
  },{seconds,trace:process.argv.includes('--trace')});
  console.log(JSON.stringify({loc,seed,weather,hour,...result}));
  assert.deepEqual(errors,[]);
  assert.ok(result.panel && result.patrol>0 && result.pool<=3 && result.events<=16 && result.memory<=2048);
  assert.ok(result.decisions>seconds*10 && result.level===0 && result.actions.includes('travel'));
} finally {await browser.close();}
