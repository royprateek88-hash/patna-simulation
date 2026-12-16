// A reactive tree compiled once. Leaves return true when they own this tick.
// Higher priority guards interrupt ongoing actions without allocating node state.
const selector =
  (...nodes) =>
  (sim, v, m, t) => {
    for (const node of nodes) if (node(sim, v, m, t)) return true;
    return false;
  };
const sequence =
  (...nodes) =>
  (sim, v, m, t) => {
    for (const node of nodes) if (!node(sim, v, m, t)) return false;
    return true;
  };
import { enter, distance, level } from './minds.js';

export const priority = selector(
  sequence(
    (sim, v) => v.wreck || v.jacked || v.mech?.drivable === false,
    (sim, v, m, t) => {
      m.cap = 0;
      enter(m, 'disabled', t);
      return true;
    }
  ),
  sequence(
    (sim, v, m, t) => m.hold > t,
    (sim, v, m) => {
      m.cap = 0;
      return true;
    }
  ),
  sequence(
    (sim, v, m) => m.lod !== 2,
    selector(
      (sim, v, m, t) => {
        const physics = sim.traffic.physics;
        if (!physics?.obstaclesNear) return false;
        const fx = Math.sin(v.yaw),
          fz = Math.cos(v.yaw);
        let gap = Infinity;
        for (const o of physics.obstaclesNear(v.x, v.z, 40, sim.obstacles)) {
          if (!level(v, o)) continue;
          const dx = o.x - v.x,
            dz = o.z - v.z,
            d = dx * fx + dz * fz;
          const c = Math.abs(Math.cos(o.yaw - v.yaw)),
            s = Math.abs(Math.sin(o.yaw - v.yaw));
          if (d <= 0 || Math.abs(dx * fz - dz * fx) > v.dims.W * 0.5 + o.hw * c + o.hl * s + 0.25) continue;
          gap = Math.min(gap, d - o.hl * c - o.hw * s - v.dims.L * 0.5);
        }
        if (gap === Infinity) return false;
        const path = sim.traffic.paths[v.lane];
        if (!path.residential) sim.dispatch.nav.blocked.set(path, { s: v.s + gap, until: t + 1 });
        m.cap = Math.sqrt(Math.max(0, 6 * (gap - 2)));
        if (path.mainline && path.adjacent >= 0 && gap > 6) enter(m, 'yield', t);
        else enter(m, 'road blocked', t);
        return true;
      },
      (sim, v, m, t) => {
        if (v.leadKind !== 'obs' || !v.lead || v.lead.dims || v.gap >= 8 + 6 * m.traits.awareness) return false;
        m.cap = Math.max(0, (v.gap - 2) * 0.68);
        enter(m, 'yield to pedestrian', t);
        return true;
      },
      (sim, v, m, t) => {
        for (const u of sim.dispatch.pool) {
          if (!u.active || !u.job || u.job.target === v || !level(v, u) || distance(v, u) > 48) continue;
          if (!sim.traffic.shouldYield(v, u)) continue;
          m.cap = sim.traffic.paths[v.lane].mainline ? 7 : 3;
          enter(m, 'yield', t);
          return true;
        }
        return false;
      },
      (sim, v, m, t) => {
        const e = sim.events.closest(v, 18 + 25 * m.traits.awareness, 'crash');
        if (!e || (e.x - v.x) * Math.sin(v.yaw) + (e.z - v.z) * Math.cos(v.yaw) <= -3) return false;
        m.cap = 2 + distance(v, e) * 0.16;
        m.recent = e.id;
        enter(m, 'slow for incident', t);
        return true;
      },
      (sim, v, m, t) => {
        if (!(v.stopT > 0) && !v.rainStop) return false;
        enter(m, v.rainStop ? 'shelter' : 'roadside stop', t);
        return true;
      }
    )
  )
);
