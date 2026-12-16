// Translational time of impact between two oriented vehicle hulls. Use
// the attitude already integrated for this tick. The other hull is at its
// current pose because traffic advances one actor at a time.
import { Vector3,Quaternion } from 'three';

const basis=()=>[new Vector3(),new Vector3(),new Vector3()];
const a=basis(), b=basis(), offset=new Vector3(),cross=new Vector3();
const yaw=new Quaternion(),up=new Vector3(0,1,0);
function orient(v,axes) {
  const q=v.rigid?.q || yaw.setFromAxisAngle(up,v.yaw);
  axes[0].set(1,0,0).applyQuaternion(q);
  axes[1].set(0,1,0).applyQuaternion(q);
  axes[2].set(0,0,1).applyQuaternion(q);
}
function radius(d,axes,n) {
  return Math.abs(n.dot(axes[0]))*d.W*.49+Math.abs(n.dot(axes[1]))*d.H*.45+Math.abs(n.dot(axes[2]))*d.L*.5;
}
let enter,exit;
function interval(axis,dx,dz,c,o) {
  const r=radius(c.dims,a,axis)+radius(o.dims,b,axis);
  const d=offset.dot(axis),speed=dx*axis.x+dz*axis.z;
  if(Math.abs(speed)<1e-9) return Math.abs(d)<r;
  const t0=(-r-d)/speed,t1=(r-d)/speed;
  enter=Math.max(enter,Math.min(t0,t1));
  exit=Math.min(exit,Math.max(t0,t1));
  return enter<exit;
}
export function sweepFraction(c,o,dx,dz) {
  const limit=c.dims.L+o.dims.L;
  if(Math.abs(c.x-o.x)>limit+Math.abs(dx) || Math.abs(c.z-o.z)>limit+Math.abs(dz)) return 1;
  orient(c,a);orient(o,b);
  const h=c.rigid?.h ?? c.dims.H*.41,k=o.rigid?.h ?? o.dims.H*.41;
  offset.set(c.x-o.x,c.y+h-o.y-k,c.z-o.z)
    .addScaledVector(a[1],c.dims.H*.53-h).addScaledVector(b[1],k-o.dims.H*.53);
  enter=-Infinity;exit=1;
  for(let i=0;i<3;i++) {
    if(!interval(a[i],dx,dz,c,o) || !interval(b[i],dx,dz,c,o)) return 1;
    for(let j=0;j<3;j++) {
      cross.crossVectors(a[i],b[j]);
      if(cross.lengthSq()>1e-8 && !interval(cross,dx,dz,c,o)) return 1;
    }
  }
  // Existing overlap belongs to the normal discrete solver. Advance just
  // inside the patch so it can compute the impulse using the real hull.
  return enter<0?1:Math.min(enter+1e-5,(enter+exit)*.5);
}
