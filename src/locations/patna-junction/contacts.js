export const segDist = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return [Math.hypot(x - ax - dx * t, z - az - dz * t), t, ax + dx * t, az + dz * t];
};

export function stationContacts(bColl, inCorridor) {
  const obbPts = (x, z, hw, hl, yaw) => { const sx = Math.sin(yaw), cz = Math.cos(yaw), ax = cz, az = -sx; return [[x + sx * hl + ax * hw, z + cz * hl + az * hw], [x + sx * hl - ax * hw, z + cz * hl - az * hw], [x - sx * hl - ax * hw, z - cz * hl - az * hw], [x - sx * hl + ax * hw, z - cz * hl + az * hw]]; };
  const addCollider = (c, y0 = -1) => {
    const pts = c.pts || (c.hw !== undefined ? obbPts(c.x, c.z, c.hw, c.hl, c.yaw || 0) : c.r !== undefined ? Array.from({ length: 8 }, (_, k) => [c.x + Math.cos(k * Math.PI / 4) * c.r, c.z + Math.sin(k * Math.PI / 4) * c.r]) : null);
    if (!pts) return;
    const b = { pts, y0: c.y0 ?? y0, y1: c.y1 ?? c.top ?? 99, foot: c.foot !== false, car: c.car !== false, name: c.name };
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of b.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    bColl.addBox(x0, z0, x1, z1, b);
  };
  const pushOut = (x, z, r, y, foot) => {
    let px = 0, pz = 0;
    for (const b of bColl.around(x, z, r + 1)) {
      if (b.y0 !== undefined && (y < b.y0 - 0.3 || y > b.y1 || (foot ? !b.foot : !b.car))) continue;
      if (b.name === 'station' && inCorridor(x, z)) continue;
      const pts = b.pts, n = pts.length;
      let inside = false, bd = 1e9, bx = 0, bz = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const [xi, zi] = pts[i], [xj, zj] = pts[j];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
        const [d, , cx, cz] = segDist(x, z, xj, zj, xi, zi);
        if (d < bd) { bd = d; bx = cx; bz = cz; }
      }
      if (!inside && bd >= r) continue;
      const nx = (x - bx) / (bd || 1), nz = (z - bz) / (bd || 1), k = inside ? -(bd + r) : r - bd;
      px += nx * k; pz += nz * k; x += nx * k; z += nz * k;
    }
    return px || pz ? { x: px, z: pz } : null;
  };
  return { addCollider, pushOut };
}

export function stationEntrance(st, addCollider) {
  const cy = Math.cos(st.yaw), sy = Math.sin(st.yaw);
  const toModel = (x, z) => { const dx = x - st.x, dz = z - st.z; return [dx * cy - dz * sy, dx * sy + dz * cy]; };
  const toWorld = (lx, lz) => [st.x + lx * cy + lz * sy, st.z - lx * sy + lz * cy];
  const CX0 = -6, CX1 = 2, CZ0 = -36, CZ1 = -1, PLAT = 1.12;
  const inCorridor = (x, z) => { const [lx, lz] = toModel(x, z); return lx > CX0 && lx < CX1 && lz > CZ0 && lz < CZ1; };
  const surface = (x, z) => { const [lx, lz] = toModel(x, z); if (lx <= CX0 || lx >= CX1 || lz <= CZ0 || lz >= CZ1) return null; return Math.max(0, Math.min(1, (-11 - lz) / 9)) * PLAT; };
  for (const lx of [CX0 - 0.15, CX1 + 0.15]) { const [a, b2] = toWorld(lx, -27); addCollider({ x: a, z: b2, hw: 0.15, hl: 7.2, yaw: st.yaw, y1: 7 }); }
  // The 8 m hall narrows to a 5.4 m arch. Keep the two stone jambs
  // solid within the corridor cutout shared by both city modes.
  for (const lx of [-5.35, 1.35]) {
    const [x,z] = toWorld(lx, -11.04);
    addCollider({ x, z, hw: .65, hl: .45, yaw: st.yaw, y1: 5.6 });
  }
  return { inCorridor, surface, door: toWorld((CX0 + CX1) / 2, -9) };
}
