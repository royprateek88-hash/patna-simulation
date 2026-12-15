import { boundary } from './maidan-survey.js';

export const edges = [];
export let perimeter = 0;
for (let i=0;i<boundary.length;i++) {
  const [x,z]=boundary[i], [bx,bz]=boundary[(i+1)%boundary.length];
  const length=Math.hypot(bx-x,bz-z);
  edges.push({x,z,u:(bx-x)/length,v:(bz-z)/length,length,start:perimeter});
  perimeter+=length;
}
export const along = (e,t) => [e.x+t*e.u,e.z+t*e.v];
// Snap the approaches to the boundary. The east gate has a surveyed number.
export const gates = [[-195,185],[-92,222],[-46,339],[-94.5,560.2],[-119,674],[-184,786],
  [-358.3,838.5],[-508,793],[-544,612],[-484,449],[-460,388],[-397,263],[-300,184]].map(([x,z])=>{
  let best=Infinity, gate;
  for (const e of edges) {
    const t=Math.min(e.length,Math.max(0,(x-e.x)*e.u+(z-e.z)*e.v));
    const [a,b]=along(e,t), d=Math.hypot(x-a,z-b);
    if (d<best) { best=d; gate={x:a,z:b,u:e.u,v:e.v,s:e.start+t}; }
  }
  return gate;
});
export const nearGate = (x,z) => x > -585 && x < -15 && z > 145 && z < 870 && gates.some(g => Math.abs((x-g.x)*g.u+(z-g.z)*g.v)<7 && Math.hypot(x-g.x,z-g.z)<26);
