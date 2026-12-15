// Verify the actual streamed character, its animated fittings and the
// instanced version. Set OFFICER_SHOTS to save lossless in-engine views.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { launch, openPage } from './headless.mjs';

const dir = process.env.OFFICER_SHOTS;
const film = process.env.OFFICER_FRAMES;
const { browser, context } = await launch({ width:1536, height:864 });
try {
  const { page, errors, info } = await openPage(context,
    '?capture&intro=0&mode=custom&hour=15&weather=clear&q=balanced&traffic=40');
  await page.waitForFunction(()=>window.__step, null, { timeout:120000 });
  if (film) {
    await mkdir(film,{recursive:true});
    await page.exposeFunction('recordOfficer', (i, frame) =>
      writeFile(film+'/'+String(i).padStart(4,'0')+'.jpg',Buffer.from(frame.split(',')[1],'base64')));
  }
  const result = await page.evaluate(async ({capture,record}) => {
    const { A } = await import('/src/core/assets.js');
    const { selectAppearance } = await import('/src/pedestrians/cast.js');
    const { FarCrowd } = await import('/src/people/people-far.js');
    const g = window.__game, { car, camera, world } = g;
    const check = (ok, msg) => { if (!ok) throw Error(msg); };
    const { lookAtTraffic, officerBlink } = await import('/src/pedestrians/officer-face.js');
    for (const hz of [30,60,120,144]) {
      const rig = {hy:0, shoulderYaw:0, turnRate:0, gaze:{x:0,y:0}};
      let peak=0;
      for (let i=0;i<hz*6;i++) {
        rig.gt=i/hz;
        const before=rig.hy;
        lookAtTraffic(rig,i<hz ? 1 : -.85,1/hz,0);
        peak=Math.max(peak,officerBlink(rig.gt));
        check(Math.abs(rig.hy-before)<=2.551/hz && Math.abs(rig.gaze.x)<=.106,'Gaze snap at '+hz+' Hz');
        if (i===0) check(rig.gaze.x>rig.hy,'Eyes should lead the neck');
      }
      check(Math.abs(rig.hy+.85)<.001 && peak>.96,'Gaze settling or blink at '+hz+' Hz');
    }
    const civilian = A.pedestrians.find(t=>t.name==='patna-clerk');
    const tpl = A.pedestrians.find(t=>t.checkpoint);
    check(tpl && tpl.gender===1 && tpl.clips===civilian.clips, 'Officer unavailable');
    check(tpl.faceMap?.image.width===1024, 'Missing officer albedo');
    const shirt = t => t.root.getObjectByName('Fitted_shirt');
    check(shirt(tpl) && shirt(tpl).geometry!==shirt(civilian).geometry &&
      shirt(tpl).material!==shirt(civilian).material && shirt(civilian).material.map, 'Shared clothing modified');
    for (const post of world.cityPosts) {
      const agent={role:'police', sidewalk:{post}, s:1, ph:.92, tpl:4};
      selectAppearance(agent,A.pedestrians,A.castBase,.88);
      check(A.templates[agent.visualTpl]===tpl,'Unexpected model for '+post.name);
    }
    const site = world.cityPosts.find(s=>s.name.includes('Gandhi Maidan'));
    Object.assign(car,{x:site.x-29*site.tx+1.7*site.nx, z:site.z-29*site.tz+1.7*site.nz,
      y:site.y, yaw:Math.atan2(site.tx,site.tz), speed:0, vx:0, vz:0, spin:0});
    const deadline=performance.now()+30000;
    while (!site.agent || !world.streetTiles.readyAt(site.x,site.z)) {
      check(performance.now()<deadline,'Checkpoint timed out');
      window.__step(1/60, [], true);
      await new Promise(requestAnimationFrame);
    }
    const a=site.agent;
    check(A.templates[a.visualTpl]===tpl,'Live post received a different character');
    g.setSceneryFocus({x:a.x,y:a.y,z:a.z});
    function aim(front, side, h, target, fov) {
      const sn=Math.sin(a.yaw), cs=Math.cos(a.yaw);
      camera.position.set(a.x+sn*front+cs*side,a.y+h,a.z+cs*front-sn*side);
      camera.fov=fov;camera.updateProjectionMatrix();
      camera.lookAt(a.x,a.y+target,a.z);camera.updateMatrixWorld();
    }
    const shots={};
    function view(key,...pose) {
      aim(...pose);g.draw();
      if (capture) shots[key]=g.renderer.domElement.toDataURL();
    }
    aim(3,0,1.45,1,35);
    let min=1,max=-1, open=1, closed=0, eyeRange=0, speed=0, shoulder=0;
    const frames = 420;
    for (let i=0;i<frames;i++) {
      window.__step(1/60,[],i%30===0);
      if (i%30===0) await new Promise(requestAnimationFrame);
      if (a.av) {
        const {hy,face,gaze,turnRate,shoulderYaw}=a.av;
        const closure=face.morphTargetInfluences[face.morphTargetDictionary.Blink];
        open=Math.min(open,closure); closed=Math.max(closed,closure);
        speed=Math.max(speed,Math.abs(turnRate)); shoulder=Math.max(shoulder,Math.abs(shoulderYaw));
        eyeRange=Math.max(eyeRange,Math.abs(gaze.x));
        min=Math.min(min,hy); max=Math.max(max,hy);
        if (capture && !shots.front && i>45 && Math.abs(a.av.hy)<.13 && closure<.24) {
          view('close',.88,-.04,1.58,1.545,31);
          view('front',1.43,-.08,1.52,1.44,35);
          view('wide',4,-2,1.5,.98,36);
          aim(3,0,1.45,1,35);
        }
      }
      if (record && i>=60) {
        const t=(i-60)/359, ease=t*t*(3-2*t);
        aim(1.08+1.22*ease,-.17-.53*ease,1.565-.025*ease,1.535-.27*ease,32);
        g.draw();
        await window.recordOfficer(i-60,g.renderer.domElement.toDataURL('image/jpeg',.98));
      }
    }
    check(open<.2 && closed>.96, 'Eyelid closure incomplete');
    check(speed<=2.551 && eyeRange>.01 && eyeRange<=.106 && shoulder>.01,'Unnatural gaze');
    check(max-min>.1 && a.av?.tpl===tpl,'No animated gaze');
    const kit = a.av.meshes.filter(m=>m.material.name==='Constable fittings');
    check(kit.length===2 && kit[0].visible && !kit[1].visible,'Near uniform missing');
    for (const mesh of kit) {
      const { skinIndex:j, skinWeight:w }=mesh.geometry.attributes;
      for (let i=0;i<w.count;i++) {
        let sum=0;
        for (let k=0;k<4;k++) {
          check(j.getComponent(i,k)<mesh.skeleton.bones.length,'Unbound uniform');
          sum+=w.getComponent(i,k);
        }
        check(Math.abs(sum-1)<1e-5,'Invalid skin weights');
      }
    }
    view('checkpoint',4,-2,1.5,.98,36);
    view('portrait',1.5,-.15,1.56,1.48,35);
    view('uniform',2.4,-.35,1.52,1.29,33);
    view('side',2.15,1.35,1.5,1.32,31);
    aim(10,0,1.65,1,24);
    for(let i=0;i<12;i++) window.__step(1/60,[],false);
    check(!kit[0].visible && kit[1].visible,'No compact switch');
    view('compact',10,0,1.65,1,24);
    const far=new FarCrowd(g.scene,[tpl],1);
    far.prepare(0);far.bake(Infinity);far.begin();
    check(far.add({...a,visualTpl:0},1/60),'Instancing failed');
    far.end();
    check(far.sets[0].parts.some(p=>p.mesh.visible && p.mesh.material.name==='Constable fittings'),'Far uniform missing');
    a.av.root.visible=false;
    g.draw();
    return {site:site.name, posts:world.cityPosts.length, gazeRange:max-min, open, closed, eyeRange, speed, shoulder,
      triangles:kit.map(m=>m.geometry.index.count/3), shots};
  },{capture:Boolean(dir),record:Boolean(film)});
  const {shots,...stats}=result;
  if(dir) {
    await mkdir(dir,{recursive:true});
    for (const [key,src] of Object.entries(shots)) await writeFile(dir+'/'+key+'.png', Buffer.from(src.split(',')[1],'base64'));
  }
  assert.deepEqual(errors,[]);
  assert.ok(!info.some(v=>v.includes('checkpoint officer unavailable')));
  console.log('PASS',stats);
} finally { await browser.close(); }
