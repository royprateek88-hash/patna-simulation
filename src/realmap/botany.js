// Procedural Patna roadside trees, built at load from a fixed seed: peepal, ashoka (Polyalthia pendula),
// eucalyptus and palm. Bark is a tileable tube texture; leaves are bent spray cards from the plant-card atlas
// (tools/blender/plant_cards.py). Each species returns { wood, leaves } geometries in metres, trunk base at
// y = 0 with the root flare going 0.4 m into the ground. The far impostors in assets/tex/trees/imp_*.png are
// renders of exactly these meshes (tools: scratchpad bake, see trees.js SPECIES_IMP).
import * as THREE from 'three';
import { CARD } from './trees.js';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2, UP = v(0, 1, 0);
function seeded(seed) { return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }; }

class Builder {
  constructor() { this.P = []; this.N = []; this.U = []; this.C = []; this.F = []; this.I = []; }
  vert(p, n, u, w, c, f = -1) { this.P.push(p.x, p.y, p.z); this.N.push(n.x, n.y, n.z); this.U.push(u, w); this.C.push(c[0], c[1], c[2]); this.F.push(f); }
  // bark tube through points; uv in metres / 1.4 so the bark grain keeps its size on every limb
  tube(pts, radii, sides, col = [1, 1, 1], band = null) {
    const base = this.P.length / 3; let dist = 0, ref = v(1, 0, 0.3).normalize();
    pts.forEach((p, j) => {
      if (j) dist += p.distanceTo(pts[j - 1]);
      const a = pts[Math.min(j + 1, pts.length - 1)].clone().sub(pts[Math.max(j - 1, 0)]).normalize();
      if (Math.abs(ref.dot(a)) > 0.95) ref = v(0, 0, 1);
      const x = v().crossVectors(a, ref).normalize(), y = v().crossVectors(a, x), circ = TAU * radii[0];
      const k = band ? band(p.y) : 1;
      for (let i = 0; i <= sides; i++) {
        const t = i * TAU / sides, n = x.clone().multiplyScalar(Math.cos(t)).addScaledVector(y, Math.sin(t));
        const r = radii[j] * (0.95 + 0.07 * Math.sin((i % sides) * 2.7 + j));
        this.vert(p.clone().addScaledVector(n, r), n, i / sides * Math.max(1, Math.round(circ / 1.4)), dist / 1.4, [col[0] * k, col[1] * k, col[2] * k]);
        if (j && i) { const q = base + j * (sides + 1) + i; this.I.push(q - sides - 2, q - sides - 1, q, q - sides - 2, q, q - 1); }
      }
    });
  }
  // bent spray card: `axis` from the attachment point to the far end (its length = card height), `right` across.
  // top = the card's stem is at its top edge (hanging sprays). shade: [r, g, b] multiplier (baked crown AO).
  card(base, axis, right, width, cell, shade, bend = 0.12, top = false) {
    const b0 = this.P.length / 3, L = axis.length(), a = axis.clone().normalize();
    const r = right.clone().addScaledVector(a, -right.dot(a)).normalize(), n = v().crossVectors(r, a).normalize();
    if (n.y < 0) n.negate();
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const t = j / 2, s = i - 1;
      const p = base.clone().addScaledVector(a, t * L).addScaledVector(r, s * width / 2).addScaledVector(n, (bend * Math.sin(Math.PI * t) - bend * 0.6 * t * t) * L * (1 - 0.4 * Math.abs(s)));
      const nn = n.clone().addScaledVector(r, s * 0.35).addScaledVector(a, -0.15).normalize();
      this.vert(p, nn, (s + 1) / 2, top ? 1 - t : t, shade, cell);
      if (i && j) { const q = b0 + j * 3 + i; this.I.push(q - 4, q - 3, q, q - 4, q, q - 1); }
    }
  }
  build(withCells) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    if (withCells) g.setAttribute('cellFix', new THREE.Float32BufferAttribute(this.F, 1));
    g.setIndex(this.I); g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
