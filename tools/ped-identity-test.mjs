// A pedestrian must look like the same person at every level of detail: skinned avatar, instanced body, card.
// What is drawn is read back from the render buffers (not from the person), so a tier that picks another
// template or palette, draws somebody twice, or drops them for a frame fails here.
// Usage: node tools/ped-identity-test.mjs [quality ...]   PED_SHOTS=dir saves the same people drawn by each tier.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch, openPage } from './headless.mjs';

const qualities = process.argv.slice(2).length ? process.argv.slice(2) : ['low', 'balanced', 'high', 'ultra'];
const shots = process.env.PED_SHOTS;
if (shots) fs.mkdirSync(shots, { recursive: true });
const { browser, context } = await launch({ width: 1280, height: 720 });

// In the page: who is drawn, and as what, from the buffers the renderer consumes.
function install() {
  const g = window.__game, { crowd } = g, { pool, cards } = crowd;
  const hex = (c) => c.getHexString();
  const at = (array, n) => array[n * 16 + 12].toFixed(2) + ',' + array[n * 16 + 14].toFixed(2);
  const key = (p) => Math.fround(p.x).toFixed(2) + ',' + Math.fround(p.z).toFixed(2);
  const Color = crowd.umbCanopy.instanceColor && pool.far ? pool.far.tint.constructor : cards.tintOf(0, null).constructor;
  window.drawn = () => {
    const out = new Map(), add = (k, tier, id, palette) => { if (!out.has(k)) out.set(k, []); out.get(k).push({ tier, id, palette }); };
    for (const p of pool.active) if (p.av?.root.parent) {
      const { r, g: gg, b } = p.av.wardrobe ? p.av.wardrobe.material.color : new Color(), base = p.av.wardrobeBase?.color || new Color();
      add(key(p), 'avatar', pool.templates.indexOf(p.av.tpl), hex(new Color(r / base.r, gg / base.g, b / base.b)));
    }
    if (pool.far) pool.far.sets.forEach((set, id) => {
      const cloth = set.parts?.find((part) => part.wardrobe), body = set.parts?.[0];
      for (let n = 0; n < (body?.mesh.count || 0); n++) add(at(body.mesh.instanceMatrix.array, n), 'far', id, hex(cloth ? new Color().fromArray(cloth.mesh.instanceColor.array, n * 3) : new Color()));
    });
    for (let n = 0; n < cards.mesh.count; n++) {
      const id = cards.cells.array[n * 2 + 1], tint = new Color().fromArray(cards.tint.array, n * 3), base = new Color(pool.templates[id].palettes?.[0] || 0xffffff);
      const wardrobe = pool.templates[id].palettes?.[0];
      add(at(cards.mesh.instanceMatrix.array, n), 'card', id, hex(wardrobe ? new Color(tint.r * base.r, tint.g * base.g, tint.b * base.b) : new Color()));
    }
    return out;
  };
  window.personKey = key;
  // Compare this frame with the first time each person was drawn.
  window.seen = new Map(); window.faults = []; window.handovers = {};
  window.watch = (frame) => {
    const now = drawn(), cam = g.camera.position, frustum = pool.lod.frustum, sphere = pool.lod.sphere.clone();
    const keys = new Map(); for (const p of crowd.people) keys.set(key(p), (keys.get(key(p)) || 0) + 1);
    for (const p of crowd.people) {
      if (keys.get(key(p)) > 1) continue;   // two people on one spot cannot be told apart in the buffers
      const list = now.get(key(p)) || [], dist = Math.hypot(p.x - cam.x, p.z - cam.z);
      sphere.center.set(p.x, p.y + .9, p.z); sphere.radius = .3;
      const visible = dist < 140 && frustum.intersectsSphere(sphere), before = seen.get(p);
      if (list.length > 1) faults.push([frame, 'drawn twice', list]);
      if (!list.length) { if (visible) faults.push([frame, 'not drawn', dist.toFixed(1), p.mode, p.fall || 0]); seen.delete(p); continue; }
      if (!visible) { seen.delete(p); continue; }   // out of view anything may change
      const { tier, id, palette } = list[0];
      const tintOff = before && [0, 2, 4].some((i) => Math.abs(parseInt(before.palette.slice(i, i + 2), 16) - parseInt(palette.slice(i, i + 2), 16)) > 2);
      if (before && (before.id !== id || tintOff)) faults.push([frame, 'became somebody else', pool.templates[before.id].name + ' ' + before.palette + ' ' + before.tier, pool.templates[id].name + ' ' + palette + ' ' + tier, dist.toFixed(1)]);
      if (before && before.tier !== tier) { const k = before.tier + '>' + tier; handovers[k] = (handovers[k] || 0) + 1; }
      seen.set(p, { tier, id, palette });
    }
  };
}

