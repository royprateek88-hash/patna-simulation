// Gandhi Maidan, Patna. The park and footway centre lines are OSM geometry.
// Widths, untagged entrances, finishes and fittings are visual estimates.
import * as THREE from 'three';
import { box, cyl, merge, paint, rng } from '../core/geo.js';
import { grillTexture } from '../world/city-atlas.js';
import { boundary, paths } from './maidan-survey.js';
import { maidanContains } from './landmark-patch.js';
import { GROUND } from './data.js';

import { edges, gates, along, perimeter, nearGate } from './maidan-gates.js';
export { nearGate };

function paradeTracks(scene,W,low) {
  // One clipped, mipmapped surface for all crossings. No stacked strips at
  // intersections. The same mask supplies foot contacts and grass exclusions.
  const canvas=document.createElement('canvas'), scale=low ? 1 : 2;
  const w=canvas.width=720*scale, h=canvas.height=540*scale;
  const ctx=canvas.getContext('2d');
  ctx.scale(scale,scale);
  const line=pts=>{
    ctx.beginPath();
    for (const [x,z] of pts) ctx.lineTo(z-150,-x-30);
  };
  line(boundary); ctx.closePath(); ctx.clip();
  ctx.lineCap='round'; ctx.lineJoin='round';
  const random=rng(323806665);
  for (const [id,pts] of Object.entries(paths)) {
    const loop=id==='484256164', parade=+id<=323806667;
    const width=loop?4.8:parade?(+id===323806666?7:11):3.7;
    line(pts);
    for (const [extra,color] of [[1.5,'#a98966'],[.5,'#995a40'],[0,loop?'#ce9972':parade?'#bd724d':'#c38f69']]) {
      ctx.strokeStyle=color; ctx.lineWidth=width+extra; ctx.stroke();
    }
    if (parade) {
      ctx.lineWidth=width*.58; ctx.strokeStyle='#ca815a'; ctx.stroke();
    }
  }
  // The public square at the statue and the reviewing platform.
  ctx.fillStyle='#bb8775';
  ctx.fillRect(253.5-150-16,137.1-30-15,32,30);
  ctx.fillRect(493-150,276-30,28,19);
  const pixels=ctx.getImageData(0,0,w,h), mask=new Uint8Array(w*h);
  for (let i=0;i<mask.length;i++) {
    if (!pixels.data[i*4+3]) continue;
    const shade=.88+random()*.21;
    for (let j=0;j<3;j++) pixels.data[i*4+j]*=shade;
    mask[i]=pixels.data[i*4+3];
  }
  ctx.putImageData(pixels,0,0);
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace; map.anisotropy=low?2:8;
  const mat=new THREE.MeshStandardMaterial({map,roughness:1,alphaTest:.31,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  // Fine gravel remains visible at walking height independently of mask resolution.
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec2 p = vMapUv * vec2(720.,540.);
      float grit = fract(52.982 * fract(dot(floor(p*38.),vec2(.06711,.005837))));
      float fade = 1.-smoothstep(.012,.065,length(fwidth(p)));
      diffuseColor.rgb *= .89 + .22*mix(.5,grit,fade);
    `);
  };
  const plane=new THREE.PlaneGeometry(720,540).rotateX(-Math.PI/2).rotateY(-Math.PI/2);
  const mesh=new THREE.Mesh(plane,mat);
  mesh.position.set(-300,GROUND+.17,510); mesh.receiveShadow=true; mesh.name='Gandhi Maidan parade tracks';
  scene.add(mesh);
  W.maidanTrail=(x,z)=>x< -30 && x> -570 && z>=150 && z<870 &&
    mask[Math.floor((-x-30)*scale)*w+Math.floor((z-150)*scale)]>=80;
  W.maidanPaths=Object.values(paths);
}

// The hoist is fixed. A wave travels towards the free edge in simulation time.
function paradeFlag(scene,W,x,z) {
  const canvas=document.createElement('canvas'); canvas.width=384; canvas.height=256;
  const ctx=canvas.getContext('2d');
  for (const [i,tone] of ['#ff9933','#ffffff','#138808'].entries()) {
    ctx.fillStyle=tone; ctx.fillRect(0,Math.floor(i*256/3),384,86);
  }
  ctx.translate(192,128); ctx.fillStyle=ctx.strokeStyle='#000080';
  ctx.beginPath(); ctx.arc(0,0,38,0,Math.PI*2); ctx.lineWidth=3; ctx.stroke();
  ctx.beginPath(); ctx.arc(0,0,6,0,Math.PI*2); ctx.fill();
  ctx.lineWidth=1.8;
  for (let i=0;i<24;i++) {
    ctx.rotate(Math.PI/12); ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(0,37); ctx.stroke();
  }
  const map=new THREE.CanvasTexture(canvas); map.colorSpace=THREE.SRGBColorSpace;
  const cloth=new THREE.MeshStandardMaterial({map,side:THREE.DoubleSide,roughness:.85});
  const time=W.maidanFlagTime={value:0};
  cloth.onBeforeCompile=shader=>{
    shader.uniforms.uTime=time;
    shader.vertexShader='uniform float uTime;\n'+shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      float p = uv.x*8.0-uTime*3.4;
      transformed.z += uv.x*(.46*sin(p)+.14*sin(p*2.3+uv.y*1.8));
      transformed.y += uv.x*(.14*sin(p*.75+uv.y)-.31);
      transformed.x -= uv.x*.18;
    `);
  };
  const flag=new THREE.Mesh(new THREE.PlaneGeometry(4.5,3,28,8).translate(2.28,0,0),cloth);
  flag.rotation.y=-1.34; flag.position.set(x,GROUND+18.42,z);
  flag.userData.warmOnLoad=true;
  flag.name='Maidan tricolour'; scene.add(flag);
}

