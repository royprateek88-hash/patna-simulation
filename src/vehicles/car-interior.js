import * as THREE from 'three';
import { mergeGeometries } from '../../lib/addons/BufferGeometryUtils.js';

// Shared dashboard and seat kit. The original Fortuner GLB is a shell: floor, roof,
// pillars and glass, nothing inside. This builds a dashboard (instrument cluster, centre screen, vents),
// a steering wheel the driver's hands hold, dual-tone leather seats for all three rows, door trims, the
// console with the automatic shifter, visors and mirror. The seven atlas cars fit this kit
// to the shell and driver, with a single merged low-detail cabin in the traffic batch.
//
// Vehicle space = GLB space: x left (driver sits at -x, right-hand drive), y up from the road, z forward.
// Measured from the shell: floor y 0.50, roof lining y 1.73-1.79, windscreen foot (z 1.10, y 1.22),
// front door cards x ±0.733, rear door skins x ±0.84, B-pillar z -0.17.
export const FORTUNER = 'Fortuner';
export const FORTUNER_CABIN = {
  // seat-fitting box used by occupants() (same keys as SCORPIO_S11_CABIN)
  front: -.08, rear: -.98, roof: 1.76, fore: .78, aft: -1.95, side: .66, hip: .89, seatX: .40,
  third: -1.72, floor: .50,
  // driver hip (avatar Hips bone) and the steering wheel centre, vehicle space
  driverHip: [-.40, .89, -.08], passengerHip: [.40, .89, -.08],
  wheel: { center: [-.40, 1.16, .31], radius: .185, tilt: .42 },
  // first-person eye relative to the car origin: ahead (+z), side (+x), height above the road
  eye: { ahead: -.21, side: -.40, height: 1.53 },
  // front door openings (between A- and B-pillar), for get-in / get-out paths
  doorOpening: { zFront: .74, zBack: -.15, sill: .50, top: 1.70, x: .80 },
};

