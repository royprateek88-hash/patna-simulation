import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
const { browser, context } = await launch({ width: 800, height: 450 });
try {
  const { page, errors } = await openPage(
    context,
    'index.html?capture&start=drive&map=compact&car=Fortuner&q=high&live=0&mode=custom&time=day&traffic=0&z=-850',
  );
  await page.waitForFunction('window.__step', null, { timeout: 120000 });
  const results = await page.evaluate(async () => {
    const { energyWatch } = await import('./tools/fixtures/vehicle-energy.mjs');
    const g = __game,
      c = g.car,
      tick = () => __step(1 / 60, [], false);
    for (let i = 0; i < 40; i++) tick();
    const out = [];
    for (const [x, speed] of [
      [5, 17],
      [10, 14],
      [10, 20],
      [10, 25],
      [10, 30],
    ]) {
      __press('KeyR');
      tick();
      Object.assign(c, { x, z: -850, y: 0, yaw: 0, rigid: null, vx: -speed, vz: x === 5 ? 1 : 3 });
      let min = 1,
        max = 0,
        hit = 0,
        air = 0,
        gain = 0,
        made = null;
      for (let i = 0; i < 270; i++) {
        tick();
        max = Math.max(max, c.y);
        min = Math.min(min, c.rigid.up);
        hit = Math.max(hit, c.impact);
        air = Math.max(air, c.rigid.airTime);
        if (made) gain = Math.max(gain, made());
        else made = energyWatch(c);
      }
      out.push([x, speed, hit, min, max, air, c.rigid.up, gain].map((x) => +x.toFixed(2)));
    }
    const P = (await import('./src/gameplay/player.js')).PlayerVehicle;
    __press('KeyR');
    tick();
    const other = new P(g.scene, 'hatch', 'Swift', { detailed: true });
    g.parked.push(other);
    Object.assign(c, { x: 7, y: 0, z: -870, yaw: 0, rigid: null, vx: 0, vz: 17 });
    Object.assign(other, { x: 7, y: 0, z: -841, yaw: Math.PI, vx: 0, vz: -9 });
    const plate = c.body.getObjectByName('plate_front'),
      z = plate.position.z;
    let h = 0;
    for (let i = 0; i < 160; i++) {
      tick();
      h = Math.max(h, c.y, other.y);
    }
    function maxDent(vehicle) {
      let depth = 0;
      for (const [mesh, original] of vehicle.damage || []) {
        const after = mesh.geometry.attributes.position,
          before = original.attributes.position;
        for (let i = 0; i < before.count; i++)
          depth = Math.max(
            depth,
            Math.hypot(before.getX(i) - after.getX(i), before.getY(i) - after.getY(i), before.getZ(i) - after.getZ(i)) *
              mesh.matrixWorld.getMaxScaleOnAxis(),
          );
      }
      return depth;
    }
    out.push([maxDent(c), maxDent(other), z - plate.position.z, h]);
    g.parked.splice(g.parked.indexOf(other), 1);
    other.dispose();
    const damagedPlate = plate.position.z;
    __press('KeyR');
    tick();
    const recoveredPlate = plate.position.z;
    // Recovery keeps the damage. Only the workshop restores the bent mount.
    const { repair } = await import('./src/vehicles/damage.js');
    repair(c);
    const resetPlate = plate.position.z;
    const { circleOBB } = await import('./src/core/collision.js');
    const pole = g.world.streetlights
      .filter(
        (p) =>
          p.x > 20 &&
          !g.world
            .near(p.z)
            .some(
              (o) => o !== p.obstacle && [16.6, 17.9, 19.2, 20.1].some((x) => circleOBB(x, p.z, 1.2, o, {}, p.y, 2)),
            ),
      )
      .sort((a, b) => Math.abs(a.z + 850) - Math.abs(b.z + 850))[0];
    const { hitPole, updatePoles } = await import('./src/world/streetlight-impact.js');
    hitPole(g.world, pole, c, -1, 0, 2);
    updatePoles(g.world, 1 / 60);
    const flex = pole.angle;
    for (let i = 0; i < 240; i++) updatePoles(g.world, 1 / 60);
    if (!(flex > 0 && !pole.failed && pole.angle === 0 && pole.lights[0][3] > 0)) throw Error('Low-speed pole flex');
    Object.assign(c, { x: pole.x - 3.5, z: pole.z, y: pole.y, yaw: Math.PI / 2, vx: 17, vz: 0, rigid: null });
    for (let i = 0; i < 150; i++) tick();
    g.draw();
    return {
      pos: [pole.z, c.x, c.z],
      out,
      damagedPlate, recoveredPlate, resetPlate,
      z,
      pole: [pole.failed, pole.angle, pole.lights[0][3], pole.obstacle.broken],
      speed: c.speed,
    };
  });
  console.log(results);
  assert.deepEqual(errors, []);
  for (const [x, speed, hit, min, peak, air, up, gain] of results.out.slice(0, 5)) {
    // The kerb takes part of the speed. The rest carries the car over it. Height and airtime follow
    // from the trip impulse; they were limited to 1.2 m and 0.65 s while the solver capped upward
    // speed in contact, and that cap hid single ticks that gained up to 118 J/kg. Now no tick may
    // add energy. Tyres, struts and rims hold up to 5 J/kg in a trip, so the sum counts them.
    assert.ok(hit > 6 && gain < 1, 'Rollover energy at ' + speed + ' m/s');
    // Past 8.25 m/s a Fortuner goes over on this kerb (tools/contact-test.mjs, kerb). A rigid one would past
    // 6.83 m/s, but springs, rims and sill take part of the push. A slower slide may stay on its wheels.
    assert.ok(hit <= 8.25 || min < 0, 'Trip outcome at ' + speed + ' m/s');
  }
  const [suv, hatch, plateTravel, hop] = results.out.at(-1);
  assert.ok(suv > 0.1 && hatch > suv && plateTravel > 0.15 && plateTravel <= suv + 0.01 && hop < 0.15);
  assert.equal(results.recoveredPlate, results.damagedPlate);
  assert.equal(results.resetPlate, results.z);
  assert.ok(results.pole[0] && results.pole[1] > 1.4 && results.pole[2] === 0 && results.pole[3]);
} finally {
  await browser.close();
}
