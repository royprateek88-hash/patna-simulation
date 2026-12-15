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
    const names = [],
      motions = new Set();
    let samples = 0,
      clips = 0;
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
      for (const act of ['selfie', 'serve']) {
        actor.move(0, dt, act);
        if (!actor.heldProp?.visible) throw Error(tpl.name + ' missing ' + act);
        actor.move(0, dt, act, 'walk', 0, { flinch: 0.6 });
        if (actor.heldProp.visible) throw Error(tpl.name + ' flinch kept ' + act);
        if (tpl.clips.fall) {
          actor.move(0, dt, act);
          actor.move(0, dt, act, 'walk', 0, { down: ['fall', 0.15] });
          if (actor.heldProp.visible) throw Error(tpl.name + ' fall kept ' + act);
        }
      }
      actor.dispose();
      // Exercise each retargeted clip independently, including one-shot end keys.
      const rig = new Avatar(tpl);
      const mixer = new T.AnimationMixer(rig.root);
      const bones = Object.values(rig.bones);
      for (const [name, clip] of Object.entries(tpl.clips)) {
        if (!clip) continue;
        if (!(clip.duration > 0) || !clip.tracks.length) throw Error(tpl.name + ' empty ' + name);
        for (const track of clip.tracks) {
          const node = T.PropertyBinding.parseTrackName(track.name).nodeName;
          if (node && !T.PropertyBinding.findNode(rig.root, node)) throw Error(tpl.name + ' missing ' + track.name);
        }
        const action = mixer.clipAction(clip).setLoop(T.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.reset().play();
        const frames = Math.ceil(clip.duration * 30);
        for (let i = 0; i <= frames; i++) {
          mixer.update(i ? clip.duration / frames : 0);
          for (const bone of bones) {
            if (!Number.isFinite(bone.position.lengthSq()) || !(Math.abs(bone.quaternion.lengthSq() - 1) < 0.005))
              throw Error(tpl.name + ' ' + name + ' frame ' + i + ' invalid ' + bone.name);
          }
          samples++;
        }
        action.stop();
        motions.add(name);
        clips++;
      }
      mixer.uncacheRoot(rig.root);
      rig.dispose();
      names.push(tpl.name);
    }
    const crew = createBoatman(new T.Scene(), A.people[1]);
    const deck = new T.Matrix4().makeRotationY(0.2).setPosition(0, -NAAV_DRAFT, 0);
    const pole = crew.group.children[1];
    const { getBones } = await import('/src/people/rig.js');
    const bones = getBones(crew.group.children[0]);
    const contacts = ['Left', 'Right'].map((side) => bones[side + 'HandMiddle1']);
    const grip = [],
      tip = new T.Vector3();
    let drift = 0;
    let min = Infinity,
      max = -Infinity;
    for (let i = 0; i < 120; i++) {
      crew.pose(deck, (Math.PI * i) / 60);
      pole.localToWorld(tip.set(0, -pole.geometry.parameters.height / 2, 0));
      contacts.forEach((bone, index) => {
        const local = pole.worldToLocal(bone.getWorldPosition(new T.Vector3()));
        if (!i) grip[index] = local;
        drift = Math.max(drift, local.distanceTo(grip[index]));
      });
      min = Math.min(min, tip.y);
      max = Math.max(max, tip.y);
    }
    if (!(drift < 0.001 && grip[0].y - grip[1].y > 0.3 && grip.every((p) => Math.hypot(p.x, p.z) < 0.05)))
      throw Error('Unstable boat grip ' + drift);
    if (!(min < 0 && max > 0)) throw Error('Bamboo never crossed waterline');
    return { count: names.length, clips, samples, motions: [...motions], stroke: [min, max], drift };
  });
  console.log(report);
  assert.ok(report.count > 15);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
