import { Matrix4, Vector3, Mesh, MeshStandardMaterial } from 'three';
import { circleOBB } from '../core/collision.js';
import { dynamicsFor } from '../vehicles/vehicle-dynamics.js';
import { queueDent } from '../vehicles/damage.js';
import { resolveStatic } from '../vehicles/vehicle-contact.js';

// The pole mesh pivots about its own footing. Keep every other instance
// untouched, including the shared emissive material on the lamp heads.
const base = new Matrix4(),
  pose = new Matrix4(),
  twist = new Matrix4(),
  arm = new Vector3(),
  hidden = new Matrix4().makeScale(0, 0, 0);

export function registerPoles(world, poles, heads, height, lights, perPole = 1, disableGlow) {
  const entries = (world.streetlights ||= []);
  const batch = new Set();
  poles.updateWorldMatrix(true, false);
  const position = new Vector3();
  for (let i = 0; i < poles.count; i++) {
    poles.getMatrixAt(i, base);
    const [x, y, z] = base.elements.slice(12, 15);
    position.set(x, y, z).applyMatrix4(poles.matrixWorld);
    const o = world.addOBB(position.x, position.z, 0.15, 0.15, 0, position.y, height);
    o.bottom = position.y;
    o.top = position.y + height;
    const pole = {
      poles,
      heads,
      i,
      height,
      lights: lights.slice(i * perPole, (i + 1) * perPole),
      disableGlow,
      x,
      y,
      z,
      angle: 0,
      rate: 0,
      failed: false,
      obstacle: o,
    };
    o.pole = pole;
    entries.push(pole);
    batch.add(pole);
  }
  // The station district streams in and out independently of the main map.
  return () => {
    for (const pole of batch) world.movingPoles?.delete(pole);
    world.streetlights = world.streetlights.filter((p) => !batch.has(p));
    world.obbs = world.obbs.filter((o) => !batch.has(o.pole));
    for (const list of world.grid.values()) {
      for (let i = list.length - 1; i >= 0; i--) if (batch.has(list[i].pole)) list.splice(i, 1);
    }
  };
}

// (nx, nz) pushes the vehicle. Returns the share of a rigid stop that the
// mount can deliver before it gives way.
export function hitPole(world, p, c, nx, nz, speed) {
  if (p.failed || speed < 1.5) return 1;
  const severity = speed * Math.sqrt(c.dyn.mass / 1500);
  if (!p.axis) {
    p.poles.getMatrixAt(p.i, base);
    p.original = base.clone().setPosition(0, 0, 0);
    p.axis = new Vector3(-nz, 0, nx).normalize();
  }
  const moving = (world.movingPoles ||= new Set());
  moving.add(p);
  p.rate = Math.min(2.8, severity * 0.135);
  if (severity < 6) return 1;
  p.failed = true;
  p.axis.set(-nz, 0, nx).normalize();
  // Keep the unlit housing attached to the falling mast.
  const material = (world.brokenLampMaterial ||= new MeshStandardMaterial({ color: 0x414448, roughness: 0.72 }));
  p.housing = new Mesh(p.heads.geometry, material);
  p.housing.userData.sharedParts = true;
  p.housing.matrixAutoUpdate = false;
  p.housing.position.copy(p.heads.position);
  p.heads.parent.add(p.housing);
  p.heads.setMatrixAt(p.i, hidden);
  p.heads.instanceMatrix.needsUpdate = true;
  for (const light of p.lights) light[3] = 0;
  p.disableGlow?.(p.i, hidden);
  // The broken footing stays below the chassis. The car sheds speed
  // breaking the mount instead of rebounding off an invisible wall.
  p.obstacle.broken = true;
  p.pusher = c.dims ? c : null;
  p.dx = -nx;
  p.dz = -nz;
  p.hitter = c.dims ? c : null;
  p.linger = 7;
  // Lamp arms cannot stand in the road. Turn the mast about its own length
  // while it drops, by the shorter way to lay the arms flat.
  arm.setFromMatrixColumn(p.original, 0);
  const turn = Math.atan2(arm.z, arm.x) - Math.atan2(p.axis.z, p.axis.x);
  p.turn = Math.atan(Math.tan(turn));
  return Math.min(0.9, 5 / severity);
}

// Lane traffic knocked off its line slides as a flat box. The contact solver
// takes the impulse at the mast. True means a standing mast stopped it here.
const push = {},
  at = { x: 0, y: 0, z: 0 };
export function poleAt(world, x, z, v, events) {
  const w = v.wreck,
    speed = Math.hypot(w.vx, w.vz);
  if (speed < 0.1) return false;
  const fx = Math.sin(v.yaw),
    fz = Math.cos(v.yaw),
    r = v.dims.W * 0.46;
  for (const o of world.near(z)) {
    if (!o.pole || o.broken) continue;
    for (const k of [-1, 0, 1]) {
      const off = k * (v.dims.L / 2 - r);
      if (!circleOBB(x + fx * off, z + fz * off, r, o, push, v.y, v.dims.H)) continue;
      const d = Math.hypot(push.x, push.z) || 1,
        n = { x: push.x / d, y: 0, z: push.z / d };
      const hit = -(w.vx * n.x + w.vz * n.z);
      if (hit <= 0) continue;
      const c = { dims: v.dims, dyn: v.dyn || dynamicsFor(v.type, v.variant), x, z, yaw: v.yaw };
      const part = hitPole(world, o.pole, c, n.x, n.z, hit);
      if (o.pole.pusher) o.pole.pusher = o.pole.hitter = v;
      at.x = o.x + n.x * 0.15;
      at.y = v.y + 0.55;
      at.z = o.z + n.z * 0.15;
      queueDent(v, at, n, hit * 0.85, 1, 'pole');
      resolveStatic(v, at, n, events, 'pole', part);
      if (!o.broken) return true;
    }
  }
  return false;
}

