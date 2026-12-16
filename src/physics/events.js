// The contract between the physical layer and the Living World Engine. This
// module is data only: no scene nodes, no three.js and no game imports.
// docs/physics-contract.md explains who owns what.
//
// Units are SI. A normal points from body b toward body a. Events are pooled:
// read them inside the listener, or copy what must be kept.

// Below this closing speed bumpers and panels spring back. Regulations ask for
// no functional damage at 4 km/h (UN R42) and the crush model starts here too.
export const ELASTIC_SPEED = 1.1;
const SAME_HIT = 0.25;
// A second close pass by the same two bodies within this time is the same near miss.
const SAME_MISS = 3;

const blank = () => ({
  id: 0,
  type: '',
  t: 0,
  a: null,
  b: null,
  against: '',
  point: { x: 0, y: 0, z: 0 },
  normal: { x: 0, y: 0, z: 0 },
  closing: 0,
  slip: 0,
  impulse: 0,
  ma: 0,
  mb: 0,
  dvA: 0,
  dvB: 0,
  meff: 0,
  energy: 0,
  crushA: 0,
  crushB: 0,
  damaging: false,
  gap: 0,
  cause: '',
});

export class PhysicsEvents {
  constructor(limit = 64) {
    this.ring = Array.from({ length: limit }, blank);
    this.serial = 0;
    this.t = 0;
    this.listeners = new Map();
    // Body to { partner or surface kind: hit }. A car can rest on a wall while a
    // second car strikes it, so each body keeps one record per partner.
    this.pairs = new Map();
    this.misses = new Map();
    this.totals = {
      margin: 0,
      nearMiss: 0,
      contact: 0,
      impact: 0,
      immobilised: 0,
      mobile: 0,
      detached: 0,
      obstacle: 0,
      cleared: 0,
    };
    this.obstacles = new Map();
    // Set to the LivingWorld instance, or anything with contact() and nearMiss().
    this.mind = null;
  }
  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.listeners.get(type).delete(fn);
  }
  begin(t) {
    this.t = t;
    for (const [a, hits] of this.pairs) {
      for (const [b, hit] of hits) if (t - hit.last > SAME_HIT) hits.delete(b);
      if (!hits.size) this.pairs.delete(a);
    }
    for (const [a, seen] of this.misses) {
      for (const [b, at] of seen) if (t - at > SAME_MISS) seen.delete(b);
      if (!seen.size) this.misses.delete(a);
    }
  }
  // The record for a pair in either order, or null.
  pair(map, a, b) {
    return map.get(a)?.get(b) ?? (b && typeof b === 'object' ? map.get(b)?.get(a) : undefined);
  }
  take(type, a, b) {
    const e = this.ring[this.serial % this.ring.length];
    e.id = ++this.serial;
    e.type = type;
    e.t = this.t;
    e.a = a;
    e.b = b || null;
    e.against = b ? (b.dims ? 'vehicle' : b.kind || 'person') : 'static';
    e.closing =
      e.slip =
      e.impulse =
      e.ma =
      e.mb =
      e.dvA =
      e.dvB =
      e.meff =
      e.energy =
      e.crushA =
      e.crushB =
      e.gap =
        0;
    e.damaging = false;
    e.cause = '';
    return e;
  }
  send(e) {
    this.totals[e.type]++;
    const set = this.listeners.get(e.type);
    if (set) for (const fn of set) fn(e);
    return e;
  }
  // A movement solver refused a step to keep its safety skin. Nothing touched.
  margin() {
    this.totals.margin++;
  }
  // Bodies passed close by at speed without touching. The mind decides whether
  // anybody noticed. One report per pair every few seconds.
  nearMiss(a, b, gap = 0) {
    if (this.pair(this.misses, a, b) !== undefined) return null;
    if (!this.misses.has(a)) this.misses.set(a, new Map());
    this.misses.get(a).set(b, this.t);
    this.mind?.nearMiss(a, b);
    const e = this.take('nearMiss', a, b);
    e.gap = gap;
    return this.send(e);
  }
  // Called by the contact solver once per resolved contact. `impulse` is the
  // solved normal impulse in N·s and `meff` the effective mass at the contact
  // point along the normal. One crash spans several ticks: the pair reports an
  // `impact` at first touch and again only when a later peak is clearly harder.
  // Fixed surfaces have b = null and are told apart by `against`.
  contact(
    a,
    b,
    point,
    normal,
    closing,
    impulse,
    ma,
    mb,
    slip = 0,
    crushA = 0,
    crushB = 0,
    restitution = 0,
    against = '',
    meff = 0,
    energy = -1
  ) {
    const key = b || against || 'static',
      hit = this.pair(this.pairs, a, key);
    this.totals.contact++;
    if (hit) {
      hit.last = this.t;
      if (closing < hit.peak * 1.6) return null;
      hit.peak = closing;
    } else {
      if (!this.pairs.has(a)) this.pairs.set(a, new Map());
      this.pairs.get(a).set(key, { peak: closing, last: this.t });
    }
    const e = this.take('impact', a, b);
    if (against) e.against = against;
    e.point.x = point.x;
    e.point.y = point.y;
    e.point.z = point.z;
    e.normal.x = normal.x;
    e.normal.y = normal.y || 0;
    e.normal.z = normal.z;
    e.closing = closing;
    e.slip = slip;
    e.impulse = impulse;
    e.ma = ma;
    e.mb = mb;
    e.dvA = impulse / ma;
    e.dvB = Number.isFinite(mb) && mb > 0 ? impulse / mb : 0;
    e.meff = meff;
    // Kinetic energy the contact removed, measured by the solver when it can,
    // otherwise the work along the normal: J·v/2 less what rebounds.
    e.energy = energy >= 0 ? energy : 0.5 * impulse * closing * (1 - restitution);
    e.crushA = crushA;
    e.crushB = crushB;
    e.damaging = closing > ELASTIC_SPEED && (crushA > 0 || crushB > 0);
    // Living World V2 scores every vehicle contact itself, with this signature.
    if (b?.dims) this.mind?.contact(a, b, e.point, e.normal, closing, impulse, ma, mb, slip);
    return this.send(e);
  }
  immobilise(v, cause) {
    const e = this.take('immobilised', v);
    e.cause = cause;
    return this.send(e);
  }
  mobilise(v) {
    return this.send(this.take('mobile', v));
  }
  detach(v, part) {
    const e = this.take('detached', v);
    e.cause = part;
    return this.send(e);
  }
  // Something solid now lies where traffic plans to drive. `o` keeps
  // { x, y, z, yaw, hw, hl, kind } and is updated in place while it moves.
  block(key, o) {
    const known = this.obstacles.has(key);
    this.obstacles.set(key, o);
    if (!known) this.send(this.take('obstacle', o));
    return o;
  }
  unblock(key) {
    const o = this.obstacles.get(key);
    if (!o) return;
    this.obstacles.delete(key);
    this.send(this.take('cleared', o));
  }
  obstaclesNear(x, z, radius, out = []) {
    out.length = 0;
    for (const o of this.obstacles.values())
      if (Math.abs(o.x - x) < radius && Math.abs(o.z - z) < radius) out.push(o);
    return out;
  }
}

// What a driver asks of the machine, player or NPC. Steering is the wheel
// position: 1 is full lock to the left, as in the keyboard controls.
export const controls = () => ({ throttle: 0, brake: 0, steer: 0, hand: false, reverse: false });
