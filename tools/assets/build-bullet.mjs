// Procedurally builds assets/models/bikes/Bullet350.glb (both detailed close-up meshes and far_* traffic LOD meshes).
// Run from repo root: node tools/assets/build-bullet.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco, textureCompress } from '@gltf-transform/functions';

const require = createRequire(import.meta.url);
const draco3d = require('draco3dgltf');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_PATH = path.join(ROOT, 'assets/models/bikes/Bullet350.glb');

// ---------------------------------------------------------------------------
// Classic Indian Bullet 350 dimensions (metres, +Y up, +Z front, +X left)
// Aligned with src/vehicles/bike-specs.js Classic350 entry for seamless rider/pillion fit.
// ---------------------------------------------------------------------------
const SPEC = {
  base: 1.39,             // wheelbase (m)
  frontZ: 0.695,          // front axle Z
  rearZ: -0.695,          // rear axle Z
  frontR: 0.331,          // 19" wheel outer radius (3.25-19 ribbed tyre)
  rearR: 0.325,           // 18" wheel outer radius (3.50-18 tyre)
  forkPivotZ: 0.455,      // steering neck pivot Z (commuter_fork)
  hipY: 0.892,            // rider hip mount height
  bar: [0.334, 1.079, 0.206],   // grip centers [x, y, z]
  ankle: [0.216, 0.394, 0.018], // rider ankle target [x, y, z]
};

// ---------------------------------------------------------------------------
// Procedural PBR textures via sharp (SVG / raw buffers -> PNG -> WebP)
// ---------------------------------------------------------------------------
async function makeTextures() {
  // 1. Tank pinstripe + winged "BULLET" crest (alphaMask RGBA, 512x256)
  // SVG Y=0 is top; UV v=1 is top (standard glTF V-up / Three.js flipY=false -> v=0 is top in sharp image!).
  // We map UV v=0 at top of flank and v=1 at bottom so SVG renders right-side up.
  const tankDecalSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="512" height="256" viewBox="0 0 512 256">
      <path d="M 38 148 C 38 74, 140 34, 300 36 C 418 38, 474 78, 474 126 C 474 176, 388 214, 242 216 C 118 218, 38 190, 38 148 Z"
            fill="none" stroke="#e8bd63" stroke-width="5.5" stroke-linejoin="round"/>
      <path d="M 52 146 C 52 82, 148 48, 298 50 C 402 52, 458 86, 458 126 C 458 168, 378 200, 242 202 C 128 204, 52 180, 52 146 Z"
            fill="none" stroke="#f6dd92" stroke-width="2.5" stroke-linejoin="round"/>
      <ellipse cx="268" cy="126" rx="96" ry="26" fill="#18120c" opacity="0.78"/>
      <path d="M 162 120 L 210 120 L 204 127 L 170 127 Z M 166 130 L 212 130 L 207 136 L 176 136 Z
               M 374 120 L 326 120 L 332 127 L 366 127 Z M 370 130 L 324 130 L 329 136 L 360 136 Z"
            fill="#ecc770"/>
      <rect x="204" y="109" width="128" height="34" rx="15" fill="#20170f" stroke="#f2cf7a" stroke-width="3"/>
      <text x="268" y="133" text-anchor="middle" font-family="Georgia, serif" font-weight="bold" font-size="22" letter-spacing="3" fill="#ffe194">BULLET</text>
    </svg>`;
  const tankDecal = await sharp(Buffer.from(tankDecalSvg)).png().toBuffer();

  // 2. Twin analogue clocks dial face (256x128)
  const dialSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="256" height="128" viewBox="0 0 256 128">
      <rect width="256" height="128" fill="#121417"/>
      <circle cx="64" cy="64" r="58" fill="#14171c" stroke="#c8cdd2" stroke-width="4"/>
      <circle cx="64" cy="64" r="50" fill="none" stroke="#e9e4d4" stroke-width="1.5" stroke-dasharray="3 5"/>
      <path d="M 28 96 A 46 46 0 1 1 100 96" fill="none" stroke="#ede6cf" stroke-width="2.5"/>
      <rect x="48" y="82" width="32" height="11" rx="2" fill="#25282c" stroke="#7d8288" stroke-width="1"/>
      <text x="64" y="90" text-anchor="middle" font-family="monospace" font-size="8" fill="#e8e4d8">04829</text>
      <text x="64" y="45" text-anchor="middle" font-family="sans-serif" font-size="8" fill="#cfc9b6">KM/H</text>
      <line x1="64" y1="64" x2="36" y2="86" stroke="#ff532b" stroke-width="3" stroke-linecap="round"/>
      <circle cx="64" cy="64" r="5" fill="#d0d4d8"/>
      <circle cx="192" cy="64" r="54" fill="#14171c" stroke="#c8cdd2" stroke-width="4"/>
      <path d="M 158 56 A 38 38 0 0 1 226 56" fill="none" stroke="#ede6cf" stroke-width="2.5"/>
      <text x="164" y="72" font-family="sans-serif" font-weight="bold" font-size="12" fill="#ef6b4a">-</text>
      <text x="192" y="44" text-anchor="middle" font-family="sans-serif" font-weight="bold" font-size="10" fill="#ede6cf">0</text>
      <text x="216" y="72" font-family="sans-serif" font-weight="bold" font-size="12" fill="#7ce092">+</text>
      <line x1="192" y1="68" x2="196" y2="34" stroke="#f7f2e0" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="192" cy="68" r="4" fill="#d0d4d8"/>
      <circle cx="176" cy="92" r="5" fill="#2cc84a"/>
      <circle cx="208" cy="92" r="5" fill="#3a8cff"/>
    </svg>`;
  const dialFace = await sharp(Buffer.from(dialSvg)).png().toBuffer();

  // 3. Fluted 7" round headlamp lens optics (256x256)
  const headLines = Array.from({ length: 24 }, (_, i) => {
    const x = i * 10.67;
    return `<rect x="${x}" y="0" width="3" height="256" fill="#222a33" opacity="0.28"/>
            <rect x="${x + 4}" y="0" width="2" height="256" fill="#ffffff" opacity="0.45"/>`;
  }).join('');
  const headSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
      <defs>
        <radialGradient id="hg" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#fffdf0"/>
          <stop offset="16%" stop-color="#fff7d4"/>
          <stop offset="28%" stop-color="#69747d"/>
          <stop offset="48%" stop-color="#f2efe0"/>
          <stop offset="72%" stop-color="#98a5b2"/>
          <stop offset="90%" stop-color="#53606e"/>
          <stop offset="100%" stop-color="#bac5cc"/>
        </radialGradient>
      </defs>
      <rect width="256" height="256" fill="url(#hg)"/>
      <circle cx="128" cy="128" r="118" fill="none" stroke="#ffffff" stroke-opacity="0.4" stroke-width="4"/>
      <circle cx="128" cy="128" r="82" fill="none" stroke="#424c57" stroke-opacity="0.45" stroke-width="3"/>
      ${headLines}
    </svg>`;
  const headlampLens = await sharp(Buffer.from(headSvg)).png().toBuffer();

  // 4. Seat leather color & normal map (256x256) - ribbed tuck-and-roll grain
  const W = 256, H = 256;
  const seatCol = Buffer.alloc(W * H * 3);
  const seatNor = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    const ribPhase = (v * 14) % 1;
    const stitch = Math.abs(ribPhase - 0.5) > 0.44 ? -1 : 0;
    const dRib = stitch ? (ribPhase > 0.5 ? -0.55 : 0.55) : Math.cos(ribPhase * Math.PI) * 0.24;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      const grain = Math.sin(x * 0.91 + Math.cos(y * 0.73) * 2.1) * Math.cos(y * 1.13 + x * 0.37);
      const base = 34 + (stitch ? -12 : 6 * Math.sin(ribPhase * Math.PI)) + grain * 4.5;
      seatCol[i] = Math.max(12, Math.min(62, Math.round(base * 1.06)));
      seatCol[i + 1] = Math.max(10, Math.min(56, Math.round(base * 0.96)));
      seatCol[i + 2] = Math.max(10, Math.min(52, Math.round(base * 0.90)));
      const nx = Math.max(-1, Math.min(1, grain * 0.14));
      const ny = Math.max(-1, Math.min(1, dRib + grain * 0.14));
      const nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));
      seatNor[i] = Math.round((nx * 0.5 + 0.5) * 255);
      seatNor[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      seatNor[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    }
  }
  const seatColor = await sharp(seatCol, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  const seatNormal = await sharp(seatNor, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();

  // 5. Vintage ribbed tyre tread albedo & normal map (256x256)
  const tyreCol = Buffer.alloc(W * H * 3);
  const tyreNor = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    const crown = Math.max(0, 1 - Math.abs(v - 0.5) / 0.28);
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const i = (y * W + x) * 3;
      const rib = (Math.abs(v - 0.5) < 0.018 || Math.abs(v - 0.41) < 0.015 || Math.abs(v - 0.59) < 0.015) ? 1 : 0;
      const sipeCoord = (u * 36 + Math.abs(v - 0.5) * 14) % 1;
      const sipe = (Math.abs(v - 0.5) > 0.10 && Math.abs(v - 0.5) < 0.26 && sipeCoord < 0.22) ? 1 : 0;
      const groove = Math.max(rib, sipe);
      const val = Math.round(28 - groove * 13 + (1 - crown) * 5);
      tyreCol[i] = val;
      tyreCol[i + 1] = val;
      tyreCol[i + 2] = Math.round(val * 1.04);
      const nx = sipe ? -0.35 : 0;
      const ny = rib ? (v > 0.5 ? 0.35 : -0.35) : 0;
      const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));
      tyreNor[i] = Math.round((nx * 0.5 + 0.5) * 255);
      tyreNor[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      tyreNor[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    }
  }
  const tyreColor = await sharp(tyreCol, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  const tyreNormal = await sharp(tyreNor, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();

  // 6. Blank Indian HSRP-ready number plate texture (256x128)
  const plateSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="256" height="128" viewBox="0 0 256 128">
      <rect width="256" height="128" rx="8" fill="#f3f3ee"/>
      <rect x="6" y="6" width="244" height="116" rx="6" fill="none" stroke="#22252a" stroke-width="4"/>
    </svg>`;
  const numberPlate = await sharp(Buffer.from(plateSvg)).png().toBuffer();

  return { tankDecal, dialFace, headlampLens, seatColor, seatNormal, tyreColor, tyreNormal, numberPlate };
}

