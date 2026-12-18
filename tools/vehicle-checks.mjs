// Run with node tools/vehicle-checks.mjs. Load the real meshes and motion
// clips without starting the map, weather or maintenance landing page.

import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch();
try {
  const { page, errors } = await openPage(context, '?debug', {
    shellOnly: true,
    transform: (file, code) =>
      file === 'src/core/assets.js' ? code + '\nexport {loadPeople,loadVehicles}' : code,
  });
  page.on('console', (message) => {
    if (message.type() === 'log') console.log(message.text());
  });
  await page.evaluate(async () => {
    const { A, loadPeople, loadVehicles, seatedPerson, occupants, VARIANTS, loadHi } = await import(
      '/src/core/assets.js'
    );
    const T = await import('three');
    const { Avatar } = await import('/src/people/avatar.js');
    const { PlayerVehicle, Walker } = await import('/src/gameplay/player.js');
    const { VehicleInteractions } = await import('/src/gameplay/interactions.js');
    await Promise.all([loadPeople(), loadVehicles({}, 'Fortuner')]);
    const assert = (ok, message) => {
      if (!ok) throw new Error(message);
    };
    for (const tpl of [A.hero, ...A.people]) {
      const a = new Avatar(tpl);
      let peak = 0;
      for (let i = 0; i < 360; i++) {
        a.seatedGaze(i / 60, 0);
        peak = Math.max(peak, a.gaze?.z || 0);
        for (const mesh of a.meshes) peak = Math.max(peak, mesh.morphTargetInfluences?.[0] || 0);
      }
      assert(peak > 0.94, tpl.name + ' seated blink ' + peak);
      for (let i = 0; i < 60; i++) a.move(0, 1 / 60, 'wave');
      assert(a.acting?.y > 0.75 && a.acting.z > 0.5, tpl.name + ' expression');
      a.dispose();
    }
    A.shadows = new Map();
    const scene = new T.Scene(),
      walker = new Walker(scene),
      interactions = new VehicleInteractions({ walker });
    const point = new T.Vector3(),
      near = () => [],
      traffic = { near };
    for (const detailed of [false, true])
      for (const name of Object.keys((await import('/src/vehicles/driver-fit.js')).driverFits)) {
        await loadHi(name);
        const type = Object.keys(VARIANTS).find((k) => VARIANTS[k].includes(name)) || 'suv';
        const v = new PlayerVehicle(scene, type, name, { detailed });
        if (type !== 'bike') {
          const seat = occupants(name, type, v.dims, 3)[0];
          assert(seatedPerson(seat.who, name).length > 0, name + ' traffic pose');
        }
        v.setDriven(true);
        v.driver.visible = false;
        v.groundVisuals({ driveSurfaceAt: () => 0, heightAt: () => 0 }, true);
        v.render(0, 0);
        assert((v.fit || v.bikeFit) && v.wheels.length >= 2, name + ' missing fit or wheels');
        if (name === 'Auto') {
          assert(
            !v.model.getObjectByName('rearbody') && !v.model.getObjectByName('rearcanvas'),
            'Solid auto panels survived'
          );
          assert(v.handlebar?.children.length > 0, 'Missing moving handlebar');
        }
        let lowest = Infinity,
          highest = -Infinity,
          offset = 0,
          maxGrip = 0;
        for (const grade of [0, 0.09, -0.08]) {
          const world = {
            driveSurfaceAt: (x, z) => grade * (z + x * 0.4),
            near,
            bounds: () => null,
            heightAt: (x, z) => grade * (z + x * 0.4),
          };
          v.rigid = null;
          v.vz = 13;
          v.vx = v.yaw = v.x = v.z = v.y = v.yawRate = 0;
          v.groundVisuals(world, true);
          for (let i = 0; i < 100; i++) {
            v.update(1 / 60, { up: 0, down: 1, steer: 0 }, world, traffic, [v], 0);
            offset = Math.max(offset, Math.abs(v.y - world.heightAt(v.x, v.z)));
            for (const w of v.wheels) {
              w.pivot.getWorldPosition(point);
              const gap = point.y - w.r - world.heightAt(point.x, point.z);
              lowest = Math.min(lowest, gap);
              highest = Math.max(highest, gap);
            }
            if (i % 15 === 0) {
              interactions.drivePose(v, 1 / 60);
              const hip = walker.av.bones.Hips.getWorldPosition(point);
              const error = hip.distanceTo(v.driver.getWorldPosition(new T.Vector3()));
              assert(error < 0.001, name + ' hip error ' + error);
            }
          }
        }
        if (type !== 'bike')
          for (const steer of [0, v.P.steer, -v.P.steer]) {
            v.steerAngle = steer;
            v.render(0, 0);
            const grip = walker.av.gripControl.bind(walker.av);
            walker.av.gripControl = (side, goal, dir, span, weight) => {
              grip(side, goal, dir, span, weight);
              const hand = walker.av.bones[side + 'Hand'].getWorldPosition(point);
              const mid = walker.av.bones[side + 'HandMiddle1'];
              if (mid) hand.lerp(mid.getWorldPosition(new T.Vector3()), 0.8);
              const gap = hand.distanceTo(goal);
              maxGrip = Math.max(maxGrip, gap);
            };
            interactions.drivePose(v, 1 / 60);
            delete walker.av.gripControl;
          }
        // The rigid solver compresses tyres under load. Check the raw hub
        // against the road before the tyre shader's 45 mm contact correction.
        assert(lowest > -0.035 && highest < 0.035, name + ' wheel range ' + lowest + ' to ' + highest);
        assert(offset < 0.1, name + ' suspension displacement ' + offset);
        assert(maxGrip < 0.035, name + ' grip gap ' + maxGrip);

        v.rigid = null;
        v.x = v.y = v.z = v.yaw = v.bank = v.slope = 0;
        v.pitch = 0.045;
        v.roll = 0.04;
        v.render(0, 0);
        v.model.updateWorldMatrix(true, true);
        let low = Infinity,
          part;
        v.model.traverse((m) => {
          if (!m.isMesh) return;
          const p = m.geometry.attributes.position;
          for (let i = 0; i < p.count; i++) {
            const h = point.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).y;
            if (h < low) {
              low = h;
              part = m.name;
            }
          }
        });
        assert(low > 0.035, name + ' body clearance ' + low + ' at ' + part);
        console.log('PASS ' + name + (detailed ? ' detailed' : ' base'));
        scene.remove(v.group);
      }
  });
  if (errors.length) throw new Error(errors.join('\n'));
} finally {
  await browser.close();
}
