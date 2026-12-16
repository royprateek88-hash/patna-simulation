// Worker: compacts a released tile's geometry arrays (and expands them again). No imports, plain typed arrays.
//   pack:   normals -> 2 x int16 octahedral, colours -> constant or 3 x uint16, everything else as is; then deflate
//   unpack: the reverse. Positions, uvs and indices are bit-exact, normals within 1e-4, colours within 2e-5.
const oct = (x, y, z) => {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / s, v = y / s;
  if (z < 0) { const a = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1), b = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1); u = a; v = b; }
  return [Math.round(u * 32767), Math.round(v * 32767)];
};
const unoct = (a, b, out, o) => {
  let u = a / 32767, v = b / 32767, z = 1 - Math.abs(u) - Math.abs(v);
  if (z < 0) { const t = u; u = (1 - Math.abs(v)) * (t >= 0 ? 1 : -1); v = (1 - Math.abs(t)) * (v >= 0 ? 1 : -1); }
  const L = Math.hypot(u, v, z) || 1;
  out[o] = u / L; out[o + 1] = v / L; out[o + 2] = z / L;
};
const TYPES = { Float32Array, Uint16Array, Uint32Array, Int16Array, Int8Array, Uint8Array, Int32Array };

async function deflate(buf) { return new Response(new Blob([buf]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer(); }
async function inflate(buf) { return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer(); }

async function pack({ attrs }) {
  const parts = [], meta = [];
  for (const a of attrs) {
    const arr = a.array, m = { name: a.name, type: arr.constructor.name, length: arr.length, mode: 'raw' };
    if (a.name === 'normal' && arr instanceof Float32Array && a.itemSize === 3) {
      const q = new Int16Array(arr.length / 3 * 2);
      for (let i = 0, j = 0; i < arr.length; i += 3, j += 2) { const [u, v] = oct(arr[i], arr[i + 1], arr[i + 2]); q[j] = u; q[j + 1] = v; }
      m.mode = 'oct'; parts.push(q);
    } else if (a.name === 'color' && arr instanceof Float32Array) {
      let same = true, max = 0;
      for (let i = 0; i < arr.length; i++) { if (arr[i] !== arr[i % a.itemSize]) same = false; if (arr[i] > max) max = arr[i]; }
      if (same) { m.mode = 'const'; m.value = Array.from(arr.subarray(0, a.itemSize)); m.itemSize = a.itemSize; }
      else if (arr.every((x) => x >= 0)) {
        const q = new Uint16Array(arr.length), k = 65535 / (max || 1);
        for (let i = 0; i < arr.length; i++) q[i] = Math.round(arr[i] * k);
        m.mode = 'u16'; m.max = max || 1; parts.push(q);
      } else parts.push(arr);
    } else parts.push(arr);
    meta.push(m);
  }
  let total = 0; for (const p of parts) total += p.byteLength;
  const raw = new Uint8Array(total); let o = 0;
  for (const p of parts) { raw.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), o); o += p.byteLength; }
  const blob = await deflate(raw);
  return { blob, meta, transfer: [blob] };
}

async function unpack({ blob, meta }) {
  const raw = new Uint8Array(await inflate(blob)), arrays = [];
  let o = 0;
  const take = (Type, n) => { const bytes = n * Type.BYTES_PER_ELEMENT, copy = raw.slice(o, o + bytes); o += bytes; return new Type(copy.buffer); };
  for (const m of meta) {
    const Type = TYPES[m.type];
    if (m.mode === 'oct') {
      const q = take(Int16Array, m.length / 3 * 2), out = new Float32Array(m.length);
      for (let i = 0, j = 0; i < m.length; i += 3, j += 2) unoct(q[j], q[j + 1], out, i);
      arrays.push(out);
    } else if (m.mode === 'const') {
      const out = new Type(m.length);
      for (let i = 0; i < m.length; i++) out[i] = m.value[i % m.itemSize];
      arrays.push(out);
    } else if (m.mode === 'u16') {
      const q = take(Uint16Array, m.length), out = new Float32Array(m.length), k = m.max / 65535;
      for (let i = 0; i < m.length; i++) out[i] = q[i] * k;
      arrays.push(out);
    } else arrays.push(take(Type, m.length));
  }
  return { arrays, transfer: arrays.map((a) => a.buffer) };
}

self.onmessage = async ({ data }) => {
  try {
    const r = data.op === 'pack' ? await pack(data) : await unpack(data);
    self.postMessage({ id: data.id, ...r, transfer: undefined }, r.transfer);
  } catch (error) {
    // hand the caller's arrays back untouched, so a failed pack never loses a tile
    const arrays = data.op === 'pack' ? data.attrs.map((a) => a.array) : [];
    self.postMessage({ id: data.id, error: String(error), arrays }, arrays.map((a) => a.buffer));
  }
};
