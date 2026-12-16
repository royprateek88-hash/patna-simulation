import { driveEscort } from './fixtures/drive-escort.mjs';
// Resume at Gandhi Maidan, drive the loop and take Exhibition Road to the drop.
import { launch, openPage } from './headless.mjs';
import assert from 'node:assert/strict';
const { browser, context } = await launch({ width: 800, height: 450 });
try {
  await context.addInitScript(() =>
    localStorage.setItem(
      'patna.career.v1',
      JSON.stringify({
        cash: 15000,
        rep: 30,
        chapter: 3,
        ride: 'Motorbike_03',
        owned: ['Motorbike_03'],
        tuned: [],
        home: false,
        fuel: 100,
        health: 100,
        run: { id: 'escort', i: 0, left: 240, pose: { x: -262, y: -10, z: 166, yaw: Math.PI } },
      }),
    ),
  );
  const { page, errors } = await openPage(
    context,
    '?capture&loc=patna-junction&q=low&mode=custom&hour=15&traffic=44',
  );
  await page.waitForFunction(() => window.__game?.career, null, { timeout: 120000 });
  await page.keyboard.press('j');
  await page.locator('[data-do="join"]').click();
  const result = await driveEscort(page);
  console.log(result, errors);
  assert.ok(result.seen > 0, 'No moving traffic near escort');
  assert.equal(result.chapter, 4);
  assert.ok(result.gap > 7 && result.gap < 15);
  assert.ok(result.peak < 3);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
