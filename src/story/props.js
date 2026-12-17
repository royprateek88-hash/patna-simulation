// Code-built hand props for the story (SETS role). Each prop's origin is its grip point, so mounting it on
// a bone needs only a small offset: userData.attach = { bone, position, rotation } is the default mount
// (bone space of the normalised cast rig: Head +y up / +z forward; hands +y along the fingers, +z out of
// the palm, +x thumb side on the right hand). userData.mounts lists alternative mounts (e.g. a rolled
// trolley bag, a cigarette at the lips). Sizes are real-world metres.
//
//   makeProp(name)    -> THREE.Group   'goggles','suitcase','duffel','phone','cigarette','chaiCup','paanipuriPlate','helmet'
//   disposeProp(obj)  frees that prop's geometry, materials and textures (also obj.userData.dispose())
//   PROPS             the list of names
import * as THREE from 'three';
import { mergeGeometries } from '../../lib/addons/BufferGeometryUtils.js';

export const PROPS = ['goggles', 'suitcase', 'duffel', 'phone', 'cigarette', 'chaiCup', 'paanipuriPlate', 'helmet'];
const PI = Math.PI;

const std = (o) => new THREE.MeshStandardMaterial({ envMapIntensity: 0.7, ...o });
function cvTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function merged(list) {
  const gs = list.map((g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; });
  return mergeGeometries(gs, false);
}
const mv = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1)));
  return g;
};
function tube(pts, r, seg = 6, closed = false) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed);
  return new THREE.TubeGeometry(curve, Math.max(8, pts.length * 6), r, seg, closed);
}
function rbox(w, h, d, r) {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const s = new THREE.Shape(), x = -w / 2 + r, y = -h / 2 + r;
  s.moveTo(x, y); s.lineTo(x + w - 2 * r, y); s.lineTo(x + w - 2 * r, y + h - 2 * r); s.lineTo(x, y + h - 2 * r); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 3, curveSegments: 2 });
  return g.translate(0, 0, -(d - 2 * r) / 2);
}
// build a Group from [material, geometries[]] pairs, one mesh per material
function assemble(name, parts, attach, extra = {}) {
  const grp = new THREE.Group(); grp.name = 'prop:' + name;
  for (const [mat, gs, opts = {}] of parts) {
    const m = new THREE.Mesh(merged(gs), mat); m.name = opts.name || name; m.castShadow = opts.shadow !== false; m.receiveShadow = false;
    if (opts.order) m.renderOrder = opts.order;
    grp.add(m);
  }
  grp.userData.attach = attach;
  grp.userData.mounts = { default: attach, ...(extra.mounts || {}) };
  grp.userData.prop = name;
  grp.userData.dispose = () => disposeProp(grp);
  Object.assign(grp.userData, extra.data || {});
  return grp;
}
export function disposeProp(obj) {
  obj?.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) { for (const k of ['map', 'emissiveMap', 'alphaMap', 'normalMap']) m[k]?.dispose(); m.dispose(); }
  });
}

