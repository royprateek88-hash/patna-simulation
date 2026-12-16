// Bihar CMO release 284, 11 June 2025. Upper toward Science College,
// lower toward BN College. Reuse the baked survey lines for the ramps.
// The lower line was split into two surface records and a 7 m bridge stub.
export function joinRajpath(streets, bridges) {
  const upper = bridges.find(b => b.id === 28736903);
  const lower = bridges.find(b => b.id === 1497917714);
  if (!upper || !lower || lower.p.length !== 4) return;
  const ways = [];
  for (const row of streets) {
    if (row[1] || row[3] !== 'Ashok Raj Path') continue;
    const flat = row[2], p = [];
    let x = 0, z = 0;
    for (let i=0; i<flat.length; i+=2) {
      x += flat[i]; z += flat[i+1];
      p.push(x/10,z/10);
    }
    ways.push({row,p});
  }
  const before = ways.find(({p}) => p.at(-2) === lower.p[0] && p.at(-1) === lower.p[1]);
  const after = ways.find(({p}) => p[0] === lower.p[2] && p[1] === lower.p[3]);
  if (!before || !after || before.p[0] !== -193.4 || after.p.at(-1) !== 1110.2) return;
  before.row[1] = after.row[1] = 1;
  lower.p = stackReturn(upper.p,[...before.p, ...after.p]);
  // The original ends are now internal nodes. Keep them out of ramp matching.
  lower.ends = ['rajpath-college','rajpath-bn'];
  lower.nodes = [...lower.ends, ...lower.nodes];
  upper.layer = 2;
  upper.tier = 2;
  lower.tier = 1;
}

// The baked ways have a lateral offset of several metres. Use a common
// centreline on the elevated run, easing apart over the two approach ramps.
// Both records are monotone in easting. Include the bends of both ways.
function stackReturn(upper,lower) {
  const at=(p,z)=>{
    for(let i=3;i<p.length;i+=2){
      const a=p[i-2],b=p[i];
      if((z-a)*(z-b)<=0 && a!==b)return p[i-3]+(p[i-1]-p[i-3])*(z-a)/(b-a);
    }
  };
  const eastings=new Set([1150,1190,1230,1280,1320,2380,2430,2480,2530,2570]);
  for(const p of [lower,upper])for(let i=1;i<p.length;i+=2){
    if(p===lower || (p[i]>lower.at(-1) && p[i]<lower[1]))eastings.add(p[i]);
  }
  const result=[];
  for(const z of [...eastings].sort((a,b)=>b-a)){
    const t=Math.max(0,Math.min(1,(z-1150)/170,(2570-z)/190));
    const x=at(lower,z);
    result.push(x+(at(upper,z)-x)*t*t*(3-2*t),z);
  }
  return result;
}
