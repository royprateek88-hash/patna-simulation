import * as THREE from 'three';
import { signTexture } from '../core/tex.js';
import { nearGate } from './maidan-gates.js';
import { streetWidth, streetFootpath } from './network.js';
import { LANES } from './data.js';

// A game rule shared by signs, AI approaches and the player's speed warning.
export const CHECK_SPEED = 30;
export function buildCheckpoints(scene, world, sites, city=[]) {
  const map = signTexture(['बिहार पुलिस', 'CHECK POST', CHECK_SPEED + ' km/h'], {
    h: 384, bg: '#102f58', fg: '#fff4cd', hwy: true,
    font: i => i === 2 ? 'bold 99px Arial' : 'bold 64px "Kohinoor Devanagari", Arial',
  });
  const signs = new THREE.InstancedMesh(new THREE.BoxGeometry(2.1, 1.57, .07),
    new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0x454545 }), sites.length + city.length);
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(.085, 2.55, .085),
    new THREE.MeshStandardMaterial({ color: 0x858788 }), (sites.length + city.length) * 2);
  const paint = [], colors = [], m = new THREE.Matrix4();
  world.checkpoints = [];
  for (const [i, { frame, s }] of sites.entries()) {
    const c = frame.c;
    const point = (d, u) => {
      const p = frame.at(s - d, u), k = p.i;
      const f = (s - d - c.s[k]) / (c.s[k + 1] - c.s[k] || 1);
      p.y = THREE.MathUtils.lerp(c.elevation(k), c.elevation(k + 1), f);
      return p;
    };
    const center = point(0, 0);
    world.checkpoints.push(center);
    for (let lane = 0; lane < LANES.length; lane++) {
      const path = world.lanePaths[frame.ci * LANES.length + lane];
      const p = point(0, LANES[lane]);
      path.checkSpeed = CHECK_SPEED / 3.6;
      (path.checks ||= []).push(path.nearest(p.x, p.z, s, path.n));
    }
    const board = point(98, 5.6);
    m.makeRotationY(Math.atan2(-board.tx, -board.tz));
    signs.setMatrixAt(i, m.setPosition(board.x-board.tx*.09, board.y + 2.3, board.z-board.tz*.09));
    for (let j = 0; j < 2; j++) {
      const p = point(98, 4.9 + 1.4 * j);
      posts.setMatrixAt(2 * i + j, m.setPosition(p.x, p.y + 1.275, p.z));
    }
    // Progressively tighter transverse paint bands, draped over each carriageway.
    for (const d of [78, 75, 72, 55, 53, 51, 36, 34.7, 33.4, 32.1]) {
      for (const u of LANES) {
        const a = point(d, u - 1.59), b = point(d, u + 1.59);
        const e = point(d + .32, u - 1.59), f = point(d + .32, u + 1.59);
        for (const p of [a, b, e, e, b, f]) {
          paint.push(p.x, p.y + .034, p.z);
          colors.push(.73, d < 40 ? .49 : .71, d < 40 ? .065 : .62);
        }
      }
    }
  }
  for(const [j,p] of city.entries()) {
    const i=j+sites.length,{x,z}=p.board,y=world.terrainAt(x,z)+.145;
    const yaw=Math.atan2(-p.tx,-p.tz);
    signs.setMatrixAt(i,m.makeRotationY(yaw).setPosition(x-p.tx*.09,y+2.24,z-p.tz*.09));
    for(const side of [-1,1]) {
      const a=x+side*.72*p.nx,b=z+side*.72*p.nz;
      posts.setMatrixAt(2*i+(side+1)/2,m.setPosition(a,y+1.275,b));
      world.addOBB(a,b,.055,.055,yaw,y,2.55);
    }
    world.checkpoints.push(p);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(paint, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const bands = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .68, side: THREE.DoubleSide, polygonOffset: true,
    polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  scene.add(signs, posts, bands);
}

// Fictional gameplay sites, selected from straight sections of the playable
// street network. Neither the map nor the save file contains real police sites.
export function cityPosts(world, paths, items, stalls, spawn) {
  const posts=[], candidates=[];
  // Keep the road direction from the same way used for traffic and surfacing.
  for (const road of world.streets) {
    if (road.br || !road.name || road.cls>2 || streetWidth(road)<6.5 ||
        streetFootpath(road)<1.7 || /flyover|bridge|overpass|roundabout/i.test(road.name)) continue;
    const priority=/Gandhi Maidan/i.test(road.name)?0:
      /Boring|Bailey|Ashok Raj|Kankarbagh|Fraser|Patna City|Station Road|Kurji|Danapur|Bypass|Nala Road|Rajendra Path/i.test(road.name)?1:2;
    for (let j=1;j<road.pts.length;j++) {
      const [ax,az]=road.pts[j-1],[bx,bz]=road.pts[j];
      const len=Math.hypot(bx-ax,bz-az);
      if(len<38) continue;
      const dir=road.ow===-1?-1:1,tx=(bx-ax)/len*dir,tz=(bz-az)/len*dir;
      for(let t=20;t<=len-16;t+=80) {
        candidates.push({road,priority,len,tx,tz,x:(dir>0?ax:bx)+tx*t,z:(dir>0?az:bz)+tz*t});
      }
    }
  }
  candidates.sort((a,b)=>a.priority-b.priority || b.len-a.len);
  for(const {road,tx,tz,x,z} of candidates) {
    if(posts.length>=30) break;
    if(posts.some(p=>Math.hypot(p.x-x,p.z-z)<(p.name===road.name?3200:1250)) ||
        spawn && Math.hypot(spawn.x-x,spawn.z-z)<110) continue;
    const y=world.terrainAt(x,z),half=streetWidth(road)/2;
    if(Math.abs(world.heightAt(x,z,y)-y)>.35 || world.overheadAt?.(x,z)!=null) continue;
    const nx=-tz,nz=tx;
    const at=(s,u)=>({x:x+s*tx+u*nx,z:z+s*tz+u*nz});
    const free=(p)=>!nearGate(p.x,p.z) && world.streetCls(p.x,p.z,.21)<0 &&
      Math.abs(world.terrainAt(p.x,p.z)-y)<.18 && !world.containsBuilding?.(p.x,p.z,.65) &&
      !world.bounds(p.x,p.z,.4,true,p.x,y) &&
      !stalls.some(q=>Math.hypot(q.x-p.x,q.z-p.z)<2.6);
    if(![-16,-12,-9,-6,-3,0,3,6].every(s=>free(at(s,half+.75)))) continue;
    // Match only traffic on this approach, including secondary parallel lanes.
    const checks=[];
    for(const path of paths) {
      if(path.mainline || path.residential || !path.open) continue;
      let best=Infinity,station;
      const step=Math.max(1,Math.round(8/path.spacing));
      for(let j=0;j<path.n;j+=step) {
        const dx=path.x[j]-x;
        if(Math.abs(dx)>10) continue;
        const dz=path.z[j]-z;
        if(Math.abs(dz)>10 || Math.abs(path.y[j]-y)>.7 ||
           Math.sin(path.yaw[j])*tx+Math.cos(path.yaw[j])*tz<.97 ||
           Math.abs(dx*nx+dz*nz)>half-.45) continue;
        const gap=Math.abs(dx*tx+dz*tz);
        if(gap<best) {best=gap;station=j*path.spacing-dx*tx-dz*tz;}
      }
      if(best<5 && station>25 && station<path.len-6) checks.push([path,station]);
    }
    if(!checks.length) continue;
    for(const [path,s] of checks) {
      path.checkSpeed=CHECK_SPEED/3.6;
      (path.checks ||= []).push(s);
    }
    const yaw=Math.atan2(tx,tz);
    const site={x,z,y:y+.045,tx,tz,nx,nz,half,name:road.name,city:true,lanes:checks.length,
      board:at(-16,half+1.22),officer:at(2,half+1.12)};
    posts.push(site);
    for(const s of [0,-3,-6]) items.push({...at(s,half+.66),kind:'bar',yaw:yaw+Math.PI/2+.09,y:y+.145,curb:true});
    for(const s of [-8,-10,-12,-14]) items.push({...at(s,half+.33),kind:'cone',yaw,y:y+.145,curb:true});
  }
  world.cityPosts=posts;
  return posts;
}
