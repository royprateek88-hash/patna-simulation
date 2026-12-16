// Energy of a car on its springs, for tests in Node (kerb-bench.mjs) and in the page (impact-test.mjs).
// HUB, STROKE and STOP as in src/vehicles/kerb-contact.js.
const G = 9.81,
  HUB = 0.035,
  STROKE = 0.16,
  STOP = 2800,
  clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Motion, height and everything springs, tyres, rims and hull contacts hold, per kg. The solver keeps no
// spring energy for a wheel without its own motion (massless) that hangs free, so those count while the spring is
// bent, also when the damper cancels its load for a moment.
export function energy(c) {
  const b = c.rigid,
    ks = G / b.droop;
  let e = 0.5 * (c.vx ** 2 + c.vz ** 2 + b.vy ** 2) + 0.5 * b.omega.dot(b.momentum) + G * (c.y + b.h);
  for (const p of b.points) {
    if (p.live) {
      const t = clamp(p.travel, -b.droop, STROKE),
        over = Math.max(0, p.travel - STROKE),
        under = Math.min(0, p.travel + b.droop),
        bump = clamp((t - 0.09) / 0.07, 0, 1);
      e += 0.5 * HUB * p.live.w ** 2 + p.live.strain;
      e += p.weight * (0.5 * ks * (t + b.droop) ** 2 + (22 * 0.07 * bump ** 3) / 3 + (G + ks * STROKE + 22) * over + 0.5 * STOP * (over ** 2 + under ** 2));
      if (p.partner && p.anchor.x > 0) e += 0.5 * p.bar * (p.travel - p.partner.travel) ** 2;
    } else if (p.spring > 0) e += p.weight * 0.5 * ks * (p.travel + b.droop) ** 2 * Math.max(0.45, b.up);
  }
  for (const p of b.hull) {
    const depth = p.ground - (c.y + b.h + p.local.clone().applyQuaternion(b.q).y);
    e += 270 * (clamp(depth, 0, 0.09) ** 2 + (p.face ? p.give ** 2 : 0));
  }
  for (const l of b.belly) e += 270 * (l.give || 0) ** 2;
  return e;
}
// Returns a function that gives the energy made since its last call. A hub that has just been given its own
// mass brings its motion into the books.
export function energyWatch(c) {
  let last = energy(c),
    was = [];
  return () => {
    const live = c.rigid.points.map((p) => p.live);
    live.forEach((l, k) => l && !was[k] && (last += 0.5 * HUB * l.w ** 2));
    const e = energy(c),
      gain = e - last;
    was = live;
    last = e;
    return gain;
  };
}
