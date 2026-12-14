import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 960, height: 540 });
try {
  const { page, errors } = await openPage(context, '?capture&loc=marine-drive&q=high&car=ScorpioS11&traffic=0&time=day');
  await page.waitForFunction(() => window.__game, null, { timeout: 120000 });
  const result = await page.evaluate(async () => {
    const { car, walker, fullmap } = window.__game;
    const check = (ok, message) => { if (!ok) throw Error(message); };
    window.__step(1/60);
    const glass = [];
    car.model.traverse(o => { if (o.material?.name === 'glass_tint') glass.push(o); });
    check(car.variant === 'ScorpioS11' && car.doors.size === 2 && glass.length, 'S11 glass or hinges missing');
    for (const door of car.doors.values()) {
      let windowFound = false;
      door.pivot.traverse(o => { if (glass.includes(o) && o.material.side === 2) windowFound = true; });
      check(windowFound, 'Door window must move with hinge and render on both sides');
    }
    const { dropParkDetections } = await import('/src/realmap/landmark-patch.js');
    const shape = { tagged: 2, pts: [[1,1],[3,1],[2,3]] };
    const buildings = [shape, { ...shape, name: 'Pavilion' }, { ...shape, src:'OpenStreetMap' },
      { ...shape, pts:[[1,1],[3,1],[2,9]] }];
    check(dropParkDetections(buildings, { classAt: (x,z) => z < 5 ? 4 : 0 }) === 1 &&
      !buildings.includes(shape) && buildings.length === 3, 'Park filter dropped valid buildings');

    await fullmap.ready();
    fullmap.openMap();
    fullmap.setWaypoint(car.x+150,car.z+200);
    check(fullmap.open && fullmap.waypoint?.gx === car.x+150 && fullmap.waypoint.gz === car.z+200, 'Map projection');
    fullmap.clearWaypoint();
    fullmap.close();
    check(!fullmap.open && !fullmap.waypoint, 'Map failed to close');

    const floor = { near: () => [], bounds: () => null, walkAt: () => 0 };
    const empty = { near: () => [] };
    const tick = (input={}) => walker.update(1/60,{mx:0,mz:0,...input},0,floor,empty,[]);
    const jump = (running, height) => {
      const input = running ? {run:true,mz:1} : {};
      for (let i=0;i<75;i++) tick(input);
      let hits = 0, peak = 0, airborne = 0;
      walker.onStep = (_,__,event) => { if (event === 'land') hits++; };
      walker.y = height;
      for (let i=0;i<140;i++) {
        tick({...input,jump: !height && i === 0});
        const weight = walker.av.w.land || 0;
        if (!walker.ground) {
          airborne++;
          check(weight === 0, 'Landing started in mid-air');
        } else peak = Math.max(peak, weight);
      }
      check(airborne > 10 && hits === 1 && peak > 0 && !walker.av.w.land && Math.abs(walker.y) < 1e-5, JSON.stringify({airborne,hits,peak,y:walker.y,w:walker.av.w.land,pt:walker.av.pt}));
      return peak;
    };
    const stand = jump(false,0), run = jump(true,0), drop = jump(false,3);
    check(run < stand && stand < drop, 'Landing strength must follow movement and impact');
    return { panes:glass.length, stand, run, drop };
  });
  assert.deepEqual(errors, []);
  console.log('PASS Scorpio, parks, full map and landing', result);
} finally { await browser.close(); }
