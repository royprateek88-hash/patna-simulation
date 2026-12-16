// Counter fronts face the station. One shared box batch for the sheet-metal
// shells, shelves, snack packets, drinks, shutters and striped awnings.
import * as THREE from 'three';
import { forecourtAt, FC_FRONT } from './forecourt.js';

export function stationKiosks(scene, world, stalls) {
  const shops = [
    ['चाय और नाश्ता','TEA & BREAKFAST'], ['पूड़ी सब्ज़ी','PURI SABZI'], ['यात्रा सामान','TRAVEL GOODS'],
    ['शुद्ध शाकाहारी','VEG MEALS'], ['मिठाई घर','SWEETS'], ['मोबाइल रिचार्ज','MOBILE RECHARGE'],
    ['सत्तू शरबत','SATTU SHARBAT'], ['पान भंडार','PAAN'], ['लस्सी और दही','LASSI'],
    ['किताबें और अख़बार','BOOKS & NEWS'], ['दवा दुकान','MEDICAL STORE'], ['भोजनालय','BHOJANALAYA'],
  ];
  const paint = [0x953f27,0x235772,0x386455,0xad6329,0x853436,0x2c526d];
  const packets = [0xc93e1a,0xe5af29,0x209576,0xb33e4f,0x3772ba,0xe4d3ab];
  const parts = [], bulbs = [];
  const yaw = Math.atan2(-FC_FRONT[0],-FC_FRONT[1]);
  let i = 0;
  for (const [start,u] of [[-69,43],[-29,43],[27,45],[52,45]]) {
    for (let k=0;k<3;k++,i++) {
      const s = start+k*3.85, [x,z] = forecourtAt(s,u);
      const h = 3.18+(i%3)*.09, color = paint[i%paint.length];
      function box(dx,y,front,w,height,depth,tint,tilt=0) {
        const [a,b] = forecourtAt(s+dx,u-front);
        parts.push([a,y,b,w,height,depth,tint,tilt]);
      }
      box(0,.13,0,3.8,.22,2.8,0x85817b);
      box(0,h/2,-1.34,3.76,h,.1,0x4a3a31);
      // Ribbed metal backing and painted fascia facing Station Road.
      box(0,h/2,-1.42,3.72,h,.04,0x777b75);
      for (let j=-8;j<=8;j++) box(j*.21,h/2,-1.46,.045,h,.055,0x979b91);
      box(0,h-.48,-1.52,3.76,.9,.08,color);
      box(0,.36,-1.52,3.76,.66,.08,color);
      for (const side of [-1,1]) {
        box(side*1.83,h/2,0,.09,h,2.72,color);
        box(side*1.77,1.5,1.33,.065,3,.075,0x43423e);
      }
      box(0,h,0,3.82,.14,2.98,0x686962);
      box(0,h-.39,1.4,3.73,.72,.13,color);
      box(0,.55,1.05,3.53,.97,.56,color);
      box(0,1.06,1.05,3.63,.08,.66,0xcec3ad);
      for (let j=0;j<10;j++) {
        const cloth = j%2 ? 0xe7d3a3 : color;
        box((j-4.5)*.38,h-.83,1.92,.38,.065,1.33,cloth,.19);
        box((j-4.5)*.38,h-1.04,2.56,.38,.2,.045,cloth);
      }
      for (let row=0;row<3;row++) {
        const y=.92+row*.46;
        box(0,y,-1,3.52,.06,.56,0xb2a48e);
        for (let j=0;j<11;j++) {
          box((j-5)*.302,y+.19,-.88,.24,.31,.22,packets[(j+row*3+i)%6]);
        }
      }
      for (let j=0;j<5;j++) {
        box(-1.47+j*.17,1.29,1.1,.123,.38,.12,0x9cbccc);
        box(-1.47+j*.17,1.51,1.1,.078,.06,.08,0x245a93);
        box(1.45,2.28-j*.21,1.44,.27,.18,.055,packets[(i+j)%6]);
      }
      box(.81,1.22,1.09,.66,.25,.41,0xa89171);
      const [a,b] = forecourtAt(s,u-1.27);
      bulbs.push([a,h-.88,b]);
      world.lampPos.push([a,h-.88,b,.55]);
      // Keep the shopkeeper between the stock shelves and the counter.
      for (const [dx,front,w,d] of [[0,1.05,1.85,.32],[0,-1.1,1.85,.42],[-1.82,0,.08,1.38],[1.82,0,.08,1.38]]) {
        const [bx,bz] = forecourtAt(s+dx,u-front);
        world.addOBB(bx,bz,w,d,yaw);
      }
      stalls.push({x,z,y:0,face:yaw,th:yaw+Math.PI/2,label:shops[i],shop:true,h});
    }
  }
  const temp = new THREE.Object3D();
  function batch(items,material,name,lights) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(),material,items.length);
    items.forEach(([x,y,z,w=1.86,h=.08,d=.09,c,tilt=0],j)=>{
      temp.position.set(x,y,z); temp.rotation.set(tilt,yaw,0,'YXZ');
      temp.scale.set(w,h,d); temp.updateMatrix(); mesh.setMatrixAt(j,temp.matrix);
      if (!lights) mesh.setColorAt(j,new THREE.Color(c));
    });
    mesh.name=name; mesh.castShadow=mesh.receiveShadow=!lights;
    scene.add(mesh);
  }
  // Local tube lighting without creating a dynamic light per counter.
  const night = {value:0};
  const surfaces = new THREE.MeshStandardMaterial({roughness:.84});
  surfaces.onBeforeCompile = shader => {
    shader.uniforms.uShopNight = night;
    shader.fragmentShader = 'uniform float uShopNight;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(.38,.30,.21) * uShopNight;');
  };
  batch(parts,surfaces,'Junction shops',false);
  const light = new THREE.MeshBasicMaterial({color:0xffedc9});
  batch(bulbs,light,'Junction shop tubes',true);
  world.nightSet.push(n => { night.value=n; light.color.setHex(0xffedc9).multiplyScalar(1+3*n); });
}
