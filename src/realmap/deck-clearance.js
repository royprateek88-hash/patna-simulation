import { CW_IN, CW_OUT } from './data.js';

// The two JP Ganga Path carriageways are separate from street and ramp
// polylines. Reserve their complete swept width, including the shoulder.
// Use the same strips for distant boxes, tile geometry and collision records.
export function deckStrips(cws) {
  const strips = [];
  for (const c of cws) {
    let a, b;
    for (let i=0; i<c.n; i++) {
      const left=c.at(i,CW_IN-.65), right=c.at(i,CW_OUT+.65);
      if (i) strips.push([a.x,a.z,b.x,b.z,right.x,right.z,left.x,left.z]);
      a=left; b=right;
    }
  }
  return strips;
}

// Separating axes of a convex road quad and an axis-aligned footprint
// envelope. Include buildings spanning a lane even if all corners miss it.
function overlaps(q,x0,z0,x1,z1) {
  if (q.x1<x0 || q.z1<z0 || q.x0>x1 || q.z0>z1) return false;
  for (const [x,z,lo,hi] of q.axes) {
    if (x*(x<0?x1:x0)+z*(z<0?z1:z0)>hi ||
        x*(x<0?x0:x1)+z*(z<0?z0:z1)<lo) return false;
  }
  return true;
}

export function deckClearance(strips) {
  const grid=new Map(), cell=v=>Math.floor(v/32), key=(x,z)=>x*100003+z;
  for (const p of strips) {
    const xs=[p[0],p[2],p[4],p[6]], zs=[p[1],p[3],p[5],p[7]];
    const q={x0:Math.min(...xs),x1:Math.max(...xs),z0:Math.min(...zs),z1:Math.max(...zs),axes:[]};
    for (let i=0;i<4;i++) {
      const j=(i+1)%4, x=zs[j]-zs[i], z=xs[i]-xs[j];
      const values=xs.map((v,k)=>x*v+z*zs[k]);
      q.axes.push([x,z,Math.min(...values),Math.max(...values)]);
    }
    for(let i=cell(q.x0);i<=cell(q.x1);i++)for(let j=cell(q.z0);j<=cell(q.z1);j++){
      const k=key(i,j);
      if(!grid.has(k))grid.set(k,[]);
      grid.get(k).push(q);
    }
  }
  function blocked(x0,z0,x1=x0,z1=z0) {
    for(let i=cell(x0);i<=cell(x1);i++)for(let j=cell(z0);j<=cell(z1);j++){
      const list=grid.get(key(i,j));
      if(list)for(const q of list)if(overlaps(q,x0,z0,x1,z1))return true;
    }
    return false;
  }
  function keep(b) {
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
    for(const [x,z] of b.pts){
      x0=Math.min(x,x0);z0=Math.min(z,z0);x1=Math.max(x,x1);z1=Math.max(z,z1);
    }
    return !blocked(x0,z0,x1,z1);
  }
  function clearBoxes(records) {
    for(let i=0;i<records.length;i+=6) {
      if(records[i+4] && blocked(records[i]/10,records[i+1]/10,records[i+2]/10,records[i+3]/10))records[i+4]=0;
    }
  }
  return {blocked,keep,clearBoxes};
}
