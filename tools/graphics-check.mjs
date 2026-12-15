import { launch, openPage } from './headless.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const output = process.argv.slice(2).find(v => !v.startsWith('--'));
if (output) fs.mkdirSync(output, { recursive: true });
for (const [preset, loc, hour, weather] of [
  ['high', 'marine-drive', 15, 'clear'],
  ['low', 'patna-junction', 15, 'clear'],
  ['balanced', 'marine-drive', 18, 'monsoon'],
  ['ultra', 'patna-junction', 21, 'clear'],
]) {
  if (process.argv.includes('--balanced') && preset !== 'balanced') continue;
  const mobile = preset === 'low';
  const { browser, context } = await launch(
    mobile ? { width: 800, height: 360, scale: 2, mobile } : { width: 1280, height: 720 },
  );
  try {
    const query =
      '?capture&intro=0&mode=custom&traffic=35&laptop=0&q=' +
      preset +
      '&loc=' +
      loc +
      '&hour=' +
      hour +
      '&weather=' +
      weather;
    const { page, errors } = await openPage(context, query);
    await page.waitForFunction(() => window.__game && window.__step, null, { timeout: 180000 });
    const report = await page.evaluate(async () => {
      const g = __game,
        gl = g.renderer.getContext(),
        frames = [];
      for (let i = 0; i < 95; i++) {
        const t = performance.now();
        __step(1 / 60, g.mode === 'car' ? ['KeyW'] : [], true);
        await new Promise(requestAnimationFrame);
        if (i >= 35) frames.push(performance.now() - t);
      }
      if (gl.isContextLost()) throw Error('Lost WebGL context');
      for (const p of g.renderer.info.programs)
        if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p.program));
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 72;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(gl.canvas, 0, 0, 128, 72);
      const pixels = ctx.getImageData(0, 0, 128, 72).data;
      const light = [];
      for (let i = 0; i < pixels.length; i += 4) light.push(pixels[i + 1]);
      return {
        mode: g.mode,
        buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        range: Math.max(...light) - Math.min(...light),
        fps: Math.round(60000 / frames.reduce((a, b) => a + b)),
        p95: Math.round(frames.sort((a, b) => a - b)[56]),
        ...g.renderer.info.memory,
      };
    });
    console.log(query, JSON.stringify(report));
    if (output) await page.screenshot({ path: output + '/' + preset + '.png', scale: 'css' });
    assert.equal(report.mode, loc === 'marine-drive' ? 'car' : 'foot');
    if (preset === 'balanced') {
      const checks = await page.evaluate(() => {
        const {post, camera, scene, weather, world, car} = __game;
        const uniforms = post.uniforms;
        const draw = budget => post(scene, camera, weather.wetness, budget);
        const initial = uniforms.aoStrength.value;
        draw(2);
        const fading = uniforms.aoStrength.value;
        for (let i = 0; i < 32; i++) draw(2);
        const reduced = uniforms.aoStrength.value, range = uniforms.wetRange.value;
        const wet = uniforms.wet.value;
        for (let i = 0; i < 20; i++) draw(0);
        const before = world.walkerWalls(car.x,car.z);
        const collider = world.addOBB(car.x,car.z,1,1,Math.PI/4);
        const updated = world.walkerWalls(car.x,car.z);
        return { initial, fading, reduced, range, wet, restored:uniforms.aoStrength.value,
          indexed:updated.includes(collider) && !before.includes(collider),
          far:camera.far, aoEnabled:!document.querySelector('#pause [data-key="ao"]').disabled };
      });
      assert.ok(checks.initial > checks.fading && checks.fading > 0 && checks.reduced === 0);
      assert.ok(checks.range < 40 && checks.wet > 0 && checks.restored > 1);
      assert.ok(checks.indexed && checks.far >= 1250 && checks.far < 6200 && checks.aoEnabled);
    }
    if (preset === 'high')
      await page.evaluate(async () => {
        const car = __game.car;
        const front = car.body.getObjectByName('plate_front')?.material;
        if (!car.plateLamp || !front || car.plateLamp === front) throw Error('Missing separate plate lamp');
        car.render(0, 1);
        if (!(car.plateLamp.emissiveIntensity > 0)) throw Error('Rear plate lamp off at night');
        car.render(0, 0);
        if (car.plateLamp.emissiveIntensity !== 0) throw Error('Plate lamp on in daylight');
        const THREE = await import('three');
        const { CarReflections } = await import('/src/render/car-reflections.js');
        const trim = new THREE.MeshStandardMaterial({ roughness: 0.9 });
        const paint = new THREE.MeshPhysicalMaterial({ clearcoat: 1 });
        const lamp = new THREE.MeshStandardMaterial({ metalness: 1 });
        const group = new THREE.Mesh(new THREE.BoxGeometry(), [trim, paint, lamp, paint]);
        const probe = new CarReflections(__game.renderer, 16);
        probe.attach({ group, headMat: lamp });
        const [a, b, c, d] = group.material;
        if (a !== trim || b === paint || c !== lamp || d !== b || probe.mats.length !== 1)
          throw Error('Probe did not isolate reflective slots');
        probe.detach();
        if (group.material[1] !== paint || group.material[3] !== paint) throw Error('Probe left cloned paint');
        for (const item of [probe.rt, group.geometry, trim, paint, lamp]) item.dispose();
      });
    assert.deepEqual(errors, []);
    assert.ok(report.range > 60);
  } finally {
    await browser.close();
  }
}
