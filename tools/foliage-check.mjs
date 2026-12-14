import { launch, openPage } from './headless.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const [dir, quality = 'high', weather = 'clear'] = process.argv.slice(2);
if (dir) fs.mkdirSync(dir, { recursive: true });
const { browser, context } = await launch({ width: 960, height: 540, mobile: quality === 'low' });
try {
  const { page, errors } = await openPage(
    context,
    '?capture&loc=marine-drive&s=3000&q=' + quality + '&weather=' + weather + '&hour=15&mode=custom',
  );
  await page.waitForFunction(() => window.__step, null, { timeout: 150000 });
  const spots = await page.evaluate(async () => {
    const g = __game;
    for (let i = 0; i < 30; i++) {
      __step(1 / 60, [], true);
      await new Promise(requestAnimationFrame);
    }
    const pts = {},
      trees = [];
    const scan = (o) => {
      if (!o.count || !o.isInstancedMesh) return;
      const name = o.userData.species || (o.name === 'median bushes' ? 'hedge' : null);
      if (!name) return;
      for (let j = 0; j < o.count; j++) {
        const a = o.instanceMatrix.array,
          i = j * 16;
        const x = a[i + 12],
          y = a[i + 13],
          z = a[i + 14],
          d = Math.hypot(x - g.car.x, z - g.car.z);
        if (name !== 'hedge') {
          if (o.geometry.attributes.fade) trees.push({ x, y, z, d, scale: a[i + 5], name });
          continue;
        }
        if (!pts[name] || pts[name].d > d) pts[name] = { x, y, z, d, scale: a[i + 5] };
      }
    };
    g.scene.traverse(scan);
    const far = [];
    g.scene.getObjectByName('tree impostors').traverse((o) => {
      if (!o.isInstancedMesh) return;
      const a = o.instanceMatrix.array;
      for (let i = 0; i < o.count; i++) {
        if (!a[16 * i + 5]) continue;
        const x = a[16 * i + 12],
          y = a[16 * i + 13],
          z = a[16 * i + 14];
        far.push({
          x,
          y,
          z,
          d: Math.hypot(x - g.car.x, z - g.car.z),
          scale: a[16 * i + 5],
          kind: o.geometry.attributes.treeKind?.array[i],
        });
      }
    });
    for (const p of far) {
      p.name = ['neem', 'peepal', 'ashoka', 'eucalyptus', 'palm'][p.kind];
      if (p.name && p.d < 300) trees.push(p);
    }
    // Find a clear view, keeping the subject among the nearest four even on low.
    trees.sort((a, b) => a.d - b.d);
    for (const p of trees) {
      if (pts[p.name] || p.d > 220) continue;
      const r = p.scale * (p.name === 'eucalyptus' ? 18 : 12);
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI) / 8;
        const cx = p.x + r * Math.cos(angle),
          cz = p.z + r * Math.sin(angle);
        const ground = g.world.groundAt(cx, cz);
        if (Math.abs(ground - p.y) > 2) continue;
        if (trees.some((t) => t !== p && Math.hypot(cx - t.x, cz - t.z) < r + 0.1)) continue;
        pts[p.name] = { ...p, cx, cz };
        break;
      }
    }
    return pts;
  });
  console.log(spots);
  for (const [name, p] of Object.entries(spots)) {
    const stat = await page.evaluate(
      async ({ name, p }) => {
        const g = __game,
          c = g.camera,
          near = g.scene.getObjectByName('near trees');
        const { x, y, z, scale } = p;
        g.setSceneryFocus(p);
        const hedge = name === 'hedge';
        const cx = p.cx ?? x + 1.68,
          cz = p.cz ?? z + 1.704;
        // Each fixture simulates arrival, clearing retention from the previous viewpoint.
        g.world.treeFocus(cx + 200, cz);
        const ground = g.world.groundAt(cx, cz);
        c.position.set(cx, Math.max(y, ground) + (hedge ? 0.85 : 2.1), cz);
        c.lookAt(x, y + (hedge ? 0.55 : scale * 5), z);
        c.fov = 55;
        c.updateProjectionMatrix();
        c.updateMatrixWorld();
        g.draw();
        await new Promise((resolve) => setTimeout(resolve, 550));
        for (let i = 0; i < 8; i++) {
          g.draw();
          await new Promise(requestAnimationFrame);
        }
        const target = near.children.find((o) => o.userData.species === name && o.geometry.attributes.fade);
        if (!hedge) {
          const a = target.instanceMatrix.array;
          const found = target.geometry.attributes.fade.array
            .slice(0, target.count)
            .some((fade, i) => fade === 1 && Math.hypot(x - a[16 * i + 12], z - a[16 * i + 14]) < 0.01);
          if (!found) throw Error('Incomplete canopy for ' + name);
        }
        const gl = g.renderer.getContext();
        if (gl.isContextLost()) throw Error('Lost WebGL context');
        for (const prog of g.renderer.info.programs)
          if (!gl.getProgramParameter(prog.program, gl.LINK_STATUS))
            throw Error(gl.getProgramInfoLog(prog.program));
        return {
          count: near.children.filter((o) => o.geometry.attributes.fade).reduce((n, o) => n + o.count, 0),
          image: g.renderer.domElement.toDataURL('image/jpeg', 0.92).split(',')[1],
        };
      },
      { p, name },
    );
    console.log(name, stat.count);
    if (dir) fs.writeFileSync(dir + '/' + name + '.jpg', Buffer.from(stat.image, 'base64'));
  }
  assert.equal(Object.keys(spots).length, 6);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
