// Test the live district, not just the source polygon.
import assert from 'node:assert/strict';
import { launch,openPage } from './headless.mjs';

const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&intro=0&loc=patna-junction&q=low&hour=10&traffic=20');
  await page.waitForFunction(()=>window.__step,null,{timeout:120000});
  const result=await page.evaluate(async()=>{
    const {boundary}=await import('/src/realmap/maidan-survey.js');
    const {circleOBB}=await import('/src/core/collision.js');
    const game=window.__game, w=game.world;
    const area=boundary.reduce((sum,[x,z],i)=>{
      const [u,v]=boundary[(i+1)%boundary.length];
      return sum+x*v-z*u;
    },0)/2;
    const {gates,paths,perimeter}=w.maidanInfo;
    game.setSceneryFocus({x:-300,y:-10,z:510});
    game.camera.position.set(-675,245,512); game.camera.lookAt(-300,0,512);
    const until=performance.now()+30000;
    while (!gates.every(([x,z])=>w.streetTiles.readyAt(x,z)) && performance.now()<until) {
      game.draw(); await new Promise(requestAnimationFrame);
    }
    const {gates:approaches}=await import('/src/realmap/maidan-gates.js');
    for (const [index,[x,z]] of gates.entries()) {
      const {u,v}=approaches[index];
      for (const depth of [0,2,4]) for (const offset of [-3,0,3]) {
        const a=x-depth*v+offset*u,b=z+depth*u+offset*v;
        if(w.near(b).some(o=>o.maidan && circleOBB(a,b,.55,o,undefined,-10)))
          throw Error('Narrow gate '+(index+1));
      }
      for(const side of [-1,1]) {
        const a=x+side*4.29*u-2*v,b=z+side*4.29*v+2*u;
        if(!w.near(b).some(o=>circleOBB(a,b,.18,o,undefined,-10)))
          throw Error('Missing open gate leaf '+(index+1));
      }
      if (!w.streetTiles.readyAt(x,z)) throw Error('Missing ground tile '+[x,z]);
      if (w.near(z).some(o=>circleOBB(x,z,.45,o,undefined,-10)) || w.bounds(x,z,.45,true,x,-10))
        throw Error('Gate obstructed '+[x,z]);
    }
    for (const [x,z] of [[-213.6,530.9],[-270.1,516.2],[-180.4,372.8],[-369.2,488.6]]) {
      if (!w.maidanTrail(x,z) || Math.abs(w.walkAt(x,z,-10)+9.83)>.01 || Math.abs(w.heightAt(x,z,-10)+9.83)>.01)
        throw Error('Missing track surface '+[x,z]);
    }
    const {MAIDAN_FRONTS, LANDMARK_MODELS}=await import('/src/realmap/landmark-patch.js');
    const complex=LANDMARK_MODELS.filter(l=>l.id.startsWith('biscomaun'));
    if(complex.length!==2) throw Error('Missing Biscomaun block');
    for (const L of [...MAIDAN_FRONTS,...complex]) {
      if(w.landmarkAt(L.x,L.z)?.id!==L.id) throw Error('Missing '+L.n);
      const solid=(x,z)=>w.near(z).some(o=>circleOBB(x,z,.2,o,undefined,-10));
      if(!solid(L.x,L.z)) throw Error('No collision at '+L.n);
    }
    const {facade,floorHeight,arcade,drum,restaurant}=w.biscomaun;
    facade.geometry.computeBoundingBox();
    const {min,max}=facade.geometry.boundingBox;
    const rows=(max.y-min.y)/floorHeight;
    if (Math.abs(rows+3-18)>.001 || !(max.y<arcade && arcade<drum && drum<restaurant))
      throw Error('Restaurant must be on floor 18 above the arcade and drum');
    // Two surveyed roof outlines almost meet above this drive-through.
    for (let i=0;i<=12;i++) {
      const x=-317+i, z=99.42+i*.245;
      if(w.near(z).some(o=>circleOBB(x,z,1.1,o,undefined,-10)))
        throw Error('Biscomaun service road obstructed '+[x,z]);
    }
    const hits=[];
    for (const road of w.streets) {
      if (road.br || road.cls>=5) continue;
      for(let i=1;i<road.pts.length;i++) {
        const [x,z]=road.pts[i-1],[u,v]=road.pts[i];
        if(x< -780 || x>100 || z<0 || z>1100) continue;
        const n=Math.ceil(Math.hypot(x-u,z-v));
        for(let j=0;j<n;j++) {
          const a=x+(u-x)*j/n,b=z+(v-z)*j/n;
          if(w.near(b).some(o=>o.maidan && circleOBB(a,b,1,o,undefined,-10))) {
            hits.push([road.name,a,b]);break;
          }
        }
      }
    }
    if(hits.length) throw Error('Road occupied '+JSON.stringify(hits.slice(0,10)));
    game.draw();
    return {area,frontages:MAIDAN_FRONTS.length,perimeter,paths,gates:gates.length,trees:w.stats.gandhiMaidanTrees,
      zone:w.zoneAt(520,-298),grounds:w.osm.grounds.length,cells:w.stats.groundCells};
  });
  console.log(result);
  assert.ok(Math.abs(result.area-248421)<1);
  assert.ok(Math.abs(result.perimeter-1874.83)<.1);
  assert.equal(result.zone,'Gandhi Maidan');
  assert.equal(result.paths,14);
  assert.equal(result.gates,13);
  assert.equal(result.frontages,6);
  assert.ok(result.grounds>=250 && result.cells>0 && result.trees>180);
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
