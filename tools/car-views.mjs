// Render the actual vehicle rigs for visual review. Pass a directory for
// contact sheets, --high for optional high meshes and ONLY=Swift,Alto to filter.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const output = process.argv[2];
if (!output || output.startsWith('--')) throw Error('Expected output directory');
mkdirSync(output, { recursive: true });
import { launch, openPage } from './headless.mjs';
import assert from 'node:assert/strict';
const { browser, context } = await launch({ width: 800, height: 450 });
try {
  const { page, errors } = await openPage(
    context,
    '?capture&intro=0&loc=marine-drive&q=balanced&traffic=0&car=Fortuner&hour=14',
    {
      transform: (file, src) =>
        file === 'src/main.js'
          ? src.replace(
              'if (unified) career=createCareer({',
              'if (unified) career=createCareer(window.testCareer={updateCamera,'
            )
          : src,
    }
  );
  await page.waitForFunction(() => window.__step, null, { timeout: 120000 });
  const ids = await page.evaluate(async () => {
    const T = await import('three'),
      { A, loadHi } = await import('/src/core/assets.js'),
      { vehicleVariants, vehicleType } = await import('/src/vehicles/catalog.js');
    const scene = new T.Scene(),
      cam = new T.OrthographicCamera(-2.8, 2.8, 1.68, -1.68, 0.01, 30),
      r = new T.WebGLRenderer({ antialias: true });
    r.setSize(500, 300);
    r.setClearColor(0x999999);
    scene.add(new T.HemisphereLight(0xffffff, 0xaaa7a4, 2.35));
    const light = new T.DirectionalLight(0xfff4db, 1.65);
    scene.add(light);
    const c = document.createElement('canvas');
    c.width = 2000;
    c.height = 1800;
    const ctx = c.getContext('2d');
    const g = __game,
      pose = { x: g.car.x, y: g.car.y, z: g.car.z, yaw: g.car.yaw };
    window.reviewCar = async (id, hi) => {
      if (hi) await loadHi(id);
      const car = testCareer.replace(id, pose);
      if (['Alto', 'Baleno', 'Swift', 'Ertiga', 'Creta', 'Brezza', 'Scorpio', 'Fortuner', 'Innova'].includes(id)) {
        if (
          car.wheels.length !== 4 ||
          car.wheels.some((w) => !w.mesh.children.some((mesh) => mesh.name.endsWith('_plain_cap')))
        )
          throw Error(id + ' wheel cap missing or detached');
      }
      const root = new T.Group();
      scene.add(root);
      root.add(car.model);
      for (const w of car.wheels) root.add(w.pivot);
      root.updateMatrixWorld(true);
      let n = 0;
      function snap(camera) {
        light.position.copy(camera.position);
        light.position.y += 3;
        r.render(scene, camera);
        ctx.drawImage(r.domElement, (n % 4) * 500, Math.floor(n / 4) * 300);
        n++;
      }
      function view(deg, up, zoom = 1, target = new T.Vector3(0, car.dims.H * 0.5, 0)) {
        const a = (deg * Math.PI) / 180;
        cam.position.set(Math.sin(a) * 8, up, Math.cos(a) * 8).add(target);
        cam.lookAt(target);
        cam.zoom = zoom;
        cam.updateProjectionMatrix();
        snap(cam);
      }
      for (let i = 0; i < 12; i++) view(i * 30, i % 3 === 0 ? 0 : i % 2 === 0 ? 3 : -0.65);
      for (const a of [40, 220]) view(a, 10, 0.84);
      for (const a of [0, 180]) view(a, 0.1, 1.94);
      for (const side of [-1, 1]) {
        const wheel = car.wheels.find((w) => (w.front || car.type === 'auto') && w.pivot.position.x * side > 0);
        view(90 * side, 0, 5.2, wheel.pivot.position);
      }
      for (const d of car.doors.values()) {
        d.request('inspection', true);
        for (let i = 0; i < 90; i++) d.step(1 / 60);
      }
      for (const a of [-115, 115, -55, 55]) view(a, 2, 0.91);
      for (const d of car.doors.values()) {
        d.request('inspection', false);
        for (let i = 0; i < 90; i++) d.step(1 / 60);
      }
      car.interior?.update(20, 0);
      const eye = car.interior?.eye;
      const camera = new T.PerspectiveCamera(69, 5 / 3, 0.025, 10);
      for (const angle of [0, 0.85]) {
        camera.position.set(
          eye?.side ?? car.driver.position.x,
          eye?.height ?? car.dims.H * 0.79,
          eye?.ahead ??
            (car.detailed && !['Innova', 'Ertiga'].includes(id) ? car.driver.position.z : car.dims.L * 0.055)
        );
        camera.lookAt(camera.position.clone().add(new T.Vector3(angle, -0.36, 1)));
        snap(camera);
      }
      root.removeFromParent();
      car.body.add(car.model);
      for (const w of car.wheels) car.chassis.add(w.pivot);
      return c.toDataURL('image/jpeg', 0.96).split(',')[1];
    };
    return [...new Set([...vehicleVariants(),'Auto','Erick'])].filter((id) => vehicleType(id) !== 'bike' && A.veh[id]);
  });
  for (const id of ids) {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(id)) continue;
    const data = await page.evaluate(
      ([id, hi]) => window.reviewCar(id, hi),
      [id, process.argv.includes('--high')]
    );
    writeFileSync(join(output, id + '.jpg'), Buffer.from(data, 'base64'));
    console.log(id);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
