// Cheap regression checks for the spatial shortcuts. Compare with a full
// scan across cell boundaries, negative coordinates and separated decks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { platformIndex } from '../src/locations/patna-junction/platform-index.js';
import { RoadIndex } from '../src/realmap/data.js';
import { circleFootprint, PavementGrid, separatePedestrian } from '../src/core/collision.js';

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

// Include the actual railway outlines, edge hits and exact band boundaries.
const rail = JSON.parse(readFileSync(new URL('../assets/locations/patna-junction/rail.json', import.meta.url)));
const platforms = rail.platforms.map(({p}) => {
  const poly = [], xs = [], zs = [];
  for (let i=0; i<p.length; i+=2) {
    poly.push([p[i],p[i+1]]);
    xs.push(p[i]); zs.push(p[i+1]);
  }
  return {poly, bb:[Math.min(...xs),Math.max(...xs),Math.min(...zs),Math.max(...zs)]};
});
const platformAt = platformIndex(platforms);
let checks = 0;
function probe(x,z) {
  const full = platforms.find(({poly}) => {
    let inside = false;
    for (let i=0, j=poly.length-1; i<poly.length; j=i++) {
      const [a,b] = poly[i], [c,d] = poly[j];
      if ((b>z)!==(d>z) && x < (c-a)*(z-b)/(d-b)+a) inside = !inside;
    }
    return inside;
  });
  assert.equal(platformAt(x,z),full ?? null);
  checks++;
}
for (const {poly} of platforms) for (const [x,z] of poly) {
  probe(x,z); probe(x-1e-8,z); probe(x+1e-8,z);
}
for (let z=-500; z<=500; z+=4) for (let x=-200; x<=200; x+=2) probe(x,z);
console.log('PASS',checks,'platform queries');

const grid = new PavementGrid();
let clear = 0, contacts = 0;
for (const focus of [{x:0,z:0},{x:-3124.22,z:193.8},{x:1911,z:-643}]) {
  const cars = [-257,-84,-2,0,4,32,255,259].map((dx,i) => ({
    x:focus.x+dx, z:focus.z+dx%3, y:i%3===1 ? 5 : 0, yaw:i*.41, dims:{W:2,L:i%2 ? 12 : 4,H:2},
  }));
  const parked = cars.slice(5), moving = cars.slice(0,5);
  grid.rebuild(focus, {near:()=>moving}, parked);
  for (let i=-264; i<=264; i+=.5) for (let j=-9; j<=9; j++) {
    const p={x:focus.x+i,z:focus.z+j,y:0,yaw:i,fall:j%2 ? 1 : 0}, ref={...p};
    const hit=separatePedestrian(ref,cars,.46);
    if (!grid.mayOverlap(p)) clear++;
    else separatePedestrian(p,cars,.46);
    if (hit) contacts++;
    assert.deepEqual(p,ref);
  }
}
assert.ok(clear > 40000 && contacts > 100);
console.log('PASS',clear,'clear patches,',contacts,'contacts with identical resolution');
