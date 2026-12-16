import { distance, level } from './minds.js';

// Search only at lane portals. Existing paths own the detailed half-metre geometry.
// Costs are seconds. The geographic lower bound remains admissible at 24 m/s.
export class Navigation {
  constructor(traffic) {
    this.traffic = traffic;
    this.index = new Map();
    this.links = new Map();
    this.incoming = new Map();
    this.regions = new Map();
    this.delays = new Map();
    this.blocked = new Map();
    this.stats = {
      plans: 0,
      unreachable: 0,
      transfers: 0,
      parallel: 0,
      junctions: 0,
      invalid: 0,
      success: 0,
      expanded: 0,
      ms: 0,
      peak: 0,
      failures: {},
    };
    this.buildCursor = 0;
    traffic.paths.forEach((p, i) => {
      if (p && !p.residential) this.index.set(p, i);
    });
  }
  exits(path) {
    if (this.links.has(path)) return this.links.get(path);
    const i = this.index.get(path),
      out = [];
    const connect = (dest, s, next) => {
      if (!this.index.has(dest) || dest.bikesOnly || path === dest) return;
      const a = path.sample(s, {}),
        b = dest.sample(next, {});
      if (Math.abs(a.y - b.y) > 0.9 || distance(a, b) > 3.4 || Math.cos(a.yaw - b.yaw) < -0.34) return;
      const link = path.mainline ? dest : dest.mainline ? path : null;
      if (link?.connector && !link.mainJoins.some(([x, z]) => Math.hypot(a.x - x, a.z - z) < 8)) return;
      const from = s - 4,
        to = next + 4;
      if (
        from < 0 ||
        to >= dest.len ||
        out.some((e) => e.dest === dest && Math.abs(e.from - from) < 6 && Math.abs(e.to - to) < 6)
      )
        return;
      const start = path.sample(from, {}),
        end = dest.sample(to, {});
      const dx = end.x - start.x,
        dz = end.z - start.z,
        len = Math.hypot(dx, dz);
      if (
        len < 4 ||
        len > 12 ||
        Math.abs(end.y - start.y) > 1.6 ||
        dx * Math.sin(start.yaw) + dz * Math.cos(start.yaw) < 1 ||
        dx * Math.sin(end.yaw) + dz * Math.cos(end.yaw) < 1
      )
        return;
      out.push({ path, dest, from, to, start, end });
    };
    for (const z of this.traffic.zones?.[i] || []) {
      const f = z.i === i,
        dest = this.traffic.paths[f ? z.j : z.i];
      // Conflict starts are clearance boundaries. Project the centre onto
      // the receiving lane instead of treating the first overlap as a node.
      let s = f ? z.sI : z.sJ,
        next = f ? z.sJ : z.sI;
      if (dest?.nearest && path.nearest) {
        const span = Math.min(16, z.lenI || 0) * 0.5;
        const pos = this.traffic.paths[z.i].sample(z.sI + span, {});
        const q = this.traffic.paths[z.j].nearest(pos.x, pos.z, z.sJ, 48);
        s = f ? z.sI + span : q;
        next = f ? q : z.sI + span;
      }
      connect(dest, s, next);
    }
    for (const e of this.traffic.portals?.[i] || []) connect(this.traffic.paths[e.j], e.s, e.next);
    out.sort((a, b) => a.from - b.from);
    for (const edge of out) {
      if (!this.incoming.has(edge.dest)) this.incoming.set(edge.dest, []);
      this.incoming.get(edge.dest).push(edge);
    }
    this.links.set(path, out);
    return out;
  }
  monitor(v, path, t) {
    if (!path.residential && v.speed < 1 && v.lead && v.gap < 12) this.delays.set(path, t + 8);
  }
  parallel(path, s, dest) {
    if (
      !path.mainline ||
      this.traffic.paths[path.adjacent] !== dest ||
      !dest?.nearest ||
      s + 24 >= path.len ||
      !path.straight(s, 24)
    )
      return null;
    const from = s + 2,
      start = path.sample(from, {});
    const anchor = dest.nearest(start.x, start.z, (from * dest.len) / path.len, 100);
    const to = anchor + 18;
    if (to >= dest.len || !dest.straight(anchor, 24)) return null;
    const near = dest.sample(anchor, {}),
      end = dest.sample(to, {});
    if (!level(near, start) || distance(near, start) > 5 || Math.cos(near.yaw - start.yaw) < 0.95) return null;
    return { path, dest, from, to, start, end, parallel: true };
  }
  warm() {
    const paths = this.traffic.paths;
    for (let i = 0; i < 4 && this.buildCursor < paths.length; i++) {
      const p = paths[this.buildCursor++];
      if (this.index.has(p)) this.exits(p);
    }
  }
  // Coarse directed reachability. Each record bounds the last departure
  // metre from which the goal could be reached. Ignore temporary obstructions
  // here so closures never poison subsequent requests. Moving the goal between adjacent incoming portals
  // cannot change predecessor reachability. Cycles back to dest can extend
  // its own departure bound beyond the goal, so retain that bound separately.
  region(dest, goal) {
    if (this.links.size !== this.index.size) return null;
    const cached = this.regions.get(dest);
    if (cached && goal >= cached.lo && goal < cached.hi) {
      cached.last.set(dest, dest.open ? Math.max(goal, cached.cycle) : dest.len);
      this.stats.regionHits = (this.stats.regionHits || 0) + 1;
      return cached.last;
    }
    let lo = 0,
      hi = Infinity,
      cycle = -1;
    if (dest.open)
      for (const edge of this.incoming.get(dest) || []) {
        if (edge.to <= goal) lo = Math.max(lo, edge.to);
        else hi = Math.min(hi, edge.to);
      }
    const last = new Map([[dest, dest.open ? goal : dest.len]]),
      stack = [dest];
    while (stack.length) {
      const p = stack.pop(),
        until = last.get(p);
      for (const e of this.incoming.get(p) || []) {
        if (e.to > until) continue;
        const bound = e.path.open ? e.from : e.path.len;
        if (e.path === dest) cycle = Math.max(cycle, bound);
        if ((last.get(e.path) ?? -1) >= bound) continue;
        last.set(e.path, bound);
        stack.push(e.path);
      }
    }
    this.regions.set(dest, { lo, hi, last, cycle });
    if (this.regions.size > 24) this.regions.delete(this.regions.keys().next().value);
    return last;
  }
  route(path, s, dest, goal, t = 0) {
    const start = performance.now();
    const result = this.search(path, s, dest, goal, t);
    const ms = performance.now() - start;
    const stats = this.stats;
    stats.ms += ms;
    stats.peak = Math.max(stats.peak, ms);
    if (result) stats.success++;
    else {
      const reason =
        !this.index.has(path) || !this.index.has(dest)
          ? 'unindexed'
          : path === dest && path.open && goal < s
            ? 'behind'
            : path.mainline && dest.mainline && path !== dest && this.traffic.paths[path.adjacent] !== dest
              ? 'opposite'
              : !this.exits(path).length
                ? 'dead end'
                : 'disconnected or blocked';
      stats.failures[reason] = (stats.failures[reason] || 0) + 1;
    }
    return result;
  }
  search(path, s, dest, goal, t) {
    this.stats.plans++;
    if (
      !this.index.has(dest) ||
      !this.index.has(path) ||
      !Number.isFinite(s + goal) ||
      s < 0 ||
      goal < 0 ||
      s > path.len ||
      goal > dest.len ||
      dest.bikesOnly
    ) {
      this.stats.invalid++;
      return null;
    }
    const merge = this.parallel(path, s, dest);
    if (merge && merge.to < goal && !(this.blocked.get(dest)?.until > t))
      return { turns: [merge], cost: 4 + (goal - merge.to) / 16, dest, goal };
    if (path === dest && path.mainline && goal > s + 60 && this.blocked.get(path)?.until > t) {
      const next = this.traffic.paths[path.adjacent],
        out = this.parallel(path, s, next);
      if (out && !(this.blocked.get(next)?.until > t)) {
        const back = this.parallel(next, out.to + 16, path);
        if (back && back.to < goal) return { turns: [out, back], cost: 9 + (goal - back.to) / 16, dest, goal };
      }
    }
    const region = this.region(dest, goal);
    if (region && (region.get(path) ?? -1) < s) {
      this.stats.unreachable++;
      return null;
    }
    const target = dest.sample(goal, {});
    const queue = [{ path, s, cost: 0, rank: 0, prev: null }],
      best = new Map();
    let found,
      bound = Infinity;
    // Each directed transfer has a fixed arrival coordinate. A cheaper
    // visit dominates previous visits there. Never truncate by hop count.
    while (queue.length) {
      let k = 0;
      for (let j = 1; j < queue.length; j++) if (queue[j].rank < queue[k].rank) k = j;
      const a = queue[k];
      queue[k] = queue.at(-1);
      queue.pop();
      if (a.rank >= bound) break;
      if (a.edge && best.get(a.edge) < a.cost) continue;
      this.stats.expanded++;
      const speed = Math.min(24, a.path.localSpeed || 16);
      const travel = (end) => {
        let length = end - a.s;
        if (length < 0 && !a.path.open) length += a.path.len;
        if (length < 0) return Infinity;
        const stop = this.blocked.get(a.path);
        if (stop?.until > t) {
          let gap = stop.s - a.s;
          if (gap < 0 && !a.path.open) gap += a.path.len;
          if (gap >= 0 && gap < length) return Infinity;
        }
        return length / speed + (this.delays.get(a.path) > t ? Math.min(16, length * 0.1) : 0);
      };
      if (a.path === dest && a.cost + travel(goal) < bound) {
        bound = a.cost + travel(goal);
        found = a;
      }
      for (const edge of this.exits(a.path)) {
        if (region && (region.get(edge.dest) ?? -1) < edge.to) continue;
        const cost = a.cost + travel(edge.from) + 3;
        if (cost >= (best.get(edge) ?? Infinity) || cost >= bound) continue;
        best.set(edge, cost);
        queue.push({
          path: edge.dest,
          s: edge.to,
          cost,
          rank: cost + distance(edge.end, target) / 24,
          prev: a,
          edge,
        });
      }
    }
    if (!found) {
      this.stats.unreachable++;
      return null;
    }
    const turns = [];
    for (let a = found; a.edge; a = a.prev) turns.push(a.edge);
    return { turns: turns.reverse(), cost: bound, dest, goal };
  }
  // Blend through a junction along a cubic with tangents from both mapped lanes.
  // The caller must validate this candidate with the normal footprint solver.
  turn(edge, f, out) {
    const a = edge.start,
      b = edge.end,
      u = 1 - f;
    const reach = edge.parallel ? 6 : 3;
    const x1 = a.x + reach * Math.sin(a.yaw),
      z1 = a.z + reach * Math.cos(a.yaw);
    const x2 = b.x - reach * Math.sin(b.yaw),
      z2 = b.z - reach * Math.cos(b.yaw);
    out.x = u * u * u * a.x + 3 * u * u * f * x1 + 3 * u * f * f * x2 + f * f * f * b.x;
    out.z = u * u * u * a.z + 3 * u * u * f * z1 + 3 * u * f * f * z2 + f * f * f * b.z;
    out.y = a.y + f * (b.y - a.y);
    out.pitch = 0;
    out.yaw = Math.atan2(
      u * u * (x1 - a.x) + 2 * u * f * (x2 - x1) + f * f * (b.x - x2),
      u * u * (z1 - a.z) + 2 * u * f * (z2 - z1) + f * f * (b.z - z2)
    );
    return out;
  }
  foot(p, m) {
    if (!p.sidewalk || !m.destination || p.streetCrossing || p.sidewalk.verge) return;
    const { prev, next } = p.sidewalk;
    if (prev && next && distance(p, m.destination) > 4) {
      const d = distance(prev, m.destination) - distance(next, m.destination);
      if (Math.abs(d) > 0.6) p.footward = d < 0 ? 'prev' : 'next';
    }
  }
}
