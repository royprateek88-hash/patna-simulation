import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { unpackReflection } from '../../src/env/reflection-bytes.js';
import { publish } from './pack-cast.mjs';

export function packReflections(dir) {
  const result = {};
  for (const stage of ['night','dusk']) {
    const raw = gunzipSync(readFileSync(join(dir, 'patna-'+stage+'.env.gz')));
    const bytes = Buffer.alloc(raw.length);
    const n = raw.length / 8;
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) {
      const at = i*8 + c*2;
      const step = raw.readUInt16LE(at) - (i % 384 ? raw.readUInt16LE(at-8) : 0);
      bytes[2*c*n+i] = step;
      bytes[(2*c+1)*n+i] = step >> 8;
    }
    if (!raw.equals(Buffer.from(unpackReflection(bytes).buffer))) throw Error('Reflection round trip failed');
    result[stage] = publish(dir, stage, gzipSync(bytes,{level:9}));
  }
  return result;
}
