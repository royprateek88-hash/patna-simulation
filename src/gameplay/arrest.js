import * as THREE from 'three';
import { A } from '../core/assets.js';
import { groundShoes } from '../people/shoe-contact.js';
import { Avatar } from '../people/people.js';
import { surrender, SURRENDER_SECONDS } from '../people/surrender.js';

const {smoothstep, damp} = THREE.MathUtils;
const grip = new THREE.Vector3(), hip = new THREE.Vector3();
function beside(v, x, z) {
  const c=Math.cos(v.yaw), s=Math.sin(v.yaw);
  return { x:v.x+c*x+s*z, z:v.z-s*x+c*z, y:v.y };
}

// One arresting officer per chase. Keep the rig for subsequent stops.
export class Arrest {
  constructor(scene, interactions) {
    this.scene=scene;
    this.jobs=interactions;
    this.walker=interactions.walker;
  }

  preload() {
    return this.loading ||= import('../people/ragdoll.js').then(module=>this.physics=module)
      .catch(error=>{ this.loading=null; console.warn('Using assisted surrender',error); });
  }

  reset() {
    this.fall=null;
    this.physical=this.landed=false;
    this.zone?.door?.release(this);
    if (this.patrolDoor) {
      this.patrolDoor.request(this,false);
      this.patrolDoor.step(1);
      this.patrolDoor.release(this);
      this.patrolDoor=null;
    }
    if (this.source?.seat) this.source.seat.visible=true;
    if (this.source?.av) this.source.av.root.visible=true;
    if (this.officer) this.officer.root.visible=false;
    this.source=this.zone=this.car=this.path=null;
    this.elapsed=this.reach=this.exitTime=this.blocked=0;
    this.pulled=false;
  }

  begin(source, car) {
    const tpl=A.templates.find(t=>t.checkpoint) || A.templates.find(t=>t.role==='police') || A.people[0];
    let origin;
    for (const exit of source.model ? [-1,1] : [0]) {
      const start=exit ? beside(source,exit*(source.dims.W/2+.52),0) : source;
      if (exit && !this.jobs.pointClear(source,start.x,start.z,.29,.2)) continue;
      if (car) {
        for (const side of [-1,1]) {
          const zone=this.jobs.access(car,side,true,car);
          if (!zone || zone.door?.owner) continue;
          const path=this.jobs.route(car,zone.stand,{...start,r:.29},source.model ? source : null);
          if (!path) continue;
          this.zone=zone;
          this.path=path;
          break;
        }
        if (!this.zone) continue;
      }
      origin=start;
      this.exitSide=exit;
      break;
    }
    if (!origin) return false;
    if (!this.officer) {
      const av=this.officer=new Avatar(tpl);
      av.shadow(true);
      for (const m of av.adultNear || []) m.visible=true;
      for (const m of av.adultCompact || []) m.visible=false;
      this.scene.add(av.root);
    }
    if (source.model) {
      this.patrolDoor=source.model.getDoor(this.exitSide);
      this.patrolDoor?.request(this,true);
    }
    this.baseY=origin.y;
    this.source=source;
    this.car=car;
    this.elapsed=this.reach=this.exitTime=this.blocked=0;
    this.officer.root.position.set(origin.x,origin.y,origin.z);
    this.officer.root.rotation.set(0,source.yaw || 0,0,'YXZ');
    return true;
  }

  pose(dt, goal, look, speed) {
    const av=this.officer, root=av.root, pos=root.position;
    if (this.source.av) this.source.av.root.visible=false;
    if (this.source.seat) this.source.seat.visible=false;
    root.visible=true;
    const dx=goal.x-pos.x, dz=goal.z-pos.z, distance=Math.hypot(dx,dz);
    const step=Math.min(distance,speed*dt);
    if (step>0) { pos.x+=dx*step/distance; pos.z+=dz*step/distance; }
    const facing=distance>.18 ? goal : look;
    const angle=Math.atan2(facing.x-pos.x,facing.z-pos.z)-root.rotation.y;
    root.rotation.y+=Math.atan2(Math.sin(angle),Math.cos(angle))*(1-Math.exp(-dt*14));
    const surface=this.jobs.world.walkAt || this.jobs.world.heightAt;
    this.baseY=damp(this.baseY ?? pos.y,surface(pos.x,pos.z,goal.y),16,dt);
    pos.y=this.baseY;
    av.move(step/dt,dt,'idle','walk',0,{standing:!step});
    groundShoes(av,this.jobs.world,goal.y);
    return distance-step;
  }

