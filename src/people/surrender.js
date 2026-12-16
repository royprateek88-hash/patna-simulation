import * as THREE from 'three';
import { aimJoint, reach } from './rig.js';

export const SURRENDER_SECONDS = 3.8;
const { smoothstep } = THREE.MathUtils;
const point = new THREE.Vector3(), target = new THREE.Vector3(), pole = new THREE.Vector3();
const from = new THREE.Quaternion();

// Work from this tick's animated idle pose, never the previous IK result.
function pointBone(bone, child, x, y, z, weight) {
  if (!bone || !child || !weight) return;
  from.copy(bone.quaternion);
  bone.getWorldPosition(target);
  target.x += x; target.y += y; target.z += z;
  aimJoint(bone, child, target);
  bone.quaternion.slerp(from, 1 - weight);
}

export function surrender(walker, dt, remaining, pulled = false) {
  const { av, group, yaw, x, y, z } = walker, b = av.bones;
  const elapsed = SURRENDER_SECONDS - remaining;
  const hands = smoothstep(elapsed, pulled ? .62 : 0, pulled ? 1.36 : .56) * smoothstep(remaining, 0, .47);
  const knees = smoothstep(elapsed, pulled ? 0 : .38, pulled ? .46 : 1.32) * smoothstep(remaining, .28, 1.12);
  const s = Math.sin(yaw), c = Math.cos(yaw);
  group.position.set(x,y,z);
  group.rotation.set(0,yaw,0,'YXZ');
  group.scale.setScalar(1);
  av.move(0,dt,'idle','walk',0,{ lockFeet:false });
  // A forceful exit drops the weight onto the knees first. The torso
  // folds forward and the hands brace before rising into surrender.
  const brace = pulled ? smoothstep(elapsed,0,.44)*(1-smoothstep(elapsed,.57,1.08)) : 0;
  b.Spine?.rotateX(.14 * knees + .67 * brace);
  b.Spine1?.rotateX(.43 * brace);
  b.Head?.rotateX(.19 * hands);
  // Fold both shins back, then lower the pelvis until the knee pads
  // and ankles rest on the ground. Keep the collision origin on the road.
  let lowest = Infinity;
  for (const {thigh, shin, ankle, toe} of av.feet) {
    if (!thigh || !shin || !ankle) continue;
    pointBone(thigh,shin,.45*s,-1,.45*c,knees);
    pointBone(shin,ankle,-s,.06,-c,knees);
    pointBone(ankle,toe,-s,-.25,-c,knees);
    lowest = Math.min(lowest, shin.getWorldPosition(point).y-.085, ankle.getWorldPosition(point).y-.11);
    if (toe) lowest = Math.min(lowest, toe.getWorldPosition(point).y-.055);
  }
  if (Number.isFinite(lowest)) group.position.y += (y-lowest) * smoothstep(knees,0,.25);
  for (const side of ['Left','Right']) {
    const arm=b[side+'Arm'], hand=b[side+'Hand'];
    if (!arm || !hand) continue;
    arm.getWorldPosition(point);
    const sign = (point.x-x)*c - (point.z-z)*s > 0 ? 1 : -1;
    if (brace) {
      target.set(x+sign*.25*c+.64*s,y+.085,z-sign*.25*s+.64*c);
      av.handTo(side,target,brace);
    }
    const lift = .39 + .009*Math.sin(elapsed*3+sign);
    target.set(point.x+sign*.22*c+.12*s,point.y+lift,point.z-sign*.22*s+.12*c);
    pole.set(sign*c-.25*s,-.8,-sign*s-.25*c);
    reach(arm,b[side+'ForeArm'],hand,target,pole,hands);
    pointBone(hand,b[side+'HandMiddle1'],.1*s,1,.1*c,hands);
  }
}
