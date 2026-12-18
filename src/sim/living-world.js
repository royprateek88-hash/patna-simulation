import { frameBudget, Job } from '../core/frame-budget.js';
import { Journeys } from './journeys.js';
import { Routines } from './routines.js';
import { priority } from './behaviour.js';
import { Fares } from './fares.js';
import { mind, enter, distance, level, excess, Incidents } from './minds.js';
import { Dispatch } from './dispatch.js';

const periods = [0.19, 0.7, 3.6];

export class LivingWorld {
  constructor(traffic, crowd, police, env, quality, sound) {
    Object.assign(this, { traffic, crowd, env, quality, sound });
    traffic.living = crowd.living = this;
    if (traffic.physics) traffic.physics.mind = this;
    this.obstacles = [];
    this.events = new Incidents();
    this.dispatch = new Dispatch(traffic, police, this.events, crowd);
    this.routines = new Routines(env, traffic);
    this.fares = new Fares(this);
    this.memory = new Map();
    this.near = [];
    this.t = 0;
    this.collisionMs = 0;
    this.contacts = { minor: 0, margin: 0, nearMiss: 0, physical: 0, damaging: 0, recovered: 0 };
    this.journeys = new Journeys(this);
    this.trips = this.journeys.saved;
    this.horn = 0;
    this.cursor = [0, 0];
    this.cost = 0;
    this.peak = 0;
    this.decisions = 0;
    this.totalMs = 0;
    this.steps = 0;
  }
  driver(v) {
    if (v.mind) return v.mind;
    return (v.mind = mind('driver:' + v.id + ':' + (v.trip || 0)));
  }
  pedestrian(p) {
    if (p.mind) return p.mind;
    const key =
      p.citizen || p.stateKey || 'walk:' + Math.round(p.x * 10) + ':' + Math.round(p.z * 10) + ':' + p.zone;
    const m = (p.mind = this.memory.get(key) || mind(key));
    if (p.citizen || p.stateKey) {
      this.memory.delete(key);
      this.memory.set(key, m);
      if (this.memory.size > 2048) this.memory.delete(this.memory.keys().next().value);
    }
    return m;
  }
  violation(v, reason) {
    const m = this.driver(v);
    if (this.t < m.ticket || this.t < m.caution || v.jacked || v.wreck) return;
    if (m.lastOffence > this.t && m.offence === reason) return;
    m.lastOffence = this.t + 22;
    m.offence = reason;
    const e = this.events.publish('violation', v, this.t, 1, reason);
    if (e) {
      e.witnessed = this.dispatch.witness(v);
      if (e.witnessed) m.caution = this.t + 22;
    }
  }
  merge(v, indicated) {
    if (v.speed < 4 || v.jacked || v.wreck || !v.mind) return;
    // A plan isn't a violation. Check the receiving lane after the body
    // crosses its centre line, including the gap offered to a following car.
    const path = this.traffic.paths[v.lane];
    let unsafe = false;
    for (const q of this.traffic.near(v.x, v.z, 24, this.near)) {
      if (q === v || !level(q, v) || q.lane !== v.lane || q.parked) continue;
      const gap = this.traffic.rel(path, v.s - q.s) - (v.dims.L + q.dims.L) * 0.5;
      if (gap >= 0 && gap < Math.max(2, q.speed * 0.65) && q.speed > v.speed) {
        unsafe = true;
        break;
      }
    }
    if (unsafe || !indicated) this.violation(v, unsafe ? 'cut off' : 'unsignalled merge');
  }
  nearMiss(a, b) {
    this.contacts.margin++;
    if (a.speed - b.speed * Math.cos(a.yaw - b.yaw) < 3) return;
    const m = this.driver(a);
    if (m.startle > this.t) return;
    this.contacts.nearMiss++;
    m.startle = this.t + 4;
    m.stress = Math.min(1, m.stress + 0.12);
  }
  contact(a, b, point, normal, closing, impulse, ma, mb, slip) {
    this.contacts.physical++;
    const delta = Math.max(impulse / ma, impulse / mb);
    if (closing < 3.5 || delta < 2) {
      this.contacts.minor++;
      return;
    }
    this.contacts.damaging++;
    for (const v of [a, b])
      if (v.lane !== undefined && !v.parked) {
        const m = this.driver(v);
        const dv = impulse / (v === a ? ma : mb);
        v.damageLevel = Math.min(1, (v.damageLevel || 0) + dv / 16);
        m.hold = this.t + Math.min(20, 5 + dv);
        m.caution = this.t + 45;
        m.cap = 0;
        m.lastImpact = { time: this.t, dv, damage: v.damageLevel };
        enter(m, 'accident', this.t);
      }
    const source = a.lane !== undefined ? a : b;
    if (source.lane === undefined) return;
    const e = this.events.publish('crash', source, this.t, delta, 'impact');
    if (e) {
      e.x = point.x;
      e.z = point.z;
      e.hit = {
        point: { x: point.x, y: point.y, z: point.z },
        normal: { x: normal.x, y: normal.y, z: normal.z },
        closing,
        impulse,
        ma,
        mb,
        slip,
        delta,
      };
      e.medical = delta >= 5.8 || (delta >= 3.8 && (a.type === 'bike' || b.type === 'bike'));
      if (a.lane !== undefined && this.focus && distance(a, this.focus) < 65) this.sound?.crash(closing, point);
    }
  }
  recover(v, focus) {
    if (v.mech?.drivable === false || v.wreck.t < 20 || this.events.closest(v, 18, 'crash') || !focus)
      return false;
    // A cleared vehicle can resume only where its existing body still fits the lane.
    const path = this.traffic.paths[v.lane];
    const q = path.sample(v.s, (this.recoveryPose ||= {}));
    if (v.condition?.health !== 0 && (!v.rigid || v.rigid.up > 0.95) && distance(q, v) < 0.6 && Math.cos(q.yaw - v.yaw) > 0.97 && level(q, v)) {
      v.lat = (v.x - q.x) * Math.cos(q.yaw) - (v.z - q.z) * Math.sin(q.yaw) - v.latOff;
      v.wreck = null;
      v.stuck = 0;
      v.speed = 0;
      v.hazard = false;
      this.contacts.recovered++;
      return true;
    }
    if (distance(v, focus) > 36 && !this.traffic.inView(v)) {
      v.wreck = null;
      v.hazard = false;
      this.traffic.hide(v);
      this.contacts.recovered++;
      return true;
    }
    return false;
  }
  retire(v) {
    this.journeys.retire(v);
  }
  // Safety and emergency branches preempt the discretionary utility selector.
  drive(v, m, t, lod) {
    const path = this.traffic.paths[v.lane],
      a = m.traits;
    this.routines.update(v, m, t, true);
    this.journeys.plan(v, m, t);
    this.dispatch.nav.monitor(v, path, t);
    const dt = m.last ? Math.min(5, t - m.last) : 0;
    m.last = t;
    m.cap = Infinity;
    m.runRed = false;
    m.squeeze = false;
    const red = path.signals?.some((stop) => stop.phase === 0 && stop.s > v.s && stop.s - v.s < 10);
    const queued = ((v.lead && v.gap < 16) || red) && v.speed < v.des * 0.63;
    m.stress = Math.max(0, Math.min(1, m.stress + dt * (queued ? 0.12 * (1.25 - a.patience) : -0.085)));
    const hour = this.env.time?.ist?.hour ?? 12;
    const rush = (hour >= 8 && hour < 11) || (hour >= 17 && hour < 20);
    const pressure = m.stress * 0.46 + a.urgency * 0.26 + a.aggression * 0.28 + (rush ? 0.08 : 0);
    const risk = pressure + 0.2 * a.confidence - 0.46 * a.compliance - 0.22 * this.env.rain;
    m.pace = m.ticket > t || m.caution > t ? 0.88 : 0.92 + pressure * 0.18 + (risk > 0.65 ? 0.19 : 0);
    if (m.evading > t) m.pace = 1.12 + 0.12 * a.confidence;
    else if (m.goal === 'work' && !m.arrived) m.pace += 0.06 * a.urgency;
    if (m.startle > t) m.pace *= 0.78;
    m.spacing = 1 + 0.19 * a.fear - 0.18 * a.aggression + 0.13 * (1 - a.skill);
    if (priority(this, v, m, t)) {
      m.dodge = 0;
      return;
    }
    if (lod === 2) return enter(m, queued ? 'queue' : 'travel', t);
    if (m.evading > t) return enter(m, 'evade', t);
    if (m.arrived && path.curbLane && !v.plan && t > (m.parkAfter || 0) && v.speed < 3 && !queued && !red) {
      m.parkAfter = t + 300;
      m.hold = t + 5 + 5 * a.patience;
      m.cap = 0;
      return enter(m, 'curb stop', t);
    }
    const mayPass = queued && !red && v.gap < 12 && risk > 0.59 && t > m.ticket && t > m.caution;
    if (mayPass && path.mainline && path.adjacent >= 0 && !v.plan && v.cool < 0 && path.straight(v.s, 35)) {
      m.squeeze = true;
    }
    // Only borrowed road space on mapped undivided, two-way neighbourhood streets.
    if (path.borrow && v.type === 'bike' && (mayPass || m.dodge > t)) {
      const clear = this.traffic
        .near(v.x, v.z, 29, this.near)
        .every((q) => q === v || !level(v, q) || distance(v, q) > 29 || Math.cos(q.yaw - v.yaw) > 0);
      if (!clear) m.dodge = 0;
      else if (m.dodge <= t && path.straight(v.s, 20)) m.dodge = t + 4;
      if (v.lat + v.latOff < -path.borrow && m.dodge > t) this.violation(v, 'wrong side');
    }
    if (queued && m.stress > 0.36 && a.patience < 0.55 && t > m.horn && t > this.horn && lod === 0) {
      this.horn = t + 2;
      m.horn = t + 11 + 14 * a.patience;
      this.sound?.ambientHorn(v);
      this.crowd.hearHorn(v.x, v.y, v.z, t);
    }
    m.runRed = risk > 0.72 && m.stress > 0.5 && t > m.ticket && t > m.caution && v.gap > 7;
    if (excess(path, v) > 1.1) {
      m.fastSince ||= t;
      if (t - m.fastSince > 1.4) this.violation(v, 'speeding');
    } else m.fastSince = 0;
    enter(
      m,
      m.dodge > t ? 'borrow lane' : m.squeeze ? 'overtake' : queued ? 'queue' : m.pace > 1.13 ? 'hurry' : 'travel',
      t
    );
  }
  walk(p, m, t, lod) {
    this.routines.update(p, m, t, false);
    if (
      p.service ||
      p.away ||
      p.leaving ||
      p.exDriver ||
      p.streetCrossing ||
      p.mate ||
      p.pin ||
      (p.mode !== 'stand' && p.mode !== 'walk')
    )
      return enter(m, p.mode, t);
    if (lod === 2 || p.shelter || p.inShelter) return enter(m, p.shelter ? 'shelter' : p.mode, t);
    const a = m.traits,
      e = this.events.closest(p, 12 + 27 * a.awareness);
    let siren;
    for (const u of this.dispatch.pool)
      if (u.active && u.job && level(p, u) && distance(p, u) < 24) {
        siren = u;
        break;
      }
    const at = e ? e.target || e : siren;
    if (!at && lod === 0 && this.fares.request(p, m, t)) return;
    if (e?.target && !e.witnessed && e.reason !== 'speeding' && t - e.start > 0.65) return;
    if (!at || (e && m.recent === e.id) || (!e && t < m.caution)) {
      if (t > m.hold) enter(m, p.chat ? 'talk' : p.phone ? 'phone' : p.mode, t);
      return;
    }
    if (!this.dispatch.police.canReach(p, at)) return;
    m.recent = e?.id || 0;
    m.caution = t + 6;
    p.attention = { x: at.x, z: at.z, respond: t + 0.1 + 0.5 * (1 - a.awareness), until: t + 3 };
    if (p.role === 'police') {
      if (
        e?.target &&
        (t - e.start < 0.65 ||
          (e.reason === 'speeding' && excess(this.traffic.paths[e.target.lane], e.target) > 1.1))
      )
        e.witnessed = true;
      if (e) e.reported = true;
      p.look = Math.atan2(at.x - p.x, at.z - p.z);
      return enter(m, 'observe incident', t);
    }
    if (
      p.role ||
      (p.zone !== 'sidewalk' &&
        p.zone !== 'keeper' &&
        p.zone !== 'wait' &&
        p.zone !== 'pass' &&
        p.zone !== 'stall')
    )
      return;
    const fear = a.fear * (e?.medical ? 1.5 : 1) - distance(p, at) / 45;
    const help = e?.kind === 'crash' && !e.reported ? a.helpfulness + 0.25 * a.confidence : 0;
    const watch = a.awareness + 0.3 * a.confidence - 0.35 * a.urgency;
    if (p.sidewalk && fear > Math.max(0.42, help, watch) && e?.kind === 'crash') {
      const node = p.sidewalk,
        dir = distance(node.prev || node, at) > distance(node.next || node, at) ? 'prev' : 'next';
      p.footward = dir;
      p.path.length = 0;
      p.mode = 'stand';
      p.timer = 0.12;
      m.hold = t + 4;
      return enter(m, 'avoid', t);
    }
    if (Math.max(help, watch) < 0.43) return;
    const call = help > watch;
    if (call) e.reported = true;
    m.hold = t + (call ? 6 : 2 + a.awareness * 3);
    p.mode = 'stand';
    p.timer = m.hold - t;
    p.look = Math.atan2(at.x - p.x, at.z - p.z);
    p.act = call ? 'phoneI' : 'idle2';
    enter(m, call ? 'call for help' : 'watch', t);
  }
  choose(p, stand) {
    if (p.zone === 'stall' && p.keeper && !p.keeper.away && !p.keeper.attention && !p.attention) {
      const m = this.pedestrian(p);
      if (m.errand < this.t && m.traits.patience > 0.36 && distance(p, p.keeper) < 3) {
        this.routines.update(p, m, this.t, false);
        const k = this.pedestrian(p.keeper);
        const known = m.relations.includes(k.key);
        const haggle = !known && m.traits.confidence > k.traits.patience && m.traits.urgency < 0.6;
        const dispute = haggle && m.traits.aggression + k.traits.aggression > 1.45;
        m.errand = this.t + (dispute ? 120 : 35);
        stand(3, 7, Math.atan2(p.keeper.x - p.x, p.keeper.z - p.z));
        p.keeper.look = Math.atan2(p.x - p.keeper.x, p.z - p.keeper.z);
        p.keeper.act = haggle ? 'talk' : 'serve';
        p.act = dispute ? 'talkI' : 'talk';
        if (!dispute) {
          m.needs.hunger = Math.max(0, m.needs.hunger - 0.4);
          if (!known && m.relations.length < 4) m.relations.push(k.key);
        }
        k.lastCustomer = { key: m.key, time: this.t, dispute };
        m.lastShop = { key: k.key, time: this.t, dispute };
        m.hold = this.t + p.timer;
        enter(m, dispute ? 'disagree' : haggle ? 'bargain' : 'order', this.t);
        return true;
      }
    }
    if (p.zone !== 'sidewalk' || p.mate || p.role || p.leaving || p.streetCrossing || p.shelter) return false;
    const m = this.pedestrian(p),
      t = this.t,
      a = m.traits;
    if (m.hold > t || m.errand > t) return false;
    this.routines.update(p, m, t, false);
    this.dispatch.nav.foot(p, m);
    if (m.goal === 'rest' && m.arrived) {
      stand(12, 25, p.look);
      p.act = 'idle2';
      m.hold = t + p.timer;
      enter(m, 'rest', t);
      return true;
    }
    const shop =
      p.shop && !p.didShop && distance(p, p.shop) < 18 ? 0.75 + 0.45 * m.needs.hunger - a.urgency * 0.3 : 0;
    const phone = 0.25 + a.urgency * 0.47 - a.awareness * 0.24;
    const travel = 0.4 + 0.2 * a.urgency + 0.35 * this.env.rain;
    m.errand = t + 28 + 35 * a.patience;
    if (travel >= Math.max(shop, phone)) return false;
    const browse = shop >= phone;
    stand(3, 6, browse ? Math.atan2(p.shop.x - p.x, p.shop.z - p.z) : p.look);
    if (browse) m.needs.hunger = 0;
    p.didShop = browse;
    p.act = browse ? 'talkI' : 'phoneI';
    m.hold = t + p.timer;
    enter(m, browse ? 'shop' : 'phone', t);
    return true;
  }
  schedule(list, k, budget, focus, t) {
    const n = list.length;
    let i = this.cursor[k],
      scanned = 0;
    while (scanned++ < Math.min(n, budget * 6) && budget > 0) {
      if (i >= n) i = 0;
      const v = list[i++];
      if (!k && (!v.active || v.parked)) continue;
      if (v.mind?.next > t) continue;
      const m = k ? this.pedestrian(v) : this.driver(v);
      const d = distance(v, focus);
      const relevant = m.hold > t || (this.events.active.length && this.events.closest(v, 38));
      const lod = relevant || d < 80 ? 0 : d < 210 ? 1 : 2;
      m.lod = lod;
      m.next = t + periods[lod] * (1.12 - 0.22 * m.traits.awareness);
      if (k) this.walk(v, m, t, lod);
      else this.drive(v, m, t, lod);
      budget--;
      this.decisions++;
    }
    this.cursor[k] = i;
  }
  update(t, dt, focus, obstacles, solids, scene) {
    const start = performance.now();
    this.t = t;
    this.focus = focus;
    this.events.tick(t);
    if (t >= this.routines.due && frameBudget.take(Job.routines)) this.routines.background(t);
    if (t >= (this.journeys.next || 0) && frameBudget.take(Job.journeys)) this.journeys.update(t);
    if (this.fares.jobs.size || this.fares.arrivals.size) this.fares.update(t);
    this.dispatch.update(t, dt, focus, obstacles, solids, scene);
    const budget =
      this.quality.low || this.quality.budget >= 2 || this.cost > 0.65 ? 7 : this.quality.balanced ? 13 : 20;
    this.schedule(this.traffic.vehicles, 0, budget, focus, t);
    this.schedule(this.crowd.people, 1, budget, focus, t);
    const ms = performance.now() - start;
    this.totalMs += ms;
    this.steps++;
    this.cost += (ms - this.cost) * 0.05;
    this.peak = Math.max(ms, this.peak);
  }
}
