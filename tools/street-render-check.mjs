// The interaction suite uses low quality, which omits the detailed street shader.
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 960, height: 540 });
try {
  const { page, errors } = await openPage(context,
    '?capture=1&loc=patna-junction&q=high&mode=custom&time=night&traffic=35');
  await page.waitForFunction(() => window.__game && window.__step, null, { timeout: 120000 });
  const count = await page.evaluate(async () => {
    const {insetRing}=await import('/src/realmap/building-surface.js');
    const outline=[[0,0],[12,0],[12,9],[0,9]];
    for (const ring of [outline,outline.slice().reverse()]) {
      const result=insetRing(ring,.22);
      if(result.some(([x,z])=>x<.21 || x>11.79 || z<.21 || z>8.79))
        throw Error('Far walls cover detailed facade');
    }
    for (let i = 0; i < 5; i++) window.__step(1 / 30, []);
    const game=window.__game;
    game.world.houses.update(game.camera.position,true);
    let wireVertices=0;
    for(const tile of game.world.houses.tiles) for(const m of tile.meshes || []) {
      if (!m.material.onBeforeCompile.toString().includes('vWireAcross')) continue;
      const {position,uv}=m.geometry.attributes;
      if(uv.count!==position.count || !uv.array.every(Number.isFinite))
        throw Error('Malformed overhead wire UVs in '+m.name);
      wireVertices+=uv.count;
    }
    if(!wireVertices) throw Error('No overhead wires in the loaded district');
    game.draw();
    const gl = window.__game.renderer.getContext();
    if (gl.isContextLost()) throw Error('WebGL context lost');
    const streets = window.__game.renderer.info.programs.filter(p => p.cacheKey.includes('rx-street5') &&
      !p.cacheKey.includes('rx-street5L'));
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
