// Fixed-seed colour comparisons at the same simulation time. Read pixels
// synchronously only in this diagnostic run, never in timing trials.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {launch,openPage,ROOT} from './headless.mjs';
const base=process.env.PATNA_BASE,out=process.env.OUT;
assert.ok(base && out);
fs.mkdirSync(out,{recursive:true});
const {browser}=await launch({width:1280,height:720});
try {
  for(const [variant,sourceRoot] of [['A',base],['B',ROOT]]){
    const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1});
    await context.addInitScript(()=>{let n=77;Math.random=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);});
    const {page,errors}=await openPage(context,'?capture&debug&intro=0&mode=custom&hour=15&weather=clear&loc=marine-drive&q=balanced&traffic=48&simSeed=77',{sourceRoot});
    await page.waitForFunction(()=>window.__step,null,{timeout:180000});
    for(const name of ['drive','Maidan tricolour','chowpati selfie']){
      const result=await page.evaluate(async name=>{
        const g=__game,c=g.camera,gl=g.renderer.getContext();
        if(name==='drive'){
          for(let i=0;i<90;i++)__step(1/60,i<60?['KeyW']:[],i%5===4);
        }else{
          const mesh=g.scene.getObjectByName(name);
          if(!mesh?.visible || !mesh.frustumCulled) throw Error('visibility changed '+name);
          mesh.geometry.computeBoundingSphere();
          const at=mesh.localToWorld(mesh.geometry.boundingSphere.center.clone());
          const normal=at.clone().fromBufferAttribute(mesh.geometry.attributes.normal,0).transformDirection(mesh.matrixWorld);
          g.setSceneryFocus(at);
          c.position.copy(at).addScaledVector(normal,8);
          c.lookAt(at);c.updateMatrixWorld();
          for(let i=0;i<120;i++){
            g.draw();
            if(i>30 && g.world.streetTiles.coreReady(c.position,at) && !g.world.chunks.urgent)break;
            await new Promise(requestAnimationFrame);
          }
        }
        g.draw();
        return {width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,image:g.renderer.domElement.toDataURL('image/png').split(',')[1]};
      },name);
      const image=Buffer.from(result.image,'base64');
      const file=path.join(out,name.replaceAll(' ','-'));
      fs.writeFileSync(file+'-'+variant+'.png',image);
      if(variant==='B'){
        const raw=buf=>sharp(buf).removeAlpha().raw().toBuffer();
        const a=await raw(file+'-A.png'),b=await raw(image);
        assert.equal(a.length,b.length);
        let total=0,over=0,center=0,n=0;
        for(let i=0;i<a.length;i++){
          const delta=Math.abs(a[i]-b[i]),x=Math.floor(i/3)%result.width,y=Math.floor(i/3/result.width);
          total+=delta;if(delta>8)over++;
          if(Math.abs(x-result.width/2)<160 && Math.abs(y-result.height/2)<90){center+=delta;n++;}
        }
        console.log(JSON.stringify({name,width:result.width,height:result.height,meanAbsoluteChannelError:total/a.length,centerError:center/n,fractionOver8:over/a.length}));
      }
    }
    assert.deepEqual(errors,[]);
    await context.close();
  }
}finally{await browser.close();}
