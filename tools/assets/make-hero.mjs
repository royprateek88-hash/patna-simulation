// Builds the player's avatar, assets/models/crowd/hero.glb, from two of the crowd models (same base mesh and
// atlas layout, both by ar.jethin, CC BY 4.0):
//   node tools/assets/make-hero.mjs
// Body, rig and skinning are man_pattern's (so his baked clips, gaits and sole fit apply unchanged). The head
// tile of the atlas (face, groomed beard, short neat hair) comes from man_plain, tone-matched to the body's
// skin; the printed shirt becomes a plain fitted shirt; the jeans are taken a shade darker; skin and hair get
// a satin roughness instead of the fully matte crowd value.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CROWD = path.join(ROOT, 'assets/models/crowd');
const SHIRT = [0x2b, 0x3f, 0x5c];   // deep slate-blue cotton
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(), 'draco3d.encoder': await draco3d.createEncoderModule(),
});
const body = await io.read(path.join(CROWD, 'man_pattern.glb'));
const face = await io.read(path.join(CROWD, 'man_plain.glb'));
const tex = (doc, name) => doc.getRoot().listTextures().find((t) => t.getName() === name);
const raw = async (t) => { const { data, info } = await sharp(Buffer.from(t.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height }; };
const T = 1024 / 3;   // the atlas is a 3 x 3 grid of material tiles
const inTile = (x, y, c, r) => x >= c * T && x < (c + 1) * T && y >= r * T && y < (r + 1) * T;

// tone statistics of the skin in a tile region (mean RGB of skin-coloured pixels)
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
    // the face tile: man_plain's, skin tone pulled to this body (dark hair and beard barely move)
    const j = (y * fAlbedo.w + x) * 4;
    const lum = (fAlbedo.data[j] + fAlbedo.data[j + 1] + fAlbedo.data[j + 2]) / 765, mix = Math.min(1, Math.max(0, (lum - .12) / .25));
    for (let k = 0; k < 3; k++) albedo.data[i + k] = Math.min(255, fAlbedo.data[j + k] * (1 + (gain[k] - 1) * mix));
    for (let k = 0; k < 3; k++) normal.data[i + k] = fNormal.data[j + k];
  } else if (inTile(x, y, 0, 2)) {
    // the shirt tile: solid cloth, folds and seams kept from the normal map, a faint weave
    const nz = normal.data[i + 2] / 255, ny = normal.data[i + 1] / 255;
    const shade = 0.78 + 0.22 * nz + (ny - .5) * .12 + ((x * 7 + y * 13) % 5 - 2) * .006;
    for (let k = 0; k < 3; k++) albedo.data[i + k] = Math.max(0, Math.min(255, SHIRT[k] * shade));
  } else if (inTile(x, y, 1, 1) || inTile(x, y, 2, 1)) {
    // jeans (and the shoes on the second tile): a rinse darker; white soles left alone
    const R = albedo.data[i], G = albedo.data[i + 1], B = albedo.data[i + 2], lum = (R + G + B) / 765;
    if (inTile(x, y, 2, 1) && y > 1.5 * T && x < 2.8 * T && B >= R && lum > .5) {
      // the shirt's yoke, collar band and cuffs (light blue panels): the same cloth as the shirt
      for (let k = 0; k < 3; k++) albedo.data[i + k] = SHIRT[k] * (0.7 + 0.35 * lum);
    } else if (lum < .62) for (let k = 0; k < 3; k++) albedo.data[i + k] *= .82;
  }
  // roughness (G): skin and hair satin, the eyes stay as they are, cloth stays matte
  if (inTile(x, y, 0, 0)) surface.data[i + 1] = 170;
  if (inTile(x, y, 1, 0)) surface.data[i + 1] = 195;
  if (inTile(x, y, 0, 2)) surface.data[i + 1] = 225;
}

const encode = (img, quality) => sharp(img.data, { raw: { width: img.w, height: img.h, channels: 4 } }).removeAlpha().webp({ quality }).toBuffer();
tex(body, 'Albedo').setImage(await encode(albedo, 90));
tex(body, 'Normal').setImage(await encode(normal, 92));
tex(body, 'Surface').setImage(await encode(surface, 90));
for (const m of body.getRoot().listMaterials()) m.setRoughnessFactor(1).setMetallicFactor(0);
fs.writeFileSync(path.join(CROWD, 'hero.glb'), await io.writeBinary(body));
console.log('hero.glb', fs.statSync(path.join(CROWD, 'hero.glb')).size, 'bytes; skin gain', gain.map((g) => g.toFixed(2)).join(' '));
