// Fixed inputs only. No player transforms, event injections or wanted changes.
import assert from 'node:assert/strict';
import {launch,openPage} from './headless.mjs';
const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&intro=0&loc=marine-drive&simSeed=193&q=balanced&mode=custom&hour=21&weather=monsoon&traffic=96');
  await page.waitForFunction(()=>window.__step,null,{timeout:180000});
  const result=await page.evaluate(async()=>{
    const g=__game;
    function tick(n,keys=[]) {
      for(let i=0;i<n;i++) {
        __step(1/60,keys,i%6===5);
        const p=g.mode==='car'?g.car:g.walker;
        if(!Number.isFinite(p.x+p.y+p.z+p.yaw)) throw Error('non-finite pose');
      }
    }
    tick(90);
    const start={x:g.car.x,z:g.car.z};
    tick(180,['KeyW']);
    const driven=Math.hypot(g.car.x-start.x,g.car.z-start.z);
    for(let i=0;i<480 && Math.abs(g.car.speed)>.025;i++) tick(1,['Space']);
    const atExit={speed:g.car.speed,spin:g.car.spin,up:g.car.rigid?.up,air:g.car.rigid?.airTime,level:g.police.level,driven};
    // Passing traffic can obstruct the door during transfer. Wait until
    // recovery has seated the driver again before another real input.
    const attempts=[];
    for(let n=0;n<3 && g.mode==='car';n++){
      const phases=[];
      attempts.push(phases);
      __press('KeyF');
      for(let i=0;i<300;i++){
        tick(1);
        const j=g.jack;
        if(!j) break;
        if(phases.at(-1)?.phase!==j.phase) phases.push({phase:j.phase,i,side:j.side,
          drift:Math.hypot(g.car.x-j.origin.x,g.car.z-j.origin.z)});
      }
      if(g.jack) throw Error('stalled interaction '+JSON.stringify(phases));
      tick(60);
    }
    atExit.attempts=attempts;
    if(g.mode!=='foot') throw Error('exit failed '+JSON.stringify({...atExit,last:g.jack?.phase,mode:g.mode}));
    const x=g.walker.x,z=g.walker.z;
    tick(120,['KeyW']);tick(60,['KeyA']);
    return {attempts:JSON.stringify(attempts),driven,walked:Math.hypot(g.walker.x-x,g.walker.z-z),rain:g.ENV.rain,
      active:g.traffic.vehicles.filter(v=>v.active).length,level:g.police.level,decisions:g.living.decisions};
  });
  console.log(result);assert.deepEqual(errors,[]);
  assert.ok(result.driven>2 && result.walked>1 && result.rain>.2 && result.active>5);
} finally {await browser.close();}
