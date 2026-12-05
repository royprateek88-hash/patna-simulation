// Marine Drive chowpati (agent digha2): the evening food street of the real JP Ganga Path at Digha.
// Long rows of thelas and stalls along the promenade railing (litti-chokha, golgappa, chaat, momos, kulhad /
// tadka chai, bhutta, chowmein, ice-cream and matka-kulfi carts, ganna juice, nariyal pani, sattu, jhal muri,
// toys and balloons), tarps and umbrellas, hand-painted Hindi / English boards, plastic chairs and tables in
// seating bays, warm bulb strings that come on with the thelas (ENV via waveMaterial), kids' battery jeeps,
// dustbins and an "I love Patna" selfie point; a beach chowpati with kids' rides on the Digha bank.
// Everything is instanced and streamed by distance, with a one-box far LOD.
//
// Stall frame (local): +x = back of the stall (railing / keeper side), -x = front (customers), z = along the
// row, y = 0 on the ground. A stall's yaw `th` maps local +x onto a world direction (three.js rotation.y).
//
//   layoutChowpati(W, prom, F, ctx)  -> { stalls, chairs, extras }   (real map: where everything goes)
//   buildChowpati(scene, W, layout)  -> draws it (real and compact map)
//   compactChowpati(scene, W, opts)  -> the compact map's market bays, filled in the same style
import * as THREE from 'three';
import { box, cyl, paint, merge, rng, tintPatch } from '../geo.js';
import { lightPool } from '../tex.js';
import { waveMaterial } from '../env/city-life.js';

// ---------------------------------------------------------------- stall kit
const P = (g, col, t = 0) => paint(g, col, { tint: t });
const R0 = rng(7711);
const pickR = (R, l) => l[(R() * l.length) | 0];
const WOOD = 0x7a5232, WOOD2 = 0x5e3d24, STEEL = 0xb9bdc0, IRON = 0x2a2a2c, BAMBOO = 0x9c8458, RUBBER = 0x1c1c1c;

