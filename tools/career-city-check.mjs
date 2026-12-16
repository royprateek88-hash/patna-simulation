// Each test starts at a mission's first pickup. After accepting, only the
// player's keyboard controls move the vehicle. No checkpoint or clock writes.
// Run all city routes or select chapter numbers (11–14 and 16–17 are jobs, 15 is a saved lift).
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

async function run(page, id) {
  return page.evaluate(async (id) => {
    const g = __game,
      c = g.career,
      w = g.world;
    const { story, jobs, locations, encounter } = await import('/src/gameplay/career.js');
    const { driver } = await import('/tools/career-driver.js');
    const pilot = driver(g);
    const { CHECK_SPEED } = await import('/src/realmap/checkpoints.js');
    const data = w.osm.cityRoutes,
      mission = id === 15 ? encounter('market') : [...story, ...jobs][id > 15 ? id - 2 : id - 1],
      points = locations(w);
    // Waypoints are world metres [north,east]. Use OSM route slices for
    // station access and approach ramps, and different lanes around roundabouts.
    const highway = (a, b) =>
      data.routes['drive-back'].slice(a, b + 1).map(([key]) => data.nodes[key].slice(0, 2));
    const station = [[-1815, -263], [-1824, -290], [-1811, -301], ...highway(4, 44)];
    const bailey = [
      [-1091, -441],
      [-1072, -600],
      [-1036, -766],
      [-1032, -784],
      [-1015, -865],
      [-1010, -899],
      [-1016, -943],
      [-1027, -950],
      [-1034, -961],
      [-1036, -973],
      [-1032, -986],
      [-1023, -995],
      [-1011, -1000],
      [-998, -999],
      [-1006, -1037],
      [-1017, -1136],
      [-1037, -1327],
    ];
    const baileyEast = [
      [-1037, -1328],
      [-1017, -1136],
      [-1006, -1037],
      [-998, -999],
      [-986, -992],
      [-979, -981],
      [-977, -968],
      [-981, -956],
      [-996, -943],
      [-1006, -863],
      [-1024, -782],
      [-1028, -763],
      [-1064, -596],
      [-1083, -439],
    ];
    const west = [
      [-1054, -1457],
      [-1063, -1484],
      [-1080, -1531],
      [-1089, -1554],
      [-1135, -1658],
      [-1155, -1700],
      [-1107, -1781],
      [-1057, -1841],
      [-960, -1955],
      [-901, -2026],
      [-831, -2110],
    ];
    const boring = [
      [-790, -2155],
      [-634, -2342],
    ];
    const canal = [
      [-798, -2093],
      [-787, -2114],
      [-717, -2081],
      [-466, -1963],
    ];
    const dak = [
      [-1208, 202],
      [-1210, 214],
      [-1198, 219],
      [-1159, 231],
      [-1066, 262],
      [-994, 286],
      [-936, 319],
      [-826, 355],
      [-773, 357],
      [-685, 384],
    ];
    const south = [
      [-539, 430],
      [-510, 436],
      [-501, 449],
      [-544, 564],
      [-556, 601],
      [-566, 646],
    ];
    const round = [
      [-500, 423],
      [-470, 355],
      [-432, 273],
      [-420, 230],
      [-375, 222],
      [-340, 185],
      [-315, 172],
    ];
    const fraser = [
      [-411, 177],
      [-696, 118],
      [-768, 101],
      [-800, 89],
      [-815, 51],
      [-814, 23],
      [-812, 14],
      [-782, -66],
    ];
    const river = highway(56, 158);
    const rev = (x) => x.slice().reverse();
    const b2a = [...boring.slice().reverse(), [-808, -2130], ...rev(west), [-1048, -1429]];
    const d2m = [...dak, [-611, 408], ...south];
    const routes = {
      1: [[], [...station, ...highway(45, 189)]],
      2: [[], [...b2a, ...baileyEast, [-1113, -223], [-1166, -2], ...d2m]],
      5: [[], [...west, ...canal], [[-207, -1842]]],
      6: [[], dak, [[-539, 430], ...round]],
      7: [[], [...station, ...highway(45, 54)], river],
      8: [
        [],
        [...station, [-1113, -223]],
        dak,
        south,
        [
          [-567, 704],
          [-556, 740],
          [-545, 766],
          [-526, 786],
          [-499, 807],
          [-469, 823],
          [-438, 832],
          [-398, 839],
          [-358, 843],
          [-316, 843],
          [-263, 833],
          [-182, 821],
          [-164, 802],
          [-145, 777],
          [-124, 733],
          [-113, 708],
          [-95, 631],
          [-90, 600],
          [-82, 563],
          [-36, 341],
          [-37, 309],
          [-51, 260],
          [-94, 194],
          [-133, 181],
        ],
        [[-315, 172], [-375, 222], ...fraser],
        [...rev(highway(45, 54)), ...bailey, [-1048, -1429], ...west, ...canal],
        [[-207, -1842], [-216, -1821], [-327, -1871], [-419, -1915], [-410, -1937], ...rev(canal), ...boring],
      ],
      9: [
        [],
        [
          [-358, 843],
          [-398, 839],
          [-438, 832],
          [-469, 823],
          [-499, 807],
          [-526, 786],
          [-545, 766],
          [-556, 740],
          [-567, 704],
          [-570, 681],
          ...rev(d2m),
          [-1166, -2],
          [-1113, -223],
          ...rev(station),
        ],
      ],
      10: [[], [...station, [-1113, -223]], d2m, [], [...west, ...boring]],
    };
    const lap = routes[8][4];
    routes[10][3] = [
      ...lap,
      [-262, 166],
      [-315, 172],
      [-375, 222],
      ...fraser,
      [-782, -90],
      ...rev(highway(45, 54)),
      ...bailey,
    ];
    const atal = data.routes['drive-out'].map(([key]) => data.nodes[key].slice(0, 2));
    const eb = w.cws[0];
    const ganga = (start, end) => {
      const pts = [];
      for (let i = start; i <= end; i += 3) pts.push([eb.x[i] - eb.nx[i] * 1.85, eb.z[i] - eb.nz[i] * 1.85]);
      return pts;
    };
    routes[10][5] = [
      [-270, -2764],
      [-143, -2915],
      [-3, -3080],
      [71, -3175],
      [91, -3205],
      [78, -3220],
      [39, -3234],
      ...rev(atal.slice(26, 86)),
      ...ganga(332, 1000),
    ];
    routes[10][6] = ganga(1000, 1375);
    const stationDrop = [...rev(dak), [-1166, -2], [-1113, -223], ...rev(station)];
    routes[11] = [[], [...rev(highway(45, 54)), ...bailey, [-1048, -1429], ...west, ...boring]];
    routes[12] = [[], stationDrop];
    routes[15] = routes[12];
    routes[16] = routes[6];
    const stretch = (from, to) => {
      const points = [];
      for (let s=from+8; s<to; s+=8) {
        const q = w.spawn(new URLSearchParams({s}));
        // Spawn points sit on the parking shoulder. Follow a travel lane
        // between the markers, as in the Ganga Path race.
        const lane = w.poseAt(q.x,q.z,0,0);
        points.push([lane.x,lane.z]);
      }
      return points;
    };
    routes[17] = [[], stretch(800,1700), stretch(1700,2800), stretch(2800,4000)];
    routes[13] = [[], [...rev(round), [-539, 430]], rev(dak), [[-1113, -223], ...rev(station)]];
    routes[14] = [[], [...routes[8][6], [-336, -1903], [-207, -1842]]];
    const paths = routes[id].map((way, i) => {
      const p = points[mission.stops[i].point];
      if (id === 17 && i > 0 && i < mission.stops.length - 1) {
        const q = w.poseAt(p.x,p.z,0,0);
        return [...way,[q.x,q.z]];
      }
      return [...way, [p.x, p.z]];
    });
    const [x, z] = paths[0][0],
      [a, b] = paths[1][0],
      yaw = mission.escort ? points[mission.stops[0].point].yaw : Math.atan2(a - x, b - z);
    const click = (a) => document.querySelector('#career [data-do="' + a + '"]').click();
    const balance = c.state.cash;
    if (id !== 15) {
      if (!c.open) c.toggle();
      if (c.state.run) click('quit');
      if (!c.open) throw Error('panel unavailable');
      g.police.clear();
      const chapter = Math.min(id - 1, 10);
      Object.assign(c.state, { rep: chapter * 10, chapter, health: 100, fuel: 100 });
      click(id > 10 ? 'tab1' : 'tab0');
      Object.assign(g.car, { x, z, y: w.heightAt(x, z), yaw, vx: 0, vz: 0, speed: 0, spin: 0, vf: 0 });
      click(id > 10 ? mission.id : 'story');
    }
    if (!c.state.run) throw Error('start failed');
    const results = [];
    for (let stage = 0; stage < paths.length; stage++) {
      const line = [...(stage ? [paths[stage - 1].at(-1)] : []), ...paths[stage]],
        path = [];
      for (let j = 1; j < line.length; j++) {
        const [x, z] = line[j - 1],
          dx = line[j][0] - x,
          dz = line[j][1] - z,
          n = Math.ceil(Math.hypot(dx, dz) / 2);
        for (let i = 0; i < n; i++) path.push([x + (dx * i) / n, z + (dz * i) / n]);
      }
      path.push(line.at(-1));
      let i = 0,
        k = 0,
        still = 0,
        peak = 0,
        first,
        prev = 0;
      const gate = mission.stops[stage].action === '>';
      for (; k < 72000 && c.state.run?.i === stage; k++) {
        const v = g.car,
          d = ([a, b]) => Math.hypot(a - v.x, b - v.z);
        for (let j = i + 1; j < Math.min(path.length, i + 10); j++) if (d(path[j]) < d(path[i])) i = j;
        const aim = (j) => {
          const [x, z] = path[Math.min(path.length - 1, i + j)];
          return Math.atan2(x - v.x, z - v.z) - v.yaw;
        };
        const bend = Math.max(Math.abs(Math.sin(aim(11))), Math.abs(Math.sin(aim(20))) * 0.7);
        let speed = !stage
          ? 0
          : Math.min(Math.max(6, 24 - 50 * bend), gate ? 18 : Math.sqrt(10 * Math.max(0, d(path.at(-1)) - 5)));
        if (mission.escort) speed = Math.min(speed, 16);
        if (mission.service && g.police.approach) {
          const remaining = Math.max(0, g.police.approachDistance - 14);
          speed = Math.min(speed, Math.sqrt((CHECK_SPEED / 3.6 - .7)**2 + 7 * remaining));
        }
        let waiting = false;
        if (mission.service)
          for (const light of g.traffic.signals?.approaches || []) {
            if (Math.abs(light.y - v.y) > 1.5 || light.phase === 2 || Math.cos(v.yaw - light.yaw) < 0.85) continue;
            const dx = light.x - v.x,
              dz = light.z - v.z;
            const ahead = dx * light.sn + dz * light.cs - v.dims.L / 2;
            if (ahead < 0 || ahead > 60 || Math.abs(dx * light.cs - dz * light.sn) > 3.6) continue;
            speed = Math.min(speed, Math.sqrt(10 * Math.max(0, ahead - 3)));
            waiting = speed === 0;
          }
        const keys = pilot.follow(path, i, speed);
        __step(1 / 60, keys, k % 600 === 0);
        if (v.impact > 5 && !first) first = [Math.round(v.x), Math.round(v.z), v.impactVehicle?.variant];
        peak = Math.max(peak, v.impact);
        still = !waiting && prev === i ? still + 1 : 0;
        prev = i;
        if (still > 2400 || d(path[i]) > 26) break;
      }
      results.push([stage, i, path.length, Math.round(k / 60), Math.round(peak), first]);
      if (c.state.run?.i !== stage + 1) break;
    }
    const ok =
      pilot.seen.size > 0 &&
      c.state.cash === balance + mission.reward &&
      c.state.chapter === Math.min(id, 10) &&
      !c.state.run;
    return {
      seen: pilot.seen.size,
      left: c.state.run?.left,
      nearby: g.traffic
        .near(g.car.x, g.car.z, 12)
        .filter((o) => Math.hypot(o.x - g.car.x, o.z - g.car.z) < 12)
        .map((o) => [
          o.variant,
          Math.round(o.x),
          Math.round(o.z),
          Math.round(o.speed),
          o.leadKind,
          Math.round(o.yaw * 10) / 10,
        ]),
      yaw: g.car.yaw,
      hp: c.state.health,
      ok,
      title: mission.title,
      results,
      position: [g.car.x, g.car.y, g.car.z],
      level: g.police.level,
      reason: g.police.reason,
    };
  }, id);
}

