import { MathUtils } from 'three';
import { advanceRigid, releaseCrash } from './rigid-body.js';
import { sweepFraction } from './sweep.js';
import { loose, resolveStatic, resolveVehicles } from './vehicle-contact.js';

function updateVelocity(traffic, vehicle, wreck, dt, speed) {
  const decel = 7.5 * (1 - 0.27 * (traffic.living?.env.wetness || 0)) * dt;
  if (vehicle.rigid && wreck.controls) {
    wreck.controls.grip = 1 - 0.23 * (traffic.living.env.wetness || 0);
    if (
      speed > 0.01 ||
      wreck.t < 3 ||
      vehicle.rigid.omega.lengthSq() > 0.0004 ||
      Math.abs(vehicle.rigid.vy) > 0.02
    ) {
      advanceRigid(vehicle, traffic.living.dispatch.police.world, dt, wreck.controls);
      vehicle.pitch += vehicle.slope;
    }
    wreck.vx = vehicle.vx;
    wreck.vz = vehicle.vz;
    wreck.w = vehicle.rigid.omega.y;
  } else {
    if (speed > decel) {
      wreck.vx -= (wreck.vx / speed) * decel;
      wreck.vz -= (wreck.vz / speed) * decel;
    } else wreck.vx = wreck.vz = 0;
    wreck.w *= Math.exp(-dt * 2.4);
    if (Math.abs(wreck.w) < 0.02) wreck.w = 0;
  }
}

function moveToContact(traffic, vehicle, wreck, dt, parked) {
  let remaining = dt;
  // Bound impact iterations. The ordinary endpoint solver below stays
  // active even when this body has exhausted its sweep budget.
  for (let pass = 0; pass < 3 && remaining > 0; pass++) {
    const dx = wreck.vx * remaining,
      dz = wreck.vz * remaining,
      travel = Math.hypot(dx, dz);
    let fraction = 1,
      target = null;
    if (!parked && traffic.living && travel > 0.32) {
      for (const other of traffic.near(vehicle.x, vehicle.z, 18 + travel, (traffic._sweep ||= []))) {
        if (other === vehicle || !other.dims) continue;
        const at = sweepFraction(vehicle, other, dx, dz);
        if (at < fraction) {
          fraction = at;
          target = other;
        }
      }
    }
    const nx = vehicle.x + dx * fraction,
      nz = vehicle.z + dz * fraction;
    const wall = traffic.wreckHits?.(nx, nz, vehicle);
    if (!wall) {
      vehicle.x = nx;
      vehicle.z = nz;
    } else if (wall.x !== undefined) {
      // A kerb, parapet or building: the same contact solver as the player's car.
      vehicle.x = nx + wall.x;
      vehicle.z = nz + wall.z;
      const d = Math.hypot(wall.x, wall.z) || 1,
        n = (traffic._wallN ||= { x: 0, y: 0, z: 0 }),
        at = (traffic._wallAt ||= {});
      n.x = wall.x / d;
      n.z = wall.z / d;
      at.x = vehicle.x - (n.x * vehicle.dims.W) / 2;
      at.y = vehicle.y + 0.5;
      at.z = vehicle.z - (n.z * vehicle.dims.W) / 2;
      resolveStatic(vehicle, at, n, traffic.physics);
    }
    if (wall) {
      if (vehicle.rigid) {
        wreck.vx = vehicle.vx;
        wreck.vz = vehicle.vz;
        wreck.w = vehicle.rigid.omega.y;
      }
      break;
    }
    if (!target) break;
    resolveVehicles(vehicle, target, traffic.physics ?? traffic.living);
    traffic.reindex(target);
    remaining *= 1 - fraction;
  }
  if (vehicle.rigid) {
    vehicle.vx = wreck.vx;
    vehicle.vz = wreck.vz;
  }
}

function updateLanePosition(traffic, vehicle, speed) {
  const path = traffic.paths[vehicle.lane];
  if (speed > 0 && path?.nearest) {
    const s = path.nearest(vehicle.x, vehicle.z, vehicle.s, 24);
    const at = path.sample(s, (traffic._wreckPose ||= {}));
    if (Math.abs(at.y - vehicle.y) < 1.2) {
      vehicle.s = s;
      vehicle.lat = (vehicle.x - at.x) * Math.cos(at.yaw) - (vehicle.z - at.z) * Math.sin(at.yaw) - vehicle.latOff;
      if (!vehicle.rigid) vehicle.y = at.y;
    }
  }
}

