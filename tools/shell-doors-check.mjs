// Browser regression sweep. --impacts rotates the patrol at 45° intervals
// on a fixed clear approach. --stop runs the whole handbrake-to-release
// sequence. --all-cameras isolates each exit using six initial camera modes,
// alternating the blocked side. ONLY=Swift,Erick limits a local rerun.
import { launch, openPage } from './headless.mjs';
import assert from 'node:assert/strict';
const { browser, context } = await launch({ width: 800, height: 450 });
try {
  const { page, errors } = await openPage(
    context,
    '?capture&intro=0&loc=marine-drive&q=balanced&traffic=0&car=Fortuner&hour=14',
    {
      transform: (file, src) =>
        file === 'src/main.js'
          ? src.replace(
              'if (unified) career=createCareer({',
              'if (unified) career=createCareer(window.testCareer={updateCamera,'
            )
          : src,
    }
  );
  await page.waitForFunction(() => window.__step, null, { timeout: 120000 });
  const results = await page.evaluate(async () => {
    const T = await import('three');
    const { A, loadHi } = await import('/src/core/assets.js');
    const g = __game,
      pose = { x: g.car.x, y: g.car.y, z: g.car.z, yaw: g.car.yaw };
    const { shellDoorProfile } = await import('/src/vehicles/shell-doors.js');
    const rows = [];
    for (const [i, id] of [
      'Hatchback_01',
      'Hatchback_02',
      'EV_01',
      'EV_02',
      'SUV_04',
      'Luxury_01',
      'Luxury_02',
      'Bus',
      'Truck',
      'Bus',
      'Truck',
    ].entries()) {
      if (i >= 9) await loadHi(id);
      const car = testCareer.replace(id, pose);
      const row = { id, hi: car.detailed, doors: car.doors.size, cycles: 0, hidden: 0 };
      rows.push(row);
      if (i < 7) {
        const asset = A.veh[id];
        if (
          !asset.clearCabin ||
          asset.exteriorOnly ||
          !car.interior?.eye ||
          !car.steerWheel ||
          !car.model.getObjectByName('int_screen') ||
          !car.model.getObjectByName('int_cluster')
        )
          throw Error(id + ' missing dashboard, wheel or cockpit');
        if (
          !asset.parts.some((part) => part.mat.transparent && part.mat.alphaMap) ||
          !asset.parts.some((part) => part.mat.alphaMap && !part.mat.transparent && part.mat.alphaTest)
        )
          throw Error(id + ' traffic missing glazing or opaque shell mask');
        // Sample the actual UV at eye height on all four faces. A moving
        // transparent layer over an opaque window must fail this test.
        const shell = asset.node.clone();
        shell.position.set(0, 0, 0);
        shell.rotation.set(0, 0, 0);
        shell.scale.setScalar(1);
        shell.updateMatrixWorld(true);
        const { belt, roof } = shellDoorProfile(id);
        for (const [x, z] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const ray = new T.Raycaster(
            new T.Vector3(x * 4, (belt + roof) * 0.5, x ? 0.18 : z * 4),
            new T.Vector3(-x, 0, -z)
          );
          const hits = ray
            .intersectObject(shell, true)
            .filter((hit) => hit.distance < 4 && hit.object.material.alphaMap);
          const samples = hits.map((hit) => {
            const mask = hit.object.material.alphaMap;
            const uv = mask.transformUv(hit.uv.clone());
            const { width, height } = mask.image;
            return [
              hit.object.material.transparent,
              mask.image.getContext('2d').getImageData(Math.floor(uv.x * width), Math.floor(uv.y * height), 1, 1)
                .data[1],
            ];
          });
          if (
            !samples.some(([transparent, value]) => transparent && value > 128) ||
            !samples.some(([transparent, value]) => !transparent && value < 128)
          )
            throw Error(id + ' opaque window ' + [x, z] + ' ' + JSON.stringify(samples));
        }
        const controls = car.steerWheel.getObjectByName('int_wheel_switches');
        if (!controls) throw Error(id + ' switches do not follow the rim');
        if (id.startsWith('EV_')) {
          const digits = car.model.getObjectByName('int_speed').geometry.attributes.uv;
          car.interior.update(20, 1);
          const value = [0, 4, 8].map((index) => Math.floor(11 * digits.getX(index)));
          if (value.join(',') !== '10,7,2') throw Error(id + ' wrong digital speed at 20 m/s');
          const version = digits.version;
          car.interior.update(20, 0);
          if (version !== digits.version) throw Error(id + ' uploaded unchanged digits');
          car.interior.update(0, 0);
        }
        g.camS.mode = 5;
        testCareer.updateCamera(1 / 60);
        window.__step(1 / 60, [], true);
        if (g.camS.mode !== 5) throw Error(id + ' first person camera blocked');
        g.camS.mode = 0;
        testCareer.updateCamera(1 / 60);
      }
      const access = g.interactions.access;
      for (const side of [-1, 1]) {
        g.interactions.access = function (v, s, ...args) {
          return side === s ? access.call(this, v, s, ...args) : null;
        };
        const door = car.getDoor(side);
        if (!door) break;
        // Pick a real upper panel vertex near the latch, in hinge coordinates.
        const { belt, front, rear } = shellDoorProfile(id);
        let vertex;
        const pivot = door.pivot;
        pivot.updateMatrixWorld(true);
        pivot.traverse((m) => {
          if (!m.isMesh || !m.name.startsWith('door_')) return;
          if (i < 7 && !(m.material.transparent && m.material.alphaMap && !m.material.depthWrite)) return;
          const point = pivot.position.clone(),
            pos = m.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            point.fromBufferAttribute(pos, i).applyMatrix4(m.matrix);
            if (point.y > belt + 0.08 && point.z < -(front - rear) * 0.55) {
              vertex = point.clone();
              break;
            }
          }
        });
        if (!vertex) throw Error(id + ' missing upper panel on side ' + side);
        const closed = vertex.clone().applyMatrix4(pivot.matrix);
        for (const mode of ['foot', 'car']) {
          let peak = 0,
            travel = 0;
          const phases = new Set();
          let err;
          window.__press('KeyF');
          for (let n = 0; n < 470; n++) {
            window.__step(1 / 60, [], false);
            phases.add(g.jack?.phase);
            if (g.walker.av.doorContact?.weight > 0.97) err = g.walker.av.doorContact.error;
            if (!g.walker.group.visible) row.hidden++;
            peak = Math.max(peak, door.angle);
            pivot.updateMatrix();
            travel = Math.max(travel, vertex.clone().applyMatrix4(pivot.matrix).distanceTo(closed));
            if (!g.jack) break;
          }
          if (travel < 0.3 || vertex.clone().applyMatrix4(pivot.matrix).distanceTo(closed) > 0.001)
            throw Error(id + ' upper panel travel or closure ' + travel);
          if (g.mode !== mode || g.jack || door.angle || door.owner || peak < 0.95) {
            row.error = [side, mode, g.mode, g.jack?.phase, door.state, peak, err, ...phases];
            break;
          }
          row.cycles++;
        }
        if (row.error) break;
      }
      g.interactions.access = access;
    }
    return rows;
  });
  console.log(results);
  assert.deepEqual(errors, []);
  for (const row of results) {
    assert.equal(row.doors, 2);
    assert.equal(row.hidden, 0);
    assert.equal(row.cycles, 4, JSON.stringify(row));
  }
} finally {
  await browser.close();
}
