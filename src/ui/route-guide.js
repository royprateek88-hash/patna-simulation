import { Navigation } from '../sim/navigation.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Reuse patrols' 96 m road cells. Respect the starting deck and heading.
function snap(grid, p, start) {
  const near = new Map(),
    cx = Math.floor(p.x / 96),
    cz = Math.floor(p.z / 96);
  for (let x = cx - 1; x <= cx + 1; x++)
    for (let z = cz - 1; z <= cz + 1; z++) {
      const cell = grid.get(x * 65536 + z);
      if (!cell) continue;
      for (let k = 0; k < cell.length; k += 2) {
        const path = cell[k],
          i = cell[k + 1];
        if (start && Math.abs(path.y[i] - p.y) > 4) continue;
        const d = (path.x[i] - p.x) ** 2 + (path.z[i] - p.z) ** 2;
        if (d < (near.get(path)?.d ?? Infinity)) near.set(path, { d, i });
      }
    }
  const list = [];
  for (const [path, { i }] of near) {
    const s = path.nearest(p.x, p.z, i * path.spacing, 48),
      q = path.sample(s, {}),
      d = gap(q, p);
    if (d > (start ? 18 : 85) || (start && Math.abs(q.y - p.y) > 4)) continue;
    list.push({ path, s, score: d + (start && Number.isFinite(p.yaw) ? 7 * (1 - Math.cos(q.yaw - p.yaw)) : 0) });
  }
  return list.sort((a, b) => a.score - b.score).slice(0, 4);
}

function trace(nav, start, plan) {
  const points = [];
  let { path, s } = start,
    length = 0;
  function add(p) {
    const d = points.length ? gap(points.at(-1), p) : 0;
    if (points.length && d < 0.05) return;
    length += d;
    p.at = length;
    points.push(p);
  }
  function leg(end) {
    if (end < s && !path.open) end += path.len;
    for (let t = s; t < end; t += 6) add(path.sample(t, {}));
    add(path.sample(end, {}));
  }
  for (const edge of plan.turns) {
    leg(edge.from);
    for (let i = 1; i <= 4; i++) add(nav.turn(edge, i / 4, {}));
    path = edge.dest;
    s = edge.to;
  }
  leg(plan.goal);
  return directions(points, length);
}

function directions(points, length) {
  const turns = [];
  // Include bends baked into continuous lanes. Keep the strongest cue per corner.
  for (let i = 1; i < points.length - 1; i++) {
    const { at } = points[i];
    let a = i,
      b = i;
    while (a > 0 && at - points[a].at < 13) a--;
    while (b < points.length - 1 && points[b].at - at < 13) b++;
    const delta = points[b].yaw - points[a].yaw,
      angle = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(angle) < 0.68) continue;
    const prev = turns.at(-1);
    if (prev && at - prev.at < 30) {
      if (Math.abs(prev.angle) >= Math.abs(angle)) continue;
      turns.pop();
    }
    turns.push({ at, angle, label: Math.abs(angle) > 2.55 ? '↶ U-turn' : angle > 0 ? '← Left' : '→ Right' });
  }
  return { points, turns, length, index: 0 };
}

function follow(r, p) {
  const { points, index } = r;
  let best = 18 ** 2;
  // Reacquire anywhere after a detour, then track locally across parallel carriageways.
  const ahead = r.authored ? (r.head ? 5 : points.length) : 32;
  for (let i = Math.max(0, index - 8); i < Math.min(points.length - 1, index + ahead); i++) {
    const a = points[i],
      b = points[i + 1],
      dx = b.x - a.x,
      dz = b.z - a.z;
    const f = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
    const x = a.x + dx * f,
      z = a.z + dz * f,
      d = (x - p.x) ** 2 + (z - p.z) ** 2;
    if (d >= best || Math.abs(p.y - a.y - (b.y - a.y) * f) > 4) continue;
    best = d;
    r.index = i;
    r.head = { x, z, at: a.at + (b.at - a.at) * f };
  }
  if (best >= 18 ** 2) return false;
  r.remaining = r.length - r.head.at;
  r.next = r.turns.find((t) => t.at >= r.head.at - 3);
  return true;
}

export function createGuide(police, living) {
  let nav = living?.dispatch.nav,
    lastPin,
    origin,
    route;
  return (p, pin) => {
    if (pin === lastPin) {
      if (route && follow(route, p)) return route;
      if (gap(origin, p) < 16 && Math.abs(origin.y - p.y) < 4) return null;
    }
    origin = { x: p.x, y: p.y, z: p.z };
    lastPin = pin;
    route = null;
    // Keep the authored ride on its carriageway, even where patrol routes
    // stop at the ramp. Rejoin normal navigation if the player leaves it.
    if (pin.via?.length > 1) {
      let length = 0;
      const points = pin.via.map(({ x, z, y }, i, path) => {
        if (i) length += Math.hypot(x - path[i - 1].x, z - path[i - 1].z);
        const next = path[i + 1] || path[i];
        return { x, z, y, at: length, yaw: Math.atan2(next.x - x, next.z - z) };
      });
      points.at(-1).yaw = points.at(-2).yaw;
      const ride = directions(points, length);
      ride.authored = true;
      if (follow(ride, p)) return (route = ride);
    }
    police.indexRoutes(Infinity);
    nav ??= new Navigation(police.traffic);
    const starts = snap(police.grid, p, true),
      goals = snap(police.grid, pin, false);
    const pairs = starts.flatMap((a) => goals.map((b) => ({ a, b, score: a.score + b.score })));
    for (const { a, b } of pairs.sort((u, v) => u.score - v.score).slice(0, 8)) {
      const plan = nav.search(a.path, a.s, b.path, b.s, living?.t ?? 0);
      if (!plan) continue;
      const candidate = trace(nav, a, plan);
      if (follow(candidate, p)) {
        route = candidate;
        return route;
      }
    }
    return null;
  };
}
