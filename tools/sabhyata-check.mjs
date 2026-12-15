// Walk each opening in gate coordinates, including both stair flights.
import { launch, openPage } from './headless.mjs';

const {browser, context} = await launch({width: 800, height: 450});
try {
  const {page, errors} = await openPage(context, '?capture&intro=0&loc=patna-junction&q=low&hour=10&traffic=8');
  await page.waitForFunction(() => window.__step, null, {timeout: 120000});
  const result = await page.evaluate(async () => {
    const {circleOBB} = await import('/src/core/collision.js');
    const g = window.__game, w = g.world;
    const center = w.landmarkAt(214.3,389.1);
    if (center?.id !== 'sabhyata') throw Error('Sabhyata Dwar missing');
    const base = w.terrainAt(center.x, center.z);
    const point = (a,c) => {
      const x = center.x + .2645*a + .9644*c, z = center.z - .9644*a + .2645*c;
      const y = w.walkAt(x,z,base+1);
      const solid = w.near(z).some(o => circleOBB(x,z,.35,o,undefined,y)) || !!w.bounds(x,z,.35,true,x,y);
      return {x,y,z,solid};
    };
    g.setSceneryFocus(point(0,0));
    for (let i=0; i<45; i++) window.__step(1/60,[],i%9===0);
    for (const a of [-9.9,0,9.9]) {
      let previous = base;
      for (let i=-120; i<=120; i++) {
        const {y,solid} = point(a,i/10);
        if (solid || !Number.isFinite(y) || Math.abs(y-previous) > .18)
          throw Error('Blocked or uneven opening '+JSON.stringify({a,i,y,previous,solid}));
        if (i===0 && Math.abs(y-base-1.3)>.01) throw Error('Incorrect platform height');
        previous = y;
      }
    }
    for (const a of [-11.75,-6,6,11.75]) if (!point(a,0).solid) throw Error('Missing pier '+a);
    for (const [x,z] of [[107,323],[44,411]]) if (!w.landmarkAt(x,z)) throw Error('Missing convention hall');
    return 'PASS Sabhyata Dwar, 723 walk samples, 4 piers, both halls';
  });
  if (errors.length) throw Error(errors.join('\n'));
  console.log(result);
} finally {
  await browser.close();
}
