// The interaction suite uses low quality, which omits the detailed street shader.
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 960, height: 540 });
try {
  const { page, errors } = await openPage(context,
    '?capture=1&loc=patna-junction&q=high&mode=custom&time=night&traffic=35');
  await page.waitForFunction(() => window.__game && window.__step, null, { timeout: 120000 });
  const count = await page.evaluate(() => {
    for (let i = 0; i < 5; i++) window.__step(1 / 30, []);
    const gl = window.__game.renderer.getContext();
    if (gl.isContextLost()) throw Error('WebGL context lost');
    const streets = window.__game.renderer.info.programs.filter(p => p.cacheKey.includes('rx-street4') &&
      !p.cacheKey.includes('rx-street4L'));
    for (const p of streets) {
      if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p.program));
    }
    return streets.length;
  });
  if (errors.length) throw Error(errors.join('\n'));
  if (!count) throw Error('Detailed street shader was never compiled');
  console.log('PASS Patna Junction night render, detailed street programs:', count);
} finally {
  await browser.close();
}
