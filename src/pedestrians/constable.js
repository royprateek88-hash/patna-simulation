// Tailored to the bind pose of the adult male in patna-clerk.glb. The
// clothing, face and movement data stay shared with the source character.
// All the uniform fittings use one textured skin per level of detail.
import { faceShader } from './officer-face.js';
import * as THREE from 'three';
import { clone } from '../../lib/addons/SkeletonUtils.js';

function atlas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d');
  const cells = {};
  function patch(key, base, paint) {
    const n = Object.keys(cells).length, x = n % 4 * 128, y = (n >> 2) * 128;
    cells[key] = [x + 4, y + 4];
    c.save(); c.translate(x,y); c.fillStyle = base; c.fillRect(0,0,128,128);
    c.strokeStyle = '#735d3d'; c.lineWidth = 2; c.fillStyle = '#f7dc94';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    paint?.(); c.restore();
  }
  function stud(x, y, r) {
    const g = c.createRadialGradient(x-r*.4,y-r*.5,0,x,y,r);
    g.addColorStop(0,'#fff3bf'); g.addColorStop(.7,'#b09250'); g.addColorStop(1,'#503b1d');
    c.fillStyle=g; c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fill();
  }
  patch('mouth','#281416');
  patch('cap','#233153',()=>{
    for (let i=0;i<5800;i++) {
      c.fillStyle=i%2?'#60759933':'#0e14202e';
      c.fillRect((i*41.73)%128,(i*i*1.357)%128,1,1);
    }
  });
  patch('band','#161522');
  patch('badge','#0000',()=>{
    c.strokeStyle='#d0ad5c'; c.lineWidth=5;
    c.beginPath(); c.arc(64,67,41,.14,Math.PI-.14); c.stroke();
    for (let i=0;i<9;i++) for (const side of [-1,1]) {
      const t=i*.15; c.save();c.translate(64+side*43*Math.cos(t),66+41*Math.sin(t));c.rotate(side*(t-.7));
      c.beginPath();c.ellipse(0,0,4,10,0,0,Math.PI*2);c.fill();c.restore();
    }
    c.font='bold 26px serif';c.fillText('BP',64,72);
    c.font='38px serif';c.fillText('★',64,37);
  });
  patch('leather','#573326',()=>{
    for (const y of [10,117]) {c.setLineDash([4,3]);c.strokeStyle='#b38256';c.beginPath();c.moveTo(0,y);c.lineTo(128,y);c.stroke();}
  });
  patch('buckle','#c2a165',()=>{
    c.strokeRect(10,10,108,108); c.fillStyle='#705534'; c.font='bold 52px serif';c.fillText('BP',64,67);
  });
  patch('loop','#40261e');
  patch('pocket','#bea173',()=>{
    c.setLineDash([3,2]); c.strokeRect(9,7,110,113);
    c.fillStyle='#c9af82'; c.fillRect(51,2,26,126);c.strokeRect(51,0,26,127);
  });
  patch('flap','#d1b585',()=>{
    c.strokeStyle='#947852';c.lineWidth=5;c.strokeRect(8,7,112,110);
    c.save();c.translate(64,62);c.scale(1,2.8);stud(0,0,9);c.restore();
  });
  patch('strap','#b69865',()=>{
    c.lineWidth=3;c.strokeRect(9,10,110,108);c.save();c.translate(19,64);c.scale(1,2);stud(0,0,8);c.restore();
    c.fillStyle='#263348';c.fillRect(82,5,15,118);c.fillStyle='#933d35';c.fillRect(97,5,12,118);
  });
  patch('name','#171e2d',()=>{
    c.strokeStyle='#beab82';c.strokeRect(7,10,114,108);
    c.fillStyle='#fff5cd';c.scale(1,3.4);c.font='bold 16px Arial';c.fillText('A. KUMAR',64,19);
  });
  patch('service','#21385a',()=>{
    c.fillStyle='#924332';c.fillRect(48,0,33,128);c.fillStyle='#ddba78';c.fillRect(84,0,5,128);
    c.fillStyle='#fff0c5';c.scale(1,2.7);c.font='bold 14px Arial';c.fillText('BIHAR POLICE',64,24);
  });
  patch('button','#9f845c',()=>stud(64,64,56));
  patch('sleeve','#1c2941',()=>{
    c.strokeStyle='#deb674';c.lineWidth=5;c.strokeRect(8,9,112,108);
    c.fillStyle='#ac4333';c.fillRect(12,13,104,32);
    c.fillStyle='#ffe5a4';c.font='bold 17px Arial';c.fillText('BIHAR',64,30);
    c.font='bold 18px Arial';c.fillText('POLICE',64,98);
    c.font='36px serif';c.fillText('★',64,67);
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace; map.anisotropy=4;
  return { cells, material:new THREE.MeshStandardMaterial({name:'Constable fittings',map,alphaTest:.35,roughness:.76,side:THREE.DoubleSide}) };
}

// Project a fabric panel onto the actual shirt triangles. Copy the
// interpolated bone weights too so the pocket follows the chest in a turn.
function surface(shirt, axis, side=1) {
  const {position:p, skinIndex:j, skinWeight:w} = shirt.attributes;
  const triangles = [], b = axis === 2 ? 1 : 2, h = axis === 0 ? 1 : 0;
  for (let i=0;i<shirt.index.count;i+=3) {
    const ids = [0,1,2].map(k=>shirt.index.getX(i+k));
    if (ids.every(id=>p.getY(id)<1.02) || (axis!==0 && ids.every(id=>Math.abs(p.getX(id))>.24))) continue;
    const [a,d,e]=ids, x=p.getComponent(a,h), y=p.getComponent(a,b);
    const dx=p.getComponent(d,h)-x, dy=p.getComponent(d,b)-y, ex=p.getComponent(e,h)-x, ey=p.getComponent(e,b)-y;
    const det=dx*ey-dy*ex;
    if (Math.abs(det)>1e-10) triangles.push({ids,x,y,dx,dy,ex,ey,det});
  }
  return (x,y,offset)=>{
    let hit, depth=-Infinity;
    for (const t of triangles) {
      const a=((x-t.x)*t.ey-(y-t.y)*t.ex)/t.det;
      if (a<0 || a>1) continue;
      const b=((y-t.y)*t.dx-(x-t.x)*t.dy)/t.det;
      if (b<0 || a+b>1) continue;
      const [i,k,l]=t.ids;
      const z=side*(p.getComponent(i,axis)*(1-a-b)+p.getComponent(k,axis)*a+p.getComponent(l,axis)*b);
      if (z>depth) {depth=z;hit=[t.ids,[1-a-b,a,b]];}
    }
    if (!hit) throw new Error('Officer panel outside fitted shirt');
    const weights=new Map();
    hit[0].forEach((id,i)=>{
      for (let k=0;k<4;k++) {
        const bone=j.getComponent(id,k);
        weights.set(bone,(weights.get(bone)||0)+w.getComponent(id,k)*hit[1][i]);
      }
    });
    const point=[];
    point[h]=x;point[b]=y;point[axis]=side*(depth+offset);
    return [point, [...weights].sort((a,b)=>b[1]-a[1]).slice(0,4)];
  };
}

function fittings(shirt, cells, compact) {
  const position=[], uv=[], index=[], joints=[], weights=[];
  const bone = name => shirt.skeleton.bones.findIndex(b=>b.name.endsWith(name));
  const head=[[bone('Head'),1]], waist=[[bone('Hips'),.75],[bone('Spine'),.25]];
  const tau=Math.PI*2;
  function panel(key, cols, rows, at) {
    const [x,y]=cells[key];
    for (let j=0;j<=rows;j++) for (let i=0;i<=cols;i++) {
      const u=i/cols, v=j/rows, [point,skin]=at(u,v);
      const total=skin.reduce((s,p)=>s+p[1],0);
      position.push(...point); uv.push((x+u*120)/512,1-(y+v*120)/512);
      for (let k=0;k<4;k++) {
        joints.push(skin[k]?.[0]??0); weights.push((skin[k]?.[1]??0)/total);
      }
      if (i && j) {
        const n=position.length/3-1, a=n-cols-2;
        index.push(a,a+1,n,a,n,n-1);
      }
    }
  }
  const segments=compact?16:40;
  // Soft navy beret with a raised left crown, leather binding and pin.
  const crown=(a,t,extra=0)=>{
    const r=Math.sin(t), side=Math.sin(a);
    const slouch=Math.max(0,-side)*r;
    return [[(.109+extra)*r*side-.018*r*r,1.684+.081*Math.cos(t)+.015*r*side-.019*slouch,.036+(.122+extra)*r*Math.cos(a)],head];
  };
  panel('cap',segments,compact?5:10,(u,v)=>crown(u*tau,v*1.99));
  panel('band',segments,1,(u,v)=>{
    const a=u*tau;
    return [[.092*Math.sin(a),1.677+.013*Math.sin(a)-v*.014,.041+.117*Math.cos(a)],head];
  });
  panel('badge',6,5,(u,v)=>crown(.18+u*.47,.95+v*.66,.003));
  // The base head is hollow. Close the oral cavity behind the lips so
  // a talking pose cannot reveal the lit inside of the back of the head.
  panel('mouth',6,2,(u,v)=>{
    const x=2*u-1;
    return [[x*.029,1.569-.029*v,.141-.015*x*x],head];
  });
  function belt(u,v,extra=0) {
    return [[(.180+extra)*Math.sin(u),1.056-.052*v,.027+(.154+extra)*Math.cos(u)],waist];
  }
  panel('leather',segments,2,(u,v)=>belt(tau*u,v));
  panel('buckle',6,1,(u,v)=>belt((u-.5)*.41,v,.005));
  for (const a of [-2.4,-1.2,-.38,.38,1.2,2.4]) panel('loop',2,1,(u,v)=>belt(a+u*.08,v*1.08-.04,.003));
  const front=surface(shirt.geometry,2), top=surface(shirt.geometry,1);
  for (const s of [-1,1]) {
    const sleeve=surface(shirt.geometry,0,s);
    panel('sleeve',compact?3:7,compact?3:8,(u,v)=>sleeve(1.388-.062*v,.012+s*(.5-u)*.065*(1-.32*v*v*v),.004));
    panel('strap',compact?3:9,3,(u,v)=>top(s*(.085+.115*u),.033-.052*v,.006));
    panel('pocket',compact?3:8,compact?3:7,(u,v)=>front(s*.092+(u-.5)*.102,1.319-.114*v+.008*Math.abs(2*u-1)*v,.005));
    panel('flap',compact?3:8,2,(u,v)=>front(s*.092+(u-.5)*.106,1.324-v*(.03+.009*Math.sin(u*Math.PI)),.010));
    panel(s<0?'name':'service',6,2,(u,v)=>front(s*.092+(u-.5)*.087,1.359-v*.021,.006));
  }
  if (!compact) for (let i=0;i<5;i++) panel('button',3,3,(u,v)=>front((u-.5)*.013,1.358-i*.066-v*.013,.004));
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(joints,4));
  g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
  g.setIndex(index);g.computeVertexNormals();g.computeBoundingSphere();
  return g;
}