function wheel(x, y, z, r, w = 0.06) { return [P(cyl(r, r, w, 10, x, y, z, 'x'), RUBBER), P(cyl(r * 0.3, r * 0.3, w + 0.02, 6, x, y, z, 'x'), 0x8a8a8a)]; }
function legs(w, d, h, x0, z0, col, t = 0.05) {
  const o = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) o.push(P(box(t, h, t, x0 + sx * (w / 2 - t), h / 2, z0 + sz * (d / 2 - t)), col));
  return o;
}
// sagging tarp over four bamboo poles; front edge lower (rain runs off to the customers' side)
function tarp(x0, x1, z0, z1, yBack, yFront, sag = 0.12) {
  const g = new THREE.PlaneGeometry(1, 1, 6, 6).rotateX(-Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, v = p.getZ(i) + 0.5;    // u: x0 -> x1, v: z0 -> z1
    const x = x0 + (x1 - x0) * u, z = z0 + (z1 - z0) * v;
    const y = yFront + (yBack - yFront) * u - sag * Math.sin(Math.PI * u) * Math.sin(Math.PI * v) + Math.sin(v * 17 + u * 3) * 0.012;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  const out = [P(g, 0xffffff, 1)];
  // scalloped valance on the front edge
  out.push(P(box(0.02, 0.2, z1 - z0, x0, yFront - 0.08, (z0 + z1) / 2), 0xffffff, 1));
  for (const [x, y] of [[x0 + 0.05, yFront], [x1 - 0.05, yBack]]) for (const z of [z0 + 0.05, z1 - 0.05]) out.push(P(cyl(0.03, 0.035, y, 5, x, y / 2, z), BAMBOO));
  return out;
}
function umbrella(x, z, h, r, striped = false) {
  const o = [P(cyl(0.022, 0.022, h, 5, x, h / 2, z), 0x6a6a6a)];
  const c = new THREE.ConeGeometry(r, 0.42, 8, 1, true).translate(x, h + 0.05, z);
  if (!striped) o.push(P(c, 0xffffff, 1));
  else {   // alternate panels white / tint
    const g = c.toNonIndexed(), n = g.attributes.position.count, col = new Float32Array(n * 3), tint = new Float32Array(n);
    for (let i = 0; i < n; i++) { const panel = Math.floor(i / 6) % 2; col.set(panel ? [0.95, 0.94, 0.9] : [1, 1, 1], i * 3); tint[i] = panel ? 0 : 1; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('tint', new THREE.BufferAttribute(tint, 1)); g.deleteAttribute('uv');
    o.push(g);
  }
  return o;
}
function handcart(len = 2.2, w = 1.0, top = 0.82, col = WOOD) {   // wooden thela on two cycle wheels and a prop leg
  const o = [P(box(w, 0.1, len, -0.25, top, 0), col), P(box(w + 0.04, 0.12, 0.05, -0.25, top + 0.1, len / 2), WOOD2), P(box(w + 0.04, 0.12, 0.05, -0.25, top + 0.1, -len / 2), WOOD2)];
  o.push(P(box(0.05, 0.12, len, -0.25 - w / 2, top + 0.1, 0), WOOD2), P(box(0.05, 0.12, len, -0.25 + w / 2, top + 0.1, 0), WOOD2));
  o.push(...wheel(-0.25 - w / 2 - 0.05, 0.36, 0.25, 0.36, 0.05), ...wheel(-0.25 + w / 2 + 0.05, 0.36, 0.25, 0.36, 0.05));
  o.push(P(box(w - 0.1, 0.05, 0.05, -0.25, 0.36, 0.25), IRON));
  o.push(P(box(0.05, top, 0.05, -0.25 - w / 2 + 0.06, top / 2, -len / 2 + 0.1), WOOD2), P(box(0.05, top, 0.05, -0.25 + w / 2 - 0.06, top / 2, -len / 2 + 0.1), WOOD2));
  for (const sx of [-1, 1]) o.push(P(cyl(0.025, 0.025, 0.6, 5, -0.25 + sx * (w / 2 - 0.1), top - 0.05, len / 2 + 0.3, 'z'), WOOD2));
  return o;
}
function steelPots(x, y, z0, n, r = 0.11, dz = 0.26) { const o = []; for (let k = 0; k < n; k++) o.push(P(cyl(r, r * 0.9, r * 1.4, 9, x, y + r * 0.7, z0 + k * dz), STEEL)); return o; }
function stool(x, z) { return [P(cyl(0.16, 0.16, 0.04, 8, x, 0.42, z), 0x2050c0), ...legs(0.26, 0.26, 0.4, x, z, 0x2050c0, 0.03)]; }
function gasCyl(x, z) { return [P(cyl(0.15, 0.15, 0.55, 10, x, 0.3, z), 0xb3241f), P(cyl(0.05, 0.05, 0.08, 6, x, 0.62, z), 0x666666)]; }

// each type: geo, board [x, y, z, w, h], bulbs [x, y, z] (centre of a 2.4 m string along z), labels (atlas rows)
const KIT = {
  litti() {
    const o = handcart(2.1, 1.0, 0.8);
    o.push(P(cyl(0.32, 0.24, 0.32, 10, -0.3, 1.02, -0.45), IRON), P(cyl(0.29, 0.29, 0.04, 10, -0.3, 1.19, -0.45), 0x7a2e12));   // sigri with coals
    o.push(P(cyl(0.34, 0.34, 0.03, 12, -0.3, 0.9, 0.35), STEEL));
    for (let k = 0; k < 16; k++) o.push(P(new THREE.IcosahedronGeometry(0.055, 0).translate(-0.3 + Math.cos(k * 2.4) * 0.03 * (k % 5), 0.95 + (k > 9 ? 0.06 : 0), 0.35 + Math.sin(k * 2.4) * 0.04 * (k % 6)), 0x8a5a2a));
    o.push(P(cyl(0.16, 0.12, 0.14, 8, -0.6, 0.94, 0.75), 0x6a7a3a), P(cyl(0.12, 0.12, 0.12, 8, 0.0, 0.93, 0.8), 0xb08a3a));   // chokha, chutney
    o.push(...tarp(-1.05, 0.75, -1.35, 1.35, 2.45, 2.15), ...stool(0.55, -0.4));
    return { geo: o, board: [-1.07, 1.88, 0, 1.6, 0.42], bulbs: [-1.0, 2.05, 0], labels: ['litti', 'litti2'], steam: [-0.3, 1.3, -0.45] };
  },
  golgappa() {
    const o = [P(box(0.8, 0.6, 1.5, -0.3, 0.55, 0), 0x3d7fb8), P(box(0.84, 0.04, 1.54, -0.3, 0.87, 0), STEEL)];
    for (const z of [-0.5, 0.5]) o.push(...wheel(-0.3, 0.17, z, 0.17).map((g) => g));
    o.push(P(box(0.7, 0.45, 1.2, -0.3, 1.13, 0.05), 0xcfe3e6));   // glass box (pale)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) o.push(P(box(0.03, 0.47, 0.03, -0.3 + sx * 0.35, 1.13, 0.05 + sz * 0.6), STEEL));
    o.push(P(box(0.6, 0.25, 1.1, -0.3, 1.0, 0.05), 0xd9b25a));   // puris inside
    o.push(P(new THREE.SphereGeometry(0.2, 10, 8).scale(1, 1.1, 1).translate(-0.35, 1.0, -0.7), 0x9c4a26));   // matka of pani
    o.push(P(cyl(0.1, 0.08, 0.12, 8, -0.6, 0.95, -0.55), STEEL), ...steelPots(-0.6, 0.89, 0.65, 2, 0.08, 0.2));
    o.push(...umbrella(0.15, 0, 2.5, 1.45, true), ...gasCyl(0.35, 0.55));
    return { geo: o, board: [-0.72, 0.58, 0, 1.3, 0.34], bulbs: [-0.9, 2.15, 0], labels: ['golgappa', 'puchka'], short: true };
  },
  chaat() {
    const o = [P(box(0.9, 0.85, 2.0, -0.3, 0.43, 0), STEEL), P(box(0.94, 0.04, 2.04, -0.3, 0.87, 0), 0xd5d8da)];
    o.push(P(cyl(0.36, 0.36, 0.03, 14, -0.3, 0.92, -0.45), IRON), ...steelPots(-0.5, 0.89, 0.1, 4, 0.1, 0.24), ...steelPots(-0.1, 0.89, 0.25, 3, 0.09, 0.24));
    for (let k = 0; k < 10; k++) o.push(P(cyl(0.06, 0.04, 0.03, 6, -0.62, 0.9 + k * 0.03, 0.85), 0x3a7a2a));   // leaf-bowl stack
    o.push(...tarp(-1.0, 0.75, -1.3, 1.3, 2.45, 2.15), ...gasCyl(0.45, -0.6));
    return { geo: o, board: [-1.02, 1.88, 0, 1.6, 0.42], bulbs: [-0.95, 2.05, 0], labels: ['chaat', 'tikki'] };
  },
  momos() {
    const o = [P(box(0.85, 0.75, 1.7, -0.3, 0.38, 0), 0xa52a2a), P(box(0.87, 0.02, 1.72, -0.3, 0.76, 0), 0xb83a2a)];
    o.push(P(box(0.4, 0.12, 0.4, -0.3, 0.83, -0.45), IRON));
    for (let k = 0; k < 4; k++) o.push(P(cyl(0.21, 0.21, 0.12, 12, -0.3, 0.95 + k * 0.125, -0.45), k === 3 ? 0xd0d3d5 : STEEL));
    o.push(P(box(0.5, 0.06, 0.5, -0.35, 0.79, 0.35), 0xe8e4da));
    for (let k = 0; k < 12; k++) o.push(P(new THREE.SphereGeometry(0.035, 6, 4).scale(1, 0.7, 1).translate(-0.5 + (k % 4) * 0.1, 0.84, 0.2 + ((k / 4) | 0) * 0.12), 0xf2ece0));
    o.push(P(cyl(0.05, 0.05, 0.16, 6, -0.6, 0.85, 0.7), 0xc0201a), ...gasCyl(0.35, -0.5), ...tarp(-1.0, 0.75, -1.25, 1.25, 2.4, 2.1));
    return { geo: o, board: [-1.02, 1.84, 0, 1.55, 0.4], bulbs: [-0.95, 2.0, 0], labels: ['momos', 'momos2'], steam: [-0.3, 1.5, -0.45] };
  },
  chai() {
    const o = [P(box(0.7, 0.05, 1.3, -0.3, 0.8, 0), WOOD), ...legs(0.7, 1.3, 0.78, -0.3, 0, WOOD2)];
    o.push(P(cyl(0.16, 0.18, 0.12, 10, -0.3, 0.89, -0.35), IRON), P(cyl(0.12, 0.15, 0.24, 10, -0.3, 1.07, -0.35), 0xb8bcc0), P(cyl(0.03, 0.02, 0.15, 5, -0.48, 1.12, -0.35, 'x'), 0xb8bcc0));
    for (let s = 0; s < 3; s++) for (let k = 0; k < 6; k++) o.push(P(cyl(0.045, 0.035, 0.08, 6, -0.45 + s * 0.11, 0.87 + k * 0.07, 0.25), 0xa0522d));   // kulhad stacks
    for (let k = 0; k < 3; k++) o.push(P(cyl(0.07, 0.07, 0.2, 8, -0.15, 0.93, 0.15 + k * 0.17), [0xe9b24a, 0xd9852b, 0xf1e0a8][k]));
    o.push(...umbrella(0.05, 0.1, 2.4, 1.35, true), ...stool(0.45, 0.4), P(box(1.2, 0.05, 0.3, -1.25, 0.42, 0), WOOD), ...legs(1.2, 0.3, 0.4, -1.25, 0, WOOD2, 0.04));
    return { geo: o, board: [-0.67, 0.55, 0, 1.25, 0.32], bulbs: [-0.85, 2.05, 0], labels: ['chai', 'tadka', 'kulhad'], short: true, steam: [-0.3, 1.25, -0.35] };
  },
  bhutta() {
    const o = [P(cyl(0.26, 0.2, 0.18, 10, -0.35, 0.68, -0.2), IRON), P(cyl(0.24, 0.24, 0.03, 10, -0.35, 0.77, -0.2), 0x8a3414)];
    for (let k = 0; k < 3; k++) { const a = k * 2.1; o.push(P(cyl(0.02, 0.02, 0.62, 4, -0.35 + Math.cos(a) * 0.18, 0.3, -0.2 + Math.sin(a) * 0.18), IRON)); }
    for (let k = 0; k < 4; k++) o.push(P(cyl(0.035, 0.03, 0.2, 6, -0.42 + k * 0.05, 0.81, -0.2, 'z'), 0xd9a72a));
    o.push(P(cyl(0.3, 0.24, 0.3, 10, -0.35, 0.15, 0.45), 0x8a6a3a));
    for (let k = 0; k < 14; k++) o.push(P(cyl(0.035, 0.03, 0.22, 5, -0.35 + Math.cos(k * 2.3) * 0.15, 0.33, 0.45 + Math.sin(k * 2.3) * 0.15, k % 2 ? 'x' : 'z'), k % 3 ? 0x8ab04a : 0xe3c24a));
    o.push(...stool(0.2, -0.1), ...umbrella(0.3, 0.2, 2.2, 1.1));
    return { geo: o, board: [-0.6, 0.35, 0.45, 0.8, 0.24], bulbs: [-0.7, 1.9, 0], labels: ['bhutta'], short: true, steam: [-0.35, 0.95, -0.2] };
  },
  chowmein() {
    const o = [P(box(1.0, 0.95, 2.3, -0.25, 0.48, 0), 0xa9adb0), P(box(1.04, 0.04, 2.34, -0.25, 0.97, 0), 0xc8cbcd)];
    o.push(P(cyl(0.38, 0.22, 0.16, 14, -0.25, 1.07, -0.5), IRON), P(cyl(0.2, 0.2, 0.08, 10, -0.25, 0.99, -0.5), 0x222222));
    o.push(...steelPots(-0.55, 0.99, 0.15, 4, 0.09, 0.22), P(box(0.3, 0.06, 0.5, 0.0, 1.02, 0.55), 0xe8c070));
    for (const sz of [-1, 1]) o.push(P(box(0.05, 2.4, 0.05, 0.2, 1.2, sz * 1.15), IRON), P(box(0.05, 1.5, 0.05, -0.7, 1.65, sz * 1.15), IRON));
    o.push(P(box(1.1, 0.04, 2.5, -0.25, 2.42, 0).rotateZ(0), 0xffffff, 1), P(box(0.04, 0.5, 2.5, -0.78, 2.2, 0), 0xffffff, 1));
    o.push(...gasCyl(0.3, 0.7));
    return { geo: o, board: [-0.82, 2.2, 0, 2.3, 0.46], bulbs: [-0.8, 1.9, 0], labels: ['chowmein', 'fastfood', 'eggroll'], steam: [-0.25, 1.3, -0.5] };
  },
  icecream() {
    const o = [P(box(0.8, 0.7, 1.0, -0.3, 0.85, 0.2), 0xf2f2ee), P(box(0.82, 0.12, 1.02, -0.3, 0.62, 0.2), 0xc0201a), P(box(0.82, 0.05, 1.02, -0.3, 1.22, 0.2), 0xd8d8d4)];
    o.push(...wheel(-0.3, 0.3, -0.75, 0.3, 0.05), ...wheel(-0.75, 0.3, 0.3, 0.3, 0.05), ...wheel(0.15, 0.3, 0.3, 0.3, 0.05));
    o.push(P(box(0.05, 0.05, 1.0, -0.3, 0.55, -0.45), IRON), P(cyl(0.02, 0.02, 0.6, 5, -0.3, 0.85, -0.85), IRON), P(box(0.25, 0.05, 0.3, -0.3, 1.15, -0.85), 0x222222));
    o.push(...umbrella(-0.3, 0.3, 2.3, 1.0, true));
    return { geo: o, board: [-0.71, 0.88, 0.2, 0.95, 0.3], bulbs: [-0.75, 2.0, 0.2], labels: ['icecream'], short: true };
  },
  kulfi() {
    const o = handcart(1.6, 0.9, 0.78, 0xa83a2a);
    o.push(P(cyl(0.28, 0.24, 0.5, 12, -0.25, 1.12, -0.2), 0xb82a2a), P(cyl(0.29, 0.29, 0.06, 12, -0.25, 1.4, -0.2), 0xe8e0d0));   // the matka wrapped in red cloth
    o.push(P(cyl(0.1, 0.1, 0.1, 8, -0.25, 0.9, 0.45), STEEL), ...umbrella(-0.25, 0.1, 2.3, 1.0));
    return { geo: o, board: [-0.73, 1.0, 0.0, 0.9, 0.28], bulbs: [-0.8, 2.0, 0], labels: ['kulfi'], short: true };
  },
  ganna() {
    const o = [P(box(0.8, 0.85, 1.4, -0.25, 0.43, -0.2), 0x2f7a3e), P(box(0.5, 0.45, 0.6, -0.25, 1.08, -0.4), 0x2f8a46)];
    o.push(P(cyl(0.42, 0.42, 0.06, 16, 0.2, 1.1, -0.4, 'x'), 0x2f8a46), P(cyl(0.08, 0.08, 0.1, 8, 0.2, 1.1, -0.4, 'x'), STEEL));   // flywheel
    for (let k = 0; k < 3; k++) o.push(P(new THREE.SphereGeometry(0.05, 6, 5).translate(-0.4 + k * 0.15, 1.38, -0.4), 0xd9b23a));   // bells
    o.push(P(cyl(0.1, 0.09, 0.22, 8, -0.5, 0.97, 0.25), STEEL), ...wheel(-0.25, 0.15, -0.8, 0.15), ...wheel(-0.25, 0.15, 0.4, 0.15));
    for (let k = 0; k < 18; k++) { const g = cyl(0.025, 0.025, 2.1, 5, 0, 1.05, 0); g.rotateX((k % 5 - 2) * 0.05); g.rotateZ(-0.12 - (k % 3) * 0.03); g.translate(0.55 + (k % 4) * 0.05, 0, 0.55 + ((k / 4) | 0) * 0.06); o.push(P(g, k % 4 ? 0x8a7a3a : 0x6a5a2a)); }
    o.push(...tarp(-0.95, 0.8, -1.2, 1.2, 2.5, 2.2));
    return { geo: o, board: [-0.67, 0.45, -0.2, 1.2, 0.34], bulbs: [-0.9, 2.1, 0], labels: ['ganna', 'sattu'] };
  },
  coconut() {
    const o = handcart(1.8, 0.95, 0.78, WOOD);
    for (let k = 0; k < 26; k++) { const r = 0.11 + (k % 3) * 0.01; o.push(P(new THREE.IcosahedronGeometry(r, 1).scale(1, 1.15, 1).translate(-0.55 + (k % 4) * 0.2, 0.95 + (k > 15 ? 0.17 : 0) + (k > 23 ? 0.15 : 0), -0.6 + ((k % 13) / 13) * 1.2), k % 5 ? 0x5a8a2a : 0x7a9a3a)); }
    o.push(P(box(0.04, 0.02, 0.35, -0.6, 0.9, 0.85), 0x9a9a9a), ...umbrella(0.3, 0.6, 2.3, 1.2));
    return { geo: o, board: [-0.77, 0.7, 0, 1.1, 0.3], bulbs: [-0.8, 2.0, 0], labels: ['coconut', 'jhalmuri'], short: true };
  },
  toys() {
    const o = [P(box(0.8, 0.05, 1.6, -0.3, 0.75, 0), 0xe0dccf), ...legs(0.8, 1.6, 0.73, -0.3, 0, IRON, 0.03)];
    const C = [0xe0302a, 0x2a6ae0, 0xf2c21e, 0x2aa04a, 0xe06ab0, 0xf07a1a];
    for (let k = 0; k < 14; k++) o.push(P(box(0.14, 0.1 + (k % 3) * 0.05, 0.14, -0.55 + (k % 4) * 0.16, 0.83, -0.65 + ((k / 4) | 0) * 0.36), C[k % 6]));
    // pinwheels on a bamboo staff
    o.push(P(cyl(0.025, 0.025, 2.2, 5, 0.15, 1.1, 0.6), BAMBOO));
    for (let k = 0; k < 9; k++) { const y = 1.4 + (k % 3) * 0.3, a = k * 2.2; o.push(P(new THREE.CircleGeometry(0.12, 4).rotateY(-Math.PI / 2).translate(0.15 + Math.cos(a) * 0.12 - 0.05, y, 0.6 + Math.sin(a) * 0.18), C[k % 6])); }
    o.push(...umbrella(0.15, -0.2, 2.2, 1.1));
    return { geo: o, board: [-0.71, 0.6, 0, 1.1, 0.3], bulbs: [-0.75, 1.95, 0], labels: ['toys'], short: true };
  },
};
const FOOD = ['litti', 'golgappa', 'chaat', 'momos', 'chai', 'bhutta', 'chowmein', 'icecream', 'kulfi', 'ganna', 'coconut'];
const MIX = ['litti', 'litti', 'golgappa', 'golgappa', 'chaat', 'momos', 'momos', 'chai', 'chai', 'chai', 'bhutta', 'chowmein', 'chowmein', 'icecream', 'kulfi', 'ganna', 'coconut', 'toys', 'thela', 'thela'];

// props (local frame of each prop; +z = facing)
function chairGeo() {
  const o = [P(box(0.44, 0.04, 0.42, 0, 0.44, 0), 0xffffff, 1), P(box(0.44, 0.42, 0.04, 0, 0.66, -0.21).rotateX(0), 0xffffff, 1)];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) o.push(P(box(0.035, 0.44, 0.035, sx * 0.19, 0.22, sz * 0.18), 0xffffff, 1));
  return merge(o);
}
function tableGeo() { return merge([P(box(0.7, 0.03, 0.7, 0, 0.7, 0), 0xffffff, 1), ...legs(0.66, 0.66, 0.69, 0, 0, 0xffffff, 0.04).map((g) => (g.attributes.tint.array.fill(1), g))]); }
function binGeo() {
  return merge([P(cyl(0.2, 0.17, 0.6, 10, 0, 0.45, -0.24), 0x2a8a3a), P(cyl(0.2, 0.17, 0.6, 10, 0, 0.45, 0.24), 0x2a5ab0),
    P(box(0.04, 0.9, 0.04, 0, 0.45, -0.5), 0x555555), P(box(0.04, 0.9, 0.04, 0, 0.45, 0.5), 0x555555), P(box(0.03, 0.03, 1.0, 0, 0.72, 0), 0x555555)]);
}
function jeepGeo() {   // kids' battery jeep
  const o = [P(box(0.62, 0.32, 1.05, 0, 0.33, 0), 0xffffff, 1), P(box(0.56, 0.18, 0.4, 0, 0.55, -0.25), 0xffffff, 1), P(box(0.5, 0.25, 0.03, 0, 0.62, 0.1), 0x9ab8c8)];
  for (const sx of [-1, 1]) for (const sz of [-0.35, 0.35]) o.push(P(cyl(0.13, 0.13, 0.08, 10, sx * 0.31, 0.13, sz, 'x'), RUBBER));
  o.push(P(box(0.4, 0.06, 0.3, 0, 0.5, -0.08), 0x1a1a1a), P(cyl(0.08, 0.08, 0.02, 8, 0, 0.62, 0.0), 0x1a1a1a));
  return merge(o);
}
function balloonGeo() {   // balloon seller's staff
  const C = [0xe0302a, 0x2a6ae0, 0xf2c21e, 0x2aa04a, 0xe06ab0, 0xf0f0f0, 0xf07a1a, 0x9a3ad0];
  const o = [P(cyl(0.025, 0.03, 2.0, 5, 0, 1.0, 0), BAMBOO)];
  for (let k = 0; k < 22; k++) {
    const a = k * 2.4, r = 0.16 + (k % 4) * 0.06, y = 2.25 + (k % 5) * 0.13;
    o.push(P(new THREE.SphereGeometry(0.105, 9, 7).scale(1, 1.22, 1).translate(Math.cos(a) * r, y, Math.sin(a) * r), C[k % C.length]));
  }
  return merge(o);
}
function shootGeo() {   // balloon-shooting stall: board of balloons, a table with air guns
  const C = [0xe0302a, 0x2a6ae0, 0xf2c21e, 0x2aa04a, 0xe06ab0, 0xf0f0f0];
  const o = [P(box(0.08, 1.6, 2.4, 0.7, 1.2, 0), 0x2a2a6a), P(box(0.7, 0.05, 2.2, -0.6, 0.85, 0), WOOD), ...legs(0.7, 2.2, 0.83, -0.6, 0, WOOD2)];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 9; j++) o.push(P(new THREE.SphereGeometry(0.075, 6, 4).translate(0.63, 0.6 + i * 0.22, -1.0 + j * 0.25), C[(i * 3 + j) % 6]));
  for (let k = 0; k < 3; k++) o.push(P(box(0.6, 0.05, 0.05, -0.6, 0.9, -0.6 + k * 0.6), 0x3a2a1a));
  o.push(...tarp(-0.95, 0.75, -1.3, 1.3, 2.5, 2.2));
  return merge(o);
}
function trampolineGeo() {
  const o = [P(cyl(1.6, 1.6, 0.06, 20, 0, 0.55, 0), 0x1a3a8a), P(new THREE.TorusGeometry(1.65, 0.07, 5, 24).rotateX(Math.PI / 2).translate(0, 0.55, 0), 0xe0302a)];
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; o.push(P(cyl(0.03, 0.03, 2.3, 5, Math.cos(a) * 1.65, 1.15, Math.sin(a) * 1.65), 0x2a6ae0)); }
  o.push(P(new THREE.TorusGeometry(1.65, 0.03, 4, 24).rotateX(Math.PI / 2).translate(0, 2.3, 0), 0x2a6ae0));
  return merge(o);
}
function swingGeo() {   // small kids' merry-go-round
  const C = [0xe0302a, 0x2a6ae0, 0xf2c21e, 0x2aa04a, 0xe06ab0, 0xf07a1a];
  const o = [P(cyl(1.7, 1.7, 0.15, 18, 0, 0.08, 0), 0xb8b0a0), P(cyl(0.08, 0.08, 2.6, 8, 0, 1.3, 0), 0xc0c0c0), P(new THREE.ConeGeometry(1.9, 0.6, 12).translate(0, 2.85, 0), 0xffffff, 1)];
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2, x = Math.cos(a) * 1.3, z = Math.sin(a) * 1.3;
    o.push(P(cyl(0.02, 0.02, 2.4, 4, x, 1.4, z), 0xc0c0c0), P(box(0.35, 0.3, 0.55, x, 0.45, z, -a), C[k]));
  }
  return merge(o);
}
// the far LOD: a box and a tarp (tinted), and a stall-sized bulb strip
function farGeo() { return merge([P(box(0.9, 0.9, 2.0, -0.3, 0.45, 0), 0x8a6a4a), P(box(1.6, 0.05, 2.4, -0.2, 2.3, 0), 0xffffff, 1), P(box(0.05, 2.3, 0.05, -0.95, 1.15, 0), BAMBOO)]); }

