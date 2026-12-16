// City side of JP Ganga Path, in the 25.62 N, 85.14 E city frame.
// Approximate dry-season outline from the OSM waterway, aerial views and the
// gap between the old bank and viaduct. The main Ganga uses RiverModel.
import * as THREE from 'three';
import { circleOBB } from '../core/collision.js';
import { WATER_Y } from './data.js';

export const onSabhyataBank = (x,z) => x >= 250 && x <= 365 && z >= 165 && z <= 635;

// Apply before Terrain, the water mesh and the district worker read the land
// classes. Keep a dry towpath on the city bank and taper into the OSM line.
export function shapeSabhyataBank(land) {
  if (land.meta?.lat0 !== 25.62 || land.meta.lon0 !== 85.14) return;
  const {x0,z0,cell,h,w} = land;
  // The oxbow in the fields on the north side is distinct from the
  // channel along the city. The river model forms beaches inside this mask.
  // [north, east, half width] in metres, widening at the bend.
  const bend = [[917,191,33],[852,228,55],[754,301,71],[632,384,85],
    [548,442,105],[477,508,86],[446,572,68],[428,677,62],[412,791,49],[405,886,26]];
  for (let k=1;k<bend.length;k++) {
    const [ax,az,aw]=bend[k-1], [bx,bz,bw]=bend[k], dx=bx-ax, dz=bz-az;
    for (let col=Math.floor((az-110-z0)/cell); col<(bz+110-z0)/cell; col++) {
      const z=z0+(col+.5)*cell;
      for (let i=Math.floor((Math.max(388,bx-110)-x0)/cell);i<(ax+110-x0)/cell;i++) {
        const x=x0+(i+.5)*cell, t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
        const width=aw+t*(bw-aw)+4*Math.sin(z*.089)+3*Math.cos(x*.11);
        if (x>388 && Math.hypot(x-ax-dx*t,z-az-dz*t)<width) land.data[(h-1-i)*w+col]=1;
      }
    }
  }
  for (let col = Math.floor((170-z0)/cell); col < (630-z0)/cell; col++) {
    const z = z0+(col+.5)*cell;
    const edge = Math.min(1,(z-165)/115,(635-z)/110);
    const centre = 283 + .072*(z-170) + 10*edge + 2.4*Math.sin(z*.042);
    const width = 4 + edge*(12 + 3*Math.sin(z*.062) + 3*Math.sin(z*.027));
    for (let i = Math.floor((250-x0)/cell); i < (360-x0)/cell; i++) {
      const x = x0+(i+.5)*cell, k = (h-1-i)*w+col;
      const d = x-centre;
      if (Math.abs(d) < width) land.data[k] = 1;
      else if (Math.abs(d) < width+10 || (d > 0 && x < 351)) land.data[k] = 3;
      else if (d < 0 && Math.abs(d) < width+21 && x > 260) land.data[k] = 2;
    }
  }
}

// The land mask is 8 m, while the ground grid is 20 m. Use the actual
// triangle height for contacts in the shallow strip between their edges.
export function bankWater(x,z,terrain) {
  return onSabhyataBank(x,z) && terrain.at(x,z) < WATER_Y;
}

// Reuse the city's tree LOD and shrub batches. Avoid bridge columns, doorways
// and asphalt. Heights are evaluated after the terrain and roadbed passes.
export function bankPlanting(W, terrain) {
  const trees = [], bushes = [];
  const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
  let seed = 72591;
  const r = () => (seed = Math.imul(1664525,seed)+1013904223 >>> 0) / 4294967296;
  function place(x,z,kind,s) {
    const y = terrain.at(x,z);
    if (Math.abs(x-trackCentre(z))<3.2 || y < WATER_Y+.07 || !W.offRoad(x,z) || W.containsBuilding(x,z,1.4)) return;
    matrix.makeRotationY(6.283*r()).scale(scale.setScalar(s)).setPosition(x,y-.05,z);
    const row = new Float32Array([kind,...matrix.elements,.84+r()*.16,.93+r()*.12,.71]);
    (kind === 5 ? bushes : trees).push(row);
  }
  for (let z=201; z<598; z+=3+r()*4) {
    let x = 265;
    while (x<340 && terrain.at(x,z)>WATER_Y) x++;
    if (x>=340) continue;
    for (let i=0;i<8;i++) place(x-1-r()*6,z+r()*6,5,1.2+r()*2);
    if (r()<.72) place(x-13-r()*10,z,r()<.65?1:0,.72+r()*.55);
    while (x<349 && terrain.at(x,z)<=WATER_Y) x++;
    if (x<345) {
      for (let i=0;i<9;i++) place(x+r()*9,z+r()*6,5,1.3+r()*2.2);
      if (r()<.34) place(x+6,z,2,.4+r()*.3);
    }
  }
  // Small groves along the dry margins of the bend, above the sandy shelf.
  for (let i=0;i<480;i++) {
    const x=445+r()*510, z=150+r()*640;
    const y=terrain.at(x,z);
    if (y<WATER_Y+.38 || y>WATER_Y+.84 || Math.sin(z*.058+x*.042)<-.2) continue;
    place(x,z,r()<.63?1:0,.65+r()*.63);
  }
  // The campus has shaded paths around the two halls, with an unplanted
  // entrance down the centre. Reuse surveyed wall contacts for clearance.
  for (let i=0;i<140;i++) {
    const x = 92+r()*130, z = 280+r()*221;
    if (W.dwarGround?.(x,z)!=null || W.near(z).some(o=>circleOBB(x,z,2,o))) continue;
    if (trees.some(row=>Math.hypot(x-row[13],z-row[15])<7)) continue;
    place(x,z,r()<.56?1:2,.75+r()*.36);
  }
  return {trees,bushes};
}

// Narrow unpaved track along the city bank. Break the strip at buildings,
// asphalt and wet ground, and use the same ground grid as the player.
export function bankTrack(W, terrain, material) {
  const positions = [], triangles = [], uv = [];
  let previous = null;
  for (let z=215;z<=565;z++) {
    const x = trackCentre(z), width = 2.35+.28*Math.sin(.22*z)+.14*Math.cos(1.43*z);
    if (!W.offRoad(x,z) || W.containsBuilding(x,z,width+.6) || terrain.at(x+width,z)<WATER_Y+.14) {
      previous = null;
      continue;
    }
    const start = positions.length/3;
    for (let j=0;j<=4;j++) {
      const px=x+width*(j/2-1);
      positions.push(px,terrain.at(px,z)+.034,z);
      uv.push(j/4,z/5);
      if (previous!==null && j) {
        const a=previous+j-1,b=start+j-1;
        triangles.push(a,b,a+1,b,b+1,a+1);
      }
    }
    previous=start;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(triangles);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g,material);
  mesh.name = 'Sabhyata bank track';
  mesh.receiveShadow = true;
  return mesh;
}

function trackCentre(z) {
  return 253+.074*(z-210)+2.3*Math.sin(.049*z)+.85*Math.sin(.091*z);
}
