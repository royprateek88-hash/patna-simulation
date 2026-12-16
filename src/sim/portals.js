// The traffic conflict table describes priority, not connectivity. Reuse its
// transient 4 m cell index before it is discarded. Store lane metres only.
export function lanePortals(paths, hashes, owners, key) {
  const out = paths.map(() => []);
  function endpoint(i, k) {
    const a = paths[i],
      x = a.x[k],
      z = a.z[k],
      cell = key(x, z);
    const nearest = new Map();
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const id = cell + dx * 100003 + dz;
        for (const j of owners.get(id) || []) {
          const b = paths[j];
          if (j === i || !b.open || b.bikesOnly || (a.mainline && b.mainline)) continue;
          for (const n of hashes[j].get(id)) {
            const d = (b.x[n] - x) ** 2 + (b.z[n] - z) ** 2;
            if (
              d > 3.35 ** 2 ||
              d >= (nearest.get(j)?.d ?? Infinity) ||
              Math.abs((a.y?.[k] ?? 0) - (b.y?.[n] ?? 0)) > 0.85 ||
              Math.cos(a.yaw[k] - b.yaw[n]) < -0.28
            )
              continue;
            nearest.set(j, { n, d });
          }
        }
      }
    for (const [j, { n }] of nearest) {
      const s = n * paths[j].spacing;
      if (k) out[i].push({ j, s: a.len, next: s });
      else out[j].push({ j: i, s, next: 0 });
    }
  }
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i];
    if (!p.open || p.bikesOnly) continue;
    endpoint(i, 0);
    endpoint(i, p.n - 1);
  }
  return out;
}