// ---------------------------------------------------------------- goggles: gold-wire aviators
function goggles() {
  // teardrop lens outline (right lens, centred at origin), x outward, y up, metres
  const lens = new THREE.Shape();
  lens.moveTo(-0.024, 0.017);
  lens.bezierCurveTo(-0.008, 0.021, 0.018, 0.021, 0.027, 0.013);
  lens.bezierCurveTo(0.034, 0.004, 0.03, -0.016, 0.018, -0.024);
  lens.bezierCurveTo(0.006, -0.031, -0.014, -0.028, -0.022, -0.014);
  lens.bezierCurveTo(-0.028, -0.003, -0.029, 0.012, -0.024, 0.017);
  const pts = lens.getSpacedPoints(36).map((p) => [p.x, p.y, 0]);
  const lensGeo = (side) => {
    const g = new THREE.ShapeGeometry(lens, 10);
    // gentle curve so highlights slide across the glass
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, -(p.getX(i) ** 2 + p.getY(i) ** 2) * 2.2);
    g.computeVertexNormals();
    if (side < 0) { g.scale(-1, 1, 1); g.index && g.index.array.reverse(); }
    return mv(g, side * 0.034, 0, 0, 0, side * 0.12, 0);
  };
  const rim = (side) => {
    const g = tube(pts.map(([x, y]) => [x, y, -(x * x + y * y) * 2.2]), 0.0011, 5, true);
    if (side < 0) g.scale(-1, 1, 1);
    return mv(g, side * 0.034, 0, 0, 0, side * 0.12, 0);
  };
  const wire = [rim(1), rim(-1)];
  // double bridge + brow bar, nose pads, temples with ear curl
  wire.push(tube([[-0.012, 0.012, -0.001], [0, 0.009, 0.002], [0.012, 0.012, -0.001]], 0.0012));
  wire.push(tube([[-0.05, 0.02, -0.004], [-0.025, 0.023, 0], [0, 0.022, 0.001], [0.025, 0.023, 0], [0.05, 0.02, -0.004]], 0.0011));
  for (const s of [-1, 1]) {
    wire.push(tube([[s * 0.06, 0.012, -0.008], [s * 0.071, 0.012, -0.03], [s * 0.074, 0.01, -0.08], [s * 0.072, 0.0, -0.11], [s * 0.066, -0.02, -0.122]], 0.0012));
    wire.push(tube([[s * 0.012, 0.004, -0.002], [s * 0.011, -0.008, -0.01]], 0.0008));
  }
  const pads = [-1, 1].map((s) => mv(new THREE.SphereGeometry(0.004, 8, 6).scale(0.6, 1.2, 0.4), s * 0.011, -0.01, -0.012));
  const tips = [-1, 1].map((s) => mv(new THREE.CylinderGeometry(0.0022, 0.0022, 0.035, 6), s * 0.07, -0.008, -0.112, 0.9, 0, 0));
  const glass = std({ color: 0x1d2a26, metalness: 0.65, roughness: 0.06, transparent: true, opacity: 0.88, envMapIntensity: 1.6, side: THREE.DoubleSide });
  const gold = std({ color: 0xc9a24f, metalness: 1, roughness: 0.22, envMapIntensity: 1.2 });
  const tip = std({ color: 0x1b1714, roughness: 0.5 });
  const pad = std({ color: 0xe8e4da, roughness: 0.3, transparent: true, opacity: 0.8 });
  return assemble('goggles', [[gold, wire], [glass, [lensGeo(1), lensGeo(-1)], { shadow: false, order: 2 }], [tip, tips], [pad, pads, { shadow: false }]],
    { bone: 'Head', position: [0, 0.066, 0.128], rotation: [0, 0, 0] },
    { mounts: { pushedUp: { bone: 'Head', position: [0, 0.14, 0.1], rotation: [-0.5, 0, 0] }, hand: { bone: 'RightHand', position: [0.0, 0.08, 0.02], rotation: [PI / 2, 0, PI / 2] } } });
}

