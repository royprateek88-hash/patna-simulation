// Sample the actual story skeletons without loading the city or advancing the chapter.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
const { browser, context } = await launch();
try {
  const { page, errors } = await openPage(context, '?debug', { shellOnly: true });
  const samples = await page.evaluate(async () => {
    const { loadCast, spawnBody, unloadCast } = await import('/src/story/cast.js');
    const { makeProp } = await import('/src/story/props.js');
    const { Vector3 } = await import('three');
    const ids = ['raghu', 'mamaji', 'girl', 'autoDriver'];
    await loadCast(ids);
    const results = [];
    for (const id of ids) {
      const actor = spawnBody(id);
      const at = (obj) => obj.getWorldPosition(new Vector3());
      const tick = (n) => {
        for (let i = 0; i < n; i++) actor.update(1 / 60);
        actor.group.updateMatrixWorld(true);
      };
      const first = actor.speak('mmm', 1);
      const second = actor.speak('aa...mmm', 1);
      first();
      tick(9);
      const open = actor.avatar.acting.x;
      tick(38);
      const closed = actor.avatar.acting.x;
      second();
      actor.pose('shock', 1);
      tick(25);
      const brow = actor.avatar.acting.z;
      actor.pose('shock', 0);
      const result = { id, open, closed, brow, material: actor.avatar.eyeMaterial.name };
      if (id === 'raghu' || id === 'mamaji') {
        const cup = makeProp('chaiCup');
        actor.attach(cup);
        actor.sip(0.25);
        tick(107);
        result.sip = at(cup).distanceTo(at(actor.bone('Head')));
        result.grip = at(cup).distanceTo(at(actor.bone('RightHandIndex3')));
        tick(100);
        result.rest = at(cup).distanceTo(at(actor.bone('Head')));
        actor.detach(cup);
        cup.userData.dispose();
        if (actor.handPose || cup.parent) throw Error('Stale cup pose');
      }
      if (id === 'raghu') {
        actor.play('sitIdle', { fade: 0 });
        const phone = makeProp('phone');
        actor.attach(phone);
        tick(80);
        const eye = at(actor.bone('Head'));
        result.screen = phone.getWorldDirection(new Vector3()).dot(eye.sub(at(phone)).normalize());
        result.phoneGrip = at(phone).distanceTo(at(actor.bone('RightHandIndex3')));
        actor.detach(phone);
        phone.userData.dispose();
        actor.play('crouch', { fade: 0 });
        actor.pose('pranam', 1);
        tick(70);
        // Mamaji faces Raghu 65 cm ahead. Check both sides of the stance.
        result.bow = Math.max(
          ...['Left', 'Right'].map((side, i) =>
            at(actor.bone(side + 'HandIndex3')).distanceTo(new Vector3(i ? -0.19 : 0.19, 0.06, 0.57))
          )
        );
        actor.pose('pranam', 0);
        actor.play('idle', { fade: 0 });
        actor.pose('hug', 1);
        tick(70);
        result.hug = at(actor.bone('Head')).x;
        result.wrap = Math.min(...['Left', 'Right'].map((side) => at(actor.bone(side + 'Hand')).z));
      }
      results.push(result);
      actor.dispose();
    }
    await unloadCast();
    return results;
  });
  console.table(samples);
  for (const s of samples) {
    assert.ok(s.open > 0.55 && s.closed < 0.05 && s.brow > 0.8, s.id);
    if (s.sip !== undefined) assert.ok(s.sip < 0.23 && s.sip > 0.11 && s.grip < 0.09 && s.rest > 0.35, s.id);
    if (s.screen !== undefined) {
      assert.ok(s.screen > 0.87 && s.phoneGrip < 0.08);
      assert.ok(s.bow < 0.075, 'Both fingertips should reach the shoes');
      assert.ok(s.hug < -0.055 && s.wrap > 0.34, 'Head must lean aside as arms wrap behind partner');
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
