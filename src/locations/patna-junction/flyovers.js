import * as THREE from 'three';
import { SpatialGrid } from '../../realmap/city.js';
import { GROUND } from '../../realmap/data.js';
import { STREET_WIDTHS, roadFrame } from '../../realmap/network.js';
import { segDist } from './contacts.js';

export function buildFlyovers(raised,T) {
  const decks = new SpatialGrid(40), deckSegs = [];
  {
    const col = new THREE.Color(0x4a4b4e), wallC = new THREE.Color(0xb0aa9e), pierC = new THREE.Color(0xa8a398);
    for (const s of raised) {
      const hw = STREET_WIDTHS[s.cls] / 2 * (s.oneway ? 0.8 : 1);
      const fr = roadFrame(s.pts);
      const P = (i, side, dy = 0) => [s.pts[i][0] + fr[i][0] * hw * side, GROUND + s.y[i] + dy, s.pts[i][1] + fr[i][1] * hw * side];
      let run = 0;
      for (let i = 0; i + 1 < s.pts.length; i++) {
        const j = i + 1, [ax, az] = s.pts[i], [bx, bz] = s.pts[j], L = Math.hypot(bx - ax, bz - az);
        if (L < 0.05) continue;
        const ya = s.y[i], yb = s.y[j];
        const seg = { ax, az, bx, bz, ya, yb, hw, cls: s.cls, br: s.br };
        deckSegs.push(seg); decks.addBox(Math.min(ax, bx) - hw, Math.min(az, bz) - hw, Math.max(ax, bx) + hw, Math.max(az, bz) + hw, seg);
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        T.get(mx, mz, 'deck').quad(P(i, 1, 0.06), P(i, -1, 0.06), P(j, -1, 0.06), P(j, 1, 0.06), [0, 1, 0], null, col);
        if (Math.max(ya, yb) < 0.3) continue;
        for (const side of [1, -1]) {
          // parapet (crash barrier) 0.9 m, and the deck edge / ramp retaining wall down to the ground
          const B = T.get(mx, mz, 'conc'), o = [fr[i][0] * side, 0, fr[i][1] * side];
          B.quad(P(i, side, 0.06), P(j, side, 0.06), P(j, side, 1.0), P(i, side, 1.0), o, null, wallC);
          B.quad(P(i, side * 0.97, 1.0), P(j, side * 0.97, 1.0), P(j, side * 0.97, 0.06), P(i, side * 0.97, 0.06), [-o[0], 0, -o[2]], null, wallC);
          B.quad(P(i, side, 1.0), P(j, side, 1.0), P(j, side * 0.97, 1.0), P(i, side * 0.97, 1.0), [0, 1, 0], null, wallC);
          if (!s.br) B.quad(P(i, side, 0.06), P(j, side, 0.06), [P(j, side)[0], GROUND, P(j, side)[2]], [P(i, side)[0], GROUND, P(i, side)[2]], o, null, wallC);
          else B.quad(P(i, side, 0.06), P(j, side, 0.06), P(j, side, -1.4), P(i, side, -1.4), o, null, wallC);
        }
        if (s.br) {
          // soffit and a pier every ~30 m
          T.get(mx, mz, 'conc').quad(P(i, 1, -1.4), P(i, -1, -1.4), P(j, -1, -1.4), P(j, 1, -1.4), [0, -1, 0], null, wallC);
          for (run += L; run > 30; run -= 30) {
            const t = 1 - (run - 30) / L, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = ya + (yb - ya) * t;
            const B = T.get(x, z, 'conc'), r = 0.9, h = y - 1.4;
            const ux = fr[i][0], uz = fr[i][1];
            for (const [p, q] of [[[1, 1], [1, -1]], [[1, -1], [-1, -1]], [[-1, -1], [-1, 1]], [[-1, 1], [1, 1]]]) {
              const a = [x + ux * r * p[0] * 1.6 + uz * r * p[1], GROUND, z + uz * r * p[0] * 1.6 - ux * r * p[1]];
              const b = [x + ux * r * q[0] * 1.6 + uz * r * q[1], GROUND, z + uz * r * q[0] * 1.6 - ux * r * q[1]];
              const nx = (a[0] + b[0]) / 2 - x, nz = (a[2] + b[2]) / 2 - z;
              B.quad(a, b, [b[0], GROUND + h, b[2]], [a[0], GROUND + h, a[2]], [nx, 0, nz], null, pierC);
            }
            // pier cap under the deck
            const cw = hw * 0.8;
            B.quad([x + ux * cw, GROUND + h, z + uz * cw], [x - ux * cw, GROUND + h, z - uz * cw], [x - ux * cw, GROUND + h - 1.2, z - uz * cw], [x + ux * cw, GROUND + h - 1.2, z + uz * cw], [uz, 0, -ux], null, pierC);
            B.quad([x + ux * cw, GROUND + h, z + uz * cw], [x - ux * cw, GROUND + h, z - uz * cw], [x - ux * cw, GROUND + h - 1.2, z - uz * cw], [x + ux * cw, GROUND + h - 1.2, z + uz * cw], [-uz, 0, ux], null, pierC);
          }
        }
      }
    }
  }
  const dq = new Set();
  const deckAt = (x, z, y) => {
    let best = null, bd = 1e9; dq.clear();
    for (const s of decks.around(x, z, 1, dq)) {
      const [d, t] = segDist(x, z, s.ax, s.az, s.bx, s.bz);
      if (d > s.hw) continue;
      const h = s.ya + (s.yb - s.ya) * t;
      if (h < 0.05) continue;
      // At a fork, wheels following the descending lane must leave the
      // level deck even while the two edge strips still overlap.
      const k = y === undefined ? -h : Math.abs(h - y) + d * .45;
      if (k < bd) { bd = k; best = h + 0.06; }
    }
    return best;
  };
  return { decks, deckSegs, deckAt };
}