// ---------------------------------------------------------------------------
// Geometry helpers (output non-indexed BufferGeometry with position/normal/uv)
// ---------------------------------------------------------------------------
function ensureUV(g) {
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const pos = g.attributes.position, nor = g.attributes.normal;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
      if (ax >= ay && ax >= az) { uv[i * 2] = z; uv[i * 2 + 1] = y; }
      else if (ay >= az) { uv[i * 2] = x; uv[i * 2 + 1] = z; }
      else { uv[i * 2] = x; uv[i * 2 + 1] = y; }
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  const flat = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(flat.attributes)) {
    if (!['position', 'normal', 'uv'].includes(k)) flat.deleteAttribute(k);
  }
  return flat;
}

function loftZ(sections, radialSegs = 18, uvMapper = null) {
  const pos = [], idx = [];
  const curve = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);
  for (let j = 0; j < sections.length; j++) {
    const { z, y, w, h, p = 0.58, crown = 1, belly = 1 } = sections[j];
    for (let i = 0; i < radialSegs; i++) {
      const a = (i * Math.PI * 2) / radialSegs;
      const cs = Math.cos(a), sn = Math.sin(a);
      const scaleY = sn >= 0 ? crown : belly;
      pos.push(w * curve(cs, p), y + h * scaleY * curve(sn, p), z);
      if (j > 0) {
        const k = j * radialSegs + i, b = j * radialSegs + ((i + 1) % radialSegs);
        idx.push(k - radialSegs, b - radialSegs, k, k, b - radialSegs, b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const flat = g.toNonIndexed();
  if (uvMapper) {
    const p = flat.attributes.position;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const [u, v] = uvMapper(p.getX(i), p.getY(i), p.getZ(i));
      uv[i * 2] = u; uv[i * 2 + 1] = v;
    }
    flat.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  return ensureUV(flat);
}

// Curved steel mudguard with rolled side valances centered on wheel (0, cy, cz)
function makeMudguard({ cy, cz, r, halfW, drop, aStart, aEnd, segArc, segProf }) {
  const prof = [];
  for (let j = 0; j <= segProf; j++) {
    const t = (j / segProf) * 2 - 1;
    const x = halfW * Math.sin(t * Math.PI * 0.5);
    const dr = -drop * (1 - Math.cos(t * Math.PI * 0.5)) + 0.008;
    prof.push([x, dr]);
  }
  const thickness = 0.003;
  const ring = [];
  for (let j = 0; j < prof.length; j++) ring.push([prof[j][0], prof[j][1]]);
  for (let j = prof.length - 1; j >= 0; j--) ring.push([prof[j][0] * 0.96, prof[j][1] - thickness]);
  const nProf = ring.length;
  const pos = [], idx = [];
  for (let i = 0; i <= segArc; i++) {
    const a = aStart + (aEnd - aStart) * (i / segArc);
    const ca = Math.cos(a), sa = Math.sin(a);
    const tipT = Math.min(i, segArc - i) / Math.max(1, segArc * 0.08);
    const wScale = Math.min(1, 0.72 + 0.28 * tipT);
    for (let j = 0; j < nProf; j++) {
      const [px, dr] = ring[j];
      const rad = r + dr;
      pos.push(px * wScale, cy + rad * sa, cz + rad * ca);
      if (i > 0) {
        const k = i * nProf + j, b = i * nProf + ((j + 1) % nProf);
        idx.push(k - nProf, b - nProf, k, k, b - nProf, b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return ensureUV(g);
}

// Rounded-corner rectangular plate extruded along Y
function makeRoundedPlate(w, d, h, bevelR = 0.018, segs = 2) {
  const hw = w / 2 - bevelR, hd = d / 2 - bevelR;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -d / 2);
  shape.lineTo(hw, -d / 2);
  shape.absarc(hw, -hd, bevelR, -Math.PI / 2, 0, false);
  shape.lineTo(w / 2, hd);
  shape.absarc(hw, hd, bevelR, 0, Math.PI / 2, false);
  shape.lineTo(-hw, d / 2);
  shape.absarc(-hw, hd, bevelR, Math.PI / 2, Math.PI, false);
  shape.lineTo(-w / 2, -hd);
  shape.absarc(-hw, -hd, bevelR, Math.PI, Math.PI * 1.5, false);
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: segs });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -h / 2, 0);
  return ensureUV(g);
}

function makeRod(a, b, rA, rB = rA, radial = 8, openEnded = false) {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
  const dir = end.clone().sub(start);
  const len = dir.length();
  if (len < 1e-5) return null;
  const g = new THREE.CylinderGeometry(rB, rA, len, radial, 1, openEnded);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5);
  return ensureUV(g);
}

function makePipe(pts, r, segs = 12, radial = 6, closed = false) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed);
  return ensureUV(new THREE.TubeGeometry(curve, segs, r, radial, closed));
}

function makeSpring(a, b, coilR, wireR, turns = 6, segs = 36, radial = 4) {
  const pA = new THREE.Vector3(...a), pB = new THREE.Vector3(...b);
  const axis = pB.clone().sub(pA), len = axis.length();
  const dir = axis.clone().normalize();
  const up = Math.abs(dir.x) < 0.8 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
  const u = new THREE.Vector3().crossVectors(dir, up).normalize();
  const v = new THREE.Vector3().crossVectors(dir, u).normalize();
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, ang = t * Math.PI * 2 * turns;
    pts.push(pA.clone().addScaledVector(dir, t * len)
      .addScaledVector(u, Math.cos(ang) * coilR)
      .addScaledVector(v, Math.sin(ang) * coilR));
  }
  return ensureUV(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), segs, wireR, radial, false));
}

function latheX(profile, segs = 22) {
  const pts = profile.map(([x, r]) => new THREE.Vector2(Math.max(0.0001, r), x));
  const g = new THREE.LatheGeometry(pts, segs);
  g.rotateZ(-Math.PI / 2);
  return ensureUV(g);
}

