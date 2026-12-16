// Render a sliding 36 cm strip straddling the asphalt/barrier seam.
// A short far plane prevents the ground or the second deck masking holes.
import {launch,openPage} from './headless.mjs';
const {browser,context}=await launch({width:960,height:540});
try {
  const {page,errors}=await openPage(context,'?capture&loc=marine-drive&at=rajpath-upper&mode=custom&time=day&q=high');
  await page.waitForFunction(()=>window.__game,null,{timeout:120000});
  const rows=await page.evaluate(async(all)=>{
    const THREE=await import('three');
    const {world:w,renderer:r}=window.__game;
    const scene=new THREE.Scene(), m=new THREE.MeshBasicMaterial({color:0xffffff});
    scene.background=new THREE.Color(0);
    for(const mesh of w.bridges.meshes) if(mesh.isMesh && !mesh.isInstancedMesh){
      const copy=new THREE.Mesh(mesh.geometry,m);
      copy.matrix.copy(mesh.matrixWorld);copy.matrixAutoUpdate=false;
      scene.add(copy);
    }
    const cam=new THREE.OrthographicCamera(-.18,.18,.55,-.55,.05,2.42);
    const target=new THREE.WebGLRenderTarget(96,48), pixels=new Uint8Array(96*48*4);
    const old=r.getRenderTarget(), rows=[];
    // Sweep the actual GLSL filter across a full repeat at several pixel widths.
    // A period-wide footprint must keep a constant colour as the camera moves.
    const {RX_NOISE}=await import('/src/realmap/road-look.js');
    const test=new THREE.Scene();
    const shader=new THREE.ShaderMaterial({
      vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:RX_NOISE+`
        void main(){
          float phase=gl_FragCoord.x/96.;
          float w=gl_FragCoord.y<24. ? 1. : .125;
          gl_FragColor=vec4(rxBand(phase*1.6,1.6,.8,w*1.6),
            rxBand(phase*9.,9.,3.6,w*9.),rxBand(phase*2.,2.,1.,w*2.),1.);
        }`,
    });
    const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),shader);
    test.add(quad); quad.frustumCulled=false;
    r.setRenderTarget(target);r.render(test,cam);r.readRenderTargetPixels(target,0,0,96,48,pixels);
    for(const [channel,expected] of [.5,.4,.5].entries()){
      for(const y of [0,47]){
        let sum=0;
        for(let x=0;x<96;x++){
          const value=pixels[(96*y+x)*4+channel]/255;
          if(y===0 && Math.abs(value-expected)>.005)throw Error('Unstable distant stripe');
          sum+=value;
        }
        if(Math.abs(sum/96-expected)>.005)throw Error('Paint coverage changed during motion');
      }
    }
    quad.geometry.dispose();shader.dispose();
    r.setRenderTarget(target);
    for(const d of w.bridges.decks.filter(d=>all ? !d.foot && !d.slip && d.len>5 : d.tier || (!d.foot && d.len>220 && /Bailey Road|Atal Path/.test(d.name)))){
      let gaps=0, frames=0, worst=0;
      for(const side of [-1,1])for(let j=0;j<(all?9:14);j++){
        const i=all?Math.floor((d.p.length-2)*j/8):Math.floor(d.p.length*.44)+Math.floor(j/4);
        const [a,b]=d.p[i],[u,v]=d.p[i+1],len=Math.hypot(u-a,v-b);
        const dx=(u-a)/len,dz=(v-b)/len,t=all ? .5 : (j%4+1)/5;
        const x=a+(u-a)*t-side*dz*(d.hwV-.45),z=b+(v-b)*t+side*dx*(d.hwV-.45);
        cam.position.set(x,d.y[i]+(d.y[i+1]-d.y[i])*t+2,z);
        cam.up.set(dx,0,dz);cam.lookAt(x,cam.position.y-1,z);
        r.render(scene,cam,target);r.readRenderTargetPixels(target,0,0,96,48,pixels);
        let holes=0;
        for(let k=0;k<pixels.length;k+=4)if(pixels[k]<32)holes++;
        gaps+=holes;worst=Math.max(worst,holes);frames++;
      }
      rows.push({id:d.id,name:d.name,tier:d.tier,frames,gaps,worst});
    }
    r.setRenderTarget(old);target.dispose();m.dispose();
    return rows;
  },process.argv.includes('--all'));
  console.log({decks:rows.length,frames:rows.reduce((a,b)=>a+b.frames,0),gaps:rows.reduce((a,b)=>a+b.gaps,0),
    failures:rows.filter(r=>r.gaps)},errors);
  if(errors.length || !rows.some(d=>d.tier===2) || rows.some(d=>d.gaps))process.exitCode=1;
}finally{await browser.close()}
