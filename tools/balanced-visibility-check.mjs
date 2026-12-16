// Compare identical simulation frames with and without the crowd, train and
// tree and static tile bounds. Render the same world again, including a fresh sun shadow.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const {browser, context} = await launch({width:1280, height:720});
try {
  const place = process.argv.includes('--station') ? 'loc=patna-junction' : 'at=hathwa-market';
  const {page, errors} = await openPage(context,
    '?capture&intro=0&mode=custom&hour=15&weather=clear&q=balanced&laptop=1&'+place);
  await page.waitForFunction(() => window.__step, null, {timeout:150000});
  const results = await page.evaluate(async () => {
    const THREE = await import('three');
    const {scene, camera, renderer, crowd, traffic} = window.__game;
    // A streamed root may move while hidden. Its new transform must apply
    // immediately on the next visible frame, even for a static child.
    const group = new THREE.Group(), child = new THREE.Group();
    group.add(child); scene.add(group);
    group.visible=false; group.position.set(5,4,3);
    scene.updateMatrixWorld();
    group.visible=true;
    scene.updateMatrixWorld();
    if (child.matrixWorld.elements[12] !== 5) throw Error('stale transform');
    group.removeFromParent();
    for (let i=0; i<100; i++) {
      window.__step(1/60, ['KeyW'], i%5 === 0);
      if (i%5 === 0) await new Promise(requestAnimationFrame);
    }
    window.__step(1/60, [], true);
    // On foot the default camera can face the platform with the road
    // behind it. Point at live traffic before building the test batches.
    if (window.__game.mode === 'foot') {
      const distance = v => Math.hypot(v.x-camera.position.x, v.z-camera.position.z);
      const car = traffic.vehicles.filter(v => v.active).sort((a,b) => distance(a)-distance(b))[0];
      if (!car) throw Error('No active station traffic');
      camera.lookAt(car.x, car.y + 1, car.z);
      traffic.writeMatrices();
    }
    // Traffic parts sharing the same slot should use a single GPU upload.
    // Re-render the reference with distinct copies of their matrices.
    for (const {paint, wheels} of traffic.groups) {
      for (const mesh of paint) {
        if (!mesh.instanceColor || mesh.instanceColor !== paint[0].instanceColor)
          throw Error('Missing or duplicate traffic paint buffer');
      }
      for (const mesh of wheels) {
        if (!mesh.geometry.attributes.wspin || mesh.geometry.attributes.wspin !== wheels[0].geometry.attributes.wspin)
          throw Error('Missing or duplicate wheel motion buffer');
      }
    }
    const shared = [];
    for (const {parts} of [...traffic.groups, ...traffic.occupantGroups.filter(Boolean).map(g=>({parts:g.meshes}))]) {
      for (const part of parts.slice(1)) {
        if (part.instanceMatrix !== parts[0].instanceMatrix) throw Error('Duplicate vehicle buffer');
        if (part.visible && part.count) shared.push({part, matrix:part.instanceMatrix, copy:part.instanceMatrix.clone()});
      }
    }
    const tiles = scene.tileBounds;
    const saved = Array.from(tiles.meshes.keys(), m => [m,m.visible,m.castShadow]);
    const width = 640, height = 360;
    const target = new THREE.WebGLRenderTarget(width,height);
    const draw = (cam, updateShadow = true) => {
      renderer.setRenderTarget(target);
      renderer.shadowMap.needsUpdate = updateShadow;
      renderer.info.reset();
      renderer.render(scene,cam);
      const pixels = new Uint8Array(width*height*4);
      renderer.readRenderTargetPixels(target,0,0,width,height,pixels);
      return {pixels, calls: renderer.info.render.calls, triangles:renderer.info.render.triangles};
    };
    // Include views away from the driving camera, where many of the
    // shadow-casting pedestrians are behind the car.
    const bounded = [];
    for (const p of crowd.pool.active) for (const mesh of p.av.meshes) {
      if (mesh.isSkinnedMesh && mesh.frustumCulled) bounded.push(mesh);
    }
    const rigs = bounded.length;
    for (const name of ['near trees','J.P. Setu passenger train']) {
      scene.getObjectByName(name)?.traverse(m => {
        if (m.isInstancedMesh && m.frustumCulled) bounded.push(m);
      });
    }
    const views = [];
    const previous = renderer.getRenderTarget(), auto = renderer.info.autoReset;
    renderer.info.autoReset = false;
    try {
      for (let i=0; i<8; i++) {
        const cam = camera.clone();
        cam.rotateOnWorldAxis(new THREE.Vector3(0,1,0),i*Math.PI/4);
        const a = draw(cam);
        const cached = draw(cam, false);
        if (saved.some(([m,v,c]) => m.visible !== v || m.castShadow !== c)) throw Error('Leaked tile state');
        tiles.enabled = false;
        const originalTiles = draw(cam);
        for (const mesh of bounded) mesh.frustumCulled = false;
        for (const {part,copy} of shared) part.instanceMatrix = copy;
        const b = draw(cam);
        for (const {part,matrix} of shared) part.instanceMatrix = matrix;
        tiles.enabled = true;
        for (const mesh of bounded) mesh.frustumCulled = true;
        let changed=0, peak=0;
        for (let p=0; p<a.pixels.length; p++) {
          const delta = Math.max(Math.abs(a.pixels[p]-b.pixels[p]), Math.abs(cached.pixels[p]-b.pixels[p]),
            Math.abs(a.pixels[p]-originalTiles.pixels[p]));
          if (delta>1) changed++;
          peak = Math.max(peak,delta);
        }
        views.push({angle:i*45, bounded:a.calls, reference:b.calls, tileTrisSaved:originalTiles.triangles-a.triangles, changed, peak});
      }
    } finally {
      tiles.enabled = true;
      for (const {part,matrix} of shared) part.instanceMatrix = matrix;
      for (const mesh of bounded) mesh.frustumCulled = true;
      renderer.info.autoReset = auto;
      renderer.setRenderTarget(previous);
      target.dispose();
    }
    return {rigs, views, shared:shared.length, tiles:saved.length};
  });
  console.log(results.shared, 'redundant uploads avoided,', results.tiles, 'tile batches tested');
  console.table(results.views);
  assert.ok(results.shared && results.tiles);
  assert.deepEqual(errors,[]);
  assert.ok(results.rigs>0 && results.views.some(v=>v.bounded<v.reference));
  assert.ok(results.views.every(v=>!v.changed), 'Visible pixels changed with culling');
  if (process.env.MARKET_SCREEN) await page.screenshot({path:process.env.MARKET_SCREEN});
} finally { await browser.close(); }