const lerpPts = (a, b, n, bow = v()) => Array.from({ length: n + 1 }, (_, k) => { const t = k / n; return a.clone().lerp(b, t).addScaledVector(bow, Math.sin(Math.PI * t)); });
// crown AO: darker inside and underneath the crown (centre c, radii rx, ry)
const ao = (p, c, rx, ry, tint = [1, 1, 1]) => {
  const d = Math.min(1, Math.hypot((p.x - c.x) / rx, (p.y - c.y) / ry, (p.z - c.z) / rx));
  const k = (0.42 + 0.58 * d ** 1.4) * (0.82 + 0.18 * Math.min(1, Math.max(0, (p.y - c.y) / ry + 0.5)));
  return [k * tint[0], k * tint[1], k * tint[2]];
};
const flare = (W, R, r0, n = 5) => {   // root flare: short buttress roots running into the soil
  for (let i = 0; i < n; i++) {
    const a = i * TAU / n + R() * 0.5, d = r0 * (2.2 + R());
    W.tube([v(0, 0.9 * r0 / 0.4, 0), v(Math.cos(a) * d * 0.45, 0.12, Math.sin(a) * d * 0.45), v(Math.cos(a) * d, -0.35, Math.sin(a) * d)], [r0 * 0.6, r0 * 0.4, r0 * 0.12], 5);
  }
};

function peepal(seed) {
  const R = seeded(seed), W = new Builder(), L = new Builder();
  const lean = v((R() - 0.5) * 0.5, 0, (R() - 0.5) * 0.5);
  const trunk = [v(0, -0.4, 0), v(0, 0.6, 0), v(lean.x * 0.4, 1.6, lean.z * 0.4), v(lean.x * 0.8, 2.6, lean.z * 0.8), v(lean.x, 3.3, lean.z)];
  W.tube(trunk, [0.62, 0.5, 0.44, 0.4, 0.36], 12, [0.92, 0.88, 0.83]); flare(W, R, 0.42, 6);
  const crownC = v(lean.x, 8.2, lean.z), rx = 7.4, ry = 4.6;
  const limbs = 7;
  for (let i = 0; i < limbs; i++) {
    const a = i * TAU / limbs + R() * 0.5, out = 3.6 + R() * 2.4, up = 3.2 + R() * 2.6;
    const root = v(lean.x, 2.7 + R() * 0.6, lean.z), dir = v(Math.cos(a), 0, Math.sin(a));
    const end = root.clone().addScaledVector(dir, out).add(v(0, up, 0));
    const pts = lerpPts(root, end, 5, v(0, 0.7, 0).addScaledVector(dir, -0.4));
    W.tube(pts, [0.3, 0.25, 0.2, 0.15, 0.1, 0.06], 7, [0.92, 0.88, 0.83]);
    // sub-branches from mid-to-outer limb, carrying layered Patna Bihar olive foliage
    for (let b = 0; b < 5; b++) {
      const from = pts[1 + (b % 4)], ba = a + (R() - 0.5) * 1.9;
      const bend = v(Math.cos(ba), 0.42 + R() * 0.68, Math.sin(ba)).normalize();
      const tip = from.clone().addScaledVector(bend, 1.9 + R() * 2.5);
      W.tube(lerpPts(from, tip, 2, v(0, 0.3, 0)), [0.08, 0.05, 0.02], 5, [0.9, 0.86, 0.8]);
      for (let q = 0; q < 13; q++) {
        const p = from.clone().lerp(tip, 0.25 + R() * 0.85).add(v((R() - 0.5) * 1.8, (R() - 0.5) * 1.3, (R() - 0.5) * 1.8));
        const out2 = p.clone().sub(crownC); out2.y *= 0.5; out2.normalize();
        const axis = out2.clone().multiplyScalar(0.7).add(v((R() - 0.5) * 0.8, 0.42 + R() * 0.5, (R() - 0.5) * 0.8)).normalize().multiplyScalar(1.45 + R() * 0.65);
        const olive = [0.64 + R() * 0.10, 0.71 + R() * 0.09, 0.48 + R() * 0.08];
        L.card(p, axis, v(-out2.z, (R() - 0.5) * 0.6, out2.x), 1.55 + R() * 0.45, q % 4 === 0 ? CARD.FILLER : CARD.PEEPAL, ao(p, crownC, rx, ry, olive), 0.18);
      }
    }
  }
  return { wood: W.build(false), leaves: L.build(true) };
}

