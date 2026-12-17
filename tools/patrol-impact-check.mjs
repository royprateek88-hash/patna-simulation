import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 960, height: 540 });
try {
  for (const scenario of ['bike', 'post', 'rear', 'patrol', 'medical', 'tap']) {
    const vehicle = scenario === 'bike' ? 'SplendorPlus' : 'Fortuner';
    const { page, errors } = await openPage(
      context,
      '?capture&intro=0&loc=marine-drive&q=low&traffic=0&car=' + vehicle
    );
    await page.waitForFunction(() => window.__step, null, { timeout: 120000 });
    const result = await page.evaluate(async (scenario) => {
      const { car, police, traffic, living } = __game;
      const step = () => __step(1 / 60, [], false);
      police.indexRoutes(Infinity);
      const { path, s } = police.closestRoute(car, car.yaw);
      const d = living.dispatch;
      d.prepare();
      if (scenario === 'post' || scenario === 'bike') {
        const jeep = __game.world.parked.find((v) => v.checkpointJeep);
        const yaw = jeep.yaw + Math.PI,
          dx = Math.sin(yaw),
          dz = Math.cos(yaw);
        Object.assign(car, {
          x: jeep.x - 6 * dx,
          z: jeep.z - 6 * dz,
          y: jeep.y,
          yaw,
          vx: dx * 6,
          vz: dz * 6,
          vf: 6,
          speed: 6,
        });
        let closing = 0;
        traffic.physics.on('impact', (e) => {
          if (e.a === car && e.b === jeep) closing = Math.max(closing, e.closing);
        });
        for (let i = 0; i < 50 && !closing; i++) step();
        const hit = { closing, stars: police.level, reason: police.reason };
        for (let i = 0; i < 240 && !police.arrest.source; i++) __step(1 / 60, ['Space'], false);
        for (let i = 0; i < 45; i++) __step(1 / 60, ['Space'], false);
        return { ...hit, exited: police.arrest.source === jeep && !jeep.seat.visible };
      }
      const unit = d.pool.find((u) => u.medical === (scenario === 'medical'));
      const rear = scenario === 'rear';
      const front = path.wrap(s + (rear ? -5.1 : 7));
      Object.assign(unit, path.sample(front, {}), {
        path,
        s: front,
        active: true,
        speed: rear ? 10 : 0,
        accel: 0,
        stalled: 0,
        steer: 0,
      });
      unit.model.group.visible = true;
      unit.model.showTraffic(unit, 0);
      const pose = path.sample(s, {});
      Object.assign(car, pose, { vx: Math.sin(pose.yaw) * 11, vz: Math.cos(pose.yaw) * 11, speed: 11, vf: 11 });
      if (rear) {
        car.vx = car.vz = car.speed = car.vf = 0;
        // The normal traffic margin prevents an NPC rear-end. Supply a
        // measured-shape contact after begin() to test fault attribution only.
        const physics = traffic.physics,
          begin = physics.begin.bind(physics);
        physics.begin = (t) => {
          begin(t);
          physics.begin = begin;
          physics.contact(car, unit, car, { x: Math.sin(car.yaw), z: Math.cos(car.yaw) }, 10, 10000, 2000, 1600);
        };
      }
      if (scenario === 'tap') {
        const offset = path.wrap(s + (unit.dims.L + car.dims.L) * 0.5 + 0.01);
        Object.assign(unit, path.sample(offset, {}), { s: offset });
        Object.assign(car, { vx: Math.sin(pose.yaw) * 0.6, vz: Math.cos(pose.yaw) * 0.6, speed: 0.6, vf: 0.6 });
      }
      let closing = 0;
      traffic.physics.on('impact', (e) => {
        if (e.a === car && e.b === unit) closing = Math.max(closing, e.closing);
      });
      for (let i = 0; i < 55 && !closing; i++) step();
      const hit = {
        closing,
        stars: police.level,
        reason: police.reason,
        responding: police.active.includes(unit),
      };
      if (scenario !== 'patrol') return hit;
      let exited = false,
        opened = false;
      for (let i = 0; i < 600 && !police.detained; i++) {
        __step(1 / 60, ['Space'], false);
        if (exited && (police.arrest.source !== unit || !police.arrest.officer.root.visible || unit.seat.visible))
          throw new Error('Patrol officer disappeared before detention at tick ' + i);
        exited ||= police.arrest.source === unit && !unit.seat.visible;
        opened ||= police.arrest.zone?.door?.angle > 0.01;
      }
      return {
        hit,
        exited,
        opened,
        detained: police.detained,
        speed: car.speed,
        distance: Math.hypot(unit.x - car.x, unit.z - car.z),
      };
    }, scenario);
    console.log(scenario, result);
    await page.close();
    assert.deepEqual(errors, []);
    if (scenario === 'post' || scenario === 'bike') {
      assert.ok(result.closing > 3 && result.stars >= 2 && result.reason === 'Patrol collision' && result.exited);
      continue;
    }
    if (scenario === 'tap') {
      assert.ok(result.closing > 0 && result.closing < 1.2 && !result.stars);
      continue;
    }
    if (scenario !== 'patrol') {
      assert.ok(result.closing > 2 && result.reason !== 'Patrol collision' && !result.responding);
      continue;
    }
    assert.ok(result.hit.closing > 2 && result.hit.stars >= 2 && result.hit.responding);
    assert.ok(result.exited && result.opened && result.detained);
  }
} finally {
  await browser.close();
}
