// The existing city builder resolves footprint overlaps, terrain and landmark styles.
// Run it offline once; partition its output rather than implementing it a second time.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { launch, openPage, ROOT } from '../headless.mjs';
import { partitionStreets } from './partition-streets.mjs';
import { gunzipSync } from 'node:zlib';

const out = path.join(ROOT, 'assets/osm/chunks');
const manifest = partitionStreets(gunzipSync(fs.readFileSync(path.join(out, '../streetmesh.bin.gz'))), out);
import { bakeClusters } from './district-clusters.mjs';
const tiles = new Map(manifest.tiles.map(t => [t.x + ':' + t.z, t]));
const { browser, context } = await launch({ width: 480, height: 320 });
const pack = (stem, input) => {
  const data = gzipSync(input, { level: 9 });
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 12);
  const name = stem + '_' + hash + '.gz';
  fs.writeFileSync(path.join(out, name), data); return name;
};
try {
  const { page } = await openPage(context, '?capture&loc=marine-drive&q=low&ktx2=0&stream=0&warm=0&bakeCity');
  await page.waitForFunction(() => !!window.__game?.world.bakeCity, null, {timeout:120000});
  const city = await page.evaluate(() => window.__game.world.bakeCity);
  const count = await page.evaluate(() => window.__game.world.allB.length);
  const overview = Buffer.alloc(count * 24);
  const groups = new Map();
  for (let i = 0; i < count; i += 512) {
    const records = await page.evaluate(start => window.__game.world.allB.slice(start, start + 512), i);
    for (const [j, b] of records.entries()) {
      const xs = b.pts.map(p => p[0]), zs = b.pts.map(p => p[1]);
      const bounds = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), b.h, Number(!!b.infill)];
      bounds.forEach((v, k) => overview.writeInt32LE(Math.round(v * 10), (i + j) * 24 + k * 4));
      const x = Math.floor(xs.reduce((a,v) => a + v,0) / xs.length / manifest.size);
      const z = Math.floor(zs.reduce((a,v) => a + v,0) / zs.length / manifest.size);
      overview.writeInt32LE((x << 16) | (z & 65535), (i+j)*24+20);
      const key = x + ':' + z;
      if (!groups.has(key)) groups.set(key, []);
      delete b.bb;
      groups.get(key).push(b);
      if (!tiles.has(key)) tiles.set(key, { x, z });
    }
  }
  for (const [key, list] of groups) {
    const t = tiles.get(key);
    t.buildings = pack('city_' + t.x + '_' + t.z, JSON.stringify(list));
  }
  for (const preset of ['low','high']) {
    const variant = preset === 'low' ? page : (await openPage(context, '?capture&loc=marine-drive&q=high&ktx2=0&stream=0&warm=0&bakeCity')).page;
    await variant.waitForFunction(() => !!window.__game?.world.bakeTrees, null, {timeout:120000});
    const rows = await variant.evaluate(() => {
      const { scene, world } = window.__game, rows = world.bakeTrees();
      scene.traverse(mesh => {
        if (mesh.name !== 'city shrubs') return;
        for (let i = 0; i < mesh.count; i++) rows.push([5, ...mesh.instanceMatrix.array.subarray(i*16,i*16+16),
          ...mesh.instanceColor.array.subarray(i*3,i*3+3)]);
      });
      return rows;
    });
    const byTile = new Map();
    for (const row of rows) {
      const x = Math.floor(row[13]/manifest.size), z = Math.floor(row[15]/manifest.size), key = x + ':' + z;
      if (!tiles.has(key)) tiles.set(key, { x, z });
      if (!byTile.has(key)) byTile.set(key, []);
      byTile.get(key).push(row);
    }
    for (const [key, rows] of byTile) {
      const t = tiles.get(key), bytes = new Float32Array(rows.flat());
      t[preset] = pack('trees_' + preset + '_' + t.x + '_' + t.z, Buffer.from(bytes.buffer));
    }
    if (variant !== page) await variant.close();
  }
  manifest.overview = pack('overview', overview);
  manifest.city = pack('city', JSON.stringify(city));
  manifest.tiles = [...tiles.values()];
  bakeClusters(manifest, overview, out);
  console.log(count, 'buildings in', groups.size, 'districts');
} finally { await browser.close(); }