function latheZ(profile, segs = 22) {
  const pts = profile.map(([z, r]) => new THREE.Vector2(Math.max(0.0001, r), z));
  const g = new THREE.LatheGeometry(pts, segs);
  g.rotateX(Math.PI / 2);
  return ensureUV(g);
}

// ---------------------------------------------------------------------------
// Build Bullet 350 scene graph (near + far LODs)
// ---------------------------------------------------------------------------
function buildBulletParts(far = false) {
  const parts = new Map();
  const add = (part, mat, geo) => {
    if (!geo) return;
    if (!parts.has(part)) parts.set(part, new Map());
    const byMat = parts.get(part);
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat).push(ensureUV(geo));
  };
  const rod = (part, mat, a, b, rA, rB = rA, n = far ? 5 : 8) => add(part, mat, makeRod(a, b, rA, rB, n));
  const pipe = (part, mat, pts, r, segs = far ? 7 : 12, rad = far ? 4 : 6) => add(part, mat, makePipe(pts, r, segs, rad));
  const ellip = (part, mat, x, y, z, sx, sy, sz, wSeg = far ? 7 : 12, hSeg = far ? 5 : 8) => {
    add(part, mat, new THREE.SphereGeometry(1, wSeg, hSeg).scale(sx, sy, sz).translate(x, y, z));
  };
  const box = (part, mat, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    if (ry) g.rotateY(ry);
    if (rz) g.rotateZ(rz);
    add(part, mat, g.translate(x, y, z));
  };

  // =========================================================================
  // 1. WHEELS: wheel0 (19" front) & wheel1 (18" rear) — origin at wheel center!
  // =========================================================================
  for (const front of [true, false]) {
    const part = front ? 'wheel0' : 'wheel1';
    const outerR = front ? SPEC.frontR : SPEC.rearR;
    const width = front ? 0.045 : 0.054;
    const rimR = front ? 0.241 : 0.228;
    const rimHalfW = front ? 0.030 : 0.035;
    const segCirc = far ? 14 : 22;
    const segProf = far ? 6 : 8;

    // Lathed vintage tyre profile around X
    const tyrePts = [];
    for (let i = 0; i <= segProf; i++) {
      const t = i / segProf;
      const ang = (t - 0.5) * Math.PI * 1.18;
      const crownFlat = 1 - 0.05 * Math.cos(ang * 2);
      const r = rimR + (outerR - rimR) * Math.cos(ang) * crownFlat;
      const x = Math.sin(ang) * width * 1.02;
      tyrePts.push(new THREE.Vector2(r, x));
    }
    const tyreGeo = new THREE.LatheGeometry(tyrePts, segCirc);
    {
      const uv = tyreGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i));
    }
    tyreGeo.rotateZ(-Math.PI / 2);
    add(part, 'tyre_rubber', tyreGeo);

    // Chrome beaded steel rim
    const rimProfile = [
      [-rimHalfW, rimR + 0.008],
      [-rimHalfW * 0.5, rimR - 0.011],
      [rimHalfW * 0.5, rimR - 0.011],
      [rimHalfW, rimR + 0.008],
      [rimHalfW * 0.85, rimR - 0.005],
      [rimHalfW * 0.45, rimR - 0.017],
      [-rimHalfW * 0.45, rimR - 0.017],
      [-rimHalfW * 0.85, rimR - 0.005],
      [-rimHalfW, rimR + 0.008],
    ];
    add(part, 'chrome', latheX(rimProfile, segCirc));

    // Machined alloy hub & classic finned drum brake
    const hubLen = front ? 0.056 : 0.062;
    const hubR = 0.054;
    const hubProfile = [
      [-hubLen, 0.014],
      [-hubLen, hubR * 0.72],
      [-hubLen * 0.72, hubR * 0.96],
      [-hubLen * 0.54, hubR * 0.96],
      [-hubLen * 0.48, hubR * 0.62],
      [hubLen * 0.48, hubR * 0.62],
      [hubLen * 0.54, hubR * 0.96],
      [hubLen * 0.72, hubR * 0.96],
      [hubLen, hubR * 0.72],
      [hubLen, 0.014],
    ];
    add(part, 'alloy', latheX(hubProfile, far ? 10 : 16));

    // Large drum brake backing plate (front on +X, rear on -X)
    const drumSide = front ? 1 : -1;
    const drumR = front ? 0.102 : 0.094;
    const drumX = drumSide * (hubLen * 0.72);
    const drumW = 0.026;
    const drumProfile = [
      [drumX - drumSide * 0.006, 0.02],
      [drumX - drumSide * 0.006, drumR],
      [drumX + drumSide * drumW * 0.6, drumR],
      [drumX + drumSide * drumW, drumR * 0.86],
      [drumX + drumSide * drumW, 0.02],
    ];
    add(part, 'alloy', latheX(drumProfile, far ? 10 : 18));

    // Rear 42T sprocket on left (+X) side
    if (!front) {
      const sprX = 0.062;
      add(part, 'steel_dark', new THREE.CylinderGeometry(0.112, 0.112, 0.006, far ? 12 : 20).rotateZ(Math.PI / 2).translate(sprX, 0, 0));
      add(part, 'alloy', new THREE.CylinderGeometry(0.068, 0.068, 0.008, far ? 10 : 14).rotateZ(Math.PI / 2).translate(sprX, 0, 0));
    }

    // 36 cross-laced chrome wire spokes (3-sided wire keeps triangle count lean; 12 in far LOD)
    const nSpokes = far ? 12 : 36;
    const spokeR = far ? 0.0038 : 0.0021;
    const flangeR = hubR * 0.84;
    const rimAnchorR = rimR - 0.013;
    for (let k = 0; k < nSpokes; k++) {
      const a = (k * Math.PI * 2) / nSpokes;
      const side = k % 2 === 0 ? 1 : -1;
      const cross = (k % 4 < 2 ? 1 : -1) * 0.36;
      rod(
        part,
        'chrome',
        [side * (hubLen * 0.66), flangeR * Math.sin(a), flangeR * Math.cos(a)],
        [side * 0.005, rimAnchorR * Math.sin(a + cross), rimAnchorR * Math.cos(a + cross)],
        spokeR,
        spokeR,
        3,
      );
    }
  }

  // =========================================================================
  // 2. COWL (Iconic Bullet Cast-Aluminium Headlamp Nacelle / Casquette)
  // =========================================================================
  const headY = 0.950, headZ = 0.632;
  const cowlSections = [
    { z: 0.395, y: 0.960, w: 0.072, h: 0.068, p: 0.62, crown: 1.05, belly: 0.90 },
    { z: 0.455, y: 0.956, w: 0.104, h: 0.095, p: 0.58, crown: 1.08, belly: 0.95 },
    { z: 0.530, y: 0.954, w: 0.114, h: 0.108, p: 0.54, crown: 1.04, belly: 1.00 },
    { z: 0.602, y: 0.951, w: 0.110, h: 0.109, p: 0.51, crown: 1.02, belly: 1.00 },
    { z: 0.638, y: 0.950, w: 0.105, h: 0.105, p: 0.50, crown: 1.00, belly: 1.00 },
  ];
  add('cowl', 'primary', loftZ(cowlSections, far ? 10 : 18));
  ellip('cowl', 'primary', 0, 0.960, 0.395, 0.072, 0.068, 0.028, 8, 5);
  // Inner reflector backing plate behind headlamp lens so zero seam shows
  add('cowl', 'chrome', new THREE.CircleGeometry(0.102, far ? 12 : 20).translate(0, headY, headZ - 0.002));

  // Chrome 7" headlamp rim bezel + classic overhanging peaked eyebrow visor (properly at y=headY!)
  const bezelProfile = [
    [headZ - 0.012, 0.106],
    [headZ + 0.014, 0.108],
    [headZ + 0.022, 0.099],
    [headZ + 0.006, 0.094],
  ];
  add('cowl', 'chrome', latheZ(bezelProfile, far ? 14 : 24).translate(0, headY, 0));
  if (!far) {
    // Peaked eyebrow visor hood over TOP arc of bezel (+Y after rotateZ(PI))
    const visor = new THREE.CylinderGeometry(0.109, 0.114, 0.032, 16, 1, true, -Math.PI * 0.40, Math.PI * 0.80)
      .rotateX(Math.PI / 2)
      .rotateZ(Math.PI)
      .translate(0, headY + 0.002, headZ + 0.024);
    add('cowl', 'chrome', visor);
  }

  // Twin "Tiger Eye" pilot lamps protruding cleanly from upper casquette shoulders
  for (const s of [-1, 1]) {
    const px = s * 0.096, py = 1.034, pz = 0.622;
    const pod = latheZ([
      [pz - 0.036, 0.012],
      [pz + 0.006, 0.017],
      [pz + 0.022, 0.015],
    ], far ? 6 : 10).translate(px, py, 0);
    add('cowl', 'chrome', pod);
    ellip('cowl', 'glass_pilot', px, py, pz + 0.022, 0.012, 0.012, 0.010, far ? 5 : 8, far ? 4 : 6);
  }

  // Twin round chrome-ringed analogue clocks recessed into nacelle top deck
  const clockSpecs = [
    { x: -0.038, y: 1.060, z: 0.482, r: 0.035, u0: 0, u1: 0.5 },
    { x: 0.044, y: 1.058, z: 0.482, r: 0.025, u0: 0.5, u1: 1.0 },
  ];
  for (const cl of clockSpecs) {
    const bezel = new THREE.TorusGeometry(cl.r, 0.0045, far ? 4 : 6, far ? 10 : 18)
      .rotateX(Math.PI / 2 - 0.28)
      .translate(cl.x, cl.y, cl.z);
    add('cowl', 'chrome', bezel);
    const dial = new THREE.CircleGeometry(cl.r - 0.002, far ? 10 : 16);
    {
      const uv = dial.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, cl.u0 + uv.getX(i) * (cl.u1 - cl.u0), uv.getY(i));
    }
    dial.rotateX(-Math.PI / 2 - 0.28);
    dial.translate(cl.x, cl.y + 0.001, cl.z);
    add('cowl', 'dial_face', dial);
  }

  // =========================================================================
  // 3. HEAD (Round 7" Fluted Glass Headlamp Lens ONLY — shared near/far)
  // =========================================================================
  {
    const lens = new THREE.SphereGeometry(0.098, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.28)
      .rotateX(Math.PI / 2)
      .scale(1, 1, 0.34)
      .translate(0, headY, headZ + 0.010);
    const pos = lens.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = 0.5 + pos.getX(i) / 0.20;
      uv[i * 2 + 1] = 0.5 + (pos.getY(i) - headY) / 0.20;
    }
    lens.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    add('head', 'headlamp_glass_lens', lens);
  }

  // =========================================================================
  // 4. BARS (Telescopic Forks, Rubber Gaiters, Wide Handlebars, Mirrors, Front Indicators & Plate)
  // =========================================================================
  const [bx, by, bz] = SPEC.bar;
  box('bars', 'black_enamel', 0, 0.775, 0.486, 0.21, 0.024, 0.070, 0.34);
  rod('bars', 'black_enamel', [0, 0.77, SPEC.forkPivotZ], [0, 0.96, SPEC.forkPivotZ - 0.018], 0.021, 0.021);
  for (const s of [-1, 1]) {
    rod('bars', 'alloy', [s * 0.048, 1.035, 0.425], [s * 0.056, 1.078, 0.405], 0.016, 0.015, 6);
  }

  for (const s of [-1, 1]) {
    const fx = s * 0.094;
    // Lower polished alloy fork slider
    rod('bars', 'alloy', [fx, SPEC.frontR, SPEC.frontZ], [fx, 0.635, 0.585], 0.027, 0.026, far ? 6 : 10);
    ellip('bars', 'alloy', fx, SPEC.frontR, SPEC.frontZ, 0.024, 0.028, 0.028, 6, 5);
    rod('bars', 'chrome', [s * 0.088, SPEC.frontR, SPEC.frontZ], [s * 0.114, SPEC.frontR, SPEC.frontZ], 0.013, 0.013, 6);
    // Upper chrome stanchion
    rod('bars', 'chrome', [fx, 0.635, 0.585], [fx, 0.87, 0.502], 0.019, 0.019, far ? 6 : 8);

    // Iconic Black Rubber Fork Gaiters (concertina bellows)
    {
      const gA = new THREE.Vector3(fx, 0.638, 0.584);
      const gB = new THREE.Vector3(fx, 0.785, 0.532);
      const dir = gB.clone().sub(gA), len = dir.length();
      const rings = far ? 4 : 8;
      const gPts = [];
      for (let i = 0; i <= rings * 2; i++) {
        const t = i / (rings * 2);
        gPts.push(new THREE.Vector2(i % 2 === 0 ? 0.023 : 0.030, t * len));
      }
      const gGeo = new THREE.LatheGeometry(gPts, far ? 6 : 10);
      gGeo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
      gGeo.translate(gA.x, gA.y, gA.z);
      add('bars', 'tyre_rubber', gGeo);
    }

    // Wide Swept Chrome Handlebar reaching exact SPEC.bar grip centers [±0.334, 1.079, 0.206]
    pipe('bars', 'chrome', [
      [0, 1.068, 0.405],
      [s * 0.075, 1.074, 0.398],
      [s * 0.165, 1.112, 0.345],
      [s * 0.255, 1.092, 0.260],
      [s * (bx - 0.035), by + 0.004, bz + 0.024],
      [s * (bx + 0.048), by - 0.012, bz - 0.026],
    ], 0.0115, far ? 8 : 14, far ? 4 : 6);

    // Ribbed black rubber grip + chrome bar-end weight (total width ~0.81 m)
    rod('bars', 'tyre_rubber',
      [s * (bx - 0.038), by + 0.004, bz + 0.026],
      [s * (bx + 0.046), by - 0.011, bz - 0.025], 0.0175, 0.0175, far ? 5 : 8);
    rod('bars', 'chrome',
      [s * (bx + 0.046), by - 0.011, bz - 0.025],
      [s * (bx + 0.068), by - 0.015, bz - 0.038], 0.017, 0.014, far ? 5 : 8);

    // Switch gear housing + curved brake/clutch lever + sweeping cable
    box('bars', 'black_enamel', s * (bx - 0.065), by + 0.006, bz + 0.040, 0.044, 0.040, 0.046, 0, s * -0.45, 0);
    if (!far) {
      pipe('bars', 'alloy', [
        [s * (bx - 0.072), by + 0.002, bz + 0.056],
        [s * (bx - 0.040), by - 0.002, bz + 0.092],
        [s * (bx + 0.032), by - 0.012, bz + 0.066],
      ], 0.0055, 6, 4);
      pipe('bars', 'tyre_rubber', [
        [s * (bx - 0.070), by - 0.005, bz + 0.052],
        [s * 0.16, 0.88, 0.44],
        [s * 0.115, 0.64, 0.56],
        [s * 0.088, 0.42, 0.66],
      ], 0.0045, 8, 4);
    }

    // Round chrome rear-view mirrors on curved stalks
    pipe('bars', 'chrome', [
      [s * (bx - 0.072), by + 0.022, bz + 0.042],
      [s * (bx - 0.048), by + 0.088, bz + 0.062],
      [s * (bx + 0.018), by + 0.122, bz + 0.072],
    ], 0.005, far ? 4 : 6, 4);
    const mx = s * (bx + 0.022), my = by + 0.126, mz = bz + 0.073;
    add('bars', 'chrome', new THREE.CylinderGeometry(0.046, 0.035, 0.016, far ? 8 : 12)
      .rotateX(Math.PI / 2).rotateY(s * -0.18).translate(mx, my, mz));
    add('bars', 'mirror_glass', new THREE.CircleGeometry(0.042, far ? 8 : 12)
      .rotateY(Math.PI + s * -0.18).translate(mx, my, mz - 0.009));

    // Front chrome bullet turn indicator stalk & housing
    rod('bars', 'chrome', [s * 0.105, 0.835, 0.545], [s * 0.175, 0.835, 0.555], 0.010, 0.009, 6);
    add('bars', 'chrome', latheZ([
      [0.525, 0.008],
      [0.540, 0.022],
      [0.568, 0.023],
    ], far ? 7 : 12).translate(s * 0.185, 0.835, 0));
  }

  if (!far) {
    box('bars', 'black_enamel', 0, 0.728, 0.578, 0.215, 0.054, 0.008, -0.35);
    add('bars', 'number_plate', new THREE.PlaneGeometry(0.205, 0.046).rotateX(-0.35).translate(0, 0.728, 0.583));
  }

  // =========================================================================
  // 5. GUARD (Deep-Valanced Steel Front Mudguard + Hugging Chrome Stays)
  // =========================================================================
  add('guard', 'primary', makeMudguard({
    cy: SPEC.frontR, cz: SPEC.frontZ, r: SPEC.frontR + 0.036,
    halfW: 0.062, drop: 0.032, aStart: -0.20, aEnd: 1.96,
    segArc: far ? 8 : 16, segProf: far ? 3 : 5,
  }));
  for (const s of [-1, 1]) {
    pipe('guard', 'chrome', [
      [s * 0.094, SPEC.frontR + 0.042, SPEC.frontZ - 0.015],
      [s * 0.072, 0.42, 0.98],
      [s * 0.052, 0.49, 1.02],
    ], 0.005, far ? 3 : 6, 4);
    pipe('guard', 'chrome', [
      [s * 0.094, SPEC.frontR + 0.042, SPEC.frontZ - 0.015],
      [s * 0.072, 0.30, 0.38],
      [s * 0.052, 0.36, 0.34],
    ], 0.005, far ? 3 : 6, 4);
  }

  // =========================================================================
  // 6. TANK (Iconic Bullet Teardrop Tank + Upright Pinstripe Decals + Knee Pads + Cap)
  // =========================================================================
  const tankSections = [
    { z: -0.105, y: 0.775, w: 0.025, h: 0.022, p: 0.56, crown: 1.0, belly: 0.70 },
    { z: -0.050, y: 0.788, w: 0.094, h: 0.068, p: 0.56, crown: 1.15, belly: 0.65 },
    { z: 0.050, y: 0.818, w: 0.144, h: 0.102, p: 0.55, crown: 1.25, belly: 0.60 },
    { z: 0.175, y: 0.842, w: 0.174, h: 0.124, p: 0.53, crown: 1.25, belly: 0.58 },
    { z: 0.295, y: 0.850, w: 0.168, h: 0.122, p: 0.54, crown: 1.22, belly: 0.60 },
    { z: 0.382, y: 0.852, w: 0.108, h: 0.086, p: 0.56, crown: 1.12, belly: 0.65 },
    { z: 0.422, y: 0.850, w: 0.042, h: 0.036, p: 0.60, crown: 1.0, belly: 0.80 },
  ];
  add('tank', 'primary', loftZ(tankSections, far ? 12 : 20));
  ellip('tank', 'primary', 0, 0.775, -0.105, 0.025, 0.022, 0.014, 6, 4);
  ellip('tank', 'primary', 0, 0.850, 0.422, 0.042, 0.036, 0.018, 6, 4);

  // Conformal gold Madras pinstripe & winged "BULLET" flank decal shells (upright & forward-reading both sides)
  if (!far) {
    const flankPtsZ = [0.05, 0.11, 0.18, 0.25, 0.32, 0.375];
    const flankW = [0.145, 0.162, 0.174, 0.174, 0.156, 0.116];
    const flankY = [0.835, 0.846, 0.854, 0.856, 0.854, 0.852];
    const flankH = [0.082, 0.094, 0.102, 0.102, 0.092, 0.072];
    for (const s of [-1, 1]) {
      const pos = [], uv = [], idx = [];
      const rows = 8;
      for (let j = 0; j < flankPtsZ.length; j++) {
        // u=0..1 from rear to front (along +Z)
        const tZ = j / (flankPtsZ.length - 1);
        for (let r = 0; r < rows; r++) {
          // r=0 is TOP (+Y), r=rows-1 is BOTTOM (-Y) so SVG Y=0 (top) maps to top of tank!
          const v = 1 - r / (rows - 1); // v=1 at top, v=0 at bottom in glTF V-up? Wait: glTF texture V=0 is image TOP!
          // Let's use glTF convention explicitly: TEXCOORD_0 v=0 = top of PNG, v=1 = bottom of PNG!
          const ang = (0.5 - r / (rows - 1)) * Math.PI * 0.64; // +58 deg (top) down to -58 deg (bottom)
          const px = s * (flankW[j] * Math.pow(Math.cos(ang), 0.54) + 0.0018);
          const py = flankY[j] + flankH[j] * 1.12 * Math.sin(ang);
          const pz = flankPtsZ[j];
          pos.push(px, py, pz);
          // Facing +X (left side): viewer looks toward -X, so right-to-left is +Z -> -Z (u=0 at front z=0.375, u=1 at rear z=0.05)
          // Facing -X (right side): viewer looks toward +X, so left-to-right is -Z -> +Z (u=0 at rear z=0.05, u=1 at front z=0.375)
          const u = s > 0 ? (1 - tZ) : tZ;
          const texV = r / (rows - 1); // 0 at top -> 1 at bottom (glTF top-down)
          uv.push(u, texV);
          void v;
          if (j > 0 && r > 0) {
            const a = j * rows + r, b = (j - 1) * rows + r, c = (j - 1) * rows + (r - 1), d = j * rows + (r - 1);
            if (s > 0) idx.push(a, b, c, a, c, d);
            else idx.push(a, c, b, a, d, c);
          }
        }
      }
      const dg = new THREE.BufferGeometry();
      dg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      dg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      dg.setIndex(idx);
      dg.computeVertexNormals();
      add('tank', 'tank_decal', dg);
    }
  }

  // Ribbed black rubber teardrop knee pads tucked cleanly behind/below the pinstripe decal
  for (const s of [-1, 1]) {
    const pad = new THREE.SphereGeometry(1, far ? 6 : 10, far ? 5 : 8)
      .scale(0.013, 0.036, 0.072)
      .rotateY(s * 0.30)
      .rotateX(-0.16)
      .translate(s * 0.114, 0.785, 0.012);
    add('tank', 'tyre_rubber', pad);
    if (!far) {
      for (let k = -1; k <= 1; k++) {
        rod('tank', 'tyre_rubber',
          [s * 0.118, 0.784 + k * 0.012, -0.042],
          [s * 0.136, 0.794 + k * 0.012, 0.058], 0.0038, 0.0038, 4);
      }
    }
  }

  // Classic chrome Monza/threaded fuel filler cap on tank crown
  const capY = 0.996, capZ = 0.235;
  add('tank', 'chrome', new THREE.CylinderGeometry(0.036, 0.040, 0.018, far ? 10 : 18).translate(0, capY, capZ));
  add('tank', 'chrome', new THREE.CylinderGeometry(0.038, 0.038, 0.008, far ? 10 : 18).translate(0, capY + 0.008, capZ));
  box('tank', 'chrome', 0, capY + 0.014, capZ, 0.010, 0.007, 0.056);

  // =========================================================================
  // 7. PANELS (Bullet Rounded Side Toolboxes & Smooth Air Filter Housing)
  // =========================================================================
  // Rounded central air-filter/battery housing tucked cleanly inside frame behind carburettor
  add('panels', 'black_enamel', makeRoundedPlate(0.140, 0.145, 0.135, 0.028, 2).translate(0, 0.560, -0.175));
  for (const s of [-1, 1]) {
    const boxBody = makeRoundedPlate(0.215, 0.175, 0.064, 0.038, 2)
      .rotateZ(Math.PI / 2)
      .rotateX(-0.08)
      .translate(s * 0.116, 0.580, -0.258);
    add('panels', 'primary', boxBody);
    const boxLid = makeRoundedPlate(0.185, 0.148, 0.016, 0.032, 2)
      .rotateZ(Math.PI / 2)
      .rotateX(-0.08)
      .translate(s * 0.150, 0.580, -0.258);
    add('panels', 'primary', boxLid);
    rod('panels', 'chrome', [s * 0.152, 0.600, -0.288], [s * 0.164, 0.600, -0.288], 0.009, 0.009, 6);
  }

  // =========================================================================
  // 8. BODY (Frame, Cast-Iron Engine, Saddle, Exhaust, Shocks, Rear Fender, Guards, Stands)
  // =========================================================================
  pipe('body', 'black_enamel', [
    [0, 0.90, 0.44], [0, 0.80, 0.36], [0, 0.72, 0.02], [0, 0.71, -0.22],
  ], 0.022, 8, 5);
  for (const s of [-1, 1]) {
    pipe('body', 'black_enamel', [
      [s * 0.025, 0.84, 0.42],
      [s * 0.072, 0.65, 0.33],
      [s * 0.075, 0.34, 0.27],
      [s * 0.078, 0.28, 0.12],
      [s * 0.082, 0.31, -0.18],
      [s * 0.102, 0.55, -0.28],
      [s * 0.112, 0.69, -0.49],
    ], 0.016, far ? 7 : 11, 5);
    pipe('body', 'black_enamel', [
      [s * 0.085, 0.71, -0.16],
      [s * 0.105, 0.70, -0.50],
      [s * 0.095, 0.69, -0.76],
    ], 0.014, 7, 5);
    rod('body', 'black_enamel', [s * 0.086, 0.315, -0.20], [s * 0.096, SPEC.rearR, SPEC.rearZ], 0.020, 0.018, 6);
    rod('body', 'chrome', [s * 0.092, SPEC.rearR, SPEC.rearZ], [s * 0.118, SPEC.rearR, SPEC.rearZ], 0.013, 0.013, 6);
  }

  // 8b. Iconic Cast-Iron Single-Cylinder Thumper Engine
  const engZ = 0.095;
  ellip('body', 'alloy', 0, 0.360, 0.035, 0.105, 0.095, 0.135, 10, 7);
  ellip('body', 'alloy', 0.108, 0.365, 0.015, 0.036, 0.096, 0.168, 10, 7);
  ellip('body', 'chrome', 0.136, 0.368, -0.045, 0.016, 0.068, 0.068, 8, 6);
  ellip('body', 'alloy', -0.098, 0.378, 0.065, 0.032, 0.082, 0.108, 10, 7);
  ellip('body', 'alloy', -0.088, 0.355, -0.105, 0.044, 0.072, 0.082, 9, 6);

  // Cast-iron cylinder barrel + cooling fins + alloy rocker covers (authentic 1990s cast-iron thumper!)
  add('body', 'cast_iron', new THREE.CylinderGeometry(0.065, 0.065, 0.235, far ? 8 : 10).rotateX(0.14).translate(0, 0.565, engZ + 0.018));
  const finCount = far ? 4 : 7;
  for (let i = 0; i < finCount; i++) {
    const t = i / (finCount - 1);
    const y = 0.455 + t * 0.222;
    const z = engZ + t * 0.034;
    const isHead = t > 0.68;
    const fw = isHead ? 0.215 : 0.190 - (1 - t) * 0.016;
    const fd = isHead ? 0.184 : 0.160;
    const fin = makeRoundedPlate(fw, fd, 0.0055, 0.032, 2).rotateX(0.14).translate(0, y, z);
    add('body', 'cast_iron', fin);
  }
  for (const dz of [-0.032, 0.032]) {
    ellip('body', 'alloy', 0, 0.695, engZ + 0.038 + dz, 0.074, 0.026, 0.032, 8, 5);
  }
  for (const dz of [-0.020, 0.020]) {
    rod('body', 'chrome', [-0.078, 0.445, engZ + dz], [-0.074, 0.675, engZ + 0.034 + dz], 0.008, 0.008, 6);
  }
  if (!far) {
    rod('body', 'chrome', [0.065, 0.655, engZ + 0.055], [0.105, 0.675, engZ + 0.075], 0.007, 0.007, 5);
    rod('body', 'tyre_rubber', [0.095, 0.670, engZ + 0.070], [0.115, 0.680, engZ + 0.080], 0.009, 0.009, 5);
  }
  add('body', 'alloy', new THREE.CylinderGeometry(0.024, 0.024, 0.075, far ? 6 : 10).translate(0, 0.565, -0.022));
  rod('body', 'tyre_rubber', [0, 0.575, 0.01], [0, 0.565, -0.095], 0.024, 0.026, 6);

  // 8c. Kick-start lever (-X), gear shifter (+X), brake pedal (-X), rider & pillion footpegs
  pipe('body', 'chrome', [
    [-0.132, 0.355, -0.115],
    [-0.165, 0.365, -0.135],
    [-0.168, 0.445, -0.148],
    [-0.150, 0.525, -0.115],
  ], 0.0085, far ? 5 : 8, 5);
  rod('body', 'tyre_rubber', [-0.150, 0.525, -0.115], [-0.195, 0.525, -0.115], 0.011, 0.011, 6);

  const [, ankY, ankZ] = SPEC.ankle;
  for (const s of [-1, 1]) {
    rod('body', 'black_enamel', [s * 0.088, ankY - 0.082, ankZ + 0.026], [s * 0.148, ankY - 0.082, ankZ + 0.026], 0.011, 0.011, 6);
    rod('body', 'tyre_rubber', [s * 0.148, ankY - 0.082, ankZ + 0.026], [s * (SPEC.ankle[0] + 0.042), ankY - 0.082, ankZ + 0.026], 0.019, 0.019, 6);
    rod('body', 'alloy', [s * 0.105, 0.58, -0.27], [s * 0.142, 0.345, -0.43], 0.010, 0.010, 6);
    rod('body', 'tyre_rubber', [s * 0.142, 0.345, -0.43], [s * 0.228, 0.345, -0.43], 0.017, 0.017, 6);
  }
  rod('body', 'chrome', [0.105, 0.315, -0.06], [0.155, 0.315, 0.055], 0.006, 0.006, 5);
  rod('body', 'chrome', [-0.105, 0.305, -0.06], [-0.155, 0.315, 0.095], 0.006, 0.006, 5);

  // 8d. Long Sculpted Sprung Saddle (ordered rear->front so +Z increases & loftZ normals point OUTWARD!)
  const seatSections = [
    { z: -0.772, y: 0.760, w: 0.036, h: 0.022, p: 0.65, crown: 0.9, belly: 0.80 },
    { z: -0.735, y: 0.768, w: 0.096, h: 0.044, p: 0.60, crown: 0.95, belly: 0.72 },
    { z: -0.645, y: 0.776, w: 0.134, h: 0.054, p: 0.56, crown: 1.0, belly: 0.68 },
    { z: -0.485, y: 0.778, w: 0.146, h: 0.058, p: 0.54, crown: 1.05, belly: 0.68 }, // pillion pad top ~0.839
    { z: -0.355, y: 0.762, w: 0.148, h: 0.056, p: 0.55, crown: 1.05, belly: 0.65 },
    { z: -0.245, y: 0.746, w: 0.164, h: 0.054, p: 0.54, crown: 0.98, belly: 0.62 }, // rider pocket top ~0.799
    { z: -0.145, y: 0.748, w: 0.144, h: 0.052, p: 0.56, crown: 1.0, belly: 0.65 },
    { z: -0.065, y: 0.752, w: 0.068, h: 0.042, p: 0.62, crown: 1.0, belly: 0.70 },
  ];
  add('body', 'seat_leather', loftZ(seatSections, far ? 10 : 14, (x, y, z) => [x * 2.5 + 0.5, (z + 0.77) * 1.4]));
  ellip('body', 'seat_leather', 0, 0.760, -0.772, 0.036, 0.022, 0.015, 6, 4);

  for (const s of [-1, 1]) {
    if (!far) {
      add('body', 'chrome', makeSpring([s * 0.092, 0.692, -0.255], [s * 0.096, 0.728, -0.262], 0.014, 0.0038, 4, 22, 4));
    } else {
      rod('body', 'chrome', [s * 0.092, 0.692, -0.255], [s * 0.096, 0.728, -0.262], 0.014, 0.014, 5);
    }
  }
  pipe('body', 'chrome', [
    [0.125, 0.720, -0.44],
    [0.156, 0.760, -0.58],
    [0.142, 0.842, -0.76],
    [0, 0.854, -0.81],
    [-0.142, 0.842, -0.76],
    [-0.156, 0.760, -0.58],
    [-0.125, 0.720, -0.44],
  ], 0.0105, far ? 8 : 16, far ? 4 : 6);

  // 8e. Long Chrome Exhaust Header + Iconic Peashooter Silencer (-X right side)
  pipe('body', 'chrome', [
    [-0.045, 0.648, 0.195],
    [-0.128, 0.560, 0.305],
    [-0.162, 0.355, 0.298],
    [-0.172, 0.242, 0.170],
    [-0.176, 0.232, -0.080],
    [-0.178, 0.242, -0.245],
  ], 0.022, far ? 8 : 14, far ? 5 : 8);
  // Peashooter silencer rotated around its front inlet (-0.178, 0.242, -0.245) so bore stays coaxial!
  const silencerAngle = -0.095;
  const peashooter = latheZ([
    [0.000, 0.022],
    [-0.095, 0.047],
    [-0.175, 0.051],
    [-0.505, 0.051],
    [-0.620, 0.031],
    [-0.710, 0.028],
    [-0.718, 0.019],
  ], far ? 10 : 18).rotateX(silencerAngle).translate(-0.178, 0.242, -0.245);
  add('body', 'chrome', peashooter);
  const bore = new THREE.CylinderGeometry(0.017, 0.017, 0.022, 8)
    .rotateX(Math.PI / 2)
    .translate(0, 0, -0.712)
    .rotateX(silencerAngle)
    .translate(-0.178, 0.242, -0.245);
  add('body', 'black_enamel', bore);

  // 8f. Twin Rear Coil-Over Shock Absorbers
  for (const s of [-1, 1]) {
    const bot = [s * 0.114, 0.338, -0.642], top = [s * 0.114, 0.672, -0.492];
    rod('body', 'black_enamel', bot, top, 0.016, 0.016, far ? 5 : 8);
    rod('body', 'alloy', bot, [s * 0.114, 0.42, -0.605], 0.025, 0.025, far ? 5 : 8);
    rod('body', 'black_enamel', [s * 0.114, 0.60, -0.525], top, 0.027, 0.027, far ? 5 : 8);
    if (!far) {
      add('body', 'chrome', makeSpring([s * 0.114, 0.385, -0.620], [s * 0.114, 0.615, -0.518], 0.027, 0.0055, 7, 40, 4));
    } else {
      rod('body', 'chrome', [s * 0.114, 0.385, -0.620], [s * 0.114, 0.615, -0.518], 0.027, 0.027, 5);
    }
  }

  // 8g. Deep Steel Rear Mudguard + Rubber Mudflap + Chrome Stays
  add('body', 'primary', makeMudguard({
    cy: SPEC.rearR, cz: SPEC.rearZ, r: SPEC.rearR + 0.044,
    halfW: 0.072, drop: 0.034, aStart: 1.15, aEnd: 3.12,
    segArc: far ? 8 : 16, segProf: far ? 3 : 5,
  }));
  box('body', 'tyre_rubber', 0, 0.31, -1.06, 0.132, 0.125, 0.008, 0.14);
  for (const s of [-1, 1]) {
    rod('body', 'chrome', [s * 0.102, 0.34, -0.68], [s * 0.074, 0.56, -0.98], 0.0055, 0.0055, 5);
  }

  // 8h. Horizontal Curved Chain Guard (+X) & Black Tubular Saree Guard (+X)
  add('body', 'black_enamel', makeRoundedPlate(0.50, 0.068, 0.030, 0.028, 2)
    .rotateX(Math.PI / 2).rotateY(Math.PI / 2).rotateX(-0.04).translate(0.092, 0.355, -0.45));
  pipe('body', 'black_enamel', [
    [0.122, 0.62, -0.43],
    [0.136, 0.58, -0.71],
    [0.132, 0.37, -0.74],
    [0.122, 0.36, -0.46],
    [0.122, 0.62, -0.43],
  ], 0.0055, far ? 6 : 10, 4);
  if (!far) {
    for (let i = 1; i <= 3; i++) {
      const y = 0.37 + i * 0.06;
      rod('body', 'black_enamel', [0.126, y, -0.46], [0.133, y, -0.72], 0.0038, 0.0038, 4);
    }
  }

  // 8i. Chrome Tubular Crash Guard (Leg Guard)
  for (const s of [-1, 1]) {
    pipe('body', 'chrome', [
      [0, 0.625, 0.30],
      [s * 0.175, 0.618, 0.29],
      [s * 0.258, 0.515, 0.28],
      [s * 0.242, 0.382, 0.275],
      [s * 0.082, 0.352, 0.27],
    ], 0.012, far ? 6 : 10, far ? 4 : 6);
    if (!far) {
      rod('body', 'chrome', [s * 0.195, 0.58, 0.285], [s * 0.165, 0.37, 0.275], 0.0065, 0.0065, 5);
    }
  }

  // 8j. Retracted Side Stand (+X) & Centre Stand
  rod('body', 'black_enamel', [0.095, 0.28, -0.14], [0.135, 0.21, -0.44], 0.009, 0.008, 5);
  rod('body', 'black_enamel', [0.125, 0.21, -0.44], [0.165, 0.205, -0.44], 0.009, 0.009, 5);
  for (const s of [-1, 1]) {
    rod('body', 'black_enamel', [s * 0.085, 0.26, -0.16], [s * 0.095, 0.18, -0.34], 0.009, 0.008, 5);
  }
  rod('body', 'black_enamel', [-0.095, 0.18, -0.34], [0.095, 0.18, -0.34], 0.008, 0.008, 5);

  // 8k. Rear Tail Lamp Pod (flush on fender), Rear Indicators & Rear Number Plate
  const tailY = 0.676, tailZ = -0.960;
  box('body', 'black_enamel', 0, 0.655, -0.922, 0.070, 0.044, 0.068, 0.42);
  add('body', 'chrome', latheZ([
    [tailZ + 0.032, 0.038],
    [tailZ + 0.010, 0.045],
    [tailZ - 0.005, 0.045],
  ], far ? 8 : 14).translate(0, tailY, 0));

  rod('body', 'chrome', [-0.155, 0.660, -0.935], [0.155, 0.660, -0.935], 0.0085, 0.0085, 5);
  for (const s of [-1, 1]) {
    add('body', 'chrome', latheZ([
      [-0.905, 0.008],
      [-0.920, 0.021],
      [-0.946, 0.022],
    ], far ? 7 : 12).translate(s * 0.162, 0.660, 0));
  }

  box('body', 'black_enamel', 0, 0.562, -1.005, 0.196, 0.104, 0.008, 0.24);
  if (!far) {
    add('body', 'number_plate', new THREE.PlaneGeometry(0.188, 0.096).rotateY(Math.PI).rotateX(-0.24).translate(0, 0.562, -1.011));
  }

  // =========================================================================
  // 9. TAIL (Round Ruby Tail/Brake Lamp Lens ONLY — shared near/far)
  // =========================================================================
  ellip('tail', 'glass_tail_red', 0, tailY, tailZ - 0.010, 0.041, 0.041, 0.022, 12, 8);

  // =========================================================================
  // 10. INDICATORS (Named indicator_l* / indicator_r* with amber indicator_amber material)
  // =========================================================================
  const indicators = [];
  for (const [sideName, s] of [['l', 1], ['r', -1]]) {
    indicators.push({
      parent: far ? 'far_bars' : 'bars',
      name: `indicator_${sideName}_front`,
      mat: 'indicator_amber',
      geo: ensureUV(new THREE.SphereGeometry(1, far ? 5 : 9, far ? 4 : 6).scale(0.020, 0.020, 0.017).translate(s * 0.185, 0.835, 0.573)),
    });
    indicators.push({
      parent: far ? 'far_body' : 'body',
      name: `indicator_${sideName}_rear`,
      mat: 'indicator_amber',
      geo: ensureUV(new THREE.SphereGeometry(1, far ? 5 : 9, far ? 4 : 6).scale(0.019, 0.019, 0.016).translate(s * 0.162, 0.660, -0.950)),
    });
  }

  return { parts, indicators };
}