// ---------- materials (shared by every interior instance) ----------
let M;
function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// fine grain + stitched channels: leather catches light unevenly instead of reading as plastic
function leatherTex(base, line, channels) {
  const t = canvas(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '255,255,255'},${Math.random() * .045})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    if (channels) {
      for (let y = 0; y < h; y += 64) {
        g.fillStyle = line; g.fillRect(0, y, w, 5);
        g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(0, y + 5, w, 2);
        g.strokeStyle = 'rgba(30,24,18,.45)'; g.setLineDash([5, 5]); g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(0, y + 11); g.lineTo(w, y + 11); g.moveTo(0, y - 7); g.lineTo(w, y - 7); g.stroke();
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4);
  return t;
}
function clusterTex() {
  return canvas(512, 192, (g, w, h) => {
    g.fillStyle = '#050607'; g.fillRect(0, 0, w, h);
    const dial = (cx, label, max, step) => {
      const r = 80;
      g.strokeStyle = '#2a2f33'; g.lineWidth = 3; g.beginPath(); g.arc(cx, 96, r + 6, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = '#c9d4dc'; g.fillStyle = '#c9d4dc'; g.font = '600 13px Helvetica, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let i = 0, n = max / step; i <= n; i++) {
        const a = Math.PI * .75 + i / n * Math.PI * 1.5, ca = Math.cos(a), sa = Math.sin(a);
        g.lineWidth = 2.5; g.beginPath(); g.moveTo(cx + ca * r, 96 + sa * r); g.lineTo(cx + ca * (r - 11), 96 + sa * (r - 11)); g.stroke();
        g.fillText(String(i * step / (max > 100 ? 1 : 1)), cx + ca * (r - 24), 96 + sa * (r - 24));
      }
      g.strokeStyle = '#d43a22'; g.lineWidth = 3; g.beginPath(); g.arc(cx, 96, r - 2, Math.PI * .75 + Math.PI * 1.5 * (label === 'x1000r/min' ? .7 : .93), Math.PI * 2.25); g.stroke();
      g.fillStyle = '#8b98a2'; g.font = '500 10px Helvetica, Arial'; g.fillText(label, cx, 140);
    };
    dial(100, 'x1000r/min', 6, 1);
    dial(412, 'km/h', 200, 20);
    // multi-information display in the middle
    g.fillStyle = '#0d1418'; g.fillRect(196, 34, 120, 124);
    g.strokeStyle = '#26323a'; g.lineWidth = 2; g.strokeRect(196, 34, 120, 124);
    g.font = '500 14px Helvetica, Arial'; g.textAlign = 'center';
    g.fillStyle = '#9fb2bf'; g.fillText('km/h', 256, 143);
  });
}
function screenTex() {
  return canvas(384, 224, (g, w, h) => {
    g.fillStyle = '#0b0f12'; g.fillRect(0, 0, w, h);
    // map pane: river, roads, route
    g.fillStyle = '#1d2a22'; g.fillRect(70, 8, 306, 208);
    g.fillStyle = '#183447'; g.beginPath(); g.moveTo(70, 8); g.bezierCurveTo(170, 50, 260, 20, 376, 70); g.lineTo(376, 8); g.closePath(); g.fill();
    g.strokeStyle = '#4a5560'; g.lineWidth = 5;
    for (const [a, b, c, d] of [[70, 150, 376, 120], [150, 216, 210, 8], [290, 216, 330, 60], [70, 90, 376, 100]]) { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); }
    g.strokeStyle = '#3b8de0'; g.lineWidth = 7; g.beginPath(); g.moveTo(222, 216); g.lineTo(206, 140); g.lineTo(376, 118); g.stroke();
    g.fillStyle = '#e8eef2'; g.beginPath(); g.moveTo(222, 196); g.lineTo(214, 214); g.lineTo(230, 214); g.closePath(); g.fill();
    // side bar with app tiles
    g.fillStyle = '#12181c'; g.fillRect(0, 0, 66, h);
    const tiles = ['#3b8de0', '#e0a43b', '#43b36a', '#d0d6da'];
    tiles.forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(33, 70 + i * 40, 11, 0, Math.PI * 2); g.fill(); });
    g.fillStyle = '#e8eef2'; g.font = '600 15px Helvetica, Arial'; g.textAlign = 'center'; g.fillText('NAV', 33, 28);
    g.fillStyle = 'rgba(10,14,18,.86)'; g.fillRect(84, 16, 170, 34);
    g.fillStyle = '#e8eef2'; g.font = '600 13px Helvetica, Arial'; g.textAlign = 'left'; g.fillText('Patna  ·  City map', 94, 38);
  });
}
function ventTex() {
  return canvas(64, 64, (g, w, h) => {
    g.fillStyle = '#0a0a0b'; g.fillRect(0, 0, w, h);
    for (let y = 4; y < h; y += 8) { g.fillStyle = '#2b2d30'; g.fillRect(2, y, w - 4, 3); }
    g.fillStyle = '#6f7378'; g.fillRect(w / 2 - 3, 0, 6, h);
  });
}
function materials() {
  if (M) return M;
  const std = (o) => new THREE.MeshStandardMaterial({ envMapIntensity: .45, ...o });
  M = {
    accent: std({ color:0x53b1bb, emissive:0x134459, roughness:.32 }),
    wood: std({ map:canvas(512,64,(g,w,h)=>{
      g.fillStyle='#523526';g.fillRect(0,0,w,h);
      for(let i=0;i<h;i++){
        g.strokeStyle=i%3?'#a3714933':'#14080655';g.beginPath();
        for(let x=0;x<=w;x+=4)g.lineTo(x,i+2*Math.sin(.039*x+i*.1)+Math.sin(.14*x+i));
        g.stroke();
      }
    }),roughness:.38}),
    // dual tone: camel beige leather centres, black leather bolsters and shells
    beige: std({ map: leatherTex('#b39a78', '#7e6a51', true), color: 0xffffff, roughness: .58 }),
    beigePlain: std({ map: leatherTex('#a99070', null, false), color: 0xffffff, roughness: .6 }),
    black: std({ map: leatherTex('#1b1a1a', null, false), color: 0xffffff, roughness: .52 }),
    dash: std({ color: 0x141416, roughness: .78 }),          // soft-touch upper dash, low glare on the screen
    trim: std({ color: 0x1e1e20, roughness: .66 }),           // hard plastics
    gloss: std({ color: 0x070708, roughness: .2, metalness: 0, envMapIntensity: .35 }), // piano black
    silver: std({ color: 0x9a9da1, roughness: .32, metalness: .85, envMapIntensity: .8 }),
    carpet: std({ color: 0x1a1918, roughness: 1, envMapIntensity: .2 }),
    lining: std({ color: 0x8e877b, roughness: .95, envMapIntensity: .3 }), // greige headliner
    mirror: std({ color: 0xc8ccd0, roughness: .04, metalness: 1, envMapIntensity: 1.2 }),
    speaker: std({ map: canvas(128,128,(g,w,h)=>{
      g.fillStyle='#28282a'; g.fillRect(0,0,w,h);
      g.fillStyle='#07080a';
      for(let y=0;y<h;y+=4)for(let x=0;x<w;x+=4){
        g.beginPath(); g.arc(x+(y%8?2:0),y,1.45,0,Math.PI*2); g.fill();
      }
    }),roughness:.72 }),
    vents: std({ map: ventTex(), roughness: .7 }),
    cluster: std({ map: clusterTex(), emissiveMap: null, emissive: 0xffffff, emissiveIntensity: .5, roughness: .25 }),
    screen: std({ map: screenTex(), emissive: 0xffffff, emissiveIntensity: .5, roughness: .18, envMapIntensity: .6 }),
    needle: new THREE.MeshBasicMaterial({ color: 0xff5a2a, toneMapped: true }),
  };
  M.cluster.emissiveMap = M.cluster.map; M.screen.emissiveMap = M.screen.map;
  return M;
}

// ---------- geometry helpers ----------
// box with rounded edges: a rounded rectangle extruded with a bevel (soft upholstery / moulded trim)
function rbox(w, h, d, r = .02) {
  r = Math.min(r, w / 2 - .001, h / 2 - .001, d / 2 - .001);
  const s = new THREE.Shape(), x = -w / 2 + r, y = -h / 2 + r, W = w - 2 * r, H = h - 2 * r;
  s.moveTo(x, y); s.lineTo(x + W, y); s.lineTo(x + W, y + H); s.lineTo(x, y + H); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(.001, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 4, curveSegments: 4 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  return g;
}
const place = (g, x, y, z, rx = 0, ry = 0, rz = 0) => {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1));
  return g.applyMatrix4(m);
};
const clean = (g) => {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
};

class Batch {
  constructor() { this.parts = new Map(); }
  add(mat, g) { (this.parts.get(mat) || this.parts.set(mat, []).get(mat)).push(clean(g)); return g; }
  meshes(name) {
    return [...this.parts].map(([mat, gs]) => {
      const m = new THREE.Mesh(mergeGeometries(gs), mat);
      m.name = name; m.castShadow = false; m.receiveShadow = false;
      return m;
    });
  }
}