// ---------------------------------------------------------------- suitcase: hard-shell trolley bag
function suitcase() {
  const W = 0.42, H = 0.62, D = 0.26, handle = 0.42;   // grip at the top of the extended handle
  const y0 = -(H + handle + 0.06);                    // bag bottom relative to the grip
  const shell = std({ color: 0x1f4f7a, roughness: 0.35, metalness: 0.1, envMapIntensity: 0.9 });
  const black = std({ color: 0x171717, roughness: 0.6 });
  const alu = std({ color: 0xb8bcc0, metalness: 0.9, roughness: 0.3 });
  const body = [rbox(W, H, D, 0.045).translate(0, y0 + 0.06 + H / 2, 0)];
  // moulded vertical ribs on both faces
  for (const z of [-1, 1]) for (let k = -2; k <= 2; k++) body.push(rbox(0.03, H - 0.12, 0.012, 0.005).translate(k * 0.075, y0 + 0.06 + H / 2, z * (D / 2 + 0.002)));
  const trim = [rbox(W + 0.006, 0.02, D + 0.006, 0.008).translate(0, y0 + 0.06 + H * 0.5, 0)];   // zip seam
  trim.push(rbox(0.14, 0.03, 0.035, 0.012).translate(0, y0 + 0.06 + H * 0.5, D / 2 + 0.02));      // side carry handle (front)
  // spinner wheels in four casters
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    trim.push(new THREE.BoxGeometry(0.05, 0.03, 0.05).translate(sx * (W / 2 - 0.04), y0 + 0.055, sz * (D / 2 - 0.04)));
    trim.push(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 12).rotateZ(PI / 2).translate(sx * (W / 2 - 0.04), y0 + 0.025, sz * (D / 2 - 0.04)));
  }
  // telescopic handle: two tubes from the back top, a grip bar at the origin
  const rods = [];
  for (const s of [-1, 1]) {
    rods.push(new THREE.CylinderGeometry(0.009, 0.009, handle + 0.06, 8).translate(s * 0.11, -(handle + 0.06) / 2, -D / 2 + 0.025));
    trim.push(new THREE.BoxGeometry(0.035, 0.03, 0.03).translate(s * 0.11, y0 + 0.06 + H + 0.012, -D / 2 + 0.025));
  }
  trim.push(rbox(0.26, 0.032, 0.03, 0.012).translate(0, 0.0, -D / 2 + 0.025));
  const grp = assemble('suitcase', [[shell, body], [black, trim], [alu, rods]],
    { bone: 'RightHand', position: [0, 0.075, 0.03], rotation: [PI, 0, 0] },
    { mounts: {
      // pulled behind, tilted on two wheels
      roll: { bone: 'RightHand', position: [0, 0.075, 0.03], rotation: [PI - 0.55, 0, 0] },
      // lifted by the side handle (the luggage struggle in Scene 5)
      lift: { bone: 'RightHand', position: [0, 0.07, 0.04], rotation: [PI, PI / 2, 0], offsetGrip: [0, y0 + 0.06 + H * 0.5, D / 2 + 0.02] },
    }, data: { size: [W, H + handle + 0.06, D], groundOffset: -y0 } });
  // the grip is at the origin with the handle extended; groundOffset puts the wheels on the floor when standing
  return grp;
}

// ---------------------------------------------------------------- duffel: canvas holdall with leather trim
function duffel() {
  const L = 0.56, R = 0.15;
  const canvas = cvTex(256, 128, (g, w, h) => {
    g.fillStyle = '#5b5a3c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.06})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 1); }
    g.fillStyle = '#3e2a1a'; g.fillRect(0, h * 0.44, w, h * 0.12);   // leather band
  });
  canvas.wrapS = canvas.wrapT = THREE.RepeatWrapping;
  const cloth = std({ map: canvas, roughness: 0.92 });
  const leather = std({ color: 0x4a2f1c, roughness: 0.55 });
  const brass = std({ color: 0xb08a3a, metalness: 0.9, roughness: 0.3 });
  // a soft barrel: capsule squashed flat at the bottom, hanging 0.2 m under the handles
  const body = new THREE.CapsuleGeometry(R, L - 2 * R, 6, 16).rotateZ(PI / 2);
  { const p = body.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setY(i, y < -R * 0.55 ? -R * 0.55 + (y + R * 0.55) * 0.2 : y); p.setZ(i, p.getZ(i) * 0.85); } body.computeVertexNormals(); }
  body.translate(0, -0.22, 0);
  const straps = [];
  for (const s of [-1, 1]) straps.push(tube([[s * 0.12, -0.1, -0.11], [s * 0.1, -0.01, -0.06], [s * 0.05, 0.0, 0], [s * 0.1, -0.01, 0.06], [s * 0.12, -0.1, 0.11]], 0.008));
  straps.push(tube([[-0.06, 0, 0], [0, 0.004, 0], [0.06, 0, 0]], 0.014));                       // wrapped grip
  straps.push(tube([[-L / 2 + 0.04, -0.2, 0], [-0.2, 0.08, -0.02], [0, 0.22, -0.03], [0.2, 0.08, -0.02], [L / 2 - 0.04, -0.2, 0]], 0.006)); // shoulder strap (slack)
  for (const s of [-1, 1]) straps.push(new THREE.CylinderGeometry(R * 0.95, R * 0.95, 0.012, 16).rotateZ(PI / 2).translate(s * (L / 2 - 0.02), -0.22, 0).scale(1, 1, 0.85));
  const bits = [-1, 1].map((s) => new THREE.TorusGeometry(0.014, 0.003, 6, 12).translate(s * 0.12, -0.1, 0.11));
  bits.push(new THREE.BoxGeometry(0.03, 0.02, 0.008).translate(0.2, -0.12, 0.13));
  return assemble('duffel', [[cloth, [body]], [leather, straps], [brass, bits]],
    { bone: 'LeftHand', position: [0, 0.075, 0.03], rotation: [PI, 0, 0] },
    { mounts: { shoulder: { bone: 'Spine2', position: [0.2, 0.05, -0.14], rotation: [0, PI / 2, 0.15] } } });
}

