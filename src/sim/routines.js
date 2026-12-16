import { distance } from './minds.js';

const place = (p) => ({ x: p.x, y: p.y, z: p.z });
const district = (p) => Math.floor(p.x / 400) + ',' + Math.floor(p.z / 400);
const clamp = (x) => Math.max(0, Math.min(1, x));

// Individual schedules are evaluated lazily. Dormant districts keep aggregate
// demand only. This cache stores coordinates and keys, never models or paths.
export class Routines {
  constructor(env, traffic) {
    this.env = env;
    this.traffic = traffic;
    this.districts = new Map();
    this.due = 0;
    this.known = new Map();
  }
  hour() {
    return this.env.time?.ist?.hour ?? 12;
  }
  register(v, m, driver) {
    if (m.home) return;
    const a = m.traits;
    m.home = place(v);
    if (driver) m.vehicle = { owner: m.key, variant: v.variant, slot: v.id };
    m.occupation = driver
      ? v.type === 'auto'
        ? 'auto driver'
        : v.type === 'truck'
          ? 'freight'
          : 'commuter'
      : v.role ||
        (v.zone === 'keeper'
          ? 'vendor'
          : v.area?.kind === 'fore'
            ? 'passenger'
            : a.urgency > 0.72
              ? 'student'
              : 'worker');
    m.shift = 7 + 3 * a.patience;
    m.needs = { hunger: 0.2 + 0.35 * a.urgency, fatigue: 0.3 * a.fear, social: a.helpfulness };
    m.family = v.mate?.citizen || v.lead?.citizen || null;
    m.relations = [];
    m.work = place(v.shop || v.sidewalk?.next || v);
    if (driver) {
      const path = this.traffic.paths[v.lane];
      const s = Math.min(path.len - 2, v.s + 80 + path.len * 0.35 * a.confidence);
      m.work = place(path.sample(s, {}));
      m.workS = s;
    } else if (v.sidewalk && !v.shop) {
      let n = v.sidewalk;
      for (let i = 0; i < 12 + 24 * a.confidence && n.next; i++) n = n.next;
      m.work = place(n);
    }
    m.district = district(v);
    let d = this.districts.get(m.district);
    if (!d) {
      d = { population: 0, atHome: 0, atWork: 0, travelling: 0, last: 0 };
      this.districts.set(m.district, d);
    }
    if (!driver && !this.known.has(m.key)) {
      d.population++;
      this.known.set(m.key, d);
      if (this.known.size > 4096) {
        const key = this.known.keys().next().value;
        this.known.get(key).population--;
        this.known.delete(key);
      }
    }
  }
  update(v, m, t, driver) {
    this.register(v, m, driver);
    if (m.scheduleAt > t) return;
    const hour = this.hour(),
      elapsed = Math.max(0, t - (m.reviewed ?? t)),
      needs = m.needs;
    m.reviewed = t;
    m.scheduleAt = t + 6 + m.traits.patience * 6;
    needs.hunger = clamp(needs.hunger + elapsed / 14400);
    needs.social = clamp(needs.social + elapsed / 10800);
    needs.fatigue = clamp(needs.fatigue + elapsed * (m.goal === 'rest' ? -1 / 3600 : 1 / 28800));
    const work = hour >= m.shift && hour < m.shift + 9;
    const station = v.area?.kind === 'fore' || this.traffic.paths[v.lane]?.autoStand;
    m.goal = station
      ? 'station'
      : hour < 6 || hour >= 22 || needs.fatigue > 0.9
        ? 'rest'
        : ((hour >= 12 && hour < 14 && needs.hunger > 0.32) || needs.hunger > 0.8) && v.shop
          ? 'shop'
          : work
            ? 'work'
            : 'home';
    m.destination =
      m.goal === 'shop' ? place(v.shop) : m.goal === 'work' || m.goal === 'station' ? m.work : m.home;
    m.arrived = distance(v, m.destination) < 4;
    if (v.mate?.citizen) m.family = v.mate.citizen;
    if (v.chat && v.mate) {
      const key = v.mate.citizen || v.mate.stateKey;
      if (key && !m.relations.includes(key) && m.relations.length < 4) m.relations.push(key);
      needs.social = 0;
    }
  }
  background(t) {
    if (this.due > t) return;
    this.due = t + 20;
    const h = this.hour(),
      rush = (h >= 7 && h < 10) || (h >= 17 && h < 20);
    for (const d of this.districts.values()) {
      const mix = 1 - Math.exp(-(t - d.last) / 600);
      d.travelling += (d.population * (rush ? 0.29 : 0.07) - d.travelling) * mix;
      d.atWork += (d.population * (h >= 9 && h < 18 ? 0.68 : 0.09) - d.atWork) * mix;
      d.atHome = Math.max(0, d.population - d.atWork - d.travelling);
      d.last = t;
    }
  }
}
