// Indian Railways trains for Patna Junction: a WAP-7 electric locomotive (pantograph up on the contact
// wire) hauling LHB coaches (Rajdhani red / beige, Sampoorna Kranti silver-red, Humsafar blue). Two
// rakes stand at platforms; one runs a timetable loop on the platform 2/3 line: arrives from the west,
// brakes to the platform, dwells, sounds the horn and departs east. Coach bodies, chassis and wheelsets
// are instanced; every vehicle rides on its two bogie points along the real OSM track.
import * as THREE from 'three';
import { Geo } from './rail-geo.js';
import * as TX from './rail-tex.js';

const COACH_PITCH = 23.54, LOCO_PITCH = 20.56, COACH_BOGIE = 7.45, LOCO_BOGIE = 5.6;
const R_WHEEL = 0.4575, R_LOCO_WHEEL = 0.546;

// ---- routes: chain OSM track pieces end-to-end into one long path through a platform line ----
function chainPath(tracks, base) {
  const ends = (t) => [[t.x[0], t.z[0], -1], [t.x[t.n - 1], t.z[t.n - 1], 1]];
  const pts = (t, rev) => { const a = []; for (let k = 0; k < t.n; k++) a.push([t.x[k], t.z[k]]); return rev ? a.reverse() : a; };
  // extend from the end of `seq` (array of [x,z]) heading along its last direction
  const grow = (seq, used, limit = 1200) => {
    let len = 0;
    for (let guard = 0; guard < 20 && len < limit; guard++) {
      const [ex, ez] = seq[seq.length - 1], [px, pz] = seq[Math.max(0, seq.length - 4)];
      const hx = ex - px, hz = ez - pz, hl = Math.hypot(hx, hz) || 1;
      let best = null, bestDot = Math.cos(0.35);
      for (const t of tracks) {
        if (used.has(t.i)) continue;
        for (const [x, z, side] of ends(t)) {
          if (Math.hypot(x - ex, z - ez) > 1.0) continue;
          const nxt = pts(t, side === 1);
          const [qx, qz] = nxt[Math.min(3, nxt.length - 1)];
          const d = ((qx - x) * hx + (qz - z) * hz) / (Math.hypot(qx - x, qz - z) || 1) / hl;
          // prefer main lines
          const score = d + (t.kind === 'main' ? 0.02 : 0);
          if (score > bestDot) { bestDot = score; best = nxt; used.add(t.i); best.t = t; }
        }
      }
      if (!best) break;
      for (const p of best.slice(1)) seq.push(p);
      len += best.t.len;
    }
    return seq;
  };
  const used = new Set([base.i]);
  const fwd = grow(pts(base, false), used);
  const back = grow(pts(base, true), used);
  // back runs from base end -> base start -> beyond; full path = reverse(back) + fwd minus duplicated base
  const full = back.slice().reverse().concat(fwd.slice(base.n));
  const startOffset = back.length - base.n;    // index in `full` where the base track starts
  return { full, startIndex: startOffset };
}

class Path {
  constructor(pts, ext = 700) {
    // straight extensions at both ends so trains can run in from / out to beyond the mapped box
    const [a0, a1] = [pts[0], pts[Math.min(3, pts.length - 1)]], [b0, b1] = [pts[pts.length - 1], pts[Math.max(0, pts.length - 4)]];
    const da = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) || 1, db = Math.hypot(b1[0] - b0[0], b1[1] - b0[1]) || 1;
    const head = [a0[0] - (a1[0] - a0[0]) / da * ext, a0[1] - (a1[1] - a0[1]) / da * ext];
    const tail = [b0[0] - (b1[0] - b0[0]) / db * ext, b0[1] - (b1[1] - b0[1]) / db * ext];
    const P = [head, ...pts, tail];
    this.x = P.map((p) => p[0]); this.z = P.map((p) => p[1]); this.cum = [0];
    for (let k = 1; k < P.length; k++) this.cum.push(this.cum[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
    this.len = this.cum[this.cum.length - 1]; this.ext = ext;
  }
  at(s, out = {}) {
    s = Math.max(0, Math.min(this.len, s));
    let lo = 0, hi = this.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= s) lo = m; else hi = m; }
    const seg = this.cum[hi] - this.cum[lo] || 1, t = (s - this.cum[lo]) / seg;
    out.x = this.x[lo] + (this.x[hi] - this.x[lo]) * t; out.z = this.z[lo] + (this.z[hi] - this.z[lo]) * t;
    return out;
  }
}

