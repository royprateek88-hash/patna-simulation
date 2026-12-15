// The landmarks round Gandhi Maidan, rebuilt from their real footprints and from photographs, in place of the
// generic blocks the footprint data would otherwise raise there (landmark-patch.js clears those footprints).
//
// What each model rests on is recorded in LANDMARK_MODELS (shown by the source inspector, key I):
//   verified   taken from a stated source: OSM footprints (ODbL), Google Open Buildings 2.5D heights (CC BY 4.0),
//              Wikipedia facts, and features plainly visible in the Wikimedia Commons photographs listed in
//              CREDITS.md (used as reference only; no photograph is in the game)
//   approx     modelled by eye or by convention where no source gives the measure
// Coordinates: city frame (x north, z east, metres). Each model is built in its own frame (a along its front,
// c out of the front, y up) and turned into place.
import * as THREE from 'three';
import { merge, paint } from '../core/geo.js';
import { hedgeGeometry, cardFoliageMaterial, cardDepthMaterial } from './trees.js';
import { stoneLook } from './road-look.js';
import { grillTexture } from '../world/city-atlas.js';

import { LANDMARK_MODELS, MAIDAN_FRONTS, CONVENTION_WINGS } from './landmark-patch.js';
export { LANDMARK_MODELS };

const C = (hex) => hex;   // colours below are sRGB hex, read off the photographs
const BUFF = 0xecdcbc, BUFF2 = 0xe0cba6, RED = 0xc4673a, RED2 = 0xab5630, ORANGE = 0xdf7c3c;
const WHITE = 0xefece4, GREEN = 0x1f7a4a, SAFFRON = 0xf07a22, CREAM = 0xe8d9bf, GREY = 0x9a9a96;

// the pieces of one model, by material, built in its local frame
function kit() {
  const parts = { stone: [], render: [], glass: [], metal: [], lattice: [] };
  const add = (kind, g, col) => { parts[kind].push(paint(g, col, {}, true)); return g; };
  const box = (kind, sx, sy, sz, x, y, z, col, ry = 0) => {
    const g = new THREE.BoxGeometry(sx, sy, sz); if (ry) g.rotateY(ry); g.translate(x, y + sy / 2, z); return add(kind, g, col);
  };
  const cyl = (kind, r0, r1, y0, y1, x, z, col, seg = 24, open = false) => {
    const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, seg, 1, open); g.translate(x, (y0 + y1) / 2, z); return add(kind, g, col);
  };
  return { parts, add, box, cyl };
}

const MATS = {};
function materials() {
  if (MATS.stone) return MATS;
  MATS.stone = stoneLook({}, { ashlar: 1, grain: 0.42 });
  MATS.render = stoneLook({ roughness: 0.86 }, { ashlar: 0, grain: 0.38 });
  MATS.glass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.75, envMapIntensity: 1.25, emissive: 0x1a1408, emissiveIntensity: 0 });
  MATS.metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.8 });
  MATS.lattice = new THREE.MeshStandardMaterial({ map: grillTexture(), alphaTest: 0.45, side: THREE.DoubleSide, color: 0xf2f2ee, roughness: 0.6, metalness: 0.2 });
  return MATS;
}

function emit(scene, name, k, yaw, x, y, z, extra = {}) {
  const M = materials(), out = [];
  for (const [kind, list] of Object.entries(k.parts)) {
    if (!list.length) continue;
    const g = merge(list); g.rotateY(yaw); g.translate(x, y, z);
    const m = new THREE.Mesh(g, extra[kind] || M[kind]);
    m.name = name + ' ' + kind; m.castShadow = kind !== 'glass'; m.receiveShadow = true;
    scene.add(m); out.push(m);
  }
  return out;
}

// yaw that turns local +a onto the unit vector (ux, uz); local +c then points along (-uz, ux)
const yawFor = (ux, uz) => Math.atan2(-uz, ux);

// a mughal / mauryan arch outline (shape points, counter-clockwise from the right foot): straight jambs to `spring`,
// a horseshoe round head, and `peak` > 0 for the ogee point of the outer trims
function archPts(w, spring, peak = 0, steps = 18) {
  const r = w / 2, pts = [[r, 0], [r, spring]];
  for (let i = 1; i < steps; i++) {
    const t = i / steps, a = t * Math.PI, x = Math.cos(a) * r * (1 + 0.06 * Math.sin(a)), yy = spring + Math.sin(a) * r;
    const pull = peak * Math.pow(Math.max(0, 1 - Math.abs(x) / (r * 0.55)), 2);
    pts.push([x, yy + pull]);
  }
  pts.push([-r, spring], [-r, 0]);
  return pts;
}
const shapeOf = (pts, dx = 0, dy = 0) => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x + dx, y + dy)));
const holeOf = (pts, dx = 0, dy = 0) => new THREE.Path(pts.slice().reverse().map(([x, y]) => new THREE.Vector2(x + dx, y + dy)));

// a front elevation with arched openings, extruded through the depth (local c from -d/2 to d/2); the opening
// walls (the arch soffits) take `inner` colour
function pierced(k, kind, w, h, d, y0, holes, col, inner) {
  const pts = [[-w / 2, h], [-w / 2, 0]];
  for (const [hw, spring, dx] of holes.slice().sort((a, b) => a[2] - b[2])) for (const [x, y] of archPts(hw, spring).reverse()) pts.push([x + dx, y]);
  pts.push([w / 2, 0], [w / 2, h]);
  const s = shapeOf(pts.reverse());
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 4 }).toNonIndexed();
  g.translate(0, y0, -d / 2);
  const p = g.attributes.position, n = g.attributes.normal, colA = new Float32Array(p.count * 3), a = new THREE.Color(col), b = new THREE.Color(inner);
  for (let i = 0; i < p.count; i += 3) {
    // a side face that is not on the outer edge belongs to an opening
    let side = Math.abs(n.getZ(i)) < 0.5, edge = true;
    for (let j = 0; j < 3; j++) { const x = p.getX(i + j), y = p.getY(i + j) - y0; if (!(Math.abs(Math.abs(x) - w / 2) < 0.01 || y < 0.01 || y > h - 0.01)) edge = false; }
    const c = side && !edge ? b : a;
    for (let j = 0; j < 3; j++) colA.set([c.r, c.g, c.b], (i + j) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colA, 3));
  k.parts[kind].push(g);
}
// the red sandstone trim round an arch on one face (c = face position, out = +1 front, -1 back)
function archTrim(k, hw, spring, dx, y0, c, out, band, peak, color) {
  const outer = archPts(hw + band * 2, spring, peak).slice(1, -1);
  const inner = archPts(hw, spring).slice(1, -1).reverse();
  const foot = spring - 0.35;
  const shape = shapeOf([[outer[0][0] + .4, foot], ...outer, [outer.at(-1)[0] - .4, foot],
    [inner[0][0], foot], ...inner, [inner.at(-1)[0], foot]], dx);
  const g = new THREE.ExtrudeGeometry(shape, { depth: .13, bevelEnabled: false });
  k.add('stone', g.translate(0, y0, out > 0 ? c : c - .13), color);
}

