import { SpatialGrid } from './city.js';

// Commercial character, not a catalogue of individual businesses. Limit each
// corridor to its own frontages and the first row of intersecting lanes.
export function trade(name='',x,z) {
  if (/flyover|underpass|overbridge/i.test(name)) return;
  if (/^ashok raj\s*path/i.test(name) && z>850 && z<3450)
    return z>1580 && z<2210 ? 'medical' : 'books';
  if (/govind mitra|kankarbagh|bhootnath|kurji/i.test(name)) return 'medical';
  if (/nala road/i.test(name)) return 'furniture';
  if (/boring|patliputra colony/i.test(name)) return 'tuition';
  if (/station road|fraser road|buddha marg/i.test(name)) return 'travel';
  if (/exhibition road|dak bung|rajendra path|bailey road/i.test(name)) return 'mobile';
  if (/khazanchi|khajanchi|rajendra nagar main/i.test(name)) return 'books';
}

export function frontageIndex(streets, pois = []) {
  const shops = new SpatialGrid(32);
  const types = new Map(Object.entries({
    pharmacy:'medical', clinic:'medical', books:'books', furniture:'furniture',
    mobile_phone:'mobile', electronics:'mobile', travel_agency:'travel',
  }));
  for (const {x,z,v} of pois) {
    if (types.has(v)) shops.addBox(x,z,x,z,{x,z,role:types.get(v)});
  }
  const grid = new SpatialGrid(64), near = new Set();
  for (const {pts,name,br} of streets || []) {
    if (br || !name) continue;
    for (let i=1;i<pts.length;i++) {
      const [x,z]=pts[i-1], [u,v]=pts[i], dx=u-x, dz=v-z;
      const len2=dx*dx+dz*dz;
      if (!len2 || !trade(name,(x+u)/2,(z+v)/2)) continue;
      grid.addBox(Math.min(x,u),Math.min(z,v),Math.max(x,u),Math.max(z,v),{x,z,dx,dz,len2,name});
    }
  }
  return (x,z)=>{
    near.clear();
    let best=12**2, result;
    for (const p of shops.around(x,z,12,near)) {
      const d=(x-p.x)**2+(z-p.z)**2;
      if (d<best) { best=d; result=p.role; }
    }
    if (result) return result;
    near.clear();
    best=38**2;
    for (const seg of grid.around(x,z,38,near)) {
      const a=x-seg.x, b=z-seg.z;
      const t=Math.max(0,Math.min(1,(a*seg.dx+b*seg.dz)/seg.len2));
      const d=(a-t*seg.dx)**2+(b-t*seg.dz)**2;
      if (d<best) { best=d; result=trade(seg.name,x,z); }
    }
    return result;
  };
}
