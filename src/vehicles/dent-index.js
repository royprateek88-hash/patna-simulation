// Lookups that keep a dent local. Each cached geometry gets a grid of its
// vertices in its own frame and a table of the triangles at every vertex.
// Both are built in slices before any crash and shared by every car of the
// same model. Positions are read pristine, so a crushed copy only widens the
// query by the furthest a vertex may travel.
import { Box3, Sphere, Vector3 } from 'three';
const indexes = new WeakMap(),
  building = new WeakMap();
const CHUNK = 1024;

export const readyIndex = (geometry) => indexes.get(geometry);

// Works on the index until it is done or the clock passes `end`. Returns the
// finished index, or null while there is more to do.
export function buildIndex(geometry, P, end) {
  const done = indexes.get(geometry);
  if (done) return done;
  let b = building.get(geometry);
  if (!b) building.set(geometry, (b = { geometry, stage: 0, at: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }));
  const n = P.length / 3;
  while (b.stage < 6) {
    if (performance.now() > end) return null;
    if (b.sum) {
      // Running totals turn counts into the start of each run.
      const A = b.sum,
        to = Math.min(A.length - 1, b.at + CHUNK * 8);
      for (let k = b.at; k < to; k++) A[k + 1] += A[k];
      b.at = to;
      if (to < A.length - 1) continue;
      b.sum = null;
      if (A === b.triStart) b.tris = new Uint32Array(A[n]);
      b.cursor = A.slice(0, A.length - 1);
      b.at = 0;
      b.stage++;
      continue;
    }
    const { stage } = b,
      fill = stage === 3 || stage === 5;
    if (stage === 0) {
      // Bounds first: the grid covers them.
      const { min, max } = b,
        to = Math.min(n, b.at + CHUNK);
      for (let i = b.at * 3; i < to * 3; i += 3)
        for (let j = 0; j < 3; j++) {
          const v = P[i + j];
          if (v < min[j]) min[j] = v;
          if (v > max[j]) max[j] = v;
        }
      b.at = to;
      if (to < n) continue;
      // The same bounds three.js would compute, so a dent's reach is unchanged.
      const box = new Box3().set(new Vector3(...min), new Vector3(...max));
      if (!geometry.boundingBox) geometry.boundingBox = box;
      b.sphere = new Sphere(box.getCenter(new Vector3()), 0);
      b.far = 0;
      // A sphere three.js already has, or one from morph targets, stays.
      if (geometry.boundingSphere || Object.keys(geometry.morphAttributes).length) {
        building.set(geometry, (b = grid(b, n)));
        continue;
      }
    } else if (stage === 1) {
      const { center } = b.sphere,
        to = Math.min(n, b.at + CHUNK);
      for (let i = b.at * 3; i < to * 3; i += 3) {
        const dx = center.x - P[i],
          dy = center.y - P[i + 1],
          dz = center.z - P[i + 2];
        b.far = Math.max(b.far, dx * dx + dy * dy + dz * dz);
      }
      b.at = to;
      if (to < n) continue;
      b.sphere.radius = Math.sqrt(b.far);
      if (!geometry.boundingSphere) geometry.boundingSphere = b.sphere;
      building.set(geometry, (b = grid(b, n)));
      continue;
    } else if (stage < 4) {
      // Count vertices per cell, then place them in cell order.
      const to = Math.min(n, b.at + CHUNK);
      for (let i = b.at; i < to; i++) {
        const cell = cellOf(b, P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
        if (fill) b.order[b.cursor[cell]++] = i;
        else b.start[cell + 1]++;
      }
      b.at = to;
      if (to < n) continue;
      if (!fill) {
        b.sum = b.start;
        b.at = 0;
        continue;
      }
      b.cursor = null;
    } else {
      // Triangles at every vertex, as the offset of their first corner.
      const { index } = b,
        total = index ? index.length : n,
        to = Math.min(total, b.at + CHUNK * 3);
      for (let t = b.at; t < to; t++) {
        const v = index ? index[t] : t;
        if (fill) b.tris[b.cursor[v]++] = t - (t % 3);
        else b.triStart[v + 1]++;
      }
      b.at = to;
      if (to < total) continue;
      if (!fill) {
        b.sum = b.triStart;
        b.at = 0;
        continue;
      }
      b.cursor = null;
    }
    b.at = 0;
    b.stage = stage === 3 && !b.triStart ? 6 : b.stage + 1;
  }
  building.delete(geometry);
  b.cursor = null;
  indexes.set(geometry, b);
  return b;
}

function grid({ geometry, min, max }, count) {
  const span = max.map((v, j) => Math.max(v - min[j], 1e-6));
  // About 48 cells across the longest side, and never more cells than vertices.
  let size = Math.max(Math.max(...span) / 48, 0.02),
    dims;
  while ((dims = span.map((e) => Math.ceil(e / size))) && dims[0] * dims[1] * dims[2] > count + 64) size *= 1.25;
  const [nx, ny, nz] = dims,
    cells = nx * ny * nz;
  return {
    count, cells, nx, ny, nz, inv: 1 / size,
    x: min[0], y: min[1], z: min[2],
    start: new Uint32Array(cells + 1),
    order: new Uint32Array(count),
    index: geometry.index?.array || null,
    // Only lit meshes need the triangle table.
    triStart: geometry.attributes.normal ? new Uint32Array(count + 1) : null,
    tris: null, cursor: null, sum: null, stage: 2, at: 0,
  };
}

const clamp = (v, n) => (v < 0 ? 0 : v >= n ? n - 1 : v);
function cellOf(g, x, y, z) {
  return (
    clamp(Math.floor((x - g.x) * g.inv), g.nx) +
    g.nx * (clamp(Math.floor((y - g.y) * g.inv), g.ny) + g.ny * clamp(Math.floor((z - g.z) * g.inv), g.nz))
  );
}

// Writes [from, to) ranges of `order` for every cell row inside the box, given
// in the geometry's frame. A row of cells along x is one contiguous range.
export function rowsIn(g, x0, y0, z0, x1, y1, z1, rows) {
  let n = 0;
  if (x1 < g.x || y1 < g.y || z1 < g.z) return 0;
  const ax = clamp(Math.floor((x0 - g.x) * g.inv), g.nx),
    bx = clamp(Math.floor((x1 - g.x) * g.inv), g.nx);
  const ay = clamp(Math.floor((y0 - g.y) * g.inv), g.ny),
    by = clamp(Math.floor((y1 - g.y) * g.inv), g.ny);
  const az = clamp(Math.floor((z0 - g.z) * g.inv), g.nz),
    bz = clamp(Math.floor((z1 - g.z) * g.inv), g.nz);
  if ((x0 - g.x) * g.inv >= g.nx || (y0 - g.y) * g.inv >= g.ny || (z0 - g.z) * g.inv >= g.nz) return 0;
  for (let z = az; z <= bz; z++)
    for (let y = ay; y <= by; y++) {
      const row = g.nx * (y + g.ny * z),
        from = g.start[row + ax],
        to = g.start[row + bx + 1];
      if (to > from) {
        rows[n++] = from;
        rows[n++] = to;
      }
    }
  return n;
}
