import {promoteCrash} from './rigid-body.js';
import {queueDent} from './damage.js';
// Oriented body contacts. The traffic controller owns lane cars until a
// substantial impulse puts one into its existing free-moving wreck state.
import { Vector3, Quaternion } from 'three';
import { dynamicsFor } from './vehicle-dynamics.js';

const axes = () => [new Vector3(), new Vector3(), new Vector3()];
const box = () => ({ center: new Vector3(), com: new Vector3(), axes: axes(), size: [0, 0, 0] });
const a = box(),
  b = box(),
  delta = new Vector3(),
  cross = new Vector3(),
  normal = new Vector3();
const va = new Vector3(),
  vb = new Vector3(),
  ra = new Vector3(),
  rb = new Vector3();
const pt = new Vector3(),
  impulse = new Vector3(),
  tangent = new Vector3(),
  moment = new Vector3();
const spin = new Vector3(),
  inv = new Quaternion(),
  yaw = new Quaternion(),
  vertical = new Vector3(0, 1, 0);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function orient(out, c) {
  const { W, H, L } = c.dims,
    body = c.rigid;
  const q = body?.q ?? yaw.setFromAxisAngle(vertical, c.yaw);
  out.axes[0].set(1, 0, 0).applyQuaternion(q);
  out.axes[1].set(0, 1, 0).applyQuaternion(q);
  out.axes[2].set(0, 0, 1).applyQuaternion(q);
  out.size[0] = W * 0.49;
  out.size[1] = H * 0.45;
  out.size[2] = L * 0.5;
  const h = body?.h ?? H * 0.41;
  out.com.set(c.x, c.y + h, c.z);
  out.center.copy(out.com).addScaledVector(out.axes[1], H * 0.53 - h);
}
function extent(o, axis) {
  let sum = 0;
  for (let i = 0; i < 3; i++) sum += o.size[i] * Math.abs(axis.dot(o.axes[i]));
  return sum;
}

let depth;
function test(axis) {
  const dist = axis.dot(delta);
  const overlap = extent(a, axis) + extent(b, axis) - Math.abs(dist);
  if (overlap <= 0) return false;
  if (overlap < depth) {
    depth = overlap;
    normal.copy(axis).multiplyScalar(dist < 0 ? -1 : 1);
  }
  return true;
}

// A face contact uses the middle of the overlapping patch. On a glancing
// hit this moves the lever arm toward the bumper rather than the centre.
function closest(o, target, out) {
  cross.subVectors(target, o.center);
  out.copy(o.center);
  for (let i = 0; i < 3; i++) out.addScaledVector(o.axes[i], clamp(cross.dot(o.axes[i]), -o.size[i], o.size[i]));
}
function velocity(c, r, out) {
  const w = c.wreck;
  out.set(
    w?.vx ?? c.vx ?? Math.sin(c.yaw) * (c.speed || 0),
    c.rigid?.vy || 0,
    w?.vz ?? c.vz ?? Math.cos(c.yaw) * (c.speed || 0),
  );
  if (c.rigid) out.add(cross.crossVectors(c.rigid.omega, r));
  else if (w) out.add(cross.set(w.w * r.z, 0, -w.w * r.x));
}
function inverseMass(c, r, axis, mass) {
  moment.crossVectors(r, axis);
  if (!c.rigid) return (1 + (moment.y ** 2 * 12) / (c.dims.L ** 2 + c.dims.W ** 2)) / mass;
  spin.copy(moment).applyQuaternion(inv.copy(c.rigid.q).invert());
  return (1 + spin.dot(moment.copy(spin).divide(c.rigid.inertia))) / mass;
}
function apply(c, r, scale) {
  const body = c.rigid;
  if (body) {
    c.vx += impulse.x * scale;
    c.vz += impulse.z * scale;
    body.vy += impulse.y * scale;
    body.momentum.addScaledVector(moment.crossVectors(r, impulse), scale);
    body.omega
      .copy(body.momentum)
      .applyQuaternion(inv.copy(body.q).invert())
      .divide(body.inertia)
      .applyQuaternion(body.q);
  } else if (c.wreck) {
    c.wreck.vx += impulse.x * scale;
    c.wreck.vz += impulse.z * scale;
    c.wreck.w += (moment.crossVectors(r, impulse).y * scale * 12) / (c.dims.L ** 2 + c.dims.W ** 2);
    c.wreck.t = 0;
  } else {
    c.speed = Math.max(0, (c.speed || 0) + scale * (impulse.x * Math.sin(c.yaw) + impulse.z * Math.cos(c.yaw)));
  }
}
function record(c, other, speed, sign) {
  if (!(speed > (c.impact || 0))) return;
  c.impact = speed;
  c.impactVehicle = other;
  c.impactN = { x: normal.x * sign, y: normal.y * sign, z: normal.z * sign };
  c.impactContact = { x: pt.x, y: pt.y, z: pt.z };
}

