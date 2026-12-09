// Sample adjoining route edges in travel order so flyovers retain the incoming level.
import {launch,openPage} from './headless.mjs';
const {browser,context}=await launch();
try {
  const {page,errors}=await openPage(context,'?capture&loc=patna-junction&q=low');
  await page.waitForFunction(()=>window.__game,null,{timeout:120000});
  const rows=await page.evaluate(()=>{
    const w=window.__game.world,data=w.osm.cityRoutes;
    const routes=Object.entries(data.routes).map(([name,route])=>{
      let distance=0,missing=0,maxGrade=0,maxStep=0,previous,worst;
      for(let i=1;i<route.length;i++){
        const [id,way]=route[i],a=data.nodes[route[i-1][0]],b=data.nodes[id];
        const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
        const steps=Math.ceil(length/.5);
        for(let j=1;j<=steps;j++){
          const x=a[0]+dx*j/steps,z=a[1]+dz*j/steps;
          const h=w.heightAt(x,z,previous??w.deckAt(x,z));
          if(!Number.isFinite(h))throw Error('Invalid surface on OSM way '+way);
          if(w.offRoad(x,z))missing+=length/steps;
          if(previous!==undefined){
            const step=Math.abs(h-previous),grade=step/(length/steps);
            if(step>maxStep){
              maxStep=step;
              const link=w.bridges.linkIndex.query(x,z,previous,{});
              worst={way,x,z,from:previous,to:h,terrain:w.terrainAt(x,z),ground:w.groundAt(x,z),deck:w.deckAt(x,z,previous),link:link && [link.l.id,link.y,link.d,link.hw]};
            }
            maxGrade=Math.max(maxGrade,grade);
          }
          previous=h;
        }
        distance+=length;
      }
      return {name,edges:route.length-1,distance,missing,maxStep,maxGrade,worst};
    });
    for(const [direction,c] of w.cws.entries()){
      let missing=0,maxStep=0,maxGrade=0,prev;
      for(let i=0;i<c.n;i++){
        const x=c.x[i],z=c.z[i],designed=c.elevation(i);
        const h=w.heightAt(x,z,designed),len=i?Math.hypot(x-c.x[i-1],z-c.z[i-1]):0;
        if(!Number.isFinite(h))throw Error('Invalid carriageway elevation');
        if(w.offRoad(x,z))missing+=len;
        if(i && len){ maxStep=Math.max(maxStep,Math.abs(h-prev));maxGrade=Math.max(maxGrade,Math.abs(h-prev)/len); }
        prev=h;
      }
      routes.push({name:direction?'Ganga Path westbound':'Ganga Path eastbound',edges:c.n-1,distance:c.len,missing,maxStep,maxGrade});
    }
    return routes;
  });
  for(const row of rows)console.log(JSON.stringify(row));
  if(errors.length)console.error(errors);
  if(errors.length || rows.some(r=>r.missing>0 || (r.name.startsWith('Ganga Path') ? r.maxGrade>.15 : r.maxStep>.25)))process.exitCode=1;
}finally{await browser.close()}
