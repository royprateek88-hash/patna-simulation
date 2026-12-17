// Builds the story cast's bodies, assets/models/story/*.glb, from the crowd models (ar.jethin, CC BY 4.0):
//   node tools/assets/make-story-cast.mjs
// Only the textures change: every body keeps its source's mesh, rig and skinning, so the source's baked clips
// (assets/anims/crowd-motion.bin.gz) and face-atlas landmarks apply unchanged. The crowd still draws the plain
// sources, so each story body is recoloured enough not to read as a passer-by's twin.
//   raghu       hero.glb's recipe (man_pattern body, man_plain face) with a crimson shirt instead of slate blue
//   mamaji      man_kurta: cream kurta-pyjama, salt-and-pepper hair, a greyer moustache in his own face tile
//   girl        woman_saree: the print re-dyed rani pink and gold (her face is never shown)
//   pickpocket  man_tshirt: the printed tee dyed charcoal, the jeans a near-black rinse
//   autoDriver  man_plain: the red hoodie dyed auto-wallah khaki
//   hawker      man_kurta2: the red kurta faded to a dusty indigo
// The teen is the crowd's teen.glb as it is (not part of the free-roam roster).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CROWD = path.join(ROOT, 'assets/models/crowd');
const OUT = path.join(ROOT, 'assets/models/story');
fs.mkdirSync(OUT, { recursive: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(), 'draco3d.encoder': await draco3d.createEncoderModule(),
});
const read = (name) => io.read(path.join(CROWD, name + '.glb'));
const tex = (doc, name) => doc.getRoot().listTextures().find((t) => t.getName() === name);
const raw = async (t) => { const { data, info } = await sharp(Buffer.from(t.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height }; };
const encode = (img, quality, alpha = false) => {
  const s = sharp(img.data, { raw: { width: img.w, height: img.h, channels: 4 } });
  return (alpha ? s : s.removeAlpha()).webp({ quality, alphaQuality: 90 }).toBuffer();
};
const T = 1024 / 3;   // the crowd atlas is a grid of 341 px material tiles (3 x 3, or 3 x 2 on the short ones)
const inTile = (x, y, c, r) => x >= c * T && x < (c + 1) * T && y >= r * T && y < (r + 1) * T;
const lum = (d, i) => (d[i] + d[i + 1] + d[i + 2]) / 765;
const sat = (d, i) => { const hi = Math.max(d[i], d[i + 1], d[i + 2]), lo = Math.min(d[i], d[i + 1], d[i + 2]); return hi ? (hi - lo) / hi : 0; };
const clamp = (v) => Math.max(0, Math.min(255, v));
const smooth = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const rgb = (hex) => [hex >> 16 & 255, hex >> 8 & 255, hex & 255];

// Re-dye cloth: pixels picked by `pick` take colour `to`, keeping their own shading relative to the mean
// luminance of the picked set (folds, seams and weave survive; the hue is replaced).
function dye(img, pick, to, { contrast = 1, lift = 0 } = {}) {
  let sum = 0, n = 0;
  for (let i = 0, p = 0; p < img.w * img.h; p++, i += 4) if (pick(p % img.w, (p / img.w) | 0, img.data, i)) { sum += lum(img.data, i); n++; }
  const mean = sum / Math.max(n, 1);
  for (let i = 0, p = 0; p < img.w * img.h; p++, i += 4) {
    const w = pick(p % img.w, (p / img.w) | 0, img.data, i);
    if (!w) continue;
    const shade = Math.pow(lum(img.data, i) / mean, contrast) + lift;
    for (let k = 0; k < 3; k++) img.data[i + k] = clamp(img.data[i + k] * (1 - w) + to[k] * shade * w);
  }
  return n;
}

// Dark hair and beard strands toward salt-and-pepper grey: a strand's darkness sets how far it lifts, and a
// per-pixel hash leaves some strands dark (greying is never uniform at fifty).
function grey(img, pick, amount = .75) {
  for (let i = 0, p = 0; p < img.w * img.h; p++, i += 4) {
    const x = p % img.w, y = (p / img.w) | 0, w = pick(x, y, img.data, i);
    if (!w) continue;
    const l = lum(img.data, i), hair = (1 - smooth(l, .2, .36)) * (1 - smooth(sat(img.data, i), .3, .55));
    const salt = ((x * 73856093 ^ y * 19349663) >>> 0) % 100 < 62 ? 1 : .35;
    const k = hair * amount * salt * w, g = 118 + l * 150;
    for (let c = 0; c < 3; c++) img.data[i + c] = clamp(img.data[i + c] * (1 - k) + (g + (c === 2 ? 4 : 0)) * k);
  }
}

async function save(doc, name, images) {
  for (const [t, img, q, alpha] of images) t.setImage(await encode(img, q, alpha));
  const file = path.join(OUT, name + '.glb');
  fs.writeFileSync(file, await io.writeBinary(doc));
  console.log(name + '.glb', fs.statSync(file).size, 'bytes');
}

// ---------- raghu: the hero recipe (tools/assets/make-hero.mjs) with his own shirt ----------
async function raghu() {
  const SHIRT = rgb(0x8c1d2a);   // crimson cotton: the filmi hero's shirt
  const body = await read('man_pattern'), face = await read('man_plain');
  function skinMean(img, c, r, x0 = 0, x1 = 1, y0 = 0, y1 = 1) {
    const sum = [0, 0, 0]; let n = 0;
    for (let y = Math.floor((r + y0) * T); y < (r + y1) * T; y++) for (let x = Math.floor((c + x0) * T); x < (c + x1) * T; x++) {
      const i = (y * img.w + x) * 4, R = img.data[i], G = img.data[i + 1], B = img.data[i + 2];
      if (R > 90 && R > G * 1.08 && G > B * 1.05 && R - B > 30) { sum[0] += R; sum[1] += G; sum[2] += B; n++; }
    }
    return sum.map((s) => s / Math.max(n, 1));
  }
  const albedo = await raw(tex(body, 'Albedo')), normal = await raw(tex(body, 'Normal')), surface = await raw(tex(body, 'Surface'));
  const fAlbedo = await raw(tex(face, 'Albedo')), fNormal = await raw(tex(face, 'Normal'));
  const want = skinMean(albedo, 1, 0, .25, .75, .25, .75), have = skinMean(fAlbedo, 1, 0, .25, .75, .25, .75);
  const gain = want.map((v, k) => v / have[k]);
  for (let y = 0; y < albedo.h; y++) for (let x = 0; x < albedo.w; x++) {
    const i = (y * albedo.w + x) * 4;
    if (inTile(x, y, 1, 0)) {
      const j = (y * fAlbedo.w + x) * 4;
      const l = (fAlbedo.data[j] + fAlbedo.data[j + 1] + fAlbedo.data[j + 2]) / 765, mix = Math.min(1, Math.max(0, (l - .12) / .25));
      for (let k = 0; k < 3; k++) albedo.data[i + k] = Math.min(255, fAlbedo.data[j + k] * (1 + (gain[k] - 1) * mix));
      for (let k = 0; k < 3; k++) normal.data[i + k] = fNormal.data[j + k];
    } else if (inTile(x, y, 0, 2)) {
      const nz = normal.data[i + 2] / 255, ny = normal.data[i + 1] / 255;
      const shade = 0.78 + 0.22 * nz + (ny - .5) * .12 + ((x * 7 + y * 13) % 5 - 2) * .006;
      for (let k = 0; k < 3; k++) albedo.data[i + k] = Math.max(0, Math.min(255, SHIRT[k] * shade));
    } else if (inTile(x, y, 1, 1) || inTile(x, y, 2, 1)) {
      const R = albedo.data[i], B = albedo.data[i + 2], l = lum(albedo.data, i);
      if (inTile(x, y, 2, 1) && y > 1.5 * T && x < 2.8 * T && B >= R && l > .5) {
        for (let k = 0; k < 3; k++) albedo.data[i + k] = SHIRT[k] * (0.7 + 0.35 * l);
      } else if (l < .62) for (let k = 0; k < 3; k++) albedo.data[i + k] *= .82;
    }
    if (inTile(x, y, 0, 0)) surface.data[i + 1] = 170;
    if (inTile(x, y, 1, 0)) surface.data[i + 1] = 195;
    if (inTile(x, y, 0, 2)) surface.data[i + 1] = 225;
  }
  for (const m of body.getRoot().listMaterials()) m.setRoughnessFactor(1).setMetallicFactor(0);
  await save(body, 'raghu', [[tex(body, 'Albedo'), albedo, 90], [tex(body, 'Normal'), normal, 92], [tex(body, 'Surface'), surface, 90]]);
}

// ---------- mamaji: man_kurta, a cream kurta and greying hair ----------
async function mamaji() {
  const doc = await read('man_kurta');
  const albedo = await raw(tex(doc, 'Albedo')), hair = await raw(tex(doc, 'haircut_baseColor'));
  // the kurta and pyjama fill the second row's cloth tiles (brown, low luminance); leather sandals are darker
  dye(albedo, (x, y, d, i) => (inTile(x, y, 1, 1) || inTile(x, y, 2, 1)) && lum(d, i) > .1 ? smooth(lum(d, i), .1, .16) : 0,
    rgb(0xe4d9c0), { contrast: .8 });
  // scalp hair and beard in the head tile; the separate haircut cards
  grey(albedo, (x, y) => inTile(x, y, 1, 0) ? 1 : 0, .7);
  grey(hair, () => 1, .62);
  await save(doc, 'mamaji', [[tex(doc, 'Albedo'), albedo, 90], [tex(doc, 'haircut_baseColor'), hair, 90, true]]);

  // His painted face comes from the pedestrian face atlas (assets/pedestrians/faces.webp, the man_kurta tile).
  // A copy of only that tile, with the moustache, brows and hairline greyed, rides at the same atlas
  // coordinates in an otherwise flat image (the portrait shader samples by atlas pixel, 1254 px square).
  const atlas = await sharp(path.join(ROOT, 'assets/pedestrians/faces.webp')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const img = { data: atlas.data, w: atlas.info.width, h: atlas.info.height };
  const [ex, ey, half, lipY] = [882, 850, 42, 933];   // landmarks.man_kurta in src/pedestrians/portraits.js
  const X0 = ex - 130, X1 = ex + 130, Y0 = ey - 120, Y1 = ey + 175;
  const out = { data: Buffer.alloc(img.w * img.h * 4), w: img.w, h: img.h };
  for (let i = 0; i < out.data.length; i += 4) { out.data[i] = out.data[i + 1] = out.data[i + 2] = 128; out.data[i + 3] = 255; }
  for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
    const i = (y * img.w + x) * 4;
    for (let k = 0; k < 4; k++) out.data[i + k] = img.data[i + k];
  }
  grey(out, (x, y) => {
    if (x < X0 || x >= X1 || y < Y0 || y >= Y1) return 0;
    const py = (y - ey) / (lipY - ey), px = (x - ex) / half;
    // keep the eyes themselves (lashes and irises are dark too)
    const eye = Math.hypot((Math.abs(px) - 1) / .55, py / .22) < 1;
    return eye ? 0 : py < -.25 || py > .35 ? 1 : .5;
  }, .55);
  const file = path.join(OUT, 'mamaji-face.webp');
  fs.writeFileSync(file, await encode(out, 88));
  console.log('mamaji-face.webp', fs.statSync(file).size, 'bytes');
}

// ---------- girl: woman_saree re-dyed ----------
async function girl() {
  const doc = await read('woman_saree');
  const outfit = await raw(tex(doc, 'outfit_baseColor'));
  // the print: teal ground -> rani pink, rust motifs -> marigold gold
  // (both masks from the undyed print: the pink ground would otherwise read as motif for the second dye)
  const d0 = Buffer.from(outfit.data), motif = (x, y) => { const i = (y * outfit.w + x) * 4; return smooth(d0[i] - d0[i + 2], 25, 70); };
  dye(outfit, (x, y) => 1 - motif(x, y), rgb(0xa8205e), { contrast: .9, lift: .05 });
  dye(outfit, (x, y) => motif(x, y) * .85, rgb(0xc99a45), { contrast: .8 });
  await save(doc, 'girl', [[tex(doc, 'outfit_baseColor'), outfit, 90]]);
}

// ---------- pickpocket: man_tshirt in dark clothes ----------
async function pickpocket() {
  const doc = await read('man_tshirt');
  const albedo = await raw(tex(doc, 'Albedo')), normal = await raw(tex(doc, 'Normal'));
  const TEE = rgb(0x2b2c2f);
  for (let y = 0; y < albedo.h; y++) for (let x = 0; x < albedo.w; x++) {
    const i = (y * albedo.w + x) * 4;
    if (inTile(x, y, 0, 2)) {
      // the print goes; folds and seams come back from the normal map, as on the hero's shirt
      const nz = normal.data[i + 2] / 255, ny = normal.data[i + 1] / 255;
      const shade = 0.8 + 0.25 * nz + (ny - .5) * .14 + ((x * 7 + y * 13) % 5 - 2) * .008;
      for (let k = 0; k < 3; k++) albedo.data[i + k] = clamp(TEE[k] * shade);
    } else if (inTile(x, y, 1, 1) || (inTile(x, y, 2, 1) && y < 1.5 * T && x < 2.8 * T)) {
      // jeans: a near-black rinse
      for (let k = 0; k < 3; k++) albedo.data[i + k] *= .5;
    }
  }
  await save(doc, 'pickpocket', [[tex(doc, 'Albedo'), albedo, 90]]);
}

// ---------- autoDriver: man_plain, khaki ----------
async function autoDriver() {
  const doc = await read('man_plain');
  const top = await raw(tex(doc, 'outfit_top_baseColor'));
  dye(top, (x, y, d, i) => smooth(d[i] - d[i + 2], 25, 60), rgb(0x9a8758), { contrast: .85 });
  await save(doc, 'autoDriver', [[tex(doc, 'outfit_top_baseColor'), top, 90]]);
}

// ---------- hawker: man_kurta2, a faded indigo kurta ----------
async function hawker() {
  const doc = await read('man_kurta2');
  const albedo = await raw(tex(doc, 'Albedo'));
  dye(albedo, (x, y, d, i) => inTile(x, y, 0, 2) ? smooth(d[i] - d[i + 2], 30, 70) : 0, rgb(0x46587a), { contrast: .9 });
  await save(doc, 'hawker', [[tex(doc, 'Albedo'), albedo, 90]]);
}

const only = process.argv.slice(2);
for (const [name, make] of Object.entries({ raghu, mamaji, girl, pickpocket, autoDriver, hawker })) {
  if (!only.length || only.includes(name)) await make();
}
