import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
const { browser, context } = await launch({ width: 960, height: 540 });
try {
  const { page, errors } = await openPage(
    context,
    '?capture&start=drive&traffic=60&intro=0&hour=15&q=balanced&loc=marine-drive'
  );
  await page.waitForFunction(() => window.__step, null, { timeout: 120000 });
  const result = await page.evaluate(async () => {
    const { resolveVehicles } = await import('/src/vehicles/vehicle-contact.js');
    const { traffic, car, scene } = window.__game;
    const tick = (n) => {
      for (let i = 0; i < n; i++) window.__step(1 / 60, [], i === n - 1);
    };
    const check = (ok, m) => {
      if (!ok) throw Error(m);
    };
    tick(15);
    const fleet = traffic.vehicles.filter((v) => v.active && !v.wreck && ['car', 'suv'].includes(v.type));
    fleet.sort((a, b) => Math.hypot(a.x - car.x, a.z - car.z) - Math.hypot(b.x - car.x, b.z - car.z));
    const a = fleet[0],
      b = fleet.find((v) => v !== a && v.variant === a.variant);
    check(a && b, 'matching NPC pair');
    const d = (a.dims.L + b.dims.L) / 2 - 0.15;
    Object.assign(b, { x: a.x + Math.sin(a.yaw) * d, z: a.z + Math.cos(a.yaw) * d, y: a.y, yaw: a.yaw + Math.PI });
    for (const v of [a, b]) {
      v.speed = 36;
      v.vx = 36 * Math.sin(v.yaw);
      v.vz = 36 * Math.cos(v.yaw);
      traffic.reindex(v);
    }
    check(resolveVehicles(a, b, traffic.physics), 'collision');
    for (const v of [a, b])
      check(v.condition?.health === 0 && traffic.smoking.has(v), 'ignition ' + JSON.stringify(v.condition));
    tick(45);
    const plume = scene.getObjectByName('Engine smoke and flame');
    check(plume.visible && plume.geometry.instanceCount > 0, 'NPC plume');
    check(a.hazard && b.hazard, 'hazards');
    const count = plume.geometry.instanceCount;
    traffic.hide(a);
    check(!a.condition && !traffic.smoking.has(a), 'reused slot');
    check(b.condition?.health === 0, 'second vehicle retained');
    tick(1030);
    check(!traffic.smoking.has(b) && !plume.visible, 'fire expiry');
    check(!b.active || !b.condition || b.speed === 0, 'burned car cannot drive');
    return { variant: a.variant, count };
  });
  assert.deepEqual(errors, []);
  console.log('PASS NPC collision, fire, separate ownership, burnout', result);
} finally {
  await browser.close();
}