// one seat: cushion and backrest with beige channelled centres between black bolsters
function seat(b, m, cx, cz, top, width, { recline = .23, backH = .62, headrest = true, pedestal = true, sides = [-1, 1] } = {}) {
  const depth = .50, insert = width - .1 * sides.length;
  // cushion (front edge raised a little)
  const tilt = -.07;
  const shift = (sides.includes(1) ? -.05 : 0) + (sides.includes(-1) ? .05 : 0);
  b.add(m.beige, place(rbox(insert, .085, depth - .04, .03), cx + shift, top - .045, cz + .01, tilt));
  for (const s of sides) b.add(m.black, place(rbox(.105, .125, depth, .04), cx + s * (width / 2 - .052), top - .05, cz, tilt));
  b.add(m.black, place(rbox(width, .07, depth, .03), cx, top - .12, cz, tilt));
  if (pedestal) b.add(m.trim, place(rbox(width * .7, top - .16 - .5, depth * .7, .02), cx, (top - .16 + .5) / 2, cz));
  // backrest: hinged at the back of the cushion and reclined
  const hz = cz - depth / 2 + .03, hy = top - .07;
  const rot = (g, lx, ly, lz) => {
    const q = new THREE.Matrix4().makeRotationX(-recline);
    g.translate(lx, ly, lz); g.applyMatrix4(q); g.translate(cx, hy, hz); return g;
  };
  b.add(m.beige, rot(rbox(insert, backH - .08, .09, .03), shift, backH / 2 + .02, .02));
  for (const s of sides) b.add(m.black, rot(rbox(.11, backH, .15, .054), s * (width / 2 - .055), backH / 2, 0));
  // Piping follows the seat recline and shares the upholstery batch.
  for (const s of sides) {
    b.add(m.beige, rot(new THREE.BoxGeometry(.005, backH - .1, .004), s * (width / 2 - .058), backH / 2, .075));
  }
  // a bench has a thin welt between its places instead of bolsters
  for (const s of [-1, 1]) if (!sides.includes(s)) b.add(m.black, rot(rbox(.03, backH - .06, .1, .012), s * width / 2, backH / 2, .01));
  b.add(m.black, rot(rbox(width, backH + .02, .07, .03), 0, backH / 2, -.075));
  b.add(m.black, rot(rbox(width - .04, .07, .13, .03), 0, backH - .01, -.01));
  if (headrest) {
    const hw = Math.min(.27, width - .12);
    b.add(m.black, rot(rbox(hw, .17, .11, .055), 0, backH + .14, -.005));
    for (const s of [-1, 1]) b.add(m.silver, rot(new THREE.CylinderGeometry(.006, .006, .09, 6), s * hw * .3, backH + .04, -.02));
  }
}
function bench(b, m, cz, top, width, n, opts) {
  const w = width / n;
  for (let i = 0; i < n; i++) seat(b, m, -width / 2 + w * (i + .5), cz, top, w, { pedestal: false, ...opts, sides: [i === 0 && -1, i === n - 1 && 1].filter(Boolean) });
  b.add(m.trim, place(rbox(width, top - .17 - .5, .42, .02), 0, (top - .17 + .5) / 2, cz));
}

// dashboard body: a side profile extruded across the cabin
// Pre-render numerals once. Changing the speed only changes the UVs of
// three quads, never a canvas or a full instrument texture upload.
let numerals;
function digitalSpeed(parent) {
  if (!numerals) {
    const map = canvas(704, 96, g => {
      g.fillStyle = '#071219'; g.fillRect(0,0,704,96);
      g.font = '600 82px Helvetica,Arial'; g.textAlign='center'; g.fillStyle='#dfffff';
      for(let n=0;n<10;n++) g.fillText(String(n),32+n*64,78);
    });
    numerals = new THREE.MeshBasicMaterial({ map });
  }
  const geo = mergeGeometries([-1,0,1].map(i=>new THREE.PlaneGeometry(.032,.048).rotateY(Math.PI).translate(-i*.032,0,-.002)));
  const digits = new THREE.Mesh(geo,numerals);
  digits.name='int_speed';parent.add(digits);
  const uv=geo.attributes.uv;
  let last=-1;
  return speed=>{
    const value=Math.min(999,Math.round(speed));
    if (last===value) return;
    last=value;
    for(let i=0,divisor=100;i<3;i++,divisor/=10){
      const n=value<divisor && i<2 ? 10 : Math.floor(value/divisor)%10;
      for(let v=0;v<4;v++)uv.setX(4*i+v,(n+(v%2?.98:.02))/11);
    }
    uv.needsUpdate=true;
  };
}

function evDisplay() {
  const map=canvas(512,192,(g,w,h)=>{
    g.fillStyle='#071219';g.fillRect(0,0,w,h);
    g.textAlign='center';g.fillStyle='#89f0da';g.font='600 16px Helvetica,Arial';
    g.fillText('READY',256,37);g.fillText('km/h',256,160);
    for(const x of [88,424]){
      g.strokeStyle='#28515b';g.lineWidth=7;
      g.beginPath();g.arc(x,96,57,.72*Math.PI,2.28*Math.PI);g.stroke();
      g.fillStyle='#b2ced5';g.fillText(x<256?'DRIVE':'ECO',x,102);
      g.strokeStyle='#75dfd3';g.beginPath();g.arc(x,96,57,.72*Math.PI,1.26*Math.PI);g.stroke();
    }
  });
  return new THREE.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffffff,roughness:.28});
}

