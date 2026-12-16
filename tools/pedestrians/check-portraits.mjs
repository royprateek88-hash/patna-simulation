// Check the gameplay cast in the normal loader, including split eye UVs,
// pooled expression state, and the rider/driver bind pose after baking.
import assert from 'node:assert/strict';
import { launch, openPage } from '../headless.mjs';

const {browser,context} = await launch({width:800,height:450});
try {
  const {page,errors} = await openPage(context,'?capture&intro=0&mode=custom&q=balanced&npc=standard&traffic=8');
  await page.waitForFunction(()=>window.__step,null,{timeout:150000});
  const result = await page.evaluate(async()=>{
    const {A,seatedPerson} = await import('/src/core/assets.js');
    const {Avatar,bakePose} = await import('/src/people/people.js');
    const {portraitFor} = await import('/src/pedestrians/portraits.js');
    const portraits = new Map([...A.people,A.hero,...A.pedestrians.filter(t=>!t.checkpoint)].map(t=>[t.name,t]));
    const textures = new Set(), tiles = new Set();
    for (const [name,tpl] of portraits) {
      const check=(ok,reason)=>{if(!ok) throw Error(name+': '+reason);};
      check(tpl.portrait,'missing texture');
      textures.add(tpl.portrait.map);
      tiles.add(tpl.portrait.tile.toArray().join());
      const actor = new Avatar(tpl), twin = new Avatar(tpl);
      check(actor.gaze && twin.gaze && actor.gaze!==twin.gaze,'shared gaze');
      actor.seed=1;
      let peak=0, low=1, range=0, speech=0;
      for(let i=0;i<330;i++) {
        actor.move(0,1/60,'talk','walk',i<120?.48:-.4,{standing:true,facePhase:0});
        const face=actor.face;
        const blink=face ? face.morphTargetInfluences[face.morphTargetDictionary.Blink] : actor.gaze.z;
        if(face) speech=Math.max(speech,face.morphTargetInfluences[face.morphTargetDictionary.Speak]);
        peak=Math.max(peak,blink);
        low=Math.min(low,blink);
        range=Math.max(range,Math.abs(actor.gaze.x));
        check(Math.abs(actor.turnRate)<=2.551,'turn snap');
      }
      check(peak>.96 && low<.18 && range>.04 && range<.106,'blink or gaze');
      check(!tpl.pedestrian || speech>.1,'silent face');
      check(twin.gaze.lengthSq()===0,'expression leak');
      actor.dispose(); twin.dispose();
    }
    for (const [i,tpl] of A.people.entries()) {
      const chair=seatedPerson(i,'drive'), rider=bakePose(tpl,'ride');
      if(!chair.some(m=>portraitFor(m.material) && m.geometry.attributes.faceRest) ||
         !rider.some(m=>portraitFor(m.mat) && m.geo.attributes.faceRest)) throw Error('Lost face on '+tpl.name);
    }
    window.__step(1/60,[],false);
    window.__game.draw();
    return {characters:portraits.size,tiles:tiles.size,textures:textures.size};
  });
  assert.deepEqual(errors,[]);
  assert.deepEqual(result,{characters:25,tiles:25,textures:1});
  console.log('PASS',result);
} finally {await browser.close();}
