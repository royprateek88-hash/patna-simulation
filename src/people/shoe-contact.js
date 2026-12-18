import * as THREE from 'three';
import { aimJoint } from './rig.js';

// During a roll the lowest part can be the toe cap or even the top of
// the shoe. Cache skin indices once, then measure the deformed shoe.
const cache=new WeakMap();
const vertex=new THREE.Vector3(), ankle=new THREE.Vector3(), knee=new THREE.Vector3();
const saved=new THREE.Quaternion(), parent=new THREE.Quaternion();
function footwear(av) {
  if (cache.has(av)) return cache.get(av);
  const shoes=[[],[]];
  for (const mesh of av.meshes) {
    if (!mesh.isSkinnedMesh) continue;
    const ids=mesh.geometry.attributes.skinIndex, weights=mesh.geometry.attributes.skinWeight;
    const sides=mesh.skeleton.bones.map(b=>av.feet.findIndex(f=>f.ankle===b || f.toe===b));
    if (!sides.some(i=>i>=0)) continue;
    const indices=[[],[]];
    for (let i=0;i<ids.count;i++) {
      let best=0, side=-1;
      for (let k=0;k<4;k++) {
        const weight=weights.getComponent(i,k);
        if (weight>best) { best=weight; side=sides[ids.getComponent(i,k)]; }
      }
      if (side>=0) indices[side].push(i);
    }
    for (let i=0;i<2;i++) if (indices[i].length) shoes[i].push({mesh,indices:indices[i]});
  }
  cache.set(av,shoes);
  return shoes;
}

export function shoeGap(av,index,world,y) {
  const foot=av.feet[index];
  foot.ankle.getWorldPosition(ankle);
  foot.ankle.updateMatrixWorld(true);
  const surface=world.walkAt || world.heightAt;
  let ground=surface(ankle.x,ankle.z,y);
  if (foot.toe) {
    foot.toe.getWorldPosition(vertex);
    ground=Math.max(ground,surface(vertex.x,vertex.z,y));
  }
  let low=Infinity;
  for (const {mesh,indices} of footwear(av)[index]) {
    if (!mesh.visible) continue;
    for (const i of indices) {
      mesh.getVertexPosition(i,vertex).applyMatrix4(mesh.matrixWorld);
      low=Math.min(low,vertex.y);
    }
  }
  return (Number.isFinite(low) ? low : ankle.y-.08)-ground;
}

export function groundShoes(av,world,y,folded=false) {
  av.root.updateMatrixWorld(true);
  let lift=0;
  for (let i=0;i<2;i++) {
    const {shin,ankle:foot}=av.feet[i];
    if (!foot || !shin) continue;
    let correction=.006-shoeGap(av,i,world,y);
    if (folded && correction>.004) {
      // Raise a trailing foot about its knee, preserving the ankle's
      // orientation instead of pulling the other knee off the asphalt.
      shin.getWorldPosition(knee);
      foot.getWorldQuaternion(saved);
      const length=knee.distanceTo(ankle);
      const dy=THREE.MathUtils.clamp(ankle.y+correction*folded-knee.y,-length,length);
      const d=Math.hypot(ankle.x-knee.x,ankle.z-knee.z);
      if (d>.04) {
        ankle.sub(knee).multiplyScalar(Math.sqrt(Math.max(0,length*length-dy*dy))/d).add(knee);
        ankle.y=knee.y+dy;
        aimJoint(shin,foot,ankle);
        foot.parent.getWorldQuaternion(parent);
        foot.quaternion.copy(parent.invert().multiply(saved));
        correction=.006-shoeGap(av,i,world,y);
      }
    }
    lift=Math.max(lift,correction);
  }
  av.root.position.y+=lift;
}