function dashboard(b, m, style) {
  const s = new THREE.Shape();
  s.moveTo(1.20, 1.205);
  s.lineTo(.86, 1.228);
  s.quadraticCurveTo(.70, 1.232, .665, 1.16);
  s.lineTo(.66, 1.02);
  s.quadraticCurveTo(.665, .90, .73, .82);
  s.quadraticCurveTo(.84, .70, .94, .60);
  s.lineTo(1.02, .505);
  s.lineTo(1.20, .505);
  s.closePath();
  const half = .74;
  const g = new THREE.ExtrudeGeometry(s, { depth: half * 2, bevelEnabled: false, curveSegments: 10 });
  g.rotateY(-Math.PI / 2); g.translate(half, 0, 0);   // shape u -> +z, extrusion -> -x, centred
  b.add(m.dash, g);
  // beige leather band across the dash face with a silver line above it
  const band = new THREE.Shape();
  band.moveTo(.655, 1.05); band.lineTo(.68, 1.05); band.lineTo(.705, .93); band.lineTo(.675, .93); band.closePath();
  for (const [x0, x1] of [[.20, .70], [-.70, -.62]]) {
    const bg = new THREE.ExtrudeGeometry(band, { depth: x1 - x0, bevelEnabled: false });
    bg.rotateY(-Math.PI / 2); bg.translate(x1, 0, -.012);
    b.add(m.beigePlain, bg);
  }
  b.add(m.silver, place(new THREE.BoxGeometry(.50, .008, .01), .45, 1.058, .652));
  // windscreen demister slots along the top, tweeter grilles in the corners, airbag seam on the passenger side
  b.add(m.gloss, place(new THREE.BoxGeometry(1.10, .004, .035), 0, 1.222, 1.0));
  for (const s of [-1, 1]) b.add(m.trim, place(new THREE.CylinderGeometry(.04, .04, .006, 18), s * .60, 1.218, .97, .05));
  b.add(m.trim, place(new THREE.BoxGeometry(.30, .003, .003), .40, 1.231, .80));
  b.add(m.trim, place(new THREE.BoxGeometry(.30, .003, .003), .40, 1.231, .70));
  // instrument cluster hood in front of the driver
  b.add(m.dash, place(rbox(.38, .09, .17, .035), -.40, 1.245, .72, -.12));
  b.add(m.gloss, place(rbox(.34, .13, .03, .01), -.40, 1.155, .668, .18));
  // Separate the display and vents so the slats never overlap the map.
  const raised=style==='ev'||style==='suv';
  const screenY=raised?1.176:1.078;
  b.add(m.gloss,place(rbox(.355,.154,.044,.012),0,screenY,.633,.14));
  b.add(m.trim,place(rbox(.26,.175,.09,.018),0,.866,.674,.10));
  for (const x of [-.086,0,.086]){
    b.add(m.silver, place(new THREE.CylinderGeometry(.024,.024,.026,20).rotateX(Math.PI/2),x,.875,.615,.10));
    b.add(m.black, place(new THREE.CylinderGeometry(.020,.020,.012,20).rotateX(Math.PI/2),x,.875,.598,.10));
    b.add(m.silver,place(new THREE.BoxGeometry(.002,.008,.003),x,.888,.591));
  }
  b.add(m.gloss,place(rbox(.23,.038,.015,.004),0,.817,.614));
  for (let i=-2;i<=2;i++) b.add(m.trim,place(rbox(.036,.025,.012,.003),i*.044,.817,.601));
  b.add(m.needle,place(new THREE.ConeGeometry(.007,.012,3),0,.817,.592));
  const round=style==='luxury'||style==='compact';
  for(const x of [-.665,-.205,.205,.665]){
    if(round){
      b.add(m.silver,place(new THREE.TorusGeometry(.042,.005,6,24),x,1.092,.616,.14));
      b.add(m.gloss,place(new THREE.CylinderGeometry(.04,.04,.024,24).rotateX(Math.PI/2),x,1.092,.632,.14));
    }else b.add(m.trim,place(rbox(.074,.089,.038,.008),x,1.092,.634,.14));
    for(let j=-2;j<=2;j++) b.add(m.black,place(new THREE.BoxGeometry(round?.071-.006*Math.abs(j):.062,.006,.012),x,1.092+j*.012,.61+j*.002,.14));
  }
  for(const side of [-1,1]){
    b.add(m.trim,place(new THREE.CylinderGeometry(.009,.01,.14,10).rotateZ(Math.PI/2),-.4+side*.146,1.153,.43,0,side*.18));
    b.add(m.black,place(new THREE.CylinderGeometry(.017,.015,.056,12).rotateZ(Math.PI/2),-.4+side*.198,1.153,.42,0,side*.18));
  }
  if(style==='luxury'){
    b.add(m.wood,place(rbox(.46,.084,.025,.007),.45,1,.641,.12));
    b.add(m.silver,place(new THREE.BoxGeometry(.46,.005,.009),.45,.96,.624));
  }
  if(raised) b.add(m.accent,place(new THREE.BoxGeometry(.46,.004,.008),.45,1.045,.636));
  // glovebox seam, hazard switch, steering column shroud
  b.add(m.trim, place(rbox(.36, .13, .03, .02), .43, .89, .72, .55));
  b.add(m.trim, place(rbox(.1, .085, .3, .03), -.40, 1.07, .50, .42));
  // parking-brake / knee panel and pedals
  b.add(m.trim, place(rbox(.30, .11, .05, .02), -.40, .80, .73, .62));
  b.add(m.trim, place(rbox(.07, .09, .02, .008), -.33, .60, .85, .7));
  b.add(m.trim, place(rbox(.14, .06, .02, .008), -.47, .62, .83, .7));
}

