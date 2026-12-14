import assert from 'node:assert/strict';
import { launch, openPage } from '../headless.mjs';

const { browser, context } = await launch({ width: 800, height: 450 });
try {
  const { page, errors } = await openPage(
    context,
    '?capture&intro=0&mode=custom&loc=marine-drive&npc=standard&q=low&traffic=8',
  );
  await page.waitForFunction(() => window.__step, null, { timeout: 150000 });
  const report = await page.evaluate(async () => {
    const { A } = await import('/src/core/assets.js');
    const { Avatar } = await import('/src/people/people.js');
    const { createBoatman } = await import('/src/realmap/boatman.js');
    const { NAAV_DRAFT } = await import('/src/world/patna-props.js');
    const T = await import('three');
    const templates = new Set([A.hero, ...A.templates]);
    const names = [];
    for (const tpl of templates) {
      const actor = new Avatar(tpl);
      const dt = 1 / 60;
      let distance = 0;
      for (let i = 0; i < 210; i++) {
        const speed = 5.15 * Math.max(0, 1 - Math.abs(i - 105) / 80);
        distance += speed * dt;
        actor.root.position.set(0, 0, distance);
        actor.root.rotation.set(0, 0, 0);
        actor.move(speed, dt, 'idle', 'walk2', 0.17 * Math.sin(i / 24), {
          standing: true,
          groundAt: () => 0,
          balance: { turn: 0.15 * Math.sin(i / 28), lean: i < 105 ? 0.04 : -0.04 },
        });
        const sum = Object.values(actor.w).reduce((a, b) => a + b, 0);
        if (!(Math.abs(sum - 1) < 0.03)) throw Error(tpl.name + ' blend weights ' + sum);
        for (const [name, bone] of Object.entries(actor.bones)) {
          if (!Number.isFinite(bone.position.lengthSq()) || !(Math.abs(bone.quaternion.lengthSq() - 1) < 0.005))
            throw Error(tpl.name + ' invalid pose ' + name + ' ' + i);
        }
      }
      if (actor.cur !== 'idle') throw Error(tpl.name + ' did not settle');
      actor.dispose();
      names.push(tpl.name);
    }
    const crew = createBoatman(new T.Scene(), A.people[1]);
    const deck = new T.Matrix4().makeRotationY(0.2).setPosition(0, -NAAV_DRAFT, 0);
    const pole = crew.group.children[1];
    const tip = new T.Vector3();
    let min = Infinity,
      max = -Infinity;
    for (let i = 0; i < 120; i++) {
      crew.pose(deck, (Math.PI * i) / 60);
      pole.localToWorld(tip.set(0, -pole.geometry.parameters.height / 2, 0));
      min = Math.min(min, tip.y);
      max = Math.max(max, tip.y);
    }
    if (!(min < 0 && max > 0)) throw Error('Bamboo never crossed waterline');
    return { count: names.length, rigs: names, stroke: [min, max] };
  });
  console.log(report);
  assert.ok(report.count > 15);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
