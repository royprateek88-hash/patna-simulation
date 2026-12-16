import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { unpackBoxes } from '../../src/realmap/box-packing.js';
import { publish } from './pack-cast.mjs';

export function packBoxes(dir) {
  const index = JSON.parse(readFileSync(join(dir, 'index.json')));
  const files = {};
  for (const name of ['overview','clusters']) {
    const input = gunzipSync(readFileSync(join(dir,index[name])));
    if (!input.length || input.length % 24) throw Error('Invalid city records');
    const n = input.length / 24;
    const body = Buffer.alloc(n * 14);
    for (let i = 0, at = 0; i < n; i++, at += 24) {
      const tile = input.readInt32LE(at+20);
      const x = input.readInt32LE(at), z = input.readInt32LE(at+4);
      const fields = [x - (tile >> 16)*5000, z - (tile << 16 >> 16)*5000,
        input.readInt32LE(at+8) - x, input.readInt32LE(at+12) - z, input.readInt32LE(at+16)];
      for (let k = 0; k < 5; k++) {
        const p = i + 2*k*n;
        body[p] = fields[k];
        body[p+n] = fields[k] >> 8;
      }
      for (let k = 0; k < 4; k++) body[i+(10+k)*n] = tile >> (8*k);
    }
    // Skip the optimization if a future bake has a span outside int16.
    if (!Buffer.from(unpackBoxes(body)).equals(input)) continue;
    const packed = gzipSync(body, {level:9});
    files[index[name]] = publish(dir,name,packed);
  }
  return files;
}