// ---- vehicle geometry ----
function shellGeometry(profile, L, vSideTop, sideIndex) {
  // profile: [lateral, height] from the solebar up to the roof centre; extruded along z (length L)
  const arc = [0];
  for (let i = 1; i < profile.length; i++) arc.push(arc[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  const sideArc = arc[sideIndex], roofArc = arc[arc.length - 1] - sideArc;
  const v = arc.map((a, i) => i <= sideIndex ? vSideTop * a / sideArc : vSideTop + (1 - vSideTop) * (a - sideArc) / roofArc);
  const g = new Geo();
  for (const sg of [1, -1]) {
    for (let i = 1; i < profile.length; i++) {
      const [u0, h0] = profile[i - 1], [u1, h1] = profile[i];
      const nu = (h1 - h0), nh = -(u1 - u0), l = Math.hypot(nu, nh);
      // smooth normals on the roof curve, flat on the sides
      const n0 = i - 1 > sideIndex - 1 ? smoothN(profile, i - 1) : [nu / l, nh / l], n1 = i > sideIndex ? smoothN(profile, i) : [nu / l, nh / l];
      const A = [u0 * sg, h0, -L / 2], B = [u1 * sg, h1, -L / 2], C = [u1 * sg, h1, L / 2], D = [u0 * sg, h0, L / 2];
      const NA = [n0[0] * sg, n0[1], 0], NB = [n1[0] * sg, n1[1], 0];
      const ua = sg > 0 ? 1 : 0, ub = 1 - ua;
      const w = 0xffffff;
      if (sg > 0) g.quadN(A, B, C, D, NA, NB, NB, NA, w, w, w, w, [[ua, v[i - 1]], [ua, v[i]], [ub, v[i]], [ub, v[i - 1]]]);
      else g.quadN(A, D, C, B, NA, NA, NB, NB, w, w, w, w, [[ua, v[i - 1]], [ub, v[i - 1]], [ub, v[i]], [ua, v[i]]]);
    }
  }
  return g;
}
function smoothN(profile, i) {
  const a = profile[Math.max(0, i - 1)], b = profile[Math.min(profile.length - 1, i + 1)];
  const nu = b[1] - a[1], nh = -(b[0] - a[0]), l = Math.hypot(nu, nh) || 1;
  return [nu / l, nh / l];
}
// end wall (fan) at z, facing sign zs
function endWall(g, profile, z, zs, col) {
  const full = profile.map(([u, h]) => [u, h]).concat(profile.slice(0, -1).reverse().map(([u, h]) => [-u, h]));
  const cx = 0, cy = profile[0][1] + 1.2;
  for (let i = 1; i < full.length; i++) {
    const a = [full[i - 1][0], full[i - 1][1], z], b = [full[i][0], full[i][1], z], c = [cx, cy, z];
    if (zs > 0) g.tri(a, c, b, col, [0, 0], [0, 0], [0, 0], [0, 0, 1]); else g.tri(a, b, c, col, [0, 0], [0, 0], [0, 0], [0, 0, -1]);
  }
  // bottom closing triangle
  const a = [full[0][0], full[0][1], z], b = [full[full.length - 1][0], full[full.length - 1][1], z], c = [cx, cy, z];
  if (zs > 0) g.tri(b, c, a, col, [0, 0], [0, 0], [0, 0], [0, 0, 1]); else g.tri(b, a, c, col, [0, 0], [0, 0], [0, 0], [0, 0, -1]);
}

const COACH_PROFILE = [[1.60, 1.12], [1.62, 1.45], [1.62, 3.28], [1.57, 3.52], [1.44, 3.73], [1.2, 3.88], [0.8, 3.98], [0.4, 4.02], [0, 4.04]];
const LOCO_PROFILE = [[1.55, 1.18], [1.56, 1.5], [1.56, 3.62], [1.5, 3.86], [1.3, 4.0], [0.8, 4.08], [0, 4.12]];

function coachChassis() {
  const g = new Geo(), L = TX.COACH.L;
  // underframe skirt + equipment boxes
  g.box(0, 0, 0.95, 1.13, L / 2 - 0.3, 1.45, 0, 1, 0x2b2c2e, []);
  for (const [z, l] of [[-5.2, 1.8], [-1.8, 1.2], [1.6, 2.2], [5.0, 1.4]]) g.box(0, z, 0.62, 0.98, l / 2, 1.1, 0, 1, 0x3a3b3d, []);
  g.box(0.9, 3.4, 0.55, 0.98, 0.5, 0.35, 0, 1, 0x4a4b4d, []);   // water tank / battery
  // FIAT bogies at +-7.45
  for (const bz of [-COACH_BOGIE, COACH_BOGIE]) {
    for (const s of [-1, 1]) {
      g.box(s * 1.0, bz, 0.42, 0.72, 1.55, 0.09, 0, 1, 0x26282a, []);          // side frame
      for (const az of [-1.28, 1.28]) g.box(s * 1.0, bz + az, 0.3, 0.6, 0.18, 0.14, 0, 1, 0x1d1e20, []);  // axle box
      g.box(s * 1.0, bz, 0.72, 0.95, 0.25, 0.2, 0, 1, 0x3b2a20, []);           // secondary spring
      g.box(s * 1.22, bz + 0.9, 0.55, 0.7, 0.18, 0.05, 0, 1, 0x7a1a1a, []);    // yaw damper (red)
    }
    g.box(0, bz, 0.6, 0.78, 0.4, 1.05, 0, 1, 0x26282a, []);                     // bolster
    g.box(0, bz, 0.25, 0.45, 0.2, 0.75, 1, 0, 0x55575a, []);                     // disc brakes (axle-mounted)
  }
  // ends: gangway bellows, CBC couplers, buffers
  for (const s of [-1, 1]) {
    const z = s * (L / 2 + 0.22);
    g.box(0, z, 1.2, 3.35, 0.24, 0.62, 0, 1, 0x161616, []);
    g.box(0, s * (L / 2 + 0.55), 0.85, 1.05, 0.35, 0.12, 0, 1, 0x222222, []);
  }
  // roof AC packages at both ends
  for (const s of [-1, 1]) g.box(0, s * (L / 2 - 2.0), 3.95, 4.28, 1.35, 1.05, 0, 1, 0x8e9396, ['bottom']);
  // end walls
  for (const s of [-1, 1]) endWall(g, COACH_PROFILE, s * L / 2, s, 0x5a5d60);
  return g.toGeometry();
}
function wheelset(r, halfGauge = 0.79) {
  const g = new Geo();
  for (const s of [-1, 1]) {
    const n = 16;
    for (let i = 0; i < n; i++) {
      const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
      const p = (a, rr, x) => [x, Math.sin(a) * rr, Math.cos(a) * rr];
      const x0 = s * halfGauge - 0.07, x1 = s * halfGauge + 0.07;
      // tread
      g.quadN(p(a0, r, x0), p(a1, r, x0), p(a1, r, x1), p(a0, r, x1), [0, Math.sin(a0), Math.cos(a0)], [0, Math.sin(a1), Math.cos(a1)], [0, Math.sin(a1), Math.cos(a1)], [0, Math.sin(a0), Math.cos(a0)], 0x9a9ea2, 0x9a9ea2, 0x9a9ea2, 0x9a9ea2, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      // flange (inner)
      const xf = s > 0 ? x0 : x1;
      g.quadN(p(a0, r, xf), p(a0, r + 0.03, xf), p(a1, r + 0.03, xf), p(a1, r, xf), [-s, 0, 0], [-s, 0, 0], [-s, 0, 0], [-s, 0, 0], 0x55585a, 0x55585a, 0x55585a, 0x55585a, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      // outer disc with a light sector so spinning reads
      const xo = s > 0 ? x1 : x0;
      const col = i % 8 === 0 ? 0xb8a890 : 0x2c2d2f;
      if (s > 0) g.tri([xo, 0, 0], p(a0, r, xo), p(a1, r, xo), col, [0, 0], [0, 0], [0, 0], [1, 0, 0]);
      else g.tri([xo, 0, 0], p(a1, r, xo), p(a0, r, xo), col, [0, 0], [0, 0], [0, 0], [-1, 0, 0]);
    }
  }
  g.tube([-0.85, 0, 0], [0.85, 0, 0], 0.08, 0x3a3a3a, 8);
  return g.toGeometry();
}
function locoParts() {
  const L = TX.LOCO.L;
  const shell = shellGeometry(LOCO_PROFILE, L - 2.2, TX.LOCO.V_SIDE_TOP, 2);
  const g = new Geo();
  // cab noses: slanted fronts with their own texture
  const front = new Geo();
  for (const s of [-1, 1]) {
    const z0 = s * (L - 2.2) / 2, z1 = s * L / 2;
    // side panels of the nose (continue the body colour: white over red)
    for (const sg of [-1, 1]) {
      g.quad([sg * 1.56, 1.18, z0], [sg * 1.56, 1.18, z1], [sg * 1.56, 2.4, z1], [sg * 1.56, 2.4, z0], 0xc4161c);
      g.quad([sg * 1.56, 2.4, z0], [sg * 1.56, 2.4, z1], [sg * 1.5, 3.55, z1 - s * 0.45], [sg * 1.56, 3.62, z0], 0xefece4);
    }
    g.quad([-1.3, 4.0, z0], [1.3, 4.0, z0], [1.25, 3.75, z1 - s * 0.45], [-1.25, 3.75, z1 - s * 0.45], 0x7e8387);
    // front face: lower vertical part + sloped windscreen part, textured
    const Ftex = (u, v) => [u, v];
    const lower = [[-1.56, 1.18, z1], [1.56, 1.18, z1], [1.56, 2.5, z1], [-1.56, 2.5, z1]];
    const upper = [[-1.56, 2.5, z1], [1.56, 2.5, z1], [1.25, 3.75, z1 - s * 0.45], [-1.25, 3.75, z1 - s * 0.45]];
    const uv = (p) => Ftex(s > 0 ? (p[0] + 1.56) / 3.12 : 1 - (p[0] + 1.56) / 3.12, (p[1] - 1.18) / (3.75 - 1.18));
    for (const q of [lower, upper]) {
      if (s > 0) front.quad(q[0], q[1], q[2], q[3], 0xffffff, q.map(uv)); else front.quad(q[1], q[0], q[3], q[2], 0xffffff, [q[1], q[0], q[3], q[2]].map(uv));
    }
    // buffer beam, buffers, coupler, cow-catcher
    g.box(0, s * (L / 2 + 0.05), 0.7, 1.18, 0.1, 1.5, 0, 1, 0x1a1a1a, []);
    for (const bx of [-1.0, 1.0]) g.tube([bx, 1.0, s * (L / 2 + 0.1)], [bx, 1.0, s * (L / 2 + 0.5)], 0.17, 0x222222, 8, true);
    g.box(0, s * (L / 2 + 0.4), 0.85, 1.05, 0.3, 0.12, 0, 1, 0x222222, []);
    g.quad([-1.3, 0.25, s * (L / 2 + 0.45)], [1.3, 0.25, s * (L / 2 + 0.45)], [1.4, 0.7, s * (L / 2 + 0.12)], [-1.4, 0.7, s * (L / 2 + 0.12)], 0x2a2a2a);
    // horn trumpets on the cab roof
    g.tube([0.5, 3.95, s * (L / 2 - 0.9)], [0.5, 3.95, s * (L / 2 - 0.4)], 0.05, 0x9a9a9a, 6, true);
  }
  // underframe, fuel-less: transformer tank + traction converters
  g.box(0, 0, 0.75, 1.18, L / 2 - 1.5, 1.4, 0, 1, 0x2a2b2c, []);
  g.box(0, 0, 0.45, 0.8, 2.6, 1.1, 0, 1, 0x26292c, []);
  // Co-Co bogies (Flexicoil), 3 axles at -1.9, 0, 1.9 around +-LOCO_BOGIE (axles 2 m apart)
  for (const bz of [-LOCO_BOGIE, LOCO_BOGIE]) for (const s of [-1, 1]) {
    g.box(s * 1.05, bz, 0.45, 0.85, 2.5, 0.11, 0, 1, 0x1f2123, []);
    for (const az of [-1.9, 0, 1.9]) { g.box(s * 1.05, bz + az, 0.35, 0.7, 0.2, 0.16, 0, 1, 0x161718, []); g.tube([s * 1.05, 0.8, bz + az + 0.45], [s * 1.05, 1.15, bz + az + 0.45], 0.12, 0x5a4a30, 8); }
    g.box(s * 1.3, bz + 2.3, 0.55, 0.75, 0.2, 0.08, 0, 1, 0xd0a000, []);   // sand box
  }
  // roof: two pantographs (one up to the contact wire), insulators, main circuit breaker, roof bars
  const roofY = 4.12;
  g.box(0, 0, roofY, roofY + 0.08, 3.5, 0.08, 0, 1, 0x8f8f8f, ['bottom']);
  for (const z of [-2.5, 0.0, 2.5]) g.tube([0, roofY, z], [0, roofY + 0.45, z], 0.09, 0x6b3a22, 8, true);
  for (const s of [-1, 1]) {
    const pz = s * 5.8;
    for (const x of [-0.5, 0.5]) for (const z of [-0.45, 0.45]) g.tube([x, roofY, pz + z], [x, roofY + 0.32, pz + z], 0.07, 0x6b3a22, 8, true);
    g.box(0, pz, roofY + 0.32, roofY + 0.4, 0.6, 0.65, 0, 1, 0x3a3a3a, []);
    const up = s > 0;
    const headH = up ? 5.6 : roofY + 0.62;
    // single-arm pantograph: lower arm, upper arm, pan head with two carbon strips
    const knee = up ? [0, roofY + 1.0, pz - s * 0.9] : [0, roofY + 0.55, pz - s * 1.2];
    const head = [0, headH - 0.12, up ? pz + s * 0.1 : pz + s * 0.8];
    g.tube([0, roofY + 0.42, pz + s * 0.5], knee, 0.05, 0xc8c8c8, 6);
    g.tube(knee, head, 0.035, 0xc8c8c8, 6);
    g.tube([0, roofY + 0.42, pz + s * 0.3], [0, knee[1] - 0.25, knee[2] + s * 0.2], 0.025, 0xc8c8c8, 6);
    for (const dz of [-0.17, 0.17]) g.tube([-0.95, headH - 0.02, head[2] + dz], [0.95, headH - 0.02, head[2] + dz], 0.025, 0x2a2a2a, 6);
    g.tube([-0.9, headH - 0.1, head[2]], [0.9, headH - 0.1, head[2]], 0.03, 0xc8c8c8, 6);
  }
  return { shell: shell.toGeometry(), body: g.toGeometry(), front: front.toGeometry() };
}

// ---------------------------------------------------------------------------------------------------
export async function buildTrains(root, { tracks, platforms, H, quality, onNight, horn, signals, setAspect, addOBB }) {
  const low = !!quality.low;
  // textures
  const kinds = ['rajdhani', 'express', 'humsafar'];
  const labels = { rajdhani: ['B4', 'A2', 'H1'], express: ['B2', 'A1', 'B7'], humsafar: ['B3', 'B9', 'B5'] };
  const coachMats = {};
  for (const k of kinds) coachMats[k] = labels[k].map((lab) => {
    const t = TX.coachLivery(k, lab);
    return new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emissive, emissive: 0xffffff, emissiveIntensity: 0, metalness: k === 'express' ? 0.45 : 0.2, roughness: 0.42 });
  });
  const lt = TX.locoLivery(), ft = TX.cabFront();
  const locoMat = new THREE.MeshStandardMaterial({ map: lt.map, emissiveMap: lt.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.45, metalness: 0.15 });
  const frontMat = new THREE.MeshStandardMaterial({ map: ft.map, emissiveMap: ft.emissive, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.35 });
  const vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 });
  const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.7 });
  onNight((n) => {
    for (const k of kinds) for (const m of coachMats[k]) m.emissiveIntensity = n * 1.4;
    locoMat.emissiveIntensity = n * 0.8; frontMat.emissiveIntensity = 0.6 + n * 2.5;
  });

  const coachShell = shellGeometry(COACH_PROFILE, TX.COACH.L, TX.COACH.V_SIDE_TOP, 2).toGeometry();
  const chassis = coachChassis();
  const wsC = wheelset(R_WHEEL), wsL = wheelset(R_LOCO_WHEEL);
  const loco = locoParts();

  // consists: [platform ref to stand at, livery, coaches, moving]
  const plan = [
    { ref: 1, kind: 'rajdhani', n: low ? 12 : 20, moving: false },
    { ref: 6, kind: 'express', n: low ? 12 : 22, moving: false },
    { ref: 2, kind: 'humsafar', n: low ? 10 : 18, moving: true },
    { ref: 8, kind: 'express', n: low ? 0 : 16, moving: false },
  ].filter((p) => p.n > 0);
  // pick the face track of each platform ref
  const faceFor = (ref) => {
    const p = platforms.find((q) => q.refs.includes(ref)); if (!p || !p.faceList.length) return null;
    // for two-face islands, ref order follows the faces sorted by s-length; take the first unused
    const f = p.faceList[Math.min(p.refs.indexOf(ref), p.faceList.length - 1)];
    return { plat: p, face: f };
  };
  const trains = [];
  for (const pl of plan) {
    const fp = faceFor(pl.ref); if (!fp) continue;
    const base = tracks[fp.face.t];
    const { full, startIndex } = chainPath(tracks, base);
    // orient the path west -> east
    let pts = full, flip = false;
    if (pts[0][1] > pts[pts.length - 1][1]) { pts = pts.slice().reverse(); flip = true; }
    const path = new Path(pts);
    // base-track arc length -> path arc length
    const baseStart = path.ext + (() => { let L = 0; const idx = flip ? pts.length - 1 - startIndex : startIndex; for (let k = 1; k <= idx; k++) L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return L; })();
    const toPath = (s) => flip ? baseStart - s : baseStart + s;
    const sEast = Math.max(toPath(fp.face.s0), toPath(fp.face.s1)), sWest = Math.min(toPath(fp.face.s0), toPath(fp.face.s1));
    const vehicles = [{ type: 'loco', pitch: LOCO_PITCH }];
    for (let i = 0; i < pl.n; i++) vehicles.push({ type: 'coach', pitch: COACH_PITCH, mat: (i === 0 || i === pl.n - 1) ? 2 : (i % 2) });
    let off = 0; for (const v of vehicles) { v.off = off + v.pitch / 2; off += v.pitch; }
    const length = off;
    // stop with the loco ~15 m short of the east end of the platform
    const stopHead = Math.min(sEast - 12, sWest + Math.max(length, sEast - sWest) - 12);
    trains.push({ ...pl, path, vehicles, length, stopHead, head: stopHead, base: fp.face.t, sWest, sEast, toPath, speed: 0 });
  }

  // instanced meshes
  const coachCount = {}; for (const k of kinds) coachCount[k] = [0, 0, 0];
  let nCoach = 0, nWheelC = 0, nWheelL = 0;
  for (const tr of trains) for (const v of tr.vehicles) { if (v.type === 'coach') { coachCount[tr.kind][v.mat]++; nCoach++; nWheelC += 4; } else nWheelL += 6; }
  const bodyIM = {};
  for (const k of kinds) bodyIM[k] = coachMats[k].map((m, i) => { const im = new THREE.InstancedMesh(coachShell, m, Math.max(1, coachCount[k][i])); im.count = 0; im.castShadow = true; im.receiveShadow = true; im.name = `train:${k}${i}`; root.add(im); return im; });
  const chassisIM = new THREE.InstancedMesh(chassis, vcMat, Math.max(1, nCoach)); chassisIM.count = 0; chassisIM.castShadow = true; root.add(chassisIM);
  const wheelC = new THREE.InstancedMesh(wsC, wheelMat, Math.max(1, nWheelC)); wheelC.count = 0; root.add(wheelC);
  const wheelL = new THREE.InstancedMesh(wsL, wheelMat, Math.max(1, nWheelL)); wheelL.count = 0; root.add(wheelL);
  for (const im of [chassisIM, wheelC, wheelL]) im.frustumCulled = false;
  for (const k of kinds) for (const im of bodyIM[k]) im.frustumCulled = false;
  // assign instance slots
  for (const tr of trains) for (const v of tr.vehicles) {
    if (v.type === 'coach') {
      const im = bodyIM[tr.kind][v.mat]; v.body = [im, im.count++]; v.chassis = chassisIM.count++;
      v.wheels = [wheelC, wheelC.count]; wheelC.count += 4;
    } else {
      const grp = new THREE.Group();
      const shell = new THREE.Mesh(loco.shell, locoMat), body = new THREE.Mesh(loco.body, vcMat), front = new THREE.Mesh(loco.front, frontMat);
      for (const m of [shell, body, front]) { m.castShadow = true; m.receiveShadow = true; grp.add(m); }
      grp.matrixAutoUpdate = false; root.add(grp); v.group = grp;
      v.wheels = [wheelL, wheelL.count]; wheelL.count += 6;
    }
  }

  // ---- posing ----
  const pa = {}, pb = {}, M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), V = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), WQ = new THREE.Quaternion(), WM = new THREE.Matrix4();
  function pose(tr) {
    const touched = new Set();
    for (const v of tr.vehicles) {
      const c = tr.head - v.off, bo = v.type === 'coach' ? COACH_BOGIE : LOCO_BOGIE;
      tr.path.at(c + bo, pa); tr.path.at(c - bo, pb);
      const yaw = Math.atan2(pa.x - pb.x, pa.z - pb.z);
      // the loco faces east (direction of travel) -> local +z forward
      V.set((pa.x + pb.x) / 2, H.RT, (pa.z + pb.z) / 2);
      E.set(0, yaw, 0); Q.setFromEuler(E); M4.compose(V, Q, S1);
      if (v.body) { v.body[0].setMatrixAt(v.body[1], M4); chassisIM.setMatrixAt(v.chassis, M4); touched.add(v.body[0]); }
      if (v.group) { v.group.matrix.copy(M4); v.group.matrixWorldNeedsUpdate = true; }
      // wheelsets (spin = distance / radius)
      const r = v.type === 'coach' ? R_WHEEL : R_LOCO_WHEEL, spin = -tr.head / r;
      const axles = v.type === 'coach' ? [-1.28, 1.28] : [-1.9, 0, 1.9];
      let k = v.wheels[1];
      for (const bz of [bo, -bo]) for (const az of axles) {
        const lz = bz + az;
        E.set(spin, yaw, 0); WQ.setFromEuler(E);
        V.set((pa.x + pb.x) / 2 + Math.sin(yaw) * lz, H.RT + r, (pa.z + pb.z) / 2 + Math.cos(yaw) * lz);
        WM.compose(V, WQ, S1); v.wheels[0].setMatrixAt(k++, WM);
      }
    }
    for (const im of touched) im.instanceMatrix.needsUpdate = true;
    chassisIM.instanceMatrix.needsUpdate = true; wheelC.instanceMatrix.needsUpdate = true; wheelL.instanceMatrix.needsUpdate = true;
  }
  for (const tr of trains) {
    pose(tr);
    if (!tr.moving) for (const v of tr.vehicles) {
      const c = tr.path.at(tr.head - v.off), a = tr.path.at(tr.head - v.off + 5);
      addOBB(c.x, c.z, 1.62, v.pitch / 2 - 0.2, Math.atan2(a.x - c.x, a.z - c.z), H.RT + 4.3);
    }
  }
  for (const k of kinds) for (const im of bodyIM[k]) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); }

  // ---- timetable loop for the moving train ----
  const mv = trains.find((t) => t.moving);
  const starter = mv && signals.find((s) => s.t === mv.base && s.dir === 1) || signals.find((s) => mv && s.t === mv.base);
  const VMAX = 13.9, DEC = 0.45, ACC = 0.32, DWELL = 70;
  const st = { phase: 'away', timer: 12, honked: false };
  if (mv) { mv.head = mv.length + 5; pose(mv); setVisible(mv, false); }
  function setVisible(tr, on) { if (tr.vis === on) return; tr.vis = on; for (const v of tr.vehicles) if (v.group) v.group.visible = on; }
  function update(dt) {
    if (!mv) return;
    dt = Math.min(dt, 0.1);
    if (st.phase === 'away') {
      st.timer -= dt;
      if (st.timer <= 0) { st.phase = 'arrive'; mv.head = 40 + mv.length; mv.speed = VMAX; st.honked = false; setVisible(mv, true); }
      else return;
    }
    if (st.phase === 'arrive') {
      const togo = mv.stopHead - mv.head;
      const vTarget = Math.min(VMAX, Math.sqrt(Math.max(0, 2 * DEC * togo)));
      mv.speed = Math.max(Math.min(vTarget, mv.speed + ACC * dt), 0);
      if (!st.honked && togo < 650) { st.honked = true; const p = mv.path.at(mv.head); horn({ x: p.x, z: p.z, kind: 'approach', train: 'moving' }); }
      mv.head += mv.speed * dt;
      if (togo < 0.3 || (mv.speed < 0.05 && togo < 3)) { mv.speed = 0; st.phase = 'dwell'; st.timer = DWELL; }
    } else if (st.phase === 'dwell') {
      st.timer -= dt;
      if (st.timer < 8 && starter && starter.aspect !== 1) setAspect(starter, 1);
      if (st.timer <= 0) { st.phase = 'depart'; const p = mv.path.at(mv.head); horn({ x: p.x, z: p.z, kind: 'depart', train: 'moving' }); }
    } else if (st.phase === 'depart') {
      mv.speed = Math.min(VMAX * 1.2, mv.speed + ACC * dt);
      mv.head += mv.speed * dt;
      if (starter && starter.aspect !== 2 && mv.head - mv.length > mv.toPath(starter.s) + 5) setAspect(starter, 2);
      if (mv.head - mv.length > mv.path.len - 60) { st.phase = 'away'; st.timer = 45; setVisible(mv, false); mv.head = mv.length + 5; }
    }
    pose(mv);
    // hide coaches parked off the path ends (sitting in the straight extension) is unnecessary: it is far away
  }
  return {
    update, list: trains,
    snapshot: () => mv && ({...st,head:mv.head,speed:mv.speed,aspect:starter?.aspect}),
    restore(saved) {
      if(!saved || !mv)return;
      Object.assign(st,{phase:saved.phase,timer:saved.timer,honked:saved.honked});
      mv.head=saved.head; mv.speed=saved.speed;
      if(starter && saved.aspect!==undefined)setAspect(starter,saved.aspect);
      setVisible(mv,st.phase!=='away');pose(mv);
    },
    // live state of the timetable train (for audio / HUD / dynamic collision)
    moving: mv ? { get phase() { return st.phase; }, get speed() { return mv.speed; }, headAt: () => mv.path.at(mv.head), length: mv.length } : null,
  };
}
