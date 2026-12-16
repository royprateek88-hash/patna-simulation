// Run all scenarios, or select a subset with node tools/checks.mjs door takeover.
import { launch, openPage } from './headless.mjs';

async function runScenario(page, name) {
  await page.selectOption('#scenario', name);
  await page.click('#run');
  // Pass options after the page argument. Let the fixture report its own
  // load failure before the outer deadline for long interaction sequences.
  await page.waitForFunction(
    () =>
      !document.querySelector('#run').disabled &&
      /^(Passed|Failed)/.test(document.querySelector('#result').textContent),
    null,
    { timeout: 240000 }
  );
  const result = (await page.textContent('#result')).trim();
  if (result.split(/\s+/)[1] !== name || !result.startsWith('Passed ')) throw Error(result);
}

const { browser, context } = await launch({ width: 1100, height: 900 });
try {
  const fixture = 'tools/interaction-test.html';
  const { page } = await openPage(context, fixture);
  const all = await page
    .locator('#scenario option')
    .evaluateAll((options) => options.map((option) => option.value));
  const wanted = process.argv.length > 2 ? process.argv.slice(2) : all;
  if (!wanted.length) throw Error('No interaction scenarios found');
  let failed = 0;
  for (const name of wanted) {
    if (!all.includes(name)) throw Error('Unknown interaction scenario ' + name);
    try {
      await runScenario(page, name);
      console.log('PASS ', name);
    } catch (error) {
      failed++;
      console.error('FAIL ', name, '\n', error.message);
      // Never let unfinished work from a failed scenario report for the next one.
      await page.reload();
    }
  }
  console.log(failed ? `${failed} of ${wanted.length} failed` : `all ${wanted.length} passed`);
  if (failed) process.exitCode = 1;
} finally {
  await browser.close();
}
