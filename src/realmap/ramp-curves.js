// Round isolated bends only after the road graph's height constraints have
// been solved. Mesh, barriers, spatial queries and wheels use the same samples.
export function roundRampBends(links) {
  const shared = new Set(),
    seen = new Set();
  for (const l of links)
    for (const id of l.nodeIds) {
      if (seen.has(id)) shared.add(id);
      seen.add(id);
    }
  for (const l of links) {
    if (l.streetKey || l.foot || l.p.length < 3 || l.p.length !== l.nodeIds.length) continue;
    const fixed = new Set([...l.joins, ...(l.pins || [])].map(([i]) => i));
    const points = [],
      heights = [],
      ids = [],
      distances = [],
      remap = [];
    function append(x, y, z, id) {
      const prev = points.at(-1);
      distances.push(prev ? distances.at(-1) + Math.hypot(x - prev[0], z - prev[1]) : 0);
      points.push([x, z]);
      heights.push(y);
      ids.push(id);
    }
    l.p.forEach(([x, z], i) => {
      const id = l.nodeIds[i],
        y = l.y[i];
      remap[i] = points.length;
      const a = l.s[i] - l.s[i - 1],
        b = l.s[i + 1] - l.s[i];
      if (!id || fixed.has(i) || shared.has(id) || !(a > 3 && b > 3)) return append(x, y, z, id);
      const dx = (l.p[i - 1][0] - x) / a,
        dz = (l.p[i - 1][1] - z) / a;
      const ex = (l.p[i + 1][0] - x) / b,
        ez = (l.p[i + 1][1] - z) / b;
      const cos = -(dx * ex + dz * ez);
      if (cos > 0.997 || cos < 0.48) return append(x, y, z, id);
      // Limit deviation from the mapped centreline to 65 cm. Avoid tight
      // inner radii where the offset edge could fold over the carriageway.
      const sinHalf = Math.sqrt((1 - cos) * 0.5);
      const reach = Math.min(0.43 * a, 0.43 * b, 1.3 / sinHalf, 10);
      if ((reach * (1 + cos)) / (2 * sinHalf) < l.hw * 1.15) return append(x, y, z, id);
      remap[i] += 2;
      for (let k = 0; k <= 4; k++) {
        const t = k / 4,
          u = (1 - t) ** 2 * reach,
          v = t * t * reach;
        append(
          x + dx * u + ex * v,
          y + ((l.y[i - 1] - y) * u) / a + ((l.y[i + 1] - y) * v) / b,
          z + dz * u + ez * v,
          k === 2 ? id : null,
        );
      }
    });
    if (points.length === l.p.length) continue;
    const shift = ([i, value]) => [remap[i], value];
    l.p = points;
    l.nodeIds = ids;
    l.s = distances;
    l.y = Float64Array.from(heights);
    l.joins = l.joins.map(shift);
    if (l.pins) l.pins = l.pins.map(shift);
  }
}