// Bihar Tourism's frontal photograph and BSDMA's garden view. Local +z faces the river.
function sabhyataDwar(scene, W, terrain, flood) {
  const L = LANDMARK_MODELS[0], k = kit(), yaw = yawFor(.2645, -.9644);
  const cy = Math.cos(yaw), sy = Math.sin(yaw), y = terrain.at(L.x, L.z) - .05;
  const at = (a, c = 0) => [L.x + a * cy + c * sy, L.z - a * sy + c * cy];
  const red = 0xba5440, dark = 0x913d32, buff = 0xf5d9c4, trim = 0xffe4cd;
  const Wd = 24.6, D = 6.9, P = 1.35, TOP = 23;
  const steps = 8, run = .46, rise = (P - .16) / steps;
  const halfX = Wd / 2 + 1.3, halfZ = D / 2 + 1.1;
  for (let i = 0; i < steps; i++) {
    const extra = (steps - 1 - i) * run;
    k.box('stone', 2 * (halfX + extra), rise, 2 * (halfZ + extra), 0, .16 + i * rise, 0, i % 2 ? red : 0xc36951);
  }
  const holes = [[7.6, 13.1, 0], [2.6, 6, -9.9], [2.6, 6, 9.9]];
  pierced(k, 'stone', Wd, TOP - P, D, P, holes, buff, 0xc87961);
  for (const out of [1, -1]) {
    const c = out * D / 2;
    for (const [w, h, dx] of holes) {
      const band = dx ? .52 : 1.08, peak = dx ? 1 : 1.55;
      archTrim(k, w, h, dx, P, c, out, band + .18, peak, trim);
      archTrim(k, w + .23, h, dx, P, c + out * .12, out, band - .12, peak, red);
      k.box('stone', .14, peak, .12, dx, P + h + w / 2 + band, c + out * .28, trim);
      for (const sign of [-1, 1]) {
        const x = dx + sign * (w / 2 + .43), z = c + out * .39;
        k.cyl('stone', .42, .38, P, P + h - 1, x, z, red, 16);
        for (const [lo, hi, r, rt, col] of [[0,.34,.56,.5,dark],[.34,.53,.5,.42,red],
          [h-1.2,h-1,.5,.61,dark],[h-1,h-.5,.61,.51,red],[h-.5,h-.35,.56,.62,dark]]) {
          k.cyl('stone', r, rt, P + lo, P + hi, x, z, col, 16);
        }
        k.box('stone', dx ? 1.45 : 2, .18, 1.35, x, P + h - .45, z, trim);
      }
    }
    for (const sign of [-1, 1]) {
      k.box('stone', 3.85, 8.35, .16, sign * 9.9, 12.35, c + out * .08, red);
      k.box('stone', 5.1, .45, .62, sign * 9.85, 11.1, c + out * .31, dark);
      k.box('stone', 5.22, .17, .78, sign * 9.85, 11.55, c + out * .39, red);
      const x = sign * 5.83;
      k.add('stone', new THREE.CylinderGeometry(.96,.96,.13,32).rotateX(Math.PI/2).translate(x,20.65,c + out*.065), dark);
      for (let i = 0; i < 12; i++) {
        k.add('stone', new THREE.BoxGeometry(1.8,.054,.08).rotateZ(i*Math.PI/12).translate(x,20.65,c + out*.16), 0xd4775b);
      }
      k.add('stone', new THREE.TorusGeometry(.92,.055,4,32).translate(x,20.65,c + out*.18), red);
    }
  }
  // Stepped sandstone cornices, stupa and capital.
  for (const [w,d,base,h,col] of [[25.2,7.5,21.85,.42,dark],[25.7,7.9,22.27,.3,red],
    [26,8.2,22.57,.43,dark],[23.9,6.6,TOP,2.05,buff],[25,7.6,25.05,.5,red],
    [12.7,7,25.55,1.7,buff],[13.25,7.5,27.25,.42,dark]]) k.box('stone',w,h,d,0,base,0,col);
  const dome = new THREE.SphereGeometry(3.32,32,12,0,Math.PI*2,0,Math.PI/2);
  k.add('stone',dome.scale(1,.78,1).translate(0,27.67,0),red);
  k.cyl('stone',3.48,3.48,27.67,27.94,0,0,red,40);
  k.cyl('metal',.54,.4,30.15,30.68,0,0,0xa2794f,16);
  for (let q = 0; q < 4; q++) {
    const a = q * Math.PI / 2, x = Math.cos(a)*.34, z = Math.sin(a)*.34;
    k.cyl('metal',.24,.31,30.68,31.51,x,z,0x916748,10);
    k.add('metal',new THREE.SphereGeometry(.34,9,6).translate(x,31.62,z),0xae8254);
  }
  const meshes = emit(scene, 'Sabhyata Dwar', k, yaw, L.x, y, L.z);
  const quotes = [
    ['“यह नगर आर्यावर्त', 'का सर्वश्रेष्ठ नगर होगा', 'और सम्पूर्ण आर्यावर्त का', 'नेतृत्व करेगा, परन्तु इसे', 'आग, पानी एवं आंतरिक', 'मतभेद से सदैव भय', 'बना रहेगा।”', '– भगवान बुद्ध'],
    ['“दूसरे धर्मों का सम्मान', 'करें, क्योंकि इससे', 'अपने ही धर्म की', 'प्रतिष्ठा बढ़ती है।', 'इससे विपरीत आचरण', 'करने से अपने धर्म का', 'प्रभाव तो घटता ही है,', 'दूसरे धर्म की भी क्षति', 'होती है।”', '– सम्राट अशोक'],
    ['“पाटलीपुत्र का वैभव एवं', 'ऐश्वर्य पर्सियन साम्राज्य', 'के महान शहरों सुसा एवं', 'इकबताना से कहीं बढ़कर', 'है।”', '– मेगास्थनीज'],
  ];
  for (const [i, x, out] of [[0,9.9,-1],[1,-9.9,-1],[2,9.9,1]]) {
    const pl = new THREE.PlaneGeometry(3.64,7.95).rotateY(out < 0 ? Math.PI : 0);
    pl.translate(x, y + 16.52, out * (D / 2 + .185)).rotateY(yaw).translate(L.x, 0, L.z);
    const panel = new THREE.Mesh(pl, new THREE.MeshStandardMaterial({ map: inscription(quotes[i]), transparent: true, roughness: .7 }));
    panel.name = 'Sabhyata Dwar inscription'; scene.add(panel);
  }
  for (const sign of [-1,1]) for (const [a, hw] of [[6.2,2.4],[11.75,.55]]) {
    const [px,pz] = at(sign*a); W.addOBB(px,pz,hw,D/2+.8,yaw,y,TOP);
  }
  dwarGarden(scene, W, at, yaw, L, y);
  W.dwarGround = (x, z) => {
    const dx = x - L.x, dz = z - L.z;
    if (Math.abs(dx) > 39 || Math.abs(dz) > 39) return null;
    const a = Math.abs(dx*cy - dz*sy), b = dx*sy + dz*cy;
    if (b < -30 || a > 28 || b > 16 && (a > 16 || b > 22)) return null;
    const ring = Math.ceil(Math.max(0, a - halfX, Math.abs(b) - halfZ) / run);
    return y + .16 + rise * Math.max(0, steps - ring);
  };
  // floodlights round the plinth
  for (const [a, c] of [[-14, 9], [14, 9], [-14, -9], [14, -9]]) { const [px, pz] = [L.x + a * cy + c * sy, L.z - a * sy + c * cy]; flood.push([px, y + 0.6, pz, 3.6]); }
  return meshes;
}

// Keep the through path, cross walks and all three openings free of planting.
function dwarGarden(scene, W, at, yaw, L, y) {
  const k = kit(), trees = [], shrubs = [];
  k.box('stone',56,.22,46,0,-.06,-7,0xcd907a);
  k.box('stone',32,.22,6,0,-.06,19,0xcd907a);
  for (const sign of [-1,1]) {
    for (const x of [2.42,2.76,8.2,11.6,25.8]) {
      const end = x < 16 ? 22 : 16;
      k.box('stone',.16,.03,30+end,sign*x,.155,(end-30)/2,x === 2.76 ? 0xf4cda8 : 0x9a533f);
    }
    for (const z of [-27,-22,-17,-12,11,14]) {
      k.box('stone',5.65,.025,.16,sign*5.6,.154,z,0xeec9a2);
    }
  }
  // Mounded hedges with small shifts in leaf colour and height, batched with the turf.
  function bed(x,z,w,d) {
    k.box('render',w,.07,d,x,.155,z,0x568136);
    const hedge = (a,c,n,dx,dz) => {
      for (let i=0; i<n; i++) {
        const t=i-(n-1)/2, variation=Math.sin(i*31+a+c);
        const [px,pz] = at(a+t*dx,c+t*dz);
        const m = new THREE.Matrix4().makeRotationY(yaw+variation)
          .scale(new THREE.Vector3(1.12,.72+.08*variation,1.12)).setPosition(px,y+.22,pz);
        shrubs.push([m, new THREE.Color(w < 6 ? 0xffee83 : 0xcde9ad).multiplyScalar(1+.1*variation)]);
      }
    };
    for (const s of [-1,1]) {
      hedge(x+s*(w/2-.45),z,d,0,1);
      hedge(x,z+s*(d/2-.45),w-1,1,0);
    }
  }
  for (const s of [-1,1]) {
    bed(s*21.5,-7,7,42);
    bed(s*10,19,11,4);
    trees.push([s*12.8,19,4,.93]);
    // Shade trees at the edge of the lawns, leaving the mapped lane clear.
    for (const [a,c] of [[18,-32],[9,-33],[31,-25],[33,-15],[36,-5],[33,3],[22,18],
      [38,12],[43,-16],[42,-26],[30,29],[38,34],[19,36],[9,39],[42,42],[45,5],[43,23]]) {
      const [x,z] = at(s*a,c);
      if (W.offRoad?.(x,z) && !W.containsBuilding?.(x,z,2)) trees.push([s*a,c,1,1.18+.18*Math.sin(c+a)]);
    }
    for (const [z,d] of [[12,6],[-13,8],[-24,8]]) {
      bed(s*5.5,z,4,d); bed(s*14,z,4,d);
    }
    for (const z of [-26,-17,-8,1,10]) {
      trees.push([s*21,z,4,.98+.07*Math.sin(z)]);
      trees.push([s*27.7,z-2,1,.94+.12*Math.cos(z)]);
    }
    for (const z of [-24,-13,12]) {
      trees.push([s*14,z,4,.8]);
      trees.push([s*5.5,z,4,.27]);
    }
    for (const z of [-19,7]) {
      const x=s*18.6;
      k.cyl('metal',.12,.075,.17,5.3,x,z,0x464844,8);
      k.box('metal',.98,.18,.48,x,5.3,z,0x45494a);
      k.box('render',.82,.08,.39,x,5.22,z,0xffecd1);
    }
  }
  const hedges = new THREE.InstancedMesh(hedgeGeometry(), cardFoliageMaterial('hedge', { wind:.6, alphaTest:.45 }), shrubs.length);
  shrubs.forEach(([m,color],i) => { hedges.setMatrixAt(i,m); hedges.setColorAt(i,color); });
  hedges.name = 'Sabhyata garden hedges';
  hedges.customDepthMaterial = cardDepthMaterial(.45);
  hedges.castShadow = hedges.receiveShadow = true;
  scene.add(hedges);
  W.dwarTrees = trees.map(([a,c,kind,scale]) => {
    const [x,z] = at(a,c);
    const radius = (kind === 4 ? .19 : .32)*scale;
    if (W.streetTiles && scale > .4) W.addOBB(x,z,radius,radius,0,y,6*scale);
    const ground = Math.abs(a)>28 || c>22 || c< -30 ? W.terrainAt(x,z) : y+.16;
    const m = new THREE.Matrix4().makeRotationY(a+c).scale(new THREE.Vector3(scale,scale,scale)).setPosition(x,ground,z);
    return [kind,...m.elements,.94,.99,.87];
  });
  emit(scene,'Sabhyata gardens',k,yaw,L.x,y,L.z);
}

