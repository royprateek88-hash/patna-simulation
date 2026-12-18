import { frameBudget, Job } from '../core/frame-budget.js';
import { Regional } from './regional.js';
import { Navigation } from './navigation.js';
import { Crew } from './interactions.js';
import { distance, level, mind, enter, excess } from './minds.js';

// A patrol responding to a player impact stays reserved in the pool.
// Police.update owns it until retirement, including movement and rendering.
export class Dispatch {
  constructor(traffic, police, events, crowd) {
    this.traffic = traffic;
    this.police = police;
    this.events = events;
    this.pool = [];
    this.near = [];
    this.block = [];
    this.next = 0;
    this.nav = new Navigation(traffic);
    this.regional = new Regional(traffic, events, this.nav);
    this.crew = new Crew(crowd, police);
    this.visits = new Map();
    this.scored = new Map();
    this.candidates = [];
    this.sightings = 0;
    this.responses = { assigned: 0, arrived: 0, unavailable: 0, noRoute: 0, late: 0, rerouted: 0, withdrawn: 0 };
    this.coverage = { checks: 0, close: 0, overspeed: 0, obstructed: 0 };
  }
  create(medical) {
    const unit = this.police.createUnit(medical ? 'medical' : 'patrol');
    unit.medical = medical;
    unit.mind = mind('service:' + this.pool.length);
    this.pool.push(unit);
    return unit;
  }
  prepare() {
    // Build the marked shells while the cast is loading. No vehicle cloning,
    // decal raycasts or driver geometry construction in a live dispatch.
    if (!this.pool.length) {
      this.create(false);
      this.create(false);
      this.create(true);
    }
  }
  witness(v) {
    for (const u of this.pool) {
      if (!u.active || u.medical || !level(u, v) || distance(u, v) > 32 + u.mind.traits.awareness * 32) continue;
      if ((v.x - u.x) * Math.sin(u.yaw) + (v.z - u.z) * Math.cos(u.yaw) > -12 && this.police.canReach(u, v))
        return true;
    }
    for (const post of this.police.world?.cityPosts || []) {
      const p = post.agent;
      if (p && !p.away && p.hp > 0 && p.mode === 'stand' && distance(p, v) < 38 && this.police.canReach(p, v))
        return true;
    }
    return false;
  }
  spawn(at, medical, focus, obstacles) {
    const path = at.path || this.traffic.paths[at.lane];
    if (!path || path.bikesOnly || path.residential || path.len < 100) return;
    let u = this.pool.find((q) => !q.active && q.medical === medical);
    if (!u && this.pool.filter((q) => q.medical === medical).length >= (medical ? 1 : 2)) return;
    const pose = { dims: u?.dims || { W: 2, L: 4.7, H: 2.1 } };
    for (const behind of [78, 114, 159, 205]) {
      if (path.open && at.s < behind) continue;
      const s = path.wrap(at.s - behind);
      path.sample(s, pose);
      const d = distance(pose, focus);
      if (
        d < 55 ||
        d > 380 ||
        (d < 125 && this.traffic.inView(pose)) ||
        !this.traffic.roomAt(pose, obstacles, 2) ||
        this.pool.some((q) => q.active && distance(q, pose) < 9)
      )
        continue;
      u ||= this.create(medical);
      Object.assign(u, {
        x: pose.x,
        y: pose.y,
        z: pose.z,
        yaw: pose.yaw,
        pitch: pose.pitch,
        s,
        path,
        active: true,
        speed: 8,
        accel: 0,
        steer: 0,
        distance: 0,
        job: null,
        jobId: 0,
        stalled: 0,
        followAt: 0,
        checkAt: 0,
        reachable: false,
      });
      u.model.group.visible = true;
      return u;
    }
  }
  assign(e, medical, focus, obstacles, t) {
    let at = e.target || e,
      path = this.traffic.paths[at.lane];
    // A neighbourhood slot can change roads while an incident is alive.
    // Never send a response to the same lane index in another district.
    if (!path || path.residential || path.bikesOnly || (!e.target && distance(path.sample(at.s, {}), at) > 10)) {
      const approach = this.police.closestRoute?.(at);
      if (!approach) {
        e.failure = 'unmapped approach';
        return;
      }
      const pose = approach.path.sample(approach.s, {});
      if (distance(at, pose) > 12 || !this.police.canReach(pose, at)) {
        e.failure = 'inaccessible approach';
        return;
      }
      at = approach;
      path = approach.path;
    }
    if (e.target && path.open && path.len - at.s < Math.max(12, at.speed * 2.5)) {
      e.failure = 'insufficient intercept distance';
      return;
    }
    // Evaluate actual lane positions, including the easy assignments.
    // A moving target can pass a junction before the responder arrives.
    // Never reverse a one-way lane to reach its previous position.
    let u,
      plan,
      eligible = 0,
      late = false;
    const moving = e.target && at.speed > 1;
    const remaining = e.target ? 50 : e.until - t;
    const key = medical ? 'medicalRetry' : 'policeRetry';
    if (e[key] > t) return;
    e[key] = t + 2;
    for (const q of this.pool) {
      if (!q.active || q.playerChase || q.job || q.progress || q.medical !== medical || q.person || distance(q, at) > 550) continue;
      eligible++;
      let goal = at.s;
      if (moving && path.open) {
        const ahead = Math.min(8, 2 + distance(q, at) / 11);
        goal = Math.min(path.len - 4, at.s + at.speed * ahead);
      }
      const r = this.nav.route(q.path, q.s, path, goal, t);
      if (!r) continue;
      if (r.cost >= remaining) {
        late = true;
        continue;
      }
      if (!plan || r.cost < plan.cost) {
        u = q;
        plan = r;
      }
    }
    // An observation alone is not a pursuit. Avoid dispatching a new
    // vehicle after somebody already exiting a short mapped corridor.
    if (!u && e.target && path.open && path.len - at.s < Math.max(45, at.speed * 12)) {
      e.failure = 'insufficient intercept distance';
      return;
    }
    u ||= this.spawn(at, medical, focus, obstacles);
    if (!u) {
      const reason = !eligible ? 'unavailable' : late ? 'late' : 'noRoute';
      this.responses[reason]++;
      e.failure = !eligible
        ? medical
          ? 'medical unavailable'
          : 'patrol unavailable'
        : late
          ? 'insufficient travel time'
          : 'no directed route';
      return;
    }
    this.responses.assigned++;
    u.onScene = false;
    e.failure = null;
    u.plan = plan;
    u.lost = 0;
    u.progress = 0;
    u.retryAt = 0;
    u.waiting = 0;
    u.job = e;
    u.jobId = e.id;
    u.checkAt = 0;
    e[medical ? 'medic' : 'police'] = true;
    if (e.target) {
      e.target.mind.caution = t + 22;
      e.target.mind.pursuit = e.id;
      e.phase = 'pursuit';
      e.until = Math.min(e.start + 72, t + 50);
      this.events.totals.pursuit++;
    } else {
      e.phase = 'responding';
      e.until = Math.max(e.until, Math.min(e.start + 95, t + 45));
    }
  }
  observeSpeed(t) {
    // Continued speeding can enter a patrol's field of view after it began.
    // A historic red light or a completed merge cannot be witnessed retroactively.
    for (const u of this.pool) {
      if (!u.active || u.playerChase || u.medical || u.job) continue;
      this.coverage.checks++;
      for (const v of this.traffic.near(u.x, u.z, 64, this.near)) {
        if (!v.active || v.parked || v.jacked || !v.mind || v.mind.ticket > t || !level(v, u)) continue;
        const path = this.traffic.paths[v.lane];
        this.coverage.close++;
        const ratio = excess(path, v);
        if (ratio <= 1.1 || (ratio < 1.4 && (!v.mind.fastSince || t - v.mind.fastSince < 1.4))) continue;
        this.coverage.overspeed++;
        if (
          distance(v, u) > 32 + u.mind.traits.awareness * 32 ||
          (v.x - u.x) * Math.sin(u.yaw) + (v.z - u.z) * Math.cos(u.yaw) < -12
        )
          continue;
        if (!this.police.canReach(u, v)) {
          this.coverage.obstructed++;
          continue;
        }
        const e =
          this.events.active.find((q) => q.target === v && q.reason === 'speeding') ||
          this.events.publish('violation', v, t, 1, 'speeding');
        if (e) {
          e.witnessed = true;
          this.sightings++;
          break;
        }
      }
    }
  }
  plan(t, focus, obstacles) {
    this.observeSpeed(t);
    for (const e of this.events.active) {
      if (e.remote || e.phase === 'clearing' || (e.target && !e.witnessed)) continue;
      if (!e.target && ((!e.reported && t - e.start < 3) || distance(e, focus) > 400)) continue;
      if (!e.police) this.assign(e, false, focus, obstacles, t);
      if (e.medical && !e.medic) this.assign(e, true, focus, obstacles, t);
    }
    // Cover the busiest under-served corridor first, avoiding a patrol
    // stranded on a remote or stationary route monopolising coverage.
    const idle = this.pool.filter((u) => u.active && !u.playerChase && !u.medical && !u.job && distance(u, focus) < 170);
    if (idle.length >= 2 || (idle.length && t < 12)) return;
    const cars = this.traffic.near(focus.x, focus.z, 165, this.near);
    const scores = this.scored;
    const candidates = this.candidates;
    candidates.length = 0;
    for (const v of cars) {
      const p = this.traffic.paths[v.lane];
      if (
        !v.active ||
        v.parked ||
        v.wreck ||
        !p ||
        p.residential ||
        p.bikesOnly ||
        distance(v, focus) > 165 ||
        idle.some((u) => u.path === p)
      )
        continue;
      let row = scores.get(p);
      if (!row) {
        row = {};
        scores.set(p, row);
      }
      if (row.tick !== t) {
        row.tick = t;
        row.score = 0;
        row.v = v;
        candidates.push(row);
      }
      row.score += 1 + Math.min(1, v.speed / 14);
      if (v.s > row.v.s) row.v = v;
    }
    for (const r of candidates)
      r.score *= Math.min(1, (t - (this.visits.get(this.traffic.paths[r.v.lane]) ?? -90)) / 75);
    candidates.sort((a, b) => b.score - a.score);
    for (let k = 0; k < Math.min(5, candidates.length); k++) {
      const v = candidates[k].v;
      const unit = this.spawn(v, false, focus, obstacles);
      if (unit) {
        this.visits.set(unit.path, t);
        break;
      }
    }
  }
  drive(u, t, dt, obstacles) {
    const path = u.path,
      e = u.job;
    let speed = (path.localSpeed || 13) * (0.84 + u.mind.traits.skill * 0.16);
    let state = u.medical ? 'return' : 'patrol';
    if (e && e.id === u.jobId && e.until > t && e.phase !== 'clearing') {
      const at = e.target || e,
        d = distance(u, at);
      state = e.target ? 'pursue' : 'respond';
      speed = Math.min(23, speed * 1.48 + 3);
      if (e.target) {
        u.lost = d > 115 || !level(u, at) ? u.lost + dt : 0;
        if (u.lost > 7) {
          e.outcome = 'escaped';
          e.until = t;
        }
      }
      if (d < 36 && t >= u.checkAt) {
        u.checkAt = t + 0.22;
        u.reachable = this.police.canReach(u, at);
      }
      if (
        !u.progress &&
        e.target &&
        u.plan &&
        t >= (u.routeAt || 0) &&
        this.traffic.paths[at.lane] !== u.plan.dest
      ) {
        u.routeAt = t + 1;
        const dest = this.traffic.paths[at.lane];
        const next = this.nav.route(path, u.s, dest, Math.min(dest.len, at.s + at.speed * 4), t);
        if (next) {
          u.plan = next;
          this.responses.rerouted++;
        } else {
          u.plan = null;
          e.failure = 'target changed route';
        }
      }
      if (d < 36 && level(u, at) && u.reachable && !u.progress && !u.plan?.turns.length) {
        if (!u.onScene && d < 14 && u.speed < 0.32) {
          u.onScene = true;
          this.responses.arrived++;
        }
        if (e.target) {
          const m = at.mind;
          const resistance = m.traits.aggression * 0.5 + m.traits.confidence * 0.4 + m.traits.urgency * 0.25;
          const surrender = m.traits.compliance + m.traits.fear * 0.65 + Math.min(0.55, (t - e.start) * 0.025);
          if (d < 32 && (surrender > resistance || at.speed < 0.5)) {
            if (!u.person) e.failure = d >= 14 ? 'intercept blocked' : 'awaiting stop';
            m.hold = t + 2;
            m.cap = 0;
            enter(m, 'pull over', t);
            if (at.speed < 0.3 && d < 14) {
              speed = 0;
              if (this.crew.approach(u, e, t, obstacles)) {
                e.phase = 'clearing';
                e.until = t + 6;
                m.ticket = t + 100;
                m.hold = e.until;
                this.events.totals.citation++;
                e.outcome = 'citation';
              }
            }
          } else if (d < 35 && m.hold <= t) {
            e.failure = 'driver evading';
            m.evading = t + 3;
            enter(m, 'evade', t);
          }
          speed = Math.min(speed, at.speed + Math.max(0, d - 8) * 0.65);
        } else {
          speed = Math.min(speed, Math.max(0, d - 5) * 0.75);
          if (d < (u.medical ? 18 : 8)) {
            speed = 0;
            state = u.medical ? 'assist' : 'secure scene';
            if (this.crew.approach(u, e, t, obstacles)) {
              if (u.medical && !e.treated) {
                e.treated = true;
                this.events.totals.rescue++;
                if (e.playerInjured && u.person) this.treatPlayer?.(u.person);
              }
              if (!e.medical || e.treated) {
                e.phase = 'clearing';
                e.outcome = e.treated ? 'treated' : 'secured';
                e.until = t + 7;
              }
            }
          }
        }
      }
    } else if (e && e.id === u.jobId && e.until > t) {
      state = 'secure scene';
      speed = 0;
    } else {
      u.job = null;
      u.jobId = 0;
      if (!u.progress) u.plan = null;
    }
    if (u.person && (!u.job || e.phase === 'clearing')) this.crew.recall(u);
    if (u.person) speed = 0;
    if (u.job && u.job.outcome === 'escaped') speed = 0;
    if (!u.job && u.person?.returning && !u.person.path.length && distance(u, u.person) > 2) {
      u.person.mode = 'walk';
      u.person.path = [u.exit];
    }
    let edge = u.plan?.turns[0];
    if (edge && edge.from - u.s < 16) speed = Math.min(speed, edge.parallel ? 8 : 4);
    if (u.job && !u.person && speed > 2 && u.speed < 0.3) {
      u.waiting += dt;
      if (u.waiting > 7 && !u.progress) {
        e.failure = 'blocked in traffic';
        this.nav.blocked.set(path, { s: u.s + 7, until: t + 16 });
        const at = e.target || e;
        const route = this.nav.route(path, u.s, this.traffic.paths[at.lane], at.s, t);
        if (route) {
          u.plan = route;
          edge = route.turns[0];
          this.responses.rerouted++;
        } else if (!e.target) {
          e[u.medical ? 'medic' : 'police'] = false;
          u.job = u.plan = edge = null;
          this.responses.withdrawn++;
        }
        u.waiting = 0;
      }
    } else u.waiting = 0;
    enter(u.mind, state, t);
    if (!u.job && path.signals)
      for (const stop of path.signals) {
        const d = stop.s - u.s - u.dims.L / 2;
        if (stop.phase !== 2 && d >= 0) speed = Math.min(speed, Math.max(0, d - 0.7) * 0.7);
      }
    // Brake behind the queue before reaching the geometric collision guard.
    if (t >= (u.followAt || 0)) {
      u.followAt = t + 0.15;
      u.followSpeed = Infinity;
      const fx = Math.sin(u.yaw),
        fz = Math.cos(u.yaw);
      for (const car of this.traffic.near(u.x, u.z, 45, this.near)) {
        if (!level(u, car)) continue;
        const dx = car.x - u.x,
          dz = car.z - u.z,
          ahead = dx * fx + dz * fz;
        if (ahead <= 0 || ahead > 45 || Math.abs(dx * fz - dz * fx) > (u.dims.W + car.dims.W) * 0.48) continue;
        const gap = ahead - (u.dims.L + car.dims.L) * 0.5 - 1.6;
        const lead = Math.max(0, car.speed * Math.cos(car.yaw - u.yaw));
        u.followSpeed = Math.min(u.followSpeed, Math.sqrt(Math.max(0, lead * lead + 8 * gap)));
      }
    }
    speed = Math.min(speed, u.followSpeed);
    this.block.length = 0;
    for (const o of obstacles) {
      if (o !== u && Math.abs(o.x - u.x) < 24 && Math.abs(o.z - u.z) < 24) this.block.push(o);
    }
    const old = u.speed;
    u.speed = Math.max(0, old + Math.max(-7 * dt, Math.min(3 * dt, speed - old)));
    const s = path.wrap(u.s + (old + u.speed) * dt * 0.5);
    if (path.open && s >= path.len - 0.05) u.speed = 0;
    const turning =
      edge && (u.progress || (edge.from >= u.s && s >= edge.from) || (!path.open && s < u.s && edge.from <= s));
    const f = turning
      ? Math.min(
          1,
          (u.progress || 0) +
            (u.progress ? u.speed * dt : Math.max(0, s - edge.from)) / Math.max(5, distance(edge.start, edge.end))
        )
      : 0;
    const pose = turning ? this.nav.turn(edge, f, u.v) : path.sample(s, u.v);
    pose.dims = u.dims;
    if ((!turning || this.police.canReach(u, pose)) && this.traffic.roomAt(pose, this.block, 0.12, true)) {
      u.distance += distance(pose, u);
      const turn = Math.sin(pose.yaw - u.yaw);
      u.steer +=
        (Math.atan2(turn * u.dims.L * 0.65, Math.max(0.07, u.speed * dt)) - u.steer) * Math.min(1, 8 * dt);
      Object.assign(u, pose);
      u.s = s;
      if (turning) {
        u.progress = f;
        u.s = edge.from;
        if (f >= 1) {
          u.path = edge.dest;
          u.s = edge.to;
          u.plan.turns.shift();
          u.progress = 0;
          this.nav.stats.transfers++;
          this.nav.stats[edge.parallel ? 'parallel' : 'junctions']++;
        }
      }
    } else u.speed = 0;
    u.accel = Math.max(-7, (u.speed - old) / dt);
    u.braking = u.accel < -0.6 || speed < 1;
    u.stalled = u.speed < 0.2 && !u.job ? u.stalled + dt : 0;
    u.model.showTraffic(u, this.traffic.night, t);
    for (let i = 0; i < u.lights.length; i++)
      u.lights[i].emissiveIntensity = u.job && Math.floor(t * 6) % 2 === i ? 3 : 0.12;
  }
  update(t, dt, focus, obstacles, solids, scene) {
    if (this.nav.buildCursor < this.traffic.paths.length && frameBudget.take(Job.graph)) this.nav.warm();
    if (t >= this.regional.next && frameBudget.take(Job.regional)) this.regional.update(t, focus);
    if (t >= this.next) {
      this.next = t + 0.7;
      this.plan(t, focus, obstacles);
    }
    this.siren = null;
    for (const u of this.pool) {
      if (!u.active || u.playerChase) continue;
      const d = distance(u, focus);
      if (
        d > (u.job ? 650 : 470) ||
        (((d > 260 && !u.job) || u.stalled > 15 || (u.path.open && u.s >= u.path.len - 1)) &&
          !this.traffic.inView(u))
      ) {
        if (u.job && u.job.id === u.jobId) {
          u.job[u.medical ? 'medic' : 'police'] = false;
          if (u.job.target && u.job.phase === 'pursuit') {
            u.job.outcome = 'escaped';
            u.job.until = t;
          }
        }
        this.crew.recall(u, true);
        u.model.group.visible = u.active = false;
        u.job = u.path = null;
        continue;
      }
      obstacles.push(u);
      solids.push(u);
      scene.push(u);
    }
    for (const u of this.pool)
      if (u.active && !u.playerChase) {
        this.drive(u, t, dt, obstacles);
        if (u.job && dNearer(u, this.siren, focus)) this.siren = u;
      }
  }
}
function dNearer(u, other, focus) {
  return distance(u, focus) < (other ? distance(other, focus) : 160);
}
