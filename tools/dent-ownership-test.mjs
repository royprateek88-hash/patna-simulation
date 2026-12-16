// Who owns a dented panel. Copies share uv and index with the cached model, so
// this follows them through repair, several cars at once, a car disposed half
// way, a traffic wreck handed to the player and a car change, and checks that
// shape, GPU buffers and the picture of an untouched car survive.
//   node tools/dent-ownership-test.mjs [Swift] [other car]
import { launch, openPage } from './headless.mjs';
const [car = 'Swift', other = 'Alto'] = process.argv.slice(2);
const { browser, context } = await launch({ width: 640, height: 360 });
let failed = 0;
try {
  const { page, errors } = await openPage(context, `index.html?capture&start=drive&map=compact&car=${car}&q=high&live=0&mode=custom&time=day&traffic=0&z=-850`);
  await page.waitForFunction('window.__step', null, { timeout: 240000 });
  const rows = await page.evaluate(async (other) => {
    const g = __game,
      c = g.car,
      D = await import('./src/vehicles/damage.js'),
      { PlayerVehicle } = await import('./src/gameplay/player.js'),
      { loadHi } = await import('./src/core/assets.js'),
      rows = [],
      check = (name, ok, detail = '') => rows.push([name, !!ok, String(detail)]);
    await loadHi(other);
    const gl = g.renderer.getContext();
    let live = 0;
    const create = gl.createBuffer.bind(gl),
      remove = gl.deleteBuffer.bind(gl);
    gl.createBuffer = () => (live++, create());
    gl.deleteBuffer = (b) => (b && live--, remove(b));
    const f = { x: Math.sin(c.yaw), z: Math.cos(c.yaw) };
    const make = (k, side, variant = c.variant, options = {}) => {
      const v = new PlayerVehicle(g.scene, 'suv', variant, options);
      Object.assign(v, { x: c.x + f.x * k + f.z * side, z: c.z + f.z * k - f.x * side, y: c.y, yaw: c.yaw });
      v.groundVisuals(g.world, true);
      v.render(0, 0);
      return v;
    };
    const ends = { front: 1, rear: -1 };
    const strike = (v, end = 'front', k = 15, side = 0) => {
      const s = ends[end], L = (v.dims.L / 2) * s;
      D.queueDent(v, { x: v.x + f.x * L + f.z * side, y: v.y + 0.6, z: v.z + f.z * L - f.x * side }, { x: -f.x * s, y: 0, z: -f.z * s }, k, 1, side ? 'pole' : 'blunt');
    };
    const meshes = (v) => { const out = []; v.body.traverse((m) => m.isMesh && out.push(m)); return out; };
    const snap = (v) => meshes(v).filter((m) => v.damage?.has(m)).map((m) => [m.name, m.geometry.attributes.position.array.slice(), m.geometry.attributes.normal?.array.slice()]);
    const plates = (v) => meshes(v).filter((m) => /^plate_/.test(m.name)).flatMap((m) => [...m.position.toArray(), m.rotation.z]);
    const off = (a, b) => {
      if (a.length !== b.length || !a.length) return Infinity;
      let worst = 0;
      a.forEach(([name, P, N], k) => {
        if (name !== b[k][0]) worst = Infinity;
        P.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - b[k][1][i]))));
        N?.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - b[k][2][i]))));
      });
      return worst;
    };
    let worst = 0;
    const run = (cars, stop = 4000) => {
      let n = 0;
      while (n < stop && cars.some((v) => D.dentsPending(v))) {
        D.flushDents(g.camera.position);
        worst = Math.max(worst, D.dentClock.ms);
        g.draw();
        n++;
      }
      return n;
    };
    const picture = (v) => {
      g.camera.position.set(v.x + f.x * 4.5 + f.z * 2.5, v.y + 1.5, v.z + f.z * 4.5 - f.x * 2.5);
      g.camera.lookAt(v.x, v.y + 0.6, v.z);
      g.camera.updateMatrixWorld();
      g.draw();
      const px = new Uint8Array(640 * 360 * 4);
      gl.readPixels(0, 0, 640, 360, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px;
    };
    const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++; return n; };

    const witness = make(14, 0);
    picture(witness);
    const clean = picture(witness),
      still = differ(clean, picture(witness));
    // The expected shape, each car alone.
    const alone = make(0, 8);
    strike(alone); strike(alone, 'front', 12, 0.4); D.syncDents(alone); run([alone]);
    const want = snap(alone), wantPlates = plates(alone);

    // Five cars hit in one tick, two models.
    const pile = [0, 1, 2, 3].map((k) => make(0, 12 + k * 3)), odd = make(0, 26, other);
    for (const v of [...pile, odd]) { strike(v); if (v !== odd) strike(v, 'front', 12, 0.4); D.syncDents(v); }
    worst = 0;
    const frames = run([...pile, odd]);
    check('five cars at once have the shape of one', pile.every((v) => off(want, snap(v)) < 1e-4), pile.map((v) => off(want, snap(v)).toExponential(1)) + ` in ${frames} frames, worst ${worst.toFixed(2)} ms`);
    check('no panel is shared by two wrecks', new Set(pile.flatMap((v) => [...v.damage.keys()].map((m) => m.geometry))).size === pile.reduce((n, v) => n + v.damage.size, 0));

    // Disposed half way. The survivors and the untouched car keep their buffers.
    const gone = make(0, 30);
    strike(gone); D.syncDents(gone);
    D.flushDents(g.camera.position); g.draw(); D.flushDents(g.camera.position); g.draw();
    const midway = D.dentsPending(gone);
    gone.dispose();
    check('disposed half way leaves the queue', midway && !D.dentsPending(gone));
    for (const v of pile.slice(1)) v.dispose();
    odd.dispose();
    for (let i = 0; i < 4; i++) { D.flushDents(g.camera.position); g.draw(); }
    check('survivor keeps its dent', off(want, snap(pile[0])) < 1e-4);
    D.repair(pile[0]);
    check('repair gives back every cached panel', meshes(pile[0]).every((m) => !m.geometry.attributes.crush));
    pile[0].group.visible = alone.group.visible = false;   // they stood in the picture
    let changed = differ(clean, picture(witness));
    check('untouched car of the same model draws the same', changed <= still + 20, `${changed} px changed, ${still} between two plain draws`);

    // A wreck whose driver gets out: the traffic model hands its panels over.
    const shown = make(0, 34, c.variant, { traffic: true }), v = { panelHits: null };
    strike(shown); strike(shown, 'front', 12, 0.4);
    v.panelHits = shown.panelHits; shown.panelHits = null;
    D.syncDents(shown, v); run([shown]);
    const before = snap(shown), taken = make(0, 34, c.variant);
    taken.panelHits = v.panelHits;
    const handed = D.handDents(shown, taken);
    D.syncDents(taken);
    check('wreck changes hands in the same frame', handed && !D.dentsPending(taken), `${before.length} panels, ${taken.damage?.size} handed`);
    check('handed panels keep their shape', off(before, snap(taken)) < 1e-6 && Math.max(...plates(taken).map((x, i) => Math.abs(x - wantPlates[i]))) < 1e-4, off(before, snap(taken)));
    check('traffic model is whole again', !shown.damage.size && meshes(shown).every((m) => !m.geometry.attributes.crush));
    strike(taken, 'rear'); D.syncDents(taken); run([taken]);
    strike(alone, 'rear'); D.syncDents(alone); run([alone]);
    check('a later hit lands the same on a handed wreck', off(snap(alone), snap(taken)) < 1e-4, off(snap(alone), snap(taken)));
    // Half made: refused, and worked out again.
    v.panelHits = null; D.syncDents(shown, v);
    strike(shown); v.panelHits = shown.panelHits; shown.panelHits = null;
    D.syncDents(shown, v); D.flushDents(g.camera.position); g.draw();
    const late = make(0, 38); late.panelHits = v.panelHits;
    check('half made dent is not handed over', D.dentsPending(shown) && !D.handDents(shown, late));
    D.syncDents(late); run([late, shown]);
    check('both models end up alike', off(snap(shown), snap(late)) < 1e-4, off(snap(shown), snap(late)));

    // R during a dent: whole again, nothing arrives later. The player's car
    // stands on its springs, so it is compared with itself.
    const crash = () => { strike(c); strike(c, 'front', 12, 0.4); D.syncDents(c); run([c]); return snap(c); };
    D.repair(c);
    const first = crash();
    D.repair(c); strike(c); D.syncDents(c); D.flushDents(g.camera.position); g.draw(); D.flushDents(g.camera.position);
    D.repair(c);
    for (let i = 0; i < 30; i++) { D.flushDents(g.camera.position); g.draw(); }
    check('reset half way leaves no dent', !c.damage.size && !c.hitCount && !c.headBroken);
    const next = off(first, crash());
    check('the next crash is clean', next < 1e-4, next);
    D.repair(c);

    for (const x of [alone, shown, taken, late, pile[0]]) x.dispose();
    // Buffers and geometries after many cars come, crash and go.
    const round = (variant) => { const x = make(0, 8, variant); strike(x); strike(x, 'rear'); D.syncDents(x); run([x], 3 + Math.floor(Math.random() * 30)); x.dispose(); g.draw(); };
    for (let i = 0; i < 15; i++) round(i & 1 ? other : c.variant);
    const at = [live, g.renderer.info.memory.geometries];
    for (let i = 0; i < 30; i++) round(i & 1 ? other : c.variant);
    const to = [live, g.renderer.info.memory.geometries];
    // A dent cut short may stock one more pooled copy, never one per crash.
    check('30 cars crashed and disposed leak nothing', to[1] - at[1] < 30 && to[0] - at[0] < 90, `buffers ${at[0]}->${to[0]}, geometries ${at[1]}->${to[1]}`);
    changed = differ(clean, picture(witness));
    check('untouched car still draws the same', changed <= still + 20, `${changed} px`);
    check('no GL error', gl.getError() === 0);
    return rows;
  }, other);
  for (const [name, ok, detail] of rows) {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ': ' + detail : ''}`);
    if (!ok) failed++;
  }
  if (errors.length) failed++, console.log('FAIL page errors', errors);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