function inscription(lines) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 960;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0)'; g.fillRect(0, 0, 512, 960);
  g.fillStyle = '#f4ecdc'; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((ln, i) => { g.font = (i === lines.length - 1 ? 'bold 46px ' : '46px ') + '"Kohinoor Devanagari", "Noto Sans Devanagari", serif'; g.fillText(ln, 256, 85 + i * Math.min(120, 790 / (lines.length - 1)), 482); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// a repeating facade texture: `bays` x `floors` cells per tile, drawn by `cell`
function facadeTexture(key, w, h, draw) {
  if (MATS[key]) return MATS[key];
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return (MATS[key] = t);
}
// walls round a footprint ring (world coordinates) from y0 to y1, uv in tiles of (tw m, th m)
function walls(ring, y0, y1, tw, th, list, col = 0xffffff, out = 0, yb = y0, bays = 0) {
  let s = 0, area = 0;
  for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length]; area += ax * bz - bx * az; }
  const sgn = area > 0 ? 1 : -1;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az); if (L < 0.2) continue;
    // outward normal of a ring wound counter-clockwise in (x, z) is (dz, -dx) / L
    const nx = sgn * (bz - az) / L, nz = -sgn * (bx - ax) / L, ox = nx * out, oz = nz * out;
    const g = new THREE.BufferGeometry();
    const P = [ax + ox, y0, az + oz, bx + ox, y0, bz + oz, bx + ox, y1, bz + oz, ax + ox, y0, az + oz, bx + ox, y1, bz + oz, ax + ox, y1, az + oz];
    // Fit a whole number of window bays on each face between the corner fins.
    const u0 = bays ? 0 : s / tw, u1 = bays ? Math.round(L*bays/tw)/bays : (s + L) / tw, v0 = (y0 - yb) / th, v1 = (y1 - yb) / th;
    const U = [u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1];
    // keep the triangles facing out
    const flip = sgn > 0;   // (A0, B0, B1) faces inward on a counter-clockwise ring
    g.setAttribute('position', new THREE.Float32BufferAttribute(flip ? reorder(P, 3) : P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(flip ? reorder(U, 2) : U, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(6).fill([nx, 0, nz]).flat(), 3));
    list.push(paint(g, col, {}, true));
    s += L;
  }
}
const reorder = (a, k) => { const o = []; for (const t of [[0, 2, 1], [3, 5, 4]]) for (const i of t) o.push(...a.slice(i * k, i * k + k)); return o; };
function roof(ring, y, list, col, underside = false) {
  const s = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ShapeGeometry(s);
  if (underside) { g.index.array.reverse(); g.computeVertexNormals(); }
  g.rotateX(-Math.PI / 2); g.translate(0, y, 0);
  list.push(paint(g, col, {}, true));
}

