// Compare the compressed surface against runtime widths on isolated spans.
// Skip intersections, where the union can legitimately be wider.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { cityStreetProfile, streetWidth, STREET_WIDTHS } from '../src/realmap/network.js';
import { ring } from '../src/realmap/data.js';
const read = file => JSON.parse(fs.readFileSync('assets/osm/'+file+'.json'));
const widths = read('city/street-widths').widths;
const ways = Object.assign(read('streets').s, read('city/street-replacements'))
  .concat(read('city/extra-streets'), read('city/osm-additions').streets);
const index = read('city/streets-index');
const tiles = new Map();
for (const {file,x,z,bytes} of index.tiles) {
  const gz = fs.readFileSync('assets/osm/'+(file.startsWith('../') ? 'chunks/'+file.slice(3) : 'city/chunks/'+file));
  assert.equal(gz.length,bytes);
  assert.ok(file.includes(createHash('sha256').update(gz).digest('hex').slice(0,12)));
  const t = gunzipSync(gz);
  assert.equal(t.toString('ascii',0,4),'STM1');
  assert.equal(t.readInt16LE(12),x);
  assert.equal(t.readInt16LE(14),z);
  tiles.set(x+':'+z,t);
}
const counts = {}, checks = {};
let changed = 0;
for (const [cls,br,flat,name,id,profile] of ways) {
  if (br) continue;
  const pts = ring(flat);
  const resolved = cityStreetProfile({cls,pts,name},widths,profile);
  const w = streetWidth({cls,w:resolved[0]});
  assert.ok(w>0 && Number.isFinite(w));
  if (profile) assert.equal(w,profile[0]);
  if (cls < 3 || profile || w >= STREET_WIDTHS[cls]) continue;
  changed++;
  counts[w]=(counts[w]||0)+1;
  if ((checks[w]||0)>=30) continue;
  for (let j=1;j<pts.length;j++) {
    const [x,z]=pts[j-1], [u,v]=pts[j], len=Math.hypot(u-x,v-z);
    if (len<18) continue;
    const a=(x+u)/2, b=(z+v)/2, tx=Math.floor(a/500), tz=Math.floor(b/500);
    const t=tiles.get(tx+':'+tz);
    if (!t) continue;
    // Check for a pair of outer edge segments w/2 either side of the centre.
    let sides=0;
    const n=t.readUInt32LE(16), end=24+n*6;
    for (let k=24;k<end;k+=6) {
      if (t[k+4]!==3) continue;
      const dx=tx*500+(t.readUInt16LE(k)-2)/10-a, dz=tz*500+(t.readUInt16LE(k+2)-2)/10-b;
      const cross=(dx*(v-z)-dz*(u-x))/len;
      if (Math.abs(Math.abs(cross)-w/2)<.09 && Math.hypot(dx,dz)<len*.52) sides |= cross<0?1:2;
    }
    if (sides===3) { checks[w]=(checks[w]||0)+1; break; }
  }
}
for (const w of Object.keys(counts)) assert.ok(checks[w]>=Math.min(counts[w],5),'Missing edge pairs at '+w+'m');
console.log({tiles:tiles.size,changed,counts,checks});
