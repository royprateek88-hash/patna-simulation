import {launch,openPage} from './headless.mjs';
const {browser,context}=await launch({});
try {
  const {page,errors}=await openPage(context,'?capture&loc=marine-drive&q=high&mode=custom&time=day&traffic=65');
  await page.waitForFunction(()=>window.__game,null,{timeout:90000});
  const report=await page.evaluate(()=>{
    const {world:w,traffic}=window.__game;
    const decks=w.bridges.decks.filter(d=>d.tier);
    const results=decks.map(d=>{
      const pose=w.spawn(new URLSearchParams({at:d.tier===2?'rajpath-upper':'rajpath-lower'}));
      if (Math.abs(w.heightAt(pose.x,pose.z,pose.y)-pose.y)>.1 || w.bounds(pose.x,pose.z,1,false,pose.x,pose.y)
          || Math.hypot(pose.x-d.p[0][0],pose.z-d.p[0][1])>32) throw Error('Bad ramp start');
      let maxError=0, grade=0, blocked=0, y=w.groundAt(...d.p[0]);
      for(let i=1;i<d.p.length;i++){
        const [x,z]=d.p[i], [ax,az]=d.p[i-1];
        const length=d.s[i]-d.s[i-1];
        grade=Math.max(grade,Math.abs(d.y[i]-d.y[i-1])/length);
        const steps=Math.ceil(length/.5);
        for(let k=1;k<=steps;k++){
          const t=k/steps, px=ax+(x-ax)*t,pz=az+(z-az)*t;
          y=w.heightAt(px,pz,y);
          maxError=Math.max(maxError,Math.abs(y-d.y[i-1]-(d.y[i]-d.y[i-1])*t));
          if(w.bounds(px,pz,.85,false,px,y)) blocked++;
        }
      }
      return {tier:d.tier,length:d.len,grade,maxError,blocked,exit:Math.abs(y-w.groundAt(...d.p.at(-1))),
        east:d.p[0][1]<d.p.at(-1)[1],oneway:d.oneway};
    });
    const upper=decks.find(d=>d.tier===2),lower=decks.find(d=>d.tier===1);
    let overlap=0, minGap=Infinity;
    for(let i=1;i<lower.p.length;i++){
      const [x,z]=lower.p[i];
      if(z<1340 || z>2350)continue;
      const j=upper.p.findIndex(p=>p[1]>=z);
      const [a,b]=upper.p[j-1], [u,v]=upper.p[j], t=(z-b)/(v-b);
      overlap=Math.max(overlap,Math.abs(x-a-(u-a)*t));
      minGap=Math.min(minGap,upper.y[j-1]+(upper.y[j]-upper.y[j-1])*t-lower.y[i]);
    }
    if(!(overlap<.5 && minGap>7.5 && Number.isFinite(minGap)))throw Error(JSON.stringify({overlap,minGap}));
    const lanes=traffic.paths.filter(p=>/^Ashok Rajpath (Science College|BN College)/.test(p.name));
    return {results,overlap,minGap,signs:w.boardStats,lanes:lanes.map(l=>[l.name,Math.round(l.len)]),flyovers:w.bridges.decks.filter(d=>!d.foot).length};
  });
  console.log(report,errors);
  if(process.env.OUT) for(const view of ['upper','lower','books','travel','street']){
    await page.evaluate(async(view)=>{
      const g=window.__game,w=g.world;
      const d=w.bridges.decks.find(d=>d.tier===(view==='lower'?1:2));
      const i=d.s.findIndex(v=>v>=(view==='street'?680:view==='lower'?500:30));
      const [x,z]=d.p[i], [u,v]=d.p[i+4], y=d.y[i];
      const model=view==='books'?'books':'bags';
      const st=w.marketStalls.find(p=>p.model===model && (!p.trade || p.trade!=='medical'));
      if(view==='books'||view==='travel'){
        g.camera.position.set(st.x-st.dz*st.side*5+st.dx*6,st.y+1.9,st.z+st.dx*st.side*5+st.dz*6);
        g.camera.lookAt(st.x,st.y+1.25,st.z);
      }else if(view==='street'){
        g.camera.position.set(x-27,y+9,z-40);g.camera.lookAt(x,y-7,z);
      }else{
        g.camera.position.set(x,y+1.7,z);g.camera.lookAt(u,d.y[i+4]+1.5,v);
      }
      g.setSceneryFocus(g.camera.position);
      for(let k=0;k<85;k++){
        window.__step(1/30,[],false);
        if(k%4===0){g.draw();await new Promise(r=>setTimeout(r,45))}
      }
      g.draw();
    },view);
    await page.screenshot({path:process.env.OUT+'/'+view+'.jpg'});
  }
  if(errors.length||!report.signs.panels||!report.signs.directions||report.lanes.length<4||report.results.length!==2||report.results.some(d=>!d.oneway||d.east!==(d.tier===2)||d.length<1400||d.grade>.076||d.blocked||d.maxError>.25||d.exit>.12))process.exitCode=1;
} finally { await browser.close(); }
