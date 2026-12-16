import * as C from '../core/config.js';
const STEP = 0.5;

// A closed loop per lane: +Z straight on the river side, around the far roundabout,
// -Z straight on the city side, around the near roundabout. Smoothed and resampled.
export class LanePath {
  constructor(lx, rr) {
    const h = Math.sqrt(rr * rr - lx * lx),
      Za = C.ZEND - h,
      al = Math.atan2(h, lx);
    const raw = [];
    for (let z = -Za; z < Za; z += 1) raw.push([lx, z]);
    for (let a = -al; a < Math.PI + al; a += 1 / rr) raw.push([rr * Math.cos(a), C.ZEND + rr * Math.sin(a)]);
    for (let z = Za; z > -Za; z -= 1) raw.push([-lx, z]);
    for (let a = Math.PI - al; a < 2 * Math.PI + al; a += 1 / rr)
      raw.push([rr * Math.cos(a), -C.ZEND + rr * Math.sin(a)]);
    // smooth (closed moving average) to round off the roundabout entries
    let pts = raw;
    for (let pass = 0; pass < 4; pass++) {
      const n = pts.length,
        out = new Array(n),
        K = 6;
      for (let i = 0; i < n; i++) {
        let sx = 0,
          sz = 0;
        for (let k = -K; k <= K; k++) {
          const p = pts[(i + k + n) % n];
          sx += p[0];
          sz += p[1];
        }
        out[i] = [sx / (2 * K + 1), sz / (2 * K + 1)];
      }
      pts = out;
    }
    // resample at uniform STEP
    const cum = [0];
    for (let i = 1; i <= pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i % pts.length];
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    this.len = cum[cum.length - 1];
    const n = Math.floor(this.len / STEP);
    this.spacing = this.len / n;
    this.n = n;
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.yaw = new Float32Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = i * this.spacing;
      while (cum[j + 1] < s) j++;
      const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1),
        a = pts[j],
        b = pts[(j + 1) % pts.length];
      this.x[i] = a[0] + (b[0] - a[0]) * t;
      this.z[i] = a[1] + (b[1] - a[1]) * t;
    }
    for (let i = 0; i < n; i++) {
      const a = (i - 2 + n) % n,
        b = (i + 2) % n;
      this.yaw[i] = Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]);
    }
  }
  wrap(s) {
    return ((s % this.len) + this.len) % this.len;
  }
  sample(s, out) {
    s = this.wrap(s);
    const f = s / this.spacing,
      i = Math.floor(f) % this.n,
      k = (i + 1) % this.n,
      t = f - Math.floor(f);
    out.x = this.x[i] + (this.x[k] - this.x[i]) * t;
    out.z = this.z[i] + (this.z[k] - this.z[i]) * t;
    out.y = 0;
    out.pitch = 0;
    let dy = this.yaw[k] - this.yaw[i];
    if (dy > Math.PI) dy -= 2 * Math.PI;
    if (dy < -Math.PI) dy += 2 * Math.PI;
    out.yaw = this.yaw[i] + dy * t;
    return out;
  }
  // nearest s to (x,z) searching around a guess
  nearest(x, z, guess, win = 60) {
    let best = guess,
      bd = 1e9;
    const g = Math.round(this.wrap(guess) / this.spacing);
    for (let k = -win; k <= win; k++) {
      const i = (g + k + this.n) % this.n,
        d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < bd) {
        bd = d;
        best = i * this.spacing;
      }
    }
    return best;
  }
  straight(s, margin = 80) {
    // true when on a straight (lane changes allowed)
    const i = Math.floor(this.wrap(s) / this.spacing);
    return Math.abs(this.z[i]) < C.ZEND - margin;
  }
}

