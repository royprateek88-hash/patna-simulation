// Run after district updates. One signed 16-bit stream of district-relative
// decimetres. No building names, heights or facade data needed by the pause map.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {bakeClusters} from './district-clusters.mjs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
const base = fileURLToPath(new URL('../../assets/osm/',import.meta.url));
const entries = new Map();
for (const folder of ['chunks','city/buildings']) {
  const dir = base+folder+'/';
  const manifest = JSON.parse(fs.readFileSync(dir+'index.json'));
  for (const {x,z,buildings} of manifest.tiles)
    entries.set(x+':'+z,{x,z,file:buildings && dir+buildings});
}
const parts = [], overview = [];
let count = 0;
for (const {x,z,file} of entries.values()) {
  if (!file) continue;
  const rows = JSON.parse(gunzipSync(fs.readFileSync(file)));
  if (!rows.length) continue;
  const data = [x,z,rows.length];
  const bounds = Buffer.alloc(rows.length*24);
  let offset = 0;
  for (const {pts,h} of rows) {
    const xs=pts.map(p=>p[0]), zs=pts.map(p=>p[1]);
    for(const value of [Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs),h])
      offset=bounds.writeInt32LE(Math.round(value*10),offset);
    offset=bounds.writeInt32LE((x<<16)|(z&65535),offset);
    data.push(pts.length);
    for (const [a,b] of pts) data.push(Math.round((a-x*500)*10),Math.round((b-z*500)*10));
    count++;
  }
  overview.push(bounds);
  if (data.some(n=>!Number.isInteger(n)||n<-32768||n>32767)) throw Error('Invalid footprint in '+file);
  parts.push(Buffer.from(Int16Array.from(data).buffer));
}
const packed = gzipSync(Buffer.concat(parts),{level:9});
fs.writeFileSync(base+'city/map-footprints.bin.gz',packed);
console.log({count, districts: parts.length, bytes:packed.length});

// After tidy-city-buildings, each footprint can have multiple road-safe
// skyline boxes. Preserve those and refresh only the pause-map polygons.
if (process.argv.includes('--map-only')) process.exit(0);

// Rebuild from authoritative records. An incremental rebuild can retain stale
// skyline boxes for districts whose street-level records were not changed.
const dir=base+'city/buildings/';
const city=JSON.parse(fs.readFileSync(dir+'index.json'));
const previous=[city.overview,city.clusters];
const boxes=Buffer.concat(overview);
const compressed=gzipSync(boxes,{level:9});
city.overview='overview_'+createHash('sha256').update(compressed).digest('hex').slice(0,12)+'.gz';
fs.writeFileSync(dir+city.overview,compressed);
bakeClusters(city,boxes,dir);
for(const name of previous)
  if(![city.overview,city.clusters].includes(name) && /^(overview|clusters)_[a-f0-9]{12}\.gz$/.test(name))
    fs.rmSync(dir+name,{force:true});
