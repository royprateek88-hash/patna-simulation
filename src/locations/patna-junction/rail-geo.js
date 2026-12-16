// Small geometry accumulator for the Patna Junction railway: flat-shaded quads, oriented boxes, beams and
// prisms written straight into typed arrays, bucketed per material and 200 m tile so every tile of static
// railway is one draw call per material.
import * as THREE from 'three';

const _c = new THREE.Color();
export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; }
  get count() { return this.p.length / 3; }
  // triangle with explicit normal (flat) or computed
  tri(a, b, c, col, uva = [0, 0], uvb = [0, 0], uvc = [0, 0], nrm = null) {
    let nx, ny, nz;
    if (nrm) [nx, ny, nz] = nrm;
    else {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    }
    _c.set(col);
    for (const [v, t] of [[a, uva], [b, uvb], [c, uvc]]) {
      this.p.push(v[0], v[1], v[2]); this.n.push(nx, ny, nz); this.c.push(_c.r, _c.g, _c.b); this.uv.push(t[0], t[1]);
    }
  }
  // quad a b c d (counter-clockwise seen from the front)
  quad(a, b, c, d, col, uv = null, nrm = null) {
    const [ua, ub, uc, ud] = uv || [[0, 0], [1, 0], [1, 1], [0, 1]];
    this.tri(a, b, c, col, ua, ub, uc, nrm); this.tri(a, c, d, col, ua, uc, ud, nrm);
  }
  // per-vertex coloured quad (smooth normals given per corner)
  quadN(a, b, c, d, na, nb, nc, nd, ca, cb, cc, cd, uv) {
    const V = [[a, na, ca, uv[0]], [b, nb, cb, uv[1]], [c, nc, cc, uv[2]], [a, na, ca, uv[0]], [c, nc, cc, uv[2]], [d, nd, cd, uv[3]]];
    for (const [v, n, col, t] of V) { _c.set(col); this.p.push(v[0], v[1], v[2]); this.n.push(n[0], n[1], n[2]); this.c.push(_c.r, _c.g, _c.b); this.uv.push(t[0], t[1]); }
  }
  // oriented box: centre C, half-axis vectors U, V (up-ish), W. skip: set of 'bottom','top','u0','u1','w0','w1'
  obox(C, U, V, W, col, skip = null, uvScale = 0) {
    const P = (su, sv, sw) => [C[0] + U[0] * su + V[0] * sv + W[0] * sw, C[1] + U[1] * su + V[1] * sv + W[1] * sw, C[2] + U[2] * su + V[2] * sv + W[2] * sw];
    const lu = Math.hypot(...U) * 2, lv = Math.hypot(...V) * 2, lw = Math.hypot(...W) * 2;
    const uv = (a, b) => uvScale ? [[0, 0], [a * uvScale, 0], [a * uvScale, b * uvScale], [0, b * uvScale]] : null;
    const F = [
      ['top', P(-1, 1, -1), P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), uv(lw, lu)],
      ['bottom', P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1), uv(lu, lw)],
      ['u1', P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1), uv(lv, lw)],
      ['u0', P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), P(-1, -1, -1), uv(lv, lw)],
      ['w1', P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), uv(lu, lv)],
      ['w0', P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), uv(lu, lv)],
    ];
    // make each face wind outward regardless of the handedness of U, V, W
    const hand = Math.sign(dot(cross(U, V), W)) || 1;
    for (const [name, a, b, c, d, t] of F) {
      if (skip && skip.includes(name)) continue;
      if (hand > 0) this.quad(a, b, c, d, col, t); else this.quad(a, d, c, b, col, t && [t[0], t[3], t[2], t[1]]);
    }
  }
  // axis-aligned-in-yaw box: centre (x, y0..y1, z), half length hl along direction (dx, dz), half width hw
  box(x, z, y0, y1, hl, hw, dx, dz, col, skip = ['bottom']) {
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    this.obox([x, (y0 + y1) / 2, z], [dx * hl, 0, dz * hl], [0, (y1 - y0) / 2, 0], [-dz * hw, 0, dx * hw], col, skip);
  }
  // rectangular beam between two 3D points, w wide (horizontal-ish) x h tall
  beam(a, b, w, h, col, skip = null) {
    const U = [(b[0] - a[0]) / 2, (b[1] - a[1]) / 2, (b[2] - a[2]) / 2];
    const C = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    let W = cross(U, [0, 1, 0]); if (Math.hypot(...W) < 1e-6) W = [1, 0, 0];
    W = scale(norm(W), w / 2);
    const V = scale(norm(cross(W, U)), h / 2);
    this.obox(C, U, V, W, col, skip);
  }
  // n-sided prism (cylinder) between two points, radius r; caps optional
  tube(a, b, r, col, n = 6, caps = false) {
    const d = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    let e1 = cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]); e1 = norm(e1); const e2 = cross(d, e1);
    for (let i = 0; i < n; i++) {
      const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
      const o0 = add(scale(e1, Math.cos(a0) * r), scale(e2, Math.sin(a0) * r)), o1 = add(scale(e1, Math.cos(a1) * r), scale(e2, Math.sin(a1) * r));
      const n0 = norm(o0), n1 = norm(o1);
      this.quadN(add(a, o0), add(a, o1), add(b, o1), add(b, o0), n0, n1, n1, n0, col, col, col, col, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      if (caps) { this.tri(b, add(b, o0), add(b, o1), col, [0, 0], [0, 0], [0, 0], d); }
    }
  }
  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Bucketed builders: bucket(mat, x, z) -> Geo for that material in that tile.
export class Buckets {
  constructor(tile = 200) { this.tile = tile; this.map = new Map(); }
  get(mat, x = 0, z = 0) {
    const key = mat + '|' + Math.floor(x / this.tile) + ',' + Math.floor(z / this.tile);
    let g = this.map.get(key); if (!g) { g = new Geo(); g.mat = mat; this.map.set(key, g); }
    return g;
  }
  meshes(materials, { shadows = {}, lines = {} } = {}) {
    const out = [];
    for (const [key, g] of this.map) {
      if (!g.count) continue;
      const m = materials[g.mat];
      let mesh;
      if (lines[g.mat]) {
        const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); lg.computeBoundingSphere();
        mesh = new THREE.LineSegments(lg, m);
      } else {
        mesh = new THREE.Mesh(g.toGeometry(), m);
        const s = shadows[g.mat] || [false, true]; mesh.castShadow = s[0]; mesh.receiveShadow = s[1];
      }
      mesh.name = 'rail:' + key; mesh.userData.mat = g.mat;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      out.push(mesh);
    }
    // the meshes own typed copies now; release the JS arrays the rail closures would otherwise retain
    this.map.clear();
    return out;
  }
}
