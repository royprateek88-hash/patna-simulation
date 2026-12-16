// Translational time of impact between two oriented vehicle hulls. Use
// the attitude already integrated for this tick. The other hull is at its
// current pose because traffic advances one actor at a time.
import { Vector3 } from 'three';
import { contactBox, orientBox, boxExtent } from './vehicle-contact.js';

// Sweep the same shell the impulse solver sees, including existing dents.
const first = contactBox(),
  second = contactBox(),
  offset = new Vector3(),
  cross = new Vector3();
const a = first.axes,
  b = second.axes;
let enter, exit;
function interval(axis, dx, dz) {
  const r = boxExtent(first, axis) + boxExtent(second, axis);
  const d = offset.dot(axis),
    speed = dx * axis.x + dz * axis.z;
  if (Math.abs(speed) < 1e-9) return Math.abs(d) < r;
  const t0 = (-r - d) / speed,
    t1 = (r - d) / speed;
  enter = Math.max(enter, Math.min(t0, t1));
  exit = Math.min(exit, Math.max(t0, t1));
  return enter < exit;
}
export function sweepFraction(c, o, dx, dz) {
  const limit = c.dims.L + o.dims.L;
  if (Math.abs(c.x - o.x) > limit + Math.abs(dx) || Math.abs(c.z - o.z) > limit + Math.abs(dz)) return 1;
  orientBox(first, c);
  orientBox(second, o);
  offset.subVectors(first.center, second.center);
  enter = -Infinity;
  exit = 1;
  for (let i = 0; i < 3; i++) {
    if (!interval(a[i], dx, dz) || !interval(b[i], dx, dz)) return 1;
    for (let j = 0; j < 3; j++) {
      cross.crossVectors(a[i], b[j]);
      if (cross.lengthSq() > 1e-8 && !interval(cross, dx, dz)) return 1;
    }
  }
  // Existing overlap belongs to the normal discrete solver. Advance just
  // inside the patch so it can compute the impulse using the real hull.
  return enter < 0 ? 1 : Math.min(enter + 1e-5, (enter + exit) * 0.5);
}