// ---------------------------------------------------------------- Biscomaun Bhawan
const BISCOMAUN = [[-286.8, 68.6], [-286.1, 85.2], [-293.5, 102.3], [-307.1, 100.7], [-313.8, 99.5], [-327.0, 95.1], [-327.0, 79.2], [-320.2, 62.3], [-306.0, 61.4], [-299.5, 62.8]];
// The five-storey Bhawan is a separate block east of the restaurant tower.
const BHAWAN = [[-294.7,108.5],[-294,125.1],[-301.4,142.2],[-315.4,142.7],[-321.9,141],[-334.9,135],[-334.9,119.1],[-328.1,102.2],[-314,101.1],[-307.5,102.8]];
function facadeBays(ring, pitch, visit) {
  for (let i=0; i<ring.length; i++) {
    const [x,z]=ring[i], [u,v]=ring[(i+1)%ring.length];
    const len=Math.hypot(u-x,v-z), count=Math.round(len/pitch);
    const dx=(u-x)/len, dz=(v-z)/len;
    for (let j=0;j<count;j++) {
      const t=(j+.5)/count;
      visit(x+t*(u-x),z+t*(v-z),dz,-dx,yawFor(dx,dz),len/count,i,j);
    }
  }
}
function biscomaunOffice(scene,W,terrain,night) {
  const k=kit(), base=terrain.at(-314.5,122)-.1, top=base+18;
  // Recess the two facing ground floors under their upper slabs. The surveyed
  // roof outlines almost touch above the service lane between the blocks.
  const lower=BHAWAN.map(([x,z],i)=>[x,z+(i>=7 ? 1.85 : 0)]);
  walls(lower,base-.6,base+3.6,4,4,k.parts.render,WHITE);
  walls(BHAWAN,base+3.6,top,4,4,k.parts.render,WHITE);
  roof(BHAWAN,base+3.6,k.parts.render,0xc5c1b9,true);
  roof(BHAWAN,top,k.parts.render,0xbebbb2);
  walls(lower,base-.65,base+.52,4,4,k.parts.stone,0x797672,.06);
  for (let f=1;f<=5;f++) {
    const y=base+f*3.6;
    walls(BHAWAN,y-.22,y+.05,4,4,k.parts.render,0xd2cec5,.12);
  }
  facadeBays(BHAWAN,2.15,(x,z,nx,nz,yaw,w,i,j)=>{
    const box=(kind,a,b,d,y,off,c)=>k.box(kind,a,b,d,x+nx*off,y,z+nz*off,c,yaw);
    for(let f=0;f<5;f++) {
      if (f===0 && (i===0 || i>=6)) continue;
      const y=base+f*3.6+1.18;
      if (!f && i===2 && j>=2 && j<=4) {
        box('glass',w-.1,2.94,.14,base+.1,.1,0x27414b);
        box('metal',.07,2.94,.09,base+.1,.2,0xbab8ae);
        continue;
      }
      box('glass',w*.76,1.62,.13,y,.08,[0x435863,0x2d4049,0x506169][(f*7+j+i)%3]);
      box('metal',.06,1.62,.08,y,.16,0xb0aca3);
      box('render',w*.94,.1,.46,y+1.64,.21,0xe0ded6);
      if ((i*3+j+f*5)%13===1) {
        box('render',.83,.49,.47,y-.53,.27,0xcac6bd);
        box('metal',.64,.31,.05,y-.46,.52,0x797877);
      }
    }
  });
  const cap=scale(BHAWAN,.55);
  walls(cap,top+.06,top+.95,4,4,k.parts.render,GREEN);
  roof(cap,top+.95,k.parts.render,0xc1bfb4);
  k.box('render',9,.38,3.2,-308.4,base+3.14,143.4,WHITE,.036);
  for(const x of [-312.35,-304.45]) {
    k.cyl('stone',.24,.2,base-.35,base+3.15,x,144.5,GREY,10);
    W.addOBB(x,144.5,.25,.25,0,base,3.15);
  }
  for(let i=-7;i<=7;i++) k.box('metal',.088,3.4,.1,-314+i*2,top+.92,136,0x56534d);
  for(const h of [1.66,3.48]) k.box('metal',29,.065,.08,-314,top+h,136.08,0x5c534d);
  const map=facadeTexture('bhawanSign',2048,192,(g,w,h)=>{
    g.textAlign='center'; g.textBaseline='middle'; g.lineWidth=6;
    for(const [text,x,size] of [['बिस्कोमान भवन',w*.245,168],['BISCOMAUN BHAWAN',w*.75,116]]) {
      g.font='900 '+size+'px sans-serif';
      g.strokeStyle='#3d2622'; g.strokeText(text,x,h*.54,w*.47);
      g.fillStyle='#842c21'; g.fillText(text,x,h*.54,w*.47);
    }
  });
  const sign=new THREE.Mesh(new THREE.PlaneGeometry(31,2.96),
    new THREE.MeshStandardMaterial({map,alphaTest:.36,side:THREE.DoubleSide,emissive:0x8a3323}));
  sign.position.set(-314,top+2.85,136.24);
  scene.add(sign);
  night.push(n=>{sign.material.emissiveIntensity=n*.8;});
  emit(scene,'Biscomaun Bhawan',k,0,0,0,0);
  W.addOBB(-314.5,122,21,21,0,base,19).footprint=lower;
}
function biscomaun(scene, W, terrain, night) {
  const L = LANDMARK_MODELS[1], g0 = terrain.at(L.x, L.z) - 0.1, M = materials();
  // NCUI places the restaurant on level 18. The floor heights and the split
  // below it are estimates from the facade, not a surveyed interior plan.
  const FH = 3.25, OFFICE = 15, slabTop = g0 + 0.6 + OFFICE * FH;
  // office floors: white render, a row of small windows per floor with AC units in some (4 bays x 2 floors a tile)
  const officeMap = facadeTexture('bisc', 512, 512, (g, w, h) => {
    g.fillStyle = '#f1efe9'; g.fillRect(0, 0, w, h);
    for (let f = 0; f < 2; f++) for (let b = 0; b < 4; b++) {
      const x0 = b * 128 + 27, y0 = f * 256 + 70;
      g.fillStyle = '#d9d6cf'; g.fillRect(x0 - 6, y0 + 112, 86, 10);           // sill
      g.fillStyle = '#2e3a40'; g.fillRect(x0, y0, 74, 110);                     // glass
      g.fillStyle = '#566168'; g.fillRect(x0 + 35, y0, 4, 110); g.fillRect(x0, y0 + 52, 74, 4);
      if ((f * 4 + b) % 3 === 1) { g.fillStyle = '#e6e6e2'; g.fillRect(x0 + 67, y0 + 88, 40, 28); g.fillStyle = '#9aa0a2'; g.fillRect(x0 + 71, y0 + 94, 32, 3); g.fillRect(x0 + 71, y0 + 102, 32, 3); }
      g.fillStyle = 'rgba(90,80,70,0.10)'; g.fillRect(x0 + 10, y0 + 122, 26, 70);   // a little staining under the sill
    }
  });
  const office = [], render = [];
  const lobby=BISCOMAUN.map(([x,z],i)=>[x,z-(i>=2 && i<=5 ? 1.35 : 0)]);
  roof(BISCOMAUN,g0+.6+FH,render,0xc5c1b9,true);
  walls(lobby,g0+.6,g0+.6+FH,4*2.6,2*FH,office,0xffffff,0,g0+.6,4);
  walls(BISCOMAUN, g0 + 0.6 + FH, slabTop, 4 * 2.6, 2 * FH, office, 0xffffff, 0, g0 + 0.6, 4);
  walls(lobby, g0 - 0.4, g0 + 0.6, 4, 4, render, 0xcfc8bb, 0.05);                       // plinth
  // the arcade storey under the roof between two green bands: a row of small arches
  const arcMap = facadeTexture('biscArc', 256, 256, (g, w, h) => {
    g.fillStyle = '#f4f2ec'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#26302f';
    for (let b = 0; b < 2; b++) { const x = b * 128 + 26; g.beginPath(); g.moveTo(x, 230); g.lineTo(x, 110); g.arc(x + 38, 110, 38, Math.PI, 0); g.lineTo(x + 76, 230); g.closePath(); g.fill(); }
  });
  const arc = [];
  const band = (y0, y1, out, col) => walls(BISCOMAUN, y0, y1, 4, 4, render, col, out);
  band(slabTop, slabTop + 1.0, 0.55, GREEN); roof(scale(BISCOMAUN, 0.55), slabTop + 1.0, render, GREEN);
  walls(BISCOMAUN, slabTop + 1.0, slabTop + 4.2, 5.2, 3.2, arc, 0xffffff, 0, slabTop+1, 2);
  band(slabTop + 4.2, slabTop + 5.2, 0.55, GREEN);
  roof(scale(BISCOMAUN, 0.55), slabTop + 5.2, render, 0xdcd8cf);
  const k = kit();
  facadeBays(BISCOMAUN,2.6,(x,z,nx,nz,yaw,w)=>{
    const ax=x-L.x+nx*.15+nz*w/2, az=z-L.z+nz*.15-nx*w/2;
    k.box('render',.16,(OFFICE-1)*FH,.34,ax,.6+FH,az,WHITE,yaw);
    const y=slabTop-g0+1;
    k.box('render',.31,3.2,.66,ax,y,az,WHITE,yaw);
    for (let j=0;j<4;j++) k.box('render',.44+j*.24,.18,.76+j*.15,ax,y+2.48+j*.18,az,WHITE,yaw);
  });
  // service core rising past the roof on the west side
  const cx = -306, cz = 63.5;
  k.box('render', 9, slabTop + 9.5 - g0, 6.5, cx - L.x, 0, cz - L.z, WHITE);
  // revolving restaurant: white floor plate, glazed drum, white fascia; then the tricolour crown
  const r0 = slabTop + 5.2 - g0;
  k.cyl('render', 10.8,10.8,r0,r0+3,0,0,WHITE,48);
  for(let i=0;i<28;i++) {
    const a=i*Math.PI/14;
    k.box('glass',.18,1.94,.95,10.8*Math.cos(a),r0+.44,10.8*Math.sin(a),0x344c52,-a);
  }
  const deck=r0+3;
  k.cyl('render', 13.6, 13.6, deck, deck + 1.2, 0, 0, WHITE, 48);
  k.cyl('glass', 12.2, 12.2, deck + 1.2, deck + 4.3, 0, 0, 0x3d6f73, 48);
  for (let q = 0; q < 24; q++) { const a = q / 24 * Math.PI * 2; k.box('render', 0.25, 3.1, 0.25, Math.cos(a) * 12.3, deck + 1.2, Math.sin(a) * 12.3, WHITE, -a); }
  k.cyl('render', 13.2, 13.2, deck + 4.3, deck + 5.4, 0, 0, WHITE, 48);
  k.cyl('render', 11.8, 11.8, deck + 5.4, deck + 5.6, 0, 0, 0xd7d3ca, 48);
  const c0 = deck + 5.6;
  for (const [i,col] of [GREEN,WHITE,SAFFRON].entries()) {
    const y=c0+i*1.64;
    k.cyl('render',6.55,6.55,y,y+1.64,0,0,col,48);
    for(let j=0;j<36;j++) {
      const a=j*Math.PI/18;
      k.box('render',.52,1.64+(i===2 && j%2 ? .68:0),.51,6.65*Math.cos(a),y,6.65*Math.sin(a),col,-a);
    }
  }
  for (const [ax, az, h] of [[2.5, 1.5, 9], [-2, -2.5, 7.5], [0.5, -4, 5.5]]) k.cyl('metal', 0.07, 0.12, c0 + 4.9, c0 + 4.9 + h, ax, az, 0x8d9295, 6);
  emit(scene, 'Biscomaun Tower', k, 0, L.x, g0, L.z);
  const mk = (list, mat, name) => { const m = new THREE.Mesh(merge(list), mat); m.name = name; m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
  const facade = mk(office, stoneLook({ map: officeMap, roughness: 0.84 }, { grain: 0.3, streaks: 1 }), 'Biscomaun Tower facade');
  mk(arc, stoneLook({ map: arcMap, roughness: 0.84 }, { grain: 0.3, streaks: 0 }), 'Biscomaun Tower arcade');
  mk(render, M.render, 'Biscomaun Tower bands');
  // Keep the actual elevations available to the district inspector and tests.
  W.biscomaun = { facade, floorHeight: FH, arcade: slabTop+1,
    drum: g0+r0, restaurant: g0+deck+1.2 };
  night.push((n) => { M.glass.emissiveIntensity = n * 1.6; });
  W.addOBB(L.x, L.z, 21, 21, 0, g0, slabTop + 5.2 - g0).footprint = lobby;
}
function scale(ring, grow) {
  let cx = 0, cz = 0; for (const [x, z] of ring) { cx += x; cz += z; } cx /= ring.length; cz /= ring.length;
  return ring.map(([x, z]) => { const d = Math.hypot(x - cx, z - cz) || 1; return [x + (x - cx) / d * grow, z + (z - cz) / d * grow]; });
}

// ---------------------------------------------------------------- Gyan Bhawan
const GYAN = [[148.1, 300.7], [150.0, 293.8], [180.0, 302.1], [162.0, 367.3], [158.0, 365.0], [155.2, 370.0], [137.3, 365.5], [139.3, 357.3], [92.9, 345.7], [91.3, 352.0], [74.8, 347.9], [76.6, 340.8], [50.1, 334.2], [54.8, 315.3], [48.0, 313.6], [51.8, 298.5], [56.7, 298.5], [61.8, 278.0], [106.1, 289.1], [107.4, 283.8], [124.8, 288.2], [124.8, 294.3]];
// Permanent geometry so the open courtyard and the walls have the same
// contacts before and after a street tile arrives.
function conventionWings(scene, W, terrain) {
  const k = kit(), base = terrain.at(120,450);
  for (const {ring,floors,color} of CONVENTION_WINGS) {
    const top = .45 + floors*3.1;
    walls(ring,-.35,top+.85,4,4,k.parts.render,color);
    walls([...ring].reverse(),top,top+.85,4,4,k.parts.render,0xbab5a9,.21);
    roof(ring,top,k.parts.render,0xbab6a8);
    const xs = ring.map(p=>p[0]), zs = ring.map(p=>p[1]);
    const x = (Math.max(...xs)+Math.min(...xs))/2, z = (Math.max(...zs)+Math.min(...zs))/2;
    W.addOBB(x,z,Math.max(...xs)-x,Math.max(...zs)-z,0,base,top+.85).footprint = ring;
    for (let i=0; i<ring.length; i++) {
      const [ax,az] = ring[i], [bx,bz] = ring[(i+1)%ring.length];
      const len = Math.hypot(bx-ax,bz-az), u=(bx-ax)/len, v=(bz-az)/len, yaw=yawFor(u,v);
      const strip = (kind,s,w,y,h,d,offset,col) => k.box(kind,w,h,d,
        ax+u*s+v*offset,y,az+v*s-u*offset,col,yaw);
      strip('stone',len/2,len,top+.8,.18,.48,-.1,WHITE);
      strip('stone',len/2,len,.05,.42,.14,.05,0xae8372);
      if (len<6) continue;
      const bays = Math.floor(len/3.75), pitch=len/bays;
      for (let f=0;f<floors;f++) {
        const y=.45+f*3.1;
        strip('render',len/2,len,y+2.68,.29,.51,.18,0xffe5ce);
        for (let j=0;j<bays;j++) {
          const s=(j+.5)*pitch;
          strip('glass',s,pitch*.69,y+.64,1.93,.1,.06,0x477082);
          strip('render',s,.095,y+.6,2,.14,.13,WHITE);
        }
      }
      for (let j=1;j<bays;j+=3) strip('stone',j*pitch,.45,.48,top-.5,.62,.19,0xe5c3ad);
    }
  }
  // Ridged roof wings around the court, pitched down towards their eaves.
  for (const [x,z] of [[143.8,446.5],[107.2,435.2]]) {
    for (const side of [-1,1]) {
      const panel = new THREE.BoxGeometry(7,.26,75).rotateZ(-side*.23);
      panel.translate(side*3.35,17.55,0).rotateY(-.238).translate(x,0,z);
      k.add('render',panel,side>0 ? 0xc7c5b6 : 0xa3a8a3);
    }
    k.box('stone',.46,.32,75,x,18.25,z,0xe6dfd1,-.238);
  }
  // Rooftop service enclosures and plant, including the Gyan Bhawan terrace.
  for (const [x,z,y] of [[200,317,6.65],[182,349,12.85],[114,488,15.95],[151,329,22.5],[70,318,22.5]]) {
    k.box('render',8,2.55,6,x,y,z,0xd3b8a2,-.25);
    k.box('stone',8.6,.28,6.6,x,y+2.55,z,WHITE,-.25);
    for (const s of [-1,1]) {
      k.box('metal',2.65,1.35,2.7,x+s*1.6,y,z+6,0xaaa99d,-.25);
      k.cyl('metal',.98,.98,y+1.35,y+1.48,x+s*1.6,z+6,0x494e4d,12);
    }
  }
  emit(scene,'Convention centre wings',k,0,0,base,0);
}

function gyanBhawan(scene, W, terrain, night) {
  const L = LANDMARK_MODELS[2], g0 = terrain.at(L.x, L.z) - 0.1, H = 22.5, M = materials();
  const render = [], glass = [];
  walls(GYAN, g0, g0 + H, 4, 4, render, 0xeac6af);
  walls(GYAN, g0 + H, g0 + H + 1.1, 4, 4, render, 0xf3ede0, 0.25);
  roof(GYAN, g0 + H + 0.05, render, 0xa8a398);   // weathered concrete terrace inside the 1.05 m parapet
  // blue curtain glazing over the middle of every long wall, standing just proud of it
  let area = 0; for (let i = 0; i < GYAN.length; i++) { const [ax, az] = GYAN[i], [bx, bz] = GYAN[(i + 1) % GYAN.length]; area += ax * bz - bx * az; }
  const sgn = area > 0 ? 1 : -1;
  for (let i = 0; i < GYAN.length; i++) {
    const [ax, az] = GYAN[i], [bx, bz] = GYAN[(i + 1) % GYAN.length], Lg = Math.hypot(bx - ax, bz - az); if (Lg < 18) continue;
    const nx = sgn * (bz - az) / Lg, nz = -sgn * (bx - ax) / Lg;
    const angle = yawFor((bx-ax)/Lg,(bz-az)/Lg);
    const course = (t,w,base,h,depth,col) => {
      const g = new THREE.BoxGeometry(w,h,.32).rotateY(angle);
      g.translate(ax+(bx-ax)*t+nx*depth,g0+base+h/2,az+(bz-az)*t+nz*depth);
      render.push(paint(g,col,{},true));
    };
    course(.5,Lg,H-.8,.72,.38,0xffead4);
    // The garden elevation has horizontal floor bands. Preserve the tall entrance glazing.
    if (nx>.6) for (const level of [3,7.5,12,16.5,20.9]) {
      course(.5,Lg,level,1.75,.54,0xe3bda9);
      course(.5,Lg,level+1.75,.23,.76,0xffe4cb);
    }
    if (Lg>30) for (const t of [.07,.93]) {
      course(t,4.2,3,17.9,.38,0xac5e43);
      for (let j=0;j<4;j++) {
        const g = new THREE.TorusGeometry(1.65,.17,5,24).rotateY(angle);
        g.translate(ax+(bx-ax)*t+nx*.73,g0+5.3+j*4.3,az+(bz-az)*t+nz*.73);
        render.push(paint(g,0xe5a072,{},true));
      }
    }
    for (const [t0, t1] of [[0.12, 0.44], [0.56, 0.88]]) {
      const seg = [[ax + (bx - ax) * t0 + nx * 0.3, az + (bz - az) * t0 + nz * 0.3], [ax + (bx - ax) * t1 + nx * 0.3, az + (bz - az) * t1 + nz * 0.3]];
      const g = new THREE.BufferGeometry(), y0 = g0 + 3.4, y1 = g0 + H - 1.2, [[px, pz], [qx, qz]] = seg;
      const P = sgn < 0 ? [px, y0, pz, qx, y0, qz, qx, y1, qz, px, y0, pz, qx, y1, qz, px, y1, pz] : [px, y0, pz, qx, y1, qz, qx, y0, qz, px, y0, pz, px, y1, pz, qx, y1, qz];
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(6).fill([nx, 0, nz]).flat(), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(Array(12).fill(0), 2));
      glass.push(paint(g, 0x4d86b8, {}, true));
      // mullions
      for (let t = 0; t <= 1.0001; t += 1 / 8) {
        const x = px + (qx - px) * t + nx * 0.08, z = pz + (qz - pz) * t + nz * 0.08, m = new THREE.BoxGeometry(0.16, y1 - y0, 0.16);
        m.translate(x, (y0 + y1) / 2, z); render.push(paint(m, 0xe9e6df, {}, true));
      }
    }
  }
  const m1 = new THREE.Mesh(merge(render), M.render); m1.castShadow = m1.receiveShadow = true; m1.name = 'Gyan Bhawan'; scene.add(m1);
  const m2 = new THREE.Mesh(merge(glass), M.glass); m2.receiveShadow = true; m2.name = 'Gyan Bhawan glazing'; scene.add(m2);
  // the curved white canopy over the roof, ends swept up, on slender white posts (main block, long axis ~ x)
  const k = kit(), ux = 0.9699, uz = 0.2434, yaw = yawFor(ux, uz), cx = 95, cz = 316;
  const span = 46, wide = 16, seg = 24, pos = [], nor = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) for (let j = 0; j <= 4; j++) {
    const a = (i / seg - 0.5) * span, c = (j / 4 - 0.5) * wide, y = H + 4.4 + 0.012 * a * a;
    pos.push(a, y, c); nor.push(-0.024 * a, 1, 0); uv.push(i / seg * 9, j / 4 * 3);
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < 4; j++) { const q = i * 5 + j; idx.push(q, q + 1, q + 5, q + 1, q + 6, q + 5); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); cg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); cg.setIndex(idx);
  k.parts.lattice.push(cg.toNonIndexed());
  for (const a of [-20, -10, 0, 10, 20]) for (const c of [-7.5, 7.5]) k.cyl('render', 0.22, 0.22, H + 1.1, H + 4.4 + 0.012 * a * a, a, c, WHITE, 10);
  for (const c of [-8, 8]) for (let i = 0; i < seg; i++) {
    const a0 = (i / seg - 0.5) * span, a1 = ((i + 1) / seg - 0.5) * span, y0 = H + 4.4 + 0.012 * a0 * a0, y1 = H + 4.4 + 0.012 * a1 * a1;
    const b = new THREE.BoxGeometry(Math.hypot(a1 - a0, y1 - y0), 0.45, 0.35); b.rotateZ(Math.atan2(y1 - y0, a1 - a0)); b.translate((a0 + a1) / 2, (y0 + y1) / 2, c); k.add('render', b, WHITE);
  }
  emit(scene, 'Gyan Bhawan canopy', k, yaw, cx, g0, cz);
  // ज्ञान भवन lettering (as photographed) over the north glazing
  const t = letters('ज्ञान भवन');
  const pl = new THREE.PlaneGeometry(9, 2.2); pl.rotateY(yawFor(ux, uz) + Math.PI / 2);
  pl.translate(172.1, g0 + H - 3, 333.0);
  const sign = new THREE.Mesh(pl, new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.4, metalness: 0.6, color: 0xd9b66a })); sign.name = 'Gyan Bhawan lettering'; scene.add(sign);
  // Preserve recesses and corners of both wings along the access lanes.
  W.addOBB(114, 324, 67, 47, 0, g0, H + 1.1).footprint = GYAN;
}
function letters(text) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 170px "Kohinoor Devanagari", "Noto Sans Devanagari", serif';
  g.fillText(text, 512, 135);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// ---------------------------------------------------------------- Bapu Sabhagar (approximate form)