function ashoka(seed) {
  const R = seeded(seed), W = new Builder(), L = new Builder();
  const H = 10.6 + R() * 1.6, lean = v((R() - 0.5) * 0.35, 0, (R() - 0.5) * 0.35);
  const trunk = lerpPts(v(0, -0.4, 0), v(lean.x, H - 0.9, lean.z), 7, v((R() - 0.5) * 0.25, 0, (R() - 0.5) * 0.25));
  W.tube(trunk, [0.28, 0.23, 0.19, 0.16, 0.13, 0.10, 0.06, 0.03], 9, [0.90, 0.86, 0.80]); flare(W, R, 0.22, 5);
  const crownStart = 3.4, crownC = v(lean.x * 0.65, crownStart + (H - crownStart) * 0.48, lean.z * 0.65);
  // Columnar false ashoka with drooping sprays growing along ascending limbs.
  const tiers = 7;
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1), h = crownStart + f * (H - crownStart - 0.9);
    const u = (h + .4) / (H - .5) * (trunk.length - 1);
    const ti = Math.min(trunk.length - 2, Math.floor(u));
    const origin = trunk[ti].clone().lerp(trunk[ti + 1], u - ti);
    const reach = .35 + (1 - f * f) * (.66 + .38 * Math.sin(Math.PI * f));
    const branches = t < 5 ? 4 : 3;
    for (let b = 0; b < branches; b++) {
      const a = b * TAU / branches + t * 0.95 + (R() - 0.5) * 0.45;
      const dir = v(Math.cos(a), 0, Math.sin(a));
      const tip = origin.clone().addScaledVector(dir, reach * (0.85 + R() * 0.3)).add(v(0, .78 + R() * .32, 0));
      const bPts = lerpPts(origin, tip, 3, v(0, 0.25, 0));
      W.tube(bPts, [0.09, 0.065, 0.04, 0.02], 5, [0.88, 0.84, 0.78]);
      for (let q = 0; q < 9; q++) {
        const u = .65 + (q + R()) * 2.35 / 9, j = Math.floor(u);
        const p = bPts[j].clone().lerp(bPts[j + 1], u - j);
        const yaw = a + (R() - .5) * 1.8;
        const axis = v(Math.cos(yaw), -1.5 - R(), Math.sin(yaw)).normalize().multiplyScalar(1.23 + R() * .5);
        const olive = [.72 + R() * .13, .8 + R() * .14, .61 + R() * .08];
        L.card(p, axis, v(-Math.sin(yaw), 0, Math.cos(yaw)), 1 + R() * .4,
          q % 3 === 0 ? CARD.FILLER : CARD.ASHOKA, ao(p, crownC, 1.7, (H - crownStart) * .55, olive), .14, q % 3 !== 0);
      }
    }
  }
  // A young leader carries the last, shorter ring of hanging leaves.
  const leader = trunk[trunk.length - 1].clone().add(v(0, 1.43, 0));
  W.tube([trunk[trunk.length - 1], leader], [.03, .009], 5, [.88, .84, .78]);
  for (let k = 0; k < 10; k++) {
    const a = k * 2.4 + R() * .3, dir = v(Math.cos(a), 0, Math.sin(a));
    const p = leader.clone().add(v(0, -.075 * k, 0));
    const axis = dir.clone().multiplyScalar(.24 + k * .048).add(v(0, -.74 - R() * .32, 0));
    L.card(p, axis, v(-dir.z, 0, dir.x), .72 + k * .035, CARD.ASHOKA, [.87, .96, .67], .1, true);
  }
  return { wood: W.build(false), leaves: L.build(true) };
}

function eucalyptus(seed) {
  const R = seeded(seed), W = new Builder(), L = new Builder();
  const H = 15 + R() * 4, pale = [1.18, 1.15, 1.07];
  const top = v((R() - 0.5) * 1.2, H, (R() - 0.5) * 1.2), trunk = lerpPts(v(0, -0.4, 0), top, 8, v((R() - 0.5) * 0.7, 0, (R() - 0.5) * 0.7));
  W.tube(trunk, [0.34, 0.3, 0.27, 0.24, 0.2, 0.16, 0.12, 0.08, 0.04], 10, pale); flare(W, R, 0.26, 4);
  const crownC = v(top.x * 0.8, H * 0.78, top.z * 0.8);
  const limbs = 6;
  for (let i = 0; i < limbs; i++) {
    const a = i * TAU / limbs + R(), from = trunk[4 + (i % 4)];
    const end = from.clone().add(v(Math.cos(a) * (2 + R() * 1.8), 2.5 + R() * 3, Math.sin(a) * (2 + R() * 1.8)));
    const pts = lerpPts(from, end, 4, v(0, 0.6, 0));
    W.tube(pts, [0.12, 0.09, 0.06, 0.04, 0.02], 6, pale);
    for (let q = 0; q < 58; q++) {
      const p = from.clone().lerp(end, 0.3 + R() * 0.85).add(v((R() - 0.5) * 2.6, (R() - 0.5) * 1.4, (R() - 0.5) * 2.6));
      const dir = p.clone().sub(crownC).setY(0).normalize();
      const axis = dir.clone().multiplyScalar(0.32).add(v((R() - 0.5) * 0.3, -0.85, (R() - 0.5) * 0.3)).normalize().multiplyScalar(1.3 + R() * 0.6);
      L.card(p, axis, v(-dir.z, 0, dir.x), 1.65 + R() * 0.55, CARD.EUCALYPTUS, ao(p, crownC, 3.2, 3, [0.64, 0.72, 0.58]), 0.1, true);
    }
  }
  return { wood: W.build(false), leaves: L.build(true) };
}

