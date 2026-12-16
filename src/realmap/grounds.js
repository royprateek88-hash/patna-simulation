// Apply the mapped green spaces to the shared 8 m raster before terrain,
// skyline and street workers sample it. Preserve river beds and ponds.
export function applyGrounds(land, grounds) {
  const {w,h,cell,x0,z0,data}=land;
  let changed=0;
  for (const [,kind,ring] of grounds) {
    const cls = ['pitch','stadium','playground'].includes(kind) ? 5 : 4;
    const xs=ring.map(p=>p[0]);
    const last=Math.min(h-1,Math.floor((Math.max(...xs)-x0)/cell));
    for (let row=Math.max(0,Math.floor((Math.min(...xs)-x0)/cell));row<=last;row++) {
      const x=x0+(row+.5)*cell, cuts=[];
      for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
        const [a,b]=ring[j], [c,d]=ring[i];
        if ((a>x)!==(c>x)) cuts.push(b+(d-b)*(x-a)/(c-a));
      }
      cuts.sort((a,b)=>a-b);
      for (let i=1;i<cuts.length;i+=2) {
        const start=Math.max(0,Math.ceil((cuts[i-1]-z0)/cell-.5));
        for (let col=start; col<w && z0+(col+.5)*cell<cuts[i]; col++) {
          const k=(h-1-row)*w+col;
          if (data[k]===1 || data[k]===2 || data[k]===5 || data[k]===cls) continue;
          data[k]=cls; changed++;
        }
      }
    }
  }
  return changed;
}
