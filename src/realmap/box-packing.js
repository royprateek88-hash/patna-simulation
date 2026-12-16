// City boxes are in decimetres. The tile key packs two signed 16-bit
// coordinates. Store local origins and spans without rounding the source.
export function unpackBoxes(bytes) {
  if (!bytes.length || bytes.length % 14) throw Error('Invalid packed building index');
  const n = bytes.length / 14;
  const records = new Int32Array(n * 6);
  for (let i = 0, at = 0; i < n; i++, at += 6) {
    for (let k = 0; k < 5; k++) {
      const p = i + k * 2 * n;
      records[at + k] = (bytes[p] | bytes[p+n] << 8) << 16 >> 16;
    }
    const p = i + 10*n;
    const tile = bytes[p] | bytes[p+n] << 8 | bytes[p+2*n] << 16 | bytes[p+3*n] << 24;
    records[at+5] = tile;
    records[at] += (tile >> 16) * 5000;
    records[at+1] += (tile << 16 >> 16) * 5000;
    records[at+2] += records[at];
    records[at+3] += records[at+1];
  }
  return records.buffer;
}
