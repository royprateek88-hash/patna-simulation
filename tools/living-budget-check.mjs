import assert from 'node:assert/strict';
import {FrameBudget,Job} from '../src/core/frame-budget.js';
import {ObstacleGrid} from '../src/core/obstacle-grid.js';
import {Navigation} from '../src/sim/navigation.js';

const b=new FrameBudget(), jobs=Object.values(Job);
const count=jobs.map(()=>0);
for(let i=0;i<120;i++) {
  b.begin(0,0); // Always overloaded, alternate 120 Hz draws and 60 Hz decisions.
  for(const id of jobs) if ((id<3 || i%2) && b.take(id)) count[id]++;
  assert.ok(b.take(Job.tile,true)); count[Job.tile]++;
  b.end();
}
assert.ok(count.every(n=>n>=10));
assert.ok(b.take(Job.upload));
b.begin(0,Infinity);
assert.ok(b.take(Job.routines));
assert.equal(b.take(Job.graph),false);
b.end();
b.begin(0,Infinity);
assert.ok(b.take(Job.graph));
b.end();

const grid=new ObstacleGrid();
const obs=Array.from({length:400},(_,i)=>({x:(i*313)%2000-1000,z:(i*193)%2000-1000,
  ...(i%2?{r:.5}:{dims:{W:2,L:i%4?16:102},convoy:true})}));
for(let i=0;i<3;i++){
  grid.begin(obs);
  for(let x=-995;x<995;x+=59) for(let z=-995;z<995;z+=41) {
    const hits=o=>Math.hypot(x-o.x,z-o.z)<=60+(o.dims?(o.dims.L+2)/2+1.33:.68);
    assert.deepEqual(grid.query(obs,x,z,60).filter(hits),obs.filter(hits));
  }
  grid.end();
  assert.equal(grid.query(obs,0,0,60),obs);
  assert.ok(grid.pool.length<=128 && grid.pool.every(cell=>!cell.length));
  obs.reverse();
}

const roads=[0,1,2].map(()=>({open:true,len:100}));
const nav=new Navigation({paths:roads});
const [a,c,d]=roads;
nav.links=new Map(roads.map(r=>[r,[]]));
nav.incoming.set(d,[{path:a,from:20,to:15},{path:c,from:40,to:50}]);
nav.incoming.set(a,[{path:d,from:38,to:8}]);
for(const goal of [14,15,17,40,49,50,99,49,16,14,0]){
  const r=nav.region(d,goal);
  assert.equal(r.has(a),goal>=15);
  assert.equal(r.has(c),goal>=50);
  assert.equal(r.get(d),goal>=15?Math.max(38,goal):goal);
}
assert.ok(nav.stats.regionHits);
console.log('PASS deferred work under overload, ordered obstacle candidates, portal thresholds and cycles');
