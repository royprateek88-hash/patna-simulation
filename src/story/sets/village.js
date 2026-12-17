// Story set: Raghu's village flashback set (SETS role) for Act 1 Scene 4.
// Placed at an isolated flat far-bank spot (places.village) and lit for warm golden memory grading:
// winding mud path with grassy verges, instanced mustard (sarson) and wheat fields, a small brick/mud
// hut with thatch roof, neem tree, paanipuri thela with glowing lamp, hand pump, charpai and bicycle.
import * as THREE from 'three';
import { A } from '../../core/asset-registry.js';
import {
  Owned, Batch, box, cyl, rod, metreUV, canvasTex, speckle, glowTex,
  groundFn, Frame, footprintHeight, drape, gridPlane, loadGLTF, rng, TAU, tint, place as placeGeo,
} from './kit.js';

const PI = Math.PI;
const pathCenter = (z) => Math.sin(z * 0.11) * 0.85;

function mudPathTex() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#9a7a52'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 180; i++) {
      g.fillStyle = i % 2 ? 'rgba(115,86,52,0.22)' : 'rgba(182,152,108,0.18)';
      g.fillRect(Math.random() * w, Math.random()*h, 1 + Math.random() * 5, Math.random()*9);
    }
    speckle(g, w, h, 8000, 0.25, 2.2);
  }, { repeat: true });
}
function soilTex() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#6c5638'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) {
      g.fillStyle = 'rgba(40,28,14,0.25)'; g.fillRect(0, y, w, 5);
      g.fillStyle = 'rgba(130,104,70,0.18)'; g.fillRect(0, y + 6, w, 4);
    }
    speckle(g, w, h, 7000, 0.2, 1.8);
  }, { repeat: true });
}
function thatchTex() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#a8874a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      const x = Math.random() * w, y = Math.random() * h;
      g.strokeStyle = i % 3 === 0 ? '#c4a460' : i % 3 === 1 ? '#876934' : '#6c5024';
      g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 6, y + 14 + Math.random() * 16); g.stroke();
    }
  }, { repeat: true });
}
function charpaiTex() {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#8b6e45'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) {
      g.fillStyle = x % 16 === 0 ? '#b79762' : '#735834';
      g.fillRect(x, 0, 5, h);
    }
    for (let y = 0; y < h; y += 8) {
      g.fillStyle = y % 16 === 0 ? 'rgba(205,175,120,0.65)' : 'rgba(90,65,35,0.45)';
      g.fillRect(0, y, w, 5);
    }
  }, { repeat: true });
}

