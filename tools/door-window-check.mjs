import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 640, height: 360 });
try {
  const { page, errors } = await openPage(context, '?capture&map=compact&q=low&traffic=0');
  await page.waitForFunction(() => window.__game, null, {timeout:90000});
  const result = await page.evaluate(async () => {
    const { A, loadHi, hasHighModel } = await import('/src/core/assets.js');
    const { VehicleDoor } = await import('/src/vehicles/door.js');
    const THREE = await import('three');
    const failures = [];
    let checked = 0;
    for (const [name, car] of Object.entries(A.veh)) {
      const prefix = name === 'ScorpioS11' ? 's11_' : 'front_';
      if (!car.node.getObjectByName(prefix + 'door_driver')) continue;
      if (hasHighModel(name)) {
        await loadHi(name);
        if (!car.hi) failures.push(name + ' missing high model');
      }
      for (const obj of [car.node, car.hi].filter(Boolean)) {
        const src = obj.clone(true);
        src.position.set(0,0,0);
        src.rotation.set(0,0,0);
        src.scale.setScalar(1);
        for (const side of [-1,1]) {
          const role = side < 0 ? 'driver' : 'passenger';
          const get = part => src.getObjectByName(prefix + part + '_' + role);
          const pivot = get('door');
          const door = new VehicleDoor(pivot, get('grip_outer'), get('grip_inner'), get('door_back'), side);
          const label = [name, obj === car.hi ? 'high' : 'low', role].join(' ');
          const ray = new THREE.Raycaster();
          src.updateMatrixWorld(true);
          const probes = [];
          // Query surfaces through the middle of the side window. Bolero
          // shares its body material with the window, so names alone miss it.
          for (const fraction of [.48,.60,.72]) for (const height of [.74,.78,.82]) {
            const y = name === 'Bolero' ? height * 1.72 : height * car.H;
            const z = pivot.position.z - door.length * fraction;
            ray.set(new THREE.Vector3(side * 1.3,y,z), new THREE.Vector3(-side,0,0));
            ray.far = .78;
            const hits = ray.intersectObject(src,true);
            const pane = hits.find(h => pivot.getObjectById(h.object.id));
            if (pane) probes.push({ mesh:pane.object, local:pane.object.worldToLocal(pane.point.clone()), closed:pane.point });
            if (hits.some(h => !pivot.getObjectById(h.object.id) && (h.object.material.transparent || name === 'Bolero' && h.object.name === 'body_Bolero'))) {
              failures.push(label + ' fixed window at ' + fraction + '/' + height);
            }
          }
          door.request(door,true);
          for (let i=0;i<90;i++) door.step(1/60);
          src.updateMatrixWorld(true);
          if (probes.length < 4 || probes.some(p => p.mesh.localToWorld(p.local.clone()).distanceTo(p.closed) < .20))
            failures.push(label + ' insufficient travel (' + probes.length + ' hits)');
          door.request(door,false);
          for (let i=0;i<90;i++) door.step(1/60);
          src.updateMatrixWorld(true);
          if (probes.some(p => p.mesh.localToWorld(p.local).distanceTo(p.closed) > .001)) failures.push(label + ' closing gap');
          checked++;
        }
      }
    }
    return { checked, failures };
  });
  console.log(result);
  assert(result.checked >= 50);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
