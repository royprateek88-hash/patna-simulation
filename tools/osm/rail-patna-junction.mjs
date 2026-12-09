// Fetch and bake the railway of Patna Junction (PNBE) for src/locations/patna-junction/rail.js.
//   node tools/osm/rail-patna-junction.mjs [--force]
// Downloads tracks, switches, platforms, foot overbridges and their stairs from the Overpass API into
// tools/osm/cache/patna-junction/rail-raw.json (kept unless --force), then writes the compact local-frame
// bake assets/locations/patna-junction/rail.json (metres, x north / z east of 25.6030 N 85.1370 E).
// Data (c) OpenStreetMap contributors, ODbL 1.0. See CREDITS.md.
import fs from 'fs';
import path from 'path';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, '../..');
const CACHE = path.join(HERE, 'cache', 'patna-junction', 'rail-raw.json');
const OUT = path.join(ROOT, 'assets', 'locations', 'patna-junction', 'rail.json');
// ~2 km E-W x 1.1 km N-S around the station building
const BBOX = [25.598, 85.127, 25.608, 85.147];
const LAT0 = 25.6030, LON0 = 85.1370, RE = 6371008.8, D2R = Math.PI / 180;
const KX = RE * D2R, KZ = RE * D2R * Math.cos(LAT0 * D2R);
const toLocal = (lat, lon) => [(lat - LAT0) * KX, (lon - LON0) * KZ];
// tracks are clipped to this local box (x north, z east)
const CLIP = { x0: -560, x1: 560, z0: -1050, z1: 1050 };
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

async function fetchRaw() {
  const B = BBOX.join(',');
  const q = `[out:json][timeout:120];(way[railway](${B});node[railway](${B});way[public_transport=platform](${B});` +
    `way[building=train_station](${B});way[highway=footway][bridge](${B});way[highway=steps](${B}););out body geom;`;
  let wait = 5000;
  for (let attempt = 0; attempt < 9; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'User-Agent': 'rail-bake/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(180000) });
      const text = await res.text();
      if (res.ok && text.trimStart().startsWith('{')) return text;
      console.warn(`  ${url} -> ${res.status}`);
    } catch (e) { console.warn(`  ${url} -> ${e.message}`); }
    await new Promise((r) => setTimeout(r, wait)); wait = Math.min(wait * 2, 60000);
  }
  throw new Error('Overpass unavailable');
}

if (process.argv.includes('--force') || !fs.existsSync(CACHE)) {
  console.log('fetching Overpass…');
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, await fetchRaw());
}
const raw = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
const r1 = (v) => Math.round(v * 10) / 10;
const flat = (pts) => pts.flatMap(([x, z]) => [r1(x), r1(z)]);
const inside = ([x, z]) => x >= CLIP.x0 && x <= CLIP.x1 && z >= CLIP.z0 && z <= CLIP.z1;

// Clip a polyline to the box, returning the inside runs (with the crossing points).
function clipLine(pts) {
  const runs = []; let cur = null;
  const cross = (a, b) => {
    let t0 = 0, t1 = 1; const dx = b[0] - a[0], dz = b[1] - a[1];
    for (const [p, q] of [[-dx, a[0] - CLIP.x0], [dx, CLIP.x1 - a[0]], [-dz, a[1] - CLIP.z0], [dz, CLIP.z1 - a[1]]]) {
      if (p === 0) { if (q < 0) return null; continue; }
      const t = q / p; if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    }
    return t0 <= t1 ? [[a[0] + dx * t0, a[1] + dz * t0], [a[0] + dx * t1, a[1] + dz * t1]] : null;
  };
  for (let i = 1; i < pts.length; i++) {
    const seg = cross(pts[i - 1], pts[i]);
    if (!seg) { if (cur) { runs.push(cur); cur = null; } continue; }
    if (!cur) cur = [seg[0]];
    cur.push(seg[1]);
    if (!inside(pts[i])) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  return runs.filter((r) => r.length > 1);
}

const out = {
  credit: 'Data (c) OpenStreetMap contributors, ODbL 1.0',
  origin: [LAT0, LON0], frame: 'x north, z east, metres',
  tracks: [], switches: [], crossings: [], platforms: [], fobs: [], steps: [], station: null, building: null,
};
for (const e of raw.elements) {
  const t = e.tags || {};
  if (e.type === 'node') {
    const p = toLocal(e.lat, e.lon);
    if (!inside(p)) continue;
    if (t.railway === 'switch') out.switches.push(flat([p]));
    else if (t.railway === 'crossing' || t.railway === 'level_crossing') out.crossings.push(flat([p]));
    else if (t.railway === 'station') out.station = { p: flat([p]), name: t.name, hi: t['name:hi'], ref: t.ref };
    continue;
  }
  if (e.type !== 'way' || !e.geometry) continue;
  const pts = e.geometry.map((g) => toLocal(g.lat, g.lon));
  if (t.railway === 'rail') {
    const kind = t.usage === 'main' ? 'main' : (t.service || 'main');
    for (const run of clipLine(pts)) out.tracks.push({ id: e.id, kind, el: t.electrified === 'contact_line' ? 1 : 0, name: t.name || undefined, p: flat(run) });
  } else if (t.railway === 'platform' && t.public_transport === 'platform' && t.train === 'yes') {
    out.platforms.push({ ref: t.ref, name: t.name, p: flat(pts.slice(0, -1)) });
  } else if (t.highway === 'footway' && t.bridge) {
    out.fobs.push({ id: e.id, p: flat(pts) });
  } else if (t.highway === 'steps') {
    if (pts.some(inside)) out.steps.push({ id: e.id, p: flat(pts), up: t.incline || undefined });
  } else if (t.building === 'train_station') {
    out.building = { p: flat(pts.slice(0, -1)) };
  }
}
out.tracks.sort((a, b) => a.id - b.id);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));
console.log(`wrote ${path.relative(ROOT, OUT)}: ${out.tracks.length} tracks, ${out.switches.length} switches, ${out.platforms.length} platforms, ${out.fobs.length} FOB decks, ${out.steps.length} stairs, ${(fs.statSync(OUT).size / 1024).toFixed(1)} KB`);
