import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
import { recordImpact, engineState, inRepairBay } from '../src/gameplay/vehicle-condition.js';
const v = { x: 0, y: 0, z: 0, yaw: 0, dims: { L: 4 } };
const hit = { a: null, b: v, point: { x: 0, z: 2 }, energy: 2000, closing: 21, dvB: 21, t: 1 };
assert.equal(recordImpact(v, { ...hit, energy: 0 }), 0);
assert.ok(!v.condition);
assert.ok(recordImpact(v, hit) > 0);
assert.equal(engineState(v, 1), 'smoke');
assert.equal(recordImpact(v, hit), 0);
assert.equal(engineState(v, 1), 'smoke');
recordImpact(v, { ...hit, t: 2 });
assert.equal(engineState(v, 2), 'heavy');
recordImpact(v, { ...hit, t: 3 });
assert.equal(engineState(v, 3), 'fire');
assert.equal(engineState(v, 17), 'disabled');
assert.ok(!inRepairBay(v, { ...v, y: 6 }));
const mobile = process.argv.includes('--mobile');
const { browser, context } = await launch(
  mobile ? { mobile, width: 844, height: 390 } : { width: 960, height: 540 }
);
try {
  const { page, errors } = await openPage(
    context,
    '?capture&start=drive&traffic=0&intro=0&hour=15&q=balanced&loc=marine-drive'
  );
  page.on('console', (m) => {
    if (m.type() === 'error' && /shader|WebGLProgram/i.test(m.text())) errors.push(m.text());
  });
  await page.waitForFunction(() => window.__step, null, { timeout: 120000 });
  await page.exposeFunction('requestService', async () => {
    const button = page.locator('#hpBar button');
    if (mobile) await button.tap({ timeout: 5000 });
    else await page.keyboard.press('k');
  });
  const result = await page.evaluate(async () => {
    const g = window.__game,
      car = g.car,
      physics = g.traffic.physics;
    const bay = g.world.playerHome.parking;
    const tick = (n) => {
      for (let i = 0; i < n; i++) window.__step(1 / 60, [], i === n - 1);
    };
    const check = (test, msg) => {
      if (!test) throw Error(msg);
    };
    await g.fullmap.ready();
    g.fullmap.openMap();
    document.querySelector('#fmap [data-a="repair"]').click();
    check(Math.hypot(g.fullmap.waypoint.gx - bay.x, g.fullmap.waypoint.gz - bay.z) < 1, 'repair waypoint');
    tick(2);
    const crash = (speed) =>
      physics.contact(
        car,
        null,
        { x: car.x + Math.sin(car.yaw) * 2, y: car.y + 0.7, z: car.z + Math.cos(car.yaw) * 2 },
        { x: 0, y: 0, z: -1 },
        speed,
        1500 * speed,
        1500,
        Infinity,
        0,
        0.2
      );
    Object.assign(car, bay, { vx: 0, vz: 0, speed: 0, vf: 0 });
    // Begin outside the apron and reverse in using the normal vehicle controller.
    car.x += Math.sin(bay.yaw) * 5;
    car.z += Math.cos(bay.yaw) * 5;
    car.groundVisuals(g.world, true);
    car.render(0, 0);
    tick(2);
    check(g.fullmap.waypoint?.repair, 'keep repair pin until inside bay');
    const distance = () => Math.hypot(car.x - bay.x, car.z - bay.z);
    for (let i = 0; i < 300 && distance() > 1.65; i++) window.__step(1 / 60, ['KeyS'], false);
    for (let i = 0; i < 120; i++) window.__step(1 / 60, ['Space'], false);
    check(distance() < 2.8 && car.speed < 0.6, 'driveway approach ' + distance() + ' ' + car.speed);
    check(!g.fullmap.waypoint, 'clear pin on arrival');
    const { queueDent } = await import('/src/vehicles/damage.js');
    const dx = Math.sin(car.yaw),
      dz = Math.cos(car.yaw);
    queueDent(car, { x: car.x + dx * 2, y: car.y + 0.65, z: car.z + dz * 2 }, { x: -dx, z: -dz }, 15);
    check(car.panelHits?.length, 'visible damage registered');
    car.condition = { health: 42, burnUntil: 0 };
    g.hp = 62;
    tick(5);
    window.__press('KeyK');
    tick(30);
    window.__step(1 / 60, ['KeyW'], false);
    tick(190);
    check(car.condition && g.hp === 62, 'cancel service on throttle');
    await window.requestService();
    tick(190);
    check(!car.condition && !car.panelHits && !car.wear && g.hp === 100, 'workshop repair');
    crash(21);
    tick(45);
    const plume = g.scene.getObjectByName('Engine smoke and flame');
    check(plume.visible && car.condition.health < 55, 'smoke');
    crash(22);
    tick(16);
    const hp = g.hp;
    check(car.condition.health === 0 && hp < 100, 'fire and injury');
    tick(25);
    check(g.hp < hp, 'ongoing burns');
    tick(125);
    check(g.hp === 0 && document.querySelector('#hpBar').innerText.includes('Recovering'), 'unconscious');
    tick(200);
    check(g.hp === 100 && plume.visible, 'recovery leaves engine burning');
    window.__press('KeyF');
    tick(230);
    check(g.mode === 'foot', 'escape');
    tick(800);
    g.hp = 20;
    tick(650);
    check(g.hp === 50, 'partial regeneration cap');
    check(car.condition?.health === 0, 'burnout persists');
    Object.assign(g.walker, { x: car.x + 1.35 * dz, z: car.z - 1.35 * dx, y: bay.y });
    tick(5);
    window.__press('KeyK');
    tick(190);
    check(g.hp === 100 && car.condition?.health === 0, 'first aid without repairing car');
    check(!plume.visible, 'pooled effects cleared');
    const avatar = g.walker.av;
    g.hp = 1;
    car.condition = { health: 0, burnUntil: physics.t + 3 };
    Object.assign(g.walker, {
      x: car.x + dx * car.dims.L * 0.33 + dz * 1.45,
      z: car.z + dz * car.dims.L * 0.33 - dx * 1.45,
    });
    tick(40);
    check(g.hp === 0, 'on-foot engine burns');
    const fall = avatar.cur;
    check(
      avatar.reaction?.valid && avatar.reaction.nodes.every((n) => Number.isFinite(n.position.y)),
      'grounded recovery'
    );
    tick(115);
    const rise = avatar.cur;
    tick(80);
    check(g.hp === 100, 'on-foot recovery');
    check(
      fall === 'knock' && rise === 'getup',
      'motion ' + JSON.stringify({ fall, rise, clips: Object.keys(avatar.tpl.clips) })
    );
    return { hp, gMode: g.mode, bay, fall, rise };
  });
  console.log(result, errors);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
