// The actual driving, door and skeletal animation paths, stepped at 60 Hz.
import assert from 'node:assert/strict';
import { launch,openPage } from './headless.mjs';
const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&intro=0&loc=marine-drive&q=low&traffic=0&car=Fortuner');
  await page.waitForFunction(()=>window.__step,null,{timeout:120000});
  const result=await page.evaluate(async()=>{
    const g=__game,{car:v,walker:w,police:p,world}=g;
    const check=(condition,message)=>{if(!condition) throw Error(message);};
    const tick=(n,keys=[])=>{while(n--) __step(1/60,keys,false);};
    const origin={x:v.x-3*Math.cos(v.yaw),z:v.z+3*Math.sin(v.yaw),y:v.y,yaw:v.yaw,hp:4,mode:'stand'};
    world.cityPosts=[{agent:origin}];
    p.report('patrol',3);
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
    tick(50,keys);
    check(g.mode==='foot' && !g.jack,'still seated');
    const {x,z}=w;
    tick(90,keys);
    check(w.x===x && w.z===z && !w.av.pt,'movement while detained');
    const h=name=>w.av.bones[name].getWorldPosition(w.group.position.clone()).y-w.y;
    const pose=['Hips','LeftLeg','RightLeg','Head','LeftHand','RightHand'].map(h);
    check(pose.slice(1,3).every(y=>y>.025 && y<.19),'floating knees '+pose);
    check(pose[4]>pose[3] && pose[5]>pose[3],'hands not raised '+pose);
    tick(155);
    check(!p.detained && !p.arrest.officer.root.visible && h('Hips')>.72,'release');
    Object.assign(origin,{x:w.x+1,y:w.y,z:w.z});
    p.report('vehicle',2);
    tick(155);
    check(p.detained && h('LeftLeg')<.19 && h('RightHand')>h('Head'),'on foot surrender');
    tick(180);
    check(!p.detained,'foot release');
    return {frames,pose};
  });
  assert.deepEqual(errors,[]);
  console.log(result);
}finally{await browser.close();}
