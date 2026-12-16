import { AVATARS, HERO } from '../src/core/avatar-roster.js';
// Verify release motion against the original packed values, independent of
// clip ordering, shared storage and offsets. No animation samples may change.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

function signature(file) {
  const bytes = gunzipSync(readFileSync(file));
  const n = bytes.readUInt32LE(0);
  const header = JSON.parse(bytes.toString('utf8',4,n + 4));
  let at = 4 + Math.ceil(n/4)*4;
  const times = header.times.map(size => bytes.subarray(at, at += size*4));
  if (header.bytePlanes) {
    const half = (bytes.length-at)/2;
    const planes = Buffer.from(bytes.subarray(at));
    for (let i=0;i<half;i++) bytes.writeUInt16LE(planes[i]+256*planes[i+half],at+i*2);
  }
  const tracks = new Map();
  for (const [offset,count,width,t,scale] of header.tracks) {
    const hash = createHash('sha256').update(times[t]).update(JSON.stringify([count,width,scale]));
    tracks.set(offset,hash.update(bytes.subarray(at,at += count*width*2)).digest('hex'));
  }
  assert.equal(at, bytes.length);
  for (const person of Object.values(header.people)) for (const clip of Object.values(person.clips)) {
    for (const track of clip.tracks) {
      assert.ok(tracks.has(track[1]));
      track[1] = tracks.get(track[1]);
    }
  }
  return header.people;
}

const out = process.argv[2];
for (const path of ['anims','pedestrians','pedestrians/adults']) {
  const dir = join(out,'assets',path);
  const source = signature(join(dir, path === 'anims' ? 'crowd-motion.bin.gz':'motion.bin.gz'));
  const files = readdirSync(dir).filter(f=>/^(motion|crowd)-[a-f0-9]{20}\.bin\.gz$/.test(f));
  const packed = {};
  for (const file of files) {
    const group = signature(join(dir,file));
    for (const id of Object.keys(group)) assert.ok(!packed[id], 'Duplicate rig ' + id);
    Object.assign(packed,group);
  }
  const ids = path === 'anims' ? [...new Set([...AVATARS, HERO.body])] : JSON.parse(readFileSync(join(dir,'roster.json')))
    .filter(row=>row.role !== 'student' && !row.id.startsWith('campus-')).map(row=>row.id);
  assert.deepEqual(Object.keys(packed).sort(), ids.sort());
  for (const id of ids) assert.deepEqual(packed[id], source[id]);
  console.log(path, ids.length, 'rigs matched');
}
