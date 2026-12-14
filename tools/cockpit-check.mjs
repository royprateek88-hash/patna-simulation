import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
const { browser, context } = await launch({width: 920, height: 500});
try {
  const { page, errors } = await openPage(context, '?capture&loc=marine-drive&car=Fortuner&time=day&q=high&traffic=0');
  await page.waitForFunction(() => window.__game, null, {timeout: 120000});
  const view = mode => page.evaluate(mode => {
    const g = window.__game;
    g.camS.mode = mode;
    for (let i=0;i<10;i++) window.__step(1/60, [], i===9);
    const arms = g.scene.getObjectsByProperty('name', 'Cockpit driver arms');
    return { count:arms.length, parts:arms[0]?.children.length, shown:arms[0]?.visible, body:g.walker.group.visible, mode:g.camS.mode, cabin:!!g.car.interior };
  },mode);
  const first = await view(5);
  console.log(first);
  if (process.env.OUT) await page.screenshot({path:process.env.OUT+'/cockpit.jpg'});
  assert(first.shown && first.parts && !first.body);
  const chase = await view(0);
  assert(!chase.shown && chase.body);
  assert.deepEqual(await view(5),first);
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
