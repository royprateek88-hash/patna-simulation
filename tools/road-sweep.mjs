// Every at-grade street in the streamed city, tile by tile: once a district's detail is published, nothing
// solid stands on the carriageway centreline and no building footprint covers it.
//   node tools/road-sweep.mjs [out.jsonl]
// Samples every 10 m on main roads (classes 0-2) and every 20 m on local streets and service lanes (classes 3–4), from the
// streets exactly as the game decodes them. Fails on missing tiles, building overlaps or prop contacts. Other solids are
// listed but allowed: a two-way road's OSM centreline is its median, so median kerbs and flyover piers
// legitimately sit on it.
import fs from 'node:fs';
import { launch, openPage } from './headless.mjs';

// --streets sweeps a full car along every loaded local/service street at
// metre intervals. This isolates the static road from live traffic and parking.
const streets = process.argv.includes('--streets');
const outFile = process.argv.slice(2).find((a) => !a.startsWith('--'));
const coverage = { samples: 0, avoided: 0, endStops: 0, flooded: 0, blocked: 0 };
const out = outFile ? fs.createWriteStream(outFile) : null;
const { browser, context } = await launch({ width: 640, height: 360 });
let recovered = 0,
  noLane = 0;
let buildings = 0,
  solids = 0,
  water = 0,
  dividers = 0,
  props = 0,
  samples = 0,
  missingSurface = 0,
  unpublished = 0;