// ---------------------------------------------------------------------------
// Convert merged Three.js geometries + sharp textures into a glTF Document
// ---------------------------------------------------------------------------
async function buildDocument() {
  const texBufs = await makeTextures();
  const doc = new Document();
  const buffer = doc.createBuffer('bullet_buffer');
  const scene = doc.createScene('Scene');

  const mkTex = (name, buf, mime = 'image/png') =>
    doc.createTexture(name).setImage(new Uint8Array(buf)).setMimeType(mime);

  const tTankDecal = mkTex('tank_decal', texBufs.tankDecal);
  const tDialFace = mkTex('dial_face', texBufs.dialFace);
  const tHeadLens = mkTex('headlamp_lens', texBufs.headlampLens);
  const tSeatColor = mkTex('seat_color', texBufs.seatColor);
  const tSeatNormal = mkTex('seat_normal', texBufs.seatNormal);
  const tTyreColor = mkTex('tyre_color', texBufs.tyreColor);
  const tTyreNormal = mkTex('tyre_normal', texBufs.tyreNormal);
  const tNumberPlate = mkTex('number_plate', texBufs.numberPlate);

  // PBR Materials (white base color on `primary` per ASSET-PROMPTS.md so the game can tint it)
  const mats = {
    primary: doc.createMaterial('primary')
      .setBaseColorFactor([1, 1, 1, 1])
      .setMetallicFactor(0.18)
      .setRoughnessFactor(0.22),
    chrome: doc.createMaterial('chrome')
      .setBaseColorFactor([0.92, 0.93, 0.95, 1])
      .setMetallicFactor(0.98)
      .setRoughnessFactor(0.11),
    alloy: doc.createMaterial('alloy')
      .setBaseColorFactor([0.52, 0.54, 0.57, 1])
      .setMetallicFactor(0.84)
      .setRoughnessFactor(0.32),
    cast_iron: doc.createMaterial('cast_iron')
      .setBaseColorFactor([0.055, 0.058, 0.064, 1])
      .setMetallicFactor(0.26)
      .setRoughnessFactor(0.68),
    black_enamel: doc.createMaterial('black_enamel')
      .setBaseColorFactor([0.045, 0.048, 0.055, 1])
      .setMetallicFactor(0.35)
      .setRoughnessFactor(0.28),
    steel_dark: doc.createMaterial('steel_dark')
      .setBaseColorFactor([0.20, 0.21, 0.23, 1])
      .setMetallicFactor(0.75)
      .setRoughnessFactor(0.45),
    tyre_rubber: doc.createMaterial('tyre_rubber')
      .setBaseColorFactor([1, 1, 1, 1])
      .setBaseColorTexture(tTyreColor)
      .setNormalTexture(tTyreNormal)
      .setMetallicFactor(0.0)
      .setRoughnessFactor(0.88),
    seat_leather: doc.createMaterial('seat_leather')
      .setBaseColorFactor([1, 1, 1, 1])
      .setBaseColorTexture(tSeatColor)
      .setNormalTexture(tSeatNormal)
      .setMetallicFactor(0.0)
      .setRoughnessFactor(0.68),
    tank_decal: doc.createMaterial('tank_decal')
      .setBaseColorFactor([1, 1, 1, 1])
      .setBaseColorTexture(tTankDecal)
      .setAlphaMode('MASK')
      .setAlphaCutoff(0.45)
      .setDoubleSided(true)
      .setMetallicFactor(0.35)
      .setRoughnessFactor(0.25),
    dial_face: doc.createMaterial('dial_face')
      .setBaseColorFactor([1, 1, 1, 1])
      .setBaseColorTexture(tDialFace)
      .setMetallicFactor(0.05)
      .setRoughnessFactor(0.25),
    headlamp_glass_lens: doc.createMaterial('headlamp_glass_lens')
      .setBaseColorFactor([1, 1, 1, 1])
      .setBaseColorTexture(tHeadLens)
      .setMetallicFactor(0.2)
      .setRoughnessFactor(0.14),
    glass_pilot: doc.createMaterial('glass_pilot')
      .setBaseColorFactor([0.96, 0.90, 0.72, 0.85])
      .setAlphaMode('BLEND')
      .setMetallicFactor(0.1)
      .setRoughnessFactor(0.12),
    mirror_glass: doc.createMaterial('mirror_glass')
      .setBaseColorFactor([0.85, 0.90, 0.94, 1])
      .setMetallicFactor(0.98)
      .setRoughnessFactor(0.04),
    glass_tail_red: doc.createMaterial('glass_tail_red')
      .setBaseColorFactor([0.78, 0.04, 0.06, 0.92])
      .setEmissiveFactor([0.22, 0.01, 0.01])
      .setAlphaMode('BLEND')
      .setMetallicFactor(0.05)
      .setRoughnessFactor(0.15),
    indicator_amber: doc.createMaterial('indicator_amber')
      .setBaseColorFactor([0.95, 0.52, 0.04, 0.90])
      .setAlphaMode('BLEND')
      .setMetallicFactor(0.05)
      .setRoughnessFactor(0.18),
    number_plate: doc.createMaterial('number_plate')
      .setBaseColorFactor([1, 1, 1, 1])
      .setBaseColorTexture(tNumberPlate)
      .setMetallicFactor(0.05)
      .setRoughnessFactor(0.42),
  };

  const toGltfMesh = (name, byMat) => {
    const mesh = doc.createMesh(name);
    for (const [matKey, geos] of byMat) {
      const merged = mergeVertices(mergeGeometries(geos, false), 1e-5);
      const posArr = new Float32Array(merged.attributes.position.array);
      const norArr = new Float32Array(merged.attributes.normal.array);
      const uvArr = new Float32Array(merged.attributes.uv.array);
      const idxArr = merged.index.array instanceof Uint32Array
        ? new Uint32Array(merged.index.array)
        : new Uint16Array(merged.index.array);
      const prim = doc.createPrimitive()
        .setMaterial(mats[matKey])
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(posArr).setBuffer(buffer))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(norArr).setBuffer(buffer))
        .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uvArr).setBuffer(buffer))
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(idxArr).setBuffer(buffer));
      mesh.addPrimitive(prim);
    }
    return mesh;
  };

  const near = buildBulletParts(false);
  const far = buildBulletParts(true);
  const nodeMap = new Map();

  const emitLOD = (built, prefix) => {
    for (const [partName, byMat] of built.parts) {
      if (prefix && (partName === 'head' || partName === 'tail')) continue;
      const nodeName = prefix + partName;
      const node = doc.createNode(nodeName).setMesh(toGltfMesh(nodeName, byMat));
      if (partName === 'wheel0') node.setTranslation([0, SPEC.frontR, SPEC.frontZ]);
      if (partName === 'wheel1') node.setTranslation([0, SPEC.rearR, SPEC.rearZ]);
      scene.addChild(node);
      nodeMap.set(nodeName, node);
    }
    for (const ind of built.indicators) {
      const indNode = doc.createNode(ind.name).setMesh(toGltfMesh(ind.name, new Map([[ind.mat, [ind.geo]]])));
      nodeMap.get(ind.parent).addChild(indNode);
    }
  };

  emitLOD(near, '');
  emitLOD(far, 'far_');

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 88 }),
    draco({ method: 'edgebreaker', quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
  );

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const glbBytes = await io.writeBinary(doc);
  fs.writeFileSync(OUT_PATH, glbBytes);
  return { outPath: OUT_PATH, bytes: glbBytes.byteLength, doc };
}

