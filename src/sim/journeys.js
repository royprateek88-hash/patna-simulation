import { distance, enter } from './minds.js';

// Store only scalar lane positions on stable mapped paths. A pooled actor
// may represent many different owners. Its slot alone never proves identity.
export class Journeys {
  constructor(sim) {
    this.sim = sim;
    this.saved = new Map();
    this.stats = { saved: 0, resumed: 0, completed: 0, backgroundArrivals: 0, expired: 0, transfers: 0 };
  }
  release(key, arrived = false) {
    const trip = this.saved.get(key);
    if (!trip) return;
    if (trip.fare) {
      this.sim.fares.riding.delete(trip.fare.key);
      trip.fare.mind.fare = this.sim.t + 60;
      enter(trip.fare.mind, arrived ? 'arrive' : 'wait', this.sim.t);
    }
    if (arrived) this.stats.backgroundArrivals++;
    else this.stats.expired++;
    this.saved.delete(key);
  }
  retire(v) {
    const { t, traffic, fares } = this.sim,
      m = v.mind,
      p = traffic.paths[v.lane],
      job = fares.jobs.get(v);
    if (!m || !p?.open || p.residential || v.jacked || !Number.isFinite(v.s)) return;
    if (!job?.seat && !m.route && !v.damageLevel && !v.condition && !v.panelHits && !(m.ticket > t) && !m.lastImpact) return;
    const fare = job?.seat ? job : null;
    if (fare) {
      fares.release(v);
      fares.riding.add(fare.key);
    }
    const speed = v.wreck || v.condition?.health === 0 || v.mech?.drivable === false ? 0 : Math.min(v.speed, p.localSpeed || 14);
    this.saved.set(m.key, {
      mind: m,
      fare,
      slot: v.id,
      variant: v.variant,
      lane: v.lane,
      s: v.s,
      speed,
      last: t,
      until: t + 900,
      damage: v.damageLevel,
      wear: v.wear,
      condition: v.condition,
      hits: v.panelHits,
      crush: v.crush,
    });
    this.stats.saved++;
    if (this.saved.size > 128) this.release(this.saved.keys().next().value);
  }
  advance(trip, t) {
    const { traffic, dispatch } = this.sim;
    let p = traffic.paths[trip.lane];
    const dt = Math.max(0, t - Math.max(trip.last, trip.mind.hold || 0));
    trip.last = t;
    if (!dt || !trip.speed) return;
    const block = dispatch.nav.blocked.get(p);
    let end = trip.s + dt * trip.speed * (dispatch.nav.delays.get(p) > t ? 0.45 : 1);
    if (block?.until > t && block.s >= trip.s) end = Math.min(end, Math.max(trip.s, block.s - 5));
    const route = trip.mind.route,
      edge = route?.turns[0];
    if (edge && edge.path === p && edge.from >= trip.s && end >= edge.from) {
      // Pay the turn cost before switching roads. Never carry excess travel
      // through another junction in the same coarse step.
      trip.turnTime = (trip.turnTime || 0) + (end - edge.from) / trip.speed;
      trip.s = edge.from;
      if (trip.turnTime >= 3) {
        trip.lane = dispatch.nav.index.get(edge.dest);
        trip.s = edge.to;
        trip.turnTime = 0;
        route.turns.shift();
        trip.speed = Math.min(trip.speed, edge.dest.localSpeed || 14);
      }
      return;
    }
    trip.s = Math.min(p.len, end);
    if (trip.s >= p.len || (route && route.dest === p && trip.s >= route.goal)) this.release(trip.mind.key, true);
  }
  update(t) {
    if (t < (this.next || 0)) return;
    this.next = t + 2;
    for (const [key, trip] of this.saved) {
      if (t >= trip.until) this.release(key);
      else this.advance(trip, t);
    }
  }
  candidate(v, window) {
    for (const [key, trip] of this.saved) {
      if (v.lane !== trip.lane || trip.slot !== v.id || v.variant !== trip.variant) continue;
      this.advance(trip, this.sim.t);
      if (
        !this.saved.has(key) ||
        trip.turnTime ||
        trip.until <= this.sim.t ||
        (trip.fare && v.seats.length >= 3) ||
        (window && (trip.s < window.lo || trip.s > window.hi))
      )
        continue;
      return trip;
    }
  }
  resume(v) {
    const { t, fares } = this.sim;
    for (const [key, trip] of this.saved) {
      if (trip.slot !== v.id || v.variant !== trip.variant || trip.until <= t) continue;
      this.advance(trip, t);
      if (
        !this.saved.has(key) ||
        trip.turnTime ||
        v.lane !== trip.lane ||
        Math.abs(v.s - trip.s) > 2 ||
        (trip.fare && v.seats.length >= 3)
      )
        continue;
      this.saved.delete(key);
      Object.assign(v, {
        mind: trip.mind,
        damageLevel: trip.damage,
        wear: trip.wear,
        condition: trip.condition,
        panelHits: trip.hits,
        crush: trip.crush,
        speed: trip.speed,
      });
      if (v.condition?.health <= 55) this.sim.traffic.smoking?.add(v);
      v.mind.next = 0;
      v.mind.cap = Infinity;
      if (trip.fare) {
        v.seats.push(trip.fare.seat);
        fares.jobs.set(v, trip.fare);
      }
      this.stats.resumed++;
      return v.mind;
    }
  }
  plan(v, m, t) {
    const { traffic, dispatch } = this.sim,
      path = traffic.paths[v.lane];
    if (m.route && m.route.dest === path && !m.route.turns.length && distance(v, m.destination) < 5) {
      this.stats.completed++;
      m.route = null;
      m.completed = true;
    }
    if (
      !m.work ||
      !Number.isFinite(m.workS) ||
      m.completed ||
      m.route ||
      m.goal !== 'work' ||
      m.lod !== 0 ||
      !path.open ||
      path.residential ||
      v.plan ||
      v.wreck ||
      v.jacked ||
      m.routeAfter > t
    )
      return;
    m.routeAfter = t + 12;
    // At a short approach choose a downstream workplace on a connected
    // street instead of pinning every commuter to the road boundary.
    if (path.len - v.s > 320 || m.workS < path.len - 3) return;
    const exit = dispatch.nav
      .exits(path)
      .find(
        (e) =>
          e.from > v.s + 22 && e.dest.len - e.to > 55 && !e.dest.connector && !e.dest.mainline && !e.dest.autoStand
      );
    if (!exit) return;
    const goal = Math.min(exit.dest.len - 5, exit.to + 60 + 140 * m.traits.urgency);
    const route = dispatch.nav.route(path, v.s, exit.dest, goal, t);
    if (!route) return;
    m.route = route;
    m.work = exit.dest.sample(goal, {});
    m.destination = m.work;
  }
}
