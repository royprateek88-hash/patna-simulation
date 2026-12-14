// Run the experimental Three.js backend on a separate page. No game import-map changes.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 128, height: 128 });
try {
  const { page, errors } = await openPage(context, 'tools/webgpu-check.html', { secure: true });
  for (const forceWebGL of [true, false]) {
    const result = await page.evaluate(async forceWebGL => {
      const THREE = await import('./three.webgpu.min.js');
      const renderer = new THREE.WebGPURenderer({ forceWebGL });
      try {
        await renderer.init();
        const scene = new THREE.Scene();
        const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
        camera.position.z = 2;
        const target = new THREE.RenderTarget(32, 32);
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xff0000 }));
        scene.add(mesh);
        renderer.setRenderTarget(target);
        await renderer.renderAsync(scene, camera);
        const center = await renderer.readRenderTargetPixelsAsync(target, 16, 16, 1, 1);
        const corner = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 1, 1);
        renderer.setRenderTarget(null);
        target.dispose();
        mesh.material.dispose();
        mesh.geometry.dispose();
        return { backend: renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2', center: center[0], corner: corner[0] };
      } finally { renderer.dispose(); }
    }, forceWebGL);
    console.log(forceWebGL ? 'Forced fallback' : 'Automatic', result);
    if (forceWebGL) assert.equal(result.backend, 'WebGL2');
    assert(result.center > 240 && result.corner < 15);
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
