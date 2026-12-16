// Exercise the real pause menu and persistence without depending on host hints.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const {browser,context} = await launch({width:1366,height:768});
try {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', {value:8});
    Object.defineProperty(navigator, 'hardwareConcurrency', {value:8});
  });
  const {page,errors} = await openPage(context,'?autostart&intro=0&debug&q=balanced&mode=custom&hour=15&weather=clear');
  const ready = () => page.waitForFunction(
    () => window.__game && !document.getElementById('loading'), null, {timeout:120000});
  await ready();
  const laptop = page.locator('#pause input[data-key="laptop"]');
  await page.keyboard.press('Escape');
  await laptop.waitFor({state:'visible'});
  assert.ok(!await laptop.isChecked());
  await page.locator('#pause [data-value="high"]').click();
  assert.ok(await laptop.isDisabled());
  await page.locator('#pause [data-value="balanced"]').click();
  await laptop.check();
  const reload = page.locator('#pause button[data-act="reload"]');
  await Promise.all([page.waitForEvent('framenavigated'), reload.click()]);
  await ready();
  const state = await page.evaluate(() => ({
    laptop:__game.pacing.limited, shadows:__game.sun.shadow.mapSize.x, post:!!__game.post,
    preset:JSON.parse(localStorage.getItem('gangapath.settings.v1')).quality,
  }));
  assert.deepEqual(state,{laptop:true,shadows:1024,post:true,preset:'balanced'});
  if (process.env.LAPTOP_SCREEN) await page.screenshot({path:process.env.LAPTOP_SCREEN});
  await page.keyboard.press('Escape');
  assert.ok(await laptop.isChecked());
  await laptop.uncheck();
  assert.ok(await reload.isVisible());
  await laptop.check();
  assert.equal(await reload.count(),0);
  // Going back to Auto on this simulated desktop selects High.
  await page.locator('#pause [data-value="auto"]').click();
  assert.ok(await laptop.isDisabled());
  assert.ok(await reload.isVisible());
  await page.locator('#pause [data-value="balanced"]').click();
  assert.ok(await laptop.isEnabled());
  assert.equal(await reload.count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS laptop mode settings, reload and Balanced renderer',state);
} finally {
  await browser.close();
}
