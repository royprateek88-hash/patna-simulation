// The game overrides two embedded fallback textures as soon as Golghar
// loads. Ship the final WebPs in those slots, preserving every other view.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

export function packGolghar(dir) {
  const model = readFileSync(join(dir,'golghar.glb'));
  const start = 20 + model.readUInt32LE(12);
  const doc = JSON.parse(model.toString('utf8',20,start));
  const material = doc.materials.find(m=>m.name === 'weathered_lime');
  const images = new Map();
  for (const [slot, channel] of [[material.pbrMetallicRoughness.baseColorTexture,'albedo'],[material.normalTexture,'normal']]) {
    const image = doc.images[doc.textures[slot.index].extensions.EXT_texture_webp.source];
    assert.equal(image.mimeType, 'image/webp');
    assert.equal(doc.textures.filter(t=>t.extensions.EXT_texture_webp.source === doc.images.indexOf(image)).length,1);
    assert.equal(doc.materials.filter(m=>m.pbrMetallicRoughness?.baseColorTexture?.index === slot.index ||
      m.normalTexture?.index === slot.index).length,1);
    images.set(image.bufferView,readFileSync(join(dir,'golghar-wall-'+channel+'.webp')));
  }
  const chunks = [];
  let size = 0;
  for (const [i, view] of doc.bufferViews.entries()) {
    assert.equal(view.buffer,0);
    const pos = start + 8 + (view.byteOffset || 0);
    const bytes = images.get(i) || model.subarray(pos,pos + view.byteLength);
    const pad = Buffer.alloc((4 - bytes.length % 4) % 4);
    chunks.push(bytes,pad);
    view.byteOffset = size;
    view.byteLength = bytes.length;
    size += bytes.length + pad.length;
  }
  doc.buffers[0].byteLength = size;
  const json = Buffer.from(JSON.stringify(doc));
  const head = Buffer.alloc(20 + Math.ceil(json.length/4)*4,32);
  model.copy(head,0,0,20);
  head.writeUInt32LE(head.length + 8 + size,8);
  head.writeUInt32LE(head.length - 20,12);
  json.copy(head,20);
  const bin = Buffer.from(model.subarray(start,start+8));
  bin.writeUInt32LE(size);
  const result = Buffer.concat([head,bin,...chunks]);
  const name = 'golghar-'+createHash('sha256').update(result).digest('hex').slice(0,20)+'.glb';
  writeFileSync(join(dir,name),result);
  return name;
}
