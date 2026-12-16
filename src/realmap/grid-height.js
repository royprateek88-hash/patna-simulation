export function gridHeight(grid, x, z) {
  const fx = (x - grid.x0) / grid.G, fz = (z - grid.z0) / grid.G;
  const i = Math.max(0, Math.min(grid.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(grid.nz - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j)), H = grid.h, N = grid.nz;
  const a = H[i * N + j], b = H[(i + 1) * N + j], c = H[i * N + j + 1], d = H[(i + 1) * N + j + 1];
  // same triangle split as the mesh
  if (tx + tz <= 1) return a + (b - a) * tx + (c - a) * tz;
  return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
}