// Knocked off its line: the car skids and spins to rest on its tyres (it no longer follows the lane), the
// driver puts the hazards on and waits; once out of sight it is towed away (respawned elsewhere). A parked car
// knocked loose slides the same way, then simply stays where it stopped.
export function stepWreck(traffic, vehicle, dt, focus, obstacles, random) {
  const wreck = vehicle.wreck,
    parked = vehicle.parked;
  // Taken by the player (main.js adoptParked) while still sliding: a PlayerVehicle
  // carries on from here. Drawing this record again would show its hidden row slot.
  if (parked && vehicle.gone) {
    vehicle.wreck = null;
    loose.delete(vehicle);
    return;
  }
  wreck.t += dt;
  if (!parked) {
    vehicle.speed = 0;
    vehicle.accel = 0;
    vehicle.braking = true;
    vehicle.hazard = true;
    vehicle.sig = 0;
    vehicle.plan = null;
  }
  const speed = Math.hypot(wreck.vx, wreck.vz);
  updateVelocity(traffic, vehicle, wreck, dt, speed);
  // Sleeping wrecks stay indexed for other bodies. A fresh impulse resets
  // the contact timer and velocities. Keep recovery and retirement live.
  if (
    speed ||
    wreck.vx ||
    wreck.vz ||
    wreck.w ||
    wreck.t < 3 ||
    (Math.abs(vehicle.roll || 0) > 1e-6 && !vehicle.rigid)
  ) {
    if (!vehicle.rigid) vehicle.yaw += wreck.w * dt;
    moveToContact(traffic, vehicle, wreck, dt, parked);
    updateLanePosition(traffic, vehicle, speed);
    if (!vehicle.rigid)
      vehicle.roll = MathUtils.lerp(
        vehicle.roll || 0,
        -wreck.w * Math.min(speed, 8) * 0.012,
        1 - Math.exp(-dt * 8)
      );
    vehicle.distance = (vehicle.distance || 0) + speed * dt;
    vehicle.wrot = ((vehicle.wrot || 0) + (speed * dt) / vehicle.wr) % (Math.PI * 2);
    if (!parked) traffic.reindex(vehicle);
    if (speed > 0) {
      for (const b of traffic.near(vehicle.x, vehicle.z, 18, (traffic._debris ||= []))) {
        if (b !== vehicle && resolveVehicles(vehicle, b, traffic.physics ?? traffic.living)) {
          traffic.reindex(b);
          if (!parked) traffic.reindex(vehicle);
        }
      }
    }
  }
  if (speed > 0 && obstacles)
    for (const b of obstacles) if (b !== vehicle && b.dims) resolveVehicles(vehicle, b, traffic.physics);
  if (parked) {
    if (vehicle.obb) {
      vehicle.obb.x = vehicle.x;
      vehicle.obb.z = vehicle.z;
      vehicle.obb.c = Math.cos(vehicle.yaw);
      vehicle.obb.s = Math.sin(vehicle.yaw);
    }
    vehicle.row?.draw();
    if (!speed && !wreck.w) {
      vehicle.wreck = null;
      loose.delete(vehicle);
    }
    return;
  }
  const o = (wreck.o ||= { kind: 'wreck', hw: vehicle.dims.W / 2, hl: vehicle.dims.L / 2 });
  o.x = vehicle.x;
  o.y = vehicle.y;
  o.z = vehicle.z;
  o.yaw = vehicle.yaw;
  traffic.physics?.block(vehicle, o);
  if (traffic.living && !speed && wreck.t > 10 && traffic.living.recover(vehicle, focus)) {
    traffic.physics?.unblock(vehicle);
    releaseCrash(vehicle);
    return;
  }
  const away = !focus || Math.hypot(vehicle.x - focus.x, vehicle.z - focus.z) > 45;
  if (!traffic.living && wreck.t > 12 && speed === 0 && away && !traffic.inView(vehicle)) {
    vehicle.wreck = null;
    vehicle.hazard = false;
    traffic.hide(vehicle);
    vehicle.respawn = 2 + random() * 3;
  }
}
