// Nalas, drains and canals near the Ganga Path (OSM waterway lines) -> assets/osm/waterways.json.
//   node tools/osm/fetch.mjs waterways && node tools/osm/waterways.mjs   (build.mjs also runs it)
// Culverts (tunnel=*) are left out: the street or embankment above them is solid. The Ganga, Ganges and Gandak
// lines are left out too: the river is drawn from its water polygons.
// Data (c) OpenStreetMap contributors, ODbL 1.0. See CREDITS.md.
import fs from 'fs';
import path from 'path';
import { locationFromArgs } from './locations.mjs';

const LOC = locationFromArgs();   // --loc <id>, default marine-drive
const CACHE = LOC.cacheDir;
const OUT = LOC.outDir;
const LAT0 = LOC.centre[0], LON0 = LOC.centre[1], RE = 6371008.8, D2R = Math.PI / 180;
const KX = RE * D2R, KZ = RE * D2R * Math.cos(LAT0 * D2R);
const proj = (lat, lon) => [(lat - LAT0) * KX, (lon - LON0) * KZ];
const dm = (v) => Math.round(v * 10);

// typical open width (m) where OSM has no width tag: Patna's unnamed "river" ways here are the city nalas
const WIDTH = { river: 7, canal: 6, stream: 4, drain: 3, ditch: 2 };
const KEEP = 900;   // metres from the Ganga Path centreline

export function buildWaterways() {
  const f = path.join(CACHE, 'waterways.json');
  if (!fs.existsSync(f)) { console.warn('(no cache for waterways: run fetch.mjs waterways; keeping the old file)'); return null; }
  const road = JSON.parse(fs.readFileSync(path.join(OUT, 'road.json'), 'utf8'));
  const C = 100, grid = new Map();
  for (const c of [road.eb, road.wb]) for (let i = 0; i < c.x.length; i += 2) {
    const k = Math.floor(c.x[i] / C) + ',' + Math.floor(c.z[i] / C);
    if (!grid.has(k)) grid.set(k, []); grid.get(k).push([c.x[i], c.z[i]]);
  }
  const near = (x, z) => {
    const r = Math.ceil(KEEP / C), gx = Math.floor(x / C), gz = Math.floor(z / C);
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (const [px, pz] of grid.get(gx + a + ',' + (gz + b)) || []) if (Math.hypot(px - x, pz - z) < KEEP) return true;
    return false;
  };
  const out = [];
  for (const e of JSON.parse(fs.readFileSync(f, 'utf8')).elements) {
    const t = e.tags || {}, type = t.waterway;
    if (e.type !== 'way' || !WIDTH[type] || t.tunnel || /^(Ganga|Ganges|Gandak)$/i.test(t.name || '') || !e.geometry) continue;
    const p = e.geometry.map((g) => proj(g.lat, g.lon));
    // keep the stretch within reach of the road, with one vertex of margin either side
    const on = p.map(([x, z]) => near(x, z));
    let i = 0;
    while (i < p.length) {
      while (i < p.length && !on[i]) i++;
      if (i >= p.length) break;
      let j = i; while (j < p.length && on[j]) j++;
      const run = p.slice(Math.max(0, i - 1), Math.min(p.length, j + 1));
      if (run.length >= 2) {
        const w = Math.max(1.2, Math.min(30, parseFloat(t.width) || WIDTH[type]));
        const flat = []; let px = 0, pz = 0;
        for (const [x, z] of run) { const X = dm(x), Z = dm(z); flat.push(X - px, Z - pz); px = X; pz = Z; }
        out.push([type, dm(w), flat, t.name || undefined].filter((v) => v !== undefined));
      }
      i = j;
    }
  }
  const meta = { src: 'OpenStreetMap contributors, ODbL 1.0', lat0: LAT0, lon0: LON0, axes: 'x = metres north, z = metres east, y = up', built: new Date().toISOString().slice(0, 10) };
  const s = JSON.stringify({ meta, fmt: '[waterway, width dm, [dx,dz...] dm delta from 0, name?]', w: out });
  fs.writeFileSync(path.join(OUT, 'waterways.json'), s);
  console.log('waterways ', (s.length / 1024).toFixed(0) + ' KB', `${out.length} stretches`);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) buildWaterways();
