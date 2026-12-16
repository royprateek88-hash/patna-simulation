// Offline diagnosis in the browser. Never insert an edge based only on distance.
export function audit(traffic,nav,network,incoming) {
  const grid=new Map(), key=(x,z)=>Math.floor(x/12)*100003+Math.floor(z/12);
  const isolated=[];
  for(const [p,id] of nav.index) {
    if(!p.open || !p.x) continue;
    for(let k=0;k<p.n;k+=2) {
      const cell=key(p.x[k],p.z[k]);
      if(!grid.has(cell)) grid.set(cell,[]);
      grid.get(cell).push(id,k);
    }
  }
  for(const [p,edges] of network) {
    if(edges.length || incoming.has(p)) continue;
    const i=nav.index.get(p), evidence={};
    const save=(reason,d,j,k,n,dy,cos)=>{
      if(!evidence[reason] || evidence[reason].distance>d) evidence[reason]={
        distance:+d.toFixed(3),other:j,s:k*p.spacing,otherS:n*traffic.paths[j].spacing,
        heightDelta:+dy.toFixed(2),headingCos:+cos.toFixed(3)};
    };
    for(let k=0;k<p.n;k+=2) {
      const x=p.x[k],z=p.z[k],cell=key(x,z);
      for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++) {
        const list=grid.get(cell+100003*a+b);
        if(!list) continue;
        for(let h=0;h<list.length;h+=2) {
          const j=list[h],n=list[h+1],q=traffic.paths[j];
          if(i===j) continue;
          const d=Math.hypot(x-q.x[n],z-q.z[n]);
          if(d>12) continue;
          const dy=Math.abs(p.y[k]-q.y[n]),cos=Math.cos(p.yaw[k]-q.yaw[n]);
          const joins=k>=8 && n<q.n-9 || n>=8 && k<p.n-9;
          const reason=dy>.9?'grade':q.bikesOnly?'restricted':cos<-.34?'opposing':
            p.parallel && p.parallel===q.parallel?'sameCarriageway':
            d>3.4?'gap':!joins?'short':
            cos>.96 && d>1.1?'parallel':'candidate';
          save(reason,d,j,k,n,dy,cos);
        }
      }
    }
    const reasons=Object.keys(evidence);
    const category=evidence.candidate?'possible incorrect disconnection':
      !reasons.length?'isolated in mapped lane set':
      evidence.gap || evidence.short || evidence.parallel?'missing connectivity':'restricted by direction, class or grade';
    isolated.push({id:i,name:p.name,metres:p.len,category,evidence});
  }
  return isolated;
}