// bulb string: 9 warm bulbs hanging on a catenary 2.4 m long, centred on the origin, along z
function bulbString() {
  const g = [];
  for (let k = 0; k < 9; k++) { const t = k / 8 - 0.5; g.push(new THREE.SphereGeometry(0.017, 6, 4).translate(0, -0.12 * (1 - 4 * t * t), t * 2.4)); }
  g.push(new THREE.SphereGeometry(0.035, 6, 4).scale(0.7, 1.3, 0.7).translate(0.45, -0.35, 0));   // the one bulb hanging under the canopy
  return merge(g.map((x) => x.toNonIndexed()).map((x) => (x.deleteAttribute('uv'), x)));
}

// ---------------------------------------------------------------- boards (one atlas, one draw call)
const BOARDS = {
  litti: ['लिट्टी चोखा', 'LITTI CHOKHA ₹30'], litti2: ['बिहारी लिट्टी', 'DESI GHEE LITTI'], golgappa: ['गोलगप्पा', 'GOLGAPPA ₹20'],
  puchka: ['पानी पूरी', 'PUCHKA'], chaat: ['चाट भंडार', 'CHAAT CORNER'], tikki: ['आलू टिक्की', 'TIKKI • PAPDI'],
  momos: ['मोमोज', 'VEG MOMOS ₹40'], momos2: ['मोमो', 'STEAM • FRY'], chai: ['चाय', 'CHAI ₹10'], tadka: ['तड़का चाय', 'TADKA DAHI CHAI'],
  kulhad: ['कुल्हड़ चाय', 'KULHAD CHAI ₹15'], bhutta: ['भुट्टा', 'BHUTTA'], chowmein: ['चाउमीन', 'CHOWMEIN • ROLL'],
  fastfood: ['फास्ट फूड', 'FAST FOOD'], eggroll: ['एग रोल', 'EGG ROLL ₹50'], icecream: ['आइसक्रीम', 'ICE CREAM'],
  kulfi: ['मटका कुल्फी', 'KULFI'], ganna: ['गन्ना जूस', 'GANNA JUICE ₹20'], sattu: ['सत्तू शरबत', 'SATTU SHARBAT'],
  coconut: ['नारियल पानी', 'NARIYAL PANI'], jhalmuri: ['झालमुड़ी', 'JHAL MURI'], toys: ['खिलौने', 'TOYS'],
  jeep: ['बच्चों की गाड़ी', 'KIDS RIDE ₹50'], shoot: ['निशानेबाजी', 'BALLOON SHOOT'], rides: ['झूला', 'JHULA ₹30'],
};
const KEYS = Object.keys(BOARDS), COLS = 4, ROWS = 8;
let atlas = null;
function boardAtlas() {
  if (atlas) return atlas;
  const cw = 512, ch = 128, c = document.createElement('canvas'); c.width = cw * COLS; c.height = ch * ROWS;
  const g = c.getContext('2d'), R = rng(404);
  const paints = [['#c8261c', '#ffe25a'], ['#f2c12e', '#9c1a12'], ['#1d4f9c', '#ffffff'], ['#f4efe2', '#c0201a'], ['#14703a', '#fff2a0'], ['#e8641e', '#ffffff'], ['#111111', '#ffd34a'], ['#7a1a5a', '#fff']];
  KEYS.forEach((k, i) => {
    const x = (i % COLS) * cw, y = Math.floor(i / COLS) * ch, [bg, fg] = paints[(i * 5 + 3) % paints.length];
    g.save(); g.beginPath(); g.rect(x, y, cw, ch); g.clip();
    g.fillStyle = bg; g.fillRect(x, y, cw, ch);
    // tin / flex weathering: streaks, specks, a darker edge
    for (let d = 0; d < 260; d++) { g.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,255,255'},${(R() * 0.07).toFixed(3)})`; g.fillRect(x + R() * cw, y + R() * ch, 1 + R() * 3, 1 + R() * 10); }
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 8; g.strokeRect(x + 4, y + 4, cw - 8, ch - 8);
    g.strokeStyle = fg; g.globalAlpha = 0.7; g.lineWidth = 3; g.strokeRect(x + 12, y + 12, cw - 24, ch - 24); g.globalAlpha = 1;
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.translate(x + cw / 2, y + ch / 2); g.rotate((R() - 0.5) * 0.03);
    g.font = 'bold 54px "Kohinoor Devanagari", "ITF Devanagari", "Devanagari MT", "Noto Sans Devanagari", sans-serif';
    g.fillText(BOARDS[k][0], 0, -18, cw - 40);
    g.font = 'bold 30px "Marker Felt", "Chalkboard SE", "Noteworthy", "Comic Sans MS", Arial, sans-serif';
    g.fillText(BOARDS[k][1], 0, 36, cw - 40);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  atlas = t; return t;
}
const cellOf = (key) => { const i = Math.max(0, KEYS.indexOf(key)); return [(i % COLS) / COLS, 1 - (Math.floor(i / COLS) + 1) / ROWS]; };

function selfieTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 320;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 1024, 320); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 190px "Arial Black", Arial, sans-serif';
  const parts = [['I', '#ffffff', 120], ['♥', '#e0202a', 290], ['PATNA', '#ffffff', 680]];
  for (const [s, col, x] of parts) { g.lineWidth = 14; g.strokeStyle = '#1a1a1a'; g.strokeText(s, x, 150); g.fillStyle = col; g.fillText(s, x, 150); }
  g.font = 'bold 54px Arial, sans-serif'; g.fillStyle = '#ffd34a'; g.fillText('MARINE DRIVE • मरीन ड्राइव', 512, 285);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// ---------------------------------------------------------------- streaming with a near / far band
// rows share one location list per set: the visibility test runs once per location
function lodStreamer(W) {
  if (W._chowStream) return W._chowStream;
  const sets = [], frustum = new THREE.Frustum(), proj = new THREE.Matrix4(), sphere = new THREE.Sphere();
  const last = new THREE.Vector3(Infinity, 0, Infinity), lastQ = new THREE.Quaternion();
  const api = {
    add(meshes, locs, near, far) {
      const batches = meshes.map((mesh) => {
        mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        const extra = Object.values(mesh.geometry.attributes).filter((a) => a.isInstancedBufferAttribute).map((a) => ({ a, src: a.array.slice(), n: a.itemSize }));
        return { mesh, m: mesh.instanceMatrix.array.slice(), c: mesh.instanceColor?.array.slice(), extra };
      });
      for (const b of batches) { b.mesh.count = 0; b.mesh.visible = false; }
      sets.push({ batches, locs, near, far }); last.set(Infinity, 0, Infinity);
    },
    update(camera, force = false) {
      if (!force && camera.position.distanceToSquared(last) < 4 && Math.abs(camera.quaternion.dot(lastQ)) > 0.9995) return;
      last.copy(camera.position); lastQ.copy(camera.quaternion);
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const cp = camera.position;
      for (const { batches, locs, near, far } of sets) {
        let n = 0;
        for (let i = 0; i < locs.length; i++) {
          const d2 = locs[i].distanceToSquared(cp);
          if (d2 > far * far || d2 < near * near) continue;
          sphere.center.copy(locs[i]); sphere.radius = 4;
          if (d2 > 30 * 30 && !frustum.intersectsSphere(sphere)) continue;
          for (const b of batches) {
            b.mesh.instanceMatrix.array.set(b.m.subarray(i * 16, i * 16 + 16), n * 16);
            if (b.c) b.mesh.instanceColor.array.set(b.c.subarray(i * 3, i * 3 + 3), n * 3);
            for (const e of b.extra) e.a.array.set(e.src.subarray(i * e.n, i * e.n + e.n), n * e.n);
          }
          n++;
        }
        for (const b of batches) {
          b.mesh.count = n; b.mesh.visible = n > 0; b.mesh.instanceMatrix.needsUpdate = true;
          if (b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true;
          for (const e of b.extra) e.a.needsUpdate = true;
        }
      }
    },
  };
  const up0 = W.updateScenery;
  W.updateScenery = (camera, dt) => { up0?.(camera, dt); api.update(camera); };
  W._chowStream = api;
  return api;
}

// ---------------------------------------------------------------- build
// layout.stalls: [{ x, y, z, th, model }] (model 'thela' = the GLB thela, drawn by patna.js installThelas)
// layout.chairs: [{ x, y, z, yaw, table? }]  layout.extras: [{ kind: 'bin'|'jeep'|'balloon'|'shoot'|'trampoline'|'swing'|'selfie', x, y, z, yaw }]
export function buildChowpati(scene, W, layout, quality = {}) {
  const S = lodStreamer(W), o = new THREE.Object3D(), m4 = new THREE.Matrix4(), col = new THREE.Color();
  const near = quality.low ? 110 : 190, far = quality.low ? 380 : 650;
  const bodyMat = tintPatch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide, emissive: 0xffc890, emissiveIntensity: 0 }), 'chowTint');
  { // at night the stalls are lit by their own bulbs: a faint warm fill in their own colours, only while open
    const tp = bodyMat.onBeforeCompile;
    bodyMat.onBeforeCompile = (sh, r) => { tp(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vColor;'); };
    waveMaterial(bodyMat, { thela: true });
    W.nightSet.push((n) => { bodyMat.emissiveIntensity = n * 0.1; });
  }
  const R = rng(2025);
  const CANOPY = [0x2a5fb8, 0x2a5fb8, 0xd8352a, 0xf0b81e, 0x2a9a52, 0xf07a1a, 0xece6d8, 0x8a3ad0, 0xd62f7a, 0x2aa0b0];   // blue tarpaulin most common
  const stalls = layout.stalls.filter((s) => s.model && s.model !== 'thela');
  const mat = (st) => { o.position.set(st.x, st.y, st.z); o.rotation.set(0, st.th, 0); o.scale.set(1, 1, 1); o.updateMatrix(); return o.matrix.clone(); };
  const locOf = (st, h = 1.2) => new THREE.Vector3(st.x, st.y + h, st.z);
  const kit = {};
  for (const st of stalls) st.M = mat(st);
  // ---- bodies per type ----
  for (const type of Object.keys(KIT)) {
    const list = stalls.filter((s) => s.model === type); if (!list.length) continue;
    const k = kit[type] ||= KIT[type](); if (!k.g) k.g = merge(k.geo);
    const im = new THREE.InstancedMesh(k.g, bodyMat, list.length);
    list.forEach((st, i) => { im.setMatrixAt(i, st.M); im.setColorAt(i, col.set(st.canopy ?? pickR(R, CANOPY)).multiplyScalar(0.8 + R() * 0.2)); });
    im.castShadow = true; im.receiveShadow = true; im.name = 'chowpati ' + type; scene.add(im);
    S.add([im], list.map((s) => locOf(s)), 0, near);
  }
  for (const type of Object.keys(KIT)) if (!kit[type]) kit[type] = KIT[type]();
  // ---- far LOD (all stalls incl. GLB thelas get none: those stream themselves) ----
  {
    const im = new THREE.InstancedMesh(farGeo(), bodyMat, stalls.length);
    stalls.forEach((st, i) => { im.setMatrixAt(i, st.M); im.setColorAt(i, col.set(pickR(R, CANOPY)).multiplyScalar(0.85)); });
    im.receiveShadow = true; scene.add(im); S.add([im], stalls.map((s) => locOf(s)), near, far);
  }
  // ---- boards ----
  const shared = [];
  {
    const tex = boardAtlas();
    const g = new THREE.PlaneGeometry(1, 1).rotateY(-Math.PI / 2);
    const cells = new Float32Array(stalls.length * 2);
    const boardMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0 });
    boardMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aCell;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv = vMapUv * vec2(${(1 / COLS).toFixed(5)}, ${(1 / ROWS).toFixed(5)}) + aCell;\n#endif\n#ifdef USE_EMISSIVEMAP\n vEmissiveMapUv = vEmissiveMapUv * vec2(${(1 / COLS).toFixed(5)}, ${(1 / ROWS).toFixed(5)}) + aCell;\n#endif`);
    };
    boardMat.customProgramCacheKey = () => 'chowBoard';
    waveMaterial(boardMat, { thela: true });
    W.nightSet.push((n) => { boardMat.emissiveIntensity = n * 0.32; });   // lit by the stall's own bulbs, not glowing
    const im = new THREE.InstancedMesh(g, boardMat, stalls.length);
    stalls.forEach((st, i) => {
      const k = kit[st.model], [bx, by, bz, bw, bh] = k.board;
      m4.compose(new THREE.Vector3(bx, by, bz), new THREE.Quaternion(), new THREE.Vector3(1, bh, bw));
      im.setMatrixAt(i, st.M.clone().multiply(m4));
      const c = cellOf(st.label || pickR(R, k.labels)); cells[i * 2] = c[0]; cells[i * 2 + 1] = c[1];
    });
    g.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 2));
    im.receiveShadow = true; im.name = 'chowpati boards'; scene.add(im);
    shared.push(im);
  }
  // ---- bulb strings + light pools (night, while the thelas are open) ----
  {
    const bulbMat = new THREE.MeshStandardMaterial({ color: 0xd9d2c4, emissive: 0xffd9a0, emissiveIntensity: 0.1, roughness: 0.4, vertexColors: false });
    bulbMat.onBeforeCompile = (sh) => {   // per-stall bulb colour: instanceColor tints the emission (mostly warm white, a few LED strings)
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\n totalEmissiveRadiance *= vColor;\n#endif');
    };
    bulbMat.customProgramCacheKey = () => 'chowBulb';
    waveMaterial(bulbMat, { thela: true });
    W.nightSet.push((n) => { bulbMat.emissiveIntensity = 0.1 + n * 4; });
    const im = new THREE.InstancedMesh(bulbString(), bulbMat, stalls.length);
    const LED = [0xff5a3a, 0x4aff7a, 0x5a8aff, 0xffd84a, 0xff6ad0];
    stalls.forEach((st, i) => {
      const [bx, by, bz] = kit[st.model].bulbs; m4.makeTranslation(bx, by, bz);
      im.setMatrixAt(i, st.M.clone().multiply(m4));
      im.setColorAt(i, R() < 0.2 ? col.set(pickR(R, LED)) : col.setRGB(1, 0.92 + R() * 0.08, 0.8 + R() * 0.15));
    });
    im.name = 'chowpati bulbs'; scene.add(im);
    shared.push(im);
    // a warm pool on the ground in front of each stall
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,214,160,1)'); gr.addColorStop(0.5, 'rgba(255,190,120,.3)'); gr.addColorStop(1, 'rgba(255,170,90,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    const pm = lightPool(new THREE.CanvasTexture(c), 0xffffff, 6, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    waveMaterial(pm, { thela: true });
    W.nightSet.push((n) => { pm.opacity = n; pm.visible = n > 0.03; });
    const pg = new THREE.PlaneGeometry(5.4, 5.4).rotateX(-Math.PI / 2);
    const pool = new THREE.InstancedMesh(pg, pm, stalls.length);
    stalls.forEach((st, i) => { m4.makeTranslation(-1.2, 0.012, 0); pool.setMatrixAt(i, st.M.clone().multiply(m4)); });
    pool.renderOrder = 2; pool.name = 'chowpati pools'; scene.add(pool);
    shared.push(pool);
    S.add(shared, stalls.map((s) => locOf(s)), 0, near);   // boards, bulbs and pools share one visibility test
    // point lights borrowed by main.js: one per ~4 stalls
    stalls.forEach((st, i) => { if (i % 4 === 0) { const p = new THREE.Vector3(-0.9, 2.0, 0).applyMatrix4(st.M); W.lampPos.push([p.x, p.y, p.z, 0.35]); } });
  }
  // ---- chairs and tables ----
  const chairs = layout.chairs || [];
  if (chairs.length) {
    const CH = [0xc8201c, 0xc8201c, 0x2050c0, 0xeeeeea, 0x2a8a3a, 0xe0b020];
    const seat = chairs.filter((c) => !c.table), tabs = chairs.filter((c) => c.table);
    for (const [list, geo] of [[seat, chairGeo()], [tabs, tableGeo()]]) {
      if (!list.length) continue;
      const im = new THREE.InstancedMesh(geo, bodyMat, list.length);
      list.forEach((c, i) => { o.position.set(c.x, c.y, c.z); o.rotation.set(0, c.yaw, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, col.set(c.col ?? pickR(R, CH))); });
      im.castShadow = true; im.receiveShadow = true; scene.add(im);
      S.add([im], list.map((c) => new THREE.Vector3(c.x, c.y + 0.5, c.z)), 0, near * 0.75);
    }
  }
  // ---- extras ----
  const GEO = { bin: binGeo, jeep: jeepGeo, balloon: balloonGeo, shoot: shootGeo, trampoline: trampolineGeo, swing: swingGeo };
  const JEEP = [0xd8202a, 0xf2c21e, 0x2a6ae0, 0x2aa04a, 0xf0f0f0, 0xe06ab0];
  for (const kind of Object.keys(GEO)) {
    const list = (layout.extras || []).filter((e) => e.kind === kind); if (!list.length) continue;
    const im = new THREE.InstancedMesh(GEO[kind](), bodyMat, list.length);
    list.forEach((e, i) => { o.position.set(e.x, e.y, e.z); o.rotation.set(0, e.yaw || 0, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, col.set(kind === 'jeep' ? pickR(R, JEEP) : pickR(R, CANOPY))); });
    im.castShadow = kind !== 'bin'; im.receiveShadow = true; scene.add(im);
    S.add([im], list.map((e) => new THREE.Vector3(e.x, e.y + 1, e.z)), 0, kind === 'balloon' || kind === 'swing' ? near * 1.3 : near);
  }
  // boards for the shooting stalls / rides (single meshes; few of them)
  for (const e of (layout.extras || []).filter((e) => e.label)) {
    const g = new THREE.PlaneGeometry(e.bw || 1.6, e.bh || 0.42).rotateY(-Math.PI / 2);
    const [u0, v0] = cellOf(e.label), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) / COLS, v0 + uv.getY(i) / ROWS);
    o.position.set(e.x, e.y, e.z); o.rotation.set(0, e.yaw || 0, 0); o.updateMatrix();
    g.applyMatrix4(m4.makeTranslation(...(e.bo || [-0.97, 2.0, 0])).premultiply(o.matrix));
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: boardAtlas(), roughness: 0.7 })); scene.add(mesh);
  }
  // ---- selfie point ----
  for (const e of (layout.extras || []).filter((e) => e.kind === 'selfie')) {
    o.position.set(e.x, e.y, e.z); o.rotation.set(0, e.yaw || 0, 0); o.updateMatrix();
    const frame = merge([P(box(0.5, 0.35, 6.4, 0, 0.17, 0), 0x77736d), P(box(0.08, 2.2, 0.1, 0.12, 1.25, -3.1), 0x333333), P(box(0.08, 2.2, 0.1, 0.12, 1.25, 3.1), 0x333333)]).applyMatrix4(o.matrix);
    scene.add(Object.assign(new THREE.Mesh(frame, bodyMat), { castShadow: true, receiveShadow: true }));
    const t = selfieTexture();
    const sm = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.5, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0 });
    waveMaterial(sm); W.nightSet.push((n) => { sm.emissiveIntensity = n * 0.55; });
    const pg = new THREE.PlaneGeometry(6.2, 1.94).rotateY(-Math.PI / 2).translate(0.1, 1.35, 0).applyMatrix4(o.matrix);
    scene.add(Object.assign(new THREE.Mesh(pg, sm), { castShadow: true, name: 'chowpati selfie' }));
    // little bulbs outlining it
    const bulbs = [];
    for (let k = 0; k <= 30; k++) for (const y of [0.4, 2.35]) bulbs.push(new THREE.SphereGeometry(0.03, 5, 3).translate(0.05, y, -3.1 + k * 6.2 / 30).toNonIndexed());
    const bg = merge(bulbs.map((b) => (b.deleteAttribute('uv'), b))).applyMatrix4(o.matrix);
    const bm = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe0b0, emissiveIntensity: 0.1 });
    waveMaterial(bm); W.nightSet.push((n) => { bm.emissiveIntensity = 0.1 + n * 4; });
    scene.add(new THREE.Mesh(bg, bm));
    W.addOBB(e.x, e.z, 0.35, 3.2, e.yaw || 0);
  }
  S.update({ position: new THREE.Vector3(1e9, 0, 1e9), quaternion: new THREE.Quaternion(), updateMatrixWorld() {}, projectionMatrix: new THREE.Matrix4(), matrixWorldInverse: new THREE.Matrix4() }, true);
  return { kit };
}