  // Raise a stop signal in the direction of the suspect. Blend it out
  // before reaching for a handle so the two IK targets never compete.
  signalStop(target, distance) {
    const sinceExit=this.elapsed-(this.source.model ? 1.22 : 0);
    const weight=smoothstep(sinceExit,0,.26)*(1-smoothstep(sinceExit,.72,1.2))*
      smoothstep(distance,1.25,2.3);
    if (!weight) return;
    const av=this.officer, pos=av.root.position;
    const dx=target.x-pos.x, dz=target.z-pos.z, len=Math.hypot(dx,dz) || 1;
    grip.set(pos.x+(.48*dx-.20*dz)/len,pos.y+1.58,pos.z+(.48*dz+.20*dx)/len);
    av.handTo('Right',grip,weight);
  }

  approach(dt, source, target, driving, citation=false) {
    const car=driving ? target : null;
    if (this.source!==source || this.car!==car) this.reset();
    if (car?.rigid && (car.rigid.up<.6 || car.rigid.airTime>.1) || car && Math.abs(car.lean || 0)>.65) {
      if (this.source) this.reset();
      return false;
    }
    if (this.jobs.active || (source.model && source.speed>.65)) {
      if (this.source) this.reset();
      return false;
    }
    if (!this.source && !this.begin(source,car)) return false;
    this.elapsed+=dt;
    if (source.model) {
      const door=this.patrolDoor;
      if (door && this.elapsed>=1.23) door.request(this,false);
      door?.step(dt);
      const delay=door ? .48 : 0;
      if (this.elapsed<delay+.74) {
        const exit=beside(source,this.exitSide*(source.dims.W/2+.52),0);
        this.pose(dt,exit,target,0);
        const u=smoothstep(this.elapsed-delay,.06,.73);
        const seat=source.seat?.getWorldPosition(grip);
        if (seat) {
          const av=this.officer;
          exit.y=this.jobs.world.heightAt(exit.x,exit.z,source.y);
          av.root.position.lerpVectors(seat,exit,u);
          av.root.rotation.y=source.yaw+this.exitSide*u*Math.PI*.45;
          av.bones.Hips.getWorldPosition(hip);
          seat.lerp(hip,u);
          av.seatPose('car',1-u,seat,.32*Math.sin(u*Math.PI),0,0,1);
        }
        return false;
      }
    }
    const pos=this.officer.root.position;
    if (!car) {
      const d=Math.hypot(pos.x-target.x,pos.z-target.z);
      this.pose(dt,target,target,Math.min(3.8,Math.max(0,d-1.25)/dt));
      this.signalStop(target,d);
      return d<1.6 && this.elapsed>.85;
    }
    const {door,side}=this.zone, next=this.path[0];
    const goal=beside(car,next.x,next.z);
    const finalLeg=this.path.length===1;
    const left=Math.hypot(goal.x-pos.x,goal.z-pos.z);
    const distance=this.pose(dt,goal,car,finalLeg ? Math.min(4.4,.65+2.6*left) : 4.4);
    if (!citation) this.signalStop(car,finalLeg ? distance : Math.hypot(car.x-pos.x,car.z-pos.z));
    if (distance>.09) { this.reach=0; return false; }
    if (this.path.length>1) { this.path.shift(); return false; }
    this.reach+=dt;
    if (citation || !door) return this.reach>.4;
    door.grip(grip);
    this.officer.handTo(side<0?'Right':'Left',grip,smoothstep(this.reach,0,.32));
    if (this.reach<.32 || !door.request(this,true)) return false;
    if (!door.angle) this.jobs.sound('hinge',goal.x,goal.y+.75,goal.z);
    if (!door.step(dt,a=>this.jobs.sweepClear(car,door,a))) {
      // Wait out passing traffic. If blocked, walk around the car
      // from our actual position rather than replaying the patrol exit.
      this.blocked+=dt;
      if (this.blocked>=.5) {
        this.blocked=0;
        const alternate=this.jobs.access(car,-side,true,car);
        const path=alternate && !alternate.door?.owner &&
          this.jobs.route(car,alternate.stand,{x:pos.x,y:pos.y,z:pos.z,r:.29},source.model ? source : null);
        if (path) {
          door.release(this);
          this.zone=alternate;
          this.path=path;
          this.reach=0;
        }
      }
      return false;
    }
    this.blocked=0;
    if (door.state!=='open') return false;
    door.release(this);
    return true;
  }

