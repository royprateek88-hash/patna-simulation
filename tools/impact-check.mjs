import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({width:800,height:450});
try {
  const { page, errors } = await openPage(context,'?capture&map=compact&q=low&traffic=0');
  await page.waitForFunction(()=>window.__game,null,{timeout:90000});
  const stats = await page.evaluate(async()=>{
    const { impactEffects } = await import('/src/render/impact.js');
    const { car, scene } = window.__game;
    const check = (ok,message) => {if(!ok) throw Error(message);};
    const { circleOBB } = await import('/src/core/collision.js');
    const wall = { x:0,z:0,c:1,s:0,hw:5,hl:5,bottom:0,top:2,
      footprint:[[-5,-5],[5,-5],[5,0],[0,0],[0,5],[-5,5],[-5,-5]] };
    const hit = (x,z,y=0,h) => circleOBB(x,z,.5,wall,{},y,h);
    check(!hit(3,3),'Empty corner inside bounding box blocked');
    check(!hit(.1,2,-3) && !hit(.1,2,3),'Prop blocked another deck');
    check(hit(.1,2,-3,3.5)?.x > .39,'Tall vehicle missed overhead obstacle');
    for (let i=0;i<2;i++) {
      check(hit(0,2)?.x === .5 && hit(-.1,2)?.x > .59,'Wall failed to push outward');
      wall.footprint.reverse();
    }
    const other = {x:0,z:car.dims.L-.08,y:car.y,yaw:0,speed:0,dims:car.dims,type:car.type,parked:true};
    const world = {near:()=>[],bounds:()=>null};
    const traffic = {near:()=>[]};
    const test = (speed,level) => {
      const body = Object.assign(Object.create(Object.getPrototypeOf(car)),car,{
        x:0,z:0,y:level,yaw:0,vx:0,vz:speed,spin:0,impact:0,impactContact:null,
      });
      body.collide(world,traffic,[{...other}]);
      return body;
    };
    check(!test(16,car.y+8).impact,'False collision between decks');
    const body=test(16,car.y);
    check(body.impact>15 && body.vz<16,'Collision failed to transfer momentum');
    check(Math.abs(body.impactContact.z-body.z-car.dims.L/2)<.01,'Contact missed front bumper');
    const effects=impactEffects(scene,{low:true}), mesh=scene.children.at(-1);
    effects.burst(test(2,car.y)); effects.update(1/60);
    check(!mesh.visible,'Scrape caused excessive debris');
    for(let i=0;i<4;i++)effects.burst(body,.3);
    effects.update(1/60);
    const peak=mesh.count;
    check(mesh.visible && peak===36 && mesh.instanceMatrix.array.every(Number.isFinite),'Particle pool invalid');
    for(let i=0;i<180;i++)effects.update(1/60);
    check(!mesh.visible && !mesh.count,'Particles did not expire');
    return {impact:body.impact,peak};
  });
  if(errors.length)throw Error(errors.join('\n'));
  console.log('PASS contact point, momentum, stacked decks, bounded debris and expiry',stats);
} finally { await browser.close(); }
