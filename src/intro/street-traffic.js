import { PlayerVehicle } from '../gameplay/player.js';
import { atalDriveLane, sampleAtalDrive } from '../realmap/bailey-road.js';

// The city bus runs on a mapped Bailey lane for the opening. It yields to
// ordinary simulated traffic and is removed before the player enters the city.
export function openingBus(scene, world, traffic, anchor) {
  if (!anchor || !world.baileyRoad) return null;
  const [x, y, z] = anchor;
  let lane, start, best = 16;
  const pose = {};
  for (const route of traffic.paths) {
    if (!route.name?.startsWith('Bailey Road')) continue;
    const at = route.nearest(x, z, route.len / 2, route.n);
    if (at < 8 || route.len - at < 40) continue;
    route.sample(at, pose);
    const distance = Math.hypot(pose.x - x, 3 * (pose.y - y), pose.z - z);
    if (distance >= best) continue;
    lane = route; start = at; best = distance;
  }
  if (!lane) return null;

  const model = new PlayerVehicle(scene, 'bus', 'Bus', { traffic: true, detailed: false });
  model.group.name = 'Opening Bailey Road bus';
  model.group.visible = false;
  const bus = { dims: model.dims, speed: 0, distance: 0 };
  let s = start;
  return {
    group: model.group,
    update(active, dt, obstacles, lights) {
      if (!active) {
        model.group.visible = false;
        return;
      }
      const next = Math.min(lane.len - bus.dims.L, s + 6.2 * dt);
      lane.sample(next, pose);
      Object.assign(bus, pose);
      const clear = traffic.roomAt(bus, obstacles, 2, model.group.visible);
      if (clear) {
        bus.distance += next - s;
        s = next;
      } else lane.sample(s, bus);
      bus.speed = clear ? 6.2 : 0;
      bus.braking = !clear;
      if (clear || model.group.visible) {
        model.group.visible = true;
        model.showTraffic(bus, lights);
        obstacles.push(bus);
      }
    },
    dispose: () => model.dispose(),
  };
}

// The opening uses the player's chosen car on the same lane used by the Atal
// Path gameplay spawn. Keep its scene transform separate from the parked car.
export function openingAtalCar(scene, world, playerCar) {
  const lane = atalDriveLane(world);
  if (!lane) return null;

  const group = playerCar.group.clone();
  group.name = 'Opening Atal Path car';
  group.visible = false;
  scene.add(group);
  const chassis = group.children[playerCar.group.children.indexOf(playerCar.chassis)];
  const body = chassis.children[playerCar.chassis.children.indexOf(playerCar.body)];
  body.children[playerCar.body.children.indexOf(playerCar.driver)].visible = true;
  const contactShadow = group.children[playerCar.group.children.indexOf(playerCar.contact)];
  const wheels = playerCar.wheels.map(wheel => ({
    r: wheel.r,
    base: wheel.base,
    pivot: chassis.children[playerCar.chassis.children.indexOf(wheel.pivot)],
  }));
  const pose = { dims: playerCar.dims, type: playerCar.type, speed: 0 };
  return {
    lane,
    update(drive, progress, duration) {
      group.visible = Boolean(drive);
      if (!drive) return null;
      const travel = drive[1] * progress, s = drive[0] + travel;
      sampleAtalDrive(lane, s, pose);
      pose.speed = drive[1] / duration;
      const sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw);
      const level = pose.y;
      const ground = (x, z) => world.driveSurfaceAt(pose.x + cos * x + sin * z, pose.z - sin * x + cos * z, level);
      const front = ground(0, playerCar.frontAxle), rear = ground(0, playerCar.backAxle);
      const pitch = -Math.atan2(front - rear, playerCar.wheelbase);
      pose.y = rear - (front - rear) * playerCar.backAxle / playerCar.wheelbase;
      group.position.set(pose.x, pose.y, pose.z);
      // Cloning copies the quaternion, whose equivalent XYZ Euler angles can
      // have half turns on X and Z. Set the full orientation from the lane.
      group.rotation.set(0, pose.yaw, 0);
      chassis.rotation.x = pitch;
      const pitchSin = Math.sin(pitch), pitchCos = Math.cos(pitch);
      if (contactShadow) {
        contactShadow.position.y = ground(0, 0) - pose.y + .012;
        contactShadow.rotation.x = pitch;
      }
      for (const { r, base, pivot } of wheels) {
        const contact = ground(base.x, base.z * pitchCos + base.y * pitchSin);
        const tyre = pose.y + playerCar.lift + base.y * pitchCos - base.z * pitchSin - r;
        pivot.position.y = base.y + Math.max(-.17, Math.min(.17, (contact - tyre + .003) / pitchCos));
        pivot.children[0].rotation.x = travel / r;
      }
      return pose;
    },
    dispose() { group.removeFromParent(); },
  };
}