  detain(police) {
    const car=this.car;
    this.pulled=!!this.zone?.door && (police.peak>=3 || police.reason==='Patrol collision');
    if (car) {
      car.speed=car.vx=car.vz=car.spin=car.yawRate=0;
      if (this.pulled) {
        const {stand,side}=this.zone;
        const landing=beside(car,stand.x+side*.47,stand.z-.18);
        if (this.jobs.pointClear(car,landing.x,landing.z,.42,.2,true)) {
          stand.x+=side*.47;
          stand.z-=.18;
        } else this.pulled=false;
      }
      this.jobs.start({kind:'own',v:car},true,this.zone);
      if (this.jobs.active) this.jobs.active.pulled=this.pulled;
    }
    this.physical=this.pulled && !!this.physics;
    police.releaseAt=police.time+SURRENDER_SECONDS+(this.physical ? this.physics.FALL_SECONDS : 0);
  }

  update(dt,police,driving) {
    const w=this.walker, j=this.jobs.active;
    const remaining=police.releaseAt-police.time;
    if (driving && j?.arrest) {
      police.releaseAt+=dt;
      this.exitTime+=dt;
      const {stand,side}=this.zone;
      const goal=beside(this.car,stand.x+side*.55,stand.z-.96);
      this.pose(dt,goal,w,2);
      if (this.pulled) {
        const arm=w.av.bones[side<0?'RightArm':'LeftArm'];
        if (arm) this.officer.handTo('Right',arm.getWorldPosition(grip),smoothstep(this.exitTime,0,.2)*smoothstep(j.progress,0,.18));
      }
      return;
    }
    if (driving) return;
    const door=this.zone?.door;
    if (door && remaining<2.3 && door.angle>0 && door.request(this,false)) {
      if (!door.step(dt,a=>this.jobs.sweepClear(this.car,door,a))) door.release(this);
      if (!door.angle) {
        this.jobs.sound('close',w.x,w.y+.7,w.z);
        door.release(this);
      }
    }
    const pos=this.officer.root.position;
    this.pose(dt,pos,w,0);
    if (this.physical) {
      const {Ragdoll,FALL_SECONDS,RECOVERY_SECONDS}=this.physics;
      if (!this.fall) this.fall=new Ragdoll(w,this.jobs,this.car,this.zone.side,pos);
      const fall=this.fall;
      fall.advance(dt);
      if (!this.landed && fall.landed) {
        this.jobs.sound('land',w.x,w.y,w.z);
        this.landed=true;
      }
      if (fall.time>FALL_SECONDS) surrender(w,dt,remaining,true);
      fall.pose(w);
      if (fall.time>=FALL_SECONDS+RECOVERY_SECONDS) {
        this.physical=false;
        this.fall=null;
      }
    } else surrender(w,dt,remaining,this.pulled);
    // Correct standing shoes at the root. Rotating a straight shin
    // for a small sole gap kicks the ankle forward at handoff.
    const folded=this.physical ? 1 : smoothstep(SURRENDER_SECONDS-remaining,this.pulled ? 0 : .38,this.pulled ? .46 : 1.32)
      *smoothstep(remaining,.28,1.12);
    groundShoes(w.av,this.jobs.world,w.y,folded);
  }
}
