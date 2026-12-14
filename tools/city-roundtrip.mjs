// One browser page and actor for the outbound and return journey. --fast
// batches physics ticks for obstruction diagnosis and omits timing statistics.
import { launch, openPage } from './headless.mjs';
const args = process.argv.slice(2);
const fast = args.includes('--fast');
const presets = args.filter(arg => !arg.startsWith('--'));
const {browser,context} = await launch({width:1280,height:720});
let failures = 0;
try {
  for (const q of presets.length ? presets : ['low','balanced','high','ultra']) {
    for (const mode of (args.includes('--drive') ? ['drive'] : args.includes('--walk') ? ['walk'] : ['drive','walk'])) {
      const loc = mode === 'drive' ? 'marine-drive' : 'patna-junction';
      const start = performance.now();
      const {page,errors} = await openPage(context,'?capture&cityPreview&mode=custom&hour=15&weather=monsoon&loc='+loc+'&q='+q);
      await page.waitForFunction(()=>window.__game,null,{timeout:120000});
      const loadingMs = performance.now()-start;
      const results = await page.evaluate(async ({mode,fast})=>{
        const g = window.__game;
        const data = await fetch('/assets/osm/city/routes.json').then(r=>r.json());
        const driving = mode==='drive';
        if(g.mode!==(driving?'car':'foot')) throw Error('Unexpected player mode');
        const {driver}=await import('/tools/career-driver.js');
        const actor = driving ? g.car : g.walker;
        const results = [];
        for(const leg of (driving?['out','back']:['back','out'])){
          const route = data.routes[mode+'-'+leg];
          const pts = route.map(([id,way],i)=>{
            const p=data.nodes[id];
            if(!driving || !i || i+1===route.length)return p;
            const tags=data.ways[way], a=data.nodes[route[i-1][0]], b=data.nodes[route[i+1][0]];
            const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
            const offset=tags.highway==='motorway'?1.85:
              /^(primary|secondary|tertiary|residential)$/.test(tags.highway) && tags.oneway!=='yes'?1.25:0;
            return len?[p[0]+offset*(b[1]-a[1])/len,p[1]-offset*(b[0]-a[0])/len]:p;
          });
          if(results.length===0)pts.unshift([actor.x,actor.z]);
          const pilot=driving && driver(g);
          const line=[], ends=[];
          if(driving){
            for(let k=1;k<pts.length;k++){
              const [x,z]=pts[k-1], dx=pts[k][0]-x, dz=pts[k][1]-z;
              const steps=Math.ceil(Math.hypot(dx,dz)/2);
              for(let j=0;j<steps;j++)line.push([x+dx*j/steps,z+dz*j/steps]);
              ends[k]=line.length;
            }
            line.push(pts.at(-1));
          }
          let cursor=0,around=null,lastRecovery=-500,sideTicks=0,stepSide=-1;
          let i=1, closest=Infinity, stuck=0, ticks=0, last=performance.now(), maxError=0;
          const intervals=[],calls=[];
          while(i<pts.length && stuck<2400 && ticks<600000){
            const [tx,tz]=pts[i], [ax,az]=pts[i-1];
            const dx=tx-actor.x,dz=tz-actor.z,d=Math.hypot(dx,dz);
            const len=Math.hypot(tx-ax,tz-az);
            const side=Math.abs((actor.x-ax)*(tz-az)-(actor.z-az)*(tx-ax))/(len||1);
            maxError=Math.max(maxError,side);
            if(d<(driving?2.8:0.7)){i++;closest=Infinity;stuck=0;continue}
            if(d<closest-.1){closest=d;stuck=0}else stuck++;
            let aimX=dx,aimZ=dz;
            const keys=[];
            if(driving){
              const dist=j=>Math.hypot(line[j][0]-actor.x,line[j][1]-actor.z);
              for(let j=cursor+1;j<Math.min(line.length,cursor+10);j++)if(dist(j)<dist(cursor))cursor=j;
              // A pass can clear a centreline waypoint a lane to its side.
              if(i<pts.length-1 && cursor>=ends[i] && side<7){i++;closest=Infinity;stuck=0;continue}
              const [u,w]=line[Math.min(cursor+12,line.length-1)];
              const turn=Math.abs(Math.sin(Math.atan2(u-actor.x,w-actor.z)-actor.yaw));
              // Slow before the tight turn into the station's parking aisle.
              const station=Math.hypot(actor.x+1817,actor.z+288);
              const cap=station<95 ? 4 : Math.sqrt(16+6*(station-95));
              keys.push(...pilot.follow(line,cursor,Math.min(cap,Math.max(5,16-turn*40))));
            }else{
              // A queue may cover an intermediate waypoint. Keep walking
              // along the route past the vehicle, without entering its body.
              const [gx,gz]=pts[i+1]||pts[i];
              const length=Math.hypot(gx-ax,gz-az)||1;
              const along=(actor.x-tx)*(gx-ax)/length+(actor.z-tz)*(gz-az)/length;
              if(i+1<pts.length && d<5 && along>=0 && side<4){i++;closest=Infinity;stuck=0;around=null;continue}
              // on foot, a car that stopped across the path (or a stall) is walked round, as a player would:
              // step to one side for a moment, then head for the route again (alternating sides)
              // a car waiting for the player (it yields to people in front of it) is walked round its far
              // corner, as a player would, instead of stepping out and straight back in front of it
              if(around && (ticks>around.until || !(around.car.active || around.car.parked)))around=null;
              if(around){
                const c=around.car, R=Math.hypot(c.dims?.L||4.6,c.dims?.W||2)/2+.9;
                const ux=(gx-ax)/length, uz=(gz-az)/length;
                const along=(actor.x-c.x)*ux+(actor.z-c.z)*uz;
                if(along>R*.6)around=null;
                else{const gx=c.x+ux*(along<0?0:R)+uz*around.side*R,gz=c.z+uz*(along<0?0:R)-ux*around.side*R;aimX=gx-actor.x;aimZ=gz-actor.z}
              }
              if(!around && stuck>60){
                const cars=[...g.traffic.near(actor.x,actor.z,6),...(g.world.parked||[]).filter(p=>p.parked&&Math.hypot(p.x-actor.x,p.z-actor.z)<6)];
                let best=null,bd=Infinity;
                for(const c of cars){if(Math.abs(c.y-actor.y)>1.8)continue;const d=Math.hypot(c.x-actor.x,c.z-actor.z)-Math.hypot(c.dims?.L||4.6,c.dims?.W||2)/2;if(d<1.2&&d<bd){bd=d;best=c}}
                if(best){
                  const R=Math.hypot(best.dims?.L||4.6,best.dims?.W||2)/2+.9, ux=(gx-ax)/length, uz=(gz-az)/length;
                  const mine=Math.sign((actor.x-best.x)*uz-(actor.z-best.z)*ux)||1;
                  const clear=sd=>!g.world.bounds(best.x+uz*sd*R,best.z-ux*sd*R,.3,true,actor.x,actor.y);
                  const side=clear(mine)?mine:clear(-mine)?-mine:(stepSide=-stepSide);
                  around={car:best,side,until:ticks+600};
                }
              }
              const yawAim=Math.atan2(aimX,aimZ);
              if(!around && stuck>90 && ticks-lastRecovery>200){sideTicks=80;lastRecovery=ticks;stepSide=-stepSide}
              let walkYaw=yawAim;
              if(sideTicks>0 && !around){walkYaw=yawAim+stepSide*Math.PI/2;sideTicks--}
              g.camS.yaw=walkYaw;g.camS.uYaw=0;keys.push('KeyW'); if(fast)keys.push('ShiftLeft');
            }
            const draw=!fast || ticks%120===0;
            window.__step(1/60,keys,draw);
            ticks++;
            if(draw){
              await new Promise(requestAnimationFrame);
              const now=performance.now();
              if(!fast){intervals.push(now-last);calls.push(g.renderer.info.render.calls)}
              last=now;
            }
          }
          const completed=i===pts.length;
          const row={leg,completed,node:i,total:pts.length,ticks,maxError,
            target:route[i],obstacles:!completed?g.traffic.near(actor.x,actor.z,16).map(o=>[o.variant,o.x,o.z,o.speed,o.lane,o.leadKind,o.lead?.variant,o.gap,o.stopT,o.lead?.x,o.lead?.z,g.traffic.paths[o.lane]?.name]):[],
            deckContact:!completed?g.world.deckBounds?.(actor.x,actor.z,1,actor.y):undefined,position:[actor.x,actor.y,actor.z],speed:actor.speed,
            contact:g.world.bounds(actor.x,actor.z,driving?1:.3,!driving,actor.x,actor.y),
            impactVehicle:actor.impactVehicle?.variant,hit:actor.impactContact,impact:actor.impact,yaw:actor.yaw,offRoad:g.world.offRoad(actor.x,actor.z),people:g.crowd.people.length,rain:g.ENV.rain};
          if(intervals.length){
            intervals.sort((a,b)=>a-b);
            const pct=p=>intervals[Math.floor((intervals.length-1)*p)];
            Object.assign(row,{p95:pct(.95),p99:pct(.99),fps:1000*intervals.length/intervals.reduce((a,b)=>a+b,0),drawCalls:calls.reduce((a,b)=>a+b,0)/calls.length});
          }
          results.push(row);
          if(!completed)break;
        }
        return results;
      },{mode,fast});
      console.log(JSON.stringify({q,mode,fast,loadingMs,results,errors}));
      if(results.length!==2 || results.some(r=>!r.completed) || errors.length)failures++;
      await page.close();
    }
  }
} finally {await browser.close()}
process.exitCode=failures?1:0;
