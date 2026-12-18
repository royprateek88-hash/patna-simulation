// Build the reusable, two-metre concrete lane divider shown in the IRL references.
// Output: assets/models/road/JerseyBarrier.glb (yellow/black and white/black variants).
// Run from the repository root: node tools/assets/build-jersey-barrier.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco, textureCompress } from '@gltf-transform/functions';

const require = createRequire(import.meta.url);
const draco3d = require('draco3dgltf');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'assets/models/road/JerseyBarrier.glb');

const LENGTH = 2.0;
const WIDTH = 0.62;
// Convex Jersey profile, metres; base has a short foot and tapered crash face.
const PROFILE = [
  [-0.40, 0.00], [-0.43, 0.05], [-0.43, 0.14], [-0.34, 0.20],
  [-0.25, 0.53], [-0.21, 0.81], [-0.17, 0.94], [0.17, 0.94],
  [0.21, 0.81], [0.25, 0.53], [0.34, 0.20], [0.43, 0.14],
  [0.43, 0.05], [0.40, 0.00],
].map(([x, y]) => [x * (WIDTH / 0.86), y]).reverse();

function makeTexture(accent) {
  // Four bold paint bands per 2 m module, with lightly worn concrete and paint.
  const colors = [accent, '#101114', accent, '#101114'];
  const bands = colors.map((color, i) => {
    const x = i * 128;
    const wear = Array.from({ length: 16 }, (_, n) => {
      const sx = x + ((n * 47 + i * 19) % 128);
      const sy = (n * 71 + i * 37) % 256;
      const w = 2 + (n % 5);
      return `<rect x="${sx}" y="${sy}" width="${w}" height="${1 + n % 3}" fill="#d6d0c4" opacity="${n % 3 === 0 ? '.18' : '.08'}"/>`;
    }).join('');
    return `<rect x="${x}" width="128" height="256" fill="${color}"/>${wear}`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="256"><rect width="512" height="256" fill="#b9b6ad"/>${bands}<path d="M0 8H512M0 248H512" stroke="#e0ddd5" stroke-opacity=".18" stroke-width="6"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

function geometryArrays() {
  const position = [], normal = [], uv = [], indices = [];
  const perimeter = PROFILE.reduce((sum, a, i) => {
    const b = PROFILE[(i + 1) % PROFILE.length];
    return sum + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }, 0);
  const addFace = (points, texcoords, n) => {
    const base = position.length / 3;
    for (let i = 0; i < points.length; i++) {
      position.push(...points[i]); normal.push(...n); uv.push(...texcoords[i]);
    }
    for (let i = 1; i < points.length - 1; i++) indices.push(base, base + i, base + i + 1);
  };

  let run = 0;
  for (let i = 0; i < PROFILE.length; i++) {
    const a = PROFILE[i], b = PROFILE[(i + 1) % PROFILE.length];
    const edge = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Side quads run the full module length. UV.u follows the alternating paint bands.
    const nx = b[1] - a[1], ny = a[0] - b[0], mag = Math.hypot(nx, ny) || 1;
    addFace(
      [[a[0], a[1], -LENGTH / 2], [b[0], b[1], -LENGTH / 2], [b[0], b[1], LENGTH / 2], [a[0], a[1], LENGTH / 2]],
      [[0, run / perimeter], [0, (run + edge) / perimeter], [1, (run + edge) / perimeter], [1, run / perimeter]],
      [nx / mag, ny / mag, 0],
    );
    run += edge;
  }
  const center = PROFILE.reduce((p, v) => [p[0] + v[0] / PROFILE.length, p[1] + v[1] / PROFILE.length], [0, 0]);
  // End caps are concrete-colored by sampling the edge of the paint atlas.
  for (const [z, sign] of [[-LENGTH / 2, -1], [LENGTH / 2, 1]]) {
    for (let i = 0; i < PROFILE.length; i++) {
      const a = PROFILE[i], b = PROFILE[(i + 1) % PROFILE.length];
      addFace(
        [[center[0], center[1], z], [a[0], a[1], z], [b[0], b[1], z]],
        [[0, 0.5], [0, 0], [0, 1]],
        [0, 0, sign],
      );
    }
  }
  return { position: new Float32Array(position), normal: new Float32Array(normal), uv: new Float32Array(uv), indices: new Uint16Array(indices) };
}

const doc = new Document();
const buffer = doc.createBuffer('jersey_barrier');
const scene = doc.createScene('JerseyBarrier');
const arrays = geometryArrays();
const meshFor = (name, material) => {
  const prim = doc.createPrimitive()
    .setMaterial(material)
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(arrays.position).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(arrays.normal).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(arrays.uv).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(arrays.indices).setBuffer(buffer));
  return doc.createMesh(name).addPrimitive(prim);
};

for (const variant of [
  { name: 'YellowBlack', accent: '#f2c400' },
  { name: 'WhiteBlack', accent: '#e9e8e2' },
]) {
  const image = await makeTexture(variant.accent);
  const texture = doc.createTexture(`paint_${variant.name}`).setImage(new Uint8Array(image)).setMimeType('image/png');
  const material = doc.createMaterial(`paint_${variant.name}`)
    .setBaseColorTexture(texture).setBaseColorFactor([1, 1, 1, 1])
    .setMetallicFactor(0).setRoughnessFactor(0.94);
  const node = doc.createNode(`JerseyBarrier_${variant.name}`).setMesh(meshFor(`JerseyBarrier_${variant.name}`, material));
  node.setExtras({ length: LENGTH, width: WIDTH, height: 0.94, variant: variant.name });
  scene.addChild(node);
}

await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 88 }),
  draco({ method: 'edgebreaker', quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const bytes = await io.writeBinary(doc);
fs.writeFileSync(OUT, bytes);
console.log(`Built ${path.relative(ROOT, OUT)} (${(bytes.byteLength / 1024).toFixed(1)} KB)`);
console.log(`Module: ${LENGTH} m long, ${WIDTH} m wide, 0.94 m high; yellow/black + white/black paint nodes.`);
