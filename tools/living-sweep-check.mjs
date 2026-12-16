import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
const { browser, context } = await launch({ width: 960, height: 540 });
try {
  const { page, errors } = await openPage(context, '?capture&intro=0&simSeed=77&q=balanced&loc=marine-drive');
  await page.waitForFunction(() => window.__step, null, { timeout: 180000 });
  const result = await page.evaluate(async () => {
    const { sweepFraction } = await import('/src/vehicles/sweep.js');
    const { NearField } = await import('/src/realmap/ground-detail.js');
    const check = (v, msg) => {
      if (!v) throw Error(msg);
    };
    const v = (x, y = 0) => ({
      x,
      y,
      z: 0,
      yaw: 0,
      lane: 0,
      s: 0,
      type: 'bike',
      dims: { W: 0.65, L: 2, H: 1.2 },
      wr: 0.32,
      roll: 0,
    });
    const a = v(0),
      b = v(2);
    const fraction = sweepFraction(a, b, 4, 0);
    check(Math.abs(fraction - (2 - 0.65 * 0.92) / 4) < 0.0001, 'side contact');
    a.crush = { left: 0.1, right: 0, front: 0, rear: 0 };
    check(Math.abs(sweepFraction(a, b, 4, 0) - fraction - 0.025) < 0.0001, 'crushed side contact');
    delete a.crush;
    check(sweepFraction(a, v(2, 5), 4, 0) === 1, 'bridge false positive');
    check(sweepFraction(a, b, -4, 0) === 1, 'moving away');
    b.yaw = 0.65;
    check(sweepFraction(a, b, 4, 0) < fraction, 'rotated');
    b.yaw = 0;
    const t = Object.create(Object.getPrototypeOf(__game.traffic));
    let count = 0,
      queries = 0;
    Object.assign(t, {
      paths: [],
      near() {
        queries++;
        return [a, b];
      },
      reindex() {},
      living: {
        env: {},
        contact() {
          count++;
        },
        recover() {
          return false;
        },
      },
    });
    a.wreck = { vx: 42, vz: 0, t: 0, w: 0 };
    t.wreckStep(a, 0.1, a);
    check(count === 1 && b.wreck?.vx > 0, 'tunnel or duplicate contact');
    const stopped = v(15);
    stopped.wreck = { vx: 0, vz: 0, w: 0, t: 5 };
    const before = queries;
    t.wreckStep(stopped, 1 / 60, a);
    check(queries === before, 'sleeper did work');
    stopped.wreck.vx = 3;
    t.wreckStep(stopped, 1 / 60, a);
    check(queries > before && stopped.x > 15, 'missed wake');
    const sample = (x, z) => [x, z, 1, 0];
    const field = new NearField(sample),
      reference = new NearField(sample);
    let cells = 0;
    for (const [x, z, n] of [
      [0, 0, 20000],
      [1, 0, 900],
      [-2, 3, 900],
      [4, 5, 22],
      [10, 12, 20000],
      [10, 12, 20000],
      [500, 0, 20000],
    ]) {
      if (x === 10) for (const f of [field, reference]) f.invalidate(-4, -4, 6, 6);
      reference.cursor = 0;
      const a = field.update(x, z, n),
        b = reference.update(x, z, n);
      check(a === b && field.data.every((v, i) => v === reference.data[i]), 'ground cache mismatch');
      cells += a;
    }
    return { fraction, count, cells };
  });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}
