// Per-vehicle condition is independent of panel deformation and player HP.
// PhysicsEvents pools contacts. Consume values immediately and retain only
// the peak within the same impact, including a later, stronger solver hit.
export function recordImpact(car, hit) {
  const first = hit.a === car;
  const dv = first ? hit.dvA : hit.dvB;
  if ((!first && hit.b !== car) || !(dv > 3 && hit.energy > 0 && hit.closing > 3)) return 0;
  const front = (hit.point.x - car.x) * Math.sin(car.yaw) + (hit.point.z - car.z) * Math.cos(car.yaw);
  const severity = Math.min(hit.closing, dv);
  const loss = Math.min(100, (severity - 3) ** 1.42 * (front > car.dims.L * 0.18 ? 0.75 : 0.45));
  const injury = Math.max(0, severity - (car.type === 'bike' ? 5 : 10)) ** 1.45;
  const c = (car.condition ??= { health: 100, burnUntil: 0 });
  if (c.last == null || hit.t - c.last >= 0.25) {
    c.peak = c.injury = 0;
    c.last = hit.t;
  }
  const extra = Math.max(0, injury - c.injury);
  c.health = Math.max(0, c.health - Math.max(0, loss - c.peak));
  c.peak = Math.max(loss, c.peak);
  c.injury = Math.max(injury, c.injury);
  if (c.health <= 8 && !c.burnUntil) {
    c.health = 0;
    c.burnUntil = hit.t + 14;
  }
  return extra;
}

export function engineState(car, t) {
  const c = car.condition;
  if (!c || c.health > 55) return 'ok';
  if (c.health === 0) return c.burnUntil > t ? 'fire' : 'disabled';
  return c.health <= 25 ? 'heavy' : 'smoke';
}

export function inRepairBay(car, bay) {
  if (!bay || Math.abs(car.y - bay.y) > 1.6) return false;
  const x = car.x - bay.x,
    z = car.z - bay.z;
  return (
    Math.abs(x * Math.cos(bay.yaw) - z * Math.sin(bay.yaw)) < 1.7 &&
    Math.abs(x * Math.sin(bay.yaw) + z * Math.cos(bay.yaw)) < 3.2
  );
}
