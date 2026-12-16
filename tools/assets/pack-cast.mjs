import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { unpackModels } from '../../src/core/model-pack.js';

const hash = b => createHash('sha256').update(b).digest('hex');
const readJSON = (data, start, size) => JSON.parse(data.toString('utf8', start, start + size));
function encode(index, chunks, align = 1) {
  const json = Buffer.from(JSON.stringify(index));
  const header = Buffer.alloc(4 + Math.ceil(json.length / align) * align);
  header.writeUInt32LE(json.length);
  json.copy(header, 4);
  return gzipSync(Buffer.concat([header, ...chunks]), { level: 9 });
}

export function packModels(folder, ids, shared) {
  const chunks = [], seen = new Map(), index = {};
  let total = 0;
  function add(bytes) {
    const key = hash(bytes);
    if (shared?.has(key)) return shared.get(key);
    if (!seen.has(key)) {
      seen.set(key, [total, bytes.length]);
      chunks.push(bytes);
      total += bytes.length;
    }
    return seen.get(key);
  }
  const originals = ids.map(id => readFileSync(join(folder, id + '.glb')));
  originals.forEach((data, i) => {
    const n = data.readUInt32LE(12);
    const { bufferViews } = readJSON(data, 20, n);
    const parts = [];
    let at = 0;
    for (const view of bufferViews.sort((a,b) => (a.byteOffset || 0) - (b.byteOffset || 0))) {
      const start = 28 + n + (view.byteOffset || 0);
      if (start < at) continue;
      if (start > at) parts.push(add(data.subarray(at, start)));
      at = start + view.byteLength;
      parts.push(add(data.subarray(start, at)));
    }
    if (at < data.length) parts.push(add(data.subarray(at)));
    index[ids[i]] = { size: data.length, parts };
  });
  const packed = encode(index, chunks);
  const raw = gunzipSync(packed);
  const decoded = unpackModels(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), ids, shared?.bytes);
  decoded.forEach((glb, i) => assert.ok(originals[i].equals(Buffer.from(glb)), ids[i]));
  return packed;
}

// Retain every clip for every runtime rig. Only skip rigs already excluded by
// the cast loader. Keep the existing format, scales, timestamps and Int16 deltas.
export function motionPack(file, ids) {
  const data = gunzipSync(readFileSync(file));
  const n = data.readUInt32LE(0);
  const source = readJSON(data, 4, n);
  assert.equal(source.format, 2);
  let at = 4 + Math.ceil(n / 4) * 4;
  const times = source.times.map(count => data.subarray(at, at += count * 4));
  const byOffset = new Map();
  for (const [offset, count, width, t, scale] of source.tracks) {
    const bytes = data.subarray(at, at += count * width * 2);
    byOffset.set(offset, { count, width, t, scale, bytes });
  }
  assert.equal(at, data.length);
  const output = { format: 2, total: 0, times: source.times, tracks: [], people: {} };
  const steps = [], offsets = new Map();
  const bindings = [];
  for (const id of ids ?? Object.keys(source.people)) {
    const person = output.people[id] = source.people[id];
    for (const [name, clip] of Object.entries(person.clips)) for (const track of clip.tracks) {
      bindings.push({ key: name + '/' + track[0], track });
    }
  }
  // Keep matching joints for the same action within gzip's 32 KiB window.
  bindings.sort((a,b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  for (const {track} of bindings) {
    const { count, width, t, scale, bytes } = byOffset.get(track[1]);
    assert.equal(track[2], count);
    const key = [count, width, t, scale, hash(bytes)].join('/');
    if (!offsets.has(key)) {
      offsets.set(key, output.total);
      output.tracks.push([output.total, count, width, t, scale]);
      output.total += count * (1 + width);
      steps.push(bytes);
    }
    track[1] = offsets.get(key);
  }
  // Separate the high and low bytes of the signed deltas. Most high
  // bytes are 00/ff, and gzip can then exploit runs across track boundaries.
  const interleaved = Buffer.concat(steps);
  const planes = Buffer.alloc(interleaved.length);
  const count = planes.length / 2;
  for (let i = 0; i < count; i++) {
    planes[i] = interleaved[i*2];
    planes[i+count] = interleaved[i*2+1];
  }
  output.bytePlanes = true;
  return encode(output, [...times, planes], 4);
}

export function publish(folder, stem, bytes) {
  const file = stem + '-' + hash(bytes).slice(0, 20) + '.bin.gz';
  writeFileSync(join(folder, file), bytes);
  return file;
}
export function packCast(folder) {
  const entries = JSON.parse(readFileSync(join(folder, 'roster.json'), 'utf8'));
  const active = entries.filter(e => e.role !== 'student' && !/^campus-/.test(e.id));
  // A separate, content-addressed dictionary keeps common images out of
  // both packs. Only shared views are retained until the patrol is requested.
  const shared = new Map();
  const common = [], street = new Set();
  let size = 0;
  for (const police of [false,true]) for (const {id,role} of active) {
    if ((role === 'police') !== police) continue;
    const data = readFileSync(join(folder,id+'.glb'));
    const n = data.readUInt32LE(12);
    for (const v of readJSON(data,20,n).bufferViews) {
      if (v.byteLength < 512) continue;
      const at = 28+n+(v.byteOffset || 0);
      const bytes = data.subarray(at,at+v.byteLength), key = hash(bytes);
      if (!police) street.add(key);
      else if (street.has(key) && !shared.has(key)) {
        shared.set(key,[size,bytes.length,1]);
        common.push(bytes);
        size += bytes.length;
      }
    }
  }
  shared.bytes = Buffer.concat(common);
  function group(rows) {
    const ids = rows.map(e => e.id);
    return {
      models: publish(folder, 'models', packModels(folder, ids, shared)),
      motion: publish(folder, 'motion', motionPack(join(folder, 'motion.bin.gz'), ids)),
    };
  }
  const patrol = active.filter(e => e.role === 'police');
  if (!patrol.length) return group(active);
  const dictionary = size ? publish(folder,'shared',gzipSync(shared.bytes,{level:9})) : undefined;
  return { dictionary, ...group(active.filter(e => e.role !== 'police')), patrol: { ...group(patrol), count: patrol.length } };
}