export async function buildVillage(game, place = {}) {
  const own = new Owned();
  const ground = groundFn(game?.world);
  const cx = place.x ?? 0, cz = place.z ?? 0, yaw = place.yaw ?? 0;
  const cy = Number.isFinite(place.y) ? place.y : ground(cx, cz);
  const f = new Frame(cx, cy, cz, yaw);

  const group = new THREE.Group();
  group.name = 'story:village';
  f.apply(group);

  // ---- ground patches draped onto terrain ----
  const mudMat = own.std({ map: own.tex(mudPathTex()), roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -1 });
  const soilMat = own.std({ map: own.tex(soilTex()), roughness: 0.97, polygonOffset: true, polygonOffsetFactor: -1 });
  const grassMat = own.std({ map: own.shared('assets/tex/grass_ground_diff.jpg'), roughness: 0.95, color: 0x9aa45c, polygonOffset: true, polygonOffsetFactor: -1 });

  const pathPlane = gridPlane(4.2, 56, 8, 36);
  {
    const p = pathPlane.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const lx = p.getX(i), lz = p.getZ(i) + 10;
      p.setX(i, lx + pathCenter(lz)); p.setZ(i, lz);
    }
    const uv = pathPlane.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.5, uv.getY(i) * 14);
    drape(pathPlane, f, ground, 0.045);
  }
  const pathMesh = new THREE.Mesh(own.geo(pathPlane), mudMat);
  pathMesh.receiveShadow = true; pathMesh.name = 'village mud path';
  group.add(pathMesh);

  for (const [x0, z0, w, d] of [[11, 14, 16, 40], [-12, 16, 14, 34], [0, 38, 34, 16]]) {
    const g = gridPlane(w, d, 10, 14).translate(x0, 0, z0);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w * 0.35, uv.getY(i) * d * 0.35);
    drape(g, f, ground, 0.03);
    const m = new THREE.Mesh(own.geo(g), soilMat); m.receiveShadow = true; group.add(m);
  }
  {
    const g = gridPlane(15, 20, 10, 12).translate(-7.2, 0, -1.5);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 5, uv.getY(i) * 6);
    drape(g, f, ground, 0.025);
    const m = new THREE.Mesh(own.geo(g), grassMat); m.receiveShadow = true; group.add(m);
  }

  // ---- brick/mud hut with thatch roof ----
  const B = new Batch();
  const wallTex = own.shared('assets/tex/beige_wall_001_diff.jpg');
  const brickTex = own.shared('assets/tex/brick_pavement_02_diff.jpg');
  const plasterMat = own.std({ map: wallTex, color: 0xdec49e, roughness: 0.92, vertexColors: true });
  const mudPlinthMat = own.std({ map: brickTex, color: 0x9b5a3c, roughness: 0.95 });
  const thatchMat = own.std({ map: own.tex(thatchTex()), roughness: 0.96, side: THREE.DoubleSide });
  const woodMat = own.std({ color: 0x5c3c22, roughness: 0.85 });
  const bambooMat = own.std({ color: 0xa48850, roughness: 0.82 });
  const metalMat = own.std({ color: 0x3b4046, metalness: 0.55, roughness: 0.45 });
  const greenPumpMat = own.std({ color: 0x26633b, metalness: 0.35, roughness: 0.45 });
  const terraMat = own.std({ color: 0xa85634, roughness: 0.88 });

  const hx = -9.8, hz = -2.2;
  const hFoot = footprintHeight(ground, f, hx - 3, hz - 3.5, hx + 3.2, hz + 3.5);
  const hy = hFoot.hi - cy;

  B.add(mudPlinthMat, metreUV(box(4.8, 0.45, 5.6, hx, hy + 0.22, hz), 0.7));
  B.add(mudPlinthMat, metreUV(box(1.6, 0.35, 5.6, hx + 3.0, hy + 0.17, hz), 0.7));
  B.add(plasterMat, metreUV(box(4.4, 2.35, 5.2, hx, hy + 1.55, hz), 0.45));
  B.add(mudPlinthMat, metreUV(box(4.44, 0.75, 5.24, hx, hy + 0.78, hz), 0.8));
  B.add(woodMat, box(0.08, 1.78, 0.92, hx + 2.22, hy + 1.25, hz));
  B.add(woodMat, box(0.08, 0.82, 0.75, hx + 2.22, hy + 1.55, hz - 1.5));
  B.add(woodMat, box(0.08, 0.82, 0.75, hx + 2.22, hy + 1.55, hz + 1.5));
  for (const vz of [hz - 2.3, hz - 0.8, hz + 0.8, hz + 2.3]) {
    B.add(woodMat, cyl(0.06, 0.075, 2.2, 7, hx + 3.45, hy + 1.4, vz));
  }
  B.add(bambooMat, box(0.1, 0.1, 5.5, hx + 3.45, hy + 2.48, hz));
  B.add(thatchMat,
    metreUV(box(3.5, 0.14, 6.2, hx - 1.25, hy + 3.3, hz, 0, 0, 0.42), 0.5),
    metreUV(box(4.6, 0.14, 6.2, hx + 1.6, hy + 3.12, hz, 0, 0, -0.36), 0.5),
  );
  for (let i = 0; i < 2; i++) {
    B.add(terraMat, new THREE.SphereGeometry(0.18, 10, 8).scale(1, 1.12, 1).translate(hx + 2.6, hy + 0.52, hz + 1.9 + i * 0.42));
  }

  // ---- hand pump (chapakal) ----
  const px = -6.0, pz = -5.4, py = ground(f.wx(px, pz), f.wz(px, pz)) - cy;
  B.add(mudPlinthMat, cyl(0.65, 0.7, 0.14, 10, px, py + 0.07, pz));
  B.add(greenPumpMat, cyl(0.065, 0.08, 0.78, 10, px, py + 0.52, pz));
  B.add(greenPumpMat, cyl(0.09, 0.09, 0.34, 10, px, py + 0.98, pz));
  B.add(greenPumpMat, rod([px, py + 0.85, pz], [px + 0.24, py + 0.75, pz], 0.025, 8));
  B.add(metalMat, rod([px - 0.06, py + 1.08, pz], [px - 0.58, py + 0.78, pz], 0.02, 6));
  B.add(metalMat, cyl(0.04, 0.04, 0.1, 8, px - 0.6, py + 0.76, pz, 0, 0, 0.4));

  // ---- charpai (woven cot) under the neem tree ----
  const cxp = -5.4, czp = 3.0, cpy = ground(f.wx(cxp, czp), f.wz(cxp, czp)) - cy;
  const charMat = own.std({ map: own.tex(charpaiTex()), roughness: 0.92 });
  for (const sx of [-0.45, 0.45]) for (const sz of [-0.88, 0.88]) B.add(woodMat, cyl(0.036, 0.028, 0.46, 8, cxp + sx, cpy + 0.23, czp + sz));
  for (const sx of [-0.45, 0.45]) B.add(woodMat, cyl(0.032, 0.032, 1.9, 8, cxp + sx, cpy + 0.43, czp, PI / 2));
  for (const sz of [-0.88, 0.88]) B.add(woodMat, cyl(0.032, 0.032, 0.96, 8, cxp, cpy + 0.43, czp + sz, 0, 0, PI / 2));
  B.add(charMat, metreUV(box(0.86, 0.035, 1.72, cxp, cpy + 0.44, czp), 1.4));

  // ---- classic village bicycle leaning near tree ----
  const bx = -6.5, bz = 1.4, by = ground(f.wx(bx, bz), f.wz(bx, bz)) - cy, bry = 0.35;
  const bikeGrp = new THREE.Group();
  bikeGrp.position.set(bx, by, bz); bikeGrp.rotation.set(0.14, -0.45, 0);
  const bBatch = new Batch();
  for (const wz of [-0.52, 0.52]) {
    bBatch.add(metalMat, placeGeo(new THREE.TorusGeometry(0.32, 0.024, 8, 22), 0, bry, wz, 0, PI / 2, 0));
    bBatch.add(metalMat, cyl(0.02, 0.02, 0.07, 8, 0, bry, wz, 0, 0, PI / 2));
  }
  bBatch.add(metalMat,
    rod([0, bry, -0.52], [0, bry + 0.04, -0.05], 0.014),
    rod([0, bry + 0.04, -0.05], [0, bry + 0.48, -0.18], 0.016),
    rod([0, bry + 0.48, -0.18], [0, bry + 0.46, 0.38], 0.016),
    rod([0, bry + 0.04, -0.05], [0, bry + 0.46, 0.38], 0.016),
    rod([0, bry, 0.52], [0, bry + 0.58, 0.36], 0.015),
    rod([-0.22, bry + 0.59, 0.36], [0.22, bry + 0.59, 0.36], 0.013),
    box(0.16, 0.05, 0.24, 0, bry + 0.54, -0.2),
    box(0.16, 0.03, 0.36, 0, bry + 0.37, -0.5),
  );
  bBatch.build(bikeGrp, own, { name: 'village bicycle' });
  group.add(bikeGrp);

  // ---- paanipuri thela with glowing lamp ----
  const tx = -3.1, tz = 0.6, ty = ground(f.wx(tx, tz), f.wz(tx, tz)) - cy;
  const cartWood = own.std({ color: 0x744b2b, roughness: 0.85 });
  const redCloth = own.std({ color: 0xb82924, roughness: 0.9 });
  const glassMat = own.std({ color: 0xd9eef2, roughness: 0.12, transparent: true, opacity: 0.2 });
  const puriMat = own.std({ color: 0xd9a048, roughness: 0.65 });
  const steelMat = own.std({ color: 0xc2c6c9, metalness: 0.85, roughness: 0.26 });

  B.add(cartWood, box(0.95, 0.1, 1.9, tx, ty + 0.8, tz));
  B.add(cartWood, box(0.98, 0.14, 0.06, tx, ty + 0.89, tz + 0.95), box(0.98, 0.14, 0.06, tx, ty + 0.89, tz - 0.95));
  B.add(cartWood, box(0.06, 0.14, 1.9, tx - 0.48, ty + 0.89, tz), box(0.06, 0.14, 1.9, tx + 0.48, ty + 0.89, tz));
  for (const sx of [-0.54, 0.54]) {
    B.add(metalMat, placeGeo(new THREE.TorusGeometry(0.35, 0.032, 8, 22), tx + sx, ty + 0.36, tz + 0.2, 0, PI / 2, 0));
    B.add(metalMat, cyl(0.04, 0.04, 0.08, 8, tx + sx, ty + 0.36, tz + 0.2, 0, 0, PI / 2));
  }
  for (const sx of [-0.36, 0.36]) B.add(cartWood, box(0.06, 0.78, 0.06, tx + sx, ty + 0.39, tz - 0.78));
  B.add(steelMat, box(0.66, 0.02, 1.0, tx, ty + 0.86, tz + 0.18));
  for (const sx of [-0.32, 0.32]) for (const sz of [-0.32, 0.68]) B.add(steelMat, box(0.025, 0.44, 0.025, tx + sx, ty + 1.08, tz + sz));
  B.add(glassMat, box(0.62, 0.42, 0.96, tx, ty + 1.08, tz + 0.18));
  const foodRand = rng(982);
  // One batched, shallow pyramid of shells behind the glass.
  for (let layer=0;layer<4;layer++) {
    for(let i=0;i<9-layer;i++) for(let j=0;j<14-layer;j++){
      const x=tx+(i-4+layer*.5)*.061, z=tz+.18+(j-6.5+layer*.5)*.062;
      const shell = new THREE.SphereGeometry(.03,7,5).scale(1,.85+foodRand()*.16,1);
      B.add(puriMat, shell.translate(x,ty+.9+layer*.05,z));
    }
  }
  B.add(redCloth, placeGeo(new THREE.SphereGeometry(0.22, 12, 10).scale(1, 1.08, 1), tx + 0.02, ty + 1.02, tz - 0.62));
  B.add(terraMat, cyl(0.11, 0.09, 0.08, 12, tx + 0.02, ty + 1.24, tz - 0.62));
  for (let k = 0; k < 3; k++) B.add(steelMat, cyl(0.09, 0.075, 0.11, 12, tx + 0.26, ty + 0.91, tz - 0.38 + k * 0.22));
  for (let k = 0; k < 7; k++) B.add(own.std({ color: 0x5c7634, roughness: 0.8 }), cyl(0.075, 0.05, 0.025, 10, tx + 0.28, ty + 0.86 + k * 0.024, tz + 0.66));
  B.add(bambooMat, cyl(0.022, 0.026, 1.45, 7, tx + 0.42, ty + 1.54, tz - 0.82));
  B.add(bambooMat, rod([tx + 0.42, ty + 2.24, tz - 0.82], [tx + 0.72, ty + 2.24, tz - 0.52], 0.016));
  const lampPos = [tx + 0.72, ty + 2.06, tz - 0.52];
  B.add(metalMat, cyl(0.12, 0.05, 0.08, 10, lampPos[0], lampPos[1] + 0.11, lampPos[2]));
  const bulbMat = own.mat(new THREE.MeshBasicMaterial({ color: 0xffdf9a }));
  B.add(bulbMat, placeGeo(new THREE.SphereGeometry(0.065, 10, 8), lampPos[0], lampPos[1], lampPos[2]));

  B.build(group, own, { name: 'village props' });

  const lampGlowMat = own.mat(new THREE.SpriteMaterial({
    map: own.tex(glowTex()), color: 0xffb85c, transparent: true, opacity: 0.72,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  const lampGlow = new THREE.Sprite(lampGlowMat);
  lampGlow.position.set(...lampPos); lampGlow.scale.setScalar(1.3);
  group.add(lampGlow);
  const lampLight = new THREE.PointLight(0xffb454, 2.2, 8.5, 1.7);
  lampLight.position.set(...lampPos);
  group.add(lampLight);

  // ---- neem tree (reuse A.tree when in-game, else tree-roadside.glb) ----
  const nx = -4.9, nz = 3.9, ny = ground(f.wx(nx, nz), f.wz(nx, nz)) - cy;
  const treeGrp = new THREE.Group();
  treeGrp.position.set(nx, ny, nz); treeGrp.rotation.y = 0.7; treeGrp.scale.setScalar(0.95);
  if (A.tree?.parts?.length) {
    for (const p of A.tree.parts) {
      const m = new THREE.Mesh(p.geo, p.mat);
      m.castShadow = true; m.receiveShadow = p.key !== 'leaves';
      m.userData.sharedGeo = true; m.userData.sharedMat = true;
      treeGrp.add(m);
    }
  } else {
    const g = await loadGLTF(own, 'assets/models/tree-roadside.glb');
    if (g?.scene) {
      const c = g.scene.clone(true);
      c.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.sharedGeo = true; o.userData.sharedMat = true; } });
      treeGrp.add(c);
    } else {
      const fb = new THREE.Mesh(own.geo(cyl(0.22, 0.34, 3.4, 8, 0, 1.7, 0)), woodMat);
      const crown = new THREE.Mesh(own.geo(new THREE.DodecahedronGeometry(2.4, 1).translate(0, 4.4, 0)), own.std({ color: 0x3b632c, roughness: 0.92 }));
      fb.castShadow = crown.castShadow = true;
      treeGrp.add(fb, crown);
    }
  }
  group.add(treeGrp);

  // ---- instanced mustard (sarson) and wheat fields + path edge grass ----
  const R = rng(4109);
  const stalkMat = own.std({ vertexColors: true, roughness: 0.88, side: THREE.DoubleSide });
  const buildCropGeo = (parts) => {
    const tmp = new THREE.Group();
    const [m] = new Batch().add(stalkMat, ...parts).build(tmp, own);
    tmp.remove(m);
    return m.geometry;
  };

  // Tapered, bent leaves with visible space between the stems. Reuse
  // one clump per field instead of solid intersecting green billboards.
  function blades(n, height, width, spread, color) {
    const parts=[];
    for(let i=0;i<n;i++){
      const a=i*2.4, x=Math.sin(a), z=Math.cos(a), h=height*(.5+.5*foodRand());
      const g=new THREE.PlaneGeometry(width,h,1,2);
      const p=g.attributes.position;
      for(let j=0;j<p.count;j++){
        const t=p.getY(j)/h+.5;
        p.setXYZ(j,p.getX(j)*(1-.97*t),t*h,spread*(.18+t*t)*(.6+.4*foodRand()));
      }
      g.rotateY(a).translate(x*spread*.32,0,z*spread*.32);
      g.computeVertexNormals();
      parts.push(tint(g,color));
    }
    return parts;
  }
  const mParts = blades(14,.83,.092,.21,0x55812f);
  for(let k=0;k<6;k++){
    const x=Math.cos(k*2.4)*.17,z=Math.sin(k*2.4)*.17,h=.8+foodRand()*.35;
    mParts.push(tint(cyl(.006,.013,h,4,x,h/2,z),0x627933));
    for(let i=0;i<4;i++) mParts.push(tint(new THREE.IcosahedronGeometry(.034,0)
      .scale(1,.64,1).translate(x+Math.sin(i*2.4)*.042,h-i*.028,z+Math.cos(i*2.4)*.042),i%2?0xffcf21:0xffe756));
  }
  const mustardGeo = buildCropGeo(mParts);
  const mustardSpots = [];
  for (let x = 3.6; x <= 18.5; x += 0.78) for (let z = -5; z <= 32; z += 0.78) {
    if (R() < 0.12) continue;
    mustardSpots.push([x + (R() - 0.5) * 0.45, z + (R() - 0.5) * 0.45, 0.78 + R() * 0.42]);
  }
  for (let x = -18; x <= 16; x += 1.0) for (let z = 30.5; z <= 44; z += 1.0) {
    if (R() < 0.2) continue;
    mustardSpots.push([x + (R() - 0.5) * 0.5, z + (R() - 0.5) * 0.5, 0.85 + R() * 0.45]);
  }
  const mustardIM = new THREE.InstancedMesh(mustardGeo, stalkMat, mustardSpots.length);
  mustardIM.name = 'mustard field'; mustardIM.castShadow = true;
  const dummy = new THREE.Object3D(), mc = new THREE.Color();
  mustardSpots.forEach(([lx, lz, sc], i) => {
    const gy = ground(f.wx(lx, lz), f.wz(lx, lz)) - cy;
    dummy.position.set(lx, gy, lz); dummy.rotation.set((R() - 0.5) * 0.08, R() * TAU, (R() - 0.5) * 0.08);
    dummy.scale.set(sc, sc * (0.9 + R() * 0.25), sc); dummy.updateMatrix();
    mustardIM.setMatrixAt(i, dummy.matrix);
    mustardIM.setColorAt(i, mc.setHex(0xffffff).multiplyScalar(0.88 + R() * 0.24));
  });
  mustardIM.instanceMatrix.needsUpdate = true;
  if (mustardIM.instanceColor) mustardIM.instanceColor.needsUpdate = true;
  group.add(mustardIM);

  const wParts=blades(15,.86,.053,.20,0xa09c44);
  for(let k=0;k<9;k++){
    const x=Math.cos(k*2.4)*.2,z=Math.sin(k*2.4)*.2,h=.66+foodRand()*.33;
    wParts.push(tint(cyl(.005,.01,h,4,x,h/2,z),0xb4a74e));
    wParts.push(tint(cyl(.004,.022,.16,5,x,h+.06,z),0xe9ba59));
  }
  const wheatGeo = buildCropGeo(wParts);
  const wheatSpots = [];
  for (let x = -18.5; x <= -3.6; x += 0.8) for (let z = 6.2; z <= 31; z += 0.8) {
    if (R() < 0.12) continue;
    wheatSpots.push([x + (R() - 0.5) * 0.4, z + (R() - 0.5) * 0.4, 0.82 + R() * 0.35]);
  }
  const wheatIM = new THREE.InstancedMesh(wheatGeo, stalkMat, wheatSpots.length);
  wheatIM.name = 'wheat field'; wheatIM.castShadow = true;
  wheatSpots.forEach(([lx, lz, sc], i) => {
    const gy = ground(f.wx(lx, lz), f.wz(lx, lz)) - cy;
    dummy.position.set(lx, gy, lz); dummy.rotation.set((R() - 0.5) * 0.07, R() * TAU, (R() - 0.5) * 0.07);
    dummy.scale.set(sc, sc * (0.9 + R() * 0.2), sc); dummy.updateMatrix();
    wheatIM.setMatrixAt(i, dummy.matrix);
    wheatIM.setColorAt(i, mc.setHex(0xffffff).multiplyScalar(0.86 + R() * 0.24));
  });
  wheatIM.instanceMatrix.needsUpdate = true;
  if (wheatIM.instanceColor) wheatIM.instanceColor.needsUpdate = true;
  group.add(wheatIM);

  const grassGeo = buildCropGeo(blades(22,.34,.035,.21,0x658135));
  const grassSpots = [];
  for (let z = -12; z <= 30; z += 0.65) {
    const pc = pathCenter(z);
    for (const s of [-1, 1]) {
      const lx = pc + s * (1.75 + R() * 0.65), lz = z + (R() - 0.5) * 0.35;
      if (lx < -2.1 && lz > -1.2 && lz < 2.2) continue;
      grassSpots.push([lx, lz, 0.7 + R() * 0.65]);
    }
  }
  const grassIM = new THREE.InstancedMesh(grassGeo, stalkMat, grassSpots.length);
  grassSpots.forEach(([lx, lz, sc], i) => {
    const gy = ground(f.wx(lx, lz), f.wz(lx, lz)) - cy;
    dummy.position.set(lx, gy, lz); dummy.rotation.set(0, R() * TAU, 0); dummy.scale.setScalar(sc); dummy.updateMatrix();
    grassIM.setMatrixAt(i, dummy.matrix);
  });
  grassIM.instanceMatrix.needsUpdate = true;
  group.add(grassIM);

  const mk = (lx, lz, lyaw = 0, ly) => {
    const wx = f.wx(lx, lz), wz = f.wz(lx, lz);
    return { x: wx, y: ly ?? ground(wx, wz), z: wz, yaw: yaw + lyaw };
  };
  const anchors = {
    thela: mk(-3.1, 0.6, PI / 2),
    hawkerThela: mk(-3.95, 0.5, PI / 2),
    raghuThela: mk(-1.91, 0.14, -2.46),
    girlThela: mk(-2.54, -.85, .56),
    camThela: mk(-2.27, -2.45, -0.5, ground(f.wx(-2.27, -2.45), f.wz(-2.27, -2.45)) + 1.45),
    camThelaTight: mk(-2.45, -2.25, -0.4, ground(f.wx(-2.45, -2.25), f.wz(-2.45, -2.25)) + 1.42),
    fieldWalkStart: mk(0.45, 5.2, 0.05),
    fieldWalkMid: mk(0.75, 13.0, -0.05),
    fieldWalkEnd: mk(0.4, 21.0, 0.0),
    girlWalkStart: mk(-0.35, 5.9, 0.05),
    girlWalkMid: mk(-0.05, 13.7, -0.05),
    girlWalkEnd: mk(-0.35, 21.6, 0.0),
    camFieldsBehind: mk(0.15, 2.4, 0, ground(f.wx(0.15, 2.4), f.wz(0.15, 2.4)) + 1.55),
    camFieldsClose: mk(1.9, 13.8, -1.2, ground(f.wx(1.9, 13.8), f.wz(1.9, 13.8)) + 1.48),
    charpaiSpot: mk(-4.4, 3.0, 0.4),
    handpumpSpot: mk(-5.3, -5.4, -PI / 2),
    hutDoor: mk(-7.2, -2.2, PI / 2),
    camHut: mk(-1.5, -3.5, -0.6, ground(f.wx(-1.5, -3.5), f.wz(-1.5, -3.5)) + 1.55),
  };

  game?.scene?.add(group);
  return {
    group, anchors,
    frame: () => ({ x: cx, y: cy, z: cz, yaw }),
    update(_dt, t = 0) {
      const flick = 0.92 + 0.08 * Math.sin(t * 11.3) + 0.04 * Math.sin(t * 23.7);
      lampLight.intensity = 2.2 * flick;
      lampGlow.scale.setScalar(1.26 + 0.08 * flick);
    },
    dispose() {
      group.removeFromParent();
      own.track(group);
      own.dispose();
    },
  };
}
export default buildVillage;