const massOf = c => c.dyn?.mass ?? (c.type === 'bike' ? 220 : dynamicsFor(c.type,c.variant).mass);

export function resolveVehicles(c, other, world) {
  if (c === other || !other.dims) return;
  const range = (c.dims.L + other.dims.L) * 0.7;
  if (Math.abs(c.x - other.x) > range || Math.abs(c.z - other.z) > range) return;
  orient(a, c);
  orient(b, other);
  delta.subVectors(a.center, b.center);
  depth = Infinity;
  for (let i = 0; i < 3; i++) if (!test(a.axes[i]) || !test(b.axes[i])) return;
  for (const u of a.axes)
    for (const v of b.axes) {
      cross.crossVectors(u, v);
      if (cross.lengthSq() > 1e-8 && !test(cross.normalize())) return;
    }
  closest(a, b.center, ra);
  closest(b, a.center, rb);
  pt.lerpVectors(ra, rb, 0.5);
  const plane = (a.center.dot(normal) - extent(a, normal) + b.center.dot(normal) + extent(b, normal)) * 0.5;
  pt.addScaledVector(normal, plane - pt.dot(normal));
  ra.subVectors(pt, a.com);
  rb.subVectors(pt, b.com);
  velocity(c, ra, va);
  velocity(other, rb, vb);
  va.sub(vb);
  const closing = -va.dot(normal);
  const ma = massOf(c), mb = massOf(other);
  const laneCar = c.lane !== undefined && !c.rigid && !c.parked;
  if (laneCar && closing<=0) return;
  if (laneCar && !c.wreck && closing>3.5)
    c.wreck={vx:Math.sin(c.yaw)*c.speed,vz:Math.cos(c.yaw)*c.speed,w:0,t:0};
  const movable = other.rigid || other.wreck || (other.lane !== undefined && !other.parked && closing > 3.5);
  const share = movable ? mb / (ma + mb) : 1;
  const correction = depth + 0.001;
  c.x += normal.x * correction * share;
  c.y += normal.y * correction * share;
  c.z += normal.z * correction * share;
  if (movable) {
    other.x -= normal.x * correction * (1 - share);
    other.z -= normal.z * correction * (1 - share);
    if (other.rigid) other.y -= normal.y * correction * (1 - share);
  }
  if (closing <= 0) return;
  if (movable && !other.rigid && !other.wreck) other.wreck = { vx: vb.x, vz: vb.z, w: 0, t: 0 };
  // Nearby multi-wheel traffic uses the same tensor, angular impulse and
  // tyre solver as the player. Distant crashes keep the planar approximation.
  const ground=world?.dispatch?.police?.world;
  if (closing>3.5 && ground?.heightAt && world.focus) {
    for(const v of [c,other]) {
      if (!v.wreck || v.rigid || v.lane===undefined || v.type==='bike' || v.type==='auto' ||
          Math.hypot(v.x-world.focus.x,v.z-world.focus.z)>160) continue;
      v.dyn=v.laneDynamics ||= dynamicsFor(v.type,v.variant);
      promoteCrash(v);
      const arm=v===c?ra:rb;
      arm.y+=v.dims.H*.41-v.rigid.h;
    }
  }
  const restitution = Math.min(0.22, closing * 0.06, 2.3 / closing);
  const j =
    ((1 + restitution) * closing) /
    (inverseMass(c, ra, normal, ma) + (movable ? inverseMass(other, rb, normal, mb) : 0));
  impulse.copy(normal).multiplyScalar(j);
  tangent.copy(va).addScaledVector(normal, closing);
  const slip = tangent.length();
  if (slip > 0.001) {
    tangent.divideScalar(slip);
    const jt = slip / (inverseMass(c, ra, tangent, ma) + (movable ? inverseMass(other, rb, tangent, mb) : 0));
    impulse.addScaledVector(tangent, -Math.min(0.34 * j, jt));
  }
  apply(c, ra, 1 / ma);
  if (movable || !other.parked) apply(other, rb, -1 / mb);
  for(const v of [c,other]) if(v.rigid && v.wreck) {
    v.wreck.vx=v.vx;v.wreck.vz=v.vz;v.wreck.w=v.rigid.omega.y;v.wreck.t=0;
  }
  if (!laneCar) record(c, other, closing, 1);
  if (other.rigid) record(other, c, closing, -1);
  if(closing>=3.5 && impulse.length()/Math.min(ma,mb)>=2) {
    queueDent(c,pt,normal,closing);
    queueDent(other,pt,normal,closing,-1);
  }
  if (world) world.contact(c,other,pt,normal,closing,impulse.length(),ma,mb,slip);
  return true;
}
