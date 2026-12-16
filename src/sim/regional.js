import { distance, level } from './minds.js';

// Low-frequency patrols for corridors beyond the visual fleet. Their state
// is a path coordinate. They never count as a physical intervention and
// relinquish the job to visible units as the district becomes active.
export class Regional {
  constructor(traffic, events, nav) {
    this.traffic = traffic;
    this.events = events;
    this.nav = nav;
    this.units = [];
    this.patrolCount = 0;

    this.index = 0;
    this.regions = new Map();
    this.next = 0;
    this.stats = { attended: 0, medical: 0, handovers: 0 };
  }
  indexRoutes() {
    const paths = this.traffic.paths;
    for (let i = 0; i < 12 && this.index < paths.length; i++) {
      const lane = this.index++,
        path = paths[lane];
      if (!path || path.residential || path.bikesOnly || path.len < 50) continue;
      // Boundaries and mapped checks serve as entry points for corridor patrols.
      const stations = [0, ...(path.checks || [])].sort((a, b) => a - b);
      // A reserve can enter only from a real road boundary or check post.
      this.regions.set(path, stations.slice());
      // The fleet budget caps vehicles, never the number of routable roads.
      if (this.patrolCount >= 48 || path.len < 500) continue;
      // Distribute patrols over very long stretches with no mapped check post.
      if (path.mainline && stations.length < 4) {
        for (let s = 1800; s < path.len; s += 1800) stations.push(s);
      }
      for (const s of stations) {
        if (this.patrolCount >= 48) break;
        this.patrolCount++;
        this.units.push({
          path,
          lane,
          s,
          base: s,
          pose: {},
          speed: Math.min(13, path.localSpeed || 13),
          job: null,
          until: 0,
        });
      }
    }
  }
  update(t, focus) {
    if (t < this.next) return;
    const dt = this.next ? Math.min(2, t - this.last) : 0;
    this.next = t + 1;
    this.last = t;
    this.indexRoutes();
    for (const u of this.units) {
      const p = u.path;
      if (u.job && (u.job.id !== u.id || u.job.until <= t || u.job.phase === 'clearing')) u.job = null;
      if (u.job && distance(u.job, focus) < 360) {
        u.job.remote = false;
        u.job.arrival = 0;
        u.job = null;
        this.stats.handovers++;
      }
      if (u.until > t || u.job?.arrival || (u.reserve && !u.job)) continue;
      const limit = this.nav.delays.get(p) > t ? 0.45 : 1;
      u.s += dt * limit * (u.job ? u.speed * 1.3 : u.speed);
      if (u.s > p.len) {
        if (u.job) {
          u.job.remote = false;
          u.job = null;
        }
        u.s = u.base;
      }
      p.sample(u.s, u.pose);
      if (!u.job) continue;
      if (distance(u.pose, u.job) < 22 && level(u.pose, u.job)) {
        // Count the statistical arrival separately. No visual rescue or citation.
        const e = u.job;
        u.s = e.s;
        u.until = t + 10 + e.severity;
        e.phase = 'regional response';
        e.arrival = t;
        this.stats.attended++;
        if (e.medical) this.stats.medical++;
      }
    }
    for (const e of this.events.active) {
      if (e.target || e.phase === 'clearing' || e.police || e.medic || t - e.start < 3) continue;
      if (e.remote && e.arrival && t > e.arrival + 10 + e.severity) {
        e.phase = 'clearing';
        e.outcome = 'regional clearance';
        e.until = t;
        continue;
      }
      if (e.remote || distance(e, focus) < 400) continue;
      const path = this.traffic.paths[e.lane];
      if (!path || path.residential || distance(path.sample(e.s, {}), e) > 10) continue;
      let best,
        eta = Infinity;
      for (const u of this.units) {
        if (u.job || u.path !== path || u.s > e.s || u.until > t) continue;
        const time = (e.s - u.s) / (u.speed * 1.3);
        if (time < eta) {
          best = u;
          eta = time;
        }
      }
      if (!best || eta > 150) {
        // A long corridor can also receive a reserve from an actual
        // junction. Reverse lookup uses directed, grade-checked portals.
        let base = this.regions.get(path)?.findLast((s) => s <= e.s);
        if (base !== undefined && e.s - base > 2400) {
          for (const zone of this.traffic.zones?.[e.lane] || []) {
            const from = this.traffic.paths[zone.i === e.lane ? zone.j : zone.i];
            if (!this.regions.has(from)) continue;
            for (const edge of this.nav.exits(from)) {
              if (edge.dest === path && edge.to > base && edge.to < e.s - 22) base = edge.to;
            }
          }
        }
        if (base === undefined || e.s - base > 2400) {
          if (!best || eta > 300) {
            e.failure = 'outside regional coverage';
            continue;
          }
        } else {
          best = this.units.find((u) => u.reserve && !u.job && t >= u.until);
          if (!best && this.units.length - this.patrolCount < 4) {
            best = { reserve: true, pose: {}, until: 0 };
            this.units.push(best);
          }
          if (!best) {
            e.failure = 'district reserve busy';
            continue;
          }
          Object.assign(best, { base, path, lane: e.lane, s: base, speed: Math.min(13, path.localSpeed || 13) });
          eta = (e.s - base) / (best.speed * 1.3);
        }
      }
      e.failure = null;
      best.job = e;
      best.id = e.id;
      e.remote = true;
      e.phase = 'regional dispatch';
      e.until = Math.max(e.until, t + eta + 35 + e.severity);
    }
  }
}
