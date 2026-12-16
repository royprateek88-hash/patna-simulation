// Circle and oriented footprint tests shared by walking, driving and traffic.
// A prop can sit above a service lane or below a flyover. Callers with a
// known body height supply it. Unbounded walls keep their 2D behaviour.
export function circleOBB(px, pz, r, o, out, y, height = 1.8) {
  if (o.broken) return null;
  if (y !== undefined && (y > o.top || y + height < o.bottom)) return null;
  const dx = px - o.x, dz = pz - o.z;
  const u = dx * o.c - dz * o.s, w = dx * o.s + dz * o.c;
  const cu = Math.max(-o.hw, Math.min(o.hw, u)), cw = Math.max(-o.hl, Math.min(o.hl, w));
  const nu = u - cu, nw = w - cw, d2 = nu * nu + nw * nw;
  if (d2 >= r * r) return null;
  if (out === undefined) out = {};
  // The oriented box is only a broad phase for irregular buildings.
  if (o.footprint) return circleFootprint(px, pz, r, o.footprint, out);
  let pu, pw;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2), k = (r - d) / d;
    pu = nu * k; pw = nw * k;
  } else {
    const eu = o.hw - Math.abs(u), ew = o.hl - Math.abs(w);
    pu = eu < ew ? (eu + r) * Math.sign(u || 1) : 0;
    pw = eu < ew ? 0 : (ew + r) * Math.sign(w || 1);
  }
  out.x = pu * o.c + pw * o.s; out.z = -pu * o.s + pw * o.c;
  return out;
}

export function circleFootprint(x, z, r, pts, out = {}) {
  const n = pts.length;
  let inside = false, bestSq = Infinity, bx = 0, bz = 0, edgeX = 0, edgeZ = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i][0], zi = pts[i][1], xj = pts[j][0], zj = pts[j][1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
    const dx = xi - xj, dz = zi - zj, t = Math.max(0, Math.min(1, ((x - xj) * dx + (z - zj) * dz) / (dx * dx + dz * dz || 1)));
    if (!dx && !dz) continue;
    const cx = xj + dx * t, cz = zj + dz * t, d2 = (x - cx) ** 2 + (z - cz) ** 2;
    if (d2 < bestSq) { bestSq = d2; bx = cx; bz = cz; edgeX = dx; edgeZ = dz; }
  }
  if (!inside && bestSq >= r * r) return null;
  const bd = Math.sqrt(bestSq);
  // At exact contact there is no centre-to-edge vector. Use the outward
  // normal for the polygon's winding, including closed rings with a repeated vertex.
  if (bd < 1e-8) {
    let area = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) area += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    const scale = (area < 0 ? -r : r) / Math.hypot(edgeX, edgeZ);
    out.x = edgeZ * scale; out.z = -edgeX * scale;
    return out;
  }
  const nx = (x - bx) / bd, nz = (z - bz) / bd, k = inside ? -(bd + r) : r - bd;
  out.x = nx * k; out.z = nz * k;
  return out;
}

export function vehicleBox(v, out = {}) {
  out.x = v.x; out.z = v.z; out.hw = v.dims.W / 2; out.hl = v.dims.L / 2;
  out.c = Math.cos(v.yaw); out.s = Math.sin(v.yaw);
  return out;
}

export function sameLevel(y, h, other) {
  return y + h > other.y + 0.18 && other.y + other.dims.H > y + 0.18;
}

function overlap(a, b, c, s) {
  const distance = Math.abs((a.x - b.x) * c - (a.z - b.z) * s);
  const ac = a.c * c + a.s * s, as = a.s * c - a.c * s;
  const bc = b.c * c + b.s * s, bs = b.s * c - b.c * s;
  return a.hw * Math.abs(ac) + a.hl * Math.abs(as) + b.hw * Math.abs(bc) + b.hl * Math.abs(bs) - distance;
}

