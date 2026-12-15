// A horizontal ray can only cross edges spanning its own Z band. Keep
// the exact polygon coordinates and boundary rule, including at vertices.
export function platformIndex(platforms) {
  const bands = new Map();
  for (const platform of platforms) {
    const { poly } = platform;
    const edges = new Map();
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [x, z] = poly[i], [u, v] = poly[j];
      if (z === v) continue;
      const end = Math.floor(Math.max(z, v) / 4);
      for (let k = Math.floor(Math.min(z, v) / 4); k <= end; k++) {
        let row = edges.get(k);
        if (!row) {
          if (!bands.has(k)) bands.set(k, []);
          edges.set(k, row = []);
          bands.get(k).push({ platform, row });
        }
        row.push(x, z, u, v);
      }
    }
  }
  return (x, z) => {
    const band = bands.get(Math.floor(z / 4));
    if (!band) return null;
    for (let i = 0; i < band.length; i++) {
      const { platform, row } = band[i], b = platform.bb;
      if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue;
      let inside = false;
      for (let k = 0; k < row.length; k += 4) {
        const a = row[k], b = row[k+1], c = row[k+2], d = row[k+3];
        if ((b > z) !== (d > z) && x < (c - a) * (z - b) / (d - b) + a) inside = !inside;
      }
      if (inside) return platform;
    }
    return null;
  };
}
