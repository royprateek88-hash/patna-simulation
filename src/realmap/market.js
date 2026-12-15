import * as THREE from 'three';
import { box, cyl, merge, paint, rng } from '../core/geo.js';
import { cityFrame } from '../locations/geography.js';
import { streetWidth } from './network.js';

// Approximate Bari Path market frontage. Individual counters are procedural.
const centre = cityFrame.project(25.6150795, 85.1525939);
export const inBazaar = (x,z) => (x-centre.x)**2 + (z-centre.z)**2 < 190**2;

// Static props are placed before detailed districts arrive. Check the full
// footprint raster as well as skyline boxes, which omit some irregular corners.
export function frontageBlocked(world, x, z, pad) {
  if (world.containsBuilding?.(x, z, pad)) return true;
  const { frontage, land } = world.osm;
  if (!frontage) return false;
  const width = land.w * 4, height = land.h * 4, size = land.cell / 4;
  const col = (z - land.z0) / size, row = (land.x1 - x) / size, r = pad / size;
  for (let i = Math.max(0, Math.floor(row-r)); i < height && i <= row+r; i++)
    for (let j = Math.max(0, Math.floor(col-r)); j < width && j <= col+r; j++) {
      const k = i * width + j;
      if (frontage[k >>> 3] & (1 << (k & 7))) return true;
    }
  return false;
}

export function marketSpawn(world) {
  let score=Infinity, pose=null;
  for (const road of world.streets) {
    if (road.br || road.cls>2) continue;
    for (let i=1;i<road.pts.length;i++) {
      const [x,z]=road.pts[i-1], [bx,bz]=road.pts[i];
      if (!inBazaar(x,z) && !inBazaar(bx,bz)) continue;
      const len=Math.hypot(bx-x,bz-z);
      if (len<26) continue;
      const dir=road.ow===-1?-1:1;
      const yaw=Math.atan2(dir*(bx-x),dir*(bz-z));
      const t=THREE.MathUtils.clamp(((centre.x-x)*(bx-x)+(centre.z-z)*(bz-z))/(len*len),10/len,1-10/len);
      const px=x+(bx-x)*t+1.6*Math.cos(yaw), pz=z+(bz-z)*t-1.6*Math.sin(yaw);
      const d=Math.hypot(px-centre.x,pz-centre.z), y=world.terrainAt(px,pz);
      if(d>=score || world.bounds(px,pz,1.2,false,px,y)) continue;
      score=d;
      pose={x:px,y:y+.05,z:pz,yaw};
    }
  }
  return pose;
}

export function marketRoads(world, frontages) {
  const roads = new Set(frontages);
  for (const road of world.streets) {
    if (road.br || road.cls > 4) continue;
    if (road.pts.some(([x,z]) => inBazaar(x,z)) ||
        /station road|nala road|bhootnath|khazanchi|market road|guru govind path|bari path|patliputra colony|kurji road/i.test(road.name || '')) roads.add(road);
  }
  return [...roads];
}