function console_(b, m, style) {
  b.add(m.trim, place(rbox(.25, .26, 1.20, .03), 0, .63, .10));
  b.add(m.gloss, place(rbox(.20, .012, .34, .006), 0, .765, .38));
  if(style==='ev'){
    b.add(m.silver,place(new THREE.CylinderGeometry(.049,.05,.041,28),0,.79,.34));
    b.add(m.gloss,place(new THREE.CylinderGeometry(.045,.045,.009,28),0,.815,.34));
    b.add(m.accent,place(new THREE.TorusGeometry(.041,.002,6,28).rotateX(Math.PI/2),0,.82,.34));
    b.add(m.silver,place(new THREE.BoxGeometry(.003,.002,.013),0,.821,.37));
  } else {
    // automatic shifter: boot, shaft, leather knob, chrome collar
    b.add(m.black, place(new THREE.CylinderGeometry(.03, .045, .05, 14), 0, .79, .34));
    b.add(m.silver, place(new THREE.CylinderGeometry(.009, .009, .11, 8), 0, .86, .34, .12));
    b.add(m.black, place(new THREE.SphereGeometry(.035, 14, 10).scale(.9, 1.35, 1.1), 0, .935, .345, .18));
    b.add(m.silver, place(new THREE.TorusGeometry(.028, .004, 6, 16).rotateX(Math.PI / 2), 0, .9, .343));
  }
  // cup holders and the armrest lid
  for (const x of [-.055, .055]) {
    b.add(m.gloss,place(new THREE.CylinderGeometry(.042,.042,.006,24),x,.764,.10));
    b.add(m.silver,place(new THREE.TorusGeometry(.042,.0025,5,24).rotateX(Math.PI/2),x,.767,.10));
    for (let i=0;i<3;i++){
      const a=i*Math.PI*2/3;
      b.add(m.black,place(new THREE.BoxGeometry(.017,.005,.008),x+.035*Math.sin(a),.768,.10+.035*Math.cos(a),0,a));
    }
  }
  for (const side of [-1,1]) {
    b.add(m.silver,place(new THREE.BoxGeometry(.004,.005,.341),side*.102,.77,.38));
    b.add(m.black,place(new THREE.BoxGeometry(.003,.004,.31),side*.102,.836,-.30));
  }
  b.add(m.beigePlain, place(rbox(.27, .07, .40, .03), 0, .80, -.30));
  b.add(m.trim, place(rbox(.20, .12, .03, .01), 0, .66, -.495));
  b.add(m.vents, place(new THREE.PlaneGeometry(.12, .045).rotateY(Math.PI), 0, .70, -.512));
}

function cabinLining(b, m) {
  // carpet over the floor pan, from the toe board to the tailgate
  b.add(m.carpet, place(new THREE.BoxGeometry(1.44, .02, 3.15), 0, .515, -.62));
  // headliner, sun visors, overhead console, grab handles
  b.add(m.lining, place(rbox(1.30, .016, 2.08, .007), 0, 1.722, -.90));
  // visors folded up flush against the lining
  for (const s of [-1, 1]) b.add(m.lining, place(rbox(.36, .018, .15, .008), s * .34, 1.705, .13, -.08));
  b.add(m.trim, place(rbox(.24, .035, .14, .015), 0, 1.69, .13, -.12));
  for (const x of [-.06, .06]) b.add(m.gloss, place(rbox(.05, .006, .04, .003), x, 1.672, .12, -.12));
  for (const [s, z] of [[1, -.02], [-1, -.95], [1, -.95]]) b.add(m.trim, place(rbox(.025, .03, .2, .01), s * .63, 1.62, z));
  // rear-view mirror on its stem at the top of the windscreen
  b.add(m.trim, place(new THREE.CylinderGeometry(.008, .01, .09, 8), 0, 1.62, .50, .4));
  b.add(m.trim, place(rbox(.26, .075, .035, .015), 0, 1.565, .465, .12, .16));
  b.add(m.mirror, place(new THREE.PlaneGeometry(.235, .055).rotateY(Math.PI), 0, 1.565, .446, .12, .16));
}

// door trim panel (car space), x = inner face, panel faces the cabin
function doorTrim(b, m, x, z0, z1, rear) {
  const s = Math.sign(x), zc = (z0 + z1) / 2, len = z1 - z0;
  b.add(m.trim, place(rbox(.035, .62, len, .02), x - s * .017, .88, zc));
  const at = depth => x - s * depth;
  const handle = z1 - (rear ? .14 : .20);
  const speaker = rear ? zc - .1 : z1 - .18;
  // Upholstery, piping and an angled pull grip follow the door pivot.
  b.add(m.beigePlain, place(rbox(.027,.163,len*.79,.012),at(.044),.951,zc,.041));
  b.add(m.black, place(rbox(.077,.048,len*.67,.021),at(.068),.85,zc-.032));
  b.add(m.black, place(rbox(.051,.055,len,.022),at(.034),1.17,zc));
  b.add(m.silver,place(new THREE.BoxGeometry(.005,.006,len*.80),at(.06),1.034,zc,.041));
  b.add(m.trim,place(rbox(.051,.05,.214,.018),at(.082),.935,handle-.055,-.79));
  b.add(m.silver,place(rbox(.006,.013,.182,.002),at(.109),.939,handle-.055,-.79));
  b.add(m.gloss,place(rbox(.026,.066,.168,.012),at(.054),1.073,handle));
  b.add(m.silver,place(rbox(.017,.022,.111,.008),at(.074),1.073,handle,.09));
  b.add(m.needle,place(new THREE.BoxGeometry(.006,.011,.016),at(.07),1.077,handle-.067));
  b.add(m.speaker,place(new THREE.CircleGeometry(.073,28).rotateY(-s*Math.PI/2),at(.046),.677,speaker));
  b.add(m.black,place(new THREE.TorusGeometry(.077,.005,5,28).rotateY(Math.PI/2),at(.045),.677,speaker));
  b.add(m.silver,place(new THREE.TorusGeometry(.074,.0016,4,28).rotateY(Math.PI/2),at(.047),.677,speaker));
}

