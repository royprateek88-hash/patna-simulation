import { distance, level } from './minds.js';

// Door-side positions share the vehicle's local axes. Actors then move through
// the normal crowd controller (walls, separation, foot placement and gait).
export function door(v, side = 1, ahead = 0.35) {
  const r = (v.dims.W * 0.5 + 0.5) * side,
    s = Math.sin(v.yaw),
    c = Math.cos(v.yaw);
  return { x: v.x + c * r + s * ahead, y: v.y, z: v.z - s * r + c * ahead };
}
export class Crew {
  constructor(crowd, police) {
    this.crowd = crowd;
    this.police = police;
    this.near = [];
    this.stats = { full: 0, blocked: 0, exits: 0, arrivals: 0, returns: 0 };
  }
  clear(p, at, block) {
    if (!this.police.canReach(p, at)) return false;
    const occupied = (v) => {
      if (!v.dims || !level(v, p)) return false;
      const x = p.x - v.x,
        z = p.z - v.z,
        c = Math.cos(v.yaw),
        s = Math.sin(v.yaw);
      return Math.abs(x * c - z * s) < v.dims.W * 0.5 + 0.31 && Math.abs(x * s + z * c) < v.dims.L * 0.5 + 0.31;
    };
    return !block.some(occupied) && !this.crowd.living.traffic.near(p.x, p.z, 9, this.near).some(occupied);
  }
  approach(u, e, t, block) {
    if (!this.crowd.initPerson) return true;
    if (u.speed > 0.32 || t < (u.retryAt || 0)) return false;
    const at = e.target || e;
    if (!u.person) {
      u.retryAt = t + 0.5;
      // Away agents occupy no instance. Counting them prevented crews from
      // leaving the unit in streamed districts with a large dormant cast.
      if (this.crowd.people.length >= this.crowd.layout.capacity - 1) {
        this.stats.full++;
        e.failure = 'active cast full';
        return false;
      }
      for (const side of [1, -1]) {
        const start = door(u, side),
          goal = e.target ? door(at, side) : door({ ...at, dims: u.dims, yaw: u.yaw }, side, -1.2);
        if (!this.clear(start, u, block) || !this.clear(goal, start, block)) continue;
        const p = {
          ...start,
          zone: 'road',
          role: u.medical ? 'medic' : 'police',
          service: true,
          mode: 'walk',
          yaw: u.yaw,
          look: u.yaw,
          v: 1.65,
          spd: 0,
          path: [goal],
          timer: 0,
          hp: 3,
          pin: true,
        };
        this.crowd.initPerson(p);
        this.crowd.people.push(p);
        this.stats.exits++;
        e.failure = 'crew approach blocked';
        u.person = p;
        u.exit = start;
        u.goal = goal;
        u.arrival = 0;
        if (u.seat) u.seat.visible = false;
        return false;
      }
      this.stats.blocked++;
      e.failure = 'door obstructed';
      return false;
    }
    const p = u.person;
    if (p.hp <= 0 || !level(p, at) || distance(p, u.goal) > 1 || distance(p, at) > 4) return false;
    if (!u.arrival) {
      u.arrival = t;
      this.stats.arrivals++;
      e.failure = null;
      p.path.length = 0;
      p.mode = 'stand';
      p.timer = 6;
      p.look = Math.atan2(at.x - p.x, at.z - p.z);
      p.act = u.medical ? 'crouch' : 'talk';
    }
    return t - u.arrival > (u.medical ? 3.5 : 2);
  }
  recall(u, force = false) {
    const p = u.person;
    if (!p) return true;
    if (!force && p.hp > 0 && distance(p, u.exit) > 0.9 && this.crowd.people.includes(p)) {
      if (!p.returning) {
        p.returning = true;
        p.mode = 'walk';
        p.path = [u.exit];
        p.act = 'idle';
      }
      return false;
    }
    const i = this.crowd.people.indexOf(p);
    if (i >= 0 && p.hp > 0) this.crowd.people.splice(i, 1);
    if (u.seat) u.seat.visible = true;
    p.pin = false;
    p.service = false;
    if (!force && p.hp > 0) this.stats.returns++;
    u.person = null;
    return true;
  }
}
