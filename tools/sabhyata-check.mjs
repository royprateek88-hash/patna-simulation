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
    const checkCampus = () => {
      for (const [x,z,blocked] of [[120,440,false],[108,440,true],[144,440,true],[200,317,true],[182,349,true]]) {
        const solid = w.near(z).some(o => circleOBB(x,z,.35,o,undefined,base)) || !!w.bounds(x,z,.35,true,x,base);
        if (solid !== blocked) throw Error('Convention court contact '+JSON.stringify({x,z,solid}));
      }
    };
    checkCampus();
    g.setSceneryFocus(point(0,0));
    g.camera.position.set(310,38,390);
    g.camera.lookAt(150,0,390);
    const tile = w.streetTiles.byKey.get('0:0');
    const deadline = performance.now()+30000;
    while (!tile.published && performance.now()<deadline) {
      g.draw();
      await new Promise(requestAnimationFrame);
    }
    if (!tile.published) throw Error('Convention centre tile did not load');
    g.draw();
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
    checkCampus();
    for (const z of [320,390,445]) {
      let deep = 0;
      for (let x=260;x<355;x++) {
        if (w.waterDepth(x,z)>1.05) deep++;
        if (w.waterDepth(x,z,0)>0) throw Error('Water above deck');
      }
      if (!deep || w.waterDepth(244,z)>0) throw Error('Bank or channel depth at '+z);
    }
    if (w.waterDepth(548,442)<1 || w.waterDepth(600,690)>0) throw Error('Oxbow or dry field missing');
    if (w.deckAt(380,390) == null || w.waterDepth(380,390,w.deckAt(380,390))) throw Error('Viaduct deck changed');
    return 'PASS Sabhyata Dwar, 723 walk samples, 4 piers, both halls, courtyard, channel and deck';
  });
  if (errors.length) throw Error(errors.join('\n'));
  console.log(result);
} finally {
  await browser.close();
}