// the steering wheel: rim, three-spoke hub (meshes named int_wheel_* so player.js pivots and turns them)
function steeringWheel(m) {
  const W = FORTUNER_CABIN.wheel, R = W.radius;
  const rim = new THREE.TorusGeometry(R, .0175, 10, 48);
  const hub = [], switches = new Batch();
  // Horn cushion, thumb controls and spoke inlays rotate with the rim.
  switches.add(m.black,place(new THREE.SphereGeometry(1,24,12).scale(.081,.067,.022),0,-.006,-.038));
  for(const s of [-1,1]){
    hub.push(place(rbox(.062,.052,.025,.009),s*.111,.002,-.014,0,0,s*.14));
    switches.add(m.silver,place(rbox(.059,.005,.008,.002),s*.114,-.026,-.029,0,0,s*.14));
    for(const row of [-1,1])for(const col of [-1,1]){
      const x=s*(.111+col*.011),y=row*.01+col*.002;
      switches.add(m.gloss,place(rbox(.019,.015,.008,.003),x,y,-.03));
      switches.add(m.silver,place(new THREE.BoxGeometry(.007,.0016,.001),x,y,-.0345));
      if(col===1&&row===1)switches.add(m.silver,place(new THREE.BoxGeometry(.0016,.007,.001),x,y,-.0346));
    }
    switches.add(m.silver,place(rbox(.005,.087,.007,.002),s*.026,-.107,-.014,0,0,-s*.15));
  }
  hub.push(rbox(.13, .10, .05, .025).translate(0, -.005, -.016));
  hub.push(rbox(.13, .03, .018, .009).translate(-R * .55, -.012, -.004));
  hub.push(rbox(.13, .03, .018, .009).translate(R * .55, -.012, -.004));
  hub.push(rbox(.035, .10, .018, .009).translate(0, -R * .62, -.004));

  const orient = (g) => g.rotateX(W.tilt).translate(...W.center);
  const mk = (g, mat, name) => { const o = new THREE.Mesh(orient(clean(g)), mat); o.name = name; return o; };
  return [mk(rim, m.black, 'int_wheel_rim'), mk(mergeGeometries(hub.map(clean)), m.trim, 'int_wheel_hub'),
    ...switches.meshes('int_wheel_switches').map(mesh=>{orient(mesh.geometry);return mesh;})];
}

const fabrics = new Map();
function upholstery(base, id) {
  if (fabrics.has(id)) return fabrics.get(id);
  const tone = {
    Hatchback_01: 0xa8a6a1, Hatchback_02: 0x70665a, EV_01: 0xd7d5c9, EV_02: 0x486375,
    Bolero: 0x817465, SUV_04: 0x625550, Luxury_01: 0x935735, Luxury_02: 0xb8a182,
  }[id];
  const set = { ...base, beige: base.beige.clone(), beigePlain: base.beigePlain.clone() };
  // Reuse the stitched leather textures, balancing out the tan base dye.
  for (const mat of [set.beige, set.beigePlain]) mat.color.set(tone).multiply(new THREE.Color(2.37, 3.32, 5.7));
  fabrics.set(id, set);
  return set;
}

