import * as THREE from 'three';
import { rng } from '../core/geo.js';

// Small fragments stay on the level where the contact occurred. The fixed pool
// shares a single draw and does no upload or simulation while idle.
export function impactEffects(scene, quality) {
  const capacity = quality.low ? 36 : 96;
  const pieces = Array.from({length:capacity},()=>({life:0}));
  const mesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1),
    new THREE.MeshStandardMaterial({roughness:.62,metalness:.14}),capacity);
  mesh.name='Impact fragments';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Warm the coloured variant before the first collision.
  mesh.setColorAt(0, mesh.material.color);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.count=0;
  mesh.visible=false; mesh.frustumCulled=false;
  mesh.userData.noReflect=true;
  scene.add(mesh);
  const R=rng(895), pose=new THREE.Object3D(), color=new THREE.Color();
  let cursor=0, active=false;
  return {
    burst(car,wet=0) {
      const p=car.impactContact, n=car.impactN, strength=Math.min(car.impact,30);
      if (!p || !n || strength < 4) return;
      const count=Math.min(capacity/2,Math.ceil(strength*(quality.low ? .75 : 1.55)));
      for(let i=0;i<count;i++){
        const bit=pieces[cursor++ % capacity];
        const tangent=(R()-.5)*strength*.46, out=.3+R()*strength*.17;
        const water=R()<wet*.65;
        Object.assign(bit,{
          x:p.x, y:(p.y ?? car.y+.5)-.18+R()*.35, z:p.z, floor:car.y+.042,
          vx:n.x*out+n.z*tangent+car.vx*.09, vz:n.z*out-n.x*tangent+car.vz*.09,
          vy:.5+R()*Math.sqrt(strength)*.86, a:R()*6.28, spin:(R()-.5)*30,
          life:water ? .38+R()*.32 : 1.2+R()*1.4, size:.017+R()*.041,
          tint:water?0xa5b5b9:car.impactVehicle?[0x25292c,0x91999b,0x393e42][i%3]:[0x60564c,0x938777,0x393736][i%3],
        });
      }
      active=true;
    },
    update(dt) {
      if(!active)return;
      let count=0;
      for(const bit of pieces){
        if(bit.life<=0 || (bit.life-=dt)<=0)continue;
        bit.vy-=9.81*dt;
        bit.x+=bit.vx*dt; bit.z+=bit.vz*dt; bit.y+=bit.vy*dt; bit.a+=bit.spin*dt;
        if(bit.y<bit.floor){
          bit.y=bit.floor; bit.vy=Math.max(0,-bit.vy*.32);
          bit.vx*=.62; bit.vz*=.62; bit.spin*=.54;
        }
        const size=bit.size*Math.min(1,bit.life*3);
        pose.position.set(bit.x,bit.y,bit.z); pose.rotation.set(bit.a,bit.a*.7,bit.a*.4);
        pose.scale.set(size*1.55,size*.45,size);
        pose.updateMatrix();
        mesh.setMatrixAt(count,pose.matrix);
        mesh.setColorAt(count++,color.setHex(bit.tint));
      }
      mesh.count=count;
      mesh.visible=active=count>0;
      if(active)for(const attr of [mesh.instanceMatrix,mesh.instanceColor]){
        attr.clearUpdateRanges();attr.addUpdateRange(0,count*attr.itemSize);attr.needsUpdate=true;
      }
    },
  };
}
