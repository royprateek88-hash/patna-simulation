// Pure simulation data. Never retain a scene node or a streamed route in memory.
export const axes = [
  'aggression',
  'patience',
  'awareness',
  'confidence',
  'skill',
  'compliance',
  'fear',
  'urgency',
  'helpfulness',
];
export function mind(key) {
  let seed = 2166136261;
  for (const c of key) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  const traits = {};
  for (const axis of axes) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    traits[axis] = seed / 4294967296;
  }
  return {
    key,
    traits,
    state: 'observe',
    since: 0,
    next: 0,
    cap: Infinity,
    pace: 1,
    spacing: 1,
    stress: 0,
    last: 0,
    recent: 0,
    caution: 0,
    hold: 0,
    horn: 0,
    fare: 0,
    errand: 0,
    ticket: 0,
    dodge: 0,
  };
}
export function enter(m, state, t) {
  if (state !== m.state) {
    m.state = state;
    m.since = t;
  }
}
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// localSpeed is a routing/design speed, not a posted limit. Keep a
// separate game threshold for enforcement, including low-speed aisles.
export function excess(path, v) {
  const limit = path.mainline
    ? 16.7
    : path.autoStand
      ? 5.56
      : path.residential
        ? 6.94
        : path.localSpeed
          ? Math.max(8.33, path.localSpeed)
          : 13.9;
  return v.speed / limit;
}
export const level = (a, b) => Math.abs(a.y - b.y) < 1.65;

export class Incidents {
  constructor(limit = 16) {
    this.free = Array.from({ length: limit }, () => ({}));
    this.active = [];
    this.serial = 0;
    this.outcomes = {};
    this.disposition = { foreground: 0, regional: 0, abandoned: 0, routeFailure: 0, shortage: 0, timeout: 0 };
    this.history = [];
    this.bySource = {};
    this.totals = {
      crash: 0,
      violation: 0,
      pursuit: 0,
      rescue: 0,
      citation: 0,
      resolved: 0,
      expired: 0,
      unobserved: 0,
      escaped: 0,
      cancelled: 0,
    };
  }
  publish(kind, v, t, severity, reason) {
    if (
      !this.free.length ||
      this.active.some(
        (e) => e.kind === kind && (e.target === v || (level(e.target || e, v) && distance(e.target || e, v) < 42))
      )
    )
      return;
    const crash = kind === 'crash',
      e = this.free.pop();
    Object.assign(e, {
      id: ++this.serial,
      kind,
      reason,
      x: v.x,
      y: v.y,
      z: v.z,
      s: v.s,
      lane: v.lane,
      start: t,
      medicalRetry: 0,
      policeRetry: 0,
      outcome: null,
      hit: null,
      remote: false,
      arrival: 0,
      failure: null,
      until: t + (crash ? 65 : 9),
      phase: 'reported',
      medical: crash && severity >= 8,
      severity,
      treated: false,
      playerInjured: false,
      target: crash ? null : v,
      identity: v.mind,
      witnessed: false,
      reported: false,
      police: false,
      medic: false,
    });
    this.active.push(e);
    this.totals[kind]++;
    this.bySource[reason] = (this.bySource[reason] || 0) + 1;
    return e;
  }
  tick(t) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const e = this.active[i],
        v = e.target;
      if (v && (!v.active || v.mind !== e.identity || v.jacked || v.wreck)) {
        e.outcome ||= v.wreck ? 'target crashed' : v.jacked ? 'driver displaced' : 'target unloaded';
        e.until = t;
      }
      if (t < e.until) continue;
      const reason =
        e.outcome ||
        e.failure ||
        (v
          ? !e.witnessed
            ? 'no witness'
            : e.police
              ? 'lost contact'
              : 'no patrol route'
          : e.medical && !e.medic
            ? 'medical unavailable'
            : !e.police
              ? 'no scene route'
              : 'scene inaccessible');
      const bucket =
        e.phase === 'clearing'
          ? 'resolved'
          : reason === 'no witness'
            ? 'unobserved'
            : reason === 'escaped'
              ? 'escaped'
              : e.outcome
                ? 'cancelled'
                : 'expired';
      this.totals[bucket]++;
      if (bucket === 'resolved') this.disposition[reason === 'regional clearance' ? 'regional' : 'foreground']++;
      else if (bucket === 'cancelled') this.disposition.abandoned++;
      else if (bucket === 'expired') {
        const cause = /unavailable|busy|full/.test(reason)
          ? 'shortage'
          : /route|coverage|blocked|approach|travel time|inaccessible/.test(reason)
            ? 'routeFailure'
            : 'timeout';
        this.disposition[cause]++;
      }
      this.outcomes[reason] = (this.outcomes[reason] || 0) + 1;
      this.history.push({ id: e.id, kind: e.reason, reason, bucket, elapsed: t - e.start, hit: e.hit });
      if (this.history.length > 64) this.history.shift();
      if (e.identity?.pursuit === e.id) e.identity.pursuit = 0;
      e.target = e.identity = null;
      this.active.splice(i, 1);
      this.free.push(e);
    }
  }
  closest(a, r, kind) {
    let best;
    for (const e of this.active) {
      if (kind && e.kind !== kind) continue;
      const at = e.target || e;
      if (!level(a, at)) continue;
      const d = distance(a, at);
      if (d < r) {
        best = e;
        r = d;
      }
    }
    return best;
  }
}
