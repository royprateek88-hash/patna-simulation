// Cheap regression checks for the spatial shortcuts. Compare with a full
// scan across cell boundaries, negative coordinates and separated decks.
import assert from 'node:assert/strict';
import { RoadIndex } from '../src/realmap/data.js';
import { circleFootprint, separatePedestrian } from '../src/core/collision.js';

const roads = [-1, 1].map(side => {
  const n = 125;
  const x = Array.from({length:n}, (_,i)=> (i-62)*5);
  const z = x.map(v=>Math.sin(v/82)*41+side*6);
  return {n,x,z,nx:x.map(()=>0),nz:x.map(()=>1),tx:x.map(()=>1),tz:x.map(()=>0)};
});
let probes = 0;
for (const cell of [12,24,48]) {
  const index = new RoadIndex(roads,cell);
  for (const radius of [23,28,36,cell*2,cell*2+.001]) {
    for (let j=-12; j<=12; j++) for (let k=-8; k<=8; k++) {
      const x=j*cell+.0001, z=k*cell-.0001;
      const only=(Math.abs(j+k)%3)-1;
      const hit=index.query(x,z,radius,only);
      let nearest=radius**2;
      for (const [id,c] of roads.entries()) if (only<0 || id===only) {
        for (let i=0; i<c.n; i++) nearest=Math.min(nearest,(c.x[i]-x)**2+(c.z[i]-z)**2);
      }
      assert.equal(hit?.d ?? radius,Math.sqrt(nearest));
      probes++;
    }
  }
}
const wall=[[-2,-1],[2,-1],[2,1],[-2,1],[-2,-1]];
for (const points of [wall,wall.slice().reverse()]) {
  assert.equal(circleFootprint(2.5,0,.5,points),null);
  for (const x of [1.9,2,2.1]) {
    const push = circleFootprint(x,0,.5,points);
    assert.ok(Math.abs(push.x+x-2.5)<1e-8 && Math.abs(push.z)<1e-8);
  }
}
const car={x:0,y:0,z:0,yaw:0,dims:{W:2,L:4,H:1.6}};
const person={x:1.1,y:5,z:0,yaw:0};
assert.equal(separatePedestrian(person,[car],.4),false);
person.y=0;
assert.ok(separatePedestrian(person,[car],.4) && person.x>=1.4);
Object.assign(person,{x:0,z:3,fall:1});
assert.ok(separatePedestrian(person,[car],.4) && person.z>3.6);
console.log('PASS',probes,'road samples, wall contact, standing and fallen pedestrians, grade separation');