function bapuSabhagar(scene, W, terrain) {
  const L = LANDMARK_MODELS[3], g0 = terrain.at(L.x, L.z) - 0.1, k = kit(), R = 51.5, H = 22;
  k.cyl('stone', R + 1.6, R + 1.6, -0.4, 1.1, 0, 0, RED2, 96);                // podium
  k.cyl('render', R - 0.6, R - 0.6, 1.1, 5.0, 0, 0, BUFF2, 96);               // entrance storey
  k.cyl('glass', R - 1.4, R - 1.4, 5, 10.8, 0, 0, 0x588296, 96);
  for (let q=0; q<96; q++) {
    const a = q / 48 * Math.PI;
    k.box('stone',1.6,5.8,q%6 ? .18 : 2.1,Math.cos(a)*(R-1),5,Math.sin(a)*(R-1),q%6 ? WHITE : 0xd99a58,-a);
  }
  k.cyl('stone',R+.6,R+.6,10.8,11.9,0,0,WHITE,96);
  // Elliptical shell and parallel cream ribs share the same cross-section.
  const radius=R+.2, rise=H-11.9, prof=[];
  for (let i=0;i<=24;i++) {
    const a=i*Math.PI/48;
    prof.push(new THREE.Vector2(radius*Math.cos(a),11.9+rise*Math.sin(a)));
  }
  k.add('render',new THREE.LatheGeometry(prof,96),0x9baec4);
  for (let j=-3;j<=3;j++) {
    const z=j*13, path=[], f=Math.sqrt(1-(z/radius)**2);
    for (let i=0;i<=40;i++) {
      const t=i*Math.PI/40;
      path.push(new THREE.Vector3(f*radius*Math.cos(t),12.2+f*rise*Math.sin(t),z));
    }
    k.add('stone',new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path),48,1,8,false),0xffdfa6);
  }
  // entrance canopy facing the maidan (south)
  k.box('render', 4.0, 0.6, 26, -R - 4, 6.4, 0, WHITE);
  for (const c of [-11, -4, 4, 11]) k.cyl('render', 0.35, 0.35, 1.1, 6.4, -R - 5.5, c, WHITE, 12);
  // Two mapped service lanes flank the drum. Fit its north-south span
  // between them, preserving the east-west span and the height of the hall.
  const cx = 41.5, scale = .81;
  for (const mesh of emit(scene, 'Bapu Sabhagar', k, 0, cx, g0, L.z)) {
    mesh.scale.x = scale;
    mesh.position.x = cx * (1 - scale);
  }
  const podium = R + 1.6;
  const wall = W.addOBB(cx, L.z, podium * scale, podium, 0, g0, H);
  wall.footprint = Array.from({length:96}, (_,i) => {
    const angle = i * Math.PI / 48;
    return [cx + scale * podium * Math.cos(angle), L.z + podium * Math.sin(angle)];
  });
}

