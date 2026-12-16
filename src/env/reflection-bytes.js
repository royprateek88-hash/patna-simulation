// Restore byte planes of the RGBA16F cube atlas without converting to floats.
// Treat float bit patterns as wrapping 16-bit integers for exact deltas.
export function unpackReflection(bytes) {
  const pixels = 384 * 512;
  if (bytes.length !== pixels * 8) throw Error('Bad reflection atlas length');
  const words = new Uint16Array(pixels * 4);
  for (let channel = 0; channel < 4; channel++) {
    const p = channel * 2 * pixels;
    let prev = 0;
    for (let i = 0; i < pixels; i++) {
      if (i % 384 === 0) prev = 0;
      prev = (prev + bytes[p+i] + (bytes[p+pixels+i] << 8)) & 65535;
      words[i*4+channel] = prev;
    }
  }
  return words;
}
