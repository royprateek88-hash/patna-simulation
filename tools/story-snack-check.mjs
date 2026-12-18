import { launch, openPage } from './headless.mjs';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const out = process.argv[2] || '/tmp/snack';
mkdirSync(out, { recursive: true });
const { browser, context } = await launch({ width: 1280, height: 720 });
try {
  const { page, errors } = await openPage(
    context,
    '?capture&debug&live=0&mode=custom&q=balanced&loc=marine-drive&hour=14'
  );
  page.on('console', (m) => {
    if (m.text().includes('[story')) console.log(m.text());
  });
  await page.waitForFunction(() => window.__game?.career && !document.querySelector('#loading'), null, {
    timeout: 120000,
  });
  await page.evaluate(() => {
    __game.playStory('arrival', { resume: 'flashback' });
  });
  await page.waitForFunction(
    () => __game.story?.set?.anchors?.camThela && __game.story.actors.get('raghu')?.props.has('paanipuriPlate'),
    null,
    { timeout: 60000 }
  );
  await page.waitForTimeout(1050);
  for (const t of [0, 0.6, 1.2, 1.65, 2, 2.3, 2.48, 2.65, 3.2, 4.5]) {
    const values = await page.evaluate(async (t) => {
      const g = __game,
        s = g.story,
        a = s.actors.get('raghu');
      for (let i = 0; i < 600 && s.clock < t; i++) {
        g.frame(1 / 60);
        if (i % 15 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      g.frame(1 / 60);
      const plate = a.props.get('paanipuriPlate'),
        bite = plate.getObjectByName('filled puri');
      const girl = s.actors.get('girl').body;
      const pos = (b) => b.getWorldPosition(a.group.position.clone());
      return {
        visible: bite.visible,
        level: plate.quaternion.angleTo(plate.quaternion.clone().identity()),
        finger: pos(bite).distanceTo(pos(a.body.bone('RightHandIndex3'))),
        head: pos(bite).distanceTo(pos(girl.bone('Head'))),
        own: pos(bite).distanceTo(pos(a.body.bone('Head'))),
        mouth: girl.avatar.acting.x,
      };
    }, t);
    console.log(t, values);
    await page.screenshot({ path: out + '/' + t + '.jpg' });
    assert.ok(values.level < 0.001, 'Dona must stay level');
    assert.equal(values.visible, t < 2.55);
    if (t === 2) assert.ok(values.finger < 0.085, 'Bite must travel with the fingers');
    if (t === 2.48) {
      assert.ok(values.own > 0.4);
      assert.ok(values.head < 0.17 && values.head > 0.08, 'Bite must reach the face');
      assert.ok(values.mouth > 0.5, 'Mouth must open at contact');
    }
  }
  await page.evaluate(() => __game.story.skipScene());
  await page.waitForFunction(() => !__game.story.actors.get('raghu')?.props.has('paanipuriPlate'));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
