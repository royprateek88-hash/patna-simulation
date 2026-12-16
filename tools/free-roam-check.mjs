import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
const { browser, context } = await launch({ width: 800, height: 450 });
try {
  const { page, errors } = await openPage(
    context,
    '?capture&loc=marine-drive&q=low&traffic=44&mode=custom&hour=15&intro=0',
  );
  await page.waitForFunction(() => window.__game?.world?.streets, null, { timeout: 120000 });
  const fleet = await page.evaluate(async () => {
    const { A, VARIANTS } = await import('/src/core/assets.js');
    const { starterCarType, fillCarPicker } = await import('/src/ui/car-picker.js');
    const { PlayerVehicle } = await import('/src/gameplay/player.js');
    const { scene, world: w } = __game;
    const picker = document.createElement('select');
    fillCarPicker(picker, 'Fortuner');
    const names = new Set([...Array.from(picker.options, (o) => o.value), ...Object.keys(A.veh)]);
    const errors = [],
      tested = [];
    const pose = w.spawn(new URLSearchParams('s=810'));
    const traffic = { near: () => [] };
    for (const name of names) {
      let v;
      try {
        const type =
          starterCarType(name) ?? Object.keys(VARIANTS).find((k) => VARIANTS[k].includes(name)) ?? 'suv';
        v = new PlayerVehicle(scene, type, name, { detailed: false });
        Object.assign(v, pose);
        v.setDriven(true);
        const run = (n, up = 0, down = 0, steer = 0, hand = false) => {
          for (let i = 0; i < n; i++) {
            v.update(1 / 60, { up, down, steer, hand }, w, traffic, [], false);
            if (
              ![
                v.x,
                v.y,
                v.z,
                v.speed,
                v.vf,
                v.yaw,
                v.pitch,
                v.roll,
                v.steer,
                ...v.group.quaternion.toArray(),
              ].every(Number.isFinite)
            )
              throw Error('invalid motion');
          }
        };
        run(type === 'truck' || type === 'bus' ? 300 : 130, 1);
        if (v.speed < 1 || Math.hypot(v.x - pose.x, v.z - pose.z) < 1) throw Error('no acceleration');
        run(10, 0, 0, 1);
        const left = v.steer;
        run(20, 0, 0, -1);
        if (left * v.steer >= 0) throw Error('steering');
        run(180, 0, 0, 0, true);
        if (v.speed > 0.15) throw Error('handbrake ' + v.speed);
        run(80, 0, 1);
        if (v.vf > -0.2) throw Error('reverse ' + v.vf);
        run(90, 1, 1);
        if (v.speed > 0.15) throw Error('conflicting pedals');
        tested.push(name);
      } catch (e) {
        errors.push([name, e.message]);
      } finally {
        v?.dispose();
      }
    }
    return { tested, errors, starters: picker.options.length };
  });
  console.log(JSON.stringify(fleet));
  const resets = await page.evaluate(async () => {
    const { locations } = await import('/src/gameplay/career.js');
    const g = __game,
      points = locations(g.world),
      result = [];
    // A service road off the east bank continues underwater beyond the usual reset radius.
    const sx = -5451.25,
      sz = 12535.79;
    Object.assign(g.car, { x: sx, z: sz, y: g.world.terrainAt(sx, sz), yaw: 1.25, vx: 0, vz: 0 });
    if (g.world.waterDepth(sx, sz, g.car.y) <= 0.4) throw Error('Expected submerged road');
    __press('KeyR');
    __step(1 / 60, [], false);
    if (Math.hypot(g.car.x - sx, g.car.z - sz) > 180 || g.world.waterDepth(g.car.x, g.car.z, g.car.y) > 0.4)
      throw Error('Riverbank reset failed');
    for (const key of [
      'junction',
      'dak',
      'bailey',
      'market',
      'maidan',
      'boring',
      'canal',
      'west',
      'hospital',
      'east',
      'fraser',
      'ghat',
      'driveWest',
    ]) {
      const p = points[key];
      Object.assign(g.car, { x: p.x, y: p.y, z: p.z, yaw: p.yaw ?? 0, vx: 0, vz: 0 });
      g.car.pedal = 1;
      g.car.steer = 1;
      g.car.reverseTime = 1;
      __press('KeyR');
      __step(1 / 60, [], false);
      if (g.car.pedal || g.car.steer || g.car.reverseTime) throw Error('Residual controls after reset ' + key);
      result.push([key, Math.round(Math.hypot(g.car.x - p.x, g.car.z - p.z)), Math.round(g.car.y - p.y)]);
    }
    for (const at of ['rajpath-upper', 'rajpath-lower']) {
      const p = g.world.spawn(new URLSearchParams({ at }));
      const car = { ...p, dims: g.car.dims };
      if (!g.world.resetPose(car) || Math.abs(car.y - p.y) > 1) throw Error('Changed deck at ' + at);
      const before = JSON.stringify(car);
      if (g.world.resetPose(car, () => true) || before !== JSON.stringify(car))
        throw Error('Reset into occupied lane');
    }
    const { x, z } = g.car;
    const blocked = { x, z, y: g.car.y };
    g.crowd.people.push(blocked);
    try {
      __press('KeyR');
      // Run the reset without streaming or animating the synthetic pedestrian.
      const update = g.crowd.update;
      g.crowd.update = () => [];
      try {
        __step(1 / 60, [], false);
      } finally {
        g.crowd.update = update;
      }
      if (Math.hypot(g.car.x - x, g.car.z - z) < 1) throw Error('Reset on pedestrian');
    } finally {
      g.crowd.people.pop();
    }
    const stopped = { x: g.car.x, z: g.car.z };
    g.police.releaseAt = g.police.time + 1;
    g.car.steer = 0.8;
    __press('KeyR');
    __step(1 / 60, ['KeyW', 'KeyF'], false);
    if (Math.hypot(g.car.x - stopped.x, g.car.z - stopped.z) > 0.15 || g.jack || !g.car.steer)
      throw Error('Moved during detention');
    return result;
  });
  console.log('reset distances and elevation changes', JSON.stringify(resets));
  const stress = await page.evaluate(() => {
    const g = __game;
    let seed = 7537;
    const next = (n) => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) >>> 8) % n;
    const events = ['KeyC', 'KeyV', 'KeyQ', 'KeyE', 'KeyX', 'KeyH', 'KeyR', 'KeyT', 'KeyY', 'KeyF', 'Space'];
    const held = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'ShiftLeft', 'ControlLeft'];
    const step = (keys) => __step(1 / 60, keys, false);
    const press = (key) => {
      __press(key);
      step([]);
    };
    const modes = new Set();
    for (let i = 0; i < 900; i++) {
      const keys = held.filter(() => next(4) === 0);
      if (i % 75 === 0) {
        const actor = g.mode === 'car' ? g.car : g.walker;
        const { x, z } = actor;
        press('KeyM');
        if (g.fullmap.open) {
          for (let j = 0; j < 6; j++) step(['KeyW', 'KeyS', 'Space']);
          if (actor.x !== x || actor.z !== z) throw Error('Movement under map');
          press('Escape');
        }
      }
      if (i % 2 === 0) __press(events[next(events.length)]);
      if (i % 7 === 0) __press(events[next(events.length)]);
      for (let t = 0; t < 12; t++) step(keys);
      modes.add(g.mode);
      for (const actor of [g.car, g.walker, g.camera.position]) {
        if (![actor.x, actor.z, actor.y].every(Number.isFinite)) throw Error('Invalid position at ' + i);
      }
      if (i % 150 === 0) g.draw();
    }
    for (let i = 0; i < 600; i++) step([]);
    if (g.jack || g.fullmap.open || g.career.open) throw Error('Interaction stuck after releasing inputs');
    return { ticks: 11400, modes: [...modes], hp: g.hp };
  });
  console.log('mixed input stress', stress);
  assert.deepEqual(stress.modes.sort(), ['car', 'foot']);
  assert.deepEqual(errors, []);
  assert.deepEqual(fleet.errors, []);
  assert.ok(resets.every(([, d, h]) => d < 50 && Math.abs(h) < 3));
} finally {
  await browser.close();
}
