import { launch, openPage } from './headless.mjs';
const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&q=high&mode=custom&time=day&traffic=55&loc=marine-drive&at=hathwa-market');
  page.on('pageerror',e=>console.error(e));
  await page.waitForFunction(()=>window.__game,null,{timeout:90000});
  const stats=await page.evaluate(async()=>{
    const g=window.__game,w=g.world, cloth=w.marketStalls.filter(st=>st.model==='cloth');
    if (!w.zoneAt(g.car.z,g.car.x).includes('Hathwa') || w.bounds(g.car.x,g.car.z,1,false,g.car.x,g.car.y))
      throw Error('Market spawn missing or obstructed');
    if(!cloth.length) throw Error('Missing textile stalls');
    const st=cloth.sort((a,b)=>Math.hypot(a.x+547,a.z-1263)-Math.hypot(b.x+547,b.z-1263))[0];
    g.setSceneryFocus(st);
    g.camera.position.set(st.x-st.dz*st.side*6,st.y+1.8,st.z+st.dx*st.side*6);
    g.camera.lookAt(st.x,st.y+1.2,st.z);
    for(let i=0;i<140;i++){
      window.__step(1/30,[],false);
      if(i%5===0){g.draw();await new Promise(r=>setTimeout(r,55))}
    }
    g.draw();
    const shoppers=g.crowd.people.filter(p=>p.sidewalk?.stall?.model==='cloth');
    const count=model=>w.marketStalls.filter(p=>p.model===model).length;
    return {boards:w.boardStats,near:shoppers.filter(p=>p.av && Math.hypot(p.x-st.x,p.z-st.z)<15).length,
      cloth:cloth.length,produce:count('produce'),books:count('books'),bags:count('bags'),
      autos:w.autoStandVehicles,shoppers:shoppers.length,
      onRoad:w.marketStalls.filter(p=>w.streetCls(p.x,p.z,1)>=0).length,spot:st,
      inside:w.marketStalls.filter(p=>w.containsBuilding(p.x,p.z,.45)).length,zone:w.zoneAt(st.z,st.x)};
  });
  console.log(stats,errors);
  if(process.env.OUT)for(const [i,angle] of [0,1,-1].entries()){
    await page.evaluate(({st,a})=>{
      const g=window.__game;
      g.camera.position.set(st.x-st.dz*st.side*5+st.dx*a*6,st.y+1.8,st.z+st.dx*st.side*5+st.dz*a*6);
      g.camera.lookAt(st.x,st.y+1.2,st.z);g.draw();
    },{st:stats.spot,a:angle});
    await page.screenshot({path:process.env.OUT+'/hathwa-'+i+'.jpg'});
  }
  const local=await page.evaluate(()=>{
    const {world,traffic,setSceneryFocus}=window.__game;
    const results=[];
    for(const [x,z] of [[-547,1263],[-1417,-2212],[-1900,-650],[375,-1532],[-547,1263]]){
      setSceneryFocus({x,z,y:world.terrainAt(x,z)});
      for(let i=0;i<80;i++)window.__step(1/60,[],false);
      const lanes=traffic.paths.filter(p=>p.residential);
      const cars=traffic.vehicles.filter(v=>v.active&&traffic.paths[v.lane].residential);
      results.push({x,z,slots:lanes.length,moving:cars.filter(v=>v.speed>1).length,
        misplaced:cars.filter(v=>Math.hypot(v.x-x,v.z-z)>260 || !Number.isFinite(v.speed)).length});
    }
    return {eligible:traffic.stats.neighbourhoodRoads,results};
  });
  console.log(local);
  if(errors.length || stats.onRoad || stats.inside || !stats.near || !stats.produce || !stats.books || !stats.bags || !stats.autos || !stats.boards.total ||
    !local.results.some(row=>row.moving) || local.results.some(row=>row.slots>10 || row.misplaced))process.exitCode=1;
}finally{await browser.close()}