// ---------------------------------------------------------------- phone: with a lit lock screen + notification
function phone() {
  const W = 0.072, H = 0.155, D = 0.0085;
  const screenCanvas = document.createElement('canvas'); screenCanvas.width = 256; screenCanvas.height = 552;
  const screenTex = new THREE.CanvasTexture(screenCanvas); screenTex.colorSpace = THREE.SRGBColorSpace; screenTex.anisotropy = 4;
  const paint = ({ time = '7:12', from = '', text = '', notify = true } = {}) => {
    const g = screenCanvas.getContext('2d'), w = 256, h = 552;
    const bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#2b1d4a'); bg.addColorStop(0.55, '#7a3b4c'); bg.addColorStop(1, '#e0915a');   // sunrise wallpaper
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.beginPath(); g.arc(200, 420, 120, 0, PI * 2); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '300 74px "Helvetica Neue", Arial, sans-serif'; g.fillText(time, w / 2, 150);
    g.font = '500 17px "Helvetica Neue", Arial, sans-serif'; g.globalAlpha = 0.85; g.fillText('Sunday, 7 January', w / 2, 70); g.globalAlpha = 1;
    if (notify) {
      g.fillStyle = 'rgba(245,245,248,0.92)'; roundRect(g, 14, 200, w - 28, 92, 18); g.fill();
      g.fillStyle = '#2fbd5a'; roundRect(g, 26, 214, 30, 30, 8); g.fill();
      g.fillStyle = '#fff'; g.font = 'bold 18px Arial'; g.fillText('✉', 41, 236);
      g.textAlign = 'left'; g.fillStyle = '#111'; g.font = '600 17px "Helvetica Neue", Arial, sans-serif'; g.fillText(from || 'Message', 66, 234);
      g.fillStyle = '#666'; g.font = '13px Arial'; g.textAlign = 'right'; g.fillText('now', w - 26, 232);
      g.textAlign = 'left'; g.fillStyle = '#222'; g.font = '15px "Helvetica Neue", Arial, sans-serif';
      wrap(g, text || 'Pahunch gaye? ', 26, 264, w - 52, 18, 2);
    }
    g.fillStyle = 'rgba(255,255,255,0.8)'; roundRect(g, w / 2 - 50, h - 22, 100, 6, 3); g.fill();
    screenTex.needsUpdate = true;
  };
  paint({ notify: false });
  const body = std({ color: 0x1b1d22, metalness: 0.5, roughness: 0.3 });
  const frame = std({ color: 0x8d9096, metalness: 0.95, roughness: 0.25 });
  const screen = new THREE.MeshStandardMaterial({ map: screenTex, emissiveMap: screenTex, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.08, metalness: 0, envMapIntensity: 0.8 });
  const glassGeo = new THREE.PlaneGeometry(W - 0.005, H - 0.006).translate(0, 0, D / 2 + 0.0003);
  const back = [rbox(W, H, D, 0.004)];
  const cam = [new THREE.CylinderGeometry(0.006, 0.006, 0.002, 14).rotateX(PI / 2).translate(-0.022, H / 2 - 0.02, -D / 2 - 0.001),
    new THREE.CylinderGeometry(0.006, 0.006, 0.002, 14).rotateX(PI / 2).translate(-0.022, H / 2 - 0.036, -D / 2 - 0.001),
    rbox(W + 0.0012, H + 0.0012, D * 0.55, 0.004)];
  const grp = assemble('phone', [[body, back], [frame, cam], [screen, [glassGeo], { shadow: false, name: 'screen' }]],
    // in the right palm, screen out of the palm (towards the face when he reads it)
    { bone: 'RightHand', position: [0.008, 0.075, 0.032], rotation: [0, 0, 0] },
    { mounts: { ear: { bone: 'RightHand', position: [0.0, 0.07, 0.03], rotation: [0, 0, -0.4] }, pocket: { bone: 'Hips', position: [-0.12, -0.08, 0.06], rotation: [PI / 2, 0, 0] } } });
  // the screen can be woken / dimmed and repainted with the story's notification
  grp.userData.screen = screen;
  grp.userData.setScreen = (on) => { screen.emissiveIntensity = on ? 0.9 : 0; screen.color.setScalar(on ? 1 : 0.05); };
  grp.userData.notify = (opts) => paint({ notify: true, ...opts });
  grp.userData.lock = (opts) => paint({ notify: false, ...opts });
  return grp;
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function wrap(g, text, x, y, maxW, lh, maxLines) {
  const words = String(text).split(' '); let line = '', n = 0;
  for (const wd of words) {
    const t = line ? line + ' ' + wd : wd;
    if (g.measureText(t).width > maxW && line) { g.fillText(line, x, y + n * lh); line = wd; if (++n >= maxLines) return; } else line = t;
  }
  if (line) g.fillText(line, x, y + n * lh);
}

// ---------------------------------------------------------------- cigarette with a glowing ember
function cigarette() {
  const L = 0.082, R = 0.0039, F = 0.022;
  const paper = std({ color: 0xf1eee6, roughness: 0.8 });
  const filter = std({ map: cvTex(32, 32, (g) => { g.fillStyle = '#d58d3a'; g.fillRect(0, 0, 32, 32); for (let i = 0; i < 90; i++) { g.fillStyle = 'rgba(120,60,10,0.5)'; g.fillRect(Math.random() * 32, Math.random() * 32, 1.5, 1.5); } }), roughness: 0.7 });
  const ember = new THREE.MeshStandardMaterial({ color: 0x3a2a22, emissive: 0xff5a10, emissiveIntensity: 2.2, roughness: 0.9 });
  const ash = std({ color: 0x8c8780, roughness: 1 });
  // along +z: filter at the grip end (origin), ember at the far end
  const grp = assemble('cigarette', [
    [filter, [new THREE.CylinderGeometry(R, R, F, 10).rotateX(PI / 2).translate(0, 0, F / 2)]],
    [paper, [new THREE.CylinderGeometry(R, R, L - F - 0.008, 10).rotateX(PI / 2).translate(0, 0, F + (L - F - 0.008) / 2)]],
    [ash, [new THREE.CylinderGeometry(R * 0.95, R, 0.005, 10).rotateX(PI / 2).translate(0, 0, L - 0.0055)]],
    [ember, [new THREE.SphereGeometry(R * 0.97, 10, 6, 0, PI * 2, 0, PI / 2).rotateX(PI / 2).translate(0, 0, L - 0.003)], { shadow: false, name: 'ember' }],
  ],
    // between index and middle finger, lit end away from the palm
    { bone: 'RightHand', position: [0.004, 0.072, -0.006], rotation: [-PI / 2 + 0.3, 0, 0] },
    { mounts: { lips: { bone: 'Head', position: [0.012, 0.012, 0.105], rotation: [0.15, 0.25, 0] } } });
  // a soft glow card at the tip, scaled with the ember (brightens on a puff)
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: cvTex(32, 32, (g) => { const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,140,60,1)'); gr.addColorStop(1, 'rgba(255,90,20,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); }, false), color: 0xff8a3a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.position.set(0, 0, L - 0.002); glow.scale.setScalar(0.022); glow.name = 'emberGlow';
  grp.add(glow);
  grp.userData.setEmber = (k = 1) => { ember.emissiveIntensity = 0.3 + 3.2 * k; glow.material.opacity = Math.min(1, 0.25 + k); glow.scale.setScalar(0.014 + 0.018 * k); };
  grp.userData.setEmber(0.55);
  return grp;
}