const all = [1, 2, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
const preset = process.argv.includes('--balanced') ? 'balanced' : 'low';
const requested = process.argv.slice(2).filter(arg => arg !== '--balanced');
const ids = requested.length ? requested.map(Number) : all;
assert.ok(
  ids.every((id) => all.includes(id)),
  'For chapters 3 and 4 use the separate race and escort tests.',
);
const { browser } = await launch({ width: 800, height: 450 });
try {
  const failed = [];
  for (const id of ids) {
    // A fresh page keeps a previous run's queue, weather and wrecks out of the next pickup.
    const context = await browser.newContext({ viewport: { width: 800, height: 450 } });
    const { page, errors } = await openPage(
      context,
      '?capture&loc=patna-junction&intro=0&q=' + preset + '&mode=custom&hour=14&traffic=44',
    );
    await page.waitForFunction(() => window.__game?.career, null, { timeout: 120000 });
    if (id === 15) {
      await page.evaluate(async () => {
        const { fresh, saveKey, encounter, locations } = await import('/src/gameplay/career.js');
        const { x, y, z } = locations(__game.world).market;
        const run = {
          id: 'help',
          from: 'market',
          i: 0,
          left: encounter('market').seconds,
          pose: { x, y, z, yaw: -2.8 },
        };
        localStorage.setItem(saveKey, JSON.stringify({ ...fresh(), chapter: 10, run }));
      });
      await page.reload();
      await page.waitForFunction(() => window.__game?.career, null, { timeout: 120000 });
    }
    await page.keyboard.press('j');
    await page.locator('[data-do="join"]').click();
    const report = await run(page, id);
    console.log(id, report.ok ? 'PASS' : 'FAIL', report.title, report.seen, JSON.stringify(report.results));
    if (!report.ok) {
      console.log(JSON.stringify(report));
      failed.push(report);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  assert.deepEqual(failed, []);
} finally {
  await browser.close();
}
