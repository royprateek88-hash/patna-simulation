// Project moving subjects into the real story camera at multiple presentation rates.
// No physics or render timing is inferred from this controlled motion test.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 1280, height: 720 });
try {
  const { page, errors } = await openPage(context, '?debug', {
    shellOnly: true,
    sourceRoot: process.env.PATNA_BASE,
  });
  const results = await page.evaluate(async () => {
    const { PerspectiveCamera, Group, Vector3 } = await import('three');
    const { createDirector } = await import('/src/story/cutscene.js');
    const { StoryVehicle, Actor } = await import('/src/story/actors.js');
    const results = [];
    for (const bike of [false, true])
      for (const hz of [60, 75, 120, 144]) {
        const camera = new PerspectiveCamera(55, 16 / 9, 0.1, 500);
        const director = createDirector({
          camera,
          prefetchPoints: [],
          world: { heightAt: () => 0 },
          tick: 1 / 60,
        });
        const group = new Group(),
          prev = {},
          pv = { group };
        const subject = bike
          ? Object.assign(Object.create(StoryVehicle.prototype), { pv, prev, isStoryVehicle: true })
          : { group, prev, isActor: true, height: 1.55, present: Actor.prototype.present };
        const pose = bike ? pv : subject;
        const speed = bike ? 11.5 : 1.05;
        const at = (t) => ({
          x: 3000 + speed * t * 0.6,
          y: -10,
          z: -4600 + speed * t * 0.8,
          yaw: 0.64 + t * 0.16,
        });
        Object.assign(pose, at(0));
        const offset = bike ? [3.6, 1.32, 5.4] : [-0.35, 1.56, -3.3];
        const aim = [0, bike ? 1 : 1.42, 0];
        director.shot({ follow: subject, offset, aim, duration: 6, ready: false });
        let maxPixels = 0,
          maxDrift = 0;
        for (let i = 0; i < hz * 2; i++) {
          const ticks = (i * 60) / hz,
            k = Math.floor(ticks);
          Object.assign(prev, at(k / 60));
          Object.assign(pose, at((k + 1) / 60));
          subject.present(ticks - k);
          director.present(ticks - k, 1 / hz);
          const target = group.localToWorld(new Vector3(...aim)).project(camera);
          maxPixels = Math.max(maxPixels, Math.hypot(target.x * 640, target.y * 360));
          maxDrift = Math.max(maxDrift, camera.position.distanceTo(group.localToWorld(new Vector3(...offset))));
        }
        results.push({ subject: bike ? 'vehicle' : 'walker', hz, maxPixels, maxDrift });
      }
    return results;
  });
  console.table(results);
  assert.deepEqual(errors, []);
  assert.ok(
    results.every((r) => r.maxPixels < 0.01 && r.maxDrift < 0.0001),
    'Camera and rendered subject disagree'
  );
} finally {
  await browser.close();
}