// ---------------------------------------------------------------- kulhad: unglazed clay cup with chai
function chaiCup() {
  const prof = [[0, -0.03], [0.022, -0.03], [0.024, -0.026], [0.03, 0.0], [0.034, 0.03], [0.036, 0.035], [0.033, 0.036], [0.031, 0.031], [0.027, 0.0], [0.02, -0.025], [0, -0.025]];
  const clay = std({ map: cvTex(64, 64, (g) => { g.fillStyle = '#a4552f'; g.fillRect(0, 0, 64, 64); for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '60,20,5' : '220,150,110'},${Math.random() * 0.25})`; g.fillRect(Math.random() * 64, Math.random() * 64, 2, 1); } for (let y = 0; y < 64; y += 6) { g.fillStyle = 'rgba(70,25,8,0.12)'; g.fillRect(0, y, 64, 1); } }), roughness: 0.95 });
  const chai = std({ color: 0xa8743f, roughness: 0.18, envMapIntensity: 0.9 });
  const cup = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 18);
  const tea = new THREE.CircleGeometry(0.03, 18).rotateX(-PI / 2).translate(0, 0.024, 0);
  const grp = assemble('chaiCup', [[clay, [cup]], [chai, [tea], { shadow: false }]],
    // fingers round the cup, rim up along the thumb side
    { bone: 'RightHand', position: [0.012, 0.06, 0.05], rotation: [0, 0, -PI / 2] },
    { mounts: { sip: { bone: 'RightHand', position: [0.012, 0.06, 0.05], rotation: [0.6, 0, -PI / 2] } } });
  // a little steam wisp (sprites, animate via userData.update)
  const steamMat = new THREE.SpriteMaterial({ map: cvTex(32, 32, (g) => { const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); }, false), transparent: true, depthWrite: false, opacity: 0.35 });
  const puffs = [0, 1, 2].map((i) => { const s = new THREE.Sprite(steamMat); s.name = 'steam'; s.position.set(0, 0.05 + i * 0.03, 0); s.scale.setScalar(0.03 + i * 0.015); grp.add(s); return s; });
  let t0 = 0;
  grp.userData.update = (dt) => { t0 += dt; puffs.forEach((s, i) => { const k = (t0 * 0.35 + i / 3) % 1; s.position.set(Math.sin(t0 + i) * 0.006, 0.04 + k * 0.09, 0); s.scale.setScalar(0.025 + k * 0.05); s.material.opacity = 0.32 * Math.sin(PI * k); }); };
  grp.userData.setSteam = (on) => { for (const s of puffs) s.visible = on; };
  return grp;
}

// ---------------------------------------------------------------- paanipuri: sal-leaf dona with puris
function paanipuriPlate() {
  const leafTex = cvTex(128, 128, (g, w, h) => {
    g.fillStyle = '#6c7a3a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) { g.strokeStyle = `rgba(${150 + i * 6},${140 + i * 4},70,0.55)`; g.lineWidth = 1.2; g.beginPath(); g.moveTo(w / 2, h / 2); g.lineTo(w / 2 + Math.cos(i * 0.7) * w, h / 2 + Math.sin(i * 0.7) * h); g.stroke(); }
    for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(${Math.random() < 0.6 ? '90,70,30' : '170,170,90'},${Math.random() * 0.18})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  });
  const leaf = std({ map: leafTex, roughness: 0.75, side: THREE.DoubleSide });
  const puriTex = cvTex(64, 64, (g) => { g.fillStyle = '#d9a34e'; g.fillRect(0, 0, 64, 64); for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '150,80,20' : '245,210,140'},${Math.random() * 0.45})`; g.beginPath(); g.arc(Math.random() * 64, Math.random() * 64, 1 + Math.random() * 3, 0, PI * 2); g.fill(); } });
  const puri = std({ map: puriTex, roughness: 0.55 });
  const pani = std({ color: 0x5f6e2a, roughness: 0.1, transparent: true, opacity: 0.9 });
  // dona: shallow bowl with a pleated (wavy) rim
  const prof = []; for (let i = 0; i <= 8; i++) { const t = i / 8; prof.push(new THREE.Vector2(0.008 + t * 0.07, -0.012 + t * t * 0.03)); }
  const dona = new THREE.LatheGeometry(prof, 24);
  { const p = dona.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), r = Math.hypot(p.getX(i), p.getZ(i)); p.setY(i, p.getY(i) + Math.sin(a * 9) * 0.003 * r / 0.078); } dona.computeVertexNormals(); }
  const puris = [];
  const spots = [[0, 0], [0.032, 0.012], [-0.03, 0.016], [0.006, -0.034], [-0.012, 0.036]];
  spots.forEach(([x, z], i) => {
    const s = new THREE.SphereGeometry(0.018, 14, 10, 0, PI * 2, i === 0 ? 0.6 : 0, PI); s.scale(1, 0.78, 1);
    puris.push(s.translate(x, 0.008 + (i === 0 ? 0.004 : 0), z));
  });
  const fill = [new THREE.CircleGeometry(0.009, 10).rotateX(-PI / 2).translate(0, 0.024, 0)];   // the cracked one, filled with pani
  return assemble('paanipuriPlate', [[leaf, [dona]], [puri, puris], [pani, fill, { shadow: false }]],
    // held flat on the left palm
    { bone: 'LeftHand', position: [0, 0.06, 0.05], rotation: [PI / 2, 0, 0] },
    { mounts: { right: { bone: 'RightHand', position: [0, 0.06, 0.05], rotation: [PI / 2, 0, 0] } } });
}