// The bumper keeps hold of a falling mast while the car rolls over its footing.
// Lay it down at least as fast as the body advances, or it would stand inside the cabin.
function leanFor(p) {
  const c = p.pusher,
    o = p.obstacle,
    { L, W, H } = c.dims;
  const x = c.x - o.x,
    z = c.z - o.z,
    along = x * p.dx + z * p.dz;
  const fx = Math.sin(c.yaw),
    fz = Math.cos(c.yaw),
    upright = Math.abs(c.rigid?.up ?? 1);
  const half = Math.max(W * 0.46 * upright, H * 0.5 * (1 - upright));
  const f = Math.abs(fx * p.dx + fz * p.dz),
    s = Math.abs(fz * p.dx - fx * p.dz);
  const reach = f * (L / 2) + s * half,
    side = s * (L / 2) + f * half;
  if (along - reach > 0.2 || Math.abs(x * p.dz - z * p.dx) > side + 0.3) {
    p.pusher = null;
    return 0;
  }
  return Math.atan(Math.max(0, along + reach - 0.12) / 0.6);
}

// A rolling wreck shoves the broken mast aside instead of lying through it.
function sweep(p, dt) {
  const c = p.hitter,
    o = p.obstacle;
  if (!c || (c.rigid?.up ?? 1) > 0.8) return;
  const x = c.x - o.x,
    z = c.z - o.z;
  const s = Math.sin(c.yaw),
    k = Math.cos(c.yaw),
    halfW = Math.max(c.dims.W, c.dims.H) * 0.5 + 0.15,
    halfL = c.dims.L * 0.5 + 0.1;
  // Leave it alone when the footing itself is underneath.
  if (Math.abs(x * k - z * s) < halfW && Math.abs(x * s + z * k) < halfL) return;
  const along = x * p.dx + z * p.dz,
    off = x * p.dz - z * p.dx;
  const extent = halfW * Math.abs(k * p.dz + s * p.dx) + halfL * Math.abs(s * p.dz - k * p.dx);
  if (along < 0 || along > p.height + halfL || Math.abs(off) > extent + 0.12) return;
  const angle = (off > 0 ? 1 : -1) * Math.min(1.9 * dt, 0.05),
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  const dx = p.dx * cos - p.dz * sin;
  p.dz = p.dx * sin + p.dz * cos;
  p.dx = dx;
  p.axis.set(p.dz, 0, -p.dx);
  // The arms go round with the mast and stay flat on the road.
  p.turn -= angle;
}

export function updatePoles(world, dt) {
  const moving = world.movingPoles;
  if (!moving?.size) return;
  for (const p of moving) {
    if (p.failed) {
      p.rate += dt * (((1.5 * 9.81) / p.height) * Math.sin(p.angle) - 0.3 * p.rate);
      const rest = Math.PI / 2 - 0.045,
        lean = p.pusher ? Math.min(rest, leanFor(p)) : 0;
      if (lean > p.angle + p.rate * dt) p.rate = Math.min(11, (lean - p.angle) / dt);
      p.angle += p.rate * dt;
      if (p.angle >= rest) {
        p.angle = rest;
        // Steel rings once off the road before it lies still.
        if (p.rate > 0.9 && !p.pusher) p.rate *= -0.16;
        else if (!p.pusher || p.rate < 0.9) {
          p.rate = 0;
          p.pusher = null;
        } else p.rate = 0;
      }
      if (p.angle > 0.9) sweep(p, dt);
      if ((p.linger -= dt) < 0 && p.angle >= rest && !p.rate) {
        p.hitter = p.pusher = null;
        moving.delete(p);
      }
    } else {
      p.rate -= dt * (23 * p.angle + 5 * p.rate);
      p.angle += p.rate * dt;
      if (Math.abs(p.rate) + Math.abs(p.angle) < 0.002) {
        p.angle = 0;
        p.rate = 0;
        moving.delete(p);
      }
    }
    pose.makeRotationAxis(p.axis, p.angle);
    if (p.failed) pose.multiply(twist.makeRotationY(p.turn * Math.min(1, p.angle / 1.35)));
    pose.multiply(p.original).setPosition(p.x, p.y, p.z);
    p.poles.setMatrixAt(p.i, pose);
    p.poles.instanceMatrix.needsUpdate = true;
    if (p.failed) {
      p.housing.matrix.multiplyMatrices(p.heads.matrix, pose);
      p.housing.matrixWorldNeedsUpdate = true;
    } else {
      p.heads.setMatrixAt(p.i, pose);
      p.heads.instanceMatrix.needsUpdate = true;
    }
  }
}
