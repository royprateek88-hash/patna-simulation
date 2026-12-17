import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 1024, height: 600 });
try {
  for (const choice of ['Story Mode', 'Continue Story', 'Free Roam']) {
    const { page, errors, net } = await openPage(context, '?debug&live=0&q=low&loc=marine-drive');
    page.on('pageerror', console.error);
    page.setDefaultTimeout(120000);
    const story = page.locator('#playStory');
    await story.waitFor();
    assert.equal(await page.locator('#cinematic').isVisible(), false);
    assert.equal(await page.locator('#playCity').isVisible(), true);
    assert.equal(
      net.files.some(([f]) => f.endsWith('.mp4') || f.endsWith('/director.js')),
      false
    );
    if (choice === 'Free Roam') await page.keyboard.press('Enter');
    else {
      assert.equal(await story.locator('strong').textContent(), choice);
      await story.click();
    }
    await page.waitForFunction(() => window.__game && !document.getElementById('loading'));
    if (choice !== 'Free Roam') await page.waitForFunction(() => __game.story?.current?.id === 'train' && __game.story.clock > .2, null, {timeout: 30000});
    const data = await page.evaluate(() => ({
      mode: __game.mode,
      run: __game.career.state.run?.id,
      target: __game.career.target?.name,
      open: __game.career.open,
      intro: __game.career.intro,
    }));
    console.log(choice, data, errors);
    assert.equal(data.open, false);
    assert.equal(data.intro, 0);
    if (choice === 'Free Roam') {
      assert.equal(data.mode, 'foot');
      assert.equal(await page.evaluate(() => !!__game.story?.active), false);
      assert.equal(data.target, undefined);
    } else {
      assert.equal(data.mode, 'foot');
      assert.equal(data.run, 'arrival');
      assert.equal(data.target, undefined);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