try {
  const { page, errors } = await openPage(context, '?capture&loc=patna-junction&q=low');
  await page.waitForFunction(() => window.__game?.world?.streets, null, { timeout: 180000 });
  const plan = await page.evaluate(async (streets) => {
    window.__sweepContact = (await import('/src/core/collision.js')).circleOBB;
    const W = window.__game.world,
      size = W.streetTiles.size,
      tiles = new Map();
    const ids = new Set();
    for (const [id, s] of W.streets.entries()) {
      if (s.br || s.cls > 4 || !s.pts || s.pts.length < 2) continue;
      if (streets && s.cls < 3) continue;
      const step = streets ? 1 : s.cls <= 2 ? 10 : 20;
      for (let i = 0; i + 1 < s.pts.length; i++) {
        const [ax, az] = s.pts[i],
          [bx, bz] = s.pts[i + 1],
          n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
        for (let j = 0; j < n; j++) {
          const t = (j + 0.5) / n,
            x = ax + (bx - ax) * t,
            z = az + (bz - az) * t,
            key = Math.floor(x / size) + ':' + Math.floor(z / size);
          if (!W.streetTiles.byKey.has(key)) throw Error('No district for street '+id+' at '+key);
          if (!tiles.has(key)) tiles.set(key, []);
          ids.add(id);
          tiles
            .get(key)
            .push(
              streets
                ? [x, z, s.cls, s.name || '', Math.atan2(bx - ax, bz - az), s.w || W.streetWidths[s.cls], id]
                : [x, z, s.cls, s.name || ''],
            );
        }
      }
    }
    window.__sweep = tiles;
    return { keys: [...tiles.keys()], count: ids.size };
  }, streets);
  for (const key of plan.keys) {
    const r = await page.evaluate(
      async ({ key, streets }) => {
        const g = window.__game,
          W = g.world,
          tile = W.streetTiles.byKey.get(key),
          list = window.__sweep.get(key);
        const [x, z] = list[list.length >> 1],
          y0 = W.terrainAt(x, z);
        g.setSceneryFocus({ x, z, y: y0 });
        g.camera.position.set(x, y0 + 9, z - 7);
        g.camera.lookAt(x, y0, z + 15);
        const deadline = performance.now() + 25000;
        while (!tile.published && performance.now() < deadline) {
          g.draw();
          await new Promise(requestAnimationFrame);
        }
        const hits = [];
        if (streets) {
          const body = Object.assign(Object.create(Object.getPrototypeOf(g.car)), g.car);
          const traffic = { near: () => [] },
            others = [];
          const counts = { samples: 0, avoided: 0, endStops: 0, flooded: 0, blocked: 0 };
          for (const [x, z, cls, name, yaw, width, id] of list) {
            counts.samples++;
            const fx = Math.sin(yaw),
              fz = Math.cos(yaw);
            const limit = Math.max(0, (width - body.dims.W) / 2 - 0.05);
            // A tight gap can be passable only a few centimetres off the
            // mapped line. Try the centre first, then search out to each kerb.
            let wet = false;
            const fits = (along, side, angle = yaw) => {
              const px = x + side * fz + along * fx,
                pz = z - side * fx + along * fz,
                y = W.terrainAt(px, pz);
              const hx = Math.sin(angle),
                hz = Math.cos(angle);
              for (const d of [-body.dims.L / 2, 0, body.dims.L / 2]) {
                if (W.waterDepth(px + d * hx, pz + d * hz) > 0.4) {
                  wet = true;
                  return false;
                }
              }
              Object.assign(body, { x: px, y, z: pz, yaw: angle, vx: hx * 6, vz: hz * 6, spin: 0, impact: 0 });
              body.collide(W, traffic, others);
              if (!Number.isFinite(body.x + body.z)) throw Error('Non-finite contact');
              return Math.hypot(body.x - px, body.z - pz) < 0.01;
            };
            const passable = (along) => {
              if (along && fits(along, 0)) return true;
              const n = Math.ceil(limit / 0.05);
              for (let i = 1; i <= n; i++)
                if (fits(along, (limit * i) / n) || fits(along, (-limit * i) / n)) return true;
              // Allow steering through a bend while keeping the entire car inside the lane.
              if (!wet)
                for (let deg = 1; deg <= 12; deg++) {
                  const a = (deg * Math.PI) / 180;
                  const edge = limit - (body.dims.L / 2) * Math.sin(a);
                  for (let i = -Math.floor(edge / 0.01); i <= Math.floor(edge / 0.01); i++) {
                    if (fits(along, i * 0.01, yaw + a) || fits(along, i * 0.01, yaw - a)) return true;
                  }
                }
              return false;
            };
            if (fits(0, 0)) continue;
            if (passable(0)) {
              counts.avoided++;
              continue;
            }
            // A road ending at a wall can be driven right up to it, with
            // the bumper at the endpoint rather than the centre of the car.
            const pts = W.streets[id].pts;
            const toEnd = (p) => Math.hypot(p[0] - x, p[1] - z);
            const first = toEnd(pts[0]),
              last = toEnd(pts.at(-1)),
              half = body.dims.L / 2;
            let kind;
            if (Math.min(first, last) < half && passable(first < last ? half - first : last - half))
              kind = 'endStops';
            else kind = wet ? 'flooded' : 'blocked';
            if (kind === 'flooded') {
              const car = { x, z, y: W.terrainAt(x, z), yaw, dims: body.dims };
              if (
                !W.resetPose(car) ||
                W.waterDepth(car.x, car.z, car.y) > 0.4 ||
                Math.hypot(car.x - x, car.z - z) > (W.waterDepth(x, z) > 0.4 ? 180 : 50)
              )
                throw Error('No dry recovery at ' + [x, z]);
            }
            counts[kind]++;
            hits.push([+x.toFixed(1), +z.toFixed(1), cls, name, kind, id]);
          }
          return { key, published: tile.published === true, counts, hits };
        }
        const gaps = [];
        for (const [sx, sz, cls, name] of list) {
          if (W.streetLiftAt(sx,sz) == null) gaps.push([sx,sz,cls,name]);
          const y = W.terrainAt(sx, sz),
            house = W.containsBuilding(sx, sz, 0.3);
          // The player checks both the terrain bounds and the local collision grid.
          let kind;
          if (house) kind = 'building';
          else if (W.bounds(sx, sz, 0.35, false, sx, y + 0.045))
            kind = W.waterDepth(sx, sz) > 0.4 ? 'water' : 'solid';
          else
            for (const o of W.near(sz)) {
              if (!window.__sweepContact(sx, sz, 0.35, o, {}, y + 0.045)) continue;
              kind = o.divider ? 'divider' : 'prop';
              if (!o.divider) break;
            }
          if (kind) hits.push([Math.round(sx * 10) / 10, Math.round(sz * 10) / 10, cls, name, kind]);
        }
        // One full-size car per published tile, plus every flooded sample.
        const recovery = [];
        for (const [px, pz] of [[x, z], ...hits.filter((h) => h[4] === 'water')]) {
          const body = { x: px, z: pz, y: W.terrainAt(px, pz), yaw: 0, dims: { L: 4.8, W: 1.9, H: 1.85 } };
          if (W.waterDepth(px, pz) > 0.4 && (W.waterDepth(px, pz, 0) !== 0 || W.waterDepth(px, pz, body.y) <= 0.4))
            throw Error('Water depth ignored elevation at ' + [px, pz]);
          const ok = W.resetPose(body);
          const distance = Math.hypot(body.x - px, body.z - pz);
          if (
            ok &&
            (!(distance <= (W.waterDepth(px, pz) > 0.4 ? 180 : 50)) || W.waterDepth(body.x, body.z, body.y) > 0.4)
          )
            throw Error('Invalid recovery at ' + [px, pz]);
          recovery.push([px, pz, ok, distance]);
        }
        return { key, recovery, gaps, published: tile.published === true, samples: list.length, hits };
      },
      { key, streets },
    );
    if (streets) {
      if (!r.published) unpublished++;
      for (const [k, n] of Object.entries(r.counts)) coverage[k] += n;
      out?.write(JSON.stringify(r) + '\n');
      continue;
    }
    for (const [, , ok] of r.recovery) ok ? recovered++ : noLane++;
    samples += r.samples;
    missingSurface += r.gaps.length;
    if (!r.published) unpublished++;
    for (const h of r.hits) {
      if (h[4] === 'building') {
        buildings++;
        console.log('building on street', key, JSON.stringify(h));
      } else if (h[4] === 'water') water++;
      else if (h[4] === 'divider') dividers++;
      else if (h[4] === 'prop') {
        props++;
        console.log('prop on street', key, JSON.stringify(h));
      } else solids++;
    }
    out?.write(JSON.stringify(r) + '\n');
  }
  if (streets) {
    console.log(JSON.stringify({ tiles: plan.keys.length, roads: plan.count, unpublished, ...coverage }));
    if (!coverage.samples || unpublished || coverage.flooded || coverage.blocked) process.exitCode = 1;
  } else {
    console.log(
      JSON.stringify({
        tiles: plan.keys.length,
        samples,
        missingSurface,
        recovered,
        noLane,
        unpublished,
        buildings,
        water,
        dividers,
        props,
        otherSolids: solids,
      }),
    );
    if (!samples || missingSurface || buildings || water || props || unpublished || noLane) process.exitCode = 1;
  }
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  }
} finally {
  out?.end();
  await browser.close();
}
