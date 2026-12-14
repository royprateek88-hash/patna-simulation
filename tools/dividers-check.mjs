import {launch,openPage} from './headless.mjs';
const {browser,context}=await launch({width:1200,height:675});
try{
  const {page,errors}=await openPage(context,'?capture&loc=marine-drive&q=high&mode=custom&time=day&traffic=80');
  await page.waitForFunction(()=>window.__game,null,{timeout:120000});
  const result=await page.evaluate(()=>{
    const {world:w,traffic}=window.__game;
    const roads={}, strips=w.dividers;
    let overlap=0,blocked=0;
    for(const {name,points} of strips){
      for(let i=1;i<points.length;i++){
        const [x,y,z]=points[i],a=points[i-1];
        roads[name]=(roads[name]||0)+Math.hypot(x-a[0],z-a[2]);
        if(w.trafficSurfaceAt(x,z,y,.5))overlap++;
      }
    }
    for(const lane of traffic.paths)for(let i=0;i<lane.n;i+=4){
      const x=lane.x[i],z=lane.z[i],y=lane.y[i];
      for(const o of w.near(z)){
        if(!o.divider || Math.abs(y-o.top)>1.2)continue;
        const dx=x-o.x,dz=z-o.z;
        if(Math.abs(dx*o.c-dz*o.s)<o.hw+1 && Math.abs(dx*o.s+dz*o.c)<o.hl+.5)blocked++;
      }
    }
    return {roads,strips:strips.length,overlap,blocked};
  });
  if(process.env.OUT) for(const [name,angle] of [['Bailey Road',1],['Kankarbagh Main Road',-1],['Fraser Road',1]]){
    const stats=await page.evaluate(async({name,angle})=>{
      const g=window.__game,w=g.world,c=g.car;
      const {points}=w.dividers.filter(d=>d.name===name).sort((a,b)=>b.points.length-a.points.length)[0];
      const i=Math.floor(points.length*.38);
      const [x,,z]=points[i],[u,,v]=points[i+1],yaw=Math.atan2(u-x,v-z);
      const dx=Math.sin(yaw), dz=Math.cos(yaw);
      c.x=x+dz*3.25;c.z=z-dx*3.25;c.yaw=yaw;c.y=w.terrainAt(c.x,c.z)+.05;
      c.groundVisuals(w,true);c.render(0,0);
      for(let j=0;j<100;j++){
        window.__step(1/60,[],false);
        if(j%4===0){g.draw();await new Promise(r=>setTimeout(r,45))}
      }
      const range=angle===1?5.7:8.1;
      g.camera.position.set(c.x+dx*range*angle+dz*3.25,c.y+(angle===1?1.25:2.7),c.z+dz*range*angle-dx*3.25);
      g.camera.lookAt(c.x,c.y+1,c.z);
      g.draw();
      return {name,x:c.x,z:c.z,variant:c.variant,paint:g.renderer.info.programs.filter(p=>p.cacheKey.includes('vehicle-road-paint')).length,tyres:c.wheels.filter(w=>w.contactY).length};
    },{name,angle});
    console.log(stats);
    if(!stats.paint||stats.tyres!==4)process.exitCode=1;
    await page.screenshot({path:process.env.OUT+'/'+name.replaceAll(' ','-')+'.jpg',quality:94});
  }
  console.log(result,errors);
  if(!result.strips||result.overlap||result.blocked||errors.length)process.exitCode=1;
}finally{await browser.close()}