// ---------------------------------------------------------------------------
// Run & print node tree + triangle budgets
// ---------------------------------------------------------------------------
const { outPath, bytes, doc } = await buildDocument();
let nearTris = 0, farTris = 0;
console.log(`Built ${path.relative(ROOT, outPath)} (${(bytes / 1024).toFixed(1)} KB)`);
console.log('Node tree:');
function walk(node, indent = '  ') {
  const m = node.getMesh();
  let tris = 0, mats = [];
  if (m) {
    for (const p of m.listPrimitives()) {
      const idx = p.getIndices(), pos = p.getAttribute('POSITION');
      tris += idx ? idx.getCount() / 3 : (pos ? pos.getCount() / 3 : 0);
      mats.push(p.getMaterial()?.getName() || '?');
    }
  }
  const name = node.getName();
  if (name.startsWith('far_')) farTris += tris;
  else {
    nearTris += tris;
    if (name === 'head' || name === 'tail') farTris += tris;
  }
  const tr = node.getTranslation().map((n) => n.toFixed(3)).join(',');
  console.log(`${indent}${name} T(${tr}) [${tris} tris | ${mats.join(', ')}]`);
  for (const ch of node.listChildren()) walk(ch, indent + '  ');
}
for (const n of doc.getRoot().listScenes()[0].listChildren()) walk(n);
console.log(`Totals -> detailed (near): ${nearTris} tris | traffic (far_): ${farTris} tris`);