// keeper / customer positions of a stall in world space (crowd)
export const stallLocal = (st, lx, lz) => ({ x: st.x + lx * Math.cos(st.th) + lz * Math.sin(st.th), z: st.z - lx * Math.sin(st.th) + lz * Math.cos(st.th) });
const yawX = (dx, dz) => Math.atan2(-dz, dx);

// ---------------------------------------------------------------- real-map layout
// density along the drive (s = metres from Digha): the chowpati proper Digha -> LCT Ghat, tapering after
export function chowDensity(s) {
  if (s < 120) return 0;
  if (s < 1850) return 1;
  if (s < 5550) return 0.88;
  if (s < 6700) return 0.88 - 0.76 * (s - 5550) / 1150;
  return 0.08;
}
// ctx: { R, rr, PU0, PU1, PY, LEDGE, spawnS, bands, bandU, blocked }
export function layoutChowpati(W, prom, F, ctx) {
  const { PU0, PU1, PY, LEDGE } = ctx, R = rng(5309), rr = (a, b) => a + R() * (b - a);
  const stalls = [], chairs = [], extras = [];
  const BACK = PU1 - LEDGE - 0.12;              // stall back edge, just off the railing ledge
  const UC = BACK - 0.9;                       // stall centre
  const near = (list, s, d) => list.some((q) => Math.abs(q.s - s) < d);
  const free = (s, half) => prom.runAt(s - half) && prom.runAt(s + half) && prom.runAt(s) && !prom.inOpen(s, half + 1.2)
    && !near(prom.lamps, s, half + 0.35) && !near(prom.planters, s, half + 1.6) && !near(prom.benches, s, half + 1.0);
  const addStall = (s, model, half) => {
    const p = F.at(s, UC);
    const st = { x: p.x, z: p.z, y: PY, th: yawX(p.nx, p.nz), s, u: UC, face: p.yaw, kind: 'prom', model, chow: true, half, noBikes: R() > 0.22 };
    st.label = model === 'thela' ? pickR(R, THELA_LABELS) : pickR(R, (kitCache[model] ||= KIT[model]()).labels);
    stalls.push(st); return st;
  };
  const selfieS = 770;
  for (const run of prom.runs) {
    let s = Math.max(run.s0 + 6, 140);
    let lastFood = null, sinceBay = 0, sinceJeep = 60, sinceBin = 0;
    while (s < run.s1 - 6) {
      const d = chowDensity(s);
      if (Math.abs(s - selfieS) < 5) { s = selfieS + 5; continue; }
      if (d <= 0 || R() > d) { s += rr(2.5, 6); continue; }
      // something other than a stall now and then: a seating bay, kids' jeeps, a bin
      if (lastFood && sinceBay > rr(14, 30) && d > 0.5 && free(s + 2.6, 2.6)) {
        const c = s + 2.6;
        for (let t = 0; t < 2; t++) {
          const ts = c - 1.25 + t * 2.5, tu = BACK - 1.0, tp = F.at(ts, tu), ty = Math.atan2(tp.tx, tp.tz);
          chairs.push({ x: tp.x, y: PY, z: tp.z, yaw: ty, table: true, s: ts });
          for (const [ds, du, yy] of [[-0.62, 0, Math.PI / 2], [0.62, 0, -Math.PI / 2], [0, -0.62, 0], [0, 0.62, Math.PI]]) {
            if (du > 0 && R() < 0.5) continue;
            const q = F.at(ts + ds, tu + du);
            chairs.push({ x: q.x, y: PY, z: q.z, yaw: ty + yy + rr(-0.25, 0.25), s: ts + ds, u: tu + du, face: Math.atan2(tp.x - q.x, tp.z - q.z), seat: true });
          }
        }
        { const q = F.at(c, BACK - 1.0); W.addOBB(q.x, q.z, 0.6, 2.2, yawX(q.nx, q.nz)); }
        sinceBay = 0; s += 5.6; continue;
      }
      if (sinceJeep > rr(140, 220) && d > 0.7 && free(s + 2.2, 2.2)) {
        for (let k = 0; k < 3; k++) { const q = F.at(s + 0.8 + k * 1.3, BACK - 0.75 + (k % 2) * 0.15); extras.push({ kind: 'jeep', x: q.x, y: PY, z: q.z, yaw: Math.atan2(-q.nx, -q.nz) + rr(-0.3, 0.3) }); }
        const q = F.at(s + 2.2, BACK - 0.1);
        extras.push({ kind: 'jeepBoard', x: q.x, y: PY, z: q.z, yaw: yawX(q.nx, q.nz), label: 'jeep', bo: [0, 1.1, 0], bw: 1.2, bh: 0.32 });
        sinceJeep = 0; s += 4.6; continue;
      }
      if (sinceBin > 35 && free(s + 0.6, 0.6)) {
        const q = F.at(s + 0.6, BACK - 0.3); extras.push({ kind: 'bin', x: q.x, y: PY, z: q.z, yaw: yawX(q.nx, q.nz) });
        W.addOBB(q.x, q.z, 0.25, 0.55, yawX(q.nx, q.nz)); sinceBin = 0; s += 1.4; continue;
      }
      const model = pickR(R, MIX), k = model === 'thela' ? null : (kitCache[model] ||= KIT[model]());
      const half = model === 'thela' ? 1.25 : k.short ? 1.0 : 1.32;
      if (!free(s + half, half)) { s += 1.2; continue; }
      const st = addStall(s + half, model, half);
      if (model !== 'thela') W.addOBB(...(() => { const q = stallLocal(st, -0.35, 0); return [q.x, q.z]; })(), 0.45, half - 0.05, st.th);
      else W.addOBB(st.x, st.z, 0.82, 1.22, st.th);
      lastFood = FOOD.includes(model) ? st : lastFood;
      const gap = d >= 1 ? rr(0.25, 1.1) : rr(0.6, 4 / Math.max(0.2, d));
      s += half * 2 + gap; sinceBay += half * 2 + gap; sinceJeep += half * 2 + gap; sinceBin += half * 2 + gap;
    }
  }
  // balloon sellers wandering the walk (a staff and the seller, who is a crowd keeper)
  for (let s = 200; s < 6000; s += rr(45, 90)) {
    if (!prom.runAt(s) || prom.inOpen(s, 2) || R() > chowDensity(s) + 0.15) continue;
    const q = F.at(s, PU0 + rr(2.6, 3.4));
    extras.push({ kind: 'balloon', x: q.x, y: PY, z: q.z, yaw: 0, s, u: PU0 + 3.0, seller: true });
  }
  // selfie point a little ahead of the Digha start
  if (prom.runAt(selfieS) && !prom.inOpen(selfieS, 4)) {
    const q = F.at(selfieS, BACK - 0.3);
    extras.push({ kind: 'selfie', x: q.x, y: PY, z: q.z, yaw: yawX(q.nx, q.nz), s: selfieS });
  }
  // ---- beach chowpati on the Digha bank: a row of stalls facing the river, rides and a shooting stall ----
  for (const b of ctx.bands || []) {
    if (!b.stairs?.length) continue;
    const st0 = b.stairs[0];
    for (let s = Math.max(b.s0 + 20, st0.s - 160); s < Math.min(b.s1 - 20, st0.s + 220); ) {
      if (b.stairs.some((q) => Math.abs(q.s - s) < (q === st0 ? 7 : 30))) { s += 3; continue; }
      const [lo, hi] = ctx.bandU(b, s);
      if (hi - lo < 40) { s += 5; continue; }
      const model = pickR(R, MIX.filter((m) => m !== 'thela')), k = kitCache[model] ||= KIT[model](), half = k.short ? 1.0 : 1.32;
      const u = lo + 4.5, p = F.at(s + half, u), y = W.groundAt(p.x, p.z);
      if (ctx.blocked?.(p.x, p.z)) { s += 4; continue; }
      const st = { x: p.x, z: p.z, y, th: yawX(-p.nx, -p.nz), s: s + half, u, face: p.yaw + Math.PI, kind: 'band', band: b, model, chow: true, half, noBikes: true, label: pickR(R, k.labels) };
      stalls.push(st);
      W.addOBB(...(() => { const q = stallLocal(st, -0.35, 0); return [q.x, q.z]; })(), 0.45, half - 0.05, st.th);
      s += half * 2 + rr(0.4, 1.6);
    }
    // kids' corner by the first stairs: trampoline, merry-go-round, a shooting stall
    const [lo] = ctx.bandU(b, st0.s + 30);
    const put = (kind, ds, du, r, extra = {}) => {
      const q = F.at(st0.s + ds, lo + du), y = W.groundAt(q.x, q.z);
      extras.push({ kind, x: q.x, y, z: q.z, yaw: yawX(-q.nx, -q.nz), ...extra }); W.addOBB(q.x, q.z, r, r, 0);
    };
    put('trampoline', 26, 15, 1.75); put('swing', 40, 16, 1.9); put('shoot', 54, 12.5, 1.0, { label: 'shoot' });
    put('trampoline', -34, 15, 1.75); put('swing', -48, 17, 1.9, { label: 'rides', bo: [-1.9, 2.4, 0] });
    for (let k = 0; k < 5; k++) put('jeep', 12 + k * 1.6, 20 + (k % 2), 0.5);
  }
  return { stalls, chairs, extras };
}
const kitCache = {};
const THELA_LABELS = ['LITTI CHOKHA', 'CHAI', 'MOMOS', 'GOLGAPPA', 'BHUTTA', 'CHAAT', 'KULHAD CHAI', 'SATTU SHARBAT', 'PAAN', 'MAGGI', 'ICE GOLA', 'JHAL MURI', 'CHOWMEIN'];   // life.js boards

// ---------------------------------------------------------------- the compact map's market bays
// opts: { bays: [[z0, z1]], x: stall centre x, y: walk height, inGhat(z, pad), taken: z list (existing stalls) }
export function compactChowpati(scene, W, { bays, x = 20.45, y = 0.18, inGhat = () => false, taken = [] } = {}) {
  const R = rng(818), stalls = [], chairs = [];
  const nearTaken = (z, d) => taken.some((t) => Math.abs(t - z) < d);
  for (const [lo, hi] of bays) {
    for (let z = lo; z < hi;) {
      const model = pickR(R, MIX.filter((m) => m !== 'thela')), k = kitCache[model] ||= KIT[model](), half = k.short ? 1.0 : 1.32;
      if (inGhat(z, 6) || nearTaken(z + half, half + 1.6)) { z += 1.5; continue; }
      const st = { x, y, z: z + half, th: 0, model, label: pickR(R, k.labels), s: z + half };
      stalls.push(st); W.addOBB(x - 0.3, z + half, 0.55, half - 0.05);
      W.stallSpots?.push(z + half);
      z += half * 2 + 0.3 + R() * 1.2;
    }
  }
  buildChowpati(scene, W, { stalls, chairs, extras: [] });
  return stalls;
}