// ---------------------------------------------------------------- Shri Krishna Memorial Hall
function skMemorial(scene, W, terrain) {
  const L = LANDMARK_MODELS[4], g0 = terrain.at(L.x, L.z) - 0.1, k = kit();
  // the hall: a low drum under a broad shallow dome that dominates the view (Commons photograph)
  k.cyl('render', 24, 24, 0, 5.4, 0, 0, 0xe9e8e3, 64);
  const prof = []; for (let i = 0; i <= 16; i++) { const t = i / 16; prof.push(new THREE.Vector2(Math.max(0.01, 24.8 * Math.cos(t * Math.PI / 2)), 5.4 + 9.6 * Math.sin(t * Math.PI / 2))); }
  k.add('render', new THREE.LatheGeometry(prof, 72), 0xf2f1ec);
  // a ring of vaulted entrance hoods round its foot: short concrete barrel vaults running out from the drum, each
  // lip flared up and out, the outer end carried on two slender posts
  const N = 20, HR = 2.5, IN = 23.2, OUT = 30.0, SPR = 3.4, T = 0.16;
  for (let q = 0; q < N; q++) {
    const am = (q + 0.5) / N * Math.PI * 2, ca = Math.cos(am), sa = Math.sin(am);
    const pos = [], steps = 16, rs = 8;
    const at = (i, j, off) => {
      const th = Math.PI * i / steps, f = j / rs, flare = 1 + 0.22 * f * f, lift = 1.1 * f * f;
      const rr = (HR - off) * flare, r = IN + (OUT - IN) * f + (f === 1 ? 0.4 * Math.sin(th) : 0);
      const lat = Math.cos(th) * rr, y = SPR + Math.sin(th) * rr * 0.9 + lift;
      return [ca * r - sa * lat, y, sa * r + ca * lat];
    };
    // outer and inner skins of the shell, plus the lip that closes them at the open end
    const quad = (A, B, Cc, D) => pos.push(...A, ...B, ...Cc, ...A, ...Cc, ...D);
    for (let i = 0; i < steps; i++) for (let j = 0; j < rs; j++) {
      quad(at(i, j, 0), at(i + 1, j, 0), at(i + 1, j + 1, 0), at(i, j + 1, 0));
      quad(at(i, j, T), at(i, j + 1, T), at(i + 1, j + 1, T), at(i + 1, j, T));
    }
    for (let i = 0; i < steps; i++) quad(at(i, rs, 0), at(i, rs, T), at(i + 1, rs, T), at(i + 1, rs, 0));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    // every face turned to look away from the vault's own axis (outer skin, lip) or toward it (inner skin)
    const p = g.attributes.position, v = [0, 1, 2].map(() => new THREE.Vector3()), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    for (let t = 0; t < p.count; t += 3) {
      v.forEach((w, m) => w.fromBufferAttribute(p, t + m));
      const n = e1.subVectors(v[1], v[0]).cross(e2.subVectors(v[2], v[0]));
      const cx = (v[0].x + v[1].x + v[2].x) / 3, cy = (v[0].y + v[1].y + v[2].y) / 3, cz = (v[0].z + v[1].z + v[2].z) / 3;
      const along = cx * ca + cz * sa, ax = ca * along, az = sa * along;           // nearest point on the vault axis (plan)
      const rx = cx - ax, ry = cy - SPR, rz = cz - az, rl = Math.hypot(rx, ry, rz);
      const isInner = t < steps * rs * 12 && Math.floor(t / 6) % 2 === 1;
      const lip = t >= steps * rs * 12;
      const want = lip ? (n.x * ca + n.z * sa) : (rx * n.x + ry * n.y + rz * n.z) / (rl || 1) * (isInner ? -1 : 1);
      if (want < 0) { p.setXYZ(t + 1, v[2].x, v[2].y, v[2].z); p.setXYZ(t + 2, v[1].x, v[1].y, v[1].z); }
    }
    g.computeVertexNormals();
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.count * 2), 2));
    k.add('render', g, 0xf4f3ef);
    for (const sd of [-1, 1]) {
      const lat = sd * (HR * 1.19 - 0.15), r = OUT - 0.4;
      k.cyl('render', 0.22, 0.2, 0, SPR + 1.0, ca * r - sa * lat, sa * r + ca * lat, WHITE, 10);
    }
  }
  emit(scene, 'Shri Krishna Memorial Hall', k, 0, L.x, g0, L.z);
  for (const yw of [0, Math.PI / 4]) W.addOBB(L.x, L.z, 23, 23, yw);
  // the posts of the hoods
  for (let q = 0; q < N; q++) {
    const am = (q + 0.5) / N * Math.PI * 2, ca = Math.cos(am), sa = Math.sin(am);
    for (const sd of [-1, 1]) { const lat = sd * (HR * 1.19 - 0.15), r = OUT - 0.4; W.addOBB(L.x + ca * r - sa * lat, L.z + sa * r + ca * lat, 0.25, 0.25, 0); }
  }
}

