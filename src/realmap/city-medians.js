import * as THREE from 'three';
import { SpatialGrid } from './city.js';
import { streetWidth } from './network.js';
import { jerseyBarrierMeshes } from '../world/jersey-barrier.js';

// Fit the separator between mapped pairs, rather than putting a wall on a
// two-way centreline. In left-hand traffic the median is on the driver's right.
export function cityMedians(world) {
  const index=new SpatialGrid(40), candidates=[], nearby=new Set();
  const strips=[], barrierPlacements=[];
  for(const road of world.streets){
    if(road.br)continue;
    const pts=road.ow===-1?road.pts.slice().reverse():road.pts;
    for(let i=1;i<pts.length;i++){
      const [x,z]=pts[i-1],[u,v]=pts[i],len=Math.hypot(u-x,v-z);
      if(len<.1)continue;
      const seg={x,z,tx:(u-x)/len,tz:(v-z)/len,len,road,half:streetWidth(road)/2};
      index.addBox(Math.min(x,u),Math.min(z,v),Math.max(x,u),Math.max(z,v),seg);
      if(road.ow && road.cls<=1 && !road.crossSection && !/flyover|bridge|underpass|atal path/i.test(road.name||'')){
        seg.main=true;
        if(seg.tx>0 || (seg.tx===0 && seg.tz>0))candidates.push(seg);
      }
    }
  }
  function medianAt(s,t){
    const x=s.x+t*s.tx,z=s.z+t*s.tz;
    nearby.clear();index.around(x,z,26,nearby);
    let best=Infinity, pair;
    for(const b of nearby){
      if(!b.main || b.road===s.road || b.road.cls!==s.road.cls || s.tx*b.tx+s.tz*b.tz>-.975)continue;
      if(s.road.name && b.road.name && s.road.name!==b.road.name)continue;
      const along=(x-b.x)*b.tx+(z-b.z)*b.tz;
      if(along<-.3 || along>b.len+.3)continue;
      const dx=b.x+b.tx*along-x,dz=b.z+b.tz*along-z;
      const distance=-s.tz*dx+s.tx*dz, gap=distance-s.half-b.half;
      if(distance>=best || gap>4.5 || gap<-.8 || distance<8.6)continue;
      best=distance;pair=b;
    }
    if(!pair)return;
    const off=(best+s.half-pair.half)*.5;
    const px=x-s.tz*off,pz=z+s.tx*off, y=world.terrainAt(px,pz);
    // Leave junctions, ramps, marked cross streets and service accesses open.
    for(const b of nearby){
      if(b.road===s.road || b.road===pair.road)continue;
      const dx=px-b.x,dz=pz-b.z;
      const a=Math.max(0,Math.min(b.len,dx*b.tx+dz*b.tz));
      const buffer=Math.abs(b.tx*s.tx+b.tz*s.tz)>.94?.38:3;
      if((dx-a*b.tx)**2+(dz-a*b.tz)**2<(b.half+buffer)**2)return;
    }
    if(world.trafficSurfaceAt(px,pz,y,.8)||world.containsBuilding?.(px,pz,.55)||
       world.overheadAt(px,pz)!=null||world.landClassAt(px,pz)===1)return;
    return [px,y,pz];
  }
  const walls=new SpatialGrid(15), check=new Set();
  for(const s of candidates){
    const n=Math.ceil(s.len/1.25);
    let last=null,run=[];
    const finish=()=>{
      if(run.length>=6){
        const strip={name:s.road.name||'Arterial',points:run};
        strips.push(strip);
        // Group adjacent straight blocks for collision and broad-phase lookup.
        for(let i=0;i<run.length-1;i+=4){
          const [ax,ay,az]=run[i],[bx,by,bz]=run[Math.min(i+4,run.length-1)];
          const wall=world.addOBB((ax+bx)/2,(az+bz)/2,.31,Math.hypot(bx-ax,bz-az)*.5,Math.atan2(bx-ax,bz-az));
          walls.addBox(wall.x-5,wall.z-5,wall.x+5,wall.z+5,wall);
          wall.divider=true; wall.top=Math.max(ay,by)+.98;
        }
        let along=0,next=1;
        for(let j=1;j<run.length;j++){
          const a=run[j-1],b=run[j],length=Math.hypot(b[0]-a[0],b[2]-a[2]);
          while(next<along+length){
            const t=(next-along)/(length||1),x=THREE.MathUtils.lerp(a[0],b[0],t),z=THREE.MathUtils.lerp(a[2],b[2],t);
            barrierPlacements.push({x,y:THREE.MathUtils.lerp(a[1],b[1],t)+.02,z,yaw:Math.atan2(b[0]-a[0],b[2]-a[2]),scaleX:.5/.62});
            next+=2;
          }
          along+=length;
        }
      }
      run=[];
    };
    for(let i=0;i<=n;i++){
      const p=medianAt(s,i*s.len/n);
      if(!p || (last && Math.hypot(p[0]-last[0],p[2]-last[2])>1.5))finish();
      if(p)run.push(p);
      last=p;
    }
    finish();
  }
  const barrierMeshes=jerseyBarrierMeshes(barrierPlacements,'whiteBlack');
  function contains(x,z){
    check.clear();
    for(const o of walls.around(x,z,0,check)){
      const dx=x-o.x,dz=z-o.z;
      if(Math.abs(dx*o.c-dz*o.s)<2.45 && Math.abs(dx*o.s+dz*o.c)<o.hl+.55)return true;
    }
    return false;
  }
  return {strips,contains,meshes:barrierMeshes};
}
