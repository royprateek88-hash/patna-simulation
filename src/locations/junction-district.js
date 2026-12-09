// First integrated district layer. Landmarks own their loaded GLTF instances;
// the decoder and renderer remain shared with the rest of the session.
import * as THREE from 'three';
import { cityTransform } from './patna-junction/geo.js';
import { loadLandmarks } from './patna-junction/landmarks.js';
export function junctionDistrict(scene, quality, ground) {
  const frame = new THREE.Group(), {origin,scaleZ}=cityTransform;
  frame.position.set(origin.x,ground(origin.x,origin.z),origin.z);
  frame.scale.z=scaleZ;
  let active=null, pending=false, wanted=false, night=0, retry=0;
  function release(group) {
    group.removeFromParent();
    const resources=new Set();
    group.traverse(o=>{
      if(!o.isMesh)return;
      resources.add(o.geometry);
      for(const m of Array.isArray(o.material)?o.material:[o.material]){
        resources.add(m);
        for(const value of Object.values(m)) if(value?.isTexture) resources.add(value);
      }
    });
    for(const r of resources)r.dispose();
  }
  async function acquire(){
    pending=true;
    const root=new THREE.Group();
    try {
      const landmarks=await loadLandmarks(root,{quality});
      if(!wanted){release(root);return}
      landmarks.setNight(night);frame.add(root);scene.add(frame);active={landmarks,root};
    } catch(error){release(root);retry=performance.now()+5000;console.warn('Junction landmark load failed',error)}
    finally{pending=false}
  }
  return {
    setNight(n){night=n;active?.landmarks.setNight(n)},
    update(camera,dt){
      const distance=Math.hypot(camera.position.x-origin.x,camera.position.z-origin.z);
      wanted=distance<(wanted?1600:1250);
      if(wanted && !active && !pending && performance.now()>=retry) void acquire();
      if(!wanted && active){release(active.root);frame.removeFromParent();active=null}
      active?.landmarks.update(dt);
    },
  };
}