// ---------------------------------------------------------------- Kargil Chowk
function kargilChowk(scene, W, terrain, flood) {
  const L = LANDMARK_MODELS[5], g0 = terrain.at(L.x, L.z) - 0.05, k = kit(), R = 18.8;
  // kerb of alternating black and white blocks, the red panel wall with striped bollards, the inner railing
  const n = 64;
  for (let q = 0; q < n; q++) {
    const a = (q + 0.5) / n * Math.PI * 2, x = Math.cos(a) * R, z = Math.sin(a) * R, len = 2 * Math.PI * R / n;
    k.box('render', 0.45, 0.32, len * 0.98, x, 0, z, q % 2 ? 0x1c1c1c : 0xf0f0ea, -a);
  }
  const RP = R - 1.2, posts = 24;
  for (let q = 0; q < posts; q++) {
    const a = q / posts * Math.PI * 2, x = Math.cos(a) * RP, z = Math.sin(a) * RP;
    for (let s = 0; s < 4; s++) k.box('render', 0.42, 0.25, 0.42, x, 0.3 + s * 0.25, z, s % 2 ? 0xf0f0ea : 0x1c1c1c, -a);
    const b = (q + 0.5) / posts * Math.PI * 2, len = 2 * Math.PI * RP / posts;
    k.box('render', 0.18, 0.75, len - 0.5, Math.cos(b) * RP, 0.3, Math.sin(b) * RP, 0xc22a2a, -b);
  }
  // chhatri: two white steps, four slender columns, cusped arches, chhajja, drum, dome and finial
  k.cyl('render', 5.2, 5.4, 0, 0.6, 0, 0, 0xeceae4, 32); k.cyl('render', 4.3, 4.4, 0.6, 1.3, 0, 0, 0xf2f0ea, 32);
  const S = 2.35, CH = 7.4, base = 1.3;
  for (const [x, z] of [[S, S], [S, -S], [-S, S], [-S, -S]]) {
    k.box('render', 0.8, 0.5, 0.8, x, base, z, WHITE);
    k.cyl('render', 0.26, 0.3, base + 0.5, base + CH - 0.6, x, z, 0xf4f2ec, 16);
    k.cyl('render', 0.42, 0.3, base + CH - 0.6, base + CH, x, z, 0xf4f2ec, 16);
  }
  for (let side = 0; side < 4; side++) {
    const yaw = side * Math.PI / 2, s = shapeOf([[S, 0], [S, 1.9], [-S, 1.9], [-S, 0], ...cusped(2 * S - 0.6, 0).reverse()]);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.36, bevelEnabled: false, curveSegments: 3 });
    g.translate(0, base + CH - 1.9, S - 0.18); g.rotateY(yaw); k.add('render', g, 0xf4f2ec);
  }
  const top = base + CH;
  k.box('render', 2 * S + 1.0, 0.35, 2 * S + 1.0, 0, top, 0, 0xeeece6);
  const ch = new THREE.CylinderGeometry(3.0, 3.9, 0.35, 4, 1); ch.rotateY(Math.PI / 4); ch.translate(0, top + 0.52, 0); k.add('render', ch, 0xe8e6df);
  k.cyl('render', 2.25, 2.25, top + 0.7, top + 1.5, 0, 0, 0xf2f0ea, 32);
  const prof = []; for (let i = 0; i <= 12; i++) { const t = i / 12; prof.push(new THREE.Vector2(Math.max(0.01, 2.35 * Math.cos(t * Math.PI / 2) * (1 + 0.08 * Math.sin(t * Math.PI))), top + 1.5 + 2.3 * Math.sin(t * Math.PI / 2))); }
  k.add('render', new THREE.LatheGeometry(prof, 32), 0xf2f0ea);
  k.cyl('render', 0.2, 0.35, top + 3.75, top + 4.3, 0, 0, 0xe0ddd5, 12); k.cyl('metal', 0.04, 0.14, top + 4.3, top + 5.1, 0, 0, 0xb59a5a, 8);
  emit(scene, 'Kargil Chowk', k, 0, L.x, g0, L.z);
  // the railing round the lawn
  const rail = [];
  const RR = RP - 1.0, segs = 40;
  for (let q = 0; q < segs; q++) {
    const a0 = q / segs * Math.PI * 2, a1 = (q + 1) / segs * Math.PI * 2;
    const g = new THREE.BufferGeometry(), y0 = g0 + 0.3, y1 = g0 + 1.35;
    const [ax, az, bx, bz] = [L.x + Math.cos(a0) * RR, L.z + Math.sin(a0) * RR, L.x + Math.cos(a1) * RR, L.z + Math.sin(a1) * RR];
    g.setAttribute('position', new THREE.Float32BufferAttribute([ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az], 3));
    const L2 = Math.hypot(bx - ax, bz - az);
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, L2, 0, L2, 1, 0, 0, L2, 1, 0, 1], 2));
    g.computeVertexNormals(); rail.push(g);
  }
  const rm = new THREE.Mesh(merge(rail), new THREE.MeshStandardMaterial({ map: grillTexture(), alphaTest: 0.45, side: THREE.DoubleSide, color: 0x2b2b2b, roughness: 0.5, metalness: 0.5 }));
  rm.name = 'Kargil Chowk railing'; scene.add(rm);
  W.addOBB(L.x, L.z, R - 0.6, R - 0.6, 0); W.addOBB(L.x, L.z, R - 0.6, R - 0.6, Math.PI / 4);
  for (const a of [0.6, 2.2, 3.8, 5.4]) flood.push([L.x + Math.cos(a) * 6, g0 + 0.5, L.z + Math.sin(a) * 6, 2.4]);
}
// a cusped (multifoil) arch opening, width w, from y = 0 up
function cusped(w, y0) {
  const r = w / 2, pts = [[r, y0], [r, y0 + 0.25]], lobes = 5;
  for (let i = 1; i < 40; i++) {
    const t = i / 40, a = t * Math.PI, rr = r * (1 - 0.07 * Math.abs(Math.sin(a * lobes)));
    pts.push([Math.cos(a) * rr, y0 + 0.25 + Math.sin(a) * rr * 0.62]);
  }
  pts.push([-r, y0 + 0.25], [-r, y0]);
  return pts;
}

