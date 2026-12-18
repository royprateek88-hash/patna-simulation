// The actual driving, door and skeletal animation paths, stepped at 60 Hz.
import assert from 'node:assert/strict';
import { launch,openPage } from './headless.mjs';
const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&intro=0&loc=marine-drive&q=low&traffic=0&car=Fortuner');
  await page.waitForFunction(()=>window.__step,null,{timeout:120000});
  const result=await page.evaluate(async()=>{
    const {shoeGap}=await import('/src/people/shoe-contact.js');
    const g=__game,{car:v,walker:w,police:p,world}=g;
    const check=(condition,message)=>{if(!condition) throw Error(message);};
    const tick=(n,keys=[])=>{while(n--) __step(1/60,keys,false);};
    const origin={x:v.x-3*Math.cos(v.yaw),z:v.z+3*Math.sin(v.yaw),y:v.y,yaw:v.yaw,hp:4,mode:'stand'};
    world.cityPosts=[{agent:origin}];
    // Stop a real patrol behind the Fortuner and check its driver can
    // leave, approach, and abort if the driver escapes before the latch.
    const unit=p.createUnit();
    const a=p.arrest;
    // A patrol used to brake at 14 m but never dismount until inside 12 m.
    p.indexRoutes(Infinity);
    const {path,s}=p.closestRoute(v,v.yaw);
    Object.assign(unit,path.sample(s,{}),{path,s,accel:0,stuck:0});
    unit.active=unit.model.group.visible=true;
    unit.model.showTraffic(unit,0);
    p.active.push(unit);
    const foot={...path.sample(path.wrap(s+13),{}),speed:0};
    const range=Math.hypot(foot.x-unit.x,foot.z-unit.z);
    check(range>12 && range<14,'invalid foot-stop fixture');
    p.report('patrol',3);
    p.nextDispatch=p.time+20;
    for(let i=0;i<90;i++) p.update(1/60,foot,false,[],g.camera);
    check(a.source===unit && !unit.seat.visible,'officer stayed seated at 13 m');
    // A short speed spike must not reseat an officer mid-stride.
    const elapsed=a.elapsed;
    for(let i=0;i<12;i++) p.update(1/60,{...foot,speed:1},false,[],g.camera);
    check(a.source===unit && a.officer.root.visible && !unit.seat.visible && !p.detained,'officer disappeared');
    p.update(1/60,foot,false,[],g.camera);
    check(a.elapsed>elapsed,'patrol exit restarted');
    p.clear();
    Object.assign(unit,{x:v.x-7*Math.sin(v.yaw),y:v.y,z:v.z-7*Math.cos(v.yaw),yaw:v.yaw,speed:0,active:true});
    unit.model.group.visible=true;
    unit.model.showTraffic(unit,0);
    p.active.push(unit);
    // A citation ends at the window without unlocking the suspect's door.
    let ticket=false;
    for(let i=0;i<360 && !ticket;i++) ticket=a.approach(1/60,unit,v,true,true);
    check(ticket && !a.zone.door.angle && !p.detained,'citation opened the door');
    a.reset();
    // Simulate a blocked driver's side while retaining physical checks elsewhere.
    const pointClear=a.jobs.pointClear;
    a.jobs.pointClear=function(vehicle,x,z,...rest){
      if(vehicle===unit && (x-unit.x)*Math.cos(unit.yaw)-(z-unit.z)*Math.sin(unit.yaw)<0) return false;
      return pointClear.call(this,vehicle,x,z,...rest);
    };
    check(a.begin(unit,null) && a.exitSide===1,'blocked patrol exit');
    a.jobs.pointClear=pointClear;
    a.reset();
    for(let i=0;i<290 && !a.reach;i++) a.approach(1/60,unit,v,true);
    check(a.reach>0 && !unit.seat.visible && a.officer.root.visible,'patrol did not dismount');
    p.retire(unit);
    p.report('patrol',3);
    await a.loading;
    p.update(1/60,{...v,speed:10},true,[],g.camera);
    check(!a.source && unit.seat.visible && !a.officer.root.visible && !p.detained,'drive-away');
    p.nextDispatch=p.time+20;
    let opening=false,frames=0;
    while(!p.detained && frames++<360){
      tick(1);
      const d=p.arrest.zone?.door;
      if(d?.state==='opening') {
        check(!p.detained && d.owner===p.arrest,'premature arrest');
        opening=true;
      }
    }
    check(p.detained,'no arrest '+[v.variant,v.doors.size,p.hold,p.arrest.reach,p.status]);
    check(opening && p.arrest.zone.door.state==='open','missing door sequence '+[v.doors.size,opening,p.arrest.zone?.door?.state,p.arrest.zone?.door?.angle,p.arrest.reach,frames,g.mode,g.jack?.phase]);
    check(p.arrest.pulled && g.jack?.arrest,'missing forced exit');
    const keys=['KeyW','KeyE','KeyF','Space','KeyR'];
    const previous=new Map();
    let maxStep=0;
    function sampleMotion() {
      for(const name of ['Head','Hips','LeftHand','RightHand','LeftFoot','RightFoot','LeftArm','RightArm']){
        const pos=w.av.bones[name].getWorldPosition(w.group.position.clone());
        if(previous.has(name)) maxStep=Math.max(maxStep,previous.get(name).distanceTo(pos));
        previous.set(name,pos);
      }
    }
    for(let i=0;i<79;i++){tick(1,keys);sampleMotion();}
    check(g.mode==='foot' && !g.jack,'still seated');
    const {x,z}=w;
    const low=w.av.bones.Head.getWorldPosition(w.group.position.clone()).y-w.y;
    check(a.fall?.segments.length===15,'no physical fall');
    let minimum=Infinity, samples=0;
    const track=n=>{
      while (n--) {
        tick(1,keys);sampleMotion();
        for (const av of [w.av,a.officer]) {
          av.root.updateMatrixWorld(true);
          for (const side of [0,1]) {
            const gap=shoeGap(av,side,world,w.y);
            check(gap>=-.001,'shoe below road '+[samples,side,gap,av===w.av]);
            minimum=Math.min(minimum,gap);
          }
        }
        samples++;
      }
    };
    track(30);
    const braced=w.av.bones.Head.getWorldPosition(w.group.position.clone()).y-w.y;
    check(braced<low-.2,'no landing reaction '+[low,braced]);
    track(135);
    check(maxStep<.18,'joint snapped during extraction or recovery '+maxStep);
    check(a.landed && !a.fall,'missing road contact or stale simulation');
    check(w.x===x && w.z===z && !w.av.pt,'movement while detained');
    const h=name=>w.av.bones[name].getWorldPosition(w.group.position.clone()).y-w.y;
    const pose=['Hips','LeftLeg','RightLeg','Head','LeftHand','RightHand'].map(h);
    check(pose.slice(1,3).every(y=>y>.025 && y<.19),'floating knees '+pose);
    check(pose[4]>pose[3] && pose[5]>pose[3],'hands not raised '+pose);
    track(108);
    tick(47);
    check(!p.detained && !p.arrest.officer.root.visible && h('Hips')>.72,'release');
    Object.assign(origin,{x:w.x+1,y:w.y,z:w.z});
    p.report('vehicle',2);
    tick(155);
    check(p.detained && h('LeftLeg')<.19 && h('RightHand')>h('Head'),'on foot surrender');
    tick(180);
    check(!p.detained,'foot release');
    return {maxStep,frames,pose,braced,minimum,samples,patrolDoors:unit.model.doors.size};
  });
  assert.deepEqual(errors,[]);
  console.log(result);
}finally{await browser.close();}
