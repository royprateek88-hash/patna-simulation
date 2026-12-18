// Check deformed vertices, not just joint centres, against the story props.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
const { browser, context } = await launch();
try {
  const { page, errors } = await openPage(context, '?debug', { shellOnly: true });
  const metrics = await page.evaluate(async () => {
    const { loadCast, spawnBody } = await import('/src/story/cast.js');
    const { Actor } = await import('/src/story/actors.js');
    const { makeProp } = await import('/src/story/props.js');
    const { Vector3, Scene } = await import('three');
    await loadCast(['raghu', 'girl', 'mamaji']);
    const out = { phone: 0, paanipuriPlate: 0, wheel: 0, grip: 0, duffel: 0, minFace: Infinity };
    const v = new Vector3();
    function probe(body, prop, inside) {
      let count = 0;
      body.group.updateMatrixWorld(true);
      for (const m of body.avatar.meshes) {
        if (!m.isSkinnedMesh) continue;
        for (let j = 0; j < m.geometry.attributes.position.count; j++) {
          prop.worldToLocal(m.localToWorld(m.getVertexPosition(j, v)));
          if (inside(v)) count++;
        }
      }
      return count;
    }
    for (const name of ['phone', 'paanipuriPlate']) {
      const a = spawnBody('raghu'),
        girl = spawnBody('girl');
      girl.group.position.set(-0.16, 0, 0.7);
      girl.group.rotation.y = Math.PI;
      a.play(name === 'phone' ? 'sitIdle' : 'idle', { fade: 0 });
      const p = makeProp(name);
      a.attach(p);
      a.recipient = girl;
      for (let i = 1; i <= 195; i++) {
        if (i === 140 && name === 'phone') a.pose('lowerPhone', 1);
        a.update(1 / 60);
        girl.update(1 / 60);
        if (i % 3) continue;
        out[name] += probe(a, p, ({ x, y, z }) => {
          if (name === 'phone') return Math.abs(x) < 0.036 && Math.abs(y) < 0.0775 && Math.abs(z) < 0.00425;
          const r = Math.hypot(x, z);
          return r < 0.078 && Math.abs(y + 0.012 - 0.03 * ((r - 0.008) / 0.07) ** 2) < 0.003;
        });
      }
    }
    const scene = new Scene();
    const story = { scene, groundAt: (x, z) => 0.04 * z, task: (fn) => new Promise(fn), makeProp };
    const a = new Actor(story, 'raghu', spawnBody('raghu', scene));
    a.place([0, 0, 0]);
    const bag = a.attach('suitcase', 'RightHand', { mount: 'roll' });
    const duffel = a.attach('duffel', 'Spine2', { mount: 'shoulder' });
    a.moveTo(
      [
        [0, 3],
        [2, 3],
        [2, 6],
      ],
      { speed: 1.4 }
    );
    for (let i = 0; i < 420; i++) {
      a.update(1 / 60);
      const axle = bag.localToWorld(v.set(0, -1.075, -0.09));
      out.wheel = Math.max(out.wheel, Math.abs(axle.y - 0.025 - story.groundAt(axle.x, axle.z)));
      const grip = bag.localToWorld(v.set(0, 0, -0.105));
      out.grip = Math.max(
        out.grip,
        grip.distanceTo(a.body.bone('RightHandMiddle1').getWorldPosition(new Vector3()))
      );
      if (i % 6 === 0)
        out.duffel += probe(
          a.body,
          duffel,
          ({ x, y, z }) => Math.hypot(Math.max(0, Math.abs(x) - 0.13), y + 0.22, z / 0.85) < 0.143 && y > -0.31
        );
    }
    a.detach('suitcase');
    a.detach('duffel');
    const m = new Actor(story, 'mamaji', spawnBody('mamaji', scene));
    m.place([0, 0, 0]);
    a.place([0.17, 0, 0.33], { yaw: Math.PI });
    for (const actor of [a, m]) actor.pose('hug', 1);
    for (let i = 0; i < 150; i++) {
      a.update(1 / 60);
      m.update(1 / 60);
      const head = (actor) => actor.body.bone('Head').getWorldPosition(new Vector3());
      out.minFace = Math.min(out.minFace, head(a).distanceTo(head(m)));
    }
    return out;
  });
  console.log(metrics);
  assert.equal(metrics.phone, 0);
  assert.equal(metrics.paanipuriPlate, 0);
  assert.ok(metrics.wheel < 0.001);
  assert.ok(metrics.grip < 0.055);
  assert.equal(metrics.duffel, 0);
  assert.ok(metrics.minFace > 0.24);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