// all six; `lights` collects the floodlights (W.lampPos format), `night` the n => {} setters
// Each frontage is built in a local frame with +Z facing the street.
// Merge the six buildings by material after placement.
function maidanFrontages(scene,W,terrain) {
  const combined=kit(), labels=[], entrances=[], planting=[], paving=[];
  const lobby=facadeTexture('lobbyGlass',1024,256,(g,w,h)=>{
    const light=g.createLinearGradient(0,0,0,h);
    for(const [t,c] of [[0,'#1c2426'],[.18,'#817563'],[.32,'#393738'],[.7,'#46352c'],[1,'#a58261']]) light.addColorStop(t,c);
    g.fillStyle=light;g.fillRect(0,0,w,h);
    for(let i=0;i<16;i++) {
      const x=64*i;
      g.fillStyle='#ffdb91'; g.fillRect(x+10,28,41,4);
      g.fillStyle='#211e1a';g.fillRect(x+1,70,5,133);
      g.fillStyle=i%3?'#8d6842':'#c1975c';g.fillRect(x+7,76,51,119);
      for(let j=0;j<4;j++) {
        g.fillStyle='#463331';g.fillRect(x+7,92+j*30,51,10);
        g.fillStyle='#f9d79a';g.fillRect(x+7,102+j*30,51,2);
      }
    }
    g.fillStyle='rgba(35,58,70,.53)';g.fillRect(0,0,w,h);
    for(let x=0;x<w;x+=128) {
      g.fillStyle='rgba(175,209,221,.15)';
      g.beginPath();g.moveTo(x,0);g.lineTo(x+74,0);g.lineTo(x+18,180);g.lineTo(x-47,180);g.fill();
      g.fillStyle='#25282a'; g.fillRect(x,0,5,h); g.fillRect(x,54,128,5);
      g.fillStyle='#d4c3a1';g.fillRect(x+5,0,2,h);
    }
    g.fillStyle='#302c27'; g.fillRect(0,240,w,16);
  });
  const solid=(...args)=>{const o=W.addOBB(...args); o.maidan=true; return o;};
  const atlas=facadeTexture('maidanLabels',1024,768,(g,w)=>{
    MAIDAN_FRONTS.forEach(({n,id},i)=>{
      g.fillStyle=['#634531','#302627','#972428','#322c31','#82401f','#204459'][i];
      g.fillRect(0,i*128,w,128);
      g.textAlign='center'; g.textBaseline='middle'; g.fillStyle='#fff1cd';
      g.font='bold 78px "Kohinoor Devanagari", Arial, sans-serif';
      const title=id==='udyog'?'उद्योग भवन   UDYOG BHAWAN':id==='khadi'?'खादी मॉल   KHADI MALL':n.toUpperCase();
      g.fillText(title,w/2,i*128+65,960);
    });
  });
  MAIDAN_FRONTS.forEach((L,i)=>{
    const {id,h,ring}=L, k=kit();
    let {x,z,yaw,w,d}=L;
    const base=terrain.at(x,z)-.12;
    if (ring) {
      const [[a,b],[c,e]]=ring.slice(1,3);
      x=(a+c)/2; z=(b+e)/2; yaw=yawFor(c-a,e-b); w=Math.hypot(c-a,e-b); d=0;
      walls(ring,base,base+h,4,3,combined.parts.render,0xd6c4a8);
      roof(ring,base+h,combined.parts.render,0x99938a);
      solid(L.x,L.z,46,23,0,base,h).footprint=ring;
    } else {
      solid(x,z,w/2,d/2,yaw,base,h);
    }
    const f=d/2, cream=0xf1e1c7, red=0x733932, glass=0x75909a;
    const panel=(a,b,width,height,depth,colour,kind='render',out=0)=>
      k.box(kind,width,height,depth,a,b,f+out+depth/2,colour);
    const pane=(a,b,width,height,col=glass)=>panel(a,b,width,height,.075,col,'glass');
    const fin=(a,b,width,height,col=cream)=>panel(a,b,width,height,.34,col);
    const cinema=id==='mona'||id==='regent';
    let titleY=4.1,titleW=Math.min(14,w*.81),titleZ=.58;
    if (!ring) {
      k.box('render',w,h,d,0,0,0,id==='regent'?0x77362c:cream);
      k.box('render',w+.36,.34,d+.36,0,h,0,0xd9d4c7);
      k.box('render',w*.36,1.7,d*.32,-w*.12,h+.34,-1,0xc9beab);
      for (const side of [-1,1]) for (let j=0;j<Math.floor(d/4);j++) {
        const a=side*(w/2+.035),b=-d/2+2.1+j*4;
        for (let t=4;t<h-2.3;t+=3.5) k.box('glass',.1,1.75,2.1,a,t,b,0x516875);
      }
    }
    const bays=Math.round(w/3.45);
    for (let j=0;j<bays;j++) {
      const a=w*((j+.5)/bays-.5);
      const bh=id==='khadi'?2.65:3.56;
      const door=new THREE.PlaneGeometry(w/bays-.23,bh);
      const uv=door.attributes.uv;
      for(let t=0;t<uv.count;t++) uv.setX(t,(j+uv.getX(t))/4);
      entrances.push(door.translate(a,bh/2+.22,f+.082).rotateY(yaw).translate(x,base,z).toNonIndexed());
      if(Math.abs(a)<4) for(const side of [-1,1]) panel(a+.15*side,1,.038,.8,.08,0xe7c691,'metal',.09);
    }
    // The paved apron ends before the nearest live street or service lane.
    const ca=Math.cos(yaw),sa=Math.sin(yaw);
    const at=(a,t)=>[x+ca*a+sa*(f+t),z-sa*a+ca*(f+t)];
    let depth=0;
    for(let t=.5;t<=(id==='maurya'?10:7);t+=.5) {
      if ([-.46,-.23,0,.23,.46].some(q=>W.streetCls(...at(q*w,t),.32)>=0)) break;
      depth=t;
    }
    if(depth>0) {
      const [cx,cz]=at(0,depth/2);
      paving.push({cx,cz,ca,sa,width:.46*w,length:depth/2,y:base+.22});
      const strips=Math.ceil(depth/1.1);
      for(let j=0;j<strips;j++) {
        const z0=f+(j+.5)*depth/strips;
        k.box('render',w*.92,.2,depth/strips,0,.02,z0,j%2?0xb9ac98:0xb2a691);
      }
      for(const side of [-1,1]) if(depth>=3.5) {
        const start=id==='maurya'?9:4, length=w*.44-start;
        if(length<1) continue;
        const c=side*(start+length/2), t=depth-1;
        k.box('render',length,.54,.95,c,.22,f+t,0x986757);
        k.box('render',length+.1,.11,1.05,c,.76,f+t,0xe8d4ae);
        solid(...at(c,t),length/2,.5,yaw,base,.87);
        for(let j=.4;j<length;j+=.68) {
          const [px,pz]=at(side*(start+j),t);
          planting.push(new THREE.Matrix4().makeRotationY(j).scale(new THREE.Vector3(.88,.8+.17*Math.sin(7*j),.88)).setPosition(px,base+.78,pz));
        }
      }
    }
    if (id==='maurya') {
      // Deep, individually framed windows above the double-height lobby.
      for (let row=0;row<4;row++) for(let j=0;j<15;j++) {
        const a=(j-7)*3.34,b=8.7+row*3.5;
        pane(a,b,2.86,2.54,(row+j)%4?0x4c545a:0x706760);
        panel(a,b,.07,2.54,.05,0x393a38,'metal',.08);
        fin(a,b-.39,3.34,.4);
        fin(a-1.53,b,.29,3.1);
      }
      for(let j=-4;j<=4;j++) {
        pane(j*5.5,3.88,5.29,4.26);
        k.box('render',.85,8.3,.9,j*5.5,0,f+1.7,cream);
      }
      panel(0,8.1,w,.5,2.45,cream);
      panel(0,4.8,16,.48,6.1,0xb59a77);
      for(const side of [-1,1]) k.box('render',.8,4.8,.8,side*7,0,f+5.4,cream);
      titleY=5.14;titleZ=6.13;
      solid(x+Math.sin(yaw)*(f+1.1),z+Math.cos(yaw)*(f+1.1),w/2,1.1,yaw,base,8.3);
      for(const side of [-1,1]) solid(x+Math.sin(yaw)*(f+5.4)+side*7*Math.cos(yaw),
        z+Math.cos(yaw)*(f+5.4)-side*7*Math.sin(yaw),.4,.4,yaw,base,4.8);
    } else if(id==='panache') {
      pane(0,5.1,6.6,17.5);
      for(const side of [-1,1]) {
        fin(side*3.65,4.9,.75,18.1);
        for(let row=0;row<5;row++) {
          const b=5.15+row*3.5;
          pane(side*7.18,b,6.31,2.73);
          fin(side*7.18,b+2.73,6.55,.71,red);
        }
      }
      pane(0,22.95,w,8.07,0x86a7ba);
      for(let j=-3;j<=3;j++) panel(j*.98,5.1,.055,17.5,.08,0x5b5957,'metal',.09);
      for(const side of [-1,1]) for(let j=0;j<5;j++) for(let q=0;q<3;q++)
        panel(side*(5.6+q*1.55),5.15+j*3.5,.05,2.73,.073,0x595455,'metal',.08);
      for(let j=-6;j<=6;j++) panel(j*1.73,22.95,.082,8.1,.11,0x363436,'metal',.08);
      for(let j=0;j<=9;j++) panel(0,5.2+j*2.84,j<7?6.6:w,.09,.09,0x454245,'metal',.11);
      for(let j=-2;j<=2;j++) fin(j*4.79,0,.62,4.8,0xae8964);
      panel(0,3.86,w,1.3,.78,red);titleY=4.55;titleZ=.82;
    } else if(id==='udyog') {
      for(let row=0;row<6;row++) {
        const b=3.95+row*3.02;
        panel(0,b-.24,w,.29,.67,0xebe1cb);
        for(let j=0;j<22;j++) pane((j-10.5)*3.05,b,2.78,2.02,(j+row)%3?0x485759:0x938677);
      }
      for(let j=-11;j<=11;j++) fin(j*3.05,3.6,.24,18.4,0xf3e6d2);
      titleY=22.42;titleW=19;
    } else if(cinema) {
      const count=id==='regent'?2:4;
      for(let j=0;j<count;j++) {
        const a=w*((j+.5)/count-.5);
        panel(a,6.5,w/count-.62,h-7,.25,0x393436);
        panel(a,6.85,w/count-1.3,h-7.7,.12,j%2?0x964438:0x315065,'render',.27);
        for(let t=-2;t<=2;t++) panel(a+t*1.15,7,.13,h-8.1,.15,0xdfbe8c,'metal',.4);
      }
      panel(0,3.84,w,.72,1.66,0x492923);
      panel(0,4.56,w,.16,1.72,0xffcf77);
      titleY=5.38;titleW=15;
    } else {
      pane(0,3.25,w-.35,6.56);
      for(let j=-9;j<=9;j++) if(Math.abs(j)>3) fin(j*1.1,3.1,.39,7.1,0xa45a34);
      for(const b of [3.05,6.55,9.86]) panel(0,b,w,.3,.45,cream);
      titleY=3.5;
    }
    panel(0,titleY-titleW/16,titleW,titleW/8,.12,0x322c25,'render',titleZ-.12);
    const sign=new THREE.PlaneGeometry(titleW,titleW/8).translate(0,titleY,f+titleZ+.014);
    const uv=sign.attributes.uv;
    for(let j=0;j<uv.count;j++) uv.setY(j,(5-i+.02+.96*uv.getY(j))/6);
    labels.push(sign.rotateY(yaw).translate(x,base,z).toNonIndexed());
    for (const [kind,parts] of Object.entries(k.parts)) for(const geo of parts)
      combined.parts[kind].push(geo.rotateY(yaw).translate(x,base,z));
  });
  W.maidanApron=(x,z)=>{
    if(x< -590 || x> -170 || z<180 || z>980) return null;
    for(const p of paving) {
      const a=x-p.cx,b=z-p.cz;
      if(Math.abs(a*p.ca-b*p.sa)<p.width && Math.abs(a*p.sa+b*p.ca)<p.length) return p.y;
    }
    return null;
  };
  if(planting.length) {
    const shrubs=new THREE.InstancedMesh(hedgeGeometry(),cardFoliageMaterial('hedge',{wind:.55,alphaTest:.45}),planting.length);
    planting.forEach((m,i)=>{shrubs.setMatrixAt(i,m);shrubs.setColorAt(i,new THREE.Color(.7,.85,.61));});
    shrubs.customDepthMaterial=cardDepthMaterial(.45);
    shrubs.castShadow=shrubs.receiveShadow=true;
    scene.add(shrubs);
  }
  scene.add(new THREE.Mesh(merge(entrances),new THREE.MeshStandardMaterial({map:lobby,roughness:.23})));
  emit(scene,'Maidan frontages',combined,0,0,0,0);
  scene.add(new THREE.Mesh(merge(labels),new THREE.MeshStandardMaterial({map:atlas,roughness:.75})));
}

export function maidanLandmarks(scene, W, terrain) {
  const flood = [], night = [];
  const build = [
    ['sabhyata', () => sabhyataDwar(scene, W, terrain, flood)],
    ['biscomaun-office', () => biscomaunOffice(scene, W, terrain, night)],
    ['biscomaun', () => biscomaun(scene, W, terrain, night)],
    ['gyan', () => gyanBhawan(scene, W, terrain, night)],
    ['frontages', () => maidanFrontages(scene,W,terrain)],
    ['wings', () => conventionWings(scene, W, terrain)],
    ['bapu', () => bapuSabhagar(scene, W, terrain)],
    ['skm', () => skMemorial(scene, W, terrain)],
    ['kargil', () => kargilChowk(scene, W, terrain, flood)],
  ];
  const built = [];
  for (const [id, f] of build) {
    try { f(); built.push(id); } catch (e) { console.warn('landmark ' + id + ' failed', e); }
  }
  if (built.includes('frontages')) built.push(...MAIDAN_FRONTS.map(L=>L.id));
  if (W.statueBuilt) built.push('gandhi');   // cityside.js builds the Gandhi statue
  for (const l of flood) W.lampPos?.push(l);
  for (const f of night) W.nightSet?.push(f);
  W.landmarkAt = (x, z) => LANDMARK_MODELS.find((L) => built.includes(L.id) && Math.hypot(x - L.x, z - L.z) < Math.max(L.clear, 12)) || null;
  return built;
}