export class CarInterior {
  constructor(src, fit = null) {
    const base = materials(), b = new Batch(), C = FORTUNER_CABIN;
    const m = fit ? upholstery(base, fit.id) : base;
    this.group = new THREE.Group(); this.group.name = 'interior';
    const style = fit?.id.startsWith('EV') ? 'ev' : fit?.id.startsWith('Luxury') ? 'luxury'
      : fit?.id.startsWith('Hatchback') ? 'compact' : 'suv';
    dashboard(b,m,style);
    console_(b,m,style);
    if (fit) {
      const { shell, hip, length, short } = fit;
      // Fit the dashboard to the bottom of the windscreen, independently
      // of the seat cushion. Low saloons sit much lower than the tall EVs.
      const sx = shell.body * 1.13, sy = (shell.belt - shell.sill) / .72;
      const sz = (shell.front - hip.z) / 1.1;
      this.group.scale.set(sx, sy, sz);
      this.group.position.set(0, shell.belt - 1.235 * sy, hip.z + .08 * sz);
      this.eye = { side: hip.x, height: Math.min(shell.roof - .17, shell.belt + (fit.id === 'EV_02' ? .34 : .25)), ahead: hip.z - .05 };
      // A padded cowl spans the gap from the instrument binnacle to the glass.
      b.add(m.dash,place(rbox(1.48,.055,.27,.019),0,1.189,1.235,.045));
      // The low-poly atlas has open seams below the windscreen. A sloped,
      // inward-facing strip closes the foot of the glass behind the dash.
      const lipHeight = fit.id === 'EV_02' ? .17 : style === 'compact' ? .095 : .055;
      b.add(m.dash,place(new THREE.PlaneGeometry(1.49,lipHeight).rotateY(Math.PI),0,1.194+lipHeight*.48,1.273,.36));
      for(const side of [-1,1]) {
        b.add(m.black,place(rbox(.105,.039,.52,.017),side*.73,1.184,.971));
        b.add(m.vents,place(new THREE.PlaneGeometry(.16,.043).rotateX(-Math.PI/2),side*.58,1.22,1.16));
      }
      const top = (hip.y - .08 - this.group.position.y) / sy;
      const backH = Math.min(.6, (shell.roof - hip.y - .24) / sy);
      const rear = (-length * .235 - this.group.position.z) / sz;
      for (const side of [-1, 1]) {
        seat(b, m, side * Math.abs(hip.x) / sx, .04, top, .50, { backH, pedestal:false });
        b.add(m.trim,place(rbox(.32,.10,.35,.02),side * Math.abs(hip.x) / sx,top-.19,.04));
        b.add(m.lining,place(rbox(.35,.02,.13,.008),side*.31,(shell.roof-.075-this.group.position.y)/sy,.03));
      }
      const aft = short ? -.57 : Math.max(rear-.24,-length*.36/sz);
      if (!short) for (const side of [-1,1]) {
        seat(b,m,side*.30,rear+.10,top-.03,.59,{pedestal:false,backH:backH*.76,recline:.13});
      }
      b.add(m.carpet,place(new THREE.BoxGeometry(1.40,.03,1.09-aft),0,.45,(1.09+aft)/2));
      b.add(m.trim,place(rbox(1.32,.36,.065,.02),0,.63,aft));
      const roofY = (shell.roof - .05 - this.group.position.y) / sy;
      const rearRoof = Math.max(-.88, aft+.28);
      b.add(m.lining,place(rbox(1.05,.021,.19-rearRoof,.009),0,roofY,(rearRoof+.19)/2));
      b.add(m.trim,place(rbox(.195,.032,.16,.009),0,roofY-.026,.075));
      for(const side of [-1,1]){
        b.add(m.lining,place(rbox(.059,.009,.085,.004),side*.051,roofY-.043,.075));
        const buckle=side*(Math.abs(hip.x)/sx-.255);
        b.add(m.black,place(rbox(.036,.106,.055,.009),buckle,top,.006,.16));
        b.add(m.needle,place(rbox(.028,.01,.034,.004),buckle,top+.054,.011,.16));
        if(!short){
          b.add(m.trim,place(rbox(.044,.42,.63,.013),side*.699,.823,rear+.15));
          b.add(m.beigePlain,place(rbox(.032,.102,.55,.01),side*.67,.922,rear+.15));
          b.add(m.black,place(rbox(.09,.042,.34,.016),side*.638,.833,rear+.10));
        }
      }
      const mirrorY = (shell.roof-.14-this.group.position.y)/sy;
      b.add(m.trim,place(new THREE.CylinderGeometry(.009,.009,.12,8),0,mirrorY+.06,.23));
      b.add(m.trim,place(rbox(.25,.075,.034,.012),0,mirrorY,.23));
      b.add(m.mirror,place(new THREE.PlaneGeometry(.23,.056).rotateY(Math.PI),0,mirrorY,.212));
    } else {
      cabinLining(b, m);
      // seats: front buckets, 60:40 middle bench, folding third row
      seat(b, m, C.driverHip[0], C.driverHip[2] + .12, .80, .53);
      seat(b, m, C.passengerHip[0], C.passengerHip[2] + .12, .80, .53);
      bench(b, m, C.rear + .12, .78, 1.34, 3, { recline: .30, backH: .60 });
      bench(b, m, C.third + .12, .72, 1.12, 2, { recline: .34, backH: .50 });
      // rear door trims (fixed to the body)
      for (const s of [-1, 1]) doorTrim(b, m, s * .80, -1.13, -.24, true);
    }
    this.group.add(...b.meshes('int_cabin'));
    // instrument displays
    this.cluster=style==='ev' ? (m.electric ??= evDisplay()) : m.cluster;
    const cl = new THREE.Mesh(new THREE.PlaneGeometry(.32, .12), this.cluster);
    place(cl.geometry, 0, 0, 0, 0, Math.PI, 0); cl.position.set(-.40, 1.158, .652); cl.rotation.x = .18; cl.name = 'int_cluster';
    const sc = new THREE.Mesh(new THREE.PlaneGeometry(.30, .125).rotateY(Math.PI), m.screen);
    sc.position.set(0,style==='ev'||style==='suv'?1.176:1.078,.608);sc.rotation.x=.14;sc.name='int_screen';
    this.group.add(cl,sc);
    this.setSpeed = digitalSpeed(cl);
    this.setSpeed(0);
    if (style !== 'ev') cl.getObjectByName('int_speed').scale.set(.68, .68, 1);
    // speedo and tacho needles (pivot at each dial centre on the cluster face)
    this.needles = style === 'ev' ? [] : [.0975, -.0975].map((dx) => {
      const p = new THREE.Group(); p.position.set(dx, 0, -.003); cl.add(p);
      const n = new THREE.Mesh(new THREE.PlaneGeometry(.003, .042).translate(0, .017, 0).rotateY(Math.PI), m.needle); p.add(n);
      return p;
    });
    this.wheelMeshes = steeringWheel(m);
    // The dashboard has different scale factors on each axis. Keep the
    // wheel circular and its buttons rigid throughout a steering rotation.
    if (fit) {
      const wheel = FORTUNER_CABIN.wheel.center;
      const scale = this.group.scale;
      const radiusScale = fit.short ? .90 : .96;
      const lift = fit.id === 'EV_02' ? .038 : 0;
      for (const mesh of this.wheelMeshes) {
        mesh.geometry.translate(-wheel[0], -wheel[1], -wheel[2])
          .scale(radiusScale / scale.x, radiusScale / scale.y, radiusScale / scale.z)
          .translate(wheel[0], wheel[1]+lift, wheel[2]);
      }
    }
    this.group.add(...this.wheelMeshes);
    for (const o of this.group.children) { o.castShadow = false; o.receiveShadow = false; }
    src.add(this.group);
    // front door trims ride on the door pivots so they swing open with the doors
    this.doorMeshes = [];
    for (const [s, name] of [[-1, 'driver'], [1, 'passenger']]) {
      const pivot = src.getObjectByName('front_door_' + name);
      if (!pivot) continue;
      const db = new Batch();
      if (fit) {
        const {body, rear, front, belt, sill} = fit.shell;
        doorTrim(db, m, s * (body-.116), rear+.04, front-.04, false);
        const x=s*(body-.17);
        db.add(m.gloss,place(rbox(.062,.012,.145,.005),x,.875,(rear+front)*.5+.09));
        for(const offset of [.055,.118]){
          db.add(m.trim,place(rbox(.032,.013,.04,.004),x,.885,(rear+front)*.5+offset));
          db.add(m.silver,place(new THREE.BoxGeometry(.02,.002,.005),x,.892,(rear+front)*.5+offset));
        }
        const pocketLength = (front-rear)*.42;
        const pocketZ = rear + (front-rear)*.29;
        db.add(m.trim,place(rbox(.08,.10,pocketLength,.014),x,.65,pocketZ));
        db.add(m.gloss,place(rbox(.046,.01,pocketLength-.04,.004),x,.70,pocketZ));
        if(style==='luxury')db.add(m.wood,place(rbox(.02,.054,(front-rear)*.72,.009),x,1.1,(front+rear)*.5));
        for (const parts of db.parts.values()) for (const g of parts) {
          g.translate(0,-.57,0).scale(1,(belt-sill-.06)/.63,1).translate(0,sill+.03,0);
        }
      } else doorTrim(db, m, s * .733, -.12, .72, false);
      src.updateMatrixWorld(true);
      const toDoor = pivot.matrixWorld.clone().invert().multiply(src.matrixWorld);
      for (const mesh of db.meshes('int_door_' + name)) { mesh.geometry.applyMatrix4(toDoor); pivot.add(mesh); this.doorMeshes.push(mesh); }
      // the rig's flat door card reads white through the glass: make it the black trim underneath
      pivot.traverse((o) => { if (o.isMesh && /door_card/i.test(o.name)) o.material = m.trim; });
    }
    this.night = -1;
  }
  dispose() {   // geometry is per car; the materials are shared by every interior
    for (const root of [this.group, ...this.doorMeshes, ...this.wheelMeshes]) root.traverse((o) => o.geometry?.dispose());
  }
  // speed in m/s; night 0..1 dims the displays to a soft glow
  update(speed, night) {
    const kmh = Math.abs(speed) * 3.6, sweep = Math.PI * 1.5;
    const rpm = kmh < 1 ? .8 : .9 + (kmh % 38) / 38 * 2.1 + kmh / 120;
    // the cluster faces -z, so a needle sweeping clockwise for the driver turns positive about +z
    this.setSpeed(kmh);
    if (this.needles.length) {
      this.needles[1].rotation.z = -Math.PI * .75 + Math.min(1, kmh / 200) * sweep;
      this.needles[0].rotation.z = -Math.PI * .75 + Math.min(1, rpm / 6) * sweep;
    }
    const n = Math.round(THREE.MathUtils.clamp(+night || 0, 0, 1) * 20) / 20;
    if (n !== this.night) {
      this.night = n;
      // bright enough to read in the afternoon glare, a soft glow at night
      this.cluster.emissiveIntensity = THREE.MathUtils.lerp(.55, .3, n);
      M.screen.emissiveIntensity = THREE.MathUtils.lerp(.5, .24, n);
    }
  }
}