// An open route (bridges): smoothed polyline with a height profile. Cars leaving the far end respawn out of view.
class OpenPath {
  constructor(raw, yFn, rz) {
    let pts = raw;
    for (let pass = 0; pass < 4; pass++) {
      const n = pts.length,
        out = new Array(n),
        K = 6;
      for (let i = 0; i < n; i++) {
        let sx = 0,
          sz = 0,
          c = 0;
        for (let k = -K; k <= K; k++) {
          const j = i + k;
          if (j < 0 || j >= n) continue;
          sx += pts[j][0];
          sz += pts[j][1];
          c++;
        }
        out[i] = [sx / c, sz / c];
      }
      pts = out;
    }
    const cum = [0];
    for (let i = 1; i < pts.length; i++)
      cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const n = Math.floor(cum[cum.length - 1] / STEP);
    this.n = n;
    this.len = (n - 1) * STEP;
    this.open = true;
    this.rz = rz;
    this.spacing = STEP;
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.yaw = new Float32Array(n);
    this.y = new Float32Array(n);
    this.pitch = new Float32Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = i * STEP;
      while (j < cum.length - 2 && cum[j + 1] < s) j++;
      const t = Math.min(1, (s - cum[j]) / (cum[j + 1] - cum[j] || 1)),
        a = pts[j],
        b = pts[j + 1];
      this.x[i] = a[0] + (b[0] - a[0]) * t;
      this.z[i] = a[1] + (b[1] - a[1]) * t;
      this.y[i] = yFn(this.x[i], this.z[i]);
    }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 2),
        b = Math.min(n - 1, i + 2);
      this.yaw[i] = Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]);
      this.pitch[i] = -Math.atan2(this.y[b] - this.y[a], (b - a) * STEP);
    }
  }
  wrap(s) {
    return Math.max(0, Math.min(this.len, s));
  }
  sample(s, out) {
    s = this.wrap(s);
    const f = s / STEP,
      i = Math.min(this.n - 2, Math.floor(f)),
      k = i + 1,
      t = f - i;
    out.x = this.x[i] + (this.x[k] - this.x[i]) * t;
    out.z = this.z[i] + (this.z[k] - this.z[i]) * t;
    out.y = this.y[i] + (this.y[k] - this.y[i]) * t;
    out.pitch = this.pitch[i];
    let dy = this.yaw[k] - this.yaw[i];
    if (dy > Math.PI) dy -= 2 * Math.PI;
    if (dy < -Math.PI) dy += 2 * Math.PI;
    out.yaw = this.yaw[i] + dy * t;
    return out;
  }
  nearest(x, z, guess, win = 60) {
    let best = guess,
      bd = 1e9;
    const g = Math.round(this.wrap(guess) / STEP);
    for (let k = -win; k <= win; k++) {
      const i = g + k;
      if (i < 0 || i >= this.n) continue;
      const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < bd) {
        bd = d;
        best = i * STEP;
      }
    }
    return best;
  }
  straight(s) {
    const i = Math.floor(this.wrap(s) / STEP);
    return Math.hypot(this.x[i], this.z[i] - this.rz) > 60;
  }
}

// The real through-routes: Atal Path -> Digha roundabout (clockwise, India drives left) -> JP Setu, and back;
// plus both carriageways of the Mahatma Gandhi Setu at Gai Ghat.
export function bridgeRoutes() {
  // Ride the ring on the outer lane's radius so bridge traffic shares a real lane with ring traffic
  // (r = 27 sat between both ring lanes, 2 m from each, and side-swiped them into gridlock).
  const cz = -C.ZEND,
    rr = C.RING_R[C.RING_R.length - 1],
    out = [];
  const jpYz = (x, z) => (x > 0 ? C.jpY(x) : 0);
  {
    // eastbound: Atal Path (z = cz - ATAL_LANE, heading +x) -> ring via the Digha road side -> JP Setu (z = cz - JP_LANE)
    const raw = [],
      a0 = Math.PI + Math.asin(C.ATAL_LANE / rr),
      a1 = 2 * Math.PI - Math.asin(C.JP_LANE / rr);
    for (let x = C.ATAL_END - 60; x < rr * Math.cos(a0); x += 1) raw.push([x, cz - C.ATAL_LANE]);
    for (let a = a0; a < a1; a += 1 / rr) raw.push([rr * Math.cos(a), cz + rr * Math.sin(a)]);
    for (let x = rr * Math.cos(a1); x < C.JP_END + 500; x += 1) raw.push([x, cz - C.JP_LANE]);
    out.push(new OpenPath(raw, jpYz, cz));
  }
  {
    // westbound: JP Setu -> ring via the Ganga Path side -> Atal Path
    const raw = [],
      a0 = Math.asin(C.JP_LANE / rr),
      a1 = Math.PI - Math.asin(C.ATAL_LANE / rr);
    for (let x = C.JP_END + 500; x > rr * Math.cos(a0); x -= 1) raw.push([x, cz + C.JP_LANE]);
    for (let a = a0; a < a1; a += 1 / rr) raw.push([rr * Math.cos(a), cz + rr * Math.sin(a)]);
    for (let x = rr * Math.cos(a1); x > C.ATAL_END - 60; x -= 1) raw.push([x, cz + C.ATAL_LANE]);
    out.push(new OpenPath(raw, jpYz, cz));
  }
  for (const dir of [1, -1]) {
    // Gandhi Setu: toward Hajipur on the upstream deck, back on the other
    const raw = [],
      z = C.SETU_Z - dir * C.SETU_LANE,
      x0 = C.SETU_FOOT - 420,
      x1 = 2400;
    if (dir > 0) for (let x = x0; x < x1; x += 1) raw.push([x, z]);
    else for (let x = x1; x > x0; x -= 1) raw.push([x, z]);
    out.push(new OpenPath(raw, (x) => C.setuY(x), 1e5));
  }
  return out;
}
