import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 800, height: 450 });
try {
  const junction = process.argv.includes('--junction');
  const { page, errors } = await openPage(
    context,
    '?capture&start=drive&intro=0&traffic=48&q=low' + (junction ? '&loc=patna-junction' : '')
  );
  await page.waitForFunction(() => window.__step, null, { timeout: 120000 });
  const report = await page.evaluate(async (high) => {
    const { A, loadHi, hasHighModel } = await import('/src/core/assets.js');
    const { issuePlate, plateLabel, vehiclePlate, assignPlates, plateBatch } =
      await import('/src/vehicles/registration.js');
    const T = await import('three');
    const { bikes } = await import('/src/vehicles/bike-specs.js');
    const models = [
      'Fortuner',
      'Swift',
      'Creta',
      'Brezza',
      'Thar',
      'Roxx',
      'Scorpio',
      'ScorpioS11',
      'Baleno',
      'Bolero',
      'Innova',
      'Alto',
      'Ertiga',
      'Auto',
      'Erick',
      'Bus',
      'Truck',
      'Motorbike_02',
    ];
    const ids = new Set();
    const inspect = (src, faces, id) => {
      const copy = src.clone(true);
      const binding = assignPlates(copy, id);
      binding.set(id);
      const labels = [];
      copy.traverse((o) => {
        if (o.material?.userData.registration) labels.push(o.material.userData.registration);
      });
      if (labels.length < faces || labels.some((t) => t !== plateLabel(id)))
        throw Error('Missing or mismatched plate ' + src.name);
      binding.dispose();
    };
    for (const name of models) {
      const v = A.veh[name],
        faces = ['Bus', 'Motorbike_02'].includes(name) ? 1 : 2;
      const id = issuePlate();
      inspect(v.node, faces, id);
      if (!v.parts.some((p) => p.mat.userData.registration)) throw Error('Batched plate lost ' + name);
      if (high && hasHighModel(name)) {
        await loadHi(name);
        inspect(v.hi, faces, id);
      }
    }
    for (const id of Object.keys(bikes)) inspect(A.veh[id].closeBike(), 2, issuePlate());
    const { car, traffic, police, world } = __game;
    car.setDriven(true);
    car.render(0, 1);
    if (!car.plateLamp?.emissiveIntensity) throw Error('Rear lamp');
    for (let i = 0; i < 60; i++) __step(1 / 60, [], i % 10 === 9);
    police.createUnit();
    police.createUnit();
    const fleet = [
      car,
      ...traffic.vehicles,
      ...police.units.map((u) => u.model),
      ...world.parked.filter((v) => v.variant),
    ];
    for (const v of fleet) {
      if (!Number.isInteger(v.plateId) || ids.has(v.plateId))
        throw Error('Bad registration ' + v.variant + ' ' + v.plateId);
      ids.add(v.plateId);
    }
    for (const [v, m] of traffic.details) if (v.plateId !== m.plateId) throw Error('Detail mismatch');
    const target =
      traffic.vehicles.find((v) => v.active && v.type === 'suv') || traffic.vehicles.find((v) => v.type === 'suv');
    const original = target.plateId;
    const taken = __game.interactions.promote(target);
    if (taken.plateId !== original || target.plateId === original)
      throw Error('Takeover duplicated or changed ID');
    for (const [mesh, side] of [
      ['plate_front', 'front'],
      ['plate_rear', 'rear'],
    ]) {
      const face = taken.body.getObjectByName(mesh);
      if (face && face.material.userData.registration !== plateLabel(original))
        throw Error(side + ' mismatched ID');
    }
    const row = world.parked.filter((v) => v.key?.startsWith('junction:parking:'));
    if (row.length) {
      const taxi = row.find((v) => v.variant === 'Swift') || row[0];
      const id = taxi.plateId;
      const adopted = __game.interactions.adopt(taxi);
      if (!id || adopted.plateId !== id) throw Error('Adopted car changed registration');
    }
    const bay = () => ({ parked: true, key: 'junction:parking:4' });
    if (vehiclePlate(bay()) !== vehiclePlate(bay())) throw Error('Lost parking identity');
    // Compare pixels from a live instance batch, including a slot reorder and
    // a transfer to the detailed mesh. Metadata alone cannot catch GPU errors.
    const r = new T.WebGLRenderer({ preserveDrawingBuffer: true });
    r.setSize(500, 240);
    const camera = new T.OrthographicCamera(-0.25, 0.25, 0.12, -0.12, 0.01, 5);
    camera.position.z = 1;
    const scene = new T.Scene();
    scene.add(new T.AmbientLight(0xffffff, 3));
    const face = A.veh.Fortuner.node.getObjectByName('plate_front');
    const mesh = new T.InstancedMesh(face.geometry, face.material, 2);
    const vehicles = [{ variant: 'Fortuner' }, { variant: 'Fortuner' }];
    const attr = plateBatch(mesh, vehicles);
    scene.add(mesh);
    const matrix = new T.Matrix4();
    mesh.setMatrixAt(0, matrix.makeTranslation(0, 0.06, 0));
    mesh.setMatrixAt(1, matrix.makeTranslation(0, -0.06, 0));
    const capture = () => {
      r.render(scene, camera);
      const canvas = document.createElement('canvas');
      canvas.width = 500;
      canvas.height = 120;
      const ctx = canvas.getContext('2d');
      return [0, 120].map((y) => {
        ctx.drawImage(r.domElement, 0, -y);
        return canvas.toDataURL();
      });
    };
    const [a, b] = capture();
    if (a === b) throw Error('Identical rendered plates');
    attr.setX(0, vehicles[1].plateId);
    attr.setX(1, vehicles[0].plateId);
    attr.needsUpdate = true;
    const [c, d] = capture();
    if (c !== b || d !== a) throw Error('Plate did not follow the vehicle');
    scene.remove(mesh);
    const single = face.clone();
    single.position.set(0, 0.06, 0);
    const binding = assignPlates(single, vehicles[0].plateId);
    binding.set(vehicles[0].plateId);
    scene.add(single);
    if (capture()[0] !== a) throw Error('Transfer changed printed ID');
    binding.set(vehicles[1].plateId);
    if (capture()[0] !== b) throw Error('Pooled mesh retained ID');
    binding.dispose();
    r.dispose();
    return {
      stationParking: row.length,
      taken: target.variant,
      count: models.length + Object.keys(bikes).length,
      distinct: ids.size,
      police: police.units.length,
      highModels: high ? models.filter(hasHighModel).length : 0,
      examples: vehicles.map((v) => plateLabel(v.plateId)),
      a,
      b,
    };
  }, process.argv.includes('--high'));
  const { a, b, ...summary } = report;
  if (process.env.PLATE_DIR) {
    const fs = await import('node:fs');
    for (const [i, png] of [a, b].entries())
      fs.writeFileSync(process.env.PLATE_DIR + '/ps-' + i + '.png', Buffer.from(png.split(',')[1], 'base64'));
  }
  console.log(summary, errors);
  assert.deepEqual(errors, []);
  assert.ok(report.distinct > 2);
  if (junction) assert.ok(report.stationParking > 1);
} finally {
  await browser.close();
}