export function gandhiMaidan(scene,W,terrain,low) {
  paradeTracks(scene,W,low);
  const masonry=[], rails=[], signs=[];
  // Both faces of all 13 gates share a single atlas.
  const atlas=document.createElement('canvas');
  atlas.width=1024; atlas.height=1024;
  const ctx=atlas.getContext('2d');
  ctx.textAlign='center'; ctx.fillStyle='#203b65'; ctx.fillRect(0,0,1024,1024);
  gates.forEach((g,i)=>{
    const x=i%4*256, y=Math.floor(i/4)*256;
    ctx.strokeStyle='#ffedc1'; ctx.lineWidth=5; ctx.strokeRect(x+10,y+10,236,236);
    ctx.fillStyle='#fff4da';ctx.font='bold 36px sans-serif';
    ctx.fillText('गांधी मैदान',x+128,y+55,208);
    ctx.font='bold 120px Arial';ctx.fillText(i+1,x+128,y+170);
    ctx.font='bold 24px Arial';ctx.fillText('GANDHI MAIDAN',x+128,y+219,210);
  });
  const block=(w,h,d,x,y,z,yaw,c)=>masonry.push(paint(box(w,h,d,x,y,z,yaw),c));
  const road=(x,z,pad)=>{
    const cls=W.streetCls(x,z,pad);
    return cls>=0 && cls<5;
  };
  // Split each surveyed edge at the gate jambs and then into short fence
  // panels. Keep the road clear, including on long diagonal edges.
  for (const e of edges) {
    const cuts=[0,e.length];
    for (const g of gates) for (const t of [g.s-e.start-5,g.s-e.start+5]) if (t>0 && t<e.length) cuts.push(t);
    cuts.sort((a,b)=>a-b);
    const yaw=Math.atan2(e.u,e.v);
    for (let i=1;i<cuts.length;i++) {
      const start=cuts[i-1], end=cuts[i], mid=e.start+(start+end)/2;
      if (gates.some(g=>Math.abs(g.s-mid)<5)) continue;
      const panels=Math.ceil((end-start)/5.4), len=(end-start)/panels;
      if (len<.15) continue;
      for (let j=0;j<panels;j++) {
        const t=start+len*j;
        // The surveyed fence sometimes coincides with the rendered kerb.
        // Follow the kerb inland, leaving genuine street crossings clear.
        let inset=0;
        const inner=s=>[e.x+e.u*s-e.v*inset,e.z+e.v*s+e.u*inset];
        while (inset<=3 && [0,.25,.5,.75,1].some(f=>road(...inner(t+f*len),.84))) inset+=.5;
        if(inset>3) continue;
        const [x,z]=inner(t+len/2), [px,pz]=inner(t), y=terrain.at(x,z);
        block(.4,.68,len,x,y+.34,z,yaw,0xb46852);
        block(.5,.1,len,x,y+.73,z,yaw,0xedcfaf);
        if (!gates.some(g=>Math.abs(g.s-e.start-t)<5.9)) {
          block(.55,2,.55,px,y+1,pz,yaw,0xe6be9b);
          block(.68,.13,.68,px,y+2,pz,yaw,0xa44d39);
        }
        block(.12,.085,len,x,y+1.86,z,yaw,0x25563e);
        const panel=new THREE.PlaneGeometry(len,1.1).rotateY(yaw+Math.PI/2).translate(x,y+1.32,z);
        const uv=panel.attributes.uv;
        for (let k=0;k<uv.count;k++) uv.setX(k,uv.getX(k)*len);
        rails.push(panel.toNonIndexed());
        W.addOBB(x,z,.28,len/2,yaw,y,2).maidan=true;
      }
    }
  }
  const installed=[], thresholds=[];
  for (const g of gates) {
    const {u,v}=g, yaw=Math.atan2(u,v);
    // The road mesh can reach inside the park at the eastern entrance.
    // Move only the masonry inwards, keeping the access axis and boundary.
    let x=g.x, z=g.z, inset=0;
    while (inset<12 && [-5,5].some(t=>road(x+u*t,z+v*t,1.1))) {
      inset+=.5; x=g.x-v*inset; z=g.z+u*inset;
    }
    if (inset>=12) continue;
    const y=terrain.at(x,z), id=gates.indexOf(g), iron=0x242627;
    for (const side of [-1,1]) {
      const a=x+side*u*5,b=z+side*v*5;
      // Gate 10 reference. Dressed stone piers, recessed plaques and lamps.
      block(1.15,3.24,1.15,a,y+1.62,b,yaw,0x615553);
      for (const [h,w,d] of [[.18,1.42,.36],[.46,1.25,.18],[2.95,1.23,.11],[3.21,1.39,.16]]) {
        block(w,d,w,a,y+h,b,yaw,0xa18a79);
      }
      masonry.push(paint(cyl(.51,.96,.42,4,a,y+3.50,b).translate(-a,0,-b)
        .rotateY(yaw+Math.PI/4).translate(a,0,b),0x76615a));
      masonry.push(paint(cyl(.08,.13,.26,8,a,y+3.84,b),iron),
        paint(cyl(.24,.11,.32,10,a,y+4.12,b),0xffe4b1),paint(cyl(.13,.3,.12,10,a,y+4.34,b),iron));
      W.lampPos?.push([a,y+4.1,b,3.5]);
      W.addOBB(a,b,.68,.68,yaw,y,3.7).maidan=true;
      for (const d of [-1,1]) {
        const face=new THREE.PlaneGeometry(.97,.97).rotateY(yaw+d*Math.PI/2)
          .translate(a+d*.59*v,y+2.18,b-d*.59*u);
        const uv=face.attributes.uv;
        for (let i=0;i<uv.count;i++) uv.setXY(i,(id%4+uv.getX(i))/4,(3-Math.floor(id/4)+uv.getY(i))/4);
        signs.push(face.toNonIndexed());
        block(.06,.82,.74,a+d*.58*v,y+1.1,b-d*.58*u,yaw,0x897567);
        block(.05,.69,.61,a+d*.61*v,y+1.1,b-d*.61*u,yaw,0x4a4141);
      }
      // Open leaves sit inside the wall, with an unobstructed centre.
      const leaf=(t,h,len,height,width)=>block(len,height,width,x+side*4.29*u-v*t,y+h,z+side*4.29*v+u*t,yaw,iron);
      for (const h of [.27,1.21,2.14]) leaf(2.1,h,4.3,h===.27?.35:.17,.12);
      for (let i=0;i<=24;i++) {
        const h=2.32+.48*(1-i/24)**2;
        leaf(.175*i,h/2+.07,i%6===0?.095:.042,h,.075);
      }
      W.addOBB(x+side*4.29*u-2.1*v,z+side*4.29*v+2.1*u,2.15,.08,yaw,y,2.9).maidan=true;
    }
    // Continue the paved entrance to the kerb without covering road lanes.
    let reach=0;
    while (reach<7 && ![-4,-2,0,2,4].some(t=>road(x+u*t+v*(reach+.5),z+v*t-u*(reach+.5),.12))) reach+=.5;
    const depth=reach+4, cx=x+v*(reach-4)/2, cz=z-u*(reach-4)/2;
    for (let j=0;j<depth*2;j++) {
      const t=(j+.5)/2-4;
      block(.5,.13,8.24,x+v*t,y+.025,z-u*t,yaw,j%2?0xb89983:0xb4937f);
    }
    thresholds.push({cx,cz,u,v,depth,y:y+.09});
    installed.push([x,z]);
  }
  // Reviewing dais facing the parade rectangle.
  const yaw=-.23, x=-287, z=507;
  for (let i=0;i<5;i++) block(10-i*.8,.19,18-i*.8,x,GROUND+.17+.095+i*.19,z,yaw,i%2?0xbb6950:0xe1b799);
  W.addOBB(x,z,5,9,yaw,GROUND,1.2);
  masonry.push(paint(cyl(.065,.145,19,12,x,GROUND+10.6,z),0xd7d6cd));
  paradeFlag(scene,W,x,z);
  // Scale cues along the walking circuit. Leave the rally ground unobstructed.
  for (const e of edges) for (let t=12;t<e.length;t+=34) {
    const [a,b]=along(e,t), x=a-4*e.v, z=b+4*e.u;
    if (!maidanContains(boundary,x,z) || nearGate(x,z) || road(x,z,1) || W.maidanTrail(x,z)) continue;
    const y=terrain.at(x,z), yaw=Math.atan2(e.u,e.v);
    masonry.push(paint(cyl(.055,.12,5.7,8,x,y+2.85,z),0x364b42));
    block(.63,.18,.42,x,y+5.7,z,yaw,0xf4edd7);
    W.lampPos?.push([x,y+5.55,z,4.1]);
    W.addOBB(x,z,.12,.12,yaw,y,5.7);
    const bx=x+e.u*3, bz=z+e.v*3;
    if (W.maidanTrail(bx,bz) || nearGate(bx,bz) || road(bx,bz,1.6)) continue;
    for (const side of [-1,1]) {
      block(.5,.42,.13,bx+side*.78*e.u,y+.21,bz+side*.78*e.v,yaw,0xbba994);
    }
    block(.56,.11,2.1,bx,y+.47,bz,yaw,0xbc6943);
    block(.095,.47,2.1,bx+.25*e.v,y+.76,bz-.25*e.u,yaw,0xa95a3f);
    W.addOBB(bx,bz,.3,1.05,yaw,y,1);
  }
  const wall=new THREE.Mesh(merge(masonry),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.89}));
  wall.name='Gandhi Maidan wall'; wall.castShadow=wall.receiveShadow=true; scene.add(wall);
  if (rails.length) {
    const mesh=new THREE.Mesh(merge(rails),new THREE.MeshStandardMaterial({map:grillTexture(),alphaTest:.45,side:THREE.DoubleSide,color:0x2f5a3c}));
    mesh.name='Maidan ironwork';scene.add(mesh);
  }
  if (signs.length) {
    const map=new THREE.CanvasTexture(atlas);
    map.colorSpace=THREE.SRGBColorSpace; map.anisotropy=4;
    scene.add(new THREE.Mesh(merge(signs),new THREE.MeshStandardMaterial({map,roughness:.8})));
  }
  W.maidanEntry=(x,z)=>{
    if (!nearGate(x,z)) return null;
    for(const g of thresholds) {
      const a=x-g.cx,b=z-g.cz;
      if(Math.abs(a*g.u+b*g.v)<4.12 && Math.abs(a*g.v-b*g.u)<g.depth/2) return g.y;
    }
    return null;
  };
  W.maidanInfo={perimeter,gates:installed,paths:W.maidanPaths.length};
}