// Bake the folds in rest space, once per uniform. The second UV set leaves
// the source normal maps and the civilian's blue checked fabric untouched.
function drill() {
  const w=320, h=512, bytes=new Uint8Array(w*h*4);
  let seed=19;
  const band=(v,r)=>Math.max(0,1-Math.abs(v)/r);
  for (let j=0;j<h;j++) {
    const y=j/h*1.6;
    const elbow=band(y-1.235,.13), waist=band(y-1.09,.14);
    const knee=band(y-.5,.145), cuff=band(y-.155,.115);
    for (let i=0;i<w;i++) {
      const x=(i/w-.5)*1.08, u=Math.abs(x);
      const arm=THREE.MathUtils.smoothstep(u,.17,.25);
      const folds=arm*elbow+(1-arm)*waist*.9+knee*.8+cuff;
      const t=(y+.032*Math.sin(13*x+5*y)+x*.06)*117+Math.sin(43*x+38*y)*1.3;
      const pleat=Math.sin(t)+.38*Math.sin(2*t+.8);
      const edge=band(u-.178,.013)*band(y-.58,.45);
      const ambient=band(y-1.054,.043)*.8+(1-arm)*band(y-1.292,.012)*band(u-.09,.075);
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      const v=232+((seed>>>24)-128)*.051+folds*pleat*17+edge*13-ambient*33
        +7*Math.sin(94*u+Math.sin(y*13))*band(y-1.26,.24);
      const k=4*(j*w+i);
      bytes[k]=bytes[k+1]=bytes[k+2]=Math.min(255,v); bytes[k+3]=255;
    }
  }
  const map=new THREE.DataTexture(bytes,w,h);
  map.colorSpace=THREE.SRGBColorSpace; map.channel=1;
  map.generateMipmaps=true;map.magFilter=THREE.LinearFilter;map.minFilter=THREE.LinearMipmapLinearFilter;
  map.needsUpdate=true;
  return map;
}

