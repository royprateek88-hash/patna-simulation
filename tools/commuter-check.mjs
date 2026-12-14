import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
import { roundRampBends } from '../src/realmap/ramp-curves.js';

const p = [
  [0, 0],
  [0, 13],
  [5, 26],
  [12, 35],
  [22, 42],
];
const link = {
  p,
  nodeIds: [1, 2, 3, 4, 5],
  s: [0, 13, 27, 38.4, 50.61],
  hw: 3.5,
  joins: [[3, 'bridge']],
  y: [1, 2, 3, 4, 5],
};
roundRampBends([link]);
assert.ok(link.p.length > p.length);
assert.deepEqual(link.p[link.joins[0][0]], p[3]);
assert.equal(link.y[link.joins[0][0]], 4);
assert.ok(link.s.every((s, i) => i === 0 || s > link.s[i - 1]));
const { browser, context } = await launch({ width: 800, height: 450 });
try {
  const { page, errors } = await openPage(
    context,
    '?capture&intro=0&q=low&car=SplendorPlus&loc=marine-drive&mode=custom&weather=clear&hour=14&s=3000&traffic=8',
  );
  await page.waitForFunction(() => window.__step, null, { timeout: 150000 });
  const result = await page.evaluate(async () => {
    const T = await import('three');
    const { PlayerVehicle } = await import('/src/gameplay/player.js');
    const { A, VARIANTS } = await import('/src/core/assets.js');
    const { scene, walker, car, interactions } = __game;
    for (let i = 0; i < 20; i++) __step(1 / 60, [], true);
    if (car.variant !== 'SplendorPlus' || !car.bars || !walker.helmet?.visible) throw Error('Commuter not ready');
    const checks = [];
    for (const name of VARIANTS.bike) {
      const v = name === car.variant ? car : new PlayerVehicle(scene, 'bike', name);
      if (v.wheels.length !== 2) throw Error('Wrong axle count ' + name);
      let max = 0;
      for (const turn of [0, 0.25, -0.25, 0.45, -0.45, 0.6, -0.6, 0.75, -0.75, 0]) {
        v.steerAngle = turn;
        v.lean = turn * 0.6;
        v.render(1 / 60, 0);
        if (v.bars) {
          const front = v.wheels.find((w) => w.front);
          const expected = front.base.clone().sub(v.bars.position);
          if (
            front.pivot.parent !== v.bars ||
            front.pivot.position.distanceTo(expected) > 0.001 ||
            Math.abs(v.bars.rotation.y - turn) > 0.001 ||
            front.pivot.rotation.y !== 0
          )
            throw Error('Front wheel separated from fork');
        }
        v.group.updateMatrixWorld(true);
        interactions.drivePose(v, 1 / 60);
        for (const [side, sign] of [
          ['Left', 1],
          ['Right', -1],
        ]) {
          const grip = new T.Vector3(...v.bikeFit.bar);
          grip.x *= sign;
          if (v.bars) grip.sub(v.bars.position);
          const frame = v.bars || v.body;
          const knuckle = frame.worldToLocal(
            walker.av.bones[side + 'HandMiddle1'].getWorldPosition(new T.Vector3()),
          );
          max = Math.max(max, knuckle.distanceTo(grip));
        }
      }
      let npcMax = 0;
      if (v.bars) {
        const npc = new PlayerVehicle(scene, 'bike', name, { traffic: true });
        for (const steer of [0, 0.28, -0.28, 0.68, -0.68]) {
          npc.showTraffic({ x: 100, y: 1, z: 204, yaw: 1.94, steer, roll: 0.15, speed: 5, accel: 1 }, 0, 4);
          for (const [side, sign] of [
            ['Left', 1],
            ['Right', -1],
          ]) {
            const bar = new T.Vector3(...npc.bikeFit.bar);
            bar.x *= sign;
            const grip = npc.bars.localToWorld(bar.sub(npc.bars.position));
            const knuckle = npc.trafficRider.bones[side + 'HandMiddle1'].getWorldPosition(new T.Vector3());
            npcMax = Math.max(npcMax, grip.distanceTo(knuckle));
          }
        }
        npc.showTraffic({ x: 0, y: 0, z: 0, yaw: 0, parked: true }, 0);
        if (npc.trafficRider.root.visible) throw Error('Parked bike has rider');
        npc.dispose();
        const boot = () => v.body.worldToLocal(walker.av.bones.LeftFoot.getWorldPosition(new T.Vector3())).y;
        const low = boot();
        v.speed = 9;
        for (let i = 0; i < 35; i++) interactions.drivePose(v, 1 / 60);
        if (!(low < 0.17 && boot() > 0.32))
          throw Error('Left boot failed to lift: ' + name + ' ' + low + ' ' + boot());
      }
      const triangles = A.veh[name].parts.reduce(
        (n, p) => n + (p.geo.index?.count ?? p.geo.attributes.position.count) / 3,
        0,
      );
      if (
        ['SplendorPlus', 'Pulsar150', 'YBR125'].includes(name) &&
        (!v.model.userData.bikeAsset || triangles > 30000)
      )
        throw Error(name + ' asset missing or over budget ' + triangles);
      checks.push({ name, max, npcMax, triangles, base: v.wheelbase });
      if (v !== car) v.dispose();
    }
    return checks;
  });
  console.log(result);
  for (const row of result) assert.ok(row.max < 0.055, row.name + ' missed grip');
  for (const [id, base] of Object.entries({
    SplendorPlus: 1.236,
    Pulsar150: 1.325,
    YBR125: 1.29,
    Classic350: 1.39,
  })) {
    const row = result.find((v) => v.name === id);
    assert.ok(Math.abs(row.base - base) < 0.002);
    assert.ok(row.npcMax < 0.055, id + ' traffic grip');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
