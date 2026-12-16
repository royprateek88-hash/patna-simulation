import assert from 'node:assert/strict';
import {launch,openPage} from './headless.mjs';

const {browser,context}=await launch({width:800,height:450});
try {
  for(const id of ['marine-drive','patna-junction','compact']){
    const {page,errors}=await openPage(context,'?capture&start=foot&intro=0&simSeed=193&q=low&mode=custom&hour=15&traffic=48&'+(id==='compact'?'map=compact':'loc='+id));
    await page.waitForFunction(()=>window.__step,null,{timeout:120000});
    await page.evaluate(()=>{for(let i=0;i<30;i++) __step(1/60,[],i%6===5)});
    if(process.env.SCREENSHOTS) await page.screenshot({path:'walk-'+id+'.png'});
    const result=await page.evaluate(()=>{
      const g=__game, v=g.car, w=g.walker;
      const tick=(n,...keys)=>{for(let i=0;i<n;i++) __step(1/60,keys,i%12===11)};
      const gap=()=>Math.hypot(w.x-v.x,w.z-v.z);
      const initial=gap(), x=v.x, z=v.z;
      __press('KeyF'); tick(20);
      const blocked=g.mode==='foot' && !g.jack;
      let steps=0;
      while(gap()>2.5 && steps++<240) tick(1,'KeyW');
      const near=gap(), parked=Math.hypot(v.x-x,v.z-z);
      __press('KeyF'); tick(4);
      const animated=!!g.jack;
      tick(270); tick(90,'KeyW');
      return {initial,blocked,steps,near,parked,animated,mode:g.mode,own:g.car===v,travel:Math.hypot(v.x-x,v.z-z)};
    });
    console.log(id,result,errors);
    assert.deepEqual(errors,[]);
    assert(result.initial>5 && result.blocked && result.near<=2.5 && result.parked<.1 && result.animated && result.mode==='car' && result.own && result.travel>1);
    await page.close();
  }
} finally {await browser.close()}
