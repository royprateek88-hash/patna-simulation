import { CW_IN, CW_OUT } from './data.js';

// Carriageway width by street class (trunk/primary, secondary, tertiary, residential, service, pedestrian):
// Ashok Rajpath and Bailey Road run four lanes (~15 m kerb to kerb), Boring Road and the other secondaries ~12 m,
// tertiaries two lanes and parking ~9 m; mohalla lanes stay as they are, the footprints already crowd them.
export const STREET_WIDTHS = [15, 12, 9, 6, 4.5, 3];

// Footprints standing on a mapped ramp or on an arterial street (misaligned detections): the asphalt is drawn
// through them and they are solid to the car, an invisible-looking wall in the middle of the road. Drop the
// ones a ramp's or arterial's carriageway runs through. links: road.json records; streets: decoded {cls, pts}.
export function clearOfRoads(buildings, links, streets) {
  const C = 40, grid = new Map(), key = (a, b) => a * 100003 + b;
  for (const b of buildings) {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const [x, z] of b.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    b.box = [x0, z0, x1, z1];
    for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++) for (let gz = Math.floor(z0 / C); gz <= Math.floor(z1 / C); gz++) {
      const k = key(gx, gz); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b);
    }
  }
  const inside = (pts, x, z) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  const drop = new Set();
  const sweep = (pts, reach) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let t = 0; t <= len; t += 1.5) for (const off of reach > 0.5 ? [0, -reach, reach] : [0]) {
        const x = ax + (bx - ax) * t / len + nx * off, z = az + (bz - az) * t / len + nz * off;
        for (const b of grid.get(key(Math.floor(x / C), Math.floor(z / C))) || []) {
          const [x0, z0, x1, z1] = b.box;
          if (x >= x0 && x <= x1 && z >= z0 && z <= z1 && !drop.has(b) && inside(b.pts, x, z)) drop.add(b);
        }
      }
    }
  };
  for (const l of links) {
    const pts = []; for (let i = 0; i < l.p.length; i += 2) pts.push([l.p[i], l.p[i + 1]]);
    sweep(pts, Math.max(1, l.lanes) * 1.75 + 0.5);
  }
  for (const s of streets) if (!s.br && s.cls <= 2) sweep(s.pts, STREET_WIDTHS[s.cls] / 2 - 1.5);
  for (const b of buildings) delete b.box;
  return drop;
}

export function sharesRoadNode(a, b) {
  const nodes = b.junctionNodes || b.nodes;
  if (!nodes) return false;
  for (const id of a.nodeIds || a.nodes || []) if (nodes.has(id)) return true;
  return false;
}

// Use a shared cross-section at each vertex so consecutive asphalt strips meet at the bend.
export function roadFrame(points) {
  const across = (a, b) => {
    const x = b[0] - a[0], z = b[1] - a[1], length = Math.hypot(x, z) || 1;
    return [-z / length, x / length];
  };
  const last = points.at(-1);
  const closed = points.length > 3 && Math.hypot(points[0][0] - last[0], points[0][1] - last[1]) < 0.16;
  return points.map((point, i) => {
    const a = across(points[i - 1] || (closed ? points.at(-2) : point), point);
    const b = across(point, points[i + 1] || (closed ? points[1] : point));
    if (!Math.hypot(...a)) return b;
    if (!Math.hypot(...b)) return a;
    const scale = 1 / Math.max(1.25, 1 + a[0] * b[0] + a[1] * b[1]);
    return [(a[0] + b[0]) * scale, (a[1] + b[1]) * scale];
  });
}

// Treat each carriageway as a separate vertical clearance envelope.
export function roadNetwork(index, links, streets, terrainAt) {
  const grid = new Map(), size = 28;
  const cell = (x, z) => x * 100003 + z;
  for (const street of streets) {
    if (street.br) continue;
    const width = STREET_WIDTHS[street.cls] / 2, pad = width + 16;
    for (let i = 1; i < street.pts.length; i++) {
      const [ax, az] = street.pts[i - 1], [bx, bz] = street.pts[i];
      const dx = bx - ax, dz = bz - az;
      const segment = { ax, az, dx, dz, width, inv: 1 / (dx * dx + dz * dz || 1) };
      const x0 = Math.floor((Math.min(ax, bx) - pad) / size), x1 = Math.floor((Math.max(ax, bx) + pad) / size);
      const z0 = Math.floor((Math.min(az, bz) - pad) / size), z1 = Math.floor((Math.max(az, bz) + pad) / size);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const key = cell(x, z);
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(segment);
      }
    }
  }
  const q = {};
  const inMain = (x, z, radius, matches) => {
    for (let ci = 0; ci < 2; ci++) {
      const m = index.query(x, z, 24, ci, q);
      if (!m || m.u < CW_IN - radius || m.u > CW_OUT + radius) continue;
      if ((m.i === 0 && m.along < -radius) || (m.i === m.c.n - 1 && m.along > radius)) continue;
      if (matches(m.c.elevation(m.i, m.along))) return true;
    }
    return false;
  };
  const streetAt = (x, z, radius) => {
    const segments = grid.get(cell(Math.floor(x / size), Math.floor(z / size)));
    if (!segments) return false;
    for (const { ax, az, dx, dz, inv, width } of segments) {
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) * inv));
      if (Math.hypot(x - ax - u * dx, z - az - u * dz) < width + radius) return true;
    }
    return false;
  };
  const accepted = [], blocked = [];
  const check = (x, z, r, bottom, top, own) => {
    if (top <= bottom) return true;
    if (inMain(x, z, r, y => bottom < y + 4.6 && top > y - 0.3)) return false;
    if (links.intersects(x, z, r, bottom, top, own)) return false;
    const y = terrainAt(x, z);
    return !(bottom < y + 4.6 && top > y - 0.28 && streetAt(x, z, r));
  };
  return {
    accepted, blocked, check,
    trafficAt(x, z, y, margin) {
      return inMain(x, z, margin, level => Math.abs(level - y) < 0.9)
        || links.levelAt(x, z, y, margin, null, 0.9);
    },
    surfaceAt(x, z, y, own, margin = 0) {
      return (own.mainConnection && inMain(x, z, margin, level => Math.abs(level - y) < 0.7))
        || links.levelAt(x, z, y, margin, own, 0.7, other => sharesRoadNode(own, other));
    },
    support(x, z, r, bottom, top, own, cap = []) {
      const clear = check(x, z, r, bottom, top, own)
        && cap.every(p => check(p.x, p.z, p.r, p.bottom, p.top, own));
      (clear ? accepted : blocked).push({ x, z, r, bottom, top, way: own?.id || 'ganga', cap });
      return clear;
    },
  };
}
