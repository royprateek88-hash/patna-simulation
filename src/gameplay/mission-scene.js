import * as THREE from 'three';
import { A, occupants, seatedPerson } from '../core/assets.js';
import { Avatar } from '../people/people.js';
import { PlayerVehicle } from './player.js';
import { passengers } from './career.js';

const face = (key) => [...key].reduce((n, c) => (n + c.charCodeAt(0)) % 6, 0);
function sit(body, seat, who, pose = 'sitC') {
  const group = new THREE.Group();
  group.position.set(seat.x, seat.y, seat.z);
  group.scale.setScalar(seat.scale);
  for (const mesh of seatedPerson(who, pose)) group.add(mesh.clone());
  body.add(group);
  return group;
}

// Follow a short queue of actual player poses instead of cutting across
// buildings at bends. A driver who outruns the escort must regroup.
function convoy(scene, leader) {
  const vip = new PlayerVehicle(scene, 'suv', 'Fortuner', { traffic: true, detailed: false });
  const seats = occupants('Fortuner', 'suv', vip.dims, 2);
  sit(vip.body, seats[0], 1, 'drive');
  sit(vip.body, seats[2], 4);
  const black = new THREE.Color(0x14171b);
  const trail = [];
  Object.assign(vip, {
    x: leader.x - 9 * Math.sin(leader.yaw),
    z: leader.z - 9 * Math.cos(leader.yaw),
    y: leader.y,
    yaw: leader.yaw,
  });
  // The first sample already includes the distance from the VIP to the leader.
  let gap = 0,
    travel = 0;
  return {
    vip,
    update(dt, night) {
      const last = trail.at(-1) || vip;
      const d = Math.hypot(leader.x - last.x, leader.z - last.z);
      if (d > 0.45) {
        trail.push({ x: leader.x, y: leader.y, z: leader.z, yaw: leader.yaw });
        gap += d;
      }
      let budget = Math.min(19 * dt, Math.max(0, gap - 8));
      while (trail.length && budget > 0) {
        const p = trail[0],
          len = Math.hypot(p.x - vip.x, p.z - vip.z);
        const step = Math.min(len, budget),
          ratio = len ? step / len : 1;
        for (const k of ['x', 'y', 'z']) vip[k] += (p[k] - vip[k]) * ratio;
        vip.yaw += Math.atan2(Math.sin(p.yaw - vip.yaw), Math.cos(p.yaw - vip.yaw)) * ratio;
        gap -= step;
        travel += step;
        budget -= step;
        if (step === len) trail.shift();
      }
      vip.showTraffic({ ...vipPose(vip), pcol: black, braking: gap < 9, distance: travel }, night);
      return gap;
    },
  };
}
function vipPose({ x, y, z, yaw }) {
  return { x, y, z, yaw };
}

export function missionScene({ scene, world, traffic, fullmap }) {
  const marker = new THREE.Group();
  scene.add(marker);
  marker.visible = false;
  const material = new THREE.MeshBasicMaterial({
    color: 0xffba42,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const hoop = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.48, 48, 1, true), material);
  hoop.position.y = 0.3;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.2, 6), material);
  tip.rotation.x = Math.PI;
  marker.add(hoop, tip);
  const bar = new THREE.Group();
  for (const side of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.13, 0.22), new THREE.MeshBasicMaterial());
    lamp.position.x = side * 0.22;
    bar.add(lamp);
  }
  const cabin = new THREE.Group();
  let waiting,
    escort,
    point,
    oldPin,
    clock = 0;
  function clear() {
    if (point && fullmap.waypoint?.mission) {
      fullmap.clearWaypoint();
      if (oldPin) fullmap.setWaypoint(oldPin.x, oldPin.z);
    }
    point = null;
    marker.visible = false;
    waiting?.dispose();
    waiting = null;
    escort?.vip.dispose();
    escort = null;
    cabin.clear();
    cabin.removeFromParent();
    bar.removeFromParent();
    traffic.priorityVehicle = null;
  }
  function set(m, i, p, car) {
    if (!fullmap.waypoint?.mission) oldPin = fullmap.waypoint;
    point = p;
    marker.position.set(p.x, p.y, p.z);
    const radius = m.stops[i].action === '>' ? 16 : 10;
    hoop.scale.set(radius, 1, radius);
    marker.visible = true;
    fullmap.ready().then(() => {
      if (point === p) fullmap.setWaypoint(p.x, p.z, true);
    });
    waiting?.dispose();
    waiting = null;
    if (m.stops[i].action === '+') {
      waiting = new Avatar(A.people[face(m.stops[i].point)]);
      waiting.root.position.set(p.x + 3.5, world.walkAt(p.x + 3.5, p.z, p.y), p.z);
      scene.add(waiting.root);
    }
    cabin.clear();
    car.body.add(cabin);
    const seats = occupants(car.variant, car.type, car.dims, 2);
    passengers(m, i).forEach((key, j) => sit(cabin, seats[j + 1], face(key)));
    if (m.escort && i && !escort) escort = convoy(scene, car);
    if (m.service) {
      traffic.priorityVehicle = i > 0 ? car : null;
      car.body.add(bar);
      bar.position.set(0, car.dims.H + 0.055, 0);
    }
  }
  function update(dt, car, distance, priority) {
    clock += dt;
    tip.position.y = 3.6 + 0.3 * Math.cos(clock * 3);
    if (waiting) {
      waiting.root.visible = distance < 100;
      if (waiting.root.visible) {
        waiting.root.rotation.y = Math.atan2(car.x - waiting.root.position.x, car.z - waiting.root.position.z);
        waiting.move(0, dt);
      }
    }
    if (bar.parent) {
      const flash = Math.sin(clock * 14) > 0;
      bar.children[0].material.color.set(flash ? 0xff2439 : 0x590514);
      bar.children[1].material.color.set(flash ? 0x092459 : 0x248bff);
    }
    traffic.priorityVehicle = priority ? car : null;
    return escort?.update(dt, traffic.lights ?? traffic.night) ?? 0;
  }
  return {
    clear,
    set,
    update,
    get escort() {
      return escort?.vip;
    },
  };
}