function tailor(mesh,name) {
  // Share indices, weights, morphs and normals. Only the officer's rest
  // positions and the new cloth UVs differ from the source model.
  const g=new THREE.BufferGeometry(), original=mesh.geometry;
  for (const [key,value] of Object.entries(original.attributes)) g.setAttribute(key,value);
  g.setIndex(original.index);
  const p=original.attributes.position.clone(), cloth=name!=='NPC_Hair';
  const uv=cloth && new THREE.BufferAttribute(new Float32Array(p.count*2),2);
  for (let i=0;i<p.count;i++) {
    let x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    if (!cloth) {
      // Keep the cropped sideburns but compress the crown under the beret.
      y-=Math.max(0,y-1.652)*.58;
    } else {
      if (name==='NPC_Wardrobe' && y<1.105 && Math.abs(x)<.205) {
        const tuck=1-THREE.MathUtils.smoothstep(y,1.01,1.105);
        x*=1-.11*tuck; z*=1-.12*tuck;
        if (y<1.025) y=1.025-(1.025-y)*.08;
      }
      if (name==='NPC_Trousers' && y>.94) {
        const lift=THREE.MathUtils.smoothstep(y,.94,1.035);
        x*=1+.05*lift;z*=1+.07*lift;
      }
      uv.setXY(i,.5+x/1.08,y/1.6);
    }
    p.setXYZ(i,x,y,z);
  }
  g.setAttribute('position',p);
  if (cloth) g.setAttribute('uv1',uv);
  mesh.geometry=g;
}