// ---------------------------------------------------------------- helmet: open-face (ISI) with peak
function helmet() {
  const shellMat = std({ color: 0x1a1a1c, roughness: 0.25, metalness: 0.2, envMapIntensity: 1 });
  const pad = std({ color: 0x3a2f28, roughness: 0.9 });
  const strap = std({ color: 0x222222, roughness: 0.8 });
  const R = 0.142;
  const shell = new THREE.SphereGeometry(R, 28, 16, 0, PI * 2, 0, PI * 0.58); shell.scale(0.92, 1, 1.08);
  // cut-out at the face: push the front lower part up so it reads as an open-face shell
  { const p = shell.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i), y = p.getY(i); if (z > 0.06 && y < 0.04) p.setY(i, Math.max(y, 0.04 - (0.11 - z) * 0.2)); } shell.computeVertexNormals(); }
  const inner = new THREE.SphereGeometry(R * 0.93, 20, 10, 0, PI * 2, 0, PI * 0.56).scale(0.92, 1, 1.08); inner.index && inner.index.array.reverse();
  const peak = new THREE.SphereGeometry(R * 1.05, 18, 4, -PI * 0.28, PI * 0.56, PI * 0.47, PI * 0.06).scale(0.92, 1, 1.25).rotateY(PI / 2).translate(0, 0.0, 0.0);
  const straps = [-1, 1].map((s) => tube([[s * 0.118, -0.02, 0.0], [s * 0.1, -0.09, 0.03], [s * 0.04, -0.14, 0.06], [0, -0.15, 0.065]], 0.006));
  const stripe = new THREE.SphereGeometry(R * 1.005, 28, 8, PI / 2 - 0.12, 0.24, 0.05, PI * 0.5).scale(0.92, 1, 1.08);
  const white = std({ color: 0xd8d8d0, roughness: 0.4 });
  return assemble('helmet', [[shellMat, [shell, peak]], [pad, [inner]], [strap, straps], [white, [stripe]]],
    { bone: 'Head', position: [0, 0.085, 0.005], rotation: [0, 0, 0] },
    { mounts: { hand: { bone: 'RightHand', position: [0, 0.12, 0.1], rotation: [PI / 2, 0, 0] } } });
}

const MAKERS = { goggles, suitcase, duffel, phone, cigarette, chaiCup, paanipuriPlate, helmet };
export function makeProp(name) {
  const f = MAKERS[name];
  if (!f) throw new Error('[props] unknown prop ' + name);
  const o = f();
  o.traverse((m) => { if (m.isMesh) m.frustumCulled = true; });
  return o;
}
export default makeProp;
