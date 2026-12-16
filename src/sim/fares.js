import { door } from './interactions.js';
import { distance, enter, level } from './minds.js';

// One extra seat per participating auto. Seat instance capacity is reserved
// once at startup. Never keep a streamed sidewalk or avatar alive on a ride.
export const MAX_FARES = 8;
export class Fares {
  constructor(sim) {
    this.sim = sim;
    this.jobs = new Map();
    this.riding = new Set();
    this.arrivals = new Map();
    this.boarded = 0;
    this.dropped = 0;
  }
  reserved(key) {
    const passenger = this.arrivals.get(key);
    if (passenger && !this.sim.crowd.people.includes(passenger) && !this.sim.crowd.away.includes(passenger))
      this.arrivals.delete(key);
    return this.riding.has(key) || this.arrivals.has(key);
  }
  request(p, m, t) {
    const station = p.area?.kind === 'fore' && (p.zone === 'pass' || p.zone === 'wait');
    if (
      (!station && p.zone !== 'sidewalk') ||
      !p.citizen ||
      p.mode !== 'stand' ||
      p.role ||
      p.shelter ||
      p.inShelter ||
      p.attention ||
      m.traits.urgency < 0.43 ||
      m.fare > t ||
      m.hold > t ||
      this.jobs.size >= MAX_FARES
    )
      return false;
    const { traffic, near, dispatch } = this.sim;
    for (const v of traffic.near(p.x, p.z, 9, near)) {
      if (
        v.type !== 'auto' ||
        !v.active ||
        v.parked ||
        v.jacked ||
        v.wreck ||
        v.plan ||
        v.stopT > 0 ||
        v.seats.length >= 3 ||
        v.speed > 4 ||
        this.jobs.has(v) ||
        !level(v, p)
      )
        continue;
      const path = traffic.paths[v.lane];
      if (!path.autoStand && !path.curbLane) continue;
      const dx = p.x - v.x,
        dz = p.z - v.z;
      const ahead = dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw);
      const side = dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw);
      if (
        ahead < -0.4 ||
        ahead > 2 + v.speed * 0.85 ||
        side < 0.9 ||
        side > 3.6 ||
        !dispatch.police.canReach(v, p)
      )
        continue;
      const driver = this.sim.driver(v);
      if (driver.hold > t || driver.fare > t || driver.state === 'yield') continue;
      this.jobs.set(v, { p, driver, until: t + 5 });
      driver.cap = 0;
      driver.hold = t + 5;
      driver.fare = t + 45;
      p.timer = 5;
      p.look = Math.atan2(-dx, -dz);
      m.fare = t + 45;
      m.hold = t + 5;
      enter(m, 'wait for auto', t);
      enter(driver, 'pickup', t);
      return true;
    }
    return false;
  }
  release(v) {
    const job = this.jobs.get(v);
    if (!job) return;
    if (job.p?.boarding) {
      job.p.boarding = false;
      job.p.mode = 'walk';
      job.p.path = job.p.sidewalk ? [job.p.sidewalk] : [];
    }
    if (job.seat) {
      const i = v.seats.indexOf(job.seat);
      if (i >= 0) v.seats.splice(i, 1);
      this.riding.delete(job.key);
    }
    this.jobs.delete(v);
  }
  update(t) {
    const { crowd, dispatch } = this.sim;
    if (this.arrivals.size && t >= (this.pruneAt || 0)) {
      this.pruneAt = t + 3;
      for (const [key, p] of this.arrivals) {
        this.reserved(key);
        if (p.boarding && (!p.path.length || distance(p, p.sidewalk) < 0.7 || t > p.mind.hold + 3))
          p.boarding = false;
      }
    }
    for (const [v, job] of this.jobs) {
      if (!v.active || v.mind !== job.driver || v.wreck) {
        this.release(v);
        continue;
      }
      if (v.jacked) continue;
      if (job.p) {
        const p = job.p;
        if (
          t >= job.until ||
          (p.mode !== 'stand' && !(p.boarding && p.mode === 'walk')) ||
          p.away ||
          p.leaving ||
          p.shelter ||
          p.attention ||
          job.driver.state !== 'pickup'
        ) {
          this.release(v);
          continue;
        }
        if (v.speed > 0.16 || distance(v, p) > 3.7 || !level(v, p) || !dispatch.police.canReach(v, p)) continue;
        const step = door(v, 1, -0.4);
        if (distance(step, p) > 0.65) {
          if (!p.boarding && dispatch.police.canReach(p, step)) {
            p.boarding = true;
            p.path = [step];
            p.mode = 'walk';
            p.act = 'idle';
          }
          continue;
        }
        if (!job.enterAt) {
          p.mode = 'stand';
          p.act = 'crouch';
          p.timer = 0.6;
          p.boarding = true;
          job.enterAt = t + 0.42;
          continue;
        }
        if (t < job.enterAt) continue;
        const index = crowd.people.indexOf(p);
        if (index < 0) {
          this.release(v);
          continue;
        }
        const x = v.seats.some((s) => !s.driver && s.x > 0) ? -0.23 : 0.23;
        job.seat = { who: p.tpl, batch: p.tpl * 2, x, y: 0.79, z: -0.49, scale: 0.9, driver: false };
        v.seats.push(job.seat);
        job.key = p.citizen;
        this.arrivals.delete(job.key);
        this.riding.add(job.key);
        enter(p.mind, 'ride', t);
        job.mind = p.mind;
        job.p = null;
        job.until = t + 18;
        crowd.people.splice(index, 1);
        this.boarded++;
      } else if (
        t >= job.until &&
        v.speed < 4 &&
        !v.plan &&
        (t >= job.driver.hold || job.driver.state === 'dropoff') &&
        !v.stopT
      ) {
        job.until = t + 1;
        if (crowd.people.length >= crowd.layout.capacity - 2) continue;
        const q = crowd
          .nearby(v.x, v.z, v.y, 6)
          .find(
            (p) =>
              p.zone === 'sidewalk' &&
              p.sidewalk &&
              !p.streetCrossing &&
              distance(p.sidewalk, v) < 4 &&
              distance(p.sidewalk, v) > 1.9 &&
              distance(p, p.sidewalk) > 1 &&
              (!crowd.layout.cityWalkers || crowd.layout.cityWalkers.usable(p.sidewalk)) &&
              dispatch.police.canReach(v, { x: p.sidewalk.x, z: p.sidewalk.z, y: p.y })
          );
        if (!q) continue;
        const node = q.sidewalk;
        if (v.speed > 0.16) {
          if (job.dropping && job.driver.hold > t) continue;
          job.driver.hold = t + 3;
          job.driver.cap = 0;
          job.until = t + 0.4;
          enter(job.driver, 'dropoff', t);
          job.dropping = true;
        } else {
          const step = door(v, 1, -0.4);
          if (!dispatch.police.canReach(step, { x: node.x, y: q.y, z: node.z }) || distance(step, node) > 3)
            continue;
          const p = {
            citizen: job.key,
            mind: job.mind,
            tpl: job.seat.who,
            ...step,
            yaw: q.yaw,
            zone: 'sidewalk',
            ar: q.ar,
            busy: q.busy,
            cityWalk: true,
            chunk: q.chunk,
            sidewalk: node,
            footward: q.footward,
            mode: 'walk',
            path: [node],
            spd: 0,
            hp: 3,
            timer: 1,
            v: 1.2,
            boarding: true,
          };
          crowd.initPerson(p);
          p.mind.fare = t + 90;
          p.mind.hold = t + 1;
          enter(p.mind, 'arrive', t);
          crowd.people.push(p);
          this.arrivals.set(job.key, p);
          this.release(v);
          this.dropped++;
        }
      }
    }
  }
}
