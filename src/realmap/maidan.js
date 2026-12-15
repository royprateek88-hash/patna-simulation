// Gandhi Maidan, Patna. The park and footway centre lines are OSM geometry.
// Widths, untagged entrances, finishes and fittings are visual estimates.
import * as THREE from 'three';
import { box, cyl, merge, paint, rng } from '../core/geo.js';
import { signTexture } from '../core/tex.js';
import { grillTexture } from '../world/city-atlas.js';
import { boundary, paths } from './maidan-survey.js';
import { maidanContains } from './landmark-patch.js';
import { GROUND } from './data.js';

const edges = [];
let perimeter = 0;
for (let i=0;i<boundary.length;i++) {
  const [x,z]=boundary[i], [bx,bz]=boundary[(i+1)%boundary.length];
  const length=Math.hypot(bx-x,bz-z);
  edges.push({x,z,u:(bx-x)/length,v:(bz-z)/length,length,start:perimeter});
  perimeter+=length;
}
const along = (e,t) => [e.x+t*e.u,e.z+t*e.v];
// Snap the approaches to the boundary. The east gate has a surveyed number.
const gates = [[-195,185],[-92,222],[-46,339],[-94.5,560.2],[-142,730],[-260,825],
  [-358.3,838.5],[-508,793],[-554,665],[-521,540],[-487,455],[-397,263],[-300,184]].map(([x,z])=>{
  let best=Infinity, gate;
  for (const e of edges) {
    const t=Math.min(e.length,Math.max(0,(x-e.x)*e.u+(z-e.z)*e.v));
    const [a,b]=along(e,t), d=Math.hypot(x-a,z-b);
    if (d<best) { best=d; gate={x:a,z:b,u:e.u,v:e.v,s:e.start+t}; }
  }
  return gate;
});
export const nearGate = (x,z) => gates.some(g => Math.abs((x-g.x)*g.u+(z-g.z)*g.v)<7 && Math.hypot(x-g.x,z-g.z)<26);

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
  flag.name='Maidan tricolour'; scene.add(flag);
}

export function gandhiMaidan(scene,W,terrain,low) {
  paradeTracks(scene,W,low);
  const masonry=[], rails=[], signs=[], eastSigns=[];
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
        const t=start+len*j, [x,z]=along(e,t+len/2);
        if ([0,.25,.5,.75,1].some(f=>road(...along(e,t+f*len),.84))) continue;
        const [px,pz]=along(e,t), y=terrain.at(x,z);
        block(.4,.68,len,x,y+.34,z,yaw,0xb46852);
        block(.5,.1,len,x,y+.73,z,yaw,0xedcfaf);
        block(.55,2,.55,px,y+1,pz,yaw,0xe6be9b);
        block(.68,.13,.68,px,y+2,pz,yaw,0xa44d39);
        block(.12,.085,len,x,y+1.86,z,yaw,0x25563e);
        const panel=new THREE.PlaneGeometry(len,1.1).rotateY(yaw+Math.PI/2).translate(x,y+1.32,z);
        const uv=panel.attributes.uv;
        for (let k=0;k<uv.count;k++) uv.setX(k,uv.getX(k)*len);
        rails.push(panel.toNonIndexed());
        W.addOBB(x,z,.28,len/2,yaw,y,2);
      }
    }
  }
  const installed=[];
  for (const g of gates) {
    const {u,v}=g, yaw=Math.atan2(u,v);
    // The road mesh can reach inside the park at the eastern entrance.
    // Move only the masonry inwards, keeping the access axis and boundary.
    let x=g.x, z=g.z, inset=0;
    while (inset<12 && [-5,5].some(t=>road(x+u*t,z+v*t,1.1))) {
      inset+=.5; x=g.x-v*inset; z=g.z+u*inset;
    }
    if (inset>=12) continue;
    const y=terrain.at(x,z);
    for (const side of [-1,1]) {
      const a=x+side*u*5,b=z+side*v*5;
      block(1.1,5.6,1.1,a,y+2.8,b,yaw,0xd98666);
      block(1.5,.38,1.5,a,y+.19,b,yaw,0x8c4936);
      block(1.42,.28,1.42,a,y+5.59,b,yaw,0xf6d4aa);
      W.addOBB(a,b,.62,.62,yaw,y,5.7);
    }
    block(.68,1.25,9.1,x,y+4.93,z,yaw,0x914030);
    for (const d of [-1,1]) (g===gates[6]?eastSigns:signs).push(new THREE.PlaneGeometry(8.8,1.18)
      .rotateY(yaw+d*Math.PI/2).translate(x+d*.37*v,y+4.93,z-d*.37*u).toNonIndexed());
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
  for (const group of [signs,eastSigns]) {
    if (!group.length) continue;
    const map=signTexture(group===eastSigns ? ['गांधी मैदान  •  गेट ७','GANDHI MAIDAN  •  GATE 7'] : ['गांधी मैदान  •  पटना','GANDHI MAIDAN'],{hwy:true,w:1024,h:160,bg:'#285440',font:'bold 58px "Kohinoor Devanagari", Arial, sans-serif'});
    scene.add(new THREE.Mesh(merge(group),new THREE.MeshStandardMaterial({map,roughness:.8})));
  }
  W.maidanInfo={perimeter,gates:installed,paths:W.maidanPaths.length};
}
