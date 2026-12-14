import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser } = await launch();
const screen = { width: 844, height: 390 };
const context = await browser.newContext({ viewport: screen, screen, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const { page, errors } = await openPage(context, '?capture&autostart&mode=custom&time=day&loc=marine-drive&at=rajpath-upper');
try {
  await page.waitForFunction(() => window.__game && document.querySelector('#touch .wheel'), null, { timeout: 120000 });
  const session = await context.newCDPSession(page);
  const touch = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
  async function center(selector, id) {
    const { x, y, width, height } = await page.locator('#touch ' + selector).boundingBox();
    return { x: x + width / 2, y: y + height / 2, id };
  }
  const tick = n => page.evaluate(n => {
    for (let i = 0; i < n; ++i) window.__step(1/60, [], i === n-1);
    const { steer, pedal, speed } = window.__game.car;
    return { steer, pedal, speed };
  }, n);
  await tick(5);
  assert.equal(await page.locator('#touch [data-hold="gas"]').count(), 0);
  assert.equal(await page.locator('#touch .zone').isVisible(), false);
  for (const portrait of [false, true]) {
    if (portrait) await page.setViewportSize({ width: 390, height: 844 });
    await tick(3);
    const wheel = await center('.wheel', 1), brake = await center('.mid', 2);
    const turn = { ...wheel };
    if (portrait) turn.y -= 45;
    else turn.x += 45;
    await touch('touchStart', wheel);
    const drive = await tick(25);
    await touch('touchMove', turn);
    const turning = await tick(14);
    await touch('touchStart', turn, brake);
    const braking = await tick(14);
    await touch(portrait ? 'touchCancel' : 'touchEnd');
    const coast = await tick(25);
    console.log({ portrait, drive, turning, braking, coast });
    await page.locator('#touch .wheel svg').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    if (process.env.OUT) await page.screenshot({ path: process.env.OUT + (portrait ? '/portrait.jpg' : '/mobile.jpg'), quality: 92 });
    assert(drive.pedal > .7 && drive.speed > 0);
    assert(turning.steer * (portrait ? 1 : -1) > .35);
    assert(braking.pedal < .1 && Math.abs(braking.steer) > .35);
    assert(coast.pedal < .01 && Math.abs(coast.steer) < .05);
  }
  // In the rotated portrait viewport, physical right is the top of the rim.
  const rim = await center('.wheel', 1);
  await touch('touchStart', { ...rim, x: rim.x + 60 });
  await touch('touchMove', { ...rim, y: rim.y + 60 });
  assert((await tick(10)).steer < -.4);
  await touch('touchEnd');
  await touch('touchStart', await center('.mid', 1));
  await tick(10);
  await touch('touchEnd');
  await touch('touchStart', await center('[data-tap="KeyF"]', 1));
  await touch('touchEnd');
  await tick(180);
  assert.equal(await page.locator('#touch .wheel').isVisible(), false);
  assert(await page.locator('#touch .zone').isVisible());
  assert(await page.locator('#touch [data-hold="jump"]').isVisible());
  assert.deepEqual(errors, []);
} finally {
  if (errors.length) console.error(errors.slice(0, 3));
  await browser.close();
}
