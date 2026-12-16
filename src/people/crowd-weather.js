import * as THREE from 'three';

// Use the shared crowd random sequence so replay seeds survive weather changes.
export function updateCrowdWeather(system, dt, focus, camera, rr) {
  if (camera) {
    const ncx = camera.position.x,
      ncz = camera.position.z;
    if (system._cx !== undefined && Math.hypot(ncx - system._cx, ncz - system._cz) > 60) system._settleTicks = 0;
    else system._settleTicks = (system._settleTicks || 0) + 1;
    system._cx = ncx;
    system._cz = ncz;
    system._dir = camera.getWorldDirection((system._dir ||= new THREE.Vector3()));
    system._flat = Math.hypot(system._dir.x, system._dir.z);
    system._camTicks = (system._camTicks || 0) + 1;
    if (system._camTicks > 4) system._camReady = true;
  }
  const E = system.env;
  if (!E) return;
  system.envT = (system.envT || 0) - dt;
  if (system.envFresh) {
    system.envFresh = false;
    system.envT = 0;
  } // a chunk was just spawned: decide its people now
  if (system.envT > 0) return;
  system.envT = 0.4;
  const cx = system._cx ?? camera.position.x,
    cz = system._cz ?? camera.position.z;
  const dir = system._dir ?? camera.getWorldDirection((system._dir ||= new THREE.Vector3())),
    flat = system._flat ?? Math.hypot(dir.x, dir.z);
  // weather states with hysteresis
  system.raining = system.raining ? E.rain > 0.1 : E.rain > 0.22;
  system.hot = system.hot ? E.heat > 0.3 : E.heat > 0.55;
  const mix = system.hourMix(E.hour),
    crowd = Math.max(0, Math.min(1, E.crowd));
  // a few chai / sattu thelas open at dawn for the walkers (the rest open from 16:00)
  const hb = (a0, a1, b1, b0) => {
    const h = E.hour;
    return h < a0 || h > b0
      ? 0
      : h < a1
        ? THREE.MathUtils.smoothstep(h, a0, a1)
        : h <= b1
          ? 1
          : 1 - THREE.MathUtils.smoothstep(h, b1, b0);
  };
  const openOf = () => Math.max(E.open, 0.2 * hb(5, 5.6, 9, 10), 0.08 * hb(10, 10.5, 15.5, 16));
  const businessHours = hb(5.5, 7.5, 20.5, 23) * (1 - 0.65 * E.rain);
  const thrOf = (p) => {
    const k = system.kindOf(p);
    // Pavement traffic modulates by street busyness & daily commercial hours.
    if (p.ar === 'sidewalk') {
      const busy = p.busy ?? 0.72;
      return k === 'keeper'
        ? Math.max(openOf(), 0.92 * businessHours)
        : k === 'stall'
          ? Math.min(1, (0.65 + 0.4 * busy) * businessHours)
          : Math.min(1, Math.max(crowd * (0.45 + 0.55 * mix.walker), 0.78 * businessHours) * (0.72 + 0.35 * busy));
    }
    if (k === 'keeper') return openOf();
    // customers only at an open thela, more of them the busier it is
    if (k === 'stall') return p.keeper && p.keeper.away ? 0 : Math.min(1, crowd * 1.3) * (p.keeper ? 1 : E.open);
    return crowd * (mix[k] ?? 1);
  };
  const keepOf = (p) => {
    const q = p.zone === 'follow' && p.lead ? p.lead : p;
    if (q.G) return (q.G.keep ??= system.hashOf(q.G.mem[0], 1));
    return (q.keep ??= system.hashOf(q, 1));
  };
  let changed = false;
  const all = system.people.concat(system.away);
  for (const p of all) {
    const near = Math.abs(p.x - focus.x) < 240 && Math.abs(p.z - focus.z) < 240;
    // followers go wherever their lead goes
    if (p.zone === 'follow' && p.lead) {
      if (p.lead.away && !p.away) {
        system.hide(p);
        changed = true;
      } else if (!p.lead.away && p.away) {
        p.away = false;
        p.x = p.lead.x + 0.6;
        p.z = p.lead.z;
        p.y = p.lead.y;
        p.mode = p.lead.mode === 'sit' ? 'sit' : 'follow';
        changed = true;
      }
      continue;
    }
    if (p.exDriver || p.zone === 'road') continue;
    const want = keepOf(p) < thrOf(p);
    // first look at a person (just spawned, out of view or at load): unwanted ones never appear at all
    if (!p.envSeen) {
      p.envSeen = true;
      if (!want && !p.away) {
        system.hide(p);
        changed = true;
        continue;
      }
    }
    if (p.away) {
      if (want && !system.visibleTo(p, cx, cz, dir, flat)) {
        p.away = false;
        p.mode = p.G ? (p.G.sit ? 'sit' : 'stand') : 'stand';
        p.timer = rr(1, 6);
        changed = true;
      }
      continue;
    }
    if (!want && !p.leaving) {
      if (!near || !system.visibleTo(p, cx, cz, dir, flat)) {
        system.hide(p);
        changed = true;
        continue;
      }
      if (system.canAct(p)) system.startLeave(p, cx, cz, system.raining && p.rs === 'run');
    } else if (p.leaving) {
      const d = Math.hypot(p.x - cx, p.z - cz);
      if (want && !system.raining) {
        p.leaving = false;
        if (p.v0 !== undefined) {
          p.v = p.v0;
          p.v0 = undefined;
        }
        p.path.length = 0;
        p.mode = 'stand';
        p.timer = rr(0.5, 3);
      } else if ((d > 50 && !system.visibleTo(p, cx, cz, dir, flat)) || d > 140) {
        system.hide(p);
        changed = true;
      }
      continue;
    }
    if (!near) continue;
    // ---- rain: umbrella / shelter / run ----
    p.rs ??=
      p.zone === 'kid' ? 'run' : ((h) => (h < 0.32 ? 'umb' : h < 0.64 ? 'cover' : 'run'))(system.hashOf(p, 11));
    const kind = system.kindOf(p);
    // on the way to a shelter but hemmed in by the people already there: close enough is sheltered;
    // properly stuck: try somewhere else
    if (p.shelter && !p.inShelter && p.mode === 'walk') {
      const moved = Math.abs(p.x - (p.lx ?? 0)) + Math.abs(p.z - (p.lz ?? 0));
      p.lx = p.x;
      p.lz = p.z;
      p.stuckT = moved < 0.25 ? (p.stuckT || 0) + 0.4 : 0;
      const d = Math.hypot(p.shelter.x - p.x, p.shelter.z - p.z);
      if (p.stuckT > 1.6 && d < 4.5) {
        p.path.length = 0;
        p.inShelter = true;
        if (p.v0 !== undefined) p.v = p.v0;
        p.mode = 'stand';
        p.timer = 1e9;
        p.look = p.shelter.yaw + (system.hashOf(p, 7) - 0.5) * 1.2;
        p.stuckT = 0;
      } else if (p.stuckT > 6) {
        const s = p.shelter;
        system.freeShelter(p);
        s.used = s.cap;
        p.stuckT = 0;
        p.mode = 'stand';
        p.timer = 0.5;
      }
    }
    if (system.raining) {
      if (kind === 'keeper' || kind === 'stall') {
        p.inShelter = true;
        continue;
      } // already under the canopy
      if (p.rs === 'umb') {
        p.umb = true;
        continue;
      }
      if (!p.shelter && system.canAct(p)) {
        const s = system.findShelter(p);
        if (s) {
          s.used++;
          p.shelter = s;
          p.inShelter = false;
          p.v0 ??= p.v;
          p.v = p.rs === 'run' ? 3.3 : 1.95;
          if (p.mode === 'sit') {
            p.mode = 'stand';
            p.y = system.layout ? system.layout.standY(p) : system.world.heightAt(p.x, p.z);
          }
          p.mode = 'walk';
          p.path = [];
          p.after = null;
          p.chat = false;
          p.phone = 0;
          system.decide(p);
        } else system.startLeave(p, cx, cz, p.rs === 'run');
      }
      continue;
    }
    // the midday sun: the umbrella people open them as sunshades
    p.umb = system.hot && p.rs === 'umb' && kind !== 'keeper' && kind !== 'stall' && kind !== 'jog' && !p.shelter;
    if ((kind === 'keeper' || kind === 'stall') && !p.shelter) p.inShelter = false;
    // ---- heat: many move into the shade (thela canopies, under the flyovers) ----
    if (
      system.hot &&
      !p.shelter &&
      !p.umb &&
      kind !== 'keeper' &&
      kind !== 'stall' &&
      kind !== 'jog' &&
      system.hashOf(p, 13) < 0.65 &&
      system.canAct(p) &&
      p.mode !== 'sit'
    ) {
      const s = system.findShelter(p);
      if (s) {
        s.used++;
        p.shelter = s;
        p.shade = true;
        p.mode = 'walk';
        p.path = [];
        system.decide(p);
      }
      continue;
    }
    // ---- the rain has stopped / the sun is lower: back out, one by one ----
    if (p.shelter && (!p.shade || !system.hot)) {
      p.relT = (p.relT ?? rr(0.5, 9)) - 0.4;
      if (p.relT <= 0) {
        p.relT = undefined;
        system.freeShelter(p);
        p.shade = false;
        if (p.v0 !== undefined) {
          p.v = p.v0;
          p.v0 = undefined;
        }
        p.mode = 'stand';
        p.timer = rr(0.2, 2);
        p.act = 'idle';
      }
    }
  }
  if (changed) {
    system.people = all.filter((p) => !p.away);
    system.away = all.filter((p) => p.away);
  }
}
