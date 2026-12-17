// A short-lived rigid body world in metres, local to the landing spot.
// No physics world, broadphase or skinning callbacks during normal driving.
import * as THREE from 'three';
import { oimo } from '../../lib/oimo-1.2.2.js';
import { vehicleBox, circleOBB } from '../core/collision.js';

const {Vec3, Quat}=oimo.common;
const {RigidBody, RigidBodyConfig, RigidBodyType, ShapeConfig, Shape}=oimo.dynamics.rigidbody;
const {BoxGeometry, CapsuleGeometry, SphereGeometry}=oimo.collision.geometry;
const {RagdollJointConfig,RagdollJoint,RevoluteJointConfig,RevoluteJoint}=oimo.dynamics.constraint.joint;
const vec=p=>new Vec3(p.x,p.y,p.z);
const up=new THREE.Vector3(0,1,0), temp=new THREE.Vector3(), hit={};
const q=new THREE.Quaternion(), parent=new THREE.Quaternion();
const position=new Vec3(), orientation=new Quat(), current=new THREE.Vector3();
const {smoothstep,clamp}=THREE.MathUtils;
const STEP=1/120;
export const FALL_SECONDS=1.05, RECOVERY_SECONDS=.92;

export class Ragdoll {
  constructor(walker,jobs,car,side,officer) {
    const {x,y,z,yaw,av,group}=walker;
    this.origin=new THREE.Vector3(x,y,z);
    this.time=this.accumulator=0;
    this.world=new oimo.dynamics.World(2,new Vec3(0,-9.81,0));
    this.world.setNumVelocityIterations(12);
    this.world.setNumPositionIterations(5);
    this.segments=[];
    this.landed=false;
    this.friction=.82-.36*clamp(car.envWet || 0,0,1);
    this.floor(jobs.world);
    this.surroundings(jobs,car);
    if (officer) {
      const center=officer.clone().sub(this.origin);
      center.y+=.82;
      this.body(new CapsuleGeometry(.225,.59),center,q.identity());
    }
    group.updateMatrixWorld(true);
    const bones=av.bones;
    const at=name=>bones[name].getWorldPosition(new THREE.Vector3()).sub(this.origin);
    const right=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
    const forward=new THREE.Vector3(Math.sin(yaw),0,Math.cos(yaw));
    const part=(name,end,r,mass,base,limits)=>{
      const a=at(name), b=typeof end==='string'?at(end):end;
      const mid=a.clone().lerp(b,.5), axis=b.clone().sub(a).normalize();
      const rot=new THREE.Quaternion().setFromUnitVectors(up,axis);
      const half=Math.max(0,a.distanceTo(b)*.5-r*.7);
      const shape=half ? new CapsuleGeometry(r,half) : new SphereGeometry(r);
      const body=this.body(shape,mid,rot,mass/(Math.PI*r*r*(2*half+4*r/3)));
      const bone=bones[name];
      const inv=rot.clone().invert();
      const segment={body,bone,name,animated:new THREE.Quaternion(),offset:a.clone().sub(mid).applyQuaternion(inv),
        bind:inv.multiply(bone.getWorldQuaternion(new THREE.Quaternion()))};
      this.segments.push(segment);
      if (base) {
        if (limits.length===2) {
          const config=new RevoluteJointConfig().init(base.body,body,vec(a),vec(right));
          config.limitMotor.setLimits(...limits);
          this.world.addJoint(new RevoluteJoint(config));
        } else {
          const swing=temp.crossVectors(axis,right).normalize();
          const config=new RagdollJointConfig().init(base.body,body,vec(a),vec(axis),vec(swing));
          config.maxSwingAngle1=limits[0];
          config.maxSwingAngle2=limits[1];
          config.twistLimitMotor.setLimits(-limits[2],limits[2]);
          this.world.addJoint(new RagdollJoint(config));
        }
      }
      return segment;
    };
    const hips=part('Hips','Spine',.142,12);
    const chest=part('Spine','Neck',.151,23,hips,[.54,.32,.4]);
    part('Head',at('Head').addScaledVector(up,.116),.119,5,chest,[.59,.47,.72]);
    for (const prefix of ['Left','Right']) {
      const upper=part(prefix+'Arm',prefix+'ForeArm',.062,2.4,chest,[1.85,1.32,.88]);
      const fore=part(prefix+'ForeArm',prefix+'Hand',.049,1.45,upper,[-2.32,.09]);
      part(prefix+'Hand',at(prefix+'Hand').addScaledVector(up,-.12),.048,.65,fore,[.68,.48,.45]);
      const thigh=part(prefix+'UpLeg',prefix+'Leg',.086,8,hips,[.63,1.12,.38]);
      const shin=part(prefix+'Leg',prefix+'Foot',.061,3.8,thigh,[-.14,2.35]);
      part(prefix+'Foot',at(prefix+'Foot').addScaledVector(forward,.145),.062,1.2,shin,[.54,.33,.23]);
    }
    // The boots catch as the shoulder is pulled out of the door. Apply
    // the impulse off centre so the two door sides produce mirrored rolls.
    // The forced exit ends facing out of the cabin. Derive the pull
    // from the door, independent of the final animated heading.
    const outward=new THREE.Vector3(side*Math.cos(car.yaw),0,-side*Math.sin(car.yaw));
    for (const {body,name} of this.segments) {
      const v=outward.clone().multiplyScalar(name.endsWith('Foot') ? .08 : .71);
      v.y=-.58;
      body.setLinearVelocity(vec(v));
    }
    chest.body.applyImpulse(vec(outward.multiplyScalar(24).addScaledVector(up,-13)),
      vec(at(side<0?'RightArm':'LeftArm')));
    this.torso=[hips.body,chest.body];
    this.pelvis=hips.body;
  }

