// Every at-grade street in the streamed city, tile by tile: once a district's detail is published, nothing
// solid stands on the carriageway centreline and no building footprint covers it.
//   node tools/road-sweep.mjs [out.jsonl]
// Samples every 10 m on main roads (classes 0-2) and every 20 m on local streets and service lanes (classes 3–4), from the
// streets exactly as the game decodes them. Fails on missing tiles, building overlaps or prop contacts. Other solids are
// listed but allowed: a two-way road's OSM centreline is its median, so median kerbs and flyover piers
// legitimately sit on it.
import fs from 'node:fs';
import { launch, openPage } from './headless.mjs';

const outFile = process.argv[2];
const out = outFile ? fs.createWriteStream(outFile) : null;
const { browser, context } = await launch({ width: 640, height: 360 });
let recovered = 0, noLane = 0;
let buildings = 0, solids = 0, water = 0, dividers = 0, props = 0, samples = 0, unpublished = 0;
try {
  const { page, errors } = await openPage(context, '?capture&loc=patna-junction&q=low');
  await page.waitForFunction(() => window.__game?.world?.streets, null, { timeout: 180000 });
  const keys = await page.evaluate(async () => {
    window.__sweepContact = (await import('/src/core/collision.js')).circleOBB;
    const W = window.__game.world, size = W.streetTiles.size, tiles = new Map();
    for (const s of W.streets) {
      if (s.br || s.cls > 4 || !s.pts || s.pts.length < 2) continue;
      const step = s.cls <= 2 ? 10 : 20;
      for (let i = 0; i + 1 < s.pts.length; i++) {
        const [ax, az] = s.pts[i], [bx, bz] = s.pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
        for (let j = 0; j < n; j++) {
          const t = (j + .5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, key = Math.floor(x / size) + ':' + Math.floor(z / size);
          if (!W.streetTiles.byKey.has(key)) continue;
          if (!tiles.has(key)) tiles.set(key, []);
          tiles.get(key).push([x, z, s.cls, s.name || '']);
        }
      }
    }
    window.__sweep = tiles;
    return [...tiles.keys()];
  });
  for (const key of keys) {
    const r = await page.evaluate(async (key) => {
      const g = window.__game, W = g.world, tile = W.streetTiles.byKey.get(key), list = window.__sweep.get(key);
      const [x, z] = list[list.length >> 1], y0 = W.terrainAt(x, z);
      g.setSceneryFocus({ x, z, y: y0 });
      g.camera.position.set(x, y0 + 9, z - 7); g.camera.lookAt(x, y0, z + 15);
      const deadline = performance.now() + 25000;
      while (!tile.published && performance.now() < deadline) { g.draw(); await new Promise(requestAnimationFrame); }
      const hits = [];
      for (const [sx, sz, cls, name] of list) {
        const y = W.terrainAt(sx, sz), house = W.containsBuilding(sx, sz, .3);
        // The player checks both the terrain bounds and the local collision grid.
        let kind;
        if (house) kind = 'building';
        else if (W.bounds(sx, sz, .35, false, sx, y + .045)) kind = W.waterDepth(sx, sz) > .4 ? 'water' : 'solid';
        else for (const o of W.near(sz)) {
          if (!window.__sweepContact(sx, sz, .35, o, {}, y + .045)) continue;
          kind = o.divider ? 'divider' : 'prop';
          if (!o.divider) break;
        }
        if (kind) hits.push([Math.round(sx * 10) / 10, Math.round(sz * 10) / 10, cls, name, kind]);
      }
      // One full-size car per published tile, plus every flooded sample.
      const recovery = [];
      for (const [px,pz] of [[x,z], ...hits.filter(h=>h[4]==='water')]) {
        const body = {x:px,z:pz,y:W.terrainAt(px,pz),yaw:0,dims:{L:4.8,W:1.9,H:1.85}};
        if (W.waterDepth(px,pz)>.4 && (W.waterDepth(px,pz,0)!==0 || W.waterDepth(px,pz,body.y)<=.4))
          throw Error('Water depth ignored elevation at '+[px,pz]);
        const ok = W.resetPose(body);
        const distance = Math.hypot(body.x-px,body.z-pz);
        if (ok && (!(distance<=50) || W.waterDepth(body.x,body.z,body.y)>.4))
          throw Error('Invalid recovery at '+[px,pz]);
        recovery.push([px,pz,ok,distance]);
      }
      return { key, recovery, published: tile.published === true, samples: list.length, hits };
    }, key);
    for (const [, , ok] of r.recovery) ok ? recovered++ : noLane++;
    samples += r.samples; if (!r.published) unpublished++;
    for (const h of r.hits) {
      if (h[4] === 'building') { buildings++; console.log('building on street', key, JSON.stringify(h)); }
      else if (h[4] === 'water') water++;
      else if (h[4] === 'divider') dividers++;
      else if (h[4] === 'prop') { props++; console.log('prop on street', key, JSON.stringify(h)); }
      else solids++;
    }
    out?.write(JSON.stringify(r) + '\n');
  }
  console.log(JSON.stringify({ tiles: keys.length, samples, recovered, noLane, unpublished, buildings, water, dividers, props, otherSolids: solids }));
  if (!samples || buildings || props || unpublished || noLane) process.exitCode = 1;
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
} finally { out?.end(); await browser.close(); }
