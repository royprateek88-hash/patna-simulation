// Nalas, drains and canals beside the Ganga Path (OSM waterway lines, assets/osm/waterways.json, built by
// tools/osm/waterways.mjs). Each is a strip of still, murky water laid on the ground: earth-banked nalas get a
// band of wet earth and grass either side, lined drains and canals a low brick-and-plaster kerb.
// Gaps are left where a street, a ramp or the Ganga Path embankment crosses (the culvert is under the road).
import * as THREE from 'three';
import { Tiles } from './batch.js';

const pair = (flat) => { const p = []; let x = 0, z = 0; for (let i = 0; i < flat.length; i += 2) { x += flat[i]; z += flat[i + 1]; p.push([x / 10, z / 10]); } return p; };
const LINED = { drain: 1, canal: 1 };

// records: waterways.json `w`; groundAt(x, z): terrain; clear(x, z, r): true where nothing else is built
// within r of (x, z) (no street, ramp, embankment, river); returns { tiles, count, length }
export function buildWaterways(records, groundAt, clear) {
  const tiles = new Tiles(500), mud = new THREE.Color(0x6f6450), kerb = new THREE.Color(0x9c958a), kerbTop = new THREE.Color(0xb3ab9e);
  let length = 0;
  for (const [type, wdm, flat] of records || []) {
    const hw = wdm / 20, lined = !!LINED[type], bank = lined ? 0.3 : 2.6;
    // Chaikin twice, then samples every 2.5 m
    let p = pair(flat);
    for (let k = 0; k < 2; k++) { const q = [p[0]]; for (let i = 0; i + 1 < p.length; i++) { const [a, b] = [p[i], p[i + 1]]; q.push([a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25], [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]); } q.push(p.at(-1)); p = q; }
    const s = [];
    for (let i = 0; i + 1 < p.length; i++) {
      const [ax, az] = p[i], [bx, bz] = p[i + 1], L = Math.hypot(bx - ax, bz - az);
      for (let t = 0; t < L; t += 2.5) s.push([ax + (bx - ax) * t / L, az + (bz - az) * t / L]);
    }
    s.push(p.at(-1));
    if (s.length < 3) continue;
    const n = s.length, nx = new Float64Array(n), nz = new Float64Array(n), y = new Float64Array(n), ok = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const a = s[Math.max(0, i - 1)], b = s[Math.min(n - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      nx[i] = -(b[1] - a[1]) / L; nz[i] = (b[0] - a[0]) / L;
      const [x, z] = s[i];
      // the water lies on the lowest ground across the strip
      y[i] = Math.min(groundAt(x, z), groundAt(x + nx[i] * hw, z + nz[i] * hw), groundAt(x - nx[i] * hw, z - nz[i] * hw));
      ok[i] = clear(x, z, hw + bank) ? 1 : 0;
    }
    // a still surface: no step steeper than 1 in 200 between neighbours
    for (let pass = 0; pass < 2; pass++) for (let i = 1; i < n; i++) y[i] = Math.min(y[i], y[i - 1] + 0.0125);
    for (let i = n - 2; i >= 0; i--) y[i] = Math.min(y[i], y[i + 1] + 0.0125);
    // pieces shorter than 8 m between crossings are left out
    for (let i = 0; i < n; i++) if (ok[i]) { let j = i; while (j < n && ok[j]) j++; if (j - i < 4) for (let k = i; k < j; k++) ok[k] = 0; i = j; }
    const P = (i, u, dy) => [s[i][0] + nx[i] * u, y[i] + dy, s[i][1] + nz[i] * u];
    const along = new Float64Array(n); for (let i = 1; i < n; i++) along[i] = along[i - 1] + Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
    for (let i = 0; i + 1 < n; i++) {
      if (!ok[i] || !ok[i + 1]) continue;
      const j = i + 1, mx = (s[i][0] + s[j][0]) / 2, mz = (s[i][1] + s[j][1]) / 2;
      length += Math.hypot(s[j][0] - s[i][0], s[j][1] - s[i][1]);
      tiles.get(mx, mz, 'water').quad(P(i, -hw, 0.07), P(i, hw, 0.07), P(j, hw, 0.07), P(j, -hw, 0.07), [0, 1, 0],
        [[-hw / 6, along[i] / 6], [hw / 6, along[i] / 6], [hw / 6, along[j] / 6], [-hw / 6, along[j] / 6]]);
      for (const side of [-1, 1]) {
        const e = hw * side, o = (hw + bank) * side, want = [nx[i] * side, 0, nz[i] * side];
        if (lined) {
          // kerb: inner face, top, outer face (0.35 m above the ground, 0.3 m thick)
          tiles.get(mx, mz, 'conc').quad(P(i, e, 0.07), P(j, e, 0.07), P(j, e, 0.42), P(i, e, 0.42), [-want[0], 0, -want[2]], null, kerb);
          tiles.get(mx, mz, 'conc').quad(P(i, e, 0.42), P(j, e, 0.42), P(j, o, 0.42), P(i, o, 0.42), [0, 1, 0], null, kerbTop);
          tiles.get(mx, mz, 'conc').quad(P(i, o, 0.42), P(j, o, 0.42), [s[j][0] + nx[j] * o, groundAt(s[j][0] + nx[j] * o, s[j][1] + nz[j] * o) - 0.1, s[j][1] + nz[j] * o],
            [s[i][0] + nx[i] * o, groundAt(s[i][0] + nx[i] * o, s[i][1] + nz[i] * o) - 0.1, s[i][1] + nz[i] * o], want, null, kerb);
        } else {
          // a low earth bund: up from the water's edge to a crest, then down to the ground
          const c = (hw + 1.1) * side;
          const g = (k, u) => { const x = s[k][0] + nx[k] * u, z = s[k][1] + nz[k] * u; return [x, Math.max(groundAt(x, z), y[k]) + 0.04, z]; };
          tiles.get(mx, mz, 'bank').quad(P(i, e, 0.03), P(j, e, 0.03), P(j, c, 0.5), P(i, c, 0.5), [0, 1, 0], null, mud);
          tiles.get(mx, mz, 'bank').quad(P(i, c, 0.5), P(j, c, 0.5), g(j, o), g(i, o), [0, 1, 0], null, mud);
        }
      }
    }
  }
  return { tiles, length };
}

// still nala water: dark, green-black with algae, glassy with a slow ripple (normal map tiles every 6 m)
export function channelMaterial(normalMap) {
  const nm = normalMap?.clone?.();
  if (nm) { nm.wrapS = nm.wrapT = THREE.RepeatWrapping; nm.needsUpdate = true; }
  return new THREE.MeshStandardMaterial({ color: 0x1f2616, roughness: 0.14, metalness: 0, normalMap: nm || null, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
}