function counter(model, variant, low) {
  const parts = [], R = rng(213 + variant);
  const add = (g,c) => parts.push(paint(g,c));
  const cloth = [0x99313c,0xd78b29,0x306a86,0xa83365,0x3b8372,0xe6d8ae,0x494080];
  const pick = () => cloth[Math.floor(R()*cloth.length)];
  const steel = 0x595750;
  // Pleated hanging cloth with a scalloped hem and a contrasting woven border.
  const drape = (x, top, z, w, h, color) => {
    const folds = Math.max(3,Math.round(w*10)), n=folds*(low?3:6);
    const g = new THREE.PlaneGeometry(w,h,n,5);
    const pos=g.attributes.position;
    const base=new THREE.Color(color), gold=new THREE.Color(0xe8b761);
    for(let i=0;i<pos.count;i++){
      const u=(i%(n+1))/n, row=Math.floor(i/(n+1));
      const wave=Math.sin(u*folds*6.283), t=[0,.48,.85,.89,.955,1][row];
      pos.setXYZ(i,x+.025*wave*(.48+t),top-h*t+.019*wave*t,z+(u-.5)*w);
    }
    g.computeVertexNormals();
    const flat=paint(g,base), c=flat.attributes.color;
    for(let j=0;j<c.count;j++){
      const row=Math.floor(j/(n*6));
      if(row===2 || row===4)c.setXYZ(j,gold.r,gold.g,gold.b);
    }
    parts.push(flat);
  };
  // Local -X faces the street. The long dimension runs along the pavement.
  for (const x of [-.42,.42]) for (const z of [-.96,.96])
    add(box(.045,2.42,.045,x,1.14,z),steel);
  add(box(1.12,.09,2.12,0,.78,0),0x62472d);
  const skirt=pick();
  add(box(1.04,.61,2.1,0,.46,0),skirt);
  drape(-.57,.79,0,2.1,.69,skirt);
  add(box(1.13,.04,2.12,0,.21,0),0xe2c694);
  const roof = pick();
  for (let i=0;i<8;i++) {
    const z = (i-3.5)*.3, c = i%2 ? roof : 0xe1d2aa;
    add(box(1.53,.04,.302).rotateZ(.14).translate(0,2.34,z),c);
    add(box(.03,.19,.302,-.74,2.14,z),c);
  }
  if (model==='books') {
    // Paper edges, offset covers and upright exam guides on the rear shelf.
    for (let j=0;j<2;j++) {
      const y=.85+j*.48;
      add(box(.32,.038,2.04,.34,y,0),steel);
      for (let i=0;i<21;i++) {
        const h=.27+.15*R(), z=(i-10)*.094;
        add(box(.25,h,.087,.32,y+.02+h/2,z),pick());
        if (!low) add(box(.01,.034,.073,.19,y+h-.06,z),0xeedbad);
      }
    }
    for(let i=0;i<5;i++)for(let j=0,n=2+Math.floor(R()*4);j<n;j++){
      const z=(i-2)*.38,y=.85+j*.058;
      add(box(.45,.05,.31,-.24,y,z),0xf5eacc);
      add(box(.46,.009,.32,-.24,y+.027,z),pick());
    }
  } else if(model==='bags'){
    for(let i=0;i<4;i++){
      const z=(i-1.5)*.5,h=.5+.24*R();
      add(box(.34,h,.45,-.17,.83+h/2,z),pick());
      add(box(.13,.055,.21,-.17,.87+h,z),0x2f2c28);
      for(const side of [-1,1]) add(box(.018,h,.036,-.35,.83+h/2,z+side*.12),0x443934);
    }
  } else if (model==='cloth') {
    for (let i=0;i<7;i++) {
      const z = (i-3)*.27, h = .65 + R()*.49;
      drape(.35,2.2,z,.26,h,pick());
    }
    for (let i=0;i<5;i++) for (let j=0,n=3+Math.floor(R()*5);j<n;j++) {
      const z=(i-2)*.395+(R()-.5)*.035, y=.852+j*.058;
      add(box(.64,.055,.39,-.19,y,z,(R()-.5)*.09),pick());
      if (!low) add(box(.012,.043,.022,-.514,y,z+.12),0xf1cb79);
    }
  } else {
    for (let i=0;i<4;i++) {
      const z = (i-1.5)*.5;
      add(cyl(.25,.18,.17,12,-.18,.91,z),0xa87b42);
      const hue=[0xd4462d,0x699238,0xd89625,0x7a3943][(i+variant)%4];
      for (let j=0;j<(low?7:15);j++) {
        const r=.17*Math.sqrt(j/15), a=j*2.4;
        add(new THREE.IcosahedronGeometry(.077,0).translate(-.18+r*Math.cos(a),1.1-r*.63,z+r*Math.sin(a)),hue);
      }
    }
    for (let i=0;i<3;i++) add(box(.33,.14,.55,.27,.89+i*.15,.5),0x33594a);
  }
  return merge(parts);
}

export function installMarket(scene,W,spots,quality) {
  const R = rng(801);
  const material = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.84});
  W.marketStalls = [];
  W.osm.poi.places.push({ ...centre, n:'Hathwa Market', k:'marketplace' });
  for (const model of ['cloth','produce','books','bags']) for (let v=0;v<3;v++) {
    const group = spots.filter(st => st.model === model && st.variant === v);
    if (!group.length) continue;
    const mesh = new THREE.InstancedMesh(counter(model,v,quality.low),material,group.length);
    const m = new THREE.Matrix4();
    group.forEach((st,i) => {
      m.makeRotationY(st.th + (st.side < 0 ? Math.PI : 0));
      mesh.setMatrixAt(i,m.setPosition(st.x,st.y,st.z));
      mesh.setColorAt(i,new THREE.Color().setScalar(.75+.25*R()));
    });
    mesh.receiveShadow = true;
    mesh.castShadow = !quality.low;
    mesh.name = 'Patna stall ' + model;
    scene.add(mesh);
    W.sceneryRow([mesh],group.map(st=>new THREE.Vector3(st.x,st.y+1,st.z)),quality.low?85:145);
    W.marketStalls.push(...group);
  }
}

export function addTextiles(W,roads,spots,quality) {
  let count=0;
  for (const road of roads) for (let i=1;i<road.pts.length;i++) {
    const [ax,az]=road.pts[i-1], [bx,bz]=road.pts[i];
    if (!inBazaar(ax,az) && !inBazaar(bx,bz)) continue;
    const length=Math.hypot(bx-ax,bz-az), dx=(bx-ax)/length, dz=(bz-az)/length;
    for (let s=4;s<length-3;s+=quality.low?18:9) for (const side of [-1,1]) {
      const distance=streetWidth(road)/2+2.15;
      const x=ax+dx*s+dz*side*distance, z=az+dz*s-dx*side*distance;
      if (!inBazaar(x,z) || W.streetCls(x,z,1.45)>=0 || frontageBlocked(W,x,z,1.35)
          || W.overheadAt(x,z)!=null || W.landClassAt(x,z)===1 ||
          spots.some(st=>(st.x-x)**2+(st.z-z)**2<4.5**2)) continue;
      const y=W.terrainAt(x,z);
      if (W.trafficSurfaceAt(x,z,y,.7) || W.bounds(x,z,.85,true,x,y)) continue;
      spots.push({ x,z,y:y+(road.cls <= 2 ? .14 : .025),dx,dz,side,th:Math.atan2(dx,dz),
        kind:'street',model:'cloth',label:'TEXTILES',variant:count++%3 });
      if (count >= (quality.low?20:45)) return;
    }
  }
}
