import * as THREE from 'three';
import { SpatialGrid } from './city.js';
import { streetWidth } from './network.js';
import { inBazaar } from './market.js';

// Names come from the mapped way. The physical boards are simulated scenery.
const hindi = new Map(Object.entries({
  'Ashok Rajpath':'अशोक राजपथ', 'Ashok Raj Path':'अशोक राजपथ', 'Bailey Road':'बेली रोड',
  'Kankarbagh Main Road':'कंकड़बाग मुख्य मार्ग', 'Boring Road':'बोरिंग रोड', 'Station Road':'स्टेशन रोड',
  'Fraser Road':'फ्रेजर रोड', 'Rajendra Path':'राजेन्द्र पथ', 'Buddha Marg':'बुद्ध मार्ग',
  'East Boring Canal Road':'पूर्वी बोरिंग कैनाल रोड', 'West Boring Canal Road':'पश्चिमी बोरिंग कैनाल रोड',
  'Atal Path':'अटल पथ', 'Exhibition Road':'एग्जीबिशन रोड', 'Nala Road':'नाला रोड',
  'Guru Govind Path':'गुरु गोविंद पथ', 'Hathwa Market':'हथुआ मार्केट', 'Bhootnath Road':'भूतनाथ रोड',
  'Malahi Pakdi Road':'मलाही पकड़ी रोड', 'Patliputra Kurji Road':'पाटलिपुत्र कुर्जी रोड',
  'Boring Patliputra Road':'बोरिंग पाटलिपुत्र रोड', 'Kanti Factory Road':'कांति फैक्ट्री रोड',
}));

export function streetBoards(scene, world, quality) {
  const grid = new SpatialGrid(100), nearby = new Set(), names = new Map();
  let total = 0;
  for (const road of world.streets) {
    if (road.br || /flyover|bridge|underpass|setu/i.test(road.name || '')) continue;
    for (let j=1;j<road.pts.length;j++) {
      const [x,z]=road.pts[j-1], [bx,bz]=road.pts[j];
      const name = inBazaar(x,z) ? 'Hathwa Market' : road.name?.split(' (')[0];
      if (!name || name.length<3) continue;
      const len=Math.hypot(bx-x,bz-z);
      if (len<18) continue;
      const dx=(bx-x)/len, dz=(bz-z)/len;
      for (let s=10;s<len-6;s+=170) {
        const u=streetWidth(road)/2+.87, side=total%2?1:-1;
        const px=x+dx*s+dz*side*u, pz=z+dz*s-dx*side*u;
        const y=world.terrainAt(px,pz);
        nearby.clear();
        if ([...grid.around(px,pz,110,nearby)].some(p=>(p.x-px)**2+(p.z-pz)**2 < (p.name===name?110:36)**2) ||
            world.streetCls(px,pz,.5)>=0 || world.containsBuilding?.(px,pz,.55) ||
            world.trafficSurfaceAt(px,pz,y,.4) || world.landClassAt(px,pz)===1 ||
            world.overheadAt(px,pz)!=null || world.marketStalls.some(p=>(p.x-px)**2+(p.z-pz)**2<8)) continue;
        if (!names.has(name)) names.set(name,names.size);
        grid.addBox(px,pz,px,pz,{x:px,z:pz,y,dx,dz,name});
        total++;
      }
    }
  }
  world.boardStats={total,names:names.size};
  if (!total) return;
  const canvas=document.createElement('canvas'), cols=4, rows=Math.ceil(names.size/cols);
  const cell=quality.low?192:320, h=Math.round(cell*.36);
  canvas.width=cell*cols; canvas.height=h*rows;
  const g=canvas.getContext('2d');
  g.textAlign='center';g.textBaseline='middle';
  for (const [name,id] of names) {
    g.save();g.translate(id%cols*cell,Math.floor(id/cols)*h);g.scale(cell/320,h/115);
    g.fillStyle='#124566';g.fillRect(0,0,320,115);
    g.strokeStyle='#e6ebde';g.lineWidth=2;g.strokeRect(5,5,310,105);
    g.fillStyle='#ffdc78';g.font='bold 18px Arial';g.fillText('पटना    •    PATNA',160,20);
    g.fillStyle='#f3f4e9';
    const hi=hindi.get(name);
    if (hi) {g.font='bold 32px "Kohinoor Devanagari",sans-serif';g.fillText(hi,160,55,296);}
    g.font=hi?'bold 21px Arial':'bold 31px Arial';g.fillText(name.toUpperCase(),160,hi?90:68,295);
    g.restore();
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
  const cap=quality.low?10:24;
  const posts=new THREE.InstancedMesh(new THREE.CylinderGeometry(.04,.06,2.75,7),
    new THREE.MeshStandardMaterial({color:0x818584}),cap);
  const geo=new THREE.BufferGeometry();
  const pos=new THREE.Float32BufferAttribute(new Float32Array(cap*8*3),3);
  const uv=new THREE.Float32BufferAttribute(new Float32Array(cap*8*2),2);
  const indices=[];
  for(let i=0;i<cap*8;i+=4)indices.push(i,i+1,i+2,i,i+2,i+3);
  geo.setIndex(indices);geo.setAttribute('position',pos);geo.setAttribute('uv',uv);
  const mat=new THREE.MeshBasicMaterial({map:texture});
  world.nightSet.push(n=>mat.color.setScalar(.72-.28*n));
  const faces=new THREE.Mesh(geo,mat);
  faces.frustumCulled=posts.frustumCulled=false;
  faces.visible=posts.visible=false;
  scene.add(faces,posts);
  const update=world.updateScenery, matrix=new THREE.Matrix4();
  let lastX=Infinity,lastZ=Infinity;
  world.updateScenery=(camera,dt,actor)=>{
    update(camera,dt,actor);
    const {x,z}=camera.position;
    if ((lastX-x)**2+(lastZ-z)**2<64)return;
    lastX=x;lastZ=z;nearby.clear();
    const d=p=>(p.x-x)**2+(p.z-z)**2;
    const list=[...grid.around(x,z,155,nearby)].filter(p=>d(p)<155**2).sort((a,b)=>d(a)-d(b)).slice(0,cap);
    let k=0;
    for(const [i,p] of list.entries()){
      posts.setMatrixAt(i,matrix.makeTranslation(p.x,p.y+1.375,p.z));
      const id=names.get(p.name);
      for(const side of [-1,1])for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
        const w=(u-.5)*1.98*side;
        pos.setXYZ(k,p.x+p.dz*w+p.dx*.065*side,p.y+2.25+v*.71,p.z-p.dx*w+p.dz*.065*side);
        uv.setXY(k++,(id%cols+.005+u*.99)/cols,1-(Math.floor(id/cols)+.01+(1-v)*.98)/rows);
      }
    }
    posts.count=list.length;geo.setDrawRange(0,list.length*12);
    faces.visible=posts.visible=!!list.length;
    posts.instanceMatrix.needsUpdate=pos.needsUpdate=uv.needsUpdate=true;
  };
}