  body(geometry,center,rotation,density=0) {
    const cfg=new RigidBodyConfig();
    cfg.position=vec(center);
    cfg.rotation.fromQuat(new Quat(rotation.x,rotation.y,rotation.z,rotation.w));
    cfg.type=density ? RigidBodyType.DYNAMIC : RigidBodyType.STATIC;
    cfg.angularDamping=2.15;
    cfg.linearDamping=.34;
    const body=new RigidBody(cfg), shape=new ShapeConfig();
    shape.geometry=geometry;
    shape.density=density || 1;
    shape.friction=this.friction;
    shape.restitution=.035;
    body.addShape(new Shape(shape));
    this.world.addRigidBody(body);
    return body;
  }

  floor(world) {
    const {x,y,z}=this.origin, sample=world.walkAt || world.heightAt;
    const height=(dx,dz)=>clamp(sample(x+dx,z+dz,y)-y,-.25,.25);
    const normal=new THREE.Vector3(height(-.5,0)-height(.5,0),1,height(0,-.5)-height(0,.5)).normalize();
    const rot=q.setFromUnitVectors(up,normal);
    this.normal=normal;
    this.ground=this.body(new BoxGeometry(new Vec3(5,.22,5)),temp.copy(normal).multiplyScalar(-.22),rot);
  }

  surroundings(jobs,car) {
    const {x,y,z}=this.origin;
    const add=(box,lo,hi)=>{
      if (!(hi>y && lo<y+2) || !circleOBB(x,z,3.6,box,hit)) return;
      const center=new THREE.Vector3(box.x-x,(lo+hi)*.5-y,box.z-z);
      this.body(new BoxGeometry(new Vec3(box.hw,(hi-lo)*.5,box.hl)),center,
        q.setFromAxisAngle(up,Math.atan2(box.s,box.c)));
    };
    const {world}=jobs;
    for (const wall of world.walkerWalls?.(x,z) || world.near(z)) {
      // Boundary segments preserve empty corners on concave buildings.
      if (wall.footprint) {
        const points=wall.footprint;
        for (let i=0,j=points.length-1;i<points.length;j=i++) {
          const [ax,az]=points[j], [bx,bz]=points[i];
          const dx=bx-ax,dz=bz-az,len=Math.hypot(dx,dz);
          if (len<.001) continue;
          add({x:(ax+bx)/2,z:(az+bz)/2,hw:.025,hl:len/2,s:dx/len,c:dz/len},
            Math.max(y-1,wall.bottom??y-1),Math.min(y+3,wall.top??y+3));
        }
        continue;
      }
      add(wall,Math.max(y-1,wall.bottom??y-1),Math.min(y+3,wall.top??y+3));
    }
    for (const v of [car,...jobs.obstacles(car,x,z)]) {
      if (v.dims) add(vehicleBox(v),v.y,v.y+v.dims.H);
    }
  }

  advance(dt) {
    this.accumulator+=Math.min(dt,.05);
    while (this.accumulator+1e-9>=STEP) {
      this.world.step(STEP);
      if (!this.landed) for (const body of this.torso) {
        for (let link=body.getContactLinkList();link;link=link.getNext()) {
          if (link.getOther()===this.ground && link.getContact().isTouching()) this.landed=true;
        }
      }
      this.accumulator-=STEP;
      this.time+=STEP;
    }
  }

  // Convert absolute simulated orientations back into the original skeleton's
  // local rotations. The character keeps its authored proportions and skin.
  pose(walker) {
    const blend=1-smoothstep(this.time,FALL_SECONDS,FALL_SECONDS+RECOVERY_SECONDS);
    if (!blend) return;
    const root=walker.group;
    // Solve the complete physics hierarchy first. Using an already
    // blended parent here counter-rotates each child during recovery.
    for (const {body,bone,offset,bind,animated} of this.segments) {
      animated.copy(bone.quaternion);
      body.getOrientationTo(orientation);
      q.copy(orientation);
      if (body===this.pelvis) {
        body.getPositionTo(position);
        temp.copy(offset).applyQuaternion(q).add(position).add(this.origin);
        bone.getWorldPosition(current);
        root.position.addScaledVector(temp.sub(current),blend);
      }
      bone.parent.getWorldQuaternion(parent);
      q.multiply(bind).premultiply(parent.invert());
      bone.quaternion.copy(q).normalize();
    }
    if (blend<1) for (const {bone,animated} of this.segments) {
      bone.quaternion.slerp(animated,1-blend);
    }
    // Rotation interpolation can sweep a knee or foot through the road
    // between two valid poses. Project the blended skeleton onto the plane.
    let lift=0;
    for (const {name,bone} of this.segments) {
      if (name.endsWith('Foot')) continue; // resolved against the skinned shoe
      const clearance=name.endsWith('Leg') ? .065 : name==='Head' ? .102 : .052;
      const gap=bone.getWorldPosition(current).sub(this.origin).dot(this.normal);
      lift=Math.max(lift,clearance-gap);
    }
    root.position.y+=lift/this.normal.y * smoothstep(blend,0,.12);
  }
}
