import * as THREE from 'three';
import { SpatialGrid } from './city.js';
import { Tiles } from './batch.js';
import { streetWidth } from './network.js';

// Fit the separator between mapped pairs, rather than putting a wall on a
// two-way centreline. In left-hand traffic the median is on the driver's right.
export function cityMedians(world) {
  const index=new SpatialGrid(40), candidates=[], nearby=new Set(), tiles=new Tiles(320);
  const strips=[];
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
  const yellow=new THREE.Color(0xd4a72d), black=new THREE.Color(0x343337);
  const top=new THREE.Color(0xaaa393), amber=new THREE.Color(0xffad29), steel=new THREE.Color(0x626366);
  const up=[0,1,0], walls=new SpatialGrid(15), check=new Set();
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
          const wall=world.addOBB((ax+bx)/2,(az+bz)/2,.25,Math.hypot(bx-ax,bz-az)*.5,Math.atan2(bx-ax,bz-az));
          walls.addBox(wall.x-5,wall.z-5,wall.x+5,wall.z+5,wall);
          wall.divider=true; wall.top=Math.max(ay,by)+.48;
        }
        for(let j=1;j<run.length;j++){
          const a=run[j-1],b=run[j], tile=tiles.get(a[0],a[2],'divider');
          const P=(p,u,h)=>[p[0]-s.tz*u,p[1]+h,p[2]+s.tx*u];
          const paint=j%2?yellow:black;
          for(const sign of [-1,1]){
            const normal=[-s.tz*sign,0,s.tx*sign];
            tile.quad(P(a,.25*sign,0),P(b,.25*sign,0),P(b,.18*sign,.39),P(a,.18*sign,.39),normal,null,paint);
            tile.quad(P(a,.18*sign,.39),P(b,.18*sign,.39),P(b,.14*sign,.45),P(a,.14*sign,.45),normal,null,paint);
          }
          tile.quad(P(a,-.14,.45),P(b,-.14,.45),P(b,.14,.45),P(a,.14,.45),up,null,top);
          if(j===1 || j===run.length-1 || j%10===0){
            const p=j===1?a:b, dir=j===1?-1:1;
            const face=(d,u,h)=>[p[0]+s.tx*d-s.tz*u,p[1]+h,p[2]+s.tz*d+s.tx*u];
            if(j===1||j===run.length-1)tile.quad(P(p,-.25,0),P(p,.25,0),P(p,.14,.45),P(p,-.14,.45),[dir*s.tx,0,dir*s.tz],null,black);
            for(const sign of [-1,1]){
              const N=[s.tx*sign,0,s.tz*sign];
              tile.quad(face(sign*.016,-.065,.45),face(sign*.016,.065,.45),face(sign*.016,.065,.72),face(sign*.016,-.065,.72),N,null,steel);
              tile.quad(face(sign*.02,-.05,.57),face(sign*.02,.05,.57),face(sign*.02,.05,.69),face(sign*.02,-.05,.69),N,null,amber);
            }
          }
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
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.84});
  function contains(x,z){
    check.clear();
    for(const o of walls.around(x,z,0,check)){
      const dx=x-o.x,dz=z-o.z;
      if(Math.abs(dx*o.c-dz*o.s)<2.45 && Math.abs(dx*o.s+dz*o.c)<o.hl+.55)return true;
    }
    return false;
  }
  return {strips,contains,meshes:tiles.meshes({divider:material},{shadow:{divider:true}})};
}