const report = {};
try {
  for (const q of qualities) {
    const { page, errors } = await openPage(context, `index.html?capture&start=drive&map=compact&car=Fortuner&q=${q}&live=0&mode=custom&time=day&traffic=0&z=-850`);
    await page.waitForFunction('window.__step', null, { timeout: 120000 });
    await page.evaluate(install);
    const result = await page.evaluate(() => {
      const g = __game, { car, camera, crowd } = g;
      const tick = (draw) => __step(1 / 60, [], false) ?? (draw && g.draw());
      for (let i = 0; i < 30; i++) tick(i === 29);
      // Drive a camera along the promenade and back, turning, so people cross every range both ways.
      const place = camera.position.clone(), update = crowd.update;
      crowd.update = function (dt, focus, c, ...rest) {
        camera.position.copy(place); camera.position.y = 3.2;
        camera.lookAt(place.x + Math.sin(window.turn) * 10, 2.4, place.z + Math.cos(window.turn) * 10); camera.updateMatrixWorld();
        return update.call(this, dt, focus, c, ...rest);
      };
      let near = 0;
      for (let i = 0; i < 900; i++) {
        const k = i / 900;
        place.x = 15; place.z = -850 + 95 * Math.sin(k * Math.PI * 2); window.turn = .25 * Math.sin(k * 25);
        car.x = 5; car.z = place.z; car.vx = car.vz = car.speed = 0; car.rigid = null;
        if (i === 450) { const p = crowd.people.filter((q) => q.av && q.mode === 'stand' && Math.hypot(q.x - place.x, q.z - place.z) < 25)[0]; if (p) crowd.hit(p, p.x - 1, p.z, 4); }
        tick(i % 60 === 0); watch(i); near = Math.max(near, crowd.pool.active.size);
      }
      crowd.update = update;
      return { faults: faults.slice(0, 12), count: faults.length, handovers, avatars: near, atlas: [crowd.cards.target.width, crowd.cards.target.height], atlasMB: +(crowd.cards.bytes() / 1e6).toFixed(1),
        bakeMs: Math.round(crowd.cards.stats.ms), cast: crowd.people.filter((p) => p.visualTpl != null).length, people: crowd.people.length };
    });
    const { faults, ...rest } = result;
    report[q] = rest; console.log(q, JSON.stringify(rest)); for (const f of faults) console.log('  ', JSON.stringify(f));
    assert.equal(result.count, 0, q + ': a pedestrian changed, doubled or vanished');
    assert.ok(result.handovers['avatar>card'] && result.handovers['card>avatar'] || result.handovers['far>card'] && result.handovers['card>far'], q + ': no hand-over happened');
    assert.ok(result.cast > 50, q + ': cast missing');

    // Late cast: people on screen keep their look, and are dressed only once out of view.
    const late = await page.evaluate(() => {
      const { crowd } = __game, { pool } = crowd;
      seen.clear(); faults.length = 0;
      for (const p of crowd.people) if (p.visualTpl != null && !p.exDriver) { if (p.av) pool.release(p); p.vat = false; p.visualTpl = undefined; p.palette = undefined; p.dressed = false; }
      pool.farPeople.clear();
      const ready = crowd.cards.isReady; crowd.cards.isReady = () => false;   // the cast's rows are not baked yet
      const has = crowd.cards.has; crowd.cards.has = (id) => ready.call(crowd.cards, id);
      for (let i = 0; i < 10; i++) __step(1 / 60, [], false);
      crowd.cards.isReady = ready;
      watch(0);
      const held = [...seen.keys()];
      for (const p of crowd.people) crowd.dress(p);   // what startup does when the download ends
      for (let i = 1; i < 60; i++) { __step(1 / 60, [], false); watch(i); }
      crowd.cards.has = has;
      return { faults: faults.slice(0, 8), onScreen: held.length, kept: held.filter((p) => p.visualTpl == null).length, dressed: crowd.people.filter((p) => p.visualTpl != null).length };
    });
    console.log('   late cast', JSON.stringify(late));
    assert.deepEqual(late.faults, []);
    assert.ok(late.onScreen > 3 && late.dressed > 50);

    if (shots && (q === 'low' || q === 'high')) {
      const images = await page.evaluate((q) => {
        const g = __game, { crowd, camera } = g, { pool } = crowd, out = {};
        const n = pool.templates.length, tiers = pool.far ? ['avatar', 'far', 'card'] : ['avatar', 'card'];
        // the canvas keeps the coverage alpha of cut-out edges at low quality: flatten it as the page does
        const flat = document.createElement('canvas'), pen = flat.getContext('2d'); flat.width = g.renderer.domElement.width; flat.height = g.renderer.domElement.height;
        const still = () => { pen.fillStyle = '#000'; pen.fillRect(0, 0, flat.width, flat.height); pen.drawImage(g.renderer.domElement, 0, 0); return flat.toDataURL('image/png'); };
        const people = crowd.people, c0 = { x: 15, z: -600 }, y = g.world.heightAt(15, -600);
        for (const p of [...pool.active]) pool.release(p);
        const draw = (tier, list, yaw, moving) => {
          for (const p of list) { p.yaw = yaw; p.animSpeed = moving ? 1.2 : 0; p.mode = moving ? 'walk' : 'stand'; p.phase = .56; }
          crowd.people = list; pool.budgetMs = 1e9; pool.limit = 99; pool.farPose = tier === 'far' ? 0 : 1e4;
          if (tier === 'far') for (let i = 0; i < 400 && !list.every((p) => pool.far.sets[p.visualTpl]?.ready); i++) { pool.far.begin(); for (const p of list) pool.far.add(p, 0); pool.far.bake(50); }
          for (let i = 0; i < (tier === 'avatar' ? 12 : 2); i++) pool.update(list, c0.x, c0.z, 1 / 60, tier === 'card' ? 0 : 200, () => true, () => y, false, camera);
          crowd.write(camera); g.draw();
        };
        const list = [];
        for (let set = 0; set * 9 < n; set++) {
          list.length = 0;
          for (let i = 0; i < 9 && set * 9 + i < n; i++) {
            const id = set * 9 + i, tpl = pool.templates[id];
            list.push({ x: c0.x - 4 + i, z: c0.z + 11, y, s: 1, ph: .3, phase: .56, tempo: 1, act: 'idle', idle: 'idle', gait: 'walk', tpl: id, visualTpl: id, palette: tpl.palettes?.[tpl.palettes.length - 1], path: [], hp: 3, v: 1 });
          }
          camera.position.set(c0.x, y + 1.5, c0.z); camera.up.set(0, 1, 0); camera.lookAt(c0.x, y + .95, c0.z + 11); camera.fov = 30; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
          g.setSceneryFocus({ x: c0.x, y, z: c0.z + 8 });
          for (const [view, yaw, moving] of [['front', Math.PI, false], ['back', 0, false], ['side', Math.PI / 2, true]]) for (const tier of tiers) {
            draw(tier, list, yaw, moving);
            out[`${q}-set${set}-${view}-${tier}`] = still();
          }
        }
        crowd.people = people;
        return out;
      }, q);
      for (const [name, url] of Object.entries(images)) fs.writeFileSync(`${shots}/${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
    }
    assert.deepEqual(errors, [], q + ': page errors');
    await page.close();
  }
  console.log('PASS', qualities.join(' '));
} finally { await browser.close(); }
