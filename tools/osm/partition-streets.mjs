// Split the existing unioned STM1 bake at its original tile cuts. Keep each tile's
// source triangles intact so the render surface and walk collision agree at seams.
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function partitionStreets(buffer, dir) {
  if (buffer.toString('ascii', 0, 4) !== 'STM1') throw new Error('Expected STM1 street bake');
  const size = buffer.readUInt16LE(4), count = buffer.readUInt32LE(8);
  const tiles = [];
  fs.mkdirSync(dir, { recursive: true });
  let offset = 12;
  for (let i = 0; i < count; i++) {
    const x = buffer.readInt16LE(offset), z = buffer.readInt16LE(offset + 2);
    const n = buffer.readUInt32LE(offset + 4), indices = buffer.readUInt32LE(offset + 8);
    const end = Math.ceil((offset + 12 + n * 6 + indices * (n > 65535 ? 4 : 2)) / 4) * 4;
    const one = Buffer.concat([buffer.subarray(0, 12), buffer.subarray(offset, end)]);
    one.writeUInt32LE(1, 8);
    if (one.readUInt16LE(6) === 7) {
      // Keep the six-layer tiles byte-identical when only one corridor needs yellow edge paint.
      let hasEdgePaint = false;
      for (let v = 0; v < n && !hasEdgePaint; v++) hasEdgePaint = one[28 + v * 6] === 6;
      if (!hasEdgePaint) one.writeUInt16LE(6, 6);
    }
    const compressed = gzipSync(one, { level: 9 });
    const hash = createHash('sha256').update(compressed).digest('hex').slice(0, 12);
    const file = x + '_' + z + '_' + hash + '.bin.gz';
    fs.writeFileSync(path.join(dir, file), compressed);
    tiles.push({ x, z, file, bytes: compressed.length });
    offset = end;
  }
  if (offset !== buffer.length) throw new Error('Street tile boundary mismatch');
  return { size, tiles };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2] || 'assets/osm';
  partitionStreets(gunzipSync(fs.readFileSync(path.join(dir, 'streetmesh.bin.gz'))), path.join(dir, 'chunks'));
}