function palm(seed) {
  const R = seeded(seed), W = new Builder(), L = new Builder();
  const H = 8 + R() * 3, bow = v((R() - 0.5) * 1.6, 0, (R() - 0.5) * 1.6);
  const pts = lerpPts(v(0, -0.4, 0), v(bow.x * 0.9, H, bow.z * 0.9), 10, bow.clone().multiplyScalar(0.5));
  // ringed grey trunk, swollen at the foot
  W.tube(pts, [0.42, 0.3, 0.24, 0.22, 0.21, 0.2, 0.2, 0.19, 0.19, 0.18, 0.2], 10, [1.02, 0.98, 0.90], (y) => 0.8 + 0.2 * Math.abs(Math.sin(y * 12)));
  const crown = pts[pts.length - 1];
  const fronds = 26;
  for (let i = 0; i < fronds; i++) {
    const a = i * 2.39996 + R() * 0.3, e = 1.1 - (i / fronds) * 1.75 + (R() - 0.5) * 0.2;   // upright young fronds to drooping old ones
    const dead = i > fronds - 3, dir = v(Math.cos(a), 0, Math.sin(a));
    const len = 4 + R() * 1.2, segs = 3;
    let p = crown.clone(), el = e;
    for (let s = 0; s < segs; s++) {   // the frond arches over: each piece droops more
      const ax = dir.clone().multiplyScalar(Math.cos(el)).add(v(0, Math.sin(el), 0)).multiplyScalar(len / segs);
      const tint = dead ? [0.68, 0.52, 0.30] : ao(p, crown, 4, 3, [0.72, 0.78, 0.56]).map((x) => 0.55 + 0.45 * x);
      // each third of the frond uses the matching third of the frond card
      const b0 = L.P.length / 3;
      L.card(p, ax, v(-dir.z, 0, dir.x), dead ? 1.5 : 2.55, CARD.PALM, tint, 0);
      // The atlas already tapers. Match edge positions and normals across the arch.
      for (let k = b0; k < L.P.length / 3; k++) {
        const t = (s + L.U[k * 2 + 1]) / segs;
        L.U[k * 2 + 1] = t;
        if ((k - b0) % 3 !== 1) L.P[k * 3 + 1] -= .34 * Math.sin(Math.PI * t);
        if (s && k < b0 + 3) {
          const n = v().fromArray(L.N, k * 3).add(v().fromArray(L.N, (k - 3) * 3)).normalize();
          n.toArray(L.N, k * 3); n.toArray(L.N, (k - 3) * 3);
        }
      }
      p = p.clone().add(ax); el -= 0.45 + R() * 0.2;
    }
  }
  return { wood: W.build(false), leaves: L.build(true) };
}

// species registry: build(seed) -> { wood, leaves }; bark tint and leaf tint for the near and far LODs
export const BOTANY = {
  peepal: { build: peepal, seed: 41 },
  ashoka: { build: ashoka, seed: 7 },
  eucalyptus: { build: eucalyptus, seed: 23 },
  palm: { build: palm, seed: 5 },
};
let barkTex = null;
export function barkTexture() {
  if (!barkTex) {
    barkTex = new THREE.TextureLoader().load(new URL('../../assets/tex/trees/tree_a_branch_diff.jpg', import.meta.url).href);
    barkTex.colorSpace = THREE.SRGBColorSpace; barkTex.wrapS = barkTex.wrapT = THREE.RepeatWrapping; barkTex.anisotropy = 4;
  }
  return barkTex;
}
export function barkMaterial(low = false) {
  const bark = barkTexture();
  return new THREE.MeshStandardMaterial({ map: bark, bumpMap: low ? null : bark, bumpScale: .012, vertexColors: true, roughness: .95 });
}