export function boxesOverlap(a, b, out) {
  const au = overlap(a, b, a.c, a.s);
  if (au <= 0) return false;
  const av = overlap(a, b, a.s, -a.c);
  if (av <= 0) return false;
  const bu = overlap(a, b, b.c, b.s);
  if (bu <= 0) return false;
  const bv = overlap(a, b, b.s, -b.c);
  if (bv <= 0) return false;
  if (out) {
    const d = Math.min(au, av, bu, bv);
    const c = d === au ? a.c : d === av ? a.s : d === bu ? b.c : b.s;
    const s = d === au ? a.s : d === av ? -a.c : d === bu ? b.s : -b.c;
    const direction = Math.sign((a.x - b.x) * c - (a.z - b.z) * s) || 1;
    out.x = (d + 0.005) * c * direction;
    out.z = -(d + 0.005) * s * direction;
  }
  return true;
}

// Reject clear patches of pavement once per tick instead of collecting
// the surrounding traffic cells and every parked car for each walker.
// Occupied patches still use the original ordered, multi-pass solver.
const pedestrianReach = car => car.dims.L / 2 + 3;
const EXTENT = 256, CELL = 4, SIDE = EXTENT * 2 / CELL;
export class PavementGrid {
  constructor() {
    this.cells = new Uint8Array(SIDE * SIDE);
    this.cars = [];
  }
  rebuild(focus, traffic, parked) {
    this.x = focus.x - EXTENT;
    this.z = focus.z - EXTENT;
    this.cells.fill(0);
    // Superset of every 7 m traffic query inside the grid. Include one
    // metre of slack at the limits of the floating-point coordinates.
    const moving = traffic.near(focus.x, focus.z, EXTENT + 8, this.cars);
    for (let i = 0; i < moving.length; i++) this.mark(moving[i]);
    for (let i = 0; i < parked.length; i++) this.mark(parked[i]);
  }
  mark(car) {
    const r = pedestrianReach(car) + 1e-6;
    const x = car.x - this.x, z = car.z - this.z;
    const x0 = Math.max(0, Math.floor((x-r)/CELL)), x1 = Math.min(SIDE-1, Math.floor((x+r)/CELL));
    const z0 = Math.max(0, Math.floor((z-r)/CELL)), z1 = Math.min(SIDE-1, Math.floor((z+r)/CELL));
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) this.cells[i*SIDE+j] = 1;
  }
  mayOverlap(person) {
    const x = Math.floor((person.x-this.x)/CELL), z = Math.floor((person.z-this.z)/CELL);
    return x < 0 || x >= SIDE || z < 0 || z >= SIDE || this.cells[x*SIDE+z] !== 0;
  }
}

// Keep the entire pedestrian footprint outside the shell. A fallen person's
// legs extend behind their hips, so their collision volume follows that pose.
export function separatePedestrian(person, cars, radius) {
  const box = {}, push = {};
  const length = (person.fall || 0) * 1.23;
  const fx = length > .1 ? Math.sin(person.yaw) : 0, fz = length > .1 ? Math.cos(person.yaw) : 0;
  let moved = false;
  for (let pass = 0; pass < 3; pass++) {
    let overlap = false;
    for (const car of cars) {
      const reach = pedestrianReach(car);
      if (Math.abs(person.x - car.x) > reach || Math.abs(person.z - car.z) > reach) continue;
      if (!sameLevel(person.y, 1.65 * (person.s || 1), car)) continue;
      vehicleBox(car, box);
      for (let i = 0, points = length > 0.1 ? 3 : 1; i < points; i++) {
        const off = length * i * 0.5;
        const hit = circleOBB(person.x - fx * off, person.z - fz * off, radius, box, push);
        if (!hit || Math.abs(hit.x) + Math.abs(hit.z) < 0.0001) continue;
        person.x += hit.x; person.z += hit.z;
        overlap = moved = true;
      }
    }
    if (!overlap) break;
  }
  return moved;
}