export function buildInterior(variant, src) {
  return variant === FORTUNER ? new CarInterior(src) : null;
}

// Shared instanced cabin for the traffic batch. Keep the window sightlines
// filled before a takeover without duplicating instruments per distant car.
const trafficTrim = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.78});
export function trafficCabin(shell, length, short) {
  const pieces = [];
  const box = (w,h,l,x,y,z,tilt=0) => pieces.push(new THREE.BoxGeometry(w,h,l).rotateX(tilt).translate(x,y,z));
  const {body,belt,roof,sill,front} = shell;
  const hip = roof-.83;
  const z = -length*.045;
  const back = short ? z-.32 : -length*.235;
  box(body*1.65,.05,front-back+.35,0,sill,(front+back-.35)/2);
  box(body*1.65,.25,.32,0,belt-.14,front-.17);
  for(const side of [-1,1]) {
    const x=body*.49*side;
    box(.43,.54,.115,x,hip+.18,z-.17,-.19);
    box(.25,.16,.12,x,hip+.55,z-.23);
    box(.43,.15,.48,x,hip-.13,z+.11);
    if(!short)box(.23,.14,.10,x,hip+.42,back-.12);
  }
  if(!short) box(body*1.5,.54,.14,0,hip+.10,back-.08,-.15);
  // Shared geometry and one material for every instance of a model.
  const dark = new THREE.Color(0x29292b), leather = new THREE.Color(0x564f47);
  const paint = (g,c) => {
    const rgb = new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*3),3);
    for(let i=0;i<rgb.count;i++)rgb.setXYZ(i,c.r,c.g,c.b);
    g.setAttribute('color',rgb);
  };
  const wheelX = -body*.49;
  box(.21,.18,.19,wheelX,belt-.093,front-.37);
  box(.16,.075,.05,wheelX,belt-.115,front-.48);
  pieces.push(new THREE.TorusGeometry(.162,.017,5,20).rotateX(.36).translate(wheelX,belt-.095,front-.48));
  box(.26,.14,.045,0,belt-.01,front-.33,.12);
  box(.18,.25,.58,0,hip-.11,z+.24);
  for(const side of [-1,1]) {
    box(.023,.18,length*.27,side*body*.89,belt-.15,z+.15);
    box(.127,.018,.052,side*body*.48,hip+.46,z-.213);
  }
  pieces.forEach((g,i)=>paint(g,i>=2&&i<(short?8:11)?leather:dark));
  const mesh=new THREE.Mesh(mergeGeometries(pieces),trafficTrim);
  mesh.name='int_traffic_cabin';
  return mesh;
}
