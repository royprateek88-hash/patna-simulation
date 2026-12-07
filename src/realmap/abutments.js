// Abutment walls where the Ganga Path viaduct meets its embankment.
// road.js draws the embankment as an open shell (asphalt on top, side slopes, river-side pitching in
// riverside.js) and the viaduct as deck + soffit + box girders. At each bridge end nothing closed the
// earth fill, so from a street passing under the span one looked up into the hollow embankment and saw
// the carriageway from below: cars, buses, the median hedge and the parapets hanging upside down.
// A vertical concrete wall at every bridge/embankment change closes the fill's whole cross-section.
import * as THREE from 'three';
import { Tiles } from './batch.js';
import { EMB, CW_IN, PARAPET } from './data.js';
import { concreteLook } from './road-look.js';

const MEDIAN_MAX = 14;   // as road.js: wider gaps are separated carriageways with their own inner slope

export function buildAbutments(cws, { noRiverSlope = true } = {}) {
  const T = new Tiles(500), cWall = new THREE.Color(0xa8a398);
  let walls = 0;
  for (const c of cws) {
    const P = (k, off, y) => [c.x[k] + c.nx[k] * off, y + c.elevation(k), c.z[k] + c.nz[k] * off];
    for (let k = 1; k < c.n - 1; k++) {
      if (c.b[k - 1] === c.b[k]) continue;
      // segment k-1 is embankment and k the span (wall faces forward), or the other way round
      const L = Math.hypot(c.x[k + 1] - c.x[k - 1], c.z[k + 1] - c.z[k - 1]) || 1, sgn = c.b[k] === 1 ? 1 : -1;
      const face = [(c.x[k + 1] - c.x[k - 1]) / L * sgn, 0, (c.z[k + 1] - c.z[k - 1]) / L * sgn];
      const B = T.get(c.x[k], c.z[k], 'conc'), top = -0.4, foot = -EMB - 1.6;
      const sep = c.gap[k] > MEDIAN_MAX, lo = sep ? CW_IN - 0.5 : -c.gap[k], out = PARAPET + 0.15;
      // under the carriageway, from the median line (or the inner parapet) to the outer parapet
      B.quad(P(k, lo, top), P(k, out, top), P(k, out, foot), P(k, lo, foot), face, null, cWall);
      // the outer slope's wedge: road.js' 1:2 earth slope, or on the river side the stone pitching
      const river = noRiverSlope && c.dir === 1;
      const toe = river ? out + 22.6 : out + EMB * 2, toeY = river ? -11.6 : -EMB - 0.3;
      B.quad(P(k, out, top), P(k, toe, toeY), P(k, toe, foot), P(k, out, foot), face, null, cWall);
      if (sep) {
        const w = Math.min(EMB * 2, c.gap[k] - 0.5 + CW_IN);
        B.quad(P(k, lo, top), P(k, lo - w, -EMB - 0.3), P(k, lo - w, foot), P(k, lo, foot), face, null, cWall);
      }
      walls++;
    }
  }
  // The two carriageways' spans rarely start at the same place. Between the two abutments one side is still
  // embankment while the other is already open underneath: close the fill along the median line there too.
  const ends = cws.flatMap((c) => { const e = []; for (let k = 1; k < c.n - 1; k++) if (c.b[k - 1] !== c.b[k]) e.push([c.x[k], c.z[k]]); return e; });
  for (const c of cws) {
    const o = cws.find((d) => d !== c);
    if (!o) break;
    const P = (k, off, y) => [c.x[k] + c.nx[k] * off, y + c.elevation(k), c.z[k] + c.nz[k] * off];
    for (let i = 0; i + 1 < c.n; i++) {
      if (c.b[i] === 1 || c.b[i + 1] === 1 || c.gap[i] > MEDIAN_MAX) continue;
      if (!ends.some(([x, z]) => Math.hypot(c.x[i] - x, c.z[i] - z) < 90)) continue;
      // the partner's sample facing this one, across the median
      const mx = c.x[i] - c.nx[i] * c.gap[i] * 2, mz = c.z[i] - c.nz[i] * c.gap[i] * 2;
      let best = 1e9, bj = 0;
      for (let j = 0; j < o.n; j++) { const d = (o.x[j] - mx) ** 2 + (o.z[j] - mz) ** 2; if (d < best) { best = d; bj = j; } }
      if (best > 30 * 30 || o.b[bj] !== 1) continue;
      const j = i + 1, B = T.get(c.x[i], c.z[i], 'conc'), foot = -EMB - 1.6;
      B.quad(P(i, -c.gap[i], -0.4), P(j, -c.gap[j], -0.4), P(j, -c.gap[j], foot), P(i, -c.gap[i], foot), [-c.nx[i], 0, -c.nz[i]], null, cWall);
      walls++;
    }
  }
  const mat = concreteLook();
  return { meshes: T.meshes({ conc: mat }, { shadow: { conc: true } }), walls };
}