export function checkpointOfficer(source, faceMap) {
  const fabric=drill();
  const root=clone(source.root), shirts=[], remove=[], materials=new Map();
  root.traverse(mesh=>{
    if (!mesh.isSkinnedMesh) return;
    const name=mesh.material.name;
    if (['NPC_Hairline','NPC_Eyebrows','NPC_Lashes'].includes(name)) remove.push(mesh);
    if (name==='NPC_Wardrobe') shirts.push(mesh);
    if (name==='NPC_Hair' || name==='NPC_Wardrobe' || name==='NPC_Trousers') tailor(mesh,name);
    if (name==='NPC_Skin') {
      const skin=mesh.material, toned=skin.clone(), wrap=skin.onBeforeCompile;
      toned.color.multiply(new THREE.Color(.72,.59,.50));
      toned.onBeforeCompile=shader=>{
        wrap.call(skin,shader);
        faceShader(shader,faceMap);
      };
      toned.customProgramCacheKey=()=>'constable-skin-v1';
      mesh.material=toned;
    }
    const tint={NPC_Wardrobe:0xd1b484,NPC_Trousers:0xb89b72,NPC_Shoes:0x251e1c}[name];
    if (tint) {
      if (!materials.has(name)) {
        const mat=mesh.material.clone();
        mat.color.setHex(tint); mat.map=name==='NPC_Shoes' ? null : fabric;
        mat.roughness=name==='NPC_Shoes' ? .39 : .87;
        materials.set(name,mat);
      }
      mesh.material=materials.get(name);
    }
  });
  remove.forEach(m=>m.removeFromParent());
  const {cells,material}=atlas();
  const shirt=shirts.find(s=>s.userData.crowdDetail===1);
  for (const detail of [1,2]) {
    const kit=new THREE.SkinnedMesh(fittings(shirt,cells,detail===2),material);
    kit.name='Constable fittings '+detail;
    kit.userData.crowdDetail=detail; kit.visible=detail===1;kit.frustumCulled=false;
    kit.bind(shirt.skeleton,shirt.bindMatrix);
    shirt.parent.add(kit);
  }
  return {...source,root,faceMap,name:'patna-checkpoint-officer',role:'police',checkpoint:true,palettes:[null]};
}
